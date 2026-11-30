"""Whether this room wants heat, and whether the house is in season.

The demand sensor is the interface to the boiler controller. The two season
sensors travel the other way — one answer for the house that every room obeys
— and they are here rather than in a module of their own because this is the
binary_sensor platform and that is what they are.

Original docstring follows.

This is the whole interface between a room and the boiler controller that will
later aggregate every room. Demand means the room's valves are open *and* have
had time to travel, not merely that a switch was energised — a boiler that
fires on the switch is pushing water into a circuit that has not opened yet.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
from typing import Any

from dataclasses import asdict

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import (
    async_dispatcher_connect,
    async_dispatcher_send,
)
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.event import (
    async_track_state_change_event,
    async_track_time_interval,
)
from homeassistant.helpers.restore_state import RestoreEntity
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import TemperatureConverter

from . import entry_type, problems
from .control import damp, in_season, settled
from .model import House
from .store import RoomStore
from .const import (
    CONF_COOL_LIMIT,
    CONF_COOL_LIMIT_HYSTERESIS,
    CONF_DAMPING_HOURS,
    CONF_HEAT_LIMIT,
    CONF_HEAT_LIMIT_HYSTERESIS,
    CONF_OUTDOOR_SENSOR,
    CONF_SEASON_DWELL,
    DOMAIN,
    ENTRY_HUB,
    OUTDOOR_LOST_SECONDS,
    SANE_OUTDOOR,
    SIGNAL_DEMAND,
    SIGNAL_OUTDOOR_AVERAGE,
    SIGNAL_ROOMS,
)

# The loop is driven by the source reporting, but the average has to keep
# integrating while a quiet source says nothing.
TICK = timedelta(seconds=30)
PROBLEM_TICK = timedelta(seconds=60)
HUMIDITY_TICK = timedelta(minutes=30)


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    if entry_type(entry) != ENTRY_HUB:
        return
    async_add_entities([HeatingSeason(entry), CoolingSeason(entry)])

    store: RoomStore = hass.data[DOMAIN]["store"]
    known: dict[str, list[BinarySensorEntity]] = {}

    @callback
    def _sync() -> None:
        wanted = {room.id for room in store.rooms}
        added = []
        for room_id in wanted - known.keys():
            known[room_id] = [HeatDemand(hass, room_id), RoomProblem(hass, room_id)]
            added.extend(known[room_id])
        if added:
            async_add_entities(added)
        for room_id in list(known.keys() - wanted):
            for entity in known.pop(room_id):
                hass.async_create_task(entity.async_remove(force_remove=True))

    _sync()
    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_ROOMS, _sync))


class RoomProblem(BinarySensorEntity):
    """On while a room has a critical or warning problem; every problem, info
    included, is in the `problems` attribute for the page."""

    _attr_has_entity_name = False
    _attr_should_poll = False
    _attr_device_class = BinarySensorDeviceClass.PROBLEM

    def __init__(self, hass: HomeAssistant, room_id: str) -> None:
        self.hass = hass
        self.room_id = room_id
        room = hass.data[DOMAIN]["store"].room(room_id)
        self._attr_unique_id = f"{room_id}_problem"
        self._attr_name = f"{room.name} problem"
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, room_id)}, name=room.name,
                                            manufacturer="Room Thermostat")
        self._problems: list[problems.Problem] = []
        self._humidity: list[problems.Problem] = []
        self._started = dt_util.utcnow().timestamp()

    @property
    def is_on(self) -> bool:
        return any(p.severity in ("critical", "warning") for p in self._problems)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"room_id": self.room_id, "problems": [asdict(p) for p in self._problems]}

    def _check(self) -> list[problems.Problem]:
        room = self.hass.data[DOMAIN]["store"].room(self.room_id)
        if room is None:
            return []
        now = dt_util.utcnow().timestamp()
        # An entity with no state yet (its integration still loading after a
        # restart) gets the same 5 min grace as one that went unavailable,
        # counted from when this sensor started.
        readings = []
        for entity_id in (s for s in (room.temperature_sensor, *room.extra_sensors) if s):
            state = self.hass.states.get(entity_id)
            if state is None:
                readings.append(problems.Reading("unavailable", self._started, self._started, entity_id))
            else:
                readings.append(problems.Reading(
                    state.state, state.last_changed.timestamp(),
                    getattr(state, "last_reported", state.last_updated).timestamp(), entity_id))
        windows = [problems.WindowState(w, st.state, st.last_changed.timestamp())
                   for w in room.windows if (st := self.hass.states.get(w)) is not None]
        devices = []
        for entity_id, kind in [*((h, "heater") for h in room.heaters),
                                *(((room.cooler, "cooler"),) if room.cooler else ())]:
            st = self.hass.states.get(entity_id)
            name = (st.attributes.get("friendly_name") if st else None) or entity_id
            devices.append(problems.Device(entity_id, name, kind, st.state if st else "unavailable",
                                           st.last_changed.timestamp() if st else self._started))
        return problems.room_problems(
            readings, devices, self._humidity, now, stale=room.stale_minutes * 60.0,
            follows=bool(room.follow), leader_blind=self._leader_blind(room),
            floor_unlinked=room.floor and not self.hass.data[DOMAIN]["store"].house.ufh_link, windows=windows, window_delay=room.window_delay_min * 60.0,
            paused=self._paused_word(room), frost=room.frost_temperature)

    def _leader_blind(self, room) -> str | None:
        """The followed room's name while it gives this room nothing to follow."""
        if not room.follow or room.temperature_sensor or room.extra_sensors:
            return None
        from .climate import leader_call

        store = self.hass.data[DOMAIN]["store"]
        if leader_call(self.hass, room.follow) is not None:
            return None
        leader = store.room(room.follow)
        return leader.name if leader else "The room it follows"

    def _paused_word(self, room) -> str | None:
        """What an open window stops in this room right now, as the climate entity runs:
        only what Room Thermostat itself drives (radiators, the air conditioner)."""
        from homeassistant.helpers import entity_registry as er

        entity_id = er.async_get(self.hass).async_get_entity_id("climate", DOMAIN, self.room_id)
        state = self.hass.states.get(entity_id) if entity_id else None
        mode = state.state if state else None
        if mode in ("heat", "heat_cool") and (room.heaters or (room.cooler and room.allow_ac_heat)):
            return "heating"
        if mode == "cool" and room.cooler and room.window_pause_cooling:
            return "cooling"
        return None

    @callback
    def _refresh(self, _now=None) -> None:
        store = self.hass.data.get(DOMAIN, {}).get("store")
        if store is None or store.room(self.room_id) is None:
            return
        self._problems = self._check()
        self.async_write_ha_state()

    async def _read_humidity(self, _now=None) -> None:
        store = self.hass.data.get(DOMAIN, {}).get("store")
        room = store.room(self.room_id) if store else None
        if room is None or not room.humidity_sensor or "recorder" not in self.hass.config.components:
            self._humidity = []
            return
        from homeassistant.components.recorder import get_instance
        from homeassistant.components.recorder.history import state_changes_during_period

        end = dt_util.utcnow()
        start = end - timedelta(hours=24)
        changes = await get_instance(self.hass).async_add_executor_job(
            state_changes_during_period, self.hass, start, end, room.humidity_sensor, True, False, None, True)
        points = []
        for st in changes.get(room.humidity_sensor, []):
            try:
                value = float(st.state)
            except ValueError:
                value = None
            points.append((st.last_updated.timestamp(), value))
        self._humidity = problems.humidity_problems(points, start.timestamp(), end.timestamp(), _when)
        self._refresh()

    async def async_added_to_hass(self) -> None:
        self._problems = self._check()
        self.async_on_remove(async_track_time_interval(self.hass, self._refresh, PROBLEM_TICK))
        self.async_on_remove(async_track_time_interval(self.hass, self._read_humidity, HUMIDITY_TICK))
        task = self.hass.async_create_background_task(self._read_humidity(), f"{self.entity_id} humidity")
        self.async_on_remove(task.cancel)


