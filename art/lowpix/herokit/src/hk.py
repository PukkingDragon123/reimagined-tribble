"""HEROKIT spec toolkit: hand-authored lowpix specs kitbashed from the owner's lowpix examples (repo symmetrical-goggles).

Every herokit model is written by a small generator (this folder) that borrows ramps, styles, art generators and part
layouts from the base examples and writes art/lowpix/herokit/<slug>.json. Build with lowpix:

    python -m lowpix build art/lowpix/herokit/<slug>.json -o out/<slug>

Units: 16 model units = 1 m (Blockbench pixels, like the examples). Race parts are authored on the SALTCROWN /
Limbo Phobia human rig (src/chars/limbo/humanModel.ts): the model origin is the attach bone's joint, +Y up, +Z the
character's front, +X the character's left. Runtime scale = 1/16 (src/chars/herokit/raceparts.ts).
"""
import json
import math
import os
import random

LP = os.environ.get("LOWPIX_EXAMPLES", "/tmp/claude-0/s/822644595756/scratchpad/lp/lowpix-repo/examples")
HERE = os.path.dirname(os.path.abspath(__file__))
SPEC_DIR = os.path.dirname(HERE)
U = 16.0  # model units per metre

_bases = {}


def base(name):
    if name not in _bases:
        with open(os.path.join(LP, name + ".json")) as fh:
            _bases[name] = json.load(fh)
    return _bases[name]


def ramp_of(base_name, ramp):
    return list(base(base_name)["palette"]["ramps"][ramp])


def style_of(base_name, style):
    return json.loads(json.dumps(base(base_name)["styles"][style]))


def r3(v, n=3):
    return [round(float(x), n) for x in v]


