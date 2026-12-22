# Architecture — interview notes

## 1. The problem in one line
Turn "Bangalore, ₹2000, 4 hours, tired, likes food/music/walks, vegetarian, no crowds" into a realistic, timed plan, explain each stop, and show what the agent did.

## 2. The architecture pattern (and why)
This is the pattern industry and research use for planning agents: **LLM + tools + deterministic solver/validator**, organised as a **LangGraph workflow**.

- Research: on the TravelPlanner benchmark, GPT-4 *alone* produced valid plans only **4.4%** of the time. Systems where the LLM extracts constraints and a solver builds the plan did far better (e.g. ~97% on templated queries).
- So the **LLM understands and explains**, and **plain Python plans and checks**. Budget, time and diet rules are never left to the LLM.
- **Workflow, not a free-roaming agent:** Anthropic's "Building effective agents" guidance is to use a predefined workflow for well-defined tasks, because it's more predictable and easier to test. Our steps are always the same, so a workflow graph fits.

## 3. Tech stack, one reason each
| Layer | Choice | Why |
|---|---|---|
| API | **FastAPI** | Python, fast, Pydantic validation, streaming responses |
| Agent | **LangGraph** | Graph of steps, conditional edges, pause/resume (`interrupt`), persistence (checkpointer) |
| LLM | **LangChain + Groq** (free tier: `gpt-oss-20b` for understanding + explanations, `gpt-oss-120b` for place suggestions; limits are per model, so the work is split) | `with_structured_output()` returns validated Pydantic objects |
| Database | **PostgreSQL (Neon)**, SQLite locally | Stores the agent's paused state + plan history; structured data, so SQL fits |
| Frontend | **React + Vite (JavaScript)** | Simple form, live trace, plan view |
| Deploy | **Docker + Render** | One container serves API and frontend; free tier |

## 4. The graph (`backend/app/agent/graph.py`)
```
START → understand_request → check_missing ─(missing)→ ask_user ⏸ → check_missing
                                   │ok
                              find_places → build_plan → check_plan ─(ok)→ explain_plan → END
                                                 ▲            │(problems)
                                                 └─ relax_constraints   (or give_up → END)
```
- **State** (`state.py`): one dict that flows through the nodes. `log` uses a reducer that *appends*, and that list is the trace you see in the UI.
- **Conditional edges**: small functions that look at the state and return the next node's name.
- **Human-in-the-loop**: `ask_user` calls `interrupt(...)`. LangGraph saves the state via the **checkpointer** (Postgres) under a `thread_id` and stops. When the user answers, the API sends `Command(resume=answers)` with the same `thread_id`, and the graph continues where it paused, even after a server restart.

## 5. The tools (the assignment asks for ≥3)
All are LangChain `@tool` functions, called by the graph's nodes:

| Tool | File | What it does |
|---|---|---|
| `geocode_city` | `tools/places.py` | City → coordinates (OpenStreetMap Nominatim, India first, or sample data) |
| `search_activities` | `tools/places.py` | Parks, museums, galleries, music venues, bookstores. Source chain: OpenStreetMap Overpass → sample data → AI-suggested places |
| `search_food` | `tools/places.py` | Restaurants and cafés |
| `build_itinerary` | `tools/planner.py` | Greedy planner: for each slot, picks the best place that is allowed, open, nearby and fits the time and budget |
| `estimate_cost` | `tools/planner.py` | Entry/food prices + travel |
| `validate_plan` | `tools/validator.py` | Independent check: time, budget, veg, alcohol, opening hours |

## 6. Where the LLM is used (and its guardrails)
1. **understand_request**: only if the rules couldn't understand everything (free text, unusual phrases). The `merge()` rule means the LLM can *add* constraints but can never remove "vegetarian" or "avoid crowds", or overwrite a form field.
2. **explain_plan**: writes "why it fits" for each stop. `fact_check()` rejects any number, price, time or link, and any mismatch with the plan's stops. Facts always come from our data.
3. If the LLM fails (no key, 429 quota, timeout, bad JSON), we use rules/templates. **The plan never depends on the LLM.**

## 7. Failure handling
- Vague input → clarifying question (max one round), then sensible defaults shown as "Assumptions".
- Unknown city → graceful message.
- OpenStreetMap down → **place-source chain**: sample data (Bangalore, Mumbai, Delhi) → **AI-suggested places** for any other city (one Groq structured-output call per city, cached). AI places are labelled "verify before going", places more than 20 km from the centre are dropped, and the planner and validator still enforce time, budget and diet. *Real incident:* every public Overpass server was down during development, and Render couldn't reach it, so only the 3 sample cities worked. This fallback fixed that.
- Nothing fits → **fallback ladder** in `nodes.RELAX_STEPS`: wider area → allow busier places → +15% budget. Diet and alcohol are never relaxed, and each relaxation is shown as a trade-off.

## 8. Database (`backend/app/db.py`)
- `plans` table (SQLAlchemy): id, created_at, city, mode, request (JSON), plan (JSON), which gives the "Recent plans" list.
- LangGraph checkpoint tables (created by `saver.setup()`): the agent's saved state per conversation.
- Why Postgres: structured data, the standard LangGraph production checkpointer, and Neon's free tier doesn't expire. Render's free disk is wiped on restart, so SQLite is for local development only.

## 9. API (`backend/app/main.py`)
- `POST /api/plan` → new `thread_id`; streams events: `start`, `step` (trace), then `question`, `result` or `error`.
- `POST /api/plan/{thread_id}/answer` → resumes the paused graph.
- `GET /api/plans`, `GET /api/health`.
- Streaming uses **Server-Sent Events** (`data: {...}\n\n`), so the UI shows each step live.

## 10. Testing (`backend/tests`, 33 tests)
Rules parsing, planner constraints, validator, the full graph (normal run, ask-and-resume, unknown city, fallback, LLM success/failure via a fake), fact-check, and the API (streaming, history, input validation). No network or API key needed.

## 11. Honest limitations / next steps
- Prices and crowd levels are estimates (OpenStreetMap has none). AI-suggested places can occasionally be wrong (e.g. a café from a nearby town), which is why they're labelled and why real data is tried first. With a budget for paid APIs, Google Places would give real prices, ratings and popular times.
- The greedy planner is simple and explainable. A next step would be an optimisation solver (e.g. OR-Tools) to find the best combination.
- No login or rate limiting yet. For production, add per-user rate limits and auth.
