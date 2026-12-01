"""Asking Underfloor heating for floor heat (heating-modules contract, this side).

While Underfloor heating is linked, every room heated by it (Room.floor) calls
`underfloor_heating.set_room_demand {room, demand, temperature, target,
window_open, frost}` when any of those change, and again every 60 s:
Underfloor heating counts a demand older than 10 min as none. Which loops
heat the room is chosen in Underfloor heating.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

import voluptuous as vol

from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.util import dt as dt_util

from .const import SIGNAL_FLOOR
from .store import RoomStore

_LOGGER = logging.getLogger(__name__)
UFH = "underfloor_heating"
RENEW = timedelta(seconds=60)


class FloorLink:
    def __init__(self, hass: HomeAssistant, store: RoomStore) -> None:
        self.hass = hass
        self.store = store
        # The latest payload per room; None for a room that stopped being a floor room.
        self._latest: dict[str, dict[str, Any] | None] = {}
        self._sent: dict[str, dict[str, Any]] = {}
        self._unsubs: list = []
        # Rooms whose failure has been logged: once each, until one gets through again.
        self._warned: set[str] = set()
        self.ok_at: float | None = None  # when Underfloor heating last took a demand: Linked modules shows it

    @property
    def linked(self) -> bool:
        return bool(self.store.house.ufh_link)

    async def async_start(self) -> None:
        self._unsubs.append(async_dispatcher_connect(self.hass, SIGNAL_FLOOR, self._changed))
        self._unsubs.append(async_track_time_interval(self.hass, self._renew, RENEW))

    async def async_stop(self) -> None:
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()

    async def _call(self, data: dict[str, Any]) -> bool:
        room_id = data.get("room", "")
        try:
            await self.hass.services.async_call(UFH, "set_room_demand", data, blocking=True)
        except (HomeAssistantError, vol.Invalid, ValueError) as err:
            if room_id not in self._warned:
                self._warned.add(room_id)
                _LOGGER.warning("Room Thermostat could not ask Underfloor heating for floor heat for %s: %s",
                                room_id, err)
            return False
        # Heard again: the next failure is news and is logged.
        self._warned.discard(room_id)
        self.ok_at = dt_util.utcnow().timestamp()
        return True

    def asking(self) -> int:
        """How many floor rooms want heat now."""
        return sum(1 for payload in self._latest.values() if payload and payload.get("demand"))

    async def _send(self, room_id: str) -> None:
        payload = self._latest.get(room_id)
        if payload is None:
            # No longer a floor room: say so once, rather than leaving a demand to expire.
            last = self._sent.pop(room_id, None)
            if last is not None and last.get("demand"):
                await self._call({**last, "demand": False})
            return
        if await self._call(payload):
            self._sent[room_id] = payload

    @callback
    def _changed(self, room_id: str, payload: dict[str, Any] | None) -> None:
        self._latest[room_id] = payload
        if self.linked:
            self.hass.async_create_task(self._send(room_id))

    async def _renew(self, _now=None) -> None:
        if not self.linked:
            return
        for room_id, payload in list(self._latest.items()):
            if payload is None or self.store.room(room_id) is None:
                continue
            try:
                await self._send(room_id)
            except Exception:  # noqa: BLE001 - one room must not stop the others' renewal
                _LOGGER.exception("Room Thermostat could not renew floor heat for %s", room_id)
