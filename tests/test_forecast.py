"""The forecast's arithmetic: when it is ready, what it learned, and what it suggests (pure)."""

import pytest

from custom_components.room_thermostat import forecast as fc

H = 3600.0


def day(date, out, ran, wind=3.0, room="bed"):
    return {"date": date, "out": out, "wind": wind, "rooms": {room: {"ran": ran}}}


def learned_days(count=40, low=-5.0, high=12.0, room="bed"):
    """Heating days spread evenly from low to high, heating 1 h a day more for each 1 °C colder."""
    out = []
    for i in range(count):
        t = low + (high - low) * i / (count - 1)
        out.append(day(f"2026-10-{i + 1:02d}" if i < 31 else f"2026-11-{i - 30:02d}", t, 16.0 - t, room=room))
    return out


# ---- readiness --------------------------------------------------------------------------------------


def test_collecting_until_thirty_heating_days():
    days = learned_days(29)
    p = fc.progress(days)
    assert (p["days"], p["need"], p["spread_need"], p["ready"]) == (29, 30, 10.0, False)
    assert fc.progress(learned_days(30))["ready"] is True


def test_collecting_until_the_outside_spread_is_ten_degrees():
    days = learned_days(40, low=0.0, high=9.5)
    p = fc.progress(days)
    assert (p["low"], p["high"], p["spread"], p["ready"]) == (0.0, 9.5, 9.5, False)
    assert fc.progress(learned_days(40, low=0.0, high=10.0))["ready"] is True


def test_only_heating_days_with_outside_recorded_count():
    days = learned_days(30)
    days[0] = {**days[0], "out": None}
    days[1] = day("2026-12-01", 15.0, 0.1)  # mild, heating 6 minutes: not a heating day
    days.append({"date": "2026-12-02", "out": 3.0, "rooms": {}})
    assert fc.progress(days)["days"] == 28


def test_a_heating_day_is_the_house_average():
    # Two rooms: one ran 0.4 h, one 0 h → 0.2 h average, not a heating day.
    row = {"date": "2026-11-01", "out": 5.0, "rooms": {"a": {"ran": 0.4}, "b": {"ran": 0.0}}}
    assert fc.progress([row])["days"] == 0


def test_no_days_is_collecting_with_nothing_known():
    p = fc.progress([])
    assert (p["days"], p["low"], p["high"], p["spread"], p["ready"]) == (0, None, None, None, False)


# ---- the model ----------------------------------------------------------------------------------------


def test_the_model_is_a_straight_line_per_room():
    [model] = fc.fit(learned_days(), ["bed"])
    assert model["room_id"] == "bed"
    assert model["a"] == pytest.approx(16.0)
    assert model["b"] == pytest.approx(-1.0)
    assert model["windy"] == 0  # no windy days: no factor


def test_a_room_without_enough_heating_days_is_not_modelled():
    assert fc.fit(learned_days(9), ["bed"]) == []
    assert fc.fit(learned_days(), ["other"]) == []


def test_windy_days_raise_the_hours():
    days = learned_days()
    # Every fourth day windy, heating 20 % more than the line.
    days = [{**d, "wind": 8.0, "rooms": {"bed": {"ran": d["rooms"]["bed"]["ran"] * 1.2}}} if i % 4 == 0 else d
            for i, d in enumerate(days)]
    [model] = fc.fit(days, ["bed"])
    assert model["windy"] > 10


def test_an_hour_is_a_twenty_fourth_of_the_days_hours_at_that_outside():
    model = {"room_id": "bed", "a": 16.0, "b": -1.0, "windy": 20}
    assert fc.hour_heat(model, 4.0, 2.0) == pytest.approx(0.5)
    assert fc.hour_heat(model, 4.0, 8.0) == pytest.approx(0.6)  # windy: +20 %
    assert fc.hour_heat(model, 20.0, 2.0) == 0.0  # warmer than where heating starts
    assert fc.hour_heat(model, -30.0, 2.0) == 1.0  # never more than the whole hour


def test_tomorrow_is_the_sum_over_its_hours_averaged_over_rooms():
    models = [{"room_id": "a", "a": 16.0, "b": -1.0, "windy": 0},
              {"room_id": "b", "a": 8.0, "b": -1.0, "windy": 0}]
    hours = [{"t": n * H, "outside": 4.0, "wind": 1.0} for n in range(48)]
    heat = fc.predict(models, hours)
    assert heat[0] == pytest.approx((0.5 + 4 / 24) / 2)
    # 12 h for one room and 4 h for the other: 8 h per room.
    assert fc.day_total(hours, heat, 24 * H, 48 * H) == pytest.approx(8.0)


