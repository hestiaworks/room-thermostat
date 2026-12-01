"""House · History, Room · History and House · Weather, read back from the recorder."""

from datetime import timedelta

import pytest
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.room_thermostat.const import CONF_ENTRY_TYPE, DOMAIN, ENTRY_HUB
from custom_components.room_thermostat.days import row_from_statistics, row_from_states



pytestmark = pytest.mark.usefixtures("socket_enabled")


class _Connection:
    """What a command answers into, without a websocket: the clock moves hours
    in these tests, and a real connection's login would expire under it."""

    user = type("Admin", (), {"is_admin": True})()

    def __init__(self):
        self.result = self.error = None

    def send_result(self, _id, result):
        self.result = result

    def send_error(self, _id, code, message):
        self.error = {"code": code, "message": message}


async def _ask(hass, **msg):
    from custom_components.room_thermostat import history_ws

    handler = {
        "room_thermostat/house_history": history_ws.ws_house_history,
        "room_thermostat/room_history": history_ws.ws_room_history,
        "room_thermostat/weather": history_ws.ws_weather,
    }[msg["type"]]
    while hasattr(handler, "__wrapped__"):
        handler = handler.__wrapped__
    conn = _Connection()
    await handler(hass, conn, {"id": 1, **msg})
    return conn

H = 3600.0


# ---- a day, summed up (pure) ----------------------------------------------------------------------


SRC = {
    "outdoor": "sensor.outside", "weather": "weather.home",
    "rooms": {"bed": {"name": "Bedroom", "climate": "climate.bed", "sensor": "sensor.bed",
                      "humidity": None, "demand": "sensor.bed_demand"}},
}


def test_a_day_from_states_has_the_weather_and_each_rooms_figures():
    states = {
        "sensor.outside": [(0, "2.0", {}), (12 * H, "6.0", {})],
        "weather.home": [(0, "cloudy", {"temperature": 99, "wind_speed": 36.0, "wind_speed_unit": "km/h",
                                        "cloud_coverage": 80})],
        "climate.bed": [
            (0, "heat", {"current_temperature": 19.5, "temperature": 21.0, "hvac_action": "heating", "heating_season": True}),
            (6 * H, "heat", {"current_temperature": 21.0, "temperature": 21.0, "hvac_action": "idle", "heating_season": True}),
        ],
    }
    row = row_from_states("2026-11-29", 0, 24 * H, SRC, states)
    # The outdoor sensor gives the temperature; the weather entity only wind and cloud.
    assert (row["out"], row["out_min"], row["out_max"], row["wind"], row["cloud"]) == (4.0, 2.0, 6.0, 10.0, 80)
    bed = row["rooms"]["bed"]
    assert (bed["cold"], bed["warm"], bed["ran"], bed["below"], bed["below_kh"]) == (19.5, 21.0, 6.0, 6.0, 9.0)
    assert row["source"] == "states"


def test_a_day_from_statistics_leaves_what_statistics_cannot_say_empty():
    stats = {
        "sensor.outside": [{"start": h * H, "mean": 3.0, "min": 1.0, "max": 5.0} for h in range(24)],
        "sensor.bed": [{"start": h * H, "mean": 20.0, "min": 19.0 + h / 100, "max": 21.0} for h in range(24)],
        "sensor.bed_demand": [{"start": h * H, "mean": 0.5} for h in range(24)],
    }
    row = row_from_statistics("2026-09-01", 0, 24 * H, SRC, stats)
    assert (row["out"], row["out_min"], row["out_max"], row["wind"], row["cloud"]) == (3.0, 1.0, 5.0, None, None)
    bed = row["rooms"]["bed"]
    assert (bed["cold"], bed["warm"], bed["mean"], bed["ran"]) == (19.0, 21.0, 20.0, 12.0)
    assert (bed["below"], bed["cooled"]) == (None, None)


# ---- the commands, against a real recorder ----------------------------------------------------------


