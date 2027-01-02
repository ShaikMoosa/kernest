// What the Space and Home artboards show and the sample font doesn't have: the
// kerning pairs and groups, and a list of recent fonts. Made with the app's own
// commands, on the sample as it opens.

export async function prepareSpace(invoke) {
  const { masterId } = await invoke("font_view", { masterId: null });
  await invoke("make_letters", { letters: ["h", "m", "u", "r"] });
  await invoke("add_glyphs", { text: "A V F", glyphSets: [] }).catch(() => {});
  const { paths: [like] } = await invoke("glyph_layer", { glyph: "H", masterId });
  const shape = (points) => ({ ...like, nodes: points.map(([x, y]) => ({ ...like.nodes[0], x, y })) });
  for (const [glyph, width, paths] of [
    ["A", 600, [shape([[40, 0], [260, 700], [340, 700], [560, 0], [475, 0], [300, 590], [125, 0]])]],
    ["V", 600, [shape([[40, 700], [125, 700], [300, 110], [475, 700], [560, 700], [340, 0], [260, 0]])]],
    ["F", 540, [shape([[80, 0], [80, 700], [480, 700], [480, 618], [170, 618], [170, 390], [440, 390], [440, 308], [170, 308], [170, 0]])]],
  ]) {
    await invoke("update_layer", { glyph, masterId, width, paths, components: null, together: false });
  }
  for (const [left, right, value] of [["L", "T", -80], ["A", "V", -90], ["V", "A", -90], ["T", "A", -70], ["L", "V", -75], ["F", "A", -45], ["r", "o", -8]]) {
    await invoke("set_kerning_pair", { masterId, left, right, value, direction: "ltr" });
  }
  for (const [glyph, group] of [["H", "H"], ["I", "H"], ["O", "O"], ["h", "n"], ["m", "n"], ["n", "n"], ["o", "o"], ["u", "u"], ["A", "A"], ["T", "T"], ["V", "V"]]) {
    await invoke("set_glyph_groups", { glyph, leftGroup: group, rightGroup: group });
  }
  // By the groups, so the panel offers "Apply to" for it as drawn. The sample has the pair glyph
  // to glyph, which would read as an exception.
  await invoke("set_kerning_pair", { masterId, left: "T", right: "o", value: 0, direction: "ltr" });
  await invoke("set_glyph_kerning", { masterId, left: "T", right: "o", mode: "group", value: -60, direction: "ltr" });
}

/** Three recent fonts with their letters, as Home shows them. The page reloads. */
export async function prepareHome(page, invoke) {
  const view = await invoke("font_view", { masterId: null });
  const drawn = new Map(view.glyphs.filter((g) => g.svg && g.character).map((g) => [g.character, g]));
  let x = 0;
  const letters = [..."HILT"].filter((c) => drawn.has(c)).map((c) => {
    const at = { x, d: drawn.get(c).svg };
    x += drawn.get(c).width;
    return at;
  });
  const card = (drawnCount, empty) => ({ letters, width: x, ascender: view.metrics.ascender, descender: view.metrics.descender, drawn: drawnCount, total: 95, empty });
  const day = 86_400_000;
  const fonts = [
    ["C:/Fonts/sample.kernest", "Kernest Sample", 0, card(12, ["A", "V"])],
    ["C:/Fonts/untitled.kernest", "Untitled Sans", 1, card(19, ["h", "m"])],
    ["C:/Fonts/MossSlab.glyphs", "Moss Slab", 7, card(95, [])],
  ];
  await page.evaluate(([recents, cards]) => {
    localStorage.setItem("kernest.recentFonts", recents);
    localStorage.setItem("kernest.homeCards", cards);
  }, [
    JSON.stringify(fonts.map(([path, familyName, ago]) => ({ path, familyName, openedAt: Date.now() - ago * day }))),
    JSON.stringify(Object.fromEntries(fonts.map(([path, , , c]) => [path.replace(/\//g, "\\").toLowerCase(), c]))),
  ]);
  await page.reload();
  await page.locator(".home-letters").first().waitFor();
}
