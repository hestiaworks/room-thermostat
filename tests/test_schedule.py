"""A room's schedule: what it asks for now, and when it next changes."""

from datetime import datetime, timedelta, timezone

from custom_components.room_thermostat.schedule import current, next_change, schedule_problem

TZ = timezone(timedelta(hours=2))
WEEK = {"on": True, "every_day": False,
        "weekdays": [{"from": "06:30", "temp": 21.0}, {"from": "22:30", "temp": 20.0}],
        "weekend": [{"from": "08:00", "temp": 21.5}, {"from": "23:00", "temp": 20.0}]}
MON_NOON = datetime(2026, 11, 30, 12, 0, tzinfo=TZ)  # a Monday


def at(day, hh, mm=0):
    return datetime(2026, 11, day, hh, mm, tzinfo=TZ) if day <= 30 else datetime(2026, 12, day - 30, hh, mm, tzinfo=TZ)


def test_the_latest_period_that_has_started_sets_the_target():
    assert current(WEEK, MON_NOON) == (21.0, at(30, 6, 30))
    assert current(WEEK, at(30, 23)) == (20.0, at(30, 22, 30))


def test_before_the_first_period_the_previous_days_last_one_still_holds():
    # Monday 05:00: Sunday's 23:00 period (weekend list).
    assert current(WEEK, at(30, 5)) == (20.0, at(29, 23))


def test_every_day_uses_one_list_for_all_seven_days():
    every = {**WEEK, "every_day": True}
    assert current(every, at(29, 12)) == (21.0, at(29, 6, 30))  # Sunday, weekday list


def test_the_next_change_can_be_tomorrow():
    assert next_change(WEEK, MON_NOON) == (at(30, 22, 30), 20.0)
    assert next_change(WEEK, at(30, 23)) == (at(31, 6, 30), 21.0)
    # Friday night → Saturday's first weekend period.
    assert next_change(WEEK, datetime(2026, 12, 4, 23, 0, tzinfo=TZ)) == (datetime(2026, 12, 5, 8, 0, tzinfo=TZ), 21.5)


def test_an_off_or_empty_schedule_asks_nothing():
    assert current({**WEEK, "on": False}, MON_NOON) is None
    assert next_change({**WEEK, "on": False}, MON_NOON) is None
    assert current({"on": True, "every_day": True, "weekdays": [], "weekend": []}, MON_NOON) is None


def test_a_schedule_that_cannot_be_kept_is_refused_in_words():
    assert schedule_problem(WEEK) is None
    assert schedule_problem({"on": False, "every_day": True, "weekdays": [], "weekend": []}) is None
    assert schedule_problem({**WEEK, "weekdays": [{"from": "25:00", "temp": 21}]}) == "Times are written as HH:MM, from 00:00 to 23:59."
    assert schedule_problem({**WEEK, "weekdays": [{"from": "06:30", "temp": 21}, {"from": "06:30", "temp": 20}]}) == "Two periods start at 06:30. Give each its own time."
    assert schedule_problem({**WEEK, "weekdays": [{"from": "06:30", "temp": 40}]}) == "A period's target must be between 5 and 30 °C."
    assert schedule_problem({**WEEK, "weekend": []}) == "Add at least one period for Sat–Sun, or choose Every day."
    assert schedule_problem({**WEEK, "every_day": True, "weekdays": []}) == "Add at least one period."
    assert schedule_problem("nonsense") == "The schedule could not be read."


# --- a room following its schedule -----------------------------------------

import pytest  # noqa: E402
from homeassistant.util import dt as dt_util  # noqa: E402
from pytest_homeassistant_custom_component.common import (  # noqa: E402
    MockConfigEntry, async_fire_time_changed, async_mock_service)

from custom_components.room_thermostat.const import CONF_ENTRY_TYPE, DOMAIN, ENTRY_HUB  # noqa: E402

EVERY = {"on": True, "every_day": True, "weekend": [],
         "weekdays": [{"from": "06:30", "temp": 21.0}, {"from": "22:30", "temp": 19.0}]}


async def _room(hass, freezer, local="2026-11-30 12:00", schedule=EVERY):
    await hass.config.async_set_time_zone("Europe/Kyiv")
    freezer.move_to(dt_util.parse_datetime(local + ":00+02:00"))
    hass.states.async_set("sensor.bedroom_temperature", "20.0")
    hass.states.async_set("switch.radiator", "off")
    async_mock_service(hass, "switch", "turn_on")
    async_mock_service(hass, "switch", "turn_off")
    entry = MockConfigEntry(domain=DOMAIN, title="Room Thermostat", data={CONF_ENTRY_TYPE: ENTRY_HUB})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await hass.data[DOMAIN]["store"].async_add_room({
        "name": "Bedroom", "temperature_sensor": "sensor.bedroom_temperature",
        "heaters": ["switch.radiator"], "schedule": schedule})
    await hass.async_block_till_done()
    await hass.services.async_call("climate", "set_hvac_mode",
                                   {"entity_id": "climate.bedroom", "hvac_mode": "heat"}, blocking=True)
    await hass.async_block_till_done()


