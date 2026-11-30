"""The numbers on House · History, Room · History and House · Weather.

Everything here is arithmetic over readings the recorder kept: no recorder, no
clock, no house. A reading holds until the next one, which is how Home
Assistant records a state — a temperature that did not change for an hour was
that temperature for the whole hour, not missing.
"""

from __future__ import annotations

from dataclasses import dataclass
from statistics import median
from typing import Any, Callable, Iterable

# "Below target counts hours more than 0.3 °C under target while heating was allowed."
BELOW_MARGIN = 0.3
# A heating run shorter than this says more about the sensor than about the room.
MIN_RUN_S = 1800.0
# Overnight cooling is measured in spans with nothing heating of at least this long.
MIN_COOL_S = 2 * 3600.0
# How long after heating stops the room may still be rising.
OVERSHOOT_WINDOW_S = 4 * 3600.0
WINDY_MS = 7.0
SUNNY_CLOUD = 30.0
CLOUDY_CLOUD = 60.0
# Fewer heating days than this and "each 1 °C colder" is a guess, not a measurement.
MIN_HEATING_DAYS = 10
MIN_GROUP_DAYS = 3
HEATING_DAY_H = 0.25

HEAT_MODES = ("heat", "heat_cool", "auto")


@dataclass(frozen=True)
class RoomSample:
    """One recorded state of a room's climate entity."""

    t: float
    temp: float | None
    target: float | None
    action: str | None
    allowed: bool


@dataclass(frozen=True)
class WeatherSample:
    t: float
    temp: float | None
    wind: float | None = None  # m/s
    gust: float | None = None  # m/s
    cloud: float | None = None  # %


