"""The forecast in a running house: the commands, starting warming earlier, and the boiler flow."""

import logging
from datetime import timedelta

import pytest
import voluptuous as vol
from homeassistant.core import SupportsResponse
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry, async_fire_time_changed, async_mock_service)

from custom_components.room_thermostat.const import CONF_ENTRY_TYPE, DOMAIN, ENTRY_HUB

H = 3600.0
SCHEDULE = {"on": True, "every_day": True, "weekend": [],
            "weekdays": [{"from": "06:30", "temp": 21.0}, {"from": "22:30", "temp": 19.0}]}


class _Connection:
    user = type("Admin", (), {"is_admin": True})()

    def __init__(self):
        self.result = self.error = None

    def send_result(self, _id, result):
        self.result = result

    def send_error(self, _id, code, message):
        self.error = {"code": code, "message": message}


async def ask(hass, **msg):
    from custom_components.room_thermostat import history_ws

    handler = {"room_thermostat/forecast": history_ws.ws_forecast,
               "room_thermostat/forecast/settings": history_ws.ws_forecast_settings}[msg["type"]]
    while hasattr(handler, "__wrapped__"):
        handler = handler.__wrapped__
    conn = _Connection()
    await handler(hass, conn, {"id": 1, **msg})
    return conn


def fake_weather(hass, temps, wind=3.0, start=None):
    """An hourly forecast from this hour: temps[n] at hour n; wind in km/h as Met.no gives it."""
    hass.states.async_set("weather.home", "cloudy", {
        "temperature": temps[0], "temperature_unit": "°C", "wind_speed_unit": "km/h",
        "attribution": "Weather forecast from met.no"})
    first = start if start is not None else dt_util.utcnow().replace(minute=0, second=0, microsecond=0)
    winds = wind if isinstance(wind, list) else [wind] * len(temps)
    asked = []

    async def get_forecasts(call):
        asked.append(call.data)
        return {"weather.home": {"forecast": [
            {"datetime": (first + timedelta(hours=n)).isoformat(), "temperature": t, "wind_speed": winds[n] * 3.6}
            for n, t in enumerate(temps)]}}

    hass.services.async_register("weather", "get_forecasts", get_forecasts, supports_response=SupportsResponse.ONLY)
    return asked


async def house(hass, freezer, local="2026-11-30 03:00", days=40, schedule=SCHEDULE):
    await hass.config.async_set_time_zone("Europe/Kyiv")
    freezer.move_to(dt_util.parse_datetime(local + ":00+02:00"))
    hass.states.async_set("sensor.bedroom_temperature", "19.0")
    hass.states.async_set("switch.radiator", "off")
    async_mock_service(hass, "switch", "turn_on")
    async_mock_service(hass, "switch", "turn_off")
    entry = MockConfigEntry(domain=DOMAIN, title="Room Thermostat", data={CONF_ENTRY_TYPE: ENTRY_HUB})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    store = hass.data[DOMAIN]["store"]
    await store.async_update_house({"outdoor_sensor": "weather.home"})
    room = await store.async_add_room({"name": "Bedroom", "temperature_sensor": "sensor.bedroom_temperature",
                                       "heaters": ["switch.radiator"], "schedule": schedule,
                                       # The clock jumps hours here; the one reading must not go stale.
                                       "stale_minutes": 1440})
    await hass.async_block_till_done()
    await hass.services.async_call("climate", "set_hvac_mode", {"entity_id": "climate.bedroom", "hvac_mode": "heat"},
                                   blocking=True)
    # The day log: `days` heating days ending yesterday, -5 to 12 °C, 1 h more for each 1 °C colder.
    log = hass.data[DOMAIN]["days"]
    today = dt_util.now().date()
    for i in range(days):
        out = -5.0 + 17.0 * i / max(1, days - 1)
        d = today - timedelta(days=days - i)
        log._days[d.isoformat()] = {"date": d.isoformat(), "out": out, "out_min": -1.0, "wind": 3.0,
                                    "rooms": {room.id: {"ran": 16.0 - out}}}
    forecaster = hass.data[DOMAIN]["forecast"]
    # Measured from the recorder in the house; given here.
    forecaster._rates = {room.id: {"rate": 1.0, "rate_out": 0.0}}
    forecaster._rates_at = dt_util.utcnow().timestamp()
    return room, forecaster


