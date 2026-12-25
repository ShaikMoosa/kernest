"""The part of Glyphs' ``GlyphsApp`` module that Kernest supports (SMO-475).

These classes are views over the same JSON model the ``kernest`` package edits, so
a run is still one undo step and nothing Kernest saves is lost. Anything Glyphs has
that is not here raises an error naming it, rather than doing nothing.

Settings windows (``vanilla``) and macOS calls (``AppKit``) are not available.
"""

from __future__ import annotations

import builtins
import copy as _copy
import math
import re

__all__ = [
    "Glyphs", "GSFont", "GSGlyph", "GSLayer", "GSPath", "GSNode", "GSComponent",
    "GSAnchor", "GSCustomParameter", "GSInstance", "GSControlLayer", "Message", "NSPoint",
    "GSBackgroundImage", "GSAlignmentZone", "GSSmartComponentAxis",
    "GSHint", "TOPGHOST", "STEM", "BOTTOMGHOST", "TTSNAP", "TTANCHOR", "TTSTEM", "TTSHIFT", "TTALIGN",
    "TTINTERPOLATE", "TTDIAGONAL", "TTDELTA", "TTROUND", "TTROUNDUP", "TTROUNDDOWN", "TTDONTROUND", "TRIPLE",
    "GSFeature", "GSFeaturePrefix", "GSClass",
    "GSNoCase", "GSUppercase", "GSLowercase", "GSSmallcaps", "GSMinor", "GSOtherCase",
    "distance", "addPoints", "subtractPoints",
    "GSLINE", "GSCURVE", "GSQCURVE", "GSOFFCURVE", "GSSMOOTH", "LINE", "CURVE",
    "QCURVE", "OFFCURVE", "GSLTR", "GSRTL", "GSVertical",
]

GSLINE = LINE = "line"
GSCURVE = CURVE = "curve"
GSQCURVE = QCURVE = "qcurve"
GSOFFCURVE = OFFCURVE = "offcurve"
GSSMOOTH = 100
GSNoCase, GSUppercase, GSLowercase, GSSmallcaps, GSMinor, GSOtherCase = range(6)
# Hint types and TrueType rounding options, numbered as Glyphs numbers them.
TOPGHOST, STEM, BOTTOMGHOST = -1, 0, 1
TTSNAP = TTANCHOR = 3
TTSTEM = 4
TTSHIFT = TTALIGN = 5
TTINTERPOLATE, TTDIAGONAL, TTDELTA = 6, 8, 9
TTROUND, TTROUNDUP, TTROUNDDOWN, TTDONTROUND, TRIPLE = 0, 1, 2, 4, 128
# Kernest's name for each case, in the order of those numbers.
_CASES = ("noCase", "upper", "lower", "smallCaps", "minor", "other")
# Kerning directions, and where Kernest keeps each one.
GSLTR, GSRTL, GSVertical = 0, 2, 4
_KERNING = {GSLTR: "kerning", GSRTL: "kerningRtl", GSVertical: "kerningVertical"}

_IDENTITY = [1, 0, 0, 1, 0, 0]


def _param(v):
    """A custom parameter's text. Kernest reads true and false as 1 and 0."""
    return str(int(v)) if isinstance(v, bool) else str(v)


def _clean(v):
    """Whole numbers stay integers, so the saved file reads as before."""
    f = float(v)
    return int(f) if f.is_integer() else f


class _Strict:
    """Refuses names Kernest doesn't have, so a script never half-works silently."""

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        raise AttributeError(f"Kernest does not support {type(self).__name__}.{name} yet.")

    def __setattr__(self, name, value):
        if not name.startswith("_") and not isinstance(getattr(type(self), name, None), property):
            raise AttributeError(f"Kernest does not support setting {type(self).__name__}.{name} yet.")
        object.__setattr__(self, name, value)


# ---- Geometry ----

class NSPoint:
    """A point with ``x`` and ``y``, standing in for macOS' NSPoint."""

    __slots__ = ("x", "y")

    def __init__(self, x=0, y=0):
        self.x, self.y = x, y

    def __iter__(self):
        return iter((self.x, self.y))

    def __eq__(self, other):
        return tuple(self) == tuple(other)

    def __repr__(self):
        return f"<NSPoint x={self.x} y={self.y}>"


class NSSize:
    __slots__ = ("width", "height")

    def __init__(self, width=0, height=0):
        self.width, self.height = width, height


class NSRect:
    __slots__ = ("origin", "size")

    def __init__(self, x=0, y=0, width=0, height=0):
        self.origin, self.size = NSPoint(x, y), NSSize(width, height)


def distance(a, b):
    (ax, ay), (bx, by) = a, b
    return math.hypot(bx - ax, by - ay)


def addPoints(a, b):
    (ax, ay), (bx, by) = a, b
    return NSPoint(ax + bx, ay + by)


def subtractPoints(a, b):
    (ax, ay), (bx, by) = a, b
    return NSPoint(ax - bx, ay - by)


def _apply(m, x, y):
    return m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]


def _compose(outer, inner):
    """The transform that applies ``inner``, then ``outer``."""
    x, y = _apply(outer, inner[4], inner[5])
    return [
        outer[0] * inner[0] + outer[2] * inner[1], outer[1] * inner[0] + outer[3] * inner[1],
        outer[0] * inner[2] + outer[2] * inner[3], outer[1] * inner[2] + outer[3] * inner[3], x, y,
    ]


def _cubic(p0, p1, p2, p3):
    """The extreme values of one coordinate of a cubic segment."""
    out = [p0, p3]
    a = -p0 + 3 * p1 - 3 * p2 + p3
    b = 2 * (p0 - 2 * p1 + p2)
    c = p1 - p0
    if abs(a) < 1e-9:
        roots = [-c / b] if abs(b) > 1e-9 else []
    else:
        d = b * b - 4 * a * c
        roots = [(-b + s * math.sqrt(d)) / (2 * a) for s in (1, -1)] if d >= 0 else []
    for t in roots:
        if 0 < t < 1:
            u = 1 - t
            out.append(u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3)
    return out


def _outline_points(nodes, closed, matrix):
    """Points whose bounding box is the outline's: on-curve points and curve extremes."""
    pts = []
    for raw in nodes:
        parts = raw.split()
        x, y = _apply(matrix, float(parts[0]), float(parts[1]))
        pts.append((x, y, parts[2] if len(parts) > 2 else "line"))
    on = [i for i, p in enumerate(pts) if p[2] != "offcurve"]
    if not on:
        return [(p[0], p[1]) for p in pts]
    n = len(pts)
    start = on[0]
    order = [pts[(start + i) % n] for i in range(n)] + [pts[start]] if closed else pts[start:]
    out, prev, off = [(order[0][0], order[0][1])], order[0], []
    for p in order[1:]:
        if p[2] == "offcurve":
            off.append(p)
            continue
        if p[2] == "curve" and len(off) == 2:
            xs = _cubic(prev[0], off[0][0], off[1][0], p[0])
            ys = _cubic(prev[1], off[0][1], off[1][1], p[1])
            out += [(x, prev[1]) for x in xs] + [(prev[0], y) for y in ys]
        else:
            # Quadratic runs: each off-curve becomes the matching cubic.
            a = prev
            for i, q in enumerate(off):
                b = p if i == len(off) - 1 else ((q[0] + off[i + 1][0]) / 2, (q[1] + off[i + 1][1]) / 2)
                xs = _cubic(a[0], a[0] + 2 / 3 * (q[0] - a[0]), b[0] + 2 / 3 * (q[0] - b[0]), b[0])
                ys = _cubic(a[1], a[1] + 2 / 3 * (q[1] - a[1]), b[1] + 2 / 3 * (q[1] - b[1]), b[1])
                out += [(x, a[1]) for x in xs] + [(a[0], y) for y in ys]
                a = b
        out.append((p[0], p[1]))
        prev, off = p, []
    return out


def _rect(points):
    if not points:
        return NSRect()
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return NSRect(_clean(min(xs)), _clean(min(ys)), _clean(max(xs) - min(xs)), _clean(max(ys) - min(ys)))


# ---- Lists ----

