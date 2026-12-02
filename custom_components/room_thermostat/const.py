"""Names and defaults. No logic lives here."""

DOMAIN = "room_thermostat"

# Which kind of config entry this is. Rooms created before seasons existed
# carry no such key, and are rooms.
CONF_ENTRY_TYPE = "entry_type"
ENTRY_ROOM = "room"
ENTRY_HUB = "hub"

CONF_TEMPERATURE_SENSOR = "temperature_sensor"
CONF_HUMIDITY_SENSOR = "humidity_sensor"
CONF_COOLER = "cooler"
CONF_HEATERS = "heaters"
CONF_VALVE_TRAVEL = "valve_travel"
CONF_COOLING_STRATEGY = "cooling_strategy"
CONF_OFFSET_CORRECTION = "offset_correction"
CONF_PARKED_SETPOINT = "parked_setpoint"
CONF_COOL_COLD_TOLERANCE = "cool_cold_tolerance"
CONF_COOL_HOT_TOLERANCE = "cool_hot_tolerance"
CONF_COOL_MIN_ON = "cool_min_on"
CONF_COOL_MIN_OFF = "cool_min_off"
CONF_HEAT_COLD_TOLERANCE = "heat_cold_tolerance"
CONF_HEAT_HOT_TOLERANCE = "heat_hot_tolerance"
CONF_HEAT_MIN_ON = "heat_min_on"
CONF_HEAT_MIN_OFF = "heat_min_off"
CONF_INVERTED_HEATERS = "inverted_heaters"
CONF_VISIBLE_CONTROLS = "visible_controls"
CONF_ALLOW_AC_HEAT = "allow_ac_heat"
CONF_FROST_TEMPERATURE = "frost_temperature"

# The air conditioner controls a room may show. A unit can report a capability
# its owner never uses, or does not really have.
CONTROLS = ("fan_mode", "swing_mode", "swing_horizontal_mode", "preset_mode")

STRATEGY_PASSTHROUGH = "passthrough"
STRATEGY_GATED = "gated"

# Verbatim from the spec.
DEFAULT_VALVE_TRAVEL = 180.0
DEFAULT_PARKED_SETPOINT = 17.0
DEFAULT_COOL_TOLERANCE = 0.5
DEFAULT_COOL_MIN_ON = 900.0
DEFAULT_COOL_MIN_OFF = 900.0
DEFAULT_HEAT_TOLERANCE = 0.3
DEFAULT_HEAT_MIN_ON = 300.0
DEFAULT_HEAT_MIN_OFF = 300.0
DEFAULT_FROST_TEMPERATURE = 5.0
# How far above the frost temperature the room must climb before frost
# protection releases, so it cannot chatter at the threshold.
DEFAULT_FROST_RECOVERY = 1.0

SIGNAL_DEMAND = "room_thermostat_demand"
# A room's heat call changed (room id): the rooms that follow it look again.
SIGNAL_CALL = "room_thermostat_call"
# What a floor room asks Underfloor heating for (room id, payload or None).
SIGNAL_FLOOR = "room_thermostat_floor"
# The blind duty cycle used when a room's sensor is unavailable: ten minutes of
# heat an hour, which cannot overheat a room quickly nor let one freeze slowly.
DEFAULT_WARM_ON = 600.0
DEFAULT_WARM_OFF = 3000.0

# --- the house's seasons -------------------------------------------------

CONF_OUTDOOR_SENSOR = "outdoor_sensor"
CONF_DAMPING_HOURS = "damping_hours"
CONF_SEASON_DWELL = "season_dwell_hours"
CONF_HEAT_LIMIT = "heat_limit"
CONF_HEAT_LIMIT_HYSTERESIS = "heat_limit_hysteresis"
CONF_COOL_LIMIT = "cool_limit"
CONF_COOL_LIMIT_HYSTERESIS = "cool_limit_hysteresis"
CONF_HEAT_OVERRIDE = "heat_override"
CONF_COOL_OVERRIDE = "cool_override"

# Verbatim from the spec, as amended on 15 September: a thirty-hour average
# leaves 0.9 of daily ripple, which a mild autumn's one degree of margin can
# absorb, and the dwell is what stops a few hours of anything counting as a
# season.
DEFAULT_DAMPING_HOURS = 30.0
DEFAULT_SEASON_DWELL_HOURS = 6.0
DEFAULT_HEAT_LIMIT = 16.0
DEFAULT_COOL_LIMIT = 15.0
DEFAULT_LIMIT_HYSTERESIS = 1.0
DEFAULT_SEASON_OVERRIDE = 4.0

# Readings outside this band are a fault, not a preference: a sensor in
# October sun reads 40, and one that has failed reads nonsense. Not an option,
# because a house where -50 is a real reading is not this one.
SANE_OUTDOOR = (-50.0, 60.0)
# How long an outdoor source may be missing before a human is told.
OUTDOOR_LOST_SECONDS = 3600.0
# How long a room's own sensor may be missing before a human is told. After a
# restart every sensor reads unavailable until its integration reports, which
# here takes most of a minute; a warning in that window is a false alarm.
SENSOR_LOST_SECONDS = 300.0

# --- the record the page edits -------------------------------------------

STORE_KEY = "room_thermostat.rooms"
STORE_VERSION = 1

# The set of rooms changed: something has to be built or taken away.
SIGNAL_ROOMS = "room_thermostat_rooms"
# One room's settings changed, by id. Its entities re-read and re-subscribe.
SIGNAL_ROOM = "room_thermostat_room"
# The damped outdoor average, whenever it is recomputed. One sensor owns the
# filter and the other publishes it, rather than reading it back out of the
# first one's attributes and depending on which platform set up first.
SIGNAL_OUTDOOR_AVERAGE = "room_thermostat_outdoor_average"

# --- the page ------------------------------------------------------------

# House · Linked modules. Below FLOW_FROM nothing flows between the two (Update needed): every
# Boiler takes request_heat, every Underfloor heating set_room_demand. A linked module older than
# NEWER still works, and the row says what updating it adds.
FLOW_FROM = {"ebus_boiler": "0.1.0", "underfloor_heating": "0.1.0"}
# One version per module: the newest that adds something this module uses. Boiler 0.1.17 took the
# forecast's minimum flow; 0.1.24 reads each radiator room's temperature, target, warming rate and the
# outdoor average, without which its adaptive flow and weather curve never act.
NEWER = {"ebus_boiler": ("0.1.24", "adaptive flow and the weather curve")}

PAGE_COMPONENT = "room-thermostat-page"
PAGE_URL_PATH = "room-thermostat"
# Keep the query string in step with the manifest version: a browser serves
# the cached page until it changes, so a drift ships code nobody loads.
PAGE_MODULE_URL = "/room_thermostat/frontend/room-thermostat-page.js?v=0.24.7"
