/**
 * Minimal key-value store used for caches, rate limits and circuit-breaker state.
 * Upstash Redis (free plan, REST API) is used when configured, so state is shared across
 * serverless instances; otherwise an in-memory store is used (per-instance, best effort).
 * No SDK dependency: the Upstash REST API is called with fetch.
 */
export interface KV {
  readonly kind: "upstash" | "memory";
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  /** Atomically increments a counter, setting its TTL when it is created. */
  incr(key: string, ttlSeconds: number): Promise<number>;
}

export class MemoryKV implements KV {
  readonly kind = "memory" as const;
  private store = new Map<string, { value: unknown; expiresAt: number }>();
  constructor(private maxEntries = 2000) {}

  private sweep() {
    if (this.store.size <= this.maxEntries) return;
    const now = Date.now();
    for (const [k, v] of this.store) if (v.expiresAt <= now) this.store.delete(k);
    // still too big: drop oldest insertions
    while (this.store.size > this.maxEntries) {
      const first = this.store.keys().next().value;
      if (first === undefined) break;
      this.store.delete(first);
    }
  }

  async get<T>(key: string): Promise<T | null> {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return hit.value as T;
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    this.sweep();
  }

  async incr(key: string, ttlSeconds: number): Promise<number> {
    const current = await this.get<number>(key);
    const next = (current ?? 0) + 1;
    const existing = this.store.get(key);
    this.store.set(key, {
      value: next,
      expiresAt: existing && current !== null ? existing.expiresAt : Date.now() + ttlSeconds * 1000,
    });
    this.sweep();
    return next;
  }
}

export class UpstashKV implements KV {
  readonly kind = "upstash" as const;
  constructor(
    private url: string,
    private token: string,
    private timeoutMs = 1500,
  ) {}

  private async pipeline(commands: (string | number)[][]): Promise<unknown[]> {
    const res = await fetch(`${this.url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(this.timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`);
    const body = (await res.json()) as { result?: unknown; error?: string }[];
    return body.map((r) => {
      if (r.error) throw new Error(`Upstash error: ${r.error}`);
      return r.result;
    });
  }

  async get<T>(key: string): Promise<T | null> {
    const [raw] = await this.pipeline([["GET", key]]);
    if (raw === null || raw === undefined) return null;
    try {
      return JSON.parse(String(raw)) as T;
    } catch {
      return null;
    }
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    await this.pipeline([["SET", key, JSON.stringify(value), "EX", Math.max(1, Math.round(ttlSeconds))]]);
  }

  async incr(key: string, ttlSeconds: number): Promise<number> {
    const [n] = await this.pipeline([
      ["INCR", key],
      ["EXPIRE", key, Math.max(1, Math.round(ttlSeconds)), "NX"],
    ]);
    return Number(n);
  }
}

/** Wraps a remote KV so that an outage degrades to memory instead of failing requests. */
export class ResilientKV implements KV {
  readonly kind: "upstash" | "memory";
  constructor(
    private primary: KV,
    private fallback: KV = new MemoryKV(),
  ) {
    this.kind = primary.kind;
  }
  async get<T>(key: string) {
    try {
      return await this.primary.get<T>(key);
    } catch {
      return this.fallback.get<T>(key);
    }
  }
  async set(key: string, value: unknown, ttl: number) {
    try {
      await this.primary.set(key, value, ttl);
    } catch {
      await this.fallback.set(key, value, ttl);
    }
  }
  async incr(key: string, ttl: number) {
    try {
      return await this.primary.incr(key, ttl);
    } catch {
      return this.fallback.incr(key, ttl);
    }
  }
}

let singleton: KV | null = null;

export function getKV(): KV {
  if (singleton) return singleton;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  singleton = url && token ? new ResilientKV(new UpstashKV(url, token)) : new MemoryKV();
  return singleton;
}

/** Test hook. */
export function setKVForTests(kv: KV | null) {
  singleton = kv;
}