def attrs(hass):
    return hass.states.get("climate.bedroom").attributes


async def tick(hass, freezer, delta):
    freezer.tick(delta)
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


# ---- the commands -----------------------------------------------------------------------------------


async def test_off_by_default_but_collecting_is_still_shown(hass, freezer):
    await house(hass, freezer, days=12)
    fake_weather(hass, [0.0] * 48)
    conn = await ask(hass, type="room_thermostat/forecast")
    r = conn.result
    assert (r["enabled"], r["state"]) == (False, "off")
    assert r["progress"] == {"days": 12, "need": 30, "low": -5.0, "high": 12.0, "spread": 17.0, "spread_need": 10.0}
    assert r["learned"] is None
    # The chart still has the outside forecast; nothing is predicted from it.
    assert len(r["hours"]) == 48 and r["hours"][0]["heat_h"] is None
    assert (r["tomorrow"], r["yesterday"]) == (None, None)
    assert r["parts"]["early_start"] == {"mode": "suggest", "state": "collecting", "note": None, "suggestions": []}
    assert r["parts"]["boiler_flow"]["state"] == "collecting"
    house_ = hass.data[DOMAIN]["store"].house
    assert (house_.forecast_enabled, house_.forecast_early_start, house_.forecast_boiler_flow) == (False, "suggest", "suggest")


@pytest.mark.parametrize(("field", "value"), [("enabled", "yes"), ("early_start", "always"), ("boiler_flow", 1)])
async def test_settings_are_refused_by_field(hass, freezer, field, value):
    await house(hass, freezer)
    conn = await ask(hass, type="room_thermostat/forecast/settings", **{field: value})
    assert conn.error["code"] == f"invalid:{field}"
    assert hass.data[DOMAIN]["store"].house.forecast_enabled is False


async def test_switched_on_it_fetches_and_predicts(hass, freezer):
    room, forecaster = await house(hass, freezer)
    asked = fake_weather(hass, [4.0] * 48)
    yesterday = (dt_util.now().date() - timedelta(days=1)).isoformat()
    forecaster._predictions[yesterday] = 4.5
    conn = await ask(hass, type="room_thermostat/forecast/settings", enabled=True, early_start="act")
    await hass.async_block_till_done()
    r = conn.result
    assert asked and asked[0] == {"entity_id": "weather.home", "type": "hourly"}
    assert (r["enabled"], r["state"]) == (True, "ready")
    assert r["learned"] == {"days": 40, "low": -5.0, "high": 12.0}
    # 4 °C outside: 12 h a day, half of every hour.
    assert r["hours"][0]["heat_h"] == pytest.approx(0.5)
    assert r["tomorrow"]["hours_per_room"] == pytest.approx(12.0)
    assert r["tomorrow"]["coldest"]["temp"] == 4.0
    assert r["yesterday"] == {"predicted": 4.5, "actual": 4.0}
    assert (r["parts"]["tomorrow"]["state"], r["parts"]["early_start"]["state"],
            r["parts"]["boiler_flow"]["state"]) == ("suggests", "acts", "suggests")
    store = hass.data[DOMAIN]["store"]
    assert (store.house.forecast_enabled, store.house.forecast_early_start) == (True, "act")
    # Tomorrow's prediction is kept, to be set against what runs.
    tomorrow = (dt_util.now().date() + timedelta(days=1)).isoformat()
    assert forecaster._predictions[tomorrow] == pytest.approx(12.0)


