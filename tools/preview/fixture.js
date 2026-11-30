/**
 * A house to draw, with no Home Assistant behind it, for tools/preview/preview.mjs.
 *
 * Five rooms — a floor room on four loops, a radiator room with AC boost, a
 * room cooling, and two rooms sharing one floor loop — with the boiler and
 * underfloor heating both linked and pushing, one critical and one info
 * problem, and enough history for both charts, because a chart with no data
 * looks fine and a chart with real data is where the layout falls over.
 * Schedules: Living Room (floor) on Mon–Fri + Sat–Sun and changed by hand
 * until the next change, Bedroom (radiator) on Every day with a 2 h Hold,
 * Hall on Mon–Fri + Sat–Sun with no hold, Office and Utility Room off. The
 * services room_thermostat.hold and end_hold change the fixture's state.
 * window.PREVIEW_UNLINKED = true before this script drops both links.
 *
 * A plain script, not a module: it sets window.PREVIEW_HASS, the same shape
 * the boiler and underfloor heating previews use, so one set of tools drives
 * all three pages.
 */
(() => {

/** Schedules (0.21): a floor room on Mon–Fri + Sat–Sun, a radiator room on Every day, one off. */
const P = (from, temp) => ({ from, temp });
const SCHEDULES = {
  "living-room": { on: true, every_day: false, weekdays: [P("06:30", 22), P("22:30", 21)], weekend: [P("08:00", 22), P("23:30", 21)] },
  bedroom: { on: true, every_day: true, weekdays: [P("06:30", 21), P("08:30", 20), P("17:00", 21), P("22:30", 19.5)], weekend: [] },
  office: { on: false, every_day: true, weekdays: [], weekend: [] },
  hall: { on: true, every_day: false, weekdays: [P("06:30", 19), P("22:30", 18)], weekend: [P("08:00", 19), P("23:00", 18)] },
  utility: { on: false, every_day: true, weekdays: [], weekend: [] },
};

const ROOMS = [
  {
    id: "living-room", name: "Living Room",
    temperature_sensor: "sensor.living_room_temp",
    humidity_sensor: "sensor.living_room_humidity",
    cooler: "climate.living_room_ac", inverted_heaters: [],
    heaters: ["switch.under_floor_heating_relay_1", "switch.under_floor_heating_relay_2",
      "switch.under_floor_heating_relay_3", "switch.under_floor_heating_relay_4"],
    visible_controls: ["fan_mode", "swing_mode", "swing_horizontal_mode", "preset_mode"],
    cooling_strategy: "gated", offset_correction: false, parked_setpoint: 17,
    cool_cold_tolerance: 0.5, cool_hot_tolerance: 0.5,
    cool_min_on: 900, cool_min_off: 900,
    heat_cold_tolerance: 0.3, heat_hot_tolerance: 0.3,
    heat_min_on: 300, heat_min_off: 300,
    valve_travel: 180, allow_ac_heat: true, frost_temperature: 5,
  },
  {
    id: "bedroom", name: "Bedroom",
    temperature_sensor: "sensor.bedroom_temp", humidity_sensor: "sensor.bedroom_humidity",
    cooler: "climate.bedroom_ac", heaters: ["valve.bedroom"], inverted_heaters: [],
    visible_controls: ["fan_mode", "swing_mode"],
    cooling_strategy: "passthrough", offset_correction: false, parked_setpoint: 17,
    cool_cold_tolerance: 0.5, cool_hot_tolerance: 0.5,
    cool_min_on: 900, cool_min_off: 900,
    heat_cold_tolerance: 0.3, heat_hot_tolerance: 0.3,
    heat_min_on: 300, heat_min_off: 300,
    valve_travel: 180, allow_ac_heat: true, frost_temperature: 5,
  },
  {
    id: "office", name: "Office Thermostat",
    temperature_sensor: "sensor.office_temp", humidity_sensor: null,
    cooler: "climate.office_ac", heaters: ["valve.office"], inverted_heaters: [],
    visible_controls: ["fan_mode", "swing_mode", "preset_mode"],
    cooling_strategy: "passthrough", offset_correction: false, parked_setpoint: 17,
    cool_cold_tolerance: 0.5, cool_hot_tolerance: 0.5,
    cool_min_on: 900, cool_min_off: 900,
    heat_cold_tolerance: 0.3, heat_hot_tolerance: 0.3,
    heat_min_on: 300, heat_min_off: 300,
    valve_travel: 180, allow_ac_heat: false, frost_temperature: 5,
  },
  ...[["hall", "Hall", "sensor.hall_temp", "sensor.hall_humidity"], ["utility", "Utility Room", "sensor.utility_temp", null]].map(([id, name, temp, hum]) => ({
    id, name, temperature_sensor: temp, humidity_sensor: hum, cooler: null,
    heaters: ["switch.under_floor_heating_relay_5"], inverted_heaters: [], visible_controls: [],
    cooling_strategy: "gated", offset_correction: false, parked_setpoint: 17,
    cool_cold_tolerance: 0.5, cool_hot_tolerance: 0.5, cool_min_on: 900, cool_min_off: 900,
    heat_cold_tolerance: 0.3, heat_hot_tolerance: 0.5, heat_min_on: 300, heat_min_off: 300,
    valve_travel: 180, allow_ac_heat: false, frost_temperature: 7,
  })),
];

for (const room of ROOMS) room.schedule = JSON.parse(JSON.stringify(SCHEDULES[room.id]));

const HOUSE = {
  outdoor_sensor: "weather.forecast_home", damping_hours: 30,
  season_dwell_hours: 6, heat_limit: 16, heat_limit_hysteresis: 1,
  cool_limit: 15, cool_limit_hysteresis: 1, heat_override: 4, cool_override: 4,
  boiler_link: window.PREVIEW_UNLINKED ? null : { entry_id: "boiler-entry", version: "0.1.11" },
  ufh_link: window.PREVIEW_UNLINKED ? null : { entry_id: "ufh-entry", version: "0.4.0" },
  mode: "schedule", away_until: null, away_temperature: 17,
};
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

const climate = (entityId, name, roomId, extra) => [entityId, {
  entity_id: entityId,
  state: extra.mode,
  attributes: {
    friendly_name: name, room_id: roomId,
    current_temperature: extra.temperature, current_humidity: extra.humidity,
    temperature: extra.target, hvac_action: extra.action,
    hvac_modes: extra.modes || ["off", "heat", "cool", "dry", "fan_only", "heat_cool"],
    heating_season: extra.heatingSeason, cooling_season: true,
    heat_demand: extra.action === "heating", house_mode: "schedule", effective_target: extra.target,
    min_temp: 16, max_temp: 30,
  },
}];

/** A room's problem sensor, as the backend writes it: titles without the room's name. */
const problemSensor = (roomId, problems) => [`binary_sensor.${roomId.replace("-", "_")}_problem`, {
  entity_id: `binary_sensor.${roomId.replace("-", "_")}_problem`,
  state: problems.some((p) => p.severity !== "info") ? "on" : "off",
  attributes: { friendly_name: `${roomId} problem`, device_class: "problem", room_id: roomId, problems },
}];

/** A few of the house's own entities, so the pickers have something to find. */
const SOURCES = [
  ["sensor.living_room_temp", "Living Room Temp", { device_class: "temperature", unit_of_measurement: "°C" }, "21.4"],
  ["sensor.living_room_humidity", "Living Room Humidity", { device_class: "humidity" }, "48"],
  ["sensor.bedroom_temp", "Bedroom Temp", { device_class: "temperature" }, "19.8"],
  ["sensor.bedroom_humidity", "Bedroom Humidity", { device_class: "humidity" }, "52"],
  ["sensor.office_temp", "Office Temp", { device_class: "temperature" }, "22.1"],
  ["sensor.hall_temp", "Hall Temp", { device_class: "temperature" }, "20.2"],
  ["climate.living_room_ac", "Living Room AC", {}, "cool"],
  ["climate.bedroom_ac", "Bedroom AC", { hvac_action: "heating" }, "heat"],
  ["climate.office_ac", "Office AC", {}, "cool"],
  ["valve.bedroom", "Bedroom Radiator", {}, "open"],
  ["valve.office", "Office Radiator", {}, "closed"],
  ["sensor.hall_humidity", "Hall Humidity", { device_class: "humidity" }, "74"],
  ["sensor.utility_temp", "Utility Room Temp", { device_class: "temperature" }, "20.6"],
  ...[1, 2, 3, 4, 5].map((n) => [`switch.under_floor_heating_relay_${n}`, `Floor relay ${n}`, {}, "on"]),
  ["switch.hall_floor", "Hall Floor Loop", {}, "off"],
  ["weather.forecast_home", "Forecast Home", { temperature: 19.4, temperature_unit: "°C" }, "cloudy"],
];

const STATES = Object.fromEntries([
  ...SOURCES.map(([entityId, name, attributes, state]) => [entityId, {
    entity_id: entityId, state, last_changed: ago(entityId.startsWith("switch.") ? 190 : entityId.startsWith("valve.") ? 40 : 3),
    attributes: { friendly_name: name, ...attributes },
  }]),
  climate("climate.living_room_thermostat", "Living Room", "living-room", {
    mode: "heat", temperature: 21.4, humidity: 48, target: 22,
    action: "heating", heatingSeason: true,
  }),
  climate("climate.hall_thermostat", "Hall", "hall", {
    mode: "heat", temperature: 18.2, humidity: 74, target: 19, action: "heating", heatingSeason: true,
  }),
  climate("climate.utility_thermostat", "Utility Room", "utility", {
    mode: "heat", temperature: 20.6, humidity: undefined, target: 20, action: "idle", heatingSeason: true,
  }),
  problemSensor("office", [{
    key: "sensor_silent", severity: "critical", title: "Temperature sensor silent for 1 h 42 min",
    detail: "No reading from the room's sensor. Its valves hold their last safe state until it reports.",
    since: Math.floor(Date.now() / 1000) - 102 * 60, when: null,
  }]),
  problemSensor("hall", [{
    key: "humidity_high", severity: "info", title: "Humidity above 70 % for 3 h 20 min",
    detail: "Moisture can condense on cold walls and windows. Air the room or run an extractor.",
    since: null, when: "yesterday 21:00–00:20",
  }]),
  problemSensor("bedroom", []),
  climate("climate.bedroom_thermostat", "Bedroom", "bedroom", {
    mode: "heat", temperature: 19.8, humidity: 52, target: 21,
    action: "heating", heatingSeason: true,
  }),
  climate("climate.office_thermostat", "Office Thermostat", "office", {
    mode: "cool", temperature: 22.1, humidity: undefined, target: 24,
    action: "cooling", heatingSeason: true,
    modes: ["off", "cool", "dry", "fan_only"],
  }),
  ["binary_sensor.room_thermostat_heating_season", {
    entity_id: "binary_sensor.room_thermostat_heating_season",
    state: "on", last_changed: new Date(Date.now() - 9 * 86400000).toISOString(),
    attributes: {
      friendly_name: "Heating season", damped: 9.4, outdoor: 7.8,
      limit: 16, hysteresis: 1, averaging_hours: 30, dwell_hours: 6,
    },
  }],
  ["binary_sensor.room_thermostat_cooling_season", {
    entity_id: "binary_sensor.room_thermostat_cooling_season",
    state: "off",
    attributes: { friendly_name: "Cooling season", outdoor: 7.8, limit: 15, hysteresis: 1 },
  }],
  ["sensor.room_thermostat_outdoor_average", {
    entity_id: "sensor.room_thermostat_outdoor_average",
    state: "17.2", attributes: { friendly_name: "Outdoor average" },
  }],
]);

// ---- schedules, as schedule.py works them out, on this browser's clock ----------------------
const at = (day, hhmm) => { const d = new Date(day); d.setHours(Number(hhmm.slice(0, 2)), Number(hhmm.slice(3)), 0, 0); return d; };
const listFor = (sch, day) => [...(sch[sch.every_day || (day.getDay() >= 1 && day.getDay() <= 5) ? "weekdays" : "weekend"] || [])].sort((a, b) => a.from.localeCompare(b.from));
function scheduleNow(sch, now = new Date()) {
  if (!sch || !sch.on) return { current: null, next: null };
  let current = null, next = null;
  for (let back = 0; back < 8 && current === null; back++) {
    const day = new Date(now); day.setDate(day.getDate() - back);
    const started = listFor(sch, day).filter((p) => back || at(day, p.from) <= now);
    if (started.length) current = started[started.length - 1].temp;
  }
  for (let ahead = 0; ahead < 8 && !next; ahead++) {
    const day = new Date(now); day.setDate(day.getDate() + ahead);
    const p = listFor(sch, day).find((x) => at(day, x.from) > now);
    if (p) next = { at: at(day, p.from).toISOString(), temp: p.temp };
  }
  return { current, next };
}
/** The attributes the backend keeps on a room's climate: schedule_on, scheduled_target, next_change, hold. */
function applySchedule(entityId) {
  const st = STATES[entityId];
  const room = ROOMS.find((r) => r.id === st.attributes.room_id);
  const { current, next } = scheduleNow(room?.schedule);
  const on = Boolean(room?.schedule?.on);
  const a = { ...st.attributes, schedule_on: on, scheduled_target: current, next_change: next, hold: on ? st.attributes.hold || null : null };
  // With no hold, a heated room is at its scheduled target.
  if (on && !a.hold && current !== null && ["heat", "heat_cool"].includes(st.state)) { a.temperature = current; if (HOUSE.mode === "schedule") a.effective_target = current; }
  STATES[entityId] = { ...st, attributes: a };
}
const roomClimates = () => Object.keys(STATES).filter((id) => id.startsWith("climate.") && STATES[id].attributes.room_id !== undefined);
roomClimates().forEach(applySchedule);
// Living Room: changed by hand, held until the next change. Bedroom: Hold for 2 h, started 8 min ago.
const holdAt = (id, target, until) => { STATES[id] = { ...STATES[id], attributes: { ...STATES[id].attributes, temperature: target, effective_target: target, hold: { target, until } } }; };
holdAt("climate.living_room_thermostat", 22.5, STATES["climate.living_room_thermostat"].attributes.next_change?.at || null);
holdAt("climate.bedroom_thermostat", 22, new Date(Date.now() + 112 * 60000).toISOString());

/** schedule.schedule_problem, for rooms/update. */
function scheduleProblem(s) {
  for (const key of ["weekdays", "weekend"]) {
    const seen = new Set();
    for (const p of s[key] || []) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.from || "")) return "Times are written as HH:MM, from 00:00 to 23:59.";
      if (seen.has(p.from)) return `Two periods start at ${p.from}. Give each its own time.`;
      seen.add(p.from);
      if (typeof p.temp !== "number" || p.temp < 5 || p.temp > 30) return "A period's target must be between 5 and 30 °C.";
    }
  }
  if (s.on) for (const key of s.every_day ? ["weekdays"] : ["weekdays", "weekend"]) if (!(s[key] || []).length) return s.every_day ? "Add at least one period." : `Add at least one period for ${key === "weekdays" ? "Mon–Fri" : "Sat–Sun"}, or choose Every day.`;
  return null;
}

