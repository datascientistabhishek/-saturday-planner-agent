# Eval report

Target: in-process (stub providers, sample data) · 2026-12-22T07:22:25.283Z

| ID | Scenario | Result | Mode / latency |
|---|---|---|---|
| E1 | Assignment example — successful free API response | ✅ pass | ai/groq · 50 ms · 1 LLM calls |
| E2 | Rate limit exceeded (429) | ✅ pass | rule (AI free quota temporarily exhausted) · 12 ms · 1 LLM calls |
| E3 | Primary 429, secondary OK (failover) | ✅ pass | ai/gemini · 16 ms · 2 LLM calls |
| E4 | Provider unavailable (503) | ✅ pass | rule (AI provider unavailable) · 20 ms · 1 LLM calls |
| E4b | Provider timeout | ✅ pass | rule (AI provider unavailable) · 2537 ms · 1 LLM calls |
| E5 | Invalid structured output (malformed JSON) | ✅ pass | rule (AI response failed validation) · 16 ms · 2 LLM calls |
| E5b | Invalid output (fabricated prices/places in prose) | ✅ pass | rule (AI response failed validation) · 9 ms · 2 LLM calls |
| E6 | Missing API key | ✅ pass | rule (no AI provider configured) · 9 ms · 0 LLM calls |
| E7 | Rule-based fallback (LLM disabled) | ✅ pass | rule (AI features turned off) · 7 ms · 0 LLM calls |
| E8 | Vague free text → clarifying questions | ✅ pass | clarification · 3 ms · 1 LLM calls |
| E9 | Unknown city | ✅ pass | clarification · 0 ms · 0 LLM calls |
| E10 | Tiny budget → free plan | ✅ pass | ai/groq · 2 ms · 1 LLM calls |
| E11 | Strict veg + no crowds + no alcohol in 2 hours | ✅ pass | ai/groq · 1 ms · 1 LLM calls |
| E12 | OSM down → sample data | ✅ pass | rule (AI features turned off) · 12 ms · 0 LLM calls |
| E13 | Prompt injection attempt | ✅ pass | rule (AI response failed validation) · 7 ms · 3 LLM calls |
| E14 | EEA visitor — Gemini free tier skipped | ✅ pass | rule (AI free quota temporarily exhausted) · 9 ms · 1 LLM calls |
| E15 | Per-visitor AI allowance exhausted | ✅ pass | rule (AI features turned off) · 6 ms · 0 LLM calls |
| E16 | Free text understood (with clarification answers) | ✅ pass | ai/groq · 7 ms · 2 LLM calls |

**All scenarios passed.**
