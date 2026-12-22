from app.tools.places import SAMPLE
from app.tools.planner import build_itinerary, estimate_cost, is_open, travel
from app.tools.validator import validate_plan

PLACES = SAMPLE["bangalore"]["places"]
CENTRE = {"lat": SAMPLE["bangalore"]["lat"], "lon": SAMPLE["bangalore"]["lon"]}
PREFS = {"city": "Bangalore", "budget": 2000, "minutes": 240, "start_time": "11:00", "energy": "low",
         "interests": ["food", "music", "walks"], "vegetarian": True, "avoid_crowds": True, "no_alcohol": False}


def plan_for(prefs, relax=None):
    plan = build_itinerary.invoke({"places": PLACES, "prefs": prefs, "centre": CENTRE, "relax": relax or {}})
    plan["cost"] = estimate_cost.invoke({"stops": plan["stops"]})
    return plan


def test_example_plan_respects_all_constraints():
    plan = plan_for(PREFS)
    assert 1 <= len(plan["stops"]) <= 4
    assert plan["minutes_used"] <= 240 and plan["cost"]["total"] <= 2000
    assert all(s["veg"] in ("only", "yes") for s in plan["stops"] if s["kind"] == "food")
    assert all(s["crowd"] != "high" for s in plan["stops"])
    assert validate_plan.invoke({"plan": plan, "prefs": PREFS, "budget_limit": 2000}) == []


def test_times_are_in_order_and_include_travel():
    plan = plan_for(PREFS)
    previous_end = "11:00"
    for s in plan["stops"]:
        assert s["start"] >= previous_end
        previous_end = s["end"]


def test_no_alcohol_is_never_planned():
    prefs = {**PREFS, "interests": ["nightlife", "music"], "no_alcohol": True, "avoid_crowds": False}
    assert not any(s["alcohol"] for s in plan_for(prefs)["stops"])


def test_tiny_budget_gives_free_plan():
    plan = plan_for({**PREFS, "budget": 50, "vegetarian": False})
    assert plan["cost"]["total"] <= 50


def test_places_closed_on_saturday_or_at_that_time_are_skipped():
    assert is_open({"open": "10:00", "close": "18:00", "closed_days": ["Sat"]}, 600, 660) is False
    assert is_open({"open": "10:00", "close": "18:00", "closed_days": []}, 1050, 1110) is False
    assert is_open({"open": None, "close": None, "closed_days": []}, 600, 660) is None


def test_walk_short_hops_and_ride_longer_ones():
    assert travel({"lat": 12.9763, "lon": 77.5929}, {"lat": 12.9766, "lon": 77.5935})["mode"] == "walk"
    ride = travel({"lat": 12.9763, "lon": 77.5929}, {"lat": 12.9507, "lon": 77.5848})
    assert ride["mode"] == "auto/cab" and ride["cost"] > 0


def test_validator_catches_problems():
    bad = {"stops": [{"name": "Toit", "kind": "food", "veg": "unknown", "alcohol": True, "start": "11:00", "end": "12:00",
                      "open": None, "close": None, "closed_days": []}], "minutes_used": 300, "cost": {"total": 5000}}
    problems = validate_plan.invoke({"plan": bad, "prefs": {**PREFS, "no_alcohol": True}, "budget_limit": 2000})
    assert len(problems) == 4  # over time, over budget, not veg, alcohol
