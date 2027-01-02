// The basic editing steps, done with the real mouse and keyboard in the real app
// (SMO-532). They are the safety net for the editor split, so they act only on
// what a user sees and check the result with the Rust side, not with the screen.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "./app.mjs";
import { openGlyph, openSample, refresh, SCREENS } from "./screens.mjs";
import { prepareSpace } from "./app-sample.mjs";

/** Waits until `check` passes; edits reach the font a moment after the gesture. */
import { prepareDraw } from "./draw-sample.mjs";
async function eventually(check, timeout = 15_000) {
  const until = Date.now() + timeout;
  for (;;) {
    try {
      return await check();
    } catch (e) {
      if (Date.now() > until) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

const points = (path) => path.nodes.map((n) => [n.x, n.y]);

test("open the sample, draw, move a point, undo, kern and export", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  let masterId;
  let original;
  let drawn;
  let corner;

  const paths = async () => (await app.invoke("glyph_layer", { glyph: "n", masterId })).paths;
  /** A step that fails leaves nothing for the next one to work on. */
  const step = async (name, run) => {
    let failure;
    await t.test(name, () => run().catch((e) => { failure = e; throw e; }));
    if (failure) throw failure;
  };

  await step("Settings opens with no font", async () => {
    await page.getByRole("button", { name: "Skip" }).click();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    // The same pages as the Settings tab has with a font open.
    await settings.getByRole("button", { name: "Follow Windows" }).waitFor();
    await settings.getByRole("tab", { name: "Glyph editor" }).click();
    await settings.getByRole("tab", { name: "Shortcuts" }).click();
    await settings.getByRole("button", { name: "Close" }).last().click();
    await settings.waitFor({ state: "detached" });
  });

  await step("open the sample font", async () => {
    await page.getByRole("button", { name: "Sample font", exact: true }).click();
    // The first run leaves "New to type design", which hides the stroke controls.
    await page.evaluate(() => {
      localStorage.setItem("kernest.simpleMode", "0");
      // A new user gets Figma's keys; the steps below press Kernest's.
      localStorage.setItem("kernest.shortcutPreset", "kernest");
      window.dispatchEvent(new Event("kernest:preset"));
    });
  });

  // A saved filter comes back without its empty lists; editing it once blanked the window.
  await step("edit a saved smart filter", async () => {
    await page.getByRole("button", { name: "Add a filter" }).click();
    await page.getByRole("menuitem", { name: "New Filter…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Filter name").fill("Caps");
    await dialog.getByRole("button", { name: "Save" }).click();
    await page.getByRole("button", { name: "Edit filter Caps" }).click();
    await dialog.getByRole("button", { name: "+ Group of rules" }).waitFor({ timeout: 10_000 });
    assert.deepEqual(app.errors, [], "the dialog opened without a script error");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    // Back to All, so every glyph is in the grid again.
    await page.getByRole("button", { name: /^Caps/ }).click();
  });

  await step("open a glyph", async () => {
    await page.locator('[data-glyph="n"]').dblclick();
    await page.locator("svg.canvas").waitFor();
    masterId = (await app.invoke("font_view", { masterId: null })).masterId;
    original = await paths();
    assert.ok(original.length > 0, "the sample's n has shapes");
  });

  await step("draw a rectangle", async () => {
    const box = await page.locator("svg.canvas").boundingBox();
    // Below the baseline, where the n has nothing to snap to or hit.
    const from = { x: box.x + box.width * 0.38, y: box.y + box.height * 0.72 };
    corner = { x: box.x + box.width * 0.55, y: box.y + box.height * 0.8 };
    await page.keyboard.press("f");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(corner.x, corner.y, { steps: 8 });
    await page.mouse.up();
    drawn = await eventually(async () => {
      const now = await paths();
      assert.equal(now.length, original.length + 1);
      return now;
    });
    assert.equal(drawn.at(-1).nodes.length, 4);
  });

  await step("move one of its points", async () => {
    await page.keyboard.press("v");
    // Click empty canvas first: a selected shape would move as a whole.
    const box = await page.locator("svg.canvas").boundingBox();
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.9);
    await page.mouse.move(corner.x, corner.y);
    await page.mouse.down();
    await page.mouse.move(corner.x + 40, corner.y, { steps: 8 });
    await page.mouse.up();
    await eventually(async () => {
      const before = points(drawn.at(-1));
      const after = points((await paths()).at(-1));
      const moved = after.filter(([x, y], i) => x !== before[i][0] || y !== before[i][1]);
      assert.equal(moved.length, 1, "exactly one point moved");
      assert.ok(moved[0][0] > before[after.indexOf(moved[0])][0], "it moved to the right");
    });
  });

  // Issue 210: a rectangle can start inside a shape that isn't selected.
  await step("select inside a shape, then move it whole", async () => {
    const box = await page.locator("svg.canvas").boundingBox();
    const inside = { x: box.x + box.width * 0.46, y: box.y + box.height * 0.76 };
    const moved = await paths();
    const drag = async (from, to) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 8 });
      await page.mouse.up();
    };
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.9);
    // Past the point that was moved: that one alone falls inside the rectangle.
    await drag(inside, { x: corner.x + 60, y: corner.y + 10 });
    await page.getByText(/\b1 of \d+ points selected/).waitFor({ timeout: 10_000 });
    assert.deepEqual((await paths()).map(points), moved.map(points), "nothing moved");

    // Low in the shape, clear of the bar above the selected bottom points.
    const low = { x: inside.x, y: corner.y - 12 };
    const selected = (n) => eventually(async () => {
      const count = /(\d+) of \d+ points selected/;
      assert.equal((await page.getByText(count).first().textContent()).match(count)[1], String(n));
    });

    // A plain drag clears the old selection as it starts, not only when let go.
    await page.mouse.move(low.x, low.y);
    await page.mouse.down();
    await page.mouse.move(low.x, low.y - 6, { steps: 3 });
    await selected(0);
    await page.mouse.move(corner.x + 60, corner.y + 10, { steps: 8 });
    await page.mouse.up();
    await selected(1);

    // Shift-drag adds what the rectangle holds; Shift-click adds the shape, then drops it.
    await page.keyboard.down("Shift");
    await drag(low, { x: box.x + box.width * 0.38 - 10, y: corner.y + 10 });
    await selected(2);
    await page.mouse.click(low.x + 25, low.y);
    await selected(4);
    await page.mouse.click(low.x - 25, low.y);
    await selected(0);
    await page.keyboard.up("Shift");

    // Deselect first: the bar above a selected point can lie over the shape.
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.9);
    await page.mouse.click(inside.x, inside.y);
    await page.getByText(/\b4 of \d+ points selected/).waitFor({ timeout: 10_000 });
    const stroke = await page.getByRole("heading", { name: "Stroke", exact: true }).boundingBox();
    assert.ok(stroke.y + stroke.height < await page.evaluate(() => innerHeight), "Stroke shows without scrolling");
    // Away from the click, so the two presses aren't read as a double-click.
    const grab = { x: inside.x - 30, y: inside.y };
    await drag(grab, { x: grab.x + 40, y: grab.y });
    await eventually(async () => {
      const now = points((await paths()).at(-1));
      assert.ok(now.every(([x], i) => x > points(moved.at(-1))[i][0]), "every point moved right");
    });
    await page.keyboard.press("Control+z");
    await eventually(async () => assert.deepEqual((await paths()).map(points), moved.map(points)));
  });

  await step("undo the move, then the rectangle", async () => {
    await page.keyboard.press("Control+z");
    await eventually(async () => assert.deepEqual((await paths()).map(points), drawn.map(points)));
    await page.keyboard.press("Control+z");
    await eventually(async () => assert.deepEqual((await paths()).map(points), original.map(points)));
  });

  // Issue 210: the pen can be given a stroke before anything is drawn.
  await step("draw with a pen stroke", async () => {
    const box = await page.locator("svg.canvas").boundingBox();
    const at = (x, y) => page.mouse.click(box.x + box.width * x, box.y + box.height * y);
    const last = async (count) => eventually(async () => {
      const now = await paths();
      assert.equal(now.length, count);
      return now.at(-1);
    });
    await page.keyboard.press("p");
    await page.getByRole("switch", { name: "Draw with a pen" }).check();
    const panel = page.locator("section.pen-stroke");
    await panel.getByRole("button", { name: "Bevel" }).click();
    await panel.getByLabel("Start cap").selectOption("round");
    // Typed and not entered: the click on the canvas still draws with it.
    await panel.getByLabel("Width").fill("60");
    await at(0.2, 0.73);
    await at(0.3, 0.79);
    await eventually(async () => {
      const path = await last(original.length + 1);
      assert.equal(path.nodes.length, 2);
      assert.deepEqual([path.stroke.width, path.stroke.join, path.stroke.startCap, path.stroke.endCap], [60, "bevel", "round", "butt"]);
    });
    // The path still being drawn follows a change.
    await panel.getByLabel("End cap").selectOption("square");
    await eventually(async () => assert.equal((await paths()).at(-1).stroke.endCap, "square"));
    await page.keyboard.press("Escape");

    await page.getByRole("switch", { name: "Draw with a pen" }).uncheck();
    await at(0.62, 0.73);
    await at(0.72, 0.79);
    await eventually(async () => assert.ok(!(await last(original.length + 2)).stroke, "off: an outline"));
    await page.keyboard.press("Escape");
    await page.keyboard.press("v");
  });

  await step("the unfinished pen path keeps what was set on it, and reordering ends it", async () => {
    const box = await page.locator("svg.canvas").boundingBox();
    const at = (x, y) => page.mouse.click(box.x + box.width * x, box.y + box.height * y);
    const drawn = () => eventually(async () => {
      const now = await paths();
      assert.equal(now.length, original.length + 3);
      return now.at(-1);
    });
    await page.keyboard.press("p");
    await page.getByRole("switch", { name: "Draw with a pen" }).check();
    const panel = page.locator("section.pen-stroke");
    await at(0.4, 0.86);
    await at(0.5, 0.9);
    await drawn();

    // A width set in the Stroke panel survives the next click and another pen setting.
    await page.locator(".shapes-panel .shape-name").last().click();
    const width = page.locator(".stroke-panel:not(.pen-stroke)").getByLabel("Width", { exact: true });
    await width.fill("120");
    await width.press("Enter");
    await eventually(async () => assert.equal((await drawn()).stroke.width, 120));
    await at(0.6, 0.86);
    await eventually(async () => assert.equal((await drawn()).nodes.length, 3));
    assert.equal((await drawn()).stroke.width, 120);
    await panel.getByLabel("End cap").selectOption("round");
    await eventually(async () => assert.equal((await drawn()).stroke.endCap, "round"));
    assert.equal((await drawn()).stroke.width, 120);
    // A width typed mid-path and not entered counts for the next click.
    await panel.getByLabel("Width").fill("70");
    await at(0.65, 0.9);
    await eventually(async () => assert.equal((await drawn()).nodes.length, 4));
    assert.equal((await drawn()).stroke.width, 70);

    // Moving it up the list ends it: a pen setting no longer touches any path.
    await page.getByRole("button", { name: "Move up" }).last().click();
    await eventually(async () => assert.equal((await paths()).at(-2).stroke.width, 70));
    const before = await paths();
    await panel.getByLabel("Width").fill("90");
    await panel.getByLabel("Width").press("Enter");
    await at(0.7, 0.9);
    await eventually(async () => assert.equal((await paths()).length, before.length + 1));
    const after = await paths();
    assert.deepEqual(after.slice(0, -1), before);
    assert.equal(after.at(-1).stroke.width, 90);
    await page.keyboard.press("Escape");
    await page.keyboard.press("v");
  });

  await step("add a kerning pair", async () => {
    await page.keyboard.press("Control+Shift+K");
    const kerning = async () => JSON.stringify(await app.invoke("kerning_list", { masterId, direction: "ltr" }));
    assert.doesNotMatch(await kerning(), /-37\b/, "the pair is not there yet");
    // The row for a new pair is behind the Pair button.
    await page.locator(".pairs-head").getByRole("button", { name: "Pair" }).click();
    const row = page.locator(".kern-table .add-row");
    await row.locator("input").nth(0).fill("n");
    await row.locator("input").nth(2).fill("-37");
    await row.locator("input").nth(1).fill("o");
    await row.getByRole("button", { name: "Add pair" }).click();
    await eventually(async () => {
      assert.match(await kerning(), /-37\b/);
    });
    assert.match(await page.locator(".pairs-head p[title]").getAttribute("title"), /^\d+ pairs \(\d+ group, \d+ exceptions\)$/);
  });

  await step("export the font", async () => {
    await page.keyboard.press("Control+e");
    const exporter = page.locator(".tab-panel:not([hidden]) .export-screen");
    await exporter.locator(".dest-input").fill(app.exportDir);
    // Unless told not to, this would put the sample font into the Windows account
    // running the test.
    await exporter.getByRole("switch", { name: "Install it for me" }).uncheck();
    await exporter.getByRole("button", { name: /^Export( \d+ (fonts?|files?))?$/ }).click();
    await eventually(async () => {
      const fonts = readdirSync(app.exportDir, { recursive: true }).filter((f) => /\.(ttf|otf|woff2?)$/i.test(f));
      assert.ok(fonts.length > 0, "a font file was written");
      for (const f of fonts) assert.ok(statSync(join(app.exportDir, f)).size > 1000, `${f} is not empty`);
    }, 90_000);
  });

  assert.deepEqual(app.errors, [], "no script errors in the app");
});

// Issue 210: the overview's spacing fields take sums, for one glyph or several.
test("overview: spacing fields change what each selected glyph has", async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;

  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Sample font", exact: true }).click();
  const tile = (name) => page.locator(`[data-glyph="${name}"]`);
  await tile("n").waitFor();
  const masterId = (await app.invoke("font_view", { masterId: null })).masterId;
  const widths = async () => {
    const out = [];
    for (const glyph of ["n", "o"]) out.push((await app.invoke("glyph_layer", { glyph, masterId })).width);
    return out;
  };
  const becomes = async (expected) => {
    const until = Date.now() + 10_000;
    for (;;) {
      const now = await widths();
      if (Date.now() > until || String(now) === String(expected)) return assert.deepEqual(now, expected);
      await page.waitForTimeout(100);
    }
  };
  const type = async (text) => {
    const field = page.getByRole("region", { name: "Spacing" }).getByLabel("Width", { exact: true });
    await field.fill(text);
    await field.press("Enter");
  };

  await tile("n").click();
  const [n, o] = await widths();
  await type("+10");
  await becomes([n + 10, o]);

  await tile("o").click({ modifiers: ["Control"] });
  await type("+10");
  await becomes([n + 20, o + 10]);
  await type("*2");
  await becomes([2 * (n + 20), 2 * (o + 10)]);
  await type("500+20");
  await becomes([520, 520]);
  assert.deepEqual(app.errors, []);
});

/** A one-glyph UFO at 2000 units per em: the letter n's code point under another name. */
function referenceUfo(dir) {
  const ufo = join(dir, "Reference.ufo");
  mkdirSync(join(ufo, "glyphs"), { recursive: true });
  const plist = (body) => `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0">${body}</plist>`;
  writeFileSync(join(ufo, "metainfo.plist"), plist("<dict><key>creator</key><string>test</string><key>formatVersion</key><integer>3</integer></dict>"));
  writeFileSync(join(ufo, "fontinfo.plist"), plist("<dict><key>familyName</key><string>Reference</string><key>unitsPerEm</key><integer>2000</integer></dict>"));
  writeFileSync(join(ufo, "layercontents.plist"), plist("<array><array><string>public.default</string><string>glyphs</string></array></array>"));
  writeFileSync(join(ufo, "glyphs", "contents.plist"), plist("<dict><key>other</key><string>other.glif</string></dict>"));
  const points = [[200, 0], [600, 0], [600, 1000], [200, 1000]].map(([x, y]) => `<point x="${x}" y="${y}" type="line"/>`).join("");
  writeFileSync(join(ufo, "glyphs", "other.glif"), `<?xml version="1.0" encoding="UTF-8"?><glyph name="other" format="2"><unicode hex="006E"/><advance width="800"/><outline><contour>${points}</contour></outline></glyph>`);
  return ufo;
}

