"""room_thermostat.link / unlink: the boiler and underfloor heating link to this module (heating-modules contract)."""

from __future__ import annotations

import voluptuous as vol
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse, callback
from homeassistant.exceptions import ServiceValidationError, Unauthorized
from homeassistant.helpers import config_validation as cv
from homeassistant.loader import async_get_integration

from .const import DOMAIN

LINKABLE = {"ebus_boiler": "boiler_link", "underfloor_heating": "ufh_link"}


@callback
def async_register_link_services(hass: HomeAssistant, hub: ConfigEntry) -> None:
    def admin_only(handler):
        """Refuse a non-admin user; the other modules' Link buttons call with no user."""
        async def run(call: ServiceCall):
            if call.context.user_id:
                user = await hass.auth.async_get_user(call.context.user_id)
                if user is None or not user.is_admin:
                    raise Unauthorized(context=call.context)
            return await handler(call)
        return run

    async def link(call: ServiceCall) -> dict:
        if call.data["domain"] not in LINKABLE:
            raise ServiceValidationError(f"Room Thermostat links only to {', '.join(LINKABLE)}")
        store = hass.data[DOMAIN]["store"]
        field = LINKABLE[call.data["domain"]]
        await store.async_update_house({field: {"entry_id": call.data["entry_id"], "version": call.data["version"]}})
        version = (await async_get_integration(hass, DOMAIN)).version
        return {"entry_id": hub.entry_id, "version": str(version)}

    async def unlink(call: ServiceCall) -> dict:
        field = LINKABLE.get(call.data["domain"])
        if field:
            await hass.data[DOMAIN]["store"].async_update_house({field: None})
        return {"unlinked": call.data["domain"]}

    hass.services.async_register(DOMAIN, "link", admin_only(link), schema=vol.Schema({
        vol.Required("domain"): cv.string, vol.Required("entry_id"): cv.string, vol.Required("version"): cv.string,
    }), supports_response=SupportsResponse.ONLY)
    hass.services.async_register(DOMAIN, "unlink", admin_only(unlink), schema=vol.Schema({vol.Required("domain"): cv.string}),
                                 supports_response=SupportsResponse.ONLY)
