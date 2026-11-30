"""A room's schedule: what it asks for now, and when it next changes.

A schedule is `{on, every_day, weekdays, weekend}`; each list holds periods
`{from: "HH:MM", temp}`. Every day uses `weekdays` for all seven days. The
target is the temperature of the latest period that has started, carried over
from the day before until the first one of the day. Pure: no Home Assistant.
"""

from __future__ import annotations

import math
from datetime import datetime, time, timedelta, timezone
from typing import Any

EMPTY: dict[str, Any] = {"on": False, "every_day": True, "weekdays": [], "weekend": []}
LOW, HIGH = 5.0, 30.0


def _clock(value: object) -> time | None:
    if not isinstance(value, str) or len(value) != 5 or value[2] != ":":
        return None
    try:
        h, m = int(value[:2]), int(value[3:])
    except ValueError:
        return None
    return time(h, m) if 0 <= h <= 23 and 0 <= m <= 59 else None


def _list(schedule: dict[str, Any], day: datetime) -> list[tuple[time, float]]:
    key = "weekdays" if schedule.get("every_day", True) or day.weekday() < 5 else "weekend"
    out = [(_clock(p.get("from")), float(p.get("temp"))) for p in schedule.get(key) or []]
    return sorted((t, v) for t, v in out if t is not None)


def _exists(wall: datetime) -> bool:
    """Whether a wall-clock time happens at all (not inside a skipped hour)."""
    back = wall.astimezone(timezone.utc).astimezone(wall.tzinfo)
    return back.replace(tzinfo=None) == wall.replace(tzinfo=None)


def _at(day: datetime, t: time) -> datetime:
    """The period's start on that day, by the wall clock.

    In a repeated hour it is the first pass (fold 0), so it starts once; in a
    skipped hour it is the first minute that exists after it.
    """
    wall = day.replace(hour=t.hour, minute=t.minute, second=0, microsecond=0, fold=0)
    for _ in range(24 * 60):
        if _exists(wall):
            return wall
        wall += timedelta(minutes=1)
    return wall


def _ts(moment: datetime) -> float:
    """Absolute time: datetimes sharing a zone compare by the wall clock and
    ignore fold, which is wrong inside a repeated hour."""
    return moment.timestamp()


def current(schedule: dict[str, Any] | None, now: datetime) -> tuple[float, datetime] | None:
    """(temperature, when that period started), or None with no schedule."""
    if not schedule or not schedule.get("on"):
        return None
    for back in range(8):
        day = now - timedelta(days=back)
        started = [(t, v) for t, v in _list(schedule, day) if back or _ts(_at(day, t)) <= _ts(now)]
        if started:
            t, v = started[-1]
            return v, _at(day, t)
    return None


def next_change(schedule: dict[str, Any] | None, now: datetime) -> tuple[datetime, float] | None:
    if not schedule or not schedule.get("on"):
        return None
    for ahead in range(8):
        day = now + timedelta(days=ahead)
        for t, v in _list(schedule, day):
            if _ts(_at(day, t)) > _ts(now):
                return _at(day, t), v
    return None


def schedule_problem(schedule: object) -> str | None:
    """Why a schedule cannot be saved, as a sentence; None if it can."""
    if not isinstance(schedule, dict) or not all(
            isinstance(schedule.get(k, []), list) for k in ("weekdays", "weekend")):
        return "The schedule could not be read."
    if not all(isinstance(schedule.get(k, d), bool) for k, d in (("on", False), ("every_day", True))):
        return "The schedule could not be read."
    used = ["weekdays"] if schedule.get("every_day", True) else ["weekdays", "weekend"]
    for key in ("weekdays", "weekend"):
        seen: set[time] = set()
        for period in schedule.get(key) or []:
            if not isinstance(period, dict):
                return "The schedule could not be read."
            t = _clock(period.get("from"))
            if t is None:
                return "Times are written as HH:MM, from 00:00 to 23:59."
            if t in seen:
                return f"Two periods start at {t:%H:%M}. Give each its own time."
            seen.add(t)
            temp = period.get("temp")
            if isinstance(temp, bool) or not isinstance(temp, (int, float)) or not math.isfinite(temp) \
                    or not LOW <= temp <= HIGH:
                return "A period's target must be between 5 and 30 °C."
    if schedule.get("on"):
        for key in used:
            if not schedule.get(key):
                if len(used) == 1:
                    return "Add at least one period."
                which = "Mon–Fri" if key == "weekdays" else "Sat–Sun"
                return f"Add at least one period for {which}, or choose Every day."
    return None
