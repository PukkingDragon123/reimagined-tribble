"""Dumpling the Woolwyrm (sheep-dragon). Kitbashed from the owner's lowpix specs:
  * polar_bear_cub.json  - body mass layout (body / belly split, stubby leg + paw joints, fluff tufts breaking the outline)
  * dragonling_baby.json - wing rig (wing bone -> arm -> membrane card -> tip bone -> fingers), tail joint chain,
                           head / snout / jaw / horn hierarchy, the jaw hinge and the dragon idle beats
Rebuilt as lofts at high density with a photobashed fleece (Poly Haven curly_teddy_natural, CC0).
Run: python3 art/lowpix/creatures/src/woolwyrm.py [--quick] [--strips] [--no-publish]
"""
from __future__ import annotations

import copy
import math
import sys

import lpkit as K
from eyes import eye_art, eye_strip
from lpkit import R, arc, keys, loft, osc, part, timeline, wave

CID = "woolwyrm"
TAIL = [f"tail_{i}" for i in range(7)]          # chain segments driven by the tail waves (tail_7 = the tip, rides along)
DENSITY = 17.0
DRAGON = K.base("dragonling_baby")
BEAR = K.base("polar_bear_cub")

# big dopey eyes: brown iris, fat round pupils, heavy half-mast lids, each pupil wandering its own way
EYE = dict(skin="#4a3424", skin_dark="#1d140e", iris="#8a5a2e", iris_dark="#2e1a0c", pupil_kind="round", pupil=0.52,
           iris_r=0.5, up=0.38, lo=0.07, look_l=(0.55, -0.2), look_r=(-0.4, 0.38), sclera="#f1e8d6", rim=0.22,
           open_h=0.66)
EYE_SIZE = (3.7, 2.85)
FLEECE_PHOTO = "polyhaven:curly_teddy_natural"
LEATHER = "polyhaven:brown_leather"
PORES = "polyhaven:leather_white"

PALETTE = {
    # warm cream wool (curly_teddy_natural colours) -> dirt + straw caught in the crevices
    "fleece": ["#4a3a26", "#6b5639", "#8c7552", "#ab946d", "#c6b089", "#dccaa5", "#ebdcbc", "#f5ead1", "#fbf4e4"],
    "dirt": ["#2f2418", "#45372a", "#5d4b39", "#77624c", "#8f7a60", "#a69176"],
    "straw": ["#6b5222", "#8e6f2c", "#b08f3d", "#cdb058", "#e3cd7c", "#f1e1a2"],
    # Suffolk face: short dark-brown hair, not a flat black
    "face": ["#170f0b", "#241812", "#33231a", "#443023", "#563e2d", "#694d38", "#7d5f46", "#917156", "#a68568"],
    "lip": ["#2a1f1e", "#3d2c2a", "#523b37", "#694c46", "#7f5f57", "#977468"],
    "earin": ["#3b2a2a", "#553b3a", "#70504d", "#8c6762", "#a67f78", "#bd968e"],
    "belly": ["#5e2a1e", "#83402c", "#a85a3e", "#c87652", "#df9468", "#ecb080", "#f4c9a0", "#f9dcc2"],
    "horn": ["#3e3020", "#5a4630", "#776043", "#947c58", "#ae976f", "#c6b088", "#dac8a3", "#ebdfc2"],
    "nose": ["#030303", "#090807", "#11100f", "#1b1918", "#282524", "#3a3634", "#55504d"],
    "ember": ["#2a0603", "#521004", "#86230a", "#bb420f", "#e86c1c", "#ffa23d", "#ffd88a", "#fff3cf"],
    "claw": ["#141110", "#241f1c", "#37302b", "#4c433c", "#655a50", "#82766a"],
    "membrane": ["#341d1b", "#4f2c29", "#6c3e39", "#8a534c", "#a56b62", "#bd857b", "#d2a196"],
    "fin": ["#4a130c", "#6e1f12", "#93301a", "#b74624", "#d6612f", "#ec8443", "#f7a865"],
    "tooth": ["#5a503e", "#857a64", "#ada38a", "#cdc4ab", "#e4ddc8", "#f3efe2"],
}

# baked per-texel roughness (lpkit.orm_map): fleece matte, face hair satin, nose / teeth / horn tips wet or polished
ROUGH = [("nose|nostril_[lr]", 0.25), ("tooth", 0.3), ("eye_[lr]", 0.15), ("style:fleece", 0.97), ("style:horn", 0.5),
         ("style:belly", 0.55), ("style:face", 0.62), ("style:membrane", 0.6), ("style:fin", 0.55), ("style:claw", 0.45),
         ("style:ember", 0.6)]


