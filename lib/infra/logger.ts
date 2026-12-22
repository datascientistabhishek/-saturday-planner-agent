/**
 * Structured JSON logs (Vercel captures stdout). Never pass raw user text or secrets here;
 * callers log summaries, counts and error kinds only.
 */
type Level = "info" | "warn" | "error";

const SECRET_PATTERN = /(gsk_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{20,}|sk-or-[A-Za-z0-9-]{8,}|Bearer\s+[A-Za-z0-9._-]+)/g;

export function redact(value: string): string {
  return value.replace(SECRET_PATTERN, "[redacted]");
}

export function log(level: Level, event: string, fields: Record<string, unknown> = {}) {
  if (process.env.NODE_ENV === "test" || process.env.VITEST || process.env.LOG_SILENT === "1") return;
  const line = redact(JSON.stringify({ level, event, t: new Date().toISOString(), ...fields }));
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