class Spec:
    def __init__(self, slug, name, desc, density, tris, colors=72, bases=(), light=None, grounded=False, brush=None):
        self.slug, self.name, self.desc = slug, name, desc
        self.density, self.tris, self.colors = density, tris, colors
        self.bases = list(bases)
        self.light = light or {"dir": [-0.55, 1.0, 0.65], "strength": 1.0, "gradient": 0.35, "ao": 0.8, "ao_height": 3.0}
        self.grounded = grounded
        self.brush = brush
        self.ramps, self.styles, self.parts, self.anims = {}, {}, [], {}
        self.defaults = {"paint": {"light": 0.25, "dither": 0.0, "rim": {"light": 1, "dark": 1, "light_shift": 0.7, "dark_shift": -0.8}}}
        self.render = {"background": "#26302c", "hero": [34, 20], "shadow": 0.4}
        self.extra = {}
        # post-bake materials per ramp (bake.py): metal, rough, relief (normal-map height gain), emit (emissive strength)
        self.mats = {}
        self.normal_strength = 2.2
        # 'pixel' (pixel-hd: PNG, nearest mag filter) or 'smooth' (big set pieces: JPEG, linear, half-res normal/ORM)
        self.finish = "pixel"

    # ------------------------------------------------------------------ palette / styles
    def ramp(self, name, colors):
        self.ramps[name] = list(colors)
        return name

    def style(self, name, d):
        self.styles[name] = d
        return name

    # ------------------------------------------------------------------ parts
    def add(self, id, **kw):
        d = {"id": id}
        for k, v in kw.items():
            if v is None:
                continue
            d[k] = v
        self.parts.append(d)
        return d

    def _common(self, parent, pivot, offset, rot, style, kw):
        d = dict(kw)
        if parent:
            d["parent"] = parent
        if pivot is not None:
            d["pivot"] = r3(pivot)
        if offset is not None:
            d["offset"] = r3(offset)
        if rot is not None:
            d["rotation"] = r3(rot, 2)
        if style is not None:
            d["style"] = style
        return d

    def box(self, id, parent, size, pivot, style, offset=None, rot=None, shape="box", **kw):
        d = self._common(parent, pivot, offset, rot, style, kw)
        return self.add(id, shape=shape, size=r3(size), **d)

    def taper(self, id, parent, size, pivot, style, fs=(0.5, 0.5), offset=None, rot=None, **kw):
        kw.setdefault("front_scale", r3(fs))
        return self.box(id, parent, size, pivot, style, offset, rot, shape="taper", **kw)

    def prism(self, id, parent, sides, size, pivot, style, offset=None, rot=None, **kw):
        d = self._common(parent, pivot, offset, rot, style, kw)
        return self.add(id, shape="prism", sides=sides, size=r3(size), **d)

    def loft(self, id, parent, rings, style, sides=8, rnd=2.6, subdiv=1, caps=(True, True), pivot=None, offset=None,
             rot=None, angle=None, **kw):
        prof = {"sides": sides, "round": rnd}
        if angle is not None:
            prof["angle"] = angle
        rr = []
        for r in rings:
            at, size = r[0], r[1]
            ring = {"at": r3(at), "size": (round(size, 3) if not isinstance(size, (list, tuple)) else r3(size))}
            if len(r) > 2 and r[2]:
                ring.update(r[2])
            rr.append(ring)
        d = self._common(parent, pivot, offset, rot, style, kw)
        return self.add(id, shape="loft", profile=prof, subdiv=subdiv, caps=list(caps), rings=rr, **d)

    def card(self, id, parent, plane, art, pivot, style, offset=None, rot=None, **kw):
        d = self._common(parent, pivot, offset, rot, style, kw)
        return self.add(id, shape="card", plane=plane, art=list(art), **d)

    def bone(self, id, parent, pivot, rot=None, **kw):
        d = self._common(parent, pivot, None, rot, None, kw)
        return self.add(id, shape="bone", **d)

    # ------------------------------------------------------------------ animation
    def clip(self, name, length, tracks, loop=True, grounded=False):
        c = {"length": length, "loop": loop, "tracks": tracks}
        if not grounded:
            c["grounded"] = False
        self.anims[name] = c

    # ------------------------------------------------------------------ output
    def json(self):
        d = {
            "name": self.name,
            "description": self.desc,
            "author": "SALTCROWN herokit (hand-authored lowpix spec, kitbashed from: " + ", ".join(self.bases) + ")",
            "license": "CC0-1.0",
            "density": self.density,
            "grounded": self.grounded,
            "budget": {"tris": self.tris, "colors": self.colors},
            "light": self.light,
            "render": self.render,
            "palette": {"ramps": self.ramps},
            "styles": self.styles,
            "defaults": self.defaults,
            "parts": self.parts,
        }
        if self.brush:
            d["brush"] = self.brush
        d.update(self.extra)
        d["_herokit"] = {"materials": self.mats, "normal_strength": self.normal_strength, "finish": self.finish}
        if self.anims:
            d["animations"] = self.anims
        return d

    def save(self, path=None):
        path = path or os.path.join(SPEC_DIR, self.slug + ".json")
        with open(path, "w") as fh:
            json.dump(self.json(), fh, indent=1)
        return path


# ====================================================================== the human rig (for fitting + previews)
# Limbo Phobia head (humanModel.ts HEAD_ROWS): head-local metres, polar radius at 0/22/45/70/95/125/155/180 degrees
HEAD_ROWS = [
    (-0.03, -0.004, [0.052, 0.051, 0.049, 0.046, 0.045, 0.044, 0.044, 0.044]),
    (-0.013, 0.006, [0.086, 0.078, 0.062, 0.055, 0.054, 0.05, 0.047, 0.047]),
    (0.008, 0.006, [0.096, 0.089, 0.072, 0.066, 0.064, 0.061, 0.064, 0.067]),
    (0.033, 0.006, [0.099, 0.091, 0.076, 0.07, 0.068, 0.07, 0.079, 0.083]),
    (0.058, 0.006, [0.101, 0.094, 0.081, 0.074, 0.072, 0.078, 0.091, 0.096]),
    (0.078, 0.006, [0.099, 0.095, 0.086, 0.077, 0.074, 0.082, 0.098, 0.103]),
    (0.096, 0.006, [0.098, 0.094, 0.086, 0.078, 0.075, 0.084, 0.1, 0.106]),
    (0.114, 0.006, [0.1, 0.098, 0.088, 0.078, 0.076, 0.085, 0.1, 0.106]),
    (0.143, 0.004, [0.096, 0.093, 0.086, 0.077, 0.076, 0.084, 0.098, 0.104]),
    (0.173, 0.0, [0.083, 0.081, 0.076, 0.071, 0.069, 0.075, 0.086, 0.09]),
    (0.199, -0.004, [0.056, 0.055, 0.053, 0.05, 0.049, 0.052, 0.058, 0.06]),
]
HS = 0.955  # headS of the reference (masculine, s = 1) head


