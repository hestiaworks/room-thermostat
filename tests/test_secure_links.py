"""Who may link Room Thermostat, House · Linked modules, and a cancel that is not lost.

- room_thermostat.link / unlink refuse a non-admin user; admins and calls with no user (the
  other modules' Link buttons) are allowed.
- room_thermostat/links: each other module, what went to it, and its version; Unlink lets go only
  once the other module has.
- A refused cancel_heat is tried again every 60 s until the boiler has it or the room asks again.
"""

from datetime import timedelta

import pytest
from homeassistant.core import Context, SupportsResponse
from homeassistant.exceptions import ServiceValidationError, Unauthorized
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed

from custom_components.room_thermostat.const import (
    CONF_ENTRY_TYPE, DOMAIN, ENTRY_HUB, SIGNAL_DEMAND, STORE_KEY, STORE_VERSION,
)


async def hub(hass):
    entry = MockConfigEntry(domain=DOMAIN, title="Room Thermostat", data={CONF_ENTRY_TYPE: ENTRY_HUB})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def room(hass):
    return await hass.data[DOMAIN]["store"].async_add_room(
        {"name": "Bedroom", "temperature_sensor": "sensor.t", "heaters": ["switch.radiator"]})


def house(hass):
    return hass.data[DOMAIN]["store"].house


async def link(hass, domain="ebus_boiler", entry_id="boiler", version="0.1.22", context=None):
    return await hass.services.async_call(DOMAIN, "link", {"domain": domain, "entry_id": entry_id, "version": version},
                                          blocking=True, return_response=True, context=context)


# --- who may call ----------------------------------------------------------------------------------

async def test_link_refuses_a_non_admin_user(hass, hass_read_only_user):
    await hub(hass)
    with pytest.raises(Unauthorized):
        await link(hass, context=Context(user_id=hass_read_only_user.id))
    assert house(hass).boiler_link is None


async def test_unlink_refuses_a_non_admin_user(hass, hass_read_only_user):
    await hub(hass)
    await link(hass)
    with pytest.raises(Unauthorized):
        await hass.services.async_call(DOMAIN, "unlink", {"domain": "ebus_boiler"}, blocking=True,
                                       return_response=True, context=Context(user_id=hass_read_only_user.id))
    assert house(hass).boiler_link is not None


async def test_link_and_unlink_allow_an_admin_and_an_internal_call(hass, hass_admin_user):
    await hub(hass)
    admin = Context(user_id=hass_admin_user.id)
    await link(hass, context=admin)
    await link(hass, "underfloor_heating", "ufh", "0.5.4")
    assert house(hass).boiler_link == {"entry_id": "boiler", "version": "0.1.22"}
    assert house(hass).ufh_link == {"entry_id": "ufh", "version": "0.5.4"}
    await hass.services.async_call(DOMAIN, "unlink", {"domain": "ebus_boiler"}, blocking=True, return_response=True,
                                   context=admin)
    assert house(hass).boiler_link is None


async def test_link_answers_without_a_key(hass):
    await hub(hass)
    assert set(await link(hass)) == {"entry_id", "version"}
    assert not hass.services.has_service(DOMAIN, "rekey")


async def test_a_stored_link_key_is_dropped_on_load(hass, hass_storage):
    boiler = MockConfigEntry(domain="ebus_boiler", title="Boiler")
    boiler.add_to_hass(hass)
    hass_storage[STORE_KEY] = {"version": STORE_VERSION, "minor_version": 1, "key": STORE_KEY, "data": {
        "rooms": [], "house": {"boiler_link": {"entry_id": boiler.entry_id, "version": "0.1.22", "link_key": "x"}}}}
    await hub(hass)
    assert house(hass).boiler_link == {"entry_id": boiler.entry_id, "version": "0.1.22"}


async def test_the_page_cannot_write_a_link(hass, hass_ws_client):
    await hub(hass)
    await link(hass)
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": "room_thermostat/house/update", "house": {
        "boiler_link": None, "ufh_link": {"entry_id": "x", "version": "9"}}})
    assert (await client.receive_json())["success"]
    assert house(hass).boiler_link == {"entry_id": "boiler", "version": "0.1.22"}
    assert house(hass).ufh_link is None


# --- a cancel that is not lost ---------------------------------------------------------------------

def fake_boiler(hass, refuse_cancel):
    calls = []

    async def request(call):
        calls.append(("request_heat", dict(call.data)))

    async def cancel(call):
        calls.append(("cancel_heat", dict(call.data)))
        if refuse_cancel[0]:
            raise ServiceValidationError("busy")

    hass.services.async_register("ebus_boiler", "request_heat", request)
    hass.services.async_register("ebus_boiler", "cancel_heat", cancel)
    return calls


async def tick(hass):
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=61))
    await hass.async_block_till_done()


async def test_a_refused_cancel_is_tried_again_until_the_boiler_has_it(hass, freezer):
    await hub(hass)
    r = await room(hass)
    refuse = [True]
    calls = fake_boiler(hass, refuse)
    await link(hass)
    async_dispatcher_send(hass, SIGNAL_DEMAND, r.id, True)
    async_dispatcher_send(hass, SIGNAL_DEMAND, r.id, False)
    await hass.async_block_till_done()
    assert [s for s, _ in calls] == ["request_heat", "cancel_heat"]
    freezer.tick(timedelta(seconds=61))
    await tick(hass)
    assert [s for s, _ in calls] == ["request_heat", "cancel_heat", "cancel_heat"]
    refuse[0] = False
    freezer.tick(timedelta(seconds=61))
    await tick(hass)
    freezer.tick(timedelta(seconds=61))
    await tick(hass)
    assert [s for s, _ in calls].count("cancel_heat") == 3  # once the boiler has it, no more


