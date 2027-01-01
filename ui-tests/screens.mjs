// How to bring the app to the state each artboard draws. Each entry starts from
// wherever the one before it left off, so the order matters.
const workspace = (page, name) => page.locator(".workspace-bar").getByRole("button", { name, exact: true }).click();
const cell = (page, glyph) => page.locator(`[data-glyph="${glyph}"]`);

/** Past the first-run window, into the sample font with its H tab open, as the artboards show it. */
export async function openSample(page) {
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Sample font" }).click();
  // The first run hides the expert controls, which the artboards show.
  await page.evaluate(() => localStorage.setItem("kernest.simpleMode", "0"));
  await cell(page, "H").dblclick();
}

export const SCREENS = [
  {
    artboard: "GlyphsGrid",
    async open(page) {
      await workspace(page, "Glyphs");
      await cell(page, "E").click();
      for (const glyph of ["F", "H", "I", "L", "T"]) await cell(page, glyph).click({ modifiers: ["Control"] });
    },
  },
  {
    artboard: "DrawShape",
    async open(page) {
      // Draw opens the glyph selected in the grid.
      await workspace(page, "Glyphs");
      await cell(page, "H").click();
      await workspace(page, "Draw");
      // The crossbar is the H's third shape.
      await page.getByText("Path 3", { exact: true }).click();
    },
  },
  {
    artboard: "FontTech",
    async open(page) {
      await workspace(page, "Font");
      await page.getByRole("button", { name: "Font tech", exact: true }).click();
    },
  },
  {
    artboard: "Settings",
    async open(page) {
      await page.keyboard.press("Control+,");
    },
  },
];
