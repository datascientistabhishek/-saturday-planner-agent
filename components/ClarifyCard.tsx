"use client";
import { useState } from "react";
import type { ClarificationAnswers, ClarifyQuestion } from "@/lib/schemas";

export function ClarifyCard({ message, questions, onSubmit, busy }: { message: string; questions: ClarifyQuestion[]; onSubmit: (a: ClarificationAnswers) => void; busy: boolean }) {
  const [answers, setAnswers] = useState<ClarificationAnswers>({});
  return (
    <section className="card" aria-labelledby="clarify-h">
      <h2 id="clarify-h">Quick check</h2>
      <p>{message}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(answers);
        }}
      >
        {questions.map((q) => (
          <div key={q.field}>
            <label htmlFor={`q-${q.field}`}>{q.question}</label>
            <input
              id={`q-${q.field}`}
              type="text"
              value={answers[q.field] ?? ""}
              maxLength={80}
              onChange={(e) => setAnswers({ ...answers, [q.field]: e.target.value })}
            />
            <div className="chips">
              {q.suggestions.map((s) => (
                <button type="button" key={s} className="chip" aria-pressed={answers[q.field] === s} onClick={() => setAnswers({ ...answers, [q.field]: s })}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ))}
        <div className="actions">
          <button className="btn primary" type="submit" disabled={busy}>
            Plan my Saturday
          </button>
          <button className="btn ghost" type="button" disabled={busy} onClick={() => onSubmit({})}>
            Skip — use sensible defaults
          </button>
        </div>
      </form>
    </section>
  );
}
