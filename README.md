# Room Thermostat

One Home Assistant climate entity per room that **cools with an air
conditioner and heats with something else** — valves, a boiler loop, a heated
floor — without flattening either device down to a switch.

Unlike wrapping an air conditioner in a generic thermostat, this keeps
everything the unit can do: dry and fan-only modes, fan speeds, both swing
axes and presets are mirrored from the underlying climate entity rather than
replaced with a fixed list. Temperature and humidity come from your own room
sensors, not the unit's internal one.

## Installing

Add this repository to HACS as a custom repository of type **Integration**,
download it, and restart Home Assistant. Then **Settings → Devices & Services →
Add Integration → Room Thermostat**, once for the house.

Everything else happens on the **Room Thermostat** page in the sidebar.

**Rooms** shows a card per room — what it reads, what it is set to, what it is
doing, and *why* when that needs explaining — and is where rooms are added,
configured and deleted. Mode and setpoint on a card take effect at once; they
are commands to a thermostat rather than edits to a record.

**House** holds the heating and cooling seasons, with a sentence under the
outdoor source saying what the numbers currently mean: what the average is,
which side of the limit it falls, and what would have to happen for that to
change.

**History** draws outdoor and indoor temperatures on one axis, with the
hysteresis band across it and a strip showing when each room ran. Beneath that
is the **energy signature**: one dot per day, hours of heating against that
day's mean outdoor temperature. Where that line reaches zero is your house's
balance point, measured rather than guessed — which is what the heating limit
is supposed to be. It needs a few weeks of heating weather before it says
anything.

There is nothing to configure under Helpers, and a room is never edited in two
places.

Upgrading from an earlier version moves your existing rooms onto that page by
itself. Entity ids do not change, so dashboards, automations and panels keep
working.

## What a room needs

| | |
| --- | --- |
| Temperature sensor | Required. A `sensor`, or an `input_number` for testing |
| Humidity sensor | Optional, shown on the thermostat |
| Air conditioner | Optional. Any `climate` entity |
| Heating valves | Optional. `valve`, `switch` or `input_boolean` entities |

A room with only an air conditioner offers no heat mode; one with only valves
offers no cooling. Nothing is advertised that the room cannot do.

## Cooling an air conditioner that misreads the room

Units mounted inside cabinetry sense their own recirculated air and stop long
before the room is cool. Set that room's cooling strategy to **gated**: the
unit is parked at a setpoint it can never satisfy, and the room's own sensor
decides when it runs. Rooms whose units sense correctly should stay on
**passthrough**, which forwards the setpoint and lets the compressor modulate.

## Not heating a room in mild weather

A room set to 22 °C calls for heat at 20 °C in September exactly as it does in
January, because the only question it asks is whether it is below its setpoint.

A **Seasons** entry appears alongside your rooms the first time one is set up.
Give it an outdoor temperature — a sensor or a weather entity — and it decides
once for the whole house whether heating and cooling are in season. Rooms obey
it and have no seasonal settings of their own.

Heating is decided on an **average** of the outdoor temperature rather than the
reading, over 30 hours by default, so one warm afternoon does not end the
heating season. On top of that an answer has to **last** — six hours by default
— because a mild autumn dips below the heating limit for a few hours every night
whatever the averaging, and heating that arrives before dawn and leaves by
mid-morning is worse than none.

Cooling is decided on the live reading with neither the average nor the wait: a
sunny afternoon in an otherwise cold week still overheats a room that afternoon.

Out of season a room still heats if it falls more than 4 °C below its setpoint,
and still cools more than 4 °C above it — the weather is a guess and the room's
own thermometer is not. Frost protection is never affected by any of this.

Until you choose an outdoor source the entry does nothing at all and every room
behaves as it did before. Clearing the source again is how you switch seasons
off; the entry itself is created by the integration and comes back if deleted.

**Where to put an outdoor sensor:** in shade, on a north wall, under an eave,
away from the air conditioners' exhaust. One in October afternoon sun reads
40 °C, which drags the average up and holds the heating off on a cold day.

## Rooms are Home Assistant areas

Each room covers one or more Home Assistant areas (Settings → Areas); an area
belongs to one room only. Adding a room starts with its areas: the name and the
sensors placed in them are filled in. The room's device is placed in its first
area. Underfloor heating uses the same areas: a loop that heats an area is
decided by the room that covers it. Existing rooms get a suggested area, saved
only when you confirm it.

## More than one sensor, windows, and the air conditioner as a boost

