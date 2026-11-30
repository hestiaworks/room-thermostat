"""The commands the page calls."""

import pytest
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.typing import WebSocketGenerator

from custom_components.room_thermostat.const import (
    CONF_ENTRY_TYPE,
    DOMAIN,
    ENTRY_HUB,
)


# The page's commands arrive over a real websocket, which means the http
# component starts. Sockets are blocked in tests by default, and a server that
# cannot bind leaves its shutdown thread behind.
pytestmark = pytest.mark.usefixtures("socket_enabled")


async def house(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(
        domain=DOMAIN, title="Room Thermostat", data={CONF_ENTRY_TYPE: ENTRY_HUB}
    )
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_listing_gives_the_rooms_and_the_house(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    await hass.data[DOMAIN]["store"].async_add_room(
        {"name": "Bedroom", "temperature_sensor": "sensor.bedroom",
         "heaters": ["switch.radiator"]}
    )
    # The record is written through an executor; let it land before the test
    # ends, or its thread outlives the test that started it.
    await hass.async_block_till_done()

    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": "room_thermostat/rooms/list"})
    result = (await client.receive_json())["result"]

    assert [room["name"] for room in result["rooms"]] == ["Bedroom"]
    assert result["house"]["heat_limit"] == 16.0


async def test_creating_a_room_puts_it_in_the_record(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1,
        "type": "room_thermostat/rooms/create",
        "room": {"name": "Kitchen", "temperature_sensor": "sensor.kitchen",
                 "heaters": ["switch.kitchen"]},
    })
    message = await client.receive_json()

    assert message["success"]
    assert message["result"]["name"] == "Kitchen"
    assert [r.name for r in hass.data[DOMAIN]["store"].rooms] == ["Kitchen"]


async def test_a_room_with_no_sensor_is_refused_with_the_field_named(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    """The page renders the problem beside the field, so the field has to be
    in the answer."""
    await house(hass)
    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1,
        "type": "room_thermostat/rooms/create",
        "room": {"name": "Kitchen", "heaters": ["switch.kitchen"]},
    })
    message = await client.receive_json()

    assert not message["success"]
    # The field rides in the code, as on the other heating pages, and the
    # message is a sentence somebody can act on rather than an error key.
    assert message["error"]["code"] == "invalid:temperature_sensor"
    assert "temperature sensor" in message["error"]["message"].lower()
    assert hass.data[DOMAIN]["store"].rooms == ()


async def test_a_room_cannot_be_told_to_drive_itself(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    hass.states.async_set("sensor.bedroom_temperature", "21.0")
    await house(hass)
    room = await hass.data[DOMAIN]["store"].async_add_room(
        {"name": "Bedroom", "temperature_sensor": "sensor.bedroom_temperature",
         "heaters": ["switch.radiator"]}
    )
    await hass.async_block_till_done()

    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1,
        "type": "room_thermostat/rooms/create",
        "room": {"name": "Second", "temperature_sensor": "sensor.other",
                 "cooler": "climate.bedroom"},
    })
    message = await client.receive_json()
    assert message["error"]["code"] == "invalid:cooler"
    assert "drive itself" in message["error"]["message"]
    assert room.id in [r.id for r in hass.data[DOMAIN]["store"].rooms]


async def test_updating_a_room_keeps_what_it_was_not_told(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    room = await hass.data[DOMAIN]["store"].async_add_room(
        {"name": "Bedroom", "temperature_sensor": "sensor.bedroom",
         "heaters": ["switch.radiator"], "cooling_strategy": "gated"}
    )
    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1,
        "type": "room_thermostat/rooms/update",
        "room_id": room.id,
        "room": {"name": "Guest room"},
    })
    message = await client.receive_json()

    assert message["success"]
    saved = hass.data[DOMAIN]["store"].room(room.id)
    assert saved.name == "Guest room"
    assert saved.cooling_strategy == "gated"


