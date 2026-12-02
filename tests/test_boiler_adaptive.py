"""What a radiator room tells the boiler, so adaptive flow and the weather curve can act (Boiler 0.1.24).

Until then a room only said that it wanted heat. The boiler's adaptive flow
needs the room's temperature, the target it is held to and how fast it is
warming, and its weather curve needs the outdoor average; without them every
radiator room got the fixed radiator flow, however cold the night.
"""

import logging
from datetime import timedelta

import pytest
import voluptuous as vol
from boiler_contract import REQUEST_SCHEMA, REQUEST_SCHEMA_0_1_23
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_fire_time_changed,
)

from custom_components.room_thermostat.const import CONF_ENTRY_TYPE, DOMAIN, ENTRY_HUB

NEW = {"temperature", "target", "outdoor", "rate"}


async def hub(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, title="Room Thermostat", data={CONF_ENTRY_TYPE: ENTRY_HUB})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def boiler(hass, schema=REQUEST_SCHEMA):
    """A boiler that takes requests the way the real one declares it does."""
    calls = []

    async def record(call):
        calls.append((call.service, dict(call.data)))

    hass.services.async_register("ebus_boiler", "request_heat", record, schema=schema)
    hass.services.async_register("ebus_boiler", "cancel_heat", record)
    return calls


def requests(calls):
    return [data for service, data in calls if service == "request_heat"]


async def link(hass, version="0.1.24"):
    await hass.services.async_call(DOMAIN, "link", {"domain": "ebus_boiler", "entry_id": "boiler", "version": version},
                                   blocking=True, return_response=True)
    await hass.async_block_till_done()


async def bedroom(hass, temperature="19.0", **data):
    hass.states.async_set("sensor.a", temperature)
    hass.states.async_set("switch.radiator", "off")

    async def switch(call):
        # A radiator valve that does what it is told: the room asks the boiler once it is open.
        for entity_id in call.data["entity_id"]:
            hass.states.async_set(entity_id, "on" if call.service == "turn_on" else "off")

    hass.services.async_register("switch", "turn_on", switch)
    hass.services.async_register("switch", "turn_off", switch)
    made = await hass.data[DOMAIN]["store"].async_add_room(
        {"name": "Bedroom", "temperature_sensor": "sensor.a", "heaters": ["switch.radiator"], "valve_travel": 0, **data})
    await hass.async_block_till_done()
    return made


async def heat(hass, target=21.0):
    await hass.services.async_call("climate", "set_temperature", {"entity_id": "climate.bedroom", "temperature": target},
                                   blocking=True)
    await hass.services.async_call("climate", "set_hvac_mode", {"entity_id": "climate.bedroom", "hvac_mode": "heat"},
                                   blocking=True)
    await hass.async_block_till_done()


def outside(hass, value):
    """The damped outdoor average, as the season sensor publishes it."""
    hass.data[DOMAIN]["outdoor_average"] = value


async def renew(hass):
    await hass.data[DOMAIN]["boiler_link"]._renew()
    await hass.async_block_till_done()


async def minute(hass, freezer):
    freezer.tick(timedelta(seconds=61))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


# ---- the payload -------------------------------------------------------------------------------------------


async def test_a_radiator_room_tells_the_boiler_its_temperature_target_and_the_outdoor(hass):
    calls = boiler(hass)
    await hub(hass)
    await link(hass)
    await bedroom(hass)
    outside(hass, -9.0)
    await heat(hass)
    await renew(hass)
    data = requests(calls)[-1]
    assert data["kind"] == "radiator"
    assert (data["temperature"], data["target"], data["outdoor"]) == (19.0, 21.0, -9.0)
    # Not yet 20 minutes of the room's temperature: how fast it warms is not known, so it is not said.
    assert "rate" not in data


async def test_an_unknown_value_is_left_out_not_sent_as_null(hass):
    calls = boiler(hass)
    await hub(hass)
    await link(hass)
    await bedroom(hass)
    outside(hass, None)
    await heat(hass)
    await renew(hass)
    data = requests(calls)[-1]
    assert "outdoor" not in data and "rate" not in data
    assert None not in data.values()


