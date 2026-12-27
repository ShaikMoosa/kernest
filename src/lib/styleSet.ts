import type { Axis, Instance } from "./backend.ts";
import { designToUser, userToDesign } from "./axisMap.ts";

// SMO-537 · "Suggest a full set": the standard weights the weight axis reaches,
// each upright and, with an italic axis, italic. Instances live in design space.
// Style names are font data, so they stay in English.

const WEIGHTS: [number, string][] = [
  [100, "Thin"], [200, "ExtraLight"], [300, "Light"], [400, "Regular"], [500, "Medium"],
  [600, "SemiBold"], [700, "Bold"], [800, "ExtraBold"], [900, "Black"],
];

const EPS = 0.5;

/** Whether two places are the same; an axis a place doesn't name sits at its default. */
export function samePlace(axes: Axis[], a: Instance["location"], b: Instance["location"]): boolean {
  return axes.every((x) => Math.abs((a[x.tag] ?? userToDesign(x, x.default)) - (b[x.tag] ?? userToDesign(x, x.default))) <= EPS);
}

/** The styles of the standard set that the font doesn't have yet, by place or by name. */
export function suggestStyles(axes: Axis[], instances: Instance[]): Instance[] {
  const weight = axes.find((a) => a.tag === "wght");
  if (!weight) return [];
  const italic = axes.find((a) => a.tag === "ital");
  const slopes = italic ? [...new Set([italic.min, italic.max])] : [null];
  const names = new Set(instances.map((i) => i.name.trim()));
  const made: Instance[] = [];
  for (const slope of slopes) {
    for (const [value, plain] of WEIGHTS) {
      if (value < weight.min - EPS || value > weight.max + EPS) continue;
      const name = slope === null || slope < 0.5 ? plain : plain === "Regular" ? "Italic" : `${plain} Italic`;
      const location = Object.fromEntries(axes.map((a) => [a.tag, userToDesign(a, a === weight ? value : a === italic ? slope! : a.default)]));
      const there = instances.some((i) => samePlace(axes, i.location, location));
      if (!there && !names.has(name)) made.push({ name, location, export: true });
    }
  }
  return made;
}

/** A style's value on an axis as apps show it (user space), or null without that axis. */
export function styleValue(axes: Axis[], instance: Instance, tag: string): number | null {
  const axis = axes.find((a) => a.tag === tag);
  if (!axis) return null;
  const design = instance.location[tag];
  return design === undefined ? axis.default : Math.round(designToUser(axis, design) * 100) / 100;
}