// Issue 213: a reference font goes behind many glyphs from the overview.
test("overview: assign a reference font to the selected glyphs' backgrounds", async (t) => {
  const app = await launch();
  const dir = mkdtempSync(join(tmpdir(), "kernest-ref-"));
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const { page } = app;
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Sample font", exact: true }).click();
  const tile = (name) => page.locator(`[data-glyph="${name}"]`);
  await tile("n").waitFor();
  const masterId = (await app.invoke("font_view", { masterId: null })).masterId;
  const layer = () => app.invoke("glyph_layer", { glyph: "n", masterId });
  const before = await layer();

  // Open in a second window, so it is offered without the system file picker.
  await app.invoke("open_font_window", { request: referenceUfo(dir) });
  await eventually(async () => assert.equal((await app.invoke("open_fonts")).length, 1), 60_000);
  await tile("n").click();
  await tile("o").click({ modifiers: ["Control"] });
  await tile("n").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Assign Background from Another Font…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Reference/ }).click();
  await page.getByText("Assigned 1 background · 1 glyph got none").waitFor({ timeout: 30_000 });
  const after = await layer();
  assert.deepEqual(points(after.background.paths[0]), [[100, 0], [300, 0], [300, 500], [100, 500]]);
  assert.deepEqual(after.paths.map(points), before.paths.map(points), "the outline stays");

  await tile("n").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Clear Background" }).click();
  await page.getByText("Cleared 1 background").waitFor({ timeout: 10_000 });
  assert.deepEqual(app.errors, []);
});

// Issue 230: outlines of many glyphs move to their backgrounds from the overview.
test("overview: move the selected glyphs' outlines to their backgrounds and back", async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Sample font", exact: true }).click();
  const tile = (name) => page.locator(`[data-glyph="${name}"]`);
  await tile("n").waitFor();
  const masterId = (await app.invoke("font_view", { masterId: null })).masterId;
  const layers = () => Promise.all(["n", "o"].map((glyph) => app.invoke("glyph_layer", { glyph, masterId })));
  const before = await layers();
  const outlines = (list) => list.map((l) => l.paths.map(points));
  const backgrounds = (list) => list.map((l) => l.background?.paths.map(points) ?? []);
  const none = [[], []];

  await tile("n").click();
  await tile("o").click({ modifiers: ["Control"] });
  await page.keyboard.press("Control+j");
  await page.getByText("Moved 2 outlines to the background").waitFor({ timeout: 10_000 });
  let now = await layers();
  assert.deepEqual(outlines(now), none);
  assert.deepEqual(backgrounds(now), outlines(before));

  // Nothing is left to move, so the reference stays.
  await page.keyboard.press("Control+j");
  await page.getByText("The chosen glyphs have no outlines to move.").waitFor({ timeout: 10_000 });
  assert.deepEqual(backgrounds(await layers()), outlines(before));

  await tile("n").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Swap with Background" }).click();
  await page.getByText("Swapped 2 glyphs with their backgrounds").waitFor({ timeout: 10_000 });
  now = await layers();
  assert.deepEqual(outlines(now), outlines(before));
  assert.deepEqual(backgrounds(now), none);

  // One undo takes back both glyphs.
  await page.keyboard.press("Control+z");
  await eventually(async () => assert.deepEqual(outlines(await layers()), none));
  await page.keyboard.press("Control+z");
  await eventually(async () => assert.deepEqual(outlines(await layers()), outlines(before)));

  await page.locator(".menubar-item", { hasText: /^Edit$/ }).click();
  await page.getByRole("menuitem", { name: /^Add to Background/ }).click();
  await page.getByText("Moved 2 outlines to the background").waitFor({ timeout: 10_000 });
  assert.deepEqual(backgrounds(await layers()), outlines(before));
  assert.deepEqual(app.errors, []);
});

// Issue 231: Ctrl+= / Ctrl+- / Ctrl+0 and Ctrl+wheel size the overview, text and previews.
test("zoom keys and Ctrl+wheel size the grid, the board, text and previews", async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Sample font", exact: true }).click();
  await page.locator('[data-glyph="n"]').waitFor();
  const ctrlWheel = async (target, up) => {
    await target.hover();
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, up ? -100 : 100);
    await page.keyboard.up("Control");
  };

  const slider = page.getByRole("slider", { name: "Cell size" });
  const cell = async () => Math.round((await page.locator(".glyph-grid .glyph-cell").first().boundingBox()).width);
  const start = await cell();
  // The slider's position is not the size; its value text is.
  const size = () => slider.getAttribute("aria-valuetext");
  await page.keyboard.press("Control+=");
  await eventually(async () => assert.equal(await size(), "116"));
  await page.keyboard.press("Control+-");
  await page.keyboard.press("Control+-");
  await eventually(async () => assert.equal(await size(), "84"));
  await page.keyboard.press("Control+0");
  await eventually(async () => assert.equal(await size(), "100"));
  for (let i = 0; i < 8; i++) await ctrlWheel(page.locator(".glyph-grid"), true);
  await eventually(async () => assert.equal(await size(), "228"));
  assert.ok((await cell()) > start * 1.8, "the cells grew");
  await ctrlWheel(page.locator(".glyph-grid"), false);
  await eventually(async () => assert.equal(await size(), "212"));
  await page.keyboard.press("Control+0");

  await page.getByRole("button", { name: "Board", exact: true }).click();
  const percent = page.locator(".board-zoom output");
  await page.keyboard.press("Control+=");
  await eventually(async () => assert.equal(await percent.textContent(), "125%"));
  await ctrlWheel(page.locator(".grid-area"), true);
  await eventually(async () => assert.equal(await percent.textContent(), "150%"));
  await page.keyboard.press("Control+0");
  await eventually(async () => assert.equal(await percent.textContent(), "100%"));
  await page.getByRole("button", { name: "Grid", exact: true }).click();

  // The keys leave the grid alone while Rename and organise stands in its place.
  await page.locator(".menubar-item", { hasText: /^Edit$/ }).click();
  await page.getByRole("menuitem", { name: /Find and Replace/ }).click();
  await page.locator(".glyph-grid").waitFor({ state: "detached" });
  await page.keyboard.press("Control+=");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await eventually(async () => assert.equal(await size(), "100"));

  // Words: a text tab, typing in its field.
  await page.getByRole("button", { name: "Space", exact: true }).click();
  const words = page.locator(".text-canvas svg");
  await words.waitFor();
  // The line is drawn at the text size, so its width follows it.
  const widest = async () => Number(await words.getAttribute("width"));
  await eventually(async () => assert.ok((await widest()) > 3000));
  const plain = await widest();
  await page.keyboard.press("Control+-");
  await page.keyboard.press("Control+-");
  await eventually(async () => assert.ok((await widest()) < plain * 0.8, "smaller text"));
  await page.keyboard.press("Control+0");
  await eventually(async () => assert.equal(await widest(), plain));
  await ctrlWheel(page.locator(".text-canvas"), false);
  await eventually(async () => assert.ok((await widest()) < plain, "Ctrl+wheel"));

  // Preview: the waterfall grows as a whole.
  await page.getByRole("button", { name: "Preview", exact: true }).first().click();
  const first = page.locator(".preview-screen .preview-row-size").first();
  await eventually(async () => assert.equal(await first.textContent(), "144"));
  await page.keyboard.press("Control+=");
  await eventually(async () => assert.equal(await first.textContent(), "180"));
  await page.keyboard.press("Control+0");
  await eventually(async () => assert.equal(await first.textContent(), "144"));
  await ctrlWheel(page.locator(".preview-stage"), false);
  await eventually(async () => assert.equal(await first.textContent(), "115"));
  assert.deepEqual(app.errors, []);
});

// Issue 229: hidden tabs read the whole font again after every kerning edit.
test("a kerning edit leaves hidden tabs alone until they are shown", async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Sample font", exact: true }).click();
  await page.locator('[data-glyph="n"]').waitFor();
  const tab = (name) => page.getByRole("button", { name, exact: true }).first().click();
  const asked = [];
  page.on("request", (r) => { if (r.url().includes("ipc.localhost")) asked.push(r.url().split("/").pop()); });
  await tab("Font");
  await eventually(async () => assert.ok(asked.includes("font_info")));
  await tab("Space");
  await page.getByRole("button", { name: "Pairs", exact: true }).first().click();
  await page.locator(".pairs-head").getByRole("button", { name: "Pair" }).click();
  const row = page.locator(".kern-table .add-row");
  await row.locator("input").nth(0).fill("n");
  await row.locator("input").nth(2).fill("-37");
  await row.locator("input").nth(1).fill("o");
  await page.waitForTimeout(1000);
  asked.length = 0;
  await row.getByRole("button", { name: "Add pair" }).click();
  await eventually(async () => assert.ok(asked.includes("kerning_list")));
  await page.waitForTimeout(1000);
  assert.ok(!asked.includes("font_info"), `the hidden Font tab was read again: ${asked}`);
  // Shown again, it catches up.
  await tab("Font");
  await eventually(async () => assert.ok(asked.includes("font_info")));
  assert.deepEqual(app.errors, []);
});

// Issue 234: a held-key tool stayed on when its release went elsewhere, so a
// drag measured (or panned) instead of drawing the selection rectangle.
test("a drag draws the selection rectangle after a key release was missed", async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Sample font", exact: true }).click();
  await page.locator('[data-glyph="n"]').dblclick();
  const canvas = page.locator(".canvas").first();
  await canvas.waitFor();
  await page.waitForTimeout(1000);
  const box = await canvas.boundingBox();
  const assertDrags = async (after) => {
    await page.mouse.move(box.x + 60, box.y + 80);
    await page.mouse.down();
    await page.mouse.move(box.x + 260, box.y + 300, { steps: 6 });
    await eventually(async () => assert.equal(await page.locator(".canvas .marquee").count(), 1, after));
    await page.mouse.up();
  };
  const press = (key, more) => page.evaluate(([key, more]) => window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...more })), [key, more]);

  await press("Alt", { ctrlKey: true, altKey: true });
  await assertDrags("after Ctrl+Alt whose release never came");

  await press(" ", {});
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await assertDrags("after Space, then another window");

  await press(" ", {});
  await page.getByRole("button", { name: "Glyphs", exact: true }).first().click();
  await page.getByRole("button", { name: "Draw", exact: true }).first().click();
  await assertDrags("after Space, then another tab");
  assert.deepEqual(app.errors, []);
});

// Issue 232: the spacing letters beside a glyph could not be opened.
test("double-clicking a spacing letter opens it in its own tab", async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Sample font", exact: true }).click();
  // The spacing letters are off until View switches them on.
  await page.evaluate(() => localStorage.setItem("kernest.neighbours", "1"));
  await page.locator('[data-glyph="n"]').dblclick();
  const panel = page.locator(".tab-panel:not([hidden])");
  const letters = panel.locator(".canvas .context-glyph");
  await eventually(async () => assert.equal(await letters.count(), 2));
  await page.waitForTimeout(500);
  const o = await letters.nth(1).boundingBox();
  const title = panel.locator("h2").first();
  // A guide across the o takes the double-click: its knob turns it, and nothing opens.
  await page.mouse.click(o.x + 10, o.y + o.height / 2, { button: "right" });
  await page.getByText("Add Vertical Guide").click();
  await page.waitForTimeout(500);
  await page.mouse.dblclick(o.x + 10, o.y + o.height / 2);
  await page.waitForTimeout(1000);
  assert.equal(await title.textContent(), "Guide", "the guide lost its double-click to the o");
  // Away from the guide, which now runs level through the middle.
  await page.mouse.dblclick(o.x + 10, o.y + o.height * 0.3);
  await eventually(async () => assert.equal(await title.textContent(), "o", "the o did not open"));
  assert.deepEqual(app.errors, []);
});

// Issue 236: the code pages of a Chinese font are a choice in Font settings.
test("a Chinese code page preset is added once and replaced by the next", async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Sample font", exact: true }).click();
  await page.locator('[data-glyph="n"]').waitFor();
  await page.keyboard.press("Control+i");
  await page.getByRole("button", { name: "Font tech" }).click();
  const add = page.locator('.tab-panel:not([hidden]) [data-group="tech"] select[aria-label="Add an OS/2 parameter"]');
  const value = page.locator('.tab-panel:not([hidden]) textarea[aria-label="codePageRanges value"]');
  await page.locator('.tab-panel:not([hidden]) .ft-params summary').click();
  await add.selectOption("(1252, 936)");
  await eventually(async () => assert.equal(await value.inputValue(), "(1252, 936)"));
  await add.selectOption("(1252, 936, 950)");
  await eventually(async () => assert.equal(await value.inputValue(), "(1252, 936, 950)"));
  assert.equal(await value.count(), 1);
  assert.deepEqual(app.errors, []);
});

// Issue 212: outlines go out as PDFs, and an edited one comes back onto its glyph.
test("export selected outlines as PDF, edit one and bring both back", async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Sample font", exact: true }).click();
  await page.locator('[data-glyph="H"]').click();
  await page.locator('[data-glyph="O"]').click({ modifiers: ["Control"] });

  // The system's own dialogs can't be driven, so they answer with our folder.
  const files = ["H_.pdf", "O_.pdf"].map((f) => join(app.exportDir, f));
  await page.evaluate(([folder, picked]) => {
    const real = window.fetch;
    window.fetch = (url, init) => String(url).includes("dialog%7Copen")
      ? Promise.resolve(new Response(JSON.stringify(JSON.parse(init.body).options.directory ? folder : picked), { headers: { "Content-Type": "application/json", "Tauri-Response": "ok" } }))
      : real(url, init);
  }, [app.exportDir, files]);
  const menu = async (...items) => {
    await page.locator(".menubar").getByText("File", { exact: true }).click();
    for (const name of items.slice(0, -1)) await page.getByRole("menuitem", { name, exact: true }).hover();
    // Across into the submenu before going down it: a slant would cross other items and shut it.
    if (items.length > 1) await page.getByRole("menuitem", { name: /^Font…/ }).hover();
    await page.getByRole("menuitem", { name: items.at(-1), exact: true }).click();
  };

  await menu("Export", "Selected Outlines as PDF…");
  await page.getByText("Exported 2 PDFs.").waitFor();
  assert.deepEqual(readdirSync(app.exportDir).sort(), ["H_.pdf", "O_.pdf"]);

  // Move the x of one point of the H, keeping the file's length.
  const pdf = readFileSync(files[0], "latin1");
  const edited = pdf.replace(/\n(\d)(\d+) (-?\d+) l/, (_, first, rest, y) => `\n${first === "1" ? "2" : "1"}${rest} ${y} l`);
  assert.notEqual(edited, pdf, "no point to move");
  writeFileSync(files[0], edited, "latin1");

  await menu("Import Edited PDFs…");
  await page.getByText("Replaced the outlines of 1 glyph. 1 glyph was unchanged.").waitFor();
  assert.deepEqual(app.errors, []);
});

test("renaming one glyph opens More details at its name", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openSample(page);
  await page.locator(".workspace-bar").getByRole("button", { name: "Glyphs", exact: true }).click();
  await page.locator('.glyph-grid [data-glyph="Q"]').click();
  // The name is tucked away until it is asked for.
  assert.equal(await page.locator("#glyph-name").isVisible(), false);
  await page.getByRole("button", { name: "Rename…" }).click();
  await eventually(async () => assert.equal(await page.evaluate(() => document.activeElement?.id), "glyph-name"));
  assert.deepEqual(app.errors, []);
});


test("the list fits the window, and Yes switches a glyph's export", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);
  await page.locator(".workspace-bar").getByRole("button", { name: "Glyphs", exact: true }).click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  const over = await page.locator(".glyph-list-body").evaluate((e) => e.scrollWidth - e.clientWidth);
  assert.equal(over, 0, "the list scrolls sideways");
  const toggle = page.getByRole("button", { name: "Export A", exact: true });
  assert.equal(await toggle.innerText(), "Yes");
  await toggle.click();
  await eventually(async () => assert.equal(await toggle.innerText(), "No"));
  assert.deepEqual(app.errors, []);
});