async def test_no_forecast_keeps_the_state_and_says_so(hass, freezer):
    await house(hass, freezer)
    await ask(hass, type="room_thermostat/forecast/settings", enabled=True)
    conn = await ask(hass, type="room_thermostat/forecast")
    r = conn.result
    assert (r["state"], r["hours"], r["tomorrow"]) == ("ready", [], None)
    assert r["parts"]["early_start"]["note"] == "no_forecast"
    assert r["parts"]["boiler_flow"]["note"] == "no_forecast"


async def test_the_last_good_forecast_is_kept(hass, freezer):
    _room, forecaster = await house(hass, freezer)
    fake_weather(hass, [4.0] * 48)
    await ask(hass, type="room_thermostat/forecast/settings", enabled=True)
    hass.services.async_remove("weather", "get_forecasts")
    await tick(hass, freezer, timedelta(hours=1, minutes=1))
    conn = await ask(hass, type="room_thermostat/forecast")
    assert len(conn.result["hours"]) == 47


# ---- start warming earlier ------------------------------------------------------------------------------


async def test_suggest_only_changes_nothing(hass, freezer):
    _room, forecaster = await house(hass, freezer)
    fake_weather(hass, [0.0] * 48)
    conn = await ask(hass, type="room_thermostat/forecast/settings", enabled=True)
    [s] = conn.result["parts"]["early_start"]["suggestions"]
    # 2 °C at 1 °C/h: two hours before 06:30.
    assert (s["room"], s["lead_min"], s["temp"], s["outside"]) == ("Bedroom", 120, 21.0, 0.0)
    assert s["start_at"] == s["change_at"] - 2 * H
    await tick(hass, freezer, timedelta(hours=2))  # 05:00
    assert attrs(hass)["temperature"] == 19.0
    assert attrs(hass)["early_start"] is None


async def test_act_starts_the_change_early_and_it_holds_through_the_change(hass, freezer):
    _room, forecaster = await house(hass, freezer)
    fake_weather(hass, [0.0] * 48)
    await ask(hass, type="room_thermostat/forecast/settings", enabled=True, early_start="act")
    assert attrs(hass)["temperature"] == 19.0  # 03:00: not yet
    await tick(hass, freezer, timedelta(hours=1, minutes=31))  # 04:31
    assert attrs(hass)["temperature"] == 21.0
    assert attrs(hass)["early_start"] == {"change_at": "2026-11-30T06:30:00+02:00", "temp": 21.0}
    # A refresh that would start later now does not take the room back.
    forecaster._rates = {k: {**v, "rate": 4.0} for k, v in forecaster._rates.items()}
    await forecaster.async_refresh()
    await tick(hass, freezer, timedelta(minutes=30))
    assert attrs(hass)["temperature"] == 21.0
    await tick(hass, freezer, timedelta(hours=2))  # 07:01: the change itself, nothing moves
    assert (attrs(hass)["temperature"], attrs(hass)["early_start"]) == (21.0, None)


async def test_a_hold_and_the_house_mode_still_win(hass, freezer):
    _room, _forecaster = await house(hass, freezer)
    fake_weather(hass, [0.0] * 48)
    await ask(hass, type="room_thermostat/forecast/settings", enabled=True, early_start="act")
    await hass.services.async_call(DOMAIN, "hold", {"entity_id": "climate.bedroom", "temperature": 18.0}, blocking=True)
    await tick(hass, freezer, timedelta(hours=1, minutes=31))  # 04:31
    assert attrs(hass)["temperature"] == 18.0
    await hass.services.async_call(DOMAIN, "end_hold", {"entity_id": "climate.bedroom"}, blocking=True)
    assert attrs(hass)["temperature"] == 21.0
    await hass.data[DOMAIN]["store"].async_update_house({"mode": "away", "away_until": "2026-12-01T00:00:00+02:00",
                                                         "away_temperature": 16.0})
    await hass.async_block_till_done()
    assert attrs(hass)["effective_target"] == 16.0