async def test_the_rate_is_how_fast_the_room_warmed_over_the_last_half_hour(hass, freezer):
    calls = boiler(hass)
    await hub(hass)
    await link(hass)
    await bedroom(hass, temperature="18.00")
    outside(hass, -9.0)
    await heat(hass)
    for n in range(1, 41):  # 0.6 °C an hour: a hundredth of a degree a minute
        hass.states.async_set("sensor.a", f"{18 + n * 0.01:.2f}")
        await minute(hass, freezer)
        if n == 15:
            assert "rate" not in requests(calls)[-1]
    data = requests(calls)[-1]
    # The room reads to a tenth of a degree, so the slope through its readings is near, not exact.
    assert data["rate"] == pytest.approx(0.6, abs=0.1)
    assert data["temperature"] == pytest.approx(18.4, abs=0.01)


async def test_the_rate_starts_again_when_the_room_stops_asking(hass, freezer):
    calls = boiler(hass)
    await hub(hass)
    await link(hass)
    await bedroom(hass, temperature="18.00")
    await heat(hass)
    for n in range(1, 25):
        hass.states.async_set("sensor.a", f"{18 + n * 0.01:.2f}")
        await minute(hass, freezer)
    assert "rate" in requests(calls)[-1]
    source = requests(calls)[-1]["source"]
    await heat(hass, target=15.0)  # warm enough: the room stops asking once its radiators' minimum run is over
    for _ in range(6):
        await minute(hass, freezer)
    assert ("cancel_heat", {"source": source}) in calls
    await heat(hass, target=22.0)
    await minute(hass, freezer)
    assert requests(calls)[-1]["source"] == source
    assert "rate" not in requests(calls)[-1]


async def test_a_floor_room_says_nothing_new(hass):
    calls = boiler(hass)
    async def demand(call):
        pass
    hass.services.async_register("underfloor_heating", "set_room_demand", demand)
    await hub(hass)
    await link(hass)
    await hass.services.async_call(DOMAIN, "link", {"domain": "underfloor_heating", "entry_id": "ufh",
                                                    "version": "0.4.0"}, blocking=True, return_response=True)
    await bedroom(hass, floor=True, heaters=[])
    outside(hass, -9.0)
    await heat(hass)
    await renew(hass)
    data = requests(calls)[-1]
    assert data["kind"] == "floor"
    assert set(data) == {"source", "kind", "label", "reason", "ttl"}  # ttl: the boiler's schema default


# ---- an older boiler ---------------------------------------------------------------------------------------


async def test_an_older_boiler_is_asked_without_the_new_fields_and_it_is_logged_once(hass, caplog):
    caplog.set_level(logging.WARNING)
    calls = boiler(hass, schema=REQUEST_SCHEMA_0_1_23)
    await hub(hass)
    await link(hass, version="0.1.23")
    await bedroom(hass)
    outside(hass, -9.0)
    await heat(hass)
    await renew(hass)
    await renew(hass)
    sent = requests(calls)
    assert sent and all(not NEW & set(data) for data in sent)
    assert caplog.text.count("does not take the room's temperature") == 1
    assert "could not ask the boiler for heat" not in caplog.text
    assert hass.data[DOMAIN]["boiler_link"].ok_at is not None


async def test_after_the_boiler_is_linked_again_the_new_fields_are_tried_again(hass):
    calls = boiler(hass, schema=REQUEST_SCHEMA_0_1_23)
    await hub(hass)
    await link(hass, version="0.1.23")
    await bedroom(hass)
    outside(hass, -9.0)
    await heat(hass)
    await renew(hass)
    assert "outdoor" not in requests(calls)[-1]
    # The boiler was updated and linked again.
    hass.services.async_remove("ebus_boiler", "request_heat")
    calls = boiler(hass)
    await link(hass, version="0.1.24")
    await renew(hass)
    outside(hass, -9.0)  # linking reloads the house, and the season sensor publishes it again
    await renew(hass)
    data = requests(calls)[-1]
    assert (data["temperature"], data["target"], data["outdoor"]) == (19.0, 21.0, -9.0)