test("the Board groups letters by shape, and its menu adds glyphs", async () => {
  const app = await launch();
  const p = app.page;
  try {
    await p.setViewportSize({ width: 1440, height: 900 });
    await openSample(p);
    await p.locator(".workspace-bar").getByRole("button", { name: "Glyphs", exact: true }).click();
    await p.getByRole("button", { name: "Board", exact: true }).click();
    assert.deepEqual((await p.locator(".board-heading h3").allTextContents()).slice(0, 2), ["Straight capitals", "Round and diagonal"]);
    assert.equal(await p.getByRole("checkbox", { name: "Only this master" }).isDisabled(), true, "one master, nothing to keep changes to");
    await p.getByRole("button", { name: "Actions", exact: true }).click();
    await p.getByRole("menuitem", { name: "+ Add glyphs" }).click();
    await p.getByRole("dialog").waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("on the Board, one Apply for stems and bars counts what changes and undoes in one step", async () => {
  const app = await launch();
  const p = app.page;
  try {
    await p.setViewportSize({ width: 1440, height: 900 });
    await openSample(p);
    await p.locator(".workspace-bar").getByRole("button", { name: "Glyphs", exact: true }).click();
    await p.getByRole("button", { name: "Board", exact: true }).click();
    const card = (name) => p.locator(`.board-card[data-glyph="${name}"]`);
    const shapes = async () => (await app.invoke("font_view", {})).glyphs.filter((g) => "EH".includes(g.name)).map((g) => g.svg);
    await card("E").click();
    await card("H").click({ modifiers: ["Control"] });
    await card("O").click({ modifiers: ["Control"] });
    const before = await shapes();
    // Before anything is typed it already says how many could change.
    await p.getByRole("button", { name: "Apply to 2", exact: true }).waitFor();
    await p.getByRole("textbox", { name: "Upright stems" }).fill("100");
    await p.getByRole("textbox", { name: "Flat bars" }).fill("70");
    // O has no straight stem or bar, so it isn't counted.
    await p.getByRole("button", { name: "Apply to 2", exact: true }).click();
    await eventually(async () => assert.notDeepEqual(await shapes(), before));
    await p.waitForTimeout(800);
    await p.keyboard.press("Control+z");
    await eventually(async () => assert.deepEqual(await shapes(), before));
    assert.equal((await app.invoke("doc_status", {})).canUndo, false, "one step");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("on the Board, Match H and Tidy up each change the font and undo in one step", async () => {
  const app = await launch();
  const p = app.page;
  try {
    await p.setViewportSize({ width: 1440, height: 900 });
    await openSample(p);
    await p.locator(".workspace-bar").getByRole("button", { name: "Glyphs", exact: true }).click();
    await p.getByRole("button", { name: "Board", exact: true }).click();
    const card = (name) => p.locator(`.board-card[data-glyph="${name}"]`);
    const sides = async () => { const g = (await app.invoke("font_view", {})).glyphs.find((x) => x.name === "I"); return [g.lsb, g.rsb]; };
    await card("E").click();
    await card("I").click({ modifiers: ["Control"] });
    const before = await sides();
    await p.getByRole("button", { name: "Match H", exact: true }).click();
    await p.waitForTimeout(800);
    assert.deepEqual(await sides(), [80, 80]);
    await p.keyboard.press("Control+z");
    await p.waitForTimeout(800);
    assert.deepEqual(await sides(), before);
    assert.equal((await app.invoke("doc_status", {})).canUndo, false, "one step");
    await p.getByRole("toolbar", { name: "2 glyphs selected" }).getByRole("button", { name: "Tidy up" }).click();
    await p.getByText("Applied to 2 glyphs").waitFor();
    // Enter on a card opens the selected glyphs.
    await card("I").press("Enter");
    await p.locator(".workspace-bar").getByRole("button", { name: "Glyphs", exact: true }).click();
    await card("I").click();
    // The drawn tool bar opens the glyph with its tool.
    await p.getByRole("button", { name: "Draw", exact: true }).last().click();
    await p.getByRole("button", { name: "Pen", exact: false }).first().waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the Draw status line, tool bar and shape bar read as drawn", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);
  // The crossbar is the H's third shape.
  await page.locator(".shapes-panel").getByText("Path 3", { exact: true }).click();
  await eventually(async () => assert.equal((await page.locator(".canvas-status").innerText()).replace(/\n/g, ""), "Regular · 4 of 12 points selected · Select (V)"));

  // A flyout opens by holding its button, with no corner mark to click.
  const caret = page.getByRole("button", { name: "More Shape tools" });
  assert.equal(await caret.evaluate((e) => getComputedStyle(e).opacity), "0");
  // Held until the flyout is there, however long the window's timer takes.
  await page.getByRole("button", { name: "Rectangle", exact: true }).hover();
  await page.mouse.down();
  await page.getByRole("menu", { name: "Shape" }).waitFor();
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Select", exact: true }).click();

  // Colour in the shape bar opens the glyph's colour layer, adding the first one.
  await app.invoke("set_palettes", { palettes: [["#f5b301ff"]] });
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+y");
  await page.locator(".shapes-panel").getByText("Path 3", { exact: true }).click();
  const bar = page.getByRole("toolbar", { name: "Selected shapes" });
  await bar.getByRole("button", { name: "Colour", exact: true }).click();
  await page.getByText("colour layer 1 of 1").waitFor();
  assert.deepEqual(app.errors, []);
});

test("the shape panel is ordered as drawn, and changes go to every master", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);
  await app.invoke("add_master", { copyFrom: "m01", name: "Bold", location: {} });
  // Undo then Redo makes the app read the new master.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+y");
  await page.locator(".shapes-panel").getByText("Path 3", { exact: true }).click();
  const panel = page.locator(".edit-sidebar");
  const scope = panel.getByRole("group", { name: "Changes go to" });
  assert.equal(await scope.getByRole("button", { name: "All masters" }).getAttribute("aria-pressed"), "true");

  const title = await panel.getByRole("heading", { name: "Path 3" }).boundingBox();
  const where = await panel.getByText("path in H").boundingBox();
  assert.ok(Math.abs(title.y + title.height / 2 - (where.y + where.height / 2)) < 6, "title and place share a line");
  const section = panel.getByRole("region", { name: "Position and size" });
  assert.deepEqual(await section.getByRole("textbox").evaluateAll((all) => all.map((e) => e.closest("label").querySelector("span").textContent)), ["X", "Y", "Turn", "W", "H", "Slant"]);
  assert.equal(await panel.locator(".align-btn:visible").count(), 6);

  const other = (await app.invoke("font_view", { masterId: null })).masters.find((m) => m.id !== "m01").id;
  // The crossbar's left edge and width, in a master.
  const bar = async (masterId) => {
    const xs = (await app.invoke("glyph_layer", { glyph: "H", masterId })).paths[2].nodes.map((n) => n.x);
    return [Math.min(...xs), Math.max(...xs) - Math.min(...xs)];
  };
  const type = async (name, value) => {
    const field = section.locator("label", { has: page.getByText(name, { exact: true }) }).locator("input");
    await field.fill(value);
    await field.press("Enter");
  };
  const both = (want) => eventually(async () => assert.deepEqual([await bar("m01"), await bar(other)], [want, want]));
  await type("X", "100");
  await both([100, 520]);
  await type("W", "400");
  await both([100, 400]);
  // A single shape aligns to something outside itself: "to", under More.
  await panel.getByRole("button", { name: "More", exact: true }).click();
  await panel.getByRole("combobox", { name: "Align to" }).selectOption("width");
  await panel.getByRole("button", { name: "Align left" }).click();
  await both([0, 400]);
  await scope.getByRole("button", { name: "This master" }).click();
  await type("X", "120");
  await eventually(async () => assert.deepEqual([await bar("m01"), await bar(other)], [[120, 400], [0, 400]]));

  // The rest is under More, and a double-click on the title renames the shape.
  // Folding More away again takes the rest with it.
  await panel.getByRole("button", { name: "More", exact: true }).click();
  assert.equal(await panel.getByRole("button", { name: /^Distribute horizontally/ }).isVisible(), false);
  await panel.getByRole("heading", { name: "Path 3" }).dblclick();
  const name = panel.getByRole("textbox", { name: "Shape name" });
  await name.fill("Crossbar");
  await name.press("Enter");
  await panel.getByRole("heading", { name: "Crossbar" }).waitFor();
  assert.deepEqual(app.errors, []);
});

test("sections read in the drawn order", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await openSample(page);
    const panel = page.locator(".edit-sidebar");
    await panel.waitFor();
    const headings = () => panel.locator("h3:visible").allInnerTexts().then((all) => all.map((x) => x.split("\n")[0].trim()));
    await page.waitForFunction(() => document.querySelector(".edit-sidebar .inspector-head")?.textContent.includes("nothing selected"));
    assert.deepEqual(await headings(), ["Spacing", "Glyph", "Anchors", "Colour", "Guides", "In a word", "Font tech", "More"]);
    await panel.locator(".in-a-word svg path").first().waitFor();
    await panel.getByRole("button", { name: "Centre" }).click();
    const right = panel.getByRole("textbox", { name: "Right", exact: true });
    await page.waitForFunction(() => {
      const value = (name) => document.querySelector(`.edit-sidebar input[aria-label="${name}"]`)?.value;
      return value("Left") === value("Right");
    });
    await panel.getByRole("button", { name: "Same as I" }).isVisible();
    assert.ok(await right.inputValue());
    // A whole shape.
    await page.locator(".shapes-panel").getByText("Path 3", { exact: true }).click();
    await panel.getByRole("group", { name: "Changes go to" }).waitFor();
    await panel.getByRole("heading", { name: "Fill" }).waitFor();
    assert.deepEqual(await headings(), ["Position and size", "Fill", "Stroke", "Corners", "Effects", "Spacing", "Glyph", "Anchors", "Font tech", "More"]);
    const round = panel.getByRole("textbox", { name: "Round", exact: true });
    const count = async () => (await app.invoke("glyph_layer", { glyph: "H", masterId: "m01" })).paths[2].nodes.length;
    const points = await count();
    await round.fill("20");
    await round.press("Enter");
    await eventually(async () => assert.ok(await count() > points));
  } finally {
    await app.close();
  }
});

test("neighbouring letters and the ascender line are off until View switches them on", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await openSample(page);
    const canvas = page.locator(".tab-panel:not([hidden]) .canvas");
    await canvas.getByText(/^Cap height/).waitFor();
    await page.waitForTimeout(500);
    assert.equal(await canvas.locator(".context-glyph").count(), 0);
    assert.equal(await canvas.getByText(/^Ascender/).count(), 0);
    await page.locator(".tab-panel:not([hidden]) .view-controls").getByRole("button", { name: /^View/ }).click();
    await page.locator(".view-popover summary", { hasText: "More" }).click();
    for (const name of ["Neighbouring letters", "Ascender line"]) {
      const box = page.getByRole("checkbox", { name });
      assert.equal(await box.isChecked(), false, name);
      await box.check();
    }
    await eventually(async () => assert.equal(await canvas.locator(".context-glyph").count(), 2));
    await canvas.getByText(/^Ascender/).waitFor();
  } finally {
    await app.close();
  }
});

test("the canvas has sidebearing handles, a shape box and a point badge", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await openSample(page);
    const canvas = page.locator(".tab-panel:not([hidden]) .canvas");
    const layer = () => app.invoke("glyph_layer", { glyph: "H", masterId: "m01" });
    await canvas.locator(".spacing-handle").first().waitFor();
    await canvas.getByText("680 wide").waitFor();
    const grip = await canvas.locator(".spacing-handle").nth(1).boundingBox();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2 + 40, grip.y + grip.height / 2, { steps: 5 });
    await page.mouse.up();
    await eventually(async () => assert.ok((await layer()).width > 680));
    // A whole shape, picked in the list, gets the box and its size.
    await page.locator(".shapes-panel").getByText("Path 3", { exact: true }).click();
    await canvas.locator(".shape-box").getByText("520 × 80").waitFor();
    // One point: its kind and place, and the lines stay without the handles.
    const node = (await layer()).paths[2].nodes[0];
    const box = await canvas.locator(".shape-box > rect").first().boundingBox();
    await page.keyboard.press("Escape");
    await page.mouse.click(box.x + 7, box.y + box.height - 7);
    await canvas.locator(".point-badge").getByText(/^Corner · /).waitFor();
    assert.equal(await canvas.locator(".spacing-handle").count(), 0);
    assert.equal(await canvas.locator(".spacing-line").count(), 2);
    assert.ok(node);
  } finally {
    await app.close();
  }
});

