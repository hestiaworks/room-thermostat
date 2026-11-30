"""What a room is, and what a house is, with nothing else in the way.

These are the records the page edits and the store holds. Like control.py this
module imports nothing from Home Assistant: a room is a description, and
describing one badly is something that can be checked without a running house.
"""

from __future__ import annotations

import math
from datetime import datetime
from dataclasses import asdict, dataclass, field, fields
from typing import Any

from .const import (
    CONTROLS,
    DEFAULT_COOL_LIMIT,
    DEFAULT_COOL_MIN_OFF,
    DEFAULT_COOL_MIN_ON,
    DEFAULT_COOL_TOLERANCE,
    DEFAULT_DAMPING_HOURS,
    DEFAULT_FROST_TEMPERATURE,
    DEFAULT_HEAT_LIMIT,
    DEFAULT_HEAT_MIN_OFF,
    DEFAULT_HEAT_MIN_ON,
    DEFAULT_HEAT_TOLERANCE,
    DEFAULT_LIMIT_HYSTERESIS,
    DEFAULT_PARKED_SETPOINT,
    DEFAULT_SEASON_DWELL_HOURS,
    DEFAULT_SEASON_OVERRIDE,
    DEFAULT_VALVE_TRAVEL,
    STRATEGY_GATED,
    STRATEGY_PASSTHROUGH,
)

# The keys that are lists in the record and tuples in the record class, because
# a frozen dataclass that hashes is worth more than the convenience.
_SEQUENCES = ("heaters", "inverted_heaters", "visible_controls")


def _known(cls: type, data: dict[str, Any]) -> dict[str, Any]:
    """Only the keys this record has.

    A record read back from the store may carry a key a later version dropped,
    and a page may send one this version has never heard of. Neither is worth
    failing a house over.
    """
    names = {field.name for field in fields(cls)}
    return {key: value for key, value in data.items() if key in names}


@dataclass(frozen=True)
class Room:
    """One room, exactly as the page describes it."""

    id: str
    name: str = ""
    temperature_sensor: str | None = None
    humidity_sensor: str | None = None
    cooler: str | None = None
    heaters: tuple[str, ...] = ()
    inverted_heaters: tuple[str, ...] = ()
    visible_controls: tuple[str, ...] = CONTROLS
    cooling_strategy: str = STRATEGY_PASSTHROUGH
    offset_correction: bool = False
    parked_setpoint: float = DEFAULT_PARKED_SETPOINT
    cool_cold_tolerance: float = DEFAULT_COOL_TOLERANCE
    cool_hot_tolerance: float = DEFAULT_COOL_TOLERANCE
    cool_min_on: float = DEFAULT_COOL_MIN_ON
    cool_min_off: float = DEFAULT_COOL_MIN_OFF
    heat_cold_tolerance: float = DEFAULT_HEAT_TOLERANCE
    heat_hot_tolerance: float = DEFAULT_HEAT_TOLERANCE
    heat_min_on: float = DEFAULT_HEAT_MIN_ON
    heat_min_off: float = DEFAULT_HEAT_MIN_OFF
    valve_travel: float = DEFAULT_VALVE_TRAVEL
    allow_ac_heat: bool = False
    frost_temperature: float = DEFAULT_FROST_TEMPERATURE
    # {on, every_day, weekdays, weekend} (schedule.py). Left out of the hash: a dict cannot be.
    schedule: dict[str, Any] = field(
        default_factory=lambda: {"on": False, "every_day": True, "weekdays": [], "weekend": []},
        hash=False)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Room:
        known = _known(cls, data)
        for key in _SEQUENCES:
            if key not in known:
                continue
            if known[key] is None:
                # A room's form wrote every source key, including the ones
                # left empty, so a real room carries heaters: null rather than
                # no heaters key. Carried through, it makes a record that
                # cannot be written back out.
                del known[key]
            else:
                known[key] = tuple(known[key])
        if "schedule" in known and not isinstance(known["schedule"], dict):
            del known["schedule"]
        return cls(**known)

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        for key in _SEQUENCES:
            data[key] = list(data[key])
        return data


