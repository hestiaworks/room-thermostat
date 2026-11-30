"""The records the page edits, and what makes one invalid."""

from custom_components.room_thermostat.const import CONTROLS
from custom_components.room_thermostat.model import House, Room, room_problems


def test_a_room_keeps_the_defaults_it_was_not_given():
    room = Room.from_dict({"id": "abc", "name": "Bedroom",
                           "temperature_sensor": "sensor.bedroom"})
    assert room.cooling_strategy == "passthrough"
    assert room.frost_temperature == 5.0
    assert room.heaters == ()


def test_a_room_survives_a_round_trip():
    data = {"id": "abc", "name": "Bedroom",
            "temperature_sensor": "sensor.bedroom",
            "heaters": ["switch.radiator"], "cooling_strategy": "gated"}
    assert Room.from_dict(Room.from_dict(data).to_dict()) == Room.from_dict(data)


def test_a_key_this_version_has_never_heard_of_is_ignored():
    """A record written by a later version, or a page sending something new,
    is not worth failing a house over."""
    room = Room.from_dict({"id": "abc", "name": "Bedroom", "moon_phase": "waxing"})
    assert room.id == "abc"


def test_the_house_carries_the_season_defaults():
    house = House.from_dict({})
    assert house.outdoor_sensor is None
    assert house.damping_hours == 30.0
    assert house.season_dwell_hours == 6.0
    assert house.heat_limit == 16.0
    assert house.cool_limit == 15.0
    assert house.heat_override == 4.0


def test_a_room_needs_a_temperature_sensor():
    problems = room_problems({"name": "Bedroom"}, own_entity_ids=set())
    assert problems == {"temperature_sensor": "required"}


def test_a_room_that_can_neither_heat_nor_cool_is_a_thermometer():
    problems = room_problems(
        {"name": "Bedroom", "temperature_sensor": "sensor.bedroom"},
        own_entity_ids=set(),
    )
    assert problems == {"base": "no_devices"}


def test_a_room_may_not_drive_one_of_our_own_entities():
    """A room driving one of these would drive itself, and the loop is not
    visible from the page."""
    problems = room_problems(
        {"name": "Bedroom", "temperature_sensor": "sensor.bedroom",
         "cooler": "climate.bedroom"},
        own_entity_ids={"climate.bedroom"},
    )
    assert problems == {"cooler": "own_entity"}


def test_a_room_needs_a_name():
    problems = room_problems(
        {"temperature_sensor": "sensor.bedroom", "heaters": ["switch.rad"]},
        own_entity_ids=set(),
    )
    assert problems == {"name": "required"}


def test_a_name_of_only_spaces_is_not_a_name():
    problems = room_problems(
        {"name": "   ", "temperature_sensor": "sensor.bedroom",
         "heaters": ["switch.rad"]},
        own_entity_ids=set(),
    )
    assert problems == {"name": "required"}


def test_a_complete_room_has_no_problems():
    assert room_problems(
        {"name": "Bedroom", "temperature_sensor": "sensor.bedroom",
         "heaters": ["switch.radiator"]},
        own_entity_ids=set(),
    ) == {}


def test_a_source_written_as_null_falls_back_to_none_of_them():
    """A room's form wrote every source key, including the ones left empty, so
    a real room has heaters: null rather than no heaters key at all. Carrying
    the null through makes a record that cannot be written back out."""
    room = Room.from_dict(
        {"id": "abc", "name": "Living Room", "heaters": None,
         "inverted_heaters": None, "visible_controls": None}
    )
    assert room.heaters == ()
    assert room.inverted_heaters == ()
    assert room.visible_controls == CONTROLS
    assert room.to_dict()["heaters"] == []


# --- 0.22 -------------------------------------------------------------------

from custom_components.room_thermostat.model import room_refusal  # noqa: E402

BASE = {"name": "Bedroom", "temperature_sensor": "sensor.bedroom", "heaters": ["switch.radiator"]}


def refuse(data: dict, **kw):
    return room_refusal({**BASE, **data}, own_entity_ids=set(), **kw)


def test_the_new_options_default_to_todays_behaviour():
    room = Room.from_dict({"id": "abc", "name": "Bedroom", "temperature_sensor": "sensor.bedroom"})
    assert room.extra_sensors == ()
    assert room.stale_minutes == 90.0
    assert room.windows == ()
    assert room.window_delay_min == 1.0
    assert room.window_pause_cooling is True
    assert room.boost_start == 1.0
    assert room.boost_stop == 0.3
    assert room.floor is False
    assert room.keep_warm is False
    assert room.keep_warm_margin == 3.0
    assert room.follow is None
    assert room.towel_rail is False


