import http from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A local HTTP server that impersonates an OpenAI-compatible provider. Used by tests and
 * evals so the real adapter (headers, status mapping, parsing) is exercised without
 * spending any free-tier quota. Never used in production code paths.
 */
export interface StubResponse {
  status?: number;
  headers?: Record<string, string>;
  /** Object → JSON body; string → raw body. */
  body?: unknown;
  delayMs?: number;
}

export interface StubRequest {
  path: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

export type StubHandler = (req: StubRequest) => StubResponse | Promise<StubResponse>;

export interface StubServer {
  url: string;
  requests: StubRequest[];
  setHandler(h: StubHandler): void;
  close(): Promise<void>;
}

export function chatCompletion(content: unknown, model = "stub-model"): StubResponse {
  return {
    status: 200,
    body: {
      id: "stub",
      object: "chat.completion",
      model,
      choices: [{ index: 0, message: { role: "assistant", content: typeof content === "string" ? content : JSON.stringify(content) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 100, completion_tokens: 50 },
    },
  };
}

export async function startStubServer(initial?: StubHandler): Promise<StubServer> {
  let handler: StubHandler = initial ?? (() => ({ status: 500, body: { error: "no handler" } }));
  const requests: StubRequest[] = [];
  const sockets = new Set<import("node:net").Socket>();

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        body = {};
      }
      const sreq: StubRequest = { path: req.url ?? "/", headers: req.headers, body };
      requests.push(sreq);
      try {
        const r = await handler(sreq);
        if (r.delayMs) await new Promise((ok) => setTimeout(ok, r.delayMs));
        if (res.destroyed) return;
        const payload = typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? {});
        res.writeHead(r.status ?? 200, { "Content-Type": "application/json", ...(r.headers ?? {}) });
        res.end(payload);
      } catch (e) {
        res.writeHead(500);
        res.end(String(e));
      }
    });
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    setHandler(h) {
      handler = h;
    },
    close() {
      for (const s of sockets) s.destroy();
      return new Promise((ok) => server.close(() => ok()));
    },
  };
}

/** Extracts the <data>{…}</data> payload the orchestrator sends to the personalise task. */
export function personaliseData(req: StubRequest): { itineraries: { index: number; stops: { place_id: string; name: string }[] }[] } | null {
  const messages = (req.body.messages as { role: string; content: string }[] | undefined) ?? [];
  const user = messages.find((m) => m.role === "user")?.content ?? "";
  const m = user.match(/<data>([\s\S]*)<\/data>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]!);
  } catch {
    return null;
  }
}

export function isPersonalise(req: StubRequest): boolean {
  const rf = req.body.response_format as { json_schema?: { name?: string } } | undefined;
  return rf?.json_schema?.name === "saturday_personalisation" || personaliseData(req) !== null;
}

/** A well-behaved personalise reply: picks the given index and writes rule-abiding prose. */
export function goodPersonalise(req: StubRequest, index = 0): StubResponse {
  const data = personaliseData(req)!;
  const it = data.itineraries[Math.min(index, data.itineraries.length - 1)]!;
  return chatCompletion({
    chosen_index: it.index,
    summary: "A slow, cosy Saturday built around what you enjoy most.",
    stops: it.stops.map((s) => ({ place_id: s.place_id, why: `A calm, easy-going stop that suits a tired but curious mood at ${s.name}.` })),
    tradeoff_note: null,
  });
}

export function goodInterpret(overrides: Record<string, unknown> = {}): StubResponse {
  return chatCompletion({
    city: null,
    budget: null,
    currency: null,
    available_minutes: null,
    start_time: null,
    interests: [],
    energy: null,
    social: null,
    diet: null,
    avoid_crowds: null,
    avoid_alcohol: null,
    wheelchair: null,
    indoor_only: null,
    kid_friendly: null,
    understood_phrases: [],
    other_constraints: [],
    confidence: { city: "low", time: "low", budget: "low" },
    ...overrides,
  });
}
