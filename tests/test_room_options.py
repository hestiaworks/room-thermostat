"""0.22's room options, on a running house: several sensors, windows, the air
conditioner as a boost, floor rooms via Underfloor heating, keep warm, follow,
towel rail."""

from datetime import timedelta

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_fire_time_changed,
    async_mock_service,
)

from custom_components.room_thermostat.const import CONF_ENTRY_TYPE, DOMAIN, ENTRY_HUB


async def hub(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, title="Room Thermostat", data={CONF_ENTRY_TYPE: ENTRY_HUB})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def room(hass: HomeAssistant, name: str = "Bedroom", **data):
    made = await hass.data[DOMAIN]["store"].async_add_room({"name": name, **data})
    await hass.async_block_till_done()
    return made


async def heat(hass: HomeAssistant, entity: str = "climate.bedroom", target: float = 21.0) -> None:
    await hass.services.async_call("climate", "set_temperature", {"entity_id": entity, "temperature": target},
                                   blocking=True)
    await hass.services.async_call("climate", "set_hvac_mode", {"entity_id": entity, "hvac_mode": "heat"},
                                   blocking=True)
    await hass.async_block_till_done()


async def tick(hass: HomeAssistant, freezer, delta: timedelta) -> None:
    freezer.tick(delta)
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


def attrs(hass, entity="climate.bedroom"):
    return hass.states.get(entity).attributes


def entity_of(hass, entity_id):
    from homeassistant.helpers.entity_component import DATA_INSTANCES

    return hass.data[DATA_INSTANCES]["climate"].get_entity(entity_id)


def switches(hass):
    return async_mock_service(hass, "switch", "turn_on"), async_mock_service(hass, "switch", "turn_off")


def ufh(hass):
    calls = []

    async def record(call):
        calls.append(dict(call.data))

    hass.services.async_register("underfloor_heating", "set_room_demand", record)
    return calls


async def link_ufh(hass):
    await hass.services.async_call(DOMAIN, "link", {"domain": "underfloor_heating", "entry_id": "ufh",
                                                    "version": "0.4.0"}, blocking=True, return_response=True)
    await hass.async_block_till_done()


# --- several sensors ---------------------------------------------------------


async def test_the_room_is_controlled_against_the_average_of_its_sensors(hass, freezer):
    hass.states.async_set("sensor.a", "20.0")
    hass.states.async_set("sensor.b", "21.0")
    hass.states.async_set("switch.radiator", "off")
    switches(hass)
    await hub(hass)
    await room(hass, temperature_sensor="sensor.a", extra_sensors=["sensor.b"], heaters=["switch.radiator"])
    a = attrs(hass)
    assert a["current_temperature"] == 20.5
    assert a["sensor_count"] == 2
    assert [(s["entity_id"], s["value"], s["live"]) for s in a["sensors"]] == [
        ("sensor.a", 20.0, True), ("sensor.b", 21.0, True)]


async def test_a_silent_sensor_drops_out_of_the_average(hass, freezer):
    hass.states.async_set("sensor.a", "20.0")
    hass.states.async_set("sensor.b", "21.0")
    await hub(hass)
    await room(hass, temperature_sensor="sensor.a", extra_sensors=["sensor.b"], heaters=["switch.radiator"],
               stale_minutes=30)
    await tick(hass, freezer, timedelta(minutes=20))
    hass.states.async_set("sensor.a", "20.0")  # reported again, unchanged
    await tick(hass, freezer, timedelta(minutes=15))
    a = attrs(hass)
    assert a["current_temperature"] == 20.0
    assert [s["live"] for s in a["sensors"]] == [True, False]


async def test_every_sensor_silent_is_no_reading_and_the_room_warms_through(hass, freezer):
    hass.states.async_set("sensor.a", "20.0")
    hass.states.async_set("switch.radiator", "off")
    turn_on, _off = switches(hass)
    await hub(hass)
    await room(hass, temperature_sensor="sensor.a", heaters=["switch.radiator"], stale_minutes=30)
    await heat(hass, target=18.0)
    assert attrs(hass)["current_temperature"] == 20.0
    await tick(hass, freezer, timedelta(minutes=31))
    assert attrs(hass)["current_temperature"] is None
    # Blind: ten minutes of heat in every hour, starting once the rest is over.
    await tick(hass, freezer, timedelta(minutes=50))
    assert any("switch.radiator" in c.data["entity_id"] for c in turn_on)