async def test_updating_a_room_that_is_not_there_says_so(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1,
        "type": "room_thermostat/rooms/update",
        "room_id": "nobody",
        "room": {"name": "Nowhere"},
    })
    message = await client.receive_json()
    assert message["error"]["code"] == "unknown_room"


async def test_deleting_a_room_removes_it(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    room = await hass.data[DOMAIN]["store"].async_add_room(
        {"name": "Bedroom", "temperature_sensor": "sensor.bedroom",
         "heaters": ["switch.radiator"]}
    )
    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1, "type": "room_thermostat/rooms/delete", "room_id": room.id,
    })
    message = await client.receive_json()

    assert message["success"]
    assert hass.data[DOMAIN]["store"].rooms == ()


async def test_the_house_can_be_saved(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1,
        "type": "room_thermostat/house/update",
        "house": {"outdoor_sensor": "weather.home", "heat_limit": 17.5},
    })
    message = await client.receive_json()

    assert message["success"]
    saved = hass.data[DOMAIN]["store"].house
    assert saved.outdoor_sensor == "weather.home"
    assert saved.heat_limit == 17.5
    assert saved.season_dwell_hours == 6.0


async def test_the_source_can_be_cleared(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    """Clearing it is how seasons are switched off, so null has to travel."""
    await house(hass)
    await hass.data[DOMAIN]["store"].async_update_house(
        {"outdoor_sensor": "weather.home"}
    )
    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1,
        "type": "room_thermostat/house/update",
        "house": {"outdoor_sensor": None},
    })
    await client.receive_json()
    assert hass.data[DOMAIN]["store"].house.outdoor_sensor is None


async def test_a_command_in_flight_when_the_hub_goes_answers_rather_than_raising(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    """The commands only exist once the hub has set up — without one there is
    no page to call them from either. What can still happen is the hub being
    unloaded while the page is open, and that has to answer."""
    entry = await house(hass)
    client = await hass_ws_client(hass)
    await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()

    await client.send_json({"id": 1, "type": "room_thermostat/rooms/list"})
    message = await client.receive_json()
    assert message["error"]["code"] == "not_configured"


async def _refusal(hass, hass_ws_client, message: dict) -> dict:
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, **message})
    answer = await client.receive_json()
    assert not answer["success"], answer
    return answer["error"]


async def test_a_room_with_no_name_is_refused_at_the_name(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    error = await _refusal(hass, hass_ws_client, {
        "type": "room_thermostat/rooms/create",
        "room": {"name": "  ", "temperature_sensor": "sensor.kitchen",
                 "heaters": ["switch.kitchen"]},
    })
    assert error["code"] == "invalid:name"
    assert error["message"]


async def test_a_room_that_can_neither_heat_nor_cool_is_refused_at_the_heaters(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    """The model calls this problem "base"; the page has no field by that
    name, and the way out is to add a heater."""
    await house(hass)
    error = await _refusal(hass, hass_ws_client, {
        "type": "room_thermostat/rooms/create",
        "room": {"name": "Kitchen", "temperature_sensor": "sensor.kitchen"},
    })
    assert error["code"] == "invalid:heaters"
    assert "thermometer" in error["message"]


async def test_an_update_that_breaks_the_room_is_refused_at_the_field(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    room = await hass.data[DOMAIN]["store"].async_add_room(
        {"name": "Bedroom", "temperature_sensor": "sensor.bedroom",
         "heaters": ["switch.radiator"]}
    )
    await hass.async_block_till_done()
    error = await _refusal(hass, hass_ws_client, {
        "type": "room_thermostat/rooms/update",
        "room_id": room.id,
        "room": {"temperature_sensor": None},
    })
    assert error["code"] == "invalid:temperature_sensor"
    assert hass.data[DOMAIN]["store"].room(room.id).temperature_sensor == "sensor.bedroom"


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("heat_cold_tolerance", "warm"),
        ("heat_min_on", -60),
        ("valve_travel", True),
        ("frost_temperature", None),
    ],
)
async def test_a_room_setting_that_is_not_a_sensible_number_is_refused(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, field, value
):
    await house(hass)
    error = await _refusal(hass, hass_ws_client, {
        "type": "room_thermostat/rooms/create",
        "room": {"name": "Kitchen", "temperature_sensor": "sensor.kitchen",
                 "heaters": ["switch.kitchen"], field: value},
    })
    assert error["code"] == f"invalid:{field}"
    assert error["message"]
    assert hass.data[DOMAIN]["store"].rooms == ()


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("heat_limit", "warm"),
        ("damping_hours", 0),
        ("heat_limit_hysteresis", -1),
        ("season_dwell_hours", None),
        ("outdoor_sensor", "not an entity"),
    ],
)
async def test_a_house_setting_that_makes_no_sense_is_refused_at_the_field(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator, field, value
):
    await house(hass)
    error = await _refusal(hass, hass_ws_client, {
        "type": "room_thermostat/house/update",
        "house": {field: value},
    })
    assert error["code"] == f"invalid:{field}"
    assert error["message"]
    assert hass.data[DOMAIN]["store"].house.heat_limit == 16.0


