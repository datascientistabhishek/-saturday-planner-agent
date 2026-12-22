import type { Env } from "@/lib/infra/env";
import { log } from "@/lib/infra/logger";
import type { LLMProvider } from "../types";
import { OpenAICompatibleProvider } from "./openaiCompatible";

/**
 * Builds the provider chain from env. Adding a provider = one entry here (or, for any other
 * OpenAI-compatible free API, just a config block). The orchestrator never changes.
 */
export function buildProviders(env: Env): LLMProvider[] {
  const factories: Record<string, () => LLMProvider> = {
    groq: () =>
      new OpenAICompatibleProvider({
        id: "groq",
        baseUrl: env.GROQ_BASE_URL,
        apiKey: env.GROQ_API_KEY,
        models: { interpret: env.GROQ_MODEL_PARSE, personalise: env.GROQ_MODEL_PERSONALISE },
        strictJsonSchema: env.GROQ_STRICT_JSON_SCHEMA,
        reasoningEffort: env.GROQ_REASONING_EFFORT || undefined,
        restrictedCountries: [],
      }),
    gemini: () =>
      new OpenAICompatibleProvider({
        id: "gemini",
        baseUrl: env.GEMINI_BASE_URL,
        apiKey: env.GEMINI_API_KEY,
        models: { interpret: env.GEMINI_MODEL_PARSE, personalise: env.GEMINI_MODEL_PERSONALISE },
        strictJsonSchema: env.GEMINI_STRICT_JSON_SCHEMA,
        reasoningEffort: env.GEMINI_REASONING_EFFORT || undefined,
        restrictedCountries: env.GEMINI_RESTRICTED_COUNTRIES,
      }),
    openrouter: () =>
      new OpenAICompatibleProvider({
        id: "openrouter",
        baseUrl: env.OPENROUTER_BASE_URL,
        apiKey: env.OPENROUTER_API_KEY,
        models: { interpret: env.OPENROUTER_MODEL_PARSE, personalise: env.OPENROUTER_MODEL_PERSONALISE },
        strictJsonSchema: env.OPENROUTER_STRICT_JSON_SCHEMA,
        reasoningEffort: env.OPENROUTER_REASONING_EFFORT || undefined,
        restrictedCountries: [],
      }),
  };
  const providers: LLMProvider[] = [];
  for (const name of env.LLM_PROVIDER_CHAIN) {
    const make = factories[name.toLowerCase()];
    if (make) providers.push(make());
    else log("warn", "llm.unknown_provider", { name });
  }
  return providers;
}