def test_the_new_lists_survive_a_round_trip():
    data = {"id": "abc", "name": "Bedroom", "temperature_sensor": "sensor.a",
            "extra_sensors": ["sensor.b"], "windows": ["binary_sensor.window"]}
    room = Room.from_dict(data)
    assert room.extra_sensors == ("sensor.b",)
    assert room.to_dict()["windows"] == ["binary_sensor.window"]
    assert Room.from_dict(room.to_dict()) == room


def test_a_floor_room_counts_as_heatable():
    assert room_problems({"name": "Bathroom", "temperature_sensor": "sensor.bath", "floor": True},
                         own_entity_ids=set()) == {}


def test_a_towel_rail_alone_does_not_make_a_room_heatable():
    """It is never controlled."""
    assert room_problems({"name": "Bathroom", "temperature_sensor": "sensor.bath", "towel_rail": True},
                         own_entity_ids=set()) == {"base": "no_devices"}


def test_a_room_that_follows_another_needs_no_sensor():
    rooms = {"lead": Room(id="lead", name="Living", temperature_sensor="sensor.living")}
    assert refuse({"temperature_sensor": None, "follow": "lead"}, rooms=rooms, room_id="hall") is None


def test_a_room_cannot_follow_itself_or_a_room_that_does_not_exist():
    rooms = {"hall": Room(id="hall", name="Hall"),
             "lead": Room(id="lead", name="Living", temperature_sensor="sensor.living")}
    assert refuse({"temperature_sensor": None, "follow": "hall"}, rooms=rooms, room_id="hall")[0] == "follow"
    assert refuse({"temperature_sensor": None, "follow": "gone"}, rooms=rooms, room_id="hall")[0] == "follow"


def test_a_room_cannot_follow_a_room_with_no_sensor():
    rooms = {"other": Room(id="other", name="Store", follow="lead")}
    assert refuse({"temperature_sensor": None, "follow": "other"}, rooms=rooms, room_id="hall")[0] == "follow"


def test_a_room_with_a_sensor_does_not_follow():
    rooms = {"lead": Room(id="lead", name="Living", temperature_sensor="sensor.living")}
    field, words = refuse({"follow": "lead"}, rooms=rooms, room_id="hall")
    assert field == "follow"
    assert words.endswith(".")


def test_the_new_numbers_are_checked():
    assert refuse({"stale_minutes": 2})[0] == "stale_minutes"
    assert refuse({"window_delay_min": -1})[0] == "window_delay_min"
    assert refuse({"boost_start": 9})[0] == "boost_start"
    assert refuse({"keep_warm_margin": 0})[0] == "keep_warm_margin"
    assert refuse({"stale_minutes": 60, "window_delay_min": 2, "boost_start": 1.5,
                   "boost_stop": 0.5, "keep_warm_margin": 2}) is None


def test_the_boost_stops_before_it_starts():
    field, words = refuse({"boost_start": 0.5, "boost_stop": 0.5})
    assert field == "boost_stop"
    assert "below" in words


def test_the_new_switches_must_be_on_or_off():
    for key in ("window_pause_cooling", "floor", "keep_warm", "towel_rail"):
        assert refuse({key: "yes"})[0] == key


def test_sensors_and_windows_are_entity_lists_without_repeats():
    assert refuse({"extra_sensors": "sensor.b"})[0] == "extra_sensors"
    assert refuse({"extra_sensors": ["sensor.bedroom"]})[0] == "extra_sensors"
    assert refuse({"extra_sensors": ["sensor.b", "sensor.b"]})[0] == "extra_sensors"
    assert refuse({"windows": ["not an entity"]})[0] == "windows"
    assert refuse({"windows": ["binary_sensor.a", "binary_sensor.a"]})[0] == "windows"
    assert refuse({"extra_sensors": ["sensor.b"], "windows": ["binary_sensor.a"]}) is None


def test_the_forecast_is_off_and_only_suggests_by_default():
    from custom_components.room_thermostat.model import House

    house = House.from_dict({"mode": "schedule"})
    assert (house.forecast_enabled, house.forecast_early_start, house.forecast_boiler_flow) == (False, "suggest", "suggest")
    assert House.from_dict(house.to_dict()) == house


