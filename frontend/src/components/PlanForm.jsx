import { useState } from "react";

const EXAMPLE = {
  city: "Bangalore",
  budget: "2000",
  available_time: "4 hours",
  mood: "tired but wants to do something fun",
  interests: "food, music, walks",
  constraints: "vegetarian, avoid crowded places",
};
const EMPTY = { city: "", budget: "", available_time: "", mood: "", interests: "", constraints: "" };

// "a, b, c" -> ["a", "b", "c"]
const toList = (text) => text.split(",").map((s) => s.trim()).filter(Boolean);

export default function PlanForm({ onSubmit, loading }) {
  const [form, setForm] = useState(EMPTY);
  const [text, setText] = useState("");

  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  function submit(e) {
    e.preventDefault();
    onSubmit({
      city: form.city,
      budget: form.budget === "" ? null : Number(form.budget),
      available_time: form.available_time,
      mood: form.mood,
      interests: toList(form.interests),
      constraints: toList(form.constraints),
      text: text, // if filled, the agent reads this free text instead
    });
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Your Saturday</h2>
      <label>Place (any city or town) <input value={form.city} onChange={update("city")} placeholder="Bangalore, Leh, Udaipur…" /></label>
      <label>Budget (₹) <input type="number" min="0" value={form.budget} onChange={update("budget")} placeholder="2000" /></label>
      <label>Available time <input value={form.available_time} onChange={update("available_time")} placeholder="4 hours" /></label>
      <label>Mood <input value={form.mood} onChange={update("mood")} placeholder="tired but wants to do something fun" /></label>
      <label>Interests (comma separated) <input value={form.interests} onChange={update("interests")} placeholder="food, music, walks" /></label>
      <label>Constraints (comma separated) <input value={form.constraints} onChange={update("constraints")} placeholder="vegetarian, avoid crowded places" /></label>

      <p className="or">— or just describe it —</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Chill afternoon in Mumbai, ₹1500, I love books and coffee, vegetarian" />

      <div className="buttons">
        <button type="submit" disabled={loading}>{loading ? "Planning…" : "Plan my Saturday"}</button>
        <button type="button" className="secondary" onClick={() => { setForm(EXAMPLE); setText(""); }} disabled={loading}>Use example</button>
      </div>
    </form>
  );
}