def _when(start: float, end: float) -> str:
    """A stretch of time as the page says it: "yesterday 21:00–00:20", "since 21:00"."""
    now = dt_util.now()
    a = dt_util.as_local(dt_util.utc_from_timestamp(start))
    b = dt_util.as_local(dt_util.utc_from_timestamp(end))
    day = "" if a.date() == now.date() else "yesterday " if (now.date() - a.date()).days == 1 else a.strftime("%a ")
    if now.timestamp() - end < 120:
        return f"{day}since {a:%H:%M}".strip()
    return f"{day}{a:%H:%M}–{b:%H:%M}".strip()


class HeatDemand(BinarySensorEntity):
    # Named explicitly, for the same reason as the thermostat.
    _attr_has_entity_name = False
    _attr_should_poll = False

    def __init__(self, hass: HomeAssistant, room_id: str) -> None:
        self.hass = hass
        self.room_id = room_id
        room = hass.data[DOMAIN]["store"].room(room_id)
        self._attr_unique_id = f"{room_id}_heat_demand"
        self._attr_name = f"{room.name} heat demand"
        self._attr_is_on = False
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, room_id)},
            name=room.name,
            manufacturer="Room Thermostat",
        )

    async def async_added_to_hass(self) -> None:
        self._attr_is_on = bool(
            self.hass.data[DOMAIN].get(self.room_id, {}).get("demand")
        )

        @callback
        def _demand(room_id: str, demand: bool) -> None:
            if room_id != self.room_id:
                return
            self._attr_is_on = demand
            self.async_write_ha_state()

        self.async_on_remove(
            async_dispatcher_connect(self.hass, SIGNAL_DEMAND, _demand)
        )


