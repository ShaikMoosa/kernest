import { svgBounds } from "../../lib/outline";
import { type AlignOp, type Annotation, type HoiKind, type TtPreview, type ComponentEdit, type ComponentView } from "../../lib/backend";
import { type EditPath } from "../../lib/outline";
import { t, tn } from "../../lib/i18n";
import { type Tool } from "../EditToolbar";

export type AnnotSub = "select" | Annotation["kind"];
export interface Pt { x: number; y: number }
export interface View { s: number; ox: number; oy: number }
/** A component as drawn: the server's outline plus a live offset while dragging. */
export interface Comp extends ComponentView { dx: number; dy: number }
/** The box of a part's outline where it is drawn now; null when it has none. */
export function partBox(c: Comp) {
  const b = svgBounds(c.svg);
  return b && { minX: b.minX + c.dx, maxX: b.maxX + c.dx, minY: b.minY + c.dy, maxY: b.maxY + c.dy };
}
/** A part's matrix after scaling it about `origin`. */
export function scaledPart(c: Comp, origin: { x: number; y: number }, sx: number, sy: number): number[] {
  const [a, b, d, e, x, y] = c.transform;
  return [a * sx, b * sy, d * sx, e * sy, origin.x + (x + c.dx - origin.x) * sx, origin.y + (y + c.dy - origin.y) * sy];
}
export type GuideScope = "local" | "global";
export interface GuideRef { scope: GuideScope; index: number }
export const SELECT_SHAPE_KEY = "kernest.selectShape";
/** Height the floating tool bar takes at the bottom of the canvas, with its margin (px). */
export const TOOLBAR_SPACE = 88;
/** Room for the headings over side-by-side masters. */
export const SPLIT_HEAD_SPACE = 56;
export function storedSelectShape(): "rect" | "lasso" {
  try { return localStorage.getItem(SELECT_SHAPE_KEY) === "lasso" ? "lasso" : "rect"; } catch { return "rect"; }
}
/** The Transform panel's align and distribute buttons: operation, label, icon. */
export const ALIGN_BUTTONS: [AlignOp, string, React.ReactNode][] = [
  ["left", "Align left", <><path d="M4 3v18" /><rect x="7" y="6" width="11" height="4" rx="1" /><rect x="7" y="14" width="7" height="4" rx="1" /></>],
  ["h-center", "Align centres horizontally", <><path d="M12 3v18" /><rect x="5" y="6" width="14" height="4" rx="1" /><rect x="8" y="14" width="8" height="4" rx="1" /></>],
  ["right", "Align right", <><path d="M20 3v18" /><rect x="6" y="6" width="11" height="4" rx="1" /><rect x="10" y="14" width="7" height="4" rx="1" /></>],
  ["top", "Align top", <><path d="M3 4h18" /><rect x="6" y="7" width="4" height="11" rx="1" /><rect x="14" y="7" width="4" height="7" rx="1" /></>],
  ["v-center", "Align middles vertically", <><path d="M3 12h18" /><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="8" width="4" height="8" rx="1" /></>],
  ["bottom", "Align bottom", <><path d="M3 20h18" /><rect x="6" y="6" width="4" height="11" rx="1" /><rect x="14" y="10" width="4" height="7" rx="1" /></>],
  ["distribute-h", "Distribute horizontally (equal gaps)", <><path d="M3 4v16M21 4v16" /><rect x="6" y="8" width="3" height="8" rx="1" /><rect x="15" y="8" width="3" height="8" rx="1" /><rect x="10.5" y="8" width="3" height="8" rx="1" /></>],
  ["distribute-v", "Distribute vertically (equal gaps)", <><path d="M4 3h16M4 21h16" /><rect x="8" y="6" width="8" height="3" rx="1" /><rect x="8" y="10.5" width="8" height="3" rx="1" /><rect x="8" y="15" width="8" height="3" rx="1" /></>],
];
/** The Transform panel's boolean buttons: operation, label, icon (two overlapping squares). */
export const BOOLEAN_BUTTONS: ["union" | "subtract" | "intersect", string, React.ReactNode][] = [
  ["union", "Union: merge the selected paths (all paths when none is selected)", <path d="M4 4h10v6h6v10H10v-6H4z" fill="currentColor" fillOpacity="0.35" />],
  ["subtract", "Subtract: take the selected paths away from the others (the frontmost when none is selected)", <><path d="M4 4h10v6h-4v4H4z" fill="currentColor" fillOpacity="0.35" /><rect x="10" y="10" width="10" height="10" strokeDasharray="2 2" /></>],
  ["intersect", "Intersect: keep where the selected paths overlap the others", <><rect x="4" y="4" width="10" height="10" strokeDasharray="2 2" /><rect x="10" y="10" width="10" height="10" strokeDasharray="2 2" /><rect x="10" y="10" width="4" height="4" fill="currentColor" fillOpacity="0.6" /></>],
];
export const HIT = 7; // px
export const EDGE = 10; // px strip at the canvas border: dragging from it pulls out a new guide