async def _house(hass):
    entry = MockConfigEntry(domain=DOMAIN, title="Room Thermostat", data={CONF_ENTRY_TYPE: ENTRY_HUB})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    store = hass.data[DOMAIN]["store"]
    await store.async_update_house({"outdoor_sensor": "weather.home"})
    await store.async_add_room({
        "name": "Bedroom", "temperature_sensor": "sensor.bedroom_temperature",
        "humidity_sensor": "sensor.bedroom_humidity", "heaters": ["switch.bedroom_radiator"]})
    await hass.async_block_till_done()
    return store.rooms[0].id


def _weather(hass, temp, wind=18.0, cloud=90):
    hass.states.async_set("weather.home", "cloudy", {
        "temperature": temp, "temperature_unit": "°C", "wind_speed": wind, "wind_speed_unit": "km/h",
        "cloud_coverage": cloud, "attribution": "Weather forecast from met.no"})


async def _record(hass, freezer):
    """Six hours of a bedroom: 19 °C, then 21.5, then 20; humid for four hours."""
    from pytest_homeassistant_custom_component.components.recorder.common import async_wait_recording_done

    hass.states.async_set("sensor.bedroom_temperature", "19.0")
    hass.states.async_set("sensor.bedroom_humidity", "50")
    hass.states.async_set("switch.bedroom_radiator", "off")
    _weather(hass, 2.0)
    room_id = await _house(hass)
    await async_wait_recording_done(hass)
    for temp, hum in (("21.5", "75"), ("20.0", "76"), ("20.1", "55")):
        freezer.tick(timedelta(hours=2))
        hass.states.async_set("sensor.bedroom_temperature", temp)
        hass.states.async_set("sensor.bedroom_humidity", hum)
        await hass.async_block_till_done()
        await async_wait_recording_done(hass)
    return room_id


@pytest.mark.recorder
async def test_house_history_has_every_room_and_a_table_with_coldest_and_warmest(hass, freezer):
    room_id = await _record(hass, freezer)
    conn = await _ask(hass, type="room_thermostat/house_history", span="24h", compare="previous")
    assert conn.error is None, conn.error
    result = conn.result
    assert result["buckets"] == 96
    assert [r["id"] for r in result["rooms"]] == [room_id]
    assert any(v is not None for v in result["rooms"][0]["points"])
    assert any(v is not None for v in result["outdoor"])
    row = result["table"]["rooms"][room_id]
    assert (row["cold"], row["warm"], row["swing"]) == (19.0, 21.5, 2.5)
    assert result["table"]["source"] == "states"
    # The day before was not recorded: no figures, not zeroes.
    assert result["compare"]["kind"] == "previous"
    assert result["compare"]["rooms"][room_id]["cold"] is None


@pytest.mark.recorder
async def test_a_custom_range_must_start_before_it_ends(hass):
    await _house(hass)
    now = dt_util.utcnow().timestamp()
    conn = await _ask(hass, type="room_thermostat/house_history", span="custom", start=now, end=now - 10)
    assert conn.error["code"] == "invalid:start"
    # Nothing older than the day log keeps.
    conn = await _ask(hass, type="room_thermostat/house_history", span="custom", start=now - 401 * 86400, end=now)
    assert conn.error["code"] == "invalid:start"


@pytest.mark.recorder
async def test_room_history_has_the_lines_the_figures_and_a_humid_spell(hass, freezer):
    room_id = await _record(hass, freezer)
    conn = await _ask(hass, type="room_thermostat/room_history", room_id=room_id, span="24h")
    assert conn.error is None, conn.error
    result = conn.result
    assert any(v is not None for v in result["temp"])
    assert any(v is not None for v in result["humidity"])
    assert (result["figures"]["cold"], result["figures"]["warm"]) == (19.0, 21.5)
    assert [lane["kind"] for lane in result["lanes"]] == ["radiator"]
    [note] = result["humidity_notes"]
    assert note["kind"] == "wet" and note["to"] - note["from"] == pytest.approx(4 * H, abs=60)
    assert set(result["rates"]) == {"heat", "cool", "over"}