async def test_a_value_the_boiler_refuses_is_not_mistaken_for_an_older_boiler(hass, caplog):
    caplog.set_level(logging.WARNING)
    strict = REQUEST_SCHEMA.extend({vol.Optional("outdoor"): vol.All(float, vol.Range(min=0))})
    calls = boiler(hass, schema=strict)
    await hub(hass)
    await link(hass)
    await bedroom(hass)
    outside(hass, -9.0)
    await heat(hass)
    await renew(hass)
    # The room still asks for heat, without the values, rather than not at all.
    sent = requests(calls)
    assert sent and not NEW & set(sent[-1])
    assert "does not take the room's temperature" not in caplog.text
    # The value comes into range: the new fields are still sent.
    outside(hass, 1.0)
    await renew(hass)
    assert requests(calls)[-1]["outdoor"] == 1.0


def wrapped_boiler(hass, message):
    """A boiler refusing the new keys the way a later Home Assistant might report it:
    a HomeAssistantError rather than the raw vol.Invalid."""
    from homeassistant.exceptions import HomeAssistantError
    calls = []

    async def record(call):
        if NEW & set(call.data):
            raise HomeAssistantError(message)
        calls.append((call.service, dict(call.data)))

    hass.services.async_register("ebus_boiler", "request_heat", record)
    hass.services.async_register("ebus_boiler", "cancel_heat", record)
    return calls


async def test_an_older_boiler_is_recognised_however_the_refusal_is_wrapped(hass, caplog):
    caplog.set_level(logging.WARNING)
    calls = wrapped_boiler(hass, "Validation error: extra keys not allowed @ data['outdoor']")
    await hub(hass)
    await link(hass, version="0.1.23")
    await bedroom(hass)
    outside(hass, -9.0)
    await heat(hass)
    await renew(hass)
    await renew(hass)
    sent = requests(calls)
    assert sent and all(not NEW & set(data) for data in sent)
    assert caplog.text.count("does not take the room's temperature") == 1


async def test_any_refusal_of_the_new_fields_still_asks_for_heat(hass, caplog):
    # Not recognisably an older boiler: the plain request goes this time, and the
    # new fields are tried again next minute rather than given up on.
    caplog.set_level(logging.WARNING)
    calls = wrapped_boiler(hass, "Something else went wrong")
    await hub(hass)
    await link(hass)
    await bedroom(hass)
    outside(hass, -9.0)
    await heat(hass)
    await renew(hass)
    sent = requests(calls)
    assert sent and not NEW & set(sent[-1])
    assert hass.data[DOMAIN]["boiler_link"]._plain_for is None


# ---- the pieces --------------------------------------------------------------------------------------------


def test_warming_rate_needs_twenty_minutes():
    from custom_components.room_thermostat.boiler_link import warming_rate

    assert warming_rate([]) is None
    assert warming_rate([(0, 18.0), (19 * 60, 18.2)]) is None
    assert warming_rate([(0, 18.0), (20 * 60, 18.2)]) == pytest.approx(0.6)


def test_warming_rate_is_the_trend_not_the_last_jump():
    from custom_components.room_thermostat.boiler_link import warming_rate

    # Half an hour climbing 0.5 °C/h, read to a tenth of a degree.
    samples = [(m * 60, round(18 + 0.5 * m / 60, 1)) for m in range(31)]
    assert warming_rate(samples) == pytest.approx(0.5, abs=0.05)
    assert warming_rate([(m * 60, 20.0 - m / 120) for m in range(31)]) == pytest.approx(-0.5)


def test_adaptive_fields_leaves_out_what_is_unknown_or_out_of_range():
    from custom_components.room_thermostat.boiler_link import adaptive_fields

    assert adaptive_fields(19.04, 21.0, -9.123, 0.456) == {"temperature": 19.04, "target": 21.0, "outdoor": -9.12,
                                                           "rate": 0.46}
    assert adaptive_fields(None, None, None, None) == {}
    assert adaptive_fields(85.0, 21.0, -60.0, 12.0) == {"target": 21.0}
    assert adaptive_fields(float("nan"), "21", True, None) == {}
