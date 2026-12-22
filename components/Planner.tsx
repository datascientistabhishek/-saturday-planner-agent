"use client";
import { useEffect, useRef, useState } from "react";
import { streamPlan } from "@/lib/client/stream";
import type { ClarificationAnswers, ClarifyQuestion, FinalPlan, PlanRequest, TraceEvent } from "@/lib/schemas";
import { ClarifyCard } from "./ClarifyCard";
import { PlanCard } from "./PlanCard";
import { TraceTimeline } from "./TraceTimeline";

const INTEREST_CHIPS = ["food", "coffee", "music", "walks", "nature", "art", "history", "books", "shopping", "games", "movies"];
const CONSTRAINT_CHIPS = ["vegetarian", "vegan", "avoid crowded places", "no alcohol", "wheelchair accessible", "indoor only", "kid friendly"];
const EXAMPLE = {
  city: "Bangalore",
  budget: "2000",
  available_time: "4 hours",
  mood: "tired but wants to do something fun",
  interests: ["food", "music", "walks"],
  constraints: ["vegetarian", "avoid crowded places"],
};
const EXAMPLE_TEXT = "I'm in Mumbai, pretty tired after a long week but want something fun this afternoon. Budget around ₹1500, I love books, art and coffee. Vegetarian, and I'd rather avoid crowds.";

type Result =
  | { kind: "none" }
  | { kind: "plan"; plan: FinalPlan }
  | { kind: "clarify"; message: string; questions: ClarifyQuestion[] }
  | { kind: "failed"; message: string; suggestions: string[] }
  | { kind: "error"; message: string };

function toggle(list: string[], v: string) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}
function splitList(s: string): string[] {
  return s.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 10);
}