# --- windows -------------------------------------------------------------------


async def test_a_window_open_past_its_delay_pauses_the_radiators(hass, freezer):
    hass.states.async_set("sensor.a", "18.0")
    hass.states.async_set("switch.radiator", "off")
    hass.states.async_set("binary_sensor.window", "off")
    turn_on, turn_off = switches(hass)
    await hub(hass)
    await room(hass, temperature_sensor="sensor.a", heaters=["switch.radiator"], windows=["binary_sensor.window"])
    await heat(hass)
    assert turn_on
    hass.states.async_set("switch.radiator", "on")
    hass.states.async_set("binary_sensor.window", "on")
    await hass.async_block_till_done()
    assert not turn_off
    assert attrs(hass)["window_open"] is True
    assert attrs(hass)["window_paused"] is False
    # Back at the end of the delay, not at the next tick.
    freezer.tick(timedelta(seconds=62))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert turn_off
    assert attrs(hass)["window_paused"] is True
    assert attrs(hass)["hvac_action"] == "idle"
    since = attrs(hass)["window_since"]
    assert isinstance(since, float)


async def test_a_room_without_windows_is_unchanged(hass):
    hass.states.async_set("sensor.a", "18.0")
    await hub(hass)
    await room(hass, temperature_sensor="sensor.a", heaters=["switch.radiator"])
    a = attrs(hass)
    assert (a["window_open"], a["window_paused"], a["window_since"]) == (False, False, None)


async def test_an_open_window_is_a_problem_once_it_pauses_the_room(hass, freezer):
    hass.states.async_set("sensor.a", "18.0")
    hass.states.async_set("binary_sensor.window", "on")
    switches(hass)
    await hub(hass)
    await room(hass, temperature_sensor="sensor.a", heaters=["switch.radiator"], windows=["binary_sensor.window"])
    await heat(hass)
    await tick(hass, freezer, timedelta(minutes=2))
    problems = hass.states.get("binary_sensor.bedroom_problem").attributes["problems"]
    [p] = [p for p in problems if p["key"] == "window"]
    assert p["title"] == "Window open 2 min · heating paused"
    assert hass.states.get("binary_sensor.bedroom_problem").state == "off"  # info only


# --- the air conditioner as a boost -------------------------------------------


async def test_beside_radiators_the_air_conditioner_boosts(hass):
    hass.states.async_set("sensor.a", "19.5")
    hass.states.async_set("switch.radiator", "off")
    hass.states.async_set("climate.ac", "off", {"hvac_modes": ["off", "heat", "cool"]})
    turn_on, _off = switches(hass)
    await hub(hass)
    await room(hass, temperature_sensor="sensor.a", heaters=["switch.radiator"], cooler="climate.ac",
               allow_ac_heat=True)
    entity = entity_of(hass, "climate.bedroom")
    modes = async_mock_service(hass, "climate", "set_hvac_mode")
    async_mock_service(hass, "climate", "set_temperature")
    await entity.async_set_temperature(temperature=21.0)
    await entity.async_set_hvac_mode("heat")
    await hass.async_block_till_done()
    assert turn_on
    assert [c.data["hvac_mode"] for c in modes if c.data["entity_id"] == "climate.ac"] == ["heat"]
    assert attrs(hass)["ac_boosting"] is True


# --- floor rooms via Underfloor heating -----------------------------------------


