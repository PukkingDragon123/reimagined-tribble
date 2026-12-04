"""Beastkin heads that replace the human head on the Limbo HumanRig: crow (Capt. Rook Marrowby, the Gilded Gull),
boar (Bristlebarr) and raccoon (Mags).

Kitbashed from the owner's `ibis_scribe` (loft skull + long chained beak, brow loft, side-set eyes), `soul_bull`
(heavy bovine cranium, brow ridges, deep orbits, muzzle and nose pad), `pipe_otter` (muzzle loft, prism eyes,
whisker cards, round ears) and `rexhood_bunny` (ear lofts on the hood surface, crest cards): re-proportioned to
real heads at human-head scale and painted as fur / glossy plumage at pixel-hd density.

Origin = the head joint (top of the neck), +Y up, +Z the face, 16 units = 1 m. Each head brings a fur / feather
neck sleeve that covers the rig's neck down to the collar. Feathers and tufts are cards placed on the skull surface
(Tube.point / Tube.normal) and oriented by frame (card_rot), so they lie on the form instead of floating.

    python art/lowpix/herokit/src/beast.py [crow|boar|raccoon ...] [--preview]  ->  art/lowpix/herokit/beast_*.json
"""
import math
import random
import sys

import numpy as np

from hk import Spec, chars_key, quantise, _vnoise, LOWER

PREVIEW = "--preview" in sys.argv
ONLY = [a for a in sys.argv[1:] if not a.startswith("--")]
D = 100.0
X3, Y3, Z3 = np.array([1.0, 0, 0]), np.array([0, 1.0, 0]), np.array([0, 0, 1.0])


# ------------------------------------------------------------------------------------------------ frames
def nrm(v):
    v = np.asarray(v, float)
    return v / (np.linalg.norm(v) + 1e-12)


def euler_xyz(X, Y, Z):
    """lowpix rotation [a, b, c] degrees (R = Rz(c) Ry(b) Rx(a)) of the frame whose columns are X, Y, Z."""
    M = np.column_stack([X, Y, Z])
    b = math.asin(max(-1.0, min(1.0, -M[2, 0])))
    a = math.atan2(M[2, 1], M[2, 2])
    c = math.atan2(M[1, 0], M[0, 0])
    return [round(math.degrees(a), 2), round(math.degrees(b), 2), round(math.degrees(c), 2)]


def card_rot(plane, up, normal):
    """Rotation that points a card's image-up along `up` (root -> tip) and its face along `normal`."""
    up = nrm(up)
    normal = np.asarray(normal, float)
    n = nrm(normal - up * np.dot(normal, up))
    if plane == "xy":
        Y, Z = up, n
        X = np.cross(Y, Z)
    elif plane == "yz":
        Y, X = up, n
        Z = np.cross(X, Y)
    else:  # xz: image-top = -Z, face = +Y
        Z, Y = -up, n
        X = np.cross(Y, Z)
    return euler_xyz(X, Y, Z)


def card_rot_x(xdir, normal):
    """xy card whose image-right (+X) runs along `xdir` (whiskers), facing `normal`."""
    X = nrm(xdir)
    normal = np.asarray(normal, float)
    Z = nrm(normal - X * np.dot(normal, X))
    return euler_xyz(X, np.cross(Z, X), Z)


def bone_rot(fwd, up=(0, 1, 0)):
    Z = nrm(fwd)
    up = np.asarray(up, float)
    Y = nrm(up - Z * np.dot(up, Z))
    return euler_xyz(np.cross(Y, Z), Y, Z)


def lerp3(a, b, t):
    return np.asarray(a, float) + (np.asarray(b, float) - np.asarray(a, float)) * t


class Tube:
    """A loft along +Z: rings (z, centre y, width, height), superellipse profile `rnd` (lowpix profile.round).
    point(z, th) / normal(z, th): th degrees around from the top (0), +X side (90), bottom (180), -X side (-90)."""

    def __init__(self, rings, rnd=2.2):
        self.r = sorted(rings)
        self.n = rnd

    def at(self, z):
        r = self.r
        if z <= r[0][0]:
            return r[0][1:]
        if z >= r[-1][0]:
            return r[-1][1:]
        for a, b in zip(r, r[1:]):
            if a[0] <= z <= b[0]:
                t = (z - a[0]) / (b[0] - a[0])
                t = t * t * (3 - 2 * t) * 0.35 + t * 0.65
                return tuple(a[i] + (b[i] - a[i]) * t for i in (1, 2, 3))

    def point(self, z, th, lift=0.0):
        yc, w, h = self.at(z)
        s, c = math.sin(math.radians(th)), math.cos(math.radians(th))
        e = 2.0 / self.n
        p = np.array([w / 2 * math.copysign(abs(s) ** e, s), yc + h / 2 * math.copysign(abs(c) ** e, c), z])
        if lift:
            p = p + self.normal(z, th) * lift
        return p

    def normal(self, z, th):
        d = 0.04
        tz = self.point(z + d, th) - self.point(z - d, th)
        tt = self.point(z, th + 2) - self.point(z, th - 2)
        return nrm(np.cross(tz, tt))

    def back(self, z, th):
        """unit tangent running backward (-Z) along the surface"""
        return nrm(self.point(z - 0.05, th) - self.point(z + 0.05, th))

    def rings(self):
        return [([0, yc, z], [w, h]) for z, yc, w, h in self.r]


def R3(v):
    return [round(float(x), 3) for x in v]


# ------------------------------------------------------------------------------------------------ painters
def plume_art(w, h, seed=1, lean=0.0, tip="round", lead=0.45, sheen=0.2, notches=1, base=0.4, chars=LOWER[:10]):
    """A contour feather texel by texel: root at the bottom row, tip at the top. Leading vane lit, barbs angled toward
    the tip, an iridescent sheen band, dark vane edges, a downy root and a pale shaft. Chars dark..light."""
    rng = np.random.default_rng(seed)
    ys, xs = np.mgrid[0:h, 0:w] + 0.5
    v = 1 - ys / h
    cx = w * lead + lean * v ** 2 * w * 0.35
    if tip == "round":
        prof = np.sqrt(np.clip(1 - np.clip((v - 0.66) / 0.34, 0, None) ** 2, 0, 1))
    else:
        prof = np.clip(1 - np.clip((v - 0.42) / 0.58, 0, None) ** 1.25, 0, 1)
    rootk = np.clip((v + 0.03) / 0.14, 0, 1) ** 0.7
    left = (w * lead - 0.5) * prof * rootk
    right = (w * (1 - lead) - 0.5) * prof * rootk
    dx = xs - cx
    mask = (dx >= -left) & (dx <= right) & (prof > 0.02)
    u = np.where(dx < 0, -dx / np.maximum(left, 1e-3), dx / np.maximum(right, 1e-3))
    side = np.where(dx < 0, 1.0, -1.0)
    n1 = _vnoise(w, h, max(2.0, w / 5), seed)
    barb = np.sin((ys + np.abs(dx) * 0.85) * (2 * np.pi / 2.6) + n1 * 5.0)
    tone = base + 0.07 * side + 0.1 * (1 - np.clip(u, 0, 1)) ** 0.6 - 0.05
    tone += 0.06 * barb * (u > 0.06)
    tone += sheen * np.exp(-((v - 0.6 + 0.16 * u * side) ** 2) / 0.02)
    tone -= 0.22 * np.clip((u - 0.78) / 0.22, 0, 1)
    tone -= 0.2 * np.clip(1 - v / 0.15, 0, 1)
    tone += 0.08 * (n1 - 0.5)
    shaft = (np.abs(dx) < 0.45 + 0.8 * (1 - v)) & (v < 0.95)
    tone = np.where(shaft, 0.5 + 0.22 * v, tone)
    for _ in range(notches):
        y0 = rng.uniform(0.3, 0.8) * h
        sd = rng.choice([-1.0, 1.0])
        slit = (np.abs((ys - y0) + np.abs(dx) * 0.85) < 0.8) & (u > 0.4) & (np.sign(-dx) == sd)
        mask &= ~slit
    return quantise(np.clip(tone, 0, 1), mask, chars, dither=0.3)


