# Review History

Each iteration is an independent principal-engineer review of the previous plan version. Severity: Critical / High / Med / Low.

## Iteration 1 — review of v1 (2-hour assumption)
| # | Issue | Sev | Change | Outcome |
|---|---|---|---|---|
| 1.1 | A free-form LLM tool-calling loop is non-deterministic and slow, and the ≥3 tools might not show reliably in the trace | High | Code-orchestrated pipeline | Resolved |
| 1.2 | The LLM could hallucinate places or prices | High | LLM selects candidate IDs only; costs computed in code | Resolved (further strengthened in 7.2) |
| 1.3 | Overpass could stall the live demo | High | Timeouts plus mock fallback; source badges | Resolved |
| 1.4 | Redis, DB and auth did not fit a 2-hour scope | High | Removed; stateless | Resolved (Redis reintroduced as optional in 4.4) |
| 1.5 | Currency, group size and start time are unspecified | Med | Visible, editable defaults | Resolved |
| 1.6 | Prompt injection not addressed | Med | Delimited data; ID-constrained output | Resolved |
| 1.7 | OSM has no prices | Med | Price-tier heuristic labelled as an estimate | Resolved (residual) |

## Iteration 2 — review of v2
| # | Issue | Sev | Change | Outcome |
|---|---|---|---|---|
| 2.1 | Clarification state undefined on a stateless server | High | Client resubmits `{original, answers}`; one round | Resolved |
| 2.2 | LLM latency vs. function limits | High | Fewer calls, timeouts, `maxDuration` | Resolved |
| 2.3 | "Avoid crowded" is not verifiable | Med | Category heuristic, disclosed | Resolved (heuristic) |
| 2.4 | Fallback could relax the dietary constraint | Med | Fixed relaxation order; never diet | Resolved |
| 2.5 | Tests flaky because of the LLM | Med | Fake LLM in tests | Resolved (stub server in 7.9) |
| 2.6 | Nominatim policy and privacy in the User-Agent | Med | Cache, ≤1 req/s, no personal data | Resolved |
| 2.7 | SSE buffering on the host unverified | Med | Verify on the first deploy; non-streamed fallback | Resolved (contingency) |

## Iteration 3 — final review of v3
No Critical or High issues open. Verdict: ready, for the 2-hour scope.

## Iteration 4 — re-evaluation after the 2-hour limit was waived
| # | Issue | Sev | Change | Outcome |
|---|---|---|---|---|
| 4.1 | The scope was cut for the time box (cut line, OSM optional, minimal tests) | Critical | All bonuses in scope; milestone roadmap | Resolved |
| 4.2 | The LLM chose time slots, so the arithmetic could be wrong | High | `scheduleItinerary` computes times | Resolved |
| 4.3 | Structured input skipped NLU of mood and constraints | High | Interpretation step (made conditional in 7.4) | Resolved |
| 4.4 | In-memory rate limit is weak on serverless | High | Upstash limiter and cache (optional) | Resolved |
| 4.5 | Opening hours ignored | High | `opening_hours` checks; "hours unverified" | Resolved |
| 4.6 | Unknown constraints silently dropped | Med | Taxonomy plus an "unverifiable" list | Resolved |
| 4.7 | Repair could not fetch more options | Med | Bounded expand pass | Resolved |
| 4.8 | Tests depended on the network or LLM | Med | Recorded fixtures; fake LLM | Resolved |
| 4.9 | No CI, health check, headers or OSM attribution | Med | Added | Resolved |
| 4.10 | Over-engineering risk (DB, auth, multi-agent, routing API) | Med | Explicitly rejected, with reasons | Resolved |
| 4.11 | Accessibility and stream-drop UX unspecified | Low | WCAG basics; retry | Resolved |

## Iteration 5 — final review of v5
Requirements trace passed; no Critical or High issues open.

## Iteration 6 — consistency re-check of v5
| # | Issue | Sev | Change | Outcome |
|---|---|---|---|---|
| 6.1 | LLM-call budget conflicted with retries | Med | Budget counts every attempt | Resolved |
| 6.2 | "Low parse confidence" undefined | Med | Per-field confidence (high/med/low) | Resolved |
| 6.3 | Origin check mistaken for access control | Low | Documented as a deterrent only | Resolved |

## Iteration 7 — re-evaluation under "no paid LLM"

