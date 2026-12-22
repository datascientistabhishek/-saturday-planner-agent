import { CATEGORIES } from "@/config/categories";
import type { DietSupport, GeoCity, Level, Place } from "@/lib/schemas";

/**
 * Curated fallback data for when OpenStreetMap is unavailable (or DATA_SOURCE=mock).
 * These are real, well-known places; coordinates are approximate and opening hours are
 * typical values that users must confirm before going. Prices are tier estimates.
 */

interface Seed {
  id: string;
  name: string;
  category: keyof typeof CATEGORIES;
  lat: number;
  lon: number;
  oh?: string | null;
  veg?: DietSupport;
  vegan?: DietSupport;
  crowd?: Level;
  tier?: 0 | 1 | 2 | 3;
  alcohol?: boolean;
  wheelchair?: Place["wheelchair"];
  note?: string;
  extraInterests?: Place["interests"];
  /** Replaces the category interests when they would mislead (e.g. an arts centre with no music). */
  interests?: Place["interests"];
}

function build(city: string, seeds: Seed[]): Place[] {
  return seeds.map((s) => {
    const cat = CATEGORIES[s.category]!;
    return {
      id: `mock:${city}:${s.id}`,
      name: s.name,
      kind: cat.kind,
      category: s.category,
      lat: s.lat,
      lon: s.lon,
      interests: [...new Set([...(s.interests ?? cat.interests), ...(s.extraInterests ?? [])])],
      priceTier: s.tier ?? cat.priceTier,
      vegetarian: s.veg ?? (cat.kind === "food" ? "unknown" : "unknown"),
      vegan: s.vegan ?? "unknown",
      crowd: s.crowd ?? cat.crowd,
      energy: cat.energy,
      indoor: cat.indoor,
      wheelchair: s.wheelchair ?? "unknown",
      servesAlcohol: s.alcohol ?? cat.servesAlcohol,
      kidFriendly: cat.kidFriendly,
      openingHours: s.oh ?? null,
      note: s.note,
      source: "mock" as const,
    };
  });
}

export const MOCK_CITIES: Record<string, GeoCity> = {
  bangalore: { name: "Bangalore", displayName: "Bengaluru, Karnataka, India", lat: 12.9768, lon: 77.5901, countryCode: "in", currency: "INR", source: "mock" },
  mumbai: { name: "Mumbai", displayName: "Mumbai (South), Maharashtra, India", lat: 18.9388, lon: 72.8354, countryCode: "in", currency: "INR", source: "mock" },
  delhi: { name: "Delhi", displayName: "New Delhi, Delhi, India", lat: 28.6139, lon: 77.209, countryCode: "in", currency: "INR", source: "mock" },
};

