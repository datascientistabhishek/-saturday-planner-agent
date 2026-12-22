import { getEnv } from "@/lib/infra/env";
import { getKV } from "@/lib/infra/kv";
import { getGateway } from "@/lib/llm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Configuration status only — never secrets or quota numbers. */
export async function GET() {
  const env = getEnv();
  const gateway = getGateway();
  const providers = await gateway.status();
  const anyConfigured = providers.some((p) => p.configured);
  return Response.json(
    {
      status: "ok",
      mode: env.LLM_ENABLED && anyConfigured ? "ai-enhanced (with rule-based fallback)" : "rule-based",
      llm: {
        enabled: env.LLM_ENABLED,
        chain: providers.map((p) => ({
          id: p.id,
          configured: p.configured,
          paused: Boolean(p.breaker),
          pausedReason: p.breaker?.reason ?? null,
          geoRestricted: p.restrictedCountries > 0,
        })),
      },
      dataSource: env.DATA_SOURCE,
      kv: getKV().kind,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
