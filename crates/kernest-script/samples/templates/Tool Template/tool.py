# A tool is chosen in the editor's toolbar and runs when you click the canvas.
# params["x"] and params["y"] are the click in font units; params["shift"] says
# whether Shift was held.
name = font.current_glyph
if name:
    print(f'{name}: clicked at {params.get("x", 0):g}, {params.get("y", 0):g}')