def attrs(hass):
    return hass.states.get("climate.bedroom").attributes


async def _tick(hass, freezer, delta):
    freezer.tick(delta)
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


async def test_the_room_follows_its_schedule(hass, freezer):
    await _room(hass, freezer)
    a = attrs(hass)
    assert a["temperature"] == 21.0
    assert (a["schedule_on"], a["scheduled_target"], a["hold"]) == (True, 21.0, None)
    assert a["next_change"] == {"at": "2026-11-30T22:30:00+02:00", "temp": 19.0}
    await _tick(hass, freezer, timedelta(hours=10, minutes=31))
    assert attrs(hass)["temperature"] == 19.0


async def test_a_target_changed_by_hand_holds_until_the_next_change(hass, freezer):
    await _room(hass, freezer)
    await hass.services.async_call("climate", "set_temperature",
                                   {"entity_id": "climate.bedroom", "temperature": 22.5}, blocking=True)
    assert attrs(hass)["temperature"] == 22.5
    assert attrs(hass)["hold"] == {"target": 22.5, "until": "2026-11-30T22:30:00+02:00"}
    await _tick(hass, freezer, timedelta(hours=10, minutes=31))
    assert (attrs(hass)["temperature"], attrs(hass)["hold"]) == (19.0, None)


async def test_a_timed_hold_outlasts_a_change_and_then_ends_on_its_own(hass, freezer):
    await _room(hass, freezer, local="2026-11-30 22:00")
    assert attrs(hass)["temperature"] == 21.0
    await hass.services.async_call(DOMAIN, "hold", {"entity_id": "climate.bedroom", "temperature": 22.0,
                                                    "minutes": 60}, blocking=True)
    await _tick(hass, freezer, timedelta(minutes=40))  # 22:40, past the 22:30 change
    assert attrs(hass)["temperature"] == 22.0
    await _tick(hass, freezer, timedelta(minutes=21))  # 23:01
    assert (attrs(hass)["temperature"], attrs(hass)["hold"]) == (19.0, None)


async def test_end_hold_goes_back_to_the_schedule_at_once(hass, freezer):
    await _room(hass, freezer)
    await hass.services.async_call(DOMAIN, "hold", {"entity_id": "climate.bedroom", "temperature": 23.0},
                                   blocking=True)
    assert attrs(hass)["hold"]["until"] == "2026-11-30T22:30:00+02:00"
    await hass.services.async_call(DOMAIN, "end_hold", {"entity_id": "climate.bedroom"}, blocking=True)
    assert (attrs(hass)["temperature"], attrs(hass)["hold"]) == (21.0, None)


async def test_without_a_schedule_nothing_changes_and_hold_is_refused(hass, freezer):
    from homeassistant.exceptions import ServiceValidationError

    await _room(hass, freezer, schedule={"on": False, "every_day": True, "weekdays": [], "weekend": []})
    await hass.services.async_call("climate", "set_temperature",
                                   {"entity_id": "climate.bedroom", "temperature": 22.5}, blocking=True)
    assert (attrs(hass)["temperature"], attrs(hass)["hold"], attrs(hass)["next_change"]) == (22.5, None, None)
    with pytest.raises(ServiceValidationError):
        await hass.services.async_call(DOMAIN, "hold", {"entity_id": "climate.bedroom", "temperature": 22.0},
                                       blocking=True)


async def test_an_edited_schedule_takes_effect_at_once(hass, freezer):
    await _room(hass, freezer)
    store = hass.data[DOMAIN]["store"]
    await store.async_update_room(store.rooms[0].id, {"schedule": {**EVERY, "weekdays": [
        {"from": "06:30", "temp": 20.5}, {"from": "22:30", "temp": 19.0}]}})
    await hass.async_block_till_done()
    assert attrs(hass)["temperature"] == 20.5


def test_a_room_with_a_bad_schedule_is_refused_at_the_schedule():
    from custom_components.room_thermostat.model import room_refusal

    room = {"name": "Bedroom", "temperature_sensor": "sensor.t", "heaters": ["switch.r"],
            "schedule": {**EVERY, "weekdays": []}}
    assert room_refusal(room, own_entity_ids=set()) == ("schedule", "Add at least one period.")


async def test_coming_back_to_heat_takes_the_schedule_again(hass, freezer):
    hass.states.async_set("climate.ac", "off", {"hvac_modes": ["off", "cool"]})
    await _room(hass, freezer)
    store = hass.data[DOMAIN]["store"]
    await store.async_update_room(store.rooms[0].id, {"cooler": "climate.ac"})
    await hass.async_block_till_done()
    for mode, temp in (("cool", 24.0),):
        await hass.services.async_call("climate", "set_hvac_mode", {"entity_id": "climate.bedroom", "hvac_mode": mode}, blocking=True)
        await hass.services.async_call("climate", "set_temperature", {"entity_id": "climate.bedroom", "temperature": temp}, blocking=True)
    assert (hass.states.get("climate.bedroom").state, attrs(hass)["temperature"], attrs(hass)["hold"]) == ("cool", 24.0, None)
    await hass.services.async_call("climate", "set_hvac_mode", {"entity_id": "climate.bedroom", "hvac_mode": "heat"}, blocking=True)
    await hass.async_block_till_done()
    assert attrs(hass)["temperature"] == 21.0


