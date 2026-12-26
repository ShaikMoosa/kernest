# A filter changes the selected glyphs. It is run from Filter > the plug-in's name,
# and as an export filter: add an instance parameter Filter with the value
# "Filter Template;amount=20".
amount = params.get("amount", 10)
master = font.master_id or font.masters[0]["id"]

for name in font.selected_glyphs or list(font.glyphs.keys()):
    layer = font.glyphs[name].layers[master]
    layer.width = layer.width + amount
