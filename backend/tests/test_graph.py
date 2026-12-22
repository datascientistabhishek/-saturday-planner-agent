"""Runs the whole LangGraph agent (in memory) through its main paths."""
import uuid

import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

from app.agent import nodes
from app.agent.graph import build_graph
from app.llm import fact_check
from app.models import Explanations, StopExplanation


def run(request, resume=None, thread=None):
    graph = build_graph(InMemorySaver()) if thread is None else thread[0]
    config = {"configurable": {"thread_id": thread[1] if thread else str(uuid.uuid4())}}
    graph_input = Command(resume=resume) if resume is not None else {"request": request, "log": []}
    interrupted = None
    for chunk in graph.stream(graph_input, config, stream_mode="updates"):
        if "__interrupt__" in chunk:
            interrupted = chunk["__interrupt__"][0].value
    return graph, config, graph.get_state(config).values, interrupted


def test_full_run_produces_explained_plan(example):
    _, _, state, _ = run(example)
    result = state["result"]
    assert result["mode"] == "rules" and result["stops"]
    assert all(s["why"] for s in result["stops"])
    steps = [e["step"] for e in state["log"]]
    for step in ["understand_request", "geocode_city", "search_activities", "search_food", "build_itinerary", "validate_plan", "explain_plan"]:
        assert step in steps  # the trace shows every tool


def test_vague_input_asks_then_resumes():
    graph, config, _, question = run({"text": "something fun"})
    assert [q["field"] for q in question["questions"]] == ["city", "available_time"]
    _, _, state, again = run(None, resume={"city": "Mumbai", "available_time": "3 hours"}, thread=(graph, config["configurable"]["thread_id"]))
    assert again is None
    assert state["result"]["city"] == "Mumbai" and state["prefs"]["minutes"] == 180


def test_unknown_city_fails_gracefully(example):
    _, _, state, _ = run({**example, "city": "Xyzzyville"})
    assert "Xyzzyville" in state["error"] and not state.get("result")


def test_fallback_relaxes_soft_constraints_but_never_diet(example):
    # a very tight budget + avoid crowds forces the fallback ladder
    _, _, state, _ = run({**example, "budget": 120, "available_time": "1 hour"})
    steps = [e["step"] for e in state["log"]]
    assert "relax_constraints" in steps or "give_up" in steps
    for s in (state.get("result") or {}).get("stops", []):
        assert "veg" not in s or s["veg"] in ("only", "yes")


def test_llm_success_and_failure(monkeypatch, example):
    def fake_llm(prefs, stops):
        return Explanations(summary="A calm day out.", stops=[StopExplanation(place_id=s["id"], why="Lovely and calm.") for s in stops])

    monkeypatch.setattr(nodes, "explain_with_llm", fake_llm)
    assert run(example)[2]["result"]["mode"] == "ai"

    def broken_llm(prefs, stops):
        raise TimeoutError("provider down")

    monkeypatch.setattr(nodes, "explain_with_llm", broken_llm)
    result = run(example)[2]["result"]
    assert result["mode"] == "rules" and all(s["why"] for s in result["stops"])


@pytest.mark.parametrize("why", ["Only ₹99 here!", "Open till 9pm", "See http://x.com"])
def test_fact_check_rejects_invented_facts(why):
    stops = [{"id": "a"}]
    assert fact_check(Explanations(summary="Nice day.", stops=[StopExplanation(place_id="a", why=why)]), stops)


def test_unknown_city_uses_ai_suggested_places(monkeypatch, example):
    """OpenStreetMap down + no sample data -> AI-suggested places, still planned and validated."""
    from app import llm
    from app.models import PlaceSuggestions, SuggestedPlace
    from app.tools import places

    monkeypatch.setattr(places, "geocode_city", places.geocode_city)  # keep real tool object
    monkeypatch.setattr(places.httpx, "get", lambda *a, **k: (_ for _ in ()).throw(places.httpx.ConnectError("down")))
    fake = PlaceSuggestions(places=[
        SuggestedPlace(name="Mall Road", category="heritage", lat=31.104, lon=77.172, price=0, veg="n/a", crowd="low", note="Pedestrian promenade"),
        SuggestedPlace(name="Town Park", category="park", lat=31.101, lon=77.170, price=0, veg="n/a", crowd="low", note="Quiet park"),
        SuggestedPlace(name="Veg Thali House", category="restaurant", lat=31.103, lon=77.171, price=300, veg="only", crowd="low", note="Pure veg thali"),
        SuggestedPlace(name="Far Away Cafe", category="cafe", lat=35.0, lon=80.0, price=200, veg="yes", crowd="low", note="Wrong coordinates"),
    ])
    monkeypatch.setattr(llm, "suggest_places", lambda city: fake)
    monkeypatch.setattr("app.agent.nodes.geocode_city", type("T", (), {"invoke": staticmethod(lambda a: {"name": "Shimla", "lat": 31.104, "lon": 77.171, "source": "test"})}))
    _, _, state, _ = run({**example, "city": "Shimla"})
    names = [s["name"] for s in state["result"]["stops"]]
    assert names and "Far Away Cafe" not in names  # implausible coordinates are dropped
    assert "AI-suggested" in state["data_source"]
