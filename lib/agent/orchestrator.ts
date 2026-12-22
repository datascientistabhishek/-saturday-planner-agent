import { categoryOf } from "@/config/categories";
import { costProfileFor, formatMoney, PLANNING } from "@/config/costs";
import { applyDefaults, clarifyGate } from "@/lib/core/clarify";
import { computeTradeoffs, templateSummary, templateWhy } from "@/lib/core/explain";
import { factCheckProse } from "@/lib/core/factCheck";
import { composeFallbackPlan } from "@/lib/core/fallback";
import { mergePreferences } from "@/lib/core/merge";
import { parsePreferencesRuleBased } from "@/lib/core/parsePreferences";
import { planItineraries } from "@/lib/core/plan";
import { contextFor, rankCandidates, type Candidate, type PlanContext, type Relaxations } from "@/lib/core/rank";
import { planningSaturday, saturdayLabel } from "@/lib/core/time";
import { describeViolation, validatePlan } from "@/lib/core/validate";
import { gatherPlaces, geocodeCity, type GatherResult } from "@/lib/places";
import type { LLMGateway } from "@/lib/llm/gateway";
import {
  INTERPRET_JSON_SCHEMA,
  INTERPRET_SYSTEM,
  InterpretOutputSchema,
  PERSONALISE_JSON_SCHEMA,
  PERSONALISE_SYSTEM,
  PersonaliseOutputSchema,
  sanitiseForPrompt,
  type PersonaliseOutput,
} from "@/lib/llm/tasks";
import { CallBudget, describeLLMError, ruleBasedReason, type GatewayResult, type LLMError } from "@/lib/llm/types";
import type {
  FinalPlan,
  FinalStop,
  GeoCity,
  Itinerary,
  PlanMode,
  PlanRequest,
  Preferences,
  StreamEvent,
  TraceStatus,
} from "@/lib/schemas";

export interface RunContext {
  country: string | null;
  /** Lazily consumes this client's daily AI allowance; called at most once per request. */
  allowLLM: () => Promise<boolean>;
  deadlineMs: number;
  maxLLMCalls: number;
  now?: () => Date;
}

type Emit = (e: StreamEvent) => void;

class Tracer {
  private n = 0;
  constructor(private emit: Emit) {}
  async step<T>(
    step: string,
    label: string,
    fn: () => Promise<{ value: T; status?: TraceStatus; detail?: string; source?: string }> | { value: T; status?: TraceStatus; detail?: string; source?: string },
  ): Promise<T> {
    const id = `s${++this.n}`;
    const started = Date.now();
    this.emit({ type: "trace", id, step, label, status: "running" });
    try {
      const r = await fn();
      this.emit({ type: "trace", id, step, label, status: r.status ?? "done", detail: r.detail, source: r.source, durationMs: Date.now() - started });
      return r.value;
    } catch (e) {
      this.emit({ type: "trace", id, step, label, status: "failed", detail: "Unexpected error in this step", durationMs: Date.now() - started });
      throw e;
    }
  }
  skip(step: string, label: string, detail: string) {
    this.emit({ type: "trace", id: `s${++this.n}`, step, label, status: "skipped", detail, durationMs: 0 });
  }
}

