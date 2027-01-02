// What the Font artboards show and the sample font doesn't have: a second weight on
// an axis, named styles, a ligature and alternates, two palettes with colour letters,
// stems and alignment zones. Made with the app's own commands.

/** Builds on the Draw sample (its colour layers on H), so call this after prepareDraw. */
export async function prepareFont(invoke) {
  const { masterId } = await invoke("font_view", { masterId: null });

  await invoke("set_axes", { axes: [{ name: "Weight", tag: "wght", min: 300, default: 300, max: 700 }] });
  const { metrics } = (await invoke("font_info")).masters[0];
  await invoke("update_master", { id: masterId, name: "Light", location: { wght: 300 }, metrics });
  const bold = (await invoke("add_master", { copyFrom: masterId, name: "Bold", location: { wght: 700 } })).masters.at(-1).id;
  for (const id of [masterId, bold]) {
    await invoke("set_alignment_zones", { masterId: id, zones: [[0, -10], [500, 10], [700, 10], [800, 10], [-200, -10]].map(([position, size]) => ({ position, size })) });
    await invoke("set_stems", { masterId: id, stems: [{ name: "Upright", horizontal: false, value: 90 }, { name: "Flat", horizontal: true, value: 82 }] });
  }

  await invoke("add_glyphs", { text: "f i f_i E.ss01 F.ss01 H.ss01", glyphSets: [] });
  const { paths: [like] } = await invoke("glyph_layer", { glyph: "H", masterId });
  const bar = (x, width, height, y = 0) => ({ ...like, nodes: [[x, y], [x + width, y], [x + width, y + height], [x, y + height]].map(([px, py]) => ({ ...like.nodes[0], x: px, y: py })) });
  for (const [glyph, width, paths] of [
    ["f", 300, [bar(100, 90, 700)]], ["i", 250, [bar(80, 90, 500)]], ["f_i", 550, [bar(100, 90, 700), bar(380, 90, 500)]],
    ["E.ss01", 500, [bar(80, 90, 700)]], ["F.ss01", 500, [bar(90, 90, 700)]], ["H.ss01", 650, [bar(80, 90, 700), bar(480, 90, 700)]],
    ["I", 350, [bar(130, 90, 700)]], ["L", 480, [bar(80, 90, 700), bar(170, 260, 82)]], ["T", 520, [bar(215, 90, 620), bar(70, 380, 80, 620)]],
    ["h", 450, [bar(80, 90, 720), bar(80, 290, 80, 420), bar(280, 90, 500)]], ["u", 450, [bar(80, 90, 500), bar(80, 290, 80), bar(280, 90, 500)]],
    ["m", 640, [bar(80, 90, 500), bar(270, 90, 500), bar(460, 90, 500), bar(80, 470, 80, 420)]], ["r", 320, [bar(80, 90, 500), bar(80, 210, 80, 420)]],
  ]) {
    // Both weights get the shape, or the letter can't be interpolated.
    for (const id of [masterId, bold]) {
      await invoke("update_layer", { glyph, masterId: id, width, paths, components: null, together: false });
    }
  }
  await invoke("update_features");

  // The drawing's two palettes; the colour layers use their first three colours.
  await invoke("set_palettes", {
    palettes: [
      ["#f5b301ff", "#f0603fff", "#1d1b4bff", "#35b58aff", "#ffffffff"],
      ["#ffd257ff", "#ff8a6bff", "#6a5cffff", "#5fd9aeff", "#ffffffff"],
    ],
  });
  for (const [glyph, color] of [["I", 1], ["L", 0], ["T", 1]]) {
    const layer = await invoke("add_color_layer", { glyph, masterId });
    await invoke("set_color_paint", { glyph, key: layer.key, paint: { type: "solid", color } });
  }

  const style = (name, wght, more) => ({ name, location: { wght }, weightClass: wght, export: true, ...more });
  await invoke("set_instances", {
    instances: [
      style("Light", 300), style("Regular", 400), style("Medium", 500), style("SemiBold", 600),
      style("Bold", 700, { styleLink: { bold: true, italic: false, base: "Regular" } }),
      style("Black", 690, { weightClass: 900, export: false }),
    ],
  });
}
