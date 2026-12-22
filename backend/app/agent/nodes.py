"""The graph's nodes. Each one is a small function: state in -> partial state out."""
import json
import re

from langchain_core.messages import AIMessage, ToolMessage
from langgraph.types import interrupt

from app import llm
from app.agent.state import PlannerState
from app.config import settings
from app.models import PlanRequest
from app.tools.checker import check_plan as check_plan_tool
from app.tools.maps import geocode
from app.tools.search import web_search
from app.tools.weather import get_weather

RESEARCH_TOOLS = {"web_search": web_search, "get_weather": get_weather}
MAX_FIX_ROUNDS = 2  # how many times the agent may fix its own plan after the checker finds problems


def log(step: str, detail: str, source: str) -> dict:
    return {"log": [{"step": step, "detail": detail, "source": source}]}


def parse_minutes(text: str) -> int | None:
    """'4 hours' -> 240, '90 mins' -> 90. Used for the form field and the clarification answer."""
    hours = re.search(r"(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b", text.lower())
    mins = re.search(r"(\d+)\s*(?:minutes?|mins?)\b", text.lower())
    if hours or mins:
        return int(float(hours.group(1)) * 60 if hours else 0) + int(mins.group(1) if mins else 0)
    if "full day" in text.lower():
        return 600
    return None


# 1. Understand ---------------------------------------------------------------
def understand_request(state: PlannerState) -> dict:
    req = PlanRequest(**state["request"])
    user_input = req.text or json.dumps(req.model_dump(exclude={"text"}))
    try:
        prefs = llm.understand(user_input).model_dump()
        # Form fields the user typed are facts; the LLM must not change them.
        if not req.text:
            prefs["city"] = prefs["city"] or req.city.strip()  # the LLM's version fixes typos like "Banglore"
            prefs["budget"] = req.budget if req.budget is not None else prefs["budget"]
            prefs["minutes"] = parse_minutes(req.available_time) or prefs["minutes"]
    except Exception as e:
        return {"error": f"The AI is busy right now ({type(e).__name__}). Please try again in a minute.",
                **log("understand_request", "LLM unavailable", "error")}
    summary = f"{prefs['city'] or '?'} · {prefs['minutes'] or '?'} min · budget {prefs['budget'] or '?'} · mood '{prefs['mood']}' · interests {prefs['interests']} · veg={prefs['vegetarian']} quiet={prefs['avoid_crowds']} no-alcohol={prefs['no_alcohol']}"
    return {"prefs": prefs, **log("understand_request", summary, "LLM (Groq)")}


# 2. Check what's missing -------------------------------------------------------
def check_missing(state: PlannerState) -> dict:
    prefs, assumptions = dict(state["prefs"]), list(state.get("assumptions", []))
    if not state.get("asked"):
        questions = []
        if not prefs["city"]:
            questions.append({"field": "city", "question": "Where are you spending Saturday?", "options": ["Bangalore", "Mumbai", "Delhi", "Goa"]})
        if prefs["minutes"] is None:
            questions.append({"field": "available_time", "question": "How much time do you have?", "options": ["2 hours", "4 hours", "Full day"]})
        if questions:
            return {"questions": questions, **log("check_missing", f"Need to ask: {', '.join(q['field'] for q in questions)}", "agent")}
    if not prefs["city"]:
        return {"error": "I need a place to plan your Saturday.", **log("check_missing", "No place given", "agent")}
    if prefs["minutes"] is None:
        prefs["minutes"] = 240
        assumptions.append("Assumed you have about 4 hours.")
    prefs["minutes"] = max(60, min(prefs["minutes"], 720))
    assumptions.append(f"Starting at {prefs['start_time']} from the centre of {prefs['city']}.")
    return {"prefs": prefs, "assumptions": assumptions, "questions": [], **log("check_missing", "Enough information to plan", "agent")}


# 3. Ask the user (human-in-the-loop) -------------------------------------------
def ask_user(state: PlannerState) -> dict:
    # interrupt() pauses the graph; the checkpointer saves the state in the database.
    # The API resumes it with the user's answers, which interrupt() then returns.
    answers = interrupt({"questions": state["questions"]})
    prefs = dict(state["prefs"])
    if answers.get("city"):
        prefs["city"] = answers["city"].strip()
    if answers.get("available_time"):
        prefs["minutes"] = parse_minutes(answers["available_time"])
    return {"prefs": prefs, "asked": True, "questions": [], **log("ask_user", f"User answered: {answers}", "user")}


# 4. Locate the place --------------------------------------------------------
def locate(state: PlannerState) -> dict:
    place = geocode(state["prefs"]["city"], prefer_town=True)
    if not place:
        return {"error": f"I couldn't find '{state['prefs']['city']}' on the map. Try a nearby city or town.",
                **log("geocode", "Place not found", "OpenStreetMap")}
    return {"centre": place, "messages": llm.research_messages(state["prefs"]), "tool_calls_made": 0,
            **log("geocode", f"{place['name'][:80]} ({place['lat']:.3f}, {place['lon']:.3f})", "OpenStreetMap")}


# 5. Research agent (ReAct): the LLM decides which tools to call ----------------
def research_agent(state: PlannerState) -> dict:
    try:
        reply = llm.researcher(list(RESEARCH_TOOLS.values())).invoke(state["messages"])
    except Exception as e:  # e.g. free-tier limit: continue with whatever research we have
        reply = AIMessage(content=f"(research stopped early: {type(e).__name__})")
    if reply.tool_calls:
        plans = ", ".join(f"{c['name']}({json.dumps(c['args'], ensure_ascii=False)})" for c in reply.tool_calls)
        return {"messages": [reply], **log("agent_decides", f"Calling {plans}", "LLM (Groq)")}
    return {"messages": [reply], **log("agent_decides", "Research done, ready to plan", "LLM (Groq)")}


