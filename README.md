# Perfect Saturday Planner

An AI-assisted agent that plans a realistic, personalised Saturday from your city, budget, time, mood, interests and constraints. Each stop comes with a reason it fits you, the trade-offs it involves, and a live trace of every tool the agent ran.

- **Live URL:** https://saturday-planner-agent.vercel.app
- **Repo:** https://github.com/datascientistabhishek/-saturday-planner-agent
- **Stack:** Next.js 16 (App Router, TypeScript) on Vercel Hobby. Places come from OpenStreetMap (Nominatim + Overpass), with curated sample data as a fallback. An optional **free-tier** LLM (Groq, with Gemini as secondary) is reached through a provider-independent gateway.
- **Cost:** €0. No paid API anywhere. With no keys at all, the app runs fully in rule-based mode.

## How it works

```
Browser ──POST /api/plan──▶ Route handler (validation, rate limit) ──▶ Orchestrator (state machine)
   ▲  Server-Sent Events: one trace event per tool, then final | clarification | failed_gracefully
   │
   ├─ parse_preferences      rules: time/budget/city/interests/mood → signals, constraint taxonomy
   ├─ interpret_preferences  optional LLM, only for free text / unknown phrases (may add, never remove constraints)
   ├─ clarify_gate           ≤2 templated questions, one round; then visible defaults
   ├─ geocode_city           Nominatim → curated table
   ├─ fetch_places           Overpass (one query, mirror failover) → sample data
   ├─ get_activity_options / get_food_options / rank_candidates   hard filters + explainable scores
   ├─ plan_itineraries       bounded search → ≤3 feasible itineraries (times computed by code, opening hours checked)
   ├─ expand_search / compose_fallback_plan   wider area → relax soft prefs in a fixed order (never diet)
   ├─ estimate_cost          per-person tiers × group + travel (labelled estimates)
   ├─ validate_plan          independent re-check: diet, crowds, alcohol, hours, time, budget, legs, ids
   └─ personalise_plan       optional LLM picks one of the valid itineraries + writes prose; fact-checked
                             (no numbers/prices/times/links/other places) → otherwise template explanations
```

**Design rule:** the LLM only improves language understanding and personalisation. Planning, scheduling, costs and hard-constraint validation are deterministic, so they are identical whether the LLM succeeds, fails, or returns hostile output. A test checks this.

Full design docs live in [`docs/`](docs): [implementation plan](docs/IMPLEMENTATION_PLAN.md), [LLM provider evaluation](docs/LLM_PROVIDER_EVALUATION.md), [review history](docs/REVIEW_HISTORY.md), [open questions](docs/OPEN_QUESTIONS.md), and [implementation notes](docs/IMPLEMENTATION_NOTES.md).

## Run locally

Requires Node 20.9+.

```bash
npm install
npm run dev            # http://localhost:3000 — works with no env vars (rule-based + OSM/sample data)
```

Optional: copy `.env.example` to `.env.local` and add a **free** key:

- Groq: <https://console.groq.com/keys> → `GROQ_API_KEY`
- Gemini (optional secondary): <https://aistudio.google.com/apikey> → `GEMINI_API_KEY`

> ⚠️ **Never add a payment method or link billing** on any provider account. With no card attached, an exhausted free quota simply returns HTTP 429. The app handles that by switching to rule-based mode, so you can never be charged.

Useful switches:

- `DATA_SOURCE=mock` uses only the bundled sample data (Bangalore, Mumbai, Delhi).
- `LLM_ENABLED=false` forces rule-based mode.
- `LLM_PROVIDER_CHAIN=groq,gemini,openrouter` sets the provider order. All model IDs, timeouts and limits are env vars too.

## Tests & evals

```bash
npm run typecheck
npm test               # unit + integration (stub LLM server, no network, no keys)
npm run evals          # 18 scenarios incl. success, 429, 503, timeout, invalid output, missing key, rule-based, injection
npm run build && npm run check:secrets   # fails if any key or server env var name reaches the client bundle
npm run test:e2e       # Playwright, desktop + mobile, against `next start` in rule-based mode
npx tsx --tsconfig tsconfig.json evals/run-evals.ts --url https://<deployment>   # evals against a live URL
```

CI (`.github/workflows/ci.yml`) runs all of the above on every push and PR. It never calls a real LLM.

## Failure handling (what you'll see)

| Situation | Behaviour |
|---|---|
| Vague input ("something fun") | Up to 2 clarifying questions with suggestion chips, or "skip" to use visible defaults |
| Unknown city | Asks again once, then explains |
| OSM slow/down | Falls back to sample data, with a "Sample data" badge |
| Nothing fits | Searches wider, then relaxes soft preferences (never diet/alcohol/access) and states each relaxation |
| Free LLM quota exhausted / provider down / invalid output / no key | Same correct plan with template explanations, and a "Rule-based · reason" badge |

## How AI tools were used

Claude Code (Claude Opus 5.5) helped analyse the brief and wrote the plan through repeated independent design-review passes (see `docs/REVIEW_HISTORY.md`). It also implemented the code and tests, reading the providers' official documentation to choose free-tier LLMs. Every design decision was reviewed against the assignment, and the deterministic core is covered by unit, integration, invariance, E2E and scenario tests.

## Attribution & limits

Place data © OpenStreetMap contributors (ODbL), plus curated sample data. Prices, crowd levels and travel times are heuristics and are labelled as estimates. Opening hours are checked when the data exists, and stops without them are marked "Hours unverified".
