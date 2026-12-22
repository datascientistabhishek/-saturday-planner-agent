"use client";
import { useState } from "react";
import { formatMoney } from "@/config/costs";
import type { FinalPlan } from "@/lib/schemas";

function hm(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

function planAsText(p: FinalPlan): string {
  const lines = [`Saturday plan — ${p.city} (${p.dateLabel})`, p.summary, ""];
  for (const s of p.stops) {
    lines.push(`${s.start}–${s.end}  ${s.name} (${s.categoryLabel}) · ~${formatMoney(s.cost, p.currency)}`);
    lines.push(`   ${s.why}`);
  }
  lines.push("", `Total ≈ ${formatMoney(p.totals.cost, p.currency)} of ${formatMoney(p.totals.budget, p.currency)} (estimates).`);
  return lines.join("\n");
}

export function PlanCard({ plan, onEdit }: { plan: FinalPlan; onEdit: () => void }) {
  const [copied, setCopied] = useState(false);
  const pct = Math.min(100, Math.round((plan.totals.cost / Math.max(1, plan.totals.budget)) * 100));
  const over = plan.totals.cost > plan.totals.budget;
  const money = (n: number) => formatMoney(n, plan.currency);

  return (
    <section className="card" aria-labelledby="plan-h">
      <div className="plan-head">
        <div>
          <h2 id="plan-h">Your Saturday in {plan.city}</h2>
          <div className="sub">
            {plan.dateLabel} · {plan.totals.startTime}–{plan.totals.endTime} · {plan.stops.length} stop{plan.stops.length === 1 ? "" : "s"}
          </div>
        </div>
        <div className="chips" style={{ marginTop: 0 }}>
          {plan.mode.kind === "ai" ? (
            <span className="badge ai" title="Choice among valid plans and explanations by a free-tier LLM; planning, costs and checks are deterministic.">
              AI-personalised · {plan.mode.provider} · {plan.mode.model}
            </span>
          ) : (
            <span className="badge rule" title="Plan, costs and checks are always deterministic; explanations come from templates in this mode.">
              Rule-based · {plan.mode.reason}
            </span>
          )}
          {plan.dataSources.map((s) => (
            <span key={s} className="badge data">
              {s === "osm" ? "Live OpenStreetMap data" : "Sample data"}
            </span>
          ))}
          {plan.fallback.used && <span className="badge flag">Fallback plan</span>}
        </div>
      </div>

      <p className="summary">{plan.summary}</p>

      <div className="meter" aria-label="Budget used">
        <div className="bar">
          <div className={`fill${over ? " over" : ""}`} style={{ width: `${pct}%` }} />
        </div>
        <div className="lbls">
          <span>
            ≈ {money(plan.totals.cost)} of {money(plan.totals.budget)} <span className="hint">(incl. {money(plan.totals.travelCost)} travel)</span>
          </span>
          <span>
            {hm(plan.totals.minutesUsed)} of {hm(plan.totals.minutesAvailable)}
          </span>
        </div>
      </div>

      <ol className="stops">
        {plan.stops.map((s) => (
          <li key={s.placeId}>
            {s.travel.minutes > 0 && (
              <div className="travel">
                ↓ {s.travel.mode === "walk" ? "Walk" : "Auto/cab"} · {s.travel.km} km · ~{s.travel.minutes} min{s.travel.cost ? ` · ~${money(s.travel.cost)}` : ""}
              </div>
            )}
            <div className="stop">
              <div className="time">
                {s.start}
                <small>to {s.end}</small>
              </div>
              <div>
                <h3>{s.name}</h3>
                <div className="meta">
                  <span>{s.categoryLabel}</span>
                  <span>{hm(s.durationMin)}</span>
                  <span title={s.costBasis}>{s.cost === 0 ? "Free" : `~${money(s.cost)}`}</span>
                  <a href={s.mapUrl} target="_blank" rel="noopener noreferrer">
                    Map
                  </a>
                </div>
                <p className="why">
                  <strong>Why it fits: </strong>
                  {s.why}
                </p>
                <div className="badges">
                  {s.badges.map((b) => (
                    <span key={b} className="badge flag">
                      {b}
                    </span>
                  ))}
                  <span className="badge data">{s.costBasis}</span>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>

      {plan.tradeoffs.length > 0 && (
        <>
          <h3>Trade-offs</h3>
          <ul className="plain">
            {plan.tradeoffs.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </>
      )}
      {plan.unverifiableConstraints.length > 0 && (
        <div className="callout warn">
          <strong>Considered but not verifiable from the data:</strong> {plan.unverifiableConstraints.join("; ")}. Please check these yourself.
        </div>
      )}
      <h3>Assumptions</h3>
      <ul className="plain">
        {plan.assumptions.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
      <div className="callout info">{plan.notes.join(" ")}</div>
      <div className="actions">
        <button className="btn ghost small" type="button" onClick={onEdit}>
          Edit &amp; re-plan
        </button>
        <button
          className="btn ghost small"
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(planAsText(plan));
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Copied" : "Copy plan"}
        </button>
        <span className="hint" style={{ alignSelf: "center" }}>
          {plan.alternativesConsidered} valid option{plan.alternativesConsidered === 1 ? "" : "s"} considered
        </span>
      </div>
    </section>
  );
}
