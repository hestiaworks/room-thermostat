"""The commands the page calls.

Only what has no entity to read. Current temperature, mode, what a room is
doing and whether it wants heat are all entity state, which the page is handed
by Home Assistant and which updates itself — asking for those over a command
would be a slower copy of something already in the browser.

So this is the record, and nothing else: what the page writes, and what it
needs in order to draw the fields.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from . import history
from .const import CONF_ENTRY_TYPE, DOMAIN, ENTRY_HUB
from .model import house_refusal, room_refusal, suggest_areas
from .store import RoomStore


def _store(hass: HomeAssistant) -> RoomStore:
    store = hass.data.get(DOMAIN, {}).get("store")
    if store is None:
        raise ValueError("Room Thermostat is not configured")
    return store


def _ours(hass: HomeAssistant) -> set[str]:
    """Every entity this integration publishes.

    A room told to drive one of these would drive itself, and the loop is not
    visible from the page.
    """
    return {
        entry.entity_id
        for entry in er.async_get(hass).entities.values()
        if entry.platform == DOMAIN
    }


def _known_areas(hass: HomeAssistant, keep: tuple[str, ...] = ()) -> dict[str, str]:
    """Home Assistant's areas, id to name. `keep`: a room's saved areas count as
    known even once deleted, so an unrelated edit is not refused over one."""
    known = {area.id: area.name for area in ar.async_get(hass).async_list_areas()}
    return {**{area: area for area in keep}, **known}


SENSOR_CLASSES = ("temperature", "humidity")


def _sensor_areas(hass: HomeAssistant) -> dict[str, tuple[str, str]]:
    """Each temperature and humidity sensor placed in an area, its own or its
    device's: entity id to (area id, device class)."""
    ents, devs = er.async_get(hass), dr.async_get(hass)
    out: dict[str, tuple[str, str]] = {}
    for state in hass.states.async_all("sensor"):
        entry = ents.async_get(state.entity_id)
        if entry is None or entry.platform == DOMAIN:
            continue
        kind = state.attributes.get("device_class") or entry.device_class or entry.original_device_class
        if kind not in SENSOR_CLASSES:
            continue
        area = entry.area_id
        if area is None and entry.device_id and (device := devs.async_get(entry.device_id)):
            area = device.area_id
        if area:
            out[state.entity_id] = (area, str(kind))
    return out


def _record(store: RoomStore) -> dict[str, Any]:
    return {
        "rooms": [room.to_dict() for room in store.rooms],
        "house": store.house.to_dict(),
    }