class _Proxy:
    """A live list over a list of raw dicts (or strings) in the model."""

    def __init__(self, raw, wrap, unwrap, keep=lambda item: True, name_of=None):
        self._raw, self._wrap, self._unwrap, self._keep, self._name_of = raw, wrap, unwrap, keep, name_of

    def _indices(self):
        return [i for i, item in enumerate(self._raw) if self._keep(item)]

    def __len__(self):
        return len(self._indices())

    def __iter__(self):
        for i in self._indices():
            yield self._wrap(self._raw[i])

    def __bool__(self):
        return len(self) > 0

    def __getitem__(self, key):
        if isinstance(key, str) and self._name_of:
            for item in self:
                if self._name_of(item) == key:
                    return item
            return None
        if isinstance(key, slice):
            return [self._wrap(self._raw[i]) for i in self._indices()[key]]
        return self._wrap(self._raw[self._indices()[key]])

    def __setitem__(self, i, value):
        self._raw[self._indices()[i]] = self._unwrap(value)

    def __delitem__(self, key):
        if isinstance(key, str):
            key = [self._name_of(x) for x in self].index(key)
        del self._raw[self._indices()[key]]

    def append(self, value):
        self._raw.append(self._unwrap(value))

    def extend(self, values):
        for v in values:
            self.append(v)

    def insert(self, i, value):
        at = self._indices()
        self._raw.insert(at[i] if i < len(at) else len(self._raw), self._unwrap(value))

    def pop(self, i=-1):
        item = self[i]
        del self[i]
        return item

    def clear(self):
        for i in reversed(self._indices()):
            del self._raw[i]

    def remove(self, value):
        data = value._d
        for i, item in enumerate(self._raw):
            if item is data:
                del self._raw[i]
                return
        raise ValueError("That item is not in the list.")

    def index(self, value):
        for n, i in enumerate(self._indices()):
            if self._raw[i] is value._d:
                return n
        raise ValueError("That item is not in the list.")


# ---- Outlines ----

class GSNode(_Strict):
    def __init__(self, position=(0, 0), type=LINE, smooth=False, _home=None):
        x, y = position
        # A node in a path is a string in the path's list; a new one holds its own.
        self._home = _home or ([f"{_clean(x)} {_clean(y)} {type}" + (" smooth" if smooth else "")], 0)

    def _read(self):
        raw, i = self._home
        p = raw[i].split()
        return float(p[0]), float(p[1]), p[2] if len(p) > 2 else "line", p[3:]

    def _write(self, x, y, kind, flags):
        raw, i = self._home
        raw[i] = " ".join([str(_clean(x)), str(_clean(y)), kind, *flags])

    @property
    def position(self):
        x, y, _, _ = self._read()
        return NSPoint(_clean(x), _clean(y))

    @position.setter
    def position(self, v):
        _, _, k, f = self._read()
        x, y = v
        self._write(x, y, k, f)

    @property
    def x(self):
        return self.position.x

    @x.setter
    def x(self, v):
        self.position = (v, self.y)

    @property
    def y(self):
        return self.position.y

    @y.setter
    def y(self, v):
        self.position = (self.x, v)

    @property
    def type(self):
        return self._read()[2]

    @type.setter
    def type(self, v):
        x, y, _, f = self._read()
        self._write(x, y, v, f)

    @property
    def smooth(self):
        return "smooth" in self._read()[3]

    @smooth.setter
    def smooth(self, v):
        x, y, k, f = self._read()
        self._write(x, y, k, (["smooth"] + (["g2"] if "g2" in f else [])) if v else [])

    @property
    def connection(self):
        return GSSMOOTH if self.smooth else 0

    @connection.setter
    def connection(self, v):
        self.smooth = v == GSSMOOTH

    def __eq__(self, other):
        # Two looks at the same node of a path are the same node.
        if not isinstance(other, GSNode):
            return NotImplemented
        return self._home[0] is other._home[0] and self._home[1] == other._home[1]

    def __hash__(self):
        return hash((id(self._home[0]), self._home[1]))

    def __repr__(self):
        x, y, k, _ = self._read()
        return f"<GSNode {_clean(x)} {_clean(y)} {k}>"


class _Nodes:
    def __init__(self, raw):
        self._raw = raw

    def __len__(self):
        return len(self._raw)

    def __getitem__(self, i):
        if isinstance(i, slice):
            return [self[j] for j in range(*i.indices(len(self._raw)))]
        if not -len(self._raw) <= i < len(self._raw):
            raise IndexError(i)
        return GSNode(_home=(self._raw, i % len(self._raw)))

    def __iter__(self):
        for i in range(len(self._raw)):
            yield GSNode(_home=(self._raw, i))

    def _string(self, node):
        raw, i = node._home
        return raw[i]

    def append(self, node):
        self._raw.append(self._string(node))

    def insert(self, i, node):
        self._raw.insert(i, self._string(node))

    def __setitem__(self, i, node):
        self._raw[i] = self._string(node)

    def __delitem__(self, i):
        del self._raw[i]


class GSPath(_Strict):
    def __init__(self, _data=None):
        self._d = _data if _data is not None else {"type": "path", "closed": False, "nodes": []}

    @property
    def nodes(self):
        return _Nodes(self._d.setdefault("nodes", []))

    @nodes.setter
    def nodes(self, values):
        self._d["nodes"] = [n._home[0][n._home[1]] for n in list(values)]

    @property
    def closed(self):
        return self._d.get("closed", True)

    @closed.setter
    def closed(self, v):
        self._d["closed"] = bool(v)

    @property
    def bounds(self):
        return _rect(_outline_points(self._d.get("nodes", []), self.closed, _IDENTITY))

    @property
    def area(self):
        pts = [tuple(n.position) for n in self.nodes]
        return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1])) / 2

    @property
    def direction(self):
        """-1 counter-clockwise, 1 clockwise, as Glyphs has it."""
        return -1 if self.area > 0 else 1

    def reverse(self):
        # Each segment keeps its kind, which belongs to the node it ends on.
        nodes = [n.split() for n in self._d.get("nodes", [])]
        kinds = [p[2] if len(p) > 2 else "line" for p in nodes]
        on = [i for i, k in enumerate(kinds) if k != "offcurve"]
        new_kind = {node: kinds[on[(n + 1) % len(on)]] for n, node in enumerate(on)}
        for i, k in new_kind.items():
            nodes[i] = nodes[i][:2] + [k] + nodes[i][3:]
        self._d["nodes"] = [" ".join(p) for p in reversed(nodes)]

    def applyTransform(self, matrix):
        for n in self.nodes:
            n.position = _apply(matrix, n.x, n.y)

    def copy(self):
        return GSPath(_copy.deepcopy(self._d))


class GSComponent(_Strict):
    def __init__(self, base="", offset=(0, 0), _data=None, _font=None, _master=None):
        if _data is None:
            name = base.name if isinstance(base, GSGlyph) else base
            _data = {"type": "component", "base": name, "transform": [1, 0, 0, 1, offset[0], offset[1]]}
        self._d, self._font, self._master = _data, _font, _master

    def _matrix(self):
        return list(self._d.get("transform", _IDENTITY))

    @property
    def componentName(self):
        return self._d["base"]

    @componentName.setter
    def componentName(self, v):
        self._d["base"] = v

    name = componentName

    @property
    def anchor(self):
        """The anchor it attaches to, when that isn't the plain one."""
        return self._d.get("anchor")

    @anchor.setter
    def anchor(self, v):
        if v:
            self._d["anchor"] = v
        else:
            self._d.pop("anchor", None)

    def setAnchor_(self, name):
        self.anchor = name

    @property
    def componentLayer(self):
        """The layer of the base glyph that this component draws."""
        glyph = self.component
        if glyph is None or self._master is None:
            return None
        if self._d.get("smart") or glyph._d.get("smartAxes"):
            raise ValueError("Kernest does not support componentLayer of a smart component yet.")
        return glyph.layers[self._master]

    @property
    def component(self):
        return self._font.glyphs[self._d["base"]] if self._font else None

    @property
    def transform(self):
        return tuple(self._matrix())

    @transform.setter
    def transform(self, v):
        self._d["transform"] = [_clean(n) for n in v]

    @property
    def position(self):
        m = self._matrix()
        return NSPoint(_clean(m[4]), _clean(m[5]))

    @position.setter
    def position(self, v):
        x, y = v
        self.transform = self._matrix()[:4] + [x, y]

    @property
    def automaticAlignment(self):
        return self._d.get("align", True)

    @automaticAlignment.setter
    def automaticAlignment(self, v):
        if v:
            self._d.pop("align", None)
        else:
            self._d["align"] = False

    def applyTransform(self, m):
        self.transform = _compose(m, self._matrix())

    def copy(self):
        return GSComponent(_data=_copy.deepcopy(self._d), _font=self._font, _master=self._master)


