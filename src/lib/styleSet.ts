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

// Which style the Bold and Italic buttons of an app give. The font keeps this on
// the other style (its "bold of …" link), so these read and write it from this end.

type Button = "bold" | "italic";

/** The plain style of a family: no base, or "Regular", both name it. */
const family = (base: string) => (base.trim().toLowerCase() === "regular" ? "" : base.trim().toLowerCase());

/** Where `button` leads from `list[at]`, and the style there now (-1: none). */
function target(list: Instance[], at: number, button: Button) {
  const own = list[at].styleLink;
  const base = own ? own.base || "Regular" : list[at].name;
  const bold = button === "bold" || !!own?.bold;
  const italic = button === "italic" || !!own?.italic;
  const value = list.findIndex((x, i) => i !== at && x.styleLink?.bold === bold && x.styleLink.italic === italic && family(x.styleLink.base) === family(base));
  return { base, bold, italic, value };
}

/** `fixed`: the picked style is that button's style already. */
export function buttonGives(list: Instance[], at: number, button: Button): { value: number; fixed: boolean } {
  const fixed = !!list[at].styleLink?.[button];
  return { value: fixed ? -1 : target(list, at, button).value, fixed };
}

/** `list` with `button` on `list[at]` giving `list[to]`; -1 for none. */
export function setButtonGives(list: Instance[], at: number, button: Button, to: number): Instance[] {
  const { base, bold, italic, value } = target(list, at, button);
  return list.map((x, i) => (i === to ? { ...x, styleLink: { bold, italic, base } } : i === value ? { ...x, styleLink: undefined } : x));
}
