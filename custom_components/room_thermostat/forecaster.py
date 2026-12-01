"""Running the forecast (forecast.py does the arithmetic).

Fetches the hourly forecast from the house's weather entity (the outdoor
source if it is one, otherwise the one House · Weather reads wind and cloud
from) every hour while the forecast is on, and once when it is switched on;
the last good forecast is kept when a fetch fails. Keeps what it predicted for
each day, so yesterday's prediction can be set against what ran.

Acts only while the forecast is on, has learned enough, and the part is set to
act:
- Start warming earlier: the climate entity asks `early_start()` on every pass
  and, with no hold, switches to its next scheduled target at `start_at`. Once
  begun, an early start stays begun until its change, so an hourly refresh
  cannot flap the room back.
- Boiler flow: `ebus_boiler.request_heat` (source room_thermostat.forecast,
  kind radiator, a minimum `flow`) every 60 s from `start` until the cold
  spell ends, then `cancel_heat`. Only while the boiler is linked, the heating
  season allows heating and the house is not Off. A Boiler that refuses `flow`
  is asked again without it, and that is logged once.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

import voluptuous as vol

from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import forecast as fc
from . import history, seasons
from .const import DOMAIN, SIGNAL_DEMAND, SIGNAL_ROOMS
from .days import KEEP_DAYS, bounds
from .figures import _celsius, _ms, _num, heating_rate, room_sample
from .schedule import current as scheduled_now, next_change

_LOGGER = logging.getLogger(__name__)
SOURCE = f"{DOMAIN}.forecast"
LABEL = "Forecast: cold night"
REFRESH = timedelta(hours=1)
RENEW = timedelta(seconds=60)
RATES_EVERY_S = 24 * 3600.0
# A rates read that found nothing is tried again after this long.
RATES_RETRY_S = 3600.0
# How long a forecast may take before the last good one is used.
FETCH_TIMEOUT_S = 15.0
FLOW_RANGE = (20.0, 75.0)
RATE_WINDOW_S = 7 * 86400.0
KEEP_PREDICTIONS = 14
STORAGE_KEY = f"{DOMAIN}.forecast"
STORAGE_VERSION = 1


def forecast_entity(hass: HomeAssistant, outdoor: str | None) -> str | None:
    return history.weather_entity(hass, outdoor)


def parse_forecast(rows: list[dict[str, Any]], temp_unit: str | None, wind_unit: str | None,
                   now: float) -> list[dict[str, Any]]:
    """Hourly rows from weather.get_forecasts as {t, outside (°C), wind (m/s)}, from this hour, 48 of them."""
    out = []
    for row in rows or []:
        try:
            t = dt_util.parse_datetime(str(row["datetime"])).timestamp()
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
        temp = _celsius(_num(row.get("temperature")), temp_unit)
        if temp is None or t < now - 3600.0:
            continue
        wind = _ms(_num(row.get("wind_speed")), wind_unit)
        out.append({"t": t, "outside": round(temp, 1), "wind": None if wind is None else round(wind, 1)})
    out.sort(key=lambda h: h["t"])
    return out[:fc.HOURS]


def _unknown_flow(err: vol.Invalid) -> bool:
    """Whether the boiler refused `flow` as a key it does not know (a Boiler before 0.1.17)."""
    errors = err.errors if isinstance(err, vol.MultipleInvalid) else [err]
    return any(list(e.path) == ["flow"] and "extra keys" in str(e.msg) for e in errors)


class Forecaster:
    def __init__(self, hass: HomeAssistant, store) -> None:
        self.hass = hass
        self.store = store
        self._file: Store = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self._hours: list[dict[str, Any]] = []
        self._fetched_at: float | None = None
        self._predictions: dict[str, float] = {}
        self._from_flow: float | None = None
        self._rates: dict[str, dict[str, Any]] = {}
        self._rates_at: float | None = None
        self._plans: dict[str, dict[str, Any]] = {}
        # Early starts that have begun, by room: {change_at, start_at, temp}. Kept on disk,
        # so a restart does not drop a room back to its old target until the next refresh.
        self._begun: dict[str, dict[str, Any]] = {}
        self._asking = False
        self._takes_flow = True
        self._warned = False
        self._enabled = False
        # Ready as of the last refresh: acting waits for one.
        self._ready = False
        self._rates_tried_at: float | None = None
        self._unsubs: list = []
        self._tasks: set[asyncio.Task] = set()
        self._save_unsub = None
        self._stopped = False

    # --- life -------------------------------------------------------------------------------------

    async def async_start(self, delay: float = 90.0) -> None:
        data = await self._file.async_load() or {}
        self._predictions = {k: v for k, v in (data.get("predictions") or {}).items() if isinstance(v, (int, float))}
        self._hours = [h for h in data.get("hours") or [] if isinstance(h, dict) and "t" in h and "outside" in h]
        self._fetched_at = data.get("fetched_at")
        self._from_flow = data.get("from_flow")
        self._ready = bool(data.get("ready"))
        self._begun = {k: v for k, v in (data.get("begun") or {}).items()
                       if isinstance(v, dict) and {"change_at", "start_at", "temp"} <= set(v)}
        self._enabled = self.store.house.forecast_enabled
        # Still asking the boiler when it last stopped (a crash, a power cut): take that back once.
        self._asking = bool(data.get("asking"))
        if self._asking:
            self._track(self._cancel_left_over())
        self._unsubs.append(async_track_time_interval(self.hass, self._hourly, REFRESH))
        self._unsubs.append(async_track_time_interval(self.hass, self._renew, RENEW))
        self._unsubs.append(async_dispatcher_connect(self.hass, SIGNAL_ROOMS, self._house_changed))
        # A room starting or stopping its call for heat starts or stops the boiler-flow request.
        self._unsubs.append(async_dispatcher_connect(self.hass, SIGNAL_DEMAND, self._demand_changed))
        if self._enabled:
            # Not at once: the weather entity may not be up yet.
            self._unsubs.append(async_call_later(self.hass, delay, self._hourly))

    async def async_stop(self) -> None:
        """Stop for good: timers, running work and the boiler request all go; nothing is saved after."""
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()
        if self._save_unsub is not None:
            self._save_unsub()
            self._save_unsub = None
        for task in list(self._tasks):
            task.cancel()
        was_asking = self._asking
        self._stopped = True
        if was_asking and await self._call("cancel_heat", {"source": SOURCE}, stopping=True):
            self._asking = False
            await self._file.async_save(self._data())

    async def _cancel_left_over(self) -> None:
        """One cancel for a request left from before; the next tick asks again if it should."""
        if await self._call("cancel_heat", {"source": SOURCE}):
            self._asking = False
            self._save_soon()

    def _track(self, coro) -> None:
        if self._stopped:
            coro.close()
            return
        task = self.hass.async_create_background_task(coro, f"{DOMAIN} forecast")
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    @callback
    def _hourly(self, _now=None) -> None:
        self._track(self.async_refresh())

    @callback
    def _renew(self, _now=None) -> None:
        self._track(self.async_tick_boiler())

    @callback
    def _demand_changed(self, _room_id: str, _demand: bool) -> None:
        self._renew()

    def _data(self) -> dict[str, Any]:
        return {"predictions": self._predictions, "hours": self._hours, "fetched_at": self._fetched_at,
                "from_flow": self._from_flow, "ready": self._ready, "begun": self._begun, "asking": self._asking}

    @callback
    def _save_soon(self) -> None:
        """Save a second from now, unless stopped by then."""
        if self._stopped or self._save_unsub is not None:
            return

        @callback
        def _due(_now=None) -> None:
            self._save_unsub = None
            self._track(self._save())

        self._save_unsub = async_call_later(self.hass, 1, _due)

    async def _save(self) -> None:
        if not self._stopped:
            await self._file.async_save(self._data())

    @callback
    def _house_changed(self) -> None:
        enabled = self.store.house.forecast_enabled
        if enabled and not self._enabled:
            self._enabled = True
            self._hourly()
            return
        if not enabled and self._enabled:
            self._plans.clear()
            self._begun.clear()
            self._save_soon()
        self._enabled = enabled
        self._renew()

    # --- reading ----------------------------------------------------------------------------------

    def _days(self) -> list[dict[str, Any]]:
        log = self.hass.data.get(DOMAIN, {}).get("days")
        if log is None:
            return []
        today = dt_util.now().date()
        return log.rows(today - timedelta(days=KEEP_DAYS), today - timedelta(days=1))

    def _climate(self, room_id: str) -> str | None:
        return er.async_get(self.hass).async_get_entity_id("climate", DOMAIN, room_id)

    async def async_fetch(self) -> list[dict[str, Any]]:
        """The forecast now; the last good one when it cannot be had."""
        entity_id = forecast_entity(self.hass, self.store.house.outdoor_sensor)
        now = dt_util.utcnow().timestamp()
        hours = None
        if entity_id:
            try:
                async with asyncio.timeout(FETCH_TIMEOUT_S):
                    answer = await self.hass.services.async_call(
                        "weather", "get_forecasts", {"entity_id": entity_id, "type": "hourly"},
                        blocking=True, return_response=True)
                state = self.hass.states.get(entity_id)
                attrs = state.attributes if state else {}
                rows = ((answer or {}).get(entity_id) or {}).get("forecast") or []
                hours = parse_forecast(rows, attrs.get("temperature_unit"), attrs.get("wind_speed_unit"), now) or None
            except (Exception, TimeoutError) as err:  # noqa: BLE001 — no forecast is an answer, not an error
                _LOGGER.debug("No forecast from %s: %s", entity_id, err)
        if hours:
            self._hours, self._fetched_at = hours, now
        else:
            self._hours = [h for h in self._hours if h["t"] >= now - 3600.0]
        return self._hours

    async def _update_rates(self, now: float) -> None:
        """Each room's median heating rate over the last week, and the outside meanwhile."""
        if self._rates_at is not None and now - self._rates_at < RATES_EVERY_S:
            return
        if self._rates_tried_at is not None and now - self._rates_tried_at < RATES_RETRY_S:
            return
        self._rates_tried_at = now
        ids = {room.id: self._climate(room.id) for room in self.store.rooms}
        try:
            states = await history.async_states(self.hass, [x for x in ids.values() if x], now - RATE_WINDOW_S, now)
        except Exception as err:  # noqa: BLE001 — tried again within the hour
            _LOGGER.debug("Heating rates could not be read: %s", err)
            return
        if not any(states.values()):
            return
        self._rates_at = now
        week = self._days()[-7:]
        outs = [d["out"] for d in week if d.get("out") is not None]
        rate_out = round(sum(outs) / len(outs), 1) if outs else None
        rates = {}
        for room_id, entity_id in ids.items():
            samples = [room_sample(t, s, a) for t, s, a in states.get(entity_id or "", [])]
            found = heating_rate(samples, now) if samples else None
            if found and found["rate"] > 0:
                rates[room_id] = {"rate": found["rate"], "rate_out": rate_out}
        self._rates = rates

    def _boiler_flow(self) -> float | None:
        """The radiator flow the boiler gives now, from its Flow sent sensor; the last one seen otherwise."""
        registry = er.async_get(self.hass)
        for entry in registry.entities.values():
            if entry.platform != "ebus_boiler" or entry.domain != "sensor" or not str(entry.unique_id).endswith("_flow_request"):
                continue
            state = self.hass.states.get(entry.entity_id)
            requests = (state.attributes.get("requests") if state else None) or []
            flows = [r.get("flow") for r in requests if isinstance(r, dict) and r.get("kind") == "radiator"
                     and r.get("source") != SOURCE and isinstance(r.get("flow"), (int, float))]
            if flows:
                self._from_flow = float(max(flows))
        return self._from_flow

    # --- working it out ---------------------------------------------------------------------------

    def compute(self, now: float) -> dict[str, Any]:
        house = self.store.house
        days = self._days()
        progress = fc.progress(days)
        ready = self._ready = progress["ready"]
        enabled = house.forecast_enabled
        live = enabled and ready
        models = fc.fit(days, [room.id for room in self.store.rooms]) if ready else []
        hours = [h for h in self._hours if h["t"] >= now - 3600.0]
        heat = fc.predict(models, hours) if live else [None] * len(hours)
        today = dt_util.now().date()
        tomorrow_total = fc.day_total(hours, heat, *bounds(today + timedelta(days=1))) if live else None
        today_total = fc.day_total(hours, heat, *bounds(today)) if live else None
        early = fc.early_starts(self._schedule_rooms(now), hours, now) if live else []
        flow = fc.flow_suggestion(hours, now, fc.recent_low(days), self._boiler_flow()) if live else None
        return {"progress": progress, "ready": ready, "enabled": enabled, "live": live, "models": models,
                "hours": hours, "heat": heat, "tomorrow": tomorrow_total, "today": today_total,
                "early": early, "flow": flow, "days": days}

    def _schedule_rooms(self, now: float) -> list[dict[str, Any]]:
        moment = dt_util.as_local(datetime.fromtimestamp(now, timezone.utc))
        out = []
        for room in self.store.rooms:
            rate = self._rates.get(room.id)
            entity_id = self._climate(room.id)
            state = self.hass.states.get(entity_id) if entity_id else None
            if rate is None or state is None or state.state not in ("heat", "heat_cool"):
                continue
            cur, nxt = scheduled_now(room.schedule, moment), next_change(room.schedule, moment)
            if cur is None or nxt is None:
                continue
            measured = state.attributes.get("current_temperature")
            out.append({"room_id": room.id, "room": room.name, "now_temp": cur[0], "next_temp": nxt[1],
                        "measured": measured if isinstance(measured, (int, float)) else None,
                        "change_at": nxt[0].timestamp(), "rate": rate["rate"], "rate_out": rate["rate_out"]})
        return out

    async def async_refresh(self) -> None:
        """Fetch, learn, remember the prediction, and act."""
        if self._stopped:
            return
        now = dt_util.utcnow().timestamp()
        house = self.store.house
        if house.forecast_enabled:
            await self.async_fetch()
            if fc.progress(self._days())["ready"]:
                await self._update_rates(now)
        got = self.compute(now)
        if got["live"]:
            today = dt_util.now().date()
            if got["tomorrow"] is not None:
                self._predictions[(today + timedelta(days=1)).isoformat()] = got["tomorrow"]
            if got["today"] is not None:
                self._predictions.setdefault(today.isoformat(), got["today"])
            oldest = (today - timedelta(days=KEEP_PREDICTIONS)).isoformat()
            self._predictions = {k: v for k, v in self._predictions.items() if k >= oldest}
        self._plans = {s["room_id"]: s for s in got["early"]}
        if self._stopped:
            return
        await self._file.async_save(self._data())
        await self.async_tick_boiler(got)

    def _acting(self, part: str) -> bool:
        house = self.store.house
        mode = house.forecast_early_start if part == "early_start" else house.forecast_boiler_flow
        return bool(house.forecast_enabled and mode == "act" and self._ready)

    # --- part 2: start warming earlier ------------------------------------------------------------

    def early_start(self, room_id: str, now: float) -> dict[str, Any] | None:
        """The early start the room should be in now ({change_at, start_at, temp}), or None.

        Once begun it stays until its change, through later refreshes and restarts.
        """
        if not self._acting("early_start"):
            if self._begun.pop(room_id, None) is not None:
                self._save_soon()
            return None
        begun = self._begun.get(room_id)
        if begun is not None:
            if now < begun["change_at"]:
                return begun
            del self._begun[room_id]
            self._save_soon()
        plan = self._plans.get(room_id)
        if plan is None or now >= plan["change_at"] or now < plan["start_at"]:
            return None
        self._begun[room_id] = {k: plan[k] for k in ("change_at", "start_at", "temp")}
        self._save_soon()
        return self._begun[room_id]

    # --- part 3: boiler flow ----------------------------------------------------------------------

    def _boiler_should_ask(self, flow: dict[str, Any] | None, now: float) -> bool:
        house = self.store.house
        if flow is None or not house.boiler_link or house.mode == "off" or not self._acting("boiler_flow"):
            return False
        if not seasons.allowed(self.hass)[0]:
            return False
        # Never heat demand of its own: only alongside a room asking for radiator heat.
        link = self.hass.data.get(DOMAIN, {}).get("boiler_link")
        if link is None or not link.radiator_calling():
            return False
        return flow["start"] <= now < flow["end"]

    async def async_tick_boiler(self, got: dict[str, Any] | None = None) -> None:
        if self._stopped:
            return
        now = dt_util.utcnow().timestamp()
        if got is None:
            if not self._asking and not self._acting("boiler_flow"):
                return
            got = self.compute(now)
        flow = got["flow"]
        if self._boiler_should_ask(flow, now):
            await self._ask(flow)
        elif self._asking:
            # Cleared only once the boiler has it; otherwise tried again on the next tick.
            if await self._call("cancel_heat", {"source": SOURCE}):
                self._asking = False
                self._save_soon()

    async def _ask(self, flow: dict[str, Any]) -> None:
        at = dt_util.as_local(datetime.fromtimestamp(flow["coldest_at"], timezone.utc))
        reason = f"{flow['coldest']:.0f} °C at {at:%H:%M}" + (
            f", wind {flow['wind']:.0f} m/s" if flow.get("wind") is not None else "")
        data = {"source": SOURCE, "kind": "radiator", "label": LABEL, "reason": reason}
        if not self._asking:
            self._asking = True
            self._save_soon()
        if self._takes_flow:
            to_flow = min(FLOW_RANGE[1], max(FLOW_RANGE[0], float(flow["to_flow"])))
            try:
                if self._stopped:
                    return
                await self.hass.services.async_call("ebus_boiler", "request_heat",
                                                    {**data, "flow": to_flow}, blocking=True)
                self._warned = False
                self._heard()
                return
            except HomeAssistantError as err:
                self._warn(err)
                return
            except vol.Invalid as err:
                if not _unknown_flow(err):
                    # Refused for its value, not for being unknown: tried again on the next tick.
                    self._warn(err)
                    return
                self._takes_flow = False
                _LOGGER.warning("The boiler does not take a minimum flow; update Boiler (eBUS) to 0.1.17 or later. "
                                "The forecast asks it for heat without one")
        if await self._call("request_heat", data):
            self._heard()

    def _heard(self) -> None:
        """The boiler took the forecast's request: House · Linked modules counts it with the rooms'."""
        link = self.hass.data.get(DOMAIN, {}).get("boiler_link")
        if link is not None:
            link.ok_at = dt_util.utcnow().timestamp()

    @property
    def asking(self) -> bool:
        return self._asking

    def _warn(self, err: Exception) -> None:
        if not self._warned:
            self._warned = True
            _LOGGER.warning("The forecast could not reach the boiler: %s", err)

    async def _call(self, service: str, data: dict, stopping: bool = False) -> bool:
        """True once the boiler has it."""
        if self._stopped and not stopping:
            return False
        try:
            await self.hass.services.async_call("ebus_boiler", service, data, blocking=True)
        except (HomeAssistantError, vol.Invalid) as err:
            self._warn(err)
            return False
        self._warned = False
        return True

    # --- what the page shows ----------------------------------------------------------------------

    async def async_payload(self) -> dict[str, Any]:
        now = dt_util.utcnow().timestamp()
        house = self.store.house
        stale = self._fetched_at is None or now - self._fetched_at > REFRESH.total_seconds() + 300
        if not house.forecast_enabled or stale:
            # Off: fetched for the chart only, nothing is learned from it or done with it.
            await self.async_fetch()
        if house.forecast_enabled and fc.progress(self._days())["ready"]:
            await self._update_rates(now)
            self._plans = {s["room_id"]: s for s in self.compute(now)["early"]}
        return self.payload(now)

    def payload(self, now: float) -> dict[str, Any]:
        house = self.store.house
        got = self.compute(now)
        p = got["progress"]
        ready, live = got["ready"], got["live"]
        state = "off" if not house.forecast_enabled else "ready" if ready else "collecting"
        hours = [{"t": h["t"], "outside": h["outside"], "wind": h.get("wind"),
                  "heat_h": None if x is None else round(x, 3)} for h, x in zip(got["hours"], got["heat"])]
        no_forecast = not hours
        today = dt_util.now().date()
        tomorrow = None
        if live and got["tomorrow"] is not None:
            tomorrow = {"hours_per_room": got["tomorrow"], "today_hours": self._predictions.get(today.isoformat(), got["today"]),
                        "coldest": fc.coldest(got["hours"])}
        yesterday = None
        y = (today - timedelta(days=1)).isoformat()
        if live and y in self._predictions:
            row = next((d for d in got["days"] if d.get("date") == y), None)
            rooms = [m["room_id"] for m in got["models"]] or None
            actual = fc.house_heat(row, rooms) if row else None
            yesterday = {"predicted": self._predictions[y], "actual": None if actual is None else round(actual, 1)}

        def part_state(part: str | None) -> str:
            if not ready:
                return "collecting"
            if part and live and getattr(house, f"forecast_{part}") == "act":
                return "acts"
            return "suggests"

        flow_note = None
        if no_forecast:
            flow_note = "no_forecast"
        elif not house.boiler_link:
            flow_note = "not_linked"
        elif live and self._from_flow is None:
            flow_note = "no_boiler_flow"
        return {
            "enabled": house.forecast_enabled, "state": state,
            "progress": {k: p[k] for k in ("days", "need", "low", "high", "spread", "spread_need")},
            "learned": {"days": p["days"], "low": p["low"], "high": p["high"]} if ready else None,
            "source": forecast_entity(self.hass, house.outdoor_sensor), "fetched_at": self._fetched_at,
            "hours": hours, "tomorrow": tomorrow, "yesterday": yesterday,
            "parts": {
                "tomorrow": {"state": part_state(None), "note": "no_forecast" if no_forecast else None},
                "early_start": {"mode": house.forecast_early_start, "state": part_state("early_start"),
                                "note": "no_forecast" if no_forecast else None,
                                "suggestions": [{k: s[k] for k in ("room_id", "room", "change_at", "start_at", "rate",
                                                                   "outside", "lead_min", "temp")} for s in got["early"]]},
                "boiler_flow": {"mode": house.forecast_boiler_flow, "state": part_state("boiler_flow"),
                                "note": flow_note, "asking": self._asking, "suggestion": got["flow"]},
            },
        }
