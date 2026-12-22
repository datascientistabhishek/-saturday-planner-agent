"""The agent as a LangGraph state graph.

START → understand_request → check_missing ─(missing info)→ ask_user ⏸ → check_missing
                                   │ok                └─(no city)→ END
                                   ▼
                              find_places ─(city not found)→ END
                                   ▼
                              build_plan → check_plan ─(valid)→ explain_plan → END
                                   ▲            │(problems)
                                   └── relax_constraints ←┘   (or give_up → END)
"""
from langgraph.graph import END, START, StateGraph

from app.agent import nodes
from app.agent.state import PlannerState


def after_check_missing(state: PlannerState) -> str:
    if state.get("questions"):
        return "ask_user"
    return END if state.get("error") else "find_places"


def after_find_places(state: PlannerState) -> str:
    return END if state.get("error") else "build_plan"


def after_check_plan(state: PlannerState) -> str:
    if not state["problems"]:
        return "explain_plan"
    return "relax_constraints" if nodes.can_relax(state) else "give_up"


def build_graph(checkpointer=None):
    g = StateGraph(PlannerState)
    g.add_node("understand_request", nodes.understand_request)
    g.add_node("check_missing", nodes.check_missing)
    g.add_node("ask_user", nodes.ask_user)
    g.add_node("find_places", nodes.find_places)
    g.add_node("build_plan", nodes.build_plan)
    g.add_node("check_plan", nodes.check_plan)
    g.add_node("relax_constraints", nodes.relax_constraints)
    g.add_node("explain_plan", nodes.explain_plan)
    g.add_node("give_up", nodes.give_up)

    g.add_edge(START, "understand_request")
    g.add_edge("understand_request", "check_missing")
    g.add_conditional_edges("check_missing", after_check_missing, ["ask_user", "find_places", END])
    g.add_edge("ask_user", "check_missing")
    g.add_conditional_edges("find_places", after_find_places, ["build_plan", END])
    g.add_edge("build_plan", "check_plan")
    g.add_conditional_edges("check_plan", after_check_plan, ["explain_plan", "relax_constraints", "give_up"])
    g.add_edge("relax_constraints", "build_plan")
    g.add_edge("explain_plan", END)
    g.add_edge("give_up", END)
    return g.compile(checkpointer=checkpointer)
