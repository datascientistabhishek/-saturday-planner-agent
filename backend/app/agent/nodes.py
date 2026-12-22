"""The graph's nodes. Each one is a small function: state in -> partial state out."""
import json

from langgraph.types import interrupt

from app.agent.rules import merge, parse_minutes, parse_request
from app.agent.state import PlannerState
from app.llm import explain_with_llm, template_explanations, understand_with_llm
from app.models import PlanRequest
from app.tools.places import geocode_city, search_activities, search_food
from app.tools.planner import build_itinerary, estimate_cost
from app.tools.validator import validate_plan

DEFAULT_MINUTES, DEFAULT_BUDGET = 240, 1500

# Fallback ladder: what we relax, in order, when no valid plan is found.
# Diet and alcohol constraints are never relaxed.
RELAX_STEPS = [
    ("wider_area", True, "Looked a little further from the centre to find options."),
    ("allow_crowded", True, "Included places that can get busy; go early to beat the crowds."),
    ("extra_budget_pct", 15, "Allowed going up to 15% over budget."),
]


def log(step: str, detail: str, source: str = "rules") -> dict:
    return {"log": [{"step": step, "detail": detail, "source": source}]}


# 1. Understand ---------------------------------------------------------------
def understand_request(state: PlannerState) -> dict:
    req = PlanRequest(**state["request"])
    prefs, unknown = parse_request(req)
    source, note = "rules", "understood with rules"
    if unknown:  # rules could not understand everything -> ask the LLM
        user_input = req.text or json.dumps(req.model_dump(exclude={"text"}))
        try:
            llm_prefs = understand_with_llm(user_input)
            prefs = merge(prefs, llm_prefs, from_form=not req.text)
            source, note = "LLM (Groq)", "LLM interpreted the wording"
        except Exception as e:
            note = f"LLM unavailable ({type(e).__name__}), used rules only"
    p = prefs.model_dump()
    summary = f"{p['city'] or '?'} · {p['minutes'] or '?'} min · budget {p['budget'] or '?'} · energy {p['energy']} · interests {p['interests']} · veg={p['vegetarian']} quiet={p['avoid_crowds']}"
    return {"prefs": p, **log("understand_request", f"{note}: {summary}", source)}


# 2. Check what's missing -----------------------------------------------------
def check_missing(state: PlannerState) -> dict:
    prefs, assumptions = dict(state["prefs"]), list(state.get("assumptions", []))
    if not state.get("asked"):
        questions = []
        if not prefs["city"]:
            questions.append({"field": "city", "question": "Which city are you in?", "options": ["Bangalore", "Mumbai", "Delhi"]})
        if prefs["minutes"] is None:
            questions.append({"field": "available_time", "question": "How much time do you have?", "options": ["2 hours", "4 hours", "Full day"]})
        if questions:
            return {"questions": questions, **log("check_missing", f"Need to ask: {', '.join(q['field'] for q in questions)}")}
    if not prefs["city"]:
        return {"error": "I need a city to plan your Saturday.", **log("check_missing", "No city given", "rules")}
    if prefs["minutes"] is None:
        prefs["minutes"] = DEFAULT_MINUTES
        assumptions.append("Assumed you have about 4 hours.")
    if prefs["budget"] is None:
        prefs["budget"] = DEFAULT_BUDGET
        assumptions.append(f"Assumed a budget of ₹{DEFAULT_BUDGET}.")
    if not prefs["interests"]:
        prefs["interests"] = ["walks", "food"]
        assumptions.append("No interests given, so the plan mixes a walk with good food.")
    prefs["minutes"] = max(45, min(prefs["minutes"], 720))
    assumptions.append(f"Starting at {prefs['start_time']} from the city centre.")
    return {"prefs": prefs, "assumptions": assumptions, "questions": [], **log("check_missing", "Enough information to plan")}


# 3. Ask the user (human-in-the-loop) ------------------------------------------
def ask_user(state: PlannerState) -> dict:
    # interrupt() pauses the graph here. The checkpointer saves the state in the database.
    # When the user answers, the API resumes the graph and interrupt() returns the answers.
    answers = interrupt({"questions": state["questions"]})
    prefs = dict(state["prefs"])
    if answers.get("city"):
        prefs["city"] = answers["city"].strip().title()
    if answers.get("available_time"):
        prefs["minutes"] = parse_minutes(answers["available_time"])
    return {"prefs": prefs, "asked": True, "questions": [], **log("ask_user", f"User answered: {answers}", "user")}


# 4. Find places (3 tools) -----------------------------------------------------
def find_places(state: PlannerState) -> dict:
    city = state["prefs"]["city"]
    centre = geocode_city.invoke({"city": city})
    if "error" in centre:
        return {"error": f"{centre['error']}. Try Bangalore, Mumbai or Delhi.", **log("geocode_city", centre["error"], "tool")}
    args = {"city": city, "lat": centre["lat"], "lon": centre["lon"]}
    activities, food = search_activities.invoke(args), search_food.invoke(args)
    entries = [{"step": "geocode_city", "detail": f"{centre['name']} ({centre['lat']:.3f}, {centre['lon']:.3f})", "source": centre["source"]}]
    moved = activities.get("centre") or food.get("centre")
    if moved and (abs(moved["lat"] - centre["lat"]) > 0.05 or abs(moved["lon"] - centre["lon"]) > 0.05):
        # e.g. "Ladakh" is a region: plan around where the places actually are (Leh)
        centre = {**centre, "lat": moved["lat"], "lon": moved["lon"]}
        entries.append({"step": "geocode_city", "detail": f"{city} looks like a region; planning around the main town ({centre['lat']:.3f}, {centre['lon']:.3f})", "source": "re-centred"})
    entries += [
        {"step": "search_activities", "detail": f"{len(activities['places'])} activities found", "source": activities["source"]},
        {"step": "search_food", "detail": f"{len(food['places'])} food places found", "source": food["source"]},
    ]
    if not activities["places"] and not food["places"]:
        message = f"I couldn't find places to visit in {city}. Try a specific town or city name (for a region like Ladakh, try Leh)."
        return {"error": message, "log": entries}
    return {"centre": centre, "places": activities["places"] + food["places"], "data_source": activities["source"],
            "relax": {}, "relaxations": [], "log": entries}