async def test_a_room_that_follows_another_is_checked_against_the_house(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    store = hass.data[DOMAIN]["store"]
    lead = await store.async_add_room(
        {"name": "Living", "temperature_sensor": "sensor.living", "heaters": ["switch.a"]})
    hall = await store.async_add_room(
        {"name": "Hall", "temperature_sensor": "sensor.hall", "heaters": ["switch.b"]})
    await hass.async_block_till_done()
    error = await _refusal(hass, hass_ws_client, {
        "type": "room_thermostat/rooms/update", "room_id": hall.id,
        "room": {"temperature_sensor": None, "follow": "nowhere"},
    })
    assert error["code"] == "invalid:follow"

    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": "room_thermostat/rooms/update", "room_id": hall.id,
                            "room": {"temperature_sensor": None, "follow": lead.id}})
    message = await client.receive_json()
    assert message["success"], message
    assert store.room(hall.id).follow == lead.id
    await hass.async_block_till_done()


# --- 0.24: rooms from Home Assistant areas -----------------------------------------------------

from homeassistant.helpers import area_registry as ar  # noqa: E402
from homeassistant.helpers import device_registry as dr  # noqa: E402
from homeassistant.helpers import entity_registry as er  # noqa: E402


async def _send(hass, hass_ws_client, msg):
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, **msg})
    return await client.receive_json()


def _areas(hass):
    reg = ar.async_get(hass)
    return {name: reg.async_create(name).id for name in ("Living Room", "Kitchen", "Bedroom", "Office", "Hallway")}