def styles():
    fleece_photo = {"op": "photo", "src": FLEECE_PHOTO, "scale": 12, "mode": "colour", "ramps": ["fleece"],
                    "relight": 0.5, "tint": "#ecd09c", "tint_amount": 0.62, "shade": 0.1}
    dirt_photo = {"op": "photo", "src": FLEECE_PHOTO, "scale": 12, "mode": "colour", "ramps": ["dirt"],
                  "relight": 0.5, "tint": "#7d6548", "tint_amount": 0.75, "shade": 0.1}
    return {
        "fleece": {"ramp": "fleece", "tone": 6.0, "light": 1.0, "dither": 0.0,
                   "layers": [
                       # crevices: the base of every lock (local -Y = into the fleece) collects dirt and straw
                       {"op": "band", "id": "crevice", "axis": "y", "from": -1.0, "to": -0.38, "wobble": 0.3,
                        "wobble_scale": 2.2, "ramp": "dirt", "tone": 3.4},
                       {"op": "spots", "id": "straw", "count": 6, "radius": [0.3, 0.5], "stretch": [3.4, 0.45, 0.45],
                        "where": {"y": [-1.0, -0.25]}, "ramp": "straw", "tone": 3.6, "seed": 5},
                       fleece_photo, dirt_photo,
                       {"op": "noise", "scale": 3.0, "amount": 0.45, "octaves": 2, "seed": 9},
                   ]},
        "face": {"ramp": "face", "tone": 4.0, "light": 1.0, "dither": 0.3,
                 "layers": [
                     {"op": "noise", "scale": 1.6, "amount": 0.6, "octaves": 3, "seed": 2},
                     {"op": "photo", "src": LEATHER, "scale": 5, "amount": 0.9},
                     {"op": "fur", "id": "hair", "size": [0.22, 0.42], "length": 1.6, "curl": 0.1, "point": 1.0,
                      "gradient": 0.5, "edge": 0.25, "side": 0.25, "outline": -0.2, "strands": 0.6, "under": -0.5,
                      "shadow": -0.4, "jitter": 0.35, "flow": [0, -0.35, -1], "flow_cap": [0, -1, 0]},
                 ]},
        "belly": {"ramp": "belly", "tone": 4.5, "light": 1.0, "dither": 0.3,
                  "layers": [
                      {"op": "scales", "along": "z", "size": [0.95, 0.75], "shape": "round", "gradient": 1.3,
                       "rim": -1.2, "shadow": -1.8, "jitter": 0.5},
                      {"op": "photo", "src": LEATHER, "scale": 4, "amount": 0.7},
                      {"op": "noise", "scale": 2.0, "amount": 0.5, "seed": 5},
                  ]},
        "horn": {"ramp": "horn", "tone": 4.0, "light": 1.0, "dither": 0.3,
                 "layers": [
                     {"op": "gradient", "axis": "path", "amount": 2.6},
                     {"op": "stripes", "axis": "path", "period": 0.36, "width": 0.34, "shift": -1.3, "wobble": 0.25},
                     {"op": "stripes", "axis": "path", "period": 1.9, "width": 0.18, "shift": -1.0, "wobble": 0.1},
                     {"op": "photo", "src": LEATHER, "scale": 3, "amount": 1.0},
                     {"op": "noise", "scale": 1.0, "amount": 0.45, "seed": 3},
                 ]},
        "nose": {"ramp": "nose", "tone": 2.4, "light": 1.0, "dither": 0.25,
                 "layers": [
                     {"op": "photo", "src": PORES, "scale": 2.2, "amount": 2.0},
                     {"op": "noise", "scale": 0.8, "amount": 0.5, "seed": 7},
                 ]},
        "ember": {"ramp": "ember", "tone": 2.4, "light": 0.0, "dither": 0.2,
                  "layers": [{"op": "noise", "scale": 0.8, "amount": 1.2, "seed": 13},
                             {"op": "gradient", "axis": "y", "amount": 1.0}]},
        "claw": {"ramp": "claw", "tone": 2.6, "light": 1.0, "dither": 0.2,
                 "layers": [{"op": "stripes", "axis": "path", "period": 0.3, "width": 0.4, "shift": -0.6},
                            {"op": "gradient", "axis": "path", "amount": 1.4}]},
        "membrane": {"ramp": "membrane", "tone": 4.0, "light": 0.6, "dither": 0.3,
                     "layers": [{"op": "noise", "scale": 0.9, "amount": 0.8, "seed": 21},
                                {"op": "photo", "src": PORES, "scale": 3, "amount": 0.8}]},
        "fin": {"ramp": "fin", "tone": 3.6, "light": 0.6, "dither": 0.3,
                "layers": [{"op": "noise", "scale": 0.8, "amount": 0.7, "seed": 23},
                           {"op": "photo", "src": PORES, "scale": 3, "amount": 0.7}]},
        "tooth": {"ramp": "tooth", "tone": 3.8, "light": 1.0,
                  "layers": [{"op": "gradient", "axis": "y", "amount": 1.2}]},
    }


def _bez(p, q, toward, depth, n=12):
    """Quadratic scallop from p to q, its middle pulled `depth` of the way toward `toward` (concave trailing edge)."""
    import numpy as np
    p, q, c0 = (np.asarray(v, float) for v in (p, q, toward))
    mid = (p + q) / 2
    c = mid + depth * (c0 - mid)
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 2 * p + 2 * (1 - t) * t * c + t ** 2 * q


def wing_art(outline, rims, veins, x0, x1, z0, z1, density, rim_w=0.16, vein_w=0.06):
    """Rasterise a bat-wing membrane drawn in its bone frame (x along the arm, -z = trailing) onto xz-card art
    (lowpix xz cards: column 0 at -x, row 0 at -z). Outline = closed polygon; rims = scallop polylines that get a
    darker thickened edge; veins = (a, b) segments of fine elastic fibres."""
    import numpy as np
    w, h = max(2, round((x1 - x0) * density)), max(2, round((z1 - z0) * density))
    X, Z = np.meshgrid(x0 + (np.arange(w) + 0.5) / w * (x1 - x0), z0 + (np.arange(h) + 0.5) / h * (z1 - z0))
    P = np.asarray(outline, float)
    inside = np.zeros(X.shape, bool)
    for i in range(len(P)):
        (xi, zi), (xj, zj) = P[i], P[i - 1]
        inside ^= ((zi > Z) != (zj > Z)) & (X < (xj - xi) * (Z - zi) / (zj - zi + 1e-12) + xi)

    def dist(a, b):
        a, b = np.asarray(a, float), np.asarray(b, float)
        d = b - a
        t = np.clip(((X - a[0]) * d[0] + (Z - a[1]) * d[1]) / max(float(d @ d), 1e-12), 0, 1)
        return np.hypot(X - a[0] - t * d[0], Z - a[1] - t * d[1])

    rim = np.full(X.shape, 9.0)
    for line in rims:
        for a, b in zip(line[:-1], line[1:]):
            rim = np.minimum(rim, dist(a, b))
    vein = np.full(X.shape, 9.0)
    for a, b in veins:
        vein = np.minimum(vein, dist(a, b))
    out = np.where(~inside, ".", np.where(rim < rim_w, "e", np.where(vein < vein_w, "v", "m")))
    return ["".join(r) for r in out]


def fin_art(w, h):
    import numpy as np
    yy, xx = np.mgrid[0:h, 0:w]
    u, v = (xx + 0.5) / w, 1 - (yy + 0.5) / h       # u along the tail (back -> front), v up
    top = 0.95 * np.sin(np.clip(u, 0, 1) * np.pi) ** 0.8 * (0.55 + 0.45 * u) - 0.12 * np.abs(np.sin(u * 9.4))
    m = v < top
    spine = (np.abs(np.sin(u * 9.4)) > 0.985) & m
    return ["".join(("s" if spine[y, x] else "f") if m[y, x] else "." for x in range(w)) for y in range(h)]