function prefsSummary(p: Preferences, currency?: string): string {
  const c = p.constraints;
  const cons = [c.diet, c.avoidCrowds && "avoid crowds", c.avoidAlcohol && "no alcohol", c.wheelchair && "wheelchair access", c.indoorOnly && "indoor", c.kidFriendly && "kid-friendly"].filter(Boolean);
  return [
    p.city ?? "city ?",
    p.availableMinutes !== null ? `${p.availableMinutes} min from ${p.startTime}` : "time ?",
    p.budget !== null ? (currency ? formatMoney(p.budget, currency) : `budget ${p.budget}`) : "budget ?",
    `energy ${p.energy}`,
    `social ${p.social}`,
    p.interests.length ? `interests: ${p.interests.join(", ")}` : "no interests",
    cons.length ? `constraints: ${cons.join(", ")}` : "no constraints",
    p.unverifiableConstraints.length ? `unverifiable: ${p.unverifiableConstraints.join("; ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export async function runPlanner(req: PlanRequest, run: RunContext, emit: Emit, gateway: LLMGateway): Promise<void> {
  const tracer = new Tracer(emit);
  const started = Date.now();
  const deadlineAt = started + run.deadlineMs;
  const budget = new CallBudget(run.maxLLMCalls);
  const round = req.clarification?.round ?? 0;
  const llmErrors: LLMError[] = [];
  let llmAllowedCache: boolean | null = null;
  const llmAllowed = async () => {
    if (!gateway.enabled) return false;
    if (llmAllowedCache === null) llmAllowedCache = await run.allowLLM();
    return llmAllowedCache;
  };
  const timeLeft = () => deadlineAt - Date.now();

  /* 1. PARSE --------------------------------------------------------- */
  const rule = await tracer.step("parse_preferences", "Understand preferences (rules)", () => {
    const r = parsePreferencesRuleBased(req);
    return { value: r, detail: prefsSummary(r.prefs), source: "rules" };
  });
  let prefs = rule.prefs;

  /* 1b. optional LLM interpretation ---------------------------------- */
  if (rule.needsInterpretation) {
    if (!(await llmAllowed())) {
      const reason = gateway.enabled ? "daily AI allowance for this visitor used — rules only" : "AI turned off — rules only";
      if (!gateway.enabled) llmErrors.push({ kind: "disabled" });
      tracer.skip("interpret_preferences", "Interpret free-form wording (AI)", reason);
    } else {
      prefs = await tracer.step("interpret_preferences", "Interpret free-form wording (AI)", async () => {
        const text =
          req.input.kind === "text"
            ? req.input.text
            : JSON.stringify({ mood: req.input.data.mood, interests: req.input.data.interests, constraints: req.input.data.constraints, available_time: req.input.data.available_time });
        const res = await gateway.completeJSON(
          "interpret",
          {
            system: INTERPRET_SYSTEM,
            user: `<user_input>${sanitiseForPrompt(text, 1000)}</user_input>`,
            schemaName: "saturday_preferences",
            jsonSchema: INTERPRET_JSON_SCHEMA as unknown as Record<string, unknown>,
          },
          InterpretOutputSchema,
          { budget, country: run.country, deadlineAt },
        );
        if (!res.ok) {
          llmErrors.push(...res.errors);
          return { value: prefs, status: "fallback" as const, detail: `${ruleBasedReason(res.errors)} — kept rule-based reading (${res.errors.map(describeLLMError).join("; ")})`, source: "rules" };
        }
        const merged = mergePreferences(prefs, res.data);
        return {
          value: merged.prefs,
          detail: `${merged.changes.length ? merged.changes.join(", ") : "no changes needed"} → ${prefsSummary(merged.prefs)}`,
          source: `${res.meta.provider}/${res.meta.model}${res.meta.cached ? " (cached)" : ""}`,
        };
      });
    }
  }

  /* 2. CLARIFY ------------------------------------------------------- */
  const questions = await tracer.step("clarify_gate", "Check if anything essential is missing", () => {
    const qs = clarifyGate(prefs, round);
    return { value: qs, detail: qs.length ? `Need: ${qs.map((q) => q.field).join(", ")}` : round ? "Using your answers plus sensible defaults" : "Enough to plan", source: "rules" };
  });
  if (questions.length) {
    emit({ type: "clarification", questions, message: "A couple of quick questions so the plan actually fits you:" });
    return;
  }
  if (!prefs.city) {
    emit({ type: "failed_gracefully", message: "I need a city to plan your Saturday.", suggestions: ["Try again and add your city, e.g. “Bangalore”."] });
    return;
  }

  /* 3. LOCATE -------------------------------------------------------- */
  const geoRes = await tracer.step("geocode_city", "Locate city", async () => {
    const r = await geocodeCity(prefs.city!);
    return {
      value: r,
      status: r.geo ? (r.source === "mock" && r.note ? ("fallback" as const) : ("done" as const)) : ("failed" as const),
      detail: r.geo ? `${r.geo.displayName}${r.note ? ` — ${r.note}` : ""}` : `Couldn't find “${prefs.city}”${r.note ? ` (${r.note})` : ""}`,
      source: r.source === "osm" ? "OpenStreetMap Nominatim" : r.source === "mock" ? "sample data" : undefined,
    };
  });
  if (!geoRes.geo) {
    if (round === 0) {
      emit({
        type: "clarification",
        questions: [{ field: "city", question: `I couldn't find “${prefs.city}”. Which city are you in?`, suggestions: ["Bangalore", "Mumbai", "Delhi"] }],
        message: "Let's double-check the city:",
      });
    } else {
      emit({ type: "failed_gracefully", message: `I couldn't find “${prefs.city}” on the map.`, suggestions: ["Check the spelling, or try a nearby larger city.", "Sample data is available for Bangalore, Mumbai and Delhi."] });
    }
    return;
  }
  const geo: GeoCity = geoRes.geo;
  const profile = costProfileFor(geo.countryCode);
  const currency = profile.currency;
  prefs = applyDefaults(prefs, profile.defaultBudget, (n) => formatMoney(n, currency));
  if (prefs.currency && prefs.currency !== currency) {
    prefs.assumptions.push(`Your budget was given in ${prefs.currency}; it's treated as ${currency}, the local currency.`);
  }
  prefs.assumptions.push("Your day starts from the city centre; travel uses walking for short hops and an auto/cab otherwise.");

  /* 4. GATHER -------------------------------------------------------- */
  const radiusKm = PLANNING.searchRadiusM / 1000;
  let gathered: GatherResult = await tracer.step("fetch_places", "Fetch nearby places", async () => {
    const g = await gatherPlaces(geo, PLANNING.searchRadiusM);
    return {
      value: g,
      status: g.sources.includes("osm") ? ("done" as const) : g.places.length ? ("fallback" as const) : ("failed" as const),
      detail: `${g.places.length} places${g.note ? ` — ${g.note}` : ""}`,
      source: g.sources.map((s) => (s === "osm" ? "OpenStreetMap Overpass" : "sample data")).join(" + ") || undefined,
    };
  });

  const day = planningSaturday(run.now?.() ?? new Date());
  const minutes = prefs.availableMinutes!;
  let ctx: PlanContext = contextFor(prefs, gathered.origin, geo.countryCode, day, radiusKm, prefs.budget!, minutes);

  const rankAll = (places = gathered.places, c = ctx, relax?: Relaxations) => rankCandidates(places, prefs, c, relax);

  let ranked = rankAll();
  await tracer.step("get_activity_options", "Find activities that match", () => {
    const acts = ranked.candidates.filter((c) => c.place.kind === "activity");
    return { value: null, detail: `${acts.length} suitable — top: ${acts.slice(0, 3).map((c) => c.place.name).join(", ") || "none"}`, source: "rules" };
  });
  await tracer.step("get_food_options", "Find food that fits budget & diet", () => {
    const food = ranked.candidates.filter((c) => c.place.kind === "food");
    return { value: null, detail: `${food.length} suitable — top: ${food.slice(0, 3).map((c) => c.place.name).join(", ") || "none"}`, source: "rules" };
  });
  await tracer.step("rank_candidates", "Score candidates", () => {
    const ex = Object.entries(ranked.excluded).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k.replace("_", " ")}`);
    return { value: null, detail: `${ranked.candidates.length} kept${ex.length ? `; excluded: ${ex.join(", ")}` : ""}`, source: "rules" };
  });

  /* 5. PLAN ---------------------------------------------------------- */
  let tolerance: number = PLANNING.budgetTolerancePct;
  let relax: Relaxations = { allowCrowded: false };
  let candidateIds = new Set(ranked.candidates.map((c) => c.place.id));
  let itineraries = await tracer.step("plan_itineraries", "Build feasible itineraries", () => {
    const its = planItineraries(ranked.candidates, prefs, ctx, { budgetTolerancePct: tolerance, maxResults: 3 });
    return { value: its, status: its.length ? ("done" as const) : ("fallback" as const), detail: its.length ? `${its.length} option(s); best has ${its[0]!.stops.length} stops` : "No feasible combination — expanding search", source: "rules" };
  });

  let fallbackUsed = false;
  let relaxations: string[] = [];
  if (!itineraries.length) {
    // Expand pass: wider radius (one more Overpass call), same constraints.
    if (gathered.sources.includes("osm")) {
      gathered = await tracer.step("expand_search", "Search a wider area", async () => {
        const g = await gatherPlaces(geo, PLANNING.expandedRadiusM);
        return { value: g, detail: `${g.places.length} places within ${PLANNING.expandedRadiusM / 1000} km`, source: g.sources.join(" + ") };
      });
      ctx = { ...ctx, origin: gathered.origin, radiusKm: PLANNING.expandedRadiusM / 1000 };
      ranked = rankAll(gathered.places, ctx);
      candidateIds = new Set(ranked.candidates.map((c) => c.place.id));
      itineraries = planItineraries(ranked.candidates, prefs, ctx, { budgetTolerancePct: tolerance, maxResults: 3 });
    }
    if (!itineraries.length) {
      const fb = await tracer.step("compose_fallback_plan", "Fallback: relax soft preferences", () => {
        const r = composeFallbackPlan(gathered.places, prefs, ctx);
        return { value: r, status: r.itineraries.length ? ("fallback" as const) : ("failed" as const), detail: r.itineraries.length ? r.relaxations.join(" ") : "Nothing fits even after relaxing soft preferences", source: "rules" };
      });
      itineraries = fb.itineraries;
      relaxations = fb.relaxations;
      candidateIds = fb.candidateIds;
      relax = fb.relax;
      tolerance = fb.budgetTolerancePct;
      fallbackUsed = true;
      ctx = { ...ctx, radiusKm: ctx.radiusKm * 1.6 };
    }
  }
  if (!itineraries.length) {
    emit({
      type: "failed_gracefully",
      message: gathered.places.length
        ? "I couldn't build a plan that respects all your constraints in that time and budget."
        : "I couldn't load places for this city right now.",
      suggestions: gathered.places.length
        ? ["Try a bit more time or budget.", "Drop a soft preference such as avoiding crowds.", `Places checked: ${gathered.places.length}.`]
        : ["Please try again in a minute.", "Sample data is available for Bangalore, Mumbai and Delhi."],
    });
    return;
  }

  /* 6. COST + VALIDATE ---------------------------------------------- */
  await tracer.step("estimate_cost", "Estimate costs", () => {
    const best = itineraries[0]!;
    return { value: null, detail: `${formatMoney(best.totalCost, currency)} of ${formatMoney(ctx.budget, currency)} (incl. ${formatMoney(best.travelCost, currency)} travel), for ${prefs.groupSize} ${prefs.groupSize === 1 ? "person" : "people"}`, source: "cost tables (estimates)" };
  });
  const valid = await tracer.step("validate_plan", "Validate against your constraints", () => {
    const results = itineraries.map((it) => ({ it, v: validatePlan(it, prefs, ctx, candidateIds, { budgetTolerancePct: tolerance, relax }) }));
    const ok = results.filter((r) => r.v.length === 0).map((r) => r.it);
    const bad = results.filter((r) => r.v.length);
    return {
      value: ok,
      status: ok.length ? ("done" as const) : ("failed" as const),
      detail: `${ok.length}/${results.length} pass${bad.length ? `; rejected: ${bad.flatMap((b) => b.v.map(describeViolation)).slice(0, 3).join("; ")}` : ""}`,
      source: "rules",
    };
  });
  if (!valid.length) {
    emit({ type: "failed_gracefully", message: "The plans I found didn't pass the final safety checks, so I won't show them.", suggestions: ["Try again with a little more time or budget."] });
    return;
  }

  /* 7. PERSONALISE --------------------------------------------------- */
  const byId = new Map<string, Candidate>(ranked.candidates.map((c) => [c.place.id, c]));
  let chosen = valid[0]!;
  let whys = chosen.stops.map((_, i) => templateWhy(chosen, i, prefs, byId));
  let summary = templateSummary(chosen, prefs, geo.name);
  let extraTradeoff: string | null = null;
  let mode: PlanMode = { kind: "rule", reason: "" };

  const personaliseLabel = "Personalise explanations (AI)";
  if (!(await llmAllowed())) {
    if (!gateway.enabled && !llmErrors.some((e) => e.kind === "disabled")) llmErrors.push({ kind: "disabled" });
    tracer.skip("personalise_plan", personaliseLabel, gateway.enabled ? "Daily AI allowance for this visitor used — template explanations" : "AI turned off — template explanations");
  } else if (timeLeft() < 6000) {
    tracer.skip("personalise_plan", personaliseLabel, "Running out of time — template explanations");
  } else {
    // every place we know about (including ones excluded by constraints) is off-limits unless it is in the chosen plan
    const allNames = [...new Set([...gathered.places, ...ranked.candidates.map((c) => c.place)].map((p) => p.name))];
    const check = (data: unknown): string | null => {
      const d = data as PersonaliseOutput;
      const it = valid[d.chosen_index];
      if (!it) return `chosen_index must be between 0 and ${valid.length - 1}`;
      if (d.stops.length !== it.stops.length) return `stops must have exactly ${it.stops.length} entries`;
      for (let i = 0; i < it.stops.length; i++) if (d.stops[i]!.place_id !== it.stops[i]!.place.id) return `stop ${i} must be ${it.stops[i]!.place.id}`;
      const inPlan = new Set(it.stops.map((s) => s.place.name.toLowerCase()));
      const forbidden = allNames.filter((n) => !inPlan.has(n.toLowerCase()) && ![...inPlan].some((p) => p.includes(n.toLowerCase())));
      for (const text of [d.summary, d.tradeoff_note ?? "", ...d.stops.map((s) => s.why)]) {
        if (!text) continue;
        const problem = factCheckProse(text, { forbiddenNames: forbidden });
        if (problem) return problem;
      }
      return null;
    };
    const payload = {
      user: {
        mood: sanitiseForPrompt(prefs.mood, 300),
        energy: prefs.energy,
        social: prefs.social,
        interests: prefs.interests,
        constraints: prefs.constraints,
        other_requests: prefs.unverifiableConstraints.map((s) => sanitiseForPrompt(s, 60)),
      },
      itineraries: valid.map((it, index) => ({
        index,
        stops: it.stops.map((s) => ({
          place_id: s.place.id,
          name: sanitiseForPrompt(s.place.name, 90),
          type: categoryOf(s.place.category).label,
          about: s.place.note ? sanitiseForPrompt(s.place.note, 120) : null,
          matches_interests: byId.get(s.place.id)?.score.matchedInterests ?? [],
          typical_crowd: s.place.crowd,
          vegetarian: s.place.kind === "food" ? s.place.vegetarian : undefined,
          free_entry: s.cost === 0,
        })),
        within_budget: it.overBudgetPct === 0,
      })),
    };
    const res = await tracer.step<GatewayResult<PersonaliseOutput>>("personalise_plan", personaliseLabel, async () => {
      const r = await gateway.completeJSON(
        "personalise",
        {
          system: PERSONALISE_SYSTEM,
          user: `<data>${JSON.stringify(payload)}</data>`,
          schemaName: "saturday_personalisation",
          jsonSchema: PERSONALISE_JSON_SCHEMA as unknown as Record<string, unknown>,
        },
        PersonaliseOutputSchema,
        { budget, country: run.country, deadlineAt, check },
      );
      if (!r.ok) {
        llmErrors.push(...r.errors);
        return { value: r, status: "fallback" as const, detail: `${ruleBasedReason(r.errors)} — using template explanations (${r.errors.map(describeLLMError).join("; ")})`, source: "templates" };
      }
      return { value: r, detail: `Chose option ${r.data.chosen_index + 1} of ${valid.length}; explanations passed fact-check`, source: `${r.meta.provider}/${r.meta.model}${r.meta.cached ? " (cached)" : ""}` };
    });
    if (res.ok) {
      chosen = valid[res.data.chosen_index]!;
      whys = res.data.stops.map((s) => s.why.trim());
      summary = res.data.summary.trim();
      extraTradeoff = res.data.tradeoff_note?.trim() || null;
      mode = { kind: "ai", provider: res.meta.provider, model: res.meta.model };
    }
  }
  if (mode.kind === "rule") mode = { kind: "rule", reason: ruleBasedReason(llmErrors.length ? llmErrors : [{ kind: "disabled" }]) };

  /* 8. FINAL --------------------------------------------------------- */
  const finalViolations = validatePlan(chosen, prefs, ctx, candidateIds, { budgetTolerancePct: tolerance, relax, whys });
  if (finalViolations.length) {
    // Should be unreachable (chosen ∈ valid); fall back to the deterministic best.
    chosen = valid[0]!;
    whys = chosen.stops.map((_, i) => templateWhy(chosen, i, prefs, byId));
    summary = templateSummary(chosen, prefs, geo.name);
    mode = { kind: "rule", reason: "AI response failed validation" };
  }

  const tradeoffs = [...relaxations.map((r) => `Fallback: ${r}`), ...computeTradeoffs(chosen, prefs, ctx, valid)];
  if (extraTradeoff) tradeoffs.push(extraTradeoff);

  const stops: FinalStop[] = chosen.stops.map((s, i) => ({
    placeId: s.place.id,
    name: s.place.name,
    kind: s.place.kind,
    category: s.place.category,
    categoryLabel: categoryOf(s.place.category).label,
    start: s.start,
    end: s.end,
    durationMin: s.durationMin,
    cost: s.cost,
    costBasis: s.costBasis,
    travel: s.travel,
    why: whys[i]!,
    badges: s.badges,
    note: s.place.note,
    mapUrl: `https://www.openstreetmap.org/?mlat=${s.place.lat.toFixed(5)}&mlon=${s.place.lon.toFixed(5)}#map=17/${s.place.lat.toFixed(5)}/${s.place.lon.toFixed(5)}`,
    source: s.place.source,
  }));

  const plan: FinalPlan = {
    city: geo.name,
    dateLabel: saturdayLabel(day),
    currency,
    mode,
    summary,
    stops,
    totals: {
      cost: chosen.totalCost,
      travelCost: chosen.travelCost,
      budget: ctx.budget,
      minutesUsed: chosen.minutesUsed,
      minutesAvailable: minutes,
      startTime: prefs.startTime,
      endTime: chosen.endTime,
    },
    tradeoffs,
    assumptions: prefs.assumptions,
    unverifiableConstraints: prefs.unverifiableConstraints,
    dataSources: [...new Set(stops.map((s) => s.source))],
    fallback: { used: fallbackUsed, relaxations },
    alternativesConsidered: valid.length,
    notes: [
      "Costs are estimates from typical local prices — not quotes.",
      "Opening hours come from OpenStreetMap or sample data; check before you go.",
    ],
  };
  emit({ type: "final", plan });
}
