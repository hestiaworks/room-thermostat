/**
 * A house to draw, with no Home Assistant behind it, for tools/preview/preview.mjs.
 *
 * Seven rooms — a floor room on four loops (two sensors, AC boost ready), a
 * radiator room with the AC boosting and one of its two sensors silent, a
 * room cooling with a window open (paused), two rooms sharing one floor loop
 * and a sensorless store room following one of them, and a floor room kept
 * warm with a towel rail and a window just opened — with the boiler and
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
  bathroom: { on: false, every_day: true, weekdays: [], weekend: [] },
  storage: { on: false, every_day: true, weekdays: [], weekend: [] },
};
/** 0.22's room options, at their defaults; a room below overrides what it uses. */
const OPTIONS = {
  extra_sensors: [], stale_minutes: 90, windows: [], window_delay_min: 1, window_pause_cooling: true,
  boost_start: 1, boost_stop: 0.3, floor: false, keep_warm: false, keep_warm_margin: 3, follow: null, towel_rail: false,
};
const BASE = {
  humidity_sensor: null, cooler: null, heaters: [], inverted_heaters: [], visible_controls: [],
  cooling_strategy: "gated", offset_correction: false, parked_setpoint: 17,
  cool_cold_tolerance: 0.5, cool_hot_tolerance: 0.5, cool_min_on: 900, cool_min_off: 900,
  heat_cold_tolerance: 0.3, heat_hot_tolerance: 0.5, heat_min_on: 300, heat_min_off: 300,
  valve_travel: 180, allow_ac_heat: false, frost_temperature: 5, ...OPTIONS,
};

const ROOMS = [
  {
    id: "living-room", name: "Living Room", areas: ["living_room", "kitchen"],
    temperature_sensor: "sensor.living_room_temp",
    humidity_sensor: "sensor.living_room_humidity",
    cooler: "climate.living_room_ac", inverted_heaters: [], heaters: [],
    // Heated by Underfloor heating's loops 1–4; two sensors, two contacts (shut).
    ...OPTIONS, floor: true, extra_sensors: ["sensor.living_room_temp_2"],
    windows: ["binary_sensor.kitchen_window", "binary_sensor.terrace_door"],
    visible_controls: ["fan_mode", "swing_mode", "swing_horizontal_mode", "preset_mode"],
    cooling_strategy: "gated", offset_correction: false, parked_setpoint: 17,
    cool_cold_tolerance: 0.5, cool_hot_tolerance: 0.5,
    cool_min_on: 900, cool_min_off: 900,
    heat_cold_tolerance: 0.3, heat_hot_tolerance: 0.3,
    heat_min_on: 300, heat_min_off: 300,
    valve_travel: 180, allow_ac_heat: true, frost_temperature: 5,
  },
  {
    id: "bedroom", name: "Bedroom", areas: ["bedroom"],
    temperature_sensor: "sensor.bedroom_temp", humidity_sensor: "sensor.bedroom_humidity",
    cooler: "climate.bedroom_ac", heaters: ["valve.bedroom"], inverted_heaters: [],
    // Radiator and AC boost; the second sensor has gone silent.
    ...OPTIONS, extra_sensors: ["sensor.bedroom_temp_2"], windows: ["binary_sensor.bedroom_window"],
    visible_controls: ["fan_mode", "swing_mode"],
    cooling_strategy: "passthrough", offset_correction: false, parked_setpoint: 17,
    cool_cold_tolerance: 0.5, cool_hot_tolerance: 0.5,
    cool_min_on: 900, cool_min_off: 900,
    heat_cold_tolerance: 0.3, heat_hot_tolerance: 0.3,
    heat_min_on: 300, heat_min_off: 300,
    valve_travel: 180, allow_ac_heat: true, frost_temperature: 5,
    mix_air: true, mix_run: 600, mix_every: 3600, mix_when: "heating", mix_quiet_from: "23:00", mix_quiet_to: "07:00", mix_fan: null,
  },
  {
    // From before areas (0.24): no area yet, and still called "… Thermostat". Office is suggested.
    id: "office", name: "Office Thermostat", areas: [],
    temperature_sensor: "sensor.office_temp", humidity_sensor: null,
    cooler: "climate.office_ac", heaters: ["valve.office"], inverted_heaters: [],
    // Cooling with its window open: paused.
    ...OPTIONS, windows: ["binary_sensor.office_window"],
    visible_controls: ["fan_mode", "swing_mode", "preset_mode"],
    cooling_strategy: "passthrough", offset_correction: false, parked_setpoint: 17,
    cool_cold_tolerance: 0.5, cool_hot_tolerance: 0.5,
    cool_min_on: 900, cool_min_off: 900,
    heat_cold_tolerance: 0.3, heat_hot_tolerance: 0.3,
    heat_min_on: 300, heat_min_off: 300,
    valve_travel: 180, allow_ac_heat: false, frost_temperature: 5,
  },
  // Loop 5 is shared: Hall and Utility Room by their sensors, Storage (no sensor) follows Hall.
  ...[["hall", "Hall", "sensor.hall_temp", "sensor.hall_humidity"], ["utility", "Utility Room", "sensor.utility_temp", null]].map(([id, name, temp, hum]) => ({
    ...BASE, id, name, temperature_sensor: temp, humidity_sensor: hum, floor: true, frost_temperature: 7,
    areas: id === "hall" ? ["entryway"] : ["utility_room"],
  })),
  // No area in Home Assistant matches it: "no area".
  { ...BASE, id: "storage", name: "Storage", temperature_sensor: null, floor: true, follow: "hall", areas: [] },
  // Loop 6, kept warm all season, a towel rail, and a window opened 4 min ago.
  { ...BASE, id: "bathroom", name: "Bathroom", areas: ["bathroom"], temperature_sensor: "sensor.bathroom_temp", humidity_sensor: "sensor.bathroom_humidity",
    floor: true, keep_warm: true, towel_rail: true, windows: ["binary_sensor.bathroom_window"] },
];

