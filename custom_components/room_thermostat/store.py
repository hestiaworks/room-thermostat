"""The record the page edits, and the only thing that writes it.

Rooms used to be config entries, one each. They are a list here instead,
because the page is the record: ordering them, duplicating one, or exporting
the lot are edits to a list rather than machinery per operation. Devices and
entities are projected from this, so every write announces itself — a silent
one would leave the house and the record disagreeing.

Saving is immediate rather than debounced. These writes happen when a person
presses Save, not fifteen times a minute, and somebody who has pressed it
expects the file on disk to say so.
"""

from __future__ import annotations

from typing import Any
from uuid import uuid4

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store

from .const import CONF_ENTRY_TYPE, DOMAIN, ENTRY_HUB, SIGNAL_ROOM, SIGNAL_ROOMS, STORE_KEY, STORE_VERSION
from .model import House, Room


class RoomStore:
    """Every room in the house, and what the house decides once."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, STORE_VERSION, STORE_KEY)
        self._rooms: list[Room] = []
        self._house = House()

    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        self._rooms = [Room.from_dict(room) for room in data.get("rooms", [])]
        self._house = House.from_dict(data.get("house", {}))

    @property
    def rooms(self) -> tuple[Room, ...]:
        return tuple(self._rooms)

    @property
    def house(self) -> House:
        return self._house

    def room(self, room_id: str) -> Room | None:
        return next((room for room in self._rooms if room.id == room_id), None)

    async def async_add_room(self, data: dict[str, Any]) -> Room:
        room = Room.from_dict({**data, "id": data.get("id") or uuid4().hex})
        self._rooms.append(room)
        await self._async_save()
        self._place_device(room, ())
        async_dispatcher_send(self._hass, SIGNAL_ROOMS)
        return room

    async def async_update_room(self, room_id: str, data: dict[str, Any]) -> Room:
        """Change some of a room's settings, leaving the rest as they were."""
        index = next(
            (i for i, room in enumerate(self._rooms) if room.id == room_id), None
        )
        if index is None:
            raise KeyError(room_id)
        before = self._rooms[index].areas
        room = Room.from_dict({**self._rooms[index].to_dict(), **data, "id": room_id})
        self._rooms[index] = room
        await self._async_save()
        self._place_device(room, before)
        async_dispatcher_send(self._hass, SIGNAL_ROOM, room_id)
        return room

    async def async_delete_room(self, room_id: str) -> None:
        """Take a room away. A room that followed it follows nobody now (it has
        no sensor, so it warms through and says so until it is set again), and
        the room's last call for heat goes with it."""
        from dataclasses import replace

        followers = [room.id for room in self._rooms if room.follow == room_id]
        self._rooms = [replace(room, follow=None) if room.follow == room_id else room
                       for room in self._rooms if room.id != room_id]
        self._hass.data.get(DOMAIN, {}).get("calls", {}).pop(room_id, None)
        await self._async_save()
        async_dispatcher_send(self._hass, SIGNAL_ROOMS)
        self._forget(room_id)
        for follower in followers:
            async_dispatcher_send(self._hass, SIGNAL_ROOM, follower)

    async def async_update_house(self, data: dict[str, Any]) -> House:
        self._house = House.from_dict({**self._house.to_dict(), **data})
        await self._async_save()
        async_dispatcher_send(self._hass, SIGNAL_ROOMS)
        return self._house

    async def async_import(self, rooms: list[Room], house: House) -> None:
        """Take a whole record at once, for the migration.

        Rooms already present are left alone, so a migration interrupted
        halfway can simply be run again.
        """
        known = {room.id for room in self._rooms}
        self._rooms.extend(room for room in rooms if room.id not in known)
        self._house = house
        await self._async_save()
        async_dispatcher_send(self._hass, SIGNAL_ROOMS)

    # The unique ids of a room's own entities (climate, problem, demand on/off and number).
    _ROOM_ENTITIES = (("climate", "{}"), ("binary_sensor", "{}_problem"),
                      ("binary_sensor", "{}_heat_demand"), ("sensor", "{}_heat_demand_number"))

    def _forget(self, room_id: str) -> None:
        """Take a deleted room out of the registries: its entities and its device.

        Removing its entities from the house is not enough: their registry
        entries stay behind, and to anything reading the registry (Underfloor
        heating) the room would still be there. A device that predates the hub
        can belong to an old room entry too, so the registry would not clear it
        by itself either.
        """
        ents = er.async_get(self._hass)
        devs = dr.async_get(self._hass)
        device = devs.async_get_device(identifiers={(DOMAIN, room_id)})
        doomed = {entity_id for domain, pattern in self._ROOM_ENTITIES
                  if (entity_id := ents.async_get_entity_id(domain, DOMAIN, pattern.format(room_id)))}
        if device is not None:
            doomed |= {entry.entity_id for entry in er.async_entries_for_device(ents, device.id, True)
                       if entry.platform == DOMAIN}
        for entity_id in doomed:
            ents.async_remove(entity_id)
        if device is not None:
            devs.async_remove_device(device.id)

    def _place_device(self, room: Room, before: tuple[str, ...]) -> None:
        """Put the room's device in its first area, when its areas have changed.

        Only then: a device the owner moved by hand in Home Assistant stays
        where it was put through every other save. The device is made here if
        the room's thermostat has not made it yet (a new room); the entity
        then joins it by the same identifier.
        """
        if not room.areas or tuple(room.areas) == tuple(before):
            return
        hub = next((entry for entry in self._hass.config_entries.async_entries(DOMAIN)
                    if entry.data.get(CONF_ENTRY_TYPE) == ENTRY_HUB), None)
        if hub is None:
            return
        registry = dr.async_get(self._hass)
        device = registry.async_get_device(identifiers={(DOMAIN, room.id)})
        if device is None:
            device = registry.async_get_or_create(
                config_entry_id=hub.entry_id, identifiers={(DOMAIN, room.id)},
                name=room.name, manufacturer="Room Thermostat")
        if device.area_id != room.areas[0]:
            registry.async_update_device(device.id, area_id=room.areas[0])

    async def _async_save(self) -> None:
        await self._store.async_save(
            {
                "rooms": [room.to_dict() for room in self._rooms],
                "house": self._house.to_dict(),
            }
        )
