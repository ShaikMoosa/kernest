/** Fit Curve's preset range (SMO-48), kept between sessions and shared by both views. */
import { useSyncExternalStore } from "react";

export interface FitRange { min: number; max: number }

const KEY = "kernest.fitCurve";

function read(): FitRange {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as { min?: unknown; max?: unknown } | null;
    if (v && typeof v.min === "number" && typeof v.max === "number") return { min: v.min, max: v.max };
  } catch { /* defaults */ }
  return { min: 55, max: 85 };
}

let current: FitRange | null = null;
const listeners = new Set<() => void>();
const get = () => (current ??= read());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};

export function setFitRange(range: FitRange) {
  current = range;
  try { localStorage.setItem(KEY, JSON.stringify(range)); } catch { /* not kept */ }
  listeners.forEach((l) => l());
}

/** The range in use: the font's `Fit Curve Panel Settings` parameter wins over the palette's own. */
export function useFitRange(fromFont: [number, number] | null | undefined): FitRange {
  const own = useSyncExternalStore(subscribe, get);
  return fromFont ? { min: fromFont[0], max: fromFont[1] } : own;
}
