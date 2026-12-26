# Selection Info: facts about the glyph being edited.
name = font.current_glyph
master = font.master_id or font.masters[0]["id"]
if name:
    layer = font.glyphs[name].layers[master]
    outlines = list(layer.paths)
    points = [n for p in outlines for n in p.nodes]
    print(f"Paths: {len(outlines)}   Nodes: {len(points)}")
    if points:
        xs, ys = [p.x for p in points], [p.y for p in points]
        print(f"Box: {max(xs) - min(xs):g} x {max(ys) - min(ys):g}")
    print(f"Width: {layer.width:g}")
