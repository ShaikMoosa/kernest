// The View popover's three presets (SMO-534): what each one switches on. Single
// switches stay, and a set that matches none shows no preset.
export type Preset = "clean" | "drawing" | "everything";

const DRAWING = ["nodes", "info", "metrics", "metricNames", "guides", "anchors", "annotations", "background", "image", "compatibility", "neighbours", "ascender"];

export const isPresetOn = (preset: Preset, id: string): boolean =>
  preset === "everything" || (preset === "drawing" ? DRAWING.includes(id) : id === "fill" || id === "neighbours");

/** The preset the switches match, if any. */
export function matchingPreset(items: { id: string; on: boolean }[]): Preset | null {
  return (["clean", "drawing", "everything"] as const).find((p) => items.every((i) => i.on === isPresetOn(p, i.id))) ?? null;
}
