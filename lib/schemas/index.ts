import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Canonical vocabularies                                              */
/* ------------------------------------------------------------------ */

export const INTERESTS = [
  "food",
  "coffee",
  "music",
  "walks",
  "nature",
  "art",
  "history",
  "books",
  "shopping",
  "culture",
  "games",
  "fitness",
  "nightlife",
  "movies",
] as const;
export type Interest = (typeof INTERESTS)[number];

export const ENERGY = ["low", "medium", "high"] as const;
export type Energy = (typeof ENERGY)[number];
export const SOCIAL = ["quiet", "neutral", "lively"] as const;
export type Social = (typeof SOCIAL)[number];
export const DIETS = ["vegetarian", "vegan"] as const;
export type Diet = (typeof DIETS)[number];
export type Confidence = "high" | "medium" | "low";

/* ------------------------------------------------------------------ */
/* API request                                                         */
/* ------------------------------------------------------------------ */

const shortText = z.string().trim().max(300);
const listItem = z.string().trim().min(1).max(80);

export const StructuredInputSchema = z
  .object({
    city: z.string().trim().max(80).default(""),
    budget: z.union([z.number().min(0).max(10_000_000), z.null()]).default(null),
    available_time: z.string().trim().max(80).default(""),
    mood: shortText.default(""),
    interests: z.array(listItem).max(10).default([]),
    constraints: z.array(listItem).max(10).default([]),
  })
  .strict();
export type StructuredInput = z.infer<typeof StructuredInputSchema>;

export const ClarificationAnswersSchema = z
  .object({
    city: z.string().trim().max(80).optional(),
    available_time: z.string().trim().max(80).optional(),
    budget: z.string().trim().max(40).optional(),
    interests: z.string().trim().max(200).optional(),
  })
  .strict();
export type ClarificationAnswers = z.infer<typeof ClarificationAnswersSchema>;

export const PlanRequestSchema = z
  .object({
    input: z.union([
      z.object({ kind: z.literal("structured"), data: StructuredInputSchema }).strict(),
      z.object({ kind: z.literal("text"), text: z.string().trim().min(1).max(1000) }).strict(),
    ]),
    options: z
      .object({
        start_time: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        group_size: z.number().int().min(1).max(10).optional(),
      })
      .strict()
      .default({}),
    clarification: z
      .object({ round: z.number().int().min(1).max(1), answers: ClarificationAnswersSchema })
      .strict()
      .optional(),
  })
  .strict();
export type PlanRequest = z.infer<typeof PlanRequestSchema>;

/* ------------------------------------------------------------------ */
/* Preferences (normalised)                                            */
/* ------------------------------------------------------------------ */

export interface Constraints {
  diet: Diet | null;
  avoidCrowds: boolean;
  avoidAlcohol: boolean;
  wheelchair: boolean;
  indoorOnly: boolean;
  kidFriendly: boolean;
}

export interface Preferences {
  city: string | null;
  budget: number | null;
  currency: string | null;
  availableMinutes: number | null;
  startTime: string; // HH:MM
  groupSize: number;
  mood: string;
  energy: Energy;
  social: Social;
  interests: Interest[];
  constraints: Constraints;
  unverifiableConstraints: string[];
  unrecognised: string[];
  assumptions: string[];
  confidence: { city: Confidence; time: Confidence; budget: Confidence };
  source: "structured" | "text";
}

/* ------------------------------------------------------------------ */
/* Places                                                              */
/* ------------------------------------------------------------------ */

export type PlaceKind = "activity" | "food";
export type DietSupport = "only" | "yes" | "likely" | "unknown" | "no";
export type Level = "low" | "medium" | "high";

