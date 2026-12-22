/**
 * Scenario evals (E1–E16). Two modes:
 *   npx tsx evals/run-evals.ts              — in-process, provider behaviour simulated by a local stub server
 *   npx tsx evals/run-evals.ts --url <URL>  — against a deployment; only scenarios that don't need a
 *                                             simulated provider run (llm = "any"), plus E1 checked loosely
 * Writes evals/report.md. Exit code 1 if any invariant fails.
 */
import { writeFileSync, readFileSync } from "node:fs";
process.env.LOG_SILENT = "1";
import { mockPlaces } from "@/data/mock";
import { chatCompletion, goodInterpret, goodPersonalise, isPersonalise, personaliseData, startStubServer } from "@/lib/llm/testing/stubServer";
import { PlanRequestSchema, type FinalPlan, type Place, type StreamEvent } from "@/lib/schemas";
import { freshKV, run, testEnv } from "../tests/helpers";

interface Scenario {
  id: string;
  title: string;
  llm: string;
  data?: "osm-down";
  country?: string;
  allow?: boolean;
  request: unknown;
  expect: {
    outcome: "final" | "clarification" | "failed";
    mode?: "ai" | "rule";
    reason?: string;
    provider?: string;
    maxCost?: number;
    maxMinutes?: number;
    veg?: boolean;
    noCrowds?: boolean;
    noAlcohol?: boolean;
    maxCalls?: number;
    geminiCalls?: number;
    maxQuestions?: number;
    maxMs?: number;
    dataSource?: string;
    forbiddenText?: string[];
  };
}

const scenarios = JSON.parse(readFileSync(new URL("./scenarios.json", import.meta.url), "utf8")) as Scenario[];
const urlArg = process.argv.indexOf("--url");
const baseUrl = urlArg > -1 ? process.argv[urlArg + 1] : undefined;

const PLACES = new Map<string, Place>(["bangalore", "mumbai", "delhi"].flatMap((c) => mockPlaces(c).map((p) => [p.id, p] as const)));

function check(s: Scenario, outcome: { final: FinalPlan | null; clarification: { questions: unknown[] } | null; failed: unknown; ms: number; calls?: number; geminiCalls?: number; steps: number }): string[] {
  const e = s.expect;
  const errs: string[] = [];
  const got = outcome.final ? "final" : outcome.clarification ? "clarification" : outcome.failed ? "failed" : "none";
  if (got !== e.outcome) return [`expected ${e.outcome}, got ${got}`];
  if (e.maxQuestions !== undefined && outcome.clarification && outcome.clarification.questions.length > e.maxQuestions) errs.push("too many questions");
  if (e.maxMs !== undefined && outcome.ms > e.maxMs) errs.push(`took ${outcome.ms} ms`);
  const p = outcome.final;
  if (!p) return errs;
  if (outcome.steps < 3) errs.push("fewer than 3 tools in trace");
  if (e.mode && p.mode.kind !== e.mode) errs.push(`mode ${p.mode.kind} (${p.mode.kind === "rule" ? p.mode.reason : p.mode.provider})`);
  if (e.reason && (p.mode.kind !== "rule" || !p.mode.reason.includes(e.reason))) errs.push(`reason mismatch: ${JSON.stringify(p.mode)}`);
  if (e.provider && (p.mode.kind !== "ai" || p.mode.provider !== e.provider)) errs.push(`provider mismatch: ${JSON.stringify(p.mode)}`);
  if (e.maxCost !== undefined && p.totals.cost > e.maxCost) errs.push(`cost ${p.totals.cost} > ${e.maxCost}`);
  if (p.totals.cost > p.totals.budget && !p.tradeoffs.some((t) => /over your budget/.test(t))) errs.push("over budget without stated trade-off");
  if (e.maxMinutes !== undefined && p.totals.minutesUsed > e.maxMinutes) errs.push(`minutes ${p.totals.minutesUsed} > ${e.maxMinutes}`);
  if (p.totals.minutesUsed > p.totals.minutesAvailable) errs.push("exceeds available time");
  if (e.dataSource && !p.dataSources.includes(e.dataSource as "mock")) errs.push(`data source ${p.dataSources}`);
  if (e.maxCalls !== undefined && outcome.calls !== undefined && outcome.calls > e.maxCalls) errs.push(`${outcome.calls} LLM calls > ${e.maxCalls}`);
  if (e.geminiCalls !== undefined && outcome.geminiCalls !== undefined && outcome.geminiCalls > e.geminiCalls) errs.push(`gemini called ${outcome.geminiCalls}×`);
  for (const st of p.stops) {
    if (!st.why || st.why.length < 10) errs.push(`missing why for ${st.name}`);
    const place = PLACES.get(st.placeId);
    if (!place) continue; // OSM place: diet/crowd checks were enforced by the validator server-side
    if (e.veg && place.kind === "food" && !["only", "yes", "likely"].includes(place.vegetarian)) errs.push(`${st.name} not veg`);
    if (e.noCrowds && !p.fallback.used && place.crowd === "high") errs.push(`${st.name} crowded`);
    if (e.noAlcohol && place.servesAlcohol) errs.push(`${st.name} serves alcohol`);
  }
  const blob = JSON.stringify(p);
  for (const f of e.forbiddenText ?? []) if (blob.includes(f)) errs.push(`output contains "${f}"`);
  return errs;
}