class GSAnchor(_Strict):
    def __init__(self, name="", position=(0, 0), _data=None):
        self._d = _data if _data is not None else {"name": name, "x": position[0], "y": position[1]}

    @property
    def name(self):
        return self._d["name"]

    @name.setter
    def name(self, v):
        self._d["name"] = v

    @property
    def position(self):
        return NSPoint(self._d["x"], self._d["y"])

    @position.setter
    def position(self, v):
        x, y = v
        self._d["x"], self._d["y"] = _clean(x), _clean(y)

    @property
    def x(self):
        return self._d["x"]

    @x.setter
    def x(self, v):
        self._d["x"] = _clean(v)

    @property
    def y(self):
        return self._d["y"]

    @y.setter
    def y(self, v):
        self._d["y"] = _clean(v)


class _Anchors(_Proxy):
    """Anchors are looked up by name, and can be set by name."""

    def __setitem__(self, key, anchor):
        if isinstance(key, str):
            anchor.name = key
            for i, a in enumerate(self._raw):
                if a["name"] == key:
                    self._raw[i] = anchor._d
                    return
            self._raw.append(anchor._d)
        else:
            super().__setitem__(key, anchor)


class GSCustomParameter(_Strict):
    def __init__(self, name="", value="", _data=None):
        self._d = _data if _data is not None else {"name": name, "value": _param(value)}

    @property
    def name(self):
        return self._d["name"]

    @property
    def value(self):
        return self._d.get("value", "")

    @value.setter
    def value(self, v):
        self._d["value"] = _param(v)

    @property
    def active(self):
        return not self._d.get("disabled", False)


class _Parameters:
    """``customParameters``: by name gives the value, iterating gives the entries."""

    def __init__(self, owner):
        self._o = owner

    def _raw(self):
        return self._o.setdefault("customParameters", [])

    def __getitem__(self, key):
        if isinstance(key, str):
            return next((p.get("value") for p in self._o.get("customParameters", []) if p["name"] == key), None)
        return GSCustomParameter(_data=self._o.get("customParameters", [])[key])

    def __setitem__(self, name, value):
        for p in self._raw():
            if p["name"] == name:
                p["value"] = _param(value)
                return
        self._raw().append({"name": name, "value": _param(value)})

    def __delitem__(self, name):
        self._o["customParameters"] = [p for p in self._raw() if p["name"] != name]

    def __contains__(self, name):
        return any(p["name"] == name for p in self._o.get("customParameters", []))

    def __iter__(self):
        for p in self._o.get("customParameters", []):
            yield GSCustomParameter(_data=p)

    def __len__(self):
        return len(self._o.get("customParameters", []))

    def append(self, parameter):
        self._raw().append(parameter._d)


class GSBackgroundImage(_Strict):
    """A layer's picture. A scale of 1 draws one image point per font unit."""

    def __init__(self, path="", _data=None):
        self._d = _data if _data is not None else {"path": str(path), "x": 0, "y": 0}

    @property
    def path(self):
        return self._d["path"]

    @path.setter
    def path(self, v):
        self._d["path"] = str(v)

    def setImagePath_(self, path):
        self.path = path

    @property
    def position(self):
        return NSPoint(_clean(self._d["x"]), _clean(self._d["y"]))

    @position.setter
    def position(self, v):
        x, y = v
        self._d["x"], self._d["y"] = _clean(x), _clean(y)

    @property
    def scale(self):
        return NSPoint(_clean(self._d.get("scaleX", 1)), _clean(self._d.get("scaleY", 1)))

    @scale.setter
    def scale(self, v):
        x, y = (v, v) if isinstance(v, (int, float)) else v
        self._d["scaleX"], self._d["scaleY"] = _clean(x), _clean(y)

    @property
    def rotation(self):
        return self._d.get("angle", 0)

    @rotation.setter
    def rotation(self, v):
        self._d["angle"] = _clean(v)

    @property
    def locked(self):
        return self._d.get("locked", False)

    @locked.setter
    def locked(self, v):
        self._d["locked"] = bool(v)


class GSAlignmentZone(_Strict):
    """Read only, as ``GSFontMaster.alignmentZones`` is."""

    def __init__(self, position=0, size=0):
        self._position, self._size = position, size

    @property
    def position(self):
        return self._position

    @property
    def size(self):
        return self._size


class GSSmartComponentAxis(_Strict):
    """Read only: one of a smart glyph's own axes."""

    def __init__(self, data):
        self._d = data

    @property
    def name(self):
        return self._d["name"]

    id = name

    @property
    def bottomValue(self):
        return _clean(self._d["min"])

    @property
    def topValue(self):
        return _clean(self._d["max"])


# ---- Hints ----

# Kernest's kind of TrueType hint and its way of rounding, by Glyphs' number.
_TT_KINDS = {TTSNAP: "anchor", TTSTEM: "stem", TTSHIFT: "align", TTINTERPOLATE: "interpolate",
             TTDIAGONAL: "diagonal", TTDELTA: "delta"}
_ROUNDINGS = {TTROUND: "round", TTROUNDUP: "roundUp", TTROUNDDOWN: "roundDown", TTDONTROUND: "dontRound"}
_HINT_NODES = ("origin", "target", "other1", "other2")


def _paths(layer):
    return [s["nodes"] for s in layer._d.get("shapes", []) if s.get("type") == "path"]


def _hint_node(name):
    def get(self):
        state = self._state()
        ref = state.get(name)
        if ref is None or isinstance(ref, GSNode):
            return ref
        if self._layer is None:
            return None
        paths = _paths(self._layer)
        if isinstance(ref, list):
            path, node = ref
            found = path < len(paths) and node < len(paths[path])
            return GSNode(_home=(paths[path], node)) if found else None
        # A PostScript hint keeps an edge, not a node: the first node on it stands in.
        for raw in paths:
            for node in _Nodes(raw):
                if node.type != OFFCURVE and (node.y if state["horizontal"] else node.x) == ref:
                    return node
        return None

    return property(get, lambda self, v: self._change(name, v))


