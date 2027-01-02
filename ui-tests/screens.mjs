// How to bring the app to the state each artboard draws. Each entry starts from
// wherever the one before it left off, so the order matters.
import { prepareDraw } from "./draw-sample.mjs";
import { prepareFont } from "./font-sample.mjs";

import { prepareMasters } from "./masters-sample.mjs";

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

/** The Glyphs layout switch: Grid, List or Board. */
const view = (page, name) => page.getByRole("button", { name, exact: true }).first().click();

/** Where things are on the canvas at 1440 × 900, once Draw has fitted the glyph. */
const at = { empty: [300, 450], nTopRight: [834, 323] };

/** The app doesn't watch for changes made behind its back; Undo then Redo reloads it. */
async function refresh(page) {
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+y");
  await page.waitForTimeout(500);
}

const leftTab = (page, name) => page.locator(".left-tabs:visible .segment:visible", { hasText: name }).first().click();

/** Opens a glyph in Draw from the left panel's list. */
async function openGlyph(page, name) {
  await leftTab(page, "Glyphs");
  const find = page.getByPlaceholder("Find a glyph");
  await find.fill(name);
  await page.locator(`.text-glyphs:visible button[title="Open ${name}"]`).click();
  await find.fill("");
  await page.waitForTimeout(700);
}

/** A page of the Font screen, from its list on the left. */
async function fontPage(page, name) {
  await page.locator(".fi-nav button", { hasText: name }).first().click();
  await page.waitForTimeout(700);
}

