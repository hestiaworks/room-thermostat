"""What the page has to be, checked against its source.

The page is a single file of JavaScript with no build step and no test runner,
so these are the checks that catch failures invisible from Python — and every
one of them is a mistake that has already been made once, here or on the
boiler and underfloor heating pages it now shares a foundation with. How it
looks and behaves in a browser is checked by tools/preview.
"""

import json
import re
from pathlib import Path

import pytest

from custom_components.room_thermostat.const import PAGE_COMPONENT, PAGE_MODULE_URL

ROOT = Path(__file__).parent.parent / "custom_components/room_thermostat"
PAGE = ROOT / "frontend/room-thermostat-page.js"


@pytest.fixture
def source() -> str:
    return PAGE.read_text()


def between(source: str, start: str, end: str) -> str:
    return source[source.index(start) : source.index(end, source.index(start))]


# --- the element ----------------------------------------------------------


def test_it_defines_the_element_home_assistant_looks_for(source: str):
    """A panel is instantiated as ha-panel-<component_name>. Defining only the
    bare name gives a sidebar entry that opens on nothing."""
    assert PAGE_COMPONENT == "room-thermostat-page"
    assert 'customElements.define("ha-panel-room-thermostat-page"' in source


def test_the_cache_key_follows_the_manifest():
    """A browser serves the cached page until the query string changes."""
    manifest = json.loads((ROOT / "manifest.json").read_text())
    assert PAGE_MODULE_URL.endswith(f"?v={manifest['version']}")


def test_the_constructor_sets_no_reflected_dom_property(source: str):
    """A custom element may not gain an attribute in its constructor.
    Assigning to `hidden` reflects to one, which throws NotSupportedError and
    leaves a page that silently never renders — which is exactly what it did."""
    constructor = between(source, "constructor() {", "set hass(")
    for reflected in ("this.hidden =", "this.title =", "this.id =", "this.slot ="):
        assert reflected not in constructor


def test_the_fonts_are_injected_into_the_document(source: str):
    """@font-face inside a shadow root is ignored by Chromium."""
    assert "document.head.appendChild" in source


def test_the_fonts_are_served_by_this_integration(source: str):
    assert "/nspanel_companion/frontend/fonts/" not in source
    assert "/room_thermostat/frontend/fonts/" in source


def test_no_chart_library_is_loaded(source: str):
    """Home Assistant's own chart component is internal API that moves between
    releases, and a CDN is not reachable from plenty of installs."""
    assert "import(" not in source
    assert "cdn" not in source.lower()


def test_no_border_is_drawn_in_the_accent_colour(source: str):
    """Accent means "this is the thing you selected". A control whose fill is
    accent may carry a matching border; nothing else may."""
    styles = between(source, "const STYLES = `", "`;")
    offenders = [
        rule for rule in re.findall(r"[^{}]+\{[^}]*\}", styles)
        if re.search(r"border(-[a-z]+)?:[^;}]*var\(--accent\)", rule)
        and "background:var(--accent)" not in rule
    ]
    assert offenders == []


# --- the foundation the sibling pages share --------------------------------


def test_the_page_is_patched_rather_than_replaced(source: str):
    """Replacing the whole page on every state closed pickers mid-search and
    threw away the scroll position."""
    render = between(source, "  _render() {", "  _placePopovers() {")
    assert "morphChildren(this._root, next.content)" in render
    assert "if (html === this._html) return;" in render


def test_a_reading_redraws_only_when_nothing_is_being_typed(source: str):
    setter = between(source, "set hass(value) {", "get hass()")
    assert "!this._editing()" in setter


def test_a_focused_field_keeps_what_is_being_typed(source: str):
    morph = between(source, "function morphNode(", "// ---- this page's")
    assert 'focused && name === "value"' in morph


def test_clicks_are_handled_once_through_data_act(source: str):
    assert 'this._root.addEventListener("click"' in source
    assert 'e.target.closest("[data-act]")' in source
    assert "addEventListener(\"click\", () =>" not in source


def test_the_route_lives_in_the_address(source: str):
    for route in ("#house/history", "#house/season", "#rooms/new"):
        assert route in source
    parse = between(source, "const parseRoute", "const hashOf")
    # Old addresses still open the screen they meant.
    assert 'a === "history"' in parse
    assert 'a === "house"' in parse
    assert 'window.addEventListener("hashchange", this._onHash)' in source
    assert 'window.removeEventListener("hashchange", this._onHash)' in source


