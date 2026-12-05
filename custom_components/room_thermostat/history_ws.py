"""The commands behind House · History, Room · History and House · Weather.

Everything comes from the recorder: exact states while it still has them, the
day log (days.py) and long-term statistics before that. Nothing is filled in:
a figure the record cannot give is None, and the page says so.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.util import dt as dt_util

from . import history
from .const import DOMAIN
from .days import KEEP_DAYS, DayLog, async_rows_from_states, bounds, sources
from .figures import (
    cooling_rate,
    heating_rate,
    overshoot,
    room_effects,
    room_figures,
    room_sample,
    weather_effects,
    weather_sample,
)
from .problems import DRY, SPELL_S, WET, longest_spell

SPANS = {"24h": 86_400, "7d": 604_800, "30d": 2_592_000}
BUCKETS = {"24h": 96, "7d": 168, "30d": 120}
WEATHER_DAYS = {"7d": 7, "30d": 30, "90d": 90}
# Last year, on the same weekday.
YEAR_S = 364 * 86_400
RATE_WINDOW_S = 7 * 86_400


def _store(hass: HomeAssistant):
    store = hass.data.get(DOMAIN, {}).get("store")
    if store is None:
        raise ValueError("Room Thermostat is not set up")
    return store


def _log(hass: HomeAssistant) -> DayLog | None:
    return hass.data.get(DOMAIN, {}).get("days")


def _local_date(ts: float) -> date:
    return dt_util.as_local(datetime.fromtimestamp(ts, timezone.utc)).date()


def _buckets_for(seconds: float) -> int:
    return 96 if seconds <= 2 * 86_400 else min(180, max(24, int(seconds // 3600)))


def _custom_window(connection, msg, now: float) -> tuple[float, float] | None:
    """A custom range: an hour or more, starting within the last 400 days, ending no later than now.
    None, with the refusal sent, when it is not one."""
    start, end = msg.get("start"), min(msg.get("end") or now, now)
    if start is None or end - start < 3600:
        connection.send_error(msg["id"], "invalid:start", "Pick a start before the end.")
        return None
    if start < now - KEEP_DAYS * 86400:
        connection.send_error(msg["id"], "invalid:start", f"Pick a start within the last {KEEP_DAYS} days.")
        return None
    return start, end


_CUSTOM = {
    vol.Optional("start"): vol.Coerce(float),
    vol.Optional("end"): vol.Coerce(float),
}

_COMPARE = {
    vol.Optional("compare"): vol.Any(None, vol.In(["previous", "last_year", "custom"])),
    vol.Optional("compare_start"): vol.Coerce(float),
    vol.Optional("compare_end"): vol.Coerce(float),
}


def _compare_window(connection, msg, start: float, end: float, now: float) -> tuple[float, float] | None:
    """The earlier window a comparison covers: the period before, the same weeks last year, or one
    picked (an hour or more, within the last 400 days, ended by now). None, with the refusal sent,
    when a picked one is not one."""
    if msg["compare"] != "custom":
        shift = (end - start) if msg["compare"] == "previous" else YEAR_S
        return start - shift, end - shift
    c_start, c_end = msg.get("compare_start"), msg.get("compare_end")
    if c_start is None or c_end is None or c_end > now + 60 or c_end - c_start < 3600:
        connection.send_error(msg["id"], "invalid:compare_start", "Pick a comparison of an hour or more that has happened.")
        return None
    if c_start < now - KEEP_DAYS * 86400:
        connection.send_error(msg["id"], "invalid:compare_start", f"Pick a comparison within the last {KEEP_DAYS} days.")
        return None
    return c_start, c_end


def _merge(primary: list, fallback: list) -> list:
    return [p if p is not None else f for p, f in zip(primary, fallback)]


def _outdoor_line(outdoor: str | None, states: dict[str, list], series: dict[str, list],
                  start: float, end: float, count: int) -> list[float | None]:
    """The outside temperature across a window, from the source House · Weather reads.

    A weather entity says its temperature in an attribute once or twice an
    hour and has no long-term statistics, so a plain mean of the readings in
    each bucket leaves most of a day empty and anything past two days blank.
    What it said holds until it says something else; the statistics of an
    outdoor sensor fill whatever the recorder's exact states no longer cover.
    """
    if not outdoor:
        return [None] * count
    held = history.step_bucket(
        [(t, weather_sample(t, outdoor, s, a).temp) for t, s, a in states.get(outdoor, [])], start, end, count)
    return _merge(held, history.bucket(series.get(outdoor, []), start, end, count))


def _spans(flags: list[bool], start: float, end: float) -> list[list[float]]:
    """Runs of true buckets as [from, to] timestamps."""
    width = (end - start) / max(1, len(flags))
    out, first = [], None
    for i, on in enumerate(flags + [False]):
        if on and first is None:
            first = i
        elif not on and first is not None:
            out.append([start + first * width, start + i * width])
            first = None
    return out


async def async_table(hass: HomeAssistant, store, start: float, end: float) -> dict[str, Any]:
    """Each room's figures over a window.

    Exact states when the recorder still has the whole window; otherwise the
    day log, day by day, with days the log does not have read from states if
    they are recent enough. `known` says over how many days below-target is
    known, so a figure from part of the window is never passed off as the whole.
    """
    now = dt_util.utcnow().timestamp()
    horizon = now - history.keep_seconds(hass) + 3600.0
    src = sources(hass, store)
    if start >= horizon:
        states = await history.async_states(hass, [r["climate"] for r in src["rooms"].values()], start, end)
        rooms = {}
        for room_id, room in src["rooms"].items():
            samples = [room_sample(t, s, a) for t, s, a in states.get(room["climate"] or "", [])]
            rooms[room_id] = {**room_figures(samples, start, end), "days": None, "known": None}
        return {"source": "states", "rooms": rooms}

    # Whole days: those whose middle falls inside the window.
    days, day = [], _local_date(start)
    while True:
        a, b = bounds(day)
        if (a + b) / 2 >= end:
            break
        if (a + b) / 2 >= start:
            days.append(day)
        day += timedelta(days=1)
    log = _log(hass)
    kept = {row["date"]: row for row in (log.rows(days[0], days[-1]) if log and days else [])}
    recent = [d for d in days if d.isoformat() not in kept and bounds(d)[0] >= horizon]
    kept.update(await async_rows_from_states(hass, store, recent, until=now))
    rooms = {}
    for room_id in src["rooms"]:
        got = [kept[d.isoformat()]["rooms"].get(room_id) for d in days if d.isoformat() in kept]
        got = [g for g in got if g]
        def pick(key, how):
            values = [g[key] for g in got if g.get(key) is not None]
            return how(values) if values else None
        cold, warm = pick("cold", min), pick("warm", max)
        rooms[room_id] = {
            "cold": cold, "warm": warm,
            "swing": round(warm - cold, 2) if cold is not None and warm is not None else None,
            "ran": pick("ran", sum), "cooled": pick("cooled", sum),
            "below": pick("below", sum), "below_kh": pick("below_kh", sum),
            "days": len(days), "known": sum(1 for g in got if g.get("below") is not None),
            "cold_at": None, "warm_at": None,
        }
    return {"source": "days", "rooms": rooms}


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({
    vol.Required("type"): "room_thermostat/house_history",
    vol.Required("span"): vol.In([*SPANS, "custom"]),
    **_CUSTOM,
    **_COMPARE,
})
async def ws_house_history(hass, connection, msg) -> None:
    """All rooms on one chart with the outside under it, and the per-room table — with a comparison."""
    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return
    now = dt_util.utcnow().timestamp()
    if msg["span"] == "custom":
        window = _custom_window(connection, msg, now)
        if window is None:
            return
        start, end = window
    else:
        end = now
        start = end - SPANS[msg["span"]]
    count = BUCKETS.get(msg["span"]) or _buckets_for(end - start)
    c_window = _compare_window(connection, msg, start, end, now) if msg.get("compare") else None
    if msg.get("compare") and c_window is None:
        return
    src = sources(hass, store)
    wanted = [src["outdoor"], *[r["sensor"] for r in src["rooms"].values()]]
    series = await history.async_series(hass, [w for w in wanted if w], start, end)
    outdoor_states = await history.async_states(hass, [src["outdoor"]], start, end) if src["outdoor"] else {}

    def _bucket(entity_id):
        return history.bucket(series.get(entity_id or "", []), start, end, count)

    compare = None
    if c_window:
        c_start, c_end = c_window
        # The earlier period's lines, on as many buckets as this one's, for the faint lines and "was" values.
        c_series = await history.async_series(hass, [w for w in wanted if w], c_start, c_end)
        c_states = await history.async_states(hass, [src["outdoor"]], c_start, c_end) if src["outdoor"] else {}
        compare = {"kind": msg["compare"], "start": c_start, "end": c_end,
                   **(await async_table(hass, store, c_start, c_end)),
                   "series": {room_id: history.bucket(c_series.get(room["sensor"] or "", []), c_start, c_end, count)
                              for room_id, room in src["rooms"].items()},
                   "outdoor": _outdoor_line(src["outdoor"], c_states, c_series, c_start, c_end, count)}
    connection.send_result(msg["id"], {
        "start": start, "end": end, "buckets": count,
        "outdoor": _outdoor_line(src["outdoor"], outdoor_states, series, start, end, count),
        "rooms": [{"id": room_id, "name": room["name"], "points": _bucket(room["sensor"])}
                  for room_id, room in src["rooms"].items()],
        "table": await async_table(hass, store, start, end),
        "compare": compare,
    })


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({
    vol.Required("type"): "room_thermostat/room_history",
    vol.Required("room_id"): str,
    vol.Required("span"): vol.In([*SPANS, "custom"]),
    **_CUSTOM,
    **_COMPARE,
})
async def ws_room_history(hass, connection, msg) -> None:
    """One room: temperature, target, humidity, when each heat source ran, and how the room heats and cools.

    With `compare`, the same lines and figures for the period before (or the
    same weeks last year), on the same buckets shifted back.
    """
    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return
    room = next((r for r in store.rooms if r.id == msg["room_id"]), None)
    if room is None:
        connection.send_error(msg["id"], "not_found", "No such room.")
        return
    now = dt_util.utcnow().timestamp()
    if msg["span"] == "custom":
        window = _custom_window(connection, msg, now)
        if window is None:
            return
        start, end = window
    else:
        end = now
        start = end - SPANS[msg["span"]]
    count = BUCKETS.get(msg["span"]) or _buckets_for(end - start)
    c_window = _compare_window(connection, msg, start, end, now) if msg.get("compare") else None
    if msg.get("compare") and c_window is None:
        return
    src = sources(hass, store)
    lines = await _room_lines(hass, store, room, src, start, end, count, rates=True)
    compare = None
    if c_window:
        before = await _room_lines(hass, store, room, src, *c_window, count, rates=False)
        compare = {"kind": msg["compare"], "start": c_window[0], "end": c_window[1],
                   **{k: before[k] for k in ("temp", "target", "humidity", "outdoor", "heating", "figures", "ac_ran")}}
    connection.send_result(msg["id"], {"start": start, "end": end, "buckets": count, **lines, "compare": compare})


async def _room_lines(hass, store, room, src, start: float, end: float, count: int, rates: bool) -> dict[str, Any]:
    mine = src["rooms"][room.id]
    now = dt_util.utcnow().timestamp()
    rate_start = min(start, end - RATE_WINDOW_S) if rates else start

    series = await history.async_series(
        hass, [x for x in (room.temperature_sensor, room.humidity_sensor, src["outdoor"], mine["demand"]) if x], start, end)
    heaters = list(room.heaters)
    cooler = room.cooler if room.allow_ac_heat else None
    unit = room.cooler  # 0.25: its fan-only runs are the MIX lane, whether or not it heats
    windows = list(room.windows)
    states = await history.async_states(
        hass, [x for x in dict.fromkeys((mine["climate"], src["outdoor"], room.humidity_sensor, unit, *heaters, *windows)) if x],
        rate_start, end)

    def _bucket(points):
        return history.bucket(points, start, end, count)

    def _held(points):
        return history.step_bucket(points, start, end, count)

    climate = [room_sample(t, s, a) for t, s, a in states.get(mine["climate"] or "", [])]
    temp = _merge(_held([(x.t, x.temp) for x in climate]), _bucket(series.get(room.temperature_sensor or "", [])))
    target = _held([(x.t, x.target if x.allowed else None) for x in climate])
    demand = _bucket(series.get(mine["demand"] or "", []))
    acting = _held([(x.t, 1.0 if x.action == "heating" else 0.0) for x in climate])
    heating = [bool((a or 0) > 0) if a is not None else bool((d or 0) > 0) for a, d in zip(acting, demand)]

    # One lane per kind of heat source, as the canvas draws them: a room with
    # two radiators has one Radiators lane, on whenever either was.
    inverted = set(room.inverted_heaters)
    kinds: dict[str, list[bool]] = {}
    for entity_id in heaters:
        pts = [(t, None if s in ("unavailable", "unknown") else
                1.0 if (s in ("on", "open", "opening")) != (entity_id in inverted) else 0.0)
               for t, s, _a in states.get(entity_id, [])]
        st = hass.states.get(entity_id)
        name = str((st.attributes.get("friendly_name") if st else None) or entity_id)
        kind = "floor" if "under_floor" in entity_id or "floor" in name.lower() else "radiator"
        flags = [bool(v) for v in _held(pts)]
        kinds[kind] = [x or y for x, y in zip(kinds.get(kind, [False] * count), flags)]
    if getattr(room, "floor", False) and "floor" not in kinds:
        kinds["floor"] = heating
    lanes = [{"kind": kind, "spans": _spans(flags, start, end)} for kind, flags in kinds.items()]
    # 0.25: when any window or door was open, and when the unit's fan ran alone (mixing the air).
    if windows:
        open_ = [False] * count
        for w in windows:
            pts = [(t, None if s in ("unavailable", "unknown") else 1.0 if s == "on" else 0.0) for t, s, _a in states.get(w, [])]
            open_ = [x or bool(v) for x, v in zip(open_, _held(pts))]
        lanes.append({"kind": "window", "spans": _spans(open_, start, end)})
    if unit:
        pts = [(t, None if s in ("unavailable", "unknown") else 1.0 if s == "fan_only" else 0.0) for t, s, _a in states.get(unit, [])]
        mixed = [bool(v) for v in _held(pts)]
        if any(mixed) or room.mix_air:
            lanes.append({"kind": "mix", "spans": _spans(mixed, start, end)})
    ac_ran = None
    if cooler:
        pts = [(t, 1.0 if a.get("hvac_action") == "heating" else 0.0) for t, _s, a in states.get(cooler, [])]
        lanes.append({"kind": "ac", "spans": _spans([bool(v) for v in _held(pts)], start, end)})
        ac_ran = 0.0
        ordered = sorted(states.get(cooler, []), key=lambda x: x[0])
        for i, (t, _s, a) in enumerate(ordered):
            t0, t1 = max(t, start), min(ordered[i + 1][0] if i + 1 < len(ordered) else end, end)
            if t1 > t0 and a.get("hvac_action") == "heating":
                ac_ran += (t1 - t0) / 3600.0
        ac_ran = round(ac_ran, 2)

    horizon = now - history.keep_seconds(hass) + 3600.0
    if start >= horizon:
        figures = {**room_figures(climate, start, end), "source": "states"}
    else:
        table = await async_table(hass, store, start, end)
        figures = {**table["rooms"].get(room.id, {}), "source": table["source"]}

    hum = []
    for t, s, _a in states.get(room.humidity_sensor or "", []):
        try:
            hum.append((t, float(s)))
        except (TypeError, ValueError):
            continue
    out: dict[str, Any] = {
        "temp": temp, "target": target,
        "humidity": _bucket(series.get(room.humidity_sensor or "", [])) if room.humidity_sensor else None,
        "outdoor": _outdoor_line(src["outdoor"], states, series, start, end, count),
        "heating": _spans(heating, start, end),
        "lanes": lanes,
        "figures": figures,
        "ac_ran": ac_ran,
    }
    if not rates:
        return out

    outdoor = [weather_sample(t, src["outdoor"], s, a) for t, s, a in states.get(src["outdoor"] or "", [])]

    def night(ts: float) -> bool:
        return dt_util.as_local(datetime.fromtimestamp(ts, timezone.utc)).hour < 6

    rates_from = [x for x in climate if x.t >= end - RATE_WINDOW_S] or climate[-1:]
    notes = []
    for kind, test in (("wet", lambda v: v > WET), ("dry", lambda v: v < DRY)):
        spell = longest_spell(hum, start, end, test) if hum else None
        if spell and spell[1] - spell[0] >= SPELL_S:
            notes.append({"kind": kind, "from": spell[0], "to": spell[1]})
    out["rates"] = {
        "heat": heating_rate(rates_from, end),
        "cool": cooling_rate(rates_from, outdoor, night, end),
        "over": overshoot(rates_from, end),
    }
    out["humidity_notes"] = notes
    return out


async def _forecast(hass: HomeAssistant, entity_id: str | None) -> list[dict[str, Any]] | None:
    """The next 48 hours of outside temperature, as the weather entity forecasts it now."""
    if not entity_id or not entity_id.startswith("weather."):
        return None
    try:
        answer = await hass.services.async_call(
            "weather", "get_forecasts", {"entity_id": entity_id, "type": "hourly"},
            blocking=True, return_response=True)
    except Exception:  # noqa: BLE001 — no forecast is an answer, not an error
        return None
    rows = ((answer or {}).get(entity_id) or {}).get("forecast") or []
    out = []
    for row in rows[:49]:
        try:
            ts = dt_util.parse_datetime(row["datetime"]).timestamp()
            temp = float(row["temperature"])
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
        out.append({"t": ts, "temp": temp})
    return out or None


async def _weather_rows(hass: HomeAssistant, store, first: date, last: date, now: float) -> dict[str, dict]:
    """The days from first to last as the day log keeps them, with the recent ones it does not
    have yet read from exact states."""
    log = _log(hass)
    kept = {row["date"]: row for row in (log.rows(first, last) if log else [])}
    horizon = now - history.keep_seconds(hass) + 3600.0
    recent = [first + timedelta(days=n) for n in range((last - first).days + 1)]
    recent = [d for d in recent if d.isoformat() not in kept and bounds(d)[0] >= horizon]
    kept.update(await async_rows_from_states(hass, store, recent, until=now))
    return kept


def _weather_day(row: dict[str, Any], today: date) -> dict[str, Any]:
    def mean(values):
        values = [v for v in values if v is not None]
        return round(sum(values) / len(values), 2) if values else None

    rooms = row.get("rooms", {})
    return {
        "date": row["date"], "known": True, "today": row["date"] == today.isoformat(), "source": row.get("source"),
        "out": row.get("out"), "out_min": row.get("out_min"), "out_max": row.get("out_max"),
        "wind": row.get("wind"), "gust": row.get("gust"), "cloud": row.get("cloud"),
        "heat": mean(r.get("ran") for r in rooms.values()),
        "cool": mean(r.get("cooled") for r in rooms.values()),
        "inside": mean(r.get("mean") for r in rooms.values()),
        "rooms": {room_id: r.get("ran") for room_id, r in rooms.items()},
    }


def _has_data(row: dict[str, Any] | None) -> bool:
    return bool(row) and (bool(row.get("rooms")) or any(row.get(k) is not None for k in ("out", "wind", "cloud")))


def _first_day(hass: HomeAssistant, now: float) -> str:
    """The first day House · Weather can say anything about: the oldest the day log keeps, or the
    first the recorder's exact states still cover."""
    log = _log(hass)
    kept = log.first() if log else None
    horizon = _local_date(now - history.keep_seconds(hass) + 3600.0).isoformat()
    return min(kept, horizon) if kept else horizon


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({
    vol.Required("type"): "room_thermostat/weather",
    vol.Required("span"): vol.In([*WEATHER_DAYS, "custom"]),
    **_CUSTOM,
    **_COMPARE,
})
async def ws_weather(hass, connection, msg) -> None:
    """A row per day — outside, wind, cloud, heating, cooling, inside — and what they add up to.

    With `compare`, the earlier period's days, one under each of this period's: the period
    before, the same days last year (364 back, the same weekdays) or a range picked. A day it
    has nothing for is None.
    """
    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return
    src = sources(hass, store)
    now = dt_util.utcnow().timestamp()
    today = _local_date(now)
    if msg["span"] == "custom":
        window = _custom_window(connection, msg, now)
        if window is None:
            return
        # Whole local days, from the one the start falls in to the one the end does.
        first, last = _local_date(window[0]), _local_date(window[1] - 1)
    else:
        first, last = today - timedelta(days=WEATHER_DAYS[msg["span"]] - 1), today
    count = (last - first).days + 1
    c_days = None
    if msg.get("compare"):
        c_window = _compare_window(connection, msg, bounds(first)[0], bounds(last)[1], now)
        if c_window is None:
            return
        if msg["compare"] == "custom":
            c_first, c_last = _local_date(c_window[0]), _local_date(c_window[1] - 1)
        else:
            back = timedelta(days=count if msg["compare"] == "previous" else YEAR_S // 86400)
            c_first, c_last = first - back, last - back
        c_days = (c_first, min(c_last, c_first + timedelta(days=count - 1)))
    kept = await _weather_rows(hass, store, first, last, now)

    days = []
    for n in range(count):
        day = first + timedelta(days=n)
        row = kept.get(day.isoformat())
        days.append(_weather_day(row, today) if row is not None else {"date": day.isoformat(), "known": False})
    # Today is not over: it would read as a mild day that needed little heat.
    whole = [d for d in days if d.get("known") and not d.get("today")]
    ranked = room_effects(whole, list(src["rooms"]))

    compare = None
    if c_days:
        c_first, c_last = c_days
        c_kept = await _weather_rows(hass, store, c_first, c_last, now)
        rows = []
        for n in range(count):
            day = c_first + timedelta(days=n)
            row = c_kept.get(day.isoformat()) if day <= c_last else None
            rows.append(_weather_day(row, today) if _has_data(row) else None)
        compare = {"kind": msg["compare"], "start": bounds(c_first)[0], "end": bounds(c_last)[1], "days": rows,
                   "effects": weather_effects([d for d in rows if d and not d["today"]])}
    weather = src["weather"]
    state = hass.states.get(weather) if weather else None
    connection.send_result(msg["id"], {
        "days": days,
        "effects": weather_effects(whole),
        "rooms": [{**r, "name": src["rooms"][r["id"]]["name"]} for r in ranked],
        "source": {
            "entity_id": weather, "outdoor": src["outdoor"],
            "name": (state.attributes.get("friendly_name") if state else None) or weather,
            "met_no": bool(state and "met.no" in str(state.attributes.get("attribution", "")).lower()),
        },
        "forecast": await _forecast(hass, weather),
        "first_day": _first_day(hass, now),
        "compare": compare,
    })


def _forecaster(hass: HomeAssistant):
    return hass.data.get(DOMAIN, {}).get("forecast")


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({vol.Required("type"): "room_thermostat/forecast"})
async def ws_forecast(hass, connection, msg) -> None:
    """The forecast section: state, progress, the next 48 hours, tomorrow, yesterday and the three parts."""
    forecaster = _forecaster(hass)
    if forecaster is None:
        connection.send_error(msg["id"], "not_configured", "Room Thermostat is not set up")
        return
    connection.send_result(msg["id"], await forecaster.async_payload())


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({
    vol.Required("type"): "room_thermostat/forecast/settings",
    vol.Optional("enabled"): object,
    vol.Optional("early_start"): object,
    vol.Optional("boiler_flow"): object,
})
async def ws_forecast_settings(hass, connection, msg) -> None:
    """Switch the forecast on or off, and let each part act or only suggest. Answers with the forecast."""
    from .model import forecast_refusal

    forecaster = _forecaster(hass)
    if forecaster is None:
        connection.send_error(msg["id"], "not_configured", "Room Thermostat is not set up")
        return
    given = {k: msg[k] for k in ("enabled", "early_start", "boiler_flow") if k in msg}
    refusal = forecast_refusal(given)
    if refusal:
        connection.send_error(msg["id"], f"invalid:{refusal[0]}", refusal[1])
        return
    if given:
        await _store(hass).async_update_house({f"forecast_{k}": v for k, v in given.items()})
    connection.send_result(msg["id"], await forecaster.async_payload())


@callback
def async_register(hass: HomeAssistant) -> None:
    for command in (ws_house_history, ws_room_history, ws_weather, ws_forecast, ws_forecast_settings):
        websocket_api.async_register_command(hass, command)