/** Commands sent from the app menus to the active Edit View. */
export type EditCommand = "add-component" | "cut" | "copy" | "paste" | "correct-direction" | "add-extremes" | "add-inflections" | "remove-overlap" | "to-cubic" | "to-quadratic"
  | "edit-background" | "to-background" | "add-to-background" | "swap-background" | "clear-background"
  | "open-corner" | "reconnect-nodes" | "connect-nodes" | "close-open-paths" | "make-node-first" | "reverse-contours" | "tidy-up" | "round-coordinates"
  | "harmonize" | "super-smooth" | "align-selection" | "component-from-selection" | "union" | "subtract" | "intersect" | "focus-path" | "clear-focus"
  | "select-all" | "deselect-all" | "invert-selection" | "zoom-in" | "zoom-out" | "zoom-fit" | "zoom-actual" | "zoom-selection" | "duplicate" | "delete" | "delete-open" | "shape-order" | "copy-svg";
// Clipboard shared by all Edit View tabs; also mirrored to the system clipboard as JSON.
export const CLIP_MARK = "kernest-clipboard/1";
export let clipboard: { paths: EditPath[]; components: ComponentEdit[] } | null = null;
/** Kernest's own copy, when that is what the clipboard text holds. */
export function ownClip(text: string): NonNullable<typeof clipboard> | null {
  try {
    const data = JSON.parse(text);
    if (data?.format === CLIP_MARK && Array.isArray(data.paths) && Array.isArray(data.components)) return data;
  } catch {
    // Not our data.
  }
  return null;
}
export function writeClipboard(data: NonNullable<typeof clipboard>) {
  clipboard = data;
  navigator.clipboard?.writeText(JSON.stringify({ format: CLIP_MARK, ...data })).catch(() => {});
}
export const toEdit = (c: Comp): ComponentEdit => {
  const t = [...c.transform];
  t[4] += c.dx;
  t[5] += c.dy;
  return { base: c.base, transform: t, smart: c.smart, align: c.align, anchor: c.anchor, locked: c.locked };
};
// A figure (`one`, `twosuperior`, `zero.numr`) can move up or down and stay aligned:
// alignment only places it sideways (SMO-496).
export const FIGURE = /^(zero|one|two|three|four|five|six|seven|eight|nine)(superior|inferior)?(\.|$)/;
export const movedByHand = (c: Comp, dx: number, dy: number): Comp => ({ ...c, dx: c.dx + dx, dy: c.dy + dy, align: c.align && dx === 0 && FIGURE.test(c.base) });
export const fromView = (cs: ComponentView[]): Comp[] => cs.map((c) => ({ ...c, dx: 0, dy: 0 }));
export const middle = (b: { minX: number; maxX: number; minY: number; maxY: number } | null) => (b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : null);
/** S05 · Edit View — draw and edit one glyph layer. */
/** Why a component is drawn as a placeholder (SMO-88): the backend says so, and a
 * base missing from the glyph list counts too while the layer catches up. */
export function placeholderOf(c: ComponentView, glyphNames: Set<string>): ComponentView["placeholder"] {
  return c.placeholder ?? (glyphNames.has(c.base) ? undefined : "missing");
}
/** SMO-72 part 4 · The pixels of a hinted outline (pixel units, y down): on where
 * the outline covers at least half of the pixel, as the Pixel preview panel draws
 * them. */