test("the Layers tab is one tree", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await openSample(page);
    const panel = page.locator(".edit-left:visible");
    const tree = panel.locator(".layers-panel");
    await tree.locator(".shape-row").first().waitFor();
    assert.deepEqual(await tree.locator("h3:visible").allInnerTexts(), ["H"]);
    assert.equal(await panel.getByRole("button", { name: /^(Shapes|Layers) ?\d*$/ }).count(), 1, "only the tab is called Layers");
    // The shapes sit under the master's row.
    const regular = tree.locator(".layer-item", { has: page.getByRole("button", { name: /^Regular/ }) });
    assert.equal(await regular.locator(".shape-row").count(), 3);
    for (const name of ["Only this master", "Reorder in all masters"]) await tree.getByRole("checkbox", { name }).waitFor();
    // Up and down show on the row the pointer or the keyboard is on.
    const up = regular.locator(".shape-row").nth(1).getByRole("button", { name: "Move up" });
    const opacity = () => up.evaluate((e) => getComputedStyle(e).opacity);
    assert.equal(await opacity(), "0");
    await regular.locator(".shape-row").nth(1).hover();
    assert.equal(await opacity(), "1");
    // The background's actions belong to its row.
    const send = tree.getByRole("button", { name: "Send shape" });
    assert.equal(await send.count(), 0);
    await tree.getByRole("button", { name: "Background", exact: true }).click();
    await send.waitFor();
    // A colour layer lists its own shapes; Regular's take you back to it.
    await app.invoke("set_palettes", { palettes: [["#f5b301ff"]] });
    await page.locator(".edit-sidebar").getByRole("button", { name: "Add a colour layer" }).click();
    await tree.locator(".colour-layer").first().waitFor();
    await tree.locator(".colour-layers .shape-row").first().waitFor();
    await regular.getByText("one-colour version").waitFor();
    await regular.locator(".shape-name").nth(2).click();
    await regular.getByText("master", { exact: true }).waitFor();
    await page.getByText(/\b4 of 12 points selected/).waitFor({ timeout: 10_000 });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the Glyphs and Parts tabs are laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await openSample(page);
    const left = page.locator(".edit-left:visible");
    const tab = (name) => left.locator(".segment", { hasText: name }).click();
    await tab("Glyphs");
    const list = left.locator(".text-glyphs");
    // A grid, drawn letters first (this sample has no A yet).
    await list.locator("ul.is-grid button").first().waitFor();
    assert.equal(await list.locator("ul.is-grid button").first().getAttribute("title"), "Open E");
    // A set narrows it.
    await list.getByRole("combobox", { name: "Glyph set" }).selectOption({ label: "All glyphs" });
    await list.getByRole("button", { name: "List", exact: true }).click();
    await list.locator(".text-glyphs-name").first().waitFor();
    await list.getByRole("button", { name: "Grid", exact: true }).click();
    await left.getByRole("button", { name: "+ Add glyphs" }).click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await left.getByRole("button", { name: "? Help", exact: true }).waitFor();
    // Parts: the four groups, names without their prefixes, the hint at the foot.
    await app.invoke("add_glyphs", { text: "_part.stem", glyphSets: [] });
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+y");
    await tab("Parts");
    await left.locator(".part-card", { hasText: /^stem/ }).waitFor();
    assert.deepEqual(await left.locator(".parts-group h3").allInnerTexts(), ["Accents", "Building blocks", "Corners and ends", "Brushes"]);
    await left.getByText("Drag a part onto the glyph. Edit it once and every use updates.").waitFor();
    assert.equal(await left.getByRole("button", { name: /Help/ }).count(), 0);
    await tab("Layers");
    await left.getByRole("button", { name: "? Help and shortcuts" }).waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("one point shows the drawn panel", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await openSample(page);
    // A round letter: its points have two handles.
    await page.locator(".edit-left:visible .segment", { hasText: "Glyphs" }).click();
    await page.locator('.text-glyphs:visible button[title="Open o"]').click();
    const side = page.locator(".edit-sidebar:visible");
    const points = page.locator("svg.canvas:visible circle.node-smooth");
    await points.first().waitFor();
    const boxes = [];
    for (const point of await points.all()) boxes.push(await point.boundingBox());
    const top = boxes.reduce((a, b) => (b.y < a.y ? b : a));
    await page.mouse.click(top.x + top.width / 2, top.y + top.height / 2);
    await side.getByRole("heading", { level: 2, name: "1 point", exact: true }).waitFor({ timeout: 10_000 });
    const heads = await side.locator("h3:visible").allInnerTexts();
    assert.deepEqual(heads.slice(0, 5).map((h) => h.split("\n")[0]), ["Point", "Curve", "Corners", "Path", "Measure"]);
    for (const name of ["X", "Y", "Handle in", "Handle out"]) await side.getByRole("textbox", { name, exact: true }).waitFor();
    await side.getByRole("slider", { name: "Tightness" }).waitFor();
    assert.equal(await side.getByRole("button", { name: "Distribute horizontally" }).count(), 0, "align is under More");
    await side.getByRole("button", { name: "More", exact: true }).click();
    await side.locator(".align-btn").first().waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the Add menu is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await openSample(page);
    await page.locator("button.tool-add:visible").click();
    const menu = page.getByRole("dialog", { name: "Add anything" });
    await menu.getByText("Esc to close").waitFor();
    assert.equal(await menu.locator(".add-menu-search svg").count(), 1, "a search icon");
    const columns = menu.locator(".add-menu-column");
    const heads = async (i) => columns.nth(i).locator("h3").allInnerTexts();
    assert.deepEqual([await heads(0), await heads(1), await heads(2)], [["Shapes", "Parts"], ["Colour", "Effects"], ["Helpers", "Versions"]]);
    assert.deepEqual(await menu.locator(".add-menu-more button span").allInnerTexts(), ["Pencil path", "Bitmap picture", "Cap part", "Segment part"]);
    assert.equal(await menu.locator("section button:not(:has(svg))").count(), 0, "an icon per item");
    // What is typed narrows all of it, More included.
    await menu.getByRole("textbox").fill("bitmap");
    assert.deepEqual(await menu.locator("section button span").allInnerTexts(), ["Bitmap picture"]);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the effect view is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await openSample(page);
    const side = page.locator(".edit-sidebar:visible");
    await page.locator(".edit-left:visible .shape-name").first().click();
    await side.getByRole("button", { name: "Add an effect" }).first().click();
    await side.locator(".effect-card", { hasText: "Offset" }).click();
    const apply = side.locator('fieldset[aria-label="Apply to"] button');
    assert.deepEqual(await apply.allInnerTexts(), ["Selection", "Glyph", "1 glyph"]);
    for (const name of ["Keep size and spacing", "Draw with a pen"]) await side.getByRole("switch", { name }).waitFor();
    assert.equal(await side.getByRole("switch", { name: "Keep size and spacing" }).isChecked(), true);
    for (const name of ["Join", "Cut out", "Overlap"]) await side.getByRole("button", { name, exact: true }).waitFor();
    // The canvas shows only the letter and its old shape.
    await eventually(async () => assert.equal(await page.locator("svg.canvas text", { hasText: "wide" }).count(), 0));
    // Applied with the switch on, a bolder offset leaves the size and width as they were.
    const measure = async () => {
      const l = await app.invoke("glyph_layer", { glyph: "H", masterId: "m01" });
      const xs = l.paths.flatMap((p) => p.nodes.map((n) => n.x));
      return { width: l.width, left: Math.round(Math.min(...xs)), right: Math.round(Math.max(...xs)), d: JSON.stringify(l.paths) };
    };
    const before = await measure();
    await side.getByRole("textbox", { name: "Horizontal offset" }).fill("20");
    await side.getByRole("button", { name: "Apply", exact: true }).click();
    await eventually(async () => assert.notEqual((await measure()).d, before.d));
    const after = await measure();
    assert.deepEqual([after.width, after.left, after.right], [before.width, before.left, before.right]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the colour view is laid out as drawn, and a layer can be named", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await openSample(page);
    await prepareDraw(app.invoke, app.exportDir);
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+y");
    await page.locator(".layers-panel:visible button[aria-expanded]", { hasText: "Colour" }).click();
    const rows = page.locator(".colour-layers:visible li:not(.colour-under)");
    assert.deepEqual(await rows.locator(".colour-layer").allInnerTexts(), ["Highlight", "Front", "Shadow"]);
    await rows.nth(1).locator(".colour-layer").dblclick();
    await page.locator(".colour-layers input").fill("Face");
    await page.keyboard.press("Enter");
    const side = page.locator(".edit-sidebar:visible");
    await eventually(async () => assert.equal(await side.locator("h2").innerText(), "Face"));
    assert.equal(await side.locator(".inspector-head > span").innerText(), "colour layer 2 of 3");
    await side.locator('fieldset[aria-label="Changes go to"]').waitFor();
    for (const name of ["Fill", "Font palette", "Stroke", "How it looks", "Use on more glyphs"]) await side.getByRole("heading", { name, exact: true }).waitFor();
    await side.getByText("Dark backgrounds can use their own palette.").waitFor();
    // Nothing on the canvas but the letter and its gradient.
    assert.equal(await page.locator("svg.canvas circle.node-smooth, svg.canvas rect.node-corner").count(), 0);
    assert.equal(await page.locator("svg.canvas text", { hasText: "wide" }).count(), 0);
    await page.getByText("H · Face layer · drag the two dots to turn the gradient").waitFor();
    await page.locator(".colour-bar").getByRole("button", { name: "More actions" }).click();
    for (const name of ["Paint…", "Move down", "Move up", "Remove"]) await page.getByRole("menuitem", { name, exact: true }).waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the view of a part inside a glyph is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await openSample(page);
    // Reach the part as the screenshot of the drawing does.
    await page.locator(".workspace-bar").getByRole("button", { name: "Glyphs", exact: true }).click();
    await page.locator('.glyph-grid [data-glyph="H"]').click();
    await prepareDraw(app.invoke, app.exportDir);
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+y");
    await page.waitForTimeout(800);
    await page.locator(".workspace-bar").getByRole("button", { name: "Draw", exact: true }).click();
    // Its first key is Esc, which clears a selection.
    await page.locator(".edit-left:visible").getByText("Path 3", { exact: true }).click();
    await SCREENS.find((s) => s.artboard === "DrawParts").open(page);
    const side = page.locator(".edit-sidebar:visible");
    await eventually(async () => assert.equal(await side.locator("h2").innerText(), "acutecomb"));
    for (const name of ["Part", "Position and size", "Build more from this", "Spacing"]) await side.getByRole("heading", { name, exact: true }).waitFor();
    assert.equal(await side.getByLabel("Sits on").locator("option:checked").innerText(), "top anchor");
    for (const name of ["Edit part", "Make separate", "Set by hand"]) await side.getByRole("button", { name, exact: true }).waitFor();
    for (const name of ["X", "Y", "Turn", "W", "H", "Slant"]) await side.getByRole("textbox", { name, exact: true }).waitFor();
    await side.getByText("Follows E", { exact: true }).waitFor();
    await page.getByText("Eacute · made from E and acutecomb").waitFor();
    await page.locator(".draw-selection-bar").getByRole("button", { name: "Swap ▾" }).waitFor();
    // Handles around the part, its anchor below it, and no name floating at the baseline.
    const handles = page.locator("svg.canvas .part-box .shape-handle");
    assert.equal(await handles.count(), 8);
    assert.equal(await page.locator("svg.canvas .part-box .anchor-label").textContent(), "top");
    assert.equal(await page.locator("svg.canvas .component-label").count(), 0);
    // A corner handle dragged outwards scales the part.
    const scale = async () => (await app.invoke("glyph_layer", { glyph: "Eacute", masterId: "m01" })).components[1].transform[0];
    const corner = await handles.nth(2).boundingBox();
    await page.mouse.move(corner.x + 4, corner.y + 4);
    await page.mouse.down();
    await page.mouse.move(corner.x + 44, corner.y - 36, { steps: 5 });
    await page.mouse.up();
    await eventually(async () => assert.ok((await scale()) > 1.05));
    await side.getByRole("button", { name: "Set by hand", exact: true }).click();
    await side.getByRole("textbox", { name: "Left" }).waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** Opens the sample with what the Draw drawings show, then the named drawing's view. */
async function drawView(app, artboard) {
  const { page } = app;
  await openSample(page);
  await page.locator(".workspace-bar").getByRole("button", { name: "Glyphs", exact: true }).click();
  await page.locator('.glyph-grid [data-glyph="H"]').click();
  await prepareDraw(app.invoke, app.exportDir);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+y");
  await page.waitForTimeout(800);
  await page.locator(".workspace-bar").getByRole("button", { name: "Draw", exact: true }).click();
  // The drawings' steps start with Esc, which here clears a selection.
  await page.locator(".edit-left:visible").getByText("Path 3", { exact: true }).click();
  await SCREENS.find((s) => s.artboard === artboard).open(page);
}

test("the stretch view is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await drawView(app, "DrawSmart");
    await page.getByRole("heading", { name: "Make “stem” stretch" }).waitFor();
    await page.getByText("Draw the part short and tall. Kernest fills in everything between.").waitFor();
    await page.getByText("Height 500", { exact: true }).waitFor();
    const side = page.locator(".edit-sidebar:visible");
    assert.equal(await side.locator("h2").innerText(), "stem");
    const left = page.locator(".edit-left:visible");
    await left.getByRole("heading", { name: "Stem", exact: true }).waitFor();
    await left.getByText("Part used in 0 letters").waitFor();
    await left.getByRole("button", { name: "Path 1" }).waitFor();
    await left.getByRole("button", { name: /^Height\s*200–800$/ }).waitFor();
    await left.getByRole("button", { name: "? Help and shortcuts" }).waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the Font tech view is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await drawView(app, "DrawTech");
    const side = page.locator(".edit-sidebar:visible");
    assert.equal(await side.locator("h2").innerText(), "Small sizes");
    await side.getByText("font tech for H").waitFor();
    // Hints are each master's own.
    assert.equal(await side.locator('fieldset[aria-label="Changes go to"]').count(), 0);
    for (const name of ["Hints", "At one size", "Drawing mode", "Pixel letters", "Pictures in the font"]) await side.getByRole("heading", { name, exact: true }).waitFor();
    for (const name of ["Done", "+ Stem", "+ Snap", "Compare", "+ Bitmap size", "+ Pixel tool", "+ PNG", "+ SVG"]) await side.getByRole("button", { name, exact: true }).waitFor();
    await side.getByRole("textbox", { name: "Size" }).waitFor();
    await side.getByRole("combobox", { name: "Shift" }).waitFor();
    await side.getByText("For Windows screens: TrueType. For OTF: PostScript stems and ghosts.").waitFor();
    await page.getByText("H · small sizes").waitFor();
    // Sizes of the letter beside it, without the sidebearing lines and metric lines.
    await page.locator(".tech-sample").nth(3).waitFor();
    assert.equal(await page.locator("svg.canvas .metric-line").count(), 0);
    // What the drawing leaves out is under More, and its hints are listed and named on the letter.
    // The drawing's steps autohinted the H and closed "More" again.
    assert.equal(await side.getByRole("button", { name: "Autohint glyph" }).isVisible(), false);
    await side.getByRole("button", { name: /^Left stem\s*\d+$/ }).waitFor();
    await side.getByRole("button", { name: /^Right stem\s*\d+$/ }).waitFor();
    await page.locator("svg.canvas .tt-label", { hasText: /^Stem \d+$/ }).first().waitFor();
    const { masterId } = await app.invoke("font_view", { masterId: null });
    const layer = await app.invoke("glyph_layer", { glyph: "H", masterId });
    const foot = layer.paths[0].nodes.findIndex((n) => n.y === 0);
    await app.invoke("set_tt_hints", { glyph: "H", masterId, hints: [...layer.ttHints, { kind: "anchor", horizontal: true, origin: [0, foot] }] });
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+y");
    await page.locator("svg.canvas .tt-label", { hasText: "Snaps to Baseline" }).waitFor();
    await side.getByRole("button", { name: "Compare", exact: true }).click();
    assert.equal(await side.getByRole("button", { name: "Compare", exact: true }).getAttribute("aria-pressed"), "true");
    // The span names a stem; no second line runs from corner to corner.
    assert.equal(await page.locator("svg.canvas:visible .tt-stem .tt-line").count(), 0);
    // The sample letters follow a change of theme.
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await page.waitForFunction(() => {
      const c = [...document.querySelectorAll(".tech-sample canvas")].pop();
      const data = c?.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; data && i < data.length; i += 4) if (data[i + 3] === 255) return data[i] > 128;
      return false;
    }, null, { timeout: 5000 });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the picture's panel fits a narrow window", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await drawView(app, "DrawTrace");
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForTimeout(500);
    const side = page.locator(".edit-sidebar:visible");
    const wide = await side.evaluate((el) => el.scrollWidth - el.clientWidth);
    const culprits = await side.evaluate((el) => [...el.querySelectorAll("*")].filter((c) => c.getBoundingClientRect().right > el.getBoundingClientRect().left + el.clientWidth + 1).map((c) => `${c.tagName}.${c.className}`).slice(0, 6));
    assert.equal(wide, 0, `the panel scrolls sideways: ${culprits}`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the tracing view is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await drawView(app, "DrawTrace");
    const side = page.locator(".edit-sidebar:visible");
    assert.equal(await side.locator("h2").innerText(), "Scan of A");
    // A picture belongs to one master, so there is no "Changes go to" to pick.
    assert.equal(await side.locator('fieldset[aria-label="Changes go to"]').count(), 0);
    for (const name of ["X", "Y", "Turn", "W", "H"]) await side.getByRole("textbox", { name, exact: true }).waitFor();
    for (const name of ["Trace to outline", "Text", "Arrow", "Circle"]) await side.getByRole("button", { name, exact: true }).waitFor();
    assert.equal(await side.getByRole("button", { name: "Crop to glyph" }).isVisible(), false);
    await page.getByText("A · sketch selected").waitFor();
    assert.equal(await page.getByText("Empty glyph").count(), 0, "the empty hint covers the picture");
    assert.equal(await page.locator("svg.canvas .image-name").count(), 0);
    const left = page.locator(".edit-left:visible");
    await left.getByRole("button", { name: "Scan of A picture" }).waitFor();
    for (const name of ["Send shape", "Swap", "Edit", "Clear"]) await left.getByRole("button", { name, exact: true }).waitFor();
    await side.getByRole("button", { name: "More", exact: true }).click();
    await side.getByRole("button", { name: "Crop to glyph" }).waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the Draw views fit a narrow window", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await drawView(app, "DrawSmart");
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForTimeout(500);
    const box = async (l) => await l.boundingBox();
    const rail = await box(page.locator(".left-rail:visible"));
    const side = page.locator(".edit-sidebar:visible");
    const panel = await box(side);
    const title = await box(page.locator(".stretch-head h2"));
    assert.ok(title.y >= rail.y + rail.height, "the left buttons cover the stretch view's title");
    for (const card of await page.locator(".stretch-card").all()) {
      const b = await box(card);
      assert.ok(b.x + b.width <= panel.x, "the panel covers a stretch card");
    }
    // "Changes go to" wraps under its words instead of running off the panel.
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await side.locator(".changes-go-to").waitFor();
    assert.equal(await side.evaluate((el) => el.scrollWidth - el.clientWidth), 0, "the panel scrolls sideways");
    // A part's caption is under the buttons, not behind them.
    await page.locator(".left-rail:visible").getByRole("button", { name: "Glyphs" }).click();
    await page.getByPlaceholder("Find a glyph").fill("Eacute");
    await page.locator('.text-glyphs:visible button[title="Open Eacute"]').click();
    await page.locator("svg.canvas:visible path[data-comp=\"1\"]").click({ force: true });
    const caption = await box(page.locator(".effect-mode:visible"));
    assert.ok(caption.y >= rail.y + rail.height, "the left buttons cover the canvas caption");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});


/** The Font screen with its sample made, on the Details page. */
async function fontScreen(app) {
  await openSample(app.page, app);
  await SCREENS.find((s) => s.artboard === "FontDetails").open(app.page, app);
}

const fontNav = (page, name) => page.locator(".fi-nav button", { hasText: name }).first().click();

test("every Font page has the drawn frame", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    const names = ["Details", "Heights and lines", "Styles", "Features", "Colour palettes", "Notes", "Font tech", "Glyph order", "Masters and axes"];
    assert.deepEqual(await page.locator(".fi-nav button").allInnerTexts(), names);
    await page.locator(".fi-nav").getByText("Every setting can be found by typing its name.").waitFor();
    for (const name of names) {
      await fontNav(page, name);
      await eventually(async () => assert.equal(await page.locator(".fontinfo h2:visible").filter({ hasText: new RegExp(`^${name}$`) }).count(), 1, name));
    }
    // The panel stands at the window's edge, beside the cards.
    const panel = page.locator(".fp-aside:visible");
    for (const name of ["Details", "Styles", "Features", "Colour palettes"]) {
      await fontNav(page, name);
      await eventually(async () => {
        const box = await panel.boundingBox();
        assert.ok(Math.abs(box.x + box.width - 1440) <= 1 && box.width >= 295 && box.width <= 298, `${name}: ${JSON.stringify(box)}`);
      });
    }
    // A search shows what is only in a panel, too.
    await page.getByRole("textbox", { name: "Find a setting" }).fill("Bold Italic");
    await page.locator(".fontinfo-scroll select[aria-label='Style link']").waitFor();
    await page.getByRole("textbox", { name: "Find a setting" }).fill("");
    // In a narrow window the panel goes under the cards, and nothing scrolls sideways.
    await page.setViewportSize({ width: 1000, height: 700 });
    for (const name of ["Details", "Styles", "Features", "Colour palettes"]) {
      await fontNav(page, name);
      await eventually(async () => {
        assert.equal(await page.locator(".fontinfo-scroll .fp-aside:visible").count(), 1, name);
        assert.equal(await page.locator(".fontinfo-scroll").evaluate((el) => el.scrollWidth - el.clientWidth), 0, `${name} scrolls sideways`);
      });
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Details is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    const main = page.locator(".fontinfo-scroll");
    const info = () => app.invoke("font_info");
    assert.deepEqual(await main.locator(".fi-section h3:visible").allInnerTexts(), ["Name", "People", "Licence", "Description", "Notes to yourself"]);
    for (const label of ["Family name", "Version", "Released", "Designer", "Designer website", "Company", "Company website"]) await main.getByLabel(label, { exact: true }).waitFor();
    await main.getByText("Name in other languages", { exact: true }).waitFor();
    const top = async (label) => (await main.getByLabel(label, { exact: true }).boundingBox()).y;
    assert.equal(await top("Designer"), await top("Designer website"), "People is two columns");
    assert.equal(await main.locator("[aria-label='Units per em']:visible").count(), 0);

    await main.getByRole("combobox", { name: "May be embedded in documents" }).selectOption({ label: "Preview and print only" });
    await eventually(async () => assert.deepEqual((await info()).customParameters.find((p) => p.name === "fsType")?.value, "(2)"));

    const licence = (name) => main.getByRole("group", { name: "Licence" }).getByRole("button", { name });
    await licence("Open (OFL)").click();
    await eventually(async () => assert.equal((await info()).names.licenseUrl, "https://openfontlicense.org"));
    assert.match((await info()).names.license, /^This Font Software is licensed under the SIL Open Font License, Version 1\.1\./);
    // The standard text goes without asking; the person's own does not.
    await licence("Commercial").click();
    await eventually(async () => assert.equal((await info()).names.license, ""));
    await main.getByLabel("Licence text", { exact: true }).fill("Mine alone");
    await main.getByLabel("Licence text", { exact: true }).press("Enter");
    await eventually(async () => assert.equal((await info()).names.license, "Mine alone"));
    await licence("Open (OFL)").click();
    await page.getByRole("button", { name: "Cancel" }).click();
    assert.equal((await info()).names.license, "Mine alone");

    const panel = page.locator(".fd-aside");
    assert.deepEqual((await panel.locator(".fd-ready li").allInnerTexts()).map((s) => s.replace(/\s+/g, " ")).slice(0, 3), ["✓ Family name", "✓ Version", "! No designer"]);
    assert.equal(await panel.getByLabel("Vendor ID").isVisible(), false);
    await panel.getByText("Expert names").click();
    await panel.getByLabel("Vendor ID").waitFor();
    await panel.getByRole("textbox", { name: "Trademark", exact: true }).waitFor();

    await main.getByRole("textbox", { name: "Notes", exact: true }).fill("Check the spacing.");
    await main.getByLabel("Family name", { exact: true }).click();
    await eventually(async () => assert.equal((await info()).notes, "Check the spacing."));
    await fontNav(page, "Notes");
    assert.equal(await main.getByRole("textbox", { name: "Notes", exact: true }).inputValue(), "Check the spacing.");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Heights and lines is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    await fontNav(page, "Heights and lines");
    const main = page.locator(".fm-page");
    const panel = page.locator(".fm-side");
    const master = () => app.invoke("font_info").then((i) => i.masters[0]);
    assert.deepEqual(await panel.locator("h3:visible").allInnerTexts(), ["Lines", "Slant", "Stems", "Font size"]);
    assert.deepEqual(await main.locator(".fi-section h3:visible").allInnerTexts(), ["Line spacing", "Round letters overshoot"]);
    for (const name of ["Ascender", "Cap height", "x-height", "Baseline", "Descender", "Angle", "Upright", "Flat", "Units per em"]) await panel.getByRole("textbox", { name, exact: true }).waitFor();
    for (const name of ["+ Line of my own", "Measure from H and n", "Scale…"]) await panel.getByRole("button", { name, exact: true }).waitFor();
    await main.getByRole("combobox", { name: "Master" }).waitFor();
    await main.getByText("1.2 × size").waitFor();
    assert.equal(await main.locator(".fm-letter").count(), 3, "H, h and n are drawn");
    assert.equal(await panel.getByRole("checkbox", { name: "Use Typo Metrics" }).isVisible(), false);

    // A stem typed wrong is refused; measuring puts the letters' own back.
    const upright = panel.getByRole("textbox", { name: "Upright", exact: true });
    await upright.fill("120");
    await upright.press("Enter");
    await eventually(async () => assert.equal((await master()).stems.find((s) => !s.horizontal).value, 120));
    await upright.fill("wide");
    await upright.press("Enter");
    await eventually(async () => assert.equal(await upright.inputValue(), "120"));
    await panel.getByRole("button", { name: "Measure from H and n" }).click();
    await eventually(async () => assert.deepEqual((await master()).stems.map((s) => s.value), [90, 80]));

    const overshoot = main.getByRole("slider", { name: "Amount" });
    await overshoot.focus();
    await overshoot.press("ArrowRight");
    await overshoot.press("ArrowRight");
    await eventually(async () => assert.deepEqual((await master()).alignmentZones.map((z) => z.size), [-12, 12, 12, 12, -10]));

    await panel.getByText("Expert", { exact: true }).click();
    await panel.getByRole("checkbox", { name: "Use Typo Metrics" }).waitFor();
    await panel.getByRole("checkbox", { name: "A metric typed here changes every master" }).waitFor();
    await panel.getByRole("button", { name: "Scale…" }).click();
    await panel.getByRole("textbox", { name: "Scale the font to" }).waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Styles is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    await fontNav(page, "Styles");
    const main = page.locator(".fs-page");
    const panel = page.locator(".fs-side");
    const list = () => app.invoke("font_info").then((i) => i.instances);
    assert.deepEqual(await main.locator(".fs-columns > span:not(:empty)").allInnerTexts(), ["Looks like", "Name", "Weight", "Width", "Where from"]);
    for (const name of ["Suggest a full set", "Style"]) await main.getByRole("button", { name, exact: true }).waitFor();
    const regular = main.getByRole("button", { name: /^Regular/ });
    await regular.click();
    assert.match(await regular.innerText(), /400\s+Normal\s+Made for you/);
    assert.deepEqual(await panel.locator("h4:visible").allInnerTexts(), ["Preview", "Position", "In menus", "When exporting"]);
    await panel.getByRole("textbox", { name: "Instance name" }).waitFor();
    await panel.getByRole("switch", { name: "Export this style" }).waitFor();
    await panel.getByRole("switch", { name: "Automatic hints" }).waitFor();
    await panel.getByRole("button", { name: "Turn into a master" }).waitFor();
    assert.equal(await panel.getByRole("combobox", { name: "Style link" }).isVisible(), false);

    // Regular's buttons: Bold is linked already, and unlinking changes Bold.
    const bold = panel.getByRole("combobox", { name: "Bold button gives" });
    assert.equal(await bold.locator("option:checked").innerText(), "Bold");
    await bold.selectOption({ label: "None" });
    await eventually(async () => assert.equal((await list()).find((i) => i.name === "Bold").styleLink, undefined));
    await bold.selectOption({ label: "Black" });
    await eventually(async () => assert.deepEqual((await list()).find((i) => i.name === "Black").styleLink, { bold: true, italic: false, base: "Regular" }));
    await panel.getByRole("combobox", { name: "Italic button gives" }).waitFor();

    // The rest is under ⋯.
    await main.getByRole("button", { name: "More actions" }).click();
    for (const name of ["Move up", "Move down", "Remove instance", "Add for each master", "Generate as New Font"]) await page.getByRole("menuitem", { name, exact: true }).waitFor();
    await page.getByRole("menuitem", { name: "Move down" }).click();
    await eventually(async () => assert.equal((await list())[2].name, "Regular"));

    const variable = page.locator(".fs-variable");
    await variable.getByText("Weight 300 to 700. Good for websites.").waitFor();
    const make = variable.getByRole("switch", { name: "Make it" });
    assert.equal(await make.isChecked(), true);
    await make.click();
    await variable.getByRole("button", { name: "Settings" }).waitFor();
    assert.equal(await variable.getByRole("textbox", { name: "Variable font name" }).count(), 0);
    await variable.getByRole("button", { name: "+ Another variable font" }).click();
    await eventually(async () => assert.equal(await variable.getByRole("textbox", { name: "Variable font name" }).count(), 2));
    // Export makes the same choice.
    await page.getByRole("button", { name: "Export", exact: true }).first().click();
    await eventually(async () => assert.equal(await page.getByRole("button", { name: /As one variable font/ }).getAttribute("aria-pressed"), "false"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Features is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    await fontNav(page, "Features");
    const main = page.locator(".ff-page");
    const panel = page.locator(".fs-side:visible");
    const card = (tag) => main.locator(".ff-card", { has: page.locator(`.ff-tag:text-is("${tag}")`) });
    await card("kern").waitFor();
    assert.deepEqual((await main.locator(".ff-tag").allInnerTexts()).slice(0, 6), ["kern", "mark", "liga", "smcp", "ss01", "frac"]);
    const kern = card("kern").getByRole("switch", { name: "Made from your pairs" });
    assert.equal(await kern.isChecked(), true);
    assert.equal(await card("kern").locator(".ff-example").innerText(), "T o → To");
    const smcp = card("smcp").getByRole("switch", { name: "Needs .sc letters" });
    assert.equal(await smcp.isDisabled(), true);

    // Kerning is listed first and stays put.
    assert.equal((await panel.locator(".ff-order .fea-tag").allInnerTexts())[0], "kern");
    assert.equal(await panel.getByRole("button", { name: "Move kern" }).isDisabled(), true);

    // Switched off stays off, through Update too.
    await kern.click();
    await eventually(async () => assert.deepEqual((await app.invoke("features")).off, ["kern"]));
    await panel.getByRole("button", { name: /^Update all/ }).click();
    await eventually(async () => assert.equal(await kern.isChecked(), false));

    await card("ss01").getByRole("button", { name: "Alternates set 1" }).click();
    const code = main.locator(".ff-code");
    assert.match(await code.locator("pre").innerText(), /^sub E(\.ss01)? by E\.ss01;/);
    await code.getByText("No problems").waitFor();
    for (const name of ["Edit by hand", "Classes and prefixes"]) await code.getByRole("button", { name, exact: true }).waitFor();
    await code.getByRole("button", { name: /^Snippets/ }).waitFor();

    assert.deepEqual(await panel.locator("h4:visible").allInnerTexts(), ["Try it", "Switched on", "Order"]);
    assert.equal(await panel.getByRole("textbox", { name: "Type here" }).inputValue(), "HILT");
    await panel.getByRole("combobox", { name: "Language" }).waitFor();
    await panel.getByRole("button", { name: "Import .fea…" }).waitFor();

    await app.invoke("set_features", { text: 'feature ss01 {\n  featureNames {\n    name "Straight";\n  };\n  sub E by E.ss01;\n} ss01;\n' });
    await fontNav(page, "Styles");
    await fontNav(page, "Features");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+Shift+z");
    await card("ss01").getByText("On, named “Straight”").waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Colour palettes is laid out as drawn", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    await fontNav(page, "Colour palettes");
    const main = page.locator(".fc-page");
    const panel = page.locator(".fs-side:visible");
    const font = () => app.invoke("font_info");
    await main.locator(".fc-palette").first().waitFor();
    assert.deepEqual(await main.locator("h3:visible").allInnerTexts(), ["Normal", "Dark", "Letters with colour", "Contrast", "Where colour works"]);
    for (const name of ["Colour", "Palette", "Add colour to more letters"]) await main.getByRole("button", { name, exact: true }).waitFor();
    // A colour code reads left to right in every language.
    assert.equal(await main.locator(".fc-swatch code").first().getAttribute("dir"), "ltr");
    assert.deepEqual(await main.locator(".fc-tile title").allTextContents(), ["I", "L", "T"]);
    const check = main.locator(".fc-checks li", { hasText: "Yellow on white" }).first();
    assert.match(await check.innerText(), /Hard to read/);
    await main.locator(".fc-checks li", { hasText: "Good" }).first().waitFor();
    for (const text of ["Browsers", "Office on Windows", "Everywhere else"]) await main.getByText(text, { exact: true }).waitFor();

    await main.getByRole("button", { name: "More for Dark" }).click();
    for (const name of ["On white", "On dark", "Remove palette"]) await page.getByRole("menuitem", { name, exact: true }).waitFor();
    await page.keyboard.press("Escape");

    assert.equal(await panel.locator("h3").innerText(), "Yellow");
    await panel.getByText("colour 1", { exact: true }).waitFor();
    assert.deepEqual(await panel.locator("h4:visible").allInnerTexts(), ["Colour", "Used by", "Per master"]);
    await panel.getByText("Changing it updates these letters.").waitFor();
    await panel.getByRole("slider", { name: "Fade" }).waitFor();

    // A hex that isn't one is refused and the colour kept.
    const hex = panel.locator(".metric-input[aria-label='Colour 1']");
    await hex.fill("gold");
    await hex.press("Enter");
    await eventually(async () => assert.equal(await hex.inputValue(), "#f5b301"));

    const each = panel.getByRole("switch", { name: "Different colour in each master" });
    await each.click();
    await eventually(async () => assert.equal(Object.keys((await font()).masterPalettes).length, 2));
    await each.click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await eventually(async () => assert.equal(Object.keys((await font()).masterPalettes).length, 0));

    await panel.getByText("Expert", { exact: true }).click();
    await panel.getByRole("switch", { name: "SVG colour as well" }).click();
    await eventually(async () => assert.deepEqual((await font()).customParameters.filter((p) => p.name === "Color Layers to SVG").map((p) => p.value), ["1"]));
    await panel.getByRole("button", { name: "Remove colour 1" }).waitFor();

    await main.getByRole("button", { name: "Add colour to more letters" }).click();
    await page.locator(".fc-page").waitFor({ state: "hidden" });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Export's Sharpen small sizes shows the font's own choice and changes it", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    const sharpness = async () => (await app.invoke("font_info")).hinting?.sharpness;
    await app.invoke("set_hinting", { hinting: { rangeMin: 8, rangeMax: 50, increaseXHeight: 14, hintComposites: false, sharpness: "byHand" } });
    await page.getByRole("button", { name: "Export", exact: true }).first().click();
    const tick = page.getByRole("switch", { name: "Sharpen small sizes" });
    await tick.waitFor();
    await page.getByTitle("By hand: only the hints set on letters").waitFor();
    assert.equal(await tick.getAttribute("aria-checked"), "true");
    await tick.click();
    await eventually(async () => assert.equal(await sharpness(), "off"));
    await eventually(async () => assert.equal(await tick.getAttribute("aria-checked"), "false"));
    // Back on is what it was before, not Automatic.
    await tick.click();
    await eventually(async () => assert.equal(await sharpness(), "byHand"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Font tech is eight cards", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    await fontNav(page, "Font tech");
    const main = page.locator(".tab-panel:not([hidden]) .fontinfo-scroll");
    const card = (name) => main.locator("section.ft-card", { has: page.getByRole("heading", { name, exact: true }) });
    const font = () => app.invoke("font_info");
    await card("Small-size sharpness").waitFor();
    assert.deepEqual(await main.locator("h3:visible").allInnerTexts(),
      ["Small-size sharpness", "Smoothing by size", "Alignment zones and stems", "Drawing grid", "Large character sets (CID)", "Parts and names", "Old apps", "File format", "Custom parameters"]);
    const badge = main.locator(".ft-badge");
    assert.equal(await badge.innerText(), "All automatic");

    const sharp = card("Small-size sharpness");
    for (const name of ["Automatic", "By hand", "Off"]) await sharp.getByRole("button", { name, exact: true }).waitFor();
    assert.equal(await sharp.getByRole("button", { name: "Automatic", exact: true }).getAttribute("aria-pressed"), "true");
    for (const [name, value] of [["From", "8"], ["To", "50"], ["Limit", "200"]]) assert.equal(await sharp.getByRole("textbox", { name, exact: true }).inputValue(), value);
    for (const name of ["From", "To", "Limit"]) {
      const box = sharp.getByRole("textbox", { name, exact: true });
      assert.ok(await box.evaluate((e) => e.scrollWidth <= e.clientWidth), `${name} is cut off`);
    }
    await sharp.getByRole("button", { name: "By hand", exact: true }).click();
    await eventually(async () => assert.equal((await font()).hinting.sharpness, "byHand"));
    await eventually(async () => assert.equal(await badge.innerText(), "Some set by hand"));
    const from = sharp.getByRole("textbox", { name: "From", exact: true });
    await from.fill("x");
    await from.press("Enter");
    await eventually(async () => assert.equal(await from.inputValue(), "8"));

    await card("Smoothing by size").getByRole("button", { name: "Range" }).click();
    await eventually(async () => assert.equal((await font()).gasp.length, 2));
    await card("Smoothing by size").getByText("up to 8 px", { exact: true }).waitFor();

    const zones = card("Alignment zones and stems");
    for (const text of ["Zones", "Stems"]) await zones.getByText(text, { exact: true }).first().waitFor();
    await zones.getByRole("button", { name: "Edit", exact: true }).waitFor();
    for (const name of ["Spacing", "Split", "Arrow", "Shift", "Ctrl"]) await card("Drawing grid").getByRole("textbox", { name, exact: true }).waitFor();
    await card("Large character sets (CID)").getByRole("switch", { name: "Export as a CID-keyed font" }).waitFor();
    for (const name of ["Accents follow their base letter", "Use friendly glyph names"]) {
      assert.equal(await card("Parts and names").getByRole("switch", { name }).getAttribute("aria-checked"), "true");
    }

    const old = card("Old apps");
    await old.getByRole("switch", { name: "Add a kern table" }).click();
    await eventually(async () => assert.equal((await font()).exportKernTable, true));
    await old.getByRole("switch", { name: "Write AFM files" }).click();
    await eventually(async () => assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("kernest.exportFormats")).afm), true));

    await card("File format").getByRole("button", { name: "2", exact: true }).click();
    await eventually(async () => assert.equal((await font()).glyphsVersion, 2));

    const params = card("Custom parameters");
    for (const name of ["Copy", "Paste"]) await params.getByRole("button", { name, exact: true }).waitFor();
    await params.getByRole("button", { name: "Parameter" }).click();
    await eventually(async () => assert.equal((await font()).customParameters.length, 1));

    await sharp.getByRole("button", { name: "Open small sizes" }).click();
    await page.locator(".tt-panel:visible, .tech-section:visible, .part-mode:visible").first().waitFor();
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("a release date can be typed in Details", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    const box = page.locator(".fontinfo-scroll").getByLabel("Released", { exact: true });
    const date = async () => (await app.invoke("font_info")).date;
    const type = async (keys) => { for (const key of keys) { await page.keyboard.press(key); await page.waitForTimeout(150); } };
    // Day and month are alike, so their order on this computer doesn't matter; the year is last.
    await box.click({ position: { x: 14, y: 12 } });
    await type("05052027");
    await eventually(async () => assert.equal(await date(), "2027-05-05T00:00:00Z"));
    await box.click({ position: { x: 14, y: 12 } });
    await type(["ArrowRight", "ArrowRight", ..."2031"]);
    await eventually(async () => assert.equal(await date(), "2031-05-05T00:00:00Z"));
    assert.equal(await box.inputValue(), "2031-05-05");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the Kerning switch answers when kern is written by hand", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    await app.invoke("set_features", { text: "feature kern {\n  pos T o -40;\n} kern;\n" });
    await fontNav(page, "Features");
    // The page reads the code again after any of its own actions.
    await page.locator(".fs-side:visible").getByRole("button", { name: /^Update all/ }).click();
    const card = page.locator(".ff-page .ff-card", { has: page.locator(".ff-tag", { hasText: /^kern$/ }) });
    const kern = card.getByRole("switch");
    await card.getByRole("switch", { name: "Written by hand, plus your pairs" }).waitFor();
    assert.equal(await kern.isChecked(), true);
    await kern.click();
    await card.getByRole("switch", { name: "Written by hand only" }).waitFor();
    assert.equal(await kern.isChecked(), false);
    await kern.click();
    await eventually(async () => assert.equal(await kern.isChecked(), true));
    assert.deepEqual((await app.invoke("features")).off, []);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Find a setting reaches the grid's split and per-master colours", async () => {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await fontScreen(app);
    const find = page.getByRole("textbox", { name: "Find a setting" });
    const main = page.locator(".tab-panel:not([hidden]) .fontinfo-scroll");
    const seen = (name) => main.getByRole("heading", { name, exact: true }).isVisible();
    await find.fill("Subdivision");
    await eventually(async () => assert.equal(await seen("Drawing grid"), true));
    assert.equal(await seen("Heights and lines"), false);
    await find.fill("Per-master colours");
    await eventually(async () => assert.equal(await seen("Colour palettes"), true));
    assert.equal(await seen("Heights and lines"), false);
    await find.fill("Line spacing");
    await eventually(async () => assert.equal(await main.locator("#fm-spacing").isVisible(), true));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** The sample open on Glyphs › Guide, with the master its letters are read from. */
async function openGuide(app) {
  const { page } = app;
  await openSample(page);
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name: "Glyphs", exact: true }).click();
  await page.getByRole("button", { name: "Guide", exact: true }).click();
  await page.locator(".guide-main").waitFor();
  return (await app.invoke("font_view", { masterId: null })).masterId;
}

const leftmost = async (app, masterId) => {
  const { paths } = await app.invoke("glyph_layer", { glyph: "n", masterId });
  return Math.min(...paths.flatMap((p) => p.nodes.map((n) => n.x)));
};

/** Selects every point of the letter on screen and nudges it ten to the right. */
async function nudge(page) {
  await page.waitForTimeout(700);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Shift+ArrowRight");
}

test("the guide's letter can be edited, and undone, where it is", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const masterId = await openGuide(app);
  await page.locator(".guide-main").getByRole("toolbar", { name: "Tools" }).waitFor({ timeout: 10_000 });
  assert.equal(await page.locator(".guide-main .edit-sidebar").count(), 0, "the guide's editor has no panel of its own");
  const from = await leftmost(app, masterId);
  await nudge(page);
  await eventually(async () => assert.equal(await leftmost(app, masterId), from + 10));
  await page.keyboard.press("Control+z");
  await eventually(async () => assert.equal(await leftmost(app, masterId), from));
  await page.locator(".guide-main").waitFor();
  assert.deepEqual(app.errors, []);
});

test("a letter open in Draw and in the guide stays the same letter", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const masterId = await openGuide(app);
  const workspace = (name) => page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name, exact: true }).click();
  const from = await leftmost(app, masterId);
  // A tab for n, drawn once before the guide changes it.
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  await page.locator('[data-glyph="n"]').dblclick();
  await page.locator("svg.canvas:visible").waitFor();
  await page.waitForTimeout(700);
  await workspace("Glyphs");
  await page.getByRole("button", { name: "Guide", exact: true }).click();
  await nudge(page);
  await eventually(async () => assert.equal(await leftmost(app, masterId), from + 10));
  // The tab nudges what the guide left, not what it first drew.
  await page.locator('.doc-tabs [role="tab"]').last().click();
  await nudge(page);
  await eventually(async () => assert.equal(await leftmost(app, masterId), from + 20));
  await workspace("Glyphs");
  await page.getByRole("button", { name: "Guide", exact: true }).click();
  await nudge(page);
  await eventually(async () => assert.equal(await leftmost(app, masterId), from + 30));
  assert.deepEqual(app.errors, []);
});

