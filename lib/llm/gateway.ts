import { createHash } from "node:crypto";
import type { ZodType } from "zod";
import type { KV } from "@/lib/infra/kv";
import { log } from "@/lib/infra/logger";
import type { CallBudget, CallMeta, GatewayResult, LLMError, LLMProvider, LLMTask } from "./types";

export interface GatewayConfig {
  enabled: boolean;
  timeoutMs: number;
  maxOutputTokens: number;
  cacheTtlS: number;
}

export interface CallContext {
  budget: CallBudget;
  country?: string | null;
  /** Remaining request time; provider calls are capped to it. */
  deadlineAt?: number;
  /** Optional semantic check after schema validation; return an error string to reject. */
  check?: (data: unknown) => string | null;
}

interface BreakerState {
  until: number;
  reason: string;
}

const BREAKER_UNAVAILABLE_THRESHOLD = 2;
const BREAKER_UNAVAILABLE_S = 60;
const BREAKER_AUTH_S = 600;
const DEFAULT_RATE_LIMIT_S = 60;

/**
 * LLMGateway — the only component that knows LLM providers exist.
 * Walks the provider chain, honours circuit breakers, geo restrictions and the per-request
 * call budget, validates output with zod (+ optional semantic check), and caches successes.
 */
export class LLMGateway {
  constructor(
    private providers: LLMProvider[],
    private kv: KV,
    private cfg: GatewayConfig,
  ) {}

  get enabled() {
    return this.cfg.enabled;
  }

  async status(): Promise<{ id: string; configured: boolean; breaker: BreakerState | null; restrictedCountries: number }[]> {
    return Promise.all(
      this.providers.map(async (p) => ({
        id: p.id,
        configured: p.configured,
        breaker: await this.openBreaker(p.id),
        restrictedCountries: p.restrictedCountries.length,
      })),
    );
  }

  private async openBreaker(id: string): Promise<BreakerState | null> {
    const s = await this.kv.get<BreakerState>(`llm:breaker:${id}`);
    return s && s.until > Date.now() ? s : null;
  }

  private async trip(id: string, seconds: number, reason: string) {
    const until = Date.now() + seconds * 1000;
    await this.kv.set(`llm:breaker:${id}`, { until, reason }, Math.max(1, seconds));
    log("warn", "llm.breaker_open", { provider: id, seconds, reason });
  }

  private async recordFailure(e: LLMError, id: string) {
    if (e.kind === "rate_limited") {
      await this.trip(id, e.retryAfterS ?? DEFAULT_RATE_LIMIT_S, e.scope === "day" ? "daily quota exhausted" : "rate limited");
    } else if (e.kind === "auth") {
      await this.trip(id, BREAKER_AUTH_S, "key rejected");
    } else if (e.kind === "unavailable") {
      const n = await this.kv.incr(`llm:fail:${id}`, BREAKER_UNAVAILABLE_S);
      if (n >= BREAKER_UNAVAILABLE_THRESHOLD) await this.trip(id, BREAKER_UNAVAILABLE_S, `unavailable (${e.cause})`);
    }
  }

  async completeJSON<T>(
    task: LLMTask,
    prompt: { system: string; user: string; schemaName: string; jsonSchema: Record<string, unknown> },
    schema: ZodType<T>,
    ctx: CallContext,
  ): Promise<GatewayResult<T>> {
    const errors: LLMError[] = [];
    if (!this.cfg.enabled) return { ok: false, errors: [{ kind: "disabled" }] };
    const country = ctx.country?.toUpperCase() ?? null;

    for (const provider of this.providers) {
      if (!provider.configured) {
        errors.push({ kind: "missing_config", provider: provider.id });
        continue;
      }
      if (country && provider.restrictedCountries.includes(country)) {
        errors.push({ kind: "geo_restricted", provider: provider.id });
        continue;
      }
      const breaker = await this.openBreaker(provider.id);
      if (breaker) {
        errors.push({ kind: "circuit_open", provider: provider.id, until: breaker.until, reason: breaker.reason });
        continue;
      }

      const model = provider.modelFor(task);
      const cacheKey = `llm:cache:${provider.id}:${createHash("sha256").update(`${task}|${model}|${prompt.system}|${prompt.user}`).digest("hex")}`;
      if (this.cfg.cacheTtlS > 0) {
        const hit = await this.kv.get<unknown>(cacheKey);
        if (hit !== null) {
          const parsed = schema.safeParse(hit);
          const semantic = parsed.success && ctx.check ? ctx.check(parsed.data) : null;
          if (parsed.success && !semantic) {
            return { ok: true, data: parsed.data, meta: { provider: provider.id, model, cached: true, attempts: 0, latencyMs: 0 }, errors };
          }
        }
      }

      let repairNote: string | undefined;
      for (let attempt = 1; attempt <= 2; attempt++) {
        if (!ctx.budget.take()) {
          errors.push({ kind: "budget_exhausted" });
          return { ok: false, errors };
        }
        const remaining = ctx.deadlineAt ? ctx.deadlineAt - Date.now() - 1500 : this.cfg.timeoutMs;
        const timeoutMs = Math.max(1000, Math.min(this.cfg.timeoutMs, remaining));
        const started = Date.now();
        const res = await provider.complete({
          task,
          system: prompt.system,
          user: prompt.user,
          schemaName: prompt.schemaName,
          jsonSchema: prompt.jsonSchema,
          maxOutputTokens: this.cfg.maxOutputTokens,
          timeoutMs,
          repairNote,
        });
        const latencyMs = Date.now() - started;

        if (!res.ok) {
          errors.push(res.error);
          await this.recordFailure(res.error, provider.id);
          log("warn", "llm.call_failed", { provider: provider.id, task, kind: res.error.kind, latencyMs });
          if (res.error.kind === "invalid_output" && attempt === 1) {
            repairNote = "Your previous reply was rejected because it did not match the required JSON schema. Reply again with only valid JSON that matches the schema exactly.";
            continue;
          }
          break; // next provider
        }

        let json: unknown;
        try {
          json = JSON.parse(res.content);
        } catch {
          errors.push({ kind: "invalid_output", provider: provider.id, detail: "malformed JSON" });
          repairNote = "Your previous reply was not valid JSON. Reply again with only a valid JSON object matching the schema.";
          continue;
        }
        const parsed = schema.safeParse(json);
        if (!parsed.success) {
          const detail = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "root"}: ${i.message}`).join("; ");
          errors.push({ kind: "invalid_output", provider: provider.id, detail: `schema mismatch (${detail})` });
          repairNote = `Your previous reply failed validation: ${detail}. Reply again with only valid JSON matching the schema.`;
          continue;
        }
        const semantic = ctx.check ? ctx.check(parsed.data) : null;
        if (semantic) {
          errors.push({ kind: "invalid_output", provider: provider.id, detail: semantic });
          repairNote = `Your previous reply broke a rule: ${semantic}. Fix it and reply again with only valid JSON.`;
          continue;
        }

        if (this.cfg.cacheTtlS > 0) await this.kv.set(cacheKey, parsed.data, this.cfg.cacheTtlS);
        const meta: CallMeta = { provider: provider.id, model: res.model || model, cached: false, attempts: attempt, latencyMs };
        log("info", "llm.call_ok", { provider: provider.id, task, latencyMs, attempts: attempt, usage: res.usage });
        return { ok: true, data: parsed.data, meta, errors };
      }
    }
    return { ok: false, errors };
  }
}