for (const room of ROOMS) room.schedule = JSON.parse(JSON.stringify(SCHEDULES[room.id]));

const HOUSE = {
  outdoor_sensor: "weather.forecast_home", damping_hours: 30,
  season_dwell_hours: 6, heat_limit: 16, heat_limit_hysteresis: 1,
  cool_limit: 15, cool_limit_hysteresis: 1, heat_override: 4, cool_override: 4,
  boiler_link: window.PREVIEW_UNLINKED ? null : { entry_id: "boiler-entry", version: "0.1.11" },
  ufh_link: window.PREVIEW_UNLINKED ? null : { entry_id: "ufh-entry", version: "0.4.0" },
  mode: "schedule", away_until: null, away_temperature: 17,
  // 0.23: House.to_dict() carries the forecast's settings too; a Season save must not send them back.
  forecast_enabled: true, forecast_early_start: "suggest", forecast_boiler_flow: "suggest",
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
    // 0.22
    sensor_count: (extra.sensors || []).length, sensors: extra.sensors || [],
    window_open: extra.windowSince != null, window_since: extra.windowSince ?? null,
    window_paused: extra.windowSince != null && Date.now() / 1000 - extra.windowSince >= 60,
    ac_boosting: Boolean(extra.boosting), floor: Boolean(extra.floor), floor_demand: Boolean(extra.floor && extra.action === "heating"),
    keep_warm: Boolean(extra.keepWarm), follow: extra.follow ?? null, heat_call: extra.action === "heating",
    // 0.25
    mixing: extra.mixing ?? null, mixing_state: extra.mixing ? { until: extra.mixing.until, last_start: extra.mixing.until ? extra.mixing.until - 600 : Date.now() / 1000 - 1500 } : null,
  },
}];
const nowS = () => Date.now() / 1000;
/** A sensor as the climate reports it: value, whether it counts, when it last reported. */
const live = (id, value, minsAgo = 3, stale = 90) => ({ entity_id: id, value, live: minsAgo < stale });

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
  ["sensor.hallway_temp", "Hallway Temp", { device_class: "temperature" }, "19.8"],
  ["sensor.porch_temp", "Porch Temp", { device_class: "temperature" }, "8.4"],
  ["climate.living_room_ac", "Living Room AC", {}, "cool"],
  ["climate.bedroom_ac", "Bedroom AC", { hvac_action: "heating", hvac_modes: ["off", "heat", "cool", "fan_only"], fan_modes: ["auto", "low", "medium", "high"], fan_mode: "auto" }, "heat"],
  ["climate.office_ac", "Office AC", {}, "cool"],
  ["valve.bedroom", "Bedroom Radiator", {}, "open"],
  ["valve.office", "Office Radiator", {}, "closed"],
  ["sensor.hall_humidity", "Hall Humidity", { device_class: "humidity" }, "74"],
  ["sensor.utility_temp", "Utility Room Temp", { device_class: "temperature" }, "20.6"],
  ["sensor.living_room_temp_2", "Living Room Temp (sofa)", { device_class: "temperature" }, "21.6"],
  ["sensor.bedroom_temp_2", "Bedroom Temp (window side)", { device_class: "temperature" }, "19.5"],
  ["sensor.bathroom_temp", "Bathroom Temp", { device_class: "temperature" }, "24.1"],
  ["sensor.bathroom_humidity", "Bathroom Humidity", { device_class: "humidity" }, "63"],
  ["binary_sensor.kitchen_window", "Kitchen Window", { device_class: "window" }, "off"],
  ["binary_sensor.terrace_door", "Terrace Door", { device_class: "door" }, "off"],
  ["binary_sensor.bedroom_window", "Bedroom Window", { device_class: "window" }, "off"],
  ["binary_sensor.office_window", "Office Window", { device_class: "window" }, "on"],
  ["binary_sensor.bathroom_window", "Bathroom Window", { device_class: "window" }, "on"],
  ...[1, 2, 3, 4, 5, 6].map((n) => [`switch.under_floor_heating_relay_${n}`, `Floor relay ${n}`, {}, "on"]),
  ["switch.hall_floor", "Hall Floor Loop", {}, "off"],
  ["weather.forecast_home", "Forecast Home", { temperature: 19.4, temperature_unit: "°C", attribution: "Weather forecast from met.no, delivered by the Norwegian Meteorological Institute." }, "cloudy"],
];

