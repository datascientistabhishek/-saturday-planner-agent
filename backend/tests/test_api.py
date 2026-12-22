"""Tests the FastAPI endpoints: streaming, clarification flow, history, validation."""
import json

from fastapi.testclient import TestClient

from app.main import app


def events(response):
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]


def test_health():
    with TestClient(app) as client:
        assert client.get("/api/health").json()["status"] == "ok"


def test_plan_stream_and_history(example):
    with TestClient(app) as client:
        evs = events(client.post("/api/plan", json=example))
        assert evs[0]["type"] == "start" and evs[-1]["type"] == "result"
        assert any(e.get("step") == "web_search" for e in evs)
        assert client.get("/api/plans").json()[0]["id"] == evs[-1]["plan_id"]


def test_question_then_answer():
    with TestClient(app) as client:
        question = events(client.post("/api/plan", json={"text": "something fun"}))[-1]
        assert question["type"] == "question"
        final = events(client.post(f"/api/plan/{question['thread_id']}/answer", json={"city": "Bangalore", "available_time": "3 hours"}))[-1]
        assert final["type"] == "result"


def test_bad_input_rejected():
    with TestClient(app) as client:
        assert client.post("/api/plan", json={"budget": -5}).status_code == 422
