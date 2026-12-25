"""Tests for the GlyphsApp module (SMO-475): the common idioms of Glyphs scripts.

Run like the package's other tests, with the python dir on the path:

    PYTHONPATH=python python -m unittest discover -s python/tests
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

import GlyphsApp
from GlyphsApp import GSAnchor, GSComponent, GSControlLayer, GSGlyph, GSNode, GSPath, NSPoint

PKG_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def fixture():
    square = ["100 0 line", "500 0 line", "500 700 line", "100 700 line"]
    return {
        "info": {"familyName": "Test", "unitsPerEm": 1000},
        "masters": [{"id": "m01", "name": "Regular", "metrics": {"xHeight": 500, "capHeight": 700}}],
        "glyphs": [
            {"name": "A", "unicodes": ["0041"], "layers": [{"masterId": "m01", "width": 600, "shapes": [
                {"type": "path", "closed": True, "nodes": list(square)}], "anchors": [{"name": "top", "x": 300, "y": 700}]}]},
            {"name": "B", "unicodes": ["0042"], "layers": [{"masterId": "m01", "width": 700, "shapes": [
                {"type": "component", "base": "A", "transform": [1, 0, 0, 1, 50, 0]}]}]},
        ],
    }


class GlyphsAppTests(unittest.TestCase):
    def setUp(self):
        self.data = fixture()
        app = GlyphsApp._open(self.data, {"glyphs": ["A"], "masterId": "m01", "currentGlyph": "A"},
                              {"A": {"category": "Letter", "subCategory": "", "script": "latin"}})
        self.font = app.font

    def layer(self, name="A"):
        return self.font.glyphs[name].layers[self.font.selectedFontMaster.id]

    def raw(self, i=0):
        return self.data["glyphs"][i]["layers"][0]

    def test_sidebearings_move_the_outline_and_width(self):
        layer = self.layer()
        self.assertEqual((layer.LSB, layer.RSB, layer.width), (100, 100, 600))
        for selected in self.font.selectedLayers:
            selected.LSB += 10
        self.assertEqual((layer.LSB, layer.RSB, layer.width), (110, 100, 610))
        self.assertEqual(self.raw()["anchors"][0]["x"], 310)
        layer.RSB = 20
        self.assertEqual(layer.width, 530)

    def test_bounds_follow_components_and_curves(self):
        self.assertEqual(self.layer("B").LSB, 150)
        path = GSPath({"type": "path", "closed": True, "nodes": ["0 0 line", "0 100 offcurve", "100 100 offcurve", "100 0 curve"]})
        self.assertEqual(path.bounds.size.height, 75)

    def test_nodes_paths_and_new_shapes(self):
        path = self.layer().paths[0]
        path.nodes[0].position = NSPoint(90, 0)
        path.nodes[1].x += 5
        self.assertEqual(self.raw()["shapes"][0]["nodes"][:2], ["90 0 line", "505 0 line"])
        new = GSPath()
        for point in ((0, 0), (10, 0), (10, 10)):
            new.nodes.append(GSNode(point))
        new.closed = True
        self.layer().shapes.append(new)
        self.layer().components.append(GSComponent("B", (5, 0)))
        self.assertEqual(len(self.layer().paths), 2)
        self.assertEqual(self.layer().components[0].componentName, "B")
        self.assertEqual(path.direction, -1)
        path.reverse()
        self.assertEqual(path.direction, 1)

    def test_case_ids_and_strings(self):
        app = GlyphsApp._open(self.data, {}, {"A": {"case": "upper"}, "B": {"case": "lower"}})
        a, b = app.font.glyphs["A"], app.font.glyphs["B"]
        self.assertEqual((a.case, b.case), (GlyphsApp.GSUppercase, GlyphsApp.GSLowercase))
        b.case = GlyphsApp.GSSmallcaps
        self.assertEqual(self.data["glyphs"][1]["case"], "smallCaps")
        self.assertEqual(a.string, "A")
        self.assertEqual(app.font.glyphForId_(a.id).name, "A")
        self.assertIsNone(app.font.glyphForId_("nothing"))

    def test_decomposing_and_inherited_anchors(self):
        layer = self.layer("B")
        layer.components[0].transform = (-1, 0, 0, 1, 600, 0)
        copy = layer.copyDecomposedLayer()
        self.assertEqual((len(copy.components), len(copy.paths)), (0, 1))
        self.assertEqual(copy.bounds.origin.x, 100)
        # Mirrored, and still running the same way round.
        self.assertEqual(copy.paths[0].direction, self.layer().paths[0].direction)
        self.assertEqual(len(layer.components), 1)
        self.assertEqual([(a.name, a.x, a.y) for a in layer.anchorsTraversingComponents()], [("top", 300, 700)])
        self.assertEqual(layer.components[0].componentLayer.width, 600)
        layer.components[0].setAnchor_("top_viet")
        self.assertEqual(self.raw(1)["shapes"][0]["anchor"], "top_viet")

    def test_style_links_zones_pictures_and_smart_axes(self):
        self.data["instances"] = [{"name": "Bold Italic"}]
        instance = self.font.instances[0]
        instance.isBold = True
        instance.linkStyle = "Regular"
        self.assertEqual(self.data["instances"][0]["styleLink"], {"bold": True, "italic": False, "base": "Regular"})
        instance.isBold, instance.linkStyle = False, ""
        self.assertNotIn("styleLink", self.data["instances"][0])

        self.data["masters"][0]["alignmentZones"] = [{"position": 700.0, "size": 12.0}]
        zones = self.font.masters[0].alignmentZones
        self.assertEqual([(z.position, z.size) for z in zones], [(700, 12)])

        layer = self.layer()
        self.assertIsNone(layer.backgroundImage)
        layer.backgroundImage = GlyphsApp.GSBackgroundImage("a.png")
        layer.backgroundImage.scale = 2
        layer.backgroundImage.position = (10, 20)
        self.assertEqual(self.raw()["image"], {"path": "a.png", "x": 10, "y": 20, "scaleX": 2, "scaleY": 2})
        layer.backgroundImage = None
        self.assertNotIn("image", self.raw())

        self.data["glyphs"][0]["smartAxes"] = [{"name": "Height", "min": 0.0, "max": 100.0}]
        axis = self.font.glyphs["A"].smartComponentAxes[0]
        self.assertEqual((axis.name, axis.bottomValue, axis.topValue), ("Height", 0, 100))
        with self.assertRaises(ValueError):
            self.layer("B").copyDecomposedLayer()

    def test_anchors_by_name(self):
        layer = self.layer()
        self.assertIsNone(layer.anchors["bottom"])
        layer.anchors["bottom"] = GSAnchor(position=(300, 0))
        layer.anchors.append(GSAnchor("ogonek", (500, 0)))
        del layer.anchors["top"]
        self.assertEqual([a.name for a in layer.anchors], ["bottom", "ogonek"])

    def test_glyphs_new_glyphs_and_info(self):
        self.assertEqual(self.font.glyphs["A"].category, "Letter")
        self.assertIsNone(self.font.glyphs["missing"])
        glyph = GSGlyph("C")
        self.font.glyphs.append(glyph)
        self.font.glyphs["C"].export = False
        self.font.glyphs["C"].leftKerningGroup = "O"
        self.assertEqual(self.data["glyphs"][2]["leftGroup"], "O")
        self.assertEqual(self.data["glyphs"][2]["layers"][0]["masterId"], "m01")

    def test_kerning_uses_groups(self):
        self.font.setKerningForPair("m01", "@MMK_L_A", "B", -40)
        self.assertEqual(self.data["kerning"]["m01"], [{"left": "@A", "right": "B", "value": -40}])
        self.assertEqual(self.font.kerningForPair("m01", "@MMK_L_A", "B"), -40)
        self.assertEqual(self.font.kerning["m01"]["@MMK_L_A"]["B"], -40)
        self.font.removeKerningForPair("m01", "@MMK_L_A", "B")
        self.assertIsNone(self.font.kerningForPair("m01", "@MMK_L_A", "B"))

    def test_right_to_left_kerning_has_its_own_table(self):
        self.font.setKerningForPair("m01", "A", "B", -10, GlyphsApp.GSRTL)
        self.assertEqual(self.data["kerningRtl"]["m01"][0]["value"], -10)
        self.assertNotIn("kerning", self.data)

    def test_parameters_and_master(self):
        self.font.customParameters["useTypoMetrics"] = 1
        self.assertEqual(self.font.customParameters["useTypoMetrics"], "1")
        self.assertEqual(self.font.masters[0].xHeight, 500)

    def test_true_and_false_parameters_are_1_and_0(self):
        self.font.customParameters["isFixedPitch"] = False
        self.assertEqual(self.data["info"]["customParameters"], [{"name": "isFixedPitch", "value": "0"}])
        self.font.customParameters["isFixedPitch"] = True
        self.assertEqual(self.font.customParameters["isFixedPitch"], "1")

    def test_instances_can_be_added_and_removed(self):
        bold = GlyphsApp.GSInstance()
        bold.name = "Bold"
        self.font.instances.append(bold)
        self.font.instances.append(GlyphsApp.GSInstance())
        self.assertEqual([i["name"] for i in self.data["instances"]], ["Bold", "Regular"])
        self.font.instances.remove(self.font.instances[0])
        self.assertEqual(self.font.instances.pop().name, "Regular")
        self.assertEqual(self.data["instances"], [])

    def test_an_unset_default_is_none(self):
        self.assertIsNone(GlyphsApp.Glyphs.defaults["com.example.unset"])

    def test_a_character_finds_its_glyph(self):
        self.assertEqual(self.font.glyphs["A"].name, "A")
        self.data["glyphs"].append({"name": "Adieresis", "unicodes": ["00C4"], "layers": []})
        self.assertEqual(self.font.glyphs["\u00c4"].name, "Adieresis")

    def test_tabs_are_reported(self):
        self.assertEqual(self.font._opened(), [])
        tab = self.font.newTab()
        tab.layers.append(self.layer())
        tab.layers.append(GSControlLayer.newline())
        self.font.newTab("/B ")
        self.assertEqual(self.font._opened(), ["/A \n", "/B "])

    def test_postscript_hints_from_nodes(self):
        layer = self.layer()
        nodes = layer.paths[0].nodes
        hint = GlyphsApp.GSHint()
        hint.originNode, hint.targetNode = nodes[2], nodes[1]
        hint.type = GlyphsApp.STEM
        hint.horizontal = True  # set last, as scripts do
        layer.addHint_(hint)
        self.assertEqual(self.raw()["hints"], [{"horizontal": True, "position": 0, "width": 700}])
        self.assertEqual((hint.originNode, hint.targetNode), (nodes[0], nodes[2]))

        ghost = GlyphsApp.GSHint()
        ghost.originNode, ghost.type, ghost.horizontal = nodes[2], GlyphsApp.TOPGHOST, True
        layer.hints.append(ghost)
        self.assertEqual(self.raw()["hints"][1], {"horizontal": True, "position": 700, "width": 0, "ghostTop": True})
        self.assertEqual([h.type for h in layer.hints], [GlyphsApp.STEM, GlyphsApp.TOPGHOST])
        self.assertIsNone(layer.hints[1].targetNode)
        with self.assertRaisesRegex(ValueError, "between PostScript and TrueType"):
            layer.hints[0].type = GlyphsApp.TTSTEM
        del layer.hints[0]
        self.assertEqual(len(layer.hints), 1)

    def test_truetype_hints(self):
        layer = self.layer()
        nodes = layer.paths[0].nodes
        hint = GlyphsApp.GSHint()
        hint.type, hint.originNode, hint.targetNode = GlyphsApp.TTSTEM, nodes[0], nodes[1]
        layer.hints.append(hint)
        self.assertEqual(self.raw()["ttHints"], [{"kind": "stem", "horizontal": False, "origin": [0, 0], "target": [0, 1]}])
        self.assertEqual((layer.hints[0].type, layer.hints[0].stem), (GlyphsApp.TTSTEM, -2))
        for h in layer.hints:
            h.setStem_(-1)
        hint.options = GlyphsApp.TTROUNDUP | GlyphsApp.TRIPLE
        saved = self.raw()["ttHints"][0]
        self.assertEqual((saved["stem"], saved["rounding"], saved["triple"]), (-1, "roundUp", True))
        self.assertEqual(layer.hints[0].targetNode, nodes[1])

        # A copy keeps the places of its nodes, so it lands on another layer's.
        data = {"shapes": [dict(self.raw()["shapes"][0])]}
        other = GlyphsApp.GSLayer(data)
        other.hints = [h.copy() for h in layer.hints]
        self.assertEqual(data["ttHints"], [saved])
        # A layer without those points refuses the copy, and keeps its own hints.
        bare = GlyphsApp.GSLayer({"shapes": []})
        with self.assertRaisesRegex(ValueError, "doesn't have the points"):
            bare.hints.append(layer.hints[0].copy())
        with self.assertRaisesRegex(ValueError, "doesn't have the points"):
            bare.hints = layer.hints
        self.assertEqual(len(bare.hints), 0)

        layer.hints = None
        self.assertNotIn("ttHints", self.raw())

    def test_hints_need_nodes_of_their_layer(self):
        hint = GlyphsApp.GSHint()
        with self.assertRaisesRegex(ValueError, "originNode"):
            self.layer().hints.append(hint)
        hint.type, hint.originNode = GlyphsApp.TTSNAP, GSNode((0, 0))
        with self.assertRaisesRegex(ValueError, "not on this layer"):
            self.layer().hints.append(hint)
        hint.type = GlyphsApp.GSLINE
        with self.assertRaisesRegex(ValueError, "kind of hint"):
            self.layer().hints.append(hint)

    CODE = ("@Figures = [ zero one two\n];\n\n# Prefix: Languagesystems\nlanguagesystem DFLT dflt;\n\n"
            "# Prefix: Lookups\nlookup TEST {\n  sub a by a.alt;\n} TEST;\n\n"
            "feature liga {\n# automatic\nsub f i by f_i; # a } in a comment\n} liga;\n\n"
            "feature salt {\n  sub a by a.alt;\n} salt;\n")

    def test_feature_code_reads_as_glyphs_objects(self):
        self.data["features"] = self.CODE
        font = self.font
        self.assertEqual([(c.name, c.code) for c in font.classes], [("Figures", "zero one two")])
        self.assertEqual([p.name for p in font.featurePrefixes], ["Languagesystems", "Lookups"])
        self.assertEqual([f.name for f in font.features], ["liga", "salt"])
        liga = font.features["liga"]
        self.assertEqual((liga.automatic, liga.code), (True, "sub f i by f_i; # a } in a comment"))
        self.assertIn("lookup TEST {", font.featurePrefixes["Lookups"].code)
        self.assertIsNone(font.features["none"])

    def test_changing_feature_code_leaves_the_rest_alone(self):
        self.data["features"] = self.CODE
        font = self.font
        font.features["salt"].code = "sub b by b.alt;"
        self.assertEqual(self.data["features"], self.CODE.replace("\n  sub a by a.alt;\n} salt", "\nsub b by b.alt;\n} salt"))
        font.features["liga"].code = "sub f l by f_l;"
        self.assertIn("feature liga {\n# automatic\nsub f l by f_l;\n} liga;", self.data["features"])
        font.featurePrefixes["Languagesystems"].code += "\nlanguagesystem latn dflt;"
        self.assertIn("dflt;\nlanguagesystem latn dflt;\n\n# Prefix: Lookups", self.data["features"])

    def test_adding_and_removing_feature_code(self):
        font = self.font
        font.features.append(GlyphsApp.GSFeature("ss01", "sub a by a.alt;"))
        font.classes.append(GlyphsApp.GSClass("Upper", "A B"))
        font.featurePrefixes.append(GlyphsApp.GSFeaturePrefix("Lookups", "lookup X {\n} X;"))
        self.assertEqual(self.data["features"], "@Upper = [ A B ];\n\n# Prefix: Lookups\nlookup X {\n} X;\n\n"
                         "feature ss01 {\nsub a by a.alt;\n} ss01;\n")
        again = GlyphsApp._parse(self.data["features"])
        self.assertEqual([s.kind for s in again if s.kind != "text"], ["class", "prefix", "feature"])
        del font.features["ss01"]
        font.classes.remove(font.classes[0])
        self.assertEqual(self.data["features"], "# Prefix: Lookups\nlookup X {\n} X;\n\n")
        font.featurePrefixes = []
        self.assertEqual(self.data["features"], "")

    def test_loose_code_is_one_prefix(self):
        self.data["features"] = "languagesystem DFLT dflt;\nfeature kern {\n} kern;\n"
        self.assertEqual([p.name for p in self.font.featurePrefixes], ["Prefix"])
        self.assertEqual(self.font.featurePrefixes[0].code, "languagesystem DFLT dflt;")

    def test_renaming_the_unnamed_prefix_gives_it_a_header(self):
        self.data["features"] = "feature kern {\n} kern; languagesystem DFLT dflt;\n"
        self.font.featurePrefixes["Prefix"].name = "Languages"
        self.assertEqual(self.data["features"],
                         "feature kern {\n} kern; \n# Prefix: Languages\nlanguagesystem DFLT dflt;\n")
        self.assertEqual([p.name for p in self.font.featurePrefixes], ["Languages"])

    def test_deleting_a_range_of_feature_code(self):
        self.data["features"] = self.CODE
        del self.font.features[0:2]
        self.assertEqual(len(self.font.features), 0)
        self.assertEqual([p.name for p in self.font.featurePrefixes], ["Languagesystems", "Lookups"])

    def test_unsupported_names_say_so(self):
        for action in (lambda: self.layer().removeOverlap(), lambda: setattr(self.layer(), "vertWidth", 5)):
            with self.assertRaisesRegex(AttributeError, "Kernest does not support"):
                action()


class RunnerTests(unittest.TestCase):
    def run_code(self, code, path=None):
        request = {"kind": "macro", "font": fixture(), "selection": {"masterId": "m01", "glyphs": ["A"]}, "code": code,
                   "path": path}
        out = subprocess.run([sys.executable, "-u", "-m", "kernest"], input=json.dumps(request), capture_output=True,
                             text=True, cwd=PKG_DIR, env={**os.environ, "PYTHONPATH": PKG_DIR})
        return json.loads(out.stdout.strip().splitlines()[-1])

    def test_a_glyphs_script_runs(self):
        result = self.run_code("from GlyphsApp import *\nfor layer in Glyphs.font.selectedLayers:\n    layer.LSB += 10\nGlyphs.font.newTab('/A ')\n")
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["font"]["glyphs"][0]["layers"][0]["width"], 610)
        self.assertEqual(result["tabs"], ["/A "])

    def test_a_script_imports_what_lies_beside_it(self):
        with tempfile.TemporaryDirectory() as folder:
            with open(os.path.join(folder, "helper_475.py"), "w", encoding="utf-8") as fh:
                fh.write("WIDTH = 432\n")
            script = os.path.join(folder, "use.py")
            with open(script, "w", encoding="utf-8") as fh:
                fh.write("import helper_475\nGlyphs.font.selectedLayers[0].width = helper_475.WIDTH\n")
            result = self.run_code(None, path=script)
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["font"]["glyphs"][0]["layers"][0]["width"], 432)

    def test_windows_and_macos_calls_are_explained(self):
        self.assertIn("vanilla, which only works on macOS", self.run_code("import vanilla\n")["error"])
        self.assertIn("macOS calls (AppKit)", self.run_code("from AppKit import NSPoint\n")["error"])


if __name__ == "__main__":
    unittest.main()
