import { categoryOf } from "@/config/categories";
import { formatMoney } from "@/config/costs";
import type { Itinerary, Preferences } from "@/lib/schemas";
import type { Candidate, PlanContext } from "./rank";

/**
 * Tool: templateExplanations — deterministic "why this fits you" text built only from the
 * score breakdown and place data. Always available, so explanations never depend on an LLM.
 */

const INTEREST_WORDS: Record<string, string> = {
  food: "food", coffee: "coffee", music: "music", walks: "walks", nature: "the outdoors", art: "art",
  history: "history", books: "books", shopping: "browsing markets", culture: "culture", games: "games",
  fitness: "staying active", nightlife: "nightlife", movies: "films",
};

function list(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

export function templateWhy(it: Itinerary, index: number, prefs: Preferences, byId: Map<string, Candidate>): string {
  const stop = it.stops[index]!;
  const p = stop.place;
  const cand = byId.get(p.id);
  const parts: string[] = [];

  if (p.note) parts.push(`${p.note}.`);

  const matched = (cand?.score.matchedInterests ?? p.interests.filter((i) => prefs.interests.includes(i))).map((i) => INTEREST_WORDS[i] ?? i);
  if (matched.length) parts.push(`Matches your interest in ${list(matched)}.`);

  const pick = (variants: string[]) => variants[index % variants.length]!;
  if (prefs.energy === "low" && p.energy === "low")
    parts.push(pick(["Low effort and unhurried — easy on a tired day.", "You can take this at your own pace; nothing strenuous.", "Gentle enough that you won't feel drained afterwards."]));
  else if (prefs.energy === "high" && p.energy !== "low") parts.push(pick(["Keeps the energy up, as you wanted.", "Plenty going on to match your energy."]));

  if (prefs.constraints.avoidCrowds) {
    if (p.crowd === "low") parts.push(pick(["Usually calm, so you skip the crowds.", "Rarely packed, even on a Saturday.", "A quieter spot, in line with avoiding crowds."]));
    else if (p.crowd === "medium") parts.push(pick(["Moderately busy; quieter at the planned time.", "Can have a few people around, but rarely a crush."]));
  }
  if (prefs.constraints.diet && p.kind === "food") {
    const d = prefs.constraints.diet;
    if (p.vegetarian === "only") parts.push(`Fully vegetarian kitchen${d === "vegan" ? " — ask for dairy-free dishes" : ""}.`);
    else if (p.vegetarian === "yes") parts.push("Has clear vegetarian options.");
    else if (p.vegetarian === "likely") parts.push("Vegetarian options are likely here — confirm when ordering.");
  }
  if (stop.cost === 0) parts.push("Free, which leaves room in the budget.");

  if (index === 0 && it.stops.length > 1) parts.push("A gentle way to start.");
  else if (p.kind === "food" && index > 0 && index < it.stops.length - 1) parts.push("Placed mid-plan as a recharge break.");
  else if (index === it.stops.length - 1 && it.stops.length > 1) parts.push("A relaxed way to wrap up.");

  if (!parts.length) parts.push(`A well-rated ${categoryOf(p.category).label.toLowerCase()} close to your other stops.`);
  return parts.join(" ");
}

export function templateSummary(it: Itinerary, prefs: Preferences, city: string): string {
  const kinds = it.stops.map((s) => categoryOf(s.place.category).label.toLowerCase());
  const pace = prefs.energy === "low" ? "an unhurried" : prefs.energy === "high" ? "a lively" : "a balanced";
  return `${pace[0]!.toUpperCase()}${pace.slice(1)} Saturday in ${city}: ${list(kinds)}, with travel kept short.`;
}

/** Deterministic trade-off statements (facts computed in code). */
export function computeTradeoffs(it: Itinerary, prefs: Preferences, ctx: PlanContext, alternatives: Itinerary[]): string[] {
  const t: string[] = [];
  if (it.overBudgetPct > 0) {
    const within = alternatives.find((a) => a.overBudgetPct === 0);
    t.push(
      `About ${it.overBudgetPct}% over your budget (${formatMoney(it.totalCost, ctx.profile.currency)} vs ${formatMoney(ctx.budget, ctx.profile.currency)}), because it fits your interests and mood better${within ? "; a within-budget alternative was also found" : ""}.`,
    );
  }
  const unknown = it.stops.filter((s) => s.badges.includes("Hours unverified")).map((s) => s.place.name);
  if (unknown.length) t.push(`Opening hours aren't listed for ${list(unknown)} — check before you go.`);
  const likely = it.stops.filter((s) => s.badges.includes("Veg options likely — confirm")).map((s) => s.place.name);
  if (likely.length) t.push(`${list(likely)} isn't tagged as vegetarian in the data; veg options are likely but not guaranteed.`);
  const busy = it.stops.filter((s) => s.place.crowd === "high").map((s) => s.place.name);
  if (busy.length && !prefs.constraints.avoidCrowds) t.push(`${list(busy)} can get busy on Saturdays.`);
  const longLeg = it.stops.find((s, i) => i > 0 && s.travel.km > 5);
  if (longLeg) t.push(`The ride to ${longLeg.place.name} is longer (~${Math.round(longLeg.travel.km)} km) but it's one of your best matches.`);
  const slack = ctx.windowMin - it.minutesUsed;
  if (slack >= 30) t.push(`Leaves about ${slack} minutes free, so the day doesn't feel rushed.`);
  return t;
}
