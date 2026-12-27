// The one preview (SMO-536): what it remembers between sessions.

export type PreviewLayout = "waterfall" | "one" | "paragraph";
export type PreviewDirection = "ltr" | "rtl" | "ttb";

export interface ScreenSettings {
  layout: PreviewLayout;
  /** Pixels for "One size". */
  size: number;
  /** Pixels for "Paragraph". */
  paragraphSize: number;
  dark: boolean;
  flip: boolean;
  blur: number;
  kerning: boolean;
  /** Set with the compiled font, as apps do; off draws the glyphs themselves. */
  shaping: boolean;
  /** Extra space between letters, in thousandths of the text size. */
  spacing: number;
  direction: PreviewDirection;
}

export const DEFAULT_SCREEN: ScreenSettings = { layout: "waterfall", size: 64, paragraphSize: 18, dark: false, flip: false, blur: 0, kerning: true, shaping: true, spacing: 0, direction: "ltr" };
export const WATERFALL = [144, 96, 64, 48, 32, 24, 16, 12];

const KEY = "kernest.previewScreen";
/** The long text, kept where the Text Preview window has always kept it. */
export const TEXT_KEY = "kernest.textPreview";

export function parseScreenSettings(raw: string | null): ScreenSettings {
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== "object") return { ...DEFAULT_SCREEN };
    const size = (x: unknown, or: number) => (typeof x === "number" && x >= 6 && x <= 400 ? x : or);
    return {
      layout: ["waterfall", "one", "paragraph"].includes(v.layout) ? v.layout : DEFAULT_SCREEN.layout,
      size: size(v.size, DEFAULT_SCREEN.size),
      paragraphSize: size(v.paragraphSize, DEFAULT_SCREEN.paragraphSize),
      dark: v.dark === true,
      flip: v.flip === true,
      blur: typeof v.blur === "number" && v.blur >= 0 && v.blur <= 8 ? v.blur : 0,
      kerning: v.kerning !== false,
      shaping: v.shaping !== false,
      spacing: typeof v.spacing === "number" && Math.abs(v.spacing) <= 1000 ? v.spacing : 0,
      direction: ["ltr", "rtl", "ttb"].includes(v.direction) ? v.direction : "ltr",
    };
  } catch {
    return { ...DEFAULT_SCREEN };
  }
}

export function loadScreenSettings(): ScreenSettings {
  try { return parseScreenSettings(localStorage.getItem(KEY)); } catch { return { ...DEFAULT_SCREEN }; }
}
export function saveScreenSettings(s: ScreenSettings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* a convenience only */ }
}

const stored = (): Record<string, unknown> => {
  try { return (JSON.parse(localStorage.getItem(TEXT_KEY) ?? "{}") ?? {}) as Record<string, unknown>; } catch { return {}; }
};
export function loadLongText(): string {
  const text = stored().text;
  return typeof text === "string" ? text : "";
}
export function saveLongText(text: string) {
  try { localStorage.setItem(TEXT_KEY, JSON.stringify({ ...stored(), text })); } catch { /* too long to keep */ }
}