test("the guide's steps read as drawn", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openGuide(app);
  assert.equal(await page.locator(".grid-header").count(), 0, "no header row");
  await page.locator(".guide-main").getByRole("group", { name: "Glyphs layout" }).waitFor({ timeout: 10_000 });
  const steps = page.locator(".guide-list .guide-group");
  const boxes = (i) => steps.nth(i).locator(".guide-box").evaluateAll((all) => all.map((b) => b.dataset.letter + (b.querySelector("svg") ? "" : "?")));
  assert.deepEqual(await boxes(0), ["n", "o", "H", "O"]);
  assert.match(await steps.nth(1).innerText(), /2\. Made from n\s+1 of 5/);
  assert.deepEqual(await boxes(1), ["n", "h?", "m?", "u?", "r?"]);
  assert.deepEqual((await boxes(3)).map((l) => l.replace("?", "")), ["H", "I", "L", "T", "E", "F"]);
  const foot = page.locator(".guide-foot");
  await foot.getByRole("button", { name: "All glyphs" }).waitFor();
  await foot.getByRole("button", { name: "? Help and shortcuts" }).waitFor();
  assert.deepEqual(app.errors, []);
});

test("Make all leaves a letter you already drew", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const masterId = await openGuide(app);
  await page.locator(".guide-list .guide-group").nth(3).click();
  // The sample's I is drawn by hand; only F is left to make.
  await page.getByRole("button", { name: "Make I again" }).waitFor();
  const mine = (await app.invoke("glyph_layer", { glyph: "I", masterId })).paths;
  await page.getByRole("button", { name: /^Make all/ }).click();
  await page.getByRole("button", { name: "Make F again" }).waitFor();
  assert.deepEqual((await app.invoke("glyph_layer", { glyph: "I", masterId })).paths, mine);
});

