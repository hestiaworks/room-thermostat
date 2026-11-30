"""What is wrong in a room, in words.

Each room's problem sensor carries these, and the page lists them (Problems on
the Rooms list, Diagnostics on a room). Titles name no room: the page adds it
where rooms are mixed. Pure: no Home Assistant.

- The temperature sensor is gone (unavailable, unknown, missing) for 5 min, or
  has not reported for 90 min: critical. Many battery sensors report only about
  once an hour, so 90 min is "missed a report", not "slow".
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


def _sensor(reading: Reading | None, now: float) -> Problem | None:
    blind = ("No reading, so the room cannot tell how warm it is. Until the sensor reports, its heating "
             "runs 10 min in every hour so nothing can freeze. Check the sensor's battery or connection.")
    if reading is None:
        return Problem("sensor_silent", "critical", "Temperature sensor not found", blind)
    if _gone(reading.state):
        gone_for = now - reading.last_changed
        if gone_for < GONE_S:
            return None
        return Problem("sensor_silent", "critical", f"Temperature sensor not reporting for {dur(gone_for)}",
                       blind, since=reading.last_changed)
    quiet = now - reading.last_reported
    if quiet >= SILENT_S:
        return Problem("sensor_silent", "critical", f"Temperature sensor silent for {dur(quiet)}",
                       "The room is still controlled on its last reading, which may no longer be true. "
                       "Check the sensor's battery.", since=reading.last_reported)
    return None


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


def room_problems(reading: Reading | None, devices: list[Device], humidity: list[Problem],
                  now: float) -> list[Problem]:
    out = [p for p in (_sensor(reading, now), *(_device(d, now) for d in devices)) if p]
    return sorted(out + humidity, key=lambda p: _RANK[p.severity])
