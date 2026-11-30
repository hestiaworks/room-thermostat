"""The forecast's arithmetic (House · Weather · Forecast). Pure: no Home Assistant, no clock.

What the house learned is the day log (days.py): one row per day with the
outside average and the hours each room heated. From it:

- Ready: at least 30 heating days with the outside recorded, whose daily
  averages span at least 10 °C. A heating day is one where the rooms heated
  more than a quarter of an hour on average. Until then: collecting.
- Model: per room, heating hours a day against the day's average outside, a
  straight line by least squares over that room's heating days, and how much
  more a windy day (≥ 7 m/s) heated than the line said (figures.py's rule).
  An hour of the forecast is a 24th of what a whole day that cold needs, between
  none and the whole hour. Tomorrow is the sum over its hours, averaged over
  the rooms.
- Start warming earlier: a room whose next scheduled change raises its target
  starts it `rise ÷ rate` early (the rise from the room's measured temperature;
  none within 0.3 °C), the rate being its median heating rate slowed
  by 3 % for each 1 °C the forecast at the change is colder than the week the
  rate was measured in (between half and one and a half times as fast).
  Rounded up to 5 minutes, at most 3 hours, and only when it is 10 minutes or more.
- Boiler flow before a cold night: when the coldest forecast hour in the next
  12 hours is colder than the coldest of the last seven nights (the nights the
  boiler's flow was last proven on), 1 °C more flow for each 2 °C colder, +1 °C
  for wind of 7 m/s or more during the cold spell, at most +6 °C and never
  above 75 °C; from 3 hours before the spell until it ends.
"""

from __future__ import annotations

import math
from typing import Any

from .figures import HEATING_DAY_H, MIN_HEATING_DAYS, WINDY_MS, _effect, _line

NEED_DAYS = 30
SPREAD_NEED = 10.0
HOURS = 48
# Start warming earlier.
MAX_LEAD_MIN = 180
MIN_LEAD_MIN = 10
LEAD_STEP_MIN = 5
SLOWER_PER_C = 0.03
# Already this close to the next target: no early start.
NEAR_C = 0.3
RATE_FACTOR = (0.5, 1.5)
# Boiler flow before a cold night.
LOOK_AHEAD_H = 12
FLOW_LEAD_H = 3
DEGREES_PER_STEP = 2.0
WIND_BONUS = 1
MAX_RAISE = 6
MAX_FLOW = 75.0
RECENT_NIGHTS = 7

_H = 3600.0


def _mean(values) -> float | None:
    values = [v for v in values if v is not None]
    return sum(values) / len(values) if values else None


def house_heat(row: dict[str, Any], rooms: list[str] | None = None) -> float | None:
    """A day's heating hours, averaged over the rooms that recorded any (or over `rooms`)."""
    got = row.get("rooms") or {}
    keys = rooms if rooms is not None else list(got)
    return _mean((got.get(k) or {}).get("ran") for k in keys)


