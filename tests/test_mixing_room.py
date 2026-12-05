"""A room mixes its air with the air conditioner's fan, as the room's loop runs."""

from datetime import timedelta

import pytest

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import async_fire_time_changed, async_mock_service

from custom_components.room_thermostat.const import CONF_COOLER, CONF_HEATERS, CONF_TEMPERATURE_SENSOR

from test_climate import add_room

UNIT = "climate.bedroom_ac"
MODES = {"hvac_modes": ["off", "heat", "cool", "fan_only"], "fan_modes": ["auto", "low", "high"], "fan_mode": "auto"}


def unit_calls(hass):
    seen = []
    hass.bus.async_listen("call_service", lambda e: seen.append(e.data) if e.data["domain"] == "climate"
                          and UNIT in str(e.data["service_data"].get("entity_id")) else None)
    return seen


async def heated_room(hass, freezer, **room):
    freezer.move_to("2026-12-05 12:00:00+00:00")
    await hass.config.async_set_time_zone("UTC")
    hass.states.async_set("sensor.bedroom_temperature", "18.0")
    hass.states.async_set("switch.radiator", "off")
    hass.states.async_set(UNIT, "off", MODES)
    async_mock_service(hass, "switch", "turn_on")
    async_mock_service(hass, "switch", "turn_off")
    entry = await add_room(hass, **{CONF_TEMPERATURE_SENSOR: "sensor.bedroom_temperature", CONF_HEATERS: ["switch.radiator"],
                            CONF_COOLER: UNIT, "mix_air": True, **room})
    seen = unit_calls(hass)
    await hass.services.async_call("climate", "set_temperature", {"entity_id": "climate.bedroom", "temperature": 21.0}, blocking=True)
    await hass.services.async_call("climate", "set_hvac_mode", {"entity_id": "climate.bedroom", "hvac_mode": "heat"}, blocking=True)
    await hass.async_block_till_done()
    return seen, entry


async def done(hass, entry):
    await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()


async def tick(hass, freezer, minutes):
    for _ in range(int(minutes * 2)):
        freezer.tick(timedelta(seconds=30))
        async_fire_time_changed(hass, dt_util.utcnow())
        await hass.async_block_till_done()


async def test_heating_room_runs_the_fan_low_then_gives_the_unit_back(hass: HomeAssistant, freezer):
    seen, entry = await heated_room(hass, freezer)
    modes = [(c["service"], c["service_data"].get("hvac_mode") or c["service_data"].get("fan_mode")) for c in seen]
    assert ("set_hvac_mode", "fan_only") in modes and ("set_fan_mode", "low") in modes
    mixing = hass.states.get("climate.bedroom").attributes["mixing"]
    assert mixing["on"] is True and mixing["fan"] == "low"
    hass.states.async_set(UNIT, "fan_only", {**MODES, "fan_mode": "low"})
    seen.clear()
    await tick(hass, freezer, 10.5)
    modes = [(c["service"], c["service_data"].get("hvac_mode") or c["service_data"].get("fan_mode")) for c in seen]
    assert ("set_hvac_mode", "off") in modes and ("set_fan_mode", "auto") in modes
    assert hass.states.get("climate.bedroom").attributes["mixing"]["on"] is False
    await done(hass, entry)


@pytest.mark.parametrize("expected_lingering_timers", [True])  # the window's pause delay wakes the room once more
async def test_an_open_window_stops_the_run(hass: HomeAssistant, freezer):
    hass.states.async_set("binary_sensor.window", "off")
    seen, entry = await heated_room(hass, freezer, windows=["binary_sensor.window"])
    hass.states.async_set(UNIT, "fan_only", {**MODES, "fan_mode": "low"})
    seen.clear()
    hass.states.async_set("binary_sensor.window", "on")
    await tick(hass, freezer, 1)
    assert any(c["service"] == "set_hvac_mode" and c["service_data"]["hvac_mode"] == "off" for c in seen)
    assert hass.states.get("climate.bedroom").attributes["mixing"]["why_not"] == "window open"
    await done(hass, entry)


async def test_off_by_default_leaves_the_unit_alone(hass: HomeAssistant, freezer):
    seen, entry = await heated_room(hass, freezer, mix_air=False)
    assert not any(c["service_data"].get("hvac_mode") == "fan_only" for c in seen)
    assert hass.states.get("climate.bedroom").attributes["mixing"] is None
    await done(hass, entry)
