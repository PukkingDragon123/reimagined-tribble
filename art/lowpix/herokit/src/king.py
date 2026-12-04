"""The Ledger King: an 8 m god-ruler enthroned on the Ledgerstone, writing every debt into his ledger.

Kitbashed from the owner's `withered_commander` (the towering gaunt silhouette, a void-dark face with two ember eyes,
the cape cards that flutter in `wave` chains, the void ramp) and the `monolith_*` family (ritual gold, the seat).
Gaunt and seated; a hooded robe of ink-black linen under layers of ledger-page strips (ruled lines, columns of inked
figures and tallies, torn and scorched edges) that flutter; the face lost in the hood but for two pale candle-flame
eyes; a crown ring of upright quills and page corners on a dull-gold band; long ink-stained hands, a huge quill in the
right, the left on a giant open ledger chained to his wrist.

Origin: the sitting point on the seat (the ledgerstone `seat_anchor`), +Z his front; the dais floor is 32 units below.
16 units = 1 m (8 m standing, ~5 m seated with the crown). Clips: idle, write, gaze_down, rewind, tear_page.

    python art/lowpix/herokit/src/king.py   ->  art/lowpix/herokit/ledger_king.json
"""
import math
import random

import numpy as np

from hk import Spec, _vnoise, quantise, merge_art, chars_key, feather

D = 10.0  # 160 texels / m -> one 2048 atlas
HIDE = [-0.998, -0.998, -0.998]  # scale offset that hides a part (scale 0.002, keeps the bone matrix invertible)


