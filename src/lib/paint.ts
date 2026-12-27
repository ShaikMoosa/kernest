// Changes to a colour layer's paint (SMO-538). Coordinates are in font units.
import type { ColorStop, Paint } from "./backend.ts";

const TEXT = 0xffff;
type Gradient = Exclude<Paint, { type: "solid" }>;

/** Whether the fill's first colour is the surrounding text's. */
export const textColoured = (paint: Paint) => (paint.type === "solid" ? paint.color : paint.stops[0]?.color) === TEXT;

/**
 * The same fill as another kind. A new gradient runs from the first colour to the
 * next one in the palette, across the glyph or out from its middle.
 */
export function switchPaint(paint: Paint, type: Paint["type"], width: number, height: number, colours: number): Paint {
  const first = paint.type === "solid" ? paint.color : paint.stops[0]?.color ?? 0;
  if (type === "solid") return { type, color: first, alpha: paint.type === "solid" ? paint.alpha : paint.stops[0]?.alpha ?? 1 };
  const second = first === TEXT ? 0 : (first + 1) % Math.max(colours, 1);
  const stops: ColorStop[] = paint.type === "solid"
    ? [{ offset: 0, color: first, alpha: paint.alpha }, { offset: 1, color: second, alpha: paint.alpha }]
    : paint.stops;
  if (type === "linear") return { type, start: [0, Math.round(height)], end: [0, 0], stops };
  return { type, center: [Math.round(width / 2), Math.round(height / 2)], radius: Math.round(Math.max(width, height) / 2), stops };
}

export function setStop(paint: Gradient, at: number, patch: Partial<ColorStop>): Paint {
  return { ...paint, stops: paint.stops.map((s, i) => (i === at ? { ...s, ...patch } : s)) };
}

/** A new stop in the middle of the widest gap, in the colour just before it. */
export function addStop(paint: Gradient): Paint {
  const sorted = [...paint.stops].sort((a, b) => a.offset - b.offset);
  let from = sorted[0];
  let gap = 0;
  for (let i = 1; i < sorted.length; i++) {
    const wide = sorted[i].offset - sorted[i - 1].offset;
    if (wide > gap) [from, gap] = [sorted[i - 1], wide];
  }
  return { ...paint, stops: [...paint.stops, { ...from, offset: Math.round((from.offset + gap / 2) * 100) / 100 }] };
}

export function reverseStops(paint: Gradient): Paint {
  return { ...paint, stops: paint.stops.map((s) => ({ ...s, offset: Math.round((1 - s.offset) * 100) / 100 })) };
}