/** Minutes since a contact opened. */
const OPENED = { "binary_sensor.office_window": 6, "binary_sensor.bathroom_window": 4 };
const STATES = Object.fromEntries([
  ...SOURCES.map(([entityId, name, attributes, state]) => [entityId, {
    entity_id: entityId, state, last_changed: ago(OPENED[entityId] ?? (entityId.startsWith("switch.") ? 190 : entityId.startsWith("valve.") ? 40 : 3)),
    // The bedroom's second sensor last reported 42 min ago.
    last_updated: ago(entityId === "sensor.bedroom_temp_2" ? 42 : OPENED[entityId] ?? 3),
    attributes: { friendly_name: name, ...attributes },
  }]),
  climate("climate.living_room_thermostat", "Living Room", "living-room", {
    mode: "heat", temperature: 21.5, humidity: 48, target: 22,
    action: "heating", heatingSeason: true, floor: true,
    sensors: [live("sensor.living_room_temp", 21.4), live("sensor.living_room_temp_2", 21.6, 8)],
  }),
  climate("climate.hall_thermostat", "Hall", "hall", {
    mode: "heat", temperature: 18.2, humidity: 74, target: 19, action: "heating", heatingSeason: true, floor: true,
    sensors: [live("sensor.hall_temp", 18.2)],
  }),
  climate("climate.utility_thermostat", "Utility Room", "utility", {
    mode: "heat", temperature: 20.6, humidity: undefined, target: 20, action: "idle", heatingSeason: true, floor: true,
    sensors: [live("sensor.utility_temp", 20.6)],
  }),
  climate("climate.storage_thermostat", "Storage", "storage", {
    mode: "heat", temperature: undefined, humidity: undefined, target: 21, action: "heating", heatingSeason: true,
    floor: true, follow: "hall", modes: ["off", "heat"],
  }),
  climate("climate.bathroom_thermostat", "Bathroom", "bathroom", {
    mode: "heat", temperature: 24.1, humidity: 63, target: 23, action: "heating", heatingSeason: true,
    floor: true, keepWarm: true, windowSince: nowS() - 4 * 60, modes: ["off", "heat"],
    sensors: [live("sensor.bathroom_temp", 24.1)],
  }),
  problemSensor("office", [{
    key: "sensor_silent", severity: "critical", title: "Temperature sensor silent for 1 h 42 min",
    detail: "No reading, so the room cannot tell how warm it is. Until a sensor reports, its heating runs 10 min in every hour so nothing can freeze. Check the sensor's battery or connection.",
    since: Math.floor(Date.now() / 1000) - 102 * 60, when: null,
  }, {
    key: "window", severity: "info", title: "Window open 6 min · cooling paused",
    detail: "Resumes when it closes. Frost protection still applies below 5 °C.", since: Math.floor(Date.now() / 1000) - 6 * 60, when: null,
  }]),
  problemSensor("hall", [{
    key: "humidity_high", severity: "info", title: "Humidity above 70 % for 3 h 20 min",
    detail: "Moisture can condense on cold walls and windows. Air the room or run an extractor.",
    since: null, when: "yesterday 21:00–00:20",
  }]),
  problemSensor("bedroom", [{
    key: "sensor_silent:sensor.bedroom_temp_2", severity: "warning", title: "Sensor 2 silent for 42 min",
    detail: "Left out of the average until it reports again. The room runs on sensor.bedroom_temp. Check the sensor's battery.",
    since: Math.floor(Date.now() / 1000) - 42 * 60, when: null,
  }]),
  problemSensor("bathroom", [{
    key: "window", severity: "info", title: "Window open 4 min",
    detail: "Resumes when it closes. Frost protection still applies below 5 °C.", since: Math.floor(Date.now() / 1000) - 4 * 60, when: null,
  }]),
  problemSensor("storage", []),
  climate("climate.bedroom_thermostat", "Bedroom", "bedroom", { mixing: { on: true, until: Date.now() / 1000 + 360, next_at: null, why_not: null, fan: "low" },
    mode: "heat", temperature: 19.8, humidity: 52, target: 21,
    action: "heating", heatingSeason: true, boosting: true,
    sensors: [live("sensor.bedroom_temp", 19.8), live("sensor.bedroom_temp_2", 19.5, 42, 30)],
  }),
  climate("climate.office_thermostat", "Office Thermostat", "office", {
    mode: "cool", temperature: null, humidity: undefined, target: 24,
    action: "idle", heatingSeason: true, windowSince: nowS() - 6 * 60,
    modes: ["off", "cool", "dry", "fan_only"], sensors: [live("sensor.office_temp", 22.1, 102)],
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

/*
 * 0.22's history and weather answers. Shapes as history_ws.py sends them; the
 * numbers are made up here, in the preview, and nowhere else. Utility Room
 * has no readings at all, so "rooms without a sensor are left out" is drawn.
 */
const SECONDS = { "24h": 86400, "7d": 604800, "30d": 2592000 };
const COUNT = { "24h": 96, "7d": 168, "30d": 120 };
const MEANS = { "living-room": 21.4, bedroom: 19.8, office: 22.1, hall: 18.6, utility: null };
const roomWave = (mean, i, count, days, k) =>
  mean === null ? null : mean - 0.9 * Math.cos((i / count) * days * 2 * Math.PI + k) + Math.sin(i * (0.7 + k * 0.13)) * 0.12;

/** The comparison's window, as the server works it out: the period before, 364 days back, or the one picked (0.24.3). */
const cmpWindow = (message, start, end) => ({
  kind: message.compare,
  start: message.compare === "custom" ? message.compare_start : message.compare === "last_year" ? start - 364 * 86400 : start - (end - start),
  end: message.compare === "custom" ? message.compare_end : message.compare === "last_year" ? end - 364 * 86400 : start,
});

function houseHistory(message) {
  const end = message.span === "custom" ? Math.min(message.end, Date.now() / 1000) : Date.now() / 1000;
  const start = message.span === "custom" ? message.start : end - SECONDS[message.span];
  const count = COUNT[message.span] || 120;
  const days = (end - start) / 86400;
  const rooms = ROOMS.map((room, k) => ({
    id: room.id, name: room.name,
    points: Array.from({ length: count }, (_, i) => roomWave(MEANS[room.id] ?? null, i, count, days, k)),
  }));
  const figures = (shift, scale) => Object.fromEntries(rooms.map((room, k) => {
    const seen = room.points.filter((p) => p !== null);
    if (!seen.length) return [room.id, { cold: null, warm: null, swing: null, ran: null, below: null, below_kh: null }];
    const cold = Math.min(...seen) - shift, warm = Math.max(...seen) + shift / 2;
    const ran = [9.5, 11.2, 6.1, 7.4, 0][k] * days * scale;
    const below = [0.8, 2.1, 0.3, 1.4, 0][k] * days * scale;
    return [room.id, { cold, warm, swing: warm - cold, ran, cooled: 0, below, below_kh: below * 0.45, days: null, known: null }];
  }));
  return {
    start, end, buckets: count,
    outdoor: Array.from({ length: count }, (_, i) => 3 - 4 * Math.cos((i / count) * days * 2 * Math.PI) - (i / count) * 2),
    rooms,
    table: { source: "states", rooms: figures(0, 1) },
    compare: message.compare ? {
      ...cmpWindow(message, start, end),
      // 0.23: the earlier period's lines, drawn faint under this one.
      outdoor: Array.from({ length: count }, (_, i) => 5.4 - 4 * Math.cos((i / count) * days * 2 * Math.PI + 0.6)),
      series: Object.fromEntries(rooms.map((room, k) => [room.id, room.points.map((p, i) => (p === null ? null : p - 0.5 + Math.sin(i * 0.31 + k) * 0.6))])),
      source: "days", rooms: Object.fromEntries(Object.entries(figures(0.6, 1.12)).map(([id, r]) =>
        [id, { ...r, below: r.below === null ? null : r.below * 2.4, below_kh: r.below_kh === null ? null : r.below_kh * 2.2, days: Math.round(days), known: Math.round(days) }])),
    } : null,
  };
}

function roomHistory(message) {
  const end = message.span === "custom" ? Math.min(message.end, Date.now() / 1000) : Date.now() / 1000;
  const start = message.span === "custom" ? message.start : end - SECONDS[message.span];
  const count = COUNT[message.span] || Math.min(240, Math.max(48, Math.round((end - start) / 3600)));
  const days = (end - start) / 86400;
  const room = ROOMS.find((r) => r.id === message.room_id) || ROOMS[0];
  const k = ROOMS.indexOf(room);
  const mean = MEANS[room.id] ?? 20;
  const temp = Array.from({ length: count }, (_, i) => roomWave(mean, i, count, days, k));
  const target = Array.from({ length: count }, (_, i) => {
    const h = (((i / count) * days * 24) + new Date(start * 1000).getHours()) % 24;
    return h < 6.5 || h >= 22.5 ? mean - 1 : mean + 0.4;
  });
  const heatingFlags = temp.map((t, i) => t < target[i] - 0.1);
  const spans = (flags) => {
    const out = [];
    let from = null;
    flags.concat([false]).forEach((on, i) => {
      if (on && from === null) from = i;
      if (!on && from !== null) { out.push([start + (from / count) * (end - start), start + (i / count) * (end - start)]); from = null; }
    });
    return out;
  };
  const floor = room.floor === true || room.heaters.some((h) => h.includes("under_floor"));
  const lanes = [{ kind: floor ? "floor" : "radiator", spans: spans(heatingFlags) }];
  if (room.allow_ac_heat && room.cooler) lanes.push({ kind: "ac", spans: spans(temp.map((t, i) => t < target[i] - 1)) });
  // 0.25: the fan's runs (10 min each hour while heating) and the windows.
  if (room.mix_air) lanes.push({ kind: "mix", spans: spans(heatingFlags.map((on, i) => on && Math.floor(((i / count) * days * 24 * 60)) % 60 < 10)) });
  if ((room.windows || []).length) lanes.push({ kind: "window", spans: spans(temp.map((_, i) => { const h = ((i / count) * days * 24) % 24; return (h > 9.3 && h < 9.55) || (h > 13.1 && h < 13.3) || (h > 21.6 && h < 21.8); })) });
  const coldI = temp.indexOf(Math.min(...temp)), warmI = temp.indexOf(Math.max(...temp));
  const at = (i) => start + (i / count) * (end - start);
  const ran = heatingFlags.filter(Boolean).length * (end - start) / count / 3600;
  return {
    start, end, buckets: count, temp, target,
    humidity: room.humidity_sensor ? Array.from({ length: count }, (_, i) => 50 + 22 * Math.max(0, Math.sin((i / count) * days * 2 * Math.PI * 1.0 - 2.2)) - 4 * Math.cos(i * 0.3)) : null,
    outdoor: Array.from({ length: count }, (_, i) => 3 - 4 * Math.cos((i / count) * days * 2 * Math.PI)),
    heating: spans(heatingFlags), lanes,
    figures: { cold: temp[coldI], cold_at: at(coldI), warm: temp[warmI], warm_at: at(warmI), ran, source: "states" },
    ac_ran: room.allow_ac_heat ? 1.2 * days : null,
    rates: room.id === "utility" ? { heat: null, cool: null, over: null } : {
      heat: { rate: floor ? 0.35 : 0.9, runs: 11 },
      cool: { rate: -0.3, spans: 6, outside: 4 },
      over: { rise: floor ? 0.6 : 0.2, count: 9, last: { from: mean + 0.1, peak: mean + (floor ? 0.7 : 0.3), peak_at: end - 9 * 3600, stopped_at: end - 12 * 3600 } },
    },
    humidity_notes: room.id === "living-room" ? [] : room.humidity_sensor ? [{ kind: "wet", from: end - 20 * 3600, to: end - 16.7 * 3600 }] : [],
    // 0.23: the earlier period, its lines and its figures.
    compare: message.compare ? {
      ...cmpWindow(message, start, end),
      temp: temp.map((t, i) => (t === null ? null : t - 0.4 + Math.sin(i * 0.33) * 0.45)),
      outdoor: Array.from({ length: count }, (_, i) => 5.4 - 4 * Math.cos((i / count) * days * 2 * Math.PI)),
      figures: { cold: temp[coldI] - 0.6, warm: temp[warmI] + 0.4, ran: ran * 1.1, source: "days" },
      ac_ran: room.allow_ac_heat ? 1.8 * days : null,
    } : null,
  };
}

/** One preview day, `back` days before today; `colder` takes that many degrees off (the comparison). */
function weatherDay(d, back, colder = 0) {
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (back === 40 || back === 41) return { date: iso, known: false };
  const out = 3.6 + 12 * Math.pow(back / 89, 1.1) + Math.sin(back * 1.31) * 1.7 - ([12, 13, 14].includes(back) ? 5 : 0) - colder;
  const cloud = [5, 6].includes(back) ? 10 : Math.round(62 + Math.sin(back * 1.07) * 28);
  const wind = [12, 13, 14].includes(back) ? 10.5 : 2.6 + Math.abs(Math.sin(back * 0.83)) * 3.6;
  let heat = Math.max(0, 1.45 * (14.4 - out)) * (wind >= 7 ? 1.18 : 1) * (cloud < 30 ? 0.88 : 1);
  heat = Math.min(24, heat) * (back === 0 ? 0.55 : 1);
  const old = back > 60;
  return {
    date: iso, known: true, today: back === 0, source: old ? "statistics" : "states",
    out, out_min: out - 2.8, out_max: out + 2.4, wind: old ? null : wind, gust: old ? null : wind * 1.6, cloud: old ? null : cloud,
    heat, cool: out > 19.5 ? (out - 19.5) * 2 : 0, inside: 21 + Math.sin(back * 0.9) * 0.15,
    rooms: Object.fromEntries(ROOMS.filter((r) => MEANS[r.id] !== null).map((r, k) => [r.id, heat * [1.08, 1.0, 0.9, 1.35][k]])),
  };
}

/** The first day the preview's day log has: 120 days back, so "Same period last year" is greyed. */
const WX_KEPT = 120;

function weatherDays(message) {
  const custom = message.span === "custom";
  const lastDay = custom ? new Date(Math.min(message.end - 1, Date.now() / 1000) * 1000) : new Date();
  const n = custom ? Math.max(1, Math.round((lastDay.getTime() / 1000 - message.start) / 86400 + 0.5)) : { "7d": 7, "30d": 30, "90d": 90 }[message.span];
  const shiftBack = custom ? Math.round((Date.now() - lastDay.getTime()) / 86400000) : 0;
  const today = new Date(lastDay);
  const now = new Date();
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000;
  const days = Array.from({ length: n }, (_, j) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (n - 1 - j));
    return weatherDay(d, n - 1 - j + shiftBack);
  });
  // 0.24.4: the earlier period, day for day; null for a day the log does not have.
  let compare = null;
  if (message.compare) {
    const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (n - 1));
    const back = message.compare === "previous" ? n : message.compare === "last_year" ? 364 : null;
    const c0 = back !== null ? new Date(first.getFullYear(), first.getMonth(), first.getDate() - back) : new Date(message.compare_start * 1000);
    const cLast = back !== null ? new Date(today.getFullYear(), today.getMonth(), today.getDate() - back) : new Date((message.compare_end - 1) * 1000);
    const rows = Array.from({ length: n }, (_, i) => {
      const d = new Date(c0.getFullYear(), c0.getMonth(), c0.getDate() + i, 12);
      const ago = Math.round((midnight(now) - midnight(d)) / 86400);
      if (d > cLast || ago > WX_KEPT || ago < 0) return null;
      const row = weatherDay(d, ago, 1.6);
      return row.known ? { ...row, today: ago === 0 } : null;
    });
    const whole = rows.filter((r) => r && !r.today);
    compare = {
      kind: message.compare, start: midnight(c0), end: midnight(new Date(c0.getFullYear(), c0.getMonth(), c0.getDate() + Math.min(n, Math.round((midnight(cLast) - midnight(c0)) / 86400) + 1))),
      days: rows,
      effects: whole.length >= 10 ? { heating_days: whole.length, needed: 10, per_degree: 1.62, starts_below: 13.8, windy: { pct: 22, days: 3, others: whole.length - 3 }, sunny: null }
        : { heating_days: whole.length, needed: 10, per_degree: null, starts_below: null, windy: null, sunny: null },
    };
  }
  const enough = n >= 30;
  const t0 = Math.ceil(Date.now() / 3600000) * 3600;
  return {
    days,
    effects: enough ? { heating_days: n === 30 ? 29 : 61, needed: 10, per_degree: 1.45, starts_below: 14.4, windy: { pct: 18, days: 3, others: 26 }, sunny: { pct: -12, days: 2, others: 27 } }
      : { heating_days: 6, needed: 10, per_degree: null, starts_below: null, windy: null, sunny: null },
    rooms: enough ? [["hall", 0.12, 31, 29], ["bedroom", 0.09, 12, 29], ["living-room", 0.08, 9, 29], ["office", 0.05, 6, 29]]
      .map(([id, per, windy, hd]) => ({ id, name: ROOMS.find((r) => r.id === id).name, per_degree: per, windy, heating_days: hd }))
      : ROOMS.filter((r) => MEANS[r.id] !== null).map((r) => ({ id: r.id, name: r.name, per_degree: null, windy: null, heating_days: 6 })),
    source: { entity_id: "weather.forecast_home", outdoor: HOUSE.outdoor_sensor, name: "Forecast Home", met_no: true },
    forecast: Array.from({ length: 49 }, (_, k) => ({ t: t0 + k * 3600, temp: 4.2 - 7.5 * Math.sin(Math.min(1, k / 30) * Math.PI / 2) + Math.sin(k * 0.26) * 1.2 })),
    first_day: (() => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - WX_KEPT); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })(),
    compare,
  };
}

