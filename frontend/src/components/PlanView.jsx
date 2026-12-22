// The final plan: each stop with time, cost and "why it fits".
export default function PlanView({ plan }) {
  return (
    <div className="card">
      <h2>Your Saturday in {plan.city}</h2>
      <p className="badge">{plan.mode === "ai" ? "Explained by AI (Groq)" : "Rule-based explanations"} · data: {plan.data_source}</p>
      <p>{plan.summary}</p>
      <p className="totals">
        Total ≈ ₹{plan.cost.total} of ₹{plan.budget} (travel ₹{plan.cost.travel}) · {plan.minutes_used} of {plan.minutes_available} minutes
      </p>

      {plan.stops.map((stop) => (
        <div className="stop" key={stop.name}>
          <div className="travel">↓ {stop.travel.mode}, {stop.travel.km} km, ~{stop.travel.minutes} min</div>
          <h3>{stop.start}–{stop.end} · {stop.name}</h3>
          <p className="muted">
            {stop.category} · {stop.price === 0 ? "free" : `~₹${stop.price}`} · <a href={stop.map} target="_blank" rel="noreferrer">map</a>
          </p>
          <p><strong>Why it fits:</strong> {stop.why}</p>
        </div>
      ))}

      {plan.tradeoffs.length > 0 && (
        <>
          <h3>Trade-offs</h3>
          <ul>{plan.tradeoffs.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      )}
      <h3>Assumptions</h3>
      <ul>{plan.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
      <p className="muted small">Prices and opening hours are estimates; please check before you go.</p>
    </div>
  );
}