@pytest.mark.recorder
@pytest.mark.parametrize("span", ["24h", "7d"])
async def test_the_outside_line_holds_a_weather_entitys_temperature_until_it_changes(hass, freezer, span):
    """A weather entity reports its temperature once or twice an hour, and over
    more than two days it has no statistics at all. The outside line is what it
    said, held until it said something else — from its first reading six hours
    ago to now, without gaps — on Room · History and House · History alike."""
    room_id = await _record(hass, freezer)
    held = int(6 * H / ({"24h": 86400, "7d": 604800}[span] / {"24h": 96, "7d": 168}[span]))
    for msg in ({"type": "room_thermostat/room_history", "room_id": room_id},
                {"type": "room_thermostat/house_history"}):
        conn = await _ask(hass, span=span, **msg)
        assert conn.error is None, conn.error
        outdoor = conn.result["outdoor"]
        known = [v for v in outdoor if v is not None]
        assert len(known) >= held - 1, (msg["type"], len(known), held)
        assert set(known) == {2.0}
        # One stretch: nothing missing between the first reading and now.
        first = next(i for i, v in enumerate(outdoor) if v is not None)
        assert all(v is not None for v in outdoor[first:]), msg["type"]


@pytest.mark.recorder
async def test_an_unknown_room_has_no_history(hass):
    await _house(hass)
    conn = await _ask(hass, type="room_thermostat/room_history", room_id="nope", span="24h")
    assert conn.error["code"] == "not_found"


@pytest.mark.recorder
async def test_weather_has_a_row_per_day_with_today_read_live(hass, freezer):
    await _record(hass, freezer)
    conn = await _ask(hass, type="room_thermostat/weather", span="7d")
    assert conn.error is None, conn.error
    result = conn.result
    assert len(result["days"]) == 7
    today = result["days"][-1]
    assert today["known"] and today["today"]
    assert today["out"] == 2.0 and today["wind"] == 5.0 and today["cloud"] == 90
    assert today["inside"] is not None
    # A week with no whole heating days says how many it has, not a number it made up.
    assert result["effects"]["per_degree"] is None
    assert result["source"]["met_no"] is True
    assert [r["name"] for r in result["rooms"]] == ["Bedroom"]


@pytest.mark.recorder
async def test_the_day_log_keeps_yesterday_once_the_recorder_has_it(hass, freezer):
    from pytest_homeassistant_custom_component.components.recorder.common import async_wait_recording_done

    freezer.move_to(dt_util.start_of_local_day() - timedelta(hours=20))  # yesterday, 04:00
    await _record(hass, freezer)
    freezer.move_to(dt_util.start_of_local_day() + timedelta(days=1, hours=1))  # today, 01:00
    hass.states.async_set("sensor.bedroom_temperature", "20.2")
    await async_wait_recording_done(hass)
    log = hass.data[DOMAIN]["days"]
    # The start-up catch-up may still be running; let it finish first.
    await hass.async_block_till_done(wait_background_tasks=True)
    await log.async_catch_up()
    yesterday = dt_util.now().date() - timedelta(days=1)
    [row] = log.rows(yesterday, yesterday)
    assert row["source"] == "states"
    assert row["out"] == 2.0
    [bed] = row["rooms"].values()
    assert (bed["cold"], bed["warm"]) == (19.0, 21.5)
    # Once kept, a day is not read again.
    assert await log.async_catch_up() == 0


def test_a_day_from_statistics_reads_every_sensor_of_a_room():
    src = {"outdoor": None, "weather": None, "rooms": {"bed": {
        "name": "Bedroom", "climate": "climate.bed", "sensor": "sensor.a", "sensors": ["sensor.a", "sensor.b"],
        "humidity": None, "demand": None}}}
    stats = {
        "sensor.a": [{"start": h * H, "mean": 20.0, "min": 19.0, "max": 21.0} for h in range(24)],
        "sensor.b": [{"start": h * H, "mean": 22.0, "min": 18.0, "max": 23.0} for h in range(24)],
    }
    bed = row_from_statistics("2026-09-01", 0, 24 * H, src, stats)["rooms"]["bed"]
    assert (bed["cold"], bed["warm"], bed["mean"], bed["covered"]) == (18.0, 23.0, 21.0, 24.0)