const guideSide = (page) => page.locator(".guide-side");
const number = (page, name) => guideSide(page).getByRole("textbox", { name, exact: true });
const slider = (page, name) => guideSide(page).getByRole("slider", { name, exact: true });
const layerOfGlyph = (app, glyph, masterId) => app.invoke("glyph_layer", { glyph, masterId });
const top = async (app, masterId) => Math.max(...(await layerOfGlyph(app, "n", masterId)).paths.flatMap((p) => p.nodes.map((n) => n.y)));
/** Ctrl+Z from wherever the click left the keyboard: a number box keeps it for its own text. */
const undo = async (page) => {
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Control+z");
};

test("the guide's sliders change n, one undo step each", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const masterId = await openGuide(app);
  for (const name of ["Stem thickness", "Letter width", "Arch height"]) await slider(page, name).waitFor({ timeout: 10_000 });
  const before = (await layerOfGlyph(app, "n", masterId)).paths;
  await number(page, "Stem thickness").fill("95");
  await number(page, "Stem thickness").press("Enter");
  await eventually(async () => assert.notDeepEqual((await layerOfGlyph(app, "n", masterId)).paths, before));
  await undo(page);
  await eventually(async () => assert.deepEqual((await layerOfGlyph(app, "n", masterId)).paths, before));
  const from = await top(app, masterId);
  await eventually(async () => assert.equal(await number(page, "Arch height").inputValue(), String(from)));
  await slider(page, "Arch height").press("ArrowRight");
  await eventually(async () => assert.equal(await top(app, masterId), from + 1));
  await undo(page);
  await eventually(async () => assert.equal(await top(app, masterId), from));
  assert.deepEqual(app.errors, []);
});

test("Match o gives n the side spaces of o", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const masterId = await openGuide(app);
  const o = await layerOfGlyph(app, "o", masterId);
  const n = await layerOfGlyph(app, "n", masterId);
  assert.notEqual(n.lsb, o.lsb, "the sample's n and o differ");
  await guideSide(page).getByRole("button", { name: "Match o" }).click();
  await eventually(async () => {
    const now = await layerOfGlyph(app, "n", masterId);
    assert.deepEqual([now.lsb, now.rsb], [o.lsb, o.rsb]);
    assert.equal(now.paths[0].nodes.length, n.paths[0].nodes.length);
  });
  await undo(page);
  await eventually(async () => assert.equal((await layerOfGlyph(app, "n", masterId)).lsb, n.lsb));
  await page.locator(".guide-list .guide-group").nth(2).click();
  assert.equal(await guideSide(page).getByRole("button", { name: "Match o" }).count(), 0);
  assert.equal(await guideSide(page).getByRole("slider").count(), 0);
});

test("a guide width it can't use goes back", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const masterId = await openGuide(app);
  const width = number(page, "Letter width");
  await eventually(async () => assert.equal(await width.inputValue(), "600"));
  await width.fill("100");
  await width.press("Enter");
  await page.getByRole("alert").filter({ hasText: "no room between the stems" }).waitFor();
  await eventually(async () => assert.equal(await width.inputValue(), "600"));
  assert.equal((await layerOfGlyph(app, "n", masterId)).width, 600);
  assert.equal(await page.getByRole("button", { name: "Undo", exact: true }).isDisabled(), true);
});

test("a guide with no usable n says so", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openGuide(app);
  await page.waitForTimeout(700);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await page.getByRole("alert").filter({ hasText: "Draw n first" }).waitFor();
  for (const name of ["Stem thickness", "Letter width", "Arch height"]) assert.equal(await slider(page, name).isDisabled(), true, name);
  assert.deepEqual(app.errors, []);
});

test("Show all controls opens the letter in Draw", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openGuide(app);
  await guideSide(page).getByRole("button", { name: "Show all controls" }).click();
  await page.locator(".edit-sidebar:visible").waitFor();
  assert.match(await page.locator(".doc-tabs .is-selected").innerText(), /^n/);
});

const guideLetter = (app, glyph, masterId) => async () => (await layerOfGlyph(app, glyph, masterId)).paths.length;

test("Ctrl+Z on the guide undoes what the guide made", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const masterId = await openGuide(app);
  const strokes = (glyph) => guideLetter(app, glyph, masterId)().catch(() => 0);
  const before = await strokes("h");
  await page.getByRole("button", { name: "Make h" }).click();
  await page.getByRole("button", { name: "Make h again" }).waitFor();
  await undo(page);
  await eventually(async () => assert.equal(await strokes("h"), before));
  await page.getByRole("button", { name: /^Make all/ }).click();
  await page.getByRole("button", { name: "Make r again" }).waitFor();
  await undo(page);
  await page.getByRole("button", { name: "Make r", exact: true }).waitFor();
  await page.getByRole("button", { name: "Make h", exact: true }).waitFor();
});

test("a filter chosen on the guide shows its settings", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openGuide(app);
  await page.waitForTimeout(700);
  await page.locator(".menubar").getByText("Filter", { exact: true }).click();
  await page.getByRole("menuitem", { name: /^Offset Curve/ }).click();
  await page.locator(".scrim").getByRole("button", { name: "Cancel" }).click({ timeout: 5_000 });
});

test("Space and Enter press the guide's buttons", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openGuide(app);
  await page.waitForTimeout(700);
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "Make h" }).press("Enter");
  await page.getByRole("button", { name: "Make h again" }).waitFor({ timeout: 10_000 });
  await page.locator(".guide-foot").getByRole("button", { name: "All glyphs" }).press(" ");
  await page.locator('[data-glyph="n"]').waitFor({ timeout: 10_000 });
});

test("the guide edits the master's drawing, whatever layer n's tab left on", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const masterId = await openGuide(app);
  const from = await leftmost(app, masterId);
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  await page.locator('[data-glyph="n"]').dblclick();
  await page.locator("svg.canvas:visible").waitFor();
  await page.getByRole("button", { name: "New layer" }).click();
  await page.getByRole("menuitem", { name: "+ Backup" }).click();
  await page.locator(".layers-panel .layer-row", { hasText: "Backup" }).click();
  await page.getByRole("button", { name: "Use as master" }).waitFor();
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name: "Glyphs", exact: true }).click();
  await page.getByRole("button", { name: "Guide", exact: true }).click();
  await nudge(page);
  await eventually(async () => assert.equal(await leftmost(app, masterId), from + 10));
});

test("Ctrl+Z works straight after a guide slider", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const masterId = await openGuide(app);
  await eventually(async () => assert.equal(await number(page, "Arch height").inputValue(), String(await top(app, masterId))));
  const from = await top(app, masterId);
  await slider(page, "Arch height").press("ArrowRight");
  await eventually(async () => assert.equal(await top(app, masterId), from + 1));
  await page.keyboard.press("Control+z");
  await eventually(async () => assert.equal(await top(app, masterId), from));
});

