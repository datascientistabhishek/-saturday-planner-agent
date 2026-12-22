import pytest

from app.agent.rules import merge, parse_budget, parse_minutes, parse_request
from app.models import PlanRequest, Preferences


@pytest.mark.parametrize("text,minutes", [("4 hours", 240), ("90 mins", 90), ("2-6pm", 240), ("afternoon", 240), ("3", 180), ("whenever", None)])
def test_parse_minutes(text, minutes):
    assert parse_minutes(text) == minutes


@pytest.mark.parametrize("text,budget", [("budget of ₹2,000", 2000), ("1500 rupees", 1500), ("under 2k", 2000), ("no idea", None)])
def test_parse_budget(text, budget):
    assert parse_budget(text) == budget


def test_assignment_example_understood_by_rules(example):
    prefs, unknown = parse_request(PlanRequest(**example))
    assert unknown == []  # no LLM call needed
    assert prefs.city == "Bangalore" and prefs.minutes == 240 and prefs.energy == "low"
    assert prefs.vegetarian and prefs.avoid_crowds and not prefs.no_alcohol


def test_free_text_is_parsed():
    prefs, unknown = parse_request(PlanRequest(text="Chill afternoon in Mumbai, budget 1500 rupees, love books and coffee, pure veg"))
    assert unknown == ["free text"]
    assert (prefs.city, prefs.budget, prefs.minutes, prefs.vegetarian) == ("Mumbai", 1500, 240, True)
    assert {"books", "coffee"} <= set(prefs.interests)


def test_non_veg_is_not_vegetarian():
    prefs, _ = parse_request(PlanRequest(city="Delhi", constraints=["non-veg is fine"]))
    assert prefs.vegetarian is False


def test_llm_cannot_remove_user_constraints(example):
    rules, _ = parse_request(PlanRequest(**example))
    llm = Preferences(city="Paris", vegetarian=False, avoid_crowds=False, interests=["art", "made-up"])
    merged = merge(rules, llm, from_form=True)
    assert merged.city == "Bangalore"                   # form field wins
    assert merged.vegetarian and merged.avoid_crowds    # constraints kept
    assert "art" in merged.interests and "made-up" not in merged.interests
