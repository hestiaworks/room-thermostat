"""The room's thermostat.

This is an adapter and nothing more: it reads the source entities, hands their
values to control.decide, and carries out what comes back. Every rule lives in
control.py, where it can be tested without a house.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from collections.abc import Callable
from typing import Any

from homeassistant.components.climate import (
    ClimateEntity,
    ClimateEntityFeature,
    HVACAction,
    HVACMode,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import ATTR_ENTITY_ID, UnitOfTemperature
from homeassistant.core import Event, HomeAssistant, callback
import voluptuous as vol
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import entity_platform
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import (
    async_dispatcher_connect,
    async_dispatcher_send,
)
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.event import (
    async_call_later,
    async_track_state_change_event,
    async_track_time_interval,
)
from homeassistant.helpers.restore_state import RestoreEntity
from homeassistant.util import dt as dt_util

from . import control, seasons
from .house_mode import house_request
from .schedule import current as scheduled_now, next_change
from .model import Room
from .store import RoomStore
from .const import (
    CONF_ALLOW_AC_HEAT,
    CONF_COOL_COLD_TOLERANCE,
    CONF_COOL_HOT_TOLERANCE,
    CONF_COOL_MIN_OFF,
    CONF_COOL_MIN_ON,
    CONF_COOLER,
    CONF_COOLING_STRATEGY,
    CONF_FROST_TEMPERATURE,
    CONF_HEAT_COLD_TOLERANCE,
    CONF_HEAT_HOT_TOLERANCE,
    CONF_HEAT_MIN_OFF,
    CONF_HEAT_MIN_ON,
    CONF_HEATERS,
    CONF_INVERTED_HEATERS,
    CONF_VISIBLE_CONTROLS,
    CONTROLS,
    CONF_HUMIDITY_SENSOR,
    CONF_OFFSET_CORRECTION,
    CONF_PARKED_SETPOINT,
    CONF_TEMPERATURE_SENSOR,
    CONF_VALVE_TRAVEL,
    DEFAULT_FROST_RECOVERY,
    DEFAULT_WARM_OFF,
    DEFAULT_WARM_ON,
    DOMAIN,
    SIGNAL_DEMAND,
    SENSOR_LOST_SECONDS,
    SIGNAL_ROOM,
    SIGNAL_ROOMS,
)

# The loops are driven by source changes, but minimum on and off times expire
# on the clock rather than on an event, so something has to come back and look.
TICK = timedelta(seconds=30)

# What each kind of heater is told, and what it says when it is doing it. A
# radiator valve is a valve entity, not a switch — assuming otherwise made the
# only selectable heaters things like an air conditioner's panel light.
HEATERS = {
    "valve": {
        True: ("open_valve", ("open", "opening")),
        False: ("close_valve", ("closed", "closing")),
    },
    "switch": {
        True: ("turn_on", ("on",)),
        False: ("turn_off", ("off",)),
    },
    "input_boolean": {
        True: ("turn_on", ("on",)),
        False: ("turn_off", ("off",)),
    },
}

ACTIONS = {
    control.ACTION_OFF: HVACAction.OFF,
    control.ACTION_IDLE: HVACAction.IDLE,
    control.ACTION_HEATING: HVACAction.HEATING,
    control.ACTION_COOLING: HVACAction.COOLING,
    control.ACTION_DRYING: HVACAction.DRYING,
    control.ACTION_FAN: HVACAction.FAN,
}


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    """Build a thermostat per room, and keep up as the record changes.

    Config entries used to do this, one room each. The record is ours now, so
    adding and taking away is ours too.
    """
    store: RoomStore = hass.data[DOMAIN]["store"]
    known: dict[str, RoomThermostat] = {}

    @callback
    def _sync() -> None:
        wanted = {room.id for room in store.rooms}
        added = [RoomThermostat(hass, room_id) for room_id in wanted - known.keys()]
        for entity in added:
            known[entity.unique_id] = entity
        if added:
            async_add_entities(added)
        for room_id in list(known.keys() - wanted):
            entity = known.pop(room_id)
            hass.async_create_task(entity.async_remove(force_remove=True))

    _sync()
    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_ROOMS, _sync))
    platform = entity_platform.async_get_current_platform()
    platform.async_register_entity_service(
        "hold", {vol.Required("temperature"): vol.All(vol.Coerce(float), vol.Range(min=5, max=30)),
                 vol.Optional("minutes"): vol.All(vol.Coerce(int), vol.Range(min=1, max=7 * 1440))},
        "async_hold")
    platform.async_register_entity_service("end_hold", None, "async_end_hold")


def _number(hass: HomeAssistant, entity_id: str | None) -> float | None:
    """A source reading, or None if it is missing or not a number."""
    if not entity_id:
        return None
    state = hass.states.get(entity_id)
    if state is None or state.state in ("unknown", "unavailable"):
        return None
    try:
        return float(state.state)
    except ValueError:
        return None


class RoomThermostat(ClimateEntity, RestoreEntity):
    # Named explicitly rather than derived from the device. Letting Home
    # Assistant compose a device name with an entity name produced
    # climate.living_room_living_room on one system and climate.bedroom on
    # another from identical code; this makes the id a function of the room's
    # name and nothing else.
    _attr_has_entity_name = False
    _attr_temperature_unit = UnitOfTemperature.CELSIUS
    # Push, not poll: the loop runs on its sources changing and on its own
    # tick. Home Assistant's polling would be a third caller with nothing to
    # add, and it outlives an entity that has been removed.
    _attr_should_poll = False

    def __init__(self, hass: HomeAssistant, room_id: str) -> None:
        self.hass = hass
        self._room_id = room_id
        room = hass.data[DOMAIN]["store"].room(room_id)
        # The id is the room's, which for a room that predates the record is
        # the id its config entry had. Nothing a dashboard points at moves.
        self._attr_unique_id = room_id
        self._attr_name = room.name
        self._watching: Callable[[], None] | None = None
        self._mode = HVACMode.OFF
        self._target = 21.0
        self._target_low = 20.0
        self._target_high = 25.0
        self._action = HVACAction.OFF
        self._state = control.LoopState(
            heaters_on=False,
            heaters_changed_at=0.0,
            cooler_on=False,
            cooler_changed_at=0.0,
        )
        self._demand = False
        self._frost = False
        self._retry: Callable[[], None] | None = None
        self._lost_since: float | None = None
        # A target set by hand while the schedule runs: {"target", "until" (ISO)}.
        self._hold: dict[str, Any] | None = None
        # The (period start, temperature) last put into the target.
        self._applied: tuple[datetime, float] | None = None
        # A device per room, so its thermostat and its demand sensor group
        # together and both take the room's name.
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, room_id)},
            name=room.name,
            manufacturer="Room Thermostat",
        )

    # --- what this room can do -------------------------------------------

    @property
    def _room(self) -> Room:
        """Read rather than held.

        An edited tolerance takes effect on the next loop with nothing rebuilt,
        because there is no copy of it here to go stale.
        """
        return self.hass.data[DOMAIN]["store"].room(self._room_id)

    @property
    def _sensor(self) -> str | None:
        return self._room.temperature_sensor

    @property
    def _humidity(self) -> str | None:
        return self._room.humidity_sensor

    @property
    def _cooler(self) -> str | None:
        return self._room.cooler

    @property
    def _heaters(self) -> list[str]:
        return list(self._room.heaters)

    @property
    def _inverted(self) -> set[str]:
        return set(self._room.inverted_heaters)

    @property
    def hvac_modes(self) -> list[HVACMode]:
        modes = [HVACMode.OFF]
        if self._heaters or (self._cooler and self._room.allow_ac_heat):
            modes.append(HVACMode.HEAT)
        if self._cooler:
            modes += [HVACMode.COOL, HVACMode.DRY, HVACMode.FAN_ONLY]
        if self._heaters and self._cooler:
            modes.append(HVACMode.HEAT_COOL)
        return modes

    @property
    def supported_features(self) -> ClimateEntityFeature:
        features = (
            ClimateEntityFeature.TARGET_TEMPERATURE
            | ClimateEntityFeature.TURN_ON
            | ClimateEntityFeature.TURN_OFF
        )
        if self._heaters and self._cooler:
            features |= ClimateEntityFeature.TARGET_TEMPERATURE_RANGE
        for control, attribute, flag in (
            ("fan_mode", "fan_modes", ClimateEntityFeature.FAN_MODE),
            ("swing_mode", "swing_modes", ClimateEntityFeature.SWING_MODE),
            ("swing_horizontal_mode", "swing_horizontal_modes",
             ClimateEntityFeature.SWING_HORIZONTAL_MODE),
            ("preset_mode", "preset_modes", ClimateEntityFeature.PRESET_MODE),
        ):
            if self._shows(control) and self._cooler_attribute(attribute):
                features |= flag
        return features

    def _shows(self, control: str) -> bool:
        """Whether this room offers one of the unit's controls.

        Absent means show everything the unit reports, which is what a room
        configured before this existed expects.
        """
        chosen = self._room.visible_controls
        return control in chosen if chosen is not None else True

    def _cooler_attribute(self, name: str) -> Any:
        """Whatever the unit says about itself, republished unchanged."""
        if not self._cooler:
            return None
        state = self.hass.states.get(self._cooler)
        return state.attributes.get(name) if state else None

    @property
    def fan_modes(self):
        return self._cooler_attribute("fan_modes") if self._shows("fan_mode") else None

    @property
    def fan_mode(self):
        return self._cooler_attribute("fan_mode") if self._shows("fan_mode") else None

    @property
    def swing_modes(self):
        return self._cooler_attribute("swing_modes") if self._shows("swing_mode") else None

    @property
    def swing_mode(self):
        return self._cooler_attribute("swing_mode") if self._shows("swing_mode") else None

    @property
    def swing_horizontal_modes(self):
        return self._cooler_attribute("swing_horizontal_modes") if self._shows("swing_horizontal_mode") else None

    @property
    def swing_horizontal_mode(self):
        return self._cooler_attribute("swing_horizontal_mode") if self._shows("swing_horizontal_mode") else None

    @property
    def preset_modes(self):
        return self._cooler_attribute("preset_modes") if self._shows("preset_mode") else None

    @property
    def preset_mode(self):
        return self._cooler_attribute("preset_mode") if self._shows("preset_mode") else None

    # --- what the room is doing ------------------------------------------

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """What this room is working with, so 'nothing happened' can be
        diagnosed from one state dump rather than from guesswork."""
        watched = [
            entity
            for entity in (self._sensor, self._humidity, self._cooler, *self._heaters)
            if entity
        ]
        heating_season, cooling_season = seasons.allowed(self.hass)
        missing = [
            entity
            for entity in watched
            if (state := self.hass.states.get(entity)) is None
            or state.state in ("unavailable", "unknown")
        ]
        return {
            "temperature_sensor": self._sensor,
            "humidity_sensor": self._humidity,
            "cooler": self._cooler,
            "heaters": self._heaters,
            "inverted_heaters": sorted(self._inverted),
            # The page joins a card to its room by this rather than by name.
            "room_id": self._room_id,
            "heat_demand": self._demand,
            "frost_protection": self._frost,
            "unavailable_devices": missing,
            # Why a room set to heat is sitting idle, without a trip to the
            # Seasons device to find out.
            "heating_season": heating_season,
            "cooling_season": cooling_season,
            # The house mode, and the target the room is held to because of it.
            "house_mode": self.hass.data[DOMAIN]["store"].house.mode,
            "effective_target": self._effective_target,
            "schedule_on": bool(self._room.schedule.get("on")),
            "scheduled_target": (cur[0] if (cur := scheduled_now(self._room.schedule, dt_util.now())) else None),
            "next_change": ({"at": nxt[0].isoformat(), "temp": nxt[1]} if (nxt := self._next_change()) else None),
            "hold": dict(self._hold) if self._hold else None,
        }

    @property
    def min_temp(self) -> float:
        """The unit's own limit, so we never offer a setpoint it would refuse.
        A room heated only by valves keeps Home Assistant's default range,
        which a valve does not care about either way."""
        limit = self._cooler_attribute("min_temp")
        return float(limit) if limit is not None else super().min_temp

    @property
    def max_temp(self) -> float:
        limit = self._cooler_attribute("max_temp")
        return float(limit) if limit is not None else super().max_temp

    @property
    def current_temperature(self):
        return _number(self.hass, self._sensor)

    @property
    def current_humidity(self):
        value = _number(self.hass, self._humidity)
        return None if value is None else int(value)

    @property
    def hvac_mode(self):
        return self._mode

    @property
    def hvac_action(self):
        return self._action

    # Exactly one kind of setpoint is reported at a time. Home Assistant
    # decides which control to draw from these, and offering both leaves the
    # card showing a single dial whose value heat_cool never reads.
    @property
    def target_temperature(self):
        return None if self._mode == HVACMode.HEAT_COOL else self._target

    @property
    def target_temperature_low(self):
        return self._target_low if self._mode == HVACMode.HEAT_COOL else None

    @property
    def target_temperature_high(self):
        return self._target_high if self._mode == HVACMode.HEAT_COOL else None

    # --- commands ---------------------------------------------------------

    async def async_set_hvac_mode(self, hvac_mode: HVACMode) -> None:
        self._mode = hvac_mode
        # A target set in another mode is not the schedule's: take it again.
        self._applied = None
        await self._apply()

    async def async_set_temperature(self, **kwargs: Any) -> None:
        if (value := kwargs.get("temperature")) is not None:
            self._target = float(value)
        if (value := kwargs.get("target_temp_low")) is not None:
            self._target_low = float(value)
        if (value := kwargs.get("target_temp_high")) is not None:
            self._target_high = float(value)
        # Changed by hand while the schedule runs: held until the next change.
        nxt = self._next_change()
        if nxt is not None and self._heats_on_schedule():
            self._hold = {"target": self._heating_target(), "until": nxt[0].isoformat()}
        await self._apply()

    # --- schedule and hold -------------------------------------------------

    def _heats_on_schedule(self) -> bool:
        """The schedule sets the heating target only; cooling is left alone."""
        return self._mode in (HVACMode.HEAT, HVACMode.HEAT_COOL)

    def _heating_target(self) -> float:
        return self._target_low if self._mode == HVACMode.HEAT_COOL else self._target

    def _set_heating_target(self, value: float) -> None:
        if self._mode == HVACMode.HEAT_COOL:
            self._target_low = value
        else:
            self._target = value

    def _next_change(self) -> tuple[datetime, float] | None:
        return next_change(self._room.schedule, dt_util.now())

    def _follow_schedule(self) -> None:
        """Put the scheduled temperature into the target at each change, unless held."""
        now = dt_util.now()
        if self._hold is not None:
            until = dt_util.parse_datetime(self._hold["until"])
            if until is None or until <= now:
                self._hold = None
                self._applied = None
        cur = scheduled_now(self._room.schedule, now)
        if cur is None:
            self._hold = None
            self._applied = None
            return
        if self._hold is not None or not self._heats_on_schedule():
            return
        temp, start = cur
        if self._applied != (start, temp):
            self._applied = (start, temp)
            self._set_heating_target(temp)

    async def async_hold(self, temperature: float, minutes: int | None = None) -> None:
        nxt = self._next_change()
        if nxt is None:
            raise ServiceValidationError(f"{self._room.name} has no schedule to hold against.")
        if not self._heats_on_schedule():
            raise ServiceValidationError(f"{self._room.name} is not heating; a hold is a heating target.")
        until = dt_util.now() + timedelta(minutes=minutes) if minutes else nxt[0]
        self._set_heating_target(float(temperature))
        self._hold = {"target": float(temperature), "until": until.isoformat()}
        await self._apply()

    async def async_end_hold(self) -> None:
        self._hold = None
        self._applied = None
        await self._apply()

    async def _forward(self, service: str, key: str, value: str) -> None:
        if not self._cooler:
            return
        await self.hass.services.async_call(
            "climate",
            service,
            {ATTR_ENTITY_ID: self._cooler, key: value},
            blocking=True,
        )

    async def async_set_fan_mode(self, fan_mode: str) -> None:
        await self._forward("set_fan_mode", "fan_mode", fan_mode)

    async def async_set_swing_mode(self, swing_mode: str) -> None:
        await self._forward("set_swing_mode", "swing_mode", swing_mode)

    async def async_set_swing_horizontal_mode(self, swing_horizontal_mode: str) -> None:
        await self._forward(
            "set_swing_horizontal_mode", "swing_horizontal_mode", swing_horizontal_mode
        )

    async def async_set_preset_mode(self, preset_mode: str) -> None:
        await self._forward("set_preset_mode", "preset_mode", preset_mode)

    # --- the loop ---------------------------------------------------------

    def _config(self) -> control.RoomConfig:
        room = self._room
        heating_allowed, cooling_allowed = seasons.allowed(self.hass)
        heat_override, cool_override = seasons.overrides(self.hass)
        return control.RoomConfig(
            has_cooler=bool(self._cooler),
            has_heater=bool(self._heaters),
            cooling_strategy=room.cooling_strategy,
            offset_correction=room.offset_correction,
            parked_setpoint=room.parked_setpoint,
            cool_cold_tolerance=room.cool_cold_tolerance,
            cool_hot_tolerance=room.cool_hot_tolerance,
            cool_min_on=room.cool_min_on,
            cool_min_off=room.cool_min_off,
            heat_cold_tolerance=room.heat_cold_tolerance,
            heat_hot_tolerance=room.heat_hot_tolerance,
            heat_min_on=room.heat_min_on,
            heat_min_off=room.heat_min_off,
            valve_travel=room.valve_travel,
            allow_ac_heat=room.allow_ac_heat,
            frost_temperature=room.frost_temperature,
            frost_recovery=DEFAULT_FROST_RECOVERY,
            warm_on=DEFAULT_WARM_ON,
            warm_off=DEFAULT_WARM_OFF,
            heating_allowed=heating_allowed,
            cooling_allowed=cooling_allowed,
            heat_override=heat_override,
            cool_override=cool_override,
        )

    def _request(self) -> tuple[str, float, float, float]:
        """The room's own request, as the house mode lets it stand."""
        house = self.hass.data[DOMAIN]["store"].house
        return house_request(house.mode, house.away_temperature, str(self._mode),
                             self._target, self._target_low, self._target_high)

    @property
    def _effective_target(self) -> float | None:
        hvac_mode, target, low, _high = self._request()
        if hvac_mode == "off":
            return None
        return low if hvac_mode == "heat_cool" else target

    async def _apply(self) -> None:
        now = dt_util.utcnow().timestamp()
        self._follow_schedule()
        hvac_mode, target, low, high = self._request()
        decision = control.decide(
            self._config(),
            control.Readings(
                room_temperature=_number(self.hass, self._sensor),
                room_humidity=_number(self.hass, self._humidity),
                cooler_temperature=(
                    self._cooler_attribute("current_temperature")
                    if self._cooler
                    else None
                ),
            ),
            control.Request(
                hvac_mode=hvac_mode,
                target=target,
                target_low=low,
                target_high=high,
            ),
            self._state,
            now=now,
        )
        self._state = decision.state
        self._action = ACTIONS[decision.hvac_action]
        self._schedule_retry(decision.retry_after)
        self._frost = decision.frost_active
        self._report_sensor(decision.sensor_lost, now)

        await self._command(decision)

        if decision.heat_demand != self._demand:
            self._demand = decision.heat_demand
            self.hass.data[DOMAIN].setdefault(self._room_id, {})["demand"] = (
                self._demand
            )
            async_dispatcher_send(
                self.hass, SIGNAL_DEMAND, self._room_id, self._demand
            )

        self.async_write_ha_state()

    async def _command(self, decision: control.Decision) -> None:
        """Issue only the calls that would change something.

        The loop runs every thirty seconds whether or not anything moved, so
        commanding unconditionally would fill the log with service calls and
        keep re-sending a setpoint the unit already has. Comparing against what
        the devices actually report also means a valve someone flipped by hand
        is put back rather than quietly ignored.
        """
        # Grouped by domain, because a room may mix a radiator valve with a
        # relay-driven loop and they take different services.
        stale: dict[tuple[str, bool], list[str]] = {}
        for heater in self._heaters:
            domain = heater.split(".")[0]
            if domain not in HEATERS:
                continue
            state = self.hass.states.get(heater)
            # A device that is missing or unavailable is not commanded at all:
            # driving a side that has gone shouts into the void, and the call
            # would fail anyway.
            if state is None or state.state in ("unavailable", "unknown"):
                continue
            # A normally-open actuator is energised to *stop* heat, so heating
            # the room means telling it the opposite of everything else.
            energise = decision.heaters_on != (heater in self._inverted)
            _, settled = HEATERS[domain][energise]
            # "opening" counts as already told: a valve reports it for minutes.
            if state.state in settled:
                continue
            stale.setdefault((domain, energise), []).append(heater)

        for (domain, energise), entities in stale.items():
            service, _ = HEATERS[domain][energise]
            await self.hass.services.async_call(
                domain, service, {ATTR_ENTITY_ID: entities}, blocking=False
            )

        if decision.cooler is None or not self._cooler:
            return
        current = self.hass.states.get(self._cooler)
        if current is None or current.state in ("unavailable", "unknown"):
            return
        if current.state != decision.cooler.hvac_mode:
            await self.hass.services.async_call(
                "climate",
                "set_hvac_mode",
                {ATTR_ENTITY_ID: self._cooler, "hvac_mode": decision.cooler.hvac_mode},
                blocking=False,
            )
        target = decision.cooler.target
        if target is not None and current.attributes.get("temperature") != target:
            await self.hass.services.async_call(
                "climate",
                "set_temperature",
                {ATTR_ENTITY_ID: self._cooler, "temperature": target},
                blocking=False,
            )

    def _schedule_retry(self, after: float | None) -> None:
        """Come back when a held change becomes allowed.

        Without this the loop next runs on a source change or the thirty
        second tick, so a change refused by a minimum time sits there until
        something unrelated wakes it — which looks like the room ignoring you
        until you ask a second time.
        """
        if self._retry is not None:
            self._retry()
            self._retry = None
        if after is None:
            return

        # A second's grace, so the minimum has certainly elapsed on arrival.
        self._retry = async_call_later(self.hass, after + 1, self._wake)

    @callback
    def _wake(self, _now=None) -> None:
        """Run the loop from the event loop.

        Decorated, and passed as itself rather than wrapped in a lambda: an
        undecorated callable is run in an executor thread, and creating a task
        from there is not safe.
        """
        self._retry = None
        self.hass.async_create_task(self._apply())

    @callback
    def _unwatch(self) -> None:
        if self._watching is not None:
            self._watching()
            self._watching = None

    @callback
    def _resubscribe(self) -> None:
        """Watch whatever this room currently reads.

        Called again when the room is edited, because a room given a different
        sensor must stop listening to the old one — and a room that kept
        listening to it would look like one ignoring the change.
        """
        self._unwatch()
        watched = [
            entity
            for entity in (
                self._sensor,
                self._humidity,
                self._cooler,
                # A season flipping is acted on at once rather than at the next
                # tick, like any other input this room reads.
                *seasons.season_entity_ids(self.hass),
            )
            if entity
        ]
        if not watched:
            return

        @callback
        def _changed(_: Event) -> None:
            self.hass.async_create_task(self._apply())

        self._watching = async_track_state_change_event(self.hass, watched, _changed)

    @callback
    def _house_changed(self) -> None:
        # The same signal says a room was taken away; this may be that room.
        if self.hass.data[DOMAIN]["store"].room(self._room_id) is not None:
            self.hass.async_create_task(self._apply())

    @callback
    def _room_changed(self, room_id: str) -> None:
        """A room that has been edited may watch different entities, and may
        have been renamed."""
        if room_id != self._room_id:
            return
        self._attr_name = self._room.name
        self._resubscribe()
        self.hass.async_create_task(self._apply())

    def _report_sensor(self, lost: bool, now: float) -> None:
        """A heating system that fails silent in winter is not acceptable.

        The loop acts on a missing reading at once; the human is told only once
        it has stayed missing, so a restart does not raise one false alarm per
        room. The thirty second tick is what raises it if nothing else runs.
        """
        issue = f"sensor_lost_{self._room_id}"
        if not lost:
            self._lost_since = None
            ir.async_delete_issue(self.hass, DOMAIN, issue)
            return
        if self._lost_since is None:
            self._lost_since = now
        if now - self._lost_since >= SENSOR_LOST_SECONDS:
            ir.async_create_issue(
                self.hass,
                DOMAIN,
                issue,
                is_fixable=False,
                severity=ir.IssueSeverity.WARNING,
                translation_key="sensor_lost",
                translation_placeholders={
                    "room": self._room.name,
                    "sensor": self._sensor or "",
                },
            )

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        if (last := await self.async_get_last_state()) is not None:
            if last.state in self.hvac_modes:
                self._mode = HVACMode(last.state)
            self._target = last.attributes.get("temperature") or self._target
            hold = last.attributes.get("hold")
            if isinstance(hold, dict) and isinstance(hold.get("target"), (int, float)) \
                    and (until := dt_util.parse_datetime(str(hold.get("until")))) and until > dt_util.now():
                self._hold = {"target": float(hold["target"]), "until": until.isoformat()}
                if self._heats_on_schedule():
                    self._set_heating_target(self._hold["target"])

        self._resubscribe()
        self.async_on_remove(lambda: self._unwatch())
        self.async_on_remove(
            async_dispatcher_connect(self.hass, SIGNAL_ROOM, self._room_changed)
        )
        # The house record changed: the house mode may have.
        self.async_on_remove(
            async_dispatcher_connect(self.hass, SIGNAL_ROOMS, self._house_changed)
        )
        self.async_on_remove(
            async_track_time_interval(self.hass, self._wake, TICK)
        )
        self.async_on_remove(lambda: self._schedule_retry(None))
        await self._apply()
