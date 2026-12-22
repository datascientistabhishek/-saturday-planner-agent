import { categoryOf } from "@/config/categories";
import { formatMoney, PLANNING, type CostProfile } from "@/config/costs";
import type { Itinerary, Leg, Place, Preferences, ScheduledStop } from "@/lib/schemas";
import { diversePool, type Candidate, type PlanContext } from "./rank";
import { fromMinutes, haversineKm, hoursState } from "./time";

/* ------------------------------------------------------------------ */
/* Tool: estimateCost (travel + stops)                                 */
/* ------------------------------------------------------------------ */

export function travelLeg(from: { lat: number; lon: number }, to: { lat: number; lon: number }, profile: CostProfile, groupSize: number): Leg {
  const straight = haversineKm(from, to);
  const roadKm = straight * PLANNING.roadFactor;
  if (straight <= PLANNING.walkMaxKm) {
    const minutes = Math.ceil((roadKm / PLANNING.walkSpeedKmh) * 60) + 5;
    return { km: round1(roadKm), minutes, mode: "walk", cost: 0 };
  }
  const rides = Math.ceil(groupSize / 3);
  const minutes = Math.ceil((roadKm / profile.citySpeedKmh) * 60) + PLANNING.legBufferMin;
  const cost = Math.round((profile.rideBase + profile.perKmRide * roadKm) * rides);
  return { km: round1(roadKm), minutes, mode: "auto/cab", cost };
}

export function stopCost(place: Place, profile: CostProfile, groupSize: number): { cost: number; basis: string } {
  const table = place.kind === "food" ? profile.food : profile.activity;
  const pp = table[place.priceTier];
  const tierName = ["free", "budget", "mid-range", "premium"][place.priceTier];
  if (pp === 0) return { cost: 0, basis: "Free entry (estimate)" };
  const basis = `Est. ${formatMoney(pp, profile.currency)} per person (${tierName})${groupSize > 1 ? ` × ${groupSize}` : ""}`;
  return { cost: pp * groupSize, basis };
}

