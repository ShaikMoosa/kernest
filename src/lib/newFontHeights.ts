// The heights New font's preview lets you drag (SMO-542), kept in a possible order:
// descender ≤ 0 < x-height ≤ cap height ≤ ascender.

import type { Metrics } from "./backend";

export type Height = "ascender" | "capHeight" | "xHeight" | "descender";

export function moveHeight(metrics: Metrics, height: Height, to: number): Metrics {
  const [low, high] = {
    ascender: [metrics.capHeight, 16384],
    capHeight: [metrics.xHeight, metrics.ascender],
    xHeight: [1, metrics.capHeight],
    descender: [-16384, 0],
  }[height];
  return { ...metrics, [height]: Math.min(high, Math.max(low, Math.round(to))) };
}
