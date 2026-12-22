# Open Questions, Assumptions and Overrides

`assignment.txt` is the source of truth. The items below either override it, with the user's explicit instruction, or record information it does not provide.

## Overrides (confirmed by the user)
| # | Override | Source | Effect |
|---|---|---|---|
| O1 | The 2-hour time limit does not constrain the design, implementation, testing or deployment | The user, after discussing it with the evaluator | Time-box roadmap removed; all bonus features in scope |
| O2 | No paid LLM API or inference service may be used | The user | Free tiers only; provider-independent gateway; full deterministic fallback (C1–C6) |

## Open items and assumptions
1. **Time limit:** waived (your evaluator discussion).
2. **No paid LLM:** applied (C1–C6).
3. **Accounts you'll need, all free:**
   - GitHub, Vercel (Hobby)
   - Groq (free plan) and optionally Google AI Studio (Gemini)
   - optionally Upstash

   **Do not add a payment method to any of them.**
4. **Grader location:** unknown. If the graders are in the EEA/UK/CH, Gemini is skipped automatically and Groq or rule-based mode serves them.
5. **Groq free-plan facts** (card requirement, exact limits) must be confirmed at signup. This is the M2 spike.
6. **Defaults:** currency from the country; group size 1; start 11:00; budget includes travel. All editable.
7. **"Avoid crowded":** a heuristic. Live events are not used (no free, ToS-safe API).
8. **Vercel Hobby** is for non-commercial use (to verify in the ToS). A personal assignment demo is consistent with that.
9. **The Loom and the AI-tool usage lines** need your input.
