import {
  CITY_ALIASES,
  CONSTRAINT_PATTERNS,
  INTEREST_SYNONYMS,
  KNOWN_CITIES,
  MOOD_SIGNALS,
  TIME_PHRASES,
} from "@/config/lexicon";
import { PLANNING } from "@/config/costs";
import type {
  ClarificationAnswers,
  Confidence,
  Constraints,
  Energy,
  Interest,
  PlanRequest,
  Preferences,
  Social,
} from "@/lib/schemas";
import { INTERESTS } from "@/lib/schemas";

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasPhrase = (text: string, phrase: string) =>
  new RegExp(`(^|[^a-z])${escapeRe(phrase)}([^a-z]|$)`, "i").test(text);

export function normaliseCity(city: string): string {
  const c = city.trim().toLowerCase().replace(/\s+/g, " ");
  return CITY_ALIASES[c] ?? c;
}

function titleCase(s: string): string {
  return s.replace(/\b[a-z]/g, (m) => m.toUpperCase());
}

/* ------------------------------------------------------------------ */
/* Time                                                                */
/* ------------------------------------------------------------------ */

function to24h(hour: number, ampm: string | undefined): number {
  if (!ampm) return hour;
  const pm = ampm.toLowerCase().startsWith("p");
  if (hour === 12) return pm ? 12 : 0;
  return pm ? hour + 12 : hour;
}

export function pad2(n: number): string {
  return n.toString().padStart(2, "0");
}

export interface ParsedTime {
  minutes: number | null;
  startTime: string | null;
  confidence: Confidence;
}

/** Parses "4 hours", "90 mins", "1.5h", "2-6pm", "from 3 pm to 7 pm", "afternoon", "half day". */
export function parseTime(raw: string): ParsedTime {
  const text = raw.toLowerCase();
  if (!text.trim()) return { minutes: null, startTime: null, confidence: "low" };

  // Explicit range: 2-6pm, 2pm-6pm, from 3 pm to 7 pm, 10:30am to 2pm
  const range = text.match(
    /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|to|till|until)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/,
  );
  if (range) {
    const endAmPm = range[6];
    const startAmPm = range[3] ?? endAmPm;
    let sh = to24h(Number(range[1]), startAmPm);
    const sm = Number(range[2] ?? 0);
    const eh = to24h(Number(range[4]), endAmPm);
    const em = Number(range[5] ?? 0);
    // "11-3pm" style: start without am/pm that would come after end → assume am
    if (!range[3] && sh * 60 + sm >= eh * 60 + em && sh >= 12) sh -= 12;
    const minutes = eh * 60 + em - (sh * 60 + sm);
    if (minutes > 0) return { minutes, startTime: `${pad2(sh)}:${pad2(sm)}`, confidence: "high" };
  }

  const hours = text.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/);
  const mins = text.match(/(\d+)\s*(?:minutes?|mins?|m)\b/);
  if (hours || mins) {
    const minutes = Math.round(Number(hours?.[1] ?? 0) * 60 + Number(mins?.[1] ?? 0));
    if (minutes > 0) return { minutes, startTime: null, confidence: "high" };
  }

  for (const [re, minutes] of TIME_PHRASES) {
    if (re.test(text)) {
      const startTime = /afternoon/.test(text) ? "14:00" : /evening/.test(text) ? "17:00" : /morning/.test(text) ? "08:30" : null;
      return { minutes, startTime, confidence: "medium" };
    }
  }

  const bare = text.match(/^\s*(\d+(?:\.\d+)?)\s*$/);
  if (bare) {
    const n = Number(bare[1]);
    // A bare small number in a time field is almost certainly hours.
    if (n > 0 && n <= 12) return { minutes: Math.round(n * 60), startTime: null, confidence: "medium" };
  }
  return { minutes: null, startTime: null, confidence: "low" };
}

/* ------------------------------------------------------------------ */
/* Budget                                                              */
/* ------------------------------------------------------------------ */

