/**
 * SMO-55 (Handbook 5.1.2): Font View list mode's columns — which ones exist, which
 * are shown, how wide they are, and how each one sorts. Kept apart from the
 * component so the Node test runner can load it (type-only imports).
 */
import type { GlyphSummary } from "./backend";

export type ColumnKey =
  | "glyph" | "name" | "id" | "char" | "components" | "colorLabel" | "unicode" | "category" | "subcategory" | "script"
  | "lsb" | "rsb" | "width" | "lsbKey" | "rsbKey" | "widthKey"
  | "leftGroup" | "rightGroup" | "groups" | "state" | "export" | "note" | "lastChange" | "tags";

export type ColumnEdit = "number" | "text" | "tags" | "name" | "unicodes" | "key" | "note";

export interface Column {
  key: ColumnKey;
  label: string;
  /** Starting width in pixels; the last column also stretches to fill. */
  width: number;
  edit?: ColumnEdit;
  /** Glyph and Name always show; every other column can be hidden. */
  fixed?: boolean;
  /** Shown until the user hides it. */
  shown: boolean;
}

export const COLUMNS: Column[] = [
  { key: "glyph", label: "Glyph", width: 34, fixed: true, shown: true },
  { key: "name", label: "Name", width: 150, edit: "name", fixed: true, shown: true },
  { key: "id", label: "ID", width: 60, shown: false },
  { key: "char", label: "Char", width: 60, shown: false },
  { key: "components", label: "Components", width: 160, shown: false },
  { key: "colorLabel", label: "Colour", width: 56, shown: true },
  { key: "unicode", label: "Unicode", width: 80, edit: "unicodes", shown: true },
  { key: "category", label: "Category", width: 96, shown: true },
  { key: "subcategory", label: "Subcategory", width: 96, shown: true },
  { key: "script", label: "Script", width: 80, shown: true },
  { key: "lsb", label: "LSB", width: 60, edit: "number", shown: true },
  { key: "rsb", label: "RSB", width: 60, edit: "number", shown: true },
  { key: "width", label: "Width", width: 70, edit: "number", shown: true },
  { key: "lsbKey", label: "LSB key", width: 80, edit: "key", shown: false },
  { key: "rsbKey", label: "RSB key", width: 80, edit: "key", shown: false },
  { key: "widthKey", label: "Width key", width: 80, edit: "key", shown: false },
  { key: "leftGroup", label: "Left group", width: 96, edit: "text", shown: true },
  { key: "rightGroup", label: "Right group", width: 96, edit: "text", shown: true },
  { key: "groups", label: "Groups", width: 90, shown: false },
  { key: "state", label: "State", width: 80, shown: false },
  { key: "export", label: "Export", width: 60, shown: true },
  { key: "note", label: "Note", width: 160, edit: "note", shown: false },
  { key: "lastChange", label: "Last change", width: 140, shown: false },
  { key: "tags", label: "Tags", width: 150, edit: "tags", shown: true },
];

/** What the user changed: columns shown or hidden against the defaults, and widths. */
export interface ColumnPrefs {
  shown: Partial<Record<ColumnKey, boolean>>;
  widths: Partial<Record<ColumnKey, number>>;
  /** Columns the user moved, in their order; the rest follow in the default order. */
  order?: ColumnKey[];
}

export const MIN_WIDTH = 40;
export const MAX_WIDTH = 600;
const clampWidth = (w: number) => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(w)));

/** The columns (SMO-535); every other column is a right-click away. */
export const NEW_LAYOUT_PREFS: ColumnPrefs = {
  shown: { colorLabel: false, category: false, subcategory: false, script: false, leftGroup: false, rightGroup: false, tags: false, groups: true, state: true },
  widths: {},
  order: ["glyph", "name", "unicode", "width", "lsb", "rsb", "groups", "state", "export"],
};

/** Widths an earlier version stored along with any change, without the user setting them. */
const OLD_DEFAULTS: ColumnPrefs["widths"] = { name: 200, unicode: 90, width: 80, lsb: 70, rsb: 70 };

/** The stored preferences over its own defaults. */
export function parseNewPrefs(raw: string | null): ColumnPrefs {
  const kept = parsePrefs(raw);
  for (const [key, width] of Object.entries(OLD_DEFAULTS) as [ColumnKey, number][]) if (kept.widths[key] === width) delete kept.widths[key];
  return { shown: { ...NEW_LAYOUT_PREFS.shown, ...kept.shown }, widths: { ...NEW_LAYOUT_PREFS.widths, ...kept.widths }, order: kept.order ?? NEW_LAYOUT_PREFS.order };
}

/** Reads stored preferences, dropping anything unknown or malformed. */
export function parsePrefs(raw: string | null): ColumnPrefs {
  const prefs: ColumnPrefs = { shown: {}, widths: {} };
  let v: unknown;
  try { v = JSON.parse(raw ?? "null"); } catch { return prefs; }
  if (!v || typeof v !== "object") return prefs;
  const o = v as { shown?: Record<string, unknown>; widths?: Record<string, unknown>; order?: unknown };
  if (Array.isArray(o.order)) {
    const known = new Set<string>(COLUMNS.map((c) => c.key));
    const order = [...new Set(o.order.filter((k): k is ColumnKey => typeof k === "string" && known.has(k)))];
    if (order.length) prefs.order = order;
  }
  for (const c of COLUMNS) {
    const s = o.shown?.[c.key];
    if (typeof s === "boolean" && !c.fixed) prefs.shown[c.key] = s;
    const w = o.widths?.[c.key];
    if (typeof w === "number" && Number.isFinite(w)) prefs.widths[c.key] = clampWidth(w);
  }
  return prefs;
}

