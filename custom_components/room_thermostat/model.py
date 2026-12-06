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
_SEQUENCES = ("heaters", "inverted_heaters", "visible_controls", "extra_sensors", "windows", "areas")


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
    # 0.22. Every default is "as before".
    # More temperature sensors besides temperature_sensor; the room uses the
    # average of those that reported within stale_minutes.
    extra_sensors: tuple[str, ...] = ()
    # 90, not the canvas's 30: many battery sensors report about once an hour.
    stale_minutes: float = 90.0
    # 0.26: a sensor that goes offline (a restart, a Zigbee hiccup) keeps its last
    # reading this long before it counts as silent. 0 turns it off.
    hold_minutes: float = 10.0
    # Window and door contacts (on = open). Open for window_delay_min: the
    # radiators and the air conditioner pause (cooling too, if asked).
    windows: tuple[str, ...] = ()
    window_delay_min: float = 1.0
    window_pause_cooling: bool = True
    # With other heat sources the air conditioner only boosts, between these
    # two distances below target.
    boost_start: float = 1.0
    boost_stop: float = 0.3
    # 0.25: mix the air with the air conditioner's fan alone (mixing.py). Seconds.
    mix_air: bool = False
    mix_run: float = 600.0
    mix_every: float = 3600.0
    mix_when: str = "heating"  # heating | always
    mix_quiet_from: str = "23:00"
    mix_quiet_to: str = "07:00"
    mix_fan: str | None = None  # None: the unit's lowest speed
    # Heated by Underfloor heating (its loops are chosen there).
    floor: bool = False
    keep_warm: bool = False
    keep_warm_margin: float = 3.0
    # A room with no sensor heats whenever this room calls for heat.
    follow: str | None = None
    # A towel rail on the heating circuit: shown, never controlled.
    towel_rail: bool = False
    # 0.24: the Home Assistant areas (area ids) this room is. An area belongs to one
    # room only; the room's device is put in the first. Nothing is decided by them here:
    # other modules (Underfloor heating) read them from the climate attribute `areas`.
    areas: tuple[str, ...] = ()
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
    # 0.23: the forecast (forecast.py), off until switched on; each part only suggests until set to act.
    forecast_enabled: bool = False
    forecast_early_start: str = "suggest"
    forecast_boiler_flow: str = "suggest"

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> House:
        known = _known(cls, data)
        for field in ("boiler_link", "ufh_link"):
            # A link is its entry id and version; anything else an earlier build stored is dropped.
            if isinstance(known.get(field), dict):
                known[field] = {k: v for k, v in known[field].items() if k in ("entry_id", "version")}
        return cls(**known)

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
    # A room that follows another needs no sensor of its own (checked in room_refusal).
    if not data.get("temperature_sensor") and not data.get("follow"):
        return {"temperature_sensor": "required"}
    cooler = data.get("cooler")
    if cooler and cooler in own_entity_ids:
        # A room driving one of these would drive itself, and the loop is not
        # visible from the page.
        return {"cooler": "own_entity"}
    if not cooler and not data.get("heaters") and data.get("floor") is not True:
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
        "A room that can neither heat nor cool is a thermometer. Give it a floor loop, a radiator valve or an air conditioner.",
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
    "stale_minutes": (5, 1440, "How long a sensor may be silent"),
    "hold_minutes": (0, 120, "How long an offline sensor keeps its last reading"),
    "window_delay_min": (0, 60, "The window pause delay"),
    "boost_start": (0.1, 5, "Where the boost starts"),
    "boost_stop": (0, 5, "Where the boost stops"),
    "keep_warm_margin": (0.5, 10, "The keep-warm safety margin"),
    "mix_run": (60, 3600, "How long the fan runs"),
    "mix_every": (600, 86400, "How often the fan runs"),
}


def _entity_id(value: Any) -> bool:
    return (isinstance(value, str) and " " not in value and value.count(".") == 1
            and not value.startswith(".") and not value.endswith("."))


def _entity_list(data: dict[str, Any], field: str, what: str, taken: set[str]) -> str | None:
    if field not in data or data[field] is None:
        return None
    value = data[field]
    if not isinstance(value, (list, tuple)) or not all(_entity_id(v) for v in value):
        return f"Choose each {what} from the list."
    if len(set(value)) != len(value) or set(value) & taken:
        return f"Each {what} can be added once."
    return None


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
    start, stop = _number(data.get("boost_start", 1.0)), _number(data.get("boost_stop", 0.3))
    if start is not None and stop is not None and stop >= start:
        return {"boost_stop": "The boost must stop closer to target than it starts: set it below where it starts."}
    first = data.get("temperature_sensor")
    for field, what, taken in (("extra_sensors", "temperature sensor", {first} if first else set()),
                               ("windows", "window or door sensor", set())):
        words = _entity_list(data, field, what, taken)
        if words:
            return {field: words}
    for field, words in (
        ("allow_ac_heat", "Heat with the air conditioner"),
        ("mix_air", "Mix the air with its fan"),
        ("offset_correction", "Correct the unit's setpoint"),
        ("window_pause_cooling", "Also pause cooling"),
        ("floor", "Heated by Underfloor heating"),
        ("keep_warm", "Keep the floor warm"),
        ("towel_rail", "Towel rail"),
    ):
        if field in data and not isinstance(data[field], bool):
            return {field: f"{words} must be on or off."}
    if data.get("cooling_strategy", STRATEGY_PASSTHROUGH) not in (
        STRATEGY_PASSTHROUGH, STRATEGY_GATED,
    ):
        return {"cooling_strategy": "The cooling strategy must be pass-through or gating."}
    if data.get("mix_when", "heating") not in ("heating", "always"):
        return {"mix_when": "Mix while the room is heating, or all day in the heating season."}
    from .mixing import minutes as _minutes

    for field in ("mix_quiet_from", "mix_quiet_to"):
        if field in data and _minutes(data[field]) is None:
            return {field: "Quiet hours are times like 23:00."}
    if data.get("mix_fan") is not None and not isinstance(data.get("mix_fan"), str):
        return {"mix_fan": "Choose a fan speed from the list."}
    if _number(data.get("mix_run", 600)) is not None and _number(data.get("mix_every", 3600)) is not None \
            and _number(data.get("mix_run", 600)) >= _number(data.get("mix_every", 3600)):
        return {"mix_every": "The fan must run less often than it runs for: make Once every longer than Run the fan for."}
    controls = data.get("visible_controls")
    if controls is not None and (
        not isinstance(controls, (list, tuple)) or any(c not in CONTROLS for c in controls)
    ):
        return {"visible_controls": "Choose controls from the list."}
    return {}