export function parseBudgetText(raw: string): { amount: number | null; currency: string | null } {
  const text = raw.toLowerCase().replace(/,/g, "");
  const symbolFirst = text.match(/(₹|rs\.?|inr|\$|usd|€|eur|£|gbp)\s*(\d+(?:\.\d+)?)\s*(k)?/);
  const numberFirst = text.match(/(\d+(?:\.\d+)?)\s*(k)?\s*(rupees|rs|inr|dollars|usd|euros?|eur|pounds|gbp|bucks)\b/);
  const budgetWord = text.match(/(?:budget|spend|under|upto|up to|within|max)\D{0,12}(\d+(?:\.\d+)?)\s*(k)?/);
  const pick = symbolFirst
    ? { n: symbolFirst[2], k: symbolFirst[3], cur: symbolFirst[1] }
    : numberFirst
      ? { n: numberFirst[1], k: numberFirst[2], cur: numberFirst[3] }
      : budgetWord
        ? { n: budgetWord[1], k: budgetWord[2], cur: undefined }
        : null;
  if (!pick?.n) {
    if (/\b(free|no money|zero budget|broke)\b/.test(text)) return { amount: 0, currency: null };
    return { amount: null, currency: null };
  }
  const amount = Number(pick.n) * (pick.k ? 1000 : 1);
  const cur = pick.cur ?? "";
  const currency = /₹|rs|inr|rupee/.test(cur)
    ? "INR"
    : /\$|usd|dollar|bucks/.test(cur)
      ? "USD"
      : /€|eur/.test(cur)
        ? "EUR"
        : /£|gbp|pound/.test(cur)
          ? "GBP"
          : null;
  return { amount, currency };
}

/* ------------------------------------------------------------------ */
/* Interests, mood, constraints                                        */
/* ------------------------------------------------------------------ */

export function detectInterests(text: string): Interest[] {
  const found = new Set<Interest>();
  for (const interest of INTERESTS) {
    for (const syn of INTEREST_SYNONYMS[interest]) {
      if (hasPhrase(text, syn)) {
        found.add(interest);
        break;
      }
    }
  }
  return [...found];
}

export function detectMood(mood: string): { energy: Energy | null; social: Social | null; recognised: boolean } {
  let energy: Energy | null = null;
  let social: Social | null = null;
  let recognised = false;
  for (const signal of MOOD_SIGNALS) {
    if (signal.words.some((w) => hasPhrase(mood, w))) {
      recognised = true;
      // the first (most specific) energy signal wins; "tired but fun" stays low-energy
      if (signal.energy && !energy) energy = signal.energy;
      if (signal.social && !social) social = signal.social;
    }
  }
  return { energy, social, recognised };
}

export function emptyConstraints(): Constraints {
  return { diet: null, avoidCrowds: false, avoidAlcohol: false, wheelchair: false, indoorOnly: false, kidFriendly: false };
}

/** Applies the constraint taxonomy to one phrase. Returns true if the phrase was understood. */
export function applyConstraintPhrase(phrase: string, c: Constraints): boolean {
  const text = phrase.toLowerCase();
  let matched = false;
  const test = (patterns: readonly RegExp[]) => patterns.some((p) => p.test(text));
  const nonVeg = /\bnon[- ]?veg/.test(text);
  if (test(CONSTRAINT_PATTERNS.vegan)) {
    c.diet = "vegan";
    matched = true;
  } else if (!nonVeg && test(CONSTRAINT_PATTERNS.vegetarian)) {
    if (c.diet !== "vegan") c.diet = "vegetarian";
    matched = true;
  }
  if (nonVeg) matched = true; // understood: no dietary restriction
  if (test(CONSTRAINT_PATTERNS.avoidCrowds)) (c.avoidCrowds = true), (matched = true);
  if (test(CONSTRAINT_PATTERNS.avoidAlcohol)) (c.avoidAlcohol = true), (matched = true);
  if (test(CONSTRAINT_PATTERNS.wheelchair)) (c.wheelchair = true), (matched = true);
  if (test(CONSTRAINT_PATTERNS.indoorOnly)) (c.indoorOnly = true), (matched = true);
  if (test(CONSTRAINT_PATTERNS.kidFriendly)) (c.kidFriendly = true), (matched = true);
  return matched;
}