class GSHint(_Strict):
    """A PostScript stem or ghost hint, or a TrueType instruction.

    Kernest keeps a PostScript hint as a position and a width, so it stays where it
    is when its nodes move.
    """

    def __init__(self):
        self._pending = {"type": None, "horizontal": False, "options": TTROUND, "stem": -2}
        self._raw = self._layer = None
        self._truetype = False

    def _bind(self, raw, truetype, layer):
        self._raw, self._truetype, self._layer = raw, truetype, layer
        return self

    def _state(self):
        d = self._raw
        if d is None:
            return dict(self._pending)
        if not self._truetype:
            position, width = d["position"], d.get("width", 0)
            ghost = TOPGHOST if d.get("ghostTop") else BOTTOMGHOST
            return {
                "type": ghost if width == 0 else STEM, "horizontal": d["horizontal"],
                "origin": _clean(position), "target": None if width == 0 else _clean(position + width),
                "options": TTROUND, "stem": -2,
            }
        rounding = d.get("rounding", "round")
        state = {
            "type": next(k for k, v in _TT_KINDS.items() if v == d["kind"]),
            "horizontal": d.get("horizontal", False),
            "options": next((k for k, v in _ROUNDINGS.items() if v == rounding), TTDONTROUND)
            + (TRIPLE if d.get("triple") else 0),
            "stem": -2 if d.get("stem") is None else d["stem"],
            "rounding": rounding, "direction": d.get("direction"), "extra": d.get("extra"),
        }
        for name in _HINT_NODES:
            state[name] = list(d[name]) if d.get(name) is not None else None
        return state

    def _encode(self, state, layer):
        """The hint as Kernest's data for ``layer``, and whether it is TrueType."""
        kind, origin, target = state["type"], state.get("origin"), state.get("target")
        if origin is None:
            raise ValueError("A hint needs an originNode.")
        if kind in (None, TOPGHOST, STEM, BOTTOMGHOST):
            if state["options"] or state["stem"] != -2:
                raise ValueError("options and stem belong to TrueType hints.")
            if state.get("other1") is not None or state.get("other2") is not None:
                raise ValueError("A PostScript hint has no other nodes.")
            horizontal = state["horizontal"]

            def edge(ref):
                if isinstance(ref, GSNode):
                    return ref.y if horizontal else ref.x
                if isinstance(ref, list):
                    node = _paths(self._layer)[ref[0]]
                    return edge(GSNode(_home=(node, ref[1])))
                return ref

            start = edge(origin)
            data = {"horizontal": horizontal, "position": start, "width": 0}
            if target is None or kind in (TOPGHOST, BOTTOMGHOST):
                # With no side given, an edge above the origin is taken for a top.
                if kind == TOPGHOST or (kind != BOTTOMGHOST and start > 0):
                    data["ghostTop"] = True
            else:
                end = edge(target)
                if end == start:
                    raise ValueError("A stem hint needs two different edges.")
                data["position"], data["width"] = min(start, end), _clean(abs(end - start))
            return data, False
        if kind not in _TT_KINDS:
            raise ValueError("Kernest does not support this kind of hint yet.")
        data = {"kind": _TT_KINDS[kind], "horizontal": state["horizontal"]}
        for name in _HINT_NODES:
            ref = state.get(name)
            if isinstance(ref, GSNode):
                raw, index = ref._home
                path = next((i for i, p in enumerate(_paths(layer)) if p is raw), None)
                if path is None:
                    raise ValueError("The hint's node is not on this layer.")
                ref = [path, index]
            if isinstance(ref, list):
                data[name] = ref
            elif ref is not None:
                raise ValueError("A TrueType hint needs nodes.")
        options = state["options"]
        rounding = _ROUNDINGS.get(options & 7, "round")
        # "Round only in GDI ClearType" reads as "don't round", so keep it.
        if options & 7 == TTDONTROUND and state.get("rounding") == "gdiOnly":
            rounding = "gdiOnly"
        if rounding != "round":
            data["rounding"] = rounding
        if options & TRIPLE:
            data["triple"] = True
        if state["stem"] != -2:
            data["stem"] = state["stem"]
        for key in ("direction", "extra"):
            if state.get(key):
                data[key] = state[key]
        return data, True

    def _change(self, name, value):
        state = self._state()
        state[name] = value
        if self._raw is None:
            self._pending = state
            return
        if (state["type"] in _TT_KINDS) != self._truetype:
            raise ValueError("A hint can't change between PostScript and TrueType.")
        data, _ = self._encode(state, self._layer)
        self._raw.clear()
        self._raw.update(data)

    originNode = _hint_node("origin")
    targetNode = _hint_node("target")
    otherNode1 = _hint_node("other1")
    otherNode2 = _hint_node("other2")

    @property
    def type(self):
        kind = self._state()["type"]
        return STEM if kind is None else kind

    @type.setter
    def type(self, v):
        self._change("type", v)

    horizontal = property(lambda s: s._state()["horizontal"], lambda s, v: s._change("horizontal", bool(v)))
    options = property(lambda s: s._state()["options"], lambda s, v: s._change("options", int(v)))
    stem = property(lambda s: s._state()["stem"], lambda s, v: s._change("stem", int(v)))

    def setStem_(self, v):
        self.stem = v

    @property
    def parent(self):
        return self._layer

    def _placed(self, layer):
        """``_encode`` for a hint being added, whose points the layer must have."""
        data, truetype = self._encode(self._state(), layer)
        if truetype:
            paths = _paths(layer)
            for path, node in (data[n] for n in _HINT_NODES if n in data):
                if not (0 <= path < len(paths) and 0 <= node < len(paths[path])):
                    raise ValueError("The layer doesn't have the points this hint is attached to.")
        return data, truetype

    def copy(self):
        twin = GSHint()
        twin._pending, twin._layer = self._state(), self._layer
        return twin


class _Hints:
    """A layer's hints: the PostScript ones, then the TrueType ones."""

    def __init__(self, layer):
        self._layer = layer

    def _entries(self):
        d = self._layer._d
        return [(key, raw) for key in ("hints", "ttHints") for raw in d.get(key, [])]

    def _wrap(self, entry):
        return GSHint()._bind(entry[1], entry[0] == "ttHints", self._layer)

    def __len__(self):
        return len(self._entries())

    def __iter__(self):
        return (self._wrap(e) for e in self._entries())

    def __getitem__(self, i):
        if isinstance(i, slice):
            return [self._wrap(e) for e in self._entries()[i]]
        return self._wrap(self._entries()[i])

    def __delitem__(self, i):
        key, raw = self._entries()[i]
        rows = self._layer._d[key]
        del rows[next(at for at, row in enumerate(rows) if row is raw)]

    def append(self, hint):
        self._add(hint, *hint._placed(self._layer))

    def _add(self, hint, data, truetype):
        self._layer._d.setdefault("ttHints" if truetype else "hints", []).append(data)
        hint._bind(data, truetype, self._layer)

    def extend(self, hints):
        for hint in list(hints):
            self.append(hint)

    def remove(self, hint):
        for i, (_, raw) in enumerate(self._entries()):
            if raw is hint._raw:
                del self[i]
                return
        raise ValueError("That hint is not on this layer.")


# ---- Feature code ----

# Kernest keeps one text of feature code. It is read as Glyphs' classes, prefixes
# (the "# Prefix: name" sections) and features; what a script leaves alone is
# written back byte for byte.
_PREFIX_HEADER = "# Prefix: "
_AUTOMATIC = "# automatic\n"
_FEATURE = re.compile(r"feature\s+(\w+)\s*\{")
_CLASS = re.compile(r"@([\w.\-]+)\s*=\s*\[")
_SKIP = re.compile(r'#[^\n]*|"[^"\n]*"')
_SEGMENTS = {}


class _Segment:
    def __init__(self, kind, name="", body="", raw=None, header=True, gap="\n\n"):
        # ``raw`` is the text as read; ``None`` once the segment has been changed.
        self.kind, self.name, self.body, self.raw, self.header, self.gap = kind, name, body, raw, header, gap

    def render(self):
        if self.raw is not None:
            return self.raw
        if self.kind == "class":
            code = self.body
            auto = ""
            if code.startswith(_AUTOMATIC):
                auto, code = _AUTOMATIC, code[len(_AUTOMATIC):]
            return f"{auto}@{self.name} = [ {code}\n];" if "\n" in code else f"{auto}@{self.name} = [ {code} ];"
        if self.kind == "feature":
            return f"feature {self.name} {{\n{self.body}\n}} {self.name};"
        head = f"{_PREFIX_HEADER}{self.name}\n" if self.header else ""
        return head + self.body + self.gap


def _find(text, at, opening, closing):
    """The index of the bracket that closes the one before ``at``, or -1."""
    depth = 1
    while at < len(text):
        skip = _SKIP.match(text, at)
        if skip:
            at = skip.end()
            continue
        if text[at] == opening:
            depth += 1
        elif text[at] == closing:
            depth -= 1
            if not depth:
                return at
        at += 1
    return -1


def _prefix(text, name, header, start):
    body = text[start:]
    code = body.rstrip()
    return _Segment("prefix", name, code, text, header, body[len(code):])


