/** The pen tool's stroke settings (issue 210): with `on`, each new pen path is drawn with
 *  this stroke. Kept between sessions; off until turned on, so the pen draws outlines. */

import type { PathStroke, StrokeCap } from "./outline";

export interface PenStroke {
  on: boolean;
  width: number;
  /** Missing: the same as the width. */
  height?: number;
  join: NonNullable<PathStroke["join"]>;
  startCap: StrokeCap;
  endCap: StrokeCap;
}

const KEY = "kernest.penStroke";

export const DEFAULT_PEN_STROKE: PenStroke = { on: false, width: 40, join: "round", startCap: "butt", endCap: "butt" };

export function storedPenStroke(): PenStroke {
  try { return { ...DEFAULT_PEN_STROKE, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULT_PEN_STROKE; }
}

export function storePenStroke(s: PenStroke): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* a convenience only */ }
}

/** The settings as a path's stroke. */
export function penPathStroke({ width, height, join, startCap, endCap }: PenStroke): PathStroke {
  return { width, ...(height === undefined ? {} : { height }), position: 0, join, startCap, endCap };
}
