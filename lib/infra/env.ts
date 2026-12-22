import { z } from "zod";

/**
 * All runtime configuration, validated once. Every value is optional with a safe default,
 * so the app always boots (worst case: rule-based mode with mock data).
 * Secrets are read here and never leave the server: nothing in this module is NEXT_PUBLIC_.
 */

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? def : /^(1|true|yes|on)$/i.test(v.trim())));
const int = (def: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v) => {
      const n = v === undefined || v.trim() === "" ? def : Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
    });
const str = (def: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? def : v.trim()));
const list = (def: string) => str(def).transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean));

const EEA_UK_CH =
  "AT,BE,BG,HR,CY,CZ,DK,EE,FI,FR,DE,GR,HU,IE,IT,LV,LT,LU,MT,NL,PL,PT,RO,SK,SI,ES,SE,IS,LI,NO,GB,CH";

const EnvSchema = z.object({
  LLM_ENABLED: bool(true),
  LLM_PROVIDER_CHAIN: list("groq,gemini"),
  LLM_TIMEOUT_MS: int(12000, 1000, 60000),
  LLM_MAX_CALLS_PER_REQUEST: int(3, 0, 6),
  LLM_MAX_OUTPUT_TOKENS: int(1500, 200, 8000),
  LLM_CACHE_TTL_S: int(3600, 0, 86400),
  LLM_PER_IP_DAILY: int(20, 0, 10000),

  GROQ_API_KEY: str(""),
  GROQ_BASE_URL: str("https://api.groq.com/openai/v1"),
  GROQ_MODEL_PARSE: str("openai/gpt-oss-20b"),
  GROQ_MODEL_PERSONALISE: str("openai/gpt-oss-120b"),
  GROQ_STRICT_JSON_SCHEMA: bool(true),
  GROQ_REASONING_EFFORT: str("low"),

  GEMINI_API_KEY: str(""),
  GEMINI_BASE_URL: str("https://generativelanguage.googleapis.com/v1beta/openai"),
  GEMINI_MODEL_PARSE: str("gemini-3.6-flash"),
  GEMINI_MODEL_PERSONALISE: str("gemini-3.6-flash"),
  GEMINI_STRICT_JSON_SCHEMA: bool(true),
  GEMINI_REASONING_EFFORT: str(""),
  GEMINI_RESTRICTED_COUNTRIES: list(EEA_UK_CH),

  OPENROUTER_API_KEY: str(""),
  OPENROUTER_BASE_URL: str("https://openrouter.ai/api/v1"),
  OPENROUTER_MODEL_PARSE: str(""),
  OPENROUTER_MODEL_PERSONALISE: str(""),
  OPENROUTER_STRICT_JSON_SCHEMA: bool(false),
  OPENROUTER_REASONING_EFFORT: str(""),

  DATA_SOURCE: z
    .string()
    .optional()
    .transform((v) => (v?.trim().toLowerCase() === "mock" ? "mock" : "osm") as "osm" | "mock"),
  OSM_TIMEOUT_MS: int(12000, 2000, 30000),
  OVERPASS_URL: list("https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter"),
  NOMINATIM_URL: str("https://nominatim.openstreetmap.org"),
  OSM_USER_AGENT: str("saturday-planner-agent/0.1 (demo app; https://github.com/)"),

  RATE_LIMIT_PER_MIN: int(30, 1, 10000),
  REQUEST_DEADLINE_MS: int(45000, 5000, 280000),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

export function getEnv(): Env {
  if (!cached) cached = EnvSchema.parse(process.env);
  return cached;
}

/** Test hook: rebuild from an explicit record (merged over process.env). */
export function setEnvForTests(overrides: Record<string, string | undefined> | null) {
  cached = overrides === null ? null : EnvSchema.parse({ ...process.env, ...overrides });
}