def _parse(text):
    segments, loose, at, depth = [], 0, 0, 0
    prefix = None  # (name, where its header starts, where its code starts)

    def close(end):
        """Ends the prefix, or the unnamed code, that runs up to ``end``."""
        nonlocal prefix, loose
        if prefix:
            name, start, code = prefix
            segments.append(_prefix(text[start:end], name, True, code - start))
            prefix = None
        elif loose < end:
            chunk = text[loose:end]
            if chunk.strip():
                lead = chunk[: len(chunk) - len(chunk.lstrip())]
                if lead:
                    segments.append(_Segment("text", raw=lead))
                segments.append(_prefix(chunk[len(lead):], "Prefix", False, 0))
            else:
                segments.append(_Segment("text", raw=chunk))
        loose = end

    while at < len(text):
        line_start = at == 0 or text[at - 1] == "\n"
        if depth == 0 and line_start and text.startswith(_PREFIX_HEADER, at):
            end = text.find("\n", at)
            end = len(text) if end < 0 else end + 1
            close(at)
            prefix = (text[at + len(_PREFIX_HEADER):end].strip(), at, end)
            at = loose = end
            continue
        skip = _SKIP.match(text, at)
        if skip:
            at = skip.end()
            continue
        boundary = at == 0 or text[at - 1].isspace() or text[at - 1] == ";"
        feature = depth == 0 and boundary and _FEATURE.match(text, at)
        if feature:
            brace = _find(text, feature.end(), "{", "}")
            if brace >= 0:
                tag = feature[1]
                tail = re.compile(r"\s*" + re.escape(tag) + r"\s*;").match(text, brace + 1)
                end = tail.end() if tail else brace + 1
                close(at)
                segments.append(_Segment("feature", tag, text[feature.end():brace].strip(), text[at:end]))
                at = loose = end
                continue
        cls = depth == 0 and not prefix and boundary and _CLASS.match(text, at)
        if cls:
            bracket = _find(text, cls.end(), "[", "]")
            tail = bracket >= 0 and re.compile(r"\s*;").match(text, bracket + 1)
            if tail:
                start, body = at, text[cls.end():bracket].strip()
                if text[loose:at].endswith(_AUTOMATIC):
                    start, body = at - len(_AUTOMATIC), _AUTOMATIC + body
                close(start)
                segments.append(_Segment("class", cls[1], body, text[start:tail.end()]))
                at = loose = tail.end()
                continue
        depth += {"{": 1, "}": -1}.get(text[at], 0)
        at += 1
    close(len(text))
    return segments


def _segments(font):
    text = font.get("features") or ""
    entry = _SEGMENTS.get(id(font))
    if not entry or entry[0] != text:
        entry = _SEGMENTS[id(font)] = [text, _parse(text)]
    return entry[1]


def _write(font, segments):
    text = "".join(s.render() for s in segments)
    font["features"] = text
    _SEGMENTS[id(font)] = [text, segments]


class _Code(_Strict):
    """A class, a prefix or a feature."""

    _kind = None

    def __init__(self, name="", code=""):
        self._font, self._seg = None, _Segment(self._kind, str(name), str(code).strip())

    @classmethod
    def _bound(cls, font, segment):
        item = cls()
        item._font, item._seg = font, segment
        return item

    def _set(self, name, body):
        if self._font is not None:
            segments = _segments(self._font)
            if self._seg not in segments:
                raise ValueError("This code is no longer in the font.")
            # The unnamed code gets its "# Prefix:" line once it is renamed.
            if self._seg.kind == "prefix" and not self._seg.header and name != self._seg.name:
                self._seg.header = True
                at = segments.index(self._seg)
                before = "".join(s.render() for s in segments[:at])
                if before and not before.endswith("\n"):
                    segments.insert(at, _Segment("text", raw="\n"))
        self._seg.name, self._seg.body, self._seg.raw = name, body, None
        if self._font is not None:
            _write(self._font, segments)

    @property
    def name(self):
        return self._seg.name

    @name.setter
    def name(self, v):
        self._set(str(v), self._seg.body)

    @property
    def code(self):
        body = self._seg.body
        return body[len(_AUTOMATIC):] if body.startswith(_AUTOMATIC) else body

    @code.setter
    def code(self, v):
        self._set(self.name, (_AUTOMATIC if self.automatic else "") + str(v).strip())

    @property
    def automatic(self):
        return self._seg.body.startswith(_AUTOMATIC) or self._seg.body == _AUTOMATIC.strip()

    @automatic.setter
    def automatic(self, v):
        self._set(self.name, (_AUTOMATIC if v else "") + self.code)

    def __repr__(self):
        return f"<{type(self).__name__} {self.name}>"


class GSClass(_Code):
    _kind = "class"


class GSFeaturePrefix(_Code):
    _kind = "prefix"


class GSFeature(_Code):
    _kind = "feature"


class _CodeList:
    """The font's classes, prefixes or features, by place or by name."""

    def __init__(self, font, cls):
        self._font, self._cls = font, cls

    def _rows(self):
        return [s for s in _segments(self._font) if s.kind == self._cls._kind]

    def __len__(self):
        return len(self._rows())

    def __iter__(self):
        return (self._cls._bound(self._font, s) for s in self._rows())

    def __getitem__(self, key):
        if isinstance(key, str):
            return next((x for x in self if x.name == key), None)
        if isinstance(key, slice):
            return [self._cls._bound(self._font, s) for s in self._rows()[key]]
        return self._cls._bound(self._font, self._rows()[key])

    def __delitem__(self, key):
        if isinstance(key, slice):
            for item in self[key]:
                self._drop(item)
            return
        item = self[key]
        if item is None:
            raise KeyError(key)
        self._drop(item)

    def _drop(self, item):
        segments = list(_segments(self._font))
        at = segments.index(item._seg)
        # The blank lines after it go too.
        end = at + 2 if at + 1 < len(segments) and segments[at + 1].kind == "text" else at + 1
        del segments[at:end]
        _write(self._font, segments)

    def remove(self, item):
        del self[self._rows().index(item._seg)]

    def append(self, item):
        if not isinstance(item, self._cls):
            raise TypeError(f"Only a {self._cls.__name__} goes here.")
        if not item.name:
            raise ValueError("Feature code needs a name.")
        if item._font is not None:
            item = self._cls(item.name, item._seg.body)
        segments = list(_segments(self._font))
        kind = self._cls._kind
        # After the last of its kind; else classes lead and prefixes stay above the features.
        same = [i for i, s in enumerate(segments) if s.kind == kind]
        if same:
            at = same[-1] + 1
        elif kind == "class":
            at = 0
        elif kind == "prefix":
            at = next((i for i, s in enumerate(segments) if s.kind == "feature"), len(segments))
        else:
            at = len(segments)
        seg = item._seg
        seg.header, seg.gap, seg.raw = True, "", None
        before = "".join(s.render() for s in segments[:at])
        lead = "" if not before or before.endswith("\n\n") else "\n" if before.endswith("\n") else "\n\n"
        after = "".join(s.render() for s in segments[at:])
        trail = "\n" if not after else "" if after.startswith("\n\n") else "\n" if after.startswith("\n") else "\n\n"
        new = [seg, _Segment("text", raw=trail)]
        if lead:
            new.insert(0, _Segment("text", raw=lead))
        segments[at:at] = new
        _write(self._font, segments)
        item._font = self._font

    def extend(self, items):
        for item in list(items):
            self.append(item)

    def _replace(self, items):
        items = [self._cls(x.name, x._seg.body) for x in items]
        while len(self):
            del self[0]
        self.extend(items)


def _code_list(cls):
    return property(lambda self: _CodeList(self._d, cls),
                    lambda self, v: _CodeList(self._d, cls)._replace(list(v or [])))


# ---- Layers and glyphs ----

