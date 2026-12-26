# MenuTitle: Report Widths
"""Prints the advance widths the font uses, and how often."""
from collections import Counter

master = font.master_id or font.masters[0]["id"]
widths = Counter(font.glyphs[name].layers[master].width for name in font.glyphs.keys())
for width, count in widths.most_common():
    print(f"{width:g}: {count} glyph(s)")
