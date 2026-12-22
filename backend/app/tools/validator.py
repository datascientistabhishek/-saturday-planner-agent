"""Validation tool: an independent final check of the plan against the user's hard constraints."""
from langchain_core.tools import tool

from app.tools.planner import is_open, to_minutes


@tool
def validate_plan(plan: dict, prefs: dict, budget_limit: float) -> list[str]:
    """Returns a list of problems. An empty list means the plan is valid."""
    problems = []
    stops = plan.get("stops", [])
    if not stops:
        return ["No places fit your time, budget and constraints."]
    if plan["minutes_used"] > prefs["minutes"]:
        problems.append(f"Takes {plan['minutes_used']} min but you only have {prefs['minutes']} min.")
    if plan["cost"]["total"] > budget_limit:
        problems.append(f"Costs ₹{plan['cost']['total']} which is over the budget of ₹{round(budget_limit)}.")
    for s in stops:
        if prefs["vegetarian"] and s["kind"] == "food" and s["veg"] not in ("only", "yes"):
            problems.append(f"{s['name']} is not vegetarian-friendly.")
        if prefs["no_alcohol"] and s["alcohol"]:
            problems.append(f"{s['name']} serves alcohol.")
        if is_open(s, to_minutes(s["start"]), to_minutes(s["end"])) is False:
            problems.append(f"{s['name']} is closed at {s['start']}.")
    return problems