async def test_the_areas_command_names_each_areas_room_and_sensors(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    entry = await house(hass)
    ids = _areas(hass)
    store = hass.data[DOMAIN]["store"]
    lr = await store.async_add_room({"name": "Living room / kitchen", "temperature_sensor": "sensor.lr",
                                     "heaters": ["switch.a"], "areas": [ids["Living Room"], ids["Kitchen"]]})
    await store.async_add_room({"name": "Office Thermostat", "temperature_sensor": "sensor.office_t",
                                "heaters": ["switch.b"]})
    await hass.async_block_till_done()
    ents, devs = er.async_get(hass), dr.async_get(hass)
    # A sensor placed itself, one placed through its device, and one that is neither temperature nor humidity.
    ents.async_get_or_create("sensor", "test", "hall_t", suggested_object_id="hall_t")
    ents.async_update_entity("sensor.hall_t", area_id=ids["Hallway"])
    hass.states.async_set("sensor.hall_t", "19.8", {"device_class": "temperature"})
    device = devs.async_get_or_create(config_entry_id=entry.entry_id, identifiers={("test", "dev")})
    devs.async_update_device(device.id, area_id=ids["Hallway"])
    ents.async_get_or_create("sensor", "test", "hall_h", suggested_object_id="hall_h", device_id=device.id)
    hass.states.async_set("sensor.hall_h", "51", {"device_class": "humidity"})
    ents.async_get_or_create("sensor", "test", "hall_p", suggested_object_id="hall_p", device_id=device.id)
    hass.states.async_set("sensor.hall_p", "1013", {"device_class": "pressure"})

    message = await _send(hass, hass_ws_client, {"type": "room_thermostat/areas"})
    assert message["success"], message
    areas = {a["name"]: a for a in message["result"]["areas"]}
    assert set(areas) == {"Living Room", "Kitchen", "Bedroom", "Office", "Hallway"}
    assert areas["Kitchen"]["room"] == {"id": lr.id, "name": "Living room / kitchen"}
    assert areas["Bedroom"]["room"] is None
    hall = areas["Hallway"]["sensors"]
    assert [(s["entity_id"], s["device_class"]) for s in hall] == [
        ("sensor.hall_h", "humidity"), ("sensor.hall_t", "temperature")]
    # The office room has no area yet: Office is its suggestion, and is not saved.
    assert areas["Office"]["suggested"] is True
    assert areas["Office"]["suggested_for"] == store.rooms[1].id
    assert areas["Bedroom"]["suggested"] is False
    assert message["result"]["suggestions"] == {store.rooms[1].id: [ids["Office"]]}
    assert store.rooms[1].areas == ()


async def test_an_unknown_area_or_another_rooms_area_is_refused(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    ids = _areas(hass)
    store = hass.data[DOMAIN]["store"]
    await store.async_add_room({"name": "Kitchen", "temperature_sensor": "sensor.k",
                                "heaters": ["switch.a"], "areas": [ids["Kitchen"]]})
    await hass.async_block_till_done()
    room = {"name": "New", "temperature_sensor": "sensor.n", "heaters": ["switch.n"]}
    message = await _send(hass, hass_ws_client, {"type": "room_thermostat/rooms/create",
                                                 "room": {**room, "areas": ["attic"]}})
    assert message["error"]["code"] == "invalid:areas"
    message = await _send(hass, hass_ws_client, {"type": "room_thermostat/rooms/create",
                                                 "room": {**room, "areas": [ids["Kitchen"]]}})
    assert message["error"]["code"] == "invalid:areas"
    assert "Kitchen is already in Kitchen" in message["error"]["message"]
    assert len(store.rooms) == 1


async def test_the_rooms_device_goes_to_its_first_area_only_when_the_areas_change(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    ids = _areas(hass)
    message = await _send(hass, hass_ws_client, {"type": "room_thermostat/rooms/create", "room": {
        "name": "Living", "temperature_sensor": "sensor.l", "heaters": ["switch.l"],
        "areas": [ids["Living Room"], ids["Kitchen"]]}})
    assert message["success"], message
    room_id = message["result"]["id"]
    await hass.async_block_till_done()
    devs = dr.async_get(hass)
    device = devs.async_get_device(identifiers={(DOMAIN, room_id)})
    assert device.area_id == ids["Living Room"]
    assert hass.states.get("climate.living").attributes["areas"] == [ids["Living Room"], ids["Kitchen"]]

    # Moved by hand in Home Assistant: a save that leaves the areas alone leaves it there.
    devs.async_update_device(device.id, area_id=ids["Office"])
    message = await _send(hass, hass_ws_client, {"type": "room_thermostat/rooms/update", "room_id": room_id,
                                                 "room": {"heat_cold_tolerance": 0.4,
                                                          "areas": [ids["Living Room"], ids["Kitchen"]]}})
    assert message["success"], message
    assert devs.async_get(device.id).area_id == ids["Office"]

    message = await _send(hass, hass_ws_client, {"type": "room_thermostat/rooms/update", "room_id": room_id,
                                                 "room": {"areas": [ids["Kitchen"]]}})
    assert message["success"], message
    assert devs.async_get(device.id).area_id == ids["Kitchen"]
    await hass.async_block_till_done()
    assert hass.states.get("climate.living").attributes["areas"] == [ids["Kitchen"]]


async def test_a_saved_area_since_deleted_does_not_block_other_edits(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    ids = _areas(hass)
    store = hass.data[DOMAIN]["store"]
    room = await store.async_add_room({"name": "Office", "temperature_sensor": "sensor.o",
                                       "heaters": ["switch.o"], "areas": [ids["Office"]]})
    await hass.async_block_till_done()
    ar.async_get(hass).async_delete(ids["Office"])
    message = await _send(hass, hass_ws_client, {"type": "room_thermostat/rooms/update", "room_id": room.id,
                                                 "room": {"heat_cold_tolerance": 0.4}})
    assert message["success"], message
    await hass.async_block_till_done()


async def test_the_climate_says_whether_the_floor_heats_the_room(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    """Underfloor heating reads `floor` beside `areas` to know whether this room decides its floor area."""
    await house(hass)
    store = hass.data[DOMAIN]["store"]
    room = await store.async_add_room({"name": "Living", "temperature_sensor": "sensor.l", "floor": True})
    await hass.async_block_till_done()
    assert hass.states.get("climate.living").attributes["floor"] is True
    await store.async_update_room(room.id, {"floor": False, "heaters": ["switch.l"]})
    await hass.async_block_till_done()
    assert hass.states.get("climate.living").attributes["floor"] is False


async def test_clearing_a_rooms_areas_leaves_its_device_where_it_is(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    await house(hass)
    ids = _areas(hass)
    store = hass.data[DOMAIN]["store"]
    room = await store.async_add_room({"name": "Living", "temperature_sensor": "sensor.l",
                                       "heaters": ["switch.l"], "areas": [ids["Kitchen"]]})
    await hass.async_block_till_done()
    message = await _send(hass, hass_ws_client, {"type": "room_thermostat/rooms/update", "room_id": room.id,
                                                 "room": {"areas": []}})
    assert message["success"], message
    device = dr.async_get(hass).async_get_device(identifiers={(DOMAIN, room.id)})
    assert device.area_id == ids["Kitchen"]
    await hass.async_block_till_done()


async def test_deleting_a_room_takes_its_entities_and_device_out_of_the_registries(
    hass: HomeAssistant, hass_ws_client: WebSocketGenerator
):
    """Left behind, the registry entries make the room look present to Underfloor heating."""
    await house(hass)
    ids = _areas(hass)
    store = hass.data[DOMAIN]["store"]
    room = await store.async_add_room({"name": "Living", "temperature_sensor": "sensor.l", "floor": True,
                                       "areas": [ids["Kitchen"]]})
    keep = await store.async_add_room({"name": "Bed", "temperature_sensor": "sensor.b", "heaters": ["switch.b"]})
    await hass.async_block_till_done()
    ents, devs = er.async_get(hass), dr.async_get(hass)
    assert ents.async_get_entity_id("climate", DOMAIN, room.id) is not None
    mine = [e.entity_id for e in ents.entities.values() if e.platform == DOMAIN and room.id in (e.unique_id or "")]
    assert len(mine) > 1
    # A house from before the hub: the room's device is also its old room entry's, so taking the
    # hub off the device does not empty it (the registry would otherwise clear it by itself).
    old = MockConfigEntry(domain=DOMAIN, title="Living (old room entry)", data={})
    old.add_to_hass(hass)
    device = devs.async_get_device(identifiers={(DOMAIN, room.id)})
    devs.async_update_device(device.id, add_config_entry_id=old.entry_id)

    message = await _send(hass, hass_ws_client, {"type": "room_thermostat/rooms/delete", "room_id": room.id})
    assert message["success"], message
    await hass.async_block_till_done()

    assert ents.async_get_entity_id("climate", DOMAIN, room.id) is None
    assert [e for e in mine if ents.async_get(e) is not None] == []
    assert devs.async_get_device(identifiers={(DOMAIN, room.id)}) is None
    assert hass.states.get("climate.living") is None
    # The other room is untouched.
    assert ents.async_get_entity_id("climate", DOMAIN, keep.id) is not None
    assert devs.async_get_device(identifiers={(DOMAIN, keep.id)}) is not None
