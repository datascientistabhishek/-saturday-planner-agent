"""The agent's state: one dictionary that flows through every node of the graph.

Each node reads what it needs and returns only the keys it changes.
`log` uses a reducer (operator.add), so each node's entries are APPENDED; that is our trace.
"""
import operator
from typing import Annotated, TypedDict


class PlannerState(TypedDict, total=False):
    request: dict           # raw user input (form fields or free text)
    prefs: dict             # understood preferences (see models.Preferences)
    assumptions: list[str]  # defaults we had to assume, shown to the user
    questions: list[dict]   # clarifying questions to ask (if info is missing)
    asked: bool             # we ask at most once
    centre: dict            # city centre {name, lat, lon}
    places: list[dict]      # candidate places from the tools
    data_source: str        # "OpenStreetMap" or "sample data"
    relax: dict             # fallback relaxations currently applied
    relaxations: list[str]  # human-readable list of what we relaxed
    plan: dict | None       # the itinerary built by the planner
    problems: list[str]     # validation problems (empty = valid)
    result: dict | None     # final answer sent to the user
    error: str | None       # graceful failure message
    log: Annotated[list[dict], operator.add]  # trace of what the agent did
