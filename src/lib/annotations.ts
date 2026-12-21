// SMO-487 · Annotations: several at a time, wrapped notes and their drag handles.
import type { Annotation } from "./backend.ts";

type Pt = { x: number; y: number };

/** The arrow's shaft on screen, in pixels. */
export const ARROW_LENGTH = 90;

export function moveAnnotations(list: Annotation[], sel: readonly number[], dx: number, dy: number): Annotation[] {
  return list.map((a, i) => (sel.includes(i) ? { ...a, x: a.x + dx, y: a.y + dy } : a));
}

export function removeAnnotations(list: Annotation[], sel: readonly number[]): Annotation[] {
  return list.filter((_, i) => !sel.includes(i));
}

/** A note's lines: its own line breaks, then words wrapped to `width` pixels. */
export function wrapNote(text: string, width: number, charWidth = 7): string[] {
  const max = Math.max(1, Math.floor((width - 16) / charWidth));
  return text.split("\n").flatMap((line) => {
    const out: string[] = [];
    let row = "";
    for (let word of line.split(" ")) {
      if (row && row.length + 1 + word.length <= max) { row += ` ${word}`; continue; }
      if (row) out.push(row);
      while (word.length > max) { out.push(word.slice(0, max)); word = word.slice(max); }
      row = word;
    }
    out.push(row);
    return out;
  });
}

/** A text note's box on screen: its width follows the note's, never under 60 px. */
export function noteBox(a: Annotation, scale: number, empty: string): { w: number; h: number; lines: string[] } {
  const w = Math.max(60, (a.size || 200) * scale);
  const lines = wrapNote(a.text || empty, w);
  return { w, h: lines.length * 16 + 12, lines };
}

/** Where the drag handle sits, given the annotation's point on screen. Plus and
 *  minus have none. */
export function annotationHandle(a: Annotation, p: Pt, scale: number, empty: string): Pt | null {
  if (a.kind === "text") {
    const box = noteBox(a, scale, empty);
    return { x: p.x + box.w, y: p.y + box.h / 2 };
  }
  if (a.kind === "circle") return { x: p.x, y: p.y + ((a.size || 120) / 2) * scale };
  if (a.kind === "arrow") {
    const r = ((a.angle ?? 0) * Math.PI) / 180;
    return { x: p.x - Math.cos(r) * ARROW_LENGTH, y: p.y + Math.sin(r) * ARROW_LENGTH };
  }
  return null;
}

/** The annotation with its handle dragged to `to`, in font units: a note's width,
 *  a circle's diameter, an arrow's angle (the handle is on its tail). */
export function dragHandle(a: Annotation, to: Pt): Annotation {
  if (a.kind === "text") return { ...a, size: Math.max(1, Math.round(to.x - a.x)) };
  if (a.kind === "circle") return { ...a, size: Math.max(1, Math.round(Math.hypot(to.x - a.x, to.y - a.y) * 2)) };
  if (a.kind === "arrow") {
    const deg = (Math.atan2(a.y - to.y, a.x - to.x) * 180) / Math.PI;
    return { ...a, angle: (Math.round(deg) + 360) % 360 };
  }
  return a;
}

/** How far a point is from the line between two others. */
export function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * u, p.y - a.y - dy * u);
}

/** The corners of what an annotation covers on screen, given its point there. */
export function annotationExtent(a: Annotation, p: Pt, scale: number, empty: string): Pt[] {
  if (a.kind === "text") {
    const box = noteBox(a, scale, empty);
    return [p, { x: p.x + box.w, y: p.y + box.h }];
  }
  if (a.kind === "circle") {
    const r = ((a.size || 120) / 2) * scale;
    return [{ x: p.x - r, y: p.y - r }, { x: p.x + r, y: p.y + r }];
  }
  const tail = a.kind === "arrow" ? annotationHandle(a, p, scale, empty) : null;
  return tail ? [p, tail] : [p];
}