/*
 * 0.23's forecast. window.PREVIEW_FORECAST picks the state: "off" (switched off, still collecting),
 * "collecting", "ready" (the default) or "acts" (ready, one part acting).
 */
const FC = { enabled: true, early_start: "suggest", boiler_flow: "suggest" };
function forecast() {
  const kind = window.PREVIEW_FORECAST || "ready";
  const ready = kind === "ready" || kind === "acts";
  if (kind === "acts" && !window.__fcTouched) FC.early_start = "act";
  if (kind === "off" && !window.__fcTouched) FC.enabled = false;
  const on = FC.enabled;
  const t0 = Math.floor(Date.now() / 3600000) * 3600;
  const K = [[0, 3.5], [15, -3.2], [23, 0.2], [37, -6.9], [48, 0.8]];
  const temp = (k) => { let j = 0; while (K[j + 1][0] < k) j++; const [ka, va] = K[j], [kb, vb] = K[j + 1]; const u = (k - ka) / (kb - ka); return va + (vb - va) * (1 - Math.cos(u * Math.PI)) / 2; };
  const windy = (k) => k >= 27 && k <= 40;
  const hours = Array.from({ length: 48 }, (_, k) => ({ t: t0 + k * 3600, outside: temp(k), wind: windy(k) ? 8 : 3,
    heat_h: ready ? Math.min(1, Math.max(0, 0.029 * (14 - temp(k))) * (windy(k) ? 1.15 : 1)) : null }));
  const at = (h) => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(h, h === 4 ? 50 : 30, 0, 0); return d.getTime() / 1000; };
  const part = (mode) => (!ready ? "collecting" : mode === "act" ? "acts" : "suggests");
  return {
    // Shapes as forecaster.py's payload sends them: moments in epoch seconds.
    enabled: on, state: !on ? "off" : ready ? "ready" : "collecting", source: "weather.forecast_home",
    progress: ready ? { days: 34, need: 30, low: -5, high: 12, spread: 17, spread_need: 10 } : { days: 12, need: 30, low: -3, high: 9, spread: 12, spread_need: 10 },
    learned: ready ? { days: 34, low: -5, high: 12 } : null,
    hours,
    tomorrow: ready ? { hours_per_room: 11.2, today_hours: 9.1, coldest: { t: t0 + 37 * 3600, temp: -6.9 } } : null,
    yesterday: ready ? { predicted: 9.5, actual: 10.2 } : null,
    parts: {
      tomorrow: { state: part("suggest") },
      early_start: { mode: FC.early_start, state: part(FC.early_start), suggestions: ready ? [{ room_id: "living-room", room: "Living Room", change_at: at(6), start_at: at(4), rate: 0.3, outside: -6 }] : [] },
      boiler_flow: { mode: FC.boiler_flow, state: part(FC.boiler_flow), note: null, suggestion: ready ? { from_flow: 40, to_flow: 44, raise: 4, start: t0 + 30 * 3600, end: t0 + 42 * 3600, coldest: -7, coldest_at: t0 + 37 * 3600, wind: 8 } : null },
    },
  };
}

