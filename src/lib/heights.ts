// The numbers behind the Heights and lines page: overshoot, stems measured
// from letters, and how tall a line of text comes out.
import type { Metrics, Zone } from "./backend.ts";
import type { EditPath } from "./outline.ts";
import { inkRuns } from "./pointTools.ts";

/** The lines round letters overshoot, each with the way its zone goes. */
const overshot = (m: Metrics): [number, 1 | -1][] => [[0, -1], [m.xHeight, 1], [m.capHeight, 1], [m.ascender, 1]];

/** `zones` with every overshoot set to `amount`; zones elsewhere are kept. */
export function withOvershoot(zones: Zone[], metrics: Metrics, amount: number): Zone[] {
  const size = (way: number) => (amount ? way * amount : 0);
  const next = zones.map((z) => {
    const line = overshot(metrics).find(([position]) => position === z.position);
    return line ? { ...z, size: size(line[1]) } : z;
  });
  for (const [position, way] of overshot(metrics)) if (!next.some((z) => z.position === position)) next.push({ position, size: size(way) });
  return next;
}

/** The overshoot the zones have now, read at the x-height first. */
export function overshootOf(zones: Zone[], metrics: Metrics): number {
  for (const position of [metrics.xHeight, metrics.capHeight, 0]) {
    const zone = zones.find((z) => z.position === position);
    if (zone) return Math.abs(zone.size);
  }
  return 0;
}

/** The first width of ink across the glyph a quarter of the way up, and up its middle. */
function cut(paths: EditPath[], way: "across" | "up"): number | null {
  const nodes = paths.filter((p) => p.closed).flatMap((p) => p.nodes);
  if (!nodes.length) return null;
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  const low = Math.min(...ys);
  // A hair off the round number, so the line doesn't run along an edge.
  const line = way === "across" ? { y: low + (Math.max(...ys) - low) * 0.25 + 0.137 } : { x: (Math.min(...xs) + Math.max(...xs)) / 2 + 0.137 };
  return inkRuns(paths, line)[0] ?? null;
}

/** The upright stem and the flat bar: H's stem and crossbar, or n's stem and top. */
export function measuredStems(h: EditPath[], n: EditPath[]): { upright: number | null; flat: number | null } {
  return { upright: cut(h, "across") ?? cut(n, "across"), flat: cut(h, "up") ?? cut(n, "up") };
}

/** Line height over units per em, as export writes it: at least 1.2 unless set by hand. */
export function lineHeight(upm: number, metrics: Metrics, vertical: { typoAscender?: number | null; typoDescender?: number | null; typoLineGap?: number | null; hheaAscender?: number | null; hheaDescender?: number | null; hheaLineGap?: number | null } = {}): number {
  const ascender = vertical.typoAscender ?? metrics.ascender;
  const descender = vertical.typoDescender ?? metrics.descender;
  const gap = vertical.typoLineGap ?? Math.max(0, Math.round(upm * 1.2) - (ascender - descender));
  const total = (vertical.hheaAscender ?? ascender + gap) - (vertical.hheaDescender ?? descender) + (vertical.hheaLineGap ?? 0);
  return Math.round((total / upm) * 100) / 100;
}
