// The final plan: each stop with time, cost, "why it fits" and the web source the agent used.
export default function PlanView({ plan }) {
  return (
    <div className="card">
      <h2>Your Saturday in {plan.city}</h2>
      <p className="badge">Planned by the AI agent · {plan.data_source}</p>
      <p>{plan.summary}</p>
      {plan.weather && <p className="muted">🌤 {plan.weather}</p>}
      <p className="totals">
        Total ≈ ₹{plan.cost.total}{plan.budget ? ` of ₹${plan.budget}` : ""} (travel ₹{plan.cost.travel}) · {plan.minutes_used} of {plan.minutes_available} minutes
      </p>

      {plan.stops.map((stop, i) => (
        <div className="stop" key={i}>
          {i > 0 && <div className="travel">↓ {stop.travel.mode}{stop.travel.km ? `, ${stop.travel.km} km` : ""}, ~{stop.travel.minutes} min</div>}
          <h3>{stop.start}–{stop.end} · {stop.name}</h3>
          <p className="muted">
            {stop.category} · {stop.price === 0 ? "free" : `~₹${stop.price} per person`} · <a href={stop.map} target="_blank" rel="noreferrer">map</a>
            {stop.source_url && <> · <a href={stop.source_url} target="_blank" rel="noreferrer">source</a></>}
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
      <p className="muted small">Found by live web search; prices and hours can change, so please check before you go.</p>
    </div>
  );
}