export const MOCK_PLACES: Record<string, Place[]> = {
  bangalore: build("bangalore", [
    { id: "cubbon-park", name: "Cubbon Park", category: "park", lat: 12.9763, lon: 77.5929, oh: "Mo-Su 05:00-20:00", crowd: "medium", note: "Large shaded central park with walking trails" },
    { id: "lalbagh", name: "Lalbagh Botanical Garden", category: "garden", lat: 12.9507, lon: 77.5848, oh: "Mo-Su 06:00-19:00", tier: 1, crowd: "medium", note: "Historic botanical garden with a glasshouse and lake" },
    { id: "sankey-tank", name: "Sankey Tank", category: "lake", lat: 13.0093, lon: 77.5737, oh: "Mo-Su 05:30-09:00,16:00-20:00", crowd: "low", note: "Lakeside walking path in Malleshwaram" },
    { id: "ulsoor-lake", name: "Ulsoor Lake", category: "lake", lat: 12.983, lon: 77.62, oh: "Mo-Su 06:00-20:30", crowd: "low", note: "Calm lake promenade near MG Road" },
    { id: "ime", name: "Indian Music Experience Museum", category: "music_museum", lat: 12.9081, lon: 77.5867, oh: "Tu-Su 10:00-18:00", crowd: "low", wheelchair: "yes", note: "Interactive museum of Indian music with listening galleries" },
    { id: "ngma", name: "National Gallery of Modern Art", category: "gallery", lat: 12.9887, lon: 77.588, oh: "Tu-Su 10:00-17:00", crowd: "low", note: "Modern Indian art in a heritage mansion with gardens" },
    { id: "rangoli", name: "Rangoli Metro Art Center", category: "arts_centre", lat: 12.9756, lon: 77.6067, oh: "Tu-Su 10:00-20:00", tier: 0, crowd: "low", interests: ["art", "culture"], note: "Free art space along the MG Road boulevard" },
    { id: "bic", name: "Bangalore International Centre", category: "arts_centre", lat: 12.9606, lon: 77.64, oh: "Mo-Su 10:00-21:00", crowd: "low", extraInterests: ["music"], note: "Cultural centre with talks, concerts and a quiet terrace" },
    { id: "ranga-shankara", name: "Ranga Shankara", category: "theatre", lat: 12.9102, lon: 77.5838, oh: "Tu-Su 10:00-21:30", crowd: "medium", note: "Well-loved theatre with a small café" },
    { id: "palace", name: "Bangalore Palace", category: "heritage", lat: 12.9987, lon: 77.5921, oh: "Mo-Su 10:00-17:30", tier: 3, crowd: "high", note: "Tudor-style royal palace; entry and audio guide are paid" },
    { id: "vitm", name: "Visvesvaraya Industrial & Technological Museum", category: "museum", lat: 12.9752, lon: 77.5963, oh: "Mo-Su 09:30-18:00", crowd: "high", note: "Hands-on science museum, busy with families on weekends" },
    { id: "blossom", name: "Blossom Book House", category: "bookstore", lat: 12.9755, lon: 77.6047, oh: "Mo-Su 10:30-21:00", crowd: "medium", note: "Multi-floor second-hand bookstore on Church Street" },
    { id: "toit", name: "Toit Brewpub", category: "bar", lat: 12.9791, lon: 77.6408, oh: "Mo-Su 12:00-23:30", crowd: "high", veg: "yes", note: "Popular brewpub in Indiranagar" },
    // food
    { id: "mtr", name: "Mavalli Tiffin Rooms (MTR)", category: "restaurant", lat: 12.9552, lon: 77.5856, oh: "Tu-Su 06:30-11:00,12:30-21:00", veg: "only", tier: 1, crowd: "high", note: "Classic South Indian vegetarian restaurant; queues on weekends" },
    { id: "vidyarthi", name: "Vidyarthi Bhavan", category: "restaurant", lat: 12.9452, lon: 77.5713, oh: "Mo-Th,Sa,Su 06:30-11:30,14:00-20:00", veg: "only", tier: 1, crowd: "high", note: "Iconic dosa spot in Basavanagudi" },
    { id: "brahmins", name: "Brahmin's Coffee Bar", category: "quick_eats", lat: 12.9536, lon: 77.5694, oh: "Mo-Sa 06:00-12:00,15:00-19:00", veg: "only", tier: 1, crowd: "medium", note: "Tiny standing-only idli and coffee counter" },
    { id: "sattvam", name: "Sattvam", category: "restaurant", lat: 13.006, lon: 77.581, oh: "Mo-Su 12:00-15:30,19:00-23:00", veg: "only", vegan: "yes", tier: 2, crowd: "low", note: "Calm sattvic vegetarian restaurant" },
    { id: "dyu", name: "Dyu Art Cafe", category: "cafe", lat: 12.9353, lon: 77.623, oh: "Mo-Su 10:00-22:00", veg: "yes", tier: 1, crowd: "low", note: "Quiet café in a courtyard house with art on the walls" },
    { id: "matteo", name: "Matteo Coffea", category: "cafe", lat: 12.975, lon: 77.606, oh: "Mo-Su 08:00-23:00", veg: "yes", tier: 1, crowd: "medium", note: "Coffee house on Church Street" },
    { id: "corner-house", name: "Corner House Ice Creams", category: "dessert", lat: 12.9719, lon: 77.6083, oh: "Mo-Su 11:00-23:00", veg: "yes", tier: 1, crowd: "medium", note: "Local favourite for Death by Chocolate" },
    { id: "koshys", name: "Koshy's", category: "restaurant", lat: 12.9752, lon: 77.6014, oh: "Mo-Su 09:00-23:00", veg: "yes", tier: 2, crowd: "medium", alcohol: true, note: "Old-school all-day restaurant on St Marks Road" },
    { id: "rameshwaram", name: "The Rameshwaram Cafe", category: "quick_eats", lat: 12.9716, lon: 77.6411, oh: "Mo-Su 06:30-01:00", veg: "only", tier: 1, crowd: "high", note: "Very popular vegetarian tiffin spot; expect a crowd" },
  ]),
  mumbai: build("mumbai", [
    { id: "marine-drive", name: "Marine Drive", category: "promenade", lat: 18.944, lon: 72.823, oh: "24/7", crowd: "high", note: "Seafront promenade, best around sunset" },
    { id: "hanging-gardens", name: "Hanging Gardens", category: "garden", lat: 18.9566, lon: 72.8048, oh: "Mo-Su 05:00-21:00", crowd: "medium", note: "Terraced gardens on Malabar Hill" },
    { id: "csmvs", name: "Chhatrapati Shivaji Maharaj Vastu Sangrahalaya", category: "museum", lat: 18.9269, lon: 72.8326, oh: "Mo-Su 10:15-18:00", tier: 2, crowd: "medium", note: "Major museum of art and history in a heritage building" },
    { id: "jehangir", name: "Jehangir Art Gallery", category: "gallery", lat: 18.9272, lon: 72.8317, oh: "Mo-Su 11:00-19:00", tier: 0, crowd: "low", note: "Free rotating exhibitions in Kala Ghoda" },
    { id: "kala-ghoda", name: "Kala Ghoda art precinct", category: "heritage", lat: 18.928, lon: 72.832, oh: "24/7", tier: 0, crowd: "medium", note: "Walkable heritage district with galleries and murals" },
    { id: "kitab-khana", name: "Kitab Khana", category: "bookstore", lat: 18.933, lon: 72.8333, oh: "Mo-Su 10:30-20:00", crowd: "low", note: "Bookstore in a restored heritage building" },
    { id: "ncpa", name: "NCPA (National Centre for the Performing Arts)", category: "theatre", lat: 18.9256, lon: 72.8203, crowd: "medium", extraInterests: ["music"], note: "Concerts, theatre and dance at Nariman Point" },
    { id: "swati", name: "Swati Snacks", category: "restaurant", lat: 18.968, lon: 72.813, oh: "Mo-Su 12:00-22:45", veg: "only", tier: 2, crowd: "high", note: "Beloved Gujarati vegetarian snacks; waits are common" },
    { id: "thaker", name: "Shree Thaker Bhojanalay", category: "restaurant", lat: 18.948, lon: 72.829, oh: "Mo-Su 11:30-15:30,19:00-22:30", veg: "only", tier: 2, crowd: "medium", note: "Unlimited Gujarati thali" },
    { id: "kyani", name: "Kyani & Co.", category: "cafe", lat: 18.9445, lon: 72.829, oh: "Mo-Sa 07:00-21:00", veg: "yes", tier: 1, crowd: "medium", note: "Historic Irani café" },
    { id: "kg-cafe", name: "Kala Ghoda Café", category: "cafe", lat: 18.9295, lon: 72.8318, oh: "Mo-Su 08:00-23:00", veg: "yes", tier: 2, crowd: "medium", note: "Airy café and bakery" },
    { id: "leopold", name: "Leopold Cafe", category: "restaurant", lat: 18.9227, lon: 72.8317, oh: "Mo-Su 07:30-24:00", veg: "yes", tier: 2, crowd: "high", alcohol: true, note: "Famous Colaba café-bar" },
  ]),
  delhi: build("delhi", [
    { id: "lodhi", name: "Lodhi Garden", category: "garden", lat: 28.5931, lon: 77.2197, oh: "Mo-Su 06:00-20:00", crowd: "medium", extraInterests: ["history"], note: "Park with 15th-century tombs and walking loops" },
    { id: "sunder-nursery", name: "Sunder Nursery", category: "garden", lat: 28.593, lon: 77.2445, oh: "Mo-Su 07:00-19:00", tier: 1, crowd: "low", note: "Restored heritage park with lawns and ponds" },
    { id: "humayun", name: "Humayun's Tomb", category: "heritage", lat: 28.5933, lon: 77.2507, oh: "Mo-Su 06:00-18:00", tier: 2, crowd: "medium", note: "UNESCO-listed Mughal garden tomb" },
    { id: "national-museum", name: "National Museum", category: "museum", lat: 28.6118, lon: 77.2194, oh: "Tu-Su 10:00-18:00", tier: 1, crowd: "medium", note: "India's largest museum of art and history" },
    { id: "knma", name: "Kiran Nadar Museum of Art", category: "gallery", lat: 28.5285, lon: 77.219, oh: "Tu-Su 10:30-18:30", tier: 0, crowd: "low", note: "Free private museum of modern and contemporary art" },
    { id: "ihc", name: "India Habitat Centre", category: "arts_centre", lat: 28.5891, lon: 77.2251, oh: "Mo-Su 10:00-21:00", crowd: "low", extraInterests: ["music"], note: "Exhibitions, talks and free evening performances" },
    { id: "faqir-chand", name: "Faqir Chand & Sons", category: "bookstore", lat: 28.6002, lon: 77.227, oh: "Mo-Su 10:30-19:30", crowd: "low", note: "Independent bookstore in Khan Market since 1951" },
    { id: "hauz-khas", name: "Hauz Khas Deer Park & Lake", category: "park", lat: 28.5535, lon: 77.1945, oh: "Mo-Su 05:00-19:00", crowd: "medium", note: "Lake, ruins and a deer enclosure" },
    { id: "piano-man", name: "The Piano Man Jazz Club", category: "music_venue", lat: 28.5626, lon: 77.1956, oh: "Mo-Su 12:00-24:00", tier: 3, crowd: "medium", alcohol: true, veg: "yes", note: "Intimate live jazz venue" },
    { id: "saravana", name: "Saravana Bhavan (Connaught Place)", category: "restaurant", lat: 28.6315, lon: 77.2167, oh: "Mo-Su 08:00-22:30", veg: "only", tier: 1, crowd: "high", note: "South Indian vegetarian chain, busy at lunch" },
    { id: "sagar-ratna", name: "Sagar Ratna (Defence Colony)", category: "restaurant", lat: 28.5741, lon: 77.2306, oh: "Mo-Su 08:00-23:00", veg: "only", tier: 1, crowd: "medium", note: "Vegetarian South Indian restaurant" },
    { id: "cafe-lota", name: "Cafe Lota", category: "restaurant", lat: 28.6136, lon: 77.242, oh: "Mo-Su 08:00-21:30", veg: "yes", tier: 2, crowd: "low", note: "Modern Indian food inside the Crafts Museum" },
    { id: "kunzum", name: "Kunzum Travel Cafe", category: "cafe", lat: 28.5537, lon: 77.194, oh: "Tu-Su 11:00-19:30", veg: "yes", tier: 0, crowd: "low", note: "Pay-what-you-like café with travel books" },
  ]),
};

export function mockCity(normalisedCity: string): GeoCity | null {
  return MOCK_CITIES[normalisedCity] ?? null;
}

export function mockPlaces(normalisedCity: string): Place[] {
  return MOCK_PLACES[normalisedCity] ?? [];
}

export const MOCK_CITY_NAMES = Object.values(MOCK_CITIES).map((c) => c.name);
