"""House mode: one choice for every room.

- schedule: each room keeps its own target (schedules arrive in a later release).
- away: heating aims at the away temperature, never higher than the room's own;
  cooling, dry and fan are left alone. It ends on its own at `away_until`.
- off: every room runs as off. Frost protection still holds, as it does for a
  room switched off by hand.

Pure: no Home Assistant.
"""

from __future__ import annotations

from datetime import datetime

from .model import House

MODES = ("schedule", "away", "off")


def house_request(mode: str, away_temperature: float, hvac_mode: str, target: float,
                  low: float, high: float) -> tuple[str, float, float, float]:
    """The request a room acts on, from its own request and the house mode."""
    if mode == "off":
        return "off", target, low, high
    if mode == "away":
        if hvac_mode == "heat":
            return hvac_mode, min(target, away_temperature), low, high
        if hvac_mode == "heat_cool":
            return hvac_mode, target, min(low, away_temperature), high
    return hvac_mode, target, low, high


def parse_time(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


def away_is_over(house: House, now: datetime) -> bool:
    if house.mode != "away":
        return False
    until = parse_time(house.away_until)
    return until is not None and until <= now