def head_pt(y, deg):
    """A point on the reference skull, head-local, in model units (y up from the head joint, z forward)."""
    HA = [0, 22, 45, 70, 95, 125, 155, 180]
    rows = HEAD_ROWS
    if y <= rows[0][0]:
        row = rows[0]
    elif y >= rows[-1][0]:
        row = rows[-1]
    else:
        for a, b in zip(rows, rows[1:]):
            if a[0] <= y <= b[0]:
                t = (y - a[0]) / (b[0] - a[0])
                row = (y, a[1] + (b[1] - a[1]) * t, [u + (v - u) * t for u, v in zip(a[2], b[2])])
                break
    a = abs(deg)
    r = row[2][-1]
    for i in range(len(HA) - 1):
        if a <= HA[i + 1]:
            t = (a - HA[i]) / (HA[i + 1] - HA[i])
            st = t * t * (3 - 2 * t)
            r = row[2][i] + (row[2][i + 1] - row[2][i]) * (0.5 * t + 0.5 * st)
            break
    th = math.radians(deg)
    return [math.sin(th) * r * HS * U, y * HS * U, (row[1] + math.cos(th) * r) * HS * U]


def proxy_head(S, parent=None, style="proxy_skin"):
    """Preview-only stand-in for the human head + neck + shoulders (never exported into game GLBs)."""
    if "proxy" not in S.ramps:
        S.ramp("proxy", ["#2a1712", "#4a2a1e", "#6e4430", "#946048", "#b98163", "#d9a586", "#f0c9aa"])
        S.style("proxy_skin", {"ramp": "proxy", "tone": 3.6, "light": 1.0, "rim": {"light": 0, "dark": 0}})
    rings = []
    for (y, zc, r) in HEAD_ROWS:
        w = 2 * r[4] * HS * U
        front, back = r[0], r[7]
        d = (front + back) * HS * U
        zcen = (zc + (front - back) / 2) * HS * U
        rings.append(([0, y * HS * U, zcen], [w, d]))
    rings.append(([0, 0.212 * HS * U, -0.006 * HS * U], [0.4, 0.4]))
    S.loft("proxy_head", parent, rings, style, sides=10, rnd=2.2, subdiv=0, caps=(True, False))
    S.loft("proxy_neck", parent, [([0, -0.16 * U, -0.2], [1.75, 1.75]), ([0, -0.02 * U, 0], [1.6, 1.7])], style, sides=8,
           rnd=2.2, subdiv=0, caps=(False, False))
    S.loft("proxy_chest", parent, [([0, -0.5 * U, -0.3], [5.4, 3.0]), ([0, -0.2 * U, -0.3], [5.8, 2.8]),
                                   ([0, -0.14 * U, -0.25], [2.4, 2.0])], style, sides=8, rnd=2.6, subdiv=0, caps=(False, True))


# ====================================================================== pixel-art generators
def _grid(w, h, ch="."):
    return [[ch] * w for _ in range(h)]


def _rows(g):
    return ["".join(r) for r in g]


def _line(g, x0, y0, x1, y1, ch, width=1, only_on=None):
    n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
    h, w = len(g), len(g[0])
    for k in range(n + 1):
        t = k / max(n, 1)
        x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        for o in range(width):
            xi, yi = int(round(x + (o if abs(x1 - x0) < abs(y1 - y0) else 0))), int(round(y + (o if abs(x1 - x0) >= abs(y1 - y0) else 0)))
            if 0 <= yi < h and 0 <= xi < w and (only_on is None or g[yi][xi] in only_on):
                g[yi][xi] = ch