def ram_horn(turns=1.12, n=17, r0=3.3, r1=1.15, drift=3.4, s0=2.7, s1=0.45, a0=0.24):
    """Ram's horn: a tapering logarithmic-ish spiral (curl axis = local +X, it drifts outward as it curls),
    rings alternately fat/thin = ridged growth rings in the silhouette. Starts at the pivot heading up + back."""
    rings = []
    cy, cz = -r0 * math.sin(a0), -r0 * math.cos(a0)
    for i in range(n):
        u = i / (n - 1)
        a = a0 + u * turns * 2 * math.pi
        r = r0 + (r1 - r0) * u ** 0.85
        x = drift * u ** 1.25
        s = s0 + (s1 - s0) * u ** 1.1
        s *= 1.0 + (0.06 if i % 2 else -0.04) * (1 - u)
        rings.append(R([round(x, 3), round(cy + r * math.sin(a), 3), round(cz + r * math.cos(a), 3)],
                       [round(s, 3), round(s * 0.84, 3)]))
    return rings


def fleece_clumps(n=46, seed=11):
    """Dozens of rounded wool locks over the top + flanks of the body (none on the scaly belly / chest)."""
    rng = __import__("random").Random(seed)
    out = []
    golden = 0.6180339887
    for i in range(n):
        t = 0.05 + 0.82 * (i + 0.5) / n
        a = (((i * golden) % 1.0) - 0.5) * 0.74          # around -0.37..0.37 (0 = top, +-0.25 = flanks)
        t += rng.uniform(-0.02, 0.02)
        a += rng.uniform(-0.02, 0.02)
        side = abs(a)
        size = 5.4 - 1.6 * max(0.0, side - 0.22) / 0.15 - 1.3 * max(0.0, abs(t - 0.45) - 0.3) / 0.12
        size *= rng.uniform(0.86, 1.14)
        out.append((round(t, 3), round(a % 1.0, 3), round(max(3.2, size), 2)))
    return out


def clump(pid, parent, t, around, s, i, offset=-0.45):
    k = s / 5.0
    return loft(pid, [R([0, -1.4 * k, 0], [3.6 * k, 3.3 * k]), R([0, -0.1 * k, 0], [5.2 * k, 4.7 * k]),
                      R([0, 0.95 * k, 0], [4.2 * k, 3.8 * k]), R([0, 1.6 * k, 0], [2.0 * k, 1.8 * k])],
                parent=parent, pivot=[0, 0, 0], sides=7, rnd=2.3, subdiv=0, caps=[False, True], style="fleece",
                attach={"t": t, "around": around, "offset": offset, "align": "surface"}, up=[0, 0, 1],
                rotation=[(i * 13) % 11 - 5, (i * 47) % 90, (i * 29) % 9 - 4])


