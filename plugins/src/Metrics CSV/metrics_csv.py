# Metrics CSV: File > Export / Import for spreadsheets.
import csv

master = font.master_id or font.masters[0]["id"]

if params.get("action") == "export":
    with open(params["path"], "w", encoding="utf-8", newline="") as out:
        rows = csv.writer(out)
        rows.writerow(["glyph", "width"])
        for name in font.glyphs.keys():
            rows.writerow([name, f"{font.glyphs[name].layers[master].width:g}"])
else:
    with open(params["path"], encoding="utf-8-sig", newline="") as source:
        changed = 0
        for row in csv.DictReader(source):
            name = row.get("glyph")
            if name in font.glyphs:
                font.glyphs[name].layers[master].width = float(row["width"])
                changed += 1
    print(f"Set the width of {changed} glyph(s).")