const push = () => {
  const el = document.querySelector("room-thermostat-page, ha-panel-room-thermostat-page");
  if (el) el.hass = { ...window.PREVIEW_HASS, states: { ...STATES } };
};

/** A day's worth of weather, as a sine wave, so the charts have a shape. */
function history(span) {
  const buckets = { "24h": 96, "7d": 168, "30d": 120, "90d": 90 }[span] || 168;
  const seconds = { "24h": 86400, "7d": 604800, "30d": 2592000, "90d": 7776000 }[span];
  const end = Date.now() / 1000;
  const start = end - seconds;
  const days = seconds / 86400;
  const wave = (i, mean, amplitude) =>
    mean - amplitude * Math.cos((i / buckets) * days * 2 * Math.PI);
  const drift = (i) => 17 + 3 * Math.sin((i / buckets) * Math.PI);
  return {
    start, end, buckets,
    series: {
      outdoor: Array.from({ length: buckets }, (_, i) => wave(i, drift(i), 7)),
      damped: Array.from({ length: buckets }, (_, i) => drift(i) + 0.2),
      rooms: {
        "living-room": {
          name: "Living Room",
          points: Array.from({ length: buckets }, (_, i) => wave(i, 21.4, 0.8)),
        },
        bedroom: {
          name: "Bedroom",
          // A gap where the sensor dropped out, so the break in the line is
          // drawn at least once before anybody sees it on the real house.
          points: Array.from({ length: buckets }, (_, i) =>
            i > buckets * 0.3 && i < buckets * 0.36 ? null : wave(i, 19.8, 1.2)),
        },
        office: {
          name: "Office Thermostat",
          points: Array.from({ length: buckets }, (_, i) => wave(i, 22.1, 0.5)),
        },
      },
    },
    seasons: [[start + seconds * 0.08, start + seconds * 0.42]],
    demand: {
      "living-room": Array.from({ length: buckets }, (_, i) => (i % 17 < 4 ? 1 : 0)),
      bedroom: Array.from({ length: buckets }, (_, i) => (i % 11 < 5 ? 1 : 0)),
      office: Array.from({ length: buckets }, () => 0),
    },
    daily: Array.from({ length: 46 }, (_, i) => {
      const outdoor = i * 0.5;
      const hours = Math.max(0, 11 - outdoor * 0.72) + ((i % 4) - 1.5) * 0.5;
      return {
        date: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
        outdoor,
        hours: Math.max(0, hours),
      };
    }),
    balance_point: 14.6,
  };
}

