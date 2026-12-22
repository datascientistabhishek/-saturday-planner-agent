# 🗓️ Saturday Planner Agent

**An AI agent that plans a realistic Saturday for any place in real time.**
Tell it where you are, your budget, free time, mood, interests and constraints. It searches the web, checks Saturday's weather, drafts a timed plan, verifies the plan with maps and maths, fixes its own mistakes, and explains every stop. You can watch each step live.

| | |
|---|---|
| **Live app** | https://saturday-planner-agent.onrender.com |
| **Repository** | https://github.com/datascientistabhishek/-saturday-planner-agent |
| **Stack** | Python · FastAPI · LangGraph · LangChain · Groq (free tier) · Tavily · Open-Meteo · OpenStreetMap · PostgreSQL (Neon) · React (Vite) · Docker · Render |
| **Cost** | ₹0: every service runs on a free tier |

> The live app runs on Render's free tier. After about 15 idle minutes the first visit takes 30–50 s to wake up, and each plan then takes about 20–60 s of live research.

![Saturday Planner screenshot](docs/screenshot.png)

---

## Contents
1. [How the assignment is met](#1-how-the-assignment-is-met)
2. [Deliverables](#2-deliverables)
3. [Architecture](#3-architecture)
4. [Agent design](#4-agent-design)
5. [Tech stack and why](#5-tech-stack-and-why)
6. [Running on free tiers](#6-running-on-free-tiers)
7. [Data and persistence](#7-data-and-persistence)
8. [API reference](#8-api-reference)
9. [Project structure](#9-project-structure)
10. [Failure handling](#10-failure-handling)
11. [Evaluation (DeepEval)](#11-evaluation-deepeval)
12. [Testing](#12-testing)
13. [Run locally](#13-run-locally)
14. [Deploy](#14-deploy)
15. [Security](#15-security)
16. [Limitations and next steps](#16-limitations-and-next-steps)
17. [How AI tools were used](#17-how-ai-tools-were-used)

---

## 1. How the assignment is met

| Requirement (from `assignment.txt`) | How it is done | Where |
|---|---|---|
| Hosted UI with a public URL | React app served by FastAPI, deployed on Render | `frontend/`, `Dockerfile`, `render.yaml` |
| Accept city, budget, time, mood, interests, constraints | Form with exactly those fields, **or** free text | `frontend/src/components/PlanForm.jsx`, `backend/app/models.py` |
| Understand preferences | LLM structured output → `Preferences`; form fields the user typed are always kept | `nodes.understand_request` |
| At least 3 tools/functions, not one giant prompt | `web_search`, `get_weather`, `geocode`, `check_plan`, orchestrated by a LangGraph graph | `backend/app/tools/`, `backend/app/agent/graph.py` |
| Realistic, specific plan | Real places found on the web; code checks travel time, the time window and the budget, then sets the final timetable | `tools/checker.py`, `nodes.fix_schedule` |
| Explain why each part fits | Every stop has a `why` written for this user's mood, interests and constraints | `models.Stop`, `llm.draft` |
| Handle at least one failure gracefully | Many handled, see [§10](#10-failure-handling) | `nodes.py`, `main.py` |
| Show a trace of what the agent did | Every node and tool call is streamed live to the "What the agent did" panel | `main.run_agent` (SSE), `Trace.jsx` |
| **Bonus:** real data | Tavily web search, Open-Meteo weather, OpenStreetMap geocoding; each stop links its source | `tools/` |
| **Bonus:** streaming trace | Server-Sent Events | `main.py`, `frontend/src/api.js` |
| **Bonus:** fallback plan | Checker → the agent fixes its plan (up to 2×) → code re-times or trims → anything left is stated | `graph.py`, `nodes.py` |
| **Bonus:** 1–2 clarifying questions | Missing place/time → the graph **pauses** (`interrupt`) and resumes with the answer | `nodes.ask_user` |
| **Bonus:** explains trade-offs | `tradeoffs` from the LLM plus everything the code changed or couldn't verify | `nodes.finalize` |
| **Bonus:** avoids unrealistic suggestions | Weather-aware research; checks on travel time, budget, diet and alcohol; no duplicate places | `tools/checker.py` |

## 2. Deliverables
| Deliverable | Status |
|---|---|
| Live URL | ✅ https://saturday-planner-agent.onrender.com |
| GitHub repo | ✅ this repository |
| README with run instructions | ✅ this file ([§13](#13-run-locally)) |
| 2–3 lines on how AI tools were used | ✅ [§17](#17-how-ai-tools-were-used) |
| Loom demo (optional) | ⏳ to be recorded by the author |
| Extra: automated tests + CI | ✅ `backend/tests`, `.github/workflows/ci.yml` |
| Extra: evaluation with a golden dataset | ✅ `backend/evals`, [`docs/EVALUATION.md`](docs/EVALUATION.md) |

---

## 3. Architecture

### 3.1 System overview
```mermaid
flowchart LR
    U[User's browser<br/>React + Vite] -- "POST /api/plan<br/>(JSON)" --> API[FastAPI<br/>backend/app/main.py]
    API -- "Server-Sent Events:<br/>step · question · result · error" --> U
    API --> G[LangGraph agent<br/>backend/app/agent]
    G --> LLM[Groq LLMs, free tier<br/>gpt-oss-20b · gpt-oss-120b · qwen3.8-27b]
    G --> T1[web_search<br/>Tavily]
    G --> T2[get_weather<br/>Open-Meteo]
    G --> T3[geocode<br/>OpenStreetMap Nominatim]
    G <--> DB[(PostgreSQL · Neon<br/>checkpoints + plan history)]
```
A single Docker container on Render runs FastAPI, and FastAPI also serves the built React page, so there is one URL and one deploy.

### 3.2 The agent graph
```mermaid
flowchart TD
    S([START]) --> UR[understand_request<br/>LLM → Preferences]
    UR --> CM{check_missing}
    CM -- "place or time missing" --> AU[ask_user ⏸<br/>interrupt, state saved in DB]
    AU --> CM
    CM -- ok --> L[locate<br/>geocode the place]
    L --> RA[research_agent<br/>LLM decides what to look up]
    RA -- "tool calls" --> RT[run_tools<br/>web_search · get_weather]
    RT --> RA
    RA -- "done researching" --> D[draft_plan<br/>LLM writes the itinerary]
    D --> C{check_plan<br/>code: maps + maths}
    C -- "problems (max 2 fixes)" --> D
    C -- ok --> F[finalize<br/>code sets times, trims, lists trade-offs]
    F --> E([END])
```

### 3.3 One request, end to end
```mermaid
sequenceDiagram
    participant B as Browser
    participant A as FastAPI
    participant G as LangGraph
    participant W as Web / LLM tools
    B->>A: POST /api/plan {city, budget, ...}
    A->>G: graph.stream(input, thread_id)
    loop each node / tool call
        G->>W: LLM · web_search · get_weather · geocode
        G-->>A: node update (trace entry)
        A-->>B: data: {"type":"step", ...}
    end
    alt information missing
        A-->>B: data: {"type":"question", thread_id, questions}
        B->>A: POST /api/plan/{thread_id}/answer
        A->>G: Command(resume=answers), continues from the checkpoint
    end
    A-->>B: data: {"type":"result", plan}
```

---

## 4. Agent design

**Pattern: a ReAct agent plus a verifier.**
- **ReAct (Reason + Act):** the LLM decides which tool it needs, reads the result, and decides again, looping until it has enough. This is the standard way to build tool-using agents, and LangGraph is a common framework for it.
- **Verifier:** LLMs are good at choosing places but unreliable with arithmetic and rules. On the TravelPlanner benchmark, GPT-4 alone produced valid plans only 4.4% of the time. So **the LLM chooses, and code checks and does the arithmetic.** The checker sends problems back to the LLM to fix, and finally code sets the exact timetable.

### Nodes (`backend/app/agent/nodes.py`)
| Node | Type | What it does |
|---|---|---|
| `understand_request` | LLM | Turns the form or free text into `Preferences` (structured output). Corrects typos like "Banglore". Form fields and typed constraints are kept as facts |
| `check_missing` | code | Asks a question if the place or time is missing; otherwise fills safe defaults and records them as **Assumptions** |
| `ask_user` | human-in-the-loop | `interrupt()` pauses the graph; the checkpointer saves it; the user's answer resumes it |
| `locate` | tool | Geocodes the place (India first, so "Lonavla" is not matched abroad) |
| `research_agent` ⇄ `run_tools` | LLM + tools | The ReAct loop: the LLM (with tools bound) chooses the searches and weather check; results come back as `ToolMessage`s. Capped at `MAX_SEARCHES` |
| `draft_plan` | LLM | Writes a `DraftPlan` from its research: stops with times, price, why, source URL, trade-offs and a weather note |
| `check_plan` | code | Geocodes each stop and checks travel time, the time window, the budget (≤ +10%), vegetarian, no alcohol and duplicates. Problems go back to `draft_plan` |
| `finalize` | code | `fix_schedule` sets the final times (real travel time between stops) and drops stops from the end if the day overruns. Builds the answer with trade-offs and assumptions |

### Tools (`backend/app/tools/`)
| Tool | Called by | Real-time source |
|---|---|---|
| `web_search` | the LLM, when it decides to | Tavily (Groq browser search as backup) |
| `get_weather` | the LLM | Open-Meteo forecast for the coming Saturday |
| `geocode` / `travel` | `locate`, the checker | OpenStreetMap Nominatim + distance-based travel time and cost (walk, auto/cab, or bus/metro on small budgets) |
| `check_plan` | the graph, always | maps + maths |

### State (`backend/app/agent/state.py`)
One `TypedDict` flows through the graph:
- `messages` uses LangGraph's `add_messages`; it holds the ReAct conversation.
- `log` uses `operator.add`; nodes append to it, and that list *is* the trace.
- The other fields hold intermediate results: `prefs`, `centre`, `draft`, `check`, `rounds`, `result`, `error`.

### Guardrails
- **Hard constraints are verified, not trusted:** budget, time, travel, vegetarian, alcohol and duplicates are checked in code.
- **Self-correction:** problems go back to the LLM (up to 2 rounds). Then `fix_schedule` makes the timetable feasible. Anything still unverified is shown as "Not fully verified: …".
- **Grounding:** the agent researches before it drafts, and each stop links the web source it came from.
- **Prompt injection:** user text is passed as data (`<input>…</input>`), and the checker enforces the user's constraints whatever the LLM was told.
- **Wrong map matches:** a stop that geocodes more than 15 km from the other stops is ignored, and its travel time is marked "estimated" instead of triggering a false alarm.

---

## 5. Tech stack and why
| Layer | Choice | Why |
|---|---|---|
| Backend API | **FastAPI** | Python, automatic validation with Pydantic, easy streaming responses |
| Agent framework | **LangGraph** | Graphs with loops (ReAct), conditional edges, `interrupt` for human-in-the-loop, checkpointers for persistence |
| LLM access | **LangChain + `langchain-groq`** | `with_structured_output` (validated JSON), `bind_tools`, `.with_fallbacks()`, `.with_retry()` |
| LLM provider | **Groq free tier** | Fast, free, OpenAI-compatible; strict JSON-schema outputs |
| Web search | **Tavily** | Search API built for AI agents; short, clean results (free 1,000 searches/month) |
| Weather | **Open-Meteo** | Free, no API key |
| Maps | **OpenStreetMap Nominatim** | Free geocoding |
| Database | **PostgreSQL on Neon** (SQLite locally) | LangGraph's standard production checkpointer; structured plan history; Neon's free tier doesn't expire |
| ORM | **SQLAlchemy** | One code path for Postgres and SQLite |
| Frontend | **React + Vite, plain JavaScript** | Simple form, live trace and plan view; no UI library |
| Packaging / hosting | **Docker + Render** | One container serves the API and the UI; free tier; auto-deploy on push |
| Tests / CI | **pytest + GitHub Actions** | Fast tests with a fake LLM and fake tools; runs on every push |
| Evaluation | **DeepEval** | Golden dataset + deterministic and LLM-judge metrics |

## 6. Running on free tiers
Groq's free tier allows about **100 requests a day and 8,000 tokens a minute per model**. The DeepEval run hit both limits, so the design handles them:
- **Work split across models:** understanding and research use `gpt-oss-20b`, drafting uses `gpt-oss-120b`.
- **Model fallback chain:** each LLM step is built on three models with LangChain `.with_fallbacks()` (`gpt-oss-20b` → `qwen3.8-27b` → `gpt-oss-120b`). When one model's daily quota is used up, the next one answers. That gives about 3× the daily capacity.
- **`reasoning_effort` set to low or none**, so reasoning models don't spend tokens "thinking".
- **Retries:** the Groq client waits and retries on short 429s. `.with_retry()` handles Groq's occasional strict-JSON rejections.
- **Caps:** at most `MAX_SEARCHES` (4) searches per plan; search results are shortened before they go back to the LLM.
- **Never add a payment method** to Groq, Tavily, Neon or Render. Without one, an exhausted quota simply returns an error, which the app handles; it can't turn into a bill.

## 7. Data and persistence
`backend/app/db.py`, with the database chosen by `DATABASE_URL`:
- **LangGraph checkpointer** (`PostgresSaver` / `SqliteSaver`): saves the agent's state per `thread_id`, so a clarifying question can pause the run and the answer can resume it, even after a server restart.
- **`plans` table** (SQLAlchemy): `id, created_at, city, mode, request (JSON), plan (JSON)`. This powers "Recent plans".
- **Why Postgres:** the data is small and structured, and Postgres is LangGraph's standard production checkpointer. Neon is free and doesn't expire. Render's free disk is wiped on restart, so SQLite is for local development only.
- **Production fix:** Neon's free tier suspends after about 5 idle minutes and closes every connection. The connection pool now checks each connection before use (`check=ConnectionPool.check_connection`, `max_idle=60`). There is a regression test for this (`tests/test_postgres.py`).

## 8. API reference
| Method & path | Body | Response |
|---|---|---|
| `POST /api/plan` | `{"city", "budget", "available_time", "mood", "interests": [], "constraints": [], "text"}` (use the fields **or** `text`) | `text/event-stream` |
| `POST /api/plan/{thread_id}/answer` | `{"city", "available_time"}` | `text/event-stream` (resumes the paused run) |
| `GET /api/plans` | – | last 10 saved plans |
| `GET /api/health` | – | `{"status":"ok","llm":"groq","database":"postgres","web_search":"tavily"}` |

Stream events, one per `data:` line:
```json
{"type": "start", "thread_id": "…"}
{"type": "step", "step": "web_search", "detail": "- Best cafes in Leh … https://…", "source": "Tavily web search"}
{"type": "question", "thread_id": "…", "questions": [{"field": "city", "question": "Where are you spending Saturday?", "options": ["Bangalore", "…"]}]}
{"type": "result", "plan_id": "…", "plan": {"city": "…", "summary": "…", "weather": "…", "stops": [{"name": "…", "start": "11:00", "end": "12:00", "price": 300, "travel": {"km": 2.1, "minutes": 17, "mode": "auto/cab", "cost": 68}, "why": "…", "source_url": "https://…", "map": "https://www.openstreetmap.org/…"}], "cost": {"places": 0, "travel": 0, "total": 0}, "tradeoffs": ["…"], "assumptions": ["…"]}}
{"type": "error", "message": "I couldn't find 'Xyzzyville' on the map. Try a nearby city or town."}
```

## 9. Project structure
```
saturday-planner-agent/
├── assignment.txt                 the brief (source of truth)
├── Dockerfile                     builds React, then the Python image that serves both
├── render.yaml                    Render Blueprint (free web service + secret env vars)
├── .github/workflows/ci.yml       CI: pytest + frontend build on every push
├── docs/
│   ├── EVALUATION.md              evaluation details (golden dataset, metrics, results)
│   └── screenshot.png
├── backend/
│   ├── requirements.txt           app dependencies (pinned)
│   ├── requirements-dev.txt       + pytest
│   ├── requirements-eval.txt      + deepeval (evaluation only)
│   ├── .env.example               environment variables (no secrets)
│   ├── app/
│   │   ├── main.py                FastAPI: endpoints, SSE streaming, serves the React build
│   │   ├── config.py              settings from env vars
│   │   ├── models.py              Pydantic models: request, Preferences, Stop, DraftPlan
│   │   ├── llm.py                 Groq models, fallback chain, prompts (understand / research / draft)
│   │   ├── db.py                  plans table + LangGraph checkpointer (Postgres or SQLite)
│   │   ├── agent/
│   │   │   ├── state.py           the graph state
│   │   │   ├── graph.py           nodes + edges (the diagram above)
│   │   │   └── nodes.py           node functions, incl. fix_schedule
│   │   └── tools/
│   │       ├── search.py          web_search (Tavily, Groq backup)
│   │       ├── weather.py         get_weather (Open-Meteo)
│   │       ├── maps.py            geocode + travel time/cost
│   │       └── checker.py         check_plan (maps + maths)
│   ├── tests/                     pytest with a fake LLM and fake tools
│   └── evals/                     DeepEval: goldens.json, run_agent.py, run_eval.py, metrics.py, judge.py, report.md
└── frontend/
    ├── vite.config.js             dev proxy /api → :8000
    └── src/
        ├── App.jsx                page state; handles streamed events
        ├── api.js                 POST + read the event stream
        └── components/            PlanForm · Trace · Questions · PlanView · History
```

## 10. Failure handling
| Situation | What the user sees |
|---|---|
| Vague input ("something fun") | The agent asks where and how long, pauses, then continues the same run |
| Place not found | "I couldn't find '…' on the map. Try a nearby city or town." |
| Region instead of a city (e.g. Ladakh) | The research focuses on the main town (Leh) |
| Typo in the city ("Banglore") | Corrected by the LLM before geocoding |
| LLM breaks a rule (budget, time, veg, alcohol, duplicates) | The checker catches it; the agent fixes it (up to 2×); code re-times or trims; anything left is listed as "Not fully verified" |
| A stop can't be found on the map | Travel to it is marked "estimated" instead of failing |
| Very small budget | Long legs priced as bus/metro; over-budget plans are flagged |
| Web search fails | Groq browser search is used as a backup |
| One LLM's free quota is used up | The next model in the fallback chain answers |
| All LLMs unavailable | "The AI is busy right now… try again in a minute" + a **Try again** button |
| Neon database asleep | Dead connections are replaced automatically |
| Bad input (e.g. negative budget) | HTTP 422 from Pydantic validation |

## 11. Evaluation (DeepEval)
Unit tests prove the wiring. **The evaluation measures the real agent's quality** on a **golden dataset of 20 edge cases**: the assignment example, free text, Hinglish, vague input, a region, a small town, a misspelt city, a nonsense place, a ₹100 budget, 1 hour, 10 hours, vegan + no alcohol + quiet, nightlife + no alcohol, bad weather, prompt injection, no budget, unusual interests, wheelchair access, kids, and London.
- **Deterministic metrics** (custom DeepEval `BaseMetric`s): Outcome, Constraints, Tool use, Source coverage.
- **LLM-as-judge metrics** (DeepEval `GEval` ×3 + `FaithfulnessMetric`): Personalisation, Realism & specificity, Honest trade-offs, Faithfulness to the research. The judge is a free Groq Qwen model, a *different model family* from the agent.
- Run it with `python -m evals.run_agent`, then `python -m evals.run_eval`. Full details and the latest results are in [`docs/EVALUATION.md`](docs/EVALUATION.md) and [`backend/evals/report.md`](backend/evals/report.md).

**What the evaluation found, and what was fixed:**
| Found | Fix |
|---|---|
| Only about 14 plans/day possible (free quota of 100 requests/day per model) | Model fallback chain (`.with_fallbacks()`) |
| "Banglore" planned 182 km away | The LLM corrects typos in place names |
| Plans overran the time; timings ignored travel | `fix_schedule`: code sets the final times and trims |
| ₹100 budget broken by auto-rickshaw fares | Budget-aware transport (bus/metro for small budgets) |
| Stops without sources | The prompt requires a source URL for every researched place |
| The fallback model dropped typed form fields | Typed fields and constraints are always kept |

## 12. Testing
```bash
cd backend && pytest        # 14 tests (+1 optional Postgres test); no API keys, no network
```
The LLM, web search, weather and maps are replaced by **fakes** (`tests/conftest.py`), so tests are fast, free and deterministic. They cover:
- the ReAct loop
- self-correction after the checker finds a problem
- clarify → resume
- unknown place
- LLM unavailable
- the checker rules
- `fix_schedule`
- keeping typed form fields
- API streaming and history
- input validation
- an optional Postgres reconnect test (`TEST_POSTGRES_URL=…`)

## 13. Run locally
Requirements: Python 3.12, Node 20+, and free keys from [Groq](https://console.groq.com/keys) and [Tavily](https://tavily.com).
```bash
# Backend
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env        # add GROQ_API_KEY and TAVILY_API_KEY
uvicorn app.main:app --reload --port 8000

# Frontend (second terminal)
cd frontend
npm install
npm run dev                 # http://localhost:5173 (calls /api on port 8000)
```
Without `DATABASE_URL`, a local SQLite file is used.

### Environment variables
| Variable | Required | Purpose |
|---|---|---|
| `GROQ_API_KEY` | yes | LLM calls (free tier) |
| `TAVILY_API_KEY` | recommended | Web search; without it, Groq browser search is used (much lower free quota) |
| `DATABASE_URL` | production | Neon Postgres connection string; empty = SQLite |
| `GROQ_MODEL` / `GROQ_FAST_MODEL` / `GROQ_BACKUP_MODEL` | no | Override the models (defaults: `gpt-oss-120b` / `gpt-oss-20b` / `qwen3.8-27b`) |
| `MAX_SEARCHES` | no | Tool-call cap per plan (default 4) |

## 14. Deploy
1. Create a free Postgres database on [Neon](https://neon.tech) and copy its connection string.
2. On [Render](https://render.com): **New → Blueprint** → select this repo. It reads `render.yaml` and builds the `Dockerfile`.
3. In the service's **Environment** tab, set `GROQ_API_KEY`, `TAVILY_API_KEY` and `DATABASE_URL`, then use **Save, rebuild and deploy**.
4. Every push to `main` redeploys automatically. Check `GET /api/health`.

## 15. Security
- All keys live only in environment variables (Render dashboard / local `.env`, which is gitignored). They never reach the browser.
- Inputs are validated by Pydantic (types, lengths, ranges).
- Prompt-injection resistant: user text is passed as data, and the checker enforces constraints whatever the LLM was told.
- External links open with `rel="noreferrer"`; React escapes all rendered text.

## 16. Limitations and next steps
- **Speed:** live research takes about 20–60 s per plan on free tiers.
- **Free quotas** limit plans per day. The fallback chain helps, but heavy use still hits limits (the app says so and offers Try again).
- **Freshness:** web facts (hours, prices) can be out of date. Each stop links its source and the UI says to check before going.
- **Travel times** are distance-based estimates, not live traffic.
- **Next steps:** cache research per city, run searches in parallel, use a routing API for exact travel times, add user accounts and saved preferences, record the Loom demo.

## 17. How AI tools were used
I used **Claude Code** to research industry agent architectures and free LLM and search providers, scaffold the FastAPI + LangGraph + React structure, write the tests and the DeepEval evaluation, and debug production issues: Neon connection drops, free-tier rate limits, wrong-country geocoding and schedule arithmetic. I reviewed and tested every file so I can explain each design decision.
