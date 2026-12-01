"""One summary per day, kept after the recorder has purged the states it came from.

Home Assistant keeps exact states for ten days by default and long-term
statistics for ever — but statistics exist only for numbers with a state class.
A room's target, what it was doing, and Met.no's wind and cloud are none of
those. So once a day, just after midnight, yesterday is read back from the
recorder and summed up here: the house's weather and each room's coldest,
warmest, hours heating and hours below target.

On the first start the days the recorder still has are summed up at once, and
older days are filled from the statistics, with what statistics cannot say
(below target, wind, cloud) left empty rather than guessed.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_call_later, async_track_time_change
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import history
from .const import DOMAIN
from .figures import room_figures, room_sample, weather_figures, weather_sample

STORAGE_VERSION = 1
STORAGE_KEY = f"{DOMAIN}.days"
# A little over a year, so "the same week last year" has something to say.
KEEP_DAYS = 400
# How far back the first start fills in.
BACKFILL_DAYS = 90


def bounds(day: date) -> tuple[float, float]:
    """A local day as timestamps: midnight to midnight, 23 or 25 hours across a clock change."""
    return (
        dt_util.start_of_local_day(day).timestamp(),
        dt_util.start_of_local_day(day + timedelta(days=1)).timestamp(),
    )


def sources(hass: HomeAssistant, store) -> dict[str, Any]:
    """The entities a day is read from."""
    registry = er.async_get(hass)
    rooms = {}
    for room in store.rooms:
        rooms[room.id] = {
            "name": room.name,
            "climate": registry.async_get_entity_id("climate", DOMAIN, room.id),
            "sensor": room.temperature_sensor,
            "sensors": [x for x in (room.temperature_sensor, *room.extra_sensors) if x],
            "humidity": room.humidity_sensor,
            "demand": registry.async_get_entity_id("sensor", DOMAIN, f"{room.id}_heat_demand_number"),
        }
    outdoor = store.house.outdoor_sensor
    return {"rooms": rooms, "outdoor": outdoor, "weather": history.weather_entity(hass, outdoor)}


def _weather_samples(src: dict[str, Any], states: dict[str, list]) -> list:
    """Temperature from the outdoor source; wind and cloud from the weather entity.

    When the outdoor source is a sensor, the weather entity adds wind and
    cloud and its temperature is ignored.
    """
    outdoor, weather = src["outdoor"], src["weather"]
    temps = [weather_sample(t, outdoor, s, a) for t, s, a in states.get(outdoor or "", [])] if outdoor else []
    if not weather or weather == outdoor:
        return temps
    sky = [weather_sample(t, weather, s, a) for t, s, a in states.get(weather, [])]
    if not temps:
        return sky
    # Two sources, one timeline: each moment carries the latest of both.
    merged, last_t, last_s = [], None, None
    tagged = [(x.t, 0, x) for x in temps] + [(x.t, 1, x) for x in sky]
    for _t, kind, sample in sorted(tagged, key=lambda x: (x[0], x[1])):
        if kind == 0:
            last_t = sample
        else:
            last_s = sample
        merged.append(type(sample)(
            sample.t, last_t.temp if last_t else None,
            last_s.wind if last_s else None, last_s.gust if last_s else None, last_s.cloud if last_s else None,
        ))
    return merged


def row_from_states(day: str, start: float, end: float, src: dict[str, Any], states: dict[str, list]) -> dict[str, Any]:
    """One day from the recorder's exact states."""
    row: dict[str, Any] = {"date": day, "source": "states", **weather_figures(_weather_samples(src, states), start, end)}
    rooms = {}
    for room_id, room in src["rooms"].items():
        samples = [room_sample(t, s, a) for t, s, a in states.get(room["climate"] or "", [])]
        figs = room_figures(samples, start, end)
        if figs["covered"] or figs["ran"]:
            rooms[room_id] = {k: figs[k] for k in ("cold", "warm", "mean", "ran", "cooled", "below", "below_kh", "covered")}
    row["rooms"] = rooms
    row["hours"] = round((end - start) / 3600.0, 2)
    return row


def row_from_statistics(day: str, start: float, end: float, src: dict[str, Any], stats: dict[str, list]) -> dict[str, Any]:
    """One day from the long-term statistics: hourly means, minimums and maximums.

    Statistics hold numbers only, so a day from them has no wind, cloud or
    below-target — those are None, which the page shows as not known.
    """

    def rows(entity_id: str | None) -> list[dict[str, Any]]:
        return [r for r in stats.get(entity_id or "", []) if start <= _ts(r["start"]) < end]

    row: dict[str, Any] = {"date": day, "source": "statistics", "out": None, "out_min": None, "out_max": None,
                           "wind": None, "gust": None, "cloud": None}
    outdoor = src["outdoor"]
    if outdoor and not outdoor.startswith("weather."):
        out = rows(outdoor)
        means = [r["mean"] for r in out if r.get("mean") is not None]
        if means:
            row["out"] = round(sum(means) / len(means), 2)
            row["out_min"] = min((r["min"] for r in out if r.get("min") is not None), default=None)
            row["out_max"] = max((r["max"] for r in out if r.get("max") is not None), default=None)
    rooms = {}
    for room_id, room in src["rooms"].items():
        # Every sensor of the room: coldest and warmest of any, each hour's mean the average of theirs.
        temps = [r for sensor in room.get("sensors") or [room["sensor"]] for r in rows(sensor)]
        demand = rows(room["demand"])
        hours: dict[float, list[float]] = {}
        for r in temps:
            if r.get("mean") is not None:
                hours.setdefault(_ts(r["start"]), []).append(r["mean"])
        means = [sum(v) / len(v) for v in hours.values()]
        if not means and not demand:
            continue
        cold = min((r["min"] for r in temps if r.get("min") is not None), default=None)
        warm = max((r["max"] for r in temps if r.get("max") is not None), default=None)
        rooms[room_id] = {
            "cold": cold, "warm": warm, "mean": round(sum(means) / len(means), 2) if means else None,
            "ran": round(sum(r["mean"] for r in demand if r.get("mean") is not None), 2) if demand else None,
            "cooled": None, "below": None, "below_kh": None, "covered": float(len(means)),
        }
    row["rooms"] = rooms
    row["hours"] = round((end - start) / 3600.0, 2)
    return row