/** Home Assistant's areas (0.24), and the temperature and humidity sensors placed in each. */
const HA_AREAS = [
  ["bathroom", "Bathroom", [["sensor.bathroom_temp", "temperature"], ["sensor.bathroom_humidity", "humidity"]]],
  ["bedroom", "Bedroom", [["sensor.bedroom_temp", "temperature"], ["sensor.bedroom_temp_2", "temperature"], ["sensor.bedroom_humidity", "humidity"]]],
  ["entryway", "Entryway", [["sensor.hall_temp", "temperature"], ["sensor.hall_humidity", "humidity"]]],
  ["hallway", "Hallway", [["sensor.hallway_temp", "temperature"]]],
  ["heating", "Heating", []],
  ["kitchen", "Kitchen", []],
  ["living_room", "Living Room", [["sensor.living_room_temp", "temperature"], ["sensor.living_room_temp_2", "temperature"], ["sensor.living_room_humidity", "humidity"]]],
  ["office", "Office", [["sensor.office_temp", "temperature"]]],
  ["porch", "Porch", [["sensor.porch_temp", "temperature"]]],
  ["stairs", "Stairs", []],
  ["utility_room", "Utility Room", [["sensor.utility_temp", "temperature"]]],
];
/** As websocket.ws_areas answers: suggestions by name (ignoring "Thermostat") or by the room's sensor. */
function areasAnswer() {
  const plain = (n) => String(n || "").toLowerCase().split(/\s+/).filter((w) => w && w !== "thermostat").join(" ");
  const taken = new Set(ROOMS.flatMap((r) => r.areas || []));
  const suggestions = {};
  for (const r of ROOMS) {
    if ((r.areas || []).length) continue;
    const found = HA_AREAS.filter(([id, name, sensors]) => !taken.has(id)
      && (plain(name) === plain(r.name) || sensors.some(([e]) => e === r.temperature_sensor))).map(([id]) => id);
    if (found.length) { suggestions[r.id] = found; found.forEach((a) => taken.add(a)); }
  }
  const sugFor = Object.fromEntries(Object.entries(suggestions).flatMap(([rid, ids]) => ids.map((a) => [a, rid])));
  return {
    areas: HA_AREAS.map(([id, name, sensors]) => {
      const room = ROOMS.find((r) => (r.areas || []).includes(id));
      return { id, name, room: room ? { id: room.id, name: room.name } : null,
        sensors: sensors.map(([entity_id, device_class]) => ({ entity_id, device_class, name: entity_id })),
        suggested: id in sugFor, suggested_for: sugFor[id] || null };
    }),
    suggestions,
  };
}

