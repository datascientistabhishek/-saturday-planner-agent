"""Plan checker tool: verifies the LLM's draft with real maths before the user sees it.

LLMs are good at choosing places but unreliable at arithmetic and rules, so code checks:
travel time between stops, the total time window, the budget, and the user's hard constraints.
Problems are sent back to the agent so it can fix its own plan.
"""
import re

from langchain_core.tools import tool

from app.tools.maps import distance_km, geocode, travel

ESTIMATED_LEG = {"km": None, "minutes": 20, "mode": "auto/cab (estimated)", "cost": 100}


def to_minutes(hhmm: str) -> int:
    h, m = hhmm.strip().split(":")
    return int(h) * 60 + int(m)


def map_name(name: str) -> str:
    """'City Palace (including Mewar Museum)' -> 'City Palace'; 'Natraj — The Legacy Thali' -> 'Natraj'."""
    name = re.sub(r"\(.*?\)", "", name)
    return re.split(r"\s[–—-]\s", name)[0].strip() or name


def locate_stops(stops: list[dict], city: str) -> list[dict | None]:
    """Find each stop on the map. Map search by name sometimes returns a different place with the
    same name far away, so any point more than 15 km from the middle of the others is ignored."""
    points = [geocode(f"{map_name(s['name'])}, {city}") for s in stops]
    found = [p for p in points if p]
    if not found:
        return [None] * len(stops)
    middle = {"lat": sorted(p["lat"] for p in found)[len(found) // 2], "lon": sorted(p["lon"] for p in found)[len(found) // 2]}
    return [p if p and distance_km(middle, p) <= 15 else None for p in points]


@tool
def check_plan(draft: dict, prefs: dict, centre: dict, city: str) -> dict:
    """Locates each stop, adds travel, and returns {"problems": [...], "stops": [...], "cost": {...}, "minutes_used": int}."""
    problems, stops = [], []
    cheap = prefs["budget"] is not None and prefs["budget"] <= 500  # small budget -> price legs as bus/metro
    points = locate_stops(draft["stops"], city)
    day_start = to_minutes(prefs["start_time"])
    clock, previous = day_start, None

    for s, point in zip(draft["stops"], points):
        try:
            start, end = to_minutes(s["start"]), to_minutes(s["end"])
        except Exception:
            problems.append(f"{s['name']}: times must be HH:MM.")
            continue
        # Travel from the previous stop. Only checked when both places were found on the map.
        if previous and point:
            leg = travel(previous, point, cheap=cheap)
            if start < clock + leg["minutes"] - 5:  # 5 min tolerance
                problems.append(f"{s['name']} starts at {s['start']}, but getting there takes about {leg['minutes']} min ({leg['km']} km) after the previous stop.")
        elif stops:
            leg = {**ESTIMATED_LEG, "cost": 20, "mode": "bus/metro (estimated)"} if cheap else ESTIMATED_LEG
        else:
            leg = {"km": 0, "minutes": 0, "mode": "start here", "cost": 0}
        if start < clock:
            problems.append(f"{s['name']} starts at {s['start']}, before the previous stop ends.")
        if end <= start:
            problems.append(f"{s['name']}: end time must be after start time.")
        if prefs["vegetarian"] and s["kind"] == "food" and s.get("vegetarian_friendly") is not True:
            problems.append(f"{s['name']} is not confirmed vegetarian-friendly, but the user is vegetarian.")
        if prefs["no_alcohol"] and s.get("serves_alcohol"):
            problems.append(f"{s['name']} serves alcohol, but the user asked for no alcohol.")
        where = point or previous or centre
        stops.append({**s, "travel": leg, "located": point is not None, "lat": where["lat"], "lon": where["lon"]})
        previous, clock = point or previous, max(clock, end)

    if clock - day_start > prefs["minutes"]:
        problems.append(f"The plan ends {clock - day_start - prefs['minutes']} min after the user's free time is over.")
    places_cost = sum(s["price_per_person"] for s in stops)
    travel_cost = sum(s["travel"]["cost"] for s in stops)
    total = places_cost + travel_cost
    if prefs["budget"] is not None and total > prefs["budget"] * 1.1:  # >10% over budget is not allowed
        problems.append(f"Total ≈ ₹{total} (incl. ₹{travel_cost} travel) is more than 10% over the ₹{round(prefs['budget'])} budget.")
    names = [s["name"].lower() for s in stops]
    if len(set(names)) < len(names):
        problems.append("The same place appears more than once; use different places.")
    if not 1 <= len(stops) <= 6:
        problems.append("The plan should have between 2 and 5 stops.")
    return {"problems": problems, "stops": stops, "cost": {"places": places_cost, "travel": travel_cost, "total": total},
            "minutes_used": clock - day_start}