export function Planner() {
  const [tab, setTab] = useState<"structured" | "text">("structured");
  const [city, setCity] = useState("");
  const [budget, setBudget] = useState("");
  const [time, setTime] = useState("");
  const [mood, setMood] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [extraInterests, setExtraInterests] = useState("");
  const [constraints, setConstraints] = useState<string[]>([]);
  const [extraConstraints, setExtraConstraints] = useState("");
  const [freeText, setFreeText] = useState("");
  const [startTime, setStartTime] = useState("");
  const [groupSize, setGroupSize] = useState("");
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<TraceEvent[]>([]);
  const [result, setResult] = useState<Result>({ kind: "none" });
  const [ready, setReady] = useState(false); // true once React has hydrated
  const [formError, setFormError] = useState<string | null>(null);
  const lastRequest = useRef<PlanRequest | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const revealResult = () => {
    // On narrow screens the result sits below the form and trace; bring it into view.
    if (typeof window !== "undefined" && window.innerWidth < 860) setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  useEffect(() => {
    setReady(true);
    return () => abortRef.current?.abort();
  }, []);

  function buildRequest(): PlanRequest {
    const options: PlanRequest["options"] = {};
    if (startTime) options.start_time = startTime;
    const g = Number(groupSize);
    if (groupSize && Number.isInteger(g) && g >= 1 && g <= 10) options.group_size = g;
    if (tab === "text") return { input: { kind: "text", text: freeText.trim().slice(0, 1000) }, options };
    const b = budget.trim() === "" ? null : Number(budget);
    return {
      input: {
        kind: "structured",
        data: {
          city: city.trim(),
          budget: b !== null && Number.isFinite(b) && b >= 0 ? b : null,
          available_time: time.trim(),
          mood: mood.trim(),
          interests: [...new Set([...interests, ...splitList(extraInterests)])].slice(0, 10),
          constraints: [...new Set([...constraints, ...splitList(extraConstraints)])].slice(0, 10),
        },
      },
      options,
    };
  }

  async function submit(req: PlanRequest) {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    let timedOut = false;
    // The server always finishes within ~60 s; never leave the user waiting forever.
    const timer = setTimeout(() => {
      timedOut = true;
      ac.abort();
    }, 75_000);
    lastRequest.current = req;
    setRunning(true);
    setSteps([]);
    setResult({ kind: "none" });
    let terminal = false;
    try {
      for await (const e of streamPlan(req, ac.signal)) {
        if (e.type === "trace") {
          setSteps((prev) => {
            const i = prev.findIndex((p) => p.id === e.id);
            if (i === -1) return [...prev, e];
            const next = prev.slice();
            next[i] = e;
            return next;
          });
        } else {
          terminal = true;
          revealResult();
          if (e.type === "final") setResult({ kind: "plan", plan: e.plan });
          else if (e.type === "clarification") setResult({ kind: "clarify", message: e.message, questions: e.questions });
          else setResult({ kind: "failed", message: e.message, suggestions: e.suggestions });
        }
      }
      if (!terminal) setResult({ kind: "error", message: "The connection closed before the plan finished. Please retry." });
    } catch (err) {
      const e = err as Error;
      if (timedOut) setResult({ kind: "error", message: "This is taking too long — the server didn't finish in time. Please retry." });
      else if (e.name !== "AbortError")
        setResult({ kind: "error", message: e.message && e.message !== "Failed to fetch" ? e.message : "Couldn't reach the server — check your connection and retry." });
    } finally {
      clearTimeout(timer);
      if (abortRef.current === ac) setRunning(false);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (tab === "text" && !freeText.trim()) {
      setFormError("Tell me a little about your Saturday first.");
      return;
    }
    if (tab === "structured" && !city.trim() && !time.trim() && !mood.trim() && interests.length === 0 && !extraInterests.trim()) {
      setFormError("Fill in at least a city or a few details — or press “Use example”.");
      return;
    }
    if (tab === "structured" && budget.trim() !== "" && !(Number(budget) >= 0)) {
      setFormError("Budget must be a number (or leave it empty).");
      return;
    }
    void submit(buildRequest());
  }

  function fillExample() {
    if (tab === "text") {
      setFreeText(EXAMPLE_TEXT);
      return;
    }
    setCity(EXAMPLE.city);
    setBudget(EXAMPLE.budget);
    setTime(EXAMPLE.available_time);
    setMood(EXAMPLE.mood);
    setInterests(EXAMPLE.interests);
    setConstraints(EXAMPLE.constraints);
    setExtraInterests("");
    setExtraConstraints("");
  }

  function answerClarification(answers: ClarificationAnswers) {
    const base = lastRequest.current ?? buildRequest();
    void submit({ ...base, clarification: { round: 1, answers } });
  }

  return (
    <div className="grid">
      <div ref={formRef}>
        <form className="card" onSubmit={onSubmit} method="post" action="/" aria-labelledby="form-h" noValidate>
          <h2 id="form-h">Tell me about your Saturday</h2>
          <div className="tabs" role="tablist" aria-label="Input style">
            <button type="button" role="tab" aria-selected={tab === "structured"} onClick={() => setTab("structured")}>
              Form
            </button>
            <button type="button" role="tab" aria-selected={tab === "text"} onClick={() => setTab("text")}>
              Just describe it
            </button>
          </div>

          {tab === "structured" ? (
            <div role="tabpanel">
              <div className="row">
                <div>
                  <label htmlFor="city">City</label>
                  <input id="city" type="text" value={city} maxLength={80} placeholder="Bangalore" onChange={(e) => setCity(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="budget">Budget</label>
                  <input id="budget" type="number" inputMode="numeric" min={0} value={budget} placeholder="2000" onChange={(e) => setBudget(e.target.value)} />
                </div>
              </div>
              <label htmlFor="time">Available time</label>
              <input id="time" type="text" value={time} maxLength={80} placeholder="4 hours, or 2–6pm" onChange={(e) => setTime(e.target.value)} />
              <label htmlFor="mood">Mood</label>
              <input id="mood" type="text" value={mood} maxLength={300} placeholder="tired but wants to do something fun" onChange={(e) => setMood(e.target.value)} />
              <label id="int-l">Interests</label>
              <div className="chips" role="group" aria-labelledby="int-l">
                {INTEREST_CHIPS.map((i) => (
                  <button key={i} type="button" className="chip" aria-pressed={interests.includes(i)} onClick={() => setInterests(toggle(interests, i))}>
                    {i}
                  </button>
                ))}
              </div>
              <input aria-label="Other interests (comma separated)" style={{ marginTop: 6 }} type="text" value={extraInterests} maxLength={200} placeholder="Other interests, comma separated" onChange={(e) => setExtraInterests(e.target.value)} />
              <label id="con-l">Constraints</label>
              <div className="chips" role="group" aria-labelledby="con-l">
                {CONSTRAINT_CHIPS.map((c) => (
                  <button key={c} type="button" className="chip" aria-pressed={constraints.includes(c)} onClick={() => setConstraints(toggle(constraints, c))}>
                    {c}
                  </button>
                ))}
              </div>
              <input aria-label="Other constraints (comma separated)" style={{ marginTop: 6 }} type="text" value={extraConstraints} maxLength={200} placeholder="Anything else, comma separated" onChange={(e) => setExtraConstraints(e.target.value)} />
            </div>
          ) : (
            <div role="tabpanel">
              <label htmlFor="free">
                Describe your ideal Saturday <span className="hint">— city, time, budget, mood, what you like, what to avoid</span>
              </label>
              <textarea id="free" value={freeText} maxLength={1000} placeholder={EXAMPLE_TEXT} onChange={(e) => setFreeText(e.target.value)} />
            </div>
          )}

          <details className="opts">
            <summary>Options (start time, group size)</summary>
            <div className="row">
              <div>
                <label htmlFor="start">Start time</label>
                <input id="start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
              </div>
              <div>
                <label htmlFor="group">People</label>
                <input id="group" type="number" min={1} max={10} value={groupSize} placeholder="1" onChange={(e) => setGroupSize(e.target.value)} />
              </div>
            </div>
          </details>

          <div className="actions">
            <button className="btn primary" type="submit" disabled={running || !ready}>
              {!ready ? "Loading…" : running ? "Planning…" : "Plan my Saturday"}
            </button>
            <button className="btn ghost" type="button" onClick={fillExample} disabled={running || !ready}>
              Use example
            </button>
            {running && (
              <button className="btn ghost" type="button" onClick={() => abortRef.current?.abort()}>
                Cancel
              </button>
            )}
          </div>
          {formError && (
            <p className="callout bad" role="alert">
              {formError}
            </p>
          )}
          {!ready && (
            <p className="callout warn hydration-hint" role="status">
              The app's scripts haven't loaded yet. If this message stays, reload the page
              {" "}(for local development, open <code>http://localhost:3000</code>).
            </p>
          )}
        </form>
        <TraceTimeline steps={steps} running={running} />
      </div>

      <div aria-live="polite" ref={resultRef}>
        {result.kind === "none" && (
          <div className="card empty">
            {running ? (
              <>
                <strong>Planning your Saturday…</strong>Watch the agent's steps on the left.
              </>
            ) : (
              <>
                <strong>No plan yet</strong>Fill in the form (or press “Use example”) and I'll build a realistic plan, explain each stop, and show every step I take.
              </>
            )}
          </div>
        )}
        {result.kind === "plan" && <PlanCard plan={result.plan} onEdit={() => formRef.current?.scrollIntoView({ behavior: "smooth" })} />}
        {result.kind === "clarify" && <ClarifyCard message={result.message} questions={result.questions} onSubmit={answerClarification} busy={running} />}
        {result.kind === "failed" && (
          <section className="card" role="alert">
            <h2>I couldn't make a plan this time</h2>
            <p>{result.message}</p>
            <ul className="plain">
              {result.suggestions.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </section>
        )}
        {result.kind === "error" && (
          <section className="card" role="alert">
            <h2>Something went wrong</h2>
            <p>{result.message}</p>
            <div className="actions">
              <button className="btn primary" type="button" disabled={running} onClick={() => void submit(lastRequest.current ?? buildRequest())}>
                Retry
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