def outdoor_reading(hass: HomeAssistant, entity_id: str | None) -> float | None:
    """The outdoor temperature in °C, or None if there is not one.

    A weather entity keeps its temperature in an attribute rather than in its
    state, and either kind may report °F. A reading outside the sane band is a
    fault — a sensor in October sun reads 40, a failed one reads nonsense — and
    is treated exactly like a missing one.
    """
    if not entity_id:
        return None
    state = hass.states.get(entity_id)
    if state is None or state.state in ("unknown", "unavailable"):
        return None
    if entity_id.startswith("weather."):
        raw = state.attributes.get("temperature")
        unit = state.attributes.get("temperature_unit", "°C")
    else:
        raw = state.state
        unit = state.attributes.get("unit_of_measurement", "°C")
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    if unit == "°F":
        value = TemperatureConverter.convert(value, "°F", "°C")
    low, high = SANE_OUTDOOR
    return value if low <= value <= high else None


class _Season(BinarySensorEntity):
    """One half of the house's answer.

    On means the season is in: equipment may run. Off is the only state that
    stops anything, so everything that can go wrong — no source, a source that
    has gone, a reading that cannot be believed — reports on.
    """

    _attr_has_entity_name = False
    _attr_should_poll = False
    key = ""
    label = ""

    def __init__(self, entry: ConfigEntry) -> None:
        self._entry = entry
        self._attr_unique_id = f"{entry.entry_id}_{self.key}"
        self._attr_name = self.label
        self._attr_is_on = True
        self._outdoor: float | None = None
        self._watching: Callable[[], None] | None = None
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name=entry.title,
            manufacturer="Room Thermostat",
        )

    @property
    def _house(self) -> House:
        """The house's settings, read from the record rather than held."""
        return self.hass.data[DOMAIN]["store"].house

    @property
    def _source(self) -> str | None:
        return self._house.outdoor_sensor

    def _decide(self, reading: float | None) -> None:
        raise NotImplementedError

    async def _restore(self) -> None:
        return None

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        await self._restore()

        # Both have to be callbacks: an undecorated function is run in an
        # executor thread, and writing entity state from one is a data race.
        @callback
        def _ticked(_now) -> None:
            self._update()

        @callback
        def _house_changed() -> None:
            """The outdoor source can be chosen and cleared on the page now,
            with no entry reloading around us, so the subscription has to
            follow it."""
            self._resubscribe()
            self._update()

        self._resubscribe()
        self.async_on_remove(lambda: self._unwatch())
        self.async_on_remove(
            async_dispatcher_connect(self.hass, SIGNAL_ROOMS, _house_changed)
        )
        self.async_on_remove(async_track_time_interval(self.hass, _ticked, TICK))
        self._update()

    @callback
    def _unwatch(self) -> None:
        if self._watching is not None:
            self._watching()
            self._watching = None

    @callback
    def _resubscribe(self) -> None:
        self._unwatch()
        if not self._source:
            return

        @callback
        def _changed(_: Event) -> None:
            self._update()

        self._watching = async_track_state_change_event(
            self.hass, [self._source], _changed
        )

    @callback
    def _update(self) -> None:
        self._decide(outdoor_reading(self.hass, self._source))
        self.async_write_ha_state()


