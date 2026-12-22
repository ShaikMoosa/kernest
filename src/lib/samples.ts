// Settings › Sample strings (Handbook 16.4): named groups of texts for text tabs
// and the Text Preview window. Kept per user in this browser profile.

export interface SampleGroup { name: string; strings: string[] }

/** `\n` in a string breaks the line; `/name ` sets a glyph; `/Placeholder` mirrors
 * the glyph being edited. */
export const DEFAULT_GROUPS: SampleGroup[] = [
  { name: "Spacing", strings: ["nnonnoonon HHOHHOOHOH", "nn/Placeholder nn oo/Placeholder oo", "HH/Placeholder HH OO/Placeholder OO"] },
  { name: "Kerning", strings: ["HOHOHAVATAR To LT", "/H/O/H/n/o/n LTLTLT ToTo", "/A/V/A/W/A/T/A/Y"] },
  { name: "Proofing", strings: ["Hamburgefontsiv", "0123456789 $€£¥", "Hamburgefontsiv\\nsecond line"] },
];

/** The list kept before there were groups. */
const OLD_DEFAULTS = ["HOHOHAVATAR To LT", "nnonnoonon HHOHHOOHOH", "Hamburgefontsiv", "/H/O/H/n/o/n LTLTLT ToTo", "/A/V/A/W/A/T/A/Y", "0123456789 $€£¥"];

const KEY = "kernest.sampleGroups";
const OLD_KEY = "kernest.sampleStrings";
const EVENT = "kernest:samples";

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");

/** The stored groups, else the defaults; `old` is the stored flat list, whose own
 * strings are kept as a group of their own. */
export function parseGroups(raw: string | null, old: string | null): SampleGroup[] {
  try {
    const groups = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(groups) && groups.length && groups.every((g) => typeof g?.name === "string" && isStrings(g?.strings))) return groups as SampleGroup[];
    const list = old ? (JSON.parse(old) as unknown) : null;
    if (isStrings(list)) {
      const own = list.filter((s) => !OLD_DEFAULTS.includes(s));
      if (own.length) return [...DEFAULT_GROUPS, { name: "My strings", strings: own }];
    }
  } catch {
    // Unreadable storage: fall back to the defaults.
  }
  return DEFAULT_GROUPS;
}

export function loadGroups(): SampleGroup[] {
  try {
    return parseGroups(localStorage.getItem(KEY), localStorage.getItem(OLD_KEY));
  } catch {
    return DEFAULT_GROUPS;
  }
}

export function saveGroups(groups: SampleGroup[]) {
  const clean = groups.map((g) => ({ name: g.name, strings: g.strings.map((s) => s.trim()).filter(Boolean) }));
  try {
    if (clean.length) localStorage.setItem(KEY, JSON.stringify(clean));
    else localStorage.removeItem(KEY);
    localStorage.removeItem(OLD_KEY);
  } catch {
    // A convenience only.
  }
  window.dispatchEvent(new Event(EVENT));
}

export const allSamples = (groups: SampleGroup[]): string[] => groups.flatMap((g) => g.strings);

/** The string `step` places on from `current`, wrapping around; from a text that
 * isn't a sample, the first (or last) one. */
export function stepSample(list: string[], current: string, step: number): string {
  if (!list.length) return current;
  const at = list.indexOf(current);
  return list[at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length];
}

/** A sample string as plain text, for the Text Preview window: `\n` breaks the line,
 * and `/name` and `/Placeholder` become the glyph's character. A glyph without one
 * can't be typed, so it is left out. */
export function sampleText(line: string, charOf: ReadonlyMap<string, string>, placeholder: string | null): string {
  return line
    .replaceAll("\\n", "\n")
    .replace(/\/Placeholder(?![\w.-]) ?/g, placeholder ? `/${placeholder} ` : "")
    .replace(/\/([A-Za-z0-9_.-]+) ?/g, (_, name: string) => charOf.get(name) ?? (name.length === 1 ? name : ""));
}

/** Calls `on` whenever the groups change (from Settings, in any window). Returns the
 * unsubscribe. */
export function onSamplesChanged(on: () => void): () => void {
  const other = (e: StorageEvent) => { if (e.key === KEY) on(); };
  window.addEventListener(EVENT, on);
  window.addEventListener("storage", other);
  return () => { window.removeEventListener(EVENT, on); window.removeEventListener("storage", other); };
}
