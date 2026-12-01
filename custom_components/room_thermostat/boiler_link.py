"""Asking the boiler for heat (heating-modules contract, this side).

While the boiler is linked, every room that wants heat calls
`ebus_boiler.request_heat` at once and again every 60 s, and
`ebus_boiler.cancel_heat` when it stops wanting heat. The boiler decides the
flow; a room only says it wants heat, and whether that is from radiators or
from the floor.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Literal

import voluptuous as vol
from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED, ConfigEntry, ConfigEntryChange
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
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


def heat_kind(room: Room) -> Literal["radiator", "floor"]:
    """Floor for a room heated by Underfloor heating.

    A room still wired with a loop relay as its heater (from before it could
    say so) keeps asking as a floor, so its boiler request does not change
    under it until it is moved to Underfloor heating.
    """
    if room.floor or any("under_floor" in heater for heater in room.heaters):
        return "floor"
    return "radiator"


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

    def _reason(self, room: Room) -> str:
        entity_id = er.async_get(self.hass).async_get_entity_id("climate", DOMAIN, room.id)
        state = self.hass.states.get(entity_id) if entity_id else None
        # The target the room is actually held to: Away lowers it.
        attrs = state.attributes if state else {}
        now = attrs.get("current_temperature")
        target = attrs.get("effective_target", attrs.get("temperature"))
        if isinstance(now, (int, float)) and isinstance(target, (int, float)) and target > now:
            return f"{target - now:.1f} °C below target"
        return "wants heat"

    async def _call(self, service: str, data: dict) -> bool:
        """True once the boiler has it."""
        try:
            await self.hass.services.async_call(BOILER, service, data, blocking=True)
        except (HomeAssistantError, vol.Invalid) as err:
            if not self._warned:
                self._warned = True
                _LOGGER.warning("Room Thermostat could not ask the boiler for heat: %s", err)
            return False
        # Heard again: the next failure is news and is logged.
        self._warned = False
        if service == "request_heat":
            self.ok_at = dt_util.utcnow().timestamp()
        return True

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
        await self._call("request_heat", {
            "source": source, "kind": kind,
            "label": room.name + (" floor" if kind == "floor" else ""), "reason": self._reason(room),
        })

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