def _num(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number == number else None  # NaN is not a reading


def _celsius(value: float | None, unit: str | None) -> float | None:
    if value is None:
        return None
    return (value - 32.0) * 5.0 / 9.0 if unit == "°F" else value


_TO_MS = {"m/s": 1.0, "km/h": 1 / 3.6, "mph": 0.44704, "kn": 0.514444, "ft/s": 0.3048}


def _ms(value: float | None, unit: str | None) -> float | None:
    if value is None:
        return None
    return value * _TO_MS.get(unit or "km/h", 1 / 3.6)


def room_sample(t: float, state: str | None, attributes: dict[str, Any]) -> RoomSample:
    """A climate state as the figures need it.

    The target is the one the room was actually held to — Away and Off change
    it — when the entity says so, and the set one otherwise. Heating was
    allowed when the room was in a heating mode, the heating season was on and
    there was a target at all.
    """
    unit = attributes.get("temperature_unit")
    temp = _celsius(_num(attributes.get("current_temperature")), unit)
    if "effective_target" in attributes:
        target = _num(attributes.get("effective_target"))
    else:
        target = _num(attributes.get("temperature"))
    target = _celsius(target, unit)
    season = attributes.get("heating_season")
    allowed = state in HEAT_MODES and season is not False and target is not None
    return RoomSample(t, temp, target, attributes.get("hvac_action"), allowed)


def weather_sample(t: float, entity_id: str, state: str | None, attributes: dict[str, Any]) -> WeatherSample:
    """A weather entity keeps its readings in attributes; a sensor in its state."""
    if entity_id.startswith("weather."):
        return WeatherSample(
            t,
            _celsius(_num(attributes.get("temperature")), attributes.get("temperature_unit")),
            _ms(_num(attributes.get("wind_speed")), attributes.get("wind_speed_unit")),
            _ms(_num(attributes.get("wind_gust_speed")), attributes.get("wind_speed_unit")),
            _num(attributes.get("cloud_coverage")),
        )
    return WeatherSample(t, _celsius(_num(state), attributes.get("unit_of_measurement")))


def intervals(samples: Iterable[Any], start: float, end: float) -> list[tuple[float, float, Any]]:
    """Each sample as the stretch of the window it held for: (from, to, sample).

    A sample from before the window holds from its start; one superseded before
    the window began is not in it at all.
    """
    ordered = sorted(samples, key=lambda s: s.t)
    out = []
    for i, sample in enumerate(ordered):
        t0 = max(sample.t, start)
        t1 = min(ordered[i + 1].t if i + 1 < len(ordered) else end, end)
        if t1 > t0:
            out.append((t0, t1, sample))
    return out


def room_figures(samples: list[RoomSample], start: float, end: float) -> dict[str, Any]:
    """Coldest, warmest, swing, how long heating ran, and below target, for one room.

    Hours are hours of the window. Below target counts time more than 0.3 °C
    under the target while heating was allowed; its depth is degree-hours,
    1 Kh being one degree for one hour.
    """
    cold = warm = None
    cold_at = warm_at = None
    ran = cooled = below = below_kh = covered = 0.0
    weighted = 0.0
    for t0, t1, s in intervals(samples, start, end):
        hours = (t1 - t0) / 3600.0
        if s.action == "heating":
            ran += hours
        elif s.action == "cooling":
            cooled += hours
        if s.temp is None:
            continue
        covered += hours
        weighted += s.temp * hours
        if cold is None or s.temp < cold:
            cold, cold_at = s.temp, t0
        if warm is None or s.temp > warm:
            warm, warm_at = s.temp, t0
        if s.allowed and s.target is not None and s.temp < s.target - BELOW_MARGIN:
            below += hours
            below_kh += (s.target - s.temp) * hours
    return {
        "cold": _r(cold), "cold_at": cold_at, "warm": _r(warm), "warm_at": warm_at,
        "swing": _r(warm - cold) if cold is not None and warm is not None else None,
        "ran": round(ran, 2), "cooled": round(cooled, 2),
        "below": round(below, 2), "below_kh": round(below_kh, 2),
        "covered": round(covered, 2),
        "mean": _r(weighted / covered) if covered else None,
    }


def weather_figures(samples: list[WeatherSample], start: float, end: float) -> dict[str, Any]:
    """A day of weather: outside average, coldest and warmest, wind, gusts and cloud."""
    sums = {"temp": [0.0, 0.0], "wind": [0.0, 0.0], "cloud": [0.0, 0.0]}
    low = high = gust = None
    for t0, t1, s in intervals(samples, start, end):
        hours = (t1 - t0) / 3600.0
        for key in sums:
            value = getattr(s, key)
            if value is not None:
                sums[key][0] += value * hours
                sums[key][1] += hours
        if s.temp is not None:
            low = s.temp if low is None else min(low, s.temp)
            high = s.temp if high is None else max(high, s.temp)
        peak = s.gust if s.gust is not None else s.wind
        if peak is not None:
            gust = peak if gust is None else max(gust, peak)
    mean = {key: (total / hours if hours else None) for key, (total, hours) in sums.items()}
    return {
        "out": _r(mean["temp"]), "out_min": _r(low), "out_max": _r(high),
        "wind": _r(mean["wind"]), "gust": _r(gust), "cloud": _r(mean["cloud"], 0),
    }


def _r(value: float | None, digits: int = 2) -> float | None:
    return None if value is None else round(value, digits)


# ---- how a room heats and cools (Room · History) ---------------------------------------------


def _runs(samples: list[RoomSample], test: Callable[[RoomSample], bool]) -> list[tuple[int, int]]:
    """Index ranges [first, last] of consecutive samples passing the test."""
    out, first = [], None
    for i, s in enumerate(samples):
        if test(s):
            if first is None:
                first = i
        elif first is not None:
            out.append((first, i - 1))
            first = None
    if first is not None:
        out.append((first, len(samples) - 1))
    return out


def _temp_at(samples: list[RoomSample], t: float) -> float | None:
    value = None
    for s in samples:
        if s.t > t:
            break
        if s.temp is not None:
            value = s.temp
    return value


def heating_rate(samples: list[RoomSample], now: float) -> dict[str, Any] | None:
    """The median rise in °C/h over heating runs of at least half an hour."""
    samples = sorted(samples, key=lambda s: s.t)
    rates = []
    for a, b in _runs(samples, lambda s: s.action == "heating"):
        began = samples[a].t
        ended = samples[b + 1].t if b + 1 < len(samples) else now
        if ended - began < MIN_RUN_S:
            continue
        t0, t1 = _temp_at(samples, began), _temp_at(samples, ended)
        if t0 is None or t1 is None:
            continue
        rates.append((t1 - t0) / ((ended - began) / 3600.0))
    return {"rate": round(median(rates), 2), "runs": len(rates)} if rates else None


def cooling_rate(samples: list[RoomSample], outdoor: list[WeatherSample], night: Callable[[float], bool],
                 now: float) -> dict[str, Any] | None:
    """The median fall in °C/h overnight with nothing heating or cooling, and the outside meanwhile."""
    samples = sorted(samples, key=lambda s: s.t)
    rates, outs = [], []
    idle = lambda s: s.action not in ("heating", "cooling") and night(s.t)  # noqa: E731
    for a, b in _runs(samples, idle):
        began = samples[a].t
        ended = samples[b + 1].t if b + 1 < len(samples) else now
        if ended - began < MIN_COOL_S:
            continue
        t0, t1 = _temp_at(samples, began), _temp_at(samples, ended)
        if t0 is None or t1 is None:
            continue
        rates.append((t1 - t0) / ((ended - began) / 3600.0))
        out = weather_figures(outdoor, began, ended)["out"]
        if out is not None:
            outs.append(out)
    if not rates:
        return None
    return {"rate": round(median(rates), 2), "spans": len(rates), "outside": round(median(outs), 1) if outs else None}


def overshoot(samples: list[RoomSample], now: float) -> dict[str, Any] | None:
    """How far the room kept rising once heating stopped: the median, and the latest one."""
    samples = sorted(samples, key=lambda s: s.t)
    found = []
    runs = _runs(samples, lambda s: s.action == "heating")
    for k, (_a, b) in enumerate(runs):
        if b + 1 >= len(samples):
            continue  # still heating
        stopped = samples[b + 1].t
        until = min(stopped + OVERSHOOT_WINDOW_S, now)
        if k + 1 < len(runs):
            until = min(until, samples[runs[k + 1][0]].t)
        at_stop = _temp_at(samples, stopped)
        if at_stop is None or until <= stopped:
            continue
        peak, peak_at = at_stop, stopped
        for s in samples:
            if stopped < s.t <= until and s.temp is not None and s.temp > peak:
                peak, peak_at = s.temp, s.t
        found.append({"rise": round(peak - at_stop, 2), "stopped_at": stopped, "from": at_stop,
                      "peak": peak, "peak_at": peak_at})
    if not found:
        return None
    return {"rise": round(median(f["rise"] for f in found), 2), "count": len(found), "last": found[-1]}


# ---- what the weather does to the house (House · Weather) -------------------------------------


def _line(points: list[tuple[float, float]]) -> tuple[float, float] | None:
    """Intercept and slope of the straight line through the points, or None."""
    n = len(points)
    if n < 2:
        return None
    mx = sum(x for x, _ in points) / n
    my = sum(y for _, y in points) / n
    var = sum((x - mx) ** 2 for x, _ in points)
    if var == 0:
        return None
    slope = sum((x - mx) * (y - my) for x, y in points) / var
    return my - slope * mx, slope


def _effect(days: list[dict[str, Any]], key: str, fit: tuple[float, float],
            group: Callable[[dict[str, Any]], bool | None]) -> dict[str, Any] | None:
    """How much more (or less) a group of days heated than the others at the same outside temperature.

    Each day's hours are compared with what the line says a day that cold
    needs; the group's average ratio against the rest's is the answer.
    """
    a, b = fit
    yes, no = [], []
    for day in days:
        side = group(day)
        expected = a + b * day["out"]
        if side is None or expected < 0.5:
            continue
        (yes if side else no).append(day[key] / expected)
    if len(yes) < MIN_GROUP_DAYS or len(no) < MIN_GROUP_DAYS:
        return {"pct": None, "days": len(yes), "others": len(no)}
    ratio = (sum(yes) / len(yes)) / (sum(no) / len(no))
    return {"pct": round((ratio - 1) * 100), "days": len(yes), "others": len(no)}


def weather_effects(days: list[dict[str, Any]], key: str = "heat") -> dict[str, Any]:
    """From daily rows ({out, heat, wind, cloud}): what each 1 °C colder costs,
    what wind and sun change, and where heating starts.

    Only heating days are used: a mild day that needed nothing says nothing
    about how much a cold one needs.
    """
    heating = [d for d in days if d.get("out") is not None and (d.get(key) or 0) > HEATING_DAY_H]
    out: dict[str, Any] = {"heating_days": len(heating), "needed": MIN_HEATING_DAYS,
                           "per_degree": None, "starts_below": None, "windy": None, "sunny": None}
    if len(heating) < MIN_HEATING_DAYS:
        return out
    fit = _line([(d["out"], d[key]) for d in heating])
    if fit is None or fit[1] >= 0:
        return out
    a, b = fit
    out["per_degree"] = round(-b, 2)
    out["starts_below"] = round(-a / b, 1)
    out["windy"] = _effect(heating, key, fit, lambda d: None if d.get("wind") is None else d["wind"] >= WINDY_MS)
    out["sunny"] = _effect(heating, key, fit, lambda d: None if d.get("cloud") is None else d["cloud"] < SUNNY_CLOUD)
    return out


def room_effects(days: list[dict[str, Any]], room_ids: list[str]) -> list[dict[str, Any]]:
    """Per room: extra heating hours a day for each 1 °C colder, and how much more on windy days.

    Rooms are ranked by it, most first. A room without enough heating days is
    listed last with no figure rather than with a guess.
    """
    ranked = []
    for room_id in room_ids:
        rows = [{"out": d["out"], "heat": d["rooms"][room_id], "wind": d.get("wind")}
                for d in days if d.get("out") is not None and d.get("rooms", {}).get(room_id) is not None]
        effect = weather_effects(rows)
        ranked.append({"id": room_id, "per_degree": effect["per_degree"],
                       "windy": (effect["windy"] or {}).get("pct"), "heating_days": effect["heating_days"]})
    return sorted(ranked, key=lambda r: (r["per_degree"] is None, -(r["per_degree"] or 0)))