def _poly_fill(g, pts, ch):
    """Even-odd scanline fill of a polygon (pixel centres)."""
    h, w = len(g), len(g[0])
    for y in range(h):
        yc = y + 0.5
        xs = []
        for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
            if (y0 <= yc < y1) or (y1 <= yc < y0):
                xs.append(x0 + (yc - y0) * (x1 - x0) / (y1 - y0))
        xs.sort()
        for a, b in zip(xs[0::2], xs[1::2]):
            for x in range(max(0, int(math.ceil(a - 0.5))), min(w, int(math.floor(b - 0.5)) + 1)):
                g[y][x] = ch


def _edge(g, inside, ch, dirs=((-1, 0), (1, 0), (0, -1), (0, 1))):
    h, w = len(g), len(g[0])
    out = [r[:] for r in g]
    for y in range(h):
        for x in range(w):
            if g[y][x] in inside:
                for dy, dx in dirs:
                    yy, xx = y + dy, x + dx
                    if not (0 <= yy < h and 0 <= xx < w) or g[yy][xx] == ".":
                        out[y][x] = ch
                        break
    return out


def ray_fin(w, h, base, tips, scallop=0.28, joint=3, spots=0, seed=1, ray_w=1, frayed=0.0):
    """A fish fin: bony rays from `base` points to `tips` (pixel coords, y down), membrane between neighbouring rays
    with a scalloped edge that dips toward the base between the ray tips (lionfish / tail-fin construction).
    Chars: m membrane, n membrane near the base (darker), r ray, j ray joint, e membrane rim, t ray tip, s spot."""
    rng = random.Random(seed)
    g = _grid(w, h)
    for i in range(len(tips) - 1):
        b0, b1, t0, t1 = base[i], base[i + 1], tips[i], tips[i + 1]
        mid_t = ((t0[0] + t1[0]) / 2, (t0[1] + t1[1]) / 2)
        mid_b = ((b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2)
        dip = scallop * (0.8 + 0.4 * rng.random())
        cx, cy = mid_t[0] + (mid_b[0] - mid_t[0]) * dip, mid_t[1] + (mid_b[1] - mid_t[1]) * dip
        edge = []
        for k in range(7):
            u = k / 6
            # quadratic through the two (slightly pulled-in) ray tips and the dipped middle
            a = (t0[0] + (b0[0] - t0[0]) * 0.08, t0[1] + (b0[1] - t0[1]) * 0.08)
            c = (t1[0] + (b1[0] - t1[0]) * 0.08, t1[1] + (b1[1] - t1[1]) * 0.08)
            x = (1 - u) ** 2 * a[0] + 2 * (1 - u) * u * cx + u * u * c[0]
            y = (1 - u) ** 2 * a[1] + 2 * (1 - u) * u * cy + u * u * c[1]
            edge.append((x, y))
        _poly_fill(g, [b0] + edge + [b1], "m")
    # darker membrane near the base (the fin's root is thicker)
    for i in range(len(tips) - 1):
        b0, b1, t0, t1 = base[i], base[i + 1], tips[i], tips[i + 1]
        q0 = (b0[0] + (t0[0] - b0[0]) * 0.22, b0[1] + (t0[1] - b0[1]) * 0.22)
        q1 = (b1[0] + (t1[0] - b1[0]) * 0.22, b1[1] + (t1[1] - b1[1]) * 0.22)
        _poly_fill(g, [b0, q0, q1, b1], "N")
    for yy in range(h):
        for xx in range(w):
            if g[yy][xx] == "N":
                g[yy][xx] = "n"
    g = _edge(g, "m", "e")
    if frayed:
        for yy in range(h):
            for xx in range(w):
                if g[yy][xx] == "e" and rng.random() < frayed:
                    g[yy][xx] = "."
    for (b, t) in zip(base, tips):
        L = math.hypot(t[0] - b[0], t[1] - b[1])
        n = max(2, int(L))
        for k in range(n + 1):
            u = k / n
            x, y = b[0] + (t[0] - b[0]) * u, b[1] + (t[1] - b[1]) * u
            xi, yi = int(round(x)), int(round(y))
            if 0 <= yi < h and 0 <= xi < w:
                ch = "t" if u > 0.9 else ("j" if joint and k % joint == joint - 1 and 0.15 < u < 0.9 else "r")
                g[yi][xi] = ch
                if ray_w > 1 and u < 0.55:
                    xj = xi + (1 if abs(t[1] - b[1]) > abs(t[0] - b[0]) else 0)
                    yj = yi + (0 if abs(t[1] - b[1]) > abs(t[0] - b[0]) else 1)
                    if 0 <= yj < h and 0 <= xj < w and g[yj][xj] in "mnex":
                        g[yj][xj] = "r"
    for _ in range(spots):
        for _try in range(30):
            x, y = rng.randrange(w), rng.randrange(h)
            if g[y][x] == "m":
                g[y][x] = "s"
                if x + 1 < w and g[y][x + 1] == "m":
                    g[y][x + 1] = "s"
                break
    return _rows(g)


def feather(w, h, lean=0.0, tip="round", lead=0.42, notches=1, seed=3, shade_left=True):
    """One flight/covert feather, root at the bottom row, tip at the top (cards: image-up = +Y).
    Chars: s shaft, C lit vane, b vane, a shaded vane, k dark vane edge, w barb highlight, d down at the root.
    lead: fraction of the width taken by the leading (left) vane."""
    rng = random.Random(seed)
    g = _grid(w, h)
    cx0 = w * lead
    for y in range(h):
        v = 1 - (y + 0.5) / h  # 0 root .. 1 tip
        cx = cx0 + lean * (v ** 2) * w * 0.35
        # vane half-widths: grow from the root, full in the middle, rounded/pointed tip
        if tip == "round":
            prof = math.sqrt(max(0.0, 1 - max(0.0, (v - 0.72) / 0.28) ** 2))
        else:
            prof = max(0.0, 1 - max(0.0, (v - 0.55) / 0.45) ** 1.3)
        rootk = min(1.0, (v + 0.06) / 0.16)
        left = cx0 * prof * rootk * (0.92 + 0.08 * math.sin(y * 0.7))
        right = (w - cx0 - 0.5) * prof * rootk
        for x in range(w):
            xc = x + 0.5
            if cx - left <= xc <= cx + right:
                side = "L" if xc < cx else "R"
                g[y][x] = side
        sx = int(round(cx - 0.5))
        if 0 <= sx < w and v < 0.97:
            g[y][sx] = "s"
    # notches: little splits in the vane
    for _ in range(notches):
        y0 = rng.randrange(int(h * 0.25), int(h * 0.8))
        side = rng.choice((-1, 1))
        for k in range(3):
            y = y0 - k
            row = g[y]
            xs = [x for x, c in enumerate(row) if c in "LR"]
            if not xs:
                continue
            x = xs[0] + k if side < 0 else xs[-1] - k
            if 0 <= x < w and row[x] in "LR":
                row[x] = "."
    # shading + barb lines
    out = _grid(w, h)
    for y in range(h):
        for x in range(w):
            c = g[y][x]
            if c == ".":
                continue
            if c == "s":
                out[y][x] = "s"
                continue
            v = 1 - (y + 0.5) / h
            lit = (c == "L") == shade_left
            ch = "C" if lit else "a"
            # barbs: diagonal lines running from the shaft toward the tip
            if (x * (1 if c == "R" else -1) + y) % 3 == 0:
                ch = "b" if lit else "k"
            if v < 0.1:
                ch = "d"
            out[y][x] = ch
    # dark rim on the outer vane edge, highlight on the leading edge
    for y in range(h):
        xs = [x for x in range(w) if out[y][x] not in ". "]
        if xs:
            if out[y][xs[0]] != "s":
                out[y][xs[0]] = "w" if shade_left else "k"
            if out[y][xs[-1]] != "s":
                out[y][xs[-1]] = "k"
    return _rows(out)


def stack_cards(arts, gap=0):
    """Concatenate equal-height art horizontally (several feathers on one card)."""
    h = max(len(a) for a in arts)
    rows = []
    for y in range(h):
        row = ""
        for a in arts:
            pad = h - len(a)
            r = a[y - pad] if y >= pad else "." * len(a[0])
            row += r + "." * gap
        rows.append(row)
    return rows


# ====================================================================== multi-tone card painters (pixel-hd)
# Cards are painted here texel by texel (the lowpix art_key maps each char to a ramp step), so membranes, feathers and
# pages get real tonal modelling: roots, folds, translucent rims, veins, barbs, ordered dithering between steps.
import numpy as _np

BAYER4 = _np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], float) / 16.0
CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
DIGITS = "0123456789"
LOWER = "abcdefghijklmnopqrstuvwxyz"