def tuft_art(w, h, seed, n=None, spread=0.5, chars="ABCDEFGH", root_dark=0.35, tip_light=0.25, base=(0.42, 0.7)):
    """A tuft of hair / bristle strands: roots along the bottom row, tapering to points at the top (image-up = root ->
    tip). Strands darken at the root and lighten at the tips (grizzle). Chars dark..light."""
    rng = random.Random(seed)
    n = n or max(8, int(w * 0.55))
    tone = np.full((h, w), -1.0)
    for _ in range(n):
        x0 = rng.uniform(0.18, 0.82) * w
        L = rng.uniform(0.5, 1.0) * h
        lean = (x0 / w - 0.5) * spread * w + rng.uniform(-0.1, 0.1) * w
        wid = rng.uniform(0.8, 1.7) * max(1.0, w / 44)
        b0 = rng.uniform(*base)
        tipk = tip_light * rng.uniform(0.5, 1.3)
        for k in range(int(L)):
            t = k / max(1.0, L)
            y = h - 1 - k
            x = x0 + lean * t * t
            half = wid * (1 - t) ** 0.8 + 0.3
            for xi in range(max(0, int(x - half)), min(w, int(x + half) + 1)):
                if abs(xi + 0.5 - x) <= half:
                    edge = abs(xi + 0.5 - x) / half
                    v = b0 - root_dark * (1 - t) ** 2 + tipk * t ** 2.5 - 0.08 * edge + rng.uniform(-0.03, 0.03)
                    tone[y, xi] = max(tone[y, xi], v)
    mask = tone >= 0
    return quantise(np.clip(tone, 0, 1), mask, chars, dither=0.3)


