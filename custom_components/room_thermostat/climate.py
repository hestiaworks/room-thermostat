"""The room's thermostat.

This is an adapter and nothing more: it reads the source entities, hands their
values to control.decide, and carries out what comes back. Every rule lives in
control.py, where it can be tested without a house.
"""

from __future__ import annotations

import math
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
from homeassistant.helpers import entity_registry as er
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

from . import control, mixing, seasons
from dataclasses import replace as _replace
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
    SIGNAL_CALL,
    SIGNAL_DEMAND,
    SIGNAL_FLOOR,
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


# A Min/Max helper of these kinds is read through its sensors, so that one of
# them going offline is seen (and held) rather than hidden: the helper itself
# just carries on with whatever is left, which looks like a real reading.
HELPER_KINDS = ("mean", "median")


def helper_members(hass: HomeAssistant, entity_id: str) -> tuple[str, list[str]] | None:
    """(kind, sensors) of a Min/Max helper made in the UI, or None."""
    entry_id = getattr(er.async_get(hass).async_get(entity_id), "config_entry_id", None)
    entry = hass.config_entries.async_get_entry(entry_id) if entry_id else None
    if entry is None or entry.domain != "min_max":
        return None
    kind, ids = entry.options.get("type"), entry.options.get("entity_ids")
    if kind not in HELPER_KINDS or not isinstance(ids, (list, tuple)) or len(ids) < 2:
        return None
    return kind, [str(x) for x in ids]


def _one(hass: HomeAssistant, entity_id: str, stale_s: float, now: float, hold_s: float,
         memory: dict[str, list] | None) -> dict[str, Any]:
    """One sensor: live, holding its last reading while briefly offline, or silent."""
    value = _number(hass, entity_id)
    state = hass.states.get(entity_id)
    if value is not None:
        if memory is not None:
            memory[entity_id] = [value, None]
        reported = getattr(state, "last_reported", None) or state.last_updated
        live = now - reported.timestamp() < stale_s
        # No report time here: it moves with every report, and the recorder
        # would write the thermostat each time. The page reads it from the sensor.
        return {"entity_id": entity_id, "value": value, "live": live, "state": "live" if live else "silent"}
    held = memory.get(entity_id) if memory is not None else None
    if held is not None and hold_s > 0:
        if held[1] is None:
            held[1] = now  # offline from now
        if now - held[1] < hold_s:
            return {"entity_id": entity_id, "value": held[0], "live": True, "state": "holding",
                    "offline_since": held[1], "until": held[1] + hold_s}
    return {"entity_id": entity_id, "value": None, "live": False, "state": "silent"}


def sensor_readings(hass: HomeAssistant, entity_ids: list[str], stale_s: float,
                    now: float, hold_s: float = 0.0,
                    memory: dict[str, list] | None = None) -> list[dict[str, Any]]:
    """Each sensor's value, and whether it is live: a number that reported
    within the room's silent limit. A silent one keeps its last value here,
    for the page, but is left out of the average.

    With a memory, a sensor that goes offline keeps its last reading for hold_s
    ("holding"), and a Min/Max helper is worked out from its own sensors, each
    held the same way."""
    out = []
    for entity_id in entity_ids:
        members = helper_members(hass, entity_id) if memory is not None else None
        if members is None:
            out.append(_one(hass, entity_id, stale_s, now, hold_s, memory))
            continue
        kind, ids = members
        parts = [_one(hass, m, stale_s, now, hold_s, memory) for m in ids]
        values = sorted(p["value"] for p in parts if p["live"] and p["value"] is not None)
        value = None
        if values:
            mid = len(values) // 2
            value = (values[mid] if len(values) % 2 else (values[mid - 1] + values[mid]) / 2) if kind == "median" \
                else sum(values) / len(values)
            value = round(value, 2)
        states = {p["state"] for p in parts}
        state = "live" if states == {"live"} else "holding" if value is not None else "silent"
        out.append({"entity_id": entity_id, "value": value, "live": value is not None, "state": state,
                    "kind": kind, "members": parts})
    return out