- **Several temperature sensors:** the room uses their average. A sensor that
  has not reported for 90 min (adjustable) is left out; if every one is silent
  the room is warmed 10 min in every hour until one reports.
- **Windows and doors:** while one is open for a minute (adjustable), radiators
  and the air conditioner pause. Floor loops are paused by Underfloor heating
  after its own delay. Frost protection still applies.
- **The air conditioner as a boost:** in a room that also has radiators or a
  floor, "Use the air conditioner for heat" now runs the air conditioner only
  while the room is clearly below target (1.0 °C, stopping at 0.3 °C below);
  the radiators or floor keep running. **Changed in 0.22:** before, such a room
  heated with the air conditioner alone and kept its valves shut.
- **Mix the air with its fan (0.25.1):** in the same Air conditioner block, the
  unit's fan alone (fan-only mode, no heating or cooling) runs for a few
  minutes at a time to stir warm air down from the ceiling: by default 10 min
  once an hour while the room is heating, not between 23:00 and 07:00, at the
  unit's lowest speed. It is skipped while a window or door is open, while the
  unit heats or cools, and for an hour after anyone changes the unit by hand.
  Off by default. The room's history chart shows each run (MIX) and when a
  window or door was open (WIN).
- **Floor rooms:** a room marked "Heated by Underfloor heating" asks Underfloor
  heating for heat, and Underfloor heating opens its loops. "Keep the floor
  warm" keeps the loop open all heating season unless the room passes target
  by a safety margin.
- **Follow another room:** a room without a sensor heats whenever the room it
  follows calls for heat.

## Schedules and Hold

A room can follow a schedule: periods that each start at a time and set the
heating target, one list for every day or one for Mon–Fri and one for Sat–Sun.
At each period the target is set to its temperature.

Changing the target by hand — on the page, a card or from an automation —
holds it until the next change. `room_thermostat.hold` holds a temperature for
a number of minutes (or until the next change), and `room_thermostat.end_hold`
goes back to the schedule at once. A schedule sets the heating target only;
cooling is left alone.

## Forecast

Off until you switch it on (House · Weather → Forecast). It learns from the
house's own history and starts by itself once it has 30 heating days with
outside temperatures spread over at least 10 °C. Each part suggests until you
let it act:

- **Heating tomorrow:** hours of heating per room expected tomorrow, and how
  close yesterday's prediction was.
- **Start warming earlier on cold mornings:** a schedule change that raises a
  room's target starts early by the rise divided by how fast the room warms,
  slowed on cold days, at most 3 h.
- **Boiler flow before a cold, windy night:** while a room is asking for
  radiator heat, Room Thermostat asks the Boiler for at least 1 °C more flow for
  each 2 °C the night will be colder than recent nights (+1 in strong wind, at
  most +6). It never asks for heat on its own.

## House mode

One choice for every room, on the Rooms page:

- **Schedule**: each room keeps its own target.
- **Away**: until the time you pick, heating aims at one temperature for every
  room (17 °C unless you change it), never warmer than a room's own target.
  Cooling is left alone. The house goes back to Schedule on its own.
- **Off**: every room is off. Frost protection still applies.

A room's own target and mode are kept and come back unchanged.

## Problems

Each room has a `binary_sensor.<room>_problem`. It is on while something needs
attention, and its `problems` attribute lists everything the page shows:

| Problem | Level |
| --- | --- |
| The temperature sensor is unavailable for 5 min, or has not reported for 90 min | critical |
| A heater or the air conditioner is unavailable for 5 min | warning |
| Humidity above 70 % or below 35 % for 3 h or more in the last 24 h | information only (the sensor stays off) |

## Linking the boiler and underfloor heating

Room Thermostat links to Boiler (eBUS) and Underfloor heating from either
page; House · Linked modules shows each one, what goes each way, the last
request and both versions. `room_thermostat.link` and `unlink` refuse a
non-admin user, and so do the services Room Thermostat calls on the other
modules (`ebus_boiler.request_heat`, `cancel_heat`,
`underfloor_heating.set_room_demand`): a script, Node-RED flow or AppDaemon app
that calls them must run as an admin user or from an automation.

A radiator room asking the boiler also tells it the room's temperature, the
target it is held to, how fast it has warmed over the last 30 minutes (once
there are 20 minutes of readings) and the outdoor average, so the boiler's
adaptive flow and weather curve can act (Boiler 0.1.24 or later). An older
boiler is asked without them.

## Licence

MIT.
