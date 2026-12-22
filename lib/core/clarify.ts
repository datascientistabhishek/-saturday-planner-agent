import { MOCK_CITY_NAMES } from "@/data/mock";
import type { ClarifyQuestion, Preferences } from "@/lib/schemas";

/**
 * Tool: clarifyGate — deterministic rules decide whether to ask (max 2 questions, 1 round).
 * Questions are templated so asking never spends LLM quota.
 */
export function clarifyGate(prefs: Preferences, round: number): ClarifyQuestion[] {
  if (round >= 1) return [];
  const qs: ClarifyQuestion[] = [];
  if (!prefs.city || prefs.confidence.city === "low") {
    qs.push({ field: "city", question: "Which city are you spending Saturday in?", suggestions: MOCK_CITY_NAMES });
  }
  if (prefs.availableMinutes === null || prefs.confidence.time === "low") {
    qs.push({ field: "available_time", question: "Roughly how much time do you have?", suggestions: ["2 hours", "4 hours", "Afternoon (2–6pm)", "Full day"] });
  }
  if (prefs.interests.length === 0 && !prefs.mood.trim()) {
    qs.push({ field: "interests", question: "What sounds fun to you?", suggestions: ["Food", "Music", "Walks", "Art & museums", "Books"] });
  }
  if (prefs.budget === null && prefs.availableMinutes === null) {
    qs.push({ field: "budget", question: "What's your budget for the day?", suggestions: ["Free stuff only", "₹1000", "₹2000", "₹5000"] });
  }
  return qs.slice(0, 2);
}

/** Defaults applied after the single clarification round (or when the user skips). */
export function applyDefaults(prefs: Preferences, defaultBudget: number, currencyLabel: (n: number) => string): Preferences {
  const p = { ...prefs, assumptions: [...prefs.assumptions] };
  if (p.availableMinutes === null) {
    p.availableMinutes = 240;
    p.assumptions.push("Assumed you have about 4 hours.");
  }
  if (p.budget === null) {
    p.budget = defaultBudget;
    p.assumptions.push(`Assumed a moderate budget of ${currencyLabel(defaultBudget)}.`);
  }
  if (p.interests.length === 0) {
    p.interests = ["walks", "food"];
    p.assumptions.push("No interests given, so the plan mixes an easy walk with good food.");
  }
  return p;
}
