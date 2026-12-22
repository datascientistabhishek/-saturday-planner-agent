import { CATEGORIES } from "@/config/categories";
import type { DietSupport, Level, Place } from "@/lib/schemas";

export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/** Maps OSM tags to one of our categories (or null to ignore). Order matters: most specific first. */
export function categoryForTags(t: Record<string, string>): string | null {
  const amenity = t.amenity;
  if (amenity === "restaurant") return "restaurant";
  if (amenity === "cafe") return t.cuisine?.includes("board_game") ? "games" : "cafe";
  if (amenity === "fast_food" || amenity === "food_court") return "quick_eats";
  if (amenity === "ice_cream") return "dessert";
  if (amenity === "bar" || amenity === "pub" || amenity === "biergarten" || t.craft === "brewery") return "bar";
  if (amenity === "music_venue" || t.live_music === "yes") return "music_venue";
  if (amenity === "theatre") return "theatre";
  if (amenity === "cinema") return "cinema";
  if (amenity === "arts_centre") return "arts_centre";
  if (amenity === "library") return "library";
  if (amenity === "marketplace") return "market";
  if (t.tourism === "museum") return /music/i.test(t.name ?? "") ? "music_museum" : "museum";
  if (t.tourism === "gallery") return "gallery";
  if (t.tourism === "viewpoint") return "viewpoint";
  if (t.shop === "books") return "bookstore";
  if (t.shop === "mall") return "mall";
  if (t.leisure === "bowling_alley" || t.leisure === "amusement_arcade" || t.shop === "games") return "games";
  if (t.historic && ["castle", "fort", "palace", "monument", "ruins", "archaeological_site", "tomb"].includes(t.historic))
    return "heritage";
  if (t.leisure === "garden") return "garden";
  if (t.leisure === "park") return "park";
  return null;
}

const VEG_FRIENDLY_CUISINES = /(^|;)\s*(vegetarian|indian|south_indian|north_indian|udupi|gujarati|rajasthani|chaat|dosa|jain|thali)\s*(;|$)/;

function dietFromTags(t: Record<string, string>, key: "diet:vegetarian" | "diet:vegan"): DietSupport | null {
  const v = t[key];
  if (v === "only") return "only";
  if (v === "yes") return "yes";
  if (v === "no") return "no";
  return null;
}

export function osmToPlace(el: OsmElement, countryCode: string): Place | null {
  const t = el.tags ?? {};
  const name = t["name:en"] ?? t.name;
  if (!name || name.length > 90) return null;
  const category = categoryForTags(t);
  if (!category) return null;
  const cat = CATEGORIES[category]!;
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (lat === undefined || lon === undefined) return null;

  let vegetarian: DietSupport = dietFromTags(t, "diet:vegetarian") ?? "unknown";
  const vegan: DietSupport = dietFromTags(t, "diet:vegan") ?? "unknown";
  if (vegan === "only") vegetarian = "only";
  if (vegetarian === "unknown" && cat.kind === "food") {
    const cuisine = (t.cuisine ?? "").toLowerCase();
    if (/(^|;)\s*vegetarian\s*(;|$)/.test(cuisine)) vegetarian = "only";
    else if (category === "cafe" || category === "dessert") vegetarian = "likely";
    else if (countryCode === "in" && VEG_FRIENDLY_CUISINES.test(cuisine)) vegetarian = "likely";
  }

  let crowd: Level = cat.crowd;
  const famous = Boolean(t.wikidata || t.wikipedia);
  if (famous && ["heritage", "museum", "viewpoint", "market"].includes(category)) crowd = "high";

  let priceTier = cat.priceTier;
  if (t.fee === "no") priceTier = 0;
  else if (t.fee === "yes" && priceTier === 0) priceTier = 1;

  const wheelchair = t.wheelchair === "yes" ? "yes" : t.wheelchair === "limited" ? "limited" : t.wheelchair === "no" ? "no" : "unknown";
  const servesAlcohol = cat.servesAlcohol || t.bar === "yes" || t["drink:beer"] === "yes";

  return {
    id: `osm:${el.type}/${el.id}`,
    name,
    kind: cat.kind,
    category,
    lat,
    lon,
    interests: [...cat.interests],
    priceTier,
    vegetarian,
    vegan,
    crowd,
    energy: cat.energy,
    indoor: cat.indoor,
    wheelchair,
    servesAlcohol,
    kidFriendly: cat.kidFriendly,
    openingHours: t.opening_hours ?? null,
    note: t.cuisine ? `Cuisine: ${t.cuisine.replace(/_/g, " ").replace(/;/g, ", ")}` : undefined,
    source: "osm",
  };
}

export function buildOverpassQuery(lat: number, lon: number, radiusM: number, timeoutS: number): string {
  const a = `(around:${radiusM},${lat},${lon})`;
  const food = `(around:${Math.min(radiusM, 3500)},${lat},${lon})`;
  return `[out:json][timeout:${timeoutS}];
(
  nwr["leisure"~"^(park|garden)$"]["name"]${a};
  nwr["tourism"~"^(museum|gallery|viewpoint)$"]["name"]${a};
  nwr["historic"~"^(castle|fort|palace|monument|ruins|archaeological_site|tomb)$"]["name"]${a};
  nwr["amenity"~"^(theatre|cinema|arts_centre|music_venue|library|marketplace|bar|pub|biergarten)$"]["name"]${a};
  nwr["shop"~"^(books|mall|games)$"]["name"]${a};
  nwr["leisure"~"^(bowling_alley|amusement_arcade)$"]["name"]${a};
  nwr["amenity"~"^(restaurant|cafe|fast_food|food_court|ice_cream)$"]["name"]${food};
);
out center tags 1500;`;
}