def _refuse(connection, message_id: int, refusal: tuple[str, str]) -> None:
    """Refuse a save, naming the field.

    The field rides in the code (invalid:<field>) and the message is a
    sentence, as on the boiler and underfloor heating pages: the page marks
    the field and says the sentence beside it, so "invalid" on its own would
    be a dialog that says no and does not say where.
    """
    field, words = refusal
    connection.send_error(message_id, f"invalid:{field}", words)


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({vol.Required("type"): "room_thermostat/rooms/list"})
async def ws_list(hass, connection, msg) -> None:
    try:
        connection.send_result(msg["id"], _record(_store(hass)))
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({
    vol.Required("type"): "room_thermostat/rooms/create",
    vol.Required("room"): dict,
})
async def ws_create(hass, connection, msg) -> None:
    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return
    refusal = room_refusal(msg["room"], own_entity_ids=_ours(hass),
                           rooms={room.id: room for room in store.rooms},
                           known_areas=_known_areas(hass))
    if refusal:
        _refuse(connection, msg["id"], refusal)
        return
    room = await store.async_add_room(msg["room"])
    connection.send_result(msg["id"], room.to_dict())


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({
    vol.Required("type"): "room_thermostat/rooms/update",
    vol.Required("room_id"): str,
    vol.Required("room"): dict,
})
async def ws_update(hass, connection, msg) -> None:
    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return
    current = store.room(msg["room_id"])
    if current is None:
        connection.send_error(msg["id"], "unknown_room", "No such room")
        return
    # Validated as it will be saved, not as it arrived: the page may send one
    # field, and a single field cannot be judged on its own.
    merged = {**current.to_dict(), **msg["room"]}
    refusal = room_refusal(merged, own_entity_ids=_ours(hass),
                           rooms={room.id: room for room in store.rooms}, room_id=msg["room_id"],
                           known_areas=_known_areas(hass, current.areas))
    if refusal:
        _refuse(connection, msg["id"], refusal)
        return
    room = await store.async_update_room(msg["room_id"], msg["room"])
    connection.send_result(msg["id"], room.to_dict())


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({
    vol.Required("type"): "room_thermostat/rooms/delete",
    vol.Required("room_id"): str,
})
async def ws_delete(hass, connection, msg) -> None:
    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return
    if store.room(msg["room_id"]) is None:
        connection.send_error(msg["id"], "unknown_room", "No such room")
        return
    await store.async_delete_room(msg["room_id"])
    connection.send_result(msg["id"], {"deleted": msg["room_id"]})


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({
    vol.Required("type"): "room_thermostat/house/update",
    vol.Required("house"): dict,
})
async def ws_house(hass, connection, msg) -> None:
    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return
    # Links are made by the Link buttons (link_services.py), never written by the page.
    msg["house"] = {k: v for k, v in msg["house"].items() if k not in ("boiler_link", "ufh_link")}
    # Judged as it will be saved, like a room: the page may send one field.
    setting_away = "mode" in msg["house"] or "away_until" in msg["house"]
    refusal = house_refusal({**store.house.to_dict(), **msg["house"]},
                            now=dt_util.now() if setting_away else None)
    if refusal:
        _refuse(connection, msg["id"], refusal)
        return
    house = await store.async_update_house(msg["house"])
    connection.send_result(msg["id"], house.to_dict())


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({
    vol.Required("type"): "room_thermostat/history",
    vol.Required("span"): vol.In(list(history.SPANS)),
})
async def ws_history(hass, connection, msg) -> None:
    """Everything the history tab draws, in one answer.

    One command rather than one per series: they share a window and a bucket
    width, and a chart drawn from six separately-bucketed answers would have
    six subtly different time axes.
    """
    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return

    span = msg["span"]
    end = dt_util.utcnow().timestamp()
    start = end - history.SPANS[span]
    count = history.BUCKETS[span]

    hub = next(
        (
            entry
            for entry in hass.config_entries.async_entries(DOMAIN)
            if entry.data.get(CONF_ENTRY_TYPE) == ENTRY_HUB
        ),
        None,
    )
    if hub is None:
        connection.send_error(msg["id"], "not_configured", "No hub")
        return

    registry = er.async_get(hass)

    def _entity(domain: str, unique: str) -> str | None:
        return registry.async_get_entity_id(domain, DOMAIN, unique)

    average = _entity("sensor", f"{hub.entry_id}_outdoor_average")
    season = _entity("binary_sensor", f"{hub.entry_id}_heating_season")
    outdoor = store.house.outdoor_sensor
    rooms = {
        room.id: {
            "name": room.name,
            "temperature": room.temperature_sensor,
            "demand": _entity("sensor", f"{room.id}_heat_demand_number"),
        }
        for room in store.rooms
    }

    wanted = [
        entity_id
        for entity_id in [
            outdoor,
            average,
            season,
            *[room["temperature"] for room in rooms.values()],
            *[room["demand"] for room in rooms.values()],
        ]
        if entity_id
    ]
    series = await history.async_series(hass, wanted, start, end)

    def _bucket(entity_id: str | None) -> list[float | None]:
        return history.bucket(series.get(entity_id or "", []), start, end, count)

    # The energy signature always reads hourly statistics, whatever span the
    # chart above it is showing: a dot is a whole day either way.
    day_start = end - history.SPANS["90d"]
    day_source = average or outdoor
    day_series = await history.async_series(
        hass,
        [
            entity_id
            for entity_id in [day_source, *[room["demand"] for room in rooms.values()]]
            if entity_id
        ],
        day_start,
        end,
    )
    outdoor_days = history.hourly_by_day(day_series.get(day_source or "", []))
    demand_days: dict[str, list[float]] = {}
    for room in rooms.values():
        for date, values in history.hourly_by_day(
            day_series.get(room["demand"] or "", [])
        ).items():
            demand_days.setdefault(date, []).extend(values)
    days = history.daily(outdoor_days, demand_days)

    connection.send_result(msg["id"], {
        "start": start,
        "end": end,
        "buckets": count,
        "series": {
            "outdoor": _bucket(outdoor),
            "damped": _bucket(average),
            "rooms": {
                room_id: {"name": room["name"], "points": _bucket(room["temperature"])}
                for room_id, room in rooms.items()
            },
        },
        "seasons": history.spans_of(series.get(season or "", []), start, end),
        "demand": {room_id: _bucket(room["demand"]) for room_id, room in rooms.items()},
        "daily": days,
        "balance_point": history.balance_point(days),
    })


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({vol.Required("type"): "room_thermostat/areas"})
async def ws_areas(hass, connection, msg) -> None:
    """Every Home Assistant area, the room it is (if any), the temperature and
    humidity sensors in it, and whether it is the suggestion for a room with no
    areas yet. Suggestions are offered, never saved here."""
    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return
    areas = sorted(ar.async_get(hass).async_list_areas(), key=lambda a: a.name.lower())
    names = {area.id: area.name for area in areas}
    sensors = _sensor_areas(hass)
    suggestions = suggest_areas(store.rooms, names,
                                {entity: area for entity, (area, _kind) in sensors.items()})
    suggested_for = {area: room_id for room_id, ids in suggestions.items() for area in ids}
    owner = {area: room for room in store.rooms for area in room.areas}
    result = []
    for area in areas:
        room = owner.get(area.id)
        result.append({
            "id": area.id,
            "name": area.name,
            "room": {"id": room.id, "name": room.name} if room else None,
            "sensors": [
                {"entity_id": entity, "device_class": kind,
                 "name": (hass.states.get(entity).name if hass.states.get(entity) else entity)}
                for entity, (where, kind) in sorted(sensors.items()) if where == area.id
            ],
            "suggested": area.id in suggested_for,
            "suggested_for": suggested_for.get(area.id),
        })
    connection.send_result(msg["id"], {"areas": result, "suggestions": suggestions})


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({vol.Required("type"): "room_thermostat/links"})
async def ws_links(hass, connection, msg) -> None:
    """House · Linked modules: each other module's state, versions and what went to it."""
    from homeassistant.loader import async_get_integration

    from .const import FLOW_FROM, NEWER
    from .link_services import LINKABLE
    from .linked_modules import peer

    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return
    data = hass.data[DOMAIN]
    boiler, floor, forecast = data.get("boiler_link"), data.get("floor_link"), data.get("forecast")
    facts = {
        # Everything Room Thermostat asks the boiler for, the forecast included (the boiler's page counts the same).
        "ebus_boiler": {"at": boiler.ok_at if boiler else None,
                        "count": (boiler.asking() if boiler else 0) + (1 if forecast and forecast.asking else 0)},
        "underfloor_heating": {"at": floor.ok_at if floor else None, "count": floor.asking() if floor else 0},
    }
    modules = []
    for domain, field in LINKABLE.items():
        row = await peer(hass, domain, bool(getattr(store.house, field)), flow_min=FLOW_FROM[domain],
                         newer=NEWER.get(domain))
        row["facts"] = facts[domain]
        modules.append(row)
    version = str((await async_get_integration(hass, DOMAIN)).version)
    connection.send_result(msg["id"], {"self": DOMAIN, "version": version, "modules": modules})