// What a save sends back, so the page is answered as Home Assistant would.
const answer = (message) => {
  if (message.type === "room_thermostat/rooms/list") return { rooms: ROOMS, house: HOUSE };
  if (message.type === "room_thermostat/history") return history(message.span);
  if (message.type === "room_thermostat/rooms/update") {
    const sch = message.room.schedule;
    const why = sch && scheduleProblem(sch);
    if (why) throw { code: "invalid:schedule", message: why };
    const room = ROOMS.find((r) => r.id === message.room_id);
    Object.assign(room, message.room);
    const id = roomClimates().find((c) => STATES[c].attributes.room_id === room.id);
    if (id) { applySchedule(id); setTimeout(push, 0); }
    return { ...room, id: message.room_id };
  }
  if (message.type === "room_thermostat/rooms/create") return { ...message.room, id: "new-room" };
  if (message.type === "room_thermostat/rooms/delete") return { deleted: message.room_id };
  if (message.type === "room_thermostat/house/update") {
    const h = message.house;
    if ("mode" in h && !["schedule", "away", "off"].includes(h.mode)) throw { code: "invalid:mode", message: "Choose Schedule, Away or Off." };
    if (h.away_until != null && Date.parse(h.away_until) <= Date.now()) throw { code: "invalid:away_until", message: "Pick a time in the future." };
    if (h.away_temperature != null && (h.away_temperature < 5 || h.away_temperature > 25)) throw { code: "invalid:away_temperature", message: "Every room at: 5–25 °C." };
    Object.assign(HOUSE, h);
    houseModeChanged();
    return { ...HOUSE };
  }
  if (message.type === "history/history_during_period") return rateHistory(message);
  if (message.type === "ebus_boiler/link") { HOUSE.boiler_link = { entry_id: "boiler-entry", version: "0.1.11" }; return { entry_id: "rt" }; }
  if (message.type === "underfloor_heating/link") { HOUSE.ufh_link = { entry_id: "ufh-entry", version: "0.4.0" }; return { entry_id: "rt" }; }
  return {};
};