// What a save sends back, so the page is answered as Home Assistant would.
// Linked modules: window.PREVIEW_LINKS picks what the section shows — "all" (default), "none" (the
// second module not linked), "missing" (the second not installed), "update" (the first too old), "newer" (the first linked, with what updating it adds).
// Link and Unlink are recorded in window.PREVIEW_LINK_CALLS and change what the next load shows;
// window.PREVIEW_UNLINK_FAILS makes Unlink fail as when the other module refuses.
const linksPreview = (self, version, others, linkTypes, unlinkType) => {
  const unlinked = new Set();
  const linked = new Set();
  const calls = (window.PREVIEW_LINK_CALLS = []);
  const out = {
    [`${self}/links`]: () => {
      const mode = window.PREVIEW_LINKS || "all";
      return { self, version, modules: others.map(([domain, ver, needs, facts], i) => {
        let state = mode === "none" && i === 1 ? "none" : mode === "missing" && i === 1 ? "missing" : mode === "update" && i === 0 ? "update" : "linked";
        if (unlinked.has(domain)) state = "none";
        if (linked.has(domain)) state = "linked";
        return { domain, state, version: state === "missing" ? null : state === "update" ? "0.1.9" : ver,
          needs: state === "update" ? "0.1.12" : null,
          newer: mode === "newer" && i === 0 ? { version: "9.9.0", what: "something new" } : null,
          facts: { ...facts, at: typeof facts.at === "number" ? Date.now() / 1000 - facts.at : null } };
      }) };
    },
    [unlinkType]: (msg) => {
      calls.push(["unlink", msg.domain]);
      if (window.PREVIEW_UNLINK_FAILS) throw { code: "refused", message: `${msg.domain} did not unlink: busy` };
      unlinked.add(msg.domain); linked.delete(msg.domain); return { unlinked: msg.domain }; },
  };
  for (const [type, domainOf] of linkTypes) {
    out[type] = (msg) => { const d = domainOf(msg); calls.push(["link", d]); linked.add(d); unlinked.delete(d); return { linked: d }; };
  }
  return out;
};
const LINKS = linksPreview("room_thermostat", "0.24.5", [["ebus_boiler", "0.1.21", "0.1.0", { at: 12, count: 3 }],
  ["underfloor_heating", "0.5.3", "0.1.0", { at: 8, count: 4 }]],
  [["ebus_boiler/link", () => "ebus_boiler"], ["underfloor_heating/link", () => "underfloor_heating"]], "room_thermostat/links/unlink");

