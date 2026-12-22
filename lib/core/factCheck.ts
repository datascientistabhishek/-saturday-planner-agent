/**
 * Tool: factCheckProse — LLM prose may only carry opinion and fit, never facts. Prices,
 * times, distances and durations are rendered from verified data, so any digit, currency,
 * URL or mention of a place outside the chosen itinerary causes the prose to be rejected.
 */
const CURRENCY = /[₹$€£¥]|\b(rs|inr|usd|eur|gbp|rupees?|dollars?|euros?|pounds?)\b/i;
const URL = /(https?:\/\/|www\.|\.(com|in|org|net|io)\b)/i;
const DIGIT = /\d/;
const MARKUP = /[<>]|\]\(|\*\*/;

export function factCheckProse(text: string, opts: { forbiddenNames: string[] }): string | null {
  if (!text.trim()) return "empty text";
  if (DIGIT.test(text)) return "contains numbers (prices/times/distances are not allowed in prose)";
  if (CURRENCY.test(text)) return "mentions currency";
  if (URL.test(text)) return "contains a link";
  if (MARKUP.test(text)) return "contains markup";
  const lower = text.toLowerCase();
  for (const name of opts.forbiddenNames) {
    const n = name.toLowerCase().trim();
    if (n.length >= 5 && lower.includes(n)) return `mentions a place outside the plan (${name})`;
  }
  return null;
}