class HeatingSeason(_Season, RestoreEntity):
    """Decided on a damped average, because heating tracks the building's
    energy balance over days rather than this afternoon's sun — and then held
    until the answer has lasted, because a mild autumn dips below the limit for
    a few hours every night however hard the average is damped."""

    key = "heating_season"
    label = "Heating season"

    def __init__(self, entry: ConfigEntry) -> None:
        super().__init__(entry)
        self._damped: float | None = None
        self._last: float | None = None
        self._pending_since: float | None = None
        self._lost_since: float | None = None

    async def _restore(self) -> None:
        """A restart must not reseed the average from whatever the weather
        happens to be doing at the moment Home Assistant comes back."""
        if (last := await self.async_get_last_state()) is None:
            return
        stored = last.attributes.get("damped")
        if isinstance(stored, (int, float)):
            self._damped = float(stored)
        if last.state in ("on", "off"):
            self._attr_is_on = last.state == "on"

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {
            "outdoor": self._outdoor,
            "damped": None if self._damped is None else round(self._damped, 2),
            "limit": self._house.heat_limit,
            "hysteresis": self._house.heat_limit_hysteresis,
            "averaging_hours": self._house.damping_hours,
            "dwell_hours": self._house.season_dwell_hours,
        }

    def _decide(self, reading: float | None) -> None:
        now = dt_util.utcnow().timestamp()
        self._outdoor = reading
        if reading is None:
            # Frozen, not poisoned: a missing reading is not a cold one, so the
            # average keeps what it had and the season falls open.
            self._last = None
            self._pending_since = None
            self._report_lost(now)
            self._attr_is_on = True
            self._publish_average()
            return
        self._report_lost(None)
        elapsed = 0.0 if self._last is None else now - self._last
        self._last = now
        self._damped = damp(
            self._damped, reading, elapsed, self._house.damping_hours * 3600.0
        )
        candidate = in_season(
            self._attr_is_on,
            self._damped,
            self._house.heat_limit,
            self._house.heat_limit_hysteresis,
            rising=False,
        )
        self._attr_is_on, self._pending_since = settled(
            self._attr_is_on,
            candidate,
            self._pending_since,
            now,
            self._house.season_dwell_hours * 3600.0,
        )
        self._publish_average()

    def _publish_average(self) -> None:
        """Hand the average to whoever draws it.

        The sensor that records it used to read this one's attribute back out
        of the state machine, which only worked if the platforms happened to
        set up in the right order. The last value is kept in hass.data as well
        as sent, so a listener that arrives late is not stuck on unknown until
        the next tick.
        """
        self.hass.data.setdefault(DOMAIN, {})["outdoor_average"] = self._damped
        async_dispatcher_send(self.hass, SIGNAL_OUTDOOR_AVERAGE, self._damped)

    def _report_lost(self, now: float | None) -> None:
        """A heating decision made on a source nobody noticed had gone is the
        silent failure this integration refuses to allow elsewhere."""
        if now is None or self._source is None:
            self._lost_since = None
            ir.async_delete_issue(self.hass, DOMAIN, "outdoor_lost")
            return
        if self._lost_since is None:
            self._lost_since = now
            return
        if now - self._lost_since < OUTDOOR_LOST_SECONDS:
            return
        ir.async_create_issue(
            self.hass,
            DOMAIN,
            "outdoor_lost",
            is_fixable=False,
            severity=ir.IssueSeverity.WARNING,
            translation_key="outdoor_lost",
            translation_placeholders={"sensor": self._source or ""},
        )


class CoolingSeason(_Season):
    """Decided on the live reading, and not made to wait.

    Cooling demand is dominated by instantaneous gain: one sunny afternoon in
    an otherwise cold week genuinely overheats a room, and either a damped
    threshold or a dwell would refuse the air conditioner on exactly that day.
    """

    key = "cooling_season"
    label = "Cooling season"

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {
            "outdoor": self._outdoor,
            "limit": self._house.cool_limit,
            "hysteresis": self._house.cool_limit_hysteresis,
        }

    def _decide(self, reading: float | None) -> None:
        self._outdoor = reading
        if reading is None:
            self._attr_is_on = True
            return
        self._attr_is_on = in_season(
            self._attr_is_on,
            reading,
            self._house.cool_limit,
            self._house.cool_limit_hysteresis,
            rising=True,
        )
