import { useState } from "react";

// The agent paused to ask something. The user picks or types an answer, then it resumes.
export default function Questions({ question, onAnswer, loading }) {
  const [answers, setAnswers] = useState({});

  return (
    <div className="card highlight">
      <h2>A quick question</h2>
      {question.questions.map((q) => (
        <div key={q.field} className="question">
          <label>
            {q.question}
            <input value={answers[q.field] || ""} onChange={(e) => setAnswers({ ...answers, [q.field]: e.target.value })} />
          </label>
          <div className="options">
            {q.options.map((option) => (
              <button key={option} type="button" className="secondary small" onClick={() => setAnswers({ ...answers, [q.field]: option })}>
                {option}
              </button>
            ))}
          </div>
        </div>
      ))}
      <button onClick={() => onAnswer(answers)} disabled={loading}>Continue</button>
    </div>
  );
}
