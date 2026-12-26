# Marks every off-curve handle that sits at an angle to its on-curve point.
name = font.current_glyph
master = font.master_id or font.masters[0]["id"]
if name:
    for outline in font.glyphs[name].layers[master].paths:
        nodes = list(outline.nodes)
        for i, node in enumerate(nodes):
            if node.kind != "offcurve":
                continue
            for other in (nodes[i - 1], nodes[(i + 1) % len(nodes)]):
                if other.kind != "offcurve" and other.x != node.x and other.y != node.y:
                    report(line(other.x, other.y, node.x, node.y, color="#f5a623"))
