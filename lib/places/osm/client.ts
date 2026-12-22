import { getEnv } from "@/lib/infra/env";
import { getKV } from "@/lib/infra/kv";
import { costProfileFor } from "@/config/costs";
import type { GeoCity, Place } from "@/lib/schemas";
import { buildOverpassQuery, osmToPlace, type OsmElement } from "./tagMap";

export class OsmError extends Error {
  constructor(
    public kind: "timeout" | "http" | "network" | "parse",
    message: string,
  ) {
    super(message);
  }
}

/* Nominatim usage policy: max 1 request/second, identify the app, cache results. */
let nominatimChain: Promise<unknown> = Promise.resolve();
let lastNominatimAt = 0;

function throttleNominatim<T>(fn: () => Promise<T>): Promise<T> {
  const run = nominatimChain.then(async () => {
    const wait = lastNominatimAt + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastNominatimAt = Date.now();
    return fn();
  });
  nominatimChain = run.catch(() => undefined);
  return run;
}

async function fetchJson(url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch (e) {
    const name = (e as Error).name;
    throw new OsmError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network", String(e));
  }
  if (!res.ok) throw new OsmError("http", `HTTP ${res.status}`);
  try {
    return await res.json();
  } catch (e) {
    throw new OsmError("parse", String(e));
  }
}

const GEO_TYPES = new Set(["city", "town", "village", "municipality", "county", "state_district", "suburb", "city_district", "borough", "administrative", "hamlet", "quarter"]);

export async function geocodeOSM(city: string): Promise<GeoCity | null> {
  const env = getEnv();
  const key = `osm:geo:${city.toLowerCase()}`;
  const kv = getKV();
  const cached = await kv.get<GeoCity | { notFound: true }>(key);
  if (cached) return "notFound" in cached ? null : cached;

  const url = `${env.NOMINATIM_URL.replace(/\/$/, "")}/search?${new URLSearchParams({
    q: city,
    format: "jsonv2",
    limit: "1",
    addressdetails: "1",
    "accept-language": "en",
  })}`;
  const data = (await throttleNominatim(() =>
    fetchJson(url, { headers: { "User-Agent": env.OSM_USER_AGENT, Accept: "application/json" } }, env.OSM_TIMEOUT_MS),
  )) as Array<{ lat: string; lon: string; display_name: string; addresstype?: string; type?: string; name?: string; address?: { country_code?: string } }>;

  const hit = Array.isArray(data) ? data[0] : undefined;
  if (!hit || !(GEO_TYPES.has(hit.addresstype ?? "") || GEO_TYPES.has(hit.type ?? ""))) {
    await kv.set(key, { notFound: true }, 24 * 3600);
    return null;
  }
  const countryCode = (hit.address?.country_code ?? "").toLowerCase();
  const geo: GeoCity = {
    name: hit.name || city,
    displayName: hit.display_name,
    lat: Number(hit.lat),
    lon: Number(hit.lon),
    countryCode,
    currency: costProfileFor(countryCode).currency,
    source: "osm",
  };
  await kv.set(key, geo, 7 * 24 * 3600);
  return geo;
}

export async function searchPlacesOSM(geo: GeoCity, radiusM: number): Promise<Place[]> {
  const env = getEnv();
  const kv = getKV();
  const key = `osm:places:${geo.lat.toFixed(3)},${geo.lon.toFixed(3)}:${radiusM}`;
  const cached = await kv.get<Place[]>(key);
  if (cached) return cached;

  const timeoutS = Math.max(3, Math.floor(env.OSM_TIMEOUT_MS / 2000));
  const query = buildOverpassQuery(geo.lat, geo.lon, radiusM, timeoutS);
  let lastError: unknown = null;
  for (const endpoint of env.OVERPASS_URL) {
    try {
      const data = (await fetchJson(
        endpoint,
        {
          method: "POST",
          headers: { "User-Agent": env.OSM_USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ data: query }).toString(),
        },
        Math.max(3000, Math.floor(env.OSM_TIMEOUT_MS / Math.max(1, Math.min(2, env.OVERPASS_URL.length)))),
      )) as { elements?: OsmElement[]; remark?: string };
      if (!data.elements || (data.elements.length === 0 && data.remark && /error|timeout/i.test(data.remark))) {
        throw new OsmError("parse", `Overpass remark: ${(data.remark ?? "no elements").slice(0, 120)}`);
      }
      const places = dedupeByName(
        (data.elements ?? []).map((el) => osmToPlace(el, geo.countryCode)).filter((p): p is Place => p !== null),
        geo,
      );
      await kv.set(key, places, 3600);
      return places;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof OsmError ? lastError : new OsmError("network", String(lastError));
}

/** Chains have many branches with the same name: keep the branch closest to the centre. */
function dedupeByName(places: Place[], geo: GeoCity): Place[] {
  const best = new Map<string, Place>();
  const d = (p: Place) => (p.lat - geo.lat) ** 2 + (p.lon - geo.lon) ** 2;
  for (const p of places) {
    const k = `${p.category}:${p.name.toLowerCase()}`;
    const cur = best.get(k);
    if (!cur || d(p) < d(cur)) best.set(k, p);
  }
  return [...best.values()];
}