def test_save_and_revert_live_in_the_app_bar_on_settings_screens(source: str):
    appbar = between(source, "  _appbar() {", "  _tabs() {")
    assert "this._saveBar()" in appbar
    assert 'r.tab === "settings"' in appbar and 'r.tab === "season"' in appbar
    bar = between(source, "  _saveBar() {", "  _refreshSaveBar() {")
    for words in ("unsaved change", "✓ Saved", "No unsaved changes", "Revert", "1 problem"):
        assert words in bar


def test_unsaved_changes_are_counted_against_what_is_saved(source: str):
    assert "countDiff(this._draft, this._saved)" in source


def test_a_refusal_naming_a_field_is_shown_at_that_field(source: str):
    """The server answers invalid:<field>, as the boiler and underfloor
    heating pages' servers do."""
    refused = between(source, "  _refused(err) {", "  _stepBy(")
    assert 'code.startsWith("invalid:")' in refused
    assert "this._fieldErr" in refused


def test_limits_are_checked_before_the_server_is_asked(source: str):
    save = between(source, "  async _save() {", "  housePayload() {")
    assert save.index("this._checkLimits()") < save.index("callWS")


def test_a_lost_connection_reads_plainly(source: str):
    assert "Lost the connection to Home Assistant" in source
    assert "err.error?.message" in source


def test_steppers_hold_to_repeat(source: str):
    assert "_holdStart(e)" in source
    assert "setInterval" in source


def test_popovers_are_nudged_onto_the_screen(source: str):
    place = between(source, "  _placePopovers() {", "  _appbar() {")
    assert ".info-pop, .dd-menu" in place


# --- rooms ------------------------------------------------------------------


def test_live_values_come_from_the_state_machine(source: str):
    """Current temperature and mode are entity state. A command for them would
    be a slower copy of something already in the browser."""
    assert "room_thermostat/rooms/state" not in source
    assert "this._hass?.states" in source


def test_a_room_joins_its_entity_by_id_rather_than_by_name(source: str):
    assert "attributes?.room_id === room.id" in source


def test_a_room_says_why_it_is_idle(source: str):
    """"Idle" alone is what made the season lockout look like a fault."""
    assert "Idle — heating is out of season" in source
    assert "Idle — cooling is out of season" in source
    assert "frost protection still holds at" in source
    assert "No reading" in source


def test_mode_and_target_are_commands_rather_than_settings(source: str):
    """Changing a mode is not an edit to the record: never drafted, never
    waiting for a save."""
    assert '"set_hvac_mode"' in source
    assert '"set_temperature"' in source
    commands = between(source, "  _nudge(roomId, dir) {", "  // ---- the house's seasons")
    assert "this._draft" not in commands


def test_taps_on_a_target_are_sent_as_one_command(source: str):
    nudge = between(source, "  _nudge(roomId, dir) {", "  async setTarget(")
    assert "clearTimeout" in nudge and "setTimeout" in nudge


def test_the_list_counts_the_rooms_calling_for_heat(source: str):
    assert "calling for heat" in source


def test_a_dropdown_is_the_designs_and_not_a_select(source: str):
    """A native select looks different on every browser and cannot be drawn
    to the design."""
    assert "<select" not in source
    assert 'class="dd-menu' in source


# --- a room's settings ------------------------------------------------------


def test_every_room_setting_in_the_record_has_a_field(source: str):
    settings = between(source, "  roomSettings() {", "  // ---- House · Season")
    for field in (
        '"name"', "temperature_sensor", "humidity_sensor", '"cooler"', '"heaters"',
        "data-inverted", '"control"', "allow_ac_heat", "cooling_strategy",
        "heat_cold_tolerance", "heat_hot_tolerance", "heat_min_on", "heat_min_off",
        "valve_travel", "parked_setpoint", "cool_cold_tolerance", "cool_hot_tolerance",
        "cool_min_on", "cool_min_off", "offset_correction", "frost_temperature",
        # 0.22
        "extra_sensors", "stale_minutes", "windows", "window_delay_min", "window_pause_cooling",
        "boost_start", "boost_stop", "d.floor", "keep_warm", "keep_warm_margin", '"follow"', "towel_rail",
    ):
        assert field in settings, field


