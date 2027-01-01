/** The new layout's five workspaces (SMO-533). Until each gets its own screen, it shows today's. */
export type Workspace = "glyphs" | "draw" | "space" | "masters" | "font";

/**
 * The workspace the screen in front belongs to.
 * `active` is the tab id (null is the Glyphs view), `editing` whether that tab is
 * drawing a glyph, `infoGroup` the Font settings page last picked, and `sideBySide`
 * whether glyphs are drawn with their masters beside each other.
 */
export function workspaceOf(active: string | null, editing: boolean, infoGroup: string, sideBySide = false): Workspace | null {
  if (active === null) return "glyphs";
  // The pages that belong to none of the five.
  if (["settings", "files", "plugins", "scripts", "help"].includes(active)) return null;
  if (active === "kerning" || active === "groups" || active === "preview") return "space";
  if (active === "export") return "font";
  if (active === "info") return infoGroup === "masters" ? "masters" : "font";
  if (!editing) return "space";
  return sideBySide ? "masters" : "draw";
}

/** The glyph Draw opens when no tab is drawing one: the selected one, else "n", else the first. */
export function glyphToDraw(selection: string[], glyphs: string[]): string | undefined {
  return selection.find((name) => glyphs.includes(name)) ?? (glyphs.includes("n") ? "n" : glyphs[0]);
}

/** Pages have no tab in the new layout: the top bar leads to them and away (as the artboards draw it). */
const PAGES = new Set(["settings", "files", "plugins", "scripts", "help", "export", "info", "kerning", "groups", "preview"]);

/** The tabs the bar shows: glyph and text tabs. */
export const stripTabs = (tabs: string[]): string[] => tabs.filter((id) => !PAGES.has(id));

/** The tab to show once `closed` is gone, never a page; none is the Glyphs view.
 *  A glyph tab hands over to its neighbour in the bar, a page to the tab opened before it. */
export function tabAfterClose(tabs: string[], closed: string): string | null {
  const bar = stripTabs(tabs);
  const i = bar.indexOf(closed);
  if (i < 0) return stripTabs(tabs.slice(0, tabs.indexOf(closed))).at(-1) ?? null;
  const next = bar.filter((id) => id !== closed);
  return next[Math.min(i, next.length - 1)] ?? null;
}