test("two quick steps of a guide slider both count", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const masterId = await openGuide(app);
  await eventually(async () => assert.equal(await number(page, "Arch height").inputValue(), String(await top(app, masterId))));
  const from = await top(app, masterId);
  await slider(page, "Arch height").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(1500);
  assert.equal(await top(app, masterId), from + 2);
});

test("the preview window keeps its text while the guide is up", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openGuide(app);
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  await page.locator('[data-glyph="n"]').dblclick();
  await page.locator("svg.canvas:visible").waitFor();
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const real = window.fetch;
    window.sources = [];
    window.fetch = (url, init) => {
      if (String(url).includes("event%7Cemit")) window.sources.push(String(typeof init.body === "string" ? init.body : new TextDecoder().decode(init.body)));
      return real(url, init);
    };
  });
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name: "Glyphs", exact: true }).click();
  await page.getByRole("button", { name: "Guide", exact: true }).click();
  await page.waitForTimeout(1200);
  const sent = (await page.evaluate(() => window.sources)).filter((b) => b.includes("source"));
  assert.ok(sent.every((b) => !b.includes('"payload":null')), sent.join("\n"));
});

test("the guide keeps the editor's other keys to itself", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openGuide(app);
  await page.waitForTimeout(700);
  const tabs = await page.locator('.doc-tabs [role="tab"]').count();
  await page.keyboard.press("Shift+A");
  await page.waitForTimeout(500);
  assert.equal(await page.getByRole("dialog").count(), 0, "no Add menu");
  await page.keyboard.press("End");
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.doc-tabs [role="tab"]').count(), tabs, "no other letter opens");
  await page.locator(".guide-main").waitFor();
  assert.match(await page.locator(".guide-side").innerText(), /h, m, u and r are previews/);
});

/** The Masters sample with n open on Masters › Edit. */
async function openMasters(app) {
  const { page } = app;
  await openSample(page);
  await SCREENS.find((s) => s.artboard === "MastersEdit").open(page, app);
}
const columns = (page) => page.locator(".master-pane:visible");
const mastersList = (page) => page.locator(".masters-list:visible");

test("Masters' list shows, hides and picks masters", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openMasters(app);
  const list = mastersList(page);
  const rows = (name) => list.getByRole("list", { name }).locator("li").allInnerTexts();
  assert.deepEqual((await rows("Masters")).map((r) => r.split(/\s+/)), [["Light", "300"], ["Regular", "400"], ["Bold", "700"]]);
  assert.deepEqual((await rows("Styles")).map((r) => r.split(/\s+/)), [["Medium", "500"], ["SemiBold", "600"]]);
  for (const name of ["+ Intermediate", "+ Alternate", "+ Colour", "+ Backup", "? Help and shortcuts"]) await list.getByRole("button", { name, exact: true }).waitFor();
  // The side panels run the full height, with the strip under the middle only.
  const box = async (selector) => page.locator(`${selector}:visible`).boundingBox();
  const [left, right, strip] = [await box(".edit-left"), await box(".edit-sidebar"), await box(".between-masters")];
  assert.ok(left.y + left.height >= strip.y + strip.height - 1, "the left panel reaches the foot");
  assert.ok(right.y + right.height >= strip.y + strip.height - 1, "the right panel reaches the foot");
  assert.ok(strip.x >= left.x + left.width - 1 && strip.x + strip.width <= right.x + 1, "the strip stays between them");
  // Letters first in the grid, as in Draw.
  assert.match(await list.locator(".glyph-tile").first().getAttribute("aria-label"), /^Open \p{L}/u);
  await list.getByRole("button", { name: "Show Bold" }).click();
  await eventually(async () => assert.equal(await columns(page).count(), 2));
  assert.equal(await list.getByRole("button", { name: "Show Regular" }).isDisabled(), true, "the edited master stays");
  await list.getByRole("button", { name: "Show Light" }).click();
  await eventually(async () => assert.equal(await columns(page).count(), 1));
  await list.waitFor();
  await page.getByRole("group", { name: "Masters view" }).waitFor();
  await list.getByRole("button", { name: /^Bold/ }).click();
  await eventually(async () => assert.match(await page.locator(".master-pane.is-current:visible").innerText(), /Bold/));
  await list.getByRole("button", { name: "Show Medium" }).click();
  await eventually(async () => assert.equal(await page.locator(".between-masters:visible input[type=range]").inputValue(), "500"));
  assert.deepEqual(app.errors, []);
});

test("Masters' columns are cards with their stem and width", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openMasters(app);
  await eventually(async () => {
    const texts = (await columns(page).allInnerTexts()).map((x) => x.split(/\n+/));
    assert.deepEqual(texts, [["Light", "300", "Stem 50", "Width 530"], ["Regular", "400", "Stem 85", "Width 600"], ["Bold", "700", "Stem 150", "Width 730"]]);
  });
  assert.equal(await page.locator(".master-card:visible").count(), 3);
  assert.equal(await page.locator(".master-link:visible").count(), 2);
  assert.equal(await page.locator(".canvas-status:visible").count(), 0);
  assert.equal(await page.locator("svg.canvas:visible .spacing-handle").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Master settings" }).filter({ visible: true }).count(), 0);
  const bar = page.locator(".edit-toolbar:visible");
  assert.equal(await bar.locator(".tool-label:visible").count(), 0);
  assert.equal(await bar.getByRole("button", { name: "Add", exact: true }).count(), 0);
  await bar.getByRole("button", { name: "More", exact: true }).click();
  await bar.getByRole("menuitemradio", { name: /^Add…/ }).waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+A");
  await page.getByRole("dialog", { name: "Add anything" }).waitFor();
  await page.keyboard.press("Escape");
  // One picked point is named in every column, each with its own place.
  await page.keyboard.press("v");
  const canvas = await page.locator("svg.canvas:visible").boundingBox();
  const node = await page.locator("svg.canvas:visible [class^=node-corner]").evaluateAll((els) => {
    const at = els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }));
    return at.sort((a, b) => a.y - b.y || b.x - a.x)[0]; // the right stem moves with the weight
  });
  assert.ok(node.x > canvas.x, "a point to click");
  await page.mouse.click(node.x, node.y);
  await eventually(async () => {
    const badges = await page.locator(".column-badge:visible").allInnerTexts();
    assert.equal(badges.length, 3);
    for (const b of badges) assert.match(b, /^-?\d+, -?\d+$/);
    assert.equal(new Set(badges).size, 3);
  });
  assert.equal(await page.locator("svg.canvas:visible .point-badge").count(), 0);
  // The drawing has no bar over the cards; its actions are in the panel and the right-click menu.
  assert.equal(await page.locator(".draw-selection-bar:visible").count(), 0);
  assert.deepEqual(app.errors, []);
});

const mastersPanel = (page) => page.locator(".edit-sidebar:visible");

test("Masters' panel reads as drawn", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openMasters(app);
  const panel = mastersPanel(page);
  await panel.getByRole("heading", { name: "Do the masters match?" }).waitFor();
  const titles = async () => (await panel.locator("h2:visible, h3:visible").allInnerTexts()).map((s) => s.trim());
  await eventually(async () => assert.deepEqual(await titles(), ["Points in every master", "Stem and width", "Do the masters match?", "Axis map", "Smart glyph axes", "Hints", "More"]));
  await panel.getByText("n: same points and order").waitFor();
  assert.equal(await panel.getByRole("group", { name: "Changes go to" }).filter({ visible: true }).count(), 0);
  await panel.getByRole("button", { name: "More", exact: true }).click();
  await panel.getByText("Changes go to").waitFor();
  await panel.getByRole("heading", { name: "Spacing" }).waitFor();
  await panel.getByRole("button", { name: "Axis map" }).click();
  await panel.getByRole("button", { name: "Open the map" }).click();
  await page.locator(".map-plot, .masters-map").first().waitFor();
  assert.deepEqual(app.errors, []);
});

test("a stem typed for one master changes that master only", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openMasters(app);
  const panel = mastersPanel(page);
  const stem = (name) => panel.getByRole("textbox", { name: `${name} Stem width, measured from the outlines` });
  const stems = async () => [await stem("Light").inputValue(), await stem("Regular").inputValue(), await stem("Bold").inputValue()];
  await eventually(async () => assert.deepEqual(await stems(), ["50", "85", "150"]));
  await stem("Bold").fill("110");
  await stem("Bold").press("Enter");
  // Saved, and drawn again: before that, Ctrl+Z would still be the box's own.
  await eventually(async () => assert.match(await columns(page).nth(2).innerText(), /Stem 110/));
  await eventually(async () => assert.deepEqual(await stems(), ["50", "85", "110"]));
  await page.keyboard.press("Control+z");
  await eventually(async () => assert.deepEqual(await stems(), ["50", "85", "150"]));
  // A letter with no upright stem: nothing to type.
  await mastersList(page).getByRole("button", { name: "Open space", exact: true }).click();
  await eventually(async () => assert.equal(await stem("Bold").isDisabled(), true));
  assert.deepEqual(app.errors, []);
});

/** The Masters sample on Masters › Map. */
async function openMap(app) {
  await openMasters(app);
  await SCREENS.find((s) => s.artboard === "MastersMap").open(app.page, app);
}

test("the map's dot and curve move with the arrow keys", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openMap(app);
  const map = page.locator(".masters-map");
  const dot = map.getByRole("slider", { name: "Preview place" });
  const at = async () => Number(await dot.getAttribute("aria-valuenow"));
  const start = await at();
  await dot.focus();
  await page.keyboard.press("ArrowRight");
  await eventually(async () => assert.equal(await at(), start + 1));
  await page.keyboard.press("Shift+ArrowLeft");
  await eventually(async () => assert.equal(await at(), start - 9));
  assert.equal(await map.locator("input[type=range]").count(), 0);
  const knob = map.getByRole("slider", { name: /^Design value at/ });
  const before = Number(await knob.getAttribute("aria-valuenow"));
  await knob.focus();
  await page.keyboard.press("ArrowUp");
  await eventually(async () => {
    const [axis] = (await app.invoke("font_info")).axes;
    assert.ok(axis.map?.some(([, design]) => design === before + 1), "the curve is saved");
  });
  assert.deepEqual(app.errors, []);
});

test("the map reads as drawn", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openMap(app);
  const map = page.locator(".masters-map");
  await eventually(async () => assert.deepEqual(await map.locator(".map-card figcaption").allInnerTexts(), ["Light", "At the dot", "Regular", "Bold"]));
  assert.equal(await map.locator(".map-side-master svg").count(), 3);
  await map.getByRole("switch", { name: "Hide from users" }).waitFor();
  assert.equal(await map.locator("input.switch").count(), 1);
  await map.getByRole("button", { name: /^Expert\s*tag wght, STAT, mapping$/ }).waitFor();
  await map.getByText("Weight 300 to 700", { exact: true }).waitFor();
  assert.deepEqual(await map.locator(".map-step input[type=text], .map-step input.text-field").evaluateAll((els) => els.map((e) => e.value)), ["Light", "Regular", "Bold"]);
  assert.deepEqual(app.errors, []);
});

test("Compare's cards name the problem and fix what they can", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openMasters(app);
  await SCREENS.find((s) => s.artboard === "MastersCompare").open(page, app);
  const compare = page.locator(".masters-compare");
  const titles = async () => compare.locator(".compare-card .compare-pick").allInnerTexts();
  await eventually(async () => assert.deepEqual(await titles(), ["One extra point", "Different shape order"]));
  await compare.getByRole("heading", { name: "Compare" }).waitFor();
  await compare.getByText("with", { exact: true }).waitFor();
  await compare.getByText("Shape 1 in Regular is shape 2 in Bold").waitFor();
  await compare.getByText("Regular has 4 points, Bold has 5").waitFor();
  await compare.getByText("The start point is on another side").waitFor();
  await compare.getByRole("button", { name: "Fix o" }).filter({ hasText: "Move start point" }).waitFor();
  await compare.getByRole("button", { name: "Match the order of H" }).click();
  await eventually(async () => assert.deepEqual(await titles(), ["One extra point"]));
  await page.keyboard.press("Control+z");
  await eventually(async () => assert.deepEqual(await titles(), ["One extra point", "Different shape order"]));
  // "Show the point" opens the letter on the master that has it, with it picked.
  await compare.getByRole("button", { name: "Show the point in E" }).click();
  await eventually(async () => {
    assert.match(await page.locator(".master-pane.is-current:visible").innerText(), /^Bold/);
    assert.equal(await page.locator(".column-badge:visible").count() > 0, true);
  });
  assert.deepEqual(app.errors, []);
});

/** u with a smooth bottom point whose handles turn and trade lengths in Bold. */
async function kinkedU(app) {
  const { masters } = await app.invoke("font_view", { masterId: null });
  const save = async (name, handleIn, handleOut) => {
    const masterId = masters.find((m) => m.name === name).id;
    const l = await app.invoke("glyph_layer", { glyph: "u", masterId });
    const node = (x, y, kind, smooth = false) => ({ x, y, kind, smooth });
    const paths = [{ ...l.paths[0], closed: true, nodes: [node(0, 300, "line"), node(...handleIn, "offcurve"), node(200, 0, "curve", true), node(...handleOut, "offcurve"), node(400, 300, "curve")] }];
    await app.invoke("update_layer", { glyph: "u", masterId, width: l.width, paths, components: null, together: false });
  };
  await save("Regular", [100, -100], [210, 10]);
  await save("Light", [100, -100], [210, 10]);
  await save("Bold", [190, 0], [400, 0]);
}

test("Line up handles takes the kink out, and Ctrl+Z brings it back", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openMasters(app);
  await kinkedU(app);
  await SCREENS.find((s) => s.artboard === "MastersCompare").open(page, app);
  const compare = page.locator(".masters-compare");
  const line = compare.getByRole("button", { name: "Line up handles in u" });
  await line.click();
  await eventually(async () => assert.equal(await line.count(), 0));
  await page.keyboard.press("Control+z");
  await line.waitFor();
  assert.deepEqual(app.errors, []);
});

test("a small window still switches between Masters' screens", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openMasters(app);
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.getByRole("group", { name: "Masters view" }).filter({ visible: true }).getByRole("button", { name: "Map" }).click({ timeout: 10_000 });
  await page.locator(".masters-map:visible").waitFor();
  assert.deepEqual(app.errors, []);
});

test("Masters' list keeps its master on an intermediate layer", { timeout: 360_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openMasters(app);
  const list = mastersList(page);
  await list.getByRole("button", { name: "+ Intermediate" }).click();
  await page.getByRole("dialog").locator("input").fill("500");
  await page.getByRole("dialog").locator(".btn-primary").click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  // The layer is on the canvas once its column is named after it.
  await page.waitForTimeout(1500);
  assert.deepEqual((await list.getByRole("list", { name: "Masters" }).locator('[aria-current="true"]').allInnerTexts()).map((s) => s.split("\n")[0]), ["Regular"]);
  assert.equal(await list.getByRole("button", { name: "Show Regular" }).isDisabled(), true);
  assert.equal(await list.getByRole("button", { name: "Open h", exact: true }).count(), 1);
  assert.deepEqual(app.errors, []);
});

test("Space words reads as drawn", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);
  await prepareSpace(app.invoke);
  await refresh(page);
  await page.locator(".workspace-bar").getByRole("button", { name: "Space", exact: true }).click();
  await page.locator("input.text-input:visible").fill("Toulon");
  const words = page.locator(".textview:visible");
  await words.locator(".text-canvas svg").waitFor();
  assert.equal(await page.locator(".text-status").count(), 0);
  assert.equal(await page.locator(".text-tip").count(), 0);
  // Icons only; the name stays as the button's label.
  const move = words.getByRole("button", { name: "Select", exact: true });
  assert.equal(await move.locator(".tool-label").isVisible(), false);
  // The preview strip has no head: a row for each style, and the word large.
  assert.equal(await words.locator(".text-preview-head").count(), 0);
  await words.locator(".text-preview-word svg").waitFor();
  // The Glyphs list and the preview strip moved into Options, not away.
  assert.equal(await page.locator(".space-bar").getByRole("button", { name: "Glyphs", exact: true }).count(), 0);
  await page.locator(".space-bar").getByRole("button", { name: "Options" }).click();
  await page.locator(".text-options").getByRole("button", { name: "Glyphs", exact: true }).waitFor();
  await page.locator(".text-options").getByRole("checkbox", { name: "Preview strip" }).uncheck();
  assert.equal(await words.locator(".text-preview-panel").count(), 0);
  // What the status line said when kerning is off is still said, beside the pair.
  await page.locator(".text-options").getByRole("combobox", { name: "Kerning preview" }).selectOption({ label: "No kerning" });
  await page.locator(".words-panel .words-status", { hasText: "Kerning preview off" }).waitFor();
  assert.deepEqual(app.errors, []);
});

