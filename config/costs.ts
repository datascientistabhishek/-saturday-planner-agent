/**
 * Per-person price estimates by country (ISO alpha-2, lower case). OSM has no prices, so
 * these are deliberately coarse tiers and are always labelled "estimate" in the UI.
 * tier 0 = free, 1 = budget, 2 = mid, 3 = premium.
 */
export interface CostProfile {
  currency: string;
  symbol: string;
  activity: [number, number, number, number];
  food: [number, number, number, number];
  perKmRide: number; // auto/cab, per km
  rideBase: number; // flag-down fare
  citySpeedKmh: number; // average road speed on a Saturday
  freeThreshold: number; // a budget at or below this is "free activities only"
  defaultBudget: number; // used when budget is missing (labelled as an assumption)
}

export const COST_PROFILES: Record<string, CostProfile> = {
  in: { currency: "INR", symbol: "₹", activity: [0, 100, 400, 900], food: [0, 200, 450, 1000], perKmRide: 18, rideBase: 30, citySpeedKmh: 18, freeThreshold: 150, defaultBudget: 1500 },
  us: { currency: "USD", symbol: "$", activity: [0, 12, 25, 60], food: [0, 15, 30, 60], perKmRide: 2, rideBase: 4, citySpeedKmh: 25, freeThreshold: 5, defaultBudget: 100 },
  gb: { currency: "GBP", symbol: "£", activity: [0, 8, 18, 40], food: [0, 12, 25, 50], perKmRide: 1.8, rideBase: 3.5, citySpeedKmh: 20, freeThreshold: 4, defaultBudget: 80 },
  eu: { currency: "EUR", symbol: "€", activity: [0, 8, 18, 40], food: [0, 12, 25, 50], perKmRide: 1.8, rideBase: 3.5, citySpeedKmh: 22, freeThreshold: 4, defaultBudget: 80 },
  ae: { currency: "AED", symbol: "AED ", activity: [0, 40, 100, 250], food: [0, 40, 100, 220], perKmRide: 2.2, rideBase: 12, citySpeedKmh: 35, freeThreshold: 15, defaultBudget: 350 },
  sg: { currency: "SGD", symbol: "S$", activity: [0, 10, 25, 50], food: [0, 8, 25, 60], perKmRide: 1.2, rideBase: 4, citySpeedKmh: 30, freeThreshold: 5, defaultBudget: 120 },
  jp: { currency: "JPY", symbol: "¥", activity: [0, 800, 2000, 5000], food: [0, 1000, 2500, 6000], perKmRide: 400, rideBase: 500, citySpeedKmh: 20, freeThreshold: 500, defaultBudget: 10000 },
};

const EURO_COUNTRIES = new Set(["at", "be", "cy", "de", "ee", "es", "fi", "fr", "gr", "hr", "ie", "it", "lt", "lu", "lv", "mt", "nl", "pt", "si", "sk"]);

export function costProfileFor(countryCode: string | null | undefined): CostProfile {
  const cc = (countryCode ?? "").toLowerCase();
  if (COST_PROFILES[cc]) return COST_PROFILES[cc]!;
  if (EURO_COUNTRIES.has(cc)) return COST_PROFILES.eu!;
  return COST_PROFILES.us!; // documented assumption for unknown countries
}

export function currencyForCountry(countryCode: string | null | undefined): string {
  return costProfileFor(countryCode).currency;
}

export function formatMoney(amount: number, currency: string): string {
  const profile = Object.values(COST_PROFILES).find((p) => p.currency === currency);
  const rounded = Math.round(amount);
  return `${profile?.symbol ?? currency + " "}${rounded.toLocaleString(currency === "INR" ? "en-IN" : "en-US")}`;
}

/** Planning limits (realism guards). */
export const PLANNING = {
  maxStops: 5,
  maxLegKm: 8,
  walkMaxKm: 1.2,
  walkSpeedKmh: 4.5,
  roadFactor: 1.4,
  legBufferMin: 10,
  firstLegFromCentre: true,
  budgetTolerancePct: 10,
  defaultStartTime: "11:00",
  defaultMinutes: 4 * 60,
  minMinutes: 45,
  maxMinutes: 12 * 60,
  searchRadiusM: 6000,
  expandedRadiusM: 12000,
} as const;