def _follow_problem(data: dict[str, Any], rooms: dict[str, Room] | None,
                    room_id: str | None) -> str | None:
    follow = data.get("follow")
    if follow is None:
        return None
    if data.get("temperature_sensor") or data.get("extra_sensors"):
        return "A room with its own sensor follows nobody. Remove its sensors first, or choose Don't follow."
    if not isinstance(follow, str) or follow == room_id:
        return "Choose another room to follow."
    if rooms is None:
        return None
    leader = rooms.get(follow)
    if leader is None:
        return "That room is not here any more. Choose another room to follow."
    if not leader.temperature_sensor:
        return f"{leader.name} has no sensor of its own. Choose a room with a sensor to follow."
    return None


def _areas_problem(data: dict[str, Any], rooms: dict[str, Room] | None, room_id: str | None,
                   known_areas: dict[str, str] | None) -> str | None:
    """What is wrong with the room's areas. `known_areas` is Home Assistant's (id to
    name); without it only the shape is judged."""
    areas = data.get("areas")
    if areas is None:
        return None
    if not isinstance(areas, (list, tuple)) or not all(isinstance(a, str) and a for a in areas):
        return "Choose each area from the list."
    if len(set(areas)) != len(areas):
        return "Each area can be added once."
    names = known_areas or {}
    if known_areas is not None:
        for area in areas:
            if area not in known_areas:
                return "That area is not in Home Assistant any more. Choose another, or add it in Home Assistant."
    for other in (rooms or {}).values():
        if other.id == room_id:
            continue
        for area in areas:
            if area in other.areas:
                return f"{names.get(area, area)} is already in {other.name}. An area belongs to one room only."
    return None


def room_refusal(
    data: dict[str, Any], *, own_entity_ids: set[str],
    rooms: dict[str, Room] | None = None, room_id: str | None = None,
    known_areas: dict[str, str] | None = None,
) -> tuple[str, str] | None:
    """The first thing wrong with a room, as (field, sentence), or None.

    `rooms` (id to room) and `room_id` (this room's, None for a new one) let a
    room that follows another be checked against the house, and its areas
    against the other rooms'. `known_areas` (id to name) are Home Assistant's.
    """
    words = _areas_problem(data, rooms, room_id, known_areas)
    if words:
        return "areas", words
    words = _follow_problem(data, rooms, room_id)
    if words:
        return "follow", words
    problems = room_problems(data, own_entity_ids=own_entity_ids)
    for field, key in problems.items():
        words = PROBLEM_TEXT.get((field, key), "This cannot be saved.")
        return PROBLEM_FIELD.get(field, field), words
    for field, words in room_setting_problems(data).items():
        return field, words
    return None


def _plain(name: str) -> str:
    """A name as compared with an area's: no "Thermostat", case and spacing ignored."""
    words = str(name or "").replace("_", " ").lower().split()
    return " ".join(w for w in words if w != "thermostat")


def suggest_areas(rooms: list[Room] | tuple[Room, ...], areas: dict[str, str],
                  sensor_areas: dict[str, str]) -> dict[str, list[str]]:
    """Areas to offer each room that has none yet, room id to area ids.

    An area whose name is the room's (ignoring "Thermostat"; a room named
    "Living room / kitchen" is each part), or the area its temperature sensor
    is in. Only areas no room has, and each to one room: the first to claim it.
    Offered, never saved: the owner saves them, or does not.
    """
    taken = {area for room in rooms for area in room.areas}
    by_name: dict[str, str] = {}
    for area_id, name in areas.items():
        by_name.setdefault(_plain(name), area_id)
    out: dict[str, list[str]] = {}
    for room in rooms:
        if room.areas:
            continue
        found: list[str] = []
        parts = [_plain(p) for p in str(room.name or "").split("/")]
        for part in [_plain(room.name), *parts]:
            area = by_name.get(part)
            if area and area not in taken and area not in found:
                found.append(area)
        sensor_area = sensor_areas.get(room.temperature_sensor or "")
        if sensor_area in areas and sensor_area not in taken and sensor_area not in found:
            found.append(sensor_area)
        if found:
            out[room.id] = found
            taken.update(found)
    return out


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
    return forecast_refusal(data)


FORECAST_PARTS = ("suggest", "act")


def forecast_refusal(data: dict[str, Any]) -> tuple[str, str] | None:
    """The first thing wrong with the forecast's settings, as (field, sentence)."""
    for field, key in (("enabled", "forecast_enabled"),):
        for name in (field, key):
            if name in data and not isinstance(data[name], bool):
                return name, "Use the forecast must be on or off."
    for field, key in (("early_start", "forecast_early_start"), ("boiler_flow", "forecast_boiler_flow")):
        for name in (field, key):
            if name in data and data[name] not in FORECAST_PARTS:
                return name, "Choose Suggest only or Act on its own."
    return None