async def test_switching_back_to_suggest_returns_to_the_schedule(hass, freezer):
    await house(hass, freezer)
    fake_weather(hass, [0.0] * 48)
    await ask(hass, type="room_thermostat/forecast/settings", enabled=True, early_start="act")
    await tick(hass, freezer, timedelta(hours=1, minutes=31))
    assert attrs(hass)["temperature"] == 21.0
    await ask(hass, type="room_thermostat/forecast/settings", early_start="suggest")
    await tick(hass, freezer, timedelta(seconds=31))
    assert attrs(hass)["temperature"] == 19.0


# ---- boiler flow before a cold night -------------------------------------------------------------------


def fake_boiler(hass, schema=None):
    calls = []

    async def record(call):
        calls.append((call.service, dict(call.data)))

    hass.services.async_register("ebus_boiler", "request_heat", record, schema=schema)
    hass.services.async_register("ebus_boiler", "cancel_heat", record)
    return calls


COLD = [0.0, -1.5, -4.0, -6.0, -7.0, -6.0, -3.0, 0.0] + [2.0] * 40
SOURCE = "room_thermostat.forecast"


def ours(calls):
    """The forecast's own calls, not the rooms'."""
    return [(service, data) for service, data in calls if data.get("source") == SOURCE]


async def calling(hass, freezer, on):
    """The bedroom asks the boiler for radiator heat (19 °C against 21) or does not (22 °C),
    once its minimum run or rest and the valve's travel have passed."""
    hass.states.async_set("sensor.bedroom_temperature", "19.0" if on else "22.0")
    await hass.async_block_till_done()
    await tick(hass, freezer, timedelta(minutes=6))
    await tick(hass, freezer, timedelta(minutes=4))
    assert hass.states.get("climate.bedroom").attributes["heat_demand"] is on


async def cold_night(hass, freezer, mode="act", link=True, schema=None, room_calls=True):
    _room, forecaster = await house(hass, freezer, local="2026-11-30 20:00")
    forecaster._from_flow = 40.0
    await calling(hass, freezer, False)
    calls = fake_boiler(hass, schema)
    if link:
        await hass.services.async_call(DOMAIN, "link", {"domain": "ebus_boiler", "entry_id": "boiler",
                                                        "version": "0.1.17"}, blocking=True, return_response=True)
    if room_calls:
        await calling(hass, freezer, True)
    fake_weather(hass, COLD, wind=[8.0] * 48)
    conn = await ask(hass, type="room_thermostat/forecast/settings", enabled=True, boiler_flow=mode)
    await hass.async_block_till_done()
    return conn.result, calls


async def test_the_suggestion_is_worked_out_from_recent_nights(hass, freezer):
    r, calls = await cold_night(hass, freezer, mode="suggest")
    s = r["parts"]["boiler_flow"]["suggestion"]
    # Recent nights went down to -1; -7 is 6 colder: +3, and +1 for wind.
    assert (s["from_flow"], s["to_flow"], s["coldest"], s["wind"]) == (40.0, 44.0, -7.0, 8.0)
    now = dt_util.utcnow().replace(minute=0, second=0, microsecond=0).timestamp()
    assert (s["start"], s["end"]) == (now - 2 * H, now + 7 * H)
    assert r["parts"]["boiler_flow"]["state"] == "suggests"
    assert ours(calls) == []


async def test_acting_asks_the_boiler_for_at_least_the_flow_until_the_cold_ends(hass, freezer):
    r, calls = await cold_night(hass, freezer)
    assert r["parts"]["boiler_flow"]["state"] == "acts"
    service, data = ours(calls)[-1]
    assert service == "request_heat"
    assert data["kind"] == "radiator"
    assert (data["label"], data["flow"]) == ("Forecast: cold night", 44.0)
    assert data["reason"] == "-7 °C at 00:00, wind 8 m/s"
    calls.clear()
    await tick(hass, freezer, timedelta(seconds=61))
    assert [c[0] for c in ours(calls)] == ["request_heat"]
    calls.clear()
    await tick(hass, freezer, timedelta(hours=7))
    assert ("cancel_heat", {"source": SOURCE}) in ours(calls)
    calls.clear()
    await tick(hass, freezer, timedelta(seconds=61))
    assert ours(calls) == []


