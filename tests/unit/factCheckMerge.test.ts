import { describe, expect, it } from "vitest";
import { factCheckProse } from "@/lib/core/factCheck";
import { mergePreferences } from "@/lib/core/merge";
import { parsePreferencesRuleBased } from "@/lib/core/parsePreferences";
import { InterpretOutputSchema } from "@/lib/llm/tasks";
import { parseDurationS } from "@/lib/llm/providers/openaiCompatible";
import { categoryForTags, osmToPlace } from "@/lib/places/osm/tagMap";
import { redact } from "@/lib/infra/logger";
import { structured, text } from "../helpers";

describe("factCheckProse", () => {
  const forbidden = ["Toit Brewpub", "Vidyarthi Bhavan"];
  it.each([
    ["A calm garden walk that suits a slow day.", null],
    ["Costs only ₹200 here.", /numbers|currency/],
    ["Open till 9pm.", /numbers/],
    ["Just 2 km away.", /numbers/],
    ["See https://example.com for more.", /link/],
    ["Then pop over to Toit Brewpub for a beer.", /outside the plan/],
    ["Great **bold** choice", /markup/],
  ])("%s", (t, expected) => {
    const r = factCheckProse(t, { forbiddenNames: forbidden });
    if (expected === null) expect(r).toBeNull();
    else expect(r).toMatch(expected);
  });
});

const llm = (o: Record<string, unknown>) =>
  InterpretOutputSchema.parse({
    city: null, budget: null, currency: null, available_minutes: null, start_time: null, interests: [], energy: null, social: null,
    diet: null, avoid_crowds: null, avoid_alcohol: null, wheelchair: null, indoor_only: null, kid_friendly: null,
    understood_phrases: [], other_constraints: [], confidence: { city: "low", time: "low", budget: "low" }, ...o,
  });

describe("mergePreferences", () => {
  it("never removes stated constraints or overrides explicit fields", () => {
    const { prefs } = parsePreferencesRuleBased(structured());
    const { prefs: merged } = mergePreferences(prefs, llm({ city: "Paris", budget: 99999, diet: null, avoid_crowds: false, available_minutes: 600 }));
    expect(merged.city).toBe("Bangalore");
    expect(merged.budget).toBe(2000);
    expect(merged.availableMinutes).toBe(240);
    expect(merged.constraints).toMatchObject({ diet: "vegetarian", avoidCrowds: true });
  });
  it("fills gaps and tightens constraints from free text", () => {
    const { prefs } = parsePreferencesRuleBased(text("want something low key, no booze, my friend uses a wheelchair"));
    const { prefs: merged, changes } = mergePreferences(prefs, llm({ city: "Pune", available_minutes: 180, avoid_alcohol: true, wheelchair: true, interests: ["art", "nonsense"], energy: "low", confidence: { city: "medium", time: "medium", budget: "low" } }));
    expect(merged).toMatchObject({ city: "Pune", availableMinutes: 180, energy: "low", constraints: { avoidAlcohol: true, wheelchair: true } });
    expect(merged.interests).toContain("art");
    expect(merged.interests).not.toContain("nonsense");
    expect(changes.length).toBeGreaterThan(0);
  });
  it("tightens constraints but never drops a user-stated unverifiable phrase", () => {
    const { prefs } = parsePreferencesRuleBased(structured({ constraints: ["no stairs please", "good wifi"] }));
    const { prefs: merged } = mergePreferences(prefs, llm({ wheelchair: true, understood_phrases: ["no stairs please", "good wifi"], other_constraints: ["quiet corner seating"] }));
    expect(merged.constraints.wheelchair).toBe(true);
    expect(merged.unverifiableConstraints).toEqual(["no stairs please", "good wifi", "quiet corner seating"]);
  });
});

describe("misc helpers", () => {
  it("parses provider reset durations", () => {
    expect(parseDurationS("2m59.56s")).toBe(180);
    expect(parseDurationS("7.66s")).toBe(8);
    expect(parseDurationS("30")).toBe(30);
    expect(parseDurationS(null)).toBeUndefined();
  });
  it("maps OSM tags to categories and diet support", () => {
    expect(categoryForTags({ amenity: "restaurant" })).toBe("restaurant");
    expect(categoryForTags({ leisure: "park" })).toBe("park");
    expect(categoryForTags({ amenity: "pub" })).toBe("bar");
    expect(categoryForTags({ shop: "supermarket" })).toBeNull();
    const p = osmToPlace({ type: "node", id: 1, lat: 1, lon: 2, tags: { amenity: "restaurant", name: "X", cuisine: "south_indian" } }, "in");
    expect(p?.vegetarian).toBe("likely");
    const q = osmToPlace({ type: "node", id: 2, lat: 1, lon: 2, tags: { amenity: "restaurant", name: "Y", "diet:vegetarian": "only" } }, "us");
    expect(q?.vegetarian).toBe("only");
    expect(osmToPlace({ type: "node", id: 3, lat: 1, lon: 2, tags: { amenity: "restaurant" } }, "in")).toBeNull();
  });
  it("redacts API keys from logs", () => {
    expect(redact("key gsk_abcdefghijklmnop and AIzaSyA1234567890abcdefghijk")).not.toMatch(/gsk_|AIza/);
  });
});
