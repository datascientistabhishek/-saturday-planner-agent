import type { Interest, Level, PlaceKind } from "@/lib/schemas";

/**
 * Category defaults. OSM rarely has price, crowd or duration data, so these heuristics
 * fill the gap. Every value derived from here is labelled as an estimate in the UI.
 * crowd = typical Saturday crowd level.
 */
export interface CategoryConfig {
  label: string;
  kind: PlaceKind;
  interests: Interest[];
  priceTier: 0 | 1 | 2 | 3;
  crowd: Level;
  energy: Level;
  indoor: boolean | null;
  durationMin: { min: number; ideal: number; max: number };
  servesAlcohol: boolean;
  kidFriendly: boolean;
}

export const CATEGORIES: Record<string, CategoryConfig> = {
  park: { label: "Park", kind: "activity", interests: ["walks", "nature"], priceTier: 0, crowd: "medium", energy: "low", indoor: false, durationMin: { min: 40, ideal: 60, max: 90 }, servesAlcohol: false, kidFriendly: true },
  garden: { label: "Garden", kind: "activity", interests: ["walks", "nature"], priceTier: 0, crowd: "low", energy: "low", indoor: false, durationMin: { min: 40, ideal: 60, max: 90 }, servesAlcohol: false, kidFriendly: true },
  lake: { label: "Lakeside walk", kind: "activity", interests: ["walks", "nature"], priceTier: 0, crowd: "low", energy: "low", indoor: false, durationMin: { min: 30, ideal: 50, max: 80 }, servesAlcohol: false, kidFriendly: true },
  promenade: { label: "Promenade", kind: "activity", interests: ["walks"], priceTier: 0, crowd: "high", energy: "low", indoor: false, durationMin: { min: 30, ideal: 45, max: 75 }, servesAlcohol: false, kidFriendly: true },
  viewpoint: { label: "Viewpoint", kind: "activity", interests: ["walks", "nature"], priceTier: 0, crowd: "medium", energy: "medium", indoor: false, durationMin: { min: 20, ideal: 30, max: 45 }, servesAlcohol: false, kidFriendly: true },
  museum: { label: "Museum", kind: "activity", interests: ["history", "culture", "art"], priceTier: 1, crowd: "medium", energy: "low", indoor: true, durationMin: { min: 45, ideal: 75, max: 120 }, servesAlcohol: false, kidFriendly: true },
  music_museum: { label: "Music museum", kind: "activity", interests: ["music", "culture"], priceTier: 2, crowd: "low", energy: "low", indoor: true, durationMin: { min: 60, ideal: 90, max: 120 }, servesAlcohol: false, kidFriendly: true },
  gallery: { label: "Art gallery", kind: "activity", interests: ["art", "culture"], priceTier: 1, crowd: "low", energy: "low", indoor: true, durationMin: { min: 40, ideal: 60, max: 90 }, servesAlcohol: false, kidFriendly: true },
  heritage: { label: "Heritage site", kind: "activity", interests: ["history", "culture", "walks"], priceTier: 1, crowd: "high", energy: "medium", indoor: false, durationMin: { min: 45, ideal: 60, max: 90 }, servesAlcohol: false, kidFriendly: true },
  arts_centre: { label: "Arts centre", kind: "activity", interests: ["art", "culture", "music"], priceTier: 1, crowd: "low", energy: "low", indoor: true, durationMin: { min: 45, ideal: 60, max: 120 }, servesAlcohol: false, kidFriendly: true },
  music_venue: { label: "Live music venue", kind: "activity", interests: ["music", "nightlife"], priceTier: 2, crowd: "medium", energy: "medium", indoor: true, durationMin: { min: 60, ideal: 90, max: 150 }, servesAlcohol: false, kidFriendly: false },
  theatre: { label: "Theatre / performance", kind: "activity", interests: ["culture", "music", "art"], priceTier: 2, crowd: "medium", energy: "low", indoor: true, durationMin: { min: 90, ideal: 120, max: 150 }, servesAlcohol: false, kidFriendly: true },
  cinema: { label: "Cinema", kind: "activity", interests: ["movies"], priceTier: 2, crowd: "medium", energy: "low", indoor: true, durationMin: { min: 120, ideal: 150, max: 180 }, servesAlcohol: false, kidFriendly: true },
  bookstore: { label: "Bookstore", kind: "activity", interests: ["books", "culture"], priceTier: 0, crowd: "low", energy: "low", indoor: true, durationMin: { min: 25, ideal: 40, max: 60 }, servesAlcohol: false, kidFriendly: true },
  library: { label: "Library / reading room", kind: "activity", interests: ["books"], priceTier: 0, crowd: "low", energy: "low", indoor: true, durationMin: { min: 30, ideal: 45, max: 90 }, servesAlcohol: false, kidFriendly: true },
  market: { label: "Street market", kind: "activity", interests: ["shopping", "food", "culture", "walks"], priceTier: 1, crowd: "high", energy: "medium", indoor: false, durationMin: { min: 30, ideal: 45, max: 75 }, servesAlcohol: false, kidFriendly: true },
  mall: { label: "Shopping mall", kind: "activity", interests: ["shopping", "movies"], priceTier: 1, crowd: "high", energy: "medium", indoor: true, durationMin: { min: 45, ideal: 60, max: 120 }, servesAlcohol: false, kidFriendly: true },
  games: { label: "Games / board-game café", kind: "activity", interests: ["games"], priceTier: 2, crowd: "low", energy: "medium", indoor: true, durationMin: { min: 60, ideal: 90, max: 120 }, servesAlcohol: false, kidFriendly: true },
  fitness: { label: "Active outing", kind: "activity", interests: ["fitness", "nature"], priceTier: 1, crowd: "low", energy: "high", indoor: false, durationMin: { min: 45, ideal: 60, max: 120 }, servesAlcohol: false, kidFriendly: true },
  bar: { label: "Bar / pub", kind: "activity", interests: ["nightlife", "music"], priceTier: 3, crowd: "high", energy: "high", indoor: true, durationMin: { min: 60, ideal: 90, max: 120 }, servesAlcohol: true, kidFriendly: false },
  restaurant: { label: "Restaurant", kind: "food", interests: ["food"], priceTier: 2, crowd: "medium", energy: "low", indoor: true, durationMin: { min: 45, ideal: 60, max: 90 }, servesAlcohol: false, kidFriendly: true },
  cafe: { label: "Café", kind: "food", interests: ["food", "coffee"], priceTier: 1, crowd: "low", energy: "low", indoor: true, durationMin: { min: 30, ideal: 40, max: 60 }, servesAlcohol: false, kidFriendly: true },
  quick_eats: { label: "Quick eats", kind: "food", interests: ["food"], priceTier: 1, crowd: "high", energy: "low", indoor: null, durationMin: { min: 20, ideal: 30, max: 45 }, servesAlcohol: false, kidFriendly: true },
  dessert: { label: "Dessert / ice cream", kind: "food", interests: ["food"], priceTier: 1, crowd: "medium", energy: "low", indoor: null, durationMin: { min: 15, ideal: 20, max: 30 }, servesAlcohol: false, kidFriendly: true },
};

export function categoryOf(key: string): CategoryConfig {
  const c = CATEGORIES[key];
  if (!c) throw new Error(`Unknown category: ${key}`);
  return c;
}
