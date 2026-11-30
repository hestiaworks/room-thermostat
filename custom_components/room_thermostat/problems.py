"""What is wrong in a room, in words.

Each room's problem sensor carries these, and the page lists them (Problems on
the Rooms list, Diagnostics on a room). Titles name no room: the page adds it
where rooms are mixed. Pure: no Home Assistant.

- The temperature sensor is gone (unavailable, unknown, missing) for 5 min, or
  has not reported for the room's silent limit (90 min unless set): critical.
  Many battery sensors report only about once an hour, so 90 min is "missed a
  report", not "slow". With several sensors, one gone or silent is a warning
  (it is left out of the average); all of them is critical. A room with no
  sensor that follows another has none to lose.
- A window or door open past the room's pause delay: info.
- A heater or the air conditioner unavailable for 5 min: warning.
- Humidity above 70 % or below 35 % for 3 h or more in one stretch within the
  last 24 h: info.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

GONE_S = 300.0
SILENT_S = 90 * 60.0
SPELL_S = 3 * 3600.0
WET, DRY = 70.0, 35.0
_RANK = {"critical": 0, "warning": 1, "info": 2}


@dataclass(frozen=True)
class Problem:
    key: str
    severity: str  # critical | warning | info
    title: str
    detail: str
    since: float | None = None
    when: str | None = None


@dataclass(frozen=True)
class Reading:
    """The temperature sensor's state as Home Assistant has it."""

    state: str
    last_changed: float
    last_reported: float
    entity_id: str = ""


@dataclass(frozen=True)
class WindowState:
    """A window or door contact: on is open."""

    entity_id: str
    state: str
    last_changed: float


@dataclass(frozen=True)
class Device:
    entity_id: str
    name: str
    kind: str  # heater | cooler
    state: str
    last_changed: float