const fontScreen = (artboard, name) => ({ artboard, open: (page) => fontPage(page, name) });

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
    artboard: "GlyphsList",
    async open(page) {
      await cell(page, "H").click();
      await view(page, "List");
    },
  },
  {
    artboard: "GlyphsBoard",
    async open(page) {
      await view(page, "Board");
    },
  },
  {
    artboard: "AddGlyphs",
    async open(page) {
      await view(page, "Grid");
      await page.getByRole("button", { name: "+ Add glyphs", exact: true }).click();
      // The drawing has these two sets ticked.
      for (const name of ["Latin-1 Supplement", "General Punctuation"]) await page.getByRole("checkbox", { name }).check();
      await page.locator(".add-tile").first().waitFor();
    },
  },
  {
    artboard: "Organise",
    async open(page) {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await cell(page, "E").click();
      await cell(page, "H").click({ modifiers: ["Control"] });
      await page.getByRole("button", { name: /^Rename/ }).first().click();
    },
  },
  {
    artboard: "DrawShape",
    async open(page, app) {
      // Draw opens the glyph selected in the grid.
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await workspace(page, "Glyphs");
      await cell(page, "H").click();
      await prepareDraw(app.invoke, app.exportDir);
      await refresh(page);
      await workspace(page, "Draw");
      // The crossbar is the H's third shape.
      await page.getByText("Path 3", { exact: true }).click();
    },
  },
  {
    artboard: "DrawPoints",
    async open(page) {
      await openGlyph(page, "n");
      // The top right point of the n, at the size Draw fits it to.
      await page.mouse.click(...at.empty);
      await page.mouse.click(...at.nTopRight);
    },
  },
  {
    artboard: "DrawAdd",
    async open(page) {
      await page.mouse.click(...at.empty);
      await leftTab(page, "Glyphs");
      await page.locator("button.tool-add:visible").click();
    },
  },
  {
    artboard: "DrawParts",
    async open(page) {
      await page.keyboard.press("Escape");
      await openGlyph(page, "Eacute");
      // The accent sits above the E.
      await page.locator("svg.canvas:visible path[data-comp=\"1\"]").click();
      await leftTab(page, "Parts");
    },
  },
  {
    artboard: "DrawColour",
    async open(page) {
      await openGlyph(page, "H");
      await leftTab(page, "Layers");
      // The middle one of the three is the gradient the drawing calls Front.
      await page.locator(".layers-panel:visible button[aria-expanded]", { hasText: "Colour" }).click();
      await page.locator(".colour-layers:visible li").nth(1).locator("button").first().click();
      // Its panel shows once no shape is selected.
      await page.mouse.click(...at.empty);
    },
  },
  {
    artboard: "DrawEffects",
    async open(page) {
      await page.locator(".workspace-bar").getByRole("button", { name: "Draw", exact: true }).click();
      await page.mouse.click(...at.empty);
      await leftTab(page, "Layers");
      // Back from the colour layer to the outline.
      await page.locator("button:visible", { hasText: /^Regular/ }).first().click();
      await page.mouse.click(...at.empty);
      // The drawing's starting point: a shape picked, and its Effects opened.
      await page.locator(".edit-left:visible .shape-name").last().click();
      await page.locator(".edit-sidebar:visible").getByRole("button", { name: "Add an effect" }).click();
      await page.locator(".effect-card:visible", { hasText: "Round corners" }).click();
    },
  },
  {
    artboard: "DrawSmart",
    async open(page) {
      await page.keyboard.press("Escape");
      await openGlyph(page, "_part.stem");
      await page.getByRole("button", { name: /^(Make it stretch|Open the stretch view)$/ }).click();
    },
  },
  {
    artboard: "DrawTech",
    async open(page) {
      await openGlyph(page, "H");
      await leftTab(page, "Layers");
      await page.locator(".tech-entry:visible").click();
      // The drawing has hints set by hand.
      await page.getByRole("button", { name: "By hand", exact: true }).click();
      const more = page.locator(".tech-more:visible").getByRole("button", { name: "More", exact: true });
      await more.click();
      await page.getByRole("button", { name: "Autohint glyph" }).click();
      await more.click();
      await page.locator(".edit-sidebar:visible").evaluate((el) => el.scrollTo(0, 0));
      await page.waitForTimeout(700);
    },
  },
  {
    artboard: "DrawTrace",
    async open(page) {
      // Left over from DrawTech when the drawings are photographed in order.
      const done = page.getByRole("button", { name: "Done", exact: true });
      if (await done.isVisible()) await done.click();
      await openGlyph(page, "A");
      await leftTab(page, "Layers");
      await page.locator(".picture-layer:visible").click();
    },
  },
  {
    artboard: "FontDetails",
    async open(page, app) {
      await prepareFont(app.invoke);
      await refresh(page);
      await workspace(page, "Font");
      // The sample was made behind the app's back. A change made on the screen has it
      // read its glyphs again; the second click puts the setting back.
      await fontPage(page, "Heights and lines");
      const expert = page.locator(".fm-side summary");
      await expert.click();
      const typo = page.getByRole("checkbox", { name: "Use Typo Metrics" });
      for (let i = 0; i < 2; i++) { await typo.click(); await page.waitForTimeout(800); }
      await expert.click();
      await fontPage(page, "Details");
    },
  },
  fontScreen("FontMetrics", "Heights and lines"),
  {
    artboard: "FontStyles",
    async open(page) {
      await fontPage(page, "Styles");
      // The drawing has Regular picked.
      await page.locator(".fs-pick", { hasText: "Regular" }).click();
    },
  },
  fontScreen("FontFeatures", "Features"),
  fontScreen("FontColours", "Colour palettes"),
  fontScreen("FontTech", "Font tech"),
  {
    artboard: "GlyphsGuide",
    async open(page) {
      await workspace(page, "Glyphs");
      await view(page, "Guide");
      await page.waitForTimeout(700);
    },
  },
  {
    artboard: "Settings",
    async open(page) {
      await page.keyboard.press("Control+,");
    },
  },
  {
    artboard: "MastersEdit",
    // Its own sample: the screens before leave colour layers in one master only.
    fresh: true,
    async open(page, app) {
      await prepareMasters(app.invoke);
      // openSample leaves H open in Draw.
      await workspace(page, "Glyphs");
      await view(page, "Grid");
      await refresh(page);
      await cell(page, "n").dblclick();
      await page.locator("svg.canvas:visible").waitFor();
      await workspace(page, "Masters");
      await page.locator(".master-pane:visible").nth(2).waitFor();
      await page.waitForTimeout(700);
    },
  },
  {
    artboard: "MastersMap",
    async open(page) {
      await view(page, "Map");
      await page.waitForTimeout(700);
    },
  },
  {
    artboard: "MastersCompare",
    async open(page) {
      await view(page, "Compare");
      await page.waitForTimeout(700);
    },
  },
];