def make_spec(density=DENSITY):
    P = []
    # ---------------------------------------------------------------- body (bear-cub body/belly split, sheep egg)
    P.append(loft("body", [R([0, 0.5, -10.4], [3.0, 3.0]), R([0, 0.4, -9.3], [10.2, 9.6]), R([0, 0.2, -6.4], [14.6, 13.4]),
                           R([0, 0.2, -2.0], [16.4, 14.4]), R([0, 0.5, 2.4], [15.8, 14.0]), R([0, 1.1, 6.0], [13.0, 12.2]),
                           R([0, 1.8, 8.5], [8.6, 9.0]), R([0, 2.1, 9.9], [3.2, 3.4])],
                  pivot=[0, 8.6, 0], sides=16, subdiv=1, style="fleece",
                  paint={"layers": [{"op": "fill", "id": "deep", "shift": -1.6}]}))
    # pot belly + chest: pink-orange dragon scales (bulges past the fleece at the front, shows when rearing / charging)
    P.append(loft("belly", [R([0, 1.2, -7.6], [5.0, 3.6]), R([0, 0.2, -5.0], [10.0, 7.4]), R([0, -0.5, -1.2], [12.6, 9.4]),
                            R([0, -0.4, 2.8], [12.4, 9.6]), R([0, 0.8, 6.3], [10.4, 9.2]), R([0, 2.4, 8.9], [7.6, 7.4]),
                            R([0, 3.6, 10.2], [3.8, 3.4])],
                  parent="body", pivot=[0, -2.6, 0], sides=16, subdiv=1, style="belly"))
    for i, (t, a, sz) in enumerate(fleece_clumps()):
        P.append(clump(f"wool_{i}", "body", t, a, sz, i))
    # rump: a ring of locks over the back cap + two hiding the tail root (Dumpling is mostly seen from behind)
    rr = __import__("random").Random(5)
    rump = [(round(0.018 + 0.022 * rr.random(), 3), round((k / 10 + 0.05 + rr.uniform(-0.025, 0.025)) % 1.0, 3),
             round(rr.uniform(3.7, 4.9), 2)) for k in range(10)]
    rump += [(0.0, 0.02, 4.6), (0.0, 0.52, 4.4), (0.075, 0.43, 4.6), (0.075, 0.57, 4.6)]
    for j, (t, a, sz) in enumerate(rump):
        P.append(clump(f"wool_{46 + j}", "body", t, a, sz, 70 + j, offset=-0.55))
    # ---------------------------------------------------------------- legs: stubby, black, two big cloven claws
    for nm, z, x in (("f", 4.7, 5.0), ("b", -4.6, 5.3)):
        P.append(loft(f"leg_{nm}", [R([0, 0.6, 0], [3.8, 3.8]), R([0, -1.8, 0.1], [3.4, 3.4]), R([0, -4.0, 0.2], [3.0, 3.0])],
                      parent="body", pivot=[x, -3.4, z], sides=8, subdiv=1, mirror=True, style="face", up=[0, 0, 1]))
        P.append(loft(f"foot_{nm}", [R([0, -0.5, -1.4], [2.7, 1.5]), R([0, -0.4, -0.3], [3.7, 2.1]), R([0, -0.6, 1.1], [3.8, 1.7]),
                                     R([0, -0.8, 1.9], [2.6, 1.0])],
                      parent=f"leg_{nm}", pivot=[0, -4.0, 0.2], sides=8, subdiv=0, style="face"))
        for c, cx in enumerate((-0.75, 0.75)):
            P.append(loft(f"claw_{nm}{c}", [R([0, 0, 0], [1.25, 0.8]), R([0, -0.25, 0.7], [0.95, 0.6]), R([0, -0.55, 1.15], [0.0, 0.0])],
                          parent=f"foot_{nm}", pivot=[cx, -0.8, 1.6], sides=5, subdiv=0, style="claw"))
    # ---------------------------------------------------------------- neck: a wool collar the face pokes out of
    P.append(loft("neck", [R([0, -0.4, -1.4], [10.0, 9.6]), R([0, 0.4, 1.4], [9.0, 8.4]), R([0, 0.9, 3.2], [7.4, 7.0])],
                  parent="body", pivot=[0, 2.6, 7.6], sides=12, subdiv=1, style="fleece",
                  paint={"layers": [{"op": "fill", "id": "deep", "shift": -1.2}]}))
    for i, (t, a, sz) in enumerate([(0.75, 0.0, 4.6), (0.8, 0.17, 4.2), (0.8, 0.83, 4.2), (0.62, 0.3, 4.0), (0.62, 0.7, 4.0),
                                    (0.4, 0.1, 4.4), (0.4, 0.9, 4.4), (0.95, 0.09, 3.6), (0.95, 0.91, 3.6)]):
        P.append(clump(f"collar_{i}", "neck", t, a, sz, i + 50, offset=-0.5))
    # ---------------------------------------------------------------- head: Suffolk face - long Roman-nosed muzzle
    P.append(loft("head", [R([0, 1.0, -2.0], [5.4, 5.6]), R([0, 1.3, 0.2], [6.9, 7.0]), R([0, 1.0, 2.4], [6.2, 6.3]),
                           R([0, 0.6, 4.3], [5.0, 5.6]), R([0, 0.05, 6.0], [4.2, 4.8]), R([0, -0.6, 7.4], [3.8, 3.9]),
                           R([0, -1.1, 8.3], [3.1, 2.9]), R([0, -1.3, 8.8], [2.0, 1.6])],
                  parent="neck", pivot=[0, 1.1, 3.3], sides=12, rnd=2.2, subdiv=1, style="face"))
    P.append(loft("topknot", [R([0, -1.0, 0], [5.0, 4.4]), R([0, 0.3, 0], [5.4, 4.8]), R([0, 1.2, 0], [4.0, 3.6]),
                              R([0, 1.8, 0], [1.4, 1.2])],
                  parent="head", pivot=[0, 4.0, -0.8], sides=8, subdiv=0, style="fleece", up=[0, 0, 1], rotation=[-18, 0, 0]))
    P.append(loft("nose", [R([0, -0.1, -0.9], [2.6, 1.5]), R([0, 0.12, -0.1], [3.1, 1.9]), R([0, 0.05, 0.6], [2.9, 1.8]),
                           R([0, -0.15, 1.05], [1.9, 1.1])],
                  parent="head", pivot=[0, -0.2, 8.35], rotation=[24, 0, 0], sides=12, subdiv=1, style="nose"))
    for s, x in (("l", 0.72), ("r", -0.72)):
        P.append(part(f"nostril_{s}", "prism", parent="nose", pivot=[x, 0.05, 1.0], sides=8, size=[0.75, 0.45, 0.3],
                      rotation=[0, 24 if x > 0 else -24, 0], style="ember", paint={"tone": 0.8}))
    # lower jaw juts past the upper lip (underbite), one tooth standing up in front of the lip
    P.append(loft("jaw", [R([0, 0, -0.2], [4.6, 1.6]), R([0, -0.35, 2.6], [4.2, 1.9]), R([0, -0.3, 4.8], [3.6, 1.9]),
                          R([0, -0.05, 6.1], [3.1, 1.7]), R([0, 0.35, 6.95], [2.6, 1.45]), R([0, 0.6, 7.4], [1.6, 0.85])],
                  parent="head", pivot=[0, -2.35, 1.8], sides=10, subdiv=1, style="face",
                  paint={"layers": [{"op": "band", "id": "lip", "axis": "y", "from": 0.35, "to": 1.0, "wobble": 0.08,
                                     "ramp": "lip", "tone": 2.6}]}))
    # one blunt buck tooth jutting up over the lip (underbite)
    P.append(part("tooth", "prism", parent="jaw", pivot=[0.5, 0.95, 6.85], sides=8, size=[1.0, 0.6, 1.05],
                  front_scale=[0.86, 0.8], offset=[0, 0, 0.58], rotation=[-100, 0, -7], style="tooth"))
    P.append(loft("maw", [R([0, 0, -2.2], [2.6, 0.9]), R([0, 0.05, 1.4], [2.8, 1.2]), R([0, 0.1, 3.4], [2.3, 1.05]),
                          R([0, 0.15, 4.3], [1.6, 0.7])],
                  parent="head", pivot=[0, -2.05, 4.0], sides=8, subdiv=1, style="ember"))
    # cheeks: flush jowls that balloon when Dumpling holds a belch
    P.append(loft("cheek", [R([0, 0, 0], [2.6, 2.4]), R([0.55, 0.05, 0], [2.7, 2.5]), R([1.0, 0.05, 0], [1.9, 1.8]),
                            R([1.25, 0, 0], [0.4, 0.4])],
                  parent="head", pivot=[1.2, -1.55, 5.3], sides=8, subdiv=0, mirror=True, style="face", up=[0, 1, 0]))
    ew, eh = EYE_SIZE
    cols, rows = max(4, round(ew * density)), max(3, round(eh * density))
    # eyes set wide on the skull, one a touch higher + rolled (the gormless look), heavy hooded lids
    for s, x, side, y, roll in (("l", 2.78, +1, 2.75, 7), ("r", -2.9, -1, 2.4, -3)):
        art, key = eye_art(EYE, side, cols, rows)
        P.append(part(f"eye_{s}", "card", parent="head", pivot=[x, y, 3.1], plane="xy",
                      rotation=[-14, 36 if x > 0 else -36, roll], art=art, paint={"art_key": key, "light": 0.0, "brush": {"off": True}}))
        P.append(loft(f"lid_{s}", [R([0, 0, -1.55], [0.5, 0.4]), R([0, 0.15, -0.6], [1.5, 1.1]), R([0, 0.2, 0.5], [1.6, 1.15]),
                                   R([0, 0.0, 1.35], [0.5, 0.45])],
                      parent="head", pivot=[x * 0.97, y + 1.2, 2.85], sides=8, subdiv=1, style="face",
                      rotation=[-14, 36 if x > 0 else -36, roll]))
    # long droopy Suffolk ears straight out sideways, pink-grey inside
    P.append(loft("ear", [R([0, 0, 0], [1.7, 0.75], roll=-18), R([1.6, -0.45, -0.2], [2.7, 0.7], roll=-26),
                          R([3.3, -1.15, -0.25], [2.9, 0.6], roll=-30), R([4.8, -1.9, -0.1], [2.3, 0.5], roll=-32),
                          R([5.7, -2.35, 0.1], [0.9, 0.35], roll=-32)],
                  parent="head", pivot=[2.7, 2.3, -0.6], sides=8, subdiv=1, mirror=True, style="face",
                  paint={"layers": [{"op": "band", "id": "inner", "axis": "y", "from": -1.0, "to": -0.1, "wobble": 0.15,
                                     "ramp": "earin", "tone": 3.2}]}))
    # thick curled ram horns, curling back and down around the ears
    P.append(loft("horn", ram_horn(), parent="head", pivot=[2.1, 3.7, 0.6], rotation=[0, -24, -16], sides=8, subdiv=0,
                  mirror=True, style="horn"))
    # ---------------------------------------------------------------- wings: tiny bat wings poking out of the shoulder wool
    # wing frame: +X along the arm (shoulder -> wrist), -Z = trailing. The hand fan hangs off the wrist bone (wing_tip),
    # whose only rest rotation is about Z, and finger 2 runs exactly along -Z: the seam between the inner membrane and
    # the fan lies on the fold axis, so tip flaps never open a gap.
    WS = 1.65                                             # wing scale (frame units below are for WS = 1)
    ARM, FING = 3.0 * WS, tuple((a, ln * WS) for a, ln in ((8, 3.1), (46, 2.8), (90, 2.5)))   # (sweep deg, length)
    rk = WS ** 0.6                                        # bone thickness grows slower than span
    P.append(part("wing", "bone", parent="body", pivot=[3.4, 8.9, 2.0], rotation=K.euler_axes([0.5, 0.84, -0.2], [0.9, -0.35, -0.3]),
                  mirror=True))
    P.append(loft("wing_arm", [R([-0.8, 0, 0], [1.5 * rk, 1.3 * rk]), R([1.2 * WS, 0.12, 0], [0.82 * rk, 0.74 * rk]),
                               R([2.3 * WS, 0.1, 0], [0.6 * rk, 0.55 * rk]), R([ARM + 0.15, 0, 0], [0.8 * rk, 0.72 * rk]),
                               R([ARM + 0.6, 0, 0], [0.3 * rk, 0.3 * rk])],
                  parent="wing", pivot=[0, 0, 0], sides=6, subdiv=0, style="membrane", paint={"tone": 2.2}))
    tips = [(ln * math.cos(math.radians(a)), -ln * math.sin(math.radians(a))) for a, ln in FING]
    edge = [(0.9 * x, 0.9 * z) for x, z in tips]                       # membrane stops short: bony finger tips poke out
    zlo, zhi = edge[2][1] - 0.15, 0.2
    body_pt = (-0.4, -1.9 * WS)
    sc_in = _bez((ARM, edge[2][1]), body_pt, (1.3 * WS, 0.0), 0.4)      # inner membrane: wrist finger -> body
    inner = [(-0.4, zhi), (ARM, zhi)] + [tuple(p) for p in sc_in]
    P.append(part("wing_m", "card", parent="wing", pivot=[(ARM - 0.4) / 2, -0.05, (zlo + zhi) / 2], plane="xz",
                  art=wing_art(inner, [sc_in], [((ARM, -0.4), (0.9 * WS, -1.3 * WS)), ((1.7 * WS, 0.0), (0.5 * WS, -1.5 * WS))],
                               -0.4, ARM, zlo, zhi, density), style="membrane",
                  flip_on_mirror=True, paint={"art_key": {"m": "membrane:3", "v": "membrane:2", "e": "membrane:1"}}))
    P.append(part("wing_tip", "bone", parent="wing", pivot=[ARM, 0, 0], rotation=[0, 0, -12]))
    s01 = _bez(edge[0], edge[1], (0, 0), 0.42)
    s12 = _bez(edge[1], edge[2], (0, 0), 0.42)
    fan = [(-0.05, zhi), (0.5 * tips[0][0], 0.15), edge[0]] + [tuple(p) for p in s01[1:]] + [tuple(p) for p in s12[1:]] + [(-0.05, edge[2][1])]
    fx1 = edge[0][0] + 0.1
    P.append(part("wing_tip_m", "card", parent="wing_tip", pivot=[(fx1 - 0.05) / 2, -0.05, (zlo + zhi) / 2], plane="xz",
                  art=wing_art(fan, [s01, s12], [((0, 0), tuple(s01[6])), ((0, 0), tuple(s12[6]))],
                               -0.05, fx1, zlo, zhi, density), style="membrane",
                  flip_on_mirror=True, paint={"art_key": {"m": "membrane:3", "v": "membrane:2", "e": "membrane:1"}}))
    for f, (a, ln) in enumerate(FING):
        P.append(loft(f"wing_finger{f}", [R([0, 0, 0], [0.42 * rk, 0.38 * rk]), R([ln * 0.55, 0.06, 0], [0.3 * rk, 0.27 * rk]),
                                          R([ln * 0.9, 0.04, 0], [0.2 * rk, 0.18 * rk]), R([ln + 0.35, -0.15, 0], [0.05, 0.05])],
                      parent="wing_tip", pivot=[0, 0, 0], rotation=[0, a, 0], sides=5, subdiv=0, style="membrane",
                      paint={"tone": 1.6}))
    # thumb claw hooking forward off the wrist
    P.append(loft("wing_thumb", [R([0, 0, 0], [0.5 * rk, 0.46 * rk]), R([0.3, 0.12, 0.55 * WS], [0.3 * rk, 0.28 * rk]),
                                 R([0.1, 0.06, 1.1 * WS], [0.06, 0.06])],
                  parent="wing_tip", pivot=[0, 0.05, 0.1], sides=5, subdiv=0, style="claw"))
    # ---------------------------------------------------------------- tail: dragon tail, out behind then a perky curl up the
    # back-left flank (reads over the wool from most angles), sail fin on the outside of the curl
    P.append(loft("tail", [R([0, 0, 0], [5.4, 4.8]), R([-0.5, -2.3, -2.7], [4.4, 3.9]), R([-2.3, -4.0, -4.7], [3.7, 3.2]),
                           R([-5.6, -4.3, -5.4], [3.1, 2.7]), R([-9.0, -3.0, -4.0], [2.6, 2.3]), R([-11.0, 0.0, -2.0], [2.1, 1.9]),
                           R([-11.3, 3.8, -0.9], [1.6, 1.45]), R([-10.3, 7.3, -1.0], [1.05, 0.95]), R([-8.8, 9.2, -2.4], [0.25, 0.25])],
                  parent="body", pivot=[0, -1.0, -8.6], sides=8, subdiv=2, chain=True, style="belly",
                  paint={"layers": [{"op": "band", "id": "dorsal", "axis": "around", "from": 0.8, "to": 1.0,
                                     "ramp": "membrane", "tone": 2.6, "wobble": 0.05},
                                    {"op": "band", "id": "dorsal2", "axis": "around", "from": 0.0, "to": 0.2,
                                     "ramp": "membrane", "tone": 2.6, "wobble": 0.05}]}))
    P.append(part("tail_fin", "card", parent="tail", plane="yz", attach={"t": 0.74, "around": 0.225, "offset": 1.4, "align": "surface"},
                  art=fin_art(round(6.6 * density), round(3.4 * density)), style="fin",
                  paint={"art_key": {"f": "fin:4", "s": "fin:1"}}, rotation=[0, 0, 0]))
    spec = {
        "name": "Woolwyrm",
        "density": density,
        "budget": {"tris": 8000, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.24, "gradient": 0.18, "ao": 0.5, "ao_height": 5.0},
        "render": {"background": "#22302a", "hero": [38, 18], "shadow": 0.5},
        "palette": {"ramps": PALETTE},
        "styles": styles(),
        "parts": P,
    }
    K.rest_on_ground(P, density)
    spec["animations"] = animations()
    K.mirror_chain_tracks(spec)
    K.ground_lock(spec)
    return spec