@pytest.mark.recorder
async def test_the_day_log_does_not_ask_again_for_days_it_found_empty(hass, monkeypatch):
    from custom_components.room_thermostat import days

    await _house(hass)
    await hass.async_block_till_done(wait_background_tasks=True)
    log = hass.data[DOMAIN]["days"]
    asked = []

    async def rough(_hass, _store, wanted):
        asked.append(len(wanted))
        return {}

    async def exact(_hass, _store, wanted, until=None):
        return {}

    monkeypatch.setattr(days, "async_rows_from_statistics", rough)
    monkeypatch.setattr(days, "async_rows_from_states", exact)
    await log.async_catch_up()
    await log.async_catch_up()
    assert len(asked) == 1


# ---- 0.23: custom ranges and comparisons on Room · History and House · Weather ------------------------------


@pytest.mark.recorder
async def test_room_history_takes_a_custom_range(hass, freezer):
    room_id = await _record(hass, freezer)
    now = dt_util.utcnow().timestamp()
    conn = await _ask(hass, type="room_thermostat/room_history", room_id=room_id, span="custom",
                      start=now - 6 * H, end=now + 3 * H)
    assert conn.error is None, conn.error
    result = conn.result
    # The end is capped at now; up to two days is drawn in 96 buckets.
    assert (result["start"], result["end"], result["buckets"]) == (now - 6 * H, now, 96)
    assert (result["figures"]["cold"], result["figures"]["warm"]) == (19.0, 21.5)
    assert result["compare"] is None


@pytest.mark.recorder
async def test_room_history_refuses_a_custom_range_it_cannot_draw(hass):
    room_id = await _house(hass)
    now = dt_util.utcnow().timestamp()
    for start, end in ((now, now - 10), (now - 1800, now), (now - 401 * 86400, now), (None, now)):
        msg = {"start": start, "end": end} if start is not None else {"end": end}
        conn = await _ask(hass, type="room_thermostat/room_history", room_id=room_id, span="custom", **msg)
        assert conn.error["code"] == "invalid:start", (start, end)


@pytest.mark.recorder
async def test_room_history_compares_with_the_period_before(hass, freezer):
    room_id = await _record(hass, freezer)
    now = dt_util.utcnow().timestamp()
    conn = await _ask(hass, type="room_thermostat/room_history", room_id=room_id, span="custom",
                      start=now - 3.5 * H, end=now, compare="previous")
    assert conn.error is None, conn.error
    compare = conn.result["compare"]
    assert (compare["kind"], compare["start"], compare["end"]) == ("previous", now - 7 * H, now - 3.5 * H)
    assert len(compare["temp"]) == conn.result["buckets"]
    # The three and a half hours before: 19 °C from the first reading, then 21.5 two hours in.
    assert (compare["figures"]["cold"], compare["figures"]["warm"]) == (19.0, 21.5)
    assert set(compare) >= {"target", "humidity", "outdoor", "heating", "figures"}
    # Last year was not recorded: nothing, not zeroes.
    conn = await _ask(hass, type="room_thermostat/room_history", room_id=room_id, span="24h", compare="last_year")
    assert conn.result["compare"]["kind"] == "last_year"
    assert all(v is None for v in conn.result["compare"]["temp"])


@pytest.mark.recorder
async def test_weather_takes_a_custom_range_of_whole_days(hass, freezer):
    await _record(hass, freezer)
    now = dt_util.utcnow().timestamp()
    today = dt_util.now().date()
    start = dt_util.start_of_local_day(today - timedelta(days=2)).timestamp() + 5 * H
    conn = await _ask(hass, type="room_thermostat/weather", span="custom", start=start, end=now)
    assert conn.error is None, conn.error
    days = conn.result["days"]
    assert [d["date"] for d in days] == [(today - timedelta(days=n)).isoformat() for n in (2, 1, 0)]
    assert days[-1]["today"] is True
    conn = await _ask(hass, type="room_thermostat/weather", span="custom", start=now - 401 * 86400, end=now)
    assert conn.error["code"] == "invalid:start"


