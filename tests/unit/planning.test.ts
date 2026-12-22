import { describe, expect, it } from "vitest";
import { costProfileFor } from "@/config/costs";
import { mockPlaces } from "@/data/mock";
import { parsePreferencesRuleBased } from "@/lib/core/parsePreferences";
import { fitDurations, planItineraries, scheduleItinerary, stopCost, travelLeg } from "@/lib/core/plan";
import { contextFor, hardConstraintViolation, rankCandidates } from "@/lib/core/rank";
import { validatePlan } from "@/lib/core/validate";
import { planningSaturday, toMinutes } from "@/lib/core/time";
import { structured } from "../helpers";

const day = planningSaturday(new Date(2026, 11, 22));
const INR = costProfileFor("in");

function setup(data: Record<string, unknown> = {}) {
  const { prefs } = parsePreferencesRuleBased(structured(data));
  const places = mockPlaces("bangalore");
  const ctx = contextFor(prefs, { lat: 12.9768, lon: 77.5901 }, "in", day, 6, prefs.budget ?? 1500, prefs.availableMinutes ?? 240);
  return { prefs, places, ctx };
}

describe("travel & cost", () => {
  it("walks short hops for free and rides longer ones", () => {
    const a = { lat: 12.9763, lon: 77.5929 };
    expect(travelLeg(a, { lat: 12.9766, lon: 77.5935 }, INR, 1)).toMatchObject({ mode: "walk", cost: 0 });
    const ride = travelLeg(a, { lat: 12.9507, lon: 77.5848 }, INR, 1);
    expect(ride.mode).toBe("auto/cab");
    expect(ride.cost).toBeGreaterThan(INR.rideBase);
    expect(travelLeg(a, { lat: 12.9507, lon: 77.5848 }, INR, 4).cost).toBe(ride.cost * 2); // two rides for 4 people
  });
  it("prices stops by tier and group size", () => {
    const sattvam = mockPlaces("bangalore").find((p) => p.name === "Sattvam")!;
    expect(stopCost(sattvam, INR, 2).cost).toBe(INR.food[2] * 2);
  });
});

describe("fitDurations", () => {
  it("shrinks toward minimums when time is tight and returns null when impossible", () => {
    const { places } = setup();
    const park = places.find((p) => p.category === "park")!;
    const cafe = places.find((p) => p.category === "cafe")!;
    const d = fitDurations([park, cafe], 20, 100, "medium")!;
    expect(d.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(80);
    expect(fitDurations([park, cafe], 20, 60, "medium")).toBeNull();
  });
});

describe("ranking & hard constraints", () => {
  it("excludes non-veg food, crowded places and closed venues", () => {
    const { prefs, places, ctx } = setup();
    const { candidates, excluded } = rankCandidates(places, prefs, ctx);
    for (const c of candidates) expect(hardConstraintViolation(c.place, prefs)).toBeNull();
    expect(candidates.some((c) => c.place.crowd === "high")).toBe(false);
    expect(excluded.crowded).toBeGreaterThan(0);
  });
  it("never lets alcohol through when the user asks for none", () => {
    const { prefs, places, ctx } = setup({ constraints: ["no alcohol"], interests: ["nightlife", "music"] });
    const { candidates } = rankCandidates(places, prefs, ctx);
    expect(candidates.some((c) => c.place.servesAlcohol)).toBe(false);
  });
});

describe("planItineraries", () => {
  it("returns feasible, validated itineraries for the assignment example", () => {
    const { prefs, places, ctx } = setup();
    const { candidates } = rankCandidates(places, prefs, ctx);
    const its = planItineraries(candidates, prefs, ctx, { budgetTolerancePct: 10, maxResults: 3 });
    expect(its.length).toBeGreaterThan(0);
    const ids = new Set(candidates.map((c) => c.place.id));
    for (const it of its) {
      expect(validatePlan(it, prefs, ctx, ids, { budgetTolerancePct: 10 })).toEqual([]);
      expect(it.minutesUsed).toBeLessThanOrEqual(240);
      expect(it.stops.length).toBeLessThanOrEqual(5);
      // the timeline is monotonic and consistent with travel
      let clock = ctx.startMin;
      for (const s of it.stops) {
        expect(toMinutes(s.start)).toBeGreaterThanOrEqual(clock + s.travel.minutes);
        clock = toMinutes(s.end);
      }
    }
    expect(its.some((it) => it.stops.some((s) => s.place.kind === "food"))).toBe(true);
  });
  it("only schedules venues while they are open", () => {
    const { prefs, places, ctx } = setup({ available_time: "1 hour" });
    const brahmins = places.find((p) => p.name === "Brahmin's Coffee Bar")!; // closed 12:00-15:00
    const late = { ...ctx, startMin: toMinutes("12:30"), windowMin: 60 };
    expect(scheduleItinerary([brahmins], prefs, late)).toBeNull();
  });
  it("plans free activities only when the budget is tiny", () => {
    const { prefs, places, ctx } = setup({ budget: 50 });
    const { candidates } = rankCandidates(places, prefs, { ...ctx, budget: 50 });
    const its = planItineraries(candidates, prefs, { ...ctx, budget: 50 }, { budgetTolerancePct: 10, maxResults: 3 });
    for (const it of its) expect(it.totalCost).toBeLessThanOrEqual(55);
  });
});

describe("validatePlan", () => {
  it("detects tampered itineraries", () => {
    const { prefs, places, ctx } = setup();
    const { candidates } = rankCandidates(places, prefs, ctx);
    const [it] = planItineraries(candidates, prefs, ctx, { budgetTolerancePct: 10, maxResults: 1 });
    const toit = places.find((p) => p.name === "Toit Brewpub")!;
    const tampered = { ...it!, stops: [{ ...it!.stops[0]!, place: toit }, ...it!.stops.slice(1)] };
    const v = validatePlan(tampered, prefs, ctx, new Set(candidates.map((c) => c.place.id)), { budgetTolerancePct: 10 });
    expect(v.map((x) => x.code)).toEqual(expect.arrayContaining(["unknown_place", "crowded"]));
    const pricey = { ...it!, totalCost: 99999, stops: it!.stops.map((s) => ({ ...s, cost: 5000 })) };
    expect(validatePlan(pricey, prefs, ctx, new Set(candidates.map((c) => c.place.id)), { budgetTolerancePct: 10 }).map((x) => x.code)).toContain("over_budget");
  });
});
