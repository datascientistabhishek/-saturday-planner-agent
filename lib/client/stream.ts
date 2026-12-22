import type { PlanRequest, StreamEvent } from "@/lib/schemas";

/**
 * POSTs a plan request and yields typed events from the SSE response.
 * EventSource can't POST, so the stream is parsed manually. If a proxy buffers the
 * stream, events simply arrive together at the end — the UI works the same.
 */
export async function* streamPlan(body: PlanRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
  const res = await fetch("/api/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    let message = `Request failed (HTTP ${res.status}).`;
    try {
      const j = (await res.json()) as { error?: string; issues?: { path: string; message: string }[] };
      if (j.error) message = j.error + (j.issues?.length ? ` ${j.issues.map((i) => `${i.path}: ${i.message}`).join("; ")}` : "");
    } catch {
      /* keep default */
    }
    throw new Error(message);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const data = chunk
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => l.slice(6))
        .join("\n");
      if (!data) continue;
      try {
        yield JSON.parse(data) as StreamEvent;
      } catch {
        /* ignore malformed chunk */
      }
    }
  }
}
