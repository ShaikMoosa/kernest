# A file-format plug-in adds File > Import and File > Export commands for its
# extension. params["action"] is "import" or "export"; params["path"] is the file.
# This one keeps advance widths, one "name,width" line for each glyph.
master = font.master_id or font.masters[0]["id"]

if params.get("action") == "export":
    with open(params["path"], "w", encoding="utf-8") as out:
        for name in font.glyphs.keys():
            out.write(f"{name},{font.glyphs[name].layers[master].width:g}\n")
    print("Widths written.")
else:
    with open(params["path"], encoding="utf-8") as source:
        for row in source:
            name, _, width = row.strip().partition(",")
            if name in font.glyphs:
                font.glyphs[name].layers[master].width = float(width)
    print("Widths read.")
