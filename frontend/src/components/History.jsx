import { useEffect, useState } from "react";
import { getHistory } from "../api.js";

// Recent plans saved in the database. Reloads whenever a new plan is made.
export default function History({ refreshKey }) {
  const [plans, setPlans] = useState([]);

  useEffect(() => {
    getHistory().then(setPlans).catch(() => setPlans([]));
  }, [refreshKey]);

  if (plans.length === 0) return null;
  return (
    <div className="card">
      <h2>Recent plans</h2>
      <ul>
        {plans.map((p) => (
          <li key={p.id}>
            {new Date(p.created_at).toLocaleString()} · {p.city} · {p.plan.stops.map((s) => s.name).join(" → ")}
          </li>
        ))}
      </ul>
    </div>
  );
}