test("Groups, Pairs and Preview read as drawn", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);
  await prepareSpace(app.invoke);
  await refresh(page);
  await page.locator(".workspace-bar").getByRole("button", { name: "Space", exact: true }).click();
  await page.getByRole("button", { name: "Groups", exact: true }).first().click();
  const suggest = page.getByRole("button", { name: "Suggest groups" });
  await suggest.waitFor();
  assert.match(await suggest.getAttribute("class"), /btn-primary/);
  const tiles = page.locator(".groups-screen .pairs-sidebar .group-tiles").first();
  assert.ok((await suggest.boundingBox()).y > (await tiles.boundingBox()).y, "Suggest groups is below the letters");
  // The search is behind its icon.
  assert.equal(await page.getByPlaceholder("Find a glyph").count(), 0);
  await page.locator(".groups-screen").getByRole("button", { name: "Find a glyph" }).click();
  await page.getByPlaceholder("Find a glyph").waitFor();

  // Four ways to apply a pair fit the panel.
  await page.getByRole("button", { name: "Pairs", exact: true }).first().click();
  await page.locator(".pairs-screen .kern-table tbody tr").filter({ hasText: "A" }).first().click();
  const panel = page.getByRole("complementary", { name: "Pair details" });
  assert.equal(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth), true, "the panel doesn't scroll sideways");

  await page.getByRole("button", { name: "Preview", exact: true }).first().click();
  await page.getByRole("combobox", { name: "Preview text" }).waitFor();
  const blur = page.getByRole("button", { name: "Blur", exact: true });
  assert.equal(await blur.getAttribute("aria-pressed"), "false");
  await blur.click();
  assert.equal(await blur.getAttribute("aria-pressed"), "true");
  await page.getByRole("combobox", { name: "Blur strength" }).waitFor();
  assert.deepEqual(app.errors, []);
});

test("Export reads as drawn", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);
  await page.getByRole("button", { name: "Export", exact: true }).first().click();
  const screen = page.locator(".export-screen:visible");
  await screen.locator(".export-folder input").fill(app.exportDir);
  const inBrowser = screen.getByRole("button", { name: "Preview in browser" });
  assert.equal(await inBrowser.isVisible(), false);
  const more = screen.locator(".exs-more", { hasText: "More options" });
  assert.match(await more.locator("summary").innerText(), /AFM, folders/);
  assert.match(await screen.locator(".exs-more summary", { hasText: "Send to Adobe apps" }).innerText(), /needs admin rights/);
  assert.equal(await screen.locator(".exs-will .k-caption").count(), 0);
  assert.equal(await screen.locator(".exs-will > [title]").count() >= 1, true, "the explanations are tooltips");
  await more.locator("summary").click();
  await inBrowser.waitFor();

  await screen.getByRole("switch", { name: "Show the folder" }).setChecked(false);
  await screen.getByRole("switch", { name: "Install it for me" }).setChecked(false);
  await screen.getByRole("button", { name: /^Export \d+ files?$/ }).click();
  await page.getByRole("heading", { name: "Your font is ready" }).waitFor({ timeout: 60_000 });
  const ready = page.locator(".rdy:visible");
  assert.equal(await ready.getByRole("button", { name: "Check font" }).isVisible(), false);
  await ready.getByRole("button", { name: "Back to Export" }).waitFor();
  await ready.locator(".rdy-more summary").click();
  await ready.getByRole("button", { name: "Check font" }).waitFor();
  assert.equal(await ready.locator(".rdy-head.exs-card").count(), 1);
  assert.equal(await ready.getByRole("radiogroup", { name: "Background" }).or(ready.locator(".rdy-sizes .segmented")).count(), 1);
  assert.deepEqual(app.errors, []);
});

test("The font check reads as drawn", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);
  await prepareSpace(app.invoke);
  const { masterId } = await app.invoke("font_view", { masterId: null });
  await app.invoke("update_layer", { glyph: ".notdef", masterId, width: 500, paths: [], components: null, together: false }).catch(() => app.invoke("add_glyphs", { text: ".notdef", glyphSets: [] }));
  await refresh(page);
  const outline = async (glyph) => (await app.invoke("glyph_layer", { glyph, masterId })).paths;
  assert.equal((await outline(".notdef")).length, 0);
  await page.getByRole("button", { name: "Export", exact: true }).first().click();
  await page.getByRole("button", { name: "Full check" }).click();
  const check = page.locator(".export-screen.fck:visible");
  await check.getByRole("button", { name: "Check again" }).waitFor();
  await check.locator("aside h2", { hasText: /^Check$/ }).waitFor();
  await check.locator(".check-card").first().waitFor({ timeout: 60_000 });
  assert.ok(await check.locator(".check-card").count() >= 2);
  await check.getByRole("button", { name: /^Show all \d+$/ }).waitFor();
  const wrong = check.locator(".check-card", { hasText: "run the wrong way" });
  await wrong.first().waitFor();
  // Both safe fixes are one step: one Undo takes them both back.
  await check.getByRole("button", { name: "Fix what’s safe" }).click();
  await eventually(async () => assert.ok((await outline(".notdef")).length > 0));
  await eventually(async () => assert.equal(await wrong.count(), 0), 60_000);
  await app.invoke("undo");
  assert.equal((await outline(".notdef")).length, 0);
  await app.invoke("redo");
  assert.ok((await outline(".notdef")).length > 0);
  assert.deepEqual(app.errors, []);
});

test("The welcome page opens what it says it opens", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  const welcome = page.locator(".welcome-page");
  await welcome.waitFor();
  await eventually(async () => assert.equal(await welcome.getByRole("button", { name: "Figma", exact: true }).getAttribute("aria-pressed"), "true"));
  assert.match(await welcome.locator(".start-choice", { hasText: "Open a font" }).innerText(), /\.kernest, \.glyphs, \.glyphspackage, \.ufo/);
  assert.match(await welcome.locator(".start-choice", { hasText: "Import from elsewhere" }).innerText(), /Fonts, SVG drawings, scans/);
  assert.deepEqual(app.errors, []);
});

test("Home reads as drawn", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Skip" }).click();
  const home = page.locator(".home");
  await home.waitFor();
  assert.deepEqual(await home.locator(".home-nav nav button").allInnerTexts(), ["Recent", "Projects", "Sample font", "First font in 6 steps", "Handbook", "Shortcuts", "What’s new", "Settings", "Plug-ins and scripts"]);
  assert.equal(await home.getByRole("button", { name: "Project on GitHub" }).count(), 0);
  await home.getByRole("button", { name: "More", exact: true }).click();
  await home.getByRole("button", { name: "Getting started" }).waitFor();
  await home.getByRole("button", { name: "Project on GitHub" }).waitFor();
  await home.getByRole("checkbox", { name: "Show Home when Kernest opens" }).waitFor();
  await home.getByText("Drop a font, SVG or picture anywhere to open it").waitFor();
  // A drawing dropped with no font open asks for the font it goes into, then lists it.
  const drawing = join(app.exportDir, "H.svg");
  writeFileSync(drawing, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M10 10h80v80H10z"/></svg>');
  await app.invoke("plugin:event|emit", { event: "tauri://drag-drop", payload: { paths: [drawing], position: { x: 700, y: 400 } } });
  await page.getByRole("heading", { name: "New font" }).waitFor();
  await page.getByRole("button", { name: "Create font" }).click();
  await page.locator(".import-page").getByText("H.svg").waitFor();
  assert.deepEqual(app.errors, []);
});

test("Every shortcut can be changed", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);
  await SCREENS.find((s) => s.artboard === "Shortcuts").open(page, app);
  const table = page.locator(".shortcuts-table");
  const names = await table.locator("tbody th bdi").allInnerTexts();
  assert.deepEqual(names.slice(0, 11), ["Move", "Draw", "Rectangle", "Ellipse", "Add anything", "Hand", "Cut", "Search", "Next letter", "Preview", "Export"]);
  assert.equal(await table.getByRole("button", { name: "Change" }).count(), names.length);
  // A key changed by hand outlives a switch of "Start from", which says so.
  const rect = table.locator("tbody tr", { has: page.locator("th bdi", { hasText: /^Rectangle$/ }) });
  await rect.getByRole("button", { name: "Change" }).click();
  await page.keyboard.press("q");
  await eventually(async () => assert.equal(await rect.locator("kbd").innerText(), "Q"));
  await page.getByRole("button", { name: "Figma", exact: true }).click();
  assert.equal(await rect.locator("kbd").innerText(), "Q");
  await page.getByText("1 key you changed is kept").waitFor();
  await page.getByRole("button", { name: "Reset them" }).click();
  await eventually(async () => assert.equal(await rect.locator("kbd").innerText(), "R"));
  assert.deepEqual(app.errors, []);
});

test("Learn as you go", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);
  await page.getByRole("button", { name: "Draw", exact: true }).first().click();
  const pen = page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Pen", exact: true });
  await eventually(async () => assert.match(await pen.innerText(), /^P/m));
  for (let i = 0; i < 3; i++) await pen.click();
  await page.getByText("Next time, press P").waitFor();
  await SCREENS.find((s) => s.artboard === "Shortcuts").open(page, app);
  for (const name of ["Show keys on buttons", "Remind me of a key after 3 clicks"]) assert.equal(await page.getByRole("switch", { name }).isChecked(), true);
  await page.getByRole("switch", { name: "Show keys on buttons" }).uncheck();
  await page.getByRole("button", { name: "Draw", exact: true }).first().click();
  await eventually(async () => assert.equal(await page.locator(".tool-cap").count(), 0));
  assert.deepEqual(app.errors, []);
});

test("A Home card says when its font was changed", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.getByRole("button", { name: "Skip" }).click();
  const font = join(app.exportDir, "Moss.glyphs");
  writeFileSync(font, "{}");
  await page.evaluate((path) => {
    localStorage.setItem("kernest.recentFonts", JSON.stringify([{ path, familyName: "Moss", openedAt: 0 }]));
  }, font);
  await page.reload();
  await page.locator(".home-card", { hasText: "Moss" }).getByText("Edited today").waitFor();
  assert.deepEqual(app.errors, []);
});

test("Help shows the six drawn steps", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openSample(page);
  await SCREENS.find((s) => s.artboard === "HelpHub").open(page, app);
  const steps = page.locator(".help-steps");
  assert.deepEqual(await steps.locator("h2").allInnerTexts(), ["Make a font", "Draw n and o", "Build h, m, u, r", "Space a word", "Add a bold", "Export"]);
  assert.equal(await steps.getByRole("button", { name: /^Show me/ }).count(), 1);
  await steps.getByRole("button", { name: "Show me — Draw n and o" }).click();
  await page.getByRole("toolbar", { name: "Tools" }).waitFor();
  assert.deepEqual(app.errors, []);
});

test("Search looks as drawn", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await openSample(page);
  await page.keyboard.press("Control+K");
  const search = page.locator(".search-palette");
  await search.locator("kbd", { hasText: "Esc" }).waitFor();
  await search.getByText("Finds tools, glyphs, settings and help. The old names work too, such as “Offset Curve”.").waitFor();
  await page.keyboard.type("kerning");
  await search.locator(".search-group", { hasText: "Help" }).waitFor();
  for (const name of await search.locator(".search-group").allInnerTexts()) assert.ok(["Best match", "Commands", "Settings", "Glyphs", "Help"].includes(name), name);
  const rows = search.locator(".menu-search-item");
  assert.equal(await search.locator(".menu-search-item > svg").count(), await rows.count());
  assert.equal(await search.locator(".menu-search-item.is-active kbd", { hasText: "Enter" }).count(), 1);
  assert.deepEqual(app.errors, []);
});

test("View options and the extra pages read as drawn", { timeout: 180_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);
  await openGlyph(page, "H");
  await SCREENS.find((s) => s.artboard === "ViewOptions").open(page, app);
  const view = page.locator(".view-popover");
  assert.deepEqual((await view.locator(".view-others label").allInnerTexts()).map((x) => x.trim()), ["Snap to background", "Preview strip", "Focus on one path", "Same layer in all tabs"]);
  assert.deepEqual(await view.locator(".view-zoom button").allInnerTexts(), ["Glyph", "Selection", "100%", "Full screen"]);
  assert.equal(await view.getByText("Metric names").isVisible(), false);
  await view.locator("summary", { hasText: "More" }).click();
  for (const name of ["Metric names", "Ascender line", "Neighbouring letters", "Side panels"]) await view.getByText(name).waitFor();
  await page.keyboard.press("Escape");
  await SCREENS.find((s) => s.artboard === "Plugins").open(page, app);
  const extras = page.locator(".extras-main").last();
  await extras.getByText("Make your own").waitFor();
  assert.equal(await page.getByText(/Installed version/).count(), 0);
  assert.equal(await page.getByText("Also write script and plug-in output to the log file").isVisible(), false);
  assert.deepEqual(app.errors, []);
});

test("the phase 7 review fixes", { timeout: 240_000 }, async (t) => {
  const app = await launch();
  t.after(() => app.close());
  const { page } = app;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSample(page);

  await t.test("a letter built from a component counts, and the step is saved", async () => {
    await openGlyph(page, "B");
    await page.keyboard.press("Control+Shift+C");
    const picker = page.getByRole("dialog").last();
    await picker.getByRole("textbox").or(picker.getByRole("searchbox")).first().fill("H");
    await page.keyboard.press("Enter");
    // B has no outline of its own: the component alone is what counts as drawing.
    await eventually(async () => assert.ok((await app.invoke("get_settings")).onboarding.completed.includes("drawn")));
    // The step h, m, u and r finish is one the app can save.
    await app.invoke("record_milestone", { milestone: "built" });
    assert.equal(await page.getByText("The getting-started settings are invalid.").count(), 0);
  });

  await t.test("a canvas key refuses Ctrl, and Preview on a letter leaves the Shift key alone", async () => {
    await SCREENS.find((s) => s.artboard === "Shortcuts").open(page, app);
    const row = (name) => page.locator(".shortcuts-page tbody tr").filter({ has: page.locator("th bdi").getByText(name, { exact: true }) });
    await row("Rectangle").getByRole("button", { name: "Change" }).click();
    await page.keyboard.press("Control+r");
    await row("Rectangle").locator(".shortcut-recording").waitFor({ timeout: 3_000 });
    await page.keyboard.press("Escape");
    await row("Preview").getByRole("button", { name: "Change" }).click();
    await page.keyboard.press("p");
    await row("Draw").getByText("Already used by Preview").waitFor({ timeout: 3_000 });
    await page.getByRole("button", { name: "Draw", exact: true }).first().click();
    await page.keyboard.press("Shift+P");
    await page.locator(".edit-toolbar:visible").getByRole("button", { name: "Pencil", exact: true }).waitFor({ timeout: 3_000 });
  });

  await t.test("with the right panel away in a narrow window, the reason still shows", async () => {
    await page.setViewportSize({ width: 1100, height: 700 });
    await page.getByRole("button", { name: "Space", exact: true }).first().click();
    const words = page.locator(".textview:visible");
    await words.locator(".text-canvas svg").waitFor();
    await page.locator(".menubar > .menubar-entry > button", { hasText: "View" }).first().click();
    const panel = page.locator('.menubar .menu [role="menuitemcheckbox"]', { hasText: "Show Right Panel" });
    if ((await panel.getAttribute("aria-checked")) === "true") await panel.click();
    else await page.keyboard.press("Escape");
    await page.locator(".space-bar").getByRole("button", { name: "Options" }).click();
    await page.locator(".text-options").getByRole("combobox", { name: "Kerning preview" }).selectOption({ label: "No kerning" });
    await words.locator(".words-status-floating", { hasText: "Kerning preview off" }).waitFor({ state: "visible", timeout: 3_000 });
    await page.locator(".text-options").getByRole("checkbox", { name: "Shape preview" }).check();
    await words.locator(".words-status-floating", { hasText: "Shape preview" }).waitFor({ state: "visible", timeout: 3_000 });
  });
  assert.deepEqual(app.errors, []);
});
