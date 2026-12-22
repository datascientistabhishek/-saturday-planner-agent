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
