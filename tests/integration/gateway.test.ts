import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { LLMGateway } from "@/lib/llm/gateway";
import { OpenAICompatibleProvider } from "@/lib/llm/providers/openaiCompatible";
import { CallBudget } from "@/lib/llm/types";
import { MemoryKV } from "@/lib/infra/kv";
import { chatCompletion, startStubServer, type StubServer } from "@/lib/llm/testing/stubServer";

const Schema = z.object({ answer: z.string() }).strict();
const prompt = { system: "s", user: "u", schemaName: "t", jsonSchema: { type: "object" } };

let a: StubServer;
let b: StubServer;
beforeAll(async () => {
  a = await startStubServer();
  b = await startStubServer();
});
afterAll(async () => {
  await a.close();
  await b.close();
});

function provider(id: string, url: string, opts: Partial<{ key: string; restricted: string[] }> = {}) {
  return new OpenAICompatibleProvider({
    id,
    baseUrl: url,
    apiKey: opts.key ?? "test-key",
    models: { interpret: `${id}-small`, personalise: `${id}-large` },
    strictJsonSchema: true,
    restrictedCountries: opts.restricted ?? [],
  });
}

let kv: MemoryKV;
function gateway(providers = [provider("p1", a.url), provider("p2", b.url)], cacheTtlS = 0) {
  return new LLMGateway(providers, kv, { enabled: true, timeoutMs: 800, maxOutputTokens: 200, cacheTtlS });
}
const call = (g: LLMGateway, max = 3, extra: Record<string, unknown> = {}) =>
  g.completeJSON("interpret", prompt, Schema, { budget: new CallBudget(max), country: "IN", ...extra });

beforeEach(() => {
  kv = new MemoryKV();
  a.requests.length = 0;
  b.requests.length = 0;
  a.setHandler(() => chatCompletion({ answer: "from-a" }));
  b.setHandler(() => chatCompletion({ answer: "from-b" }));
});

