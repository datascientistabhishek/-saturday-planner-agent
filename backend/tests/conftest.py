"""Test setup: fake LLM + fake tools (no API keys, no network) and a temporary SQLite database."""
import os
import tempfile

os.environ["GROQ_API_KEY"] = "test-key"   # real calls are replaced by fakes below
os.environ["TAVILY_API_KEY"] = ""
os.environ["DATABASE_URL"] = ""
os.environ["SQLITE_PATH"] = os.path.join(tempfile.mkdtemp(), "test.db")

import pytest  # noqa: E402
from langchain_core.messages import AIMessage  # noqa: E402

from app import llm  # noqa: E402
from app.agent import nodes  # noqa: E402
from app.models import DraftPlan, Preferences, Stop  # noqa: E402
from app.tools import checker  # noqa: E402

EXAMPLE = {
    "city": "Bangalore", "budget": 2000, "available_time": "4 hours", "mood": "tired but wants to do something fun",
    "interests": ["food", "music", "walks"], "constraints": ["vegetarian", "avoid crowded places"],
}
PLACES = {  # fake map: name -> coordinates (Bangalore)
    "Cubbon Park": {"lat": 12.9763, "lon": 77.5929}, "Matteo Coffea": {"lat": 12.9750, "lon": 77.6060},
    "Bangalore International Centre": {"lat": 12.9606, "lon": 77.6400}, "Bangalore": {"lat": 12.9768, "lon": 77.5901},
}


def fake_geocode(query, prefer_town=False):
    name = query.split(",")[0].strip()
    p = PLACES.get(name.title() if name.lower() == "bangalore" else name)
    return {**p, "name": name} if p else None


def stop(name, kind, start, end, price, veg=None, alcohol=False):
    return Stop(name=name, kind=kind, start=start, end=end, price_per_person=price, vegetarian_friendly=veg,
                serves_alcohol=alcohol, why=f"{name} fits a calm day.", source_url="https://example.com")


GOOD_PLAN = DraftPlan(summary="A calm Saturday.", stops=[
    stop("Cubbon Park", "activity", "11:00", "12:00", 0),
    stop("Matteo Coffea", "food", "12:20", "13:10", 300, veg=True),
    stop("Bangalore International Centre", "activity", "13:40", "14:40", 100),
], tradeoffs=[], weather_note="Sunny.")


class FakeResearcher:
    """Pretends to be the LLM in the ReAct loop: first asks for tools, then says it is done."""

    def __init__(self):
        self.calls = 0

    def invoke(self, messages):
        self.calls += 1
        if self.calls == 1:
            return AIMessage(content="", tool_calls=[
                {"name": "web_search", "args": {"query": "quiet vegetarian cafes Bangalore"}, "id": "c1"},
                {"name": "get_weather", "args": {"place": "Bangalore"}, "id": "c2"}])
        return AIMessage(content="Candidates: Cubbon Park, Matteo Coffea, Bangalore International Centre.")


@pytest.fixture
def example():
    return dict(EXAMPLE)


@pytest.fixture(autouse=True)
def fakes(monkeypatch):
    """Replace every external call (LLM, web, maps) with predictable fakes."""
    def fake_understand(user_input):
        text = user_input.lower()
        city = next((c for c in ["Bangalore", "Mumbai", "Xyzzyville"] if c.lower() in text), None)
        return Preferences(city=city, budget=2000 if "2000" in text else None, minutes=240 if "4 hours" in text else None,
                           mood="tired", interests=["food", "walks"], vegetarian="vegetarian" in text,
                           avoid_crowds="crowd" in text, no_alcohol="alcohol" in text)

    researcher = FakeResearcher()
    monkeypatch.setattr(llm, "understand", fake_understand)
    monkeypatch.setattr(llm, "researcher", lambda tools: researcher)
    monkeypatch.setattr(llm, "draft", lambda prefs, notes, problems: GOOD_PLAN)
    monkeypatch.setattr(nodes, "geocode", fake_geocode)
    monkeypatch.setattr(checker, "geocode", fake_geocode)
    monkeypatch.setitem(nodes.RESEARCH_TOOLS, "web_search", type("T", (), {"invoke": staticmethod(lambda a: "Matteo Coffea — veg cafe, ₹300. https://example.com")}))
    monkeypatch.setitem(nodes.RESEARCH_TOOLS, "get_weather", type("T", (), {"invoke": staticmethod(lambda a: "Saturday: clear, 22-30 °C, 5% rain.")}))
    return researcher