/** The climate attributes the backend sets when the house mode changes. */
function houseModeChanged() {
  for (const [id, st] of Object.entries(STATES)) {
    if (!id.startsWith("climate.") || st.attributes.room_id === undefined) continue;
    STATES[id] = { ...st, attributes: { ...st.attributes, house_mode: HOUSE.mode,
      effective_target: HOUSE.mode === "off" ? null : HOUSE.mode === "away" ? HOUSE.away_temperature : st.attributes.temperature } };
  }
  const el = document.querySelector("room-thermostat-page, ha-panel-room-thermostat-page");
  if (el) setTimeout(() => { el.hass = { ...window.PREVIEW_HASS, states: { ...STATES } }; }, 0);
}

/** The last hour of a room sensor, in the recorder's compressed shape. One room has too little to say. */
function rateHistory(message) {
  const id = message.entity_ids[0];
  const now = Date.now() / 1000;
  const slope = { "sensor.living_room_temp": 0.4, "sensor.bedroom_temp": 0.9, "sensor.office_temp": -0.3, "sensor.hall_temp": 0 }[id];
  if (slope === undefined) return { [id]: [{ s: "20.6", a: {}, lu: now - 600 }] };
  const base = Number(STATES[id]?.state || 20);
  const pts = [];
  for (let m = 45; m >= 0; m -= 5) pts.push({ s: (base - (slope * m) / 60 + (m % 10 ? 0.02 : -0.02)).toFixed(2), lu: now - m * 60 });
  pts[0].a = {};
  return { [id]: pts };
}

