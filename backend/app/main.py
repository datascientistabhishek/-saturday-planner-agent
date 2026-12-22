"""FastAPI app: API endpoints + serves the built React frontend.

Endpoints
  POST /api/plan                      start planning; streams the agent's steps (Server-Sent Events)
  POST /api/plan/{thread_id}/answer   answer the agent's clarifying question; resumes the same run
  GET  /api/plans                     recent plans (from the database)
  GET  /api/health                    status check
"""
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from langgraph.types import Command

from app import db
from app.agent.graph import build_graph
from app.config import settings
from app.models import Answers, PlanRequest

agent = None  # the compiled LangGraph agent, created at startup


@asynccontextmanager
async def lifespan(app: FastAPI):
    global agent
    db.init_db()
    agent = build_graph(checkpointer=db.make_checkpointer())
    yield


app = FastAPI(title="Saturday Planner Agent", lifespan=lifespan)


def sse(event: dict) -> str:
    """One Server-Sent Event: 'data: {...}' followed by a blank line."""
    return f"data: {db.to_json(event)}\n\n"


def run_agent(graph_input, thread_id: str):
    """Runs (or resumes) the graph and yields each step to the browser as it happens."""
    config = {"configurable": {"thread_id": thread_id}}
    yield sse({"type": "start", "thread_id": thread_id})
    try:
        for chunk in agent.stream(graph_input, config, stream_mode="updates"):
            for node, update in chunk.items():
                if node == "__interrupt__":  # the agent paused to ask a question
                    yield sse({"type": "question", "thread_id": thread_id, "questions": update[0].value["questions"]})
                    return
                for entry in (update or {}).get("log", []):
                    yield sse({"type": "step", **entry})
        final = agent.get_state(config).values
        if final.get("result"):
            plan_id = db.save_plan(final["request"], final["result"])
            yield sse({"type": "result", "plan_id": plan_id, "plan": final["result"]})
        else:
            yield sse({"type": "error", "message": final.get("error") or "Something went wrong."})
    except Exception as e:  # never leave the browser hanging
        yield sse({"type": "error", "message": f"Planning failed: {type(e).__name__}. Please try again."})


def stream(generator) -> StreamingResponse:
    return StreamingResponse(generator, media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/plan")
def create_plan(request: PlanRequest):
    thread_id = str(uuid.uuid4())
    return stream(run_agent({"request": request.model_dump(), "log": []}, thread_id))


@app.post("/api/plan/{thread_id}/answer")
def answer_question(thread_id: str, answers: Answers):
    return stream(run_agent(Command(resume=answers.model_dump()), thread_id))


@app.get("/api/plans")
def list_plans():
    return db.recent_plans()


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "llm": "groq" if settings.groq_api_key else "not configured",
        "database": "postgres" if db._is_postgres() else "sqlite",
        "web_search": "tavily" if settings.tavily_api_key else "groq browser search (backup)",
    }


# Serve the React build (frontend/dist) at "/" when it exists.
FRONTEND = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if FRONTEND.exists():
    app.mount("/", StaticFiles(directory=FRONTEND, html=True), name="frontend")
