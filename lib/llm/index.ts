import { getEnv } from "@/lib/infra/env";
import { getKV } from "@/lib/infra/kv";
import { LLMGateway } from "./gateway";
import { buildProviders } from "./providers/registry";

/** Builds the gateway from env on each call (cheap) so config changes need no code change. */
export function getGateway(): LLMGateway {
  const env = getEnv();
  return new LLMGateway(buildProviders(env), getKV(), {
    enabled: env.LLM_ENABLED,
    timeoutMs: env.LLM_TIMEOUT_MS,
    maxOutputTokens: env.LLM_MAX_OUTPUT_TOKENS,
    cacheTtlS: env.LLM_CACHE_TTL_S,
  });
}
