"""Asking the boiler for heat (heating-modules contract, this side).

While the boiler is linked, every room that wants heat calls
`ebus_boiler.request_heat` at once and again every 60 s, and
`ebus_boiler.cancel_heat` when it stops wanting heat. The boiler decides the
flow; a room says it wants heat, and whether that is from radiators or from
the floor.

A radiator room also tells the boiler what its adaptive flow and weather curve
need (Boiler 0.1.24): the room's temperature, the target it is held to, how
fast it is warming, and the house's outdoor average. A boiler older than that
refuses them as keys it does not know, and is then asked without them.
"""

from __future__ import annotations

import logging
import math
from collections import deque
from datetime import timedelta
from typing import Any, Literal

import voluptuous as vol
from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED, ConfigEntry, ConfigEntryChange
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, ServiceNotFound
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.util import dt as dt_util

from .const import DOMAIN, SIGNAL_DEMAND
from .model import Room
from .store import RoomStore

_LOGGER = logging.getLogger(__name__)
BOILER = "ebus_boiler"
# The linked modules, and the house field each link lives in.
LINKS = {BOILER: "boiler_link", "underfloor_heating": "ufh_link"}
RENEW = timedelta(seconds=60)
# How fast a room warms is the trend of its temperature over the last half
# hour: long enough that a sensor read to a tenth of a degree gives a steady
# slope, short enough to see the boiler's last flow change (it waits 30 min
# between steps). Under 20 minutes of readings there is no rate to give.
RATE_WINDOW = 30 * 60
RATE_MIN_SPAN = 20 * 60
# What the boiler takes (its request_heat schema). A value outside these would
# have the whole request refused, so it is left out instead.
ROOM_RANGE = (-30.0, 60.0)
OUTDOOR_RANGE = (-50.0, 50.0)
RATE_RANGE = (-10.0, 10.0)
# The keys only a Boiler from 0.1.24 knows.
ADAPTIVE_KEYS = ("temperature", "target", "outdoor", "rate")


def heat_kind(room: Room) -> Literal["radiator", "floor"]:
    """Floor for a room heated by Underfloor heating.

    A room still wired with a loop relay as its heater (from before it could
    say so) keeps asking as a floor, so its boiler request does not change
    under it until it is moved to Underfloor heating.
    """
    if room.floor or any("under_floor" in heater for heater in room.heaters):
        return "floor"
    return "radiator"


def warming_rate(samples) -> float | None:
    """°C an hour: the least-squares slope of (time s, temperature °C) samples.

    A slope through every reading rather than last minus first, so one reading
    that ticks over to the next tenth of a degree does not swing the rate.
    None until the readings span RATE_MIN_SPAN.
    """
    samples = list(samples)
    if len(samples) < 2 or samples[-1][0] - samples[0][0] < RATE_MIN_SPAN:
        return None
    n = len(samples)
    mean_t = sum(t for t, _ in samples) / n
    mean_v = sum(v for _, v in samples) / n
    spread = sum((t - mean_t) ** 2 for t, _ in samples)
    if spread <= 0:
        return None
    slope = sum((t - mean_t) * (v - mean_v) for t, v in samples) / spread
    return slope * 3600.0