| # | Issue | Sev | Change | Outcome |
|---|---|---|---|---|
| 7.1 | v5 depended on the paid Anthropic API | Critical | Removed. Verified free tiers; Groq primary, Gemini secondary, OpenRouter optional; paid-only providers rejected | Resolved |
| 7.2 | In v5 the LLM selected and ordered stops, so planning was partly LLM-driven, conflicting with C5 | Critical | Deterministic `planItineraries` builds ≤3 valid itineraries; the LLM only chooses among them and writes prose | Resolved |
| 7.3 | No path to a complete plan without an LLM | Critical | Deterministic twin for every LLM step (rule parser, template explanations); M1 ships a fully rule-based app | Resolved |
| 7.4 | Free quotas (~100 RPD per model on Groq; 50 RPD on OpenRouter) could be drained by the public URL or by preview deploys | High | LLM parse only when needed; result cache; per-IP LLM allowance that degrades rather than blocks; breaker on 429; previews default to `LLM_ENABLED=false`; ≤3 calls per request | Resolved |
| 7.5 | Gemini free-tier terms forbid serving EEA/UK/CH users | High | Secondary only, geo-gated via the country header; Groq primary | Resolved |
| 7.6 | Provider-specific code could leak into the orchestrator | High | `LLMGateway`/`LLMProvider` interface; a single OpenAI-compatible adapter; config-driven chain | Resolved |
| 7.7 | LLM prose could contain fabricated prices, times or places (hallucination) | High | `factCheckProse` rejects unlisted facts; facts are rendered from data only | Resolved |
| 7.8 | Strict JSON-schema dialects differ (Groq requires all fields; Gemini ignores some keywords) | Med | Strictest common subset; zod post-validation; M2 spike verifies against real endpoints | Resolved (verify in M2) |
| 7.9 | Tests could consume real quota or be flaky | Med | Stub HTTP server in CI; live smoke manual only | Resolved |
| 7.10 | Accidental billing (adding a card or linking Gemini billing) | Med | Documented "never add billing"; quotas fail closed to 429, which is handled | Resolved (procedural) |
| 7.11 | The v5 LLM repair loop is redundant now that plans are pre-validated | Low | Removed. Simpler, and fewer calls | Resolved |

## Iteration 8 — final review and paid-dependency audit

| Component | Paid? | Evidence / mitigation |
|---|---|---|
| Groq | Free plan; no card added | Official rate-limits and models docs; "no card at signup" verified in M2 |
| Gemini | Free tier without billing | Official rate-limits and pricing docs; billing never linked |
| OpenRouter | `:free` models without a purchase (50 RPD) | Official FAQ and limits; off by default |
| Vercel | Hobby is free | Official plan docs; non-commercial restriction to verify in the ToS |
| Upstash | Free plan, $0, no card | Official pricing; optional |
| OSM Nominatim / Overpass | Free, under usage policies | Policy compliance in §10 |
| GitHub + Actions, npm libs, Playwright | Free / OSS | — |
| Anthropic / any paid inference | **Removed** | — |

**Result: no paid-service dependency remains.** The application also works with zero accounts beyond Vercel and GitHub, in rule-based mode.

- **Requirements trace:**
  - F1 → §12
  - F2/F3 → §4.1
  - F4 → §4–5 (≥10 tools; trace assertion)
  - F5 → §4.6–4.8
  - F6 → §4.9
  - F7 → §9
  - F8 → TraceTimeline
  - F9 → M5
  - B1–B6 are covered.
  - C1 → audit above
  - C2 → §5 gateway
  - C3 → §4 twins plus §9
  - C4 → §10, §12
  - C5 → §4
  - C6 → E1–E7
- **Complexity check:**
  - The provider chain is a loop over config. One adapter covers three providers. The breaker is a timestamp per provider.
  - Each piece maps to a verified constraint: small quotas, provider instability, regional terms.
  - Rejected as unjustified: an LLM tool-calling loop, multiple agents, a vector DB, a self-hosted model (no free GPU hosting and too slow on CPU), and a native SDK per provider.
- **Residual risks (accepted, documented):**
  - (High likelihood, low impact) Free quotas run out during heavy grading. The app degrades to rule-based, correct and labelled.
  - (Med) Free tiers or model IDs change or disappear. This is handled through env-swappable config, the mode badge and the deterministic core.
  - (Med) The Groq free-plan limits page is ambiguously labelled, and "no card needed" is not stated in official docs. To be verified in the M2 spike. If a card turns out to be required, Gemini becomes the primary.
  - (Med) Prose quality in rule-based mode is lower.
  - (Low) Heuristic prices, crowd levels and travel times; OSM coverage; in-memory fallbacks if Upstash is absent.
- No open Critical or High issues. No blocking ambiguity.
- **Verdict:** implementation-ready, pending the M2 verification spike. Not perfect: provider limits are point-in-time facts.

