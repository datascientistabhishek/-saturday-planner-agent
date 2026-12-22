// Fails if (1) any LLM/KV variable is exposed via NEXT_PUBLIC_, or (2) the built client bundle
// contains key-like strings or server-only env names. Run after `next build`.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const errors = [];
const SRC_DIRS = ["app", "components", "lib", "config", "data"];
const PUBLIC_LLM = /NEXT_PUBLIC_[A-Z_]*(GROQ|GEMINI|OPENROUTER|LLM|UPSTASH|API_KEY|TOKEN)/;
const KEY_LIKE = /(gsk_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|sk-or-v1-[A-Za-z0-9]{20,})/;
const SERVER_ENV = /(GROQ_API_KEY|GEMINI_API_KEY|OPENROUTER_API_KEY|UPSTASH_REDIS_REST_TOKEN)/;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

for (const f of SRC_DIRS.flatMap((d) => walk(d))) {
  const text = readFileSync(f, "utf8");
  if (PUBLIC_LLM.test(text)) errors.push(`${f}: exposes an LLM/KV variable via NEXT_PUBLIC_`);
  if (KEY_LIKE.test(text)) errors.push(`${f}: contains a key-like string`);
}

const clientFiles = walk(".next/static").filter((f) => f.endsWith(".js"));
if (!clientFiles.length) console.warn("check-secrets: no .next/static bundle found (run `next build` first) — skipped bundle scan");
for (const f of clientFiles) {
  const text = readFileSync(f, "utf8");
  if (KEY_LIKE.test(text)) errors.push(`${f}: client bundle contains a key-like string`);
  if (SERVER_ENV.test(text)) errors.push(`${f}: client bundle references a server-only env var`);
}

if (errors.length) {
  console.error("Secret check failed:\n" + errors.map((e) => " - " + e).join("\n"));
  process.exit(1);
}
console.log(`Secret check passed (${clientFiles.length} client files scanned).`);