# ------------------------------------------------------------------------------------------------ painters
def page_art(w, h, seed, torn=True, burnt=0.35, cols=True):
    """A ledger page strip: aged paper (fibres, foxing, damp tide-marks), ruled lines, a margin rule, columns of
    inked figures and tallies, an ink blot with a drip, a torn ragged bottom edge with a scorched rim.
    Chars: paper A..I (dark..light), ink 0..3, rule r."""
    rng = random.Random(seed)
    ys, xs = np.mgrid[0:h, 0:w] + 0.5
    edge = h - (rng.uniform(1.5, 4.5) + 4 * _vnoise(w, 1, 5, seed)[0] + 2.5 * _vnoise(w, 1, 1.6, seed + 1)[0])
    side = 1.0 * _vnoise(1, h, 6, seed + 2)[:, 0]
    if torn:
        mask = (ys < edge[None, :]) & (xs > side[:, None] * 0.8) & (xs < w - side[:, None] * 0.8)
        dedge = np.minimum(edge[None, :] - ys, np.minimum(xs, w - xs))
    else:
        mask = np.ones((h, w), bool)
        dedge = np.minimum(np.minimum(ys, h - ys), np.minimum(xs, w - xs))
    fib = _vnoise(w, h, 1.4, seed + 3, 1)
    blot = _vnoise(w, h, 18, seed + 4, 3)
    tone = 0.66 + 0.16 * (blot - 0.5) + 0.07 * (fib - 0.5)
    tone -= 0.26 * np.clip((ys / h) - 0.45, 0, 1)                         # grime toward the hanging end
    tone -= burnt * np.exp(-np.clip(dedge, 0, None) / 2.2)                # scorched / dirty rim
    tide = np.abs(_vnoise(w, h, 26, seed + 5, 2) - 0.5) < 0.012           # damp tide-marks
    tone -= 0.1 * tide
    for _ in range(rng.randint(2, 5)):                                    # foxing
        cx, cy, r = rng.uniform(0, w), rng.uniform(0, h), rng.uniform(1.5, 4)
        tone -= 0.12 * np.clip(1 - np.hypot(xs - cx, ys - cy) / r, 0, 1)
    paper = quantise(np.clip(tone, 0, 1), mask, "ABCDEFGHI", dither=0.45)
    ink = [["."] * w for _ in range(h)]

    def put(x, y, c):
        if 0 <= x < w and 0 <= y < h and mask[y, x]:
            ink[y][x] = c
    rule_h = rng.choice((6, 7, 8))
    for y in range(4, h, rule_h):
        for x in range(1, w - 1):
            if rng.random() < 0.9:
                put(x, y, "r")
    mx = rng.randint(4, 6) if w > 24 else 2
    for y in range(h):
        put(mx, y, "1" if y % 9 else "2")
    if cols:
        # ledger entries: a short item on most rules, a right-aligned sum, now and then a tally or a struck line
        for y in range(4 + rule_h, h - 3, rule_h):
            kind = rng.random()
            if kind < 0.62:
                x, L = mx + 2 + rng.randint(0, 2), rng.randint(3, max(4, int((w - mx) * 0.45)))
                for k in range(L):
                    if rng.random() < 0.16:
                        continue  # word gaps
                    for t in range(rng.choice((2, 2, 3))):
                        put(x + k, y - 1 - t, "0" if rng.random() < 0.75 else "1")
                fx = w - 3 - rng.randint(3, 5)
                for k in range(rng.randint(2, 4)):
                    for t in range(3):
                        put(fx + k, y - 1 - t, "0")
                if rng.random() < 0.18:  # struck through: paid
                    for k in range(mx + 1, w - 2):
                        put(k, y - 2, "1")
            elif kind < 0.72:
                x = mx + 3
                for k in range(4):
                    for t in range(3):
                        put(x + k * 2, y - 1 - t, "0")
                for t in range(8):
                    put(x - 1 + t, y - 1 - t // 3, "1")
    if rng.random() < 0.7:
        cx, cy, r = rng.uniform(3, w - 3), rng.uniform(h * 0.2, h * 0.8), rng.uniform(1.4, 3.0)
        for y in range(int(cy - r - 1), int(cy + r + 2)):
            for x in range(int(cx - r - 1), int(cx + r + 2)):
                d = math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r
                if d < 1.0 + 0.25 * rng.random():
                    put(x, y, "0" if d < 0.7 else "1")
        for t in range(rng.randint(3, 10)):
            put(int(cx), int(cy + r + t), "1")
    return merge_art(paper, ["".join(r) for r in ink])


def corner_art(w, h, seed):
    """A page corner standing in the crown: a right triangle of page, point up."""
    art = page_art(w, h, seed, torn=False, burnt=0.55, cols=False)
    out = []
    for y, row in enumerate(art):
        k = max(1, int((y + 1) / h * w))
        out.append("." * (w - k) + row[w - k:])
    return out


def flame_art(w, h, seed):
    ys, xs = np.mgrid[0:h, 0:w] + 0.5
    cx = w / 2 + 0.6 * np.sin(ys / h * 3.0 + seed)
    v = 1 - ys / h
    half = (w / 2) * np.where(v < 0.3, np.sqrt(np.clip(v / 0.3, 0, 1)) * 0.95, np.clip((1 - v) / 0.7, 0, 1) ** 1.3)
    d = np.abs(xs - cx) / np.maximum(half, 1e-3)
    mask = (d < 1) & (v > 0.03)
    tone = np.clip(1.08 - d * 0.8 - np.abs(v - 0.28) * 0.8, 0, 1)
    return quantise(tone, mask, "ABCDEF", dither=0.3)


# ------------------------------------------------------------------------------------------------ palette
PAGE_KEY = {**chars_key("ABCDEFGHI", "paper", 0, 8), **chars_key("0123", "ink", 0, 3), "r": "rule:0"}


def palette(S):
    S.ramp("robe", ["#040405", "#08080b", "#0d0d12", "#131319", "#1a1a21", "#22222a", "#2b2b34", "#35353f", "#41414c"])
    S.ramp("paper", ["#2a2216", "#493c27", "#6b5a3c", "#8c7954", "#a8966c", "#c0af84", "#d4c59c", "#e4d8b4", "#efe6c9"])
    S.ramp("ink", ["#050406", "#0f0c11", "#1b161d", "#2a232c"])
    S.ramp("rule", ["#5b6670", "#7a858c"])
    S.ramp("gold", ["#1d1407", "#33240e", "#4d3716", "#6a4d21", "#86642e", "#9f7b3e", "#b69353", "#c9ab70", "#dbc493"])
    S.ramp("skin", ["#141210", "#24201c", "#37312b", "#4b443c", "#615850", "#776d63", "#8d8377", "#a3998c", "#b8afa2"])
    S.ramp("void", ["#000000", "#020203", "#050507"])
    S.ramp("eye", ["#5d4a2e", "#a89070", "#dcd2bf", "#f1ede4", "#fbfaf6", "#ffffff"])
    S.ramp("leather", ["#0e0505", "#1b0a09", "#2a110e", "#3b1914", "#4d231b", "#602e23", "#743b2d"])
    S.ramp("iron", ["#0a0a0c", "#151518", "#222226", "#303036", "#414148", "#56565e", "#6e6e77"])
    S.ramp("plume", ["#2b2925", "#4a4640", "#6b665d", "#8c867a", "#aaa395", "#c4bdad", "#d8d2c3", "#e8e3d6"])
    S.ramp("quill", ["#0b0a09", "#181614", "#25221e", "#35312b", "#48423b", "#5d564d", "#756d62", "#8f877a", "#aaa294"])
    S.style("robe", {"ramp": "robe", "tone": 4.0, "light": 0.35,
                     "brush": {"flow": "vertical", "length": 3.0, "width": 0.5, "rough": 0.55},
                     "rim": {"light": 1, "dark": 1, "light_shift": 0.8, "dark_shift": -0.8},
                     "layers": [{"id": "folds", "op": "stripes", "axis": "x", "period": 4.6, "width": 0.22, "shift": -1.1,
                                 "wobble": 1.8},
                                {"id": "folds2", "op": "stripes", "axis": "z", "period": 3.4, "width": 0.18, "shift": 0.8,
                                 "wobble": 1.4},
                                {"id": "weave", "op": "photo", "src": "polyhaven:rough_linen", "scale": 5, "amount": 1.0},
                                {"id": "mottle", "op": "noise", "scale": 2.5, "amount": 0.7},
                                {"id": "dust", "op": "gradient", "axis": "y", "amount": -0.5},
                                {"id": "ink_stain", "op": "patches", "scale": 3.0, "threshold": 0.7, "ramp": "ink", "tone": 1.5}]})
    S.style("sleeve", {"ramp": "robe", "tone": 4.2, "light": 0.35,
                       "brush": {"flow": "path", "length": 3.0, "width": 0.5, "rough": 0.55},
                       "layers": [{"id": "folds", "op": "stripes", "axis": "path", "period": 3.6, "width": 0.22, "shift": -1.1,
                                   "wobble": 1.6},
                                  {"id": "weave", "op": "photo", "src": "polyhaven:rough_linen", "scale": 5, "amount": 1.0},
                                  {"id": "hem", "op": "band", "axis": "path", "from": 0.86, "to": 1.0, "shift": 1.2},
                                  {"id": "mottle", "op": "noise", "scale": 2.5, "amount": 0.7}]})
    S.style("page", {"ramp": "paper", "tone": 5, "light": 0.0, "brush": {"off": True}, "dither": 0,
                     "rim": {"light": 0, "dark": 0}, "art_key": PAGE_KEY})
    S.style("skin", {"ramp": "skin", "tone": 4.6, "light": 0.35,
                     "rim": {"light": 1, "dark": 1, "light_shift": 1.0, "dark_shift": -1.0},
                     "layers": [{"id": "mottle", "op": "noise", "scale": 0.6, "amount": 0.8},
                                {"id": "veins", "op": "cracks", "scale": 1.2, "width": 0.03, "shift": -0.9},
                                {"id": "ink_tips", "op": "band", "axis": "path", "from": 0.6, "to": 1.0, "ramp": "ink", "tone": 1.6}]})
    S.style("hand", {"ramp": "skin", "tone": 4.4, "light": 0.35,
                     "layers": [{"id": "mottle", "op": "noise", "scale": 0.6, "amount": 0.8},
                                {"id": "tendons", "op": "stripes", "axis": "x", "period": 1.6, "width": 0.25, "shift": -0.7},
                                {"id": "ink", "op": "patches", "scale": 1.2, "threshold": 0.62, "ramp": "ink", "tone": 1.8}]})
    S.style("void", {"ramp": "void", "tone": 0.6, "light": 0.0, "brush": {"off": True}, "rim": {"light": 0, "dark": 0}})
    S.style("eye", {"ramp": "eye", "tone": 4, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                    "art_key": chars_key("ABCDEF", "eye", 0, 5)})
    S.style("gold", {"ramp": "gold", "tone": 4.2, "light": 0.4,
                     "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -1.0},
                     "layers": [{"id": "photo", "op": "photo", "src": "polyhaven:metal_plate", "scale": 4, "amount": 0.9},
                                {"id": "tarnish", "op": "patches", "scale": 0.9, "threshold": 0.55, "shift": -1.3},
                                {"id": "wear", "op": "wear", "width": 1, "density": 0.4, "shift": 1.6}]})
    S.style("leather", {"ramp": "leather", "tone": 3.6, "light": 0.35,
                        "layers": [{"id": "photo", "op": "photo", "src": "polyhaven:brown_leather", "scale": 5, "amount": 1.2},
                                   {"id": "scuff", "op": "wear", "width": 1, "density": 0.5, "shift": 1.4},
                                   {"id": "panel", "op": "panel", "inset": 4, "shift": -0.8, "highlight": 1, "shadow": 1}]})
    S.style("pageblock", {"ramp": "paper", "tone": 5.4, "light": 0.25,
                          "layers": [{"id": "leaves", "op": "stripes", "axis": "y", "period": 0.3, "width": 0.4, "shift": -0.9,
                                      "faces": ["sides", "front", "back"]},
                                     {"id": "grime", "op": "noise", "scale": 2.0, "amount": 0.8}]})
    S.style("iron", {"ramp": "iron", "tone": 3.6, "light": 0.4, "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -1.0},
                     "layers": [{"id": "photo", "op": "photo", "src": "polyhaven:rusty_metal", "scale": 3, "amount": 1.0},
                                {"id": "rust", "op": "patches", "scale": 0.5, "threshold": 0.62, "ramp": "leather", "tone": 3.0}]})
    S.style("quillshaft", {"ramp": "quill", "tone": 6.6, "light": 0.35,
                           "layers": [{"id": "grain", "op": "stripes", "axis": "path", "period": 1.2, "width": 0.2, "shift": -0.6},
                                      {"id": "ink", "op": "band", "axis": "path", "from": 0.0, "to": 0.16, "ramp": "ink", "tone": 1.4}]})
    fk = {"s": "quill:7", "C": "quill:5", "b": "quill:3", "a": "quill:2", "k": "quill:0", "w": "quill:8", "d": "quill:6"}
    pk = {"s": "plume:7", "C": "plume:5", "b": "plume:3", "a": "plume:2", "k": "plume:0", "w": "plume:7", "d": "plume:6"}
    S.style("plume", {"ramp": "plume", "tone": 4, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                      "art_key": pk})
    S.style("feather", {"ramp": "quill", "tone": 4, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                        "art_key": fk})
    S.mats.update({
        "robe": {"rough": 0.92, "relief": 1.1, "rough_var": 0.08},
        "paper": {"rough": 0.86, "relief": 0.7},
        "ink": {"rough": 0.35, "relief": 0.3},
        "rule": {"rough": 0.85, "relief": 0.2},
        "gold": {"metal": 0.85, "rough": 0.42, "relief": 1.4, "rough_var": 0.3},
        "skin": {"rough": 0.6, "relief": 1.0},
        "void": {"rough": 1.0, "relief": 0.0},
        "eye": {"rough": 1.0, "relief": 0.0, "emit": 6.0},
        "leather": {"rough": 0.68, "relief": 1.2},
        "iron": {"metal": 0.8, "rough": 0.55, "relief": 1.3},
        "quill": {"rough": 0.5, "relief": 0.8},
        "plume": {"rough": 0.62, "relief": 0.8},
    })


# ------------------------------------------------------------------------------------------------ helpers
def finger(S, name, parent, base, dirs, lens, w0, style="skin", sides=6):
    """A jointed finger as one bent loft from a base point along segment directions / lengths."""
    pts = [list(base)]
    for d, L in zip(dirs, lens):
        m = math.sqrt(sum(c * c for c in d)) or 1
        pts.append([pts[-1][k] + d[k] / m * L for k in range(3)])
    rings = []
    for i, p in enumerate(pts):
        t = i / (len(pts) - 1)
        w = w0 * (1 - 0.4 * t) * (1.08 if 0 < i < len(pts) - 1 else 1.0)  # knuckles
        rings.append((p, [w, w * 0.88]))
    S.loft(name, parent, rings, style, sides=sides, rnd=2.1, subdiv=1, caps=(True, True))


def ring_loft(S, name, parent, pivot, rx, ry, w, h, style, rot=None, n=8, sides=5):
    """A closed oval ring (chain link, band) in the part's xy plane."""
    pts = [([rx * math.sin(2 * math.pi * i / n), ry * math.cos(2 * math.pi * i / n), 0], [w, h]) for i in range(n + 1)]
    S.loft(name, parent, pts, style, sides=sides, rnd=2.0, subdiv=1, caps=(False, False), pivot=pivot, rot=rot)


# ------------------------------------------------------------------------------------------------ the king
def build():
    S = Spec("ledger_king", "The Ledger King",
             "An 8 m god-ruler enthroned: gaunt, in an ink-black hooded robe hung with layers of ledger-page strips, "
             "the face lost in the hood but for two pale candle-flame eyes, a crown ring of upright quills and page "
             "corners on a dull-gold band, long ink-stained hands, a huge quill in the right and the left on a giant "
             "open ledger chained to his wrist.", D, 10000, colors=128, bases=["withered_commander", "monolith"])
    S.light = {"dir": [-0.45, 1.0, 0.65], "strength": 0.9, "gradient": 0.3, "ao": 0.8, "ao_height": 30.0}
    S.normal_strength = 2.0
    S.finish = "smooth"
    S.render = {"background": "#1c2224", "hero": [30, 16], "shadow": 0.4}
    palette(S)
    rng = random.Random(8)
    pages = []

    def page(name, parent, plane, w_u, h_u, pivot, rot, seed, burnt=0.35, cols=True):
        art = page_art(max(6, int(w_u * D)), max(8, int(h_u * D)), seed, burnt=burnt, cols=cols)
        S.card(name, parent, plane, art, pivot=pivot, style="page", offset=[0, -h_u / 2, 0], rot=rot)
        pages.append(name)
        return name

    # ---- hips; the robe over the lap, falling from the knees to the dais (origin -32 = hips -37)
    S.bone("hips", None, [0, 5, 0])
    S.loft("robe_lap", "hips", [([0, 1, -9], [32, 14]), ([0, 1.5, 4], [34, 13]), ([0, 2, 17], [35, 12]),
                                ([0, 1.5, 27], [36, 11.5]), ([0, -2, 32.5], [37, 12]), ([0, -11, 34.5], [38, 12]),
                                ([0, -21, 35], [40, 13]), ([0, -30, 35.5], [45, 14.5]), ([0, -36.6, 36], [53, 16])],
           "robe", sides=14, rnd=2.4, subdiv=2, caps=(True, True))
    # the ledger's long tally-scroll: spills off the right-hand page over his knees, down the robe and curls out on
    # the dais (one continuous strip of entries, cut into cards along a path; faces outward all the way)
    path = [(-5.0, 12.1, 29.5), (-5.0, 11.8, 34.2), (-5.1, 9.2, 38.2), (-5.2, 3.2, 41.3), (-5.4, -4.8, 42.8),
            (-5.6, -13.6, 43.7), (-5.8, -22.4, 44.5), (-6.0, -30.4, 45.6), (-6.2, -35.4, 47.0), (-6.4, -36.8, 49.6)]
    lens = [math.dist(path[i], path[i + 1]) for i in range(len(path) - 1)]
    sw = 10.5
    strip = page_art(int(sw * D), int((sum(lens) + 1.0) * D), 130, torn=True, burnt=0.3)
    scroll, row = [], 0
    for i, L in enumerate(lens):
        (x0, y0, z0), (x1, y1, z1) = path[i], path[i + 1]
        dy, dz = (y1 - y0) / L, (z1 - z0) / L
        th = math.degrees(math.atan2(-dz, -dy))
        n = int(round((L + 0.45) * D))
        seg = strip[row:row + n]
        row += int(round(L * D))
        nm = f"scroll_{i}"
        S.card(nm, "hips", "xy", seg, pivot=[x0, y0, z0], style="page", offset=[0, -len(seg) / (2 * D), 0], rot=[th, 0, 0])
        scroll.append(nm)
    # ---- spine / torso (gaunt, tall, a little hunched over the ledger)
    S.bone("spine", "hips", [0, 3, -4])
    S.loft("torso", "spine", [([0, 0, 0], [28, 16]), ([0, 9, 0.5], [21, 12]), ([0, 19, 1.4], [25, 13]),
                              ([0, 28, 1.2], [31, 14.5]), ([0, 34, 0.5], [31, 13]), ([0, 38.5, 0.5], [16, 10])],
           "robe", sides=14, rnd=2.4, subdiv=2, caps=(True, True))
    # a gold chain clasp across the chest with a ledger seal
    S.loft("clasp", "spine", [([-10, 32, 7.0], [1.5, 1.5]), ([-5, 29.5, 8.6], [1.6, 1.6]), ([0, 28.8, 9.0], [1.7, 1.7]),
                              ([5, 29.5, 8.6], [1.6, 1.6]), ([10, 32, 7.0], [1.5, 1.5])], "gold", sides=6, rnd=2.0, subdiv=1)
    S.prism("clasp_seal", "spine", 10, [5.2, 5.2, 1.4], [0, 28.6, 9.4], "gold")
    for i, (x, L) in enumerate(((-2.6, 15), (0.4, 18), (3.2, 13))):
        page(f"stole_{i}", "spine", "xy", 3.0, L, [x, 27.6, 9.2 - abs(x) * 0.1], [-4, x * 3, x * 1.5], 150 + i, burnt=0.45)
    # the mantle: two rows of page strips round the shoulders and back, open at the chest
    mantle = []
    for row, (y, rx, rz, n, L0) in enumerate([(39.0, 17.5, 10.0, 13, 16), (34.5, 19.5, 11.5, 15, 14)]):
        for k in range(n):
            a = math.radians(38 + (322 - 38) * k / (n - 1))
            x, z = rx * math.sin(a), -0.5 + rz * math.cos(a)
            nm = page(f"mantle_{row}_{k}", "spine", "xy", rng.uniform(4.2, 5.4), L0 + rng.uniform(-3, 6), [x, y, z],
                      [-(9 + row * 5) + rng.uniform(-3, 3), math.degrees(a) + rng.uniform(-6, 6), rng.uniform(-4, 4)],
                      200 + row * 30 + k)
            mantle.append(nm)
    # ---- neck + head: hood, the void, two flame eyes, the crown
    S.bone("neck", "spine", [0, 38.5, 0.8], rot=[8, 0, 0])
    S.loft("neck_l", "neck", [([0, -2, 0], [8.5, 8.5]), ([0, 5, 1], [7.5, 7.5])], "skin", sides=8, rnd=2.2, subdiv=0)
    # the cowl: the hood's drape spreading over the shoulders (rides the neck, open both ends)
    S.loft("cowl", "neck", [([0, 6.5, 0.6], [17, 18]), ([0, 2.5, 0.0], [24, 21]), ([0, -2.5, -1.2], [32, 22]),
                            ([0, -6.5, -2.2], [37, 22])], "sleeve", sides=14, rnd=2.3, subdiv=1, caps=(False, False),
           double_sided=True)
    S.bone("head", "neck", [0, 6, 1.5])
    S.loft("hood", "head", [([0, 3, -10.5], [5, 6]), ([0, 3.5, -7.5], [16, 19]), ([0, 4, -2], [20, 24]),
                            ([0, 3.8, 3], [20, 23]), ([0, 3.4, 7.2], [18.5, 22], {"shift": [0, 0.8]}),
                            ([0, 3.2, 8.6], [17.5, 21.5], {"shift": [0, 1.2]})],
           "robe", sides=14, rnd=2.3, subdiv=2, caps=(True, False), double_sided=True)
    S.loft("hood_peak", "head", [([0, 13.0, -2], [10, 3.5]), ([0, 16.5, -6.5], [5.5, 2.4]), ([0, 19.5, -10], [2.2, 1.4]),
                                 ([0, 20.5, -12.5], [0.6, 0.6])], "robe", sides=6, rnd=2.2, subdiv=1)
    S.loft("void", "head", [([0, 2.5, -5], [15, 17]), ([0, 2.5, 3.8], [16.5, 18.5])], "void", sides=10, rnd=2.3, subdiv=0)
    for sx, nm in ((1, "eye_L"), (-1, "eye_R")):
        eye = flame_art(14, 34, 3 if sx > 0 else 5)
        S.card(nm, "head", "xy", eye, pivot=[sx * 3.2, 1.0, 4.6], style="eye", offset=[0, 34 / (2 * D) - 0.5, 0],
               rot=[0, 0, -sx * 6])
    # crown: a dull-gold band worn tipped back on the hood, quills and page corners standing in it
    CR = (0.0, 9.6, -1.6, 10.6, 8.8)  # centre x, y, z, rx, rz

    def crown_pt(adeg, lift=0.0):
        a = math.radians(adeg)
        return [CR[0] + CR[3] * math.sin(a), CR[1] - 1.1 * math.cos(a) + lift, CR[2] + CR[4] * math.cos(a)]
    S.loft("crown_band", "head", [(crown_pt(a), [1.5, 2.4]) for a in range(0, 361, 20)], "gold", sides=6, rnd=2.2,
           subdiv=1, caps=(False, False))
    for k, a in enumerate(range(0, 360, 30)):
        hq = 10.5 + 3.5 * (0.5 + 0.5 * math.cos(math.radians(a))) + rng.uniform(-1.0, 1.5)
        art = feather(int(2.8 * D), int(hq * D), lean=rng.uniform(-0.4, 0.4), tip="round", lead=0.38, notches=2, seed=60 + k)
        S.card(f"crown_quill_{k}", "head", "xy", art, pivot=crown_pt(a, 0.8), style="plume", offset=[0, hq / 2, 0],
               rot=[11, a, rng.uniform(-6, 6)])
        if k % 2 == 0:
            S.card(f"crown_page_{k}", "head", "xy", corner_art(int(4.2 * D), int(6.0 * D), 80 + k),
                   pivot=crown_pt(a + 15, 0.9), style="page", offset=[0, 3.0, 0], rot=[6, a + 15, 0])
    # ---- arms: long bell sleeves, gaunt ink-stained hands
    # left: the forearm forward onto the open ledger, the hand flat on the page
    S.bone("uarm_L", "spine", [16, 35, -1])
    S.loft("sleeve_uL", "uarm_L", [([0, 1, 0], [12.5, 12.5]), ([1.2, -11, 2.0], [10.5, 10.5]), ([2.5, -21, 4.0], [11, 11])],
           "sleeve", sides=12, rnd=2.3, subdiv=1)
    S.bone("farm_L", "uarm_L", [2.5, -21, 4])
    S.loft("sleeve_fL", "farm_L", [([0, 0, -1], [11, 11]), ([-1.5, -2.0, 8], [12, 11.5]), ([-3.5, -3.5, 15.5], [15.5, 13.5])],
           "sleeve", sides=12, rnd=2.3, subdiv=1, caps=(True, False), double_sided=True)
    page("sleeve_page_L0", "farm_L", "yz", 4.5, 14, [7.0, -2.5, 11], [4, 0, 6], 300)
    page("sleeve_page_L1", "farm_L", "yz", 4.2, 11, [-6.5, -2.5, 12.5], [4, 0, -6], 301)
    S.bone("hand_L", "farm_L", [-4.5, -4.0, 14.5])
    S.loft("wrist_L", "hand_L", [([0, 0.5, -3], [4.2, 3.6]), ([0, 0, 2], [4.6, 3.0])], "skin", sides=7, rnd=2.2, subdiv=0)
    S.loft("palm_L", "hand_L", [([0, 0, 1.5], [5.8, 2.6]), ([0, -0.6, 6.5], [6.8, 2.2])], "hand", sides=8, rnd=2.4, subdiv=0)
    for k, x in enumerate((-2.4, -0.8, 0.8, 2.4)):
        L = (3.6, 3.0, 2.4) if k in (1, 2) else (3.1, 2.6, 2.1)
        finger(S, f"finger_L{k}", "hand_L", [x, -0.8, 6.8], [(x * 0.07, -0.12, 1), (x * 0.07, -0.3, 1), (x * 0.05, -0.55, 1)], L, 1.25)
    finger(S, "thumb_L", "hand_L", [-3.2, -0.6, 3.2], [(-1, -0.3, 0.8), (-0.5, -0.4, 1)], (2.6, 2.2), 1.4)
    S.prism("cuff_L", "hand_L", 10, [6.0, 5.4, 2.4], [0, 0.4, -2.2], "iron")
    # right: elbow out, the huge quill held upright over the right-hand page
    S.bone("uarm_R", "spine", [-16, 35, -1])
    S.loft("sleeve_uR", "uarm_R", [([0, 1, 0], [12.5, 12.5]), ([-2.5, -10, 2.5], [10.5, 10.5]), ([-4, -19, 5], [11, 11])],
           "sleeve", sides=12, rnd=2.3, subdiv=1)
    S.bone("farm_R", "uarm_R", [-4, -19, 5])
    S.loft("sleeve_fR", "farm_R", [([0, 0, -1], [11, 11]), ([2.5, 0.5, 7], [12, 11.5]), ([5, 1, 13.5], [15, 13])],
           "sleeve", sides=12, rnd=2.3, subdiv=1, caps=(True, False), double_sided=True)
    page("sleeve_page_R0", "farm_R", "yz", 4.5, 13, [-6.0, 0.5, 10], [4, 0, -6], 302)
    page("sleeve_page_R1", "farm_R", "yz", 4.2, 10, [8.0, 0.5, 11], [4, 0, 6], 303)
    S.bone("hand_R", "farm_R", [6.0, 0.5, 12.5])
    S.loft("wrist_R", "hand_R", [([0, 0, -3], [4.2, 3.6]), ([0, 0.3, 2], [4.6, 3.0])], "skin", sides=7, rnd=2.2, subdiv=0)
    S.loft("palm_R", "hand_R", [([0, 0.4, 1.5], [5.6, 2.8]), ([0, 0.8, 6.0], [6.4, 2.6])], "hand", sides=8, rnd=2.4, subdiv=0)
    for k, x in enumerate((-2.3, -0.8, 0.7, 2.2)):
        finger(S, f"finger_R{k}", "hand_R", [x, 0.6, 6.4], [(0, -0.6, 1), (0, -1.0, -0.2), (0, -0.2, -1)], (2.6, 2.2, 1.8), 1.25)
    finger(S, "thumb_R", "hand_R", [3.2, 1.2, 3.0], [(0.6, 0.6, 1), (-0.1, 0.4, 1)], (2.4, 2.0), 1.4)
    S.prism("cuff_R", "hand_R", 10, [5.6, 5.0, 1.6], [0, 0.4, -2.0], "gold")
    # the quill: shaft through the fist, a long dark vane above, a gold nib below
    S.bone("quill", "hand_R", [0, 1.0, 7.0], rot=[-18, 0, 8])
    S.loft("quill_shaft", "quill", [([0, -7.5, 0], [0.45, 0.45]), ([0, -5, 0], [0.95, 0.95]), ([0, 6, 0], [1.05, 1.05]),
                                    ([0, 25, 0], [0.45, 0.45])], "quillshaft", sides=6, rnd=2.0, subdiv=1)
    S.taper("quill_nib", "quill", [1.3, 0.6, 3.4], [0, -7.5, 0], "gold", fs=(0.15, 0.5), offset=[0, 0, 1.7], rot=[90, 0, 0])
    S.card("quill_vane", "quill", "xy", feather(int(4.2 * D), int(21 * D), lean=0.3, tip="round", lead=0.36, notches=3, seed=91),
           pivot=[0, 4.0, 0], style="feather", offset=[0.6, 10.5, 0], rot=[0, 90, 0])
    # ---- the ledger: open on the lap, chained to the left wrist
    S.bone("book", "hips", [0, 9.5, 21])
    for sx, nm in ((1, "L"), (-1, "R")):
        S.box(f"cover_{nm}", "book", [17, 1.2, 25], [0, 0, 0], "leather", offset=[sx * 8.6, 0, 0], rot=[0, 0, -sx * 7],
              chamfer=0.4)
        top = page_art(int(15.6 * D), int(23 * D), 400 + (sx > 0), torn=False, burnt=0.25)
        S.box(f"pages_{nm}", "book", [15.6, 2.4, 23], [0, 0.9, 0], "pageblock", offset=[sx * 8.0, 1.0, 0],
              rot=[0, 0, -sx * 7], paint={"stamps": [{"face": "top", "at": [0, 0], "art": top, "key": PAGE_KEY}]})
    S.prism("spine_bead", "book", 8, [2.4, 2.4, 25.4], [0, -0.2, 0], "leather")
    for k, z in enumerate((-10.5, 10.5)):
        for sx in (1, -1):
            S.box(f"corner_{k}{'L' if sx > 0 else 'R'}", "book", [2.6, 1.6, 2.6], [sx * 15.8, -1.9 + 0.2, z], "gold", chamfer=0.4)
    # pages that turn in the rewind: lying on the right-hand block, hinged at the spine
    turn = []
    for k in range(3):
        nm = f"turn_page_{k}"
        S.card(nm, "book", "xz", page_art(int(15.0 * D), int(22 * D), 420 + k, torn=False, burnt=0.2), pivot=[0, 3.2 + k * 0.06, 0],
               style="page", offset=[-7.6, 0, 0], rot=[0, 0, 7])
        turn.append(nm)
    # the page he tears: rides in the right hand, hidden until the tear
    S.card("torn_page", "hand_R", "xy", page_art(int(12 * D), int(17 * D), 440, torn=True, burnt=0.4),
           pivot=[0, -1.0, 8.5], style="page", offset=[0, -8.5, 0], rot=[-20, 35, 0])
    # chain: from the iron cuff down over the lap to a ring on the cover (half rides the wrist, half the book)
    S.bone("chain_root", "hand_L", [0.6, -2.0, -2.2])
    for k in range(5):
        ring_loft(S, f"chain_w{k}", "chain_root", [0.5 * k, -1.0 - 2.4 * k, -0.9 * k], 1.0, 1.6, 0.55, 0.55, "iron",
                  rot=[0, 90 * (k % 2) + 20, 8 * k])
    for k in range(5):
        ring_loft(S, f"chain_b{k}", "book", [17.5 - 0.4 * k, -2.0 - 2.2 * k + 0.28 * k * k, -9.0 + 2.6 * k], 1.0, 1.6, 0.55, 0.55,
                  "iron", rot=[60, 90 * (k % 2), 0])
    # ---- clips
    f0, f1 = [m for m in mantle if m.startswith("mantle_0")], [m for m in mantle if m.startswith("mantle_1")]
    hang = scroll[3:8]
    sleeve = [p for p in pages if p.startswith("sleeve")]
    eyes = ["eye_L", "eye_R"]
    hide_torn = {"part": "torn_page", "channel": "scale", "keys": [[0, HIDE], [1, HIDE]], "ease": "step"}
    S.clip("idle", 6.0, [
        {"part": "spine", "osc": {"axis": "x", "amp": -1.2, "cycles": 1}},
        {"part": "spine", "channel": "scale", "osc": {"amp": [0.012, 0.008, 0.02], "cycles": 1}},
        {"part": "head", "osc": {"axis": "y", "amp": 5, "cycles": 1, "phase": 0.2}},
        {"part": "head", "osc": {"axis": "x", "amp": 2, "cycles": 2, "phase": 0.1}},
        {"parts": f0, "wave": {"axis": "x", "amp": 3.5, "cycles": 2, "lag": 0.07}},
        {"parts": f1, "wave": {"axis": "x", "amp": 4.5, "cycles": 2, "lag": 0.06, "phase": 0.3}},
        {"parts": hang, "wave": {"axis": "x", "amp": 0.8, "cycles": 2, "lag": 0.09}},
        {"parts": sleeve, "wave": {"axis": "z", "amp": 5, "cycles": 2, "lag": 0.2}},
        {"parts": eyes, "channel": "scale", "osc": {"amp": [0.08, 0.16, 0.08], "cycles": 9}},
        {"part": "uarm_R", "osc": {"axis": "x", "amp": 1.5, "cycles": 1, "phase": 0.3}},
        {"part": "quill", "osc": {"axis": "z", "amp": 2.5, "cycles": 1, "phase": 0.4}},
        dict(hide_torn, keys=[[0, HIDE], [6.0, HIDE]]),
    ])
    S.clip("write", 2.4, [
        {"part": "head", "keys": [[0, [14, -8, 0]], [2.4, [14, -8, 0]]]},
        {"part": "spine", "keys": [[0, [6, 0, 0]], [2.4, [6, 0, 0]]]},
        {"part": "hand_R", "channel": "position", "keys": [[0, [0, -2.6, 0.5]], [0.6, [1.6, -2.9, 0]], [1.2, [3.2, -2.6, 0.6]],
                                                          [1.8, [1.4, -2.9, 1.0]], [2.4, [0, -2.6, 0.5]]], "ease": "smooth"},
        {"part": "hand_R", "osc": {"axis": "z", "amp": 5, "cycles": 8}},
        {"part": "hand_R", "osc": {"axis": "x", "amp": 3, "cycles": 4, "phase": 0.25}},
        {"part": "quill", "keys": [[0, [8, 0, -4]], [2.4, [8, 0, -4]]]},
        {"parts": f0, "wave": {"axis": "x", "amp": 2.5, "cycles": 1, "lag": 0.07}},
        {"parts": eyes, "channel": "scale", "osc": {"amp": [0.06, 0.12, 0.06], "cycles": 7}},
        dict(hide_torn, keys=[[0, HIDE], [2.4, HIDE]]),
    ])
    S.clip("gaze_down", 2.0, [
        {"part": "spine", "keys": [[0, [0, 0, 0]], [1.4, [13, 0, 0], "inout_back"], [2.0, [12, 0, 0]]]},
        {"part": "neck", "keys": [[0, [0, 0, 0]], [1.4, [10, 0, 0]], [2.0, [10, 0, 0]]]},
        {"part": "head", "keys": [[0, [0, 0, 0]], [1.6, [20, 0, 0], "inout_back"], [2.0, [19, 0, 0]]]},
        {"parts": eyes, "channel": "scale", "keys": [[0, [0, 0, 0]], [1.4, [0, 0, 0]], [1.7, [0.5, 0.9, 0.5], "out_back"],
                                                     [2.0, [0.4, 0.7, 0.4]]]},
        {"parts": f1, "wave": {"axis": "x", "amp": 6, "cycles": 1, "lag": 0.05}},
        dict(hide_torn, keys=[[0, HIDE], [2.0, HIDE]]),
    ], loop=False)
    lift = [{"part": p, "keys": [[0, [0, 0, 0]], [0.9 + 0.02 * (i % 7), [-38 - (i % 5) * 7, 0, 0], "out_back"],
                                 [2.4, [-44 - (i % 5) * 7, 0, 0]], [3.4, [0, 0, 0]]]}
            for i, p in enumerate(mantle + sleeve)]
    S.clip("rewind", 3.6, [
        # arms spread up and out, palms to the sky
        {"part": "uarm_L", "keys": [[0, [0, 0, 0]], [0.9, [-22, 0, 88], "out_back"], [2.5, [-26, 0, 94]], [3.5, [0, 0, 0]]]},
        {"part": "uarm_R", "keys": [[0, [0, 0, 0]], [0.9, [-22, 0, -88], "out_back"], [2.5, [-26, 0, -94]], [3.5, [0, 0, 0]]]},
        {"part": "farm_L", "keys": [[0, [0, 0, 0]], [0.9, [-10, 0, 30]], [2.5, [-12, 0, 36]], [3.5, [0, 0, 0]]]},
        {"part": "farm_R", "keys": [[0, [0, 0, 0]], [0.9, [-10, 0, -30]], [2.5, [-12, 0, -36]], [3.5, [0, 0, 0]]]},
        {"part": "hand_L", "keys": [[0, [0, 0, 0]], [0.9, [0, 0, -40]], [2.5, [0, 0, -44]], [3.5, [0, 0, 0]]]},
        {"part": "hand_R", "keys": [[0, [0, 0, 0]], [0.9, [0, 0, 40]], [2.5, [0, 0, 44]], [3.5, [0, 0, 0]]]},
        {"part": "chain_root", "keys": [[0, [0, 0, 0]], [0.9, [36, 0, -76]], [2.5, [40, 0, -84]], [3.5, [0, 0, 0]]]},
        {"part": "head", "keys": [[0, [0, 0, 0]], [1.0, [-20, 0, 0]], [2.5, [-22, 0, 0]], [3.5, [0, 0, 0]]]},
        {"part": "neck", "keys": [[0, [0, 0, 0]], [1.0, [-8, 0, 0]], [2.5, [-8, 0, 0]], [3.5, [0, 0, 0]]]},
        {"part": "spine", "keys": [[0, [0, 0, 0]], [1.0, [-6, 0, 0]], [2.5, [-7, 0, 0]], [3.5, [0, 0, 0]]]},
        {"part": turn[0], "keys": [[0, [0, 0, 0]], [1.0, [0, 0, 0]], [1.5, [0, 0, -194]], [3.6, [0, 0, -194]]], "ease": "inout_back"},
        {"part": turn[1], "keys": [[0, [0, 0, 0]], [1.3, [0, 0, 0]], [1.8, [0, 0, -194]], [3.6, [0, 0, -194]]], "ease": "inout_back"},
        {"part": turn[2], "keys": [[0, [0, 0, 0]], [1.6, [0, 0, 0]], [2.1, [0, 0, -194]], [3.6, [0, 0, -194]]], "ease": "inout_back"},
        {"parts": eyes, "channel": "scale", "keys": [[0, [0, 0, 0]], [1.0, [0.8, 1.4, 0.8], "out_back"], [2.6, [0.7, 1.2, 0.7]],
                                                     [3.5, [0, 0, 0]]]},
        dict(hide_torn, keys=[[0, HIDE], [3.6, HIDE]]),
    ] + lift, loop=False)
    S.clip("tear_page", 3.0, [
        # reach to the outer corner of the right-hand page, pinch, rip it up and away, let it go
        {"part": "hand_R", "channel": "position", "keys": [[0, [0, 0, 0]], [0.55, [-1, -6.5, 9], "inout_back"], [0.85, [-1, -7.0, 9.5]],
                                                          [1.1, [-6, 6, 2], "out_back"], [2.2, [-5, 7, 1]], [3.0, [0, 0, 0]]]},
        {"part": "hand_R", "keys": [[0, [0, 0, 0]], [0.55, [30, 0, 0]], [0.85, [34, 0, 0]], [1.1, [-25, 0, -30], "out_back"],
                                    [2.2, [-20, 0, -26]], [3.0, [0, 0, 0]]]},
        {"part": "farm_R", "keys": [[0, [0, 0, 0]], [0.85, [6, 0, 0]], [1.1, [-24, -10, 0], "out_back"], [2.2, [-20, -8, 0]], [3.0, [0, 0, 0]]]},
        {"part": "quill", "keys": [[0, [0, 0, 0]], [0.4, [-50, 0, 40]], [2.5, [-50, 0, 40]], [3.0, [0, 0, 0]]]},
        {"part": "head", "keys": [[0, [0, 0, 0]], [0.6, [16, -6, 0]], [1.2, [6, -16, 4]], [2.3, [2, -22, 6]], [3.0, [0, 0, 0]]]},
        {"part": "torn_page", "channel": "scale", "keys": [[0, HIDE], [0.85, HIDE], [0.86, [0, 0, 0]], [2.0, [0, 0, 0]],
                                                           [2.6, HIDE], [3.0, HIDE]], "ease": "linear"},
        {"part": "torn_page", "keys": [[0.85, [0, 0, 0]], [1.3, [25, 15, -10], "out_back"], [1.9, [10, 40, -25]], [2.6, [70, 120, -60]]]},
        {"part": "torn_page", "channel": "position", "keys": [[0.85, [0, 0, 0]], [1.9, [0, 1, 0]], [2.6, [-6, 10, -4]]]},
        {"part": turn[0], "channel": "scale", "keys": [[0, [0, 0, 0]], [0.85, [0, 0, 0]], [0.86, HIDE], [2.9, HIDE], [3.0, [0, 0, 0]]],
         "ease": "linear"},
        {"parts": eyes, "channel": "scale", "keys": [[0, [0, 0, 0]], [1.0, [0, 0, 0]], [1.2, [0.6, 1.0, 0.6], "out_back"],
                                                     [2.4, [0.3, 0.5, 0.3]], [3.0, [0, 0, 0]]]},
        {"parts": f0 + f1, "wave": {"axis": "x", "amp": 7, "cycles": 1, "lag": 0.03}},
    ], loop=False)
    return S.save()


if __name__ == "__main__":
    print(build())
