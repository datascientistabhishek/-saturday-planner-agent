# Architecture — interview notes

## 1. The problem in one line
A user names **any place**, a budget, free time, mood, interests and constraints. An AI agent researches that place **live on the web** and builds a realistic, timed plan. It explains every stop and shows every step it took.

## 2. The pattern: a ReAct agent + a verifier
- **ReAct agent (Reason + Act):** the LLM thinks about what it needs, calls a tool (web search, weather), reads the result, and decides again, looping until it has enough. This is the standard industry agent loop, and LangGraph is the common framework for it.
- **Verifier (checker tool):** LLMs choose places well but are unreliable at arithmetic and rules. On the TravelPlanner benchmark, GPT-4 alone produced valid plans only 4.4% of the time. So the LLM's draft is **checked by code** (maps + maths), and any problems are **sent back to the LLM to fix** (up to 2 rounds). One-liner: *"The agent plans; tools verify."*

## 3. Tech stack
| Layer | Choice | Why |
|---|---|---|
| API | **FastAPI** | Python, Pydantic validation, streaming responses |
| Agent | **LangGraph** | Graph with loops (ReAct), conditional edges, pause/resume (`interrupt`), checkpointer |
| LLM | **LangChain + Groq (free tier)** | `gpt-oss-20b` for understanding + research loop, `gpt-oss-120b` for drafting the plan. Free limits are per model, so the work is split |
| Web search | **Tavily** (free 1,000 searches/month), backup **Groq browser search** | Search API built for AI agents; short results keep LLM token use low |
| Weather | **Open-Meteo** | Free, no key; Saturday's real forecast |
| Maps | **OpenStreetMap Nominatim** | Free geocoding, used for travel time between stops |
| Database | **PostgreSQL (Neon)**, SQLite locally | Agent checkpoints (pause/resume) + plan history |
| Frontend | **React + Vite (JavaScript)** | Form, live trace, plan view |
| Deploy | **Docker + Render** | One container serves the API and the built frontend |

## 4. The graph (`backend/app/agent/graph.py`)
```
START → understand_request → check_missing ─(missing)→ ask_user ⏸ → check_missing
                                   │ok
                                 locate
                                   ▼
                     ┌──────→ research_agent ──(wants tools)──→ run_tools ─┐   ReAct loop
                     └──────────────────────────────────────────────────────┘
                                   │(done researching)
                                   ▼
                              draft_plan (LLM) → check_plan (code) ─(problems)→ draft_plan (fix, max 2×)
                                                       │ok
                                                    finalize → END
```
| Node | What it does |
|---|---|
| `understand_request` | LLM structured output → `Preferences` (place, time, budget, mood, constraints). Form fields the user typed are kept as facts |
| `check_missing` / `ask_user` | If place or time is missing, the agent **pauses** with `interrupt()`. The state is saved in Postgres and resumed when the user answers |
| `locate` | Finds the place on the map (India first, so "Lonavla" isn't matched to Indonesia) |
| `research_agent` | The LLM, with tools bound (`bind_tools`), decides which searches to run |
| `run_tools` | Executes the tool calls and returns the results to the LLM (`ToolMessage`) |
| `draft_plan` | LLM structured output → `DraftPlan` (stops with times, prices, why, source URL, trade-offs, weather note) |
| `check_plan` | Code: geocodes each stop and checks travel time, time window, budget (≤10% over), vegetarian, alcohol, duplicates |
| `finalize` | Builds the answer; anything still unverified is shown as a trade-off |

## 5. Tools (`backend/app/tools/`)
| Tool | Used by | Real-time source |
|---|---|---|
| `web_search` | the LLM (it decides when) | Tavily → Groq browser search backup |
| `get_weather` | the LLM | Open-Meteo forecast for the coming Saturday |
| `check_plan` | the graph (always) | Nominatim + maths |
| `geocode` | locate + checker | Nominatim |

## 6. Guardrails & failure handling
- **Hard constraints are verified, not trusted:** vegetarian, no alcohol, budget, time and travel time are checked by code. The LLM must fix any violations, and if one remains after 2 tries, the user sees it as "Not fully verified".
- **Stops that can't be pinned on the map:** the map search sometimes returns a same-named place far away, so points more than 15 km from the other stops are ignored, and that travel time is shown as "estimated" instead of producing a false alarm.
- **Free-tier limits:** Groq allows 8K tokens per minute per model. Mitigations:
  - the work is split across two models
  - `reasoning_effort=low`
  - search results are shortened
  - at most 4 searches per plan
  - the Groq client waits and retries on 429, and LangChain's `.with_retry()` handles occasional strict-JSON rejections
- **LLM completely down:** a clear "AI is busy, try again in a minute" message with a Try again button.
- **Vague input:** a clarifying question; then defaults are shown as "Assumptions".
- **Prompt injection:** user text is passed as data inside `<input>` tags. Even if the LLM were tricked, the checker still enforces the user's constraints.

## 7. Database (`backend/app/db.py`)
- `plans` table (SQLAlchemy): id, created_at, city, mode, request, plan → "Recent plans".
- LangGraph checkpoint tables (`PostgresSaver.setup()`): the agent's saved state per conversation (`thread_id`).
- **Neon free tier suspends after idle time and closes connections**, so the pool checks each connection before use (`check=ConnectionPool.check_connection`). This was a real production bug, fixed and covered by a regression test.

## 8. API (`backend/app/main.py`)
`POST /api/plan` and `POST /api/plan/{thread_id}/answer` stream Server-Sent Events: `start`, `step` (each node and each tool call), then `question`, `result` or `error`. `GET /api/plans` returns history and `GET /api/health` returns status.

## 9. Testing (`backend/tests`)
The LLM, web search, weather and maps are replaced by **fakes**, so tests are fast, free and deterministic:
- the ReAct loop (tools called, then done)
- self-correction (the checker finds a problem, the second draft fixes it)
- clarify → resume
- unknown place
- LLM down
- checker rules
- API streaming and history
- optional Postgres reconnect test

## 10. Honest limitations / next steps
- Speed: live research takes about 20–60 s per plan on free tiers (several LLM + search calls).
- Free quotas: Groq and Tavily limits cap how many plans per minute and per month.
- Web facts can be stale (hours, prices), which is why each stop links its source and the UI says to check before going.
- Next steps: parallel tool calls, a booking/maps API for exact travel times, caching research per city, and user accounts.
