"""The agent's state: one dictionary that flows through every node of the graph.

Each node reads what it needs and returns only the keys it changes.
- `messages` uses add_messages: the research agent's conversation (LLM turns + tool results).
- `log` uses operator.add: each node APPENDS trace entries, shown live in the UI.
"""
import operator
from typing import Annotated, TypedDict

from langgraph.graph.message import add_messages


class PlannerState(TypedDict, total=False):
    request: dict           # raw user input (form fields or free text)
    prefs: dict             # understood preferences (models.Preferences)
    assumptions: list[str]  # defaults we had to assume, shown to the user
    questions: list[dict]   # clarifying questions (if info is missing)
    asked: bool             # we ask at most once
    centre: dict            # where the place is on the map {lat, lon}
    messages: Annotated[list, add_messages]  # research agent conversation (ReAct loop)
    tool_calls_made: int    # how many tool calls the research agent made
    draft: dict | None      # the LLM's itinerary draft (models.DraftPlan)
    check: dict | None      # result of the check_plan tool
    rounds: int             # how many draft -> check rounds so far
    result: dict | None     # final answer sent to the user
    error: str | None       # graceful failure message
    log: Annotated[list[dict], operator.add]  # trace of what the agent did
