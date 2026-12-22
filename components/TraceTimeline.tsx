"use client";
import type { TraceEvent } from "@/lib/schemas";

const STATUS_TEXT: Record<TraceEvent["status"], string> = {
  running: "running",
  done: "done",
  skipped: "skipped",
  fallback: "used fallback",
  failed: "failed",
};

export function TraceTimeline({ steps, running }: { steps: TraceEvent[]; running: boolean }) {
  return (
    <section className="card" aria-labelledby="trace-h">
      <h2 id="trace-h">What the agent did</h2>
      {steps.length === 0 ? (
        <p className="hint">Each tool call shows up here as it runs: what it did, where the data came from, and whether a fallback was used.</p>
      ) : (
        <ol className="trace" aria-live="polite" aria-busy={running}>
          {steps.map((s) => (
            <li key={s.id} className={s.status}>
              <span className="dot" aria-hidden />
              <div>
                <div>
                  <span className="lbl">{s.label}</span> <span className="step">{s.step}</span>
                  <span className="sr-only"> — {STATUS_TEXT[s.status]}</span>
                </div>
                {s.detail && <div className="detail">{s.detail}</div>}
                {s.source && <div className="detail">Source: {s.source}</div>}
              </div>
              <span className="ms">{s.status === "running" ? "…" : s.durationMs !== undefined ? `${s.durationMs} ms` : ""}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
