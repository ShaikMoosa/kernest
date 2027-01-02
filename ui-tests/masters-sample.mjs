// What the Masters artboards show and the sample font doesn't have: three weights
// on an axis, named styles, and letters whose masters don't line up. Made with the
// app's own commands, on the sample font as it opens.

export async function prepareMasters(invoke) {
  const { masterId: regular } = await invoke("font_view", { masterId: null });
  await invoke("make_letters", { letters: ["h", "m", "u", "r", "L", "T"] });
  await invoke("set_axes", { axes: [{ name: "Weight", tag: "wght", min: 300, default: 400, max: 700, labels: [{ name: "Light", value: 300 }, { name: "Regular", value: 400 }, { name: "Bold", value: 700 }] }] });
  const { metrics } = (await invoke("font_info")).masters[0];
  await invoke("update_master", { id: regular, name: "Regular", location: { wght: 400 }, metrics });
  const added = async (name, wght) => (await invoke("add_master", { copyFrom: regular, name, location: { wght } })).masters.at(-1).id;
  const light = await added("Light", 300);
  const bold = await added("Bold", 700);
  await invoke("move_master", { id: light, to: 0 });

  for (const [id, width] of [[light, 50], [bold, 150]]) {
    await invoke("apply_stems", { changes: [{ stroke: "upright", pick: null, width }], glyphs: ["n", "h", "m", "u", "r", "H"], masterId: id, allMasters: false });
  }

  const paths = async (glyph, masterId) => (await invoke("glyph_layer", { glyph, masterId }));
  const save = (glyph, masterId, { width, paths }) => invoke("update_layer", { glyph, masterId, width, paths, components: null, together: false });
  /** A point halfway along a path's first edge. */
  const extra = (path) => {
    const [a, b] = path.nodes;
    return { ...path, nodes: [a, { ...a, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, ...path.nodes.slice(1)] };
  };
  // "Different shape order": m's last shape has a point more, and stands first in Bold.
  for (const id of [light, regular, bold]) {
    const layer = await paths("m", id);
    const last = extra(layer.paths.at(-1));
    const rest = layer.paths.slice(0, -1);
    await save("m", id, { width: layer.width, paths: id === bold ? [last, ...rest] : [...rest, last] });
  }
  // "One extra point": E in Bold.
  const e = await paths("E", bold);
  await save("E", bold, { width: e.width, paths: [extra(e.paths[0]), ...e.paths.slice(1)] });
  // "Starts elsewhere": o in Bold.
  const o = await paths("o", bold);
  const [first, ...others] = o.paths;
  await save("o", bold, { width: o.width, paths: [{ ...first, nodes: [...first.nodes.slice(3), ...first.nodes.slice(0, 3)] }, ...others] });

  const style = (name, wght) => ({ name, location: { wght }, weightClass: wght, export: true });
  await invoke("set_instances", { instances: [style("Light", 300), style("Regular", 400), style("Medium", 500), style("SemiBold", 600), style("Bold", 700)] });

  return { light, regular, bold };
}
