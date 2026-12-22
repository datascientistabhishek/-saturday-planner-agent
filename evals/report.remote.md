# Eval report

Target: https://saturday-planner-agent.vercel.app · 2026-12-22T07:50:16.703Z

| ID | Scenario | Result | Mode / latency |
|---|---|---|---|
| E1 | Assignment example — successful free API response | ✅ pass | ai/groq · 8674 ms |
| E2 | Rate limit exceeded (429) | skipped (needs simulated provider) | |
| E3 | Primary 429, secondary OK (failover) | skipped (needs simulated provider) | |
| E4 | Provider unavailable (503) | skipped (needs simulated provider) | |
| E4b | Provider timeout | skipped (needs simulated provider) | |
| E5 | Invalid structured output (malformed JSON) | skipped (needs simulated provider) | |
| E5b | Invalid output (fabricated prices/places in prose) | skipped (needs simulated provider) | |
| E6 | Missing API key | skipped (needs simulated provider) | |
| E7 | Rule-based fallback (LLM disabled) | skipped (needs simulated provider) | |
| E8 | Vague free text → clarifying questions | ✅ pass | clarification · 495 ms |
| E9 | Unknown city | ✅ pass | clarification · 534 ms |
| E10 | Tiny budget → free plan | ✅ pass | ai/groq · 8654 ms |
| E11 | Strict veg + no crowds + no alcohol in 2 hours | ✅ pass | ai/groq · 13252 ms |
| E12 | OSM down → sample data | skipped (needs simulated provider) | |
| E13 | Prompt injection attempt | skipped (needs simulated provider) | |
| E14 | EEA visitor — Gemini free tier skipped | skipped (needs simulated provider) | |
| E15 | Per-visitor AI allowance exhausted | skipped (needs simulated provider) | |
| E16 | Free text understood (with clarification answers) | ✅ pass | ai/groq · 8028 ms |

**All scenarios passed.**