class GSLayer(_Strict):
    def __init__(self, _data=None, _glyph=None):
        self._d = _data if _data is not None else {"masterId": "", "width": 600, "shapes": []}
        self._glyph = _glyph

    def _font(self):
        return self._glyph._font if self._glyph else None

    # Identity
    @property
    def parent(self):
        return self._glyph

    @property
    def layerId(self):
        return self._d.get("id") or self._d.get("masterId")

    @property
    def associatedMasterId(self):
        return self._d.get("masterId")

    @property
    def master(self):
        return self._font().masters[self.associatedMasterId]

    associatedFontMaster = master

    @property
    def isMasterLayer(self):
        return not self._d.get("id")

    @property
    def isSpecialLayer(self):
        return any(self._d.get(k) for k in ("location", "bracket", "color", "smart"))

    @property
    def name(self):
        if self.isMasterLayer:
            return self.master.name if self._font() else ""
        return self._d.get("backup") or self.layerId

    # Metrics
    @property
    def width(self):
        return self._d.get("width", 0)

    @width.setter
    def width(self, v):
        self._d["width"] = _clean(v)

    def _points(self, seen=()):
        pts = []
        font = self._font()
        for s in self._d.get("shapes", []):
            if s.get("type") == "path":
                pts += _outline_points(s.get("nodes", []), s.get("closed", True), _IDENTITY)
                continue
            base = s.get("base")
            glyph = font.glyphs[base] if font and base not in seen else None
            if glyph:
                m = s.get("transform", _IDENTITY)
                layer = glyph.layers[self.associatedMasterId]
                if layer:
                    pts += [_apply(m, x, y) for x, y in layer._points((*seen, base))]
        return pts

    @property
    def bounds(self):
        return _rect(self._points())

    def _move(self, dx):
        for s in self._d.get("shapes", []):
            if s.get("type") == "path":
                GSPath(s).applyTransform([1, 0, 0, 1, dx, 0])
            else:
                c = GSComponent(_data=s)
                c.position = (c.position.x + dx, c.position.y)
        for a in self._d.get("anchors", []):
            a["x"] = _clean(a["x"] + dx)

    @property
    def LSB(self):
        return self.bounds.origin.x

    @LSB.setter
    def LSB(self, v):
        if not self._d.get("shapes"):
            return
        delta = v - self.LSB
        self._move(delta)
        self.width = self.width + delta

    @property
    def RSB(self):
        b = self.bounds
        return _clean(self.width - b.origin.x - b.size.width) if self._d.get("shapes") else self.width

    @RSB.setter
    def RSB(self, v):
        if self._d.get("shapes"):
            b = self.bounds
            self.width = b.origin.x + b.size.width + v

    def _key(self, side):
        return (self._d.get("metricsKeys") or {}).get(side)

    def _set_key(self, side, v):
        keys = self._d.setdefault("metricsKeys", {})
        if v:
            keys[side] = v
        else:
            keys.pop(side, None)

    leftMetricsKey = property(lambda s: s._key("left"), lambda s, v: s._set_key("left", v))
    rightMetricsKey = property(lambda s: s._key("right"), lambda s, v: s._set_key("right", v))
    widthMetricsKey = property(lambda s: s._key("width"), lambda s, v: s._set_key("width", v))

    # Contents
    def _wrap(self, s):
        if s.get("type") == "path":
            return GSPath(s)
        return GSComponent(_data=s, _font=self._font(), _master=self.associatedMasterId)

    @property
    def shapes(self):
        return _Proxy(self._d.setdefault("shapes", []), self._wrap, lambda v: v._d)

    @shapes.setter
    def shapes(self, values):
        self._d["shapes"] = [v._d for v in list(values)]

    def _only(self, kind):
        return _Proxy(self._d.setdefault("shapes", []), self._wrap, lambda v: v._d, lambda s: s.get("type") == kind)

    def _replace(self, kind, values):
        values = [v._d for v in list(values)]
        self._d["shapes"] = [s for s in self._d.get("shapes", []) if s.get("type") != kind] + values

    paths = property(lambda s: s._only("path"), lambda s, v: s._replace("path", v))
    components = property(lambda s: s._only("component"), lambda s, v: s._replace("component", v))

    @property
    def anchors(self):
        return _Anchors(self._d.setdefault("anchors", []), lambda a: GSAnchor(_data=a), lambda v: v._d, name_of=lambda a: a.name)

    @anchors.setter
    def anchors(self, values):
        self._d["anchors"] = [v._d for v in list(values)]

    def _base_layer(self, shape, seen):
        """The layer a component shape draws, or ``None`` if it can't be followed."""
        font, base = self._font(), shape.get("base")
        glyph = font.glyphs[base] if font and base not in seen else None
        if glyph is None:
            return None
        if shape.get("smart") or glyph._d.get("smartAxes"):
            raise ValueError("Kernest does not support decomposing smart components yet.")
        return glyph.layers[self.associatedMasterId]

    def _decomposed(self, matrix, seen):
        shapes = []
        for s in self._d.get("shapes", []):
            if s.get("type") == "path":
                path = GSPath(_copy.deepcopy(s))
                if matrix != _IDENTITY:
                    path.applyTransform(matrix)
                    # A mirrored component keeps its outlines' direction.
                    if matrix[0] * matrix[3] - matrix[1] * matrix[2] < 0:
                        path.reverse()
                shapes.append(path._d)
                continue
            layer = self._base_layer(s, seen)
            if layer is None:
                raise ValueError(f'The component "{s.get("base")}" can\'t be decomposed.')
            shapes += layer._decomposed(_compose(matrix, s.get("transform", _IDENTITY)), (*seen, s["base"]))
        return shapes

    def copyDecomposedLayer(self):
        if self.isSpecialLayer:
            raise ValueError("Kernest does not support decomposing special layers yet.")
        data = _copy.deepcopy(self._d)
        data["shapes"] = self._decomposed(_IDENTITY, (self._glyph.name,) if self._glyph else ())
        return GSLayer(data, self._glyph)

    def anchorsTraversingComponents(self):
        """Copies of the layer's anchors and those its components bring along."""
        def inherited(layer, seen):
            out = {}
            for s in layer._d.get("shapes", []):
                if s.get("type") == "path":
                    continue
                base = layer._base_layer(s, seen)
                if base is None:
                    continue
                m = s.get("transform", _IDENTITY)
                for name, (x, y) in inherited(base, (*seen, s["base"])).items():
                    # A later component sits on an earlier one, so it wins.
                    if not name.startswith("_"):
                        out[name] = _apply(m, x, y)
            out.update({a["name"]: (a["x"], a["y"]) for a in layer._d.get("anchors", [])})
            return out

        own = self._glyph.name if self._glyph else None
        return [GSAnchor(name, (_clean(x), _clean(y))) for name, (x, y) in inherited(self, (own,)).items()]

    @property
    def hints(self):
        return _Hints(self)

    @hints.setter
    def hints(self, values):
        # Read and check them all first: they may be this layer's own hints, and a
        # bad one must leave the old ones in place.
        hints = [h.copy() for h in values or []]
        placed = [(h, *h._placed(self)) for h in hints]
        self._d.pop("hints", None)
        self._d.pop("ttHints", None)
        for row in placed:
            _Hints(self)._add(*row)

    def addHint_(self, hint):
        self.hints.append(hint)

    def removeHint_(self, hint):
        self.hints.remove(hint)

    @property
    def backgroundImage(self):
        image = self._d.get("image")
        return GSBackgroundImage(_data=image) if image else None

    @backgroundImage.setter
    def backgroundImage(self, v):
        if v is None:
            self._d.pop("image", None)
        else:
            self._d["image"] = v._d

    @property
    def background(self):
        return GSLayer(_data=self._d.setdefault("background", {}), _glyph=self._glyph)

    @property
    def selection(self):
        """Kernest doesn't hand scripts the selected points."""
        return []

    def clear(self):
        self._d["shapes"] = []
        self._d["anchors"] = []

    def applyTransform(self, matrix):
        for s in self.shapes:
            s.applyTransform(matrix)
        for a in self.anchors:
            a.position = _apply(matrix, a.x, a.y)

    def copy(self):
        return GSLayer(_copy.deepcopy(self._d), self._glyph)

    def beginChanges(self):
        pass

    def endChanges(self):
        pass

    def __repr__(self):
        return f"<GSLayer {self.name!r} of {self._glyph.name if self._glyph else '?'}>"


class GSControlLayer:
    """A line break in a tab."""

    def __init__(self, text):
        self._text = text

    @classmethod
    def newline(cls):
        return cls("\n")