def run_tools(state: PlannerState) -> dict:
    """Executes the tools the agent asked for and gives the results back to it."""
    last, results, entries = state["messages"][-1], [], []
    for call in last.tool_calls:
        tool = RESEARCH_TOOLS.get(call["name"])
        output = tool.invoke(call["args"]) if tool else f"Unknown tool {call['name']}"
        results.append(ToolMessage(content=output, tool_call_id=call["id"]))
        entries.append({"step": call["name"], "detail": output[:220].replace("\n", " ") + ("…" if len(output) > 220 else ""), "source": "Tavily web search" if call["name"] == "web_search" and settings.tavily_api_key else "Groq browser search" if call["name"] == "web_search" else "Open-Meteo"})
    return {"messages": results, "tool_calls_made": state.get("tool_calls_made", 0) + len(results), "log": entries}


# 6. Draft the plan (LLM) -----------------------------------------------------
def draft_plan(state: PlannerState) -> dict:
    notes = "\n\n".join(m.content for m in state["messages"] if isinstance(m, (ToolMessage, AIMessage)) and m.content)[-9000:]
    problems = (state.get("check") or {}).get("problems", [])
    try:
        plan = llm.draft(state["prefs"], notes, problems).model_dump()
    except Exception as e:
        if state.get("draft"):  # keep the previous draft if a fix attempt fails
            return {"rounds": MAX_FIX_ROUNDS + 1, **log("draft_plan", f"Fix attempt failed ({type(e).__name__}); keeping previous draft", "LLM (Groq)")}
        return {"error": f"The AI couldn't write the plan right now ({type(e).__name__}). Please try again in a minute.",
                **log("draft_plan", "LLM unavailable", "error")}
    action = "Fixed the plan" if problems else "Drafted a plan"
    return {"draft": plan, **log("draft_plan", f"{action}: " + " → ".join(s["name"] for s in plan["stops"]), "LLM (Groq)")}


# 7. Check the plan (code) ----------------------------------------------------
def check_plan(state: PlannerState) -> dict:
    result = check_plan_tool.invoke({"draft": state["draft"], "prefs": state["prefs"], "centre": state["centre"], "city": state["prefs"]["city"]})
    detail = "All checks passed" if not result["problems"] else "Problems: " + " | ".join(result["problems"])
    return {"check": result, "rounds": state.get("rounds", 0) + 1,
            **log("check_plan", f"₹{result['cost']['total']} · {result['minutes_used']} min · {detail}", "checker (maps + maths)")}


# 8. Finalise ---------------------------------------------------------------
def trim_to_time(check: dict, prefs: dict) -> tuple[dict, list[str]]:
    """Safety net: if the plan still runs past the user's free time after the fix rounds,
    drop stops from the end until it fits (keeping at least one), and say so."""
    stops, dropped = list(check["stops"]), []
    day_start = int(prefs["start_time"][:2]) * 60 + int(prefs["start_time"][3:5])
    def end_of(s):
        return int(s["end"][:2]) * 60 + int(s["end"][3:5])
    while len(stops) > 1 and end_of(stops[-1]) - day_start > prefs["minutes"]:
        dropped.append(stops.pop()["name"])
    if not dropped:
        return check, []
    cost = {"places": sum(s["price_per_person"] for s in stops), "travel": sum(s["travel"]["cost"] for s in stops)}
    cost["total"] = cost["places"] + cost["travel"]
    problems = [p for p in check["problems"] if "free time is over" not in p and not any(d in p for d in dropped)]
    trimmed = {**check, "stops": stops, "cost": cost, "minutes_used": end_of(stops[-1]) - day_start, "problems": problems}
    return trimmed, [f"Dropped {', '.join(dropped)} so the plan fits in your {prefs['minutes']} minutes."]


def finalize(state: PlannerState) -> dict:
    draft, prefs = state["draft"], state["prefs"]
    check, trim_notes = trim_to_time(state["check"], prefs)
    tradeoffs = list(draft.get("tradeoffs", [])) + trim_notes
    if check["problems"]:
        tradeoffs += [f"Not fully verified: {p}" for p in check["problems"]]
    unlocated = [s["name"] for s in check["stops"] if not s["located"]]
    if unlocated:
        tradeoffs.append(f"Couldn't pin {', '.join(unlocated)} on the map, so travel times there are estimates.")
    result = {
        "city": prefs["city"], "mode": "ai", "summary": draft["summary"], "weather": draft.get("weather_note"),
        "stops": [{
            "name": s["name"], "category": s["kind"], "start": s["start"], "end": s["end"], "price": s["price_per_person"],
            "travel": s["travel"], "why": s["why"], "source_url": s.get("source_url"),
            "map": f"https://www.openstreetmap.org/?mlat={s['lat']}&mlon={s['lon']}#map=16/{s['lat']}/{s['lon']}",
        } for s in check["stops"]],
        "cost": check["cost"], "budget": prefs["budget"], "minutes_used": check["minutes_used"], "minutes_available": prefs["minutes"],
        "tradeoffs": tradeoffs, "assumptions": state.get("assumptions", []),
        "data_source": f"live web research ({state.get('tool_calls_made', 0)} tool calls)",
    }
    return {"result": result, **log("finalize", "Plan ready", "agent")}
