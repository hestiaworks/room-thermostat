"""What is wrong in a room, in words: the Problems list and each room's problem sensor."""

from custom_components.room_thermostat.problems import (
    Device,
    Reading,
    dur,
    humidity_problems,
    longest_spell,
    room_problems,
)

H, M = 3600.0, 60.0
NOW = 100 * H


def test_durations_read_like_the_canvas():
    assert dur(42 * M) == "42 min"
    assert dur(3 * H + 20 * M) == "3 h 20 min"
    assert dur(2 * H) == "2 h"


def test_a_healthy_room_has_no_problems():
    reading = Reading(state="21.0", last_changed=NOW - H, last_reported=NOW - 10 * M)
    assert room_problems(reading, [], [], NOW) == []


def test_a_sensor_gone_for_five_minutes_is_critical():
    gone = Reading(state="unavailable", last_changed=NOW - 6 * M, last_reported=NOW - 6 * M)
    [p] = room_problems(gone, [], [], NOW)
    assert (p.key, p.severity, p.since) == ("sensor_silent", "critical", NOW - 6 * M)
    assert p.title == "Temperature sensor not reporting for 6 min"
    assert "10 min in every hour" in p.detail
    # A restart makes sensors unavailable for a moment: not yet a problem.
    assert room_problems(Reading("unavailable", NOW - 2 * M, NOW - 2 * M), [], [], NOW) == []
    assert room_problems(None, [], [], NOW)[0].key == "sensor_silent"


def test_a_reading_older_than_ninety_minutes_is_critical():
    old = Reading(state="21.0", last_changed=NOW - 3 * H, last_reported=NOW - 102 * M)
    [p] = room_problems(old, [], [], NOW)
    assert (p.key, p.severity) == ("sensor_silent", "critical")
    assert p.title == "Temperature sensor silent for 1 h 42 min"
    assert room_problems(Reading("21.0", NOW - 3 * H, NOW - 80 * M), [], [], NOW) == []


def test_a_heater_or_air_conditioner_gone_for_five_minutes_is_a_warning():
    ok = Reading("21.0", NOW, NOW)
    devices = [Device("switch.radiator", "Bedroom radiator", "heater", "unavailable", NOW - 7 * M),
               Device("climate.ac", "Bedroom AC", "cooler", "unavailable", NOW - 2 * M),
               Device("switch.other", "Other", "heater", "on", NOW - H)]
    [p] = room_problems(ok, devices, [], NOW)
    assert (p.key, p.severity) == ("device:switch.radiator", "warning")
    assert p.title == "Bedroom radiator not responding"


def test_the_longest_spell_above_a_line():
    pts = [(0, 60.0), (1 * H, 75.0), (2 * H, 80.0), (4 * H + 20 * M, 65.0), (5 * H, 72.0), (6 * H, None)]
    assert longest_spell(pts, 0, 8 * H, lambda v: v > 70) == (1 * H, 4 * H + 20 * M)
    assert longest_spell([(0, 80.0)], 0, 2 * H, lambda v: v > 70) == (0, 2 * H)
    assert longest_spell([], 0, 2 * H, lambda v: v > 70) is None


def test_humidity_above_seventy_for_three_hours_is_noted():
    end = 24 * H
    pts = [(0, 55.0), (21 * H, 75.0), (24 * H - 1, 75.0)]
    [p] = humidity_problems(pts, 0, end, when=lambda a, b: "21:00–00:00")
    assert (p.key, p.severity, p.title) == ("humidity_high", "info", "Humidity above 70 % for 3 h")
    assert p.when == "21:00–00:00"
    assert "Ventilate" in p.detail


def test_dry_air_for_three_hours_is_noted_and_short_spells_are_not():
    [p] = humidity_problems([(0, 30.0)], 0, 4 * H, when=lambda a, b: "")
    assert (p.key, p.title) == ("humidity_low", "Humidity below 35 % for 4 h")
    assert humidity_problems([(0, 30.0), (2 * H, 50.0)], 0, 4 * H, when=lambda a, b: "") == []


