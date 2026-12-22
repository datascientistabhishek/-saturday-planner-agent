// Shows each step the agent took, as it happens (the "trace").
export default function Trace({ steps, loading }) {
  if (steps.length === 0) return null;
  return (
    <div className="card">
      <h2>What the agent did</h2>
      <ol className="trace">
        {steps.map((step, i) => (
          <li key={i}>
            <strong>{step.step}</strong> <span className="source">({step.source})</span>
            <div className="detail">{step.detail}</div>
          </li>
        ))}
        {loading && <li className="muted">working…</li>}
      </ol>
    </div>
  );
}
