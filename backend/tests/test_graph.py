"""Runs the whole LangGraph agent with fake LLM + tools through its main paths."""
import uuid

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

from app import llm
from app.agent.graph import build_graph
from conftest import GOOD_PLAN, stop


def run(request=None, resume=None, graph=None, thread=None):
    graph = graph or build_graph(InMemorySaver())
    config = {"configurable": {"thread_id": thread or str(uuid.uuid4())}}
    question = None
    for chunk in graph.stream(Command(resume=resume) if resume else {"request": request, "log": []}, config, stream_mode="updates"):
        if "__interrupt__" in chunk:
            question = chunk["__interrupt__"][0].value
    return graph, config["configurable"]["thread_id"], graph.get_state(config).values, question


def steps(state):
    return [e["step"] for e in state["log"]]


def test_agent_researches_with_tools_then_plans(example, fakes):
    _, _, state, _ = run(example)
    assert state["result"]["stops"][0]["name"] == "Cubbon Park"
    assert ["agent_decides", "web_search", "get_weather", "agent_decides", "draft_plan", "check_plan", "finalize"] == steps(state)[3:]
    assert fakes.calls == 2  # the LLM looped: asked for tools, then decided it was done


def test_agent_fixes_its_own_plan_when_checker_finds_problems(monkeypatch, example):
    bad = GOOD_PLAN.model_copy(update={"stops": [stop("Cubbon Park", "activity", "11:00", "12:00", 0),
                                                  stop("Matteo Coffea", "food", "12:01", "13:00", 300, veg=False)]})
    drafts = iter([bad, GOOD_PLAN])
    seen_problems = []
    monkeypatch.setattr(llm, "draft", lambda prefs, notes, problems: (seen_problems.append(problems), next(drafts))[1])
    _, _, state, _ = run(example)
    assert steps(state).count("draft_plan") == 2
    assert seen_problems[1]  # the second draft received the checker's problems
    assert state["result"]["tradeoffs"] == []


def test_vague_input_asks_then_resumes():
    graph, thread, _, question = run({"text": "something fun"})
    assert [q["field"] for q in question["questions"]] == ["city", "available_time"]
    _, _, state, again = run(resume={"city": "Bangalore", "available_time": "3 hours"}, graph=graph, thread=thread)
    assert again is None and state["prefs"]["minutes"] == 180 and state["result"]


def test_unknown_place_fails_gracefully(example):
    _, _, state, _ = run({**example, "city": "Xyzzyville"})
    assert "couldn't find" in state["error"] and not state.get("result")


def test_llm_down_fails_gracefully(monkeypatch, example):
    def down(_):
        raise TimeoutError("provider down")
    monkeypatch.setattr(llm, "understand", down)
    _, _, state, _ = run(example)
    assert "busy" in state["error"]


def test_form_fields_are_kept_even_if_the_llm_misses_them(monkeypatch, example):
    from app.models import Preferences
    monkeypatch.setattr(llm, "understand", lambda text: Preferences())  # LLM returns nothing useful
    _, _, state, _ = run(example)
    p = state["prefs"]
    assert p["city"] == "Bangalore" and p["minutes"] == 240 and p["budget"] == 2000
    assert p["mood"] == example["mood"] and p["interests"] == example["interests"]
    assert p["vegetarian"] and p["avoid_crowds"]
