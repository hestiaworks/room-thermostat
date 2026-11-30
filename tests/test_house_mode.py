"""House mode: Schedule, Away, Off for every room at once."""

from datetime import timedelta

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import async_fire_time_changed, async_mock_service

from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.room_thermostat.const import (
    CONF_ENTRY_TYPE, CONF_HEATERS, CONF_TEMPERATURE_SENSOR, DOMAIN, ENTRY_HUB,
)
from custom_components.room_thermostat.model import House, house_refusal
from custom_components.room_thermostat.house_mode import away_is_over, house_request



async def add_room(hass: HomeAssistant, **data) -> None:
    entry = MockConfigEntry(domain=DOMAIN, title="Room Thermostat", data={CONF_ENTRY_TYPE: ENTRY_HUB})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await hass.data[DOMAIN]["store"].async_add_room({"name": "Bedroom", **data})
    await hass.async_block_till_done()


def test_schedule_leaves_the_rooms_own_request_alone():
    assert house_request("schedule", 17.0, "heat", 21.0, 20.0, 25.0) == ("heat", 21.0, 20.0, 25.0)


def test_away_heats_to_the_away_temperature():
    assert house_request("away", 17.0, "heat", 21.0, 20.0, 25.0) == ("heat", 17.0, 20.0, 25.0)
    assert house_request("away", 17.0, "heat_cool", 21.0, 20.0, 25.0) == ("heat_cool", 21.0, 17.0, 25.0)


def test_away_never_warms_a_room_set_lower():
    assert house_request("away", 17.0, "heat", 16.0, 20.0, 25.0) == ("heat", 16.0, 20.0, 25.0)


def test_away_leaves_cooling_alone():
    assert house_request("away", 17.0, "cool", 24.0, 20.0, 25.0) == ("cool", 24.0, 20.0, 25.0)


def test_off_turns_every_room_off():
    assert house_request("off", 17.0, "heat", 21.0, 20.0, 25.0) == ("off", 21.0, 20.0, 25.0)


def test_away_ends_when_its_time_has_passed():
    now = dt_util.parse_datetime("2026-11-30T18:00:00+02:00")
    assert away_is_over(House(mode="away", away_until="2026-11-30T17:59:00+02:00"), now)
    assert not away_is_over(House(mode="away", away_until="2026-11-30T18:30:00+02:00"), now)
    assert not away_is_over(House(mode="away", away_until=None), now)
    assert not away_is_over(House(mode="schedule", away_until="2026-11-30T17:00:00+02:00"), now)


def test_house_mode_refusals_name_the_field():
    now = dt_util.parse_datetime("2026-11-30T18:00:00+02:00")
    assert house_refusal({"mode": "party"})[0] == "mode"
    assert house_refusal({"away_temperature": 40})[0] == "away_temperature"
    assert house_refusal({"away_until": "tomorrow"})[0] == "away_until"
    assert house_refusal({"mode": "away", "away_until": "2026-11-30T17:00:00+02:00"}, now=now) == (
        "away_until", "Pick a time in the future.")
    assert house_refusal({"mode": "away", "away_until": "2026-12-01T18:00:00+02:00"}, now=now) is None
    # An old, finished away time is not a reason to refuse a season setting.
    assert house_refusal({"mode": "schedule", "away_until": "2026-11-30T17:00:00+02:00"}, now=now) is None


async def _radiator_room(hass: HomeAssistant):
    hass.states.async_set("sensor.bedroom_temperature", "18.0")
    hass.states.async_set("switch.radiator", "off")
    await add_room(hass, **{CONF_TEMPERATURE_SENSOR: "sensor.bedroom_temperature",
                            CONF_HEATERS: ["switch.radiator"], "heat_min_on": 0, "heat_min_off": 0})
    on = async_mock_service(hass, "switch", "turn_on")
    async_mock_service(hass, "switch", "turn_off")
    await hass.services.async_call("climate", "set_temperature",
                                   {"entity_id": "climate.bedroom", "temperature": 21.0}, blocking=True)
    await hass.services.async_call("climate", "set_hvac_mode",
                                   {"entity_id": "climate.bedroom", "hvac_mode": "heat"}, blocking=True)
    await hass.async_block_till_done()
    return on


async def test_away_holds_a_room_at_the_away_temperature(hass: HomeAssistant):
    on = await _radiator_room(hass)
    assert on  # 18 °C under a 21 °C target: heating
    on.clear()
    hass.states.async_set("switch.radiator", "on")
    off = async_mock_service(hass, "switch", "turn_off")
    until = (dt_util.now() + timedelta(days=1)).isoformat()
    await hass.data[DOMAIN]["store"].async_update_house({"mode": "away", "away_until": until, "away_temperature": 17.0})
    await hass.async_block_till_done()

    state = hass.states.get("climate.bedroom")
    assert state.attributes["house_mode"] == "away"
    assert state.attributes["effective_target"] == 17.0
    assert state.attributes["temperature"] == 21.0  # the room's own target comes back afterwards
    assert {e for call in off for e in call.data["entity_id"]} == {"switch.radiator"}


async def test_off_stops_heating_in_every_room(hass: HomeAssistant):
    await _radiator_room(hass)
    hass.states.async_set("switch.radiator", "on")
    off = async_mock_service(hass, "switch", "turn_off")
    await hass.data[DOMAIN]["store"].async_update_house({"mode": "off"})
    await hass.async_block_till_done()

    state = hass.states.get("climate.bedroom")
    assert state.state == "heat"  # the room keeps its own mode
    assert state.attributes["house_mode"] == "off"
    assert state.attributes["effective_target"] is None
    assert off


async def test_away_returns_to_schedule_on_its_own(hass: HomeAssistant, freezer):
    await _radiator_room(hass)
    store = hass.data[DOMAIN]["store"]
    soon = dt_util.now() + timedelta(minutes=1)
    await store.async_update_house({"mode": "away", "away_until": soon.isoformat()})
    await hass.async_block_till_done()
    freezer.tick(timedelta(minutes=2))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()

    assert store.house.mode == "schedule"
    assert hass.states.get("climate.bedroom").attributes["effective_target"] == 21.0


@pytest.mark.usefixtures("socket_enabled")
async def test_the_page_is_told_which_field_is_wrong(hass: HomeAssistant, hass_ws_client):
    await _radiator_room(hass)
    client = await hass_ws_client(hass)
    past = (dt_util.now() - timedelta(hours=1)).isoformat()
    await client.send_json({"id": 1, "type": "room_thermostat/house/update",
                            "house": {"mode": "away", "away_until": past}})
    message = await client.receive_json()
    assert not message["success"]
    assert message["error"]["code"] == "invalid:away_until"
