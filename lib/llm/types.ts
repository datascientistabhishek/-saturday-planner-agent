/** Provider-independent LLM contracts. The orchestrator only ever sees LLMGateway results. */

export type LLMTask = "interpret" | "personalise";

export type LLMError =
  | { kind: "disabled" }
  | { kind: "missing_config"; provider: string }
  | { kind: "geo_restricted"; provider: string }
  | { kind: "circuit_open"; provider: string; until: number; reason: string }
  | { kind: "budget_exhausted" }
  | { kind: "rate_limited"; provider: string; retryAfterS?: number; scope?: "minute" | "day" }
  | { kind: "unavailable"; provider: string; cause: "timeout" | "network" | "5xx" }
  | { kind: "auth"; provider: string; status: number }
  | { kind: "bad_request"; provider: string; status: number }
  | { kind: "invalid_output"; provider: string; detail: string };

export interface ProviderRequest {
  task: LLMTask;
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  maxOutputTokens: number;
  timeoutMs: number;
  /** Extra assistant/user turns used for a schema re-ask. */
  repairNote?: string;
}

export type ProviderResult =
  | { ok: true; content: string; model: string; usage?: { prompt?: number; completion?: number } }
  | { ok: false; error: LLMError };

export interface LLMProvider {
  readonly id: string;
  readonly configured: boolean;
  readonly restrictedCountries: readonly string[];
  modelFor(task: LLMTask): string;
  complete(req: ProviderRequest): Promise<ProviderResult>;
}

export interface CallMeta {
  provider: string;
  model: string;
  cached: boolean;
  attempts: number;
  latencyMs: number;
}

export type GatewayResult<T> = { ok: true; data: T; meta: CallMeta; errors: LLMError[] } | { ok: false; errors: LLMError[] };

export class CallBudget {
  used = 0;
  constructor(public readonly max: number) {}
  get remaining() {
    return Math.max(0, this.max - this.used);
  }
  take(): boolean {
    if (this.used >= this.max) return false;
    this.used++;
    return true;
  }
}

export function describeLLMError(e: LLMError): string {
  switch (e.kind) {
    case "disabled": return "AI features are turned off";
    case "missing_config": return `${e.provider}: no API key configured`;
    case "geo_restricted": return `${e.provider}: not available in your region on the free tier`;
    case "circuit_open": return `${e.provider}: paused (${e.reason})`;
    case "budget_exhausted": return "per-request AI call budget used up";
    case "rate_limited": return `${e.provider}: free quota exhausted${e.retryAfterS ? ` (retry in ~${e.retryAfterS}s)` : ""}`;
    case "unavailable": return `${e.provider}: unavailable (${e.cause})`;
    case "auth": return `${e.provider}: API key rejected (HTTP ${e.status})`;
    case "bad_request": return `${e.provider}: request rejected (HTTP ${e.status})`;
    case "invalid_output": return `${e.provider}: invalid structured output (${e.detail})`;
  }
}

/** Short user-facing reason for the rule-based badge. */
export function ruleBasedReason(errors: LLMError[]): string {
  if (errors.some((e) => e.kind === "disabled")) return "AI features turned off";
  if (errors.length && errors.every((e) => e.kind === "missing_config")) return "no AI provider configured";
  if (errors.some((e) => e.kind === "rate_limited" || (e.kind === "circuit_open" && /quota|rate/.test(e.reason)))) return "AI free quota temporarily exhausted";
  if (errors.some((e) => e.kind === "invalid_output")) return "AI response failed validation";
  if (errors.some((e) => e.kind === "unavailable" || e.kind === "circuit_open")) return "AI provider unavailable";
  if (errors.some((e) => e.kind === "auth")) return "AI provider key rejected";
  if (errors.some((e) => e.kind === "geo_restricted")) return "AI provider not available in your region";
  if (errors.some((e) => e.kind === "budget_exhausted")) return "AI call budget used";
  return "AI unavailable";
}