async def test_a_floor_room_asks_underfloor_heating_and_renews_every_minute(hass, freezer):
    hass.states.async_set("sensor.a", "19.0")
    hass.states.async_set("binary_sensor.window", "off")
    calls = ufh(hass)
    await hub(hass)
    await link_ufh(hass)
    made = await room(hass, temperature_sensor="sensor.a", floor=True, windows=["binary_sensor.window"])
    await heat(hass)
    assert calls[-1] == {"room": made.id, "demand": True, "temperature": 19.0, "target": 21.0,
                         "window_open": False, "frost": False}
    assert attrs(hass)["floor_demand"] is True
    assert "heat" in attrs(hass)["hvac_modes"]
    # A window is told at once: Underfloor heating applies its own delay.
    hass.states.async_set("binary_sensor.window", "on")
    await hass.async_block_till_done()
    assert calls[-1]["window_open"] is True
    assert calls[-1]["demand"] is True
    count = len(calls)
    await tick(hass, freezer, timedelta(seconds=61))
    assert len(calls) > count


async def test_nothing_is_sent_to_underfloor_heating_until_it_is_linked(hass):
    hass.states.async_set("sensor.a", "19.0")
    calls = ufh(hass)
    await hub(hass)
    await room(hass, temperature_sensor="sensor.a", floor=True)
    await heat(hass)
    assert calls == []


async def test_a_radiator_room_sends_nothing_to_underfloor_heating(hass):
    hass.states.async_set("sensor.a", "19.0")
    calls = ufh(hass)
    switches(hass)
    await hub(hass)
    await link_ufh(hass)
    await room(hass, temperature_sensor="sensor.a", heaters=["switch.radiator"])
    await heat(hass)
    assert calls == []


async def test_keep_warm_keeps_the_floor_asking_above_target(hass):
    hass.states.async_set("sensor.a", "22.0")
    calls = ufh(hass)
    await hub(hass)
    await link_ufh(hass)
    await room(hass, temperature_sensor="sensor.a", floor=True, keep_warm=True)
    await heat(hass)
    assert calls[-1]["demand"] is True
    assert attrs(hass)["keep_warm"] is True


async def test_a_floor_room_stops_asking_once_it_is_no_longer_a_floor_room(hass):
    hass.states.async_set("sensor.a", "19.0")
    calls = ufh(hass)
    switches(hass)
    await hub(hass)
    await link_ufh(hass)
    made = await room(hass, temperature_sensor="sensor.a", floor=True, heaters=[])
    await heat(hass)
    await hass.data[DOMAIN]["store"].async_update_room(made.id, {"floor": False, "heaters": ["switch.radiator"]})
    await hass.async_block_till_done()
    assert calls[-1]["demand"] is False


# --- follow another room --------------------------------------------------------


async def test_a_room_with_no_sensor_heats_when_the_room_it_follows_calls(hass):
    hass.states.async_set("sensor.living", "18.0")
    hass.states.async_set("switch.living", "off")
    hass.states.async_set("switch.hall", "off")
    turn_on, turn_off = switches(hass)
    await hub(hass)
    lead = await room(hass, "Living", temperature_sensor="sensor.living", heaters=["switch.living"])
    await room(hass, "Hall", heaters=["switch.hall"], follow=lead.id)
    await heat(hass, "climate.hall")
    assert attrs(hass, "climate.hall")["follow"] == lead.id
    assert not any("switch.hall" in c.data["entity_id"] for c in turn_on)
    await heat(hass, "climate.living")
    assert any("switch.hall" in c.data["entity_id"] for c in turn_on)
    assert hass.states.get("binary_sensor.hall_problem").state == "off"
    assert hass.states.get("binary_sensor.hall_problem").attributes["problems"] == []