def test_the_forecast_settings_are_checked():
    from custom_components.room_thermostat.model import forecast_refusal, house_refusal

    assert forecast_refusal({"enabled": True, "early_start": "act", "boiler_flow": "suggest"}) is None
    assert forecast_refusal({"enabled": "yes"})[0] == "enabled"
    assert forecast_refusal({"early_start": "sometimes"})[0] == "early_start"
    assert forecast_refusal({"boiler_flow": None})[0] == "boiler_flow"
    # The house record's own names are checked the same way when the house is saved.
    assert house_refusal({"forecast_boiler_flow": "always"})[0] == "forecast_boiler_flow"
    assert house_refusal({"forecast_enabled": 1})[0] == "forecast_enabled"


# --- 0.24: rooms from Home Assistant areas -----------------------------------------------------

from custom_components.room_thermostat.model import room_refusal, suggest_areas  # noqa: E402

AREAS = {"living_room": "Living Room", "kitchen": "Kitchen", "bedroom": "Bedroom", "office": "Office"}
GOOD = {"name": "Bedroom", "temperature_sensor": "sensor.bedroom", "heaters": ["switch.r"]}


def test_a_room_has_no_areas_until_given_some_and_keeps_them_in_order():
    assert Room.from_dict({"id": "a"}).areas == ()
    room = Room.from_dict({"id": "a", "areas": ["living_room", "kitchen"]})
    assert room.areas == ("living_room", "kitchen")
    assert room.to_dict()["areas"] == ["living_room", "kitchen"]
    assert Room.from_dict({"id": "a", "areas": None}).areas == ()


def test_an_area_home_assistant_does_not_have_is_refused():
    field, words = room_refusal({**GOOD, "areas": ["attic"]}, own_entity_ids=set(), known_areas=AREAS)
    assert field == "areas"
    assert "Home Assistant" in words


def test_an_area_belongs_to_one_room_only():
    rooms = {"lr": Room.from_dict({"id": "lr", "name": "Living room / kitchen", "areas": ["living_room", "kitchen"]})}
    field, words = room_refusal({**GOOD, "areas": ["bedroom", "kitchen"]}, own_entity_ids=set(),
                                rooms=rooms, known_areas=AREAS)
    assert field == "areas"
    assert "Kitchen is already in Living room / kitchen" in words
    # The room's own areas are its own.
    assert room_refusal({**GOOD, "areas": ["kitchen"]}, own_entity_ids=set(), rooms=rooms,
                        room_id="lr", known_areas=AREAS) is None


def test_areas_are_a_list_of_distinct_ids():
    for bad in ("bedroom", ["bedroom", "bedroom"], [3]):
        assert room_refusal({**GOOD, "areas": bad}, own_entity_ids=set(), known_areas=AREAS)[0] == "areas"
    assert room_refusal({**GOOD, "areas": []}, own_entity_ids=set(), known_areas=AREAS) is None
    # Without the registry to hand, only the shape is judged.
    assert room_refusal({**GOOD, "areas": ["attic"]}, own_entity_ids=set()) is None


def _room(id_, name, areas=(), sensor=None):
    return Room.from_dict({"id": id_, "name": name, "areas": list(areas), "temperature_sensor": sensor})


def test_a_room_named_after_an_area_is_suggested_that_area():
    rooms = [_room("b", "Bedroom Thermostat"), _room("o", "office")]
    assert suggest_areas(rooms, AREAS, {}) == {"b": ["bedroom"], "o": ["office"]}


def test_the_area_holding_the_rooms_sensor_is_suggested():
    rooms = [_room("x", "Upstairs", sensor="sensor.x")]
    assert suggest_areas(rooms, AREAS, {"sensor.x": "office"}) == {"x": ["office"]}


def test_a_room_named_for_several_areas_is_suggested_each():
    rooms = [_room("lr", "Living room / kitchen")]
    assert suggest_areas(rooms, AREAS, {}) == {"lr": ["living_room", "kitchen"]}


def test_no_suggestion_for_a_room_with_areas_or_an_area_already_taken():
    rooms = [_room("b", "Bedroom", areas=["office"]), _room("c", "Office Thermostat"),
             _room("d", "Bedroom Thermostat", sensor="sensor.d")]
    # Office is the first room's, so neither the name nor the sensor can suggest it.
    assert suggest_areas(rooms, AREAS, {"sensor.d": "office"}) == {"d": ["bedroom"]}


def test_an_area_is_suggested_to_one_room_only():
    rooms = [_room("a", "Bedroom"), _room("b", "Bedroom Thermostat")]
    assert suggest_areas(rooms, AREAS, {}) == {"a": ["bedroom"]}
