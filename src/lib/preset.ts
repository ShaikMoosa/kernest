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

export function subscribePreset(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}

/** A tool's key under a preset, or null when the preset doesn't change it. */
export function presetToolKey(tool: string, preset: Preset): Key | null {
  return tool === "rect" || tool === "ellipse" ? SHAPE_KEYS[preset][tool] : null;
}

export function keyText(k: Key): string {
  return `${k.shift ? "Shift+" : ""}${k.key.toUpperCase()}`;
}
