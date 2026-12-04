"""The Ledgerstone: the Ledger King's seat, a giant cubic basalt block (~18 m) in a misty forest.

Kitbashed from the owner's `monolith` example (stacked plinth courses, the faceted-stone style: fBm facets + bevelled
fractures + edge wear, carved glyph stamps, a seat niche) re-ramped to wet blue-grey basalt and carved all over with
ledger columns: ruled columns, tally marks in fives and chiselled numerals (stamps painted here texel by texel, lit
from above: dark upper inner wall, pale lower wall). Moss drips from every top edge (the icebreaker's `drip`), a
stair is cut up the east face to the throne on top. Roots and vines are separate GLBs (ledgerstone_roots,
ledgerstone_vines) at their own texel density.

    python art/lowpix/herokit/src/ledgerstone.py      ->  art/lowpix/herokit/ledgerstone*.json
"""
import math
import random

import numpy as np

from hk import Spec, _vnoise, quantise, CHARS, chars_key, fin_card

D = 2.0  # 32 texels / m on an 18 m stone (+ triplanar rock_face photo detail at runtime)
U = 16.0

# courses: (y0, height, half-width, yaw deg, shift x, shift z): a half-buried plinth and one great cube on it
COURSES = [(0, 24, 152, 0.0, 0, 0), (24, 252, 138, 0.8, 1, -1)]
TOP = 276
CH = 7  # chamfer (worn edges)

# 3x5 chiselled digits
FONT = {
    "0": ["###", "#.#", "#.#", "#.#", "###"], "1": [".#.", "##.", ".#.", ".#.", "###"], "2": ["###", "..#", "###", "#..", "###"],
    "3": ["###", "..#", ".##", "..#", "###"], "4": ["#.#", "#.#", "###", "..#", "..#"], "5": ["###", "#..", "###", "..#", "###"],
    "6": ["###", "#..", "###", "#.#", "###"], "7": ["###", "..#", ".#.", ".#.", ".#."], "8": ["###", "#.#", "###", "#.#", "###"],
    "9": ["###", "#.#", "###", "..#", "###"], "-": ["...", "...", "###", "...", "..."], ".": ["...", "...", "...", "...", ".#."],
}