function detectCityInText(text: string): string | null {
  const lower = text.toLowerCase();
  // prefer the longest known city name that appears
  const known = KNOWN_CITIES.filter((c) => hasPhrase(lower, c)).sort((a, b) => b.length - a.length)[0];
  if (known) return titleCase(CITY_ALIASES[known] ?? known);
  const m = text.match(/\b(?:in|at|around|near)\s+([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?)/);
  return m?.[1] ?? null;
}

/* ------------------------------------------------------------------ */
/* Main entry                                                          */
/* ------------------------------------------------------------------ */

export interface RuleParseResult {
  prefs: Preferences;
  /** true when the rules could not understand part of the input — an LLM may help. */
  needsInterpretation: boolean;
}

export function parsePreferencesRuleBased(req: PlanRequest): RuleParseResult {
  const constraints = emptyConstraints();
  const unverifiable: string[] = [];
  const unrecognised: string[] = [];
  const assumptions: string[] = [];
  let city: string | null = null;
  let cityConf: Confidence = "low";
  let budget: number | null = null;
  let budgetConf: Confidence = "low";
  let currency: string | null = null;
  let time: ParsedTime = { minutes: null, startTime: null, confidence: "low" };
  let mood = "";
  let interests: Interest[] = [];

  if (req.input.kind === "structured") {
    const d = req.input.data;
    if (d.city.trim()) {
      city = titleCase(d.city.trim());
      cityConf = "high";
    }
    if (d.budget !== null) {
      budget = d.budget;
      budgetConf = "high";
    }
    time = parseTime(d.available_time);
    if (d.available_time.trim() && time.minutes === null) unrecognised.push(`time: "${d.available_time}"`);
    mood = d.mood;
    for (const item of d.interests) {
      const found = detectInterests(item);
      if (found.length) interests.push(...found);
      else unrecognised.push(`interest: "${item}"`);
    }
    for (const item of d.constraints) {
      if (!applyConstraintPhrase(item, constraints)) unverifiable.push(item);
    }
  } else {
    const text = req.input.text;
    city = detectCityInText(text);
    cityConf = city ? "medium" : "low";
    const b = parseBudgetText(text);
    budget = b.amount;
    currency = b.currency;
    budgetConf = budget !== null ? "medium" : "low";
    time = parseTime(text);
    mood = text;
    interests = detectInterests(text);
    applyConstraintPhrase(text, constraints);
  }

  // Clarification answers (round 1) override missing values.
  applyAnswers(req.clarification?.answers, {
    setCity: (v) => ((city = titleCase(v)), (cityConf = "high")),
    setTime: (v) => {
      const t = parseTime(v);
      if (t.minutes !== null) time = { ...t, confidence: "high" };
    },
    setBudget: (v) => {
      const b = parseBudgetText(/\d/.test(v) && !/[₹$€£]|rs|inr|usd/i.test(v) ? `budget ${v}` : v);
      if (b.amount !== null) {
        budget = b.amount;
        budgetConf = "high";
        currency = b.currency ?? currency;
      }
    },
    addInterests: (v) => (interests = [...interests, ...detectInterests(v)]),
  });

  const moodSignals = detectMood(mood);
  if (mood.trim() && !moodSignals.recognised && req.input.kind === "structured") unrecognised.push(`mood: "${mood}"`);
  let energy: Energy = moodSignals.energy ?? "medium";
  let social: Social = moodSignals.social ?? (constraints.avoidCrowds ? "quiet" : "neutral");
  if (constraints.avoidCrowds && social === "lively") social = "neutral";

  // Clamp time to a realistic window.
  let minutes = time.minutes;
  if (minutes !== null && minutes < PLANNING.minMinutes) {
    assumptions.push(`Stretched your time to ${PLANNING.minMinutes} minutes — anything shorter can't fit a stop plus travel.`);
    minutes = PLANNING.minMinutes;
  }
  if (minutes !== null && minutes > PLANNING.maxMinutes) {
    assumptions.push(`Capped the plan at ${PLANNING.maxMinutes / 60} hours to keep it realistic.`);
    minutes = PLANNING.maxMinutes;
  }

  const startTime = req.options.start_time ?? time.startTime ?? PLANNING.defaultStartTime;
  if (!req.options.start_time && !time.startTime) assumptions.push(`Starting at ${startTime} (you can change this).`);
  const groupSize = req.options.group_size ?? 1;
  if (!req.options.group_size) assumptions.push("Planning for 1 person; the budget covers everyone in the group.");
  else assumptions.push(`Planning for ${groupSize} people; the budget is the total for the group.`);

  const prefs: Preferences = {
    city,
    budget,
    currency,
    availableMinutes: minutes,
    startTime,
    groupSize,
    mood: mood.slice(0, 300),
    energy,
    social,
    interests: [...new Set(interests)],
    constraints,
    unverifiableConstraints: unverifiable,
    unrecognised,
    assumptions,
    confidence: { city: cityConf, time: time.confidence, budget: budgetConf },
    source: req.input.kind,
  };

  const needsInterpretation =
    req.input.kind === "text" || unrecognised.length > 0 || unverifiable.length > 0;
  return { prefs, needsInterpretation };
}

function applyAnswers(
  answers: ClarificationAnswers | undefined,
  h: {
    setCity: (v: string) => void;
    setTime: (v: string) => void;
    setBudget: (v: string) => void;
    addInterests: (v: string) => void;
  },
) {
  if (!answers) return;
  if (answers.city?.trim()) h.setCity(answers.city.trim());
  if (answers.available_time?.trim()) h.setTime(answers.available_time.trim());
  if (answers.budget?.trim()) h.setBudget(answers.budget.trim());
  if (answers.interests?.trim()) h.addInterests(answers.interests.trim());
}