def test_heating_with_the_ac_says_boost_or_heater_as_the_canvas_does(source: str):
    assert "The floor or radiators stay the main heat. The air conditioner only boosts when the room is clearly below target." in source
    assert "This room has nothing else to heat it, so the air conditioner is its heater." in source
    assert "one or the other, never both" not in source


def test_the_settings_sections_are_the_canvases(source: str):
    settings = between(source, "  roomSettings() {", "  // ---- House · Season")
    for words in ("Sensors <span class=\"est\">— the room is controlled against their average",
                  "Windows and doors <span class=\"est\">— optional · heating and cooling pause while one is open",
                  "Heat with the air conditioner", "Keep the floor warm", "Add temperature sensor",
                  "Add contact sensor", "Add floor loop", "Add radiator valve", "Set air conditioner",
                  "Follow another room", "Also pause cooling", "Pause radiators and AC after",
                  "Pause floor loops after", "Change in Underfloor heating", "Wired the other way round",
                  "Boost starts", "Boost stops", "Keep the floor loop open",
                  "Safety: close the loop if the room is above target by",
                  "A sensor silent for longer than this drops out of the average"):
        assert words in settings, words


def test_the_floor_delay_is_underfloor_heatings_and_read_only(source: str):
    settings = between(source, "  roomSettings() {", "  // ---- House · Season")
    assert "window_delay_s" in settings
    assert 'data-field="window_delay_s"' not in source


def test_the_explainers_are_the_canvases(source: str):
    assert "A sensor that has not reported for this long is left out of the room average." in source
    assert "so walking through a door does not count." in source


def test_now_shows_the_canvases_sources_and_notices(source: str):
    now = between(source, "  roomNow() {", "  // ---- a room · Settings") + between(source, "  _sensorWord(", "  _notLinked(")
    for words in ("Average of", "Boosting", "Paused", "Keep the floor warm", "Towel rail",
                  "No valve · warm whenever the boiler heats", "Window open", "Frost protection still applies below",
                  "Sensors, windows and humidity are checked every minute."):
        assert words in now, words


def test_the_rooms_list_shows_the_new_chips(source: str):
    rooms = between(source, "  heatOf(room", "  // ---- a room · Now")
    for words in ("Window open · paused", "AC boost", "keep warm", "Towel rail", "avg of "):
        assert words in rooms, words


def test_a_failed_subscription_is_tried_again(source: str):
    sub = between(source, "  _sub(key, type, want) {", "  /** The module's latest push")
    assert "failedAt" in sub


def test_an_unchanged_sensor_reads_steady(source: str):
    rate = between(source, "const rateOf = ", "};")
    assert "points.length < 1" in rate


def test_settings_are_saved_as_the_types_the_record_keeps(source: str):
    # The server keeps what it is sent, and the string "off" is true in Python.
    payload = between(source, "  roomPayload() {", "  async _delete() {")
    assert "draft.allow_ac_heat = draft.allow_ac_heat === true" in payload
    assert "draft.offset_correction = draft.offset_correction === true" in payload
    for key in ("window_pause_cooling", "floor", "keep_warm", "towel_rail"):
        assert f"draft.{key} = draft.{key} === true" in payload, key


def test_removing_a_heater_forgets_its_wiring_too(source: str):
    drop = between(source, 'act === "heater-drop"', 'act === "control"')
    assert "inverted_heaters" in drop


def test_an_entity_is_chosen_by_searching_rather_than_typed(source: str):
    """Typing an entity id from memory is how you get a room pointed at
    something that does not exist. Nothing is written until a result is
    chosen, so a half-typed search can never be saved as an id."""
    assert "data-pk-search" in source
    search = between(source, "  _input(e) {", "    const d = this._draft;")
    assert "this._s.pkq = el.value" in search
    assert "this._draft" not in search


def test_a_room_never_drives_one_of_its_own_thermostats(source: str):
    assert 'domain === "climate" && a.room_id === undefined' in source


def test_a_click_outside_an_open_list_closes_it(source: str):
    assert 'window.addEventListener("click", this._outside)' in source
    assert 'window.removeEventListener("click", this._outside)' in source
    assert "composedPath()" in source