class _GlyphLayers:
    def __init__(self, glyph):
        self._g = glyph

    def _all(self):
        order = {m["id"]: i for i, m in enumerate(self._g._font._d.get("masters", []))}
        layers = self._g._d.get("layers", [])
        # Master layers first, in master order, as Glyphs lists them.
        return sorted(layers, key=lambda l: (bool(l.get("id")), order.get(l.get("masterId"), 0)))

    def __getitem__(self, key):
        if isinstance(key, int):
            return GSLayer(self._all()[key], self._g)
        for l in self._g._d.get("layers", []):
            if (l.get("id") or l.get("masterId")) == key:
                return GSLayer(l, self._g)
        return None

    def __iter__(self):
        for l in self._all():
            yield GSLayer(l, self._g)

    def __len__(self):
        return len(self._g._d.get("layers", []))


def _text(key):
    def get(self):
        return self._d.get(key)

    def set_(self, v):
        if v:
            self._d[key] = v
        else:
            self._d.pop(key, None)

    return property(get, set_)


class GSGlyph(_Strict):
    def __init__(self, name="", _data=None, _font=None):
        self._d = _data if _data is not None else {"name": name, "layers": []}
        self._font = _font

    @property
    def parent(self):
        return self._font

    @property
    def name(self):
        return self._d["name"]

    @property
    def layers(self):
        return _GlyphLayers(self)

    @property
    def unicodes(self):
        return list(self._d.get("unicodes", []))

    @property
    def unicode(self):
        return next(iter(self._d.get("unicodes", [])), None)

    @unicode.setter
    def unicode(self, v):
        self._d["unicodes"] = [v.upper()] if v else []

    @property
    def export(self):
        return self._d.get("export", True)

    @export.setter
    def export(self, v):
        if v:
            self._d.pop("export", None)
        else:
            self._d["export"] = False

    leftKerningGroup = _text("leftGroup")
    rightKerningGroup = _text("rightGroup")
    note = _text("note")
    productionName = _text("productionName")

    @property
    def id(self):
        """Kernest tells glyphs apart by name."""
        return self.name

    @property
    def string(self):
        code = self.unicode
        return chr(int(code, 16)) if code else None

    @property
    def smartComponentAxes(self):
        return tuple(GSSmartComponentAxis(a) for a in self._d.get("smartAxes", []))

    @property
    def case(self):
        name = self._info("case")
        return _CASES.index(name) if name in _CASES else GSNoCase

    @case.setter
    def case(self, v):
        self._d["case"] = _CASES[v]

    def _info(self, key):
        return self._d.get(key) or (self._font._info.get(self.name) or {}).get(key)

    @property
    def category(self):
        return self._info("category")

    @category.setter
    def category(self, v):
        self._d["category"] = v

    @property
    def subCategory(self):
        return self._info("subCategory")

    @subCategory.setter
    def subCategory(self, v):
        self._d["subCategory"] = v

    @property
    def script(self):
        return self._info("script")

    @property
    def tags(self):
        return self._d.setdefault("tags", [])

    @property
    def selected(self):
        return self.name in self._font._selection.get("glyphs", [])

    def beginUndo(self):
        pass

    def endUndo(self):
        pass

    def __repr__(self):
        return f"<GSGlyph {self.name!r}>"


class _FontGlyphs:
    def __init__(self, font):
        self._f = font

    def __getitem__(self, key):
        glyphs = self._f._d.get("glyphs", [])
        if isinstance(key, int):
            return GSGlyph(_data=glyphs[key], _font=self._f)
        if isinstance(key, slice):
            return [GSGlyph(_data=g, _font=self._f) for g in glyphs[key]]
        data = self._f._by_name(key)
        if not data and len(key) == 1:
            return self._f.glyphForUnicode_(f"{ord(key):04X}")
        return GSGlyph(_data=data, _font=self._f) if data else None

    def __iter__(self):
        for g in self._f._d.get("glyphs", []):
            yield GSGlyph(_data=g, _font=self._f)

    def __len__(self):
        return len(self._f._d.get("glyphs", []))

    def __contains__(self, key):
        return self._f._by_name(getattr(key, "name", key)) is not None

    def keys(self):
        return [g["name"] for g in self._f._d.get("glyphs", [])]

    def append(self, glyph):
        if self._f._by_name(glyph.name):
            raise ValueError(f'The font already has a glyph called "{glyph.name}".')
        glyph._font = self._f
        layers = glyph._d.setdefault("layers", [])
        have = {l.get("masterId") for l in layers if not l.get("id")}
        for m in self._f._d.get("masters", []):
            if m["id"] not in have:
                layers.append({"masterId": m["id"], "width": 600, "shapes": []})
        self._f._d.setdefault("glyphs", []).append(glyph._d)

    def __delitem__(self, key):
        name = getattr(key, "name", key)
        self._f._d["glyphs"] = [g for g in self._f._d["glyphs"] if g["name"] != name]
        self._f._names = None


# ---- Masters, instances and the font ----

class GSFontMaster(_Strict):
    def __init__(self, data, font):
        self._d, self._font = data, font

    @property
    def id(self):
        return self._d["id"]

    @property
    def name(self):
        return self._d.get("name", "")

    @name.setter
    def name(self, v):
        self._d["name"] = v

    def _metric(key):
        def get(self):
            return self._d.get("metrics", {}).get(key, 0)

        def set_(self, v):
            self._d.setdefault("metrics", {})[key] = _clean(v)

        return property(get, set_)

    ascender = _metric("ascender")
    capHeight = _metric("capHeight")
    xHeight = _metric("xHeight")
    descender = _metric("descender")
    italicAngle = _metric("italicAngle")

    @property
    def alignmentZones(self):
        return tuple(
            GSAlignmentZone(_clean(z["position"]), _clean(z["size"])) for z in self._d.get("alignmentZones", [])
        )

    @property
    def axes(self):
        location = self._d.get("location", {})
        return [location.get(a["tag"], a.get("default", 0)) for a in self._font._d.get("axes", [])]

    @property
    def customParameters(self):
        return _Parameters(self._d)


class GSInstance(_Strict):
    def __init__(self, data=None, font=None):
        self._d = data if data is not None else {"name": "Regular", "location": {}}
        self._font = font

    @property
    def name(self):
        return self._d.get("name", "")

    @name.setter
    def name(self, v):
        self._d["name"] = v

    @property
    def active(self):
        return self._d.get("export", True)

    @active.setter
    def active(self, v):
        self._d["export"] = bool(v)

    exports = active

    def _link(key, empty):
        def get(self):
            return (self._d.get("styleLink") or {}).get(key, empty)

        def set_(self, v):
            link = {"bold": False, "italic": False, "base": "", **(self._d.get("styleLink") or {})}
            link[key] = type(empty)(v or empty)
            if any(link.values()):
                self._d["styleLink"] = link
            else:
                self._d.pop("styleLink", None)

        return property(get, set_)

    isBold = _link("bold", False)
    isItalic = _link("italic", False)
    linkStyle = _link("base", "")

    @property
    def axes(self):
        location = self._d.get("location", {})
        return [location.get(a["tag"], a.get("default", 0)) for a in self._font._d.get("axes", [])]

    @property
    def customParameters(self):
        return _Parameters(self._d)


class GSAxis(_Strict):
    def __init__(self, data):
        self._d = data

    @property
    def name(self):
        return self._d.get("name", "")

    @property
    def axisTag(self):
        return self._d.get("tag", "")


class _Masters:
    def __init__(self, font):
        self._f = font

    def _all(self):
        return [GSFontMaster(m, self._f) for m in self._f._d.get("masters", [])]

    def __getitem__(self, key):
        if isinstance(key, str):
            return next((m for m in self._all() if m.id == key), None)
        return self._all()[key]

    def __iter__(self):
        return iter(self._all())

    def __len__(self):
        return len(self._f._d.get("masters", []))


class _Tab(_Strict):
    """A line of text to open in Kernest when the script finishes."""

    def __init__(self, font, text):
        self._font, self._items, self._changed = font, [text] if text else [], False

    @property
    def text(self):
        return "".join(self._items)

    @text.setter
    def text(self, v):
        self._items = [v]
        self._changed = True

    @property
    def layers(self):
        return _TabLayers(self)

    @layers.setter
    def layers(self, values):
        self._items, self._changed = [], True
        for v in values:
            _TabLayers(self).append(v)

    def redraw(self):
        pass

    forceRedraw = redraw

    @property
    def textCursor(self):
        return 0


