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
                  "Air conditioner</div>", "Mix the air with its fan", "Keep the floor warm", "Add temperature sensor",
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


def test_the_house_has_history_season_and_weather_and_a_room_has_a_history(source: str):
    assert '[["history", "History"], ["season", "Season"], ["weather", "Weather"], ["links", "Linked modules"]]' in source
    assert '[["now", "Now"], ["history", "History"], ["settings", "Settings"]]' in source
    assert '["history", "weather", "links"].includes(b)' in source
    assert '["settings", "history"].includes(c)' in source


def test_the_house_history_ranges_and_comparison_are_the_period_picker(source: str):
    """0.24.3: one period picker on every chart page, the Boiler's: presets, a calendar, ‹ ›, and Compare with."""
    cfg = between(source, "  _pkCfg(key) {", "  _sel(key) {")
    assert '["h24", "today", "yesterday", "last7", "last30", "month", "lastmonth", "custom"], initial: "last7"' in cfg
    assert 'const compare = ["previous", "lastyear", "custom", "none"]' in cfg and "yearDays: 364" in cfg
    picker = between(source, "// Period picker kit — ", "end of the Period picker kit")
    for words in ('"Compare with"', '"Same period last year"', '"Custom range"', '"Nothing"', 'data-act="pp-step"'):
        assert words in picker, words
    # Compare is off until a comparison is picked.
    assert 'cmp: { kind: "none" }' in picker
    assert 'this._pk.bar("house", this._pkCfg("house"))' in source


def test_each_screen_asks_its_own_command(source: str):
    for command in ("room_thermostat/house_history", "room_thermostat/room_history", "room_thermostat/weather"):
        assert command in source


def test_a_gap_in_a_series_breaks_the_line(source: str):
    path = between(source, "  static path(points, w, y) {", "  /** Values of the points")
    assert "v === null" in path
    assert "open = false" in path


def test_a_room_can_be_hidden_from_the_all_rooms_chart(source: str):
    """0.23: a legend chip per room and Outside, as the canvas draws them."""
    chart = between(source, "  _houseChart(data, rooms, cmp) {", "  _perRoom(")
    assert "legend: [...rooms" in chart
    assert '{ id: "out", label: "Outside", swc: "sw odash"' in chart
    assert 'data-act="ck-series"' in source


def test_the_per_room_table_has_the_canvas_columns_and_compare_figures(source: str):
    assert "<span>Room</span><span>Coldest</span><span>Warmest</span><span>Swing</span><span>Heating ran</span><span>Below target</span>" in source
    assert 'class="small was"' in source
    assert "1 Kh is one degree for one hour" in source


def test_a_figure_the_record_cannot_give_says_so_rather_than_a_number(source: str):
    assert "Below target is known for" in source
    assert "needs ${e.needed} heating days, has ${e.heating_days}" in source
    # 0.23: the forecast is real now; its "Coming later" preview is gone.
    assert "Needs about one heating season of data" not in source
    assert 'status sev offline">Preview' not in source


def test_weather_series_can_be_turned_off_and_a_day_read(source: str):
    chart = between(source, "  _wxChart(data, cmp) {", "  _wxStats(data, cmp) {")
    for series in ('id: "out"', 'id: "heat"', 'id: "ins"'):
        assert series in chart
    assert "unit: 86400" in chart  # the window moves and zooms by whole days
    assert 'hint: "Tap a day to read it"' in chart


def test_the_status_bar_inset_adds_to_the_app_bar_rather_than_eating_it(source: str):
    assert "min-height:calc(56px + env(safe-area-inset-top, 0px))" in source


# --- 0.23: one chart kit, whole house confirm, schedule on Now, forecast -------------------------


def kit(source: str) -> str:
    return between(source, "// Chart kit — one chart", "// ===================================================== end of the Chart kit")


def test_the_chart_kit_is_one_self_contained_block(source: str):
    """Copied whole into the Boiler and Underfloor heating pages later: it may not reach into this page."""
    block = kit(source)
    assert "const CK_STYLES = `" in block and "class ChartKit {" in block
    for page_thing in ("this._hass", "this._s.", "this._root", "RoomThermostatPage", "HX_", "dayLabel(", "hhmm(", "num1(", "number("):
        assert page_thing not in block, page_thing
    # It escapes with its own helper, not the page's.
    assert re.search(r"[^.a-zA-Z_]esc\(", block.replace("static esc(", "")) is None
    assert "${STYLES}${CK_STYLES}" in source