async def test_a_follower_heated_only_by_its_air_conditioner_heats_to_its_rooms_target(hass):
    """0.24.2: the follow branch drives the unit's heat, to the followed room's target."""
    from pytest_homeassistant_custom_component.common import async_mock_service

    hass.states.async_set("sensor.living", "18.0")
    hass.states.async_set("switch.living", "off")
    hass.states.async_set("climate.hall_ac", "off", {"hvac_modes": ["off", "heat", "cool"]})
    switches(hass)
    await hub(hass)
    lead = await room(hass, "Living", temperature_sensor="sensor.living", heaters=["switch.living"])
    await room(hass, "Hall", cooler="climate.hall_ac", follow=lead.id)
    # Heat is offered: the unit heats it, with the room it follows.
    assert "heat" in attrs(hass, "climate.hall")["hvac_modes"]
    # After setup: the climate integration's own services would otherwise take these names back.
    set_mode = async_mock_service(hass, "climate", "set_hvac_mode")
    set_temp = async_mock_service(hass, "climate", "set_temperature")
    from homeassistant.components.climate import HVACMode

    entity_of(hass, "climate.hall")._mode = HVACMode.HEAT
    living = entity_of(hass, "climate.living")
    living._mode = HVACMode.HEAT
    living._target = 21.5
    await living._apply()
    await hass.async_block_till_done()
    await entity_of(hass, "climate.hall")._apply()
    await hass.async_block_till_done()
    assert any(c.data.get("entity_id") == "climate.hall_ac" and c.data.get("hvac_mode") == "heat" for c in set_mode)
    assert any(c.data.get("entity_id") == "climate.hall_ac" and c.data.get("temperature") == 21.5 for c in set_temp)
    assert attrs(hass, "climate.hall")["hvac_action"] == "heating"


# --- the boiler ----------------------------------------------------------------


async def test_a_floor_room_asks_the_boiler_for_floor_heat_with_the_away_target(hass):
    from homeassistant.helpers import entity_registry as er  # noqa: F401

    hass.states.async_set("sensor.a", "15.0")
    requests = []

    async def record(call):
        requests.append(dict(call.data))

    hass.services.async_register("ebus_boiler", "request_heat", record)
    hass.services.async_register("ebus_boiler", "cancel_heat", record)
    ufh(hass)
    await hub(hass)
    await link_ufh(hass)
    await hass.services.async_call(DOMAIN, "link", {"domain": "ebus_boiler", "entry_id": "b", "version": "0.1.11"},
                                   blocking=True, return_response=True)
    made = await room(hass, temperature_sensor="sensor.a", floor=True)
    await heat(hass)
    assert requests[-1]["kind"] == "floor"
    assert requests[-1]["source"] == f"room_thermostat.{made.id}_floor"
    assert requests[-1]["reason"] == "6.0 °C below target"
    await hass.data[DOMAIN]["store"].async_update_house({
        "mode": "away", "away_until": (dt_util.now() + timedelta(days=1)).isoformat(), "away_temperature": 17.0})
    await hass.async_block_till_done()
    await hass.data[DOMAIN]["boiler_link"]._renew()
    assert requests[-1]["reason"] == "2.0 °C below target"


async def test_a_floor_room_taken_away_stops_asking(hass):
    hass.states.async_set("sensor.a", "19.0")
    calls = ufh(hass)
    await hub(hass)
    await link_ufh(hass)
    made = await room(hass, temperature_sensor="sensor.a", floor=True)
    await heat(hass)
    assert calls[-1]["demand"] is True
    await hass.data[DOMAIN]["store"].async_delete_room(made.id)
    await hass.async_block_till_done()
    assert calls[-1] == {**calls[-2], "demand": False} or calls[-1]["demand"] is False


# --- review fixes -----------------------------------------------------------------


def problems_of(hass, entity="binary_sensor.hall_problem"):
    return hass.states.get(entity).attributes["problems"]


async def _refresh_problems(hass, freezer):
    await tick(hass, freezer, timedelta(seconds=61))


async def test_a_follower_of_a_blind_room_warms_through_and_says_why(hass, freezer):
    """1. The room it follows has no reading: this room is as blind as it, and warms through."""
    hass.states.async_set("sensor.living", "unavailable")
    hass.states.async_set("switch.living", "off")
    hass.states.async_set("switch.hall", "off")
    turn_on, _off = switches(hass)
    await hub(hass)
    lead = await room(hass, "Living", temperature_sensor="sensor.living", heaters=["switch.living"])
    await room(hass, "Hall", heaters=["switch.hall"], follow=lead.id)
    await heat(hass, "climate.hall")
    assert any("switch.hall" in c.data["entity_id"] for c in turn_on)
    await _refresh_problems(hass, freezer)
    [p] = [p for p in problems_of(hass) if p["key"] == "follow_blind"]
    assert p["title"] == "Living has no reading — this room is warmed 10 min in every hour"
    assert hass.states.get("binary_sensor.hall_problem").state == "on"


