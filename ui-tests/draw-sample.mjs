// What the Draw artboards show and the sample font doesn't have: colour layers on
// H, an accented letter built from parts, a stretching part and a picture to trace.
// Made with the app's own commands.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

export async function prepareDraw(invoke, dir) {
  const { masterId } = await invoke("font_view", { masterId: null });

  await invoke("set_palettes", { palettes: [["#f5b301ff", "#f05e3eff", "#1f1b4dff", "#36b58aff", "#ffffffff"]] });
  const shadow = await invoke("add_color_layer", { glyph: "H", masterId });
  await invoke("set_color_paint", { glyph: "H", key: shadow.key, paint: { type: "solid", color: 2 } });
  // A layer added after the first starts empty; a copy keeps the H's shapes. A
  // copy goes right above its source, so the top one is made first.
  const highlight = await invoke("duplicate_color_layer", { glyph: "H", key: shadow.key });
  await invoke("set_color_paint", { glyph: "H", key: highlight.key, paint: { type: "solid", color: 4, alpha: 0.35 } });
  const front = await invoke("duplicate_color_layer", { glyph: "H", key: shadow.key });
  await invoke("set_color_paint", {
    glyph: "H", key: front.key,
    paint: { type: "linear", start: [340, 700], end: [340, 0], stops: [{ offset: 0, color: 0 }, { offset: 1, color: 1 }] },
  });

  for (const [key, name] of [[shadow.key, "Shadow"], [highlight.key, "Highlight"], [front.key, "Front"]]) {
    await invoke("rename_color_layer", { glyph: "H", key, name });
  }

  const acute = "acutecomb", eacute = "Eacute";

  await invoke("add_glyphs", { text: `${acute} ${eacute}`, glyphSets: [] });
  await outline(invoke, acute, masterId, 400, [[150, 760], [260, 760], [390, 900], [260, 900]]);
  // Anchors, so the accent sits on the E and more letters can be built from it.
  for (const [glyph, name, x, y] of [["E", "top", 325, 700], [acute, "_top", 235, 740], ["I", "top", 175, 700], ["O", "top", 390, 700]]) {
    await invoke("add_anchor", { glyph, masterId, name, x, y, allMasters: true });
  }
  await invoke("add_component_to_all", { glyph: eacute, masterId, base: "E" });
  await invoke("add_component_to_all", { glyph: eacute, masterId, base: acute });

  await invoke("add_glyphs", { text: "_part.stem", glyphSets: [] });
  await outline(invoke, "_part.stem", masterId, 250, [[80, 0], [170, 0], [170, 500], [80, 500]]);
  await invoke("set_smart_axes", { glyph: "_part.stem", axes: [{ name: "Height", min: 200, max: 800 }, { name: "Width", min: 60, max: 160 }] });

  const file = join(dir, "scan-of-A.png");
  writeFileSync(file, scanOfA());
  await invoke("add_layer_image", { glyph: "A", masterId, file });

  return { acute, eacute };
}

/** Gives a glyph one straight-sided shape. */
async function outline(invoke, glyph, masterId, width, points) {
  const { paths } = await invoke("glyph_layer", { glyph: "H", masterId });
  const [like] = paths;
  const nodes = points.map(([x, y]) => ({ ...like.nodes[0], x, y }));
  await invoke("update_layer", { glyph, masterId, width, paths: [{ ...like, nodes }], components: null, together: true });
}

/** A beige page with a brown capital A, as the Trace artboard shows. */
function scanOfA() {
  const w = 740, h = 800;
  const outer = [[44, 757], [219, 43], [300, 43], [475, 757], [394, 757], [349, 627], [170, 627], [125, 757]];
  const hole = [[193, 559], [326, 559], [259, 159]];
  const inside = (shape, x, y) => {
    let odd = false;
    for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
      const [ax, ay] = shape[i], [bx, by] = shape[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
    }
    return odd;
  };
  const rows = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ink = inside(outer, (x * 520) / w, y) && !inside(hole, (x * 520) / w, y);
      rows.set(ink ? [185, 171, 146] : [243, 234, 218], y * (1 + w * 3) + 1 + x * 3);
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

function crc(bytes) {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
}
