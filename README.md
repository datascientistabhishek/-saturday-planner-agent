# Saturday Planner Agent

An AI agent that plans a realistic Saturday from your city, budget, free time, mood, interests and constraints. It explains why each stop fits you and shows every step it takes.

- **Live URL:** https://saturday-planner-agent.onrender.com (free tier: the first visit after ~15 idle minutes takes 30–50 s to wake up)
- **Repo:** https://github.com/datascientistabhishek/-saturday-planner-agent
- **Stack:** Python · FastAPI · LangGraph · LangChain (Groq, free tier) · PostgreSQL (Neon) / SQLite · React (Vite, JavaScript) · Docker · Render

## How it works (in one picture)

```
React page ──POST /api/plan──▶ FastAPI ──▶ LangGraph agent ──▶ streamed back step by step
                                              │
   understand_request  (rules + LLM structured output)
   check_missing  ──missing city/time?──▶ ask_user ⏸  (pauses; state saved in Postgres)
   find_places    (tools: geocode_city, search_activities, search_food → OpenStreetMap / sample data)
   build_plan     (tools: build_itinerary, estimate_cost → plain Python, no LLM)
   check_plan     (tool: validate_plan) ──problems?──▶ relax_constraints ──▶ build_plan again
   explain_plan   (LLM writes "why it fits", fact-checked; templates if the LLM fails)
```

More detail, written as interview notes: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Run locally

You need Python 3.12 and Node 20+.

```bash
# 1. Backend
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env          # optional: add your free GROQ_API_KEY
uvicorn app.main:app --reload --port 8000

# 2. Frontend (new terminal)
cd frontend
npm install
npm run dev                   # open http://localhost:5173 (API calls go to port 8000)
```

With no API key and no `DATABASE_URL`, it still works: rule-based explanations and a local SQLite file.

**Tests:** `cd backend && pytest` runs 33 tests with no network and no API key.

## Deploy (Render + Neon, both free)

1. Create a free Postgres database at [neon.tech](https://neon.tech) and copy its connection string.
2. On [render.com](https://render.com): **New → Blueprint**, pick this repo. It reads `render.yaml` and builds the `Dockerfile`.
3. Set `GROQ_API_KEY` and `DATABASE_URL` in the Render dashboard.

Note: on Render's free tier, the service sleeps after about 15 minutes idle, so the first visit after that takes 30–50 s.

## Failure handling

| Situation | What happens |
|---|---|
| Vague input ("something fun") | The agent asks for city/time, waits, then continues the same run |
| Unknown city | Clear message suggesting Bangalore, Mumbai or Delhi |
| OpenStreetMap slow/down | Falls back to sample data (3 cities), or AI-suggested places for any other city, labelled "verify before going" |
| Nothing fits | Relaxes soft preferences step by step (never diet or alcohol), then explains the trade-off |
| No LLM key / quota used / bad LLM output | Template explanations; the plan itself is unchanged |

## How AI tools were used

I used Claude Code to research industry agent architectures and free LLM providers, scaffold the FastAPI + LangGraph + React structure, and write tests. I reviewed each file so I can explain the design: LangGraph workflow, deterministic planner, LLM only for understanding and explanations.