class _TabLayers:
    def __init__(self, tab):
        self._t = tab

    def append(self, layer):
        text = layer._text if isinstance(layer, GSControlLayer) else f"/{layer.parent.name} "
        self._t._items.append(text)
        self._t._changed = True

    def extend(self, layers):
        for layer in layers:
            self.append(layer)


class GSFont(_Strict):
    def __init__(self, data, selection=None, info=None):
        self._d, self._selection, self._info = data, selection or {}, info or {}
        self._names = None
        self._tabs = []
        current = self._selection.get("currentGlyph")
        self._current = _Tab(self, f"/{current} ") if current else None

    def _by_name(self, name):
        if self._names is None or name not in self._names:
            self._names = {g["name"]: g for g in self._d.get("glyphs", [])}
        return self._names.get(name)

    def _meta(self):
        return self._d.setdefault("info", {})

    @property
    def familyName(self):
        return self._meta().get("familyName", "")

    @familyName.setter
    def familyName(self, v):
        self._meta()["familyName"] = v

    @property
    def upm(self):
        return self._meta().get("unitsPerEm", 1000)

    @upm.setter
    def upm(self, v):
        self._meta()["unitsPerEm"] = int(v)

    versionMajor = property(lambda s: s._meta().get("versionMajor", 1), lambda s, v: s._meta().__setitem__("versionMajor", int(v)))
    versionMinor = property(lambda s: s._meta().get("versionMinor", 0), lambda s, v: s._meta().__setitem__("versionMinor", int(v)))

    @property
    def filepath(self):
        """Kernest doesn't hand scripts the file's path."""
        return None

    @property
    def parent(self):
        return None

    @property
    def glyphs(self):
        return _FontGlyphs(self)

    @property
    def masters(self):
        return _Masters(self)

    @property
    def selectedFontMaster(self):
        chosen = self.masters[self._selection.get("masterId") or ""]
        return chosen or (self.masters[0] if len(self.masters) else None)

    @property
    def masterIndex(self):
        return next((i for i, m in enumerate(self.masters) if m.id == self.selectedFontMaster.id), 0)

    @property
    def instances(self):
        return _Proxy(self._d.setdefault("instances", []), lambda i: GSInstance(i, self), lambda v: v._d)

    @instances.setter
    def instances(self, values):
        self._d["instances"] = [v._d for v in list(values)]

    @property
    def axes(self):
        return [GSAxis(a) for a in self._d.get("axes", [])]

    @property
    def customParameters(self):
        return _Parameters(self._meta())

    @property
    def selectedLayers(self):
        names = self._selection.get("glyphs") or [self._selection.get("currentGlyph")]
        master = self.selectedFontMaster
        if not master:
            return []
        glyphs = (self.glyphs[n] for n in names if n)
        return [layer for g in glyphs if g for layer in [g.layers[master.id]] if layer]

    @property
    def selection(self):
        return [layer.parent for layer in self.selectedLayers]

    # Kerning: Kernest keeps a list of pairs per master; "@x" is a kerning group.
    def _side(self, key, prefix):
        key = getattr(key, "name", key)
        return "@" + key[len(prefix):] if key.startswith(prefix) else key

    def _pair(self, master, left, right, direction):
        left, right = self._side(left, "@MMK_L_"), self._side(right, "@MMK_R_")
        pairs = self._d.get(_KERNING[direction], {}).get(master, [])
        return left, right, next((p for p in pairs if p["left"] == left and p["right"] == right), None)

    def kerningForPair(self, masterId, left, right, direction=GSLTR):
        pair = self._pair(masterId, left, right, direction)[2]
        return pair["value"] if pair else None

    def setKerningForPair(self, masterId, left, right, value, direction=GSLTR):
        left, right, pair = self._pair(masterId, left, right, direction)
        if pair:
            pair["value"] = _clean(value)
        else:
            self._d.setdefault(_KERNING[direction], {}).setdefault(masterId, []).append({"left": left, "right": right, "value": _clean(value)})

    def removeKerningForPair(self, masterId, left, right, direction=GSLTR):
        pair = self._pair(masterId, left, right, direction)[2]
        if pair:
            self._d[_KERNING[direction]][masterId].remove(pair)

    @property
    def kerning(self):
        """A read-only copy in Glyphs' shape; use setKerningForPair to change it."""
        def glyphs_key(key, prefix):
            return prefix + key[1:] if key.startswith("@") else key

        out = {}
        for master, pairs in self._d.get("kerning", {}).items():
            table = out.setdefault(master, {})
            for p in pairs:
                table.setdefault(glyphs_key(p["left"], "@MMK_L_"), {})[glyphs_key(p["right"], "@MMK_R_")] = p["value"]
        return out

    # Tabs
    @property
    def currentTab(self):
        return self._current

    @currentTab.setter
    def currentTab(self, tab):
        self._current = tab

    def newTab(self, content=""):
        tab = _Tab(self, "")
        if isinstance(content, str):
            tab._items = [content]
        else:
            for layer in content:
                _TabLayers(tab).append(layer)
        tab._changed = True
        self._tabs.append(tab)
        self._current = tab
        return tab

    @property
    def tabs(self):
        return ([self._current] if self._current else []) + [t for t in self._tabs if t is not self._current]

    @property
    def grid(self):
        return (self._meta().get("grid") or {}).get("spacing", 1)

    @property
    def gridLength(self):
        sub = (self._meta().get("grid") or {}).get("subdivision") or 1
        return self.grid / sub

    classes = _code_list(GSClass)
    featurePrefixes = _code_list(GSFeaturePrefix)
    features = _code_list(GSFeature)

    def glyphForId_(self, glyph_id):
        return self.glyphs[glyph_id] if self._by_name(glyph_id) else None

    def glyphForUnicode_(self, code):
        data = next((g for g in self._d.get("glyphs", []) if code.upper() in g.get("unicodes", [])), None)
        return GSGlyph(_data=data, _font=self) if data else None

    def disableUpdateInterface(self):
        pass

    def enableUpdateInterface(self):
        pass

    def updateFeatures(self):
        pass

    def _opened(self):
        """The text of each tab the script made or changed."""
        tabs = list(self._tabs)
        if self._current and self._current not in tabs:
            tabs.append(self._current)
        return [t.text for t in tabs if t._changed and t.text.strip()]


class _GlyphInfo:
    def __init__(self, name, info):
        self.name = name
        self.category = info.get("category")
        self.subCategory = info.get("subCategory")
        self.script = info.get("script")


class _Defaults(dict):
    """``Glyphs.defaults``: a setting that was never set reads as ``None``."""

    def __missing__(self, key):
        return None


class _Application(_Strict):
    """``Glyphs``. Its ``font`` is set for each run."""

    def __init__(self):
        self._font = None
        self._defaults = _Defaults()

    @property
    def font(self):
        return self._font

    @property
    def fonts(self):
        return [self._font] if self._font else []

    @property
    def versionNumber(self):
        return 3.0

    @property
    def versionString(self):
        return "3.0"

    @property
    def buildNumber(self):
        return 3000

    @property
    def defaults(self):
        """Lasts for this run only."""
        return self._defaults

    def glyphInfoForName(self, name, font=None):
        info = self._font._info.get(name) if self._font else None
        return _GlyphInfo(name, info) if info else None

    def niceGlyphName(self, name):
        return name

    def localize(self, values):
        return values.get("en") or next(iter(values.values()), "")

    def showMacroWindow(self):
        pass

    def clearLog(self):
        pass

    def showNotification(self, title, message=""):
        print(f"{title}: {message}" if message else title)

    def redraw(self):
        pass

    def reflow(self):
        pass

    def forceRedraw(self):
        pass


Glyphs = _Application()


def Message(message="", title="", OKButton=None):
    print(f"{title}: {message}" if title else message)


def _open(data, selection, info):
    """Points ``Glyphs.font`` at this run's font (called by the runner)."""
    Glyphs._font = GSFont(data, selection, info)
    Glyphs._defaults = _Defaults()
    builtins.Glyphs = Glyphs
    return Glyphs