@pytest.mark.recorder
async def test_house_history_compare_has_the_earlier_periods_lines(hass, freezer):
    room_id = await _record(hass, freezer)
    now = dt_util.utcnow().timestamp()
    conn = await _ask(hass, type="room_thermostat/house_history", span="custom",
                      start=now - 3.5 * H, end=now, compare="previous")
    assert conn.error is None, conn.error
    result, compare = conn.result, conn.result["compare"]
    assert (compare["start"], compare["end"]) == (now - 7 * H, now - 3.5 * H)
    # Room id to one value per bucket, as many buckets as the main lines.
    assert set(compare["series"]) == {room_id}
    assert len(compare["series"][room_id]) == result["buckets"] == len(compare["outdoor"])
    known = [v for v in compare["series"][room_id] if v is not None]
    assert known and set(known) <= {19.0, 21.5}
    # The outside held at what the weather entity said.
    assert {v for v in compare["outdoor"] if v is not None} == {2.0}
    # No comparison asked: none sent.
    conn = await _ask(hass, type="room_thermostat/house_history", span="24h")
    assert conn.result["compare"] is None


# ---- 0.24.3: the Period picker kit's Custom range comparison ------------------------------------------


@pytest.mark.recorder
async def test_room_and_house_history_compare_with_a_window_picked(hass, freezer):
    room_id = await _record(hass, freezer)
    now = dt_util.utcnow().timestamp()
    cs, ce = now - 7 * H, now - 3.5 * H
    conn = await _ask(hass, type="room_thermostat/room_history", room_id=room_id, span="custom",
                      start=now - 3.5 * H, end=now, compare="custom", compare_start=cs, compare_end=ce)
    assert conn.error is None, conn.error
    compare = conn.result["compare"]
    assert (compare["kind"], compare["start"], compare["end"]) == ("custom", cs, ce)
    assert len(compare["temp"]) == conn.result["buckets"]
    assert (compare["figures"]["cold"], compare["figures"]["warm"]) == (19.0, 21.5)
    conn = await _ask(hass, type="room_thermostat/house_history", span="24h", compare="custom",
                      compare_start=cs, compare_end=ce)
    assert conn.error is None, conn.error
    compare = conn.result["compare"]
    assert (compare["kind"], compare["start"], compare["end"]) == ("custom", cs, ce)
    assert len(compare["series"][room_id]) == conn.result["buckets"] == len(compare["outdoor"])


async def test_a_custom_comparison_must_be_a_window_it_can_draw(hass):
    room_id = await _house(hass)
    now = dt_util.utcnow().timestamp()
    for extra in ({}, {"compare_start": now - 3 * H}, {"compare_start": now - H, "compare_end": now - 2 * H},
                  {"compare_start": now - 1800, "compare_end": now}, {"compare_start": now - 401 * 86400, "compare_end": now - 400 * 86400 + H}):
        for kind in ("room_history", "house_history"):
            msg = {"room_id": room_id} if kind == "room_history" else {}
            conn = await _ask(hass, type=f"room_thermostat/{kind}", span="24h", compare="custom", **msg, **extra)
            assert conn.error and conn.error["code"] == "invalid:compare_start", (kind, extra)


# ---- 0.24.4: House · Weather compares with another period, day for day -------------------------------


def _kept(hass, day, out=None, wind=None, cloud=None, ran=6.0):
    """A day as the day log keeps it; out, wind and cloud left None as a statistics day has them."""
    log = hass.data[DOMAIN]["days"]
    log._days[day.isoformat()] = {
        "date": day.isoformat(), "source": "statistics" if out is None else "states",
        "out": out, "out_min": None if out is None else out - 2, "out_max": None if out is None else out + 2,
        "wind": wind, "gust": None, "cloud": cloud,
        "rooms": {"bed": {"ran": ran, "cooled": 0.0, "mean": 20.5, "cold": 19.0, "warm": 21.0}},
    }


