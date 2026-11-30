"""The numbers on the history and weather screens, from recorded states."""

import pytest

from custom_components.room_thermostat.figures import (
    RoomSample,
    WeatherSample,
    cooling_rate,
    heating_rate,
    intervals,
    overshoot,
    room_effects,
    room_figures,
    room_sample,
    weather_effects,
    weather_figures,
    weather_sample,
)

H, M = 3600.0, 60.0


def S(t, temp, target=21.0, action="idle", allowed=True):
    return RoomSample(t, temp, target, action, allowed)


# ---- reading a state ----------------------------------------------------------------------------


def test_a_climate_state_gives_the_target_it_was_held_to():
    """Away holds a room at the away temperature: that is the target below-target is judged by."""
    s = room_sample(0, "heat", {"current_temperature": 18.0, "temperature": 21.0,
                                "effective_target": 17.0, "hvac_action": "idle", "heating_season": True})
    assert (s.temp, s.target, s.action, s.allowed) == (18.0, 17.0, "idle", True)


def test_heating_is_not_allowed_out_of_season_or_with_the_room_off_or_the_house_off():
    assert not room_sample(0, "heat", {"current_temperature": 18, "temperature": 21, "heating_season": False}).allowed
    assert not room_sample(0, "off", {"current_temperature": 18, "temperature": 21}).allowed
    assert not room_sample(0, "heat", {"current_temperature": 18, "temperature": 21, "effective_target": None}).allowed


def test_a_room_recorded_before_effective_target_existed_uses_its_set_target():
    assert room_sample(0, "heat", {"current_temperature": 18, "temperature": 21}).target == 21


def test_a_weather_entity_is_read_from_its_attributes_in_metres_per_second():
    s = weather_sample(0, "weather.home", "cloudy", {
        "temperature": 41.0, "temperature_unit": "°F", "wind_speed": 36.0, "wind_speed_unit": "km/h",
        "wind_gust_speed": 54.0, "cloud_coverage": 80})
    assert (round(s.temp, 1), s.wind, s.gust, s.cloud) == (5.0, 10.0, 15.0, 80.0)


def test_an_outdoor_sensor_is_read_from_its_state():
    s = weather_sample(0, "sensor.outside", "3.5", {"unit_of_measurement": "°C"})
    assert (s.temp, s.wind, s.cloud) == (3.5, None, None)


# ---- a room over a window -----------------------------------------------------------------------


def test_a_reading_holds_until_the_next_and_one_from_before_the_window_counts_from_its_start():
    spans = intervals([S(-5 * H, 20.0), S(-H, 19.0), S(2 * H, 21.0)], 0, 4 * H)
    assert [(a, b, s.temp) for a, b, s in spans] == [(0, 2 * H, 19.0), (2 * H, 4 * H, 21.0)]


def test_coldest_warmest_swing_and_when():
    figs = room_figures([S(0, 20.0), S(H, 18.5), S(2 * H, 21.5), S(3 * H, 20.0)], 0, 4 * H)
    assert (figs["cold"], figs["cold_at"], figs["warm"], figs["warm_at"], figs["swing"]) == (18.5, H, 21.5, 2 * H, 3.0)


def test_heating_ran_and_cooling_ran_are_hours_of_the_action():
    figs = room_figures([S(0, 20, action="heating"), S(90 * M, 20, action="idle"),
                         S(3 * H, 20, action="cooling"), S(3.5 * H, 20)], 0, 4 * H)
    assert (figs["ran"], figs["cooled"]) == (1.5, 0.5)


def test_below_target_counts_more_than_0_3_under_while_heating_was_allowed_and_how_deep():
    figs = room_figures([
        S(0, 20.8),                       # 0.2 under: not counted
        S(H, 20.0),                       # 1.0 under for 2 h: 2 h, 2 Kh
        S(3 * H, 19.0, allowed=False),    # out of season: not counted
        S(4 * H, 20.5),                   # 0.5 under for 1 h: 1 h, 0.5 Kh
    ], 0, 5 * H)
    assert (figs["below"], figs["below_kh"]) == (3.0, 2.5)


def test_a_room_with_no_readings_has_no_figures_rather_than_zeroes():
    figs = room_figures([S(0, None)], 0, H)
    assert (figs["cold"], figs["warm"], figs["swing"], figs["mean"], figs["covered"]) == (None, None, None, None, 0.0)


def test_the_mean_is_weighted_by_how_long_each_reading_held():
    assert room_figures([S(0, 20.0), S(3 * H, 24.0)], 0, 4 * H)["mean"] == 21.0


# ---- a day of weather ---------------------------------------------------------------------------


