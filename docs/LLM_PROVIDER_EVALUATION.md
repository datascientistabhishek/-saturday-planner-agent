# LLM Provider Evaluation (free tiers only)

**Date of research:** 2026-12-22. **Constraint:** no paid LLM API or inference service (C1). Facts below come from official provider documentation, except where marked *unverified*. Free tiers are **not** assumed to be permanent; re-verify before each release.

All figures were checked against official docs on 2026-12-22. They may change, and **no tier is treated as permanent**. Full notes go in `docs/LLM_PROVIDER_EVALUATION.md`.

| Provider | Free tier / payment method | Relevant free models | Free limits (verified) | Structured JSON | Tools | API | Usage restrictions / notes | Verdict |
|---|---|---|---|---|---|---|---|---|
| **Groq** | Free plan exists. A card is only needed for the "Developer" upgrade. That no card is needed at signup comes from third-party sources only; verify when signing up | `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b` | Rate-limits table: **10 RPM, 100 RPD, 8K TPM, 200K TPD per model**, per organisation. The page labelling is ambiguous; treat as the free plan and confirm in the console | **`json_schema` with `strict: true` (constrained decoding)** on those 3 models; `json_object` on others; not combinable with streaming or tools | Yes, all models | OpenAI-compatible `https://api.groq.com/openai/v1` | 429 with `retry-after` and `x-ratelimit-*` headers. Preview models are "evaluation only"; gpt-oss models are production models. Nothing found on commercial use of the free plan | **Primary** |
| **Google Gemini** | Free tier with an AI Studio key, no billing (billing is required only for paid tiers) | e.g. `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-helium` (exact free list to be verified) | Not published in docs; shown per project in AI Studio. "Not guaranteed" | `response_format` with `mime_type: application/json` and `schema`; some keywords are not enforced | Yes | Native Interactions API; OpenAI-compat endpoint `…/v1beta/openai/` (**beta**) | **Terms: only paid services may be used to serve users in the EEA, UK or Switzerland.** Free-tier content may be used to improve Google products, and humans may review it | **Secondary**, geo-gated (§10) |
| **OpenRouter** | `:free` models; no purchase needed | Changing catalogue (e.g. `google/gemma-4-31b-it:free`, `z-ai/glm-5.3:free`) | **20 RPM, 50 RPD** without a ≥10-credit purchase; failed requests count | Per endpoint; some providers treat the schema as a "hint" | Not verified | OpenAI-compatible `https://openrouter.ai/api/v1` | The FAQ itself says free models are "usually not suitable for production"; models come and go | **Optional tertiary, off by default** |
| Cerebras | No permanent free tier; the $5 trial **requires a payment method** | — | — | Strict json_schema | — | — | — | **Rejected (C1)** |
| Mistral | Free mode has **no API usage** (402 errors) | — | — | — | — | — | — | **Rejected (C1)** |
| GitHub Models | **Retired 2026-07-30** | — | — | — | — | — | — | **Rejected** |

**Selection: Groq as primary, Gemini as secondary.**

Why Groq is primary:
- It is the only free option whose docs guarantee schema-conformant output (constrained decoding). That reduces invalid-output failures.
- Its API is OpenAI-compatible.
- It is fast and has no regional restrictions in its terms.
- Its quota is per model, so using two models gives two separate pools of 100 RPD.

Why Gemini is secondary:
- Its quota is independent of Groq's.
- It supports schemas.
- But its terms forbid serving EEA/UK/CH users from the free tier, so it is skipped for requests from those countries.

OpenRouter stays available but disabled by default, because of its 50 RPD and the instability of its free catalogue.

**Tool calling is not required.** Orchestration is deterministic, and the LLM is asked only for schema-constrained JSON. That avoids the Groq limitation that structured outputs and tools cannot be combined.

## Items to verify in the M2 spike (before relying on them)
1. Groq: sign-up and API key creation work **without** a payment method; the actual free-plan limits shown in the console for `openai/gpt-oss-20b` and `openai/gpt-oss-120b`.
2. Groq: strict `json_schema` works with our actual schemas (all fields required, `additionalProperties: false`).
3. Gemini: exact free-tier model IDs and limits as shown in AI Studio (`https://aistudio.google.com/rate-limit`).
4. Gemini: whether the beta OpenAI-compatible endpoint honours `response_format: json_schema`; if not, write a native adapter.
5. Vercel Hobby terms of service: the personal/non-commercial restriction.

If item 1 fails, Gemini becomes primary and Groq is dropped; the gateway config changes, the orchestrator does not.

## Never-pay rules
- Never add a payment method to Groq, Google AI Studio / Cloud billing, OpenRouter, Upstash or Vercel.
- Linking billing to the Gemini project moves it to a paid tier. Do not link it.
- Without a card, an exhausted quota returns HTTP 429. The app handles that by falling back to rule-based mode.

## Sources (official)
- Groq: [rate limits](https://console.groq.com/docs/rate-limits), [structured outputs](https://console.groq.com/docs/structured-outputs), [tool use](https://console.groq.com/docs/tool-use), [OpenAI compatibility](https://console.groq.com/docs/openai), [models](https://console.groq.com/docs/models)
- Google Gemini: [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits), [pricing](https://ai.google.dev/gemini-api/docs/pricing), [structured output](https://ai.google.dev/gemini-api/docs/structured-output), [function calling](https://ai.google.dev/gemini-api/docs/function-calling), [OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai), [terms](https://ai.google.dev/gemini-api/terms), [regions](https://ai.google.dev/gemini-api/docs/available-regions)
- OpenRouter: [limits](https://openrouter.ai/docs/api-reference/limits), [FAQ](https://openrouter.ai/docs/faq), [structured outputs](https://openrouter.ai/docs/features/structured-outputs), [pricing](https://openrouter.ai/pricing)
- Cerebras: [rate limits](https://inference-docs.cerebras.ai/support/rate-limits), [pricing](https://www.cerebras.ai/pricing)
- Mistral: [usage tiers](https://docs.mistral.ai/deployment/laplateforme/tier/)
- GitHub Models: [retirement notice](https://docs.github.com/en/github-models/use-github-models/prototyping-with-ai-models)
- Hosting/infra: [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration), [Next.js env vars](https://nextjs.org/docs/app/guides/environment-variables), [Upstash pricing](https://upstash.com/pricing/redis)
- Third-party, used only for context (Groq limit changes, no-card sign-up): [LuciQA](https://luciqa.com/blog/groq-free-tier-rate-limits/), [klymentiev](https://klymentiev.com/blog/groq-api-free-tier)