def dur(seconds: float) -> str:
    minutes = int(seconds // 60)
    h, m = divmod(minutes, 60)
    if not h:
        return f"{m} min"
    return f"{h} h" if not m else f"{h} h {m} min"


def _gone(state: str) -> bool:
    return state in ("unavailable", "unknown", "")


BLIND = ("No reading, so the room cannot tell how warm it is. Until a sensor reports, its heating "
         "runs 10 min in every hour so nothing can freeze. Check the sensor's battery or connection.")


def _sensor(reading: Reading | None, now: float, stale: float = SILENT_S) -> Problem | None:
    blind = BLIND
    if reading is None:
        return Problem("sensor_silent", "critical", "Temperature sensor not found", blind)
    if _gone(reading.state):
        gone_for = now - reading.last_changed
        if gone_for < GONE_S:
            return None
        return Problem("sensor_silent", "critical", f"Temperature sensor not reporting for {dur(gone_for)}",
                       blind, since=reading.last_changed)
    quiet = now - reading.last_reported
    if quiet >= stale:
        return Problem("sensor_silent", "critical", f"Temperature sensor silent for {dur(quiet)}",
                       blind, since=reading.last_reported)
    return None


def _bad_since(reading: Reading, now: float, stale: float) -> tuple[str, float] | None:
    """('not reporting' | 'silent', since) for a sensor the average leaves out, else None."""
    if _gone(reading.state):
        return ("not reporting", reading.last_changed) if now - reading.last_changed >= GONE_S else None
    return ("silent", reading.last_reported) if now - reading.last_reported >= stale else None


def _sensors(readings: list[Reading], now: float, stale: float) -> list[Problem]:
    bad = [(i, r, _bad_since(r, now, stale)) for i, r in enumerate(readings)]
    if all(b for _i, _r, b in bad):
        since = max(b[1] for _i, _r, b in bad)
        return [Problem("sensor_silent", "critical", f"No temperature reading for {dur(now - since)}",
                        BLIND, since=since)]
    good = ", ".join(r.entity_id for _i, r, b in bad if not b)
    return [Problem(f"sensor_silent:{r.entity_id}", "warning", f"Sensor {i + 1} {b[0]} for {dur(now - b[1])}",
                    f"Left out of the average until it reports again. The room runs on {good}. "
                    "Check the sensor's battery.", since=b[1])
            for i, r, b in bad if b]


def _window(windows: list[WindowState], delay: float, now: float, paused: str | None,
            frost: float) -> Problem | None:
    opened = [w for w in windows if w.state == "on"]
    if not opened:
        return None
    first = min(opened, key=lambda w: w.last_changed)
    open_for = now - first.last_changed
    if open_for < delay:
        return None
    what = "Door" if "door" in first.entity_id else "Window"
    title = f"{what} open {dur(open_for)}" + (f" · {paused} paused" if paused else "")
    return Problem("window", "info", title,
                   f"Resumes when it closes. Frost protection still applies below {frost:g} °C.",
                   since=first.last_changed)


def _device(device: Device, now: float) -> Problem | None:
    # "unknown" is a valve that cannot report its position, not a lost one.
    if device.state != "unavailable" or now - device.last_changed < GONE_S:
        return None
    what = "the air conditioner" if device.kind == "cooler" else "it"
    return Problem(f"device:{device.entity_id}", "warning", f"{device.name} not responding",
                   f"Room Thermostat cannot control {what} until it is back. Check its power or battery.",
                   since=device.last_changed)


def longest_spell(points: list[tuple[float, float | None]], start: float, end: float,
                  inside: Callable[[float], bool]) -> tuple[float, float] | None:
    """The longest stretch in [start, end] where the value stays inside. None breaks a stretch."""
    best: tuple[float, float] | None = None
    began: float | None = None
    for i, (t, v) in enumerate(points):
        t = max(t, start)
        if v is not None and inside(v):
            if began is None:
                began = t
        elif began is not None:
            if best is None or t - began > best[1] - best[0]:
                best = (began, t)
            began = None
    if began is not None and (best is None or end - began > best[1] - best[0]):
        best = (began, end)
    return best


def humidity_problems(points: list[tuple[float, float | None]], start: float, end: float,
                      when: Callable[[float, float], str]) -> list[Problem]:
    out = []
    wet = longest_spell(points, start, end, lambda v: v > WET)
    if wet and wet[1] - wet[0] >= SPELL_S:
        out.append(Problem(
            "humidity_high", "info", f"Humidity above 70 % for {dur(wet[1] - wet[0])}",
            "Moisture condenses on cold walls and windows at this level, and mould can start if it happens "
            "most days. Ventilate or run the extractor fan longer.", since=wet[0], when=when(*wet)))
    dry = longest_spell(points, start, end, lambda v: v < DRY)
    if dry and dry[1] - dry[0] >= SPELL_S:
        out.append(Problem(
            "humidity_low", "info", f"Humidity below 35 % for {dur(dry[1] - dry[0])}",
            "Dry air: static, dry eyes and throat. Common in winter when cold outside air is heated.",
            since=dry[0], when=when(*dry)))
    return out


def room_problems(reading: Reading | list[Reading] | None, devices: list[Device], humidity: list[Problem],
                  now: float, *, stale: float = SILENT_S, follows: bool = False,
                  windows: list[WindowState] | None = None, window_delay: float = 60.0,
                  paused: str | None = None, frost: float = 5.0, leader_blind: str | None = None,
                  floor_unlinked: bool = False) -> list[Problem]:
    """Every problem in a room, worst first.

    `reading` is the one sensor, or the list of them; an empty list is a room
    with no sensor, which is a problem unless it `follows` another room.
    `paused` is what an open window stops ("heating", "cooling"), or None.
    `leader_blind` names the followed room while it has no reading;
    `floor_unlinked` is a floor room while Underfloor heating is not linked.
    """
    extra = []
    if floor_unlinked:
        extra.append(Problem(
            "floor_unlinked", "warning",
            "Heated by Underfloor heating, but Underfloor heating is not linked — no loop opens",
            "Link Underfloor heating on its page, or take the floor out of this room's heat sources."))
    if isinstance(reading, list):
        if not reading and follows and leader_blind:
            sensor = [Problem(
                "follow_blind", "warning", f"{leader_blind} has no reading — this room is warmed 10 min in every hour",
                f"This room heats when {leader_blind} calls for heat, and {leader_blind} cannot tell how warm it is. "
                "Until it can, this room's heating runs 10 min in every hour so nothing can freeze.")]
        elif not reading:
            sensor = [] if follows else [p for p in (_sensor(None, now),) if p]
        elif len(reading) == 1:
            sensor = [p for p in (_sensor(reading[0], now, stale),) if p]
        else:
            sensor = _sensors(reading, now, stale)
    else:
        sensor = [p for p in (_sensor(reading, now, stale),) if p]
    window = _window(windows or [], window_delay, now, paused, frost)
    out = sensor + extra + [p for p in (*(_device(d, now) for d in devices), window) if p]
    return sorted(out + humidity, key=lambda p: _RANK[p.severity])