def _vnoise(w, h, scale, seed, octaves=3):
    rng = _np.random.default_rng(seed)
    out = _np.zeros((h, w))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        s = max(1.0, scale / (2 ** o))
        gw, gh = int(w / s) + 3, int(h / s) + 3
        g = rng.random((gh, gw))
        ys, xs = _np.mgrid[0:h, 0:w]
        fx, fy = xs / s, ys / s
        x0, y0 = fx.astype(int), fy.astype(int)
        tx, ty = fx - x0, fy - y0
        tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
        a = g[y0, x0] * (1 - tx) + g[y0, x0 + 1] * tx
        b = g[y0 + 1, x0] * (1 - tx) + g[y0 + 1, x0 + 1] * tx
        out += amp * (a * (1 - ty) + b * ty)
        tot += amp
        amp *= 0.5
    return out / tot


def _seg_dist(xs, ys, a, b):
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy or 1e-9
    t = _np.clip(((xs - ax) * dx + (ys - ay) * dy) / L2, 0, 1)
    px, py = ax + t * dx, ay + t * dy
    return _np.hypot(xs - px, ys - py), t


def quantise(tone, mask, chars, dither=0.6):
    """tone 0..1 -> one of `chars` per texel (ordered dithering between neighbouring steps); '.' outside mask."""
    h, w = tone.shape
    n = len(chars)
    thr = (1 - dither) * 0.5 + dither * BAYER4[_np.arange(h)[:, None] % 4, _np.arange(w)[None, :] % 4]
    idx = _np.clip(_np.floor(tone * (n - 1) + thr), 0, n - 1).astype(int)
    rows = []
    for y in range(h):
        rows.append("".join(chars[idx[y, x]] if mask[y, x] else "." for x in range(w)))
    return rows


