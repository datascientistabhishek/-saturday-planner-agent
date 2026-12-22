"""The agent as a LangGraph state graph.

START → understand_request → check_missing ─(missing)→ ask_user ⏸ → check_missing
                                   │ok
                                 locate
                                   ▼
                     ┌──────→ research_agent ──(wants tools)──→ run_tools ─┐   ReAct loop:
                     └──────────────────────────────────────────────────────┘   the LLM decides
                                   │(done researching)
                                   ▼
                              draft_plan (LLM) → check_plan (code) ─(problems)→ draft_plan (fix, max 2×)
                                                       │ok
                                                    finalize → END
"""
from langgraph.graph import END, START, StateGraph

from app.agent import nodes
from app.agent.state import PlannerState
from app.config import settings


def after_check_missing(state: PlannerState) -> str:
    if state.get("questions"):
        return "ask_user"
    return END if state.get("error") else "locate"


def stop_on_error(next_node: str):
    return lambda state: END if state.get("error") else next_node


def after_research_agent(state: PlannerState) -> str:
    wants_tools = bool(getattr(state["messages"][-1], "tool_calls", None))
    if wants_tools and state.get("tool_calls_made", 0) < settings.max_searches + 1:  # +1 for the weather check
        return "run_tools"
    return "draft_plan"


def after_check_plan(state: PlannerState) -> str:
    if state["check"]["problems"] and state.get("rounds", 0) <= nodes.MAX_FIX_ROUNDS:
        return "draft_plan"  # let the agent fix its own plan
    return "finalize"


def build_graph(checkpointer=None):
    g = StateGraph(PlannerState)
    for name in ["understand_request", "check_missing", "ask_user", "locate", "research_agent", "run_tools", "draft_plan", "check_plan", "finalize"]:
        g.add_node(name, getattr(nodes, name))

    g.add_edge(START, "understand_request")
    g.add_conditional_edges("understand_request", stop_on_error("check_missing"), ["check_missing", END])
    g.add_conditional_edges("check_missing", after_check_missing, ["ask_user", "locate", END])
    g.add_edge("ask_user", "check_missing")
    g.add_conditional_edges("locate", stop_on_error("research_agent"), ["research_agent", END])
    g.add_conditional_edges("research_agent", after_research_agent, ["run_tools", "draft_plan"])
    g.add_edge("run_tools", "research_agent")
    g.add_conditional_edges("draft_plan", stop_on_error("check_plan"), ["check_plan", END])
    g.add_conditional_edges("check_plan", after_check_plan, ["draft_plan", "finalize"])
    g.add_edge("finalize", END)
    return g.compile(checkpointer=checkpointer)
