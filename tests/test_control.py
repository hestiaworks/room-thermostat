"""The rules, tested without Home Assistant or hardware."""

from custom_components.room_thermostat.control import (
    CoolerCommand,
    LoopState,
    Readings,
    Request,
    RoomConfig,
    damp,
    decide,
    in_season,
    settled,
)


def config(**overrides) -> RoomConfig:
    """A radiator room with no cooler, unless a test says otherwise."""
    base = dict(
        has_cooler=False,
        has_heater=True,
        cooling_strategy="passthrough",
        offset_correction=False,
        parked_setpoint=17.0,
        cool_cold_tolerance=0.5,
        cool_hot_tolerance=0.5,
        cool_min_on=900.0,
        cool_min_off=900.0,
        heat_cold_tolerance=0.3,
        heat_hot_tolerance=0.3,
        heat_min_on=300.0,
        heat_min_off=300.0,
        valve_travel=180.0,
        allow_ac_heat=False,
        frost_temperature=5.0,
        frost_recovery=1.0,
        heating_allowed=True,
        cooling_allowed=True,
        heat_override=4.0,
        cool_override=4.0,
        warm_on=600.0,
        warm_off=3000.0,
    )
    return RoomConfig(**{**base, **overrides})


def idle(now: float = 0.0) -> LoopState:
    return LoopState(
        heaters_on=False, heaters_changed_at=now, cooler_on=False, cooler_changed_at=now
    )


def heating_since(when: float) -> LoopState:
    return LoopState(
        heaters_on=True, heaters_changed_at=when, cooler_on=False, cooler_changed_at=when
    )


def test_control_module_stays_free_of_home_assistant():
    """The boundary that makes everything above testable in milliseconds."""
    import inspect

    from custom_components.room_thermostat import control

    source = inspect.getsource(control)
    assert "homeassistant" not in source