@dataclass(frozen=True)
class House:
    """What the whole house decides once."""

    outdoor_sensor: str | None = None
    damping_hours: float = DEFAULT_DAMPING_HOURS
    season_dwell_hours: float = DEFAULT_SEASON_DWELL_HOURS
    heat_limit: float = DEFAULT_HEAT_LIMIT
    heat_limit_hysteresis: float = DEFAULT_LIMIT_HYSTERESIS
    cool_limit: float = DEFAULT_COOL_LIMIT
    cool_limit_hysteresis: float = DEFAULT_LIMIT_HYSTERESIS
    heat_override: float = DEFAULT_SEASON_OVERRIDE
    cool_override: float = DEFAULT_SEASON_OVERRIDE
    # The linked boiler, {"entry_id", "version"}, or None (heating-modules contract).
    boiler_link: dict[str, str] | None = None
    # The linked underfloor heating, the same shape.
    ufh_link: dict[str, str] | None = None
    # House mode (house_mode.py): schedule | away | off.
    mode: str = "schedule"
    away_until: str | None = None  # ISO 8601 with offset
    away_temperature: float = 17.0

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> House:
        return cls(**_known(cls, data))

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def room_problems(data: dict[str, Any], *, own_entity_ids: set[str]) -> dict[str, str]:
    """What is wrong with a room the page is trying to save.

    Field name to error key, for the page to render beside the field. The
    checks are the ones the config flow made, with the "is this one of ours"
    question turned into a set so this stays free of Home Assistant.
    """
    if not str(data.get("name") or "").strip():
        return {"name": "required"}
    if not data.get("temperature_sensor"):
        return {"temperature_sensor": "required"}
    cooler = data.get("cooler")
    if cooler and cooler in own_entity_ids:
        # A room driving one of these would drive itself, and the loop is not
        # visible from the page.
        return {"cooler": "own_entity"}
    if not cooler and not data.get("heaters"):
        # A room that can neither heat nor cool is a thermometer.
        return {"base": "no_devices"}
    return {}


# What each refusal key above means, in words that name the way out, and the
# field the page should mark. "base" is the model's word for a problem with the
# room as a whole; the way out of the only one there is, is to add a heater.
PROBLEM_TEXT = {
    ("name", "required"): "Give the room a name.",
    ("temperature_sensor", "required"):
        "Choose a temperature sensor. The room is controlled against it.",
    ("cooler", "own_entity"):
        "That is one of this integration's own entities. A room set to drive it would drive itself.",
    ("base", "no_devices"):
        "A room that can neither heat nor cool is a thermometer. Give it an air conditioner, a heater, or both.",
}
PROBLEM_FIELD = {"base": "heaters"}