async def test_a_follower_switched_off_still_warms_through_when_its_room_is_blind(hass):
    """Frost must always be possible."""
    hass.states.async_set("sensor.living", "unavailable")
    hass.states.async_set("switch.hall", "off")
    turn_on, _off = switches(hass)
    await hub(hass)
    lead = await room(hass, "Living", temperature_sensor="sensor.living", heaters=["switch.living"])
    await room(hass, "Hall", heaters=["switch.hall"], follow=lead.id)
    await hass.async_block_till_done()
    assert hass.states.get("climate.hall").state == "off"
    assert any("switch.hall" in c.data["entity_id"] for c in turn_on)


async def test_deleting_the_followed_room_stops_the_follow(hass, freezer):
    """2. The follower forgets the room and its last call, and is blind until set again."""
    hass.states.async_set("sensor.living", "18.0")
    hass.states.async_set("switch.living", "off")
    hass.states.async_set("switch.hall", "off")
    switches(hass)
    await hub(hass)
    store = hass.data[DOMAIN]["store"]
    lead = await room(hass, "Living", temperature_sensor="sensor.living", heaters=["switch.living"])
    hall = await room(hass, "Hall", heaters=["switch.hall"], follow=lead.id)
    await heat(hass, "climate.living")
    assert lead.id in hass.data[DOMAIN]["calls"]
    await store.async_delete_room(lead.id)
    await hass.async_block_till_done()
    assert store.room(hall.id).follow is None
    assert lead.id not in hass.data[DOMAIN]["calls"]
    await _refresh_problems(hass, freezer)
    assert any(p["key"] == "sensor_silent" for p in problems_of(hass))


async def test_a_deleted_rooms_thermostat_ignores_a_late_call(hass):
    """11. A call arriving between the record losing the room and its entity going."""
    hass.states.async_set("sensor.a", "18.0")
    await hub(hass)
    made = await room(hass, temperature_sensor="sensor.a", heaters=["switch.radiator"])
    entity = entity_of(hass, "climate.bedroom")
    store = hass.data[DOMAIN]["store"]
    store._rooms = [r for r in store._rooms if r.id != made.id]
    entity._call_changed("someone")


def boiler(hass):
    calls = []

    async def record(call):
        calls.append((call.service, dict(call.data)))

    hass.services.async_register("ebus_boiler", "request_heat", record)
    hass.services.async_register("ebus_boiler", "cancel_heat", record)
    return calls


async def link_boiler(hass):
    await hass.services.async_call(DOMAIN, "link", {"domain": "ebus_boiler", "entry_id": "b", "version": "0.1.11"},
                                   blocking=True, return_response=True)


async def test_radiators_calling_ask_for_radiator_water_and_the_floor_alone_for_floor_water(hass, freezer):
    """3. A room with radiators and a floor; the window pauses the radiators, the floor goes on."""
    hass.states.async_set("sensor.a", "18.0")
    hass.states.async_set("switch.radiator", "off")
    hass.states.async_set("binary_sensor.window", "off")
    switches(hass)
    ufh(hass)
    calls = boiler(hass)
    await hub(hass)
    await link_ufh(hass)
    await link_boiler(hass)
    made = await room(hass, temperature_sensor="sensor.a", heaters=["switch.radiator"], floor=True,
                      windows=["binary_sensor.window"], valve_travel=0)
    await heat(hass)
    service, data = calls[-1]
    assert (service, data["kind"], data["source"]) == ("request_heat", "radiator", f"room_thermostat.{made.id}")
    hass.states.async_set("binary_sensor.window", "on")
    await hass.async_block_till_done()
    await tick(hass, freezer, timedelta(seconds=62))
    assert ("cancel_heat", {"source": f"room_thermostat.{made.id}"}) in calls
    service, data = calls[-1]
    assert (service, data["kind"], data["source"]) == ("request_heat", "floor", f"room_thermostat.{made.id}_floor")