def test_a_day_of_weather():
    figs = weather_figures([
        WeatherSample(0, 2.0, 4.0, 6.0, 90), WeatherSample(12 * H, 6.0, 8.0, 14.0, 10),
    ], 0, 24 * H)
    assert figs == {"out": 4.0, "out_min": 2.0, "out_max": 6.0, "wind": 6.0, "gust": 14.0, "cloud": 50}


def test_a_sensor_has_no_wind_or_cloud_and_says_none():
    figs = weather_figures([WeatherSample(0, 5.0)], 0, H)
    assert (figs["wind"], figs["cloud"], figs["gust"]) == (None, None, None)


# ---- how the room heats and cools ---------------------------------------------------------------


def test_the_heating_rate_is_the_median_rise_over_runs_of_half_an_hour_or_more():
    samples = [
        S(0, 20.0, action="heating"), S(H, 20.4, action="idle"),         # +0.4 °C/h
        S(5 * H, 20.0, action="heating"), S(7 * H, 21.0, action="idle"),  # +0.5 °C/h
        S(10 * H, 20.0, action="heating"), S(10 * H + 10 * M, 20.5, action="idle"),  # too short
        S(15 * H, 20.0, action="heating"), S(16 * H, 20.9, action="idle"),  # +0.9 °C/h
    ]
    assert heating_rate(samples, 20 * H) == {"rate": 0.5, "runs": 3}


def test_no_heating_run_is_no_rate():
    assert heating_rate([S(0, 20.0)], H) is None


def test_the_cooling_rate_is_overnight_with_nothing_heating_and_says_how_cold_it_was_outside():
    night = lambda t: (t % (24 * H)) < 6 * H  # noqa: E731
    samples = [S(0, 21.0), S(4 * H, 20.0), S(6 * H, 20.0, action="heating"), S(8 * H, 21.0)]
    out = [WeatherSample(0, 4.0)]
    assert cooling_rate(samples, out, night, 10 * H) == {"rate": -0.17, "spans": 1, "outside": 4.0}


def test_overshoot_is_how_far_the_room_kept_rising_after_heating_stopped():
    samples = [
        S(0, 20.0, action="heating"), S(2 * H, 21.5, action="idle"),
        S(3 * H, 21.9), S(4 * H, 22.1), S(5 * H, 21.8),
    ]
    found = overshoot(samples, 10 * H)
    assert found["rise"] == pytest.approx(0.6)
    assert (found["last"]["from"], found["last"]["peak"], found["last"]["peak_at"]) == (21.5, 22.1, 4 * H)


def test_a_room_still_heating_has_no_overshoot_yet():
    assert overshoot([S(0, 20.0, action="heating")], H) is None


# ---- what the weather does ----------------------------------------------------------------------


def _days(n=20, windy_every=4, sunny_every=5):
    days = []
    for i in range(n):
        out = -2.0 + i * 0.8
        heat = max(0.0, 0.7 * (14.0 - out))
        wind = 9.0 if i % windy_every == 0 else 3.0
        cloud = 10.0 if i % sunny_every == 1 else 80.0
        if wind >= 7:
            heat *= 1.2
        if cloud < 30:
            heat *= 0.9
        days.append({"out": out, "heat": heat, "wind": wind, "cloud": cloud})
    return days


def test_each_degree_colder_and_where_heating_starts():
    effects = weather_effects(_days())
    assert effects["heating_days"] == 20
    assert 0.6 < effects["per_degree"] < 0.85
    assert 12.0 < effects["starts_below"] < 16.0


def test_windy_days_heat_more_and_sunny_days_less_than_others_as_cold():
    effects = weather_effects(_days())
    assert effects["windy"]["pct"] > 10
    assert effects["sunny"]["pct"] < -5
    assert effects["windy"]["days"] == 5


def test_too_few_heating_days_is_no_answer():
    effects = weather_effects(_days(n=6))
    assert effects["per_degree"] is None and effects["heating_days"] == 6 and effects["needed"] == 10


def test_without_wind_records_there_is_no_windy_figure():
    days = [{**d, "wind": None} for d in _days()]
    assert weather_effects(days)["windy"]["pct"] is None


def test_rooms_are_ranked_by_how_much_more_heat_each_degree_colder_takes():
    days = [{"out": d["out"], "wind": d["wind"],
             "rooms": {"a": d["heat"], "b": d["heat"] * 0.5, "c": None}} for d in _days()]
    ranked = room_effects(days, ["b", "a", "c"])
    assert [r["id"] for r in ranked] == ["a", "b", "c"]
    assert ranked[2]["per_degree"] is None
