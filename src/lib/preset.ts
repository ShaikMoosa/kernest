// The shortcut preset (SMO-509): which app's tool keys Kernest follows. Only the
// shape tools differ; everything else is shared.

export type Preset = "figma" | "glyphs" | "kernest";

export const PRESETS: { id: Preset; name: string }[] = [
  { id: "figma", name: "Figma" },
  { id: "glyphs", name: "Glyphs" },
  { id: "kernest", name: "Kernest" },
];

interface Key { key: string; shift?: boolean }

const SHAPE_KEYS: Record<Preset, { rect: Key; ellipse: Key }> = {
  figma: { rect: { key: "r" }, ellipse: { key: "o" } },
  glyphs: { rect: { key: "f" }, ellipse: { key: "f", shift: true } },
  kernest: { rect: { key: "f" }, ellipse: { key: "e", shift: true } },
};

/** Rotate and Scale keep R and S, except where the preset gives R to the rectangle. */
const TURN_KEYS: Record<Preset, { rotate: Key; scale: Key }> = {
  figma: { rotate: { key: "r", shift: true }, scale: { key: "k" } },
  glyphs: { rotate: { key: "r" }, scale: { key: "s" } },
  kernest: { rotate: { key: "r" }, scale: { key: "s" } },
};

const STORE = "kernest.shortcutPreset";
const CHANGED = "kernest:preset";

export function loadPreset(): Preset {
  try {
    const v = localStorage.getItem(STORE);
    return v === "figma" || v === "glyphs" ? v : "kernest";
  } catch {
    return "kernest";
  }
}

export function savePreset(preset: Preset) {
  try {
    localStorage.setItem(STORE, preset);
  } catch {
    // Not kept beyond this session.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** With nothing chosen yet, someone new starts on Figma's keys; someone who has used
 * Kernest keeps the keys they know. */
export function settlePreset(used: boolean) {
  try {
    if (localStorage.getItem(STORE) !== null) return;
  } catch {
    return;
  }
  savePreset(used ? "kernest" : "figma");
}

export function subscribePreset(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}

/** A tool's key under a preset, or null when the preset doesn't change it. */
export function presetToolKey(tool: string, preset: Preset): Key | null {
  if (tool === "rotate" || tool === "scale") return TURN_KEYS[preset][tool];
  return tool === "rect" || tool === "ellipse" ? SHAPE_KEYS[preset][tool] : null;
}

/** The other tools' keys, which no preset changes. */
const TOOL_KEYS: Record<string, Key> = {
  select: { key: "v" }, pen: { key: "p" }, pencil: { key: "p", shift: true }, knife: { key: "e" }, pixel: { key: "x" }, annotate: { key: "a" },
  hoi: { key: "i" }, tt: { key: "i", shift: true }, measure: { key: "l" }, zoom: { key: "z" }, hand: { key: "h" },
};
/** Keys outside the tools that no menu command holds. */
const OTHER_KEYS: Record<string, string> = { "add-anything": "Shift+A", "next-letter": "PageDown", "hold-preview": "Space", search: "Ctrl+K" };
/** Whether an action is a key on the canvas only, which may be a single key. */
export const isCanvasKey = (id: string) => id.startsWith("tool-") || (id !== "search" && id in OTHER_KEYS);

let own: Record<string, string> = {};
/** The keys changed by hand, as the settings hold them. Whoever shows a key subscribes
 * with `subscribePreset` and reads `ownKeys`. */
export function setOwnKeys(keys: Record<string, string>) {
  if (keys === own) return;
  own = keys;
  window.dispatchEvent(new Event(CHANGED));
}
export const ownKeys = () => own;

/** The keys of a tool (`tool-rect`) or of one of the keys above, "" for none. */
export function keysFor(id: string, preset: Preset, changed: Record<string, string> = own): string {
  const mine = changed[id];
  if (mine !== undefined) return mine === "none" ? "" : mine;
  if (!id.startsWith("tool-")) return OTHER_KEYS[id] ?? "";
  const tool = id.slice(5);
  return keyText(presetToolKey(tool, preset) ?? TOOL_KEYS[tool]);
}

export function keyText(k: Key): string {
  return `${k.shift ? "Shift+" : ""}${k.key.toUpperCase()}`;
}