async def test_a_room_that_asks_again_drops_its_pending_cancel(hass, freezer):
    await hub(hass)
    r = await room(hass)
    calls = fake_boiler(hass, [True])
    await link(hass)
    async_dispatcher_send(hass, SIGNAL_DEMAND, r.id, True)
    async_dispatcher_send(hass, SIGNAL_DEMAND, r.id, False)
    await hass.async_block_till_done()
    async_dispatcher_send(hass, SIGNAL_DEMAND, r.id, True)
    await hass.async_block_till_done()
    freezer.tick(timedelta(seconds=61))
    await tick(hass)
    assert [s for s, _ in calls][-1] == "request_heat"
    assert [s for s, _ in calls].count("cancel_heat") == 1


# --- House · Linked modules ------------------------------------------------------------------------

def installed(monkeypatch, **versions):
    from types import SimpleNamespace

    from custom_components.room_thermostat import linked_modules

    async def custom(hass):
        return {d: SimpleNamespace(version=v) for d, v in versions.items()}

    monkeypatch.setattr(linked_modules, "async_get_custom_components", custom)


async def ws(hass, hass_ws_client, **msg):
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, **msg})
    return await client.receive_json()


async def test_links_section_counts_the_rooms_and_the_forecast(hass, hass_ws_client, monkeypatch):
    installed(monkeypatch, ebus_boiler="0.1.24", underfloor_heating="0.5.4")
    await hub(hass)
    r = await room(hass)
    fake_boiler(hass, [False])
    await link(hass)
    async_dispatcher_send(hass, SIGNAL_DEMAND, r.id, True)
    await hass.async_block_till_done()
    hass.data[DOMAIN]["forecast"]._asking = True
    message = await ws(hass, hass_ws_client, type="room_thermostat/links")
    assert message["success"], message
    result = message["result"]
    assert result["self"] == DOMAIN and result["version"] == "0.25.1"
    boiler, ufh = result["modules"]
    assert (boiler["domain"], boiler["state"], boiler["version"], boiler["needs"], boiler["newer"]) == (
        "ebus_boiler", "linked", "0.1.24", None, None)
    assert boiler["facts"]["count"] == 2 and boiler["facts"]["at"] is not None
    assert (ufh["state"], ufh["facts"]) == ("none", {"at": None, "count": 0})


async def test_the_forecast_reaching_the_boiler_counts_as_a_request(hass, freezer):
    await hub(hass)
    fake_boiler(hass, [False])
    await link(hass)
    forecaster = hass.data[DOMAIN]["forecast"]
    await forecaster._call("request_heat", {"source": "room_thermostat.forecast", "kind": "radiator"})
    assert hass.data[DOMAIN]["boiler_link"].ok_at is None  # _call alone is not the forecast asking
    forecaster._takes_flow = False
    await forecaster._ask({"coldest_at": dt_util.utcnow().timestamp(), "coldest": -7.0, "to_flow": 44})
    assert hass.data[DOMAIN]["boiler_link"].ok_at is not None


async def test_an_older_boiler_still_flows_and_says_what_updating_adds(hass, hass_ws_client, monkeypatch):
    installed(monkeypatch, ebus_boiler="0.1.12")
    await hub(hass)
    await link(hass, version="0.1.12")
    boiler, ufh = (await ws(hass, hass_ws_client, type="room_thermostat/links"))["result"]["modules"]
    assert (boiler["state"], boiler["needs"]) == ("linked", None)
    assert boiler["newer"] == {"version": "0.1.24", "what": "adaptive flow and the weather curve"}
    assert (ufh["state"], ufh["version"]) == ("missing", None)


async def test_update_needed_only_when_nothing_flows(hass, hass_ws_client, monkeypatch):
    from custom_components.room_thermostat import const

    monkeypatch.setitem(const.FLOW_FROM, "ebus_boiler", "0.1.12")
    installed(monkeypatch, ebus_boiler="0.1.9")
    await hub(hass)
    boiler, _ufh = (await ws(hass, hass_ws_client, type="room_thermostat/links"))["result"]["modules"]
    assert (boiler["state"], boiler["version"], boiler["needs"]) == ("update", "0.1.9", "0.1.12")


async def test_links_unlink_tells_the_other_module_then_forgets(hass, hass_ws_client):
    await hub(hass)
    await link(hass)
    told = []

    async def other_unlink(call):
        told.append(dict(call.data))
        return {}

    hass.services.async_register("ebus_boiler", "unlink", other_unlink, supports_response=SupportsResponse.ONLY)
    assert (await ws(hass, hass_ws_client, type="room_thermostat/links/unlink", domain="ebus_boiler"))["success"]
    assert told == [{"domain": DOMAIN}]
    assert house(hass).boiler_link is None


async def test_links_unlink_keeps_the_link_when_the_other_module_refuses(hass, hass_ws_client):
    await hub(hass)
    await link(hass)

    async def refuses(call):
        raise ServiceValidationError("busy")

    hass.services.async_register("ebus_boiler", "unlink", refuses, supports_response=SupportsResponse.ONLY)
    message = await ws(hass, hass_ws_client, type="room_thermostat/links/unlink", domain="ebus_boiler")
    assert not message["success"] and "busy" in message["error"]["message"]
    assert house(hass).boiler_link is not None


async def test_links_unlink_of_a_module_that_is_gone(hass, hass_ws_client):
    await hub(hass)
    await link(hass)
    assert (await ws(hass, hass_ws_client, type="room_thermostat/links/unlink", domain="ebus_boiler"))["success"]
    assert house(hass).boiler_link is None


async def test_links_unlink_refuses_other_domains(hass, hass_ws_client):
    await hub(hass)
    assert not (await ws(hass, hass_ws_client, type="room_thermostat/links/unlink", domain="something"))["success"]
