import { PLANNING } from "@/config/costs";
import type { Itinerary, Place, Preferences } from "@/lib/schemas";
import { planItineraries } from "./plan";
import { rankCandidates, type PlanContext } from "./rank";

/**
 * Tool: composeFallbackPlan — used when the normal search finds no feasible itinerary.
 * Relaxes soft preferences in a fixed, explainable order and NEVER relaxes stated hard
 * constraints (diet, alcohol, accessibility, indoor, kids). Each relaxation is reported.
 */
export interface FallbackResult {
  itineraries: Itinerary[];
  relaxations: string[];
  candidatesCount: number;
  candidateIds: Set<string>;
  relax: { allowCrowded: boolean };
  budgetTolerancePct: number;
}

export function composeFallbackPlan(places: Place[], prefs: Preferences, ctx: PlanContext): FallbackResult {
  const relaxations: string[] = [];
  const steps: { label: string; ctx: PlanContext; allowCrowded: boolean; tolerance: number }[] = [];

  // 1. Distance: wider area (the orchestrator has already fetched the expanded radius).
  const wide = { ...ctx, radiusKm: ctx.radiusKm * 1.6 };
  steps.push({ label: "Looked further afield than usual to find options.", ctx: wide, allowCrowded: false, tolerance: PLANNING.budgetTolerancePct });
  // 2. Crowds: allow busier places (soft preference) — only if the user asked to avoid them.
  if (prefs.constraints.avoidCrowds)
    steps.push({ label: "Included places that can get busy — go early to beat the crowds.", ctx: wide, allowCrowded: true, tolerance: PLANNING.budgetTolerancePct });
  // 3. Price: allow up to 25% over budget, clearly flagged.
  steps.push({ label: "Allowed going up to 25% over budget, flagged in the plan.", ctx: wide, allowCrowded: prefs.constraints.avoidCrowds, tolerance: 25 });

  for (const step of steps) {
    relaxations.push(step.label);
    const { candidates } = rankCandidates(places, prefs, step.ctx, { allowCrowded: step.allowCrowded });
    const its = planItineraries(candidates, prefs, step.ctx, { budgetTolerancePct: step.tolerance, maxResults: 3 });
    if (its.length) {
      return {
        itineraries: its,
        relaxations,
        candidatesCount: candidates.length,
        candidateIds: new Set(candidates.map((c) => c.place.id)),
        relax: { allowCrowded: step.allowCrowded },
        budgetTolerancePct: step.tolerance,
      };
    }
  }

  // 4. Minimal plan: the single best free activity that fits (e.g. a walk in a park).
  const freePrefs: Preferences = { ...prefs, interests: prefs.interests.length ? prefs.interests : ["walks"] };
  const { candidates } = rankCandidates(places, freePrefs, wide, { allowCrowded: prefs.constraints.avoidCrowds });
  const free = candidates.filter((c) => c.place.priceTier === 0);
  const its = planItineraries(free, freePrefs, { ...wide }, { budgetTolerancePct: 0, maxResults: 1 });
  const minimalRelaxations = steps.filter((s) => s.tolerance === PLANNING.budgetTolerancePct).map((s) => s.label);
  if (its.length) minimalRelaxations.push("Kept it to a simple free outing — the only option that fits everything you asked for.");
  return {
    itineraries: its,
    relaxations: its.length ? minimalRelaxations : relaxations,
    candidatesCount: free.length,
    candidateIds: new Set(free.map((c) => c.place.id)),
    relax: { allowCrowded: prefs.constraints.avoidCrowds },
    budgetTolerancePct: 0,
  };
}