def test_a_day_the_forecast_covers_only_partly_is_scaled_and_a_day_it_barely_covers_is_unknown():
    hours = [{"t": n * H, "outside": 4.0, "wind": 1.0} for n in range(36)]
    heat = [0.5] * 36
    assert fc.day_total(hours, heat, 24 * H, 48 * H) == pytest.approx(12.0)  # 12 of 24 hours, scaled
    assert fc.day_total(hours[:35], heat[:35], 24 * H, 48 * H) is None


def test_no_models_predict_nothing():
    hours = [{"t": 0.0, "outside": 4.0, "wind": 1.0}]
    assert fc.predict([], hours) == [None]


def test_the_coldest_hour():
    hours = [{"t": n * H, "outside": v, "wind": 1.0} for n, v in enumerate([3.0, -2.0, -6.9, -1.0])]
    assert fc.coldest(hours) == {"t": 2 * H, "temp": -6.9}
    assert fc.coldest([]) is None


# ---- start warming earlier ------------------------------------------------------------------------------


def test_lead_is_the_rise_over_the_heating_rate():
    # 1.5 °C at 1 °C/h: 90 minutes.
    assert fc.lead_minutes(1.5, 1.0, 2.0, 2.0) == 90


def test_lead_is_longer_when_it_is_colder_than_the_rate_was_learned_at():
    # 10 °C colder: the room warms 30 % slower.
    assert fc.adjusted_rate(1.0, 5.0, -5.0) == pytest.approx(0.7)
    assert fc.lead_minutes(1.4, 1.0, 5.0, -5.0) == 120
    # Never slower than half, never faster than one and a half.
    assert fc.adjusted_rate(1.0, 10.0, -30.0) == pytest.approx(0.5)
    assert fc.adjusted_rate(1.0, -10.0, 30.0) == pytest.approx(1.5)
    # Unknown outside at learning: as measured.
    assert fc.adjusted_rate(1.0, None, -5.0) == pytest.approx(1.0)


def test_lead_is_rounded_up_to_five_minutes_and_capped_at_three_hours():
    assert fc.lead_minutes(1.0, 1.1, 0.0, 0.0) == 55  # 54.5 min
    assert fc.lead_minutes(3.0, 0.3, 0.0, 0.0) == 180  # 10 h asked, 3 h given


def test_no_lead_without_a_rate_or_a_rise_and_none_too_short_to_matter():
    assert fc.lead_minutes(1.0, None, 0.0, 0.0) is None
    assert fc.lead_minutes(1.0, 0.0, 0.0, 0.0) is None
    assert fc.lead_minutes(0.0, 1.0, 0.0, 0.0) is None
    assert fc.lead_minutes(0.1, 1.0, 0.0, 0.0) is None  # 6 minutes: not worth moving a change


def test_an_early_start_for_a_raising_change():
    hours = [{"t": n * H, "outside": -6.0 if n >= 6 else 0.0, "wind": 1.0} for n in range(48)]
    room = {"room_id": "bath", "room": "Bathroom", "now_temp": 18.0, "measured": 18.0, "next_temp": 21.0,
            "change_at": 6.5 * H, "rate": 2.0, "rate_out": 0.0}
    [s] = fc.early_starts([room], hours, now=0.0)
    # 3 °C at 2 °C/h slowed by 18 % (6 °C colder): 1.83 h → 110 min.
    assert s == {"room_id": "bath", "room": "Bathroom", "change_at": 6.5 * H, "start_at": 6.5 * H - 110 * 60,
                 "rate": 1.64, "outside": -6.0, "lead_min": 110, "temp": 21.0}


def test_no_early_start_for_a_falling_change_or_one_beyond_the_forecast():
    hours = [{"t": n * H, "outside": 0.0, "wind": 1.0} for n in range(24)]
    down = {"room_id": "a", "room": "A", "now_temp": 21.0, "measured": 18.0, "next_temp": 19.0, "change_at": 5 * H,
            "rate": 1.0,
            "rate_out": 0.0}
    far = {**down, "room_id": "b", "now_temp": 18.0, "next_temp": 21.0, "change_at": 30 * H}
    assert fc.early_starts([down, far], hours, now=0.0) == []
    assert fc.early_starts([{**far, "change_at": 5 * H}], [], now=0.0) == []


# ---- boiler flow before a cold night --------------------------------------------------------------------


def night(temps, wind=3.0):
    return [{"t": n * H, "outside": v, "wind": wind} for n, v in enumerate(temps)]