export function estimateCost(stops: { cost: number; travel: Leg }[]): { total: number; travel: number } {
  const travel = stops.reduce((s, x) => s + x.travel.cost, 0);
  const total = stops.reduce((s, x) => s + x.cost + x.travel.cost, 0);
  return { total, travel };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/* ------------------------------------------------------------------ */
/* Tool: scheduleItinerary                                             */
/* ------------------------------------------------------------------ */

/**
 * Fits stay durations into the window: travel is fixed, stays flex between each category's
 * min and max. Low-energy users get breathing room instead of a packed day.
 * Returns null if even minimum stays do not fit.
 */
export function fitDurations(places: Place[], travelMinutes: number, windowMin: number, energy: Preferences["energy"]): number[] | null {
  const cfg = places.map((p) => categoryOf(p.category).durationMin);
  const avail = windowMin - travelMinutes;
  const minSum = cfg.reduce((s, c) => s + c.min, 0);
  if (minSum > avail) return null;
  const idealSum = cfg.reduce((s, c) => s + c.ideal, 0);
  if (idealSum >= avail) {
    // shrink proportionally toward min
    const f = (avail - minSum) / Math.max(1, idealSum - minSum);
    return cfg.map((c) => Math.floor(c.min + (c.ideal - c.min) * f));
  }
  const stretchCap = energy === "low" ? 0.5 : 1; // leave slack when tired
  const maxSum = cfg.reduce((s, c) => s + c.ideal + (c.max - c.ideal) * stretchCap, 0);
  const target = Math.min(avail, maxSum);
  const f = (target - idealSum) / Math.max(1, maxSum - idealSum);
  return cfg.map((c) => Math.floor(c.ideal + (c.max - c.ideal) * stretchCap * f));
}

function roundTo5(n: number) {
  return Math.floor(n / 5) * 5;
}

export function scheduleItinerary(places: Place[], prefs: Preferences, ctx: PlanContext): ScheduledStop[] | null {
  const legs: Leg[] = [];
  let prev = ctx.origin;
  for (const p of places) {
    legs.push(travelLeg(prev, p, ctx.profile, prefs.groupSize));
    prev = p;
  }
  if (legs.some((l, i) => i > 0 && l.km > PLANNING.maxLegKm * PLANNING.roadFactor)) return null;
  const travelMinutes = legs.reduce((s, l) => s + l.minutes, 0);
  const durations = fitDurations(places, travelMinutes, ctx.windowMin, prefs.energy);
  if (!durations) return null;

  const stops: ScheduledStop[] = [];
  let clock = ctx.startMin;
  for (let i = 0; i < places.length; i++) {
    const place = places[i]!;
    const leg = legs[i]!;
    clock += leg.minutes;
    const start = roundTo5(clock + 4); // round up to the next 5 minutes
    const duration = Math.max(categoryOf(place.category).durationMin.min, durations[i]! - (start - clock));
    const end = start + duration;
    const hs = hoursState(place.openingHours, ctx.day, start, end, ctx.countryCode);
    if (hs === "closed") return null;
    const { cost, basis } = stopCost(place, ctx.profile, prefs.groupSize);
    const badges: string[] = [];
    if (hs === "unknown") badges.push("Hours unverified");
    if (prefs.constraints.diet && place.kind === "food" && place.vegetarian === "likely") badges.push("Veg options likely — confirm");
    if (prefs.constraints.diet === "vegan" && place.kind === "food" && place.vegan !== "only" && place.vegan !== "yes") badges.push("Ask for vegan options");
    if (prefs.constraints.wheelchair && place.wheelchair !== "yes") badges.push("Accessibility unverified");
    if (place.crowd === "high") badges.push("Can get busy");
    stops.push({ place, start: fromMinutes(start), end: fromMinutes(end), durationMin: duration, cost, costBasis: basis, travel: leg, badges, fit: [] });
    clock = end;
  }
  if (clock - ctx.startMin > ctx.windowMin) return null;
  return stops;
}

/* ------------------------------------------------------------------ */
/* Tool: planItineraries (bounded search)                              */
/* ------------------------------------------------------------------ */

export interface PlannerOptions {
  budgetTolerancePct: number;
  maxResults: number;
}

type Slot = "A" | "F";

export function stopCountFor(prefs: Preferences, windowMin: number): number {
  const per = prefs.energy === "low" ? 95 : prefs.energy === "high" ? 65 : 80;
  return Math.max(1, Math.min(PLANNING.maxStops, Math.round(windowMin / per)));
}

export function patternsFor(n: number, prefs: Preferences, hasFood: boolean, hasActivity: boolean, windowMin: number): Slot[][] {
  const foodie = prefs.interests.includes("food") || prefs.interests.includes("coffee");
  const wantsFood = hasFood && (foodie || windowMin >= 100);
  if (!hasActivity) return hasFood ? [Array(Math.min(n, 2)).fill("F") as Slot[]] : [];
  if (!wantsFood) return [Array(n).fill("A") as Slot[]];
  switch (n) {
    case 1:
      return foodie ? [["F"], ["A"]] : [["A"], ["F"]];
    case 2:
      return [["A", "F"], ["F", "A"]];
    case 3:
      return [["A", "F", "A"], ["A", "A", "F"]];
    case 4:
      return foodie ? [["A", "F", "A", "F"], ["A", "F", "A", "A"]] : [["A", "F", "A", "A"], ["A", "A", "F", "A"]];
    default:
      return foodie ? [["A", "F", "A", "A", "F"], ["A", "A", "F", "A", "F"]] : [["A", "A", "F", "A", "A"], ["A", "F", "A", "A", "A"]];
  }
}

const MAX_EXPANSIONS = 60_000;

export function planItineraries(candidates: Candidate[], prefs: Preferences, ctx: PlanContext, opts: PlannerOptions): Itinerary[] {
  const acts = diversePool(candidates, "activity", 8);
  const food = diversePool(candidates, "food", 6);
  const byId = new Map(candidates.map((c) => [c.place.id, c]));
  const maxBudget = ctx.budget * (1 + opts.budgetTolerancePct / 100);
  const results: Itinerary[] = [];
  let expansions = 0;

  for (let n = stopCountFor(prefs, ctx.windowMin); n >= 1 && results.length === 0; n--) {
    for (const pattern of patternsFor(n, prefs, food.length > 0, acts.length > 0, ctx.windowMin)) {
      const chosen: Candidate[] = [];
      const dfs = (i: number, prevCost: number) => {
        if (++expansions > MAX_EXPANSIONS) return;
        if (i === pattern.length) {
          const it = evaluate(chosen.map((c) => c.place), prefs, ctx, byId, maxBudget);
          if (it) results.push(it);
          return;
        }
        const pool = pattern[i] === "A" ? acts : food;
        for (const cand of pool) {
          if (chosen.some((c) => c.place.id === cand.place.id)) continue;
          const last = chosen[chosen.length - 1];
          if (last && last.place.category === cand.place.category) continue;
          if (last && haversineKm(last.place, cand.place) > PLANNING.maxLegKm) continue;
          const cost = prevCost + cand.score.perPersonCost * prefs.groupSize;
          if (cost > maxBudget) continue;
          chosen.push(cand);
          dfs(i + 1, cost);
          chosen.pop();
        }
      };
      dfs(0, 0);
    }
  }

  results.sort((a, b) => b.score - a.score);
  // keep distinct alternatives (each differs from the others by at least one place)
  const distinct: Itinerary[] = [];
  for (const r of results) {
    const key = r.stops.map((s) => s.place.id).sort().join("|");
    if (distinct.some((d) => d.stops.map((s) => s.place.id).sort().join("|") === key)) continue;
    distinct.push(r);
    if (distinct.length >= opts.maxResults) break;
  }
  return distinct;
}

function evaluate(places: Place[], prefs: Preferences, ctx: PlanContext, byId: Map<string, Candidate>, maxBudget: number): Itinerary | null {
  const stops = scheduleItinerary(places, prefs, ctx);
  if (!stops) return null;
  const { total, travel } = estimateCost(stops);
  if (total > maxBudget) return null;
  const covered = new Set(stops.flatMap((s) => s.place.interests.filter((i) => prefs.interests.includes(i))));
  const travelMin = stops.reduce((s, x) => s + x.travel.minutes, 0);
  const overBudgetPct = total > ctx.budget ? Math.round(((total - ctx.budget) / Math.max(1, ctx.budget)) * 100) : 0;
  const unknownHours = stops.filter((s) => s.badges.includes("Hours unverified")).length;
  const placeScore = stops.reduce((s, x) => s + (byId.get(x.place.id)?.score.total ?? 0), 0) / stops.length;
  const usedMin = toEnd(stops) - ctx.startMin;
  const utilisation = Math.min(1, usedMin / ctx.windowMin);
  const score =
    placeScore * 2 +
    covered.size * 1.5 +
    stops.length * 0.4 +
    utilisation * 1.5 -
    travelMin * 0.03 -
    overBudgetPct * 0.15 -
    unknownHours * 0.3;

  return {
    stops,
    totalCost: total,
    travelCost: travel,
    minutesUsed: usedMin,
    endTime: stops[stops.length - 1]!.end,
    score,
    overBudgetPct,
    tradeoffs: [],
  };
}

function toEnd(stops: ScheduledStop[]): number {
  const last = stops[stops.length - 1]!;
  const [h, m] = last.end.split(":").map(Number);
  let end = (h ?? 0) * 60 + (m ?? 0);
  const [sh] = stops[0]!.start.split(":").map(Number);
  if (end < (sh ?? 0) * 60) end += 1440; // crossed midnight
  return end;
}