def leader_call(hass: HomeAssistant, leader: str) -> tuple[bool, bool, float | None] | None:
    """(calls for heat, frost-protecting, effective target) of a followed room, or
    None while it gives nothing to follow: gone, not yet started, or with no
    reading itself."""
    data = hass.data.get(DOMAIN, {})
    store = data.get("store")
    if store is None or store.room(leader) is None:
        return None
    call = data.get("calls", {}).get(leader)
    if call is None or not call[2]:
        return None
    return call[0], call[1], (call[3] if len(call) > 3 else None)


def average(readings: list[dict[str, Any]]) -> float | None:
    values = [r["value"] for r in readings if r["live"] and r["value"] is not None and math.isfinite(r["value"])]
    return round(sum(values) / len(values), 2) if values else None


def _number(hass: HomeAssistant, entity_id: str | None) -> float | None:
    """A source reading, or None if it is missing or not a number."""
    if not entity_id:
        return None
    state = hass.states.get(entity_id)
    if state is None or state.state in ("unknown", "unavailable"):
        return None
    try:
        value = float(state.state)
    except ValueError:
        return None
    # nan and inf are a sensor's fault, not a temperature: missing, not poison.
    return value if math.isfinite(value) else None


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
        # Each sensor's last reading, [value, offline since or None]: a sensor that
        # goes offline keeps it for the room's hold_minutes (sensor_readings).
        self._held: dict[str, list] = {}
        # A target set by hand while the schedule runs: {"target", "until" (ISO)}.
        self._hold: dict[str, Any] | None = None
        # Whether the hold ends at the next change (re-worked when the schedule is edited).
        self._hold_next = False
        # The (period start, temperature) last put into the target.
        self._applied: tuple[datetime, float] | None = None
        # The next change, started early by the forecast: (at, temperature).
        self._early: tuple[datetime, float] | None = None
        # The scheduled target the early start replaced, to go back to if the schedule is switched off.
        self._before_early: float | None = None
        self._decision: control.Decision | None = None
        self._floor_sent: dict[str, Any] | None = None
        # Mixing the air with the unit's fan (mixing.py): the run, and when we last told the unit anything.
        self._mix = mixing.MixState()
        self._mix_why: str | None = None
        self._ac_cmd_at: float | None = None
        # Changes to the unit before the room started are no one's: a restart sets every state anew.
        self._mix_from: float | None = None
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
    def _sensors(self) -> list[str]:
        """Every temperature sensor, the first one first."""
        room = self._room
        return [s for s in (room.temperature_sensor, *room.extra_sensors) if s]

    @property
    def _following(self) -> str | None:
        """The room this one follows: only a room with no sensor of its own does."""
        room = self._room
        if room is None:
            return None
        return room.follow if room.follow and not self._sensors else None

    def _readings(self) -> list[dict[str, Any]]:
        return sensor_readings(self.hass, self._sensors, self._room.stale_minutes * 60.0,
                               dt_util.utcnow().timestamp(), self._room.hold_minutes * 60.0, self._held)

    def _window_since(self) -> float | None:
        """When the first open window or door opened, or None while all are shut."""
        opened = [st.last_changed.timestamp() for w in self._room.windows
                  if (st := self.hass.states.get(w)) is not None and st.state == "on"]
        return min(opened) if opened else None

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
        heats = bool(self._heaters) or self._room.floor
        # A follower with only an air conditioner heats with it, with the room it follows.
        if heats or (self._cooler and (self._room.allow_ac_heat or self._room.follow)):
            modes.append(HVACMode.HEAT)
        if self._cooler:
            modes += [HVACMode.COOL, HVACMode.DRY, HVACMode.FAN_ONLY]
        if heats and self._cooler:
            modes.append(HVACMode.HEAT_COOL)
        return modes

    @property
    def supported_features(self) -> ClimateEntityFeature:
        features = (
            ClimateEntityFeature.TARGET_TEMPERATURE
            | ClimateEntityFeature.TURN_ON
            | ClimateEntityFeature.TURN_OFF
        )
        if (self._heaters or self._room.floor) and self._cooler:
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
            for entity in (*self._sensors, self._humidity, self._cooler, *self._heaters)
            if entity
        ]
        room = self._room
        decision = self._decision
        since = self._window_since()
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
            # 0.24: the Home Assistant areas (ids) this room is; Underfloor heating reads them.
            "areas": list(room.areas),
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
            "early_start": ({"change_at": self._early[0].isoformat(), "temp": self._early[1]} if self._early else None),
            # 0.22: what the page draws for sensors, windows and the heat sources.
            "sensor_count": len(self._sensors),
            "sensors": self._readings(),
            "window_open": since is not None,
            "window_since": since,
            "window_paused": bool(decision and decision.window_paused),
            "ac_boosting": bool(decision and decision.ac_boosting),
            "floor": room.floor,
            "floor_demand": bool(decision and decision.floor_on),
            # 0.27: kept across a restart, so a room inside its band carries on as it was.
            "heaters_on": bool(decision and decision.heaters_on),
            "keep_warm": room.keep_warm and room.floor,
            "follow": self._following,
            "heat_call": bool(decision and decision.heat_call),
            # 0.25: the air conditioner's fan mixing the air (mixing.py).
            "mixing": ({"on": self._mix.until is not None, "until": self._mix.until,
                        "next_at": mixing.next_start(self._mix_settings(), self._mix), "why_not": self._mix_why,
                        "fan": (self._mix_fan(st) if (st := self.hass.states.get(self._cooler)) else None)}
                       if room.mix_air and self._cooler else None),
            "mixing_state": self._mix.to_dict(),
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
        return average(self._readings())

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
            self._hold_next = True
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
            # The schedule went off during an early start: back to the target the schedule had then.
            if self._early is not None and self._before_early is not None and self._hold is None \
                    and self._heats_on_schedule():
                self._set_heating_target(self._before_early)
            self._hold = None
            self._applied = None
            self._early = None
            self._before_early = None
            return
        if self._hold is not None or not self._heats_on_schedule():
            self._early = None
            return
        temp, start = cur
        # The forecast may start the next change early (forecaster.py); a hold and the house mode still win.
        self._early = self._early_start(now)
        if self._early is not None:
            self._before_early = temp
            start, temp = self._early
        else:
            self._before_early = None
        if self._applied != (start, temp):
            self._applied = (start, temp)
            self._set_heating_target(temp)

    def _early_start(self, now: datetime) -> tuple[datetime, float] | None:
        """(the next change, its temperature) when the forecast has started it early."""
        forecaster = self.hass.data[DOMAIN].get("forecast")
        plan = forecaster.early_start(self._room_id, now.timestamp()) if forecaster else None
        nxt = self._next_change()
        if plan is None or nxt is None:
            return None
        # Only the change it was worked out for: an edited schedule waits for the next refresh.
        if abs(nxt[0].timestamp() - plan["change_at"]) >= 1 or nxt[1] != plan["temp"]:
            return None
        return nxt

    async def async_hold(self, temperature: float, minutes: int | None = None) -> None:
        nxt = self._next_change()
        if nxt is None:
            raise ServiceValidationError(f"{self._room.name} has no schedule to hold against.")
        if not self._heats_on_schedule():
            raise ServiceValidationError(f"{self._room.name} is not heating; a hold is a heating target.")
        until = dt_util.now() + timedelta(minutes=minutes) if minutes else nxt[0]
        self._set_heating_target(float(temperature))
        self._hold = {"target": float(temperature), "until": until.isoformat()}
        self._hold_next = not minutes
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
            has_floor=room.floor,
            boost_start=room.boost_start,
            boost_stop=room.boost_stop,
            window_delay=room.window_delay_min * 60.0,
            window_pause_cooling=room.window_pause_cooling,
            keep_warm=room.keep_warm,
            keep_warm_margin=room.keep_warm_margin,
            floor_linked=bool(self.hass.data[DOMAIN]["store"].house.ufh_link),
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
        reading = average(self._readings())
        leader = self._following
        # A followed room that is blind, gone or not yet started leaves this one
        # blind too: it warms through, as any room with no reading does.
        call = leader_call(self.hass, leader) if leader else None
        decision = control.decide(
            self._config(),
            control.Readings(
                room_temperature=reading,
                room_humidity=_number(self.hass, self._humidity),
                cooler_temperature=(
                    self._cooler_attribute("current_temperature")
                    if self._cooler
                    else None
                ),
                window_open_since=self._window_since(),
                follow_call=(call[0] if call else None),
                follow_frost=bool(call and call[1]),
                follow_target=(call[2] if call else None),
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
        self._decision = decision
        self._action = ACTIONS[decision.hvac_action]
        self._schedule_retry(decision.retry_after)
        self._frost = decision.frost_active
        self._report_sensor(decision.sensor_lost, now)

        running = await self._mix_pass(decision, hvac_mode, now)
        await self._command(_replace(decision, cooler=None) if running and (
            decision.cooler is None or decision.cooler.hvac_mode == "off") else decision)

        # What the boiler is asked for: radiator water whenever the radiators
        # want it, floor water only when the floor alone does.
        room = self._room
        legacy = any("under_floor" in h for h in room.heaters)
        kind = "radiator" if decision.radiator_demand and not legacy else (
            "floor" if room.floor or legacy else "radiator")
        mine = self.hass.data[DOMAIN].setdefault(self._room_id, {})
        demand_changed = decision.heat_demand != self._demand or (
            decision.heat_demand and mine.get("kind") != kind)
        mine["kind"] = kind
        if demand_changed:
            self._demand = decision.heat_demand
            mine["demand"] = self._demand
        # Written before anyone is told, so what they read back (the boiler's
        # reason reads this room's target) is this decision and not the last.
        self.async_write_ha_state()
        if demand_changed:
            async_dispatcher_send(
                self.hass, SIGNAL_DEMAND, self._room_id, self._demand
            )

        # The rooms that follow this one obey its call.
        calls = self.hass.data[DOMAIN].setdefault("calls", {})
        call = (decision.heat_call, decision.frost_active, reading is not None, self._effective_target)
        if calls.get(self._room_id) != call:
            calls[self._room_id] = call
            async_dispatcher_send(self.hass, SIGNAL_CALL, self._room_id)

        self._publish_floor(decision, reading, hvac_mode, target, low)

    def _publish_floor(self, decision: control.Decision, reading: float | None,
                       hvac_mode: str, target: float, low: float) -> None:
        """What a floor room asks Underfloor heating for; None once it is not a floor room.

        The window goes as it is, at once: Underfloor heating applies its own,
        longer delay, because a floor barely cools in a short airing.
        """
        payload = None
        if self._room.floor:
            effective = None if hvac_mode == "off" else low if hvac_mode == "heat_cool" else target
            payload = {
                "room": self._room_id, "demand": decision.floor_on, "temperature": reading,
                "target": effective, "window_open": self._window_since() is not None,
                "frost": decision.frost_active,
            }
        if payload == self._floor_sent:
            return
        self._floor_sent = payload
        self.hass.data[DOMAIN].setdefault("floor", {})[self._room_id] = payload
        async_dispatcher_send(self.hass, SIGNAL_FLOOR, self._room_id, payload)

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
            self._ac_cmd_at = dt_util.utcnow().timestamp()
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

    def _mix_settings(self) -> mixing.MixSettings:
        room = self._room
        return mixing.MixSettings(run_s=room.mix_run, every_s=room.mix_every, when=room.mix_when,
                                  quiet_from=room.mix_quiet_from, quiet_to=room.mix_quiet_to, fan=room.mix_fan)

    def _mix_fan(self, state) -> str | None:
        """The speed to run at: the one chosen if the unit has it, else its first (lowest) listed."""
        modes = [m for m in (state.attributes.get("fan_modes") or []) if isinstance(m, str)]
        want = self._room.mix_fan
        if want and want in modes:
            return want
        for m in ("low", "Low", "quiet", "Quiet", "silent", "Silent"):
            if m in modes:
                return m
        return None

    async def _mix_pass(self, decision: control.Decision, hvac_mode: str, now: float) -> bool:
        """Start, keep or stop a run of the unit's fan alone. True while one runs."""
        room = self._room
        unit = self.hass.states.get(self._cooler) if self._cooler else None
        if not room.mix_air or unit is None or unit.state in ("unavailable", "unknown"):
            if self._mix.until is not None and unit is not None and unit.state == "fan_only":
                await self._mix_unit("off", None, now)
            self._mix = _replace(self._mix, until=None)
            self._mix_why = None
            return False
        if "fan_only" not in (unit.attributes.get("hvac_modes") or []):
            self._mix_why = "this air conditioner has no fan-only mode"
            return False
        if self._mix_from is None:
            self._mix_from = now
        heating_season = seasons.allowed(self.hass)[0]
        sit = mixing.Situation(
            window_open=self._window_since() is not None,
            heating=bool(decision.heaters_on or decision.floor_on),
            season=heating_season and hvac_mode in ("heat", "heat_cool"),
            unit_free=decision.cooler is None or decision.cooler.hvac_mode == "off",
            unit_mode=unit.state,
            unit_changed_at=unit.last_changed.timestamp(),
            own_at=max(self._ac_cmd_at or 0.0, self._mix_from),
        )
        local = dt_util.as_local(dt_util.utc_from_timestamp(now))
        before = self._mix
        self._mix, action, self._mix_why = mixing.step(self._mix_settings(), self._mix, sit, now, local.hour * 60 + local.minute)
        if action == "start":
            fan_before = unit.attributes.get("fan_mode")
            self._mix = _replace(self._mix, fan_before=fan_before if isinstance(fan_before, str) else None)
            await self._mix_unit("fan_only", self._mix_fan(unit), now)
            self._mix_log(f"mixing the air for {round(room.mix_run / 60)} min")
        elif action == "stop":
            await self._mix_unit("off", before.fan_before, now)
            self._mix = _replace(self._mix, fan_before=None)
            self._mix_log("stopped mixing the air" + (f": {self._mix_why}" if self._mix_why else ""))
        elif action == "let_go":
            self._mix_log("stopped mixing the air: the air conditioner was taken over")
        return self._mix.until is not None

    async def _mix_unit(self, mode: str, fan: str | None, now: float) -> None:
        self._ac_cmd_at = now
        unit = self.hass.states.get(self._cooler)
        if mode == "fan_only" and fan and unit is not None and unit.attributes.get("fan_mode") != fan:
            await self.hass.services.async_call("climate", "set_hvac_mode",
                                                {ATTR_ENTITY_ID: self._cooler, "hvac_mode": "fan_only"}, blocking=False)
            await self.hass.services.async_call("climate", "set_fan_mode",
                                                {ATTR_ENTITY_ID: self._cooler, "fan_mode": fan}, blocking=False)
            return
        if unit is None or unit.state != mode:
            await self.hass.services.async_call("climate", "set_hvac_mode",
                                                {ATTR_ENTITY_ID: self._cooler, "hvac_mode": mode}, blocking=False)
        if mode == "off" and fan and unit is not None and unit.attributes.get("fan_mode") != fan:
            await self.hass.services.async_call("climate", "set_fan_mode",
                                                {ATTR_ENTITY_ID: self._cooler, "fan_mode": fan}, blocking=False)

    def _mix_log(self, what: str) -> None:
        if "logbook" not in self.hass.config.components:
            return
        from homeassistant.components.logbook import async_log_entry

        async_log_entry(self.hass, self._room.name, what, domain=DOMAIN, entity_id=self.entity_id)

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
                *self._sensors,
                *self._room.windows,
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
        if self._hold is not None and self._hold_next:
            # Held "until the next change": the change may have moved.
            nxt = self._next_change()
            if nxt is None:
                self._hold = None
                self._hold_next = False
                self._applied = None
            else:
                self._hold = {**self._hold, "until": nxt[0].isoformat()}
        self._resubscribe()
        self.hass.async_create_task(self._apply())

    @callback
    def _call_changed(self, room_id: str) -> None:
        # The record may have lost this room a moment before its entity goes.
        if self._room is None:
            return
        if room_id == self._following:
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
                    "sensor": ", ".join(self._sensors),
                },
            )

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        if (last := await self.async_get_last_state()) is not None:
            if last.state in self.hvac_modes:
                self._mode = HVACMode(last.state)
            self._target = last.attributes.get("temperature") or self._target
            self._mix = mixing.MixState.from_dict(last.attributes.get("mixing_state"))
            # 0.27: the heat calls from before the restart. Without them a room
            # between its start and stop points waited for the start point again.
            if last.state == HVACMode.HEAT:
                self._state = _replace(self._state, heaters_on=last.attributes.get("heaters_on") is True,
                                       floor_on=last.attributes.get("floor_demand") is True)
            # The readings from before the restart: a sensor still offline as it
            # starts holds the one it had (sensor_readings).
            for r in last.attributes.get("sensors") or []:
                for x in [r, *(r.get("members") or [])] if isinstance(r, dict) else []:
                    if (isinstance(x, dict) and isinstance(x.get("value"), (int, float))
                            and x.get("live") is not False and x.get("state", "live") != "silent"):
                        self._held.setdefault(str(x.get("entity_id")), [float(x["value"]), None])
            hold = last.attributes.get("hold")
            if isinstance(hold, dict) and isinstance(hold.get("target"), (int, float)) \
                    and (until := dt_util.parse_datetime(str(hold.get("until")))) and until > dt_util.now():
                self._hold = {"target": float(hold["target"]), "until": until.isoformat()}
                nxt = self._next_change()
                self._hold_next = nxt is not None and nxt[0] == until
                if self._heats_on_schedule():
                    self._set_heating_target(self._hold["target"])

        self._resubscribe()
        self.async_on_remove(lambda: self._unwatch())
        self.async_on_remove(
            async_dispatcher_connect(self.hass, SIGNAL_ROOM, self._room_changed)
        )
        self.async_on_remove(
            async_dispatcher_connect(self.hass, SIGNAL_CALL, self._call_changed)
        )
        # The house record changed: the house mode may have.
        self.async_on_remove(
            async_dispatcher_connect(self.hass, SIGNAL_ROOMS, self._house_changed)
        )
        self.async_on_remove(
            async_track_time_interval(self.hass, self._wake, TICK)
        )
        self.async_on_remove(lambda: self._schedule_retry(None))
        self.async_on_remove(self._drop_floor)
        await self._apply()

    @callback
    def _drop_floor(self) -> None:
        """A room taken away stops asking Underfloor heating at once. Not on a
        reload or a restart: the room is still there, and will ask again."""
        store = self.hass.data.get(DOMAIN, {}).get("store")
        if self._floor_sent is not None and store is not None and store.room(self._room_id) is None:
            self._floor_sent = None
            async_dispatcher_send(self.hass, SIGNAL_FLOOR, self._room_id, None)
