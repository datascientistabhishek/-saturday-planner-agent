import { describe, expect, it } from "vitest";
import { applyConstraintPhrase, detectMood, emptyConstraints, parseBudgetText, parsePreferencesRuleBased, parseTime } from "@/lib/core/parsePreferences";
import { structured, text } from "../helpers";

describe("parseTime", () => {
  it.each([
    ["4 hours", 240, null],
    ["1.5 hrs", 90, null],
    ["90 mins", 90, null],
    ["2h 30m", 150, null],
    ["2-6pm", 240, "14:00"],
    ["from 3 pm to 7 pm", 240, "15:00"],
    ["10:30am to 2pm", 210, "10:30"],
    ["11-3pm", 240, "11:00"],
    ["afternoon", 240, "14:00"],
    ["half day", 240, null],
    ["full day", 480, null],
    ["3", 180, null],
  ])("%s → %i min", (input, minutes, start) => {
    const t = parseTime(input);
    expect(t.minutes).toBe(minutes);
    expect(t.startTime).toBe(start);
  });
  it("returns low confidence for nonsense", () => {
    expect(parseTime("whenever")).toEqual({ minutes: null, startTime: null, confidence: "low" });
  });
});

describe("parseBudgetText", () => {
  it.each([
    ["budget of ₹2,000", 2000, "INR"],
    ["I have 1500 rupees", 1500, "INR"],
    ["$40 max", 40, "USD"],
    ["under 2k", 2000, null],
    ["free stuff only", 0, null],
    ["no idea", null, null],
  ])("%s", (input, amount, currency) => {
    expect(parseBudgetText(input)).toEqual({ amount, currency });
  });
});

describe("constraints & mood", () => {
  it("maps known constraint phrases and does not confuse non-veg", () => {
    const c = emptyConstraints();
    expect(applyConstraintPhrase("vegetarian", c)).toBe(true);
    expect(applyConstraintPhrase("avoid crowded places", c)).toBe(true);
    expect(c).toMatchObject({ diet: "vegetarian", avoidCrowds: true });
    const c2 = emptyConstraints();
    expect(applyConstraintPhrase("non-veg is fine", c2)).toBe(true);
    expect(c2.diet).toBeNull();
    const c3 = emptyConstraints();
    applyConstraintPhrase("vegan please", c3);
    expect(c3.diet).toBe("vegan");
  });
  it("keeps low energy for 'tired but wants fun'", () => {
    expect(detectMood("tired but wants to do something fun")).toMatchObject({ energy: "low", recognised: true });
    expect(detectMood("super energetic and social")).toMatchObject({ energy: "high", social: "lively" });
  });
});

describe("parsePreferencesRuleBased", () => {
  it("parses the assignment example fully without needing an LLM", () => {
    const { prefs, needsInterpretation } = parsePreferencesRuleBased(structured());
    expect(needsInterpretation).toBe(false);
    expect(prefs).toMatchObject({
      city: "Bangalore",
      budget: 2000,
      availableMinutes: 240,
      energy: "low",
      interests: ["food", "music", "walks"],
      constraints: { diet: "vegetarian", avoidCrowds: true },
      confidence: { city: "high", time: "high", budget: "high" },
    });
  });
  it("flags unknown phrases for interpretation and keeps them as unverifiable", () => {
    const { prefs, needsInterpretation } = parsePreferencesRuleBased(structured({ constraints: ["must have good wifi"], interests: ["pottery"] }));
    expect(needsInterpretation).toBe(true);
    expect(prefs.unverifiableConstraints).toEqual(["must have good wifi"]);
    expect(prefs.unrecognised).toContain('interest: "pottery"');
  });
  it("extracts what it can from free text", () => {
    const { prefs } = parsePreferencesRuleBased(text("Chill afternoon in Mumbai, budget ₹1500, love books and coffee, vegetarian"));
    expect(prefs).toMatchObject({ city: "Mumbai", budget: 1500, availableMinutes: 240, startTime: "14:00", energy: "low" });
    expect(prefs.interests).toEqual(expect.arrayContaining(["books", "coffee"]));
    expect(prefs.constraints.diet).toBe("vegetarian");
  });
  it("applies clarification answers", () => {
    const { prefs } = parsePreferencesRuleBased(text("something fun", { clarification: { round: 1, answers: { city: "Delhi", available_time: "3 hours" } } }));
    expect(prefs).toMatchObject({ city: "Delhi", availableMinutes: 180, confidence: { city: "high", time: "high" } });
  });
  it("clamps unrealistic time windows with an explanation", () => {
    const { prefs } = parsePreferencesRuleBased(structured({ available_time: "20 minutes" }));
    expect(prefs.availableMinutes).toBe(45);
    expect(prefs.assumptions.join(" ")).toMatch(/Stretched/);
  });
});
