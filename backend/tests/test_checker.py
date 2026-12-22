"""The checker verifies the LLM's plan with maps + maths."""
from app.tools.checker import check_plan
from conftest import GOOD_PLAN, PLACES, stop

PREFS = {"start_time": "11:00", "minutes": 240, "budget": 2000, "vegetarian": True, "no_alcohol": True}
CENTRE = PLACES["Bangalore"]


def run(plan):
    return check_plan.invoke({"draft": plan.model_dump(), "prefs": PREFS, "centre": CENTRE, "city": "Bangalore"})


def test_good_plan_passes_and_adds_travel():
    result = run(GOOD_PLAN)
    assert result["problems"] == []
    assert result["stops"][1]["travel"]["mode"] == "auto/cab" and result["stops"][1]["travel"]["minutes"] > 0
    assert result["cost"]["total"] == 400 + sum(s["travel"]["cost"] for s in result["stops"])


def test_catches_rule_breaking_plan():
    bad = GOOD_PLAN.model_copy(update={"stops": [
        stop("Cubbon Park", "activity", "11:00", "12:00", 0),
        stop("Matteo Coffea", "food", "12:01", "13:00", 3000, veg=False, alcohol=True),  # no travel time, not veg, alcohol, pricey
        stop("Bangalore International Centre", "activity", "13:10", "16:30", 100),        # ends after the 4 hours
    ]})
    problems = " ".join(run(bad)["problems"])
    for expected in ["getting there takes", "not confirmed vegetarian", "serves alcohol", "over the ₹2000 budget", "after the user's free time"]:
        assert expected in problems


def test_unknown_place_gets_estimated_travel_not_a_false_alarm():
    plan = GOOD_PLAN.model_copy(update={"stops": [stop("Cubbon Park", "activity", "11:00", "12:00", 0),
                                                   stop("Some Hidden Cafe", "food", "12:10", "13:00", 200, veg=True)]})
    result = run(plan)
    assert result["problems"] == []
    assert result["stops"][1]["located"] is False and "estimated" in result["stops"][1]["travel"]["mode"]


def test_finalize_safety_net_trims_plan_that_runs_over_time():
    from app.agent.nodes import fix_schedule
    check = {"problems": ["B starts at 12:05, but getting there takes about 40 min.", "The plan ends 50 min after the user's free time is over."],
             "minutes_used": 290, "cost": {},
             "stops": [{"name": "A", "start": "11:00", "end": "12:00", "price_per_person": 0, "travel": {"minutes": 0, "cost": 0}},
                       {"name": "B", "start": "12:05", "end": "13:05", "price_per_person": 200, "travel": {"minutes": 40, "cost": 50}},
                       {"name": "C", "start": "13:10", "end": "15:50", "price_per_person": 100, "travel": {"minutes": 20, "cost": 50}}]}
    fixed, notes = fix_schedule(check, {"start_time": "11:00", "minutes": 240, "budget": 2000})
    assert [(s["name"], s["start"]) for s in fixed["stops"]] == [("A", "11:00"), ("B", "12:40")]  # B moved for travel, C dropped
    assert fixed["problems"] == [] and fixed["minutes_used"] == 160
    assert any("Shifted" in n for n in notes) and any("Dropped C" in n for n in notes)
