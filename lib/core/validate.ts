import { PLANNING } from "@/config/costs";
import type { Itinerary, Preferences, Violation } from "@/lib/schemas";
import { hardConstraintViolation, type PlanContext, type Relaxations } from "./rank";
import { hoursState, toMinutes } from "./time";

/**
 * Tool: validatePlan — an independent re-check of a finished itinerary. The planner is
 * designed to only emit feasible plans; this is defence in depth and the final authority
 * (including over anything an LLM wrote).
 */
export function validatePlan(
  it: Itinerary,
  prefs: Preferences,
  ctx: PlanContext,
  knownPlaceIds: Set<string>,
  opts: { budgetTolerancePct: number; relax?: Relaxations; whys?: string[] },
): Violation[] {
  const v: Violation[] = [];
  const seen = new Set<string>();
  if (it.stops.length > PLANNING.maxStops) v.push({ code: "too_many_stops", count: it.stops.length });

  it.stops.forEach((s, i) => {
    const id = s.place.id;
    if (!knownPlaceIds.has(id)) v.push({ code: "unknown_place", placeId: id });
    if (seen.has(id)) v.push({ code: "duplicate_place", placeId: id });
    seen.add(id);
    const hard = hardConstraintViolation(s.place, prefs, opts.relax);
    if (hard === "diet" && prefs.constraints.diet) v.push({ code: "diet", placeId: id, diet: prefs.constraints.diet });
    if (hard === "crowded") v.push({ code: "crowded", placeId: id });
    if (hard === "alcohol") v.push({ code: "alcohol", placeId: id });
    if (hard === "indoor") v.push({ code: "indoor", placeId: id });
    if (hard === "wheelchair") v.push({ code: "wheelchair", placeId: id });
    let start = toMinutes(s.start);
    if (start < ctx.startMin - 60) start += 1440;
    if (hoursState(s.place.openingHours, ctx.day, start, start + s.durationMin, ctx.countryCode) === "closed")
      v.push({ code: "closed", placeId: id, at: s.start });
    if (i > 0 && s.travel.km > PLANNING.maxLegKm * PLANNING.roadFactor) v.push({ code: "long_leg", placeId: id, km: s.travel.km });
    if (opts.whys && !(opts.whys[i] ?? "").trim()) v.push({ code: "missing_why", placeId: id });
  });

  const recomputedTotal = it.stops.reduce((sum, s) => sum + s.cost + s.travel.cost, 0);
  const limit = ctx.budget * (1 + opts.budgetTolerancePct / 100);
  if (recomputedTotal > limit + 0.5) v.push({ code: "over_budget", total: recomputedTotal, budget: ctx.budget });
  else if (recomputedTotal > ctx.budget + 0.5 && it.overBudgetPct === 0) v.push({ code: "over_budget", total: recomputedTotal, budget: ctx.budget });

  const used = it.stops.length ? endMinute(it, ctx.startMin) - ctx.startMin : 0;
  if (used > ctx.windowMin) v.push({ code: "over_time", minutesUsed: used, minutesAvailable: ctx.windowMin });
  return v;
}

function endMinute(it: Itinerary, startMin: number): number {
  const last = it.stops[it.stops.length - 1]!;
  let end = toMinutes(last.end);
  if (end < startMin) end += 1440;
  return end;
}

export function describeViolation(v: Violation): string {
  switch (v.code) {
    case "unknown_place": return `unknown place ${v.placeId}`;
    case "over_time": return `uses ${v.minutesUsed} of ${v.minutesAvailable} minutes`;
    case "over_budget": return `costs ${Math.round(v.total)} vs budget ${v.budget}`;
    case "diet": return `${v.placeId} is not ${v.diet}-friendly`;
    case "crowded": return `${v.placeId} is usually crowded`;
    case "alcohol": return `${v.placeId} serves alcohol`;
    case "indoor": return `${v.placeId} is outdoors`;
    case "wheelchair": return `${v.placeId} is not wheelchair accessible`;
    case "closed": return `${v.placeId} closed at ${v.at}`;
    case "long_leg": return `${v.km} km leg to ${v.placeId}`;
    case "too_many_stops": return `${v.count} stops`;
    case "duplicate_place": return `duplicate ${v.placeId}`;
    case "missing_why": return `missing explanation for ${v.placeId}`;
  }
}