def _ts(value: Any) -> float:
    return value if isinstance(value, (int, float)) else value.timestamp()


async def async_rows_from_states(hass: HomeAssistant, store, days: list[date], until: float | None = None) -> dict[str, dict]:
    """Days from exact states, one recorder query for all of them. `until` cuts the last day short (today)."""
    if not days:
        return {}
    src = sources(hass, store)
    first, _ = bounds(min(days))
    _, last = bounds(max(days))
    if until is not None:
        last = min(last, until)
    wanted = [src["outdoor"], src["weather"], *[r["climate"] for r in src["rooms"].values()]]
    states = await history.async_states(hass, [w for w in wanted if w], first, last)
    out = {}
    for day in days:
        start, end = bounds(day)
        if until is not None:
            end = min(end, until)
        if end > start:
            out[day.isoformat()] = row_from_states(day.isoformat(), start, end, src, states)
    return out


async def async_rows_from_statistics(hass: HomeAssistant, store, days: list[date]) -> dict[str, dict]:
    if not days:
        return {}
    src = sources(hass, store)
    first, _ = bounds(min(days))
    _, last = bounds(max(days))
    wanted = [src["outdoor"] if src["outdoor"] and not src["outdoor"].startswith("weather.") else None]
    for room in src["rooms"].values():
        wanted += [*(room.get("sensors") or [room["sensor"]]), room["demand"]]
    stats = await history.async_statistics(hass, [w for w in wanted if w], first, last)
    out = {}
    for day in days:
        start, end = bounds(day)
        row = row_from_statistics(day.isoformat(), start, end, src, stats)
        if row["rooms"] or row["out"] is not None:
            out[day.isoformat()] = row
    return out


class DayLog:
    """The kept days, and the job that adds one each night."""

    def __init__(self, hass: HomeAssistant, store) -> None:
        self.hass = hass
        self.store = store
        self._file: Store = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self._days: dict[str, dict[str, Any]] = {}
        # Days already looked for and found with nothing to say: not asked again.
        self._empty: set[str] = set()
        self._unsubs: list = []
        self._running = False

    async def async_start(self, delay: float = 120.0) -> None:
        data = await self._file.async_load() or {}
        self._days = dict(data.get("days", {}))
        self._empty = set(data.get("empty", []))
        self._unsubs.append(async_track_time_change(self.hass, self._nightly, hour=0, minute=10, second=0))
        # Not at once: a starting Home Assistant has better things to do than read ninety days back.
        self._unsubs.append(async_call_later(self.hass, delay, self._nightly))

    @callback
    def async_stop(self) -> None:
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()

    @callback
    def _nightly(self, _now=None) -> None:
        self.hass.async_create_background_task(self.async_catch_up(), f"{DOMAIN} day log")

    async def async_catch_up(self) -> int:
        """Sum up every missing day up to yesterday. Returns how many were added."""
        if self._running:
            return 0
        self._running = True
        try:
            today = dt_util.now().date()
            missing = [today - timedelta(days=n) for n in range(1, BACKFILL_DAYS + 1)
                       if (today - timedelta(days=n)).isoformat() not in self._days
                       and (today - timedelta(days=n)).isoformat() not in self._empty]
            if not missing:
                return 0
            # A day whose start the recorder has already purged is read from the statistics
            # instead; so is a room the exact states know nothing about that day (the days
            # before Room Thermostat was installed, when its sensor was already recording).
            horizon = dt_util.utcnow().timestamp() - history.keep_seconds(self.hass) + 3600.0
            exact = [d for d in missing if bounds(d)[0] >= horizon]
            rough = await async_rows_from_statistics(self.hass, self.store, missing)
            added = {k: v for k, v in rough.items() if k not in {d.isoformat() for d in exact}}
            for key, row in (await async_rows_from_states(self.hass, self.store, exact)).items():
                fallback = rough.get(key)
                if fallback:
                    row["rooms"] = {**fallback["rooms"], **row["rooms"]}
                    if row["out"] is None:
                        row.update({k: fallback[k] for k in ("out", "out_min", "out_max")})
                if row["rooms"] or row["out"] is not None:
                    added[key] = row
            self._days.update(added)
            self._empty |= {d.isoformat() for d in missing} - set(added)
            oldest = (today - timedelta(days=KEEP_DAYS)).isoformat()
            self._days = {k: v for k, v in self._days.items() if k >= oldest}
            self._empty = {k for k in self._empty if k >= oldest}
            await self._file.async_save({"days": self._days, "empty": sorted(self._empty)})
            return len(added)
        finally:
            self._running = False

    def first(self) -> str | None:
        """The oldest day kept (YYYY-MM-DD), or None when none is."""
        return min(self._days) if self._days else None

    def rows(self, first: date, last: date) -> list[dict[str, Any]]:
        """Kept days from first to last, inclusive, oldest first."""
        a, b = first.isoformat(), last.isoformat()
        return [self._days[k] for k in sorted(self._days) if a <= k <= b]