async def test_a_floor_room_without_underfloor_heating_asks_the_boiler_for_nothing(hass, freezer):
    """6. No loop opens, so no water is wanted; the room says so."""
    hass.states.async_set("sensor.a", "18.0")
    calls = boiler(hass)
    await hub(hass)
    await link_boiler(hass)
    await room(hass, temperature_sensor="sensor.a", floor=True)
    await heat(hass)
    assert not [c for c in calls if c[0] == "request_heat"]
    await _refresh_problems(hass, freezer)
    [p] = [p for p in problems_of(hass, "binary_sensor.bedroom_problem") if p["key"] == "floor_unlinked"]
    assert p["severity"] == "warning"
    assert p["title"] == "Heated by Underfloor heating, but Underfloor heating is not linked — no loop opens"


async def test_a_sensor_reporting_the_same_value_does_not_write_the_thermostat(hass, freezer):
    """4. Nothing in the recorded state moves with every report."""
    hass.states.async_set("sensor.a", "20.0")
    hass.states.async_set("sensor.b", "21.0")
    await hub(hass)
    await room(hass, temperature_sensor="sensor.a", extra_sensors=["sensor.b"], heaters=["switch.radiator"])
    before = hass.states.get("climate.bedroom").last_updated
    assert all("last_reported" not in s for s in attrs(hass)["sensors"])
    freezer.tick(timedelta(seconds=40))
    hass.states.async_set("sensor.a", "20.0")
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert hass.states.get("climate.bedroom").last_updated == before


async def test_a_sensor_reading_nan_is_left_out(hass):
    """5. One bad sensor cannot poison the room."""
    hass.states.async_set("sensor.a", "20.0")
    hass.states.async_set("sensor.b", "nan")
    await hub(hass)
    await room(hass, temperature_sensor="sensor.a", extra_sensors=["sensor.b"], heaters=["switch.radiator"])
    assert attrs(hass)["current_temperature"] == 20.0


async def test_a_floor_only_rooms_window_pauses_nothing_here(hass, freezer):
    """7. Underfloor heating pauses the loops; Room Thermostat has nothing to pause."""
    hass.states.async_set("sensor.a", "18.0")
    hass.states.async_set("binary_sensor.window", "on")
    ufh(hass)
    await hub(hass)
    await link_ufh(hass)
    await room(hass, temperature_sensor="sensor.a", floor=True, windows=["binary_sensor.window"])
    await heat(hass)
    await tick(hass, freezer, timedelta(minutes=2))
    [p] = [p for p in problems_of(hass, "binary_sensor.bedroom_problem") if p["key"] == "window"]
    assert p["title"] == "Window open 2 min"


async def test_one_failing_floor_room_does_not_stop_the_others(hass, freezer, caplog):
    """5. Each room warns once for itself; a refusal of any kind is caught; renewal goes on."""
    import logging

    import voluptuous as vol

    hass.states.async_set("sensor.a", "18.0")
    hass.states.async_set("sensor.b", "18.0")
    sent, failing = [], set()

    async def record(call):
        if call.data["room"] in failing:
            raise vol.Invalid("refused")
        sent.append(call.data["room"])

    hass.services.async_register("underfloor_heating", "set_room_demand", record)
    await hub(hass)
    await link_ufh(hass)
    bad = await room(hass, "Bad", temperature_sensor="sensor.a", floor=True)
    failing.add(bad.id)
    good = await room(hass, "Good", temperature_sensor="sensor.b", floor=True)
    with caplog.at_level(logging.WARNING):
        await heat(hass, "climate.bad")
        await heat(hass, "climate.good")
        sent.clear()
        await hass.data[DOMAIN]["floor_link"]._renew()
    assert sent == [good.id]
    assert caplog.text.count("could not ask Underfloor heating") == 1
