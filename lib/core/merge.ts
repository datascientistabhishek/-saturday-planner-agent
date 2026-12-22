import { INTERESTS, type Interest, type Preferences } from "@/lib/schemas";
import type { InterpretOutput } from "@/lib/llm/tasks";

/**
 * Merge rules for LLM interpretation into rule-based preferences:
 *  - the LLM may fill gaps and ADD interests/constraints;
 *  - it may never remove or weaken a constraint the rules found (diet, crowd, alcohol, ...);
 *  - explicit structured fields (high confidence) always win;
 *  - every value is re-validated (enums, ranges) before use.
 */
export function mergePreferences(rule: Preferences, llm: InterpretOutput): { prefs: Preferences; changes: string[] } {
  const p: Preferences = {
    ...rule,
    constraints: { ...rule.constraints },
    interests: [...rule.interests],
    unverifiableConstraints: [...rule.unverifiableConstraints],
    assumptions: [...rule.assumptions],
    confidence: { ...rule.confidence },
  };
  const changes: string[] = [];

  if (llm.city && rule.confidence.city !== "high") {
    const city = llm.city.trim().slice(0, 80);
    if (city && city.toLowerCase() !== (rule.city ?? "").toLowerCase()) {
      p.city = city;
      changes.push(`city → ${city}`);
    }
    p.confidence.city = llm.confidence.city === "low" ? "low" : "medium";
  }
  if (llm.budget !== null && rule.confidence.budget !== "high" && llm.budget >= 0 && llm.budget <= 10_000_000) {
    p.budget = Math.round(llm.budget);
    p.confidence.budget = llm.confidence.budget === "low" ? "low" : "medium";
    changes.push(`budget → ${p.budget}`);
  }
  if (llm.currency && !rule.currency && /^[A-Z]{3}$/.test(llm.currency)) p.currency = llm.currency;
  if (llm.available_minutes !== null && rule.confidence.time !== "high" && llm.available_minutes >= 30 && llm.available_minutes <= 720) {
    p.availableMinutes = Math.round(llm.available_minutes);
    p.confidence.time = llm.confidence.time === "low" ? "low" : "medium";
    changes.push(`time → ${p.availableMinutes} min`);
  }
  if (llm.start_time && /^([01]\d|2[0-3]):[0-5]\d$/.test(llm.start_time) && p.assumptions.some((a) => a.startsWith("Starting at"))) {
    p.startTime = llm.start_time;
    p.assumptions = p.assumptions.filter((a) => !a.startsWith("Starting at"));
    changes.push(`start → ${llm.start_time}`);
  }

  const added = llm.interests.filter((i): i is Interest => (INTERESTS as readonly string[]).includes(i) && !p.interests.includes(i as Interest));
  if (added.length) {
    p.interests.push(...added);
    changes.push(`+interests: ${added.join(", ")}`);
  }

  if (llm.energy && rule.source === "text") p.energy = llm.energy;
  else if (llm.energy && p.energy === "medium") p.energy = llm.energy;
  if (llm.social && p.social === "neutral") p.social = llm.social;
  if (p.constraints.avoidCrowds && p.social === "lively") p.social = "neutral";

  // Constraints: only ever tighten.
  const c = p.constraints;
  if (llm.diet === "vegan" && c.diet !== "vegan") (c.diet = "vegan"), changes.push("diet → vegan");
  else if (llm.diet === "vegetarian" && !c.diet) (c.diet = "vegetarian"), changes.push("diet → vegetarian");
  if (llm.avoid_crowds === true && !c.avoidCrowds) (c.avoidCrowds = true), changes.push("+avoid crowds");
  if (llm.avoid_alcohol === true && !c.avoidAlcohol) (c.avoidAlcohol = true), changes.push("+no alcohol");
  if (llm.wheelchair === true && !c.wheelchair) (c.wheelchair = true), changes.push("+wheelchair access");
  if (llm.indoor_only === true && !c.indoorOnly) (c.indoorOnly = true), changes.push("+indoor only");
  if (llm.kid_friendly === true && !c.kidFriendly) (c.kidFriendly = true), changes.push("+kid friendly");

  // The LLM may only ADD to the unverifiable list. A user-stated phrase the rules couldn't verify
  // stays visible even if the model claims to have "understood" it (models over-claim; e.g. "good
  // wifi" reported as understood although no field represents it).
  const others = llm.other_constraints.map((s) => s.trim().slice(0, 60)).filter(Boolean).slice(0, 5);
  const seen = new Set(p.unverifiableConstraints.map((u) => u.toLowerCase().trim()));
  p.unverifiableConstraints = [...p.unverifiableConstraints, ...others.filter((o) => !seen.has(o.toLowerCase()))].slice(0, 6);
  p.unrecognised = [];
  return { prefs: p, changes };
}
