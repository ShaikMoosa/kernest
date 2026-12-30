export const FONT_VIEW_EVENT = "kernest:font-view";

/** Shows the Glyphs screen as the board or the guide, whether or not it is open yet. */
export function showFontView(mode: "board" | "guide") {
  localStorage.setItem("kernest.fontViewMode", mode);
  window.dispatchEvent(new CustomEvent(FONT_VIEW_EVENT, { detail: mode }));
}
