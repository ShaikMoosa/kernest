/**
 * SMO-90 · Width and Height properties of smart components (Glyphs Handbook 9.2.3).
 *
 * A smart axis named "Width" or "Height" gets a handle on the edge of the component's
 * bounding box that grows with it. The backend sends (value, edge position) samples;
 * these helpers turn a dragged edge into a value and a value back into a handle
 * position, the same way as `smart::box_value` in kernest-core.
 */
import type { SmartHandle } from "./backend";

const horizontal = (h: SmartHandle) => h.edge === "left" || h.edge === "right";

/** The axis value that puts the handle's edge at `edge` (an x for Width, a y for Height). */
export function boxValue(h: SmartHandle, edge: number): number {
  const s = h.samples ?? [];
  if (s.length < 2) return h.value;
  let best: { d: number; v: number } | null = null;
  for (let i = 0; i + 1 < s.length; i++) {
    const [v0, e0] = s[i];
    const [v1, e1] = s[i + 1];
    if (edge < Math.min(e0, e1) || edge > Math.max(e0, e1)) continue;
    const v = Math.abs(e1 - e0) < 1e-9 ? v0 : v0 + ((edge - e0) / (e1 - e0)) * (v1 - v0);
    const d = Math.abs(v - h.value);
    if (!best || d < best.d) best = { d, v };
  }
  let v: number;
  if (best) v = best.v;
  else {
    const first = s[0], last = s[s.length - 1];
    v = Math.abs(edge - first[1]) <= Math.abs(edge - last[1]) ? first[0] : last[0];
  }
  return Math.min(Math.max(h.min, h.max), Math.max(Math.min(h.min, h.max), v));
}

/** Where the handle sits at `value`: on its edge, read off the samples. */
export function boxPoint(h: SmartHandle, value: number): [number, number] {
  const s = h.samples ?? [];
  let edge = horizontal(h) ? h.at[0] : h.at[1];
  for (let i = 0; i + 1 < s.length; i++) {
    const [v0, e0] = s[i];
    const [v1, e1] = s[i + 1];
    if (value < Math.min(v0, v1) || value > Math.max(v0, v1)) continue;
    edge = Math.abs(v1 - v0) < 1e-9 ? e0 : e0 + ((value - v0) / (v1 - v0)) * (e1 - e0);
    break;
  }
  return horizontal(h) ? [edge, h.at[1]] : [h.at[0], edge];
}

/** Whether to show a component's handle: anchor handles always, box handles only on a
 * selected component while the bounding box is shown. */
export function showHandle(h: SmartHandle, selected: boolean, showBoundingBox: boolean): boolean {
  return !h.edge || (selected && showBoundingBox);
}
