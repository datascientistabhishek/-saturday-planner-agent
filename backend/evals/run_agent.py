"""Step 1 of the evaluation: run every golden through the REAL agent and save the outputs.

    cd backend
    python -m evals.run_agent              # in-process agent (needs GROQ_API_KEY + TAVILY_API_KEY in .env)
    python -m evals.run_agent --only 01,07 # just some goldens
    python -m evals.run_agent --force      # re-run goldens that already have outputs

Outputs go to evals/results/outputs.json. Scoring is a separate step (run_eval.py), so metrics can be
changed and re-scored without spending the free LLM/search quota again. The run is resumable.
"""
import argparse
import json
import time
import uuid
from pathlib import Path

from langchain_core.messages import AIMessage, ToolMessage
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

from app.agent.graph import build_graph

HERE = Path(__file__).parent
GOLDENS = json.loads((HERE / "goldens.json").read_text())
OUTPUTS = HERE / "results" / "outputs.json"


def run_graph(graph, graph_input, thread_id: str) -> tuple[dict, dict | None]:
    """Runs (or resumes) the agent. Returns (final state, clarifying question or None)."""
    config = {"configurable": {"thread_id": thread_id}}
    question = None
    for chunk in graph.stream(graph_input, config, stream_mode="updates"):
        if "__interrupt__" in chunk:
            question = chunk["__interrupt__"][0].value
    return graph.get_state(config).values, question


def describe(state: dict, question: dict | None) -> dict:
    """Everything the evaluator needs from one run."""
    calls, outputs = [], {}
    for m in state.get("messages", []):
        if isinstance(m, ToolMessage):
            outputs[m.tool_call_id] = m.content
    for m in state.get("messages", []):
        if isinstance(m, AIMessage):
            for c in m.tool_calls:
                calls.append({"name": c["name"], "args": c["args"], "output": outputs.get(c["id"], "")})
    outcome = "question" if question else "result" if state.get("result") else "error"
    return {
        "outcome": outcome,
        "question": question,
        "result": state.get("result"),
        "error": state.get("error"),
        "prefs": state.get("prefs"),
        "centre": state.get("centre"),
        "draft": state.get("draft"),
        "check_problems": (state.get("check") or {}).get("problems"),
        "tools_called": calls,
        "retrieval_context": [c["output"] for c in calls if c["output"]],
        "trace": state.get("log", []),
    }


def run_golden(golden: dict) -> dict:
    graph = build_graph(InMemorySaver())
    thread = str(uuid.uuid4())
    started = time.time()
    state, question = run_graph(graph, {"request": golden["request"], "log": []}, thread)
    record = describe(state, question)
    answers = golden["additional_metadata"].get("answers")
    if question and answers:  # exercise the pause -> resume flow with a scripted answer
        state, again = run_graph(graph, Command(resume=answers), thread)
        record["after_answer"] = describe(state, again)
    record["seconds"] = round(time.time() - started, 1)
    return record


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", help="comma-separated golden id prefixes, e.g. 01,07")
    parser.add_argument("--force", action="store_true", help="re-run goldens that already have outputs")
    parser.add_argument("--pause", type=int, default=20, help="seconds between goldens (free-tier rate limits)")
    args = parser.parse_args()

    saved = json.loads(OUTPUTS.read_text()) if OUTPUTS.exists() else {}
    todo = [g for g in GOLDENS if (not args.only or g["id"].split("_")[0] in args.only.split(","))
            and (args.force or g["id"] not in saved)]
    print(f"{len(todo)} goldens to run ({len(saved)} already saved)")
    for i, golden in enumerate(todo):
        try:
            record = run_golden(golden)
        except Exception as e:  # keep going; the failure is recorded and will fail its metrics
            record = {"outcome": "crash", "error": f"{type(e).__name__}: {e}"[:500], "tools_called": [], "retrieval_context": [], "trace": []}
        saved[golden["id"]] = record
        OUTPUTS.write_text(json.dumps(saved, indent=1, ensure_ascii=False, default=str))
        stops = " → ".join(s["name"] for s in (record.get("result") or {}).get("stops", []))
        print(f"[{i + 1}/{len(todo)}] {golden['id']}: {record['outcome']} ({record.get('seconds', '?')}s) {stops or record.get('error') or ''}")
        if i < len(todo) - 1:
            time.sleep(args.pause)


if __name__ == "__main__":
    main()