def test_problems_come_worst_first():
    gone = Reading("unavailable", NOW - H, NOW - H)
    devices = [Device("switch.r", "Radiator", "heater", "unavailable", NOW - H)]
    humid = humidity_problems([(0, 30.0)], 0, 4 * H, when=lambda a, b: "")
    out = room_problems(gone, devices, humid, NOW)
    assert [p.severity for p in out] == ["critical", "warning", "info"]


# --- the problem sensor ------------------------------------------------------

from datetime import timedelta  # noqa: E402

import pytest  # noqa: E402

from homeassistant.util import dt as dt_util  # noqa: E402
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed  # noqa: E402

from custom_components.room_thermostat.const import CONF_ENTRY_TYPE, DOMAIN, ENTRY_HUB  # noqa: E402


async def _room(hass):
    entry = MockConfigEntry(domain=DOMAIN, title="Room Thermostat", data={CONF_ENTRY_TYPE: ENTRY_HUB})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await hass.data[DOMAIN]["store"].async_add_room({
        "name": "Bedroom", "temperature_sensor": "sensor.bedroom_temperature",
        "heaters": ["switch.bedroom_radiator"]})
    await hass.async_block_till_done()


async def test_each_room_has_a_problem_sensor_that_is_off_when_all_is_well(hass):
    hass.states.async_set("sensor.bedroom_temperature", "21.0")
    hass.states.async_set("switch.bedroom_radiator", "off")
    await _room(hass)
    state = hass.states.get("binary_sensor.bedroom_problem")
    assert state.state == "off"
    assert state.attributes["problems"] == []
    assert state.attributes["device_class"] == "problem"
    assert state.attributes["room_id"]


async def test_a_sensor_gone_for_minutes_turns_the_problem_sensor_on(hass, freezer):
    hass.states.async_set("sensor.bedroom_temperature", "21.0")
    hass.states.async_set("switch.bedroom_radiator", "off")
    await _room(hass)
    hass.states.async_set("sensor.bedroom_temperature", "unavailable")
    hass.states.async_set("switch.bedroom_radiator", "unavailable")
    freezer.tick(timedelta(minutes=6))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()

    state = hass.states.get("binary_sensor.bedroom_problem")
    assert state.state == "on"
    keys = [p["key"] for p in state.attributes["problems"]]
    assert keys == ["sensor_silent", "device:switch.bedroom_radiator"]
    assert state.attributes["problems"][0]["severity"] == "critical"


@pytest.mark.recorder
async def test_a_humid_evening_is_read_back_from_the_recorder(hass, freezer):
    from pytest_homeassistant_custom_component.components.recorder.common import async_wait_recording_done

    hass.states.async_set("sensor.bedroom_temperature", "21.0")
    hass.states.async_set("switch.bedroom_radiator", "off")
    hass.states.async_set("sensor.bedroom_humidity", "55")
    await _room(hass)
    await hass.data[DOMAIN]["store"].async_update_room(
        hass.data[DOMAIN]["store"].rooms[0].id, {"humidity_sensor": "sensor.bedroom_humidity"})
    await async_wait_recording_done(hass)
    freezer.tick(timedelta(hours=1))
    hass.states.async_set("sensor.bedroom_humidity", "78")
    await async_wait_recording_done(hass)
    freezer.tick(timedelta(hours=4))
    hass.states.async_set("sensor.bedroom_humidity", "60")
    hass.states.async_set("sensor.bedroom_temperature", "21.1")
    await async_wait_recording_done(hass)
    freezer.tick(timedelta(minutes=31))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    await async_wait_recording_done(hass)
    await hass.async_block_till_done()

    state = hass.states.get("binary_sensor.bedroom_problem")
    [p] = state.attributes["problems"]
    assert (p["key"], p["severity"], p["title"]) == ("humidity_high", "info", "Humidity above 70 % for 4 h")
    assert state.state == "off"  # information is not a fault


async def test_entities_not_set_up_yet_after_a_restart_are_not_a_problem_at_once(hass, freezer):
    # The sensor's and heater's integrations have not loaded: no state at all.
    await _room(hass)
    state = hass.states.get("binary_sensor.bedroom_problem")
    assert state.state == "off"
    assert state.attributes["problems"] == []
    freezer.tick(timedelta(minutes=6))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    keys = [p["key"] for p in hass.states.get("binary_sensor.bedroom_problem").attributes["problems"]]
    assert keys == ["sensor_silent", "device:switch.bedroom_radiator"]