# ====================================================================== animation
def pose(**kw):
    return {k: v for k, v in kw.items()}


def animations():
    A = {}
    # idle: breathing belly, slow look-around, cud chewing, one ear flick and a useless wing twitch
    A["idle"] = timeline(3.2, [(0, {}, None), (3.2, {}, None)], loop=True, extra=[
        osc("belly", None, [0.035, 0.045, 0.02], 2, ch="scale", phase=0.1),
        osc("body", None, [0.012, 0.018, 0.0], 2, ch="scale", phase=0.15),
        keys("head", [[0, 0], [0.7, 9], [1.5, 9], [2.2, -7], [2.8, -7], [3.2, 0]], axis="y", ease="smooth"),
        keys("head", [[0, 0], [0.7, -4], [1.6, 2], [2.4, -2], [3.2, 0]], axis="x", ease="smooth"),
        osc("jaw", "y", 2.5, 4, phase=0.0), osc("jaw", "x", 2.0, 8, bias=2.0),
        keys("ear", [[0, 0], [1.15, 0], [1.22, -26], [1.32, 6], [1.45, 0], [3.2, 0]], axis="z", only=True),
        keys("wing", [[0, 0], [0.5, 0], [0.56, 26], [0.62, -4], [0.68, 26], [0.74, -4], [0.8, 22], [0.86, -2], [0.94, 0],
                      [2.2, 0], [2.26, 30], [2.32, -6], [2.38, 30], [2.44, -6], [2.5, 28], [2.56, -6], [2.62, 24], [2.7, -2],
                      [2.82, 0], [3.2, 0]], axis="z"),
        keys("wing_tip", [[0, 0], [2.2, 0], [2.29, -24], [2.41, -24], [2.53, -20], [2.7, 0], [3.2, 0]], axis="z"),
        wave(TAIL, "y", 5, 1, lag=0.12, growth=1.1),
    ])
    # walk: waddle. diagonal pairs, body roll + belly jiggle that lags the steps
    L = 0.92
    A["walk"] = timeline(L, [(0, {}, None), (L, {}, None)], loop=True,
                         lift=[[0, 0], [L * 0.25, 0.55], [L * 0.5, 0], [L * 0.75, 0.55], [L, 0]], extra=[
        osc("leg_f", "x", 30, 1, phase=0.0, mirror_phase=0.5), osc("leg_b", "x", 30, 1, phase=0.5, mirror_phase=0.5),
        osc("foot_f", "x", -18, 1, phase=0.08, mirror_phase=0.5), osc("foot_b", "x", -18, 1, phase=0.58, mirror_phase=0.5),
        osc("body", "z", 4.5, 1, phase=0.0, raw=True), osc("body", "y", 3.0, 1, phase=0.25, raw=True),
        osc("belly", None, [0.035, -0.045, 0.0], 2, ch="scale", phase=0.18),
        osc("head", "x", 4, 2, phase=0.15), osc("head", "z", -4, 1, phase=0.05, raw=True),
        osc("ear", "z", 12, 2, phase=0.3),
        osc("wing", "z", 12, 6, phase=0.35, bias=6),
        wave(TAIL, "y", 9, 1, lag=0.14, growth=1.08),
    ])
    # run: bounding gallop (front pair together, back pair together), wings flapping uselessly
    L = 0.5
    A["run"] = timeline(L, [(0, {}, None), (L, {}, None)], loop=True,
                        lift=[[0, 0], [L * 0.3, 2.2], [L * 0.6, 0.3], [L, 0]], extra=[
        osc("leg_f", "x", 46, 1, phase=0.0, mirror_phase=0.06), osc("leg_b", "x", 46, 1, phase=0.45, mirror_phase=0.06),
        osc("foot_f", "x", -25, 1, phase=0.1), osc("foot_b", "x", -25, 1, phase=0.55),
        osc("body", "x", 6, 1, phase=0.2, raw=True),
        osc("belly", None, [0.06, -0.08, 0.02], 1, ch="scale", phase=0.45),
        osc("head", "x", -7, 1, phase=0.3, bias=-4), osc("ear", "z", 28, 1, phase=0.4, bias=-10),
        osc("wing", "z", 38, 3, phase=0.0, bias=10), osc("wing_tip", "z", 20, 3, phase=0.12),
        wave(TAIL, "x", 12, 1, lag=0.12, growth=1.06),
    ])
    # attack: wind-up (rear back), lunge headbutt + bite, overshoot, settle. event hit @ 0.40
    A["attack"] = timeline(0.85, [
        (0.0, {}, None),
        (0.2, {"body": {"p": [0, 0, -1.6], "r": [-7, 0, 0]}, "head": {"r": [-20, 0, 0]}, "jaw": {"r": [16, 0, 0]},
               "leg_f": {"r": [-14, 0, 0]}, "leg_b": {"r": [12, 0, 0]}, "ear": {"r": [0, 0, -20]},
               "wing": {"r": [0, 0, 26]}, "belly": {"s": [0.04, 0.05, 0]}}, "ease"),
        (0.34, {"body": {"p": [0, 0, 3.2], "r": [8, 0, 0]}, "neck": {"r": [10, 0, 0]}, "head": {"r": [16, 0, 0]},
                "jaw": {"r": [30, 0, 0]}, "leg_f": {"r": [26, 0, 0]}, "leg_b": {"r": [-24, 0, 0]},
                "ear": {"r": [0, 0, 22]}, "wing": {"r": [0, 0, -18]}, "belly": {"s": [-0.03, -0.04, 0.05]}}, "out"),
        (0.41, {"body": {"p": [0, 0, 3.6], "r": [9, 0, 0]}, "neck": {"r": [12, 0, 0]}, "head": {"r": [20, 0, 0]},
                "jaw": {"r": [-2, 0, 0]}, "leg_f": {"r": [28, 0, 0]}, "leg_b": {"r": [-26, 0, 0]},
                "ear": {"r": [0, 0, 26]}, "wing": {"r": [0, 0, -22]}}, "out"),
        (0.6, {"body": {"p": [0, 0, 2.6], "r": [3, 0, 0]}, "neck": {"r": [4, 0, 0]}, "head": {"r": [6, 0, 0]},
               "leg_f": {"r": [14, 0, 0]}, "leg_b": {"r": [-12, 0, 0]}, "ear": {"r": [0, 0, -8]}}, "ease"),
        (0.85, {}, "ease"),
    ])
    # hit: flinch back, squash, ears up, recover with a wobble
    A["hit"] = timeline(0.5, [
        (0.0, {}, None),
        (0.07, {"body": {"p": [0, 0, -1.8], "r": [-9, 0, 4]}, "head": {"r": [-24, 8, 0]}, "jaw": {"r": [14, 0, 0]},
                "ear": {"r": [0, 0, -30]}, "belly": {"s": [0.08, -0.1, 0.06]}, "wing": {"r": [0, 0, 30]}}, "out"),
        (0.2, {"body": {"p": [0, 0, -1.2], "r": [3, 0, -2]}, "head": {"r": [6, -4, 0]}, "ear": {"r": [0, 0, 12]},
               "belly": {"s": [-0.04, 0.05, -0.02]}}, "ease"),
        (0.32, {"body": {"p": [0, 0, -0.9], "r": [-1, 0, 1]}, "head": {"r": [-2, 2, 0]}}, "ease"),
        (0.5, {}, "ease"),
    ])
    # ko: wobble, topple onto its side, bounce, legs sticking out stiff. hold the last frame
    A["ko"] = timeline(1.3, [
        (0.0, {}, None),
        (0.25, {"body": {"r": [0, 0, 7]}, "head": {"r": [-10, 0, 10]}, "jaw": {"r": [10, 0, 0]}}, "ease"),
        (0.62, {"body": {"r": [0, 0, -94]}, "head": {"r": [14, 0, -18]}, "jaw": {"r": [20, 0, 0]},
                "leg_f": {"r": [0, 0, 22]}, "leg_b": {"r": [0, 0, 22]}, "wing": {"r": [0, 0, -30]},
                "ear": {"r": [0, 0, 30]}, "belly": {"s": [0.06, -0.06, 0]}}, "in"),
        (0.78, {"body": {"r": [0, 0, -84]}, "head": {"r": [8, 0, -10]}, "jaw": {"r": [16, 0, 0]},
                "leg_f": {"r": [0, 0, 30]}, "leg_b": {"r": [0, 0, 30]}, "wing": {"r": [0, 0, -10]}}, "out"),
        (0.95, {"body": {"r": [0, 0, -90]}, "head": {"r": [12, 0, -16]}, "jaw": {"r": [22, 0, 0]},
                "leg_f": {"r": [0, 0, 26]}, "leg_b": {"r": [0, 0, 26]}, "wing": {"r": [0, 0, -24]},
                "ear": {"r": [0, 0, 24]}}, "ease"),
        (1.3, {"body": {"r": [0, 0, -90]}, "head": {"r": [12, 0, -16]}, "jaw": {"r": [24, 0, 0]},
               "leg_f": {"r": [0, 0, 28]}, "leg_b": {"r": [0, 0, 28]}, "wing": {"r": [0, 0, -24]},
               "ear": {"r": [0, 0, 26]}}, "ease"),
    ], extra=[keys("tail_0", [[0, 0], [0.6, 0], [0.8, 10], [1.3, 6]], axis="x")])
    # happy: two bouncy hops, wings buzzing, tail wagging, head tilts
    L = 1.2
    A["happy"] = timeline(L, [
        (0.0, {}, None),
        (0.1, {"belly": {"s": [0.06, -0.08, 0.04]}, "leg_f": {"r": [-6, 0, 0]}}, "ease"),
        (0.3, {"belly": {"s": [-0.03, 0.06, -0.02]}, "head": {"r": [-12, 0, 12]}, "ear": {"r": [0, 0, -22]}}, "out"),
        (0.5, {"belly": {"s": [0.07, -0.09, 0.04]}, "head": {"r": [4, 0, 0]}}, "in"),
        (0.7, {"belly": {"s": [-0.03, 0.06, -0.02]}, "head": {"r": [-12, 0, -12]}, "ear": {"r": [0, 0, -22]}}, "out"),
        (0.9, {"belly": {"s": [0.06, -0.08, 0.04]}, "head": {"r": [4, 0, 0]}}, "in"),
        (1.2, {}, "ease"),
    ], loop=True, lift=[[0, 0], [0.1, 0], [0.3, 3.4], [0.5, 0], [0.7, 3.4], [0.9, 0], [1.2, 0]], extra=[
        osc("wing", "z", 34, 8, bias=14), osc("wing_tip", "z", 16, 8, phase=0.15),
        wave(TAIL, "y", 18, 4, lag=0.1, growth=1.06),
        osc("jaw", "x", 8, 2, bias=8),
    ])
    # belch_charge: belly balloons, cheeks puff, head pulls back, braced legs, a building tremble. hold last frame
    swell = {"belly": {"s": [0.24, 0.3, 0.16]}, "body": {"s": [0.06, 0.08, 0.04], "r": [-5, 0, 0]},
             "head": {"r": [-7, 0, 0], "s": [0.06, 0.03, 0]}, "cheek": {"s": [0.85, 0.7, 0.6]},
             "neck": {"r": [-6, 0, 0]}, "leg_f": {"r": [-8, 0, 0]}, "leg_b": {"r": [14, 0, 0]}, "jaw": {"r": [15, 0, 0]},
             "ear": {"r": [0, 0, 22]}, "wing": {"r": [0, 0, 26]}, "wing_tip": {"r": [0, 0, 14]}, "tail_0": {"r": [-14, 0, 0]}}
    A["belch_charge"] = timeline(1.2, [
        (0.0, {}, None),
        (0.25, {"belly": {"s": [0.04, 0.05, 0.02]}, "head": {"r": [4, 0, 0]}, "jaw": {"r": [6, 0, 0]}}, "ease"),
        (0.95, swell, "out"),
        (1.2, swell, None),
    ], extra=[osc("body", "z", 1.6, 9, phase=0.0, raw=True), osc("head", "y", 2.0, 11), osc("wing", "z", 5, 13),
              keys("belly", [[0, [0, 0, 0]], [0.6, [0, 0, 0]], [0.8, [0.02, -0.02, 0]], [0.9, [-0.02, 0.02, 0]],
                             [1.0, [0.02, -0.02, 0]], [1.2, [0, 0, 0]]], ch="scale")])
    # belch: release (event @ 0.1), head thrust + jaw wide, belly deflates, recoil hop backwards, dazed wobble
    A["belch"] = timeline(1.15, [
        (0.0, swell, None),
        (0.09, {"belly": {"s": [0.12, 0.14, 0.06]}, "head": {"r": [14, 0, 0], "s": [0.06, 0, 0]}, "neck": {"r": [8, 0, 0]},
                "cheek": {"s": [0.3, 0.25, 0.2]},
                "jaw": {"r": [42, 0, 0]}, "leg_f": {"r": [-10, 0, 0]}, "ear": {"r": [0, 0, -34]}, "wing": {"r": [0, 0, 36]},
                "body": {"r": [-4, 0, 0]}}, "out"),
        (0.3, {"body": {"p": [0, 0, -4.8], "r": [-12, 0, 0]}, "belly": {"s": [-0.08, -0.1, -0.04]}, "head": {"r": [-6, 0, 0]},
               "jaw": {"r": [30, 0, 0]}, "leg_f": {"r": [-30, 0, 0]}, "leg_b": {"r": [22, 0, 0]}, "ear": {"r": [0, 0, -40]},
               "wing": {"r": [0, 0, 44]}, "tail_0": {"r": [16, 0, 0]}}, "out"),
        (0.48, {"body": {"p": [0, 0, -5.6], "r": [3, 0, 0]}, "belly": {"s": [0.05, -0.07, 0.03]}, "head": {"r": [6, 0, 8]},
                "jaw": {"r": [12, 0, 0]}, "leg_f": {"r": [4, 0, 0]}, "leg_b": {"r": [-4, 0, 0]}, "wing": {"r": [0, 0, -6]}}, "in"),
        (0.7, {"body": {"p": [0, 0, -5.6], "r": [-1, 0, 0]}, "head": {"r": [2, 0, -9]}, "jaw": {"r": [8, 0, 0]}}, "ease"),
        (0.88, {"body": {"p": [0, 0, -5.6]}, "head": {"r": [0, 0, 6]}, "jaw": {"r": [2, 0, 0]}}, "ease"),
        (1.15, {"body": {"p": [0, 0, -5.6]}}, "ease"),
    ], lift=[[0, 0], [0.09, 0], [0.22, 2.6], [0.46, 0], [1.15, 0]])
    # sleep: legs tucked, belly on the ground, chin down, slow deep breaths
    tuck = {"leg_f": {"r": [-80, 0, 0]}, "leg_b": {"r": [80, 0, 0]}, "head": {"r": [24, 0, 6]}, "neck": {"r": [12, 0, 0]},
            "ear": {"r": [0, 0, 18]}, "wing": {"r": [0, 0, -12]}, "jaw": {"r": [2, 0, 0]}}
    A["sleep"] = timeline(3.6, [(0, tuck, None), (3.6, tuck, None)], loop=True, extra=[
        osc("belly", None, [0.05, 0.07, 0.02], 1, ch="scale"), osc("head", "x", 2.5, 1, phase=0.2),
        wave(TAIL, "y", 3, 1, lag=0.2)])
    # eat: head down to the ground, chewing
    down = {"neck": {"r": [28, 0, 0]}, "head": {"r": [34, 0, 0]}, "leg_f": {"r": [-6, 0, 0]}}
    A["eat"] = timeline(1.4, [(0, down, None), (1.4, down, None)], loop=True, extra=[
        osc("jaw", "x", 9, 4, bias=9), osc("head", "y", 4, 2), osc("ear", "z", 6, 2),
        osc("cheek", None, [0.16, 0.12, 0.1], 4, ch="scale", phase=0.2),
        wave(TAIL, "y", 8, 2, lag=0.12)])
    return A


if __name__ == "__main__":
    quick = "--quick" in sys.argv
    dens = DENSITY / 4 if quick else DENSITY
    spec = make_spec(dens)
    if quick:
        spec["density"] = dens
    strips = [a for a in ("idle", "walk", "run", "attack", "hit", "ko", "happy", "belch_charge", "belch", "sleep")
              if "--strips" in sys.argv]
    eyes = eye_strip(EYE, 96, round(96 * EYE_SIZE[1] / EYE_SIZE[0]))
    m, rep, meta = K.build(spec, CID, quick=quick, strips=strips, publish=("--no-publish" not in sys.argv and not quick),
                           eyes=eyes, nstrength=1.6, orm=dict(rough=ROUGH),
                           views=[("front", dict(yaw=0, pitch=8)), ("iso", dict(yaw=45, pitch=40)),
                                  ("q34", dict(yaw=35, pitch=14)), ("head", dict(yaw=25, pitch=10, zoom=2.6, target=(0, 13, 12)))])