def carve_face(w, h, seed, header=True, erosion=0.35, ground_fade=True):
    """Ledger-page carving for a w x h px face: border, ruled columns, numbered rows, tallies in fives, amounts.
    Returns stamp art rows: k (shadowed upper wall), d (groove floor), h (lit lower wall), '.' untouched stone."""
    rng = random.Random(seed)
    g = np.zeros((h, w), bool)

    def rect(x0, y0, x1, y1):
        x0, y0, x1, y1 = int(max(0, x0)), int(max(0, y0)), int(min(w, x1)), int(min(h, y1))
        if x1 > x0 and y1 > y0:
            g[y0:y1, x0:x1] = True

    def text(s, x, y, px=3):
        for ch in s:
            f = FONT.get(ch)
            if f:
                for r, row in enumerate(f):
                    for c, v in enumerate(row):
                        if v == "#":
                            rect(x + c * px, y + r * px, x + (c + 1) * px, y + (r + 1) * px)
            x += 4 * px
        return x

    m = 7
    # border frame (double rule)
    rect(m, m, w - m, m + 3); rect(m, h - m - 3, w - m, h - m); rect(m, m, m + 3, h - m); rect(w - m - 3, m, w - m, h - m)
    rect(m + 6, m + 6, w - m - 6, m + 8); rect(m + 6, h - m - 8, w - m - 6, h - m - 6)
    rect(m + 6, m + 6, m + 8, h - m - 6); rect(w - m - 8, m + 6, w - m - 6, h - m - 6)
    top = m + 12
    if header and h > 90:
        # folio header: big numerals and a heavy rule
        x = m + 18
        while x < w - 90:
            num = str(rng.randint(10, 999))
            x = text(num, x, top + 2, 4) + rng.randint(30, 80)
        top += 30
        rect(m + 8, top, w - m - 8, top + 3)
        top += 8
    # columns
    xs = [m + 8]
    while xs[-1] < w - m - 60:
        xs.append(xs[-1] + rng.randint(54, 96))
    xs[-1] = w - m - 8
    for x in xs[1:-1]:
        rect(x, top, x + 2, h - m - 8)
    row_h = 20
    rows = list(range(top + 5, h - m - 22, row_h))
    for ri, y in enumerate(rows):
        # row rule (thin, broken)
        if ri % 2 == 0:
            for xx in range(xs[0] + 2, xs[-1] - 2, 9):
                rect(xx, y + 16, xx + 6, y + 17)
        # first column: row number
        text(str(ri + 1 + seed % 40), xs[0] + 6, y + 2, 2)
        for ci in range(1, len(xs) - 1):
            x0, x1 = xs[ci] + 6, xs[ci + 1] - 4
            kind = rng.random()
            if kind < 0.55:  # tallies in fives
                n = rng.randint(1, max(1, (x1 - x0) // 16))
                x = x0
                for gi in range(n):
                    full = 5 if gi < n - 1 or rng.random() < 0.6 else rng.randint(1, 4)
                    for k in range(min(4, full)):
                        rect(x + k * 4, y + 2, x + k * 4 + 2, y + 14)
                    if full == 5:  # the slash through four
                        for t in range(14):
                            xx = x - 2 + int(t * 18 / 14)
                            rect(xx, y + 14 - t, xx + 2, y + 15 - t)
                    x += 22
                    if x > x1 - 16:
                        break
            elif kind < 0.85:  # an amount
                num = str(rng.randint(1, 9999))
                if rng.random() < 0.3:
                    num = "-" + num
                if x0 + len(num) * 8 < x1:
                    text(num, x1 - len(num) * 8 - 2, y + 2, 2)
            # else: an empty cell (paid)
    # erosion: whole patches of the carving worn away, more near the ground
    if erosion > 0:
        n = _vnoise(w, h, 22, seed + 9, 3)
        n2 = _vnoise(w, h, 5, seed + 3, 2)
        ys = np.linspace(0, 1, h)[:, None]
        worn = n + 0.25 * (n2 - 0.5) + (ys * 0.25 if ground_fade else 0) > 1.0 - erosion
        g &= ~worn
    # shade the grooves: upper inner wall in shadow, lower wall lit, floor mid
    up = np.zeros_like(g); up[1:] = g[:-1]
    dn = np.zeros_like(g); dn[:-1] = g[1:]
    out = []
    for y in range(h):
        row = []
        for x in range(w):
            if not g[y, x]:
                row.append(".")
            elif not up[y, x]:
                row.append("k")
            elif not dn[y, x]:
                row.append("h")
            else:
                row.append("d")
        out.append("".join(row))
    return out


def palette(S):
    S.ramp("basalt", ["#0b0e12", "#12171c", "#191f25", "#20272d", "#283036", "#313a40", "#3b454a", "#475155", "#555f61",
                      "#666f6e", "#7b837f", "#959b94"])
    S.ramp("moss", ["#0e130b", "#151d0f", "#1c2713", "#243118", "#2d3c1d", "#374822", "#425429", "#4f6131", "#5d6e3b"])
    S.ramp("lichen", ["#3a3e37", "#4a4f45", "#5c6255", "#6f7666", "#858b79"])
    S.ramp("stain", ["#0d0b09", "#1b1712", "#2a241c", "#3a3226"])
    photo = {"id": "photo", "op": "photo", "src": "polyhaven:rock_face", "scale": 34, "amount": 1.25}
    base_layers = [
        {"id": "facets", "op": "patches", "scale": 30, "threshold": 0.56, "shift": 0.9,
         "bevel": {"shadow": 1, "highlight": 1, "shadow_shift": -1.2, "highlight_shift": 1.6}},
        {"id": "facets2", "op": "patches", "scale": 13, "threshold": 0.62, "shift": -0.6, "seed": 5,
         "bevel": {"shadow": 0, "highlight": 1, "highlight_shift": 1.2}},
        photo,
        {"id": "fractures", "op": "cracks", "scale": 46, "width": 0.012, "shift": -2.2,
         "bevel": {"shadow": 0, "highlight": 1, "highlight_shift": 1.4}},
        {"id": "seams", "op": "cracks", "scale": 90, "width": 0.008, "threshold": 0.7, "shift": -2.6},
        {"id": "mottle", "op": "noise", "scale": 18, "amount": 0.9},
        {"id": "wear", "op": "wear", "width": 2, "density": 0.35, "shift": 1.8},
        {"id": "streaks", "op": "stripes", "axis": "x", "period": 7, "width": 0.18, "shift": -0.5, "wobble": 2.5,
         "faces": ["sides"]},
        {"id": "lichen", "op": "spots", "count": 18, "radius": [0.8, 2.6], "roughness": 0.8, "ramp": "lichen", "tone": 1.6,
         "faces": ["sides"]},
        {"id": "ground_damp", "op": "gradient", "axis": "y", "amount": 1.0},
    ]
    S.style("basalt", {"ramp": "basalt", "tone": 5.2, "light": 0.3, "dither": 0.0,
                       "rim": {"light": 1, "dark": 1, "light_shift": 1.4, "dark_shift": -0.8},
                       "layers": base_layers,
                       "art_key": {"k": "basalt:0", "d": "basalt:2", "h": "basalt:8"}})
    S.style("mossy", {"layers": [
        {"id": "moss", "op": "drip", "ramp": "moss", "tone": 4.2, "depth": 4, "length": 30, "width": 4, "scale": 22,
         "bevel": {"shadow": 1, "highlight": 1, "shadow_shift": -1.4, "highlight_shift": 0.8, "shadow_ramp": "stain"}},
        {"id": "moss_patch", "op": "patches", "scale": 30, "threshold": 0.5, "ramp": "moss", "tone": 4.0, "faces": ["top"],
         "bevel": {"shadow": 1, "highlight": 1, "shadow_shift": -1.2, "highlight_shift": 0.9}},
        {"id": "moss_patch2", "op": "patches", "scale": 9, "threshold": 0.62, "ramp": "moss", "tone": 3.0, "faces": ["top"], "seed": 4},
        {"id": "moss_tone", "op": "noise", "scale": 7, "amount": 1.2, "faces": ["top"]},
    ]})
    S.style("tread", {"layers": [{"id": "lichen", "off": True}, {"id": "tread_moss", "op": "patches", "scale": 10, "threshold": 0.62, "ramp": "moss",
                                  "tone": 3.6, "faces": ["top"]},
                                 {"id": "worn_mid", "op": "band", "axis": "x", "from": -0.4, "to": 0.4, "shift": 0.8,
                                  "faces": ["top"]}]})
    S.mats.update({
        "basalt": {"rough": 0.78, "relief": 1.0, "rough_var": 0.3},
        "moss": {"rough": 0.95, "relief": 1.6, "rough_var": 0.1},
        "lichen": {"rough": 0.9, "relief": 0.8},
        "stain": {"rough": 0.6, "relief": 0.5},
    })


def flame_art(w, h, seed):
    """A candle flame (teardrop: white-hot core, gold body, a thin orange rim), texel by texel; density D*3 cards."""
    ys, xs = np.mgrid[0:h, 0:w] + 0.5
    cx = w / 2 + 0.6 * np.sin(ys / h * 3.0 + seed)
    v = 1 - ys / h                                   # 0 base .. 1 tip
    half = (w / 2) * np.where(v < 0.32, np.sqrt(np.clip(v / 0.32, 0, 1)) * 0.95, np.clip((1 - v) / 0.68, 0, 1) ** 1.25)
    d = np.abs(xs - cx) / np.maximum(half, 1e-3)
    mask = (d < 1) & (v > 0.02)
    tone = np.clip(1.05 - d * 0.75 - np.abs(v - 0.3) * 0.7, 0, 1)
    return quantise(tone, mask, CHARS[:7], dither=0.3)


def face_px(n):
    return int(round(n * D))


def build():
    S = Spec("ledgerstone", "The Ledgerstone",
             "The Ledger King's seat: a giant cubic basalt block, three settled courses carved all over with ledger "
             "columns (ruled columns, tallies in fives, chiselled numerals), moss dripping from every top edge, lichen "
             "and wet streaks, a stair cut up the east face to a throne on top.",
             D, 6000, colors=72, bases=["monolith", "icebreaker"], grounded=True)
    S.light = {"dir": [-0.5, 1.0, 0.55], "strength": 0.9, "gradient": 0.25, "ao": 0.85, "ao_height": 60.0}
    S.defaults = {"paint": {"light": 0.28, "dither": 0.0, "rim": {"light": 1, "dark": 1, "light_shift": 0.7, "dark_shift": -0.8}}}
    S.normal_strength = 1.6
    S.finish = "smooth"
    palette(S)
    rng = random.Random(4)
    for i, (y0, hh, hw, yaw, sx, sz) in enumerate(COURSES):
        w = hw * 2
        stamps = []
        for fi, face in enumerate(["front", "back", "left", "right"]):
            fw, fh = face_px(w - 2 * CH), face_px(hh)
            art = carve_face(fw, fh, seed=11 + i * 7 + fi, header=True, erosion=0.32)
            stamps.append({"face": face, "at": [0, 0], "art": art, "key": {"k": "basalt:0", "d": "basalt:2", "h": "basalt:8"}})
        if i == 0:
            stamps = []  # the plinth is mostly buried: no carving
        S.box(f"course_{i}", None, [w, hh, w], [sx, y0 - (10 if i == 0 else 0), sz], ["basalt", "mossy"],
              offset=[0, hh / 2, 0], rot=[0, yaw, 0], chamfer=CH, hide=["bottom"], paint={"stamps": stamps})
    # ---- the stair: steps cut up the east (+x) face from the front-ground to the top-back
    n = 20
    z_front, z_back = 122, -112
    rise = TOP / n
    run = (z_front - z_back) / n
    stair = []
    for k in range(n):
        y_top = rise * (k + 1)
        zc = z_front - run * (k + 0.5)
        face_x = next(hw for (y0, hh, hw, *_r) in COURSES if y0 <= y_top - 1 < y0 + hh) if y_top < TOP else COURSES[-1][2]
        depth = 38
        thick = rise * 2.4
        nm = f"step_{k}"
        S.box(nm, None, [depth + 6, thick, run + 3], [face_x - 6, y_top - thick, zc],
              ["basalt", "tread"], offset=[(depth + 6) / 2, thick / 2, 0], chamfer=1.5,
              rot=[0, 0, rng.uniform(-0.6, 0.6)], hide=["left"])
        stair.append(nm)
    # stringer under the steps (a sloped buttress)
    L = math.hypot(TOP, z_front - z_back)
    ang = math.degrees(math.atan2(TOP, z_front - z_back))
    S.box("stringer", None, [30, 26, L], [COURSES[0][2] - 2, 0, z_front + 6], "basalt", offset=[15, -13 - rise * 1.2, -L / 2],
          rot=[ang, 0, 0], chamfer=3, hide=["left", "back"])
    # landing on top + the throne (faces the front, +z)
    seat_z = -38
    S.box("landing", None, [44, 8, 56], [COURSES[-1][2] - 8, TOP, z_back + 6], ["basalt", "tread"], offset=[22, 4, 0], chamfer=2,
          hide=["bottom"])
    S.box("dais", None, [128, 10, 112], [0, TOP, seat_z - 4], ["basalt", "tread"], offset=[0, 5, 0], chamfer=3, hide=["bottom"])
    sy = TOP + 10
    # the throne is cut to the King: seat 2 m high and 2.9 m deep, the back close behind him, armrests at his elbows
    S.box("seat", None, [84, 32, 46], [0, sy, seat_z], ["basalt", "tread"], offset=[0, 16, 0], chamfer=3, hide=["bottom"])
    back_art = carve_face(face_px(80 - 8), face_px(96), seed=99, header=True, erosion=0.12, ground_fade=False)
    S.box("seat_back", None, [80, 96, 16], [0, sy, seat_z - 22], "basalt", offset=[0, 48, 0], chamfer=4, rot=[-2, 0, 0],
          hide=["bottom"], paint={"stamps": [{"face": "front", "at": [0, 0], "art": back_art,
                                               "key": {"k": "basalt:0", "d": "basalt:2", "h": "basalt:8"}}]})
    S.taper("seat_crown", "seat_back", [88, 20, 22], [0, 96, 0], "basalt", fs=(0.86, 0.9), offset=[0, 10, 0], chamfer=3,
            rot=[0, 0, 0])
    for side in (1, -1):
        S.box(f"arm_{'L' if side > 0 else 'R'}", None, [16, 46, 42], [side * 50, sy, seat_z - 1], ["basalt", "tread"],
              offset=[0, 23, 0], chamfer=3, hide=["bottom"])
    # fallen chips and blocks round the foot of the stone, half sunk in the leaf litter
    rr = random.Random(21)
    for k in range(14):
        side = rr.choice(((1, 0), (-1, 0), (0, 1), (0, -1)))
        if side == (1, 0):
            side = (0, 1)  # keep the stair foot clear
        lat = rr.uniform(-150, 150)
        out = 160 + rr.uniform(4, 60)
        x, z = (side[0] * out + side[1] * lat, side[1] * out + side[0] * lat)
        sz3 = [rr.uniform(14, 44), rr.uniform(10, 30), rr.uniform(14, 40)]
        S.taper(f"rubble_{k}", None, sz3, [x, sz3[1] * rr.uniform(0.05, 0.3), z], ["basalt", "mossy"],
                fs=(rr.uniform(0.6, 0.95), rr.uniform(0.6, 0.95)), chamfer=min(sz3) * 0.18,
                rot=[rr.uniform(-14, 14), rr.uniform(0, 360), rr.uniform(-12, 12)], hide=["bottom"])
    # where the King sits: the seat top, a little forward of centre (his origin is the sitting point)
    S.bone("seat_anchor", None, [0, sy + 32, seat_z + 2])
    S.render = {"background": "#26302c", "hero": [34, 18], "shadow": 0.4}
    return S.save()




# ====================================================================================== roots (separate GLB)
DR = 2.0


def face_out(y):
    """distance of the stone's side face from the centre at height y (plinth below 14)"""
    return COURSES[0][2] if y < 14 else COURSES[1][2]


def root_path(rng, side, lat, start, r0, r1, sway):
    """A root from `start` (x, z on the top) over the `side` edge at lateral position `lat`, down the face, out onto
    the ground and under it. side: (sx, sz) unit outward normal. Returns [(point, radius)]."""
    sx, sz = side
    tx, tz = -sz, sx                    # lateral direction along the face

    def P(out, y, l):
        return [sx * out + tx * l, y, sz * out + tz * l]
    pts = []
    x0, z0 = start
    # along the top toward the edge
    e_out = face_out(TOP - 1)
    for k, u in enumerate((0.0, 0.45, 0.8)):
        px, pz = x0 + (sx * e_out + tx * lat - x0) * u, z0 + (sz * e_out + tz * lat - z0) * u
        pts.append(([px, TOP + r0 * (0.2 + 0.3 * u), pz], r0 * (0.55 + 0.45 * u)))
    pts.append((P(e_out + r0 * 0.6, TOP - r0 * 0.4, lat), r0 * 1.05))
    # down the face, swaying sideways, thickening
    ys = [TOP - 40, TOP - 95, TOP - 150, TOP - 200, 50]
    for i, y in enumerate(ys):
        t = (i + 1) / (len(ys) + 1)
        r = r0 + (r1 - r0) * t
        l = lat + sway * math.sin(i * 1.3 + rng.uniform(0, 3)) * (0.4 + t)
        pts.append((P(face_out(y) + r * 0.85, y, l), r))
    # over the plinth lip, then the flare onto the ground and under it
    l = pts[-1][0]
    lat_end = lat + rng.uniform(-30, 30)
    pts.append((P(face_out(5) + r1 * 0.9, 18, lat + (lat_end - lat) * 0.3), r1 * 1.1))
    pts.append((P(face_out(0) + r1 + rng.uniform(18, 36), r1 * 0.45, lat + (lat_end - lat) * 0.7), r1 * 1.0))
    pts.append((P(face_out(0) + r1 + rng.uniform(60, 100), -r1 * 0.5, lat_end), r1 * 0.55))
    return pts


def build_roots():
    S = Spec("ledgerstone_roots", "Ledgerstone Roots",
             "Thick old roots wrapped over the Ledgerstone: they rise from the moss on top, roll over the edges, grip "
             "down the carved faces and plunge into the forest floor; furrowed bark, moss on every upward surface.",
             DR, 14000, colors=48, bases=["monolith", "icebreaker"], grounded=True)
    S.light = {"dir": [-0.5, 1.0, 0.55], "strength": 0.9, "gradient": 0.2, "ao": 0.8, "ao_height": 40.0}
    S.defaults = {"paint": {"light": 0.28, "dither": 0.0, "rim": {"light": 0, "dark": 0}}}
    S.normal_strength = 1.8
    S.finish = "smooth"
    S.ramp("bark", ["#0e0b09", "#17120e", "#211a14", "#2c231b", "#382d22", "#45382b", "#544435", "#655441", "#7a674f"])
    S.ramp("moss", ["#0e130b", "#151d0f", "#1c2713", "#243118", "#2d3c1d", "#374822", "#425429", "#4f6131", "#5d6e3b"])
    S.style("bark", {"ramp": "bark", "tone": 4.6, "light": 0.3,
                     "brush": {"flow": "path", "length": 6, "width": 1.2, "rough": 0.6},
                     "layers": [
                         {"id": "photo", "op": "photo", "src": "polyhaven:bark_brown_01", "scale": 22, "amount": 1.3},
                         {"id": "furrows", "op": "stripes", "axis": "around", "period": 0.09, "width": 0.3, "shift": -1.6,
                          "wobble": 0.4},
                         {"id": "knots", "op": "spots", "count": 6, "radius": [1.5, 3.5], "shift": -1.4, "roughness": 0.5},
                         {"id": "moss", "op": "patches", "scale": 9, "threshold": 0.48, "ramp": "moss", "tone": 4.2,
                          "faces": ["up"], "bevel": {"shadow": 1, "highlight": 1, "shadow_shift": -1.2, "highlight_shift": 0.8}},
                         {"id": "moss_fine", "op": "patches", "scale": 3, "threshold": 0.62, "ramp": "moss", "tone": 3.0,
                          "faces": ["up"], "seed": 7},
                         {"id": "damp", "op": "gradient", "axis": "y", "amount": 0.8}]})
    S.mats.update({"bark": {"rough": 0.86, "relief": 1.5, "rough_var": 0.2}, "moss": {"rough": 0.97, "relief": 1.6}})
    rng = random.Random(31)
    # (side, lateral, start x/z on top, r0, r1, sway); the stair face (+x) gets only one root at its back end
    mains = [((0, 1), -112, (-60, 20), 9, 24, 14), ((0, 1), 104, (40, 30), 8, 21, 12), ((0, 1), -18, (-10, -10), 5, 13, 16),
             ((-1, 0), 70, (-30, -40), 10, 26, 18), ((-1, 0), -60, (-50, 40), 9, 22, 14), ((-1, 0), 8, (-20, 0), 6, 15, 20),
             ((0, -1), 90, (20, -40), 10, 25, 16), ((0, -1), -70, (-30, -60), 8, 20, 12), ((1, 0), -126, (50, -70), 7, 18, 6),
             ((0, -1), 10, (0, -20), 6, 14, 22)]
    paths = []
    for i, (side, lat, st, r0, r1, sw) in enumerate(mains):
        pts = root_path(rng, side, lat, st, r0, r1, sw)
        paths.append((side, pts))
        S.loft(f"root_{i}", None, [(p, [r * 2, r * 1.8]) for p, r in pts], "bark", sides=8, rnd=2.1, subdiv=2,
               caps=(True, True))
    # side roots branching off the mains, gripping across the faces
    for i in range(16):
        side, pts = paths[rng.randrange(len(paths))]
        k = rng.randrange(3, len(pts) - 4)
        (p0, r) = pts[k]
        sx, sz = side
        tx, tz = -sz, sx
        d = rng.choice((-1, 1))
        rb = r * rng.uniform(0.3, 0.5)
        ring = [(p0, rb * 1.2)]
        x, y, z = p0
        for j in range(1, 5):
            y2 = y - j * rng.uniform(14, 26)
            l = d * j * rng.uniform(10, 18)
            out = face_out(max(y2, 0)) + rb * (1 - j / 6) * 0.8
            ring.append(([sx * out + tx * (x * tx + z * tz + l), max(y2, 2), sz * out + tz * (x * tx + z * tz + l)],
                         rb * (1 - j / 5.2)))
        S.loft(f"rootlet_{i}", None, [(p, [max(r2, 0.3) * 2, max(r2, 0.3) * 1.8]) for p, r2 in ring], "bark", sides=6,
               rnd=2.1, subdiv=2, caps=(True, False))
    return S.save()


# ====================================================================================== vines (separate GLB)
DV = 6.0  # 96 texels / m


def vine_art(w, h, seed, strands=3):
    """Hanging ivy: wiry stems wandering down with alternating lit leaves (and a few dead ones), texel by texel.
    Chars: stem a..d (dark..light), leaf A..H (dark..light), dead leaf p..s."""
    rng = random.Random(seed)
    g = [["."] * w for _ in range(h)]
    tone = np.zeros((h, w))
    kind = np.zeros((h, w), int)  # 1 stem, 2 leaf, 3 dead
    for s_i in range(strands):
        x = rng.uniform(w * 0.2, w * 0.8)
        L = int(h * rng.uniform(0.55, 1.0))
        ph = rng.uniform(0, 6.28)
        for y in range(L):
            x += 0.35 * math.sin(y * 0.045 + ph) + rng.uniform(-0.25, 0.25)
            x = min(max(x, 3), w - 4)
            for o in (0, 1):
                xi = int(x) + o
                kind[y, xi] = 1
                tone[y, xi] = 0.35 + 0.3 * o
            if y % rng.randint(9, 13) == 0 and y > 2:
                # a leaf: heart-ish ellipse hanging off the stem, alternating sides
                side = 1 if (y // 11) % 2 else -1
                lw, lh = rng.uniform(4.0, 7.0), rng.uniform(5.0, 8.5)
                cx, cy = x + side * (lw * 0.9), y + lh * 0.45
                dead = rng.random() < 0.08
                for yy in range(int(cy - lh), int(cy + lh) + 1):
                    for xx in range(int(cx - lw - 1), int(cx + lw) + 2):
                        if not (0 <= yy < h and 0 <= xx < w):
                            continue
                        dx, dy = (xx + 0.5 - cx) / lw, (yy + 0.5 - cy) / lh
                        notch = 0.25 * max(0.0, 1 - abs(dx) * 3) * (dy < -0.6)
                        if dx * dx + dy * dy <= 1.0 - notch:
                            lit = 0.55 - 0.32 * dy - 0.18 * dx * side + 0.12 * rng.random()
                            vein = abs(dx) < 0.12 and dy > -0.8
                            kind[yy, xx] = 3 if dead else 2
                            tone[yy, xx] = np.clip(lit - (0.25 if vein else 0) - 0.3 * (dx * dx + dy * dy) ** 2, 0, 1)
    out = []
    stem, leaf, dead = "abcd", "ABCDEFGH", "pqrs"
    for y in range(h):
        row = []
        for x in range(w):
            k = kind[y, x]
            if k == 0:
                row.append(".")
            else:
                ch = stem if k == 1 else leaf if k == 2 else dead
                row.append(ch[int(min(len(ch) - 1, tone[y, x] * len(ch)))])
        out.append("".join(row))
    return out


def build_vines():
    S = Spec("ledgerstone_dressing", "Ledgerstone Dressing",
             "Ivy and creeper curtains hanging from the Ledgerstone's top edges (wiry stems, alternating lit leaves, a "
             "few dead ones; each curtain sways from its top) and the King's tall ledger candles on the dais (pale "
             "wax with molten drips and soot, crossed flame cards).", DV, 1200, colors=64,
             bases=["monolith", "icebreaker"], grounded=False)
    S.ramp("vstem", ["#1a140e", "#2c2216", "#45351f", "#5e4a2c"])
    S.ramp("leaf", ["#0d160b", "#15230f", "#1e3214", "#294219", "#35531f", "#436526", "#53772f", "#668a3b"])
    S.ramp("dead", ["#3a2a16", "#58401f", "#77592b", "#94743c"])
    key = {**chars_key("abcd", "vstem", 0, 3), **chars_key("ABCDEFGH", "leaf", 0, 7), **chars_key("pqrs", "dead", 0, 3)}
    S.style("vine", {"ramp": "leaf", "tone": 4, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                     "art_key": key})
    S.mats.update({"leaf": {"rough": 0.62, "relief": 0.9}, "vstem": {"rough": 0.85, "relief": 1.0}, "dead": {"rough": 0.8},
                   "wax": {"rough": 0.55, "relief": 0.6}, "flame": {"rough": 1.0, "relief": 0.0, "emit": 6.0}})
    S.ramp("wax", ["#3a3328", "#5a4f3e", "#7c6f58", "#9e9077", "#bdb197", "#d8cdb2", "#ece4cc", "#f8f3e2"])
    S.ramp("flame", ["#6a2a0e", "#a8481a", "#d9762e", "#f2a650", "#fbd189", "#fff0c8", "#ffffff"])
    S.style("wax", {"ramp": "wax", "tone": 5.0, "light": 0.3, "layers": [
        {"id": "drips", "op": "drip", "ramp": "wax", "tone": 6.4, "depth": 0.6, "length": 5, "width": 0.8, "scale": 2.2},
        {"id": "soot", "op": "band", "axis": "y", "from": 0.82, "to": 1.0, "shift": -1.0}]})
    S.style("flame", {"ramp": "flame", "tone": 5, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                      "art_key": chars_key(CHARS[:7], "flame", 0, 6)})
    seat_z = -38
    flames = []

    rng = random.Random(77)
    names = []
    spots = []
    for side in ((0, 1), (-1, 0), (0, -1), (1, 0)):
        n = 7 if side != (1, 0) else 2
        for i in range(n):
            lat = rng.uniform(-125, 125)
            if side == (1, 0):
                lat = rng.uniform(-128, -100)     # behind the stair
            spots.append((side, lat))
    for i, (side, lat) in enumerate(spots):
        sx, sz = side
        tx, tz = -sz, sx
        out = COURSES[1][2] + 1.6
        wv, hv = rng.uniform(8, 18), rng.uniform(40, 150)
        art = vine_art(int(wv * DV), int(hv * DV), 300 + i, strands=rng.randint(2, 4))
        plane = "xy" if sz != 0 else "yz"
        nm = f"vine_{i}"
        S.card(nm, None, plane, art, pivot=[sx * out + tx * lat, TOP + 1, sz * out + tz * lat], style="vine",
               offset=[0, -hv / 2, 0])
        names.append(nm)
    # tall ledger candles on the dais (pale wax, molten drips, pale flames)
    for k, (cx, cz, ch) in enumerate([(-55, 26, 34), (-46, 38, 22), (-58, 45, 14), (54, 28, 30), (45, 40, 18), (57, 45, 26)]):
        nm = f"candle_{k}"
        S.loft(nm, None, [([0, 0, 0], [8.5, 8.5]), ([0, ch * 0.6, 0], [7.6, 7.6]), ([0, ch, 0], [7.0, 7.0], {"shift": [0.3, 0]}),
                          ([0, ch + 0.8, 0], [4.0, 4.0])], "wax", sides=9, rnd=2.0, subdiv=1, caps=(False, True),
               pivot=[cx, TOP + 10, seat_z + cz])
        flame = flame_art(30, 66, 40 + k)
        S.card(nm + "_flame", nm, "xy", flame, pivot=[0, ch + 0.6, 0], style="flame", offset=[0, 66 / (2 * DV) - 0.5, 0])
        S.card(nm + "_flame2", nm, "yz", flame, pivot=[0, ch + 0.6, 0], style="flame", offset=[0, 66 / (2 * DV) - 0.5, 0])
        flames += [nm + "_flame", nm + "_flame2"]
    S.clip("idle", 6.0, [{"parts": names[0::2], "osc": {"axis": "x", "amp": 1.6, "cycles": 1}},
                         {"parts": names[1::2], "osc": {"axis": "z", "amp": 1.6, "cycles": 1, "phase": 0.35}},
                         {"parts": flames, "channel": "scale", "osc": {"amp": [0.06, 0.12, 0.06], "cycles": 12}},
                         {"parts": flames[0::2], "osc": {"axis": "z", "amp": 4, "cycles": 6}}])
    return S.save()


if __name__ == "__main__":
    print(build())
    print(build_roots())
    print(build_vines())
