import type { NodeRef, TtHint } from "./backend";
import type { EditPath } from "./outline";
import { t } from "./i18n";

/** The instruction's name and, for those with one, its key in the Instructor. */
export function hintName(h: TtHint): string {
  switch (h.kind) {
    case "anchor": return t("Snap (A)");
    case "stem": return t("Stem (S)");
    case "align": return t("Shift (F)");
    case "interpolate": return t("Interpolate (G)");
    case "delta": return t("Delta (E)");
    case "diagonal": return t("Diagonal");
  }
}

const node = (paths: EditPath[], r?: NodeRef | null) => (r ? paths[r[0]]?.nodes[r[1]] : undefined);

/** How far apart a stem hint's two points are, and where its middle is. */
export function stemSpan(h: TtHint, paths: EditPath[]): { length: number; x: number } | null {
  const a = node(paths, h.origin), b = node(paths, h.target);
  if (h.kind !== "stem" || !a || !b) return null;
  return { length: Math.round(Math.abs(h.horizontal ? b.y - a.y : b.x - a.x)), x: (a.x + b.x) / 2 };
}

/** A hint's line in the panel's list: "Left stem 90", "Snaps to Baseline". */
export function hintRow(h: TtHint, paths: EditPath[], metrics: LineHeights): { label: string; value: number | null } {
  const span = stemSpan(h, paths);
  if (span) {
    if (h.horizontal) return { label: t("Stem"), value: span.length };
    const xs = paths.flatMap((p) => p.nodes.map((n) => n.x));
    return { label: span.x < (Math.min(...xs) + Math.max(...xs)) / 2 ? t("Left stem") : t("Right stem"), value: span.length };
  }
  const at = node(paths, h.origin);
  return { label: h.kind === "anchor" && h.horizontal && at ? snapLabel(at.y, metrics) : hintName(h), value: null };
}

export interface LineHeights { ascender: number; capHeight: number; xHeight: number; descender: number }

/** What an up-and-down snap at height `y` catches. */
export function snapLabel(y: number, m: LineHeights): string {
  if (y === 0) return t("Snaps to Baseline");
  if (y === m.capHeight) return t("Snaps to Cap line");
  if (y === m.xHeight) return t("Snaps to x-height");
  if (y === m.ascender) return t("Snaps to Ascender");
  if (y === m.descender) return t("Snaps to Descender");
  return t("Snaps to the grid");
}
