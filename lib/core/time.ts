import opening_hours from "opening_hours";
import { pad2 } from "./parsePreferences";

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function fromMinutes(total: number): string {
  const t = ((Math.round(total) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(t / 60))}:${pad2(t % 60)}`;
}

/** The Saturday being planned: today if it is Saturday, otherwise the coming Saturday. */
export function planningSaturday(now = new Date()): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const delta = (6 - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + delta);
  return d;
}

export function saturdayLabel(d: Date): string {
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* ------------------------------------------------------------------ */
/* Opening hours                                                       */
/* ------------------------------------------------------------------ */

export type HoursState = "open" | "closed" | "unknown";

type OH = InstanceType<typeof opening_hours>;
const parsed = new Map<string, OH | null>();

function getOH(value: string, countryCode: string): OH | null {
  const key = `${countryCode}|${value}`;
  if (parsed.has(key)) return parsed.get(key)!;
  let oh: OH | null = null;
  try {
    // Holiday rules (PH/SH) need a location; without one they throw and we report "unknown".
    oh = new opening_hours(value, { address: { country_code: countryCode || "in", state: "" }, lat: 0, lon: 0 } as never);
  } catch {
    oh = null;
  }
  if (parsed.size > 5000) parsed.clear();
  parsed.set(key, oh);
  return oh;
}

/**
 * Checks whether a place is open for the whole window [startMin, endMin) on the given day.
 * Samples the start, every 30 minutes and the last minute.
 */
export function hoursState(value: string | null, day: Date, startMin: number, endMin: number, countryCode: string): HoursState {
  if (!value) return "unknown";
  const oh = getOH(value, countryCode);
  if (!oh) return "unknown";
  const points: number[] = [];
  for (let m = startMin; m < endMin; m += 30) points.push(m);
  points.push(Math.max(startMin, endMin - 1));
  try {
    for (const m of points) {
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m);
      if (oh.getUnknown(at)) return "unknown";
      if (!oh.getState(at)) return "closed";
    }
    return "open";
  } catch {
    return "unknown";
  }
}

/** True if the place is open at some point within the window (used to pre-filter candidates). */
export function opensWithin(value: string | null, day: Date, startMin: number, endMin: number, countryCode: string): HoursState {
  if (!value) return "unknown";
  const oh = getOH(value, countryCode);
  if (!oh) return "unknown";
  try {
    let unknown = false;
    for (let m = startMin; m < endMin; m += 30) {
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m);
      if (oh.getUnknown(at)) unknown = true;
      else if (oh.getState(at)) return "open";
    }
    return unknown ? "unknown" : "closed";
  } catch {
    return "unknown";
  }
}