def _number(value: Any) -> float | None:
    """The value as a finite number, or None. True is not a number here."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if math.isfinite(value) else None


def _ranged(
    data: dict[str, Any], limits: dict[str, tuple[float, float, str]]
) -> dict[str, str]:
    for field, (low, high, words) in limits.items():
        if field not in data:
            continue
        value = _number(data[field])
        if value is None:
            return {field: f"{words} must be a number."}
        if not low <= value <= high:
            return {field: f"{words} must be between {low:g} and {high:g}."}
    return {}


# Wide on purpose: these refuse nonsense, not taste. The page has its own,
# narrower limits and checks them before it asks.
_ROOM_NUMBERS = {
    "heat_cold_tolerance": (0, 5, "How far below target heating starts"),
    "heat_hot_tolerance": (0, 5, "How far above target heating stops"),
    "cool_cold_tolerance": (0, 5, "How far above target cooling starts"),
    "cool_hot_tolerance": (0, 5, "How far below target cooling stops"),
    "heat_min_on": (0, 86400, "The minimum heating run"),
    "heat_min_off": (0, 86400, "The minimum heating rest"),
    "cool_min_on": (0, 86400, "The minimum cooling run"),
    "cool_min_off": (0, 86400, "The minimum cooling rest"),
    "valve_travel": (0, 3600, "The valve travel time"),
    "parked_setpoint": (5, 35, "The parked setpoint"),
    "frost_temperature": (0, 20, "Frost protection"),
}


def room_setting_problems(data: dict[str, Any]) -> dict[str, str]:
    """What is wrong with a room's settings, field to a sentence.

    Separate from room_problems, whose answers are keys the config flow
    translates: these only ever reach the page.
    """
    problems = _ranged(data, _ROOM_NUMBERS)
    if problems:
        return problems
    if "schedule" in data:
        from .schedule import schedule_problem

        words = schedule_problem(data["schedule"])
        if words:
            return {"schedule": words}
    for field, words in (
        ("allow_ac_heat", "Heat with the air conditioner"),
        ("offset_correction", "Correct the unit's setpoint"),
    ):
        if field in data and not isinstance(data[field], bool):
            return {field: f"{words} must be on or off."}
    if data.get("cooling_strategy", STRATEGY_PASSTHROUGH) not in (
        STRATEGY_PASSTHROUGH, STRATEGY_GATED,
    ):
        return {"cooling_strategy": "The cooling strategy must be pass-through or gating."}
    controls = data.get("visible_controls")
    if controls is not None and (
        not isinstance(controls, (list, tuple)) or any(c not in CONTROLS for c in controls)
    ):
        return {"visible_controls": "Choose controls from the list."}
    return {}


def room_refusal(
    data: dict[str, Any], *, own_entity_ids: set[str]
) -> tuple[str, str] | None:
    """The first thing wrong with a room, as (field, sentence), or None."""
    problems = room_problems(data, own_entity_ids=own_entity_ids)
    for field, key in problems.items():
        words = PROBLEM_TEXT.get((field, key), "This cannot be saved.")
        return PROBLEM_FIELD.get(field, field), words
    for field, words in room_setting_problems(data).items():
        return field, words
    return None


_HOUSE_NUMBERS = {
    "damping_hours": (1, 168, "The averaging time"),
    "season_dwell_hours": (0, 72, "How long a crossing must hold"),
    "heat_limit": (-20, 30, "The heating season limit"),
    "heat_limit_hysteresis": (0, 10, "The heating season margin"),
    "cool_limit": (-20, 45, "The cooling season limit"),
    "cool_limit_hysteresis": (0, 10, "The cooling season margin"),
    "heat_override": (0, 15, "How far below target a room heats anyway"),
    "cool_override": (0, 15, "How far above target a room cools anyway"),
    "away_temperature": (5, 25, "The away temperature"),
}


def house_refusal(data: dict[str, Any], now: datetime | None = None) -> tuple[str, str] | None:
    """The first thing wrong with the house's settings, as (field, sentence).

    `now` is given when the away time is being set: only then must it lie ahead.
    """
    from .house_mode import MODES, parse_time

    if data.get("mode", "schedule") not in MODES:
        return "mode", "Choose Schedule, Away or Off."
    until = data.get("away_until")
    if until is not None and parse_time(until) is None:
        return "away_until", "Pick a date and time."
    if data.get("mode") == "away" and now is not None and (until is None or parse_time(until) <= now):
        return "away_until", "Pick a time in the future."
    source = data.get("outdoor_sensor")
    if source is not None and (
        not isinstance(source, str)
        or " " in source
        or source.count(".") != 1
        or source.startswith(".")
        or source.endswith(".")
    ):
        return "outdoor_sensor", "Choose the outdoor sensor from the list."
    for field, words in _ranged(data, _HOUSE_NUMBERS).items():
        return field, words
    return None
