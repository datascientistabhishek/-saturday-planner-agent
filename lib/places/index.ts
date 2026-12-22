import { getEnv } from "@/lib/infra/env";
import { mockCity, mockPlaces } from "@/data/mock";
import { normaliseCity } from "@/lib/core/parsePreferences";
import type { GeoCity, Place } from "@/lib/schemas";
import { geocodeOSM, OsmError, searchPlacesOSM } from "./osm/client";

export interface GeocodeResult {
  geo: GeoCity | null;
  source: "osm" | "mock" | "none";
  note?: string;
}

/** Tool: geocodeCity — Nominatim first, curated table as fallback. */
export async function geocodeCity(city: string): Promise<GeocodeResult> {
  const key = normaliseCity(city);
  const env = getEnv();
  const fallback = mockCity(key);
  if (env.DATA_SOURCE === "mock") {
    return fallback ? { geo: fallback, source: "mock" } : { geo: null, source: "none", note: "City not in sample data" };
  }
  try {
    const geo = await geocodeOSM(city);
    if (geo) return { geo: fallback ? { ...geo, name: fallback.name } : geo, source: "osm" };
    return fallback
      ? { geo: fallback, source: "mock", note: "OSM did not recognise the city; used sample data" }
      : { geo: null, source: "none", note: "City not found" };
  } catch (e) {
    const kind = e instanceof OsmError ? e.kind : "network";
    return fallback
      ? { geo: fallback, source: "mock", note: `Geocoder ${kind}; used sample data` }
      : { geo: null, source: "none", note: `Geocoder ${kind}` };
  }
}

export interface GatherResult {
  places: Place[];
  /** Point the first leg starts from (centre of the area the places were drawn from). */
  origin: { lat: number; lon: number };
  sources: ("osm" | "mock")[];
  note?: string;
}

const MIN_ACTIVITIES = 4;
const MIN_FOOD = 2;

/** Tools getActivityOptions + getFoodOptions share one Overpass request to respect fair use. */
export async function gatherPlaces(geo: GeoCity, radiusM: number): Promise<GatherResult> {
  const env = getEnv();
  const key = normaliseCity(geo.name);
  const mock = mockPlaces(key);
  const mockGeo = mockCity(key);
  const mockResult = (note?: string): GatherResult => ({
    places: mock,
    origin: mockGeo ? { lat: mockGeo.lat, lon: mockGeo.lon } : { lat: geo.lat, lon: geo.lon },
    sources: mock.length ? ["mock"] : [],
    note,
  });

  if (env.DATA_SOURCE === "mock" || geo.source === "mock") return mockResult(geo.source === "mock" ? undefined : "DATA_SOURCE=mock");

  try {
    const osm = await searchPlacesOSM(geo, radiusM);
    const acts = osm.filter((p) => p.kind === "activity").length;
    const food = osm.filter((p) => p.kind === "food").length;
    if ((acts < MIN_ACTIVITIES || food < MIN_FOOD) && mock.length) {
      // Too thin: supplement with curated places (both are labelled by source in the UI).
      return {
        places: [...osm, ...mock],
        origin: { lat: geo.lat, lon: geo.lon },
        sources: osm.length ? ["osm", "mock"] : ["mock"],
        note: `OSM returned ${acts} activities / ${food} food places; supplemented with sample data`,
      };
    }
    return { places: osm, origin: { lat: geo.lat, lon: geo.lon }, sources: ["osm"] };
  } catch (e) {
    const kind = e instanceof OsmError ? e.kind : "network";
    if (mock.length) return mockResult(`Overpass ${kind}; used sample data`);
    return { places: [], origin: { lat: geo.lat, lon: geo.lon }, sources: [], note: `Overpass ${kind}; no sample data for this city` };
  }
}