/** What the boiler and underfloor heating push on subscribe (their now_payload, trimmed to what the page reads). */
const FEEDS = {
  "ebus_boiler/subscribe": () => ({
    now: { status: { code: "S.04", label: "heating", phase: "heating" }, flame: true, modulation: 38, flow: 41.5 },
    control: { state: "controlled", enabled: true, last_sent_at: Date.now() / 1000 - 12, last_ok_at: Date.now() / 1000 - 12, flow_sent: 42 },
    requests: [
      { source: "room_thermostat.living-room_floor", kind: "floor", label: "Living Room floor", reason: "0.6 °C below target", flow: 42, winner: true },
      { source: "room_thermostat.hall_floor", kind: "floor", label: "Hall floor", reason: "0.8 °C below target", flow: 42, winner: true },
      { source: "room_thermostat.bedroom", kind: "radiator", label: "Bedroom", reason: "1.2 °C below target", flow: 40, winner: false },
    ],
  }),
  "underfloor_heating/subscribe": () => {
    const room = (id, role) => {
      const st = Object.values(STATES).find((s) => s.attributes?.room_id === id && s.entity_id.startsWith("climate."));
      return { id, name: st.attributes.friendly_name, temperature: st.attributes.current_temperature, target: st.attributes.temperature, role };
    };
    const loop = (n, name, rooms, valve = "open") => ({ n, name, relay: `switch.under_floor_heating_relay_${n}`, rooms, valve, flow: valve === "open" ? 1.9 : null });
    return {
      manifold: { supply: 38.4, return: 31.8 },
      loops: [
        loop(1, "Dining", [room("living-room", null)]),
        loop(2, "Sofa", [room("living-room", null)]),
        loop(3, "Island", [room("living-room", null)]),
        loop(4, "Cooker", [room("living-room", null)]),
        loop(5, "Loop 5", [room("hall", "opens"), room("utility", "closes"), { id: "storage", name: "Storage", temperature: null, target: null, role: null }]),
      ],
      shared: { 5: { opener: "hall", closer: "utility", margin: 1.5, why: "Hall is below target" } },
      settings: { actuator_s: 180 },
    };
  },
};