async def test_hold_is_for_heating_and_within_limits(hass, freezer):
    from homeassistant.exceptions import ServiceValidationError
    import voluptuous as vol

    await _room(hass, freezer)
    with pytest.raises(vol.Invalid):
        await hass.services.async_call(DOMAIN, "hold", {"entity_id": "climate.bedroom", "temperature": 99}, blocking=True)
    await hass.services.async_call("climate", "set_hvac_mode", {"entity_id": "climate.bedroom", "hvac_mode": "off"}, blocking=True)
    with pytest.raises(ServiceValidationError):
        await hass.services.async_call(DOMAIN, "hold", {"entity_id": "climate.bedroom", "temperature": 22}, blocking=True)


def test_every_day_is_read_the_same_way_it_is_checked():
    sched = {"on": True, "weekdays": [{"from": "06:30", "temp": 21.0}], "weekend": []}
    assert current(sched, at(29, 12)) == (21.0, at(29, 6, 30))  # Sunday, no every_day key
    assert schedule_problem({**sched, "on": "false"}) == "The schedule could not be read."


# --- 0.22: daylight saving, and a hold "until the next change" follows the schedule ---

from zoneinfo import ZoneInfo  # noqa: E402

KYIV = ZoneInfo("Europe/Kyiv")
NIGHT = {"on": True, "every_day": True, "weekend": [],
         "weekdays": [{"from": "03:30", "temp": 18.0}, {"from": "07:00", "temp": 21.0}]}


def test_a_period_inside_a_skipped_hour_starts_at_the_first_valid_minute():
    # 28 Mar 2027: Kyiv goes from 03:00 straight to 04:00.
    before = datetime(2027, 3, 28, 2, 50, tzinfo=KYIV)
    when, temp = next_change(NIGHT, before)
    assert (when.hour, when.minute, temp) == (4, 0, 18.0)
    assert when.utcoffset() == timedelta(hours=3)
    assert current(NIGHT, datetime(2027, 3, 28, 4, 10, tzinfo=KYIV)) == (18.0, when)
    assert current(NIGHT, before)[0] == 21.0


def test_a_period_inside_a_repeated_hour_starts_once():
    # 25 Oct 2026: Kyiv's 03:00–03:59 happens twice.
    first = datetime(2026, 10, 25, 3, 40, tzinfo=KYIV)
    temp, start = current(NIGHT, first)
    assert (temp, start.hour, start.minute, start.utcoffset()) == (18.0, 3, 30, timedelta(hours=3))
    # The second 03:10 is after the first 03:30: still that period, and it is not coming up again.
    again = datetime(2026, 10, 25, 3, 10, tzinfo=KYIV, fold=1)
    assert current(NIGHT, again) == (18.0, start)
    when, nxt = next_change(NIGHT, again)
    assert (when.hour, nxt) == (7, 21.0)


async def test_a_hold_until_the_next_change_follows_an_edited_schedule(hass, freezer):
    await _room(hass, freezer)
    await hass.services.async_call("climate", "set_temperature",
                                   {"entity_id": "climate.bedroom", "temperature": 22.5}, blocking=True)
    assert attrs(hass)["hold"]["until"] == "2026-11-30T22:30:00+02:00"
    store = hass.data[DOMAIN]["store"]
    await store.async_update_room(store.rooms[0].id, {"schedule": {**EVERY, "weekdays": [
        {"from": "06:30", "temp": 21.0}, {"from": "21:00", "temp": 19.0}]}})
    await hass.async_block_till_done()
    assert attrs(hass)["hold"] == {"target": 22.5, "until": "2026-11-30T21:00:00+02:00"}
    assert attrs(hass)["temperature"] == 22.5


async def test_a_timed_hold_keeps_its_end_when_the_schedule_is_edited(hass, freezer):
    await _room(hass, freezer)
    await hass.services.async_call(DOMAIN, "hold", {"entity_id": "climate.bedroom", "temperature": 22.0,
                                                    "minutes": 120}, blocking=True)
    until = attrs(hass)["hold"]["until"]
    store = hass.data[DOMAIN]["store"]
    await store.async_update_room(store.rooms[0].id, {"schedule": {**EVERY, "weekdays": [
        {"from": "06:30", "temp": 21.0}, {"from": "21:00", "temp": 19.0}]}})
    await hass.async_block_till_done()
    assert attrs(hass)["hold"]["until"] == until
