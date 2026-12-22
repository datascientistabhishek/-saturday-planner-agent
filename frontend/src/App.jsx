import { useState } from "react";
import { answerQuestions, startPlan } from "./api.js";
import PlanForm from "./components/PlanForm.jsx";
import Trace from "./components/Trace.jsx";
import Questions from "./components/Questions.jsx";
import PlanView from "./components/PlanView.jsx";
import History from "./components/History.jsx";

export default function App() {
  const [steps, setSteps] = useState([]);        // the agent's trace
  const [question, setQuestion] = useState(null); // clarifying question, if any
  const [plan, setPlan] = useState(null);         // final plan
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [lastRun, setLastRun] = useState(null);   // so "Try again" can repeat it

  // Handles every event the backend streams to us.
  function handleEvent(event) {
    if (event.type === "step") setSteps((old) => [...old, event]);
    if (event.type === "question") setQuestion(event);
    if (event.type === "result") setPlan(event.plan);
    if (event.type === "error") setError(event.message);
  }

  async function run(action) {
    setLastRun(() => action);
    setLoading(true);
    setError("");
    setPlan(null);
    setQuestion(null);
    try {
      await action();
    } catch (e) {
      setError(e.message || "Could not reach the server. Please try again.");
    }
    setLoading(false);
  }

  function onSubmit(request) {
    setSteps([]);
    run(() => startPlan(request, handleEvent));
  }

  function onAnswer(answers) {
    const threadId = question.thread_id;
    run(() => answerQuestions(threadId, answers, handleEvent));
  }

  return (
    <div className="page">
      <h1>Saturday Planner</h1>
      <p className="subtitle">Tell me about your day off and I'll plan it, explain every stop, and show each step I take.</p>

      <div className="columns">
        <div>
          <PlanForm onSubmit={onSubmit} loading={loading} />
          <Trace steps={steps} loading={loading} />
        </div>
        <div>
          {question && <Questions question={question} onAnswer={onAnswer} loading={loading} />}
          {error && (
            <div className="card error">
              <p>{error}</p>
              {lastRun && <button onClick={() => run(lastRun)} disabled={loading}>Try again</button>}
            </div>
          )}
          {plan && <PlanView plan={plan} />}
          {!plan && !question && !error && <div className="card muted">{loading ? "The agent is researching… (live web search, usually 20–60 s)" : "Your plan will appear here."}</div>}
          <History refreshKey={plan} />
        </div>
      </div>
    </div>
  );
}
