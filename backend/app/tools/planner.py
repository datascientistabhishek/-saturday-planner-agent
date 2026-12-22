"""Planning tools: score places, build a timed itinerary, estimate cost.

All deterministic Python (no LLM), so the plan always respects time, budget and
constraints, and it is easy to test.
"""
import math

from langchain_core.tools import tool

DURATION = {  # minutes to spend at each kind of place
    "park": 60, "garden": 60, "lake": 50, "promenade": 45, "museum": 75, "gallery": 50,
    "arts_centre": 60, "theatre": 120, "bookstore": 40, "heritage": 60, "bar": 90,
    "restaurant": 60, "cafe": 40,
}
MAX_LEG_KM = 8          # never send someone across the city between stops
WALK_KM = 1.2           # shorter hops are walked
CITY_SPEED_KMH = 18     # average Saturday traffic
AUTO_BASE, AUTO_PER_KM = 30, 18  # rupees


# ---------- small helpers ----------

def to_minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def to_hhmm(minutes: int) -> str:
    minutes %= 24 * 60
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def distance_km(a: dict, b: dict) -> float:
    """Straight-line distance (haversine formula)."""
    lat1, lon1, lat2, lon2 = map(math.radians, [a["lat"], a["lon"], b["lat"], b["lon"]])
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def travel(a: dict, b: dict) -> dict:
    """How to get from a to b: walk for short hops, otherwise an auto/cab (+10 min buffer)."""
    km = round(distance_km(a, b) * 1.4, 1)  # roads are ~40% longer than a straight line
    if km <= WALK_KM:
        return {"km": km, "minutes": round(km / 4.5 * 60) + 5, "mode": "walk", "cost": 0}
    return {"km": km, "minutes": round(km / CITY_SPEED_KMH * 60) + 10, "mode": "auto/cab", "cost": round(AUTO_BASE + AUTO_PER_KM * km)}


def is_open(place: dict, start: int, end: int) -> bool | None:
    """True/False if we know the hours, None if unknown."""
    if "Sat" in place.get("closed_days", []):
        return False
    if not place.get("open"):
        return None
    return to_minutes(place["open"]) <= start and end <= to_minutes(place["close"])


# ---------- scoring & filtering ----------

def score(place: dict, prefs: dict) -> float:
    """Higher = better fit. Simple, explainable weights."""
    s = 3.0 * len(set(place["interests"]) & set(prefs["interests"]))            # matches interests
    s += {"low": 2, "medium": 1, "high": 0}[place["energy"]] if prefs["energy"] == "low" else 1  # mood fit
    s += {"low": 1.5, "medium": 0.5, "high": 0}[place["crowd"]] if prefs["avoid_crowds"] else 0  # quieter is better
    s += 0.5 if place["price"] == 0 else 0                                       # free is a bonus
    return s


def allowed(place: dict, prefs: dict, relax: dict) -> bool:
    """Hard constraints. Diet and alcohol are NEVER relaxed; crowds can be (fallback)."""
    if prefs["vegetarian"] and place["kind"] == "food" and place["veg"] not in ("only", "yes"):
        return False
    if prefs["no_alcohol"] and place["alcohol"]:
        return False
    if prefs["avoid_crowds"] and place["crowd"] == "high" and not relax.get("allow_crowded"):
        return False
    return "Sat" not in place.get("closed_days", [])


def stop_pattern(minutes: int, prefs: dict) -> list[str]:
    """How many stops and in what order: A = activity, F = food."""
    per_stop = 95 if prefs["energy"] == "low" else 80
    n = max(1, min(4, round(minutes / per_stop)))
    foodie = "food" in prefs["interests"] or "coffee" in prefs["interests"]
    return {1: ["F"] if foodie else ["A"], 2: ["A", "F"], 3: ["A", "F", "A"],
            4: ["A", "F", "A", "F"] if foodie else ["A", "F", "A", "A"]}[n]


# ---------- the tools ----------

@tool
def build_itinerary(places: list[dict], prefs: dict, centre: dict, relax: dict) -> dict:
    """Greedy planner: for each slot pick the best place that is allowed, open,
    nearby, and still fits the remaining time and budget."""
    budget = prefs["budget"] * (1 + relax.get("extra_budget_pct", 0) / 100)
    max_km = MAX_LEG_KM * (1.5 if relax.get("wider_area") else 1)
    clock = to_minutes(prefs["start_time"])
    end_of_day = clock + prefs["minutes"]
    spent, here, stops = 0, centre, []
    candidates = [p for p in places if allowed(p, prefs, relax)]

    for kind in stop_pattern(prefs["minutes"], prefs):
        best = None
        for p in candidates:
            if p["kind"] != (["activity", "food"][kind == "F"]) or any(s["id"] == p["id"] for s in stops):
                continue
            leg = travel(here, p)
            if leg["km"] > max_km:
                continue
            arrive = clock + leg["minutes"]
            leave = arrive + DURATION.get(p["category"], 60)
            cost = p["price"] + leg["cost"]
            if leave > end_of_day or spent + cost > budget or is_open(p, arrive, leave) is False:
                continue
            value = score(p, prefs) - leg["km"] * 0.3  # prefer close places
            if best is None or value > best[0]:
                best = (value, p, leg, arrive, leave, cost)
        if best:
            _, p, leg, arrive, leave, cost = best
            stops.append({**p, "start": to_hhmm(arrive), "end": to_hhmm(leave), "travel": leg,
                          "hours_known": is_open(p, arrive, leave) is not None})
            clock, here, spent = leave, p, spent + cost
    return {"stops": stops, "end_time": to_hhmm(clock), "minutes_used": clock - to_minutes(prefs["start_time"])}


@tool
def estimate_cost(stops: list[dict]) -> dict:
    """Total estimated cost: entry/food prices plus travel between stops."""
    places = sum(s["price"] for s in stops)
    travel_cost = sum(s["travel"]["cost"] for s in stops)
    return {"places": places, "travel": travel_cost, "total": places + travel_cost}