def test_the_period_picker_kit_is_one_self_contained_block(source: str):
    """0.24.3: copied whole between the Boiler, Room Thermostat and Underfloor heating pages."""
    block = between(source, "// Period picker kit — ", "// ===================================================== end of the Period picker kit")
    assert "const PK_STYLES = `" in block and "class PeriodKit {" in block
    for page_thing in ("this._hass", "this._s.", "this._root", "RoomThermostatPage", "HX_", "dayLabel(", "hhmm(", "isoDayIn(", "zonedEpoch("):
        assert page_thing not in block, page_thing
    assert re.search(r"[^.a-zA-Z_]esc\(", block.replace("static esc(", "")) is None
    assert "${STYLES}${CK_STYLES}${PK_STYLES}" in source
    # Its clicks are its own: pp-, not the entity list's pk-open / pk-pick / pk-clear.
    assert 'data-act="pk-' not in block
    assert 'if (act.startsWith("pp-")) { this._pk.click(act, v); return; }' in source


def test_every_chart_is_drawn_by_the_kit(source: str):
    for key in ('this._ck.html("house"', 'this._ck.html("room"', 'this._ck.html("wx"', 'this._ck.html("fc"'):
        assert key in source, key


def test_the_kit_moves_zooms_reads_and_toggles_as_the_boiler_chart_does(source: str):
    block = kit(source)
    for words in ('aria-label="Earlier"', 'aria-label="Zoom out"', 'aria-label="Zoom in"', 'aria-label="Later"',
                  'data-act="ck-pick"', 'data-act="ck-series"', 'data-act="ck-reset"', 'class="bc-read" aria-live="polite"',
                  'class="cx"', "‹ › to move, − + to zoom · or drag the chart", "e.ctrlKey || e.metaKey", "pinch0"):
        assert words in block, words
    assert 'this._root.addEventListener("wheel", (e) => this._ck.wheel(e), { passive: false })' in source
    assert 'this._root.addEventListener("pointermove", (e) => this._ck.move(e))' in source
    assert 'if (act.startsWith("ck-")) { this._ck.click(act, v); return; }' in source


def test_what_a_chart_shows_survives_a_redraw(source: str):
    """A live state update redraws the page; zoom, the moment read and hidden series live in the kit, not the HTML."""
    constructor = between(source, "constructor() {", "set hass(")
    assert "this._ck = new ChartKit(" in constructor
    block = kit(source)
    assert "this.st[key] ||= { span: null, off: 0, at: null, hidden: new Set() }" in block
    # A new range resets the view, never a reading: each picker resets its own chart (house, room, wx).
    cfg = between(source, "  _pkCfg(key) {", "  _sel(key) {")
    assert "onChange: () => { this._ck.reset(key); reload(); }" in cfg


def test_a_drag_is_not_a_tap(source: str):
    block = kit(source)
    assert "Date.now() - this.dragEnd < 400" in block


def test_comparisons_draw_faint_lines_and_was_values(source: str):
    house = between(source, "  _houseChart(data, rooms, cmp) {", "  _perRoom(")
    assert 'stroke-opacity=".35"' in house and "was = " in house
    room = between(source, "  _roomChart(room, d, cmp) {", "  // ---- House · Weather")
    assert "cmp?.temp" in room and "was = " in room
    kpis = between(source, "  _roomKpis(room, d, cmp) {", "  _roomRates(")
    assert "was ${esc(was)}" in kpis


def test_room_history_and_weather_ask_for_custom_ranges(source: str):
    rh = between(source, "  _rhMsg(roomId) {", "  /** The question House · Weather asks")
    assert "this._range(sel)" in rh and "this._cmpQ(sel)" in rh
    rng = between(source, "  _range(sel) {", "  /** The comparison")
    assert 'return { span: "24h" }' in rng and 'return { span: "custom", start: sel.start, end: sel.end }' in rng
    cq = between(source, "  _cmpQ(sel) {", "  /** Why a range")
    assert 'compare: "last_year"' in cq and 'compare: "custom", compare_start: c.start' in cq
    wx = between(source, "  _wxMsg() {", "  /** What the faint lines are")
    assert 'span: "custom", start: sel.start, end: sel.end, ...this._cmpQ(sel)' in wx
    cfg = between(source, "  _pkCfg(key) {", "  _sel(key) {")
    # 0.24.4: Weather compares too, last year as 364 days back, and not before the first day the log has.
    assert '["last7", "last30", "last90", "month", "lastmonth", "custom"], initial: "last30", compare, yearDays: 364' in cfg
    assert "first: this._wxFirst" in cfg
    assert '["h24", "d3", "today", "yesterday", "last7", "month", "lastmonth", "custom"], initial: "h24"' in cfg


def test_room_history_shows_outside_on_its_chart_rather_than_its_own(source: str):
    assert "_roomOutside" not in source
    room = between(source, "  _roomChart(room, d, cmp) {", "  // ---- House · Weather")
    for words in ('label: "Room °C"', 'label: "Target"', 'label: "Humidity % (right)"', 'label: "Outside °C"', 'label: "Heating on"', "40–60 % humidity", " ran</span>"):
        assert words in room, words


