"""Every decision this integration makes, with nothing else in the way.

This module imports nothing from Home Assistant and never reads the clock. It
is given readings, configuration, what the user asked for and the current time,
and it returns what each device should do. That is what lets the interesting
behaviour — minimum run times, valve travel, frost protection — be tested in
milliseconds instead of against a house.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

# hvac_action values, matching Home Assistant's climate constants without
# importing them.
ACTION_OFF = "off"
ACTION_IDLE = "idle"
ACTION_HEATING = "heating"
ACTION_COOLING = "cooling"
ACTION_DRYING = "drying"
ACTION_FAN = "fan"

# The largest sensor error the offset correction will believe. Beyond this a
# unit is not merely miscalibrated — it is sensing its own return air — and
# correcting for it feeds back on itself.
MAX_OFFSET = 3.0


def damp(previous: float | None, reading: float, elapsed: float, tau: float) -> float:
    """An exponential moving average of the outdoor temperature.

    The step is elapsed time over a time constant, so a source that reports
    every five minutes and one that reports every thirty seconds converge on
    the same curve, and a restart after an hour's gap is not a special case.

    `tau` stands for the building's thermal mass — the same setting other
    controllers offer as "building type: light, medium, heavy" — and is what
    makes the decision take days rather than hours.

    With no history there is nothing to average, so the first reading becomes
    the average. The step is clamped to 1: Home Assistant can be off for a
    week, and a step above one would fly past the reading and oscillate.
    """
    if previous is None or tau <= 0:
        return reading
    step = min(max(elapsed, 0.0) / tau, 1.0)
    return previous + (reading - previous) * step


def in_season(
    currently: bool, value: float, limit: float, hysteresis: float, rising: bool
) -> bool:
    """Whether a season is on, entered on one edge and left on the other.

    The same idiom as `_wants_heat`: the answer depends on the answer, so a
    value sitting on the threshold cannot toggle day after day.

    `rising` says which way the season is entered. Heating is entered as the
    outdoor temperature falls; cooling as it rises.
    """
    if rising:
        return value > limit - hysteresis if currently else value > limit
    return value < limit + hysteresis if currently else value < limit


def settled(
    currently: bool,
    candidate: bool,
    pending_since: float | None,
    now: float,
    dwell: float,
) -> tuple[bool, float | None]:
    """Hold an answer until the thing disagreeing with it has lasted.

    Hysteresis stops a value chattering across a threshold; it does nothing
    about a threshold the value crosses properly twice a day. A mild autumn
    whose daily mean sits a degree above the heating limit dips below it for a
    few hours every night, however hard the average is damped — measured at
    three hours with a thirty-hour time constant — and the heating would come
    on before dawn and go away by mid-morning.

    So a change has to last. This is also the only honest way to say "cold
    weather must go on for a while before the heater is allowed": crossing a
    limit that sits close to where the average already is takes hours, not the
    days a time constant suggests, so the wait has to be a number somebody set
    rather than a side effect of a filter.

    Returns the answer to publish and what to remember: the moment the
    disagreement started, or None when there is nothing pending.
    """
    if candidate == currently:
        return currently, None
    if pending_since is None:
        return (candidate, None) if dwell <= 0 else (currently, now)
    if now - pending_since >= dwell:
        return candidate, None
    return currently, pending_since


@dataclass(frozen=True)
class RoomConfig:
    has_cooler: bool
    has_heater: bool
    cooling_strategy: str
    offset_correction: bool
    parked_setpoint: float
    cool_cold_tolerance: float
    cool_hot_tolerance: float
    cool_min_on: float
    cool_min_off: float
    heat_cold_tolerance: float
    heat_hot_tolerance: float
    heat_min_on: float
    heat_min_off: float
    valve_travel: float
    allow_ac_heat: bool
    frost_temperature: float
    frost_recovery: float
    warm_on: float
    warm_off: float
    # Whether the house is in each season. False does not mean "never": the
    # overrides below are the room's own thermometer disagreeing with a guess
    # about the weather, and the thermometer wins.
    #
    # Both default to allowed, so a room built by something that has never
    # heard of seasons is in both of them. Failing open is the rule everywhere
    # in this feature, and a default is the cheapest place to enforce it.
    heating_allowed: bool = True
    cooling_allowed: bool = True
    # How far from setpoint a room must be, out of season, before it runs
    # anyway. Well below the setpoint on purpose: a threshold near it would
    # fire on the very evenings the lockout exists to suppress.
    heat_override: float = 4.0
    cool_override: float = 4.0
    # 0.22. Every default is "as before": no floor, no window, no keep-warm.
    # Heated by Underfloor heating: the room asks it for floor heat, and the
    # loops are Underfloor heating's to drive.
    has_floor: bool = False
    # With other heat sources the air conditioner only boosts: on below
    # target - boost_start, off again at target - boost_stop.
    boost_start: float = 1.0
    boost_stop: float = 0.3
    # Seconds a window must be open before radiators and the unit pause.
    window_delay: float = 60.0
    window_pause_cooling: bool = True
    # Keep the floor asking all heating season unless the room passes target + margin.
    keep_warm: bool = False
    keep_warm_margin: float = 3.0
    # The floor's call reaches a loop only while Underfloor heating is linked;
    # until then it is no reason to ask the boiler for water.
    floor_linked: bool = True


@dataclass(frozen=True)
class Readings:
    room_temperature: float | None
    room_humidity: float | None
    cooler_temperature: float | None
    # When the first open window or door opened, or None while all are shut.
    window_open_since: float | None = None
    # A room with no sensor that follows another: whether that room calls for
    # heat, and whether it is protecting itself from frost. None: not following.
    follow_call: bool | None = None
    follow_frost: bool = False
    # The followed room's effective target, which a follower's air conditioner heats to.
    follow_target: float | None = None


@dataclass(frozen=True)
class Request:
    hvac_mode: str
    target: float | None
    target_low: float | None
    target_high: float | None


@dataclass(frozen=True)
class LoopState:
    heaters_on: bool
    heaters_changed_at: float
    cooler_on: bool
    cooler_changed_at: float
    # The floor's own call, kept apart from the radiators': an open window
    # pauses radiators at once but leaves the floor to Underfloor heating.
    floor_on: bool = False
    floor_changed_at: float = 0.0


@dataclass(frozen=True)
class CoolerCommand:
    hvac_mode: str
    target: float | None


@dataclass(frozen=True)
class Decision:
    heaters_on: bool
    cooler: CoolerCommand | None
    heat_demand: bool
    frost_active: bool
    hvac_action: str
    sensor_lost: bool
    # Seconds until a change held back by a minimum time could be made.
    # Nothing else would wake the loop at that moment.
    retry_after: float | None
    state: LoopState
    # What Underfloor heating is asked for (set_room_demand's demand).
    floor_on: bool = False
    # The air conditioner heating as a boost beside other heat sources.
    ac_boosting: bool = False
    # A window has been open past its delay: radiators and the unit are paused.
    window_paused: bool = False
    # Whether the room wants heat, before any window pause: what a room that
    # follows this one obeys.
    heat_call: bool = False
    # The radiators' share of heat_demand: they want boiler water now.
    radiator_demand: bool = False


def _switch(
    wants_on: bool,
    currently_on: bool,
    changed_at: float,
    now: float,
    min_on: float,
    min_off: float,
) -> tuple[bool, float]:
    """Apply minimum on and off times to a desired state.

    Temperature decides what we want; these decide whether we are allowed to
    act on it yet. Without them a sensor that wobbles by a tenth of a degree
    chatters a valve or short-cycles a compressor.

    Returns what to do and, when a change was refused, how long until it would
    be allowed — so the caller can come back rather than leaving the change
    waiting for whatever happens to run the loop next.
    """
    if wants_on == currently_on:
        return currently_on, 0.0
    elapsed = now - changed_at
    if currently_on and elapsed < min_on:
        return True, min_on - elapsed
    if not currently_on and elapsed < min_off:
        return False, min_off - elapsed
    return wants_on, 0.0


def _wants_heat(
    room: float, target: float, currently_on: bool, config: RoomConfig
) -> bool:
    """Hysteresis: separate tolerances, because floors overshoot far more than
    they undershoot."""
    if currently_on:
        return room < target + config.heat_hot_tolerance
    return room <= target - config.heat_cold_tolerance


def _wants_cool(
    room: float, target: float, currently_on: bool, config: RoomConfig
) -> bool:
    if currently_on:
        return room > target - config.cool_hot_tolerance
    return room >= target + config.cool_cold_tolerance


def _heat_permitted(config: RoomConfig, room: float, target: float) -> bool:
    """Whether heating may run at all, before asking whether it is wanted.

    Out of season the room's own thermometer can still overrule the weather,
    and there is deliberately no recovery band on top: a room held at the
    override floor cycles no faster than heat_min_on and heat_min_off allow,
    which is what those exist for.
    """
    if config.heating_allowed:
        return True
    return room <= target - config.heat_override


def _cool_permitted(config: RoomConfig, room: float, target: float) -> bool:
    if config.cooling_allowed:
        return True
    return room >= target + config.cool_override


def _corrected_target(target: float, readings: Readings, config: RoomConfig) -> float:
    """Aim the unit at the room rather than at its own sensor."""
    if not config.offset_correction or readings.cooler_temperature is None:
        return target
    if readings.room_temperature is None:
        return target
    offset = readings.room_temperature - readings.cooler_temperature
    offset = max(-MAX_OFFSET, min(MAX_OFFSET, offset))
    return target - offset


# A blind room's warm-through pauses for an open window as heating does, but
# frost protection needs a reading and a blind room has none: nothing else would
# heat it. So the pause lasts at most this long. A window forgotten open must not
# leave a room with no thermometer unheated indefinitely in winter.
BLIND_WINDOW_LIMIT = 2 * 3600.0


def _warm_through(on: bool, changed_at: float, now: float, config: RoomConfig) -> bool:
    """A blind duty cycle for a room whose sensor has gone.

    Deliberately slow in both directions: without a reading we cannot tell
    whether the room is at 4 degrees or 24, so this must be incapable of doing
    much harm either way while still being incapable of letting a pipe freeze.
    """
    elapsed = now - changed_at
    if on:
        return elapsed < config.warm_on
    return elapsed >= config.warm_off


def _keep_warm(config: RoomConfig, room: float, target: float) -> bool:
    """A floor kept warm all heating season, closed only above target + margin."""
    return (
        config.keep_warm
        and config.has_floor
        and config.heating_allowed
        and room <= target + config.keep_warm_margin
    )


def _wants_boost(room: float, target: float, currently_on: bool, config: RoomConfig) -> bool:
    """The air conditioner beside other heat: only when the room is clearly
    below target, and off again short of it so the main heat finishes."""
    if currently_on:
        return room < target - config.boost_stop
    return room <= target - config.boost_start


def _cool(
    config: RoomConfig,
    readings: Readings,
    target: float,
    state: LoopState,
    now: float,
) -> tuple[bool, CoolerCommand, float]:
    room = readings.room_temperature
    if config.cooling_strategy == "gated":
        on, held = _switch(
            _wants_cool(room, target, state.cooler_on, config),
            state.cooler_on,
            state.cooler_changed_at,
            now,
            config.cool_min_on,
            config.cool_min_off,
        )
        if on:
            return (
                True,
                CoolerCommand(hvac_mode="cool", target=config.parked_setpoint),
                held,
            )
        return False, CoolerCommand(hvac_mode="off", target=None), held
    return (
        True,
        CoolerCommand(hvac_mode="cool", target=_corrected_target(target, readings, config)),
        0.0,
    )


def decide(
    config: RoomConfig,
    readings: Readings,
    request: Request,
    state: LoopState,
    now: float,
) -> Decision:
    room = readings.room_temperature
    # A room with no sensor of its own that follows another is not blind: it
    # has the other room's answer.
    following = room is None and readings.follow_call is not None
    sensor_lost = room is None and not following
    has_heat = config.has_heater or config.has_floor
    heaters_on = False
    floor_on = False
    cooler: CoolerCommand | None = None
    cooler_on = False
    boosting = False
    heat_call = False
    mode = request.hvac_mode
    holds: list[float] = []

    # An open window counts once it has stayed open for the delay, so walking
    # through a door does not. Come back when the delay is up.
    since = readings.window_open_since
    window_paused = since is not None and now - since >= config.window_delay
    if since is not None and not window_paused:
        holds.append(config.window_delay - (now - since))

    def heater_switch(wants: bool) -> bool:
        if window_paused:
            # Paused at once, minimum run or not: the window is the reason.
            return False
        on, held = _switch(
            wants, state.heaters_on, state.heaters_changed_at, now,
            config.heat_min_on, config.heat_min_off,
        )
        holds.append(held)
        return on

    def floor_switch(wants: bool) -> bool:
        # Never paused here: Underfloor heating is told about the window at
        # once and applies its own, longer delay.
        on, held = _switch(
            wants, state.floor_on, state.floor_changed_at, now,
            config.heat_min_on, config.heat_min_off,
        )
        holds.append(held)
        return on

    if following:
        wants = bool(readings.follow_call) if mode in ("heat", "heat_cool") else readings.follow_frost
        heat_call = wants
        if config.has_heater:
            if readings.follow_frost and window_paused:
                heaters_on, held = _switch(
                    True, state.heaters_on, state.heaters_changed_at, now,
                    config.heat_min_on, config.heat_min_off,
                )
                holds.append(held)
            else:
                heaters_on = heater_switch(wants)
        if config.has_floor:
            floor_on = floor_switch(wants)
        if mode in ("dry", "fan_only") and config.has_cooler:
            cooler = CoolerCommand(hvac_mode=mode, target=None)
        elif mode != "cool" and config.has_cooler and (config.allow_ac_heat or not has_heat):
            # The unit heats with the followed room: its heater when nothing else
            # heats this room, beside radiators or a floor only when allowed. It
            # heats to that room's target, or (frost) just clear of frost.
            if window_paused and not readings.follow_frost:
                cooler_on = False
            else:
                cooler_on, held = _switch(
                    wants, state.cooler_on, state.cooler_changed_at, now,
                    config.cool_min_on, config.cool_min_off,
                )
                holds.append(held)
            frost_target = config.frost_temperature + config.frost_recovery
            ac_target = readings.follow_target if readings.follow_target is not None and mode != "off" else frost_target
            cooler = (CoolerCommand(hvac_mode="heat", target=ac_target) if cooler_on
                      else CoolerCommand(hvac_mode="off", target=None))
            boosting = cooler_on and has_heat

    elif mode in ("dry", "fan_only") and config.has_cooler:
        cooler = CoolerCommand(hvac_mode=mode, target=None)

    elif mode == "heat" and room is not None:
        target = request.target if request.target is not None else 21.0
        permitted = _heat_permitted(config, room, target)
        wants = _wants_heat(room, target, state.heaters_on, config) and permitted
        wants_floor = _wants_heat(room, target, state.floor_on, config) and permitted
        heat_call = wants or (config.has_floor and wants_floor)
        if config.has_cooler and config.allow_ac_heat:
            if has_heat:
                # Beside radiators or a floor the unit is a boost, not the heater.
                ac_wants = permitted and _wants_boost(room, target, state.cooler_on, config)
            else:
                # Nothing else heats the room: the unit is its heater.
                ac_wants = wants
            if window_paused:
                cooler_on = False
            else:
                cooler_on, held = _switch(
                    ac_wants,
                    state.cooler_on,
                    state.cooler_changed_at,
                    now,
                    config.cool_min_on,
                    config.cool_min_off,
                )
                holds.append(held)
            cooler = (
                CoolerCommand(hvac_mode="heat", target=target)
                if cooler_on
                else CoolerCommand(hvac_mode="off", target=None)
            )
            boosting = cooler_on and has_heat
        if config.has_heater:
            heaters_on = heater_switch(wants)
        if config.has_floor:
            floor_on = floor_switch(wants_floor or _keep_warm(config, room, target))

    elif mode == "cool" and config.has_cooler and room is not None:
        target = request.target if request.target is not None else 24.0
        if window_paused and config.window_pause_cooling:
            cooler_on = False
        elif _cool_permitted(config, room, target):
            cooler_on, cooler, held = _cool(config, readings, target, state, now)
            holds.append(held)

    elif mode == "heat_cool" and room is not None:
        low = request.target_low if request.target_low is not None else 20.0
        high = request.target_high if request.target_high is not None else 25.0
        # Below the low setpoint we heat, above the high one we cool, and
        # between them neither runs — so the two can never oppose each other.
        permitted = _heat_permitted(config, room, low)
        heat_call = (
            config.has_heater
            and _wants_heat(room, low, state.heaters_on, config)
            and permitted
        )
        wants_floor = config.has_floor and _wants_heat(room, low, state.floor_on, config) and permitted
        if heat_call:
            heaters_on = heater_switch(True)
        if config.has_floor:
            floor_on = floor_switch(wants_floor or _keep_warm(config, room, low))
        heat_call = heat_call or wants_floor
        if (
            not heat_call
            and config.has_cooler
            and _wants_cool(room, high, state.cooler_on, config)
            and _cool_permitted(config, room, high)
            and not (window_paused and config.window_pause_cooling)
        ):
            cooler_on, cooler, held = _cool(config, readings, high, state, now)
            holds.append(held)

    # Applies whatever the mode is, including off. Frost protection overrides
    # off when the room can be measured; this stands in for it when the room
    # cannot be, so excluding off would leave the very case it exists for
    # uncovered — a room switched off in January with a dead sensor.
    # The blind duty cycle is a frost proxy, so it follows the heating season.
    # With no reading the override cannot rescue it either, which is the honest
    # consequence of having no thermometer.
    if sensor_lost and has_heat and config.heating_allowed:
        if config.has_heater:
            warm = _warm_through(state.heaters_on, state.heaters_changed_at, now, config)
        else:
            warm = _warm_through(state.floor_on, state.floor_changed_at, now, config)
        if config.has_heater:
            # An open window pauses the radiators, as in normal heating, for up to
            # BLIND_WINDOW_LIMIT; the floor is left to Underfloor heating's own delay.
            blind_pause = window_paused and now - since < BLIND_WINDOW_LIMIT
            if blind_pause:
                holds.append(since + BLIND_WINDOW_LIMIT - now)
            heaters_on = warm and not blind_pause
        if config.has_floor:
            floor_on = warm

    # Frost protection overrides intent, which is the point of it: a
    # thermostat switched off must not be able to freeze a pipe. It applies in
    # every mode, open window or not, and only a room with a heater or a floor
    # can be protected.
    frost_active = False
    if has_heat and room is not None:
        release = config.frost_temperature + config.frost_recovery
        below = room < config.frost_temperature
        recovering = (state.heaters_on or state.floor_on) and room < release
        if below or recovering:
            frost_active = True
            heaters_on = heaters_on or config.has_heater
            floor_on = floor_on or config.has_floor

    if config.has_cooler and cooler is None:
        cooler = CoolerCommand(hvac_mode="off", target=None)

    changed_at = now if heaters_on != state.heaters_on else state.heaters_changed_at
    floor_changed_at = now if floor_on != state.floor_on else state.floor_changed_at
    cooler_changed_at = (
        now if cooler_on != state.cooler_on else state.cooler_changed_at
    )
    next_state = replace(
        state,
        heaters_on=heaters_on,
        heaters_changed_at=changed_at,
        cooler_on=cooler_on,
        cooler_changed_at=cooler_changed_at,
        floor_on=floor_on,
        floor_changed_at=floor_changed_at,
    )

    # Demand means the valve has had time to physically open, not that its
    # switch was energised. The floor's loops are Underfloor heating's, which
    # times its own actuators.
    radiator_demand = heaters_on and (now - changed_at) >= config.valve_travel
    demand = radiator_demand or (floor_on and config.floor_linked)

    if frost_active:
        action = ACTION_HEATING
    elif mode == "off":
        action = ACTION_OFF
    elif mode == "dry":
        action = ACTION_DRYING
    elif mode == "fan_only":
        action = ACTION_FAN
    elif heaters_on or floor_on or (cooler is not None and cooler.hvac_mode == "heat"):
        action = ACTION_HEATING
    elif cooler_on and cooler is not None and cooler.hvac_mode == "cool":
        action = ACTION_COOLING
    else:
        action = ACTION_IDLE

    return Decision(
        heaters_on=heaters_on,
        cooler=cooler,
        heat_demand=demand,
        frost_active=frost_active,
        hvac_action=action,
        sensor_lost=sensor_lost,
        # The soonest release, so a change is not left waiting past it.
        retry_after=min((h for h in holds if h > 0), default=None),
        state=next_state,
        floor_on=floor_on,
        ac_boosting=boosting,
        window_paused=window_paused,
        heat_call=heat_call or frost_active,
        radiator_demand=radiator_demand,
    )
