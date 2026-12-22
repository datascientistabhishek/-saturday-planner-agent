import { costProfileFor, type CostProfile } from "@/config/costs";
import type { Place, Preferences } from "@/lib/schemas";
import { haversineKm, opensWithin, toMinutes } from "./time";

export interface PlanContext {
  origin: { lat: number; lon: number };
  countryCode: string;
  profile: CostProfile;
  day: Date;
  startMin: number;
  windowMin: number;
  budget: number;
  radiusKm: number;
}

export interface Relaxations {
  allowCrowded: boolean;
}

export interface ScoreBreakdown {
  interest: number;
  mood: number;
  constraintFit: number;
  price: number;
  distance: number;
  hours: number;
  total: number;
  matchedInterests: string[];
  hoursState: "open" | "closed" | "unknown";
  distanceKm: number;
  perPersonCost: number;
}

export interface Candidate {
  place: Place;
  score: ScoreBreakdown;
}

export type ExclusionReason =
  | "diet"
  | "crowded"
  | "alcohol"
  | "wheelchair"
  | "indoor"
  | "kids"
  | "closed"
  | "too_far"
  | "too_expensive";

export function perPersonCost(place: Place, profile: CostProfile): number {
  return (place.kind === "food" ? profile.food : profile.activity)[place.priceTier];
}

/** Hard-constraint check shared by the ranker, planner and validator (single source of truth). */
export function hardConstraintViolation(place: Place, prefs: Preferences, relax: Relaxations = { allowCrowded: false }): ExclusionReason | null {
  const c = prefs.constraints;
  if (c.diet && (place.kind === "food" || place.category === "bar" || place.category === "music_venue")) {
    if (place.kind === "food" || place.vegetarian !== "unknown") {
      if (c.diet === "vegetarian" && !["only", "yes", "likely"].includes(place.vegetarian)) return "diet";
      if (c.diet === "vegan" && !(["only", "yes"].includes(place.vegan) || place.vegetarian === "only")) return "diet";
    }
  }
  if (c.avoidCrowds && place.crowd === "high" && !relax.allowCrowded) return "crowded";
  if (c.avoidAlcohol && place.servesAlcohol) return "alcohol";
  if (c.wheelchair && place.wheelchair === "no") return "wheelchair";
  if (c.indoorOnly && place.indoor === false) return "indoor";
  if (c.kidFriendly && place.kidFriendly === false) return "kids";
  return null;
}

export function contextFor(prefs: Preferences, origin: { lat: number; lon: number }, countryCode: string, day: Date, radiusKm: number, budget: number, windowMin: number): PlanContext {
  return {
    origin,
    countryCode,
    profile: costProfileFor(countryCode),
    day,
    startMin: toMinutes(prefs.startTime),
    windowMin,
    budget,
    radiusKm,
  };
}

const ENERGY_FIT: Record<string, Record<string, number>> = {
  low: { low: 1, medium: 0.5, high: 0 },
  medium: { low: 0.7, medium: 1, high: 0.6 },
  high: { low: 0.3, medium: 0.6, high: 1 },
};
const SOCIAL_FIT: Record<string, Record<string, number>> = {
  quiet: { low: 1, medium: 0.6, high: 0.2 },
  neutral: { low: 0.8, medium: 1, high: 0.7 },
  lively: { low: 0.4, medium: 0.8, high: 1 },
};

/** Tool: rankCandidates — filters by hard constraints and scores with an explainable breakdown. */
export function rankCandidates(
  places: Place[],
  prefs: Preferences,
  ctx: PlanContext,
  relax: Relaxations = { allowCrowded: false },
): { candidates: Candidate[]; excluded: Record<ExclusionReason, number> } {
  const excluded = { diet: 0, crowded: 0, alcohol: 0, wheelchair: 0, indoor: 0, kids: 0, closed: 0, too_far: 0, too_expensive: 0 };
  const candidates: Candidate[] = [];
  const endMin = ctx.startMin + ctx.windowMin;

  for (const place of places) {
    const violation = hardConstraintViolation(place, prefs, relax);
    if (violation) {
      excluded[violation]++;
      continue;
    }
    const distanceKm = haversineKm(ctx.origin, place);
    if (distanceKm > ctx.radiusKm * 1.3) {
      excluded.too_far++;
      continue;
    }
    const pp = perPersonCost(place, ctx.profile);
    if (pp * prefs.groupSize > ctx.budget) {
      excluded.too_expensive++;
      continue;
    }
    const hs = opensWithin(place.openingHours, ctx.day, ctx.startMin, endMin, ctx.countryCode);
    if (hs === "closed") {
      excluded.closed++;
      continue;
    }

    const matched = place.interests.filter((i) => prefs.interests.includes(i));
    const interest = prefs.interests.length === 0 ? 0.5 : matched.length === 0 ? 0 : Math.min(1.3, 0.8 + 0.25 * matched.length);
    const mood = 0.65 * ENERGY_FIT[prefs.energy]![place.energy]! + 0.35 * SOCIAL_FIT[prefs.social]![place.crowd]!;
    const dietFit =
      prefs.constraints.diet && place.kind === "food"
        ? { only: 1, yes: 0.8, likely: 0.5, unknown: 0, no: 0 }[place.vegetarian]
        : 0.7;
    const crowdFit = prefs.constraints.avoidCrowds ? { low: 1, medium: 0.5, high: 0 }[place.crowd] : 0.7;
    const constraintFit = (dietFit + crowdFit) / 2;
    const share = ctx.budget / 3 / Math.max(1, prefs.groupSize);
    const price = pp <= share ? 1 : Math.max(0, 1 - (pp - share) / Math.max(1, share));
    const distance = Math.max(0, 1 - distanceKm / Math.max(1, ctx.radiusKm));
    const hours = hs === "open" ? 1 : 0.55;
    const total = 3 * interest + 2 * mood + 1.5 * constraintFit + 1 * price + 1 * distance + 0.8 * hours;

    candidates.push({
      place,
      score: { interest, mood, constraintFit, price, distance, hours, total, matchedInterests: matched, hoursState: hs, distanceKm, perPersonCost: pp },
    });
  }
  candidates.sort((a, b) => b.score.total - a.score.total);
  return { candidates, excluded };
}

/** Keeps the strongest few per category so the planner sees variety, not 8 parks. */
export function diversePool(candidates: Candidate[], kind: Place["kind"], size: number, perCategory = 2): Candidate[] {
  const out: Candidate[] = [];
  const perCat = new Map<string, number>();
  for (const c of candidates) {
    if (c.place.kind !== kind) continue;
    const n = perCat.get(c.place.category) ?? 0;
    if (n >= perCategory) continue;
    perCat.set(c.place.category, n + 1);
    out.push(c);
    if (out.length >= size) break;
  }
  return out;
}
