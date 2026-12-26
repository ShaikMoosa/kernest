# A palette is a section in the editor's Info panel. It runs when the glyph or
# master changes, showing what it prints. Then params["apply"] is False and nothing
# it changes is kept. Its Apply button runs it again with params["apply"] True.
name = font.current_glyph
master = font.master_id or font.masters[0]["id"]
if name:
    layer = font.glyphs[name].layers[master]
    if params.get("apply"):
        layer.width = params.get("width", layer.width)
    print(f"Width: {layer.width:g}")