export interface Place {
  id: string;
  name: string;
  kind: PlaceKind;
  category: string; // key into config/categories
  lat: number;
  lon: number;
  interests: Interest[];
  priceTier: 0 | 1 | 2 | 3;
  vegetarian: DietSupport;
  vegan: DietSupport;
  crowd: Level;
  energy: Level;
  indoor: boolean | null;
  wheelchair: "yes" | "limited" | "no" | "unknown";
  servesAlcohol: boolean;
  kidFriendly: boolean | null;
  openingHours: string | null;
  note?: string; // short factual descriptor, e.g. "Udupi-style breakfast institution"
  source: "osm" | "mock";
}

export interface GeoCity {
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  countryCode: string; // ISO-3166 alpha-2, lower case
  currency: string;
  source: "osm" | "mock";
}

/* ------------------------------------------------------------------ */
/* Plans                                                               */
/* ------------------------------------------------------------------ */

export interface Leg {
  km: number;
  minutes: number;
  mode: "walk" | "auto/cab";
  cost: number;
}

export interface ScheduledStop {
  place: Place;
  start: string; // HH:MM
  end: string;
  durationMin: number;
  cost: number;
  costBasis: string;
  travel: Leg; // travel to reach this stop from previous point
  badges: string[];
  fit: FitSignal[];
}

export interface FitSignal {
  kind: "interest" | "mood" | "constraint" | "budget" | "practical";
  detail: string;
}

export interface Itinerary {
  stops: ScheduledStop[];
  totalCost: number;
  travelCost: number;
  minutesUsed: number;
  endTime: string;
  score: number;
  overBudgetPct: number; // 0 when within budget
  tradeoffs: string[];
}

export type Violation =
  | { code: "unknown_place"; placeId: string }
  | { code: "over_time"; minutesUsed: number; minutesAvailable: number }
  | { code: "over_budget"; total: number; budget: number }
  | { code: "diet"; placeId: string; diet: Diet }
  | { code: "crowded"; placeId: string }
  | { code: "alcohol"; placeId: string }
  | { code: "indoor"; placeId: string }
  | { code: "wheelchair"; placeId: string }
  | { code: "closed"; placeId: string; at: string }
  | { code: "long_leg"; placeId: string; km: number }
  | { code: "too_many_stops"; count: number }
  | { code: "duplicate_place"; placeId: string }
  | { code: "missing_why"; placeId: string };

export type PlanMode =
  | { kind: "ai"; provider: string; model: string }
  | { kind: "rule"; reason: string };

export interface FinalStop {
  placeId: string;
  name: string;
  kind: PlaceKind;
  category: string;
  categoryLabel: string;
  start: string;
  end: string;
  durationMin: number;
  cost: number;
  costBasis: string;
  travel: Leg;
  why: string;
  badges: string[];
  note?: string;
  mapUrl: string;
  source: "osm" | "mock";
}

export interface FinalPlan {
  city: string;
  dateLabel: string;
  currency: string;
  mode: PlanMode;
  summary: string;
  stops: FinalStop[];
  totals: {
    cost: number;
    travelCost: number;
    budget: number;
    minutesUsed: number;
    minutesAvailable: number;
    startTime: string;
    endTime: string;
  };
  tradeoffs: string[];
  assumptions: string[];
  unverifiableConstraints: string[];
  dataSources: ("osm" | "mock")[];
  fallback: { used: boolean; relaxations: string[] };
  alternativesConsidered: number;
  notes: string[];
}

/* ------------------------------------------------------------------ */
/* Stream events                                                       */
/* ------------------------------------------------------------------ */

export type TraceStatus = "running" | "done" | "skipped" | "fallback" | "failed";

export interface TraceEvent {
  type: "trace";
  id: string;
  step: string;
  label: string;
  status: TraceStatus;
  detail?: string;
  durationMs?: number;
  source?: string;
}

export interface ClarifyQuestion {
  field: "city" | "available_time" | "budget" | "interests";
  question: string;
  suggestions: string[];
}

export type StreamEvent =
  | TraceEvent
  | { type: "clarification"; questions: ClarifyQuestion[]; message: string }
  | { type: "final"; plan: FinalPlan }
  | { type: "failed_gracefully"; message: string; suggestions: string[] };