def test_a_cold_room_calls_for_heat():
    decision = decide(
        config(),
        Readings(room_temperature=18.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.heaters_on is True
    assert decision.hvac_action == "heating"


def test_a_room_inside_the_deadband_is_left_alone():
    # 20.9 is above target minus the 0.3 cold tolerance, so nothing starts.
    decision = decide(
        config(),
        Readings(room_temperature=20.9, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.heaters_on is False
    assert decision.hvac_action == "idle"


def test_heat_releases_only_above_the_hot_tolerance():
    warm = decide(
        config(),
        Readings(room_temperature=21.4, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        heating_since(0.0),
        now=1000.0,
    )
    assert warm.heaters_on is False

    not_yet = decide(
        config(),
        Readings(room_temperature=21.2, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        heating_since(0.0),
        now=1000.0,
    )
    assert not_yet.heaters_on is True


def test_a_minimum_run_time_outranks_the_temperature():
    """A slab that has just started must not be stopped by a passing draught."""
    decision = decide(
        config(heat_min_on=1800.0),
        Readings(room_temperature=25.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        heating_since(900.0),
        now=1200.0,
    )
    assert decision.heaters_on is True


def test_a_minimum_off_time_outranks_the_temperature():
    just_stopped = LoopState(
        heaters_on=False, heaters_changed_at=1100.0, cooler_on=False, cooler_changed_at=0.0
    )
    decision = decide(
        config(heat_min_off=1800.0),
        Readings(room_temperature=10.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        just_stopped,
        now=1200.0,
    )
    assert decision.heaters_on is False


def test_the_state_records_when_the_valves_last_changed():
    decision = decide(
        config(),
        Readings(room_temperature=18.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        idle(now=0.0),
        now=1000.0,
    )
    assert decision.state.heaters_on is True
    assert decision.state.heaters_changed_at == 1000.0


def test_state_is_carried_forward_when_nothing_changes():
    decision = decide(
        config(),
        Readings(room_temperature=18.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        heating_since(400.0),
        now=1000.0,
    )
    assert decision.state.heaters_changed_at == 400.0


def test_demand_waits_for_the_valve_to_travel():
    """A boiler that fires when the switch closes pushes into a shut circuit."""
    opening = decide(
        config(valve_travel=180.0),
        Readings(room_temperature=18.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        heating_since(1000.0),
        now=1090.0,
    )
    assert opening.heaters_on is True
    assert opening.heat_demand is False

    opened = decide(
        config(valve_travel=180.0),
        Readings(room_temperature=18.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        heating_since(1000.0),
        now=1200.0,
    )
    assert opened.heat_demand is True


def test_off_closes_the_valves():
    decision = decide(
        config(),
        Readings(room_temperature=18.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="off", target=21.0, target_low=None, target_high=None),
        heating_since(0.0),
        now=1000.0,
    )
    assert decision.heaters_on is False
    assert decision.heat_demand is False
    assert decision.hvac_action == "off"


def test_unused_import_guard():
    """CoolerCommand and Request are used by later tasks; keep the import honest."""
    assert CoolerCommand(hvac_mode="off", target=None).target is None


def cooling_config(**overrides) -> RoomConfig:
    return config(has_cooler=True, has_heater=False, **overrides)


def test_passthrough_forwards_the_target_and_lets_the_unit_modulate():
    """An inverter unit regulates itself; we only tell it what to aim for."""
    decision = decide(
        cooling_config(cooling_strategy="passthrough"),
        Readings(room_temperature=26.0, room_humidity=None, cooler_temperature=24.0),
        Request(hvac_mode="cool", target=22.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.cooler == CoolerCommand(hvac_mode="cool", target=22.0)
    assert decision.hvac_action == "cooling"


def test_offset_correction_is_off_unless_asked_for():
    decision = decide(
        cooling_config(cooling_strategy="passthrough", offset_correction=False),
        Readings(room_temperature=26.0, room_humidity=None, cooler_temperature=24.0),
        Request(hvac_mode="cool", target=22.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.cooler.target == 22.0


def test_offset_correction_aims_at_the_room_not_the_unit():
    """The unit reads 2 degrees cool, so 22 in the room means asking for 20."""
    decision = decide(
        cooling_config(cooling_strategy="passthrough", offset_correction=True),
        Readings(room_temperature=26.0, room_humidity=None, cooler_temperature=24.0),
        Request(hvac_mode="cool", target=22.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.cooler.target == 20.0


def test_offset_correction_is_clamped_so_it_cannot_run_away():
    """A cabinet-mounted unit's offset grows without limit; the clamp is the
    backstop that keeps a misconfigured room merely wrong, not destructive."""
    decision = decide(
        cooling_config(cooling_strategy="passthrough", offset_correction=True),
        Readings(room_temperature=26.0, room_humidity=None, cooler_temperature=18.0),
        Request(hvac_mode="cool", target=22.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.cooler.target == 19.0


def test_gated_parks_the_unit_low_and_runs_it_against_the_room():
    decision = decide(
        cooling_config(cooling_strategy="gated", parked_setpoint=17.0),
        Readings(room_temperature=26.0, room_humidity=None, cooler_temperature=22.0),
        Request(hvac_mode="cool", target=22.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.cooler == CoolerCommand(hvac_mode="cool", target=17.0)
    assert decision.state.cooler_on is True


def test_gated_stops_the_unit_once_the_room_is_cool_enough():
    running = LoopState(
        heaters_on=False, heaters_changed_at=0.0, cooler_on=True, cooler_changed_at=0.0
    )
    decision = decide(
        cooling_config(cooling_strategy="gated"),
        Readings(room_temperature=21.4, room_humidity=None, cooler_temperature=20.0),
        Request(hvac_mode="cool", target=22.0, target_low=None, target_high=None),
        running,
        now=5000.0,
    )
    assert decision.cooler == CoolerCommand(hvac_mode="off", target=None)
    assert decision.hvac_action == "idle"


def test_a_gated_unit_four_minutes_into_a_fifteen_minute_run_does_not_stop():
    """The whole point of the minimum: these units already cycle every five to
    ten minutes, which is what we are fixing, not reproducing."""
    running = LoopState(
        heaters_on=False, heaters_changed_at=0.0, cooler_on=True, cooler_changed_at=1000.0
    )
    decision = decide(
        cooling_config(cooling_strategy="gated", cool_min_on=900.0),
        Readings(room_temperature=20.0, room_humidity=None, cooler_temperature=18.0),
        Request(hvac_mode="cool", target=22.0, target_low=None, target_high=None),
        running,
        now=1240.0,
    )
    assert decision.cooler.hvac_mode == "cool"


def test_a_gated_unit_respects_its_minimum_off_time():
    stopped = LoopState(
        heaters_on=False, heaters_changed_at=0.0, cooler_on=False, cooler_changed_at=1000.0
    )
    decision = decide(
        cooling_config(cooling_strategy="gated", cool_min_off=900.0),
        Readings(room_temperature=28.0, room_humidity=None, cooler_temperature=24.0),
        Request(hvac_mode="cool", target=22.0, target_low=None, target_high=None),
        stopped,
        now=1240.0,
    )
    assert decision.cooler.hvac_mode == "off"


def test_dry_forwards_to_the_unit_and_leaves_the_valves_shut():
    decision = decide(
        config(has_cooler=True, has_heater=True),
        Readings(room_temperature=26.0, room_humidity=58.0, cooler_temperature=24.0),
        Request(hvac_mode="dry", target=22.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.cooler == CoolerCommand(hvac_mode="dry", target=None)
    assert decision.heaters_on is False
    assert decision.hvac_action == "drying"


def test_fan_only_forwards_to_the_unit():
    decision = decide(
        config(has_cooler=True, has_heater=True),
        Readings(room_temperature=26.0, room_humidity=None, cooler_temperature=24.0),
        Request(hvac_mode="fan_only", target=22.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.cooler == CoolerCommand(hvac_mode="fan_only", target=None)
    assert decision.hvac_action == "fan"


def test_heat_uses_the_valves_and_never_the_unit_by_default():
    decision = decide(
        config(has_cooler=True, has_heater=True, allow_ac_heat=False),
        Readings(room_temperature=18.0, room_humidity=None, cooler_temperature=20.0),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.heaters_on is True
    assert decision.cooler == CoolerCommand(hvac_mode="off", target=None)


def test_allowing_the_unit_to_heat_is_either_or_when_it_is_the_only_heater():
    """A room with nothing else to heat it heats with its air conditioner (0.22:
    with radiators or a floor as well, the unit only boosts)."""
    decision = decide(
        config(has_cooler=True, has_heater=False, allow_ac_heat=True),
        Readings(room_temperature=18.0, room_humidity=None, cooler_temperature=20.0),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.heaters_on is False
    assert decision.heat_demand is False
    assert decision.cooler == CoolerCommand(hvac_mode="heat", target=21.0)
    assert decision.hvac_action == "heating"


def test_auto_heats_below_the_low_setpoint():
    decision = decide(
        config(has_cooler=True, has_heater=True),
        Readings(room_temperature=18.0, room_humidity=None, cooler_temperature=20.0),
        Request(hvac_mode="heat_cool", target=None, target_low=20.0, target_high=25.0),
        idle(),
        now=1000.0,
    )
    assert decision.heaters_on is True
    assert decision.cooler == CoolerCommand(hvac_mode="off", target=None)


def test_auto_cools_above_the_high_setpoint():
    decision = decide(
        config(has_cooler=True, has_heater=True),
        Readings(room_temperature=27.0, room_humidity=None, cooler_temperature=24.0),
        Request(hvac_mode="heat_cool", target=None, target_low=20.0, target_high=25.0),
        idle(),
        now=1000.0,
    )
    assert decision.heaters_on is False
    assert decision.cooler.hvac_mode == "cool"


def test_auto_does_nothing_inside_the_dead_zone():
    """A room must not be able to fight itself."""
    decision = decide(
        config(has_cooler=True, has_heater=True),
        Readings(room_temperature=22.5, room_humidity=None, cooler_temperature=22.0),
        Request(hvac_mode="heat_cool", target=None, target_low=20.0, target_high=25.0),
        idle(),
        now=1000.0,
    )
    assert decision.heaters_on is False
    assert decision.cooler == CoolerCommand(hvac_mode="off", target=None)
    assert decision.hvac_action == "idle"


def test_a_room_with_no_cooler_is_never_sent_a_cooler_command():
    decision = decide(
        config(has_cooler=False, has_heater=True),
        Readings(room_temperature=26.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="cool", target=22.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.cooler is None


def test_a_freezing_room_is_heated_even_with_the_thermostat_off():
    """Safety outranks intent. An off thermostat must not freeze a pipe."""
    decision = decide(
        config(frost_temperature=5.0),
        Readings(room_temperature=4.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="off", target=21.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.frost_active is True
    assert decision.heaters_on is True
    assert decision.hvac_action == "heating"


def test_frost_protection_holds_until_the_room_recovers():
    """Releasing at exactly the threshold would chatter the valve."""
    frosting = LoopState(
        heaters_on=True, heaters_changed_at=0.0, cooler_on=False, cooler_changed_at=0.0
    )
    still_cold = decide(
        config(frost_temperature=5.0, frost_recovery=1.0),
        Readings(room_temperature=5.4, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="off", target=21.0, target_low=None, target_high=None),
        frosting,
        now=5000.0,
    )
    assert still_cold.frost_active is True

    recovered = decide(
        config(frost_temperature=5.0, frost_recovery=1.0),
        Readings(room_temperature=6.5, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="off", target=21.0, target_low=None, target_high=None),
        frosting,
        now=5000.0,
    )
    assert recovered.frost_active is False
    assert recovered.heaters_on is False


def test_frost_protection_raises_demand_like_any_other_call_for_heat():
    frosting = LoopState(
        heaters_on=True, heaters_changed_at=1000.0, cooler_on=False, cooler_changed_at=0.0
    )
    decision = decide(
        config(valve_travel=180.0),
        Readings(room_temperature=4.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="off", target=21.0, target_low=None, target_high=None),
        frosting,
        now=1200.0,
    )
    assert decision.heat_demand is True


def test_a_room_with_no_heater_cannot_be_frost_protected():
    decision = decide(
        config(has_heater=False, has_cooler=True),
        Readings(room_temperature=4.0, room_humidity=None, cooler_temperature=20.0),
        Request(hvac_mode="off", target=21.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.frost_active is False
    assert decision.heaters_on is False


def test_losing_the_sensor_stops_control_without_commanding_anything():
    """Never run a loop against a reading we no longer have."""
    running = LoopState(
        heaters_on=True, heaters_changed_at=0.0, cooler_on=False, cooler_changed_at=0.0
    )
    decision = decide(
        config(),
        Readings(room_temperature=None, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        running,
        now=5000.0,
    )
    assert decision.heaters_on is False
    assert decision.hvac_action == "idle"


def test_a_lost_sensor_is_reported_so_a_human_hears_about_it():
    decision = decide(
        config(),
        Readings(room_temperature=None, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.sensor_lost is True


def test_a_working_sensor_is_not_reported_as_lost():
    decision = decide(
        config(),
        Readings(room_temperature=20.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.sensor_lost is False


def test_a_lost_sensor_warms_the_room_through_periodically():
    """We cannot measure the room, so we cannot leave it cold all winter
    either. A duty cycle is the compromise: it cannot overheat a room quickly
    and it cannot let one freeze slowly."""
    off_long_enough = LoopState(
        heaters_on=False, heaters_changed_at=0.0, cooler_on=False, cooler_changed_at=0.0
    )
    decision = decide(
        config(warm_on=600.0, warm_off=3000.0),
        Readings(room_temperature=None, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        off_long_enough,
        now=3000.0,
    )
    assert decision.heaters_on is True


def test_the_warm_through_stops_after_its_run():
    on_long_enough = LoopState(
        heaters_on=True, heaters_changed_at=1000.0, cooler_on=False, cooler_changed_at=0.0
    )
    decision = decide(
        config(warm_on=600.0, warm_off=3000.0),
        Readings(room_temperature=None, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        on_long_enough,
        now=1700.0,
    )
    assert decision.heaters_on is False


def test_a_room_with_no_heater_has_nothing_to_warm_through():
    decision = decide(
        config(has_heater=False, has_cooler=True),
        Readings(room_temperature=None, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        idle(),
        now=5000.0,
    )
    assert decision.heaters_on is False
    assert decision.sensor_lost is True


def test_a_held_decision_says_when_to_come_back():
    """A minimum time that blocks a change has to schedule its own retry, or
    the change waits for whatever happens to wake the loop next."""
    just_stopped = LoopState(
        heaters_on=False, heaters_changed_at=1000.0, cooler_on=False, cooler_changed_at=0.0
    )
    decision = decide(
        config(heat_min_off=300.0),
        Readings(room_temperature=10.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        just_stopped,
        now=1100.0,
    )
    assert decision.heaters_on is False
    assert decision.retry_after == 200.0


def test_nothing_held_means_nothing_to_come_back_for():
    decision = decide(
        config(),
        Readings(room_temperature=18.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        idle(),
        now=1000.0,
    )
    assert decision.heaters_on is True
    assert decision.retry_after is None


def test_a_gated_cooler_held_open_also_says_when():
    running = LoopState(
        heaters_on=False, heaters_changed_at=0.0, cooler_on=True, cooler_changed_at=1000.0
    )
    decision = decide(
        cooling_config(cooling_strategy="gated", cool_min_on=900.0),
        Readings(room_temperature=20.0, room_humidity=None, cooler_temperature=18.0),
        Request(hvac_mode="cool", target=22.0, target_low=None, target_high=None),
        running,
        now=1240.0,
    )
    assert decision.cooler.hvac_mode == "cool"
    assert decision.retry_after == 660.0


def test_the_soonest_hold_is_the_one_to_come_back_for():
    """With both sides held, waking at the later one would leave the earlier
    change waiting past its own release."""
    both = LoopState(
        heaters_on=False, heaters_changed_at=1000.0, cooler_on=True, cooler_changed_at=1000.0
    )
    decision = decide(
        config(has_cooler=True, has_heater=True, heat_min_off=100.0, cool_min_on=500.0),
        Readings(room_temperature=10.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=21.0, target_low=None, target_high=None),
        both,
        now=1050.0,
    )
    assert decision.retry_after == 50.0


def test_a_room_switched_off_is_still_warmed_through_when_blind():
    """Frost protection overrides off when the room can be measured. The blind
    duty cycle is what stands in for it when the room cannot be, so excluding
    off leaves exactly the case the fallback exists for uncovered."""
    off_long_enough = LoopState(
        heaters_on=False, heaters_changed_at=0.0, cooler_on=False, cooler_changed_at=0.0
    )
    decision = decide(
        config(warm_on=600.0, warm_off=3000.0),
        Readings(room_temperature=None, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="off", target=21.0, target_low=None, target_high=None),
        off_long_enough,
        now=3000.0,
    )
    assert decision.sensor_lost is True
    assert decision.heaters_on is True


def test_the_blind_cycle_still_rests_when_the_room_is_off():
    on_long_enough = LoopState(
        heaters_on=True, heaters_changed_at=1000.0, cooler_on=False, cooler_changed_at=0.0
    )
    decision = decide(
        config(warm_on=600.0, warm_off=3000.0),
        Readings(room_temperature=None, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="off", target=21.0, target_low=None, target_high=None),
        on_long_enough,
        now=1700.0,
    )
    assert decision.heaters_on is False


# --- the season, decided from outdoor temperature ------------------------


def test_damping_starts_from_the_first_reading():
    """There is no history on a first run, so the first reading is the average."""
    assert damp(None, 12.0, 30.0, 86_400.0) == 12.0


def test_damping_reaches_63_percent_of_a_step_at_tau():
    # A step from 0 to 10 with tau of one day, integrated in 30-second slices.
    value = 0.0
    for _ in range(2 * 60 * 24):
        value = damp(value, 10.0, 30.0, 86_400.0)
    assert 6.2 < value < 6.4


def test_damping_reaches_95_percent_of_a_step_at_three_tau():
    value = 0.0
    for _ in range(2 * 60 * 24 * 3):
        value = damp(value, 10.0, 30.0, 86_400.0)
    assert 9.4 < value < 9.6


def test_a_long_gap_cannot_overshoot_the_reading():
    """Home Assistant can be off for a week. A step of elapsed/tau above one
    would fly past the reading and oscillate."""
    assert damp(0.0, 10.0, 86_400.0 * 30, 86_400.0) == 10.0


def test_a_heating_season_is_entered_falling_and_left_a_degree_higher():
    assert in_season(False, 15.9, 16.0, 1.0, rising=False) is True
    assert in_season(False, 16.1, 16.0, 1.0, rising=False) is False
    # Once in, it takes limit + hysteresis to leave.
    assert in_season(True, 16.5, 16.0, 1.0, rising=False) is True
    assert in_season(True, 17.1, 16.0, 1.0, rising=False) is False


def test_a_cooling_season_is_entered_rising_and_left_a_degree_lower():
    assert in_season(False, 15.1, 15.0, 1.0, rising=True) is True
    assert in_season(False, 14.9, 15.0, 1.0, rising=True) is False
    assert in_season(True, 14.5, 15.0, 1.0, rising=True) is True
    assert in_season(True, 13.9, 15.0, 1.0, rising=True) is False


def test_the_dwell_holds_an_answer_until_the_condition_has_lasted():
    # The candidate disagrees, but not for long enough yet.
    answer, pending = settled(False, True, None, now=0.0, dwell=21_600.0)
    assert (answer, pending) == (False, 0.0)
    answer, pending = settled(False, True, 0.0, now=3_600.0, dwell=21_600.0)
    assert (answer, pending) == (False, 0.0)
    # Six hours later it is allowed through.
    answer, pending = settled(False, True, 0.0, now=21_600.0, dwell=21_600.0)
    assert (answer, pending) == (True, None)


def test_a_condition_that_goes_away_restarts_the_dwell():
    """A three-hour dip that ends is not a season changing."""
    answer, pending = settled(False, True, 0.0, now=10_800.0, dwell=21_600.0)
    assert answer is False
    # It agrees again, so there is nothing pending.
    answer, pending = settled(False, False, pending, now=10_900.0, dwell=21_600.0)
    assert (answer, pending) == (False, None)


def test_a_zero_dwell_changes_at_once():
    assert settled(False, True, None, now=0.0, dwell=0.0) == (True, None)


def test_a_day_swinging_ten_to_twenty_four_never_enters_heating_season():
    """The case this feature exists for: mild autumn, 16 degree limit.

    A 17 degree mean sits one degree above the limit, and at tau = 30 h the
    residual daily ripple is 0.9 — measured, in the spec's amendment. The dwell
    is what makes this safe at any tau: the dip is hours, the dwell is six.
    """
    import math

    value = 17.0
    answer = False
    pending = None
    tau = 30 * 3600.0
    for tick in range(2 * 60 * 24 * 4):  # four days, 30-second steps
        now = tick * 30.0
        hour = (now / 3600) % 24
        outdoor = 17.0 - 7.0 * math.cos((hour - 14.0) / 24.0 * 2 * math.pi)
        value = damp(value, outdoor, 30.0, tau)
        candidate = in_season(answer, value, 16.0, 1.0, rising=False)
        answer, pending = settled(answer, candidate, pending, now, dwell=21_600.0)
    assert answer is False


def test_the_dwell_is_not_a_substitute_for_the_time_constant():
    """At tau = 12 h the nightly dip lasts around eight hours — measured — and
    a six-hour dwell cannot hold an answer against a dip longer than itself.
    Both settings matter, and this is what a tau set too low costs."""
    import math

    value = 17.0
    answer = False
    pending = None
    was = False
    changes = 0
    for tick in range(2 * 60 * 24 * 4):
        now = tick * 30.0
        hour = (now / 3600) % 24
        outdoor = 17.0 - 7.0 * math.cos((hour - 14.0) / 24.0 * 2 * math.pi)
        value = damp(value, outdoor, 30.0, 12 * 3600.0)
        candidate = in_season(answer, value, 16.0, 1.0, rising=False)
        answer, pending = settled(answer, candidate, pending, now, dwell=21_600.0)
        changes += answer != was
        was = answer
    assert changes > 0


def test_a_cold_spell_enters_heating_season_once_it_has_lasted_the_dwell():
    """Not days: crossing a limit that sits near the current average takes
    hours. The dwell is what makes the wait deliberate rather than an accident
    of the time constant."""
    value = 17.0
    answer = False
    pending = None
    became = None
    for tick in range(2 * 60 * 24 * 3):
        now = tick * 30.0
        value = damp(value, 8.0, 30.0, 30 * 3600.0)
        candidate = in_season(answer, value, 16.0, 1.0, rising=False)
        was = answer
        answer, pending = settled(answer, candidate, pending, now, dwell=21_600.0)
        if answer and not was:
            became = now / 3600
            break
    assert answer is True
    # Roughly the dwell after the average crossed, and well inside a day.
    assert 6.0 < became < 12.0


# --- a season vetoing a call for heat or cool ----------------------------


def test_out_of_season_a_cool_room_is_not_heated():
    """22 set, 20 actual, September. The case the feature exists for."""
    decision = decide(
        config(heating_allowed=False),
        Readings(room_temperature=20.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=22.0, target_low=None, target_high=None),
        idle(),
        now=10_000.0,
    )
    assert decision.heaters_on is False
    assert decision.hvac_action == "idle"


def test_out_of_season_a_cold_room_heats_anyway():
    """Four degrees under is the override: the weather guess was wrong."""
    decision = decide(
        config(heating_allowed=False),
        Readings(room_temperature=17.9, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=22.0, target_low=None, target_high=None),
        idle(),
        now=10_000.0,
    )
    assert decision.heaters_on is True
    assert decision.hvac_action == "heating"


def test_in_season_nothing_changes():
    decision = decide(
        config(heating_allowed=True),
        Readings(room_temperature=20.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=22.0, target_low=None, target_high=None),
        idle(),
        now=10_000.0,
    )
    assert decision.heaters_on is True


def test_frost_protection_ignores_the_season():
    """A pipe does not care what the outdoor average says."""
    decision = decide(
        config(heating_allowed=False),
        Readings(room_temperature=4.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="off", target=22.0, target_low=None, target_high=None),
        idle(),
        now=10_000.0,
    )
    assert decision.frost_active is True
    assert decision.heaters_on is True


def test_a_lost_sensor_does_not_warm_through_out_of_season():
    """The blind duty cycle is a frost proxy. Ten minutes of heat an hour in
    July because a sensor died is wrong, and with no reading the override
    cannot rescue it."""
    decision = decide(
        config(heating_allowed=False),
        Readings(room_temperature=None, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=22.0, target_low=None, target_high=None),
        idle(now=0.0),
        now=10_000.0,
    )
    assert decision.sensor_lost is True
    assert decision.heaters_on is False


def test_a_lost_sensor_still_warms_through_in_season():
    decision = decide(
        config(heating_allowed=True),
        Readings(room_temperature=None, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat", target=22.0, target_low=None, target_high=None),
        idle(now=0.0),
        now=10_000.0,
    )
    assert decision.heaters_on is True


def test_out_of_season_a_warm_room_is_not_cooled():
    decision = decide(
        config(has_cooler=True, has_heater=False, cooling_allowed=False),
        Readings(room_temperature=25.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="cool", target=24.0, target_low=None, target_high=None),
        idle(),
        now=10_000.0,
    )
    assert decision.cooler == CoolerCommand(hvac_mode="off", target=None)
    assert decision.hvac_action == "idle"


def test_out_of_season_a_hot_room_is_cooled_anyway():
    decision = decide(
        config(has_cooler=True, has_heater=False, cooling_allowed=False),
        Readings(room_temperature=28.1, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="cool", target=24.0, target_low=None, target_high=None),
        idle(),
        now=10_000.0,
    )
    assert decision.cooler.hvac_mode == "cool"
    assert decision.hvac_action == "cooling"


def test_drying_and_fan_only_are_never_gated():
    """Moving air in January is a command the user gave, not the thermostat
    deciding to run the heating plant."""
    for mode, action in (("dry", "drying"), ("fan_only", "fan")):
        decision = decide(
            config(has_cooler=True, has_heater=False, cooling_allowed=False),
            Readings(
                room_temperature=20.0, room_humidity=None, cooler_temperature=None
            ),
            Request(hvac_mode=mode, target=None, target_low=None, target_high=None),
            idle(),
            now=10_000.0,
        )
        assert decision.cooler == CoolerCommand(hvac_mode=mode, target=None)
        assert decision.hvac_action == action


def test_heat_cool_gates_its_two_halves_independently():
    """Out of heating season but in cooling season: the room may still cool."""
    warm = decide(
        config(has_cooler=True, heating_allowed=False, cooling_allowed=True),
        Readings(room_temperature=26.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat_cool", target=None, target_low=20.0, target_high=25.0),
        idle(),
        now=10_000.0,
    )
    assert warm.cooler.hvac_mode == "cool"

    cold = decide(
        config(has_cooler=True, heating_allowed=False, cooling_allowed=True),
        Readings(room_temperature=19.0, room_humidity=None, cooler_temperature=None),
        Request(hvac_mode="heat_cool", target=None, target_low=20.0, target_high=25.0),
        idle(),
        now=10_000.0,
    )
    assert cold.heaters_on is False


# --- 0.22: windows, AC boost, floor via Underfloor heating, keep warm, follow ---


def read(t: float | None, **extra) -> Readings:
    return Readings(room_temperature=t, room_humidity=None, cooler_temperature=None, **extra)


def heat(target: float = 21.0) -> Request:
    return Request(hvac_mode="heat", target=target, target_low=None, target_high=None)


def test_with_other_heat_sources_the_air_conditioner_only_boosts():
    """Radiators keep running; the unit joins only once the room is clearly below target."""
    room = config(has_cooler=True, has_heater=True, allow_ac_heat=True, boost_start=1.0, boost_stop=0.3)
    near = decide(room, read(20.5), heat(), idle(), now=1000.0)
    assert near.heaters_on is True
    assert near.cooler == CoolerCommand(hvac_mode="off", target=None)
    assert near.ac_boosting is False

    far = decide(room, read(19.9), heat(), idle(), now=1000.0)
    assert far.heaters_on is True
    assert far.cooler == CoolerCommand(hvac_mode="heat", target=21.0)
    assert far.ac_boosting is True


def test_the_boost_stops_short_of_target_so_the_main_heat_finishes():
    room = config(has_cooler=True, has_heater=True, allow_ac_heat=True, boost_start=1.0, boost_stop=0.3)
    boosting = LoopState(heaters_on=True, heaters_changed_at=0.0, cooler_on=True, cooler_changed_at=0.0)
    still = decide(room, read(20.6), heat(), boosting, now=10_000.0)
    assert still.cooler.hvac_mode == "heat"
    done = decide(room, read(20.7), heat(), boosting, now=10_000.0)
    assert done.cooler.hvac_mode == "off"
    assert done.heaters_on is True


def test_a_floor_room_boosts_with_the_air_conditioner_too():
    room = config(has_cooler=True, has_heater=False, has_floor=True, allow_ac_heat=True)
    decision = decide(room, read(19.0), heat(), idle(), now=1000.0)
    assert decision.floor_on is True
    assert decision.ac_boosting is True


def test_with_nothing_else_the_air_conditioner_is_the_heater():
    room = config(has_cooler=True, has_heater=False, allow_ac_heat=True)
    decision = decide(room, read(20.6), heat(), idle(), now=1000.0)
    assert decision.cooler == CoolerCommand(hvac_mode="heat", target=21.0)
    assert decision.ac_boosting is False


def test_a_floor_room_asks_for_heat_without_any_heater():
    room = config(has_heater=False, has_floor=True)
    decision = decide(room, read(18.0), heat(), idle(), now=1000.0)
    assert decision.floor_on is True
    assert decision.heaters_on is False
    assert decision.heat_demand is True
    assert decision.hvac_action == "heating"


def test_a_floor_room_at_target_asks_for_nothing():
    room = config(has_heater=False, has_floor=True)
    decision = decide(room, read(21.0), heat(), idle(), now=1000.0)
    assert decision.floor_on is False
    assert decision.heat_demand is False


def test_keep_warm_holds_the_floor_on_above_target():
    room = config(has_heater=False, has_floor=True, keep_warm=True, keep_warm_margin=3.0)
    decision = decide(room, read(22.5), heat(), idle(), now=1000.0)
    assert decision.floor_on is True


def test_keep_warm_closes_the_floor_once_the_room_passes_the_margin():
    room = config(has_heater=False, has_floor=True, keep_warm=True, keep_warm_margin=3.0)
    on = LoopState(heaters_on=False, heaters_changed_at=0.0, cooler_on=False, cooler_changed_at=0.0,
                   floor_on=True, floor_changed_at=0.0)
    decision = decide(room, read(24.1), heat(), on, now=10_000.0)
    assert decision.floor_on is False


def test_keep_warm_is_off_out_of_season():
    room = config(has_heater=False, has_floor=True, keep_warm=True, heating_allowed=False)
    decision = decide(room, read(20.5), heat(), idle(), now=1000.0)
    assert decision.floor_on is False


def test_keep_warm_does_nothing_for_a_room_that_is_off():
    room = config(has_heater=False, has_floor=True, keep_warm=True)
    off = Request(hvac_mode="off", target=21.0, target_low=None, target_high=None)
    assert decide(room, read(20.0), off, idle(), now=1000.0).floor_on is False


def test_a_window_open_past_its_delay_pauses_the_radiators():
    room = config(window_delay=60.0)
    on = heating_since(0.0)
    early = decide(room, read(19.0, window_open_since=9_970.0), heat(), on, now=10_000.0)
    assert early.heaters_on is True
    assert early.window_paused is False
    # Back when the delay is up, rather than at the next tick.
    assert early.retry_after == 30.0

    paused = decide(room, read(19.0, window_open_since=9_900.0), heat(), on, now=10_000.0)
    assert paused.heaters_on is False
    assert paused.window_paused is True
    assert paused.heat_demand is False
    assert paused.hvac_action == "idle"


def test_a_window_pauses_even_inside_the_minimum_run():
    room = config(window_delay=60.0, heat_min_on=900.0)
    on = heating_since(9_800.0)
    paused = decide(room, read(19.0, window_open_since=9_900.0), heat(), on, now=10_000.0)
    assert paused.heaters_on is False


def test_a_window_pauses_the_air_conditioner_heating():
    room = config(has_cooler=True, has_heater=False, allow_ac_heat=True, window_delay=60.0)
    on = LoopState(heaters_on=False, heaters_changed_at=0.0, cooler_on=True, cooler_changed_at=9_990.0)
    paused = decide(room, read(19.0, window_open_since=9_900.0), heat(), on, now=10_000.0)
    assert paused.cooler == CoolerCommand(hvac_mode="off", target=None)


def test_a_window_pauses_cooling_only_when_asked_to():
    cool = Request(hvac_mode="cool", target=24.0, target_low=None, target_high=None)
    open_ = read(27.0, window_open_since=0.0)
    paused = decide(config(has_cooler=True, has_heater=False, window_delay=60.0), open_, cool, idle(), now=10_000.0)
    assert paused.cooler.hvac_mode == "off"
    kept = decide(config(has_cooler=True, has_heater=False, window_delay=60.0, window_pause_cooling=False),
                  open_, cool, idle(), now=10_000.0)
    assert kept.cooler.hvac_mode == "cool"


def test_a_window_leaves_the_floor_to_underfloor_heating():
    """Underfloor heating gets window_open at once and applies its own, longer delay."""
    room = config(has_heater=True, has_floor=True, window_delay=60.0)
    decision = decide(room, read(19.0, window_open_since=0.0), heat(), idle(), now=10_000.0)
    assert decision.heaters_on is False
    assert decision.floor_on is True
    assert decision.window_paused is True


def test_frost_protection_wins_over_an_open_window():
    room = config(has_heater=True, has_floor=True, window_delay=60.0, frost_temperature=5.0)
    decision = decide(room, read(4.0, window_open_since=0.0), heat(), idle(), now=10_000.0)
    assert decision.heaters_on is True
    assert decision.floor_on is True
    assert decision.frost_active is True


def test_a_floor_only_room_is_frost_protected():
    room = config(has_heater=False, has_floor=True)
    off = Request(hvac_mode="off", target=21.0, target_low=None, target_high=None)
    decision = decide(room, read(4.0), off, idle(), now=1000.0)
    assert decision.floor_on is True
    assert decision.frost_active is True


def test_a_blind_floor_room_is_warmed_through_like_a_radiator_room():
    room = config(has_heater=False, has_floor=True, warm_on=600.0, warm_off=3000.0)
    long_off = LoopState(heaters_on=False, heaters_changed_at=0.0, cooler_on=False, cooler_changed_at=0.0)
    decision = decide(room, read(None), heat(), long_off, now=4000.0)
    assert decision.floor_on is True


def test_a_follower_heats_when_the_room_it_follows_calls():
    room = config()
    calling = decide(room, read(None, follow_call=True), heat(), idle(), now=1000.0)
    assert calling.heaters_on is True
    assert calling.sensor_lost is False
    quiet = decide(room, read(None, follow_call=False), heat(), idle(), now=1000.0)
    assert quiet.heaters_on is False
    assert quiet.sensor_lost is False


def test_a_follower_switched_off_heats_only_for_frost():
    room = config()
    off = Request(hvac_mode="off", target=None, target_low=None, target_high=None)
    assert decide(room, read(None, follow_call=True), off, idle(), now=1000.0).heaters_on is False
    assert decide(room, read(None, follow_call=True, follow_frost=True), off, idle(), now=1000.0).heaters_on is True


def test_a_follower_drives_its_floor_too():
    room = config(has_heater=False, has_floor=True)
    assert decide(room, read(None, follow_call=True), heat(), idle(), now=1000.0).floor_on is True


def test_the_heat_call_is_what_a_follower_reads():
    room = config()
    assert decide(room, read(18.0), heat(), idle(), now=1000.0).heat_call is True
    assert decide(room, read(22.0), heat(), idle(), now=1000.0).heat_call is False
    # A window pausing this room does not stop the room that follows it.
    paused = decide(config(window_delay=0.0), read(18.0, window_open_since=0.0), heat(), idle(), now=1000.0)
    assert paused.heaters_on is False
    assert paused.heat_call is True


def test_without_the_new_options_nothing_changes():
    """Defaults: no window, no floor, no follow — the decision is today's."""
    decision = decide(config(), read(18.0), heat(), idle(), now=1000.0)
    assert decision.heaters_on is True
    assert decision.floor_on is False
    assert decision.window_paused is False


def test_a_floor_with_no_underfloor_heating_link_is_no_demand_for_the_boiler():
    room = config(has_heater=False, has_floor=True, floor_linked=False)
    decision = decide(room, read(18.0), heat(), idle(), now=1000.0)
    assert decision.floor_on is True
    assert decision.heat_demand is False


def test_the_radiators_own_demand_is_told_apart_from_the_floors():
    room = config(has_heater=True, has_floor=True, valve_travel=0.0)
    both = decide(room, read(18.0), heat(), idle(), now=1000.0)
    assert (both.radiator_demand, both.heat_demand) == (True, True)
    floor_only = decide(room, read(18.0, window_open_since=0.0), heat(), idle(), now=1000.0)
    assert (floor_only.radiator_demand, floor_only.heat_demand) == (False, True)


# --- 0.24.2: a follower heated by its air conditioner; warm-through and an open window ---


def ac_only(**overrides) -> RoomConfig:
    return config(**{"has_heater": False, "has_cooler": True, **overrides})


def test_a_follower_heated_only_by_its_air_conditioner_heats_with_its_room():
    calling = decide(ac_only(), read(None, follow_call=True, follow_target=21.5), heat(), idle(), now=1000.0)
    assert calling.cooler == CoolerCommand(hvac_mode="heat", target=21.5)
    assert calling.hvac_action == "heating"
    assert calling.heat_call is True
    on = LoopState(heaters_on=False, heaters_changed_at=0.0, cooler_on=True, cooler_changed_at=0.0)
    stopped = decide(ac_only(), read(None, follow_call=False, follow_target=21.5), heat(), on, now=5000.0)
    assert stopped.cooler == CoolerCommand(hvac_mode="off", target=None)


def test_a_follower_with_ac_heat_allowed_heats_with_the_unit_too():
    room = config(has_cooler=True, allow_ac_heat=True)
    d = decide(room, read(None, follow_call=True, follow_target=20.0), heat(), idle(), now=1000.0)
    assert d.heaters_on is True
    assert d.cooler == CoolerCommand(hvac_mode="heat", target=20.0)
    # Without allow_ac_heat, beside radiators, the unit stays out of it.
    d = decide(config(has_cooler=True), read(None, follow_call=True, follow_target=20.0), heat(), idle(), now=1000.0)
    assert d.cooler == CoolerCommand(hvac_mode="off", target=None)


def test_a_follower_unit_keeps_its_minimum_run_and_its_window_pause():
    on = LoopState(heaters_on=False, heaters_changed_at=0.0, cooler_on=True, cooler_changed_at=900.0)
    held = decide(ac_only(), read(None, follow_call=False, follow_target=21.0), heat(), on, now=1000.0)
    assert held.cooler.hvac_mode == "heat"
    paused = decide(ac_only(window_delay=60.0), read(None, follow_call=True, follow_target=21.0, window_open_since=0.0),
                    heat(), idle(), now=1000.0)
    assert paused.cooler == CoolerCommand(hvac_mode="off", target=None)


def test_a_follower_unit_heats_for_frost_but_never_in_cool_dry_or_fan():
    off = Request(hvac_mode="off", target=None, target_low=None, target_high=None)
    frost = decide(ac_only(), read(None, follow_call=True, follow_frost=True, follow_target=None), off, idle(), now=1000.0)
    assert frost.cooler.hvac_mode == "heat"
    assert decide(ac_only(), read(None, follow_call=True), off, idle(), now=1000.0).cooler.hvac_mode == "off"
    cool = Request(hvac_mode="cool", target=24.0, target_low=None, target_high=None)
    assert decide(ac_only(), read(None, follow_call=True), cool, idle(), now=1000.0).cooler.hvac_mode == "off"
    dry = Request(hvac_mode="dry", target=None, target_low=None, target_high=None)
    assert decide(ac_only(), read(None, follow_call=True), dry, idle(), now=1000.0).cooler.hvac_mode == "dry"


def test_a_blind_room_with_a_window_open_past_its_delay_pauses_its_warm_through():
    long_off = LoopState(heaters_on=False, heaters_changed_at=0.0, cooler_on=False, cooler_changed_at=0.0)
    d = decide(config(window_delay=60.0), read(None, window_open_since=3000.0), heat(), long_off, now=4000.0)
    assert d.heaters_on is False
    assert d.window_paused is True
    # It comes back to look when the two hours are up.
    assert d.retry_after is not None and d.retry_after <= 3000.0 + 7200.0 - 4000.0
    # Inside the delay, the warm-through runs.
    assert decide(config(window_delay=600.0), read(None, window_open_since=3800.0), heat(), long_off, now=4000.0).heaters_on is True


def test_a_window_forgotten_open_for_two_hours_no_longer_stops_the_warm_through():
    long_off = LoopState(heaters_on=False, heaters_changed_at=0.0, cooler_on=False, cooler_changed_at=0.0)
    d = decide(config(window_delay=60.0), read(None, window_open_since=1000.0), heat(), long_off, now=1000.0 + 7201.0)
    assert d.heaters_on is True


def test_an_open_window_leaves_a_blind_floor_room_warming_through():
    """The floor is never paused here: Underfloor heating applies its own window delay."""
    room = config(has_heater=False, has_floor=True, window_delay=60.0)
    long_off = LoopState(heaters_on=False, heaters_changed_at=0.0, cooler_on=False, cooler_changed_at=0.0)
    assert decide(room, read(None, window_open_since=3000.0), heat(), long_off, now=4000.0).floor_on is True