def test_away_and_off_ask_first_and_schedule_does_not(source: str):
    pick = between(source, "  _pickHouseMode(mode) {", "  async _hmConfirm() {")
    assert 'mode === "schedule" || mode === cur' in pick
    assert "this._s.hmPend = mode" in pick
    assert "callWS" not in pick.replace("this._houseUpdate({ mode })", "")
    section = between(source, "  _houseModeSection(house, hmode, heldCount = 0) {", "  _boilerList(")
    for words in ('<div class="sl">Whole house</div>', "Set every room to", "Go away", "Turn heating off in all", "Turn off", "Cancel", '"pend"', "still applies."):
        assert words in section, words


def test_a_pending_away_sends_nothing_until_confirmed(source: str):
    hm = between(source, "  _hmInput(el, type) {", "  async _houseUpdate(patch) {")
    pending = hm[: hm.index('    if (field === "away_until") {\n      if (type !== "change") return;\n      const at = new Date(el.value);\n      if (!el.value || Number.isNaN(at.getTime())) return;\n      if (at.getTime()')]
    assert "this._hmDraft" in pending and "_houseUpdate" not in pending


def test_the_schedule_is_edited_on_now_with_its_own_save(source: str):
    settings = between(source, "  roomSettings() {", "  // ---- House · Season")
    assert "_scheduleSection" not in source and "data-period" not in settings.split("  _scheduleEditor() {")[0]
    today = between(source, "  _todaySchedule(sc, room) {", "  /** The canvas's window notice")
    assert 'data-act="sched-edit"' in today
    editor = between(source, "  _scheduleEditor() {", "  // ---- House · Season")
    for words in ('data-act="sched-cancel">Cancel', 'data-act="sched-save"', "Schedule on", "Add period", "Small setback for a floor-heated room"):
        assert words in editor, words
    save = between(source, "  async _schedSave() {", "  _schedDays(v) {")
    assert "schedProblem(s)" in save and save.index("schedProblem(s)") < save.index("callWS")
    assert "room: { schedule }" in save
    assert 'errCode(err).startsWith("invalid:")' in save


def test_a_settings_save_never_sends_an_old_schedule(source: str):
    payload = between(source, "  roomPayload() {", "  async _delete() {")
    assert "delete draft.schedule" in payload


def test_the_forecast_is_the_canvases(source: str):
    fc = between(source, "  _forecastSection(wxData) {", "\n}\n")
    for words in ("Use the forecast", 'role="switch"', "Collecting · ", "heating days", "needs a ", "Starts by itself once enough is collected.",
                  "Collecting runs even while the forecast is off.", "The forecast is fetched every hour.", 'role="progressbar"',
                  "Heating tomorrow", "Start warming earlier on cold mornings", "Boiler flow before a cold, windy night",
                  "Suggest only", "Act on its own", "Waiting for enough data", "The forecast is switched off",
                  "Predicted heating · hours per hour, house average", "Outside · forecast", 'latest: " · now"'):
        assert words in fc, words
    assert '"room_thermostat/forecast"' in source and '"room_thermostat/forecast/settings"' in source


def test_forecast_settings_are_commands_with_refusals_at_the_part(source: str):
    fs = between(source, "  async _fcSet(patch) {", "  _hxClick(act, v) {")
    assert 'code.startsWith("invalid:")' in fs and "this._fcErr" in fs
    assert "this._draft" not in fs


# --- 0.24.4: House · Weather compares day for day ----------------------------------------------------


def test_weather_draws_the_earlier_period_faint_and_says_what_it_was(source: str):
    tab = between(source, "  weatherTab() {", "  _wxControls() {")
    assert "data.first_day" in tab and "this._wxFirst" in tab
    assert "faint: ${esc(RoomThermostatPage._cmpWords(sel, cmpOf(data)))}" in tab
    chart = between(source, "  _wxChart(data, cmp) {", "  _wxStats(data, cmp) {")
    # Day for day: the earlier day under each of this period's.
    assert "cmp.days?.[i]" in chart
    # A faint outside band and line, faint heating bars beside each day, a faint inside line.
    assert 'lineOf("out", sc.y, WC)' in chart and "bandOf(WC)" in chart
    assert 'barsOf(WC[i], x, true)' in chart and 'fill-opacity=".35"' in chart
    assert 'lineOf("inside", iy, WC)' in chart
    # "was" in the readout; a field the earlier day did not record says so.
    assert '"not recorded"' in chart and "was = ${dayLabel(cmpDate(" in chart
    stats = between(source, "  _wxStats(data, cmp) {", "  _wxRooms(data) {")
    assert 'class="small wx-was">was ${esc(s.was)}' in stats and 's.was = w[i] || "—"' in stats