export function pixelCells(preview: TtPreview): { cells: [number, number][]; left: number; right: number; top: number; bottom: number } | null {
  const left = -4, right = Math.ceil(preview.advance) + 4;
  const top = -Math.ceil(preview.ppem * 1.5), bottom = Math.ceil(preview.ppem * 0.6);
  const canvas = document.createElement("canvas");
  canvas.width = right - left;
  canvas.height = bottom - top;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.translate(-left, -top);
  ctx.fill(new Path2D(preview.hinted));
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const cells: [number, number][] = [];
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (data[(y * canvas.width + x) * 4 + 3] >= 128) cells.push([x + left, y + top]);
    }
  }
  return { cells, left, right, top, bottom };
}
/** Puts the keyboard on a menu's first entry as it opens (a stable ref, so only then). */
export const focusFirstItem = (menu: HTMLDivElement | null) => menu?.querySelector("button")?.focus();
/** SMO-44 · "5 nodes · 2 paths" (and handles when only handles are selected). */
export function countLabel(c: { nodes: number; handles: number; paths: number }): string {
  const parts: string[] = [];
  if (c.nodes) parts.push(tn(c.nodes, "{n} point", "{n} points"));
  if (c.handles && !c.nodes) parts.push(tn(c.handles, "{n} handle", "{n} handles"));
  if (c.paths) parts.push(tn(c.paths, "{n} path", "{n} paths"));
  return parts.join(" · ");
}
export function selectionLabel(points: number, components: number, anchors: number): string {
  const parts: string[] = [];
  if (points) parts.push(tn(points, "{n} point", "{n} points"));
  if (components) parts.push(tn(components, "{n} component", "{n} components"));
  if (anchors) parts.push(tn(anchors, "{n} anchor", "{n} anchors"));
  if (parts.length > 1) return t("Selected: {list}", { list: parts.join(" · ") });
  if (points) return tn(points, "{n} point selected", "{n} points selected");
  if (components) return tn(components, "{n} component selected", "{n} components selected");
  if (anchors) return tn(anchors, "{n} anchor selected", "{n} anchors selected");
  return t("No selection");
}
/** Where a node is at time `t` on its interpolation curve (mirrors Rust `HoiKind::at`). */
export function hoiAt(kind: HoiKind | null, p0: [number, number], p1: [number, number], t: number): [number, number] {
  const lerp = (a: number, b: number) => a + (b - a) * t;
  if (!kind) return [lerp(p0[0], p1[0]), lerp(p0[1], p1[1])];
  const m = 1 - t;
  if (kind.type === "through") {
    const c = [2 * kind.x - (p0[0] + p1[0]) / 2, 2 * kind.y - (p0[1] + p1[1]) / 2];
    return [m * m * p0[0] + 2 * m * t * c[0] + t * t * p1[0], m * m * p0[1] + 2 * m * t * c[1] + t * t * p1[1]];
  }
  if (kind.type === "handles") {
    const f = (a: number, b: number, c: number, d: number) => m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
    return [f(p0[0], kind.a[0], kind.b[0], p1[0]), f(p0[1], kind.a[1], kind.b[1], p1[1])];
  }
  const [cx, cy] = kind.center;
  const r0 = Math.hypot(p0[0] - cx, p0[1] - cy), r1 = Math.hypot(p1[0] - cx, p1[1] - cy);
  if (r0 < 1e-9 || r1 < 1e-9) return [lerp(p0[0], p1[0]), lerp(p0[1], p1[1])];
  const a0 = Math.atan2(p0[1] - cy, p0[0] - cx), a1 = Math.atan2(p1[1] - cy, p1[0] - cx);
  const tau = Math.PI * 2;
  let d = (((a1 - a0) % tau) + tau) % tau;
  if (kind.turn === "clockwise" || ((kind.turn ?? "auto") === "auto" && d > Math.PI)) d -= tau;
  const a = a0 + d * t, r = lerp(r0, r1);
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}
export function hint(tool: Tool, lasso = false): string {
  switch (tool) {
    case "select": return lasso
      ? t("Draw around points to select them · Shift adds, Ctrl removes · Alt+drag for a rectangle · drag to move · Shift+V switches")
      : t("Click or drag to select · Shift adds, Ctrl removes · Alt+drag for a lasso · drag to move · arrows nudge (Shift ×10) · Enter smooth/corner · Delete removes");
    case "pen": return t("Click for corners, drag for curves · click the first point to close · Esc ends the path");
    case "pencil": return t("Draw freehand to make a path · end near the start to close it · Esc cancels");
    case "rect": return t("Drag to draw a rectangle · Shift for a square");
    case "pixel": return t("Click a grid cell to add or remove a pixel · drag to paint");
    case "annotate": return t("Pick a mark in the palette and click to place it · select to move or delete");
    case "hoi": return t("Drag a point's midpoint knob to curve its way to the next master · click a point to choose the curve type");
    case "tt": return t("Click a point, Shift+click more, then press A, S, F, G or E · click a hint to select it · Delete removes it");
    case "ellipse": return t("Drag to draw an ellipse · Shift for a circle");
    case "knife": return t("Drag a line across the outline to cut paths · Esc cancels");
    case "measure": return t("Drag a line across the outline to measure distances and angles · Esc clears");
    case "hand": return t("Drag to pan · Ctrl+wheel zooms");
    case "rotate": return t("Click to set the centre · drag to rotate the selection · Shift turns in 15° steps");
    case "scale": return t("Click to set the centre · drag to scale the selection · Shift keeps proportions");
    case "zoom": return t("Click to zoom in · Alt+click zooms out · drag a rectangle to fill the view with it");
  }
}
/** A five-pointed star around `at`: the super-smooth node marker. */
export function starPath(at: Pt, outer: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? inner : outer, a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(at.x + Math.cos(a) * r).toFixed(2)} ${(at.y + Math.sin(a) * r).toFixed(2)}`);
  }
  return `M${pts.join("L")}Z`;
}

/**
 * After a mouse click a button gives the keyboard back to the canvas, so Space and
 * Enter keep their editing meaning. Pressed from the keyboard, it keeps focus.
 */
export function dropMouseFocus(e: { detail: number; currentTarget: HTMLElement }) {
  if (e.detail > 0) e.currentTarget.blur();
}