async def test_the_forecast_never_asks_for_heat_on_its_own(hass, freezer):
    """Inside the cold window, but no room is asking for radiator heat: nothing is asked."""
    r, calls = await cold_night(hass, freezer, room_calls=False)
    assert r["parts"]["boiler_flow"]["state"] == "acts"
    await tick(hass, freezer, timedelta(seconds=61))
    assert calls == []
    # A room starts asking: the forecast's request goes with it, with its flow.
    await calling(hass, freezer, True)
    service, data = ours(calls)[-1]
    assert (service, data["flow"]) == ("request_heat", 44.0)
    # The room stops: the forecast's request is cancelled, once.
    calls.clear()
    await calling(hass, freezer, False)
    await tick(hass, freezer, timedelta(seconds=61))
    assert ours(calls) == [("cancel_heat", {"source": SOURCE})]
    # And it comes back when a room asks again.
    calls.clear()
    await calling(hass, freezer, True)
    assert "request_heat" in [c[0] for c in ours(calls)]


async def test_nothing_is_asked_without_a_linked_boiler(hass, freezer):
    r, calls = await cold_night(hass, freezer, link=False)
    assert r["parts"]["boiler_flow"]["note"] == "not_linked"
    assert calls == []


async def test_switched_to_suggest_the_request_is_cancelled(hass, freezer):
    _r, calls = await cold_night(hass, freezer)
    calls.clear()
    await ask(hass, type="room_thermostat/forecast/settings", boiler_flow="suggest")
    await hass.async_block_till_done()
    assert ours(calls) == [("cancel_heat", {"source": SOURCE})]


# The room's own minimum-run timer is still waiting when the test ends.
@pytest.mark.parametrize("expected_lingering_timers", [True])
async def test_an_older_boiler_that_refuses_flow_is_asked_without_it_and_it_is_logged_once(hass, freezer, caplog):
    old = vol.Schema({vol.Required("source"): str, vol.Required("kind"): str, vol.Optional("label"): str,
                      vol.Optional("reason"): str})
    caplog.set_level(logging.WARNING)
    _r, calls = await cold_night(hass, freezer, schema=old)
    service, data = ours(calls)[-1]
    assert service == "request_heat" and "flow" not in data
    await tick(hass, freezer, timedelta(seconds=61))
    assert [c[0] for c in ours(calls)].count("request_heat") >= 2
    assert caplog.text.count("does not take a minimum flow") == 1


# ---- an early start survives a restart ------------------------------------------------------------------


async def test_an_early_start_that_has_begun_survives_a_restart(hass, freezer):
    _room, forecaster = await house(hass, freezer)
    fake_weather(hass, [0.0] * 48)
    await ask(hass, type="room_thermostat/forecast/settings", enabled=True, early_start="act")
    await tick(hass, freezer, timedelta(hours=1, minutes=31))  # 04:31: begun
    assert attrs(hass)["temperature"] == 21.0
    await tick(hass, freezer, timedelta(seconds=5))  # the store writes it
    [entry] = hass.config_entries.async_entries(DOMAIN)
    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    # Straight after the restart, before the forecast has been fetched again: still started early.
    assert hass.data[DOMAIN]["forecast"]._plans == {}
    assert attrs(hass)["temperature"] == 21.0
    assert attrs(hass)["early_start"] == {"change_at": "2026-11-30T06:30:00+02:00", "temp": 21.0}
    # Past its change it is forgotten.
    await tick(hass, freezer, timedelta(hours=2))
    assert hass.data[DOMAIN]["forecast"]._begun == {}


