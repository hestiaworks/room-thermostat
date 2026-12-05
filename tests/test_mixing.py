"""Mixing the air with the air conditioner's fan: when a run starts, ends, and is skipped."""

from dataclasses import replace

from custom_components.room_thermostat.mixing import (
    HAND_HOLD_S, MixSettings, MixState, Situation, next_start, quiet, step,
)
from custom_components.room_thermostat.model import Room, room_setting_problems

S = MixSettings(run_s=600, every_s=3600, when="heating", quiet_from="23:00", quiet_to="07:00")
NOON = 12 * 60
T = 1_000_000.0


def sit(**kw) -> Situation:
    base = dict(window_open=False, heating=True, season=True, unit_free=True, unit_mode="off",
                unit_changed_at=None, own_at=None)
    return Situation(**{**base, **kw})


def test_a_run_starts_while_heating_and_ends_after_run_s():
    st, act, why = step(S, MixState(), sit(), T, NOON)
    assert act == "start" and st.until == T + 600 and why is None
    st, act, _ = step(S, st, sit(unit_mode="fan_only", unit_changed_at=T + 2, own_at=T), T + 300, NOON)
    assert act is None
    st, act, _ = step(S, st, sit(unit_mode="fan_only", unit_changed_at=T + 2, own_at=T), T + 600, NOON)
    assert act == "stop" and st.until is None


def test_the_next_run_waits_for_every_s_from_the_last_start():
    st, _, _ = step(S, MixState(), sit(), T, NOON)
    st, _, _ = step(S, st, sit(unit_mode="fan_only", own_at=T), T + 600, NOON)
    st2, act, _ = step(S, st, sit(own_at=T + 600), T + 3000, NOON)
    assert act is None and next_start(S, st2) == T + 3600
    _, act, _ = step(S, st2, sit(own_at=T + 600), T + 3600, NOON)
    assert act == "start"


def test_skipped_and_stopped_for_each_reason():
    for kw, minute, words in ((dict(window_open=True), NOON, "window open"), ({}, 23 * 60 + 30, "quiet hours"),
                              (dict(heating=False), NOON, "not heating"),
                              (dict(unit_free=False), NOON, "heats or cools"),
                              (dict(unit_mode="heat"), NOON, "in use")):
        _, act, why = step(S, MixState(), sit(**kw), T, minute)
        assert act is None and words in why
    running = MixState(until=T + 600, last_start=T)
    _, act, why = step(S, running, sit(window_open=True, unit_mode="fan_only", own_at=T), T + 60, NOON)
    assert act == "stop" and why == "window open"


def test_all_day_needs_the_season_not_heating():
    always = replace(S, when="always")
    _, act, _ = step(always, MixState(), sit(heating=False), T, NOON)
    assert act == "start"
    _, act, why = step(always, MixState(), sit(heating=False, season=False), T, NOON)
    assert act is None and "season" in why


def test_a_change_by_hand_holds_mixing_off_for_an_hour():
    st, act, why = step(S, MixState(), sit(unit_mode="off", unit_changed_at=T - 60, own_at=T - 3000), T, NOON)
    assert act is None and why == "changed by hand" and st.hand_at == T - 60
    _, act, _ = step(S, st, sit(unit_mode="off", unit_changed_at=T - 60, own_at=T - 3000), T - 60 + HAND_HOLD_S, NOON)
    assert act == "start"


def test_our_own_commands_are_not_hands():
    st, act, _ = step(S, MixState(), sit(unit_mode="off", unit_changed_at=T - 5, own_at=T - 10), T, NOON)
    assert st.hand_at is None and act == "start"


def test_a_run_taken_over_is_let_go_without_a_command():
    running = MixState(until=T + 600, last_start=T)
    st, act, _ = step(S, running, sit(unit_mode="cool", unit_changed_at=T + 100, own_at=T), T + 120, NOON)
    assert act == "let_go" and st.until is None


def test_a_just_started_run_is_not_let_go_before_the_unit_answers():
    running = MixState(until=T + 600, last_start=T)
    _, act, _ = step(S, running, sit(unit_mode="off", own_at=T), T + 5, NOON)
    assert act is None


def test_quiet_hours_across_midnight_and_within_a_day():
    assert quiet(S, 23 * 60) and quiet(S, 3 * 60) and not quiet(S, 7 * 60) and not quiet(S, NOON)
    day = replace(S, quiet_from="13:00", quiet_to="15:00")
    assert quiet(day, 14 * 60) and not quiet(day, 15 * 60)
    assert not quiet(replace(S, quiet_from="00:00", quiet_to="00:00"), NOON)


def test_state_survives_a_restart():
    st = MixState(until=T + 600, last_start=T, fan_before="auto", hand_at=None)
    assert MixState.from_dict(st.to_dict()) == st
    assert MixState.from_dict({"until": "x", "fan_before": 3}) == MixState()


def test_settings_default_off_and_validated():
    room = Room.from_dict({"id": "x"})
    assert (room.mix_air, room.mix_run, room.mix_every, room.mix_when) == (False, 600.0, 3600.0, "heating")
    assert "mix_when" in room_setting_problems({"mix_when": "sometimes"})
    assert "mix_quiet_from" in room_setting_problems({"mix_quiet_from": "25:00"})
    assert "mix_every" in room_setting_problems({"mix_run": 1200, "mix_every": 900})
    assert "mix_air" in room_setting_problems({"mix_air": "yes"})
    assert room_setting_problems({"mix_air": True, "mix_run": 600, "mix_every": 3600, "mix_quiet_from": "22:30"}) == {}
