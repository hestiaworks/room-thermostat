"""The boiler's side of request_heat, as the boiler declares it.

Each module keeps its own Python (contract principle 3: no module imports
another's), so the boiler's schema is copied here rather than imported. A
test that checks this module's requests against a schema it made up itself
proves nothing; these are the boiler's own words, version by version.

REQUEST_SCHEMA is ebus_boiler/services.py REQUEST_SCHEMA as of Boiler 0.1.24.
REQUEST_SCHEMA_0_1_23 is the same schema before it, which refuses the room's
temperature, target and the outdoor average as keys it does not know.
"""

from __future__ import annotations

import math

import voluptuous as vol

REQUEST_KINDS = ("fixed", "radiator", "floor")


def _finite(value) -> float:
    number = float(value)
    if not math.isfinite(number):
        raise vol.Invalid("must be a finite number")
    return number


REQUEST_SCHEMA_0_1_23 = vol.Schema({
    vol.Required("source"): str,
    vol.Required("kind"): vol.In(REQUEST_KINDS),
    vol.Optional("flow"): vol.All(_finite, vol.Range(min=20, max=75)),
    vol.Optional("rate"): vol.All(_finite, vol.Range(min=-10, max=10)),
    vol.Optional("label", default=""): str,
    vol.Optional("reason", default=""): str,
    vol.Optional("ttl", default=600): vol.All(_finite, vol.Range(min=60, max=3600)),
})

REQUEST_SCHEMA = REQUEST_SCHEMA_0_1_23.extend({
    vol.Optional("temperature"): vol.All(_finite, vol.Range(min=-30, max=60)),
    vol.Optional("target"): vol.All(_finite, vol.Range(min=-30, max=60)),
    vol.Optional("outdoor"): vol.All(_finite, vol.Range(min=-50, max=50)),
})