@pytest.mark.recorder
async def test_heating_rates_come_from_the_recorded_week(hass, freezer):
    from pytest_homeassistant_custom_component.components.recorder.common import async_wait_recording_done

    room, forecaster = await house(hass, freezer, local="2026-11-30 12:00")
    forecaster._rates, forecaster._rates_at = {}, None
    assert attrs(hass)["hvac_action"] == "heating"  # 19 °C against 21
    await async_wait_recording_done(hass)
    for temp in ("20.0", "21.0"):
        await tick(hass, freezer, timedelta(hours=1))
        hass.states.async_set("sensor.bedroom_temperature", temp)
        await hass.async_block_till_done()
        await async_wait_recording_done(hass)
    hass.states.async_set("sensor.bedroom_temperature", "21.5")
    await hass.async_block_till_done()
    await async_wait_recording_done(hass)
    await tick(hass, freezer, timedelta(minutes=10))
    await async_wait_recording_done(hass)
    await forecaster._update_rates(dt_util.utcnow().timestamp())
    # 19 → 21.5 over two hours of heating, and the week's outside from the day log.
    assert forecaster._rates[room.id]["rate"] == pytest.approx(1.25, abs=0.01)
    assert forecaster._rates[room.id]["rate_out"] is not None


# ---- review fixes ------------------------------------------------------------------------------------------


async def test_a_failed_cancel_is_tried_again_on_the_next_tick(hass, freezer):
    _r, calls = await cold_night(hass, freezer)
    failing = {"on": True}

    async def cancel(call):
        calls.append((call.service, dict(call.data)))
        if failing["on"]:
            from homeassistant.exceptions import HomeAssistantError
            raise HomeAssistantError("boiler busy")

    hass.services.async_register("ebus_boiler", "cancel_heat", cancel)
    calls.clear()
    await calling(hass, freezer, False)
    assert ours(calls)[-1][0] == "cancel_heat"
    assert hass.data[DOMAIN]["forecast"]._asking is True
    failing["on"] = False
    calls.clear()
    await tick(hass, freezer, timedelta(seconds=61))
    assert ours(calls) == [("cancel_heat", {"source": SOURCE})]
    assert hass.data[DOMAIN]["forecast"]._asking is False


async def test_unloading_cancels_the_request_and_stops_for_good(hass, freezer):
    _r, calls = await cold_night(hass, freezer)
    forecaster = hass.data[DOMAIN]["forecast"]
    calls.clear()
    [entry] = hass.config_entries.async_entries(DOMAIN)
    await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert ours(calls) == [("cancel_heat", {"source": SOURCE})]
    assert "forecast" not in hass.data[DOMAIN]
    # Stopped: nothing it is still holding may ask again or save.
    calls.clear()
    await forecaster.async_refresh()
    await forecaster.async_tick_boiler()
    assert ours(calls) == []


async def test_a_request_still_asking_at_a_restart_is_cancelled_once_on_start(hass, freezer, hass_storage):
    _r, calls = await cold_night(hass, freezer)
    await tick(hass, freezer, timedelta(seconds=5))
    assert hass_storage["room_thermostat.forecast"]["data"]["asking"] is True
    # A crash: the stored record still says it was asking.
    forecaster = hass.data[DOMAIN]["forecast"]
    for unsub in forecaster._unsubs:
        unsub()
    forecaster._unsubs.clear()
    forecaster._stopped = True
    from custom_components.room_thermostat.forecaster import Forecaster

    calls.clear()
    fresh = Forecaster(hass, hass.data[DOMAIN]["store"])
    await fresh.async_start()
    await hass.async_block_till_done()
    assert ("cancel_heat", {"source": SOURCE}) in ours(calls)
    fresh._stopped = True
    await fresh.async_stop()


async def test_the_refresh_task_is_cancelled_on_unload(hass, freezer):
    import asyncio

    await house(hass, freezer)
    started = asyncio.Event()

    async def slow(call):
        started.set()
        await asyncio.Event().wait()

    hass.services.async_register("weather", "get_forecasts", slow, supports_response=SupportsResponse.ONLY)
    forecaster = hass.data[DOMAIN]["forecast"]
    await hass.data[DOMAIN]["store"].async_update_house({"forecast_enabled": True})
    await started.wait()
    [task] = list(forecaster._tasks)
    [entry] = hass.config_entries.async_entries(DOMAIN)
    await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert task.cancelled() or task.done()


