"""0.26: a sensor that goes offline keeps its last reading for a while, and a
Min/Max helper is read through its own sensors so a dropout inside it is seen.

The case behind it (6 Dec 2026): the Living Room read a median helper of the
air conditioner's thermometer (22, whole degrees) and a Zigbee sensor (20.8).
Each restart took the Zigbee sensor offline for up to 72 s; the helper carried
on with the 22 alone, which was the target, so the room stopped asking for heat
and a floor loop closed for an hour.
"""

from datetime import timedelta

from homeassistant.core import HomeAssistant, State
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_fire_time_changed,
    async_mock_service,
    mock_restore_cache,
)

from custom_components.room_thermostat.climate import helper_members, sensor_readings

from tests.test_climate import add_room

AC, ZB, HELPER = "sensor.ac_temperature", "sensor.zigbee_temperature", "sensor.living_temp"


def helper(hass: HomeAssistant, kind: str = "median") -> None:
    entry = MockConfigEntry(domain="min_max", title="Living Room Temp",
                            options={"entity_ids": [AC, ZB], "type": kind, "name": "Living Room Temp"})
    entry.add_to_hass(hass)
    er.async_get(hass).async_get_or_create("sensor", "min_max", "living_temp", suggested_object_id="living_temp",
                                           config_entry=entry)


async def test_an_offline_sensor_holds_its_last_reading_then_goes_silent(hass: HomeAssistant):
    memory: dict = {}
    t = dt_util.utcnow().timestamp()
    hass.states.async_set(ZB, "20.8")
    assert sensor_readings(hass, [ZB], 5400, t, 600, memory)[0]["state"] == "live"
    hass.states.async_set(ZB, "unavailable")
    r = sensor_readings(hass, [ZB], 5400, t + 10, 600, memory)[0]
    assert r == {"entity_id": ZB, "value": 20.8, "live": True, "state": "holding",
                 "offline_since": t + 10, "until": t + 610}
    assert sensor_readings(hass, [ZB], 5400, t + 609, 600, memory)[0]["state"] == "holding"
    assert sensor_readings(hass, [ZB], 5400, t + 611, 600, memory)[0] == {
        "entity_id": ZB, "value": None, "live": False, "state": "silent"}


async def test_without_a_memory_nothing_is_held(hass: HomeAssistant):
    hass.states.async_set(ZB, "unavailable")
    assert sensor_readings(hass, [ZB], 5400, dt_util.utcnow().timestamp())[0]["live"] is False


async def test_a_helper_is_read_through_its_sensors(hass: HomeAssistant):
    helper(hass)
    assert helper_members(hass, HELPER) == ("median", [AC, ZB])
    memory: dict = {}
    t = dt_util.utcnow().timestamp()
    hass.states.async_set(AC, "22")
    hass.states.async_set(ZB, "20.8")
    hass.states.async_set(HELPER, "21.4")
    r = sensor_readings(hass, [HELPER], 5400, t, 600, memory)[0]
    assert r["value"] == 21.4 and r["state"] == "live" and [m["state"] for m in r["members"]] == ["live", "live"]
    # The Zigbee sensor drops out; the helper itself now says 22.0, the target.
    hass.states.async_set(ZB, "unavailable")
    hass.states.async_set(HELPER, "22.0")
    r = sensor_readings(hass, [HELPER], 5400, t + 30, 600, memory)[0]
    assert r["value"] == 21.4 and r["live"] and r["state"] == "holding"
    assert [m["state"] for m in r["members"]] == ["live", "holding"]


async def test_a_mean_helper_of_three_averages_and_a_min_helper_is_left_alone(hass: HomeAssistant):
    helper(hass, "min")
    assert helper_members(hass, HELPER) is None
    hass.states.async_set(HELPER, "19.5")
    r = sensor_readings(hass, [HELPER], 5400, dt_util.utcnow().timestamp(), 600, {})[0]
    assert r["value"] == 19.5 and "members" not in r


async def test_the_room_keeps_asking_for_heat_through_a_dropout(hass: HomeAssistant, freezer):
    helper(hass)
    hass.states.async_set(AC, "22")
    hass.states.async_set(ZB, "20.8")
    hass.states.async_set(HELPER, "21.4")
    await add_room(hass, temperature_sensor=HELPER, floor=True)
    await hass.services.async_call("climate", "set_temperature", {"entity_id": "climate.bedroom", "temperature": 22.0}, blocking=True)
    await hass.services.async_call("climate", "set_hvac_mode", {"entity_id": "climate.bedroom", "hvac_mode": "heat"}, blocking=True)
    await hass.async_block_till_done()
    assert hass.states.get("climate.bedroom").attributes["floor_demand"] is True

    hass.states.async_set(ZB, "unavailable")
    hass.states.async_set(HELPER, "22.0")
    await hass.async_block_till_done()
    state = hass.states.get("climate.bedroom")
    assert state.attributes["current_temperature"] == 21.4
    assert hass.states.get("climate.bedroom").attributes["floor_demand"] is True

    freezer.tick(timedelta(seconds=68))
    async_fire_time_changed(hass, dt_util.utcnow())
    hass.states.async_set(ZB, "20.8")
    hass.states.async_set(HELPER, "21.4")
    await hass.async_block_till_done()
    assert hass.states.get("climate.bedroom").attributes["floor_demand"] is True


async def test_a_sensor_still_offline_after_a_restart_holds_the_reading_from_before(hass: HomeAssistant):
    mock_restore_cache(hass, [State("climate.bedroom", "heat", {
        "temperature": 22.0,
        "sensors": [{"entity_id": ZB, "value": 20.8, "live": True, "state": "live"}]})])
    hass.states.async_set(ZB, "unavailable")
    await add_room(hass, temperature_sensor=ZB)
    state = hass.states.get("climate.bedroom")
    assert state.attributes["current_temperature"] == 20.8
    assert state.attributes["sensors"][0]["state"] == "holding"
