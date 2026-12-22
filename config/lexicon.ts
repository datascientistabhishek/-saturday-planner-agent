import type { Energy, Interest, Social } from "@/lib/schemas";

/** Synonyms → canonical interest. Matching is on whole words / phrases, case-insensitive. */
export const INTEREST_SYNONYMS: Record<Interest, string[]> = {
  food: ["food", "foodie", "eat", "eating", "lunch", "dinner", "brunch", "breakfast", "street food", "cuisine", "snacks", "restaurants", "dosa"],
  coffee: ["coffee", "cafe", "cafes", "café", "cafés", "tea", "chai", "filter coffee"],
  music: ["music", "live music", "concert", "concerts", "gig", "gigs", "jazz", "band", "bands", "singing", "songs", "classical music"],
  walks: ["walk", "walks", "walking", "stroll", "strolling", "wander", "wandering", "heritage walk", "promenade"],
  nature: ["nature", "park", "parks", "garden", "gardens", "greenery", "outdoors", "outdoor", "lake", "lakes", "trees", "birds", "sunset"],
  art: ["art", "arts", "gallery", "galleries", "painting", "exhibition", "exhibitions", "design", "craft", "crafts"],
  history: ["history", "historic", "historical", "heritage", "monument", "monuments", "palace", "fort", "architecture"],
  books: ["book", "books", "bookstore", "bookstores", "reading", "library", "literature"],
  shopping: ["shopping", "shop", "shops", "market", "markets", "flea market", "thrift", "souvenirs"],
  culture: ["culture", "cultural", "museum", "museums", "theatre", "theater", "dance", "local culture"],
  games: ["games", "gaming", "board games", "board game", "arcade", "bowling", "escape room"],
  fitness: ["fitness", "exercise", "run", "running", "cycling", "cycle", "hike", "hiking", "trek", "yoga", "sports"],
  nightlife: ["nightlife", "pub", "pubs", "bar", "bars", "club", "clubbing", "party", "drinks", "brewery"],
  movies: ["movie", "movies", "film", "films", "cinema"],
};

/** Mood vocabulary → signals. */
export const MOOD_SIGNALS: { words: string[]; energy?: Energy; social?: Social }[] = [
  { words: ["tired", "exhausted", "sleepy", "drained", "lazy", "low energy", "burnt out", "burned out", "worn out", "sore"], energy: "low" },
  { words: ["chill", "relaxed", "relaxing", "calm", "slow", "easy", "unwind", "cozy", "cosy", "peaceful", "quiet", "mellow"], energy: "low", social: "quiet" },
  { words: ["fun", "happy", "cheerful", "good", "curious", "playful"], },
  { words: ["energetic", "excited", "adventurous", "active", "pumped", "hyper", "restless"], energy: "high" },
  { words: ["social", "lively", "buzzing", "party", "celebrate", "celebration"], social: "lively", energy: "high" },
  { words: ["introvert", "alone", "solo", "me time", "recharge"], social: "quiet" },
  { words: ["romantic", "date"], social: "quiet" },
  { words: ["stressed", "anxious", "overwhelmed", "sad", "low", "bored"], energy: "low", social: "quiet" },
];

/** Constraint vocabulary. Anything not matched becomes an "unverifiable" constraint. */
export const CONSTRAINT_PATTERNS = {
  vegan: [/\bvegan\b/, /\bplant[- ]based\b/, /\bno dairy\b/],
  vegetarian: [/\bveg\b/, /\bvegetarian\b/, /\bveggie\b/, /\bno meat\b/, /\bpure veg\b/, /\bjain\b/],
  avoidCrowds: [/\bcrowd/, /\bquiet\b/, /\bpeaceful\b/, /\bno rush\b/, /\bnot busy\b/, /\bfewer people\b/, /\bless busy\b/],
  avoidAlcohol: [/\bno alcohol\b/, /\bsober\b/, /\bnon[- ]alcoholic\b/, /\bteetotal/, /\bno drinking\b/, /\bno bars?\b/, /\bno pubs?\b/],
  wheelchair: [/\bwheelchair\b/, /\baccessib/, /\bstep[- ]free\b/, /\bmobility\b/],
  indoorOnly: [/\bindoor/, /\bavoid (the )?(sun|heat|rain)\b/, /\bno outdoor/, /\bair[- ]?condition/],
  kidFriendly: [/\bkids?\b/, /\bchild/, /\bfamily\b/, /\btoddler/],
} as const;

/** Time phrases (minutes). Longest-match wins. */
export const TIME_PHRASES: [RegExp, number][] = [
  [/\b(full|whole|entire)\s+day\b|\ball\s+day\b/, 8 * 60],
  [/\bhalf\s*(a\s+)?day\b/, 4 * 60],
  [/\bafternoon\b/, 4 * 60],
  [/\bevening\b/, 4 * 60],
  [/\bmorning\b/, 3 * 60],
  [/\bcouple (of )?hours\b/, 2 * 60],
  [/\bfew hours\b/, 3 * 60],
];

/** Known cities to help the rule-based free-text parser (Nominatim handles the rest). */
export const KNOWN_CITIES = [
  "bangalore", "bengaluru", "mumbai", "bombay", "delhi", "new delhi", "pune", "hyderabad", "chennai", "kolkata",
  "ahmedabad", "jaipur", "goa", "kochi", "mysore", "mysuru", "chandigarh", "lucknow", "indore", "gurgaon", "gurugram", "noida",
  "london", "paris", "new york", "berlin", "tokyo", "singapore", "dubai", "san francisco", "sydney", "toronto", "amsterdam", "barcelona",
];

/** Common city aliases → canonical name used for mock-data lookup. */
export const CITY_ALIASES: Record<string, string> = {
  bengaluru: "bangalore",
  "bengaluru urban": "bangalore",
  bombay: "mumbai",
  "new delhi": "delhi",
  mysuru: "mysore",
  gurugram: "gurgaon",
};
