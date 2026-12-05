"""Mix the air with the air conditioner's fan.

Pure: no Home Assistant. Warm air gathers under the ceiling; the unit's fan alone, with no
heating or cooling, stirs it back down for a few minutes at a time. A run starts once
every `every_s` while it may, lasts `run_s`, and stops early the moment it may not:

- a window or door is open,
- quiet hours,
- the room is not heating (or, set to all day, out of the heating season),
- the unit is busy: Room Thermostat heats or cools with it, or someone set it by hand,
  and for an hour after anyone changed it by hand.

It never turns heating or cooling on. See the hub design 2026-12-05-air-mixing.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, replace
from typing import Any

HAND_HOLD_S = 3600.0  # after the unit was changed by hand
OWN_GRACE_S = 20.0  # a change this soon after our own command is ours


@dataclass(frozen=True)
class MixSettings:
    run_s: float = 600.0
    every_s: float = 3600.0
    when: str = "heating"  # heating | always
    quiet_from: str = "23:00"
    quiet_to: str = "07:00"
    fan: str | None = None


@dataclass(frozen=True)
class MixState:
    until: float | None = None  # a run is on until this
    last_start: float | None = None
    fan_before: str | None = None  # the fan speed to give back after the run
    hand_at: float | None = None  # when the unit was last changed by hand

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, d: Any) -> MixState:
        if not isinstance(d, dict):
            return cls()
        out = {}
        for k in ("until", "last_start", "hand_at"):
            v = d.get(k)
            out[k] = float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None
        fb = d.get("fan_before")
        out["fan_before"] = fb if isinstance(fb, str) else None
        return cls(**out)


def minutes(hhmm: str) -> int | None:
    try:
        h, m = hhmm.split(":")
        h, m = int(h), int(m)
    except (AttributeError, ValueError):
        return None
    return h * 60 + m if 0 <= h < 24 and 0 <= m < 60 else None


def quiet(settings: MixSettings, minute_of_day: int) -> bool:
    a, b = minutes(settings.quiet_from), minutes(settings.quiet_to)
    if a is None or b is None or a == b:
        return False
    return a <= minute_of_day < b if a < b else minute_of_day >= a or minute_of_day < b


@dataclass(frozen=True)
class Situation:
    window_open: bool
    heating: bool  # the radiators or the floor are on now
    season: bool  # the heating season, and the room set to heat
    unit_free: bool  # Room Thermostat does not heat or cool with the unit
    unit_mode: str | None  # the unit's own hvac mode now
    unit_changed_at: float | None  # when the unit's mode last changed
    own_at: float | None  # when Room Thermostat last commanded the unit


def noticed_hand(state: MixState, s: Situation) -> MixState:
    """A change of the unit's mode that did not follow a command of ours was made by hand."""
    at = s.unit_changed_at
    if at is None or (s.own_at is not None and at <= s.own_at + OWN_GRACE_S):
        return state
    if state.hand_at is not None and at <= state.hand_at:
        return state
    if state.until is not None and s.unit_mode == "fan_only":
        return state  # the run we started
    return replace(state, hand_at=at)


def why_not(settings: MixSettings, state: MixState, s: Situation, now: float, minute_of_day: int) -> str | None:
    """Why a run may not happen now, in a few words; None when it may."""
    if s.window_open:
        return "window open"
    if quiet(settings, minute_of_day):
        return "quiet hours"
    if settings.when == "always" and not s.season:
        return "out of the heating season"
    if settings.when != "always" and not s.heating:
        return "not heating"
    if not s.unit_free:
        return "the air conditioner heats or cools"
    if state.hand_at is not None and now - state.hand_at < HAND_HOLD_S:
        return "changed by hand"
    if s.unit_mode not in ("off", "fan_only", None) or (s.unit_mode == "fan_only" and state.until is None):
        return "the air conditioner is in use"
    return None


def step(settings: MixSettings, state: MixState, s: Situation, now: float, minute_of_day: int) -> tuple[MixState, str | None, str | None]:
    """The new state, what to do ("start" | "stop" | "let_go" | None) and why not, if it may not run."""
    state = noticed_hand(state, s)
    reason = why_not(settings, state, s, now, minute_of_day)
    if state.until is not None:
        taken = s.unit_mode not in ("fan_only", None) and (state.last_start is None or now - state.last_start > OWN_GRACE_S)
        if reason == "changed by hand" or taken:
            # Someone (or Room Thermostat's heating) took the unit over: leave it alone.
            return replace(state, until=None, fan_before=None), "let_go", reason
        if reason is not None or now >= state.until:
            return replace(state, until=None), "stop", reason
        return state, None, None
    if reason is None and (state.last_start is None or now - state.last_start >= settings.every_s):
        return replace(state, until=now + settings.run_s, last_start=now), "start", None
    return state, None, reason


def next_start(settings: MixSettings, state: MixState) -> float | None:
    if state.until is not None or state.last_start is None:
        return None
    return state.last_start + settings.every_s