/** The columns to draw, in order. */
export function visibleColumns(prefs: ColumnPrefs): Column[] {
  return orderedColumns(prefs).filter((c) => c.fixed || (prefs.shown[c.key] ?? c.shown));
}

/** Every column, the moved ones first in the user's order. Glyph stays first. */
export function orderedColumns(prefs: ColumnPrefs): Column[] {
  const moved = (prefs.order ?? []).map((k) => COLUMNS.find((c) => c.key === k)).filter((c): c is Column => !!c);
  const rest = COLUMNS.filter((c) => !moved.includes(c));
  const all = [...moved, ...rest];
  return [...all.filter((c) => c.key === "glyph"), ...all.filter((c) => c.key !== "glyph")];
}

/** Drops column `from` where column `to` is (the Glyph column never moves). */
export function moveColumn(prefs: ColumnPrefs, from: ColumnKey, to: ColumnKey): ColumnPrefs {
  if (from === to || from === "glyph" || to === "glyph") return prefs;
  const keys = orderedColumns(prefs).map((c) => c.key);
  keys.splice(keys.indexOf(from), 1);
  keys.splice(keys.indexOf(to), 0, from);
  return { ...prefs, order: keys };
}

export function isShown(prefs: ColumnPrefs, key: ColumnKey): boolean {
  const c = COLUMNS.find((x) => x.key === key);
  return !!c && (!!c.fixed || (prefs.shown[key] ?? c.shown));
}

export function toggleColumn(prefs: ColumnPrefs, key: ColumnKey): ColumnPrefs {
  const c = COLUMNS.find((x) => x.key === key);
  if (!c || c.fixed) return prefs;
  return { ...prefs, shown: { ...prefs.shown, [key]: !isShown(prefs, key) } };
}

export function setWidth(prefs: ColumnPrefs, key: ColumnKey, width: number | null): ColumnPrefs {
  const widths = { ...prefs.widths };
  if (width === null) delete widths[key];
  else widths[key] = clampWidth(width);
  return { ...prefs, widths };
}

export const widthOf = (prefs: ColumnPrefs, c: Column) => prefs.widths[c.key] ?? c.width;

/** The space between columns, and at each end of a row. */
export const LIST_GAP = 12;

/** How far the Name column may shrink, until the user sizes it (a small window). */
const NAME_MIN = 96;

/** The CSS grid template: fixed widths, the spare room going to Name until the user
 *  sizes it, and to the last column after that. */
export function gridTemplate(cols: Column[], prefs: ColumnPrefs): string {
  const spare = prefs.widths.name === undefined ? cols.findIndex((c) => c.key === "name") : cols.length - 1;
  const least = (c: Column) => (c.key === "name" && prefs.widths.name === undefined ? NAME_MIN : widthOf(prefs, c));
  return cols.map((c, i) => (i === spare ? `minmax(${least(c)}px, 1fr)` : `${widthOf(prefs, c)}px`)).join(" ");
}

/** The table's minimum width: every shown column at its width. */
export function tableWidth(cols: Column[], prefs: ColumnPrefs): number {
  return cols.reduce((sum, c) => sum + (c.key === "name" && prefs.widths.name === undefined ? NAME_MIN : widthOf(prefs, c)), LIST_GAP * (cols.length + 1));
}

/** The value a column sorts by. Empty values sort after filled ones either way round. */
export function sortValue(g: GlyphSummary, key: ColumnKey): string | number | null {
  switch (key) {
    case "lsb": return g.lsb;
    case "rsb": return g.rsb;
    case "width": return g.width;
    case "export": return g.export ? 1 : 0;
    case "colorLabel":
      // Numbered labels in order; custom (RGBA) labels after them.
      if (g.colorLabel === undefined) return null;
      return typeof g.colorLabel === "number" ? g.colorLabel : 50;
    case "tags": return g.tags.length ? g.tags.join(", ") : null;
    case "unicode": return g.unicode;
    case "leftGroup": return g.leftGroup;
    case "rightGroup": return g.rightGroup;
    case "groups": return g.leftGroup ?? g.rightGroup;
    case "state": return g.svg ? 1 : 0;
    case "lsbKey": return g.metricsKeys?.left ?? null;
    case "rsbKey": return g.metricsKeys?.right ?? null;
    case "widthKey": return g.metricsKeys?.width ?? null;
    case "id": return g.glyphId ?? null;
    case "char": return g.character ?? null;
    case "components": return g.components?.[0] ?? null;
    case "note": return g.note ?? null;
    case "lastChange": return g.lastChange ?? null;
    case "glyph": case "name": return g.sortName ?? g.name;
    case "category": return g.category;
    case "subcategory": return g.subcategory || null;
    case "script": return g.script;
  }
}

/** Sorts glyphs by a column (stable); `dir` 1 ascending, -1 descending. */
export function sortGlyphs(glyphs: GlyphSummary[], key: ColumnKey, dir: 1 | -1): GlyphSummary[] {
  return glyphs
    .map((g, i) => ({ g, i, v: sortValue(g, key) }))
    .sort((a, b) => {
      const empty = Number(a.v === null || a.v === "") - Number(b.v === null || b.v === "");
      if (empty) return empty;
      let c = 0;
      if (typeof a.v === "number" && typeof b.v === "number") c = a.v - b.v;
      else c = String(a.v ?? "").localeCompare(String(b.v ?? ""));
      return c * dir || a.i - b.i;
    })
    .map((x) => x.g);
}

/** A stored last-change time for the list, in the reader's time zone; `—` when unset. */
export function formatLastChange(iso: string | undefined, locale?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(d);
}

/** The Char column's text: a combining mark stands on a dotted circle so it shows. */
export function charText(character: string | null | undefined): string {
  if (!character) return "";
  return /^\p{Mark}/u.test(character) ? `◌${character}` : character;
}