def _number(value: Any) -> float | None:
    """A finite number, or None. A bool is not a temperature, though Python counts it as an int."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    value = float(value)
    return value if math.isfinite(value) else None


def adaptive_fields(temperature: Any, target: Any, outdoor: Any, rate: Any) -> dict[str, float]:
    """The values the boiler's adaptive flow and weather curve read, without the unknown ones.

    An unknown value is left out rather than sent as null (the boiler takes a
    number or nothing), and so is one outside what the boiler accepts, which
    would otherwise have it refuse the whole request and leave the room cold.
    """
    fields = {}
    for key, value, (low, high) in (("temperature", temperature, ROOM_RANGE), ("target", target, ROOM_RANGE),
                                    ("outdoor", outdoor, OUTDOOR_RANGE), ("rate", rate, RATE_RANGE)):
        value = _number(value)
        if value is not None and low <= value <= high:
            fields[key] = round(value, 2)
    return fields


def _unknown_keys(err: vol.Invalid, keys) -> bool:
    """Whether the boiler refused some of `keys` as keys it does not know (a Boiler before 0.1.24)."""
    errors = err.errors if isinstance(err, vol.MultipleInvalid) else [err]
    return any(list(e.path)[:1] and e.path[0] in keys and "extra keys" in str(e.msg) for e in errors)


def _older_boiler(err: Exception) -> bool:
    """Whether a refusal says the boiler does not know the adaptive keys, however it was wrapped."""
    seen = err
    while seen is not None:
        if isinstance(seen, vol.Invalid) and _unknown_keys(seen, ADAPTIVE_KEYS):
            return True
        text = str(seen)
        if "extra keys not allowed" in text and any(key in text for key in ADAPTIVE_KEYS):
            return True
        seen = seen.__cause__ or seen.__context__
    return False


class BoilerLink:
    def __init__(self, hass: HomeAssistant, store: RoomStore) -> None:
        self.hass = hass
        self.store = store
        self._demand: dict[str, bool] = {}
        # The source each room last asked under: it changes with the kind, and
        # the old one must be cancelled rather than left to expire.
        self._asked: dict[str, str] = {}
        self._unsubs = []
        self._warned = False
        # Sources whose cancel the boiler has not taken yet: tried again every 60 s until it does,
        # or until the source asks again.
        self._cancels: set[str] = set()
        self.ok_at: float | None = None  # when the boiler last took a request: Linked modules shows it
        # Each asking radiator room's recent temperatures, (time, °C), for its warming rate.
        self._samples: dict[str, deque[tuple[float, float]]] = {}
        # The link a boiler that refused the adaptive keys was linked under. Until the link
        # changes (the boiler was updated and linked again) or Home Assistant restarts, rooms
        # ask without them, rather than be refused once a minute each.
        self._plain_for: dict | None = None
        self._odd_refusal_logged = False  # a refusal not recognisably an older boiler: said once

    @property
    def linked(self) -> bool:
        return bool(self.store.house.boiler_link)

    async def async_start(self) -> None:
        self._unsubs.append(async_dispatcher_connect(self.hass, SIGNAL_DEMAND, self._changed))
        self._unsubs.append(async_track_time_interval(self.hass, self._renew, RENEW))
        self._unsubs.append(async_dispatcher_connect(self.hass, SIGNAL_CONFIG_ENTRY_CHANGED, self._entry_changed))
        # A link to a boiler whose config entry has gone is no link: drop it,
        # so the page offers Link again instead of waiting on nothing.
        for domain, field in LINKS.items():
            link = getattr(self.store.house, field)
            if link and not any(e.entry_id == link.get("entry_id")
                                for e in self.hass.config_entries.async_entries(domain)):
                await self.store.async_update_house({field: None})

    @callback
    def _entry_changed(self, change: ConfigEntryChange, entry: ConfigEntry) -> None:
        if change is not ConfigEntryChange.REMOVED or entry.domain not in LINKS:
            return
        field = LINKS[entry.domain]
        link = getattr(self.store.house, field)
        if link and link.get("entry_id") == entry.entry_id:
            self.hass.async_create_task(self.store.async_update_house({field: None}))

    async def async_stop(self) -> None:
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()

    def _kind(self, room: Room) -> str:
        """What the room wants now (radiator water whenever its radiators call),
        as its thermostat last worked it out; the room's make-up until then."""
        return self.hass.data.get(DOMAIN, {}).get(room.id, {}).get("kind") or heat_kind(room)

    def radiator_calling(self) -> bool:
        """Whether any room is asking the boiler for radiator heat now."""
        for room_id, demand in self._demand.items():
            room = self.store.room(room_id)
            if demand and room is not None and self._kind(room) == "radiator":
                return True
        return False

    def _source(self, room: Room) -> str:
        return f"{DOMAIN}.{room.id}" + ("_floor" if self._kind(room) == "floor" else "")

    def _room_now(self, room: Room) -> tuple[Any, Any]:
        """The room's temperature and the target it is actually held to (Away lowers it)."""
        entity_id = er.async_get(self.hass).async_get_entity_id("climate", DOMAIN, room.id)
        state = self.hass.states.get(entity_id) if entity_id else None
        attrs = state.attributes if state else {}
        return attrs.get("current_temperature"), attrs.get("effective_target", attrs.get("temperature"))

    def _reason(self, room: Room) -> str:
        now, target = self._room_now(room)
        if isinstance(now, (int, float)) and isinstance(target, (int, float)) and target > now:
            return f"{target - now:.1f} °C below target"
        return "wants heat"

    def _adaptive(self, room: Room) -> dict[str, float]:
        """What the boiler's adaptive flow and weather curve need from a radiator room, as far as it is known.

        Every request (the first and each renewal) records the room's
        temperature, so the warming rate is worked out from what this room did
        while it was asking, a reading a minute.
        """
        temperature, target = self._room_now(room)
        samples = self._samples.setdefault(room.id, deque())
        now = dt_util.utcnow().timestamp()
        reading = _number(temperature)
        if reading is not None and (not samples or now > samples[-1][0]):
            samples.append((now, reading))
        while samples and samples[0][0] < now - RATE_WINDOW:
            samples.popleft()
        outdoor = self.hass.data.get(DOMAIN, {}).get("outdoor_average")
        return adaptive_fields(temperature, target, outdoor, warming_rate(samples))

    def _takes_adaptive(self) -> bool:
        return self._plain_for is None or self._plain_for != self.store.house.boiler_link

    async def _call(self, service: str, data: dict, plain: dict | None = None) -> bool:
        """True once the boiler has it. `plain`: the same request without the adaptive keys,
        sent instead when the boiler refuses those as keys it does not know."""
        try:
            await self.hass.services.async_call(BOILER, service, data, blocking=True)
        except (vol.Invalid, HomeAssistantError) as err:
            # No boiler service at all says nothing about the new values: retrying
            # without them would only fail again under a misleading warning.
            if plain is None or isinstance(err, ServiceNotFound):
                return self._failed(err)
            # Whatever went wrong with the extra values, the room still asks for heat:
            # a refusal of them must never leave it cold. Remembered only when it is
            # recognisably an older boiler — told by the words, because how Home
            # Assistant wraps a schema refusal is not the same in every version.
            older = _older_boiler(err)
            if older and self._takes_adaptive():  # two rooms refused at once are still one warning
                _LOGGER.warning("The boiler does not take the room's temperature, target, warming rate or the "
                                "outdoor average; update Boiler (eBUS) to 0.1.24 or later for adaptive flow and "
                                "the weather curve. Rooms ask it for heat without them")
            if older:
                self._plain_for = self.store.house.boiler_link
            elif not self._odd_refusal_logged:
                self._odd_refusal_logged = True
                _LOGGER.warning("The boiler refused a room's temperature, target, warming rate or outdoor average "
                                "(%s); the room asks for heat without them and they are tried again each minute", err)
            return await self._call(service, plain)
        # Heard again: the next failure is news and is logged.
        self._warned = False
        if plain is not None:
            self._odd_refusal_logged = False  # the full request went through: a later refusal is news
        if service == "request_heat":
            self.ok_at = dt_util.utcnow().timestamp()
        return True

    def _failed(self, err: Exception) -> bool:
        if not self._warned:
            self._warned = True
            _LOGGER.warning("Room Thermostat could not ask the boiler for heat: %s", err)
        return False

    async def _cancel(self, source: str) -> None:
        if await self._call("cancel_heat", {"source": source}):
            self._cancels.discard(source)
        else:
            self._cancels.add(source)

    def asking(self) -> int:
        """How many rooms want heat from the boiler now."""
        return sum(1 for demand in self._demand.values() if demand)

    async def _request(self, room: Room) -> None:
        kind = self._kind(room)
        source = self._source(room)
        old = self._asked.get(room.id)
        if old and old != source:
            await self._cancel(old)
        self._asked[room.id] = source
        self._cancels.discard(source)  # asked again: its old cancel no longer matters
        data = {
            "source": source, "kind": kind,
            "label": room.name + (" floor" if kind == "floor" else ""), "reason": self._reason(room),
        }
        if kind != "radiator":
            # The floor's flow is Underfloor heating's to work out: a floor request says nothing new.
            self._samples.pop(room.id, None)
            await self._call("request_heat", data)
            return
        # Sampled even while an older boiler is asked without them, so the rate is ready once it is updated.
        adaptive = self._adaptive(room)
        if adaptive and self._takes_adaptive():
            await self._call("request_heat", {**data, **adaptive}, plain=data)
        else:
            await self._call("request_heat", data)

    @callback
    def _changed(self, room_id: str, demand: bool) -> None:
        was = self._demand.get(room_id, False)
        self._demand[room_id] = demand
        room = self.store.room(room_id)
        if not self.linked or room is None:
            return
        if demand:
            self.hass.async_create_task(self._request(room))
        elif was:
            # Its warming rate starts again the next time it asks: a room that stopped is not warming now.
            self._samples.pop(room_id, None)
            source = self._asked.pop(room_id, None) or self._source(room)
            self.hass.async_create_task(self._cancel(source))

    async def _renew(self, _now=None) -> None:
        if not self.linked:
            self._cancels.clear()  # unlinking dropped every request at the boiler
            return
        for source in list(self._cancels):
            await self._cancel(source)
        for room_id, demand in self._demand.items():
            room = self.store.room(room_id)
            if demand and room is not None:
                await self._request(room)
