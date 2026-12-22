import { Planner } from "@/components/Planner";

export default function Page() {
  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>Perfect Saturday Planner</h1>
          <p>A realistic plan that fits your budget, time, mood and limits, with a reason for every stop.</p>
        </div>
      </header>
      <noscript>
        <p className="callout bad">This planner needs JavaScript to stream the agent's steps. Please enable it and reload.</p>
      </noscript>
      <Planner />
      <footer className="attr">
        Place data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a> (ODbL), plus curated sample data.
        Costs and opening hours are estimates; please check them before you go. Planning, costs and safety checks always run on deterministic rules. A free-tier LLM, when available, only helps interpret your wording and personalise the explanations.
      </footer>
    </main>
  );
}
