import { runPlanner } from "@/lib/agent/orchestrator";
import { setEnvForTests } from "@/lib/infra/env";
import { MemoryKV, setKVForTests } from "@/lib/infra/kv";
import { getGateway } from "@/lib/llm";
import { PlanRequestSchema, type FinalPlan, type StreamEvent, type TraceEvent } from "@/lib/schemas";

export const EXAMPLE = {
  city: "Bangalore",
  budget: 2000,
  available_time: "4 hours",
  mood: "tired but wants to do something fun",
  interests: ["food", "music", "walks"],
  constraints: ["vegetarian", "avoid crowded places"],
};

export function structured(data: Partial<typeof EXAMPLE> & Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  return PlanRequestSchema.parse({ input: { kind: "structured", data: { ...EXAMPLE, ...data } }, ...extra });
}
export function text(t: string, extra: Record<string, unknown> = {}) {
  return PlanRequestSchema.parse({ input: { kind: "text", text: t }, ...extra });
}

/** Base env for deterministic tests: mock places, no real network, no real keys. */
export function testEnv(overrides: Record<string, string | undefined> = {}) {
  setEnvForTests({
    DATA_SOURCE: "mock",
    LLM_ENABLED: "true",
    LLM_PROVIDER_CHAIN: "groq",
    GROQ_API_KEY: "",
    GEMINI_API_KEY: "",
    OPENROUTER_API_KEY: "",
    LLM_CACHE_TTL_S: "0",
    LLM_TIMEOUT_MS: "3000",
    ...overrides,
  });
}

export function freshKV() {
  const kv = new MemoryKV();
  setKVForTests(kv);
  return kv;
}

export interface RunResult {
  events: StreamEvent[];
  traces: TraceEvent[];
  final: FinalPlan | null;
  clarification: Extract<StreamEvent, { type: "clarification" }> | null;
  failed: Extract<StreamEvent, { type: "failed_gracefully" }> | null;
  steps: string[];
}

export async function run(req: ReturnType<typeof structured>, opts: { country?: string; allow?: boolean; now?: Date } = {}): Promise<RunResult> {
  const events: StreamEvent[] = [];
  await runPlanner(
    req,
    {
      country: opts.country ?? "IN",
      allowLLM: async () => opts.allow ?? true,
      deadlineMs: 30000,
      maxLLMCalls: 3,
      now: () => opts.now ?? new Date(2026, 11, 22, 10, 0),
    },
    (e) => events.push(e),
    getGateway(),
  );
  const traces = events.filter((e): e is TraceEvent => e.type === "trace");
  return {
    events,
    traces,
    final: (events.find((e) => e.type === "final") as Extract<StreamEvent, { type: "final" }> | undefined)?.plan ?? null,
    clarification: (events.find((e) => e.type === "clarification") as RunResult["clarification"]) ?? null,
    failed: (events.find((e) => e.type === "failed_gracefully") as RunResult["failed"]) ?? null,
    steps: [...new Set(traces.filter((t) => t.status !== "running").map((t) => t.step))],
  };
}