def test_one_degree_more_flow_for_each_two_degrees_colder_than_recent_nights():
    # Recent nights went down to -1; tonight -7 at 04:00 (hour 10).
    temps = [2, 1, 0, 0, -1, -2, -3, -4, -5, -6, -7, -6, -3, 0, 1, 2] + [3] * 32
    s = fc.flow_suggestion(night(temps), now=0.0, recent_low=-1.0, from_flow=40)
    assert (s["from_flow"], s["to_flow"], s["raise"]) == (40, 43, 3)
    assert (s["coldest"], s["coldest_at"], s["wind"]) == (-7, 10 * H, 3)
    # The spell: colder than recent nights from hour 5 until hour 13; asked for from 3 h before it.
    assert (s["start"], s["end"]) == (2 * H, 13 * H)


def test_wind_adds_one_degree():
    temps = [0, -3, -5, -3, 0] + [3] * 43
    s = fc.flow_suggestion(night(temps, wind=7.0), now=0.0, recent_low=-1.0, from_flow=40)
    assert s["raise"] == 3  # 4 colder → 2, +1 for wind


def test_at_most_six_degrees_and_never_past_the_boilers_limit():
    temps = [0, -20, 0] + [3] * 45
    s = fc.flow_suggestion(night(temps, wind=9.0), now=0.0, recent_low=-1.0, from_flow=40)
    assert (s["raise"], s["to_flow"]) == (6, 46)
    s = fc.flow_suggestion(night(temps), now=0.0, recent_low=-1.0, from_flow=72)
    assert s["to_flow"] == 75


def test_nothing_when_no_colder_than_recent_nights_or_too_far_ahead():
    assert fc.flow_suggestion(night([0, -1, 0] + [3] * 45), now=0.0, recent_low=-1.0, from_flow=40) is None
    # Under 2 °C colder and calm: no whole degree to add.
    assert fc.flow_suggestion(night([0, -2.5, 0] + [3] * 45), now=0.0, recent_low=-1.0, from_flow=40) is None
    # The cold comes 14 hours ahead: past the 12 h this looks.
    late = [3] * 14 + [-9] + [3] * 33
    assert fc.flow_suggestion(night(late), now=0.0, recent_low=-1.0, from_flow=40) is None
    assert fc.flow_suggestion(night([0, -9, 0]), now=0.0, recent_low=None, from_flow=40) is None
    assert fc.flow_suggestion(night([0, -9, 0]), now=0.0, recent_low=-1.0, from_flow=None) is None
    assert fc.flow_suggestion([], now=0.0, recent_low=-1.0, from_flow=40) is None


def test_recent_low_is_the_coldest_of_the_last_seven_nights():
    rows = [{"date": f"2026-11-{d:02d}", "out_min": float(-d)} for d in range(1, 21)]
    assert fc.recent_low(rows) == -20.0  # the last seven: 14..20
    assert fc.recent_low(rows[:13] + [{"date": "2026-11-14", "out_min": None}]) == -13.0
    assert fc.recent_low([]) is None


def test_a_forecast_is_read_in_celsius_and_metres_a_second_from_this_hour():
    from custom_components.room_thermostat.forecaster import parse_forecast

    rows = [{"datetime": "2026-11-30T10:00:00+00:00", "temperature": 50.0, "wind_speed": 10.0},
            {"datetime": "2026-11-30T12:00:00+00:00", "temperature": 41.0, "wind_speed": 20.0},
            {"datetime": "2026-11-30T11:00:00+00:00", "temperature": 32.0},
            {"datetime": "nonsense", "temperature": 1.0},
            {"datetime": "2026-11-30T13:00:00+00:00", "temperature": None}]
    now = 1796036400.0 + 1800  # 2026-11-30 11:30 UTC
    hours = parse_forecast(rows, "°F", "mph", now)
    assert hours == [{"t": 1796036400.0, "outside": 0.0, "wind": None},
                     {"t": 1796040000.0, "outside": 5.0, "wind": 8.9}]


def test_the_rise_is_from_what_the_room_measures_so_a_short_setback_is_kept():
    hours = [{"t": n * H, "outside": 0.0, "wind": 1.0} for n in range(24)]
    # A one-hour setback to 18: the room is still at 20.5, so 21 needs only half a degree.
    room = {"room_id": "a", "room": "A", "now_temp": 18.0, "measured": 20.5, "next_temp": 21.0,
            "change_at": 5 * H, "rate": 1.0, "rate_out": 0.0}
    [s] = fc.early_starts([room], hours, now=0.0)
    assert s["lead_min"] == 30
    # Already within 0.3 °C of the next target: no early start.
    assert fc.early_starts([{**room, "measured": 20.8}], hours, now=0.0) == []
    # Nothing measured: nothing to work out from.
    assert fc.early_starts([{**room, "measured": None}], hours, now=0.0) == []
