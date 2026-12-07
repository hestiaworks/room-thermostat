"""0.27: after a restart a room keeps the heat calls it had.

The case behind it (6 Dec 15:01 and 7 Dec 07:08, 2026): Home Assistant restarted
while the Living Room was at 21.8–21.9 °C with a target of 22, inside its
21.7–22.3 band. The room started with every call off, so it waited for 21.7
before asking again, and the floor stopped for more than two hours each time.
"""

from homeassistant.core import HomeAssistant, State
from pytest_homeassistant_custom_component.common import async_mock_service, mock_restore_cache

from custom_components.room_thermostat.const import CONF_HEATERS, CONF_TEMPERATURE_SENSOR

from tests.test_climate import add_room

SENSOR = "sensor.bedroom_temperature"
HEATER = "switch.bedroom_radiator"


async def test_a_room_inside_its_band_keeps_the_floor_on_after_a_restart(hass: HomeAssistant):
    mock_restore_cache(hass, [State("climate.bedroom", "heat",
                                    {"temperature": 22.0, "floor_demand": True, "heaters_on": False})])
    hass.states.async_set(SENSOR, "21.9")
    await add_room(hass, **{CONF_TEMPERATURE_SENSOR: SENSOR}, floor=True)
    assert hass.states.get("climate.bedroom").attributes["floor_demand"] is True


async def test_without_a_last_state_the_band_starts_off(hass: HomeAssistant):
    mock_restore_cache(hass, [State("climate.bedroom", "heat", {"temperature": 22.0})])
    hass.states.async_set(SENSOR, "21.9")
    await add_room(hass, **{CONF_TEMPERATURE_SENSOR: SENSOR}, floor=True)
    assert hass.states.get("climate.bedroom").attributes["floor_demand"] is False


async def test_a_room_that_was_off_restores_no_heat_call(hass: HomeAssistant):
    mock_restore_cache(hass, [State("climate.bedroom", "off",
                                    {"temperature": 22.0, "floor_demand": True, "heaters_on": True})])
    hass.states.async_set(SENSOR, "21.9")
    await add_room(hass, **{CONF_TEMPERATURE_SENSOR: SENSOR}, floor=True)
    state = hass.states.get("climate.bedroom")
    assert state.attributes["floor_demand"] is False and state.attributes["heaters_on"] is False


async def test_the_radiators_are_kept_on_too(hass: HomeAssistant):
    async_mock_service(hass, "switch", "turn_on")
    offs = async_mock_service(hass, "switch", "turn_off")
    hass.states.async_set(HEATER, "on")
    mock_restore_cache(hass, [State("climate.bedroom", "heat",
                                    {"temperature": 22.0, "floor_demand": False, "heaters_on": True})])
    hass.states.async_set(SENSOR, "21.9")
    await add_room(hass, **{CONF_TEMPERATURE_SENSOR: SENSOR, CONF_HEATERS: [HEATER]})
    assert hass.states.get("climate.bedroom").attributes["heaters_on"] is True
    assert not offs