const answer = (message) => {
  if (LINKS[message.type]) return LINKS[message.type](message);
  if (message.type === "room_thermostat/areas") return areasAnswer();
  if (message.type === "room_thermostat/rooms/list") return { rooms: ROOMS, house: HOUSE };
  if (message.type === "room_thermostat/history") return history(message.span);
  if (message.type === "room_thermostat/house_history") return houseHistory(message);
  if (message.type === "room_thermostat/room_history") return roomHistory(message);
  if (message.type === "room_thermostat/weather") return weatherDays(message);
  if (message.type === "room_thermostat/forecast") return forecast();
  if (message.type === "room_thermostat/forecast/settings") {
    for (const k of ["early_start", "boiler_flow"]) if (k in message && !["suggest", "act"].includes(message[k])) throw { code: `invalid:${k}`, message: "Choose Suggest only or Act on its own." };
    window.__fcTouched = true;
    for (const k of ["enabled", "early_start", "boiler_flow"]) if (k in message) { FC[k] = message[k]; HOUSE[`forecast_${k}`] = message[k]; }
    return forecast();
  }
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
  if (message.type === "room_thermostat/rooms/create") {
    const taken = (message.room.areas || []).map((a) => [a, ROOMS.find((r) => (r.areas || []).includes(a))]).find(([, r]) => r);
    if (taken) throw { code: "invalid:areas", message: `${HA_AREAS.find(([id]) => id === taken[0])?.[1] || taken[0]} is already in ${taken[1].name}. An area belongs to one room only.` };
    return { ...message.room, id: "new-room" };
  }
  if (message.type === "room_thermostat/rooms/delete") return { deleted: message.room_id };
  if (message.type === "room_thermostat/house/update") {
    const h = message.house;
    if ("mode" in h && !["schedule", "away", "off"].includes(h.mode)) throw { code: "invalid:mode", message: "Choose Schedule, Away or Off." };
    if (h.away_until != null && Date.parse(h.away_until) <= Date.now()) throw { code: "invalid:away_until", message: "Pick a time in the future." };
    if (h.away_temperature != null && (h.away_temperature < 5 || h.away_temperature > 25)) throw { code: "invalid:away_temperature", message: "Every room at: 5–25 °C." };
    // As the server: these are booleans and words, and a number or null for them is refused.
    if ("forecast_enabled" in h && typeof h.forecast_enabled !== "boolean") throw { code: "invalid:forecast_enabled", message: "Use the forecast must be on or off." };
    for (const k of ["forecast_early_start", "forecast_boiler_flow"]) if (k in h && !["suggest", "act"].includes(h[k])) throw { code: `invalid:${k}`, message: "Choose Suggest only or Act on its own." };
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
      { source: "room_thermostat.bathroom_floor", kind: "floor", label: "Bathroom floor", reason: "wants heat", flow: 42, winner: true },
    ],
  }),
  "underfloor_heating/subscribe": () => {
    const room = (id, role) => {
      const st = Object.values(STATES).find((s) => s.attributes?.room_id === id && s.entity_id.startsWith("climate."));
      return { id, name: st.attributes.friendly_name, temperature: st.attributes.current_temperature, target: st.attributes.temperature, role };
    };
    // Underfloor heating 0.5 sends the areas each loop heats; PREVIEW_UFH_NO_AREAS is an older one.
    const AREAS_OF = { 1: ["living_room", "kitchen"], 2: ["living_room", "kitchen"], 3: ["living_room", "kitchen"], 4: ["living_room", "kitchen"], 5: ["entryway", "utility_room"], 6: ["bathroom"] };
    const loop = (n, name, rooms, valve = "open") => ({ n, name, relay: `switch.under_floor_heating_relay_${n}`, rooms, valve, flow: valve === "open" ? 1.9 : null,
      ...(window.PREVIEW_UFH_NO_AREAS ? {} : { areas: AREAS_OF[n] }) });
    return {
      manifold: { supply: 38.4, return: 31.8 },
      loops: [
        loop(1, "Dining", [room("living-room", null)]),
        loop(2, "Sofa", [room("living-room", null)]),
        loop(3, "Island", [room("living-room", null)]),
        loop(4, "Cooker", [room("living-room", null)]),
        loop(5, "Loop 5", [room("hall", "opens"), room("utility", "closes"), { ...room("storage", null), temperature: null, target: null }]),
        loop(6, "Bathroom", [room("bathroom", null)]),
      ],
      shared: { 5: { opener: "hall", closer: "utility", margin: 1.5, why: "Hall is below target" } },
      settings: { actuator_s: 180, window_pause: true, window_delay_s: 900 },
    };
  },
};

window.PREVIEW_ROOMS = ROOMS;
window.PREVIEW_AREAS = HA_AREAS;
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
  areas: Object.fromEntries(HA_AREAS.map(([id, name]) => [id, { area_id: id, name }])),
  devices: { d1: { id: "d1", area_id: "bedroom" } },
  entities: {
    "climate.living_room_thermostat": { entity_id: "climate.living_room_thermostat", area_id: "living_room" },
    "climate.hall_thermostat": { entity_id: "climate.hall_thermostat", area_id: "entryway" },
    "climate.bedroom_thermostat": { entity_id: "climate.bedroom_thermostat", device_id: "d1" },
  },
};
})();
