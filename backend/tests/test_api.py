"""Tests the FastAPI endpoints, including the streaming response and the database."""
import json

from fastapi.testclient import TestClient

from app.main import app


def events(response):
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]


def test_health():
    with TestClient(app) as client:
        body = client.get("/api/health").json()
        assert body["status"] == "ok" and body["database"] == "sqlite"


def test_plan_stream_and_history(example):
    with TestClient(app) as client:
        evs = events(client.post("/api/plan", json=example))
        assert evs[0]["type"] == "start"
        assert any(e["type"] == "step" for e in evs)
        assert evs[-1]["type"] == "result"
        history = client.get("/api/plans").json()
        assert history[0]["id"] == evs[-1]["plan_id"]


def test_question_then_answer():
    with TestClient(app) as client:
        evs = events(client.post("/api/plan", json={"text": "something fun"}))
        question = evs[-1]
        assert question["type"] == "question"
        evs2 = events(client.post(f"/api/plan/{question['thread_id']}/answer", json={"city": "Delhi", "available_time": "3 hours"}))
        assert evs2[-1]["type"] == "result" and evs2[-1]["plan"]["city"] == "Delhi"


def test_bad_input_rejected():
    with TestClient(app) as client:
        assert client.post("/api/plan", json={"budget": -5}).status_code == 422
