# Implementation Notes (as built)

This file records where the build differs from `IMPLEMENTATION_PLAN.md` and why, along with what has been verified so far and what is still open.

## Deviations from the plan

| Plan | Built | Reason |
|---|---|---|
| Tailwind CSS | Plain CSS with design tokens (`app/globals.css`) | One fewer build dependency. The UI is small, and the tokens give light/dark themes directly. |
| ESLint in CI | `tsc --noEmit` (strict, `noUncheckedIndexedAccess`) plus tests | Next 16 removed `next lint`. Strict type-checking and the test suite give the safety that matters. Worth revisiting later. |
| Config as JSON files | Typed TS modules in `config/` | Gives compile-time checks on the tuning data (categories, lexicon, cost tiers). It's still pure data, separate from logic. |
| `@upstash/ratelimit` SDK | Upstash REST API via `fetch` (`lib/infra/kv.ts`) | No SDK dependency. Upstash is optional, with in-memory fallback, and a KV outage degrades to memory. |
| Separate Overpass calls for activities and food | One combined Overpass query, with failover across mirrors | Respects Overpass fair use and cuts latency. The trace still shows `get_activity_options` and `get_food_options` as separate tool steps over the fetched set. |
| Mock data for 5 cities | 3 cities: Bangalore (22 places), Mumbai (12), Delhi (13) | Fewer cities, more realism: real, well-known venues with typical opening hours. Any other city uses live OSM. |
| `zod-to-json-schema` | Hand-written JSON Schemas for the 2 LLM tasks (`lib/llm/tasks.ts`), plus zod validation | The schemas follow the strictest common subset of provider structured-output modes. Both are covered by tests. |

## Verified

- 88 unit and integration tests, 18 eval scenarios and 8 Playwright E2E tests (desktop and mobile) pass locally. See `evals/report.md`.
- `next build` succeeds. The client bundle contains no keys and no names of server-only env vars (`npm run check:secrets`).
- The real HTTP path works: SSE streaming, strict input validation (HTTP 400 on unknown fields), and security headers (CSP, `X-Frame-Options`, `nosniff`).
- Live OSM: Nominatim geocoding works. **Overpass public instances were unhealthy during development** (502s, and 200 responses carrying HTML errors). The app detected this and fell back to sample data, as designed. Failover across `overpass-api.de` and `overpass.private.coffee` is configured.

## Free-tier LLM verification (M2 spike, 2026-12-22)

- **Groq: verified with a real free-tier key.**
  - `interpret` on `openai/gpt-oss-20b` with strict `json_schema` (nullable types and enums) was accepted first time and returned valid output in about 0.8 s.
  - `personalise` on `openai/gpt-oss-120b` with strict `json_schema` was accepted, and its prose passed the fact-check. The whole plan took about 1.2 s.
- Finding: the model listed "good wifi" as an understood phrase even though no field represents it. The merge rule now only **adds** to the unverifiable-constraints list and never removes a user-stated phrase.
- Gemini: not yet tested, because no key is configured. If its compatibility endpoint rejects `json_schema`, set `GEMINI_STRICT_JSON_SCHEMA=false`. No code change is needed.
- Groq sign-up without a card and the console limits still need confirming by the account owner. Whatever the answer, never add a card.

## Known limitations

- Crowd levels, prices and travel times are heuristics, and the UI says so.
- The in-memory rate limit, cache and breaker are per-instance unless Upstash is configured.
- Fact-checking LLM prose rejects any number and any known place outside the plan. It cannot detect an invented place name that appears in no dataset. Prompts forbid that, and facts are always rendered from data, never from LLM text.
