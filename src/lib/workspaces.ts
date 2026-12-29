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
  // Settings, Files, Plug-ins and Scripts belong to none of the five.
  if (active === "settings" || active === "files" || active === "plugins" || active === "scripts") return null;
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