def merge_art(*layers):
    """Overlay art rows: later layers win where they are not '.'."""
    out = [list(r) for r in layers[0]]
    for L in layers[1:]:
        for y, row in enumerate(L):
            for x, c in enumerate(row):
                if c != ".":
                    out[y][x] = c
    return ["".join(r) for r in out]


def fin_card(w, h, base, tips, scallop=0.3, seed=1, spots=6, ray_px=2.0, fray=0.04, joint_px=7.0,
             mem_chars=CHARS[:10], ray_chars=DIGITS[:8], rim_k=0.18, k=1.0):
    """A ray fin painted texel by texel. base/tips: pixel coords (y down). Returns art rows (membrane chars + ray
    chars); map mem_chars to the membrane ramp (dark..light) and ray_chars to the ray ramp in the style's art_key."""
    rng = random.Random(seed)
    g = _grid(w, h)
    edges = []
    for i in range(len(tips) - 1):
        b0, b1, t0, t1 = base[i], base[i + 1], tips[i], tips[i + 1]
        mid_t = ((t0[0] + t1[0]) / 2, (t0[1] + t1[1]) / 2)
        mid_b = ((b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2)
        dip = scallop * (0.75 + 0.5 * rng.random())
        cx, cy = mid_t[0] + (mid_b[0] - mid_t[0]) * dip, mid_t[1] + (mid_b[1] - mid_t[1]) * dip
        a = (t0[0] + (b0[0] - t0[0]) * 0.06, t0[1] + (b0[1] - t0[1]) * 0.06)
        c = (t1[0] + (b1[0] - t1[0]) * 0.06, t1[1] + (b1[1] - t1[1]) * 0.06)
        edge = []
        for k in range(13):
            u = k / 12
            x = (1 - u) ** 2 * a[0] + 2 * (1 - u) * u * cx + u * u * c[0]
            y = (1 - u) ** 2 * a[1] + 2 * (1 - u) * u * cy + u * u * c[1]
            edge.append((x, y))
        edges.append(edge)
        _poly_fill(g, [b0] + edge + [b1], "m")
    mask = _np.array([[c == "m" for c in row] for row in g])
    ys, xs = _np.mgrid[0:h, 0:w] + 0.5
    # distance to the nearest ray and to the root line
    dray = _np.full((h, w), 1e9)
    for b, t in zip(base, tips):
        d, _ = _seg_dist(xs, ys, b, t)
        dray = _np.minimum(dray, d)
    droot = _np.full((h, w), 1e9)
    for b0, b1 in zip(base, base[1:]):
        d, _ = _seg_dist(xs, ys, b0, b1)
        droot = _np.minimum(droot, d)
    dedge = _np.full((h, w), 1e9)
    for e in edges:
        for p0, p1 in zip(e, e[1:]):
            d, _ = _seg_dist(xs, ys, p0, p1)
            dedge = _np.minimum(dedge, d)
    v = droot / (droot + dedge + 1e-6)        # 0 root .. 1 edge
    n1 = _vnoise(w, h, 9 * k, seed)
    n2 = _vnoise(w, h, 3 * k, seed + 1, 2)
    streak = _vnoise(w, h, 2.5 * k, seed + 2, 1)
    tone = 0.30 + 0.42 * v ** 0.8                                   # thin, bright toward the edge
    tone -= 0.16 * _np.exp(-dray / (2.2 * k))                       # folds against each ray
    tone += 0.10 * (n1 - 0.5) + 0.05 * (n2 - 0.5)
    tone += 0.05 * (streak - 0.5) * (v > 0.25)
    tone += rim_k * _np.exp(-dedge / (1.3 * k))                     # translucent rim
    tone -= 0.18 * _np.clip(1 - droot / (4.0 * k), 0, 1)            # thick root
    for _ in range(spots):                                           # dark blotches
        for _t in range(40):
            x, y = rng.randrange(w), rng.randrange(h)
            if mask[y, x] and 0.25 < v[y, x] < 0.85:
                r = rng.uniform(1.2, 2.4) * max(1.0, w / 60)
                d = _np.hypot(xs - x, ys - y)
                tone -= 0.22 * _np.clip(1 - d / r, 0, 1) ** 0.7
                break
    if fray:
        hole = (dedge < 1.6 * k) & (_vnoise(w, h, 1.5 * k, seed + 5, 1) < fray * 2.2)
        mask &= ~hole
    art_m = quantise(_np.clip(tone, 0, 1), mask, mem_chars, dither=0.55)
    # rays: thick at the root, joints, a lit edge
    rmask = _np.zeros((h, w), bool)
    rtone = _np.zeros((h, w))
    for b, t in zip(base, tips):
        d, tt = _seg_dist(xs, ys, b, t)
        L = math.hypot(t[0] - b[0], t[1] - b[1])
        wid = ray_px * (1.0 - 0.55 * tt) * 0.5 + 0.35
        on = d <= wid
        joint = (_np.mod(tt * L, joint_px) < k) & (tt > 0.12) & (tt < 0.92)
        rt = 0.55 + 0.35 * tt - 0.35 * joint + 0.12 * (n2 - 0.5)
        # lit side of the ray (toward the image top-left)
        side = ((xs - b[0]) * -(t[1] - b[1]) + (ys - b[1]) * (t[0] - b[0])) / (L + 1e-6)
        rt += 0.12 * (side < 0)
        upd = on & (~rmask | (rt > rtone))
        rtone[upd] = rt[upd]
        rmask |= on
    art_r = quantise(_np.clip(rtone, 0, 1), rmask, ray_chars, dither=0.3)
    return merge_art(art_m, art_r)


def chars_key(chars, ramp, lo=0, hi=None):
    """art_key mapping chars[i] -> ramp step lo..hi (spread evenly)."""
    hi = hi if hi is not None else lo + len(chars) - 1
    n = len(chars)
    return {c: f"{ramp}:{int(round(lo + (hi - lo) * i / max(1, n - 1)))}" for i, c in enumerate(chars)}