def test_removing_a_room_is_confirmed_in_the_page(source: str):
    """It takes the room, its device and its entities. A browser dialog is
    blocked in the companion app and looks like nothing else on the page."""
    assert "confirm(" not in source.replace("confirmDelete", "")
    assert "its device go with it" in source
    assert 'data-act="delete"' in source


# --- the house -------------------------------------------------------------


def test_the_season_explains_what_the_numbers_currently_mean(source: str):
    assert "out of season" in source
    assert "The outdoor average is" in source
    assert "the dwell" in source
    assert "dips below the limit for a few hours" in source
    assert "nothing is held back" in source


def test_an_empty_outdoor_source_saves_as_null(source: str):
    """Clearing it is how seasons are switched off."""
    payload = between(source, "  housePayload() {", "  roomPayload() {")
    assert "draft.outdoor_sensor = null" in payload


def test_the_house_explains_the_whole_decision_in_its_own_numbers(source: str):
    explainer = between(source, "  howItWorks() {", "  // ---- House · History")
    for words in ("A room asks first", "The house answers second", "Two things overrule all of it"):
        assert words in explainer
    for value in ("house.damping_hours", "house.season_dwell_hours", "house.heat_limit", "house.heat_override"):
        assert value in explainer


def test_the_balance_point_suggestion_only_drafts_the_change(source: str):
    """It changes the field; the person still saves it."""
    apply = between(source, 'act === "sug-apply"', 'act === "sug-undo"')
    assert "d.heat_limit = Number(v)" in apply
    assert "callWS" not in apply


# --- the history -----------------------------------------------------------


def test_the_history_ranges_are_unchanged(source: str):
    assert 'const SPANS = ["24h", "7d", "30d", "90d"]' in source


def test_the_hysteresis_is_drawn_as_a_band(source: str):
    assert "LANE.band" in source
    assert "y(model.limit + model.hysteresis)" in source


def test_a_gap_in_a_series_breaks_the_line(source: str):
    lane = between(source, "  laneOne(model) {", "  laneTwo(model) {")
    assert "value === null" in lane
    assert "open = false" in lane


def test_the_time_axis_is_labelled_at_both_ends(source: str):
    assert "when(model.data.start" in source
    assert "when(model.data.end" in source


def test_the_lanes_answer_a_pointer(source: str):
    assert '"pointermove"' in source
    assert "data-crosshair" in source
    assert "data-readout" in source
    # Kept across a redraw, which arrives with every reading.
    assert "this._crossShow(this._cross.lane, this._cross.fraction)" in source


def test_a_room_can_be_hidden_from_the_lanes(source: str):
    assert 'data-act="series"' in source


def test_a_room_that_is_off_is_not_counted_as_held_back(source: str):
    assert '["heat", "heat_cool"].includes' in source
    assert "asking &&" in source


def test_the_what_if_table_replays_the_window_against_other_limits(source: str):
    assert "whatIf(model)" in source
    assert "dwell ignored" in source
    assert "warmer, and the equipment runs more" in source
    assert "colder, and it runs less" in source
    assert "what you have now" in source


def test_the_signature_says_what_it_needs_before_it_can_speak(source: str):
    assert "before it can say anything" in source
    assert "not enough heating weather to fit a line" in source
    assert "the balance point lands at" in source
    fit = source[source.index("  signature(model) {") :]
    assert "day.hours > 0" in fit


def test_the_run_strips_draw_every_block(source: str):
    assert "blocksOf(flags, count)" in source
    assert '"#1A1F24"' in source and '"#8A4A16"' in source
    assert 'label: "Heating season"' in source
    assert "One block =" in source
    assert "Nothing ran — the season held everything idle." in source


def test_every_table_value_carries_its_heading_on_a_phone(source: str):
    for label in ("In season", "Would run", "Cold hours", "Ran", "Coldest", "Warmest", "Swing", "Off target"):
        assert f'data-label="{label}"' in source
    assert ".grid-table .td[data-label]::before{content:attr(data-label)" in source


def test_the_status_bar_inset_adds_to_the_app_bar_rather_than_eating_it(source: str):
    assert "min-height:calc(56px + env(safe-area-inset-top, 0px))" in source