@websocket_api.require_admin
@websocket_api.async_response
@websocket_api.websocket_command({vol.Required("type"): "room_thermostat/links/unlink", vol.Required("domain"): str})
async def ws_links_unlink(hass, connection, msg) -> None:
    """Unlink from this page: the other module forgets this one, then this one forgets it."""
    from .link_services import LINKABLE

    domain = msg["domain"]
    field = LINKABLE.get(domain)
    if field is None:
        connection.send_error(msg["id"], "unknown_module", f"Room Thermostat does not link to {domain}")
        return
    try:
        store = _store(hass)
    except ValueError as err:
        connection.send_error(msg["id"], "not_configured", str(err))
        return
    if hass.services.has_service(domain, "unlink"):
        try:
            await hass.services.async_call(domain, "unlink", {"domain": DOMAIN}, blocking=True, return_response=True)
        except Exception as err:  # noqa: BLE001 - its own words, shown in the row
            # Forgetting the link here while the other module keeps it would leave the two
            # disagreeing; the link stays until the other module has let go.
            connection.send_error(msg["id"], "refused", f"{domain} did not unlink: {err}")
            return
    await store.async_update_house({field: None})
    connection.send_result(msg["id"], {"unlinked": domain})


@callback
def async_register(hass: HomeAssistant) -> None:
    for command in (ws_list, ws_create, ws_update, ws_delete, ws_house, ws_history, ws_areas, ws_links,
                    ws_links_unlink):
        websocket_api.async_register_command(hass, command)