# 5. Build the plan (deterministic) -------------------------------------------
def build_plan(state: PlannerState) -> dict:
    plan = build_itinerary.invoke({"places": state["places"], "prefs": state["prefs"], "centre": state["centre"], "relax": state.get("relax", {})})
    plan["cost"] = estimate_cost.invoke({"stops": plan["stops"]})
    names = " → ".join(s["name"] for s in plan["stops"]) or "nothing fits"
    return {"plan": plan, "log": [
        {"step": "build_itinerary", "detail": f"{len(plan['stops'])} stops: {names}", "source": "planner"},
        {"step": "estimate_cost", "detail": f"₹{plan['cost']['total']} (incl. ₹{plan['cost']['travel']} travel) · {plan['minutes_used']} min", "source": "planner"},
    ]}


# 6. Validate ----------------------------------------------------------------
def check_plan(state: PlannerState) -> dict:
    limit = state["prefs"]["budget"] * (1 + state.get("relax", {}).get("extra_budget_pct", 0) / 100)
    problems = validate_plan.invoke({"plan": state["plan"], "prefs": state["prefs"], "budget_limit": limit})
    return {"problems": problems, **log("validate_plan", "All checks passed" if not problems else "; ".join(problems), "validator")}


# 7. Fallback: relax one soft preference and try again -------------------------
def relax_constraints(state: PlannerState) -> dict:
    relax, done = dict(state.get("relax", {})), list(state.get("relaxations", []))
    for key, value, message in RELAX_STEPS:
        if key in relax or (key == "allow_crowded" and not state["prefs"]["avoid_crowds"]):
            continue
        relax[key] = value
        done.append(message)
        return {"relax": relax, "relaxations": done, **log("relax_constraints", message, "fallback")}
    return {}


def can_relax(state: PlannerState) -> bool:
    relax = state.get("relax", {})
    return any(k not in relax and not (k == "allow_crowded" and not state["prefs"]["avoid_crowds"]) for k, _, _ in RELAX_STEPS)


# 8. Explain (LLM with template fallback) --------------------------------------
def explain_plan(state: PlannerState) -> dict:
    prefs, plan = state["prefs"], state["plan"]
    try:
        explained, mode, source = explain_with_llm(prefs, plan["stops"]), "ai", "LLM (Groq)"
    except Exception as e:
        reason = "no API key" if isinstance(e, RuntimeError) else type(e).__name__
        explained, mode, source = template_explanations(prefs, plan["stops"]), "rules", f"templates (LLM unavailable: {reason})"
    whys = {s.place_id: s.why for s in explained.stops}

    tradeoffs = list(state.get("relaxations", []))
    if plan["cost"]["total"] > prefs["budget"]:
        tradeoffs.append(f"About ₹{plan['cost']['total'] - round(prefs['budget'])} over budget, to keep the plan working.")
    unknown_hours = [s["name"] for s in plan["stops"] if not s["hours_known"]]
    if unknown_hours:
        tradeoffs.append(f"Opening hours not listed for {', '.join(unknown_hours)}; check before you go.")
    busy = [s["name"] for s in plan["stops"] if s["crowd"] == "high"]
    if busy:
        tradeoffs.append(f"{', '.join(busy)} can get busy on Saturdays.")
    if prefs["other_constraints"]:
        tradeoffs.append(f"Couldn't verify from the data: {', '.join(prefs['other_constraints'])}.")

    result = {
        "city": state["centre"]["name"],
        "mode": mode,
        "summary": explained.summary,
        "stops": [{
            "name": s["name"], "category": s["category"].replace("_", " "), "start": s["start"], "end": s["end"],
            "price": s["price"], "travel": s["travel"], "why": whys.get(s["id"], ""), "source": s["source"],
            "map": f"https://www.openstreetmap.org/?mlat={s['lat']}&mlon={s['lon']}#map=17/{s['lat']}/{s['lon']}",
        } for s in plan["stops"]],
        "cost": plan["cost"], "budget": prefs["budget"],
        "minutes_used": plan["minutes_used"], "minutes_available": prefs["minutes"],
        "tradeoffs": tradeoffs, "assumptions": state.get("assumptions", []), "data_source": state.get("data_source"),
    }
    return {"result": result, **log("explain_plan", f"Explanations written by {source}", source)}


# Graceful failure ------------------------------------------------------------
def give_up(state: PlannerState) -> dict:
    problems = state.get("problems") or ["No suitable places found."]
    message = "I couldn't build a plan that fits everything. " + " ".join(problems) + " Try more time or budget."
    return {"error": message, **log("give_up", message, "fallback")}
