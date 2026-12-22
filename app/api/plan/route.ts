import { runPlanner } from "@/lib/agent/orchestrator";
import { getEnv } from "@/lib/infra/env";
import { log } from "@/lib/infra/logger";
import { checkRequestLimit, takeLLMAllowance } from "@/lib/infra/rateLimit";
import { getGateway } from "@/lib/llm";
import { PlanRequestSchema, type StreamEvent } from "@/lib/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY_BYTES = 8 * 1024;

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local").slice(0, 64);
}

/** Same-origin deterrent (not an access control: non-browser clients can spoof headers). */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  const env = getEnv();
  if (!sameOrigin(req)) return json(403, { error: "Cross-origin requests are not allowed." });

  const ip = clientIp(req);
  const limit = await checkRequestLimit(ip);
  if (!limit.allowed) {
    return json(429, { error: "Too many requests — please wait a minute and try again." }, { "Retry-After": String(limit.retryAfterS) });
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json(413, { error: "Request too large." });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "Invalid JSON." });
  }
  const parsed = PlanRequestSchema.safeParse(body);
  if (!parsed.success) {
    return json(400, {
      error: "Invalid input.",
      issues: parsed.error.issues.slice(0, 5).map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }

  const requestId = crypto.randomUUID();
  const country = req.headers.get("x-vercel-ip-country");
  const encoder = new TextEncoder();
  const gateway = getGateway();
  const started = Date.now();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let terminal = false;
      const send = (e: StreamEvent) => {
        if (closed) return;
        if (e.type !== "trace") terminal = true;
        controller.enqueue(encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
      };
      const heartbeat = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(`: ping\n\n`));
      }, 10_000);
      try {
        await runPlanner(
          parsed.data,
          {
            country,
            allowLLM: () => takeLLMAllowance(ip),
            deadlineMs: env.REQUEST_DEADLINE_MS,
            maxLLMCalls: env.LLM_MAX_CALLS_PER_REQUEST,
          },
          send,
          gateway,
        );
      } catch (e) {
        log("error", "plan.unhandled", { requestId, error: String(e).slice(0, 300) });
      } finally {
        if (!terminal) {
          send({ type: "failed_gracefully", message: "Something went wrong while planning. Please try again.", suggestions: ["If it keeps happening, try the sample input."] });
        }
        log("info", "plan.done", { requestId, ms: Date.now() - started });
        clearInterval(heartbeat);
        closed = true;
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      "X-Request-Id": requestId,
    },
  });
}