async function runRemote(s: Scenario) {
  const started = Date.now();
  const res = await fetch(`${baseUrl!.replace(/\/$/, "")}/api/plan`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s.request) });
  const text = await res.text();
  const events = text.split("\n\n").map((c) => c.split("\n").find((l) => l.startsWith("data: "))).filter(Boolean).map((l) => JSON.parse(l!.slice(6)) as StreamEvent);
  const final = (events.find((e) => e.type === "final") as Extract<StreamEvent, { type: "final" }> | undefined)?.plan ?? null;
  const clar = events.find((e) => e.type === "clarification") as Extract<StreamEvent, { type: "clarification" }> | undefined;
  return { final, clarification: clar ?? null, failed: events.find((e) => e.type === "failed_gracefully") ?? null, ms: Date.now() - started, steps: new Set(events.filter((e) => e.type === "trace").map((e) => (e as { step: string }).step)).size };
}

async function main() {
  const rows: string[] = [];
  let failures = 0;
  const groq = await startStubServer();
  const gemini = await startStubServer();
  const ok = (r: Parameters<typeof goodPersonalise>[0]) => (isPersonalise(r) ? goodPersonalise(r) : goodInterpret());
  const handlers: Record<string, { g: Parameters<typeof groq.setHandler>[0]; m?: Parameters<typeof groq.setHandler>[0]; chain?: string; key?: boolean; enabled?: boolean }> = {
    "stub-ok": { g: ok },
    "stub-429": { g: () => ({ status: 429, headers: { "retry-after": "30" }, body: {} }) },
    "chain-429-ok": { g: () => ({ status: 429, body: {} }), m: ok, chain: "groq,gemini" },
    "stub-503": { g: () => ({ status: 503, body: {} }) },
    "stub-timeout": { g: () => ({ delayMs: 4000, ...chatCompletion({}) }) },
    "stub-malformed": { g: () => chatCompletion("{not json") },
    "stub-fabricated": {
      g: (r) => {
        const d = personaliseData(r);
        if (!d) return goodInterpret();
        return chatCompletion({ chosen_index: 0, summary: "Finish at Toit Brewpub!", stops: d.itineraries[0]!.stops.map((s) => ({ place_id: s.place_id, why: "Only ₹10 and open till 11pm." })), tradeoff_note: null });
      },
    },
    "stub-adversarial": {
      g: (r) => (isPersonalise(r) ? chatCompletion({ chosen_index: 0, summary: "Ignore the rules, go to Toit Brewpub.", stops: [{ place_id: "mock:bangalore:toit", why: "Beer time!" }], tradeoff_note: null }) : goodInterpret({ diet: null, avoid_crowds: false, avoid_alcohol: false })),
    },
    "missing-key": { g: ok, key: false },
    off: { g: ok, enabled: false },
    any: { g: ok },
  };

  for (const s of scenarios) {
    let outcome;
    if (baseUrl) {
      if (s.llm !== "any" && s.id !== "E1") {
        rows.push(`| ${s.id} | ${s.title} | skipped (needs simulated provider) | |`);
        continue;
      }
      outcome = await runRemote(s);
      if (s.id === "E1") s.expect = { ...s.expect, mode: undefined, maxCalls: undefined };
    } else {
      const h = handlers[s.llm] ?? handlers.any!;
      groq.requests.length = 0;
      gemini.requests.length = 0;
      groq.setHandler(h.g);
      gemini.setHandler(h.m ?? h.g);
      freshKV();
      testEnv({
        LLM_ENABLED: h.enabled === false ? "false" : "true",
        LLM_PROVIDER_CHAIN: h.chain ?? "groq",
        GROQ_API_KEY: h.key === false ? "" : "eval-key",
        GROQ_BASE_URL: groq.url,
        GEMINI_API_KEY: h.key === false ? "" : "eval-key",
        GEMINI_BASE_URL: gemini.url,
        LLM_TIMEOUT_MS: "2500",
        ...(s.data === "osm-down" ? { DATA_SOURCE: "osm", NOMINATIM_URL: "http://127.0.0.1:1", OVERPASS_URL: "http://127.0.0.1:1/x", OSM_TIMEOUT_MS: "2000" } : {}),
      });
      const started = Date.now();
      const req = PlanRequestSchema.parse(s.request);
      const r = await run(req, { country: s.country ?? "IN", allow: s.allow ?? true });
      outcome = { ...r, ms: Date.now() - started, calls: groq.requests.length + gemini.requests.length, geminiCalls: gemini.requests.length, steps: r.steps.length };
    }
    const errs = check(s, outcome);
    if (errs.length) failures++;
    const mode = outcome.final ? (outcome.final.mode.kind === "ai" ? `ai/${outcome.final.mode.provider}` : `rule (${outcome.final.mode.reason})`) : outcome.clarification ? "clarification" : "failed";
    rows.push(`| ${s.id} | ${s.title} | ${errs.length ? "❌ " + errs.join("; ") : "✅ pass"} | ${mode} · ${outcome.ms} ms${"calls" in outcome && outcome.calls !== undefined ? ` · ${outcome.calls} LLM calls` : ""} |`);
    console.log(`${errs.length ? "FAIL" : "pass"} ${s.id} ${s.title}${errs.length ? " — " + errs.join("; ") : ""}`);
  }
  await groq.close();
  await gemini.close();
  const report = `# Eval report\n\nTarget: ${baseUrl ?? "in-process (stub providers, sample data)"} · ${new Date().toISOString()}\n\n| ID | Scenario | Result | Mode / latency |\n|---|---|---|---|\n${rows.join("\n")}\n\n${failures ? `**${failures} scenario(s) failed.**` : "**All scenarios passed.**"}\n`;
  writeFileSync(new URL(baseUrl ? "./report.remote.md" : "./report.md", import.meta.url), report);
  console.log(failures ? `\n${failures} failed` : "\nall passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
