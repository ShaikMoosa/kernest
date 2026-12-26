# A reporter draws over the canvas and changes nothing. It is switched on and off
# in the View menu. Coordinates are font units.
name = font.current_glyph
master = font.master_id or font.masters[0]["id"]
if name:
    width = font.glyphs[name].layers[master].width
    report(
        line(0, 0, width, 0, color="#3dd68c"),
        text(0, -40, f"{name}: {width:g}", size=24, color="#3dd68c"),
    )