def eye_art(n, iris=0.86, pupil=0.3, seed=1):
    """An animal eye face-on: dark limbal ring, radially streaked iris (0..3), pupil k, glints w, rim r."""
    ys, xs = np.mgrid[0:n, 0:n] + 0.5
    c = n / 2
    r = np.hypot(xs - c, ys - c) / c
    ang = np.arctan2(ys - c, xs - c)
    nz = _vnoise(n, n, max(2, n / 8), seed)
    art = [["." for _ in range(n)] for _ in range(n)]
    for y in range(n):
        for x in range(n):
            rr = r[y, x]
            if rr >= 1.0:
                continue
            if rr > 0.94:
                ch = "r"
            elif rr > iris:
                ch = "0"
            elif rr < pupil:
                ch = "k"
            else:
                t = (rr - pupil) / (iris - pupil)
                streak = 0.5 + 0.5 * math.sin(ang[y, x] * 11 + nz[y, x] * 7)
                v = 0.3 + 0.45 * (1 - t) * (0.6 + 0.4 * streak) + 0.2 * nz[y, x] - 0.25 * (y < c * 0.75)
                ch = "0123"[int(np.clip(v * 4, 0, 3))]
            art[y][x] = ch
    g = max(1, n // 10)
    gx, gy = int(n * 0.3), int(n * 0.28)
    for dy in range(g + 1):
        for dx in range(g + 1):
            if (dx - g / 2) ** 2 + (dy - g / 2) ** 2 <= (g / 2 + 0.3) ** 2:
                art[gy + dy][gx + dx] = "w"
    art[int(n * 0.64)][int(n * 0.66)] = "w"
    return ["".join(row) for row in art]


def nostril_art(w, h):
    """A wet nostril: dark cavity, a soft inner wall, a lit rim on top. Chars k (cavity) m (wall) l (lit rim)."""
    ys, xs = np.mgrid[0:h, 0:w] + 0.5
    u, v = (xs - w / 2) / (w / 2), (ys - h / 2) / (h / 2)
    r = np.hypot(u, v)
    art = []
    for y in range(h):
        row = ""
        for x in range(w):
            rr = r[y, x]
            if rr >= 1:
                row += "."
            elif rr > 0.78:
                row += "l" if v[y, x] < -0.2 else "m"
            elif rr > 0.55 and v[y, x] < 0:
                row += "m"
            else:
                row += "k"
        art.append(row)
    return art


def whisker_art(w, h, seed, n=3):
    rng = random.Random(seed)
    g = [["." for _ in range(w)] for _ in range(h)]
    for k in range(n):
        y0 = h * (0.2 + 0.6 * k / max(1, n - 1))
        bend = rng.uniform(0.1, 0.35) * h * (1 if k >= n / 2 else -1)
        L = rng.uniform(0.75, 1.0) * w
        for x in range(int(L)):
            t = x / w
            y = int(y0 + bend * t * t)
            if 0 <= y < h:
                g[y][x] = "w" if t > 0.12 else "d"
    return ["".join(r) for r in g]


def chain_art(n_links, lw=7, lh=10):
    """A fine gold chain hanging down: alternating face-on and edge-on links. g lit, d dark."""
    H = n_links * (lh - 3) + 3
    g = [["." for _ in range(lw)] for _ in range(H)]
    for i in range(n_links):
        y0 = i * (lh - 3)
        for y in range(lh):
            for x in range(lw):
                u, v = (x + 0.5 - lw / 2) / (lw / 2), (y + 0.5 - lh / 2) / (lh / 2)
                rr = u * u + v * v
                if i % 2 == 0:
                    if 0.4 < rr < 1.0:
                        g[y0 + y][x] = "g" if u < 0.2 else "d"
                elif abs(u) < 0.32 and abs(v) < 0.95:
                    g[y0 + y][x] = "g" if u < 0 else "d"
    return ["".join(r) for r in g]


# ------------------------------------------------------------------------------------------------ shared builders
def neck_sleeve(S, style, r0=1.0, r1=1.18, z=-0.15, top=0.7):
    S.loft("neck_sleeve", None, [([0, -2.45, z - 0.15], [r1 * 2.3, r1 * 2.15]), ([0, -1.45, z - 0.05], [r0 * 2.05, r0 * 2.0]),
                                 ([0, -0.3, z], [r0 * 2.1, r0 * 2.15]), ([0, top, z + 0.1], [r0 * 2.2, r0 * 2.25])],
           style, sides=12, rnd=2.2, subdiv=1, caps=(False, False))


def add_eye(S, name, pos, fwd, size, style_eye, lid_style, key, art, heavy=0.0, lid_tube=0.12):
    """Eye bone at `pos` looking along `fwd`: a domed glossy ball (prism, iris stamped on the front cap), a lid ring
    and an optional heavy upper lid (heavy 0..1 hoods the top of the eye: smug / deep-set)."""
    S.bone(name, None, R3(pos), rot=bone_rot(fwd))
    cap = int(size * 0.72 * D) - 2
    S.prism(name + "_ball", name, 14, [size, size, size * 0.4], [0, 0, 0], style_eye, hide=["back"], front_scale=[0.72, 0.72],
            paint={"stamps": [{"face": "front", "at": "center", "art": art(cap), "key": key}]})
    n = 14
    rr = size * 0.5
    S.loft(name + "_lid", name, [([rr * math.sin(2 * math.pi * i / n), rr * math.cos(2 * math.pi * i / n), size * 0.06],
                                  [lid_tube, lid_tube * 1.2]) for i in range(n + 1)],
           lid_style, sides=5, rnd=2.0, subdiv=0, caps=(False, False))
    if heavy > 0:
        m = 9
        pts = []
        for i in range(m + 1):
            a = math.radians(-105 + 210 * i / m)
            pts.append(([rr * 0.9 * math.sin(a), rr * (0.86 - 0.3 * heavy) * math.cos(a) + rr * 0.05, size * 0.2],
                        [lid_tube * 1.5, lid_tube * (1.4 + 1.6 * heavy) * (0.55 + 0.45 * math.cos(a))]))
        S.loft(name + "_hood", name, pts, lid_style, sides=6, rnd=2.2, subdiv=1, caps=(True, True))


def spec(slug, name, desc, bases):
    S = Spec(slug + ("_preview" if PREVIEW else ""), name, desc, D, 3000, colors=128, bases=bases)
    S.light = {"dir": [-0.5, 1.0, 0.75], "strength": 0.9, "gradient": 0.3, "ao": 0.7, "ao_height": 2.0}
    S.normal_strength = 2.4
    S.render = {"background": "#26302c", "hero": [34, 14], "shadow": 0.4}
    S.ramp("proxy", ["#2a2522", "#3b3430", "#4f4741", "#655b53"])
    S.style("proxy", {"ramp": "proxy", "tone": 2, "light": 0.8})
    return S


def card_style(S, name, ramp, key):
    S.style(name, {"ramp": ramp, "tone": 4, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                   "art_key": key})


def fur_op(flow, size, **kw):
    """lowpix `fur` paint op: staggered rows of locks lying along `flow` (part frame), root dark -> tip light, strands,
    the shadow each row casts on the next and dark undercoat in the gaps. size = [lock width, row spacing] units."""
    d = {"id": "locks", "op": "fur", "flow": list(flow), "flow_cap": [0, -1, 0], "size": list(size), "length": 1.8,
         "length_jitter": 0.3, "curl": 0.35, "gradient": 2.4, "edge": 0.85, "side": 0.55, "strands": 0.5, "jitter": 0.35,
         "under": -1.9, "shadow": -1.3, "matted": 0.12, "matted_shift": -0.6, "tip_from": 0.7, "tip_shift": 1.6,
         "shadow_px": 1.5}
    d.update(kw)
    return d


def fine_brush(ramps):
    """small strokes (units: 0.06 = 6 px at D 100) along the loft path, fur marks on the given ramps"""
    return {"flow": "path", "length": 0.06, "width": 0.02, "rough": 0.35, "overshoot": 0.2, "textures": {r: "fur" for r in ramps}}


def preview_body(S):
    if PREVIEW:
        S.loft("proxy_shoulders", None, [([0, -5.2, -0.4], [9.0, 4.0]), ([0, -3.3, -0.4], [7.4, 3.4]), ([0, -2.4, -0.3], [2.6, 2.5])],
               "proxy", sides=10, rnd=2.4, subdiv=1)


def tuft(S, name, plane, art, root, up, normal, L, style, parent=None):
    rot = card_rot(plane, up, normal)
    off = [0, 0, -L / 2] if plane == "xz" else [0, L / 2, 0]
    S.card(name, parent, plane, art, pivot=R3(root), style=style, offset=off, rot=rot)
    return name


# ------------------------------------------------------------------------------------------------ crow
def build_crow():
    S = spec("beast_crow", "Beastkin Crow Head (Capt. Rook Marrowby)",
             "A vain crow's head: glossy blue-black plumage lying in rows, a swept-back crest, shaggy throat hackles, "
             "nasal bristles over a long ridged beak with a gold ring near its tip, pale gold side-set eyes under smug "
             "lids and a gold monocle on a fine chain.", ["ibis_scribe", "rexhood_bunny"])
    S.ramp("plume", ["#030305", "#06070b", "#0a0c13", "#10141e", "#171d2b", "#202a3e", "#2b3754", "#3b4a70", "#536894", "#7a90bd"])
    S.ramp("beak", ["#050505", "#0c0c0d", "#151517", "#202023", "#2d2d31", "#3f3f44", "#58585e"])
    S.ramp("gold", ["#2a1a06", "#4a300c", "#6e4a15", "#94671f", "#b8862c", "#d6a640", "#ecc865", "#f8e6a0"])
    S.ramp("iris", ["#3a2408", "#7a5016", "#b8892e", "#e2bc62"])
    S.ramp("glint", ["#d8dde6", "#ffffff"])
    S.ramp("skin", ["#0e0e10", "#1a1a1e", "#27272c"])
    # small contour feathers lying flat and smooth (a crow's head reads glossy, not scaly): fine low-contrast locks,
    # soft outlines; the blue sheen comes from the low roughness, not from painted highlights
    S.style("plumage", {"ramp": "plume", "tone": 3.3, "light": 0.5, "brush": fine_brush(["plume"]),
                        "rim": {"light": 1, "dark": 1, "light_shift": 1.0, "dark_shift": -0.8},
                        "layers": [fur_op([0, -0.25, -1], [0.1, 0.075], length=2.3, taper=0.55, point=1.6, curl=0.08, gradient=0.9,
                                          edge=0.3, side=0.25, outline=-0.35, strands=0.22, jitter=0.25, under=-0.6, shadow=-0.5,
                                          matted=0.04, tip_shift=0.5),
                                   {"id": "cluster", "op": "noise", "scale": 0.9, "amount": 0.45},
                                   {"id": "sheen", "op": "gloss", "post": True, "dash": True, "length": 5, "inset": 1, "density": 0.2,
                                    "shift": 1.0}]})
    S.style("plumage_neck", {"ramp": "plume", "tone": 3.1, "light": 0.5, "brush": fine_brush(["plume"]),
                             "layers": [fur_op([0, -1, -0.25], [0.13, 0.1], length=2.1, taper=0.45, point=1.8, curl=0.2, gradient=1.2,
                                               edge=0.4, side=0.3, outline=-0.45, strands=0.3, jitter=0.3, under=-0.9, shadow=-0.7,
                                               tip_shift=0.8),
                                        {"id": "cluster", "op": "noise", "scale": 0.7, "amount": 0.5}]})
    S.style("beak", {"ramp": "beak", "tone": 2.4, "light": 0.7, "rim": {"light": 1, "dark": 1, "light_shift": 1.0, "dark_shift": -1.0},
                     "brush": {"flow": "path", "length": 0.12, "width": 0.03, "rough": 0.3, "textures": {"beak": "organic"}},
                     "layers": [{"id": "pits", "op": "noise", "scale": 0.06, "amount": 0.6},
                                {"id": "streak", "op": "noise", "scale": 0.35, "amount": 0.7},
                                {"id": "scuff", "op": "wear", "width": 1, "density": 0.3, "shift": 1.1, "post": True}]})
    S.style("gold", {"ramp": "gold", "tone": 5.0, "light": 0.6, "rim": {"light": 1, "dark": 1, "light_shift": 1.8, "dark_shift": -1.4},
                     "layers": [{"id": "wear", "op": "wear", "width": 1, "density": 0.4, "shift": 1.5, "post": True}]})
    S.style("eye", {"ramp": "skin", "tone": 0, "light": 0.0, "brush": {"off": True}, "rim": {"light": 0, "dark": 0}})
    S.style("lid", {"ramp": "plume", "tone": 2.4, "light": 0.6, "brush": fine_brush(["plume"])})
    card_style(S, "feather", "plume", chars_key(LOWER[:10], "plume", 0, 9))
    card_style(S, "chain", "gold", {"g": "gold:6", "d": "gold:2"})
    S.mats.update({"plume": {"rough": 0.34, "relief": 0.45, "rough_var": 0.16}, "beak": {"rough": 0.42, "relief": 0.7, "rough_var": 0.2},
                   "gold": {"metal": 0.92, "rough": 0.28, "relief": 0.9}, "iris": {"rough": 0.04, "relief": 0.05},
                   "glint": {"rough": 0.04, "relief": 0.0}, "skin": {"rough": 0.08, "relief": 0.3}})

    # a raven's head, not a ball: flat crown sloping into a deep beak base (the culmen continues the forehead line),
    # the skull narrowing forward to take the beak, the chin running into the gape
    sk = Tube([(-1.7, 1.6, 1.25, 1.35), (-1.25, 1.66, 2.05, 2.3), (-0.5, 1.74, 2.4, 2.62), (0.35, 1.74, 2.3, 2.52),
               (1.05, 1.68, 1.98, 2.2), (1.6, 1.62, 1.66, 1.8), (2.0, 1.6, 1.42, 1.48)], rnd=2.2)
    neck_sleeve(S, "plumage_neck", r0=0.95, r1=1.12)
    S.loft("skull", None, sk.rings(), "plumage", sides=14, rnd=2.2, subdiv=2, caps=(True, True))
    S.loft("throat", None, [([0, 0.25, -0.6], [1.9, 1.4]), ([0, 0.5, 0.5], [1.8, 1.25]), ([0, 0.8, 1.45], [1.2, 0.8])], "plumage",
           sides=10, rnd=2.2, subdiv=1)
    # beak: deep at the base, ridged upper mandible curving down to a hook over the lower one, gold ring near the tip
    S.loft("beak_upper", None, [([0, 1.6, 1.7], [1.44, 1.5]), ([0, 1.52, 2.45], [1.12, 1.16]), ([0, 1.36, 3.25], [0.8, 0.8]),
                                ([0, 1.17, 3.95], [0.5, 0.5]), ([0, 0.98, 4.45], [0.24, 0.26]), ([0, 0.78, 4.7], [0.05, 0.05])],
           "beak", sides=8, rnd=1.8, angle=22.5, subdiv=2, caps=(True, True))
    S.bone("jaw", None, [0, 0.9, 1.7])
    S.loft("beak_lower", "jaw", [([0, -0.18, 0.1], [1.2, 0.52]), ([0, -0.2, 0.9], [0.95, 0.44]), ([0, -0.2, 1.7], [0.62, 0.3]),
                                 ([0, -0.17, 2.35], [0.28, 0.16]), ([0, -0.13, 2.7], [0.05, 0.05])], "beak", sides=8, rnd=1.8,
           subdiv=1, caps=(True, True))
    n = 12
    S.loft("beak_ring", None, [([0.3 * math.sin(2 * math.pi * i / n), 1.22 + 0.3 * math.cos(2 * math.pi * i / n), 3.82],
                                [0.09, 0.13]) for i in range(n + 1)], "gold", sides=5, rnd=2.0, subdiv=0, caps=(False, False))
    # eyes: pale gold irises, side-set level with the beak base, smug heavy lids; brow ridges over them
    key = {**chars_key("0123", "iris", 0, 3), "k": "skin:0", "w": "glint:1", "r": "skin:1"}
    eyes = {}
    for sx, nm in ((1, "L"), (-1, "R")):
        th = sx * 72
        p = sk.point(1.1, th) - sk.normal(1.1, th) * 0.02
        f = nrm(sk.normal(1.1, th) + 0.3 * Z3)
        eyes[nm] = (p, f)
        add_eye(S, f"eye_{nm}", p, f, 0.6, "eye", "lid", key, lambda c: eye_art(c, iris=0.88, pupil=0.3, seed=3), heavy=0.3,
                lid_tube=0.1)
        a, b = sk.point(1.5, sx * 36, 0.05), sk.point(0.7, sx * 54, 0.09)
        S.loft(f"brow_{nm}", None, [(R3(a), [0.3, 0.2]), (R3(lerp3(a, b, 0.5) + np.array([0, 0.05, 0])), [0.38, 0.26]), (R3(b), [0.26, 0.18])],
               "plumage", sides=7, rnd=2.2, subdiv=1)
    # gold monocle over the left eye (own bone, so blinks do not squash it) + its chain
    p, f = eyes["L"]
    S.bone("monocle", None, R3(p + f * 0.2), rot=bone_rot(f))
    m = 18
    S.loft("monocle_rim", "monocle", [([0.42 * math.sin(2 * math.pi * i / m), 0.42 * math.cos(2 * math.pi * i / m), 0], [0.065, 0.1])
                                      for i in range(m + 1)], "gold", sides=5, rnd=2.0, subdiv=0, caps=(False, False))
    ch = chain_art(19)
    S.card("monocle_chain", "monocle", "xy", ch, pivot=[0.3, -0.3, -0.02], style="chain", offset=[0, -len(ch) / (2 * D), 0],
           rot=[0, 0, 24])
    # nasal bristles lying forward over the beak base
    for k, x in enumerate((-0.42, -0.21, 0.0, 0.21, 0.42)):
        L = 0.95 - abs(x) * 0.5
        art = plume_art(int(0.32 * D), int(L * D), seed=40 + k, tip="point", lead=0.5, sheen=0.06, notches=0, base=0.3)
        root = np.array([x, 2.32 - abs(x) * 0.55, 1.55])
        tuft(S, f"bristle_{k}", "xz", art, root, [x * 0.45, -0.3, 1.0], [x * 1.4, 1.0, 0.25], L, "feather")
    # swept-back crest along the crown (the vain quiff): feathers follow the skull, lifting off it toward the back
    crest = []
    for k in range(7):
        z = 0.7 - k * 0.36
        L = 0.85 + 0.14 * k
        root = sk.point(z, 0) - np.array([0, 0.05, 0])
        tip = sk.point(z - L * 0.92, 0)
        lift = math.radians(2 + 3.2 * k)
        c = nrm(tip - root)
        d = math.cos(lift) * c + math.sin(lift) * sk.normal(z - L * 0.5, 0)
        art = plume_art(int((0.34 + 0.02 * k) * D), int(L * D), seed=60 + k, lean=0.15, tip="round", sheen=0.24)
        crest.append(tuft(S, f"crest_{k}", "yz", art, root, d, X3, L, "feather"))
        if k % 2 == 1:
            for sx, nm in ((1, "L"), (-1, "R")):
                art2 = plume_art(int(0.32 * D), int(L * 0.85 * D), seed=70 + k + (sx > 0), lean=0.1, tip="round", sheen=0.24)
                crest.append(tuft(S, f"crest_{k}{nm}", "yz", art2, root + np.array([sx * 0.12, -0.04, 0]), d + sx * 0.22 * X3,
                                  [1, -sx * 0.25, 0], L * 0.85, "feather"))
    # crown + ear coverts: feathers lying back flush on the skull, two rows per side
    cover = []
    for sx, nm in ((1, "L"), (-1, "R")):
        for row, (th, zs) in enumerate(((38, (0.75, 0.25, -0.25, -0.75)), (74, (0.25, -0.25, -0.75)))):
            for j, z in enumerate(zs):
                t = sx * th
                L = 0.62 + 0.05 * j
                root = sk.point(z, t, 0.02)
                tip = sk.point(z - L * 0.95, sx * (th + 4), 0.06)
                art = plume_art(int(0.44 * D), int(L * D), seed=100 + row * 10 + j + (sx > 0) * 50, lean=-0.2 * sx, tip="round",
                                sheen=0.22, notches=1)
                cover.append(tuft(S, f"cover_{nm}{row}{j}", "xz", art, root, tip - root, sk.normal(z - L * 0.5, t), L, "feather"))
    # throat hackles: two shaggy rings of pointed feathers hanging over the neck
    hackles = []
    for ring, (cnt, y0, rad, L0) in enumerate(((17, 0.55, 0.98, 1.25), (16, -0.25, 1.02, 1.1), (15, -1.0, 1.06, 0.95))):
        for k in range(cnt):
            a = math.radians(-160 + 320 * (k + 0.5 * (ring % 2)) / (cnt - 1 + 0.5 * (ring % 2)))
            rdir = np.array([math.sin(a), 0, math.cos(a)])
            front = max(0.0, math.cos(a)) * (ring == 0)
            root = np.array([rad * math.sin(a), y0 + 0.25 * front, -0.1 + (rad + 0.2 * front) * math.cos(a)])
            L = L0 + 0.3 * front + random.Random(k + ring * 31).uniform(-0.12, 0.12)
            d = nrm(-Y3 + (0.2 + 0.05 * ring) * rdir)
            art = plume_art(int(0.42 * D), int(L * D), seed=200 + k + ring * 20, lean=random.Random(k).uniform(-0.3, 0.3),
                            tip="point", sheen=0.1, notches=1, base=0.36)
            hackles.append(tuft(S, f"hackle_{ring}_{k}", "xy", art, root, d, rdir, L, "feather"))
    preview_body(S)
    blink = [[0, [0, 0, 0]], [1.6, [0, 0, 0]], [1.66, [0, -0.85, 0]], [1.76, [0, 0, 0]], [4.0, [0, 0, 0]]]
    S.clip("idle", 4.0, [
        {"parts": crest, "wave": {"axis": "x", "amp": 1.6, "cycles": 1, "lag": 0.05}},
        {"parts": hackles, "wave": {"axis": "x", "amp": 2.4, "cycles": 1, "lag": 0.03}},
        {"part": "jaw", "keys": [[0, [0, 0, 0]], [2.9, [0, 0, 0]], [3.02, [7, 0, 0]], [3.2, [0, 0, 0]], [4.0, [0, 0, 0]]]},
        {"part": "eye_L", "channel": "scale", "keys": blink},
        {"part": "eye_R", "channel": "scale", "keys": blink},
        {"part": "monocle_chain", "osc": {"axis": "z", "amp": 3, "cycles": 1}},
    ])
    S.clip("flare", 1.6, [
        {"parts": crest, "keys": [[0, [0, 0, 0]], [0.25, [34, 0, 0], "out_back"], [1.2, [30, 0, 0]], [1.6, [0, 0, 0]]]},
        {"parts": cover, "keys": [[0, [0, 0, 0]], [0.25, [22, 0, 0], "out_back"], [1.2, [18, 0, 0]], [1.6, [0, 0, 0]]]},
        {"parts": hackles, "keys": [[0, [0, 0, 0]], [0.25, [26, 0, 0], "out_back"], [1.2, [22, 0, 0]], [1.6, [0, 0, 0]]]},
        {"part": "jaw", "keys": [[0, [0, 0, 0]], [0.2, [22, 0, 0], "out_back"], [0.9, [18, 0, 0]], [1.3, [0, 0, 0]]]},
    ], loop=False)
    return S.save()


# ------------------------------------------------------------------------------------------------ boar
def build_boar():
    S = spec("beast_boar", "Beastkin Boar Head (Bristlebarr)",
             "A big old boar's head: grizzled bristle fur, a stiff mane from brow to nape, a leathery snout disc, "
             "yellowed tusks curling up from the jaw, small deep-set eyes under heavy brows, leaf ears (the right one "
             "torn short) and pale claw scars across the snout and cheek.", ["soul_bull", "pipe_otter"])
    S.ramp("fur", ["#0b0806", "#140e0a", "#1e150f", "#291d14", "#36271b", "#453223", "#56402d", "#6a5039", "#80654a", "#9c8062"])
    S.ramp("snout", ["#171112", "#261d1e", "#372b2b", "#4a3a39", "#5e4b48", "#745d58", "#8b726b"])
    S.ramp("ivory", ["#2f2818", "#4c4229", "#6c6040", "#8e8159", "#ada073", "#c8bc92", "#e0d6b4"])
    S.ramp("iris", ["#1a0e06", "#3c220d", "#5e3a16", "#82561f"])
    S.ramp("glint", ["#d8dde6", "#ffffff"])
    S.ramp("scar", ["#4a3530", "#634841", "#7c5f56", "#94776c", "#ab9083"])
    S.ramp("dark", ["#070504", "#120c09", "#1e1510"])
    bristle_fur = dict(size=[0.22, 0.17], length=1.9, length_jitter=0.35, curl=0.45, gradient=2.6, edge=0.9, side=0.6, strands=0.6,
                       jitter=0.4, under=-2.0, matted=0.15, matted_shift=-0.7, tip_from=0.68, tip_shift=1.9)
    S.style("fur", {"ramp": "fur", "tone": 4.2, "light": 0.5, "brush": fine_brush(["fur"]),
                    "rim": {"light": 1, "dark": 1, "light_shift": 1.2, "dark_shift": -1.1},
                    "layers": [{"id": "mottle", "op": "noise", "scale": 0.9, "amount": 0.8},
                               fur_op([0, -0.3, -1], **bristle_fur)]})
    S.style("fur_neck", {"ramp": "fur", "tone": 4.0, "light": 0.5, "brush": fine_brush(["fur"]),
                         "layers": [{"id": "mottle", "op": "noise", "scale": 0.9, "amount": 0.8},
                                    fur_op([0, -1, -0.35], **bristle_fur)]})
    S.style("fur_ear", {"ramp": "fur", "tone": 4.0, "light": 0.5, "brush": fine_brush(["fur"]),
                        "layers": [fur_op([0, 1, 0], **dict(bristle_fur, size=[0.16, 0.12], length=1.7))]})
    S.style("snout", {"ramp": "snout", "tone": 3.4, "light": 0.6, "rim": {"light": 1, "dark": 1, "light_shift": 1.3, "dark_shift": -1.2},
                      "layers": [{"id": "wrinkles", "op": "stripes", "axis": "y", "period": 0.11, "width": 0.22, "shift": -1.0,
                                  "wobble": 1.2},
                                 {"id": "mud", "op": "patches", "scale": 0.5, "threshold": 0.62, "ramp": "fur", "tone": 3},
                                 {"id": "pores", "op": "noise", "scale": 0.04, "amount": 1.2},
                                 {"id": "wet", "op": "gloss", "post": True, "dash": False, "density": 0.25, "shift": 1.6}]})
    S.style("ivory", {"ramp": "ivory", "tone": 4.6, "light": 0.6, "rim": {"light": 1, "dark": 1, "light_shift": 1.5, "dark_shift": -1.2},
                      "layers": [{"id": "rings", "op": "stripes", "axis": "path", "period": 0.16, "width": 0.2, "shift": -0.8},
                                 {"id": "stain", "op": "band", "axis": "path", "from": 0.0, "to": 0.4, "shift": -1.8},
                                 {"id": "chips", "op": "wear", "width": 1, "density": 0.4, "shift": 1.4, "post": True}]})
    S.style("eye", {"ramp": "dark", "tone": 0, "light": 0.0, "brush": {"off": True}, "rim": {"light": 0, "dark": 0}})
    S.style("lid", {"ramp": "snout", "tone": 1.6, "light": 0.6})
    card_style(S, "bristle", "fur", chars_key("ABCDEFGH", "fur", 1, 9))
    S.mats.update({"fur": {"rough": 0.84, "relief": 1.5, "rough_var": 0.1}, "snout": {"rough": 0.45, "relief": 1.4},
                   "ivory": {"rough": 0.4, "relief": 1.0}, "iris": {"rough": 0.04, "relief": 0.05}, "glint": {"rough": 0.04},
                   "scar": {"rough": 0.6, "relief": 0.4}, "dark": {"rough": 0.1, "relief": 0.2}})

    sk = Tube([(-1.75, 1.85, 2.0, 2.2), (-1.05, 1.95, 3.1, 3.25), (-0.1, 1.82, 3.5, 3.35), (0.75, 1.62, 3.2, 2.95),
               (1.6, 1.36, 2.45, 2.25), (2.35, 1.16, 1.95, 1.8), (2.95, 1.06, 1.72, 1.58), (3.4, 1.02, 1.62, 1.5)], rnd=2.3)

    def scar(p0, p1, n=8, r=0.07):
        a, b = sk.point(*p0), sk.point(*p1)
        n = max(n, int(np.linalg.norm(b - a) / (r * 0.55)) + 1)
        out = []
        for i in range(n):
            t = i / (n - 1)
            z, th = p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t
            out.append(R3(sk.point(z, th)) + [round(r * (1 - 0.5 * abs(2 * t - 1)), 3)])
        return out

    scars = scar((2.0, -40), (2.95, 24), 10, 0.06) + scar((0.6, 72), (1.4, 104), 7, 0.055) + scar((0.88, 68), (1.66, 99), 7, 0.055) \
        + scar((1.16, 66), (1.88, 93), 6, 0.045)
    neck_sleeve(S, "fur_neck", r0=1.28, r1=1.5, z=-0.35)
    S.loft("skull", None, sk.rings(), "fur", sides=14, rnd=2.3, subdiv=2, caps=(True, False),
           paint={"layers": [{"id": "scars", "op": "spots", "centers": scars, "ramp": "scar", "tone": 2.4, "roughness": 0.2,
                              "bevel": {"shadow": 1, "highlight": 1, "shadow_shift": -1.0, "highlight_shift": 0.9}},
                             {"id": "scar_grain", "op": "noise", "scale": 0.05, "amount": 0.6, "ramps": ["scar"]}]})
    nos = nostril_art(int(0.24 * D), int(0.36 * D))
    nkey = {"k": "dark:0", "m": "snout:1", "l": "snout:5"}
    S.prism("snout_disc", None, 16, [1.62, 1.5, 0.28], [0, 1.02, 3.48], "snout", front_scale=[0.9, 0.88],
            paint={"stamps": [{"face": "front", "at": "center", "offset": [-int(0.3 * D), 0], "art": nos, "key": nkey},
                              {"face": "front", "at": "center", "offset": [int(0.3 * D), 0], "art": nos, "key": nkey}]})
    S.bone("jaw", None, [0, 0.62, 0.4])
    S.loft("jaw_l", "jaw", [([0, 0, -0.6], [2.6, 1.15]), ([0, -0.06, 0.6], [2.3, 1.0]), ([0, -0.02, 1.7], [1.7, 0.75]),
                            ([0, 0.04, 2.5], [1.25, 0.55]), ([0, 0.1, 2.9], [0.9, 0.4])], "fur", sides=10, rnd=2.2, subdiv=1)
    for sx, nm in ((1, "L"), (-1, "R")):
        S.loft(f"tusk_{nm}", "jaw", [([sx * 0.58, 0.2, 2.35], [0.36, 0.38]), ([sx * 0.82, 0.78, 2.56], [0.31, 0.33]),
                                     ([sx * 1.08, 1.3, 2.45], [0.24, 0.26]), ([sx * 1.26, 1.66, 2.18], [0.14, 0.15]),
                                     ([sx * 1.31, 1.82, 1.96], [0.03, 0.03])], "ivory", sides=7, rnd=2.0, subdiv=1)
        S.loft(f"tusk_up_{nm}", None, [([sx * 0.66, 0.88, 3.05], [0.22, 0.22]), ([sx * 0.84, 1.22, 3.12], [0.16, 0.16]),
                                       ([sx * 0.98, 1.46, 3.0], [0.04, 0.04])], "ivory", sides=6, rnd=2.0, subdiv=1)
        a, b = sk.point(1.55, sx * 26, 0.1), sk.point(0.55, sx * 56, 0.14)
        S.loft(f"brow_{nm}", None, [(R3(a), [0.42, 0.34]), (R3(lerp3(a, b, 0.5) + np.array([0, 0.1, 0])), [0.6, 0.46]), (R3(b), [0.42, 0.34])],
               "fur", sides=8, rnd=2.2, subdiv=1)
    # ears: leaf-shaped, standing up and out, facing forward-out; the right one torn short
    for sx, nm in ((1, "L"), (-1, "R")):
        root = sk.point(-0.75, sx * 46, -0.1)
        S.bone(f"ear_{nm}", None, R3(root), rot=[-8, sx * 28, -sx * 18])
        tip = 1.0 if sx > 0 else 0.78
        S.loft(f"ear_{nm}_l", f"ear_{nm}", [([0, 0, 0], [0.95, 0.3]), ([sx * 0.18, 0.55 * tip, -0.04], [1.0, 0.22]),
                                            ([sx * 0.34, 1.1 * tip, -0.1], [0.66, 0.16]),
                                            ([sx * 0.42, 1.45 * tip, -0.14], [0.08 if sx > 0 else 0.3, 0.06])],
               "fur_ear", sides=6, rnd=2.4, subdiv=1, up=[0, 0, 1])
    key = {**chars_key("0123", "iris", 0, 3), "k": "dark:0", "w": "glint:1", "r": "dark:1"}
    for sx, nm in ((1, "L"), (-1, "R")):
        th = sx * 60
        p = sk.point(1.05, th) + sk.normal(1.05, th) * 0.01
        f = nrm(sk.normal(1.05, th) + 0.55 * Z3)
        add_eye(S, f"eye_{nm}", p, f, 0.44, "eye", "lid", key, lambda c: eye_art(c, iris=0.86, pupil=0.34, seed=7), heavy=0.3,
                lid_tube=0.1)
    # the mane: stiff bristle tufts from the brow over the crown and down the nape
    path = [sk.point(z, 0) for z in (1.6, 1.0, 0.35, -0.3, -0.95, -1.5)]
    path += [np.array([0, 2.4, -1.95]), np.array([0, 1.5, -2.08]), np.array([0, 0.5, -2.08]), np.array([0, -0.6, -2.0]),
             np.array([0, -1.6, -1.95])]
    seg = [float(np.linalg.norm(b - a)) for a, b in zip(path, path[1:])]
    total = sum(seg)
    mane = []
    cnt = 15
    for k in range(cnt):
        s = total * (0.02 + 0.96 * k / (cnt - 1))
        i = 0
        while i < len(seg) - 1 and s > seg[i]:
            s -= seg[i]
            i += 1
        t = min(1.0, s / seg[i])
        p = path[i] + (path[i + 1] - path[i]) * t
        T = nrm(path[i + 1] - path[i])
        N = np.array([0, -T[2], T[1]])
        if N[1] < -0.2 or (N[2] > 0.2 and p[1] < 2):
            N = -N
        q = k / (cnt - 1)
        L = 0.75 + 0.85 * math.sin(min(1.0, q * 1.6) * math.pi * 0.5) * (1 - 0.35 * max(0.0, q - 0.6) / 0.4)
        d = math.cos(math.radians(42)) * T + math.sin(math.radians(42)) * N
        art = tuft_art(int(0.85 * D), int(L * D), 120 + k, spread=0.35, root_dark=0.4, tip_light=0.45)
        mane.append(tuft(S, f"mane_{k}", "yz", art, p - N * 0.08, d, X3, L, "bristle"))
        if k % 2 == 0 and 1 <= k <= 11:
            for sx, nm in ((1, "L"), (-1, "R")):
                art2 = tuft_art(int(0.7 * D), int(L * 0.8 * D), 150 + k + (sx > 0) * 30, spread=0.5, root_dark=0.4, tip_light=0.45)
                mane.append(tuft(S, f"mane_{k}{nm}", "yz", art2, p - N * 0.08 + sx * 0.16 * X3, d + sx * 0.35 * X3, [1, -sx * 0.3, 0],
                                 L * 0.8, "bristle"))
    # bristly jowls flaring back from the cheeks
    jowl = []
    for sx, nm in ((1, "L"), (-1, "R")):
        for j in range(3):
            z, th = 0.55 - 0.42 * j, sx * (112 + 10 * j)
            root = sk.point(z, th, -0.06)
            N = sk.normal(z, th)
            d = nrm(0.75 * N - 0.6 * Z3 - 0.35 * Y3)
            L = 0.85 + 0.1 * j
            art = tuft_art(int(0.8 * D), int(L * D), 170 + j + (sx > 0) * 9, spread=0.7, root_dark=0.35, tip_light=0.5)
            jowl.append(tuft(S, f"jowl_{nm}{j}", "xy", art, root, d, nrm(Z3 + sx * 0.5 * X3), L, "bristle"))
    preview_body(S)
    blink = [[0, [0, 0, 0]], [2.2, [0, 0, 0]], [2.27, [0, -0.85, 0]], [2.38, [0, 0, 0]], [5.0, [0, 0, 0]]]
    S.clip("idle", 5.0, [
        {"parts": mane, "wave": {"axis": "x", "amp": 1.8, "cycles": 1, "lag": 0.04}},
        {"part": "ear_L", "keys": [[0, [0, 0, 0]], [1.0, [0, 0, 0]], [1.1, [8, 0, -14]], [1.28, [0, 0, 0]], [5.0, [0, 0, 0]]]},
        {"part": "ear_R", "keys": [[0, [0, 0, 0]], [3.2, [0, 0, 0]], [3.3, [8, 0, 14]], [3.48, [0, 0, 0]], [5.0, [0, 0, 0]]]},
        {"part": "snout_disc", "channel": "scale", "osc": {"amp": [0.03, 0.04, 0], "cycles": 5, "shape": "pulse"}},
        {"part": "jaw", "osc": {"axis": "x", "amp": 1.2, "cycles": 2}},
        {"part": "eye_L", "channel": "scale", "keys": blink},
        {"part": "eye_R", "channel": "scale", "keys": blink},
    ])
    S.clip("flare", 1.6, [
        {"parts": mane, "keys": [[0, [0, 0, 0]], [0.2, [24, 0, 0], "out_back"], [1.2, [20, 0, 0]], [1.6, [0, 0, 0]]]},
        {"parts": jowl, "keys": [[0, [0, 0, 0]], [0.2, [18, 0, 0], "out_back"], [1.2, [14, 0, 0]], [1.6, [0, 0, 0]]]},
        {"part": "ear_L", "keys": [[0, [0, 0, 0]], [0.2, [-24, 0, 8]], [1.2, [-20, 0, 6]], [1.6, [0, 0, 0]]]},
        {"part": "ear_R", "keys": [[0, [0, 0, 0]], [0.2, [-24, 0, -8]], [1.2, [-20, 0, -6]], [1.6, [0, 0, 0]]]},
        {"part": "jaw", "keys": [[0, [0, 0, 0]], [0.2, [14, 0, 0], "out_back"], [1.0, [12, 0, 0]], [1.4, [0, 0, 0]]]},
        {"part": "snout_disc", "channel": "scale", "keys": [[0, [0, 0, 0]], [0.15, [0.1, 0.12, 0]], [0.4, [0, 0, 0]], [0.55, [0.1, 0.12, 0]],
                                                             [0.8, [0, 0, 0]]]},
    ], loop=False)
    return S.save()


# ------------------------------------------------------------------------------------------------ raccoon
def build_raccoon():
    S = spec("beast_raccoon", "Beastkin Raccoon Head (Mags)",
             "A raccoon's head: grizzled grey-brown fur, the black bandit mask round bright eyes under white brows, a "
             "dark stripe down the nose bridge to a glossy black nose, white muzzle, cheek ruffs and whiskers, round "
             "white-rimmed ears.", ["pipe_otter", "rexhood_bunny"])
    S.ramp("coat", ["#0a0909", "#131110", "#1c1a18", "#272321", "#34302c", "#433e39", "#554e48", "#685f58", "#7d736b", "#958b81",
                    "#b0a69b", "#cdc5ba", "#e6e1d8"])
    S.ramp("nose", ["#040404", "#0b0b0c", "#18181a", "#2a2a2d", "#46464a"])
    S.ramp("iris", ["#0c0705", "#24150b", "#3f2614", "#5c3a1f"])
    S.ramp("glint", ["#d8dde6", "#ffffff"])
    soft = dict(size=[0.17, 0.13], length=1.8, curl=0.4, gradient=2.4, strands=0.45, jitter=0.35, under=-1.8, tip_shift=1.5)
    S.style("fur_base", {"ramp": "coat", "tone": 7.0, "light": 0.5, "brush": fine_brush(["coat"]),
                         "rim": {"light": 1, "dark": 1, "light_shift": 1.2, "dark_shift": -1.1}})
    S.style("fur", {"ramp": "coat", "tone": 7.0, "light": 0.5, "brush": fine_brush(["coat"]),
                    "rim": {"light": 1, "dark": 1, "light_shift": 1.2, "dark_shift": -1.1},
                    "layers": [fur_op([0, -1, -0.3], **soft), {"id": "mottle", "op": "noise", "scale": 0.9, "amount": 0.6}]})
    S.style("fur_white", {"ramp": "coat", "tone": 10.4, "light": 0.5, "brush": fine_brush(["coat"]),
                          "layers": [fur_op([0, -0.4, -1], **dict(soft, tip_shift=0.8, under=-1.4))]})
    S.style("fur_ear", {"ramp": "coat", "tone": 6.4, "light": 0.5, "brush": fine_brush(["coat"]),
                        "layers": [{"id": "back", "op": "band", "axis": "path", "from": 0.0, "to": 0.75, "shift": -2.2, "faces": ["bottom"]},
                                   {"id": "front", "op": "band", "axis": "path", "from": 0.0, "to": 0.8, "shift": 1.4, "faces": ["top"]},
                                   {"id": "rim", "op": "band", "axis": "path", "from": 0.72, "to": 1.0, "shift": 3.6, "wobble": 0.05},
                                   fur_op([0, 1, 0], **dict(soft, size=[0.12, 0.09], length=1.6))]})
    S.style("nose", {"ramp": "nose", "tone": 1.6, "light": 0.7, "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -0.6},
                     "layers": [{"id": "pebble", "op": "noise", "scale": 0.035, "amount": 1.4},
                                {"id": "wet", "op": "gloss", "post": True, "dash": True, "length": 3, "inset": 1, "density": 0.6, "shift": 2.0}]})
    S.style("eye", {"ramp": "coat", "tone": 0, "light": 0.0, "brush": {"off": True}, "rim": {"light": 0, "dark": 0}})
    S.style("lid", {"ramp": "coat", "tone": 1.4, "light": 0.5})
    card_style(S, "tuft", "coat", chars_key("ABCDEFGH", "coat", 4, 11))
    card_style(S, "tuft_white", "coat", chars_key("ABCDEFGH", "coat", 7, 12))
    card_style(S, "whisker", "coat", {"w": "coat:12", "d": "coat:9"})
    S.mats.update({"coat": {"rough": 0.84, "relief": 1.3}, "nose": {"rough": 0.2, "relief": 1.2}, "iris": {"rough": 0.04, "relief": 0.05},
                   "glint": {"rough": 0.04}})

    sk = Tube([(-1.6, 1.62, 2.0, 2.2), (-0.8, 1.7, 3.0, 2.85), (0.1, 1.58, 3.4, 2.72), (0.9, 1.45, 2.7, 2.15),
               (1.6, 1.27, 1.7, 1.42), (2.2, 1.12, 1.02, 0.88), (2.62, 1.06, 0.58, 0.52)], rnd=2.3)
    eyes = {}
    for sx, nm in ((1, "L"), (-1, "R")):
        th = sx * 50
        eyes[nm] = (sk.point(1.18, th) - sk.normal(1.18, th) * 0.01, nrm(sk.normal(1.18, th) + 1.0 * Z3))
    eL, eR = eyes["L"][0], eyes["R"][0]
    def ring(pts, k):
        return [R3(p[:3]) + [round(p[3] * k, 3)] for p in pts]

    mask = [list(e) + [0.52] for e in (eL, eR)] + [list(sk.point(0.75, sx * 80)) + [0.44] for sx in (1, -1)] \
        + [list(sk.point(0.32, sx * 98)) + [0.34] for sx in (1, -1)] + [list(sk.point(1.5, 0)) + [0.24]]
    brows = [list(e + np.array([0, 0.5, -0.14])) + [0.32] for e in (eL, eR)]
    cheeks = [list(sk.point(1.05, sx * 114)) + [0.44] for sx in (1, -1)] + [list(sk.point(1.62, sx * 106)) + [0.34] for sx in (1, -1)]
    stripe = [list(sk.point(z, 0)) + [0.16 - 0.04 * (2.45 - z) / 1.5] for z in np.linspace(2.45, 0.95, 14)]
    stripe_faint = [list(sk.point(z, 0)) + [0.12] for z in np.linspace(0.95, 0.1, 8)]
    markings = [
        {"id": "muzzle", "op": "band", "axis": "path", "from": 0.73, "to": 1.0, "shift": 2.4, "wobble": 0.05},
        {"id": "muzzle2", "op": "band", "axis": "path", "from": 0.8, "to": 1.0, "shift": 1.1, "wobble": 0.05},
        {"id": "cheeks", "op": "spots", "centers": ring(cheeks, 1.0), "shift": 2.0, "roughness": 0.4, "stretch": [1.0, 0.8, 1.3]},
        {"id": "cheeks2", "op": "spots", "centers": ring(cheeks, 0.7), "shift": 1.1, "roughness": 0.4, "stretch": [1.0, 0.8, 1.3]},
        {"id": "mask", "op": "spots", "centers": ring(mask, 1.0), "shift": -2.4, "roughness": 0.45, "stretch": [1.35, 0.72, 1.0]},
        {"id": "mask2", "op": "spots", "centers": ring(mask, 0.78), "shift": -1.6, "roughness": 0.4, "stretch": [1.35, 0.72, 1.0]},
        {"id": "mask3", "op": "spots", "centers": ring(mask, 0.55), "shift": -1.0, "roughness": 0.3, "stretch": [1.35, 0.72, 1.0]},
        {"id": "brows", "op": "spots", "centers": ring(brows, 1.0), "shift": 2.2, "roughness": 0.4, "stretch": [1.6, 0.55, 1.0]},
        {"id": "brows2", "op": "spots", "centers": ring(brows, 0.6), "shift": 1.0, "roughness": 0.3, "stretch": [1.6, 0.55, 1.0]},
        {"id": "stripe", "op": "spots", "centers": ring(stripe, 1.0), "shift": -2.4, "roughness": 0.35, "stretch": [0.8, 1.0, 1.0]},
        {"id": "stripe2", "op": "spots", "centers": ring(stripe_faint, 1.0), "shift": -1.0, "roughness": 0.4, "stretch": [0.8, 1.0, 1.0]},
    ]
    neck_sleeve(S, "fur", r0=1.14, r1=1.28)
    S.loft("skull", None, sk.rings(), "fur_base", sides=14, rnd=2.3, subdiv=2, caps=(True, True),
           paint={"layers": markings + [fur_op([0, -0.3, -1], **soft), {"id": "mottle", "op": "noise", "scale": 0.9, "amount": 0.6}]})
    S.loft("chin", None, [([0, 0.55, -0.4], [2.1, 1.2]), ([0, 0.68, 0.6], [1.85, 1.0]), ([0, 0.85, 1.65], [0.9, 0.48])], "fur_white",
           sides=10, rnd=2.2, subdiv=1)
    S.taper("nose_tip", None, [0.5, 0.36, 0.3], [0, 1.12, 2.74], "nose", fs=(0.78, 0.68), chamfer=0.07)
    key = {**chars_key("0123", "iris", 0, 3), "k": "coat:0", "w": "glint:1", "r": "coat:1"}
    for sx, nm in ((1, "L"), (-1, "R")):
        p, f = eyes[nm]
        add_eye(S, f"eye_{nm}", p, f, 0.44, "eye", "lid", key, lambda c: eye_art(c, iris=0.9, pupil=0.4, seed=11), lid_tube=0.09)
        root = sk.point(-0.5, sx * 44, -0.12)
        S.bone(f"ear_{nm}", None, R3(root), rot=[-6, sx * 14, -sx * 16])
        S.loft(f"ear_{nm}_l", f"ear_{nm}", [([0, 0, 0], [0.86, 0.26]), ([0, 0.34, 0.02], [1.0, 0.22]), ([0, 0.66, 0.0], [0.86, 0.17]),
                                            ([0, 0.88, -0.03], [0.42, 0.1]), ([0, 0.95, -0.04], [0.08, 0.05])], "fur_ear", sides=8, rnd=2.4,
               subdiv=1, up=[0, 0, 1])
    # cheek ruffs flaring out and back; whiskers
    ruff = []
    for sx, nm in ((1, "L"), (-1, "R")):
        for j in range(3):
            z, th = 0.62 - 0.36 * j, sx * (100 + 10 * j)
            root = sk.point(z, th, -0.12)
            N = sk.normal(z, th)
            d = nrm(0.55 * N - 0.5 * Y3 - 0.6 * Z3)
            L = 0.7 + 0.1 * j
            art = tuft_art(int(0.8 * D), int(L * D), 240 + j + (sx > 0) * 7, spread=0.6, root_dark=0.45, tip_light=0.35)
            ruff.append(tuft(S, f"ruff_{nm}{j}", "xy", art, root, d, nrm(0.6 * N + 0.45 * Z3 + 0.2 * Y3), L,
                             "tuft_white" if j == 0 else "tuft"))
        for k in range(2):
            art = whisker_art(int(1.3 * D), int(0.3 * D), 260 + k + (sx > 0) * 3)
            root = sk.point(2.0 - 0.15 * k, sx * (96 + 14 * k), -0.02)
            w = nrm(sk.normal(2.0, sx * 96) - 0.45 * Z3 - 0.12 * k * Y3)
            S.card(f"whisker_{nm}{k}", None, "xy", art, pivot=R3(root), style="whisker", offset=[0.65, 0, 0],
                   rot=card_rot_x(w, Z3 + 0.6 * Y3))
    # nape: grizzled tufts hanging from the back of the skull over the neck (no bare stalk under the head)
    for k in range(14):
        a = math.radians(-180 + 360 * k / 14)
        if math.cos(a) > 0.2:
            continue
        rdir = np.array([math.sin(a), 0, math.cos(a)])
        root = np.array([1.12 * math.sin(a), 0.62, -0.25 + 1.12 * math.cos(a)])
        L = 1.05 + random.Random(k).uniform(-0.12, 0.12)
        art = tuft_art(int(0.8 * D), int(L * D), 280 + k, spread=0.4, root_dark=0.45, tip_light=0.35)
        ruff.append(tuft(S, f"nape_{k}", "xy", art, root, nrm(-Y3 + 0.22 * rdir), rdir, L, "tuft"))
    preview_body(S)
    blink = [[0, [0, 0, 0]], [1.8, [0, 0, 0]], [1.86, [0, -0.85, 0]], [1.95, [0, 0, 0]], [4.0, [0, 0, 0]]]
    S.clip("idle", 4.0, [
        {"part": "ear_L", "keys": [[0, [0, 0, 0]], [0.8, [0, 0, 0]], [0.9, [-12, 0, 8]], [1.05, [0, 0, 0]], [4.0, [0, 0, 0]]]},
        {"part": "ear_R", "keys": [[0, [0, 0, 0]], [2.6, [0, 0, 0]], [2.7, [-12, 0, -8]], [2.85, [0, 0, 0]], [4.0, [0, 0, 0]]]},
        {"part": "eye_L", "channel": "scale", "keys": blink},
        {"part": "eye_R", "channel": "scale", "keys": blink},
        {"parts": ruff, "wave": {"axis": "x", "amp": 2.0, "cycles": 1, "lag": 0.1}},
        {"part": "nose_tip", "channel": "scale", "osc": {"amp": [0.05, 0.06, 0], "cycles": 6, "shape": "pulse"}},
    ])
    S.clip("flare", 1.6, [
        {"part": "ear_L", "keys": [[0, [0, 0, 0]], [0.2, [-28, 0, 18], "out_back"], [1.2, [-24, 0, 14]], [1.6, [0, 0, 0]]]},
        {"part": "ear_R", "keys": [[0, [0, 0, 0]], [0.2, [-28, 0, -18], "out_back"], [1.2, [-24, 0, -14]], [1.6, [0, 0, 0]]]},
        {"parts": ruff, "keys": [[0, [0, 0, 0]], [0.2, [20, 0, 0], "out_back"], [1.2, [16, 0, 0]], [1.6, [0, 0, 0]]]},
    ], loop=False)
    return S.save()


if __name__ == "__main__":
    for nm, fn in (("crow", build_crow), ("boar", build_boar), ("raccoon", build_raccoon)):
        if not ONLY or nm in ONLY:
            print(fn())