describe("LLMGateway + OpenAI-compatible adapter", () => {
  it("returns validated data and sends a strict json_schema request with server-side auth", async () => {
    const r = await call(gateway());
    expect(r.ok && r.data).toEqual({ answer: "from-a" });
    const sent = a.requests[0]!;
    expect(sent.path).toBe("/chat/completions");
    expect(sent.headers.authorization).toBe("Bearer test-key");
    expect(sent.body.model).toBe("p1-small");
    expect(sent.body.response_format).toMatchObject({ type: "json_schema", json_schema: { strict: true } });
  });

  it("on 429 opens the breaker and fails over; the next request skips the limited provider", async () => {
    a.setHandler(() => ({ status: 429, headers: { "retry-after": "30" }, body: { error: { message: "rate limit" } } }));
    const g = gateway();
    const r1 = await call(g);
    expect(r1.ok && r1.meta.provider).toBe("p2");
    expect(r1.errors.map((e) => e.kind)).toContain("rate_limited");
    const r2 = await call(g);
    expect(r2.ok && r2.meta.provider).toBe("p2");
    expect(a.requests.length).toBe(1); // second request did not touch provider A
    expect(r2.errors[0]).toMatchObject({ kind: "circuit_open", provider: "p1" });
  });

  it("detects daily quota exhaustion from x-ratelimit headers", async () => {
    a.setHandler(() => ({ status: 429, headers: { "x-ratelimit-remaining-requests": "0", "x-ratelimit-reset-requests": "2h0m0s" }, body: {} }));
    const r = await call(gateway([provider("p1", a.url)]));
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatchObject({ kind: "rate_limited", scope: "day", retryAfterS: 7200 });
  });

  it("maps 5xx, timeouts and refused connections to 'unavailable'", async () => {
    a.setHandler(() => ({ status: 503, body: {} }));
    expect((await call(gateway([provider("p1", a.url)]))).errors[0]).toMatchObject({ kind: "unavailable", cause: "5xx" });
    a.setHandler(() => ({ delayMs: 2000, ...chatCompletion({ answer: "late" }) }));
    expect((await call(gateway([provider("p1", a.url)]))).errors[0]).toMatchObject({ kind: "unavailable", cause: "timeout" });
    expect((await call(gateway([provider("p9", "http://127.0.0.1:1")]))).errors[0]).toMatchObject({ kind: "unavailable", cause: "network" });
  });

  it("opens the breaker after repeated unavailability", async () => {
    a.setHandler(() => ({ status: 500, body: {} }));
    const g = gateway([provider("p1", a.url)]);
    await call(g);
    await call(g);
    const r = await call(g);
    expect(r.errors[0]).toMatchObject({ kind: "circuit_open" });
    expect(a.requests.length).toBe(2);
  });

  it("re-asks once on malformed JSON or schema mismatch, then gives up", async () => {
    let n = 0;
    a.setHandler(() => (++n === 1 ? chatCompletion("not json {") : chatCompletion({ answer: "fixed" })));
    const r = await call(gateway([provider("p1", a.url)]));
    expect(r.ok && r.data).toEqual({ answer: "fixed" });
    expect(r.ok && r.meta.attempts).toBe(2);
    const second = a.requests[1]!.body.messages as { content: string }[];
    expect(second[second.length - 1]!.content).toMatch(/not valid JSON/);

    a.setHandler(() => chatCompletion({ wrong: true }));
    const bad = await call(gateway([provider("p1", a.url)]));
    expect(bad.ok).toBe(false);
    expect(bad.errors.filter((e) => e.kind === "invalid_output").length).toBe(2);
  });

  it("applies the semantic check (e.g. fact-check) as invalid output", async () => {
    const r = await call(gateway([provider("p1", a.url)]), 3, { check: () => "contains numbers" });
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatchObject({ kind: "invalid_output", detail: "contains numbers" });
  });

  it("respects the per-request call budget across retries and providers", async () => {
    a.setHandler(() => chatCompletion("garbage"));
    b.setHandler(() => chatCompletion("garbage"));
    const r = await call(gateway(), 3);
    expect(r.ok).toBe(false);
    expect(a.requests.length + b.requests.length).toBe(3);
    expect(r.errors.at(-1)).toMatchObject({ kind: "budget_exhausted" });
  });

  it("skips providers without a key, and geo-restricted providers", async () => {
    const g = gateway([provider("nokey", a.url, { key: "" }), provider("eu-only-paid", a.url, { restricted: ["DE"] }), provider("p2", b.url)]);
    const r = await g.completeJSON("interpret", prompt, Schema, { budget: new CallBudget(3), country: "de" });
    expect(r.ok && r.meta.provider).toBe("p2");
    expect(r.errors.map((e) => e.kind)).toEqual(["missing_config", "geo_restricted"]);
    expect(a.requests.length).toBe(0);
  });

  it("treats 401 as a rejected key and pauses that provider", async () => {
    a.setHandler(() => ({ status: 401, body: {} }));
    const g = gateway([provider("p1", a.url)]);
    expect((await call(g)).errors[0]).toMatchObject({ kind: "auth", status: 401 });
    expect((await call(g)).errors[0]).toMatchObject({ kind: "circuit_open", reason: "key rejected" });
  });

  it("caches successful results to protect the free quota", async () => {
    const g = gateway([provider("p1", a.url)], 600);
    await call(g);
    const r = await call(g);
    expect(r.ok && r.meta.cached).toBe(true);
    expect(a.requests.length).toBe(1);
  });

  it("does nothing when disabled", async () => {
    const g = new LLMGateway([provider("p1", a.url)], kv, { enabled: false, timeoutMs: 500, maxOutputTokens: 100, cacheTtlS: 0 });
    expect((await call(g)).errors).toEqual([{ kind: "disabled" }]);
    expect(a.requests.length).toBe(0);
  });
});