def _heating_days(days: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [d for d in days if d.get("out") is not None and (house_heat(d) or 0.0) > HEATING_DAY_H]


def progress(days: list[dict[str, Any]]) -> dict[str, Any]:
    """How far collecting has come: heating days, and the outside they cover."""
    heating = _heating_days(days)
    outs = [d["out"] for d in heating]
    low = round(min(outs), 1) if outs else None
    high = round(max(outs), 1) if outs else None
    spread = round(high - low, 1) if outs else None
    return {"days": len(heating), "need": NEED_DAYS, "low": low, "high": high, "spread": spread,
            "spread_need": SPREAD_NEED,
            "ready": len(heating) >= NEED_DAYS and spread is not None and spread >= SPREAD_NEED}


def fit(days: list[dict[str, Any]], room_ids: list[str]) -> list[dict[str, Any]]:
    """Per room: hours a day = a + b × outside, and the windy-day change in %. Rooms it cannot say are left out."""
    models = []
    for room_id in room_ids:
        rows = []
        for d in days:
            ran = ((d.get("rooms") or {}).get(room_id) or {}).get("ran")
            if d.get("out") is not None and ran is not None and ran > HEATING_DAY_H:
                rows.append({"out": d["out"], "heat": ran, "wind": d.get("wind")})
        if len(rows) < MIN_HEATING_DAYS:
            continue
        line = _line([(r["out"], r["heat"]) for r in rows])
        if line is None or line[1] >= 0:
            continue
        windy = _effect(rows, "heat", line, lambda r: None if r.get("wind") is None else r["wind"] >= WINDY_MS)
        models.append({"room_id": room_id, "a": line[0], "b": line[1], "windy": (windy or {}).get("pct") or 0})
    return models


def hour_heat(model: dict[str, Any], outside: float, wind: float | None) -> float:
    """The share of one hour the room heats at that outside temperature and wind."""
    hours = max(0.0, model["a"] + model["b"] * outside) / 24.0
    if wind is not None and wind >= WINDY_MS and model.get("windy"):
        hours *= 1 + model["windy"] / 100.0
    return min(1.0, max(0.0, hours))


def predict(models: list[dict[str, Any]], hours: list[dict[str, Any]]) -> list[float | None]:
    """Each forecast hour's heating, averaged over the modelled rooms (None with no model)."""
    if not models:
        return [None] * len(hours)
    return [sum(hour_heat(m, h["outside"], h.get("wind")) for m in models) / len(models) for h in hours]


def day_total(hours: list[dict[str, Any]], heat: list[float | None], start: float, end: float) -> float | None:
    """Hours of heating per room over a day. A day the forecast covers for under half is not known."""
    inside = [x for h, x in zip(hours, heat) if start <= h["t"] < end and x is not None]
    whole = (end - start) / _H
    if not inside or len(inside) < whole / 2:
        return None
    return round(sum(inside) * whole / len(inside), 1)


def coldest(hours: list[dict[str, Any]]) -> dict[str, float] | None:
    if not hours:
        return None
    h = min(hours, key=lambda x: x["outside"])
    return {"t": h["t"], "temp": h["outside"]}


def _at(hours: list[dict[str, Any]], t: float) -> dict[str, Any] | None:
    """The forecast hour that holds at t."""
    for h in hours:
        if h["t"] <= t < h["t"] + _H:
            return h
    return None


# ---- start warming earlier ---------------------------------------------------------------------------


def adjusted_rate(rate: float, rate_out: float | None, outside: float | None) -> float:
    """The heating rate at another outside temperature: 3 % slower for each 1 °C colder."""
    if rate_out is None or outside is None:
        return rate
    factor = 1.0 - SLOWER_PER_C * (rate_out - outside)
    return rate * min(RATE_FACTOR[1], max(RATE_FACTOR[0], factor))


def lead_minutes(rise: float, rate: float | None, rate_out: float | None, outside: float | None) -> int | None:
    if rate is None or rate <= 0 or rise <= 0:
        return None
    minutes = rise / adjusted_rate(rate, rate_out, outside) * 60.0
    if minutes < MIN_LEAD_MIN:
        return None
    rounded = math.ceil(minutes / LEAD_STEP_MIN - 1e-6) * LEAD_STEP_MIN
    return int(min(MAX_LEAD_MIN, rounded))


def early_starts(rooms: list[dict[str, Any]], hours: list[dict[str, Any]], now: float) -> list[dict[str, Any]]:
    """For each room ({room_id, room, now_temp, measured, next_temp, change_at, rate, rate_out}), when to
    start its next change.

    Only a change that raises the scheduled target, still ahead, inside the
    forecast; the rise is from the measured temperature, and a room within
    0.3 °C of the next target needs none.
    """
    out = []
    for r in rooms:
        measured = r.get("measured")
        hour = _at(hours, r["change_at"])
        if r["next_temp"] <= r["now_temp"] or measured is None or r["change_at"] <= now or hour is None:
            continue
        # From what the room measures, so a short setback it has not cooled into is kept.
        rise = r["next_temp"] - measured
        if rise <= NEAR_C:
            continue
        lead = lead_minutes(rise, r.get("rate"), r.get("rate_out"), hour["outside"])
        if lead is None:
            continue
        out.append({
            "room_id": r["room_id"], "room": r["room"], "change_at": r["change_at"],
            "start_at": r["change_at"] - lead * 60.0,
            "rate": round(adjusted_rate(r["rate"], r.get("rate_out"), hour["outside"]), 2),
            "outside": hour["outside"], "lead_min": lead, "temp": r["next_temp"],
        })
    return out


# ---- boiler flow before a cold night -------------------------------------------------------------------


def recent_low(rows: list[dict[str, Any]]) -> float | None:
    """The coldest of the last seven kept nights."""
    last = sorted(rows, key=lambda r: r["date"])[-RECENT_NIGHTS:]
    return min((r["out_min"] for r in last if r.get("out_min") is not None), default=None)


def flow_suggestion(hours: list[dict[str, Any]], now: float, recent_low: float | None,
                    from_flow: float | None) -> dict[str, Any] | None:
    if recent_low is None or from_flow is None or not hours:
        return None
    ahead = [h for h in hours if now - _H < h["t"] <= now + LOOK_AHEAD_H * _H]
    if not ahead:
        return None
    cold = min(ahead, key=lambda h: h["outside"])
    if cold["outside"] >= recent_low:
        return None
    # The cold spell: the run of hours around the coldest colder than recent nights.
    ordered = sorted(hours, key=lambda h: h["t"])
    i = ordered.index(cold)
    first = i
    while first > 0 and ordered[first - 1]["outside"] < recent_low:
        first -= 1
    last = i
    while last + 1 < len(ordered) and ordered[last + 1]["outside"] < recent_low:
        last += 1
    spell = ordered[first:last + 1]
    wind = max((h["wind"] for h in spell if h.get("wind") is not None), default=None)
    steps = int((recent_low - cold["outside"]) // DEGREES_PER_STEP)
    if wind is not None and wind >= WINDY_MS:
        steps += WIND_BONUS
    steps = min(MAX_RAISE, steps)
    if steps <= 0:
        return None
    return {
        "from_flow": from_flow, "to_flow": min(MAX_FLOW, from_flow + steps), "raise": steps,
        "start": spell[0]["t"] - FLOW_LEAD_H * _H, "end": spell[-1]["t"] + _H,
        "coldest": cold["outside"], "coldest_at": cold["t"], "wind": wind, "recent_low": recent_low,
    }