def test_a_valve_that_cannot_say_its_position_is_not_a_problem():
    ok = Reading("21.0", NOW, NOW)
    assert room_problems(ok, [Device("valve.v", "Valve", "heater", "unknown", NOW - H)], [], NOW) == []


# --- 0.22: several sensors, a sensor-less room that follows, windows ---------

from custom_components.room_thermostat.problems import WindowState  # noqa: E402


def test_one_silent_sensor_of_two_is_a_warning_and_it_is_left_out():
    a = Reading("21.0", NOW - H, NOW - 5 * M, entity_id="sensor.a")
    b = Reading("21.4", NOW - 3 * H, NOW - 42 * M, entity_id="sensor.b")
    [p] = room_problems([a, b], [], [], NOW, stale=30 * M)
    assert (p.key, p.severity) == ("sensor_silent:sensor.b", "warning")
    assert p.title == "Sensor 2 silent for 42 min"
    assert p.detail.startswith("Left out of the average until it reports again. The room runs on sensor.a.")
    assert p.since == NOW - 42 * M


def test_every_sensor_silent_is_critical_and_says_there_is_no_reading():
    a = Reading("21.0", NOW - 3 * H, NOW - 50 * M, entity_id="sensor.a")
    b = Reading("unavailable", NOW - 42 * M, NOW - 42 * M, entity_id="sensor.b")
    [p] = room_problems([a, b], [], [], NOW, stale=30 * M)
    assert (p.key, p.severity) == ("sensor_silent", "critical")
    assert p.title == "No temperature reading for 42 min"
    assert "10 min in every hour" in p.detail


def test_a_single_silent_sensor_now_counts_as_no_reading():
    """Silent past its limit it is left out, and with nothing left the room warms through."""
    old = Reading("21.0", NOW - 3 * H, NOW - 102 * M)
    [p] = room_problems(old, [], [], NOW)
    assert p.title == "Temperature sensor silent for 1 h 42 min"
    assert "10 min in every hour" in p.detail
    # The silent limit is the room's own.
    assert room_problems(Reading("21.0", NOW - 3 * H, NOW - 40 * M), [], [], NOW, stale=30 * M)[0].severity == "critical"


def test_a_room_that_follows_another_has_no_sensor_problem():
    assert room_problems([], [], [], NOW, follows=True) == []
    assert room_problems([], [], [], NOW)[0].key == "sensor_silent"


def test_a_window_open_past_its_delay_is_noted():
    windows = [WindowState("binary_sensor.kitchen_window", "on", NOW - 6 * M),
               WindowState("binary_sensor.terrace_door", "off", NOW - H)]
    ok = Reading("21.0", NOW, NOW)
    [p] = room_problems(ok, [], [], NOW, windows=windows, window_delay=60.0, paused="heating", frost=5.0)
    assert (p.key, p.severity, p.since) == ("window", "info", NOW - 6 * M)
    assert p.title == "Window open 6 min · heating paused"
    assert p.detail == "Resumes when it closes. Frost protection still applies below 5 °C."


def test_a_door_opened_for_a_moment_is_not_a_problem():
    walk = [WindowState("binary_sensor.entry_door", "on", NOW - 20)]
    assert room_problems(Reading("21.0", NOW, NOW), [], [], NOW, windows=walk, window_delay=60.0) == []
    door = [WindowState("binary_sensor.entry_door", "on", NOW - 3 * M)]
    [p] = room_problems(Reading("21.0", NOW, NOW), [], [], NOW, windows=door, window_delay=60.0, paused=None)
    assert p.title == "Door open 3 min"


def test_a_follower_of_a_blind_room_is_told_why_it_warms_through():
    [p] = room_problems([], [], [], NOW, follows=True, leader_blind="Living")
    assert (p.key, p.severity) == ("follow_blind", "warning")
    assert p.title == "Living has no reading — this room is warmed 10 min in every hour"


def test_a_floor_room_with_no_underfloor_heating_link_is_a_warning():
    [p] = room_problems(Reading("21.0", NOW, NOW), [], [], NOW, floor_unlinked=True)
    assert (p.key, p.severity) == ("floor_unlinked", "warning")