window.PREVIEW_ROOMS = ROOMS;
window.PREVIEW_HASS = {
  states: STATES,
  themes: {},
  config: { time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
  callWS: async (message) => answer(message),
  // A thermostat that does what it is told, so a nudged target stays nudged.
  callService: async (domain, service, data) => {
    const state = STATES[data.entity_id];
    if (!state) return {};
    const next = { ...state, attributes: { ...state.attributes } };
    const a = next.attributes;
    const scheduled = a.schedule_on && HOUSE.mode === "schedule";
    if (service === "set_temperature") {
      a.temperature = data.temperature;
      // The schedule's room changed by hand: a hold until the next change.
      if (scheduled) a.hold = { target: data.temperature, until: a.next_change?.at || null };
    }
    if (service === "set_hvac_mode") next.state = data.hvac_mode;
    if (domain === "room_thermostat" && service === "hold") {
      if (!scheduled) throw { code: "no_schedule", message: "This room has no schedule to hold against." };
      a.temperature = data.temperature;
      a.hold = { target: data.temperature, until: data.minutes ? new Date(Date.now() + data.minutes * 60000).toISOString() : a.next_change?.at || null };
    }
    if (domain === "room_thermostat" && service === "end_hold") {
      a.hold = null;
      if (a.scheduled_target != null) a.temperature = a.scheduled_target;
    }
    if (HOUSE.mode === "schedule") a.effective_target = a.temperature;
    STATES[data.entity_id] = next;
    window.PREVIEW_CALLS = [...(window.PREVIEW_CALLS || []), [domain, service, data]];
    push();
    return {};
  },
  connection: {
    subscribeEvents: async () => () => {},
    // Like home-assistant-js-websocket: resolves to an unsubscribe once the command is accepted.
    subscribeMessage: async (callback, message) => {
      const feed = FEEDS[message.type];
      const linked = message.type.startsWith("ebus") ? HOUSE.boiler_link : HOUSE.ufh_link;
      if (!feed || !linked) throw { code: "unknown_command", message: "Unknown command." };
      setTimeout(() => callback(feed()), 50);
      const timer = setInterval(() => callback(feed()), 10000);
      return () => clearInterval(timer);
    },
  },
  // The registry, for the room's area.
  areas: { ground: { area_id: "ground", name: "Ground floor" }, upstairs: { area_id: "upstairs", name: "Upstairs" } },
  devices: { d1: { id: "d1", area_id: "upstairs" } },
  entities: {
    "climate.living_room_thermostat": { entity_id: "climate.living_room_thermostat", area_id: "ground" },
    "climate.hall_thermostat": { entity_id: "climate.hall_thermostat", area_id: "ground" },
    "climate.bedroom_thermostat": { entity_id: "climate.bedroom_thermostat", device_id: "d1" },
  },
};
})();
