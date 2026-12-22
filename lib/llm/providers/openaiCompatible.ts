import type { LLMProvider, LLMTask, ProviderRequest, ProviderResult } from "../types";

export interface OpenAICompatibleConfig {
  id: string;
  baseUrl: string;
  apiKey: string;
  models: Record<LLMTask, string>;
  strictJsonSchema: boolean;
  reasoningEffort?: string;
  restrictedCountries: string[];
}

/** Parses Groq-style durations like "2m59.56s", "7.66s", "1h2m" into seconds. */
export function parseDurationS(v: string | null): number | undefined {
  if (!v) return undefined;
  if (/^\d+(\.\d+)?$/.test(v.trim())) return Math.ceil(Number(v));
  const m = v.match(/(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+)ms)?/);
  if (!m || !m[0]) return undefined;
  const s = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 1000;
  return s > 0 ? Math.ceil(s) : undefined;
}

function stripFences(s: string): string {
  const t = s.trim();
  const fenced = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1]! : t;
}

/**
 * One adapter for every OpenAI-compatible chat-completions API (Groq, OpenRouter, Gemini's
 * compatibility endpoint). Plain fetch: explicit error mapping, no SDK lock-in.
 */
export class OpenAICompatibleProvider implements LLMProvider {
  readonly id: string;
  readonly restrictedCountries: readonly string[];
  constructor(private cfg: OpenAICompatibleConfig) {
    this.id = cfg.id;
    this.restrictedCountries = cfg.restrictedCountries.map((c) => c.toUpperCase());
  }

  get configured(): boolean {
    return Boolean(this.cfg.apiKey && this.cfg.baseUrl && this.cfg.models.interpret && this.cfg.models.personalise);
  }

  modelFor(task: LLMTask): string {
    return this.cfg.models[task];
  }

  async complete(req: ProviderRequest): Promise<ProviderResult> {
    if (!this.configured) return { ok: false, error: { kind: "missing_config", provider: this.id } };
    const model = this.modelFor(req.task);
    const schemaHint = this.cfg.strictJsonSchema
      ? ""
      : `\nReturn a JSON object that matches this JSON Schema exactly:\n${JSON.stringify(req.jsonSchema)}`;
    const messages = [
      { role: "system", content: req.system + schemaHint },
      { role: "user", content: req.user },
    ];
    if (req.repairNote) messages.push({ role: "user", content: req.repairNote });

    const body: Record<string, unknown> = {
      model,
      messages,
      temperature: 0.3,
      max_tokens: req.maxOutputTokens,
      response_format: this.cfg.strictJsonSchema
        ? { type: "json_schema", json_schema: { name: req.schemaName, strict: true, schema: req.jsonSchema } }
        : { type: "json_object" },
    };
    if (this.cfg.reasoningEffort) body.reasoning_effort = this.cfg.reasoningEffort;

    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.cfg.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(req.timeoutMs),
        cache: "no-store",
      });
    } catch (e) {
      const name = (e as Error).name;
      const cause = name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
      return { ok: false, error: { kind: "unavailable", provider: this.id, cause } };
    }

    if (res.status === 429) {
      const retryAfter = parseDurationS(res.headers.get("retry-after"));
      const remainingReq = res.headers.get("x-ratelimit-remaining-requests");
      const dayReset = parseDurationS(res.headers.get("x-ratelimit-reset-requests"));
      const daily = remainingReq === "0";
      await res.body?.cancel().catch(() => undefined);
      return {
        ok: false,
        error: { kind: "rate_limited", provider: this.id, retryAfterS: daily ? (dayReset ?? retryAfter) : retryAfter, scope: daily ? "day" : "minute" },
      };
    }
    if (res.status === 401 || res.status === 403) {
      await res.body?.cancel().catch(() => undefined);
      return { ok: false, error: { kind: "auth", provider: this.id, status: res.status } };
    }
    if (res.status >= 500 || res.status === 408) {
      await res.body?.cancel().catch(() => undefined);
      return { ok: false, error: { kind: "unavailable", provider: this.id, cause: "5xx" } };
    }
    if (!res.ok) {
      // 400s from schema-validation failures (e.g. Groq json_validate_failed) count as invalid output
      const text = await res.text().catch(() => "");
      if (res.status === 400 && /json_validate_failed|schema|json/i.test(text)) {
        return { ok: false, error: { kind: "invalid_output", provider: this.id, detail: "provider rejected output against schema" } };
      }
      return { ok: false, error: { kind: "bad_request", provider: this.id, status: res.status } };
    }

    let payload: { choices?: { message?: { content?: string | null } }[]; model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    try {
      payload = await res.json();
    } catch {
      return { ok: false, error: { kind: "invalid_output", provider: this.id, detail: "non-JSON HTTP body" } };
    }
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      return { ok: false, error: { kind: "invalid_output", provider: this.id, detail: "empty completion" } };
    }
    return {
      ok: true,
      content: stripFences(content),
      model: payload.model ?? model,
      usage: { prompt: payload.usage?.prompt_tokens, completion: payload.usage?.completion_tokens },
    };
  }
}