async def test_turning_the_schedule_off_during_an_early_start_goes_back(hass, freezer):
    room, _forecaster = await house(hass, freezer)
    fake_weather(hass, [0.0] * 48)
    await ask(hass, type="room_thermostat/forecast/settings", enabled=True, early_start="act")
    await tick(hass, freezer, timedelta(hours=1, minutes=31))
    assert attrs(hass)["temperature"] == 21.0
    await hass.data[DOMAIN]["store"].async_update_room(room.id, {"schedule": {**SCHEDULE, "on": False}})
    await hass.async_block_till_done()
    assert (attrs(hass)["temperature"], attrs(hass)["early_start"]) == (19.0, None)


async def test_a_flow_the_boiler_refuses_for_its_value_keeps_flow_and_tries_again(hass, freezer, caplog):
    strict = vol.Schema({vol.Required("source"): str, vol.Required("kind"): str, vol.Optional("label"): str,
                         vol.Optional("reason"): str, vol.Optional("flow"): vol.All(float, vol.Range(max=42))})
    caplog.set_level(logging.WARNING)
    _r, calls = await cold_night(hass, freezer, schema=strict)
    forecaster = hass.data[DOMAIN]["forecast"]
    # 44 is refused for its value, not for being unknown: no request without flow, flow kept.
    assert [d for s, d in ours(calls) if s == "request_heat"] == []
    assert forecaster._takes_flow is True
    assert "does not take a minimum flow" not in caplog.text


async def test_the_flow_sent_is_kept_within_the_boilers_range(hass, freezer):
    _r, calls = await cold_night(hass, freezer)
    forecaster = hass.data[DOMAIN]["forecast"]
    forecaster._from_flow = 10.0
    calls.clear()
    await forecaster.async_refresh()
    assert [d["flow"] for s, d in ours(calls) if s == "request_heat"] == [20.0]


async def test_a_rates_read_that_found_nothing_is_tried_again_within_the_hour(hass, freezer, monkeypatch):
    from custom_components.room_thermostat import history

    _room, forecaster = await house(hass, freezer)
    forecaster._rates, forecaster._rates_at = {}, None
    reads = []

    async def nothing(_hass, ids, start, end):
        reads.append(end)
        return {}

    monkeypatch.setattr(history, "async_states", nothing)
    now = dt_util.utcnow().timestamp()
    await forecaster._update_rates(now)
    assert forecaster._rates_at is None
    await forecaster._update_rates(now + 600)  # not on every page load
    assert len(reads) == 1
    await forecaster._update_rates(now + 3601)
    assert len(reads) == 2


async def test_a_forecast_that_does_not_answer_is_given_up_on(hass, monkeypatch):
    """Real time here (no frozen clock), so the timeout can run out."""
    import asyncio

    from custom_components.room_thermostat import forecaster as module

    entry = MockConfigEntry(domain=DOMAIN, title="Room Thermostat", data={CONF_ENTRY_TYPE: ENTRY_HUB})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await hass.data[DOMAIN]["store"].async_update_house({"outdoor_sensor": "weather.home"})
    hass.states.async_set("weather.home", "cloudy", {"temperature": 4.0})

    async def hang(call):
        await asyncio.Event().wait()

    hass.services.async_register("weather", "get_forecasts", hang, supports_response=SupportsResponse.ONLY)
    monkeypatch.setattr(module, "FETCH_TIMEOUT_S", 0.05)
    forecaster = hass.data[DOMAIN]["forecast"]
    now = dt_util.utcnow().timestamp()
    good = [{"t": now + n * H, "outside": 4.0, "wind": 1.0} for n in range(48)]
    forecaster._hours, forecaster._fetched_at = list(good), None
    conn = await asyncio.wait_for(ask(hass, type="room_thermostat/forecast"), 5)
    assert len(conn.result["hours"]) == 48  # the last good one
    await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
