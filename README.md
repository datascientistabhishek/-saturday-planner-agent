# Saturday Planner Agent

An AI agent that plans a realistic Saturday for **any place**. It researches live on the web (places, hours, prices) and checks the weather. It drafts a timed plan, verifies it with maps and maths, fixes its own mistakes, and explains every stop.

- **Live URL:** https://saturday-planner-agent.onrender.com (free tier: the first visit after ~15 idle minutes takes 30–50 s to wake; each plan takes ~20–60 s of live research)
- **Repo:** https://github.com/datascientistabhishek/-saturday-planner-agent
- **Stack:** Python · FastAPI · LangGraph (ReAct agent) · LangChain + Groq (free tier) · Tavily web search · Open-Meteo · OpenStreetMap · PostgreSQL (Neon) · React (Vite, JavaScript) · Docker · Render

## How it works

```
React ──POST /api/plan──▶ FastAPI ──▶ LangGraph agent ──▶ streams every step back live
   understand_request   LLM → structured preferences
   check_missing        missing place/time? → ask_user ⏸ (pauses; state saved in Postgres)
   locate               OpenStreetMap
   research_agent ⇄ run_tools   ReAct loop: the LLM decides → web_search (Tavily) / get_weather (Open-Meteo)
   draft_plan           LLM writes the itinerary from its research (with sources)
   check_plan           code verifies travel time, time window, budget, veg, alcohol ─problems?→ LLM fixes (max 2×)
   finalize             plan + trade-offs + assumptions
```

Interview notes explaining every decision: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Run locally

You need Python 3.12 and Node 20+, plus free keys from Groq and Tavily.

```bash
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env            # add GROQ_API_KEY and TAVILY_API_KEY
uvicorn app.main:app --reload --port 8000

cd ../frontend && npm install && npm run dev    # http://localhost:5173
```

**Tests:** `cd backend && pytest`. The LLM and web tools are replaced by fakes, so no keys or network are needed.

**Evaluation:** a 20-case golden dataset scored with DeepEval (deterministic metrics + a free Groq LLM judge). See [docs/EVALUATION.md](docs/EVALUATION.md) and the latest [report](backend/evals/report.md).

## Deploy (Render + Neon, both free)
1. Create a free Neon Postgres and copy its connection string.
2. On Render: **New → Blueprint** → this repo (it uses `render.yaml` + `Dockerfile`).
3. Set `GROQ_API_KEY`, `TAVILY_API_KEY` and `DATABASE_URL` in the Render dashboard.

## Failure handling
| Situation | What happens |
|---|---|
| Vague input | The agent asks for place/time, pauses, then continues the same run |
| Place not found | A clear message to try a nearby town |
| LLM breaks a rule (budget, time, veg, alcohol) | The checker catches it; the agent fixes its plan (up to 2×); anything left is shown as "Not fully verified" |
| Web search fails / rate limit | Backup search (Groq browser search); the client waits and retries on 429 |
| AI fully unavailable | "AI is busy, try again in a minute" + Try again button |

## How AI tools were used
I used Claude Code to research industry agent architectures and free LLM and search providers, build the FastAPI + LangGraph + React structure, debug production issues (Neon connection drops, free-tier rate limits, wrong-country geocoding), and write tests. I reviewed every file so I can explain the design.