@pytest.mark.recorder
async def test_weather_compares_with_the_period_before_day_for_day(hass):
    from custom_components.room_thermostat.days import bounds

    await _house(hass)
    await hass.async_block_till_done(wait_background_tasks=True)
    today = dt_util.now().date()
    _kept(hass, today - timedelta(days=13), out=3.0, wind=8.0, cloud=20)
    _kept(hass, today - timedelta(days=12))  # a statistics day: no outside, wind or cloud
    conn = await _ask(hass, type="room_thermostat/weather", span="7d", compare="previous")
    assert conn.error is None, conn.error
    compare = conn.result["compare"]
    assert compare["kind"] == "previous"
    assert (compare["start"], compare["end"]) == (bounds(today - timedelta(days=13))[0], bounds(today - timedelta(days=7))[1])
    days = compare["days"]
    assert len(days) == len(conn.result["days"]) == 7
    assert days[0]["date"] == (today - timedelta(days=13)).isoformat()
    assert (days[0]["out"], days[0]["wind"], days[0]["cloud"], days[0]["heat"]) == (3.0, 8.0, 20, 6.0)
    assert (days[1]["out"], days[1]["wind"], days[1]["cloud"]) == (None, None, None)
    assert days[1]["heat"] == 6.0 and days[1]["inside"] == 20.5
    # No data: null, not an empty day.
    assert days[2:] == [None] * 5
    # What the weather did then, from those days; two are not enough to say.
    assert compare["effects"]["per_degree"] is None and compare["effects"]["heating_days"] == 1
    # The first day anything was kept, for "Same period last year" to be greyed before it.
    assert conn.result["first_day"] <= (today - timedelta(days=13)).isoformat()
    # No comparison asked: none sent.
    conn = await _ask(hass, type="room_thermostat/weather", span="7d")
    assert conn.result["compare"] is None


@pytest.mark.recorder
async def test_weather_compares_with_last_year_and_with_a_range_picked(hass):
    from custom_components.room_thermostat.days import bounds

    await _house(hass)
    await hass.async_block_till_done(wait_background_tasks=True)
    today = dt_util.now().date()
    first = today - timedelta(days=6)
    _kept(hass, first - timedelta(days=364), out=-2.0, wind=3.0, cloud=95)
    conn = await _ask(hass, type="room_thermostat/weather", span="7d", compare="last_year")
    assert conn.error is None, conn.error
    compare = conn.result["compare"]
    assert compare["kind"] == "last_year"
    assert compare["start"] == bounds(first - timedelta(days=364))[0]
    assert compare["days"][0]["out"] == -2.0 and compare["days"][1:] == [None] * 6

    # Two days picked: they sit under the first two of the seven; the rest have nothing.
    a = today - timedelta(days=30)
    _kept(hass, a, out=1.0)
    _kept(hass, a + timedelta(days=1), out=2.0)
    _kept(hass, a + timedelta(days=2), out=9.0)  # after the range picked: not shown
    cs, ce = bounds(a)[0], bounds(a + timedelta(days=1))[1]
    conn = await _ask(hass, type="room_thermostat/weather", span="7d", compare="custom", compare_start=cs, compare_end=ce)
    assert conn.error is None, conn.error
    compare = conn.result["compare"]
    assert (compare["kind"], compare["start"], compare["end"]) == ("custom", cs, ce)
    assert [d and d["out"] for d in compare["days"]] == [1.0, 2.0, None, None, None, None, None]


@pytest.mark.recorder
async def test_weather_refuses_a_comparison_it_cannot_draw(hass):
    await _house(hass)
    now = dt_util.utcnow().timestamp()
    for extra in ({}, {"compare_start": now - 3 * H}, {"compare_start": now - H, "compare_end": now - 2 * H},
                  {"compare_start": now - 1800, "compare_end": now}, {"compare_start": now - 3 * H, "compare_end": now + 2 * H},
                  {"compare_start": now - 401 * 86400, "compare_end": now - 400 * 86400 + H}):
        conn = await _ask(hass, type="room_thermostat/weather", span="7d", compare="custom", **extra)
        assert conn.error and conn.error["code"] == "invalid:compare_start", extra
