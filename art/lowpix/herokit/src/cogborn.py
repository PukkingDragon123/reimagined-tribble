"""Cogborn brass set: barrel head casing (riveted hoops, glowing porthole eyes, spinning ear gears, steam whistle),
boiler chest plate with a pressure gauge and a little back smokestack, layered shoulder pauldrons, forearm pistons.

Kitbashed from the owner's `robot` (helmet + bezel/lens porthole, the tank + gauge tube + chimney with an ember, the
riveted enamel panels, the gun-metal style) and `pot_golem` (rimmed vessel forms, the amber glow), re-made in worn
brass with photobashed metal detail (Poly Haven rusty_metal_03, rusty_metal), verdigris in the seams.

Every part is authored on the reference human rig (src/chars/limbo/humanModel.ts, s = 1): origin = attach joint,
+Y up, +Z front, +X the character's left. 16 units = 1 m; parts are small, so the texel density is high (64 / unit).

    python art/lowpix/herokit/src/cogborn.py [--preview]   ->  art/lowpix/herokit/cog_*.json
"""
import math
import random
import sys

import numpy as np

from hk import Spec, proxy_head, chars_key, quantise, _vnoise, merge_art

PREVIEW = "--preview" in sys.argv
D = 64.0

RIVET = [".hh.", "hHHd", "hHdd", ".dd."]
RIVET_KEY = {"h": "brass:8", "H": "brass:10", "d": "brass:2"}


# ------------------------------------------------------------------------------------------------ painters
def lens_art(n, seed=1, spokes=True):
    """A porthole's glowing glass seen face-on: hot amber core, darker rim, a cross of iron glazing bars, a glint.
    Chars: glow A..F, bars k/K, glint w."""
    ys, xs = np.mgrid[0:n, 0:n] + 0.5
    c = n / 2
    r = np.hypot(xs - c, ys - c) / c
    mask = r < 1.0
    tone = np.clip(1.05 - r ** 1.6 * 0.85 + 0.08 * (_vnoise(n, n, 3, seed) - 0.5), 0, 1)
    art = [list(row) for row in quantise(tone, mask, "ABCDEF", dither=0.4)]
    if spokes:
        bw = max(1, int(n * 0.07))
        for y in range(n):
            for x in range(n):
                if not mask[y, x]:
                    continue
                if abs(x + 0.5 - c) < bw / 2 + 0.01 or abs(y + 0.5 - c) < bw / 2 + 0.01:
                    art[y][x] = "K" if (x + y) % 5 else "k"
    gx, gy = int(n * 0.3), int(n * 0.28)
    for dy in range(max(1, n // 10)):
        for dx in range(max(2, n // 6)):
            if 0 <= gy + dy < n and 0 <= gx + dx - dy < n and mask[gy + dy, gx + dx - dy]:
                art[gy + dy][gx + dx - dy] = "w"
    return ["".join(r) for r in art]


def dial_art(n, seed=3):
    """Pressure gauge face: cream enamel, tick marks round 270 degrees, a red zone, maker's band. Chars: enamel A..E,
    ticks k, red r/R."""
    ys, xs = np.mgrid[0:n, 0:n] + 0.5
    c = n / 2
    r = np.hypot(xs - c, ys - c) / c
    mask = r < 1.0
    tone = np.clip(0.85 - 0.25 * r ** 3 + 0.1 * (_vnoise(n, n, 4, seed) - 0.5) - 0.3 * (r > 0.92), 0, 1)
    art = [list(row) for row in quantise(tone, mask, "ABCDE", dither=0.3)]
    ang = (np.degrees(np.arctan2(xs - c, -(ys - c))) + 360) % 360  # 0 = up, clockwise
    for y in range(n):
        for x in range(n):
            if not mask[y, x]:
                continue
            a = (ang[y, x] + 135) % 360  # dial runs from -135 to +135
            if a > 270:
                continue
            if 0.72 < r[y, x] < 0.9 and a > 215:
                art[y][x] = "R" if r[y, x] > 0.8 else "r"
            major = (a % 45) < 4.5
            minor = (a % 13.5) < 2.2
            if (major and 0.6 < r[y, x] < 0.9) or (minor and 0.76 < r[y, x] < 0.9):
                art[y][x] = "k"
    # hub
    for y in range(n):
        for x in range(n):
            if r[y, x] < 0.1:
                art[y][x] = "k"
    return ["".join(row) for row in art]


def puff_art(w, h, seed):
    """A soft coal-smoke puff (alpha-tested, dithered rim). Chars: smoke A..E."""
    ys, xs = np.mgrid[0:h, 0:w] + 0.5
    rng = random.Random(seed)
    f = np.zeros((h, w))
    for _ in range(5):
        cx, cy, rr = rng.uniform(0.3, 0.7) * w, rng.uniform(0.35, 0.7) * h, rng.uniform(0.22, 0.34) * w
        f = np.maximum(f, 1 - np.hypot(xs - cx, ys - cy) / rr)
    f += 0.25 * (_vnoise(w, h, 3, seed) - 0.5)
    mask = f > 0.08
    tone = np.clip(0.35 + 0.5 * (1 - ys / h) * 0.6 + 0.4 * f, 0, 1)
    return quantise(tone, mask, "ABCDE", dither=0.7)


# ------------------------------------------------------------------------------------------------ palette
def palette(S):
    S.ramp("brass", ["#1a1006", "#2b1b0a", "#3f290f", "#563915", "#6f4b1b", "#8a5f23", "#a5752d", "#bf8d3a", "#d4a64c",
                     "#e6c06a", "#f4dc98"])
    S.ramp("patina", ["#16241f", "#22392f", "#33503f", "#4a6b55", "#66896f"])
    S.ramp("copper", ["#1e0c07", "#3a170c", "#5c2614", "#80381d", "#a24d29", "#c06839", "#d88a55"])
    S.ramp("iron", ["#0c0c0e", "#17171a", "#232327", "#313136", "#424248", "#57575e", "#707078"])
    S.ramp("glow", ["#3a1606", "#7a2e08", "#c25510", "#ee8a22", "#ffbf4f", "#ffe39a", "#fff8e0"])
    S.ramp("enamel", ["#6b6352", "#9a917b", "#c4bba2", "#e2dac2", "#f3eedd"])
    S.ramp("red", ["#3d0a08", "#8a1a12", "#c4301f"])
    S.ramp("leather", ["#140a06", "#24120a", "#361c10", "#4a2817", "#5f3520", "#76452b"])
    S.ramp("smoke", ["#1f1e1d", "#2f2e2c", "#43413e", "#5a5753", "#74706a"])
    brass_layers = [
        {"id": "photo", "op": "photo", "src": "polyhaven:rusty_metal_03", "scale": 3.0, "amount": 0.45},
        {"id": "hammered", "op": "noise", "scale": 0.25, "amount": 0.35},
        {"id": "tarnish", "op": "patches", "scale": 0.32, "threshold": 0.6, "shift": -0.8},
        {"id": "patina", "op": "patches", "scale": 0.45, "threshold": 0.8, "ramp": "patina", "tone": 2.2, "faces": ["-top"]},
        {"id": "scratch", "op": "cracks", "scale": 0.5, "width": 0.02, "shift": 1.2},
        {"id": "wear", "op": "wear", "width": 1, "density": 0.45, "shift": 1.8, "post": True},
        {"id": "glint", "op": "gloss", "post": True, "dash": True, "length": 3, "inset": 1, "density": 0.4, "shift": 1.6},
    ]
    S.style("brass", {"ramp": "brass", "tone": 6.4, "light": 0.55,
                      "rim": {"light": 1, "dark": 1, "light_shift": 1.8, "dark_shift": -1.4}, "layers": brass_layers})
    S.style("brass_dark", {"ramp": "brass", "tone": 4.6, "light": 0.55,
                           "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -1.2}, "layers": brass_layers})
    S.style("hoop", {"ramp": "brass", "tone": 7.2, "light": 0.55,
                     "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -1.6},
                     "layers": brass_layers[:2] + [brass_layers[5]],
                     "stamps": [{"faces": ["sides"], "at": "center", "art": RIVET, "key": RIVET_KEY}]})
    S.style("copper", {"ramp": "copper", "tone": 4.4, "light": 0.55,
                       "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -1.2},
                       "layers": [{"id": "photo", "op": "photo", "src": "polyhaven:rusty_metal_03", "scale": 3.0, "amount": 0.45},
                                  {"id": "patina", "op": "patches", "scale": 0.4, "threshold": 0.7, "ramp": "patina", "tone": 2.6},
                                  {"id": "wear", "op": "wear", "width": 1, "density": 0.4, "shift": 1.6, "post": True}]})
    S.style("iron", {"ramp": "iron", "tone": 3.4, "light": 0.55,
                     "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -1.0},
                     "layers": [{"id": "photo", "op": "photo", "src": "polyhaven:rusty_metal", "scale": 2.0, "amount": 1.0},
                                {"id": "wear", "op": "wear", "width": 1, "density": 0.35, "shift": 1.4, "post": True}]})
    S.style("bellows", {"ramp": "iron", "tone": 3.0, "light": 0.55,
                        "layers": [{"id": "ribs", "op": "stripes", "axis": "y", "period": 0.36, "width": 0.4, "shift": -1.4},
                                   {"id": "oil", "op": "patches", "scale": 0.5, "threshold": 0.6, "ramp": "leather", "tone": 2}]})
    S.style("lens", {"ramp": "glow", "tone": 4, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                     "art_key": {**chars_key("ABCDEF", "glow", 1, 6), "k": "iron:1", "K": "iron:2", "w": "glow:6"}})
    S.style("dial", {"ramp": "enamel", "tone": 3, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                     "art_key": {**chars_key("ABCDE", "enamel", 0, 4), "k": "iron:0", "r": "red:1", "R": "red:2"}})
    S.style("needle", {"ramp": "red", "tone": 1.6, "light": 0.2})
    S.style("smoke", {"ramp": "smoke", "tone": 2, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                      "art_key": chars_key("ABCDE", "smoke", 0, 4)})
    S.style("leather", {"ramp": "leather", "tone": 3.2, "light": 0.5,
                        "layers": [{"id": "photo", "op": "photo", "src": "polyhaven:brown_leather", "scale": 2, "amount": 1.2},
                                   {"id": "stitch", "op": "band", "axis": "path", "from": 0.0, "to": 0.08, "shift": 1.4},
                                   {"id": "scuff", "op": "wear", "width": 1, "density": 0.5, "shift": 1.4}]})
    S.style("grille", {"ramp": "brass", "tone": 4.0, "light": 0.55,
                       "layers": [{"id": "slots", "op": "grille", "rect": [0.08, 0.15, 0.92, 0.85], "period": 2},
                                  {"id": "photo", "op": "photo", "src": "polyhaven:rusty_metal_03", "scale": 3.0, "amount": 0.4}]})
    S.mats.update({
        "brass": {"metal": 0.9, "rough": 0.38, "relief": 1.3, "rough_var": 0.35},
        "patina": {"metal": 0.15, "rough": 0.78, "relief": 1.0},
        "copper": {"metal": 0.9, "rough": 0.42, "relief": 1.2, "rough_var": 0.3},
        "iron": {"metal": 0.75, "rough": 0.58, "relief": 1.3},
        "glow": {"rough": 0.15, "relief": 0.2, "emit": 5.0},
        "enamel": {"rough": 0.3, "relief": 0.3},
        "red": {"rough": 0.45, "relief": 0.3},
        "leather": {"rough": 0.7, "relief": 1.2},
        "smoke": {"rough": 1.0, "relief": 0.0},
    })


def ring_y(S, name, parent, y, rx, rz, tube, style, z=0.0, n=18, sides=4, rnd=6.0):
    """A hoop round the vertical axis (tube [radial, vertical])."""
    pts = [([rx * math.sin(2 * math.pi * i / n), y, z + rz * math.cos(2 * math.pi * i / n)], tube) for i in range(n + 1)]
    S.loft(name, parent, pts, style, sides=sides, rnd=rnd, subdiv=0, caps=(False, False))


def gear(S, name, parent, pivot, r, thick, teeth, style, rot):
    """A gear wheel (axis = local z): hub prism + teeth, on its own bone so clips can spin it."""
    S.bone(name, parent, pivot, rot=rot)
    S.prism(name + "_disc", name, 14, [r * 2 * 0.86, r * 2 * 0.86, thick], [0, 0, 0], style,
            paint={"layers": [{"id": "spokes", "op": "rect", "rect": [0.3, 0.3, 0.7, 0.7], "shift": -1.2, "faces": ["front", "back"]}]})
    S.prism(name + "_hub", name, 8, [r * 0.6, r * 0.6, thick * 1.8], [0, 0, 0], "iron")
    for k in range(teeth):
        a = 360 * k / teeth
        S.box(f"{name}_t{k}", name, [r * 0.26, r * 0.3, thick], [r * 0.86 * math.sin(math.radians(a)), r * 0.86 * math.cos(math.radians(a)), 0],
              style, offset=[0, r * 0.12, 0], rot=[0, 0, -a])


def puffs(S, parent, top, names, seed=1):
    """Three crossed smoke-puff cards that rise and swell in turn from a chimney mouth (hidden until their turn)."""
    for k in range(3):
        art = puff_art(int(1.6 * D), int(1.5 * D), seed + k)
        b = f"puff_{k}"
        S.bone(b, parent, top)
        for pl in ("xy", "yz"):
            S.card(f"{b}_{pl}", b, pl, art, pivot=[0, 0, 0], style="smoke", offset=[0, 0.6, 0])
        names.append(b)


def puff_tracks(names, length, rise=3.0):
    tr = []
    for k, b in enumerate(names):
        t0 = length * k / len(names)
        # scale: hidden -> small -> big -> hidden, staggered (looping)
        keys = sorted([[0.0, None], [t0, -0.9], [(t0 + length * 0.2) % length, -0.3], [(t0 + length * 0.66) % length, 0.25],
                       [(t0 + length * 0.7) % length, -0.97]][1:], key=lambda kk: kk[0])
        tr.append({"part": b, "channel": "scale", "keys": [[t, [v, v, v]] for t, v in keys], "ease": "linear"})
        pk = sorted([[t0, 0.0], [(t0 + length * 0.66) % length, rise], [(t0 + length * 0.7) % length, 0.0]], key=lambda kk: kk[0])
        tr.append({"part": b, "channel": "position", "keys": [[t, [0.25 * v, v, -0.2 * v]] for t, v in pk], "ease": "linear"})
    return tr


# ------------------------------------------------------------------------------------------------ head
def build_head():
    sfx = "_preview" if PREVIEW else ""
    S = Spec("cog_head" + sfx, "Cogborn Barrel Head",
             "A riveted brass barrel casing for a head: hooped and riveted seams, two glowing porthole eyes with iron "
             "glazing bars, an expressive brass brow, a slotted mouth grille, spinning ear gears, a ribbed bellows neck "
             "and a little steam whistle on the dome.", D, 3000, colors=96, bases=["robot", "pot_golem"])
    S.light = {"dir": [-0.5, 1.0, 0.7], "strength": 1.0, "gradient": 0.3, "ao": 0.7, "ao_height": 2.0}
    S.normal_strength = 2.4
    S.render = {"background": "#26302c", "hero": [30, 14], "shadow": 0.4}
    palette(S)
    Z = 0.1  # barrel axis z
    S.loft("neck_bellows", None, [([0, -2.7 + 0.3 * i, -0.05], [1.95 if i % 2 else 1.7, 1.9 if i % 2 else 1.65]) for i in range(9)],
           "bellows", sides=12, rnd=2.0, subdiv=0, caps=(False, False))
    S.prism("collar", None, 16, [3.4, 3.2, 0.42], [0, -0.42, Z], "brass_dark", rot=[90, 0, 0])
    S.loft("barrel", None, [([0, -0.3, Z], [3.5, 3.3]), ([0, 0.6, Z], [3.9, 3.7]), ([0, 1.9, Z], [4.15, 3.95]),
                            ([0, 3.2, Z], [3.9, 3.7]), ([0, 3.75, Z], [3.5, 3.3])], "brass", sides=16, rnd=2.0, subdiv=1,
           caps=(True, False))
    S.loft("dome", None, [([0, 3.75, Z], [3.5, 3.3]), ([0, 4.3, Z - 0.05], [2.95, 2.75]), ([0, 4.7, Z - 0.1], [1.85, 1.7]),
                          ([0, 4.86, Z - 0.1], [0.5, 0.5])], "brass", sides=16, rnd=2.0, subdiv=1, caps=(False, True))
    for k, (y, rx, rz) in enumerate([(0.1, 1.86, 1.76), (3.45, 1.86, 1.76)]):
        ring_y(S, f"hoop_{k}", None, y, rx + 0.05, rz + 0.05, [0.3, 0.38], "hoop", z=Z)
    # porthole eyes: brass bezel with bolt heads, amber glass behind iron glazing bars
    for sx, nm in ((1, "L"), (-1, "R")):
        ay = math.degrees(math.asin(0.86 / 2.0))
        zf = Z + 1.95 * math.cos(math.radians(ay))
        S.bone(f"eye_{nm}", None, [sx * 0.86, 2.0, zf - 0.08], rot=[0, sx * ay, 0])
        S.prism(f"bezel_{nm}", f"eye_{nm}", 16, [1.36, 1.36, 0.42], [0, 0, 0.12], "brass",
                paint={"layers": [{"id": "bolts", "op": "rivets", "inset": 1, "spacing": 12}]})
        S.prism(f"lens_{nm}", f"eye_{nm}", 16, [0.98, 0.98, 0.2], [0, 0, 0.3], "lens", hide=["back"],
                paint={"stamps": [{"face": "front", "at": [0, 0], "art": lens_art(int(0.98 * D), seed=5 + (sx > 0)),
                                   "key": {**chars_key("ABCDEF", "glow", 1, 6), "k": "iron:1", "K": "iron:2", "w": "glow:6"}}]})
    S.box("brow", None, [3.3, 0.42, 0.55], [0, 2.95, Z + 1.88], "brass_dark", chamfer=0.14, rot=[-12, 0, 0])
    S.taper("mouth", None, [2.0, 0.72, 0.4], [0, 0.95, Z + 1.86], "grille", fs=(0.9, 0.85), chamfer=0.1, rot=[-4, 0, 0])
    # ear gears (spin in the idle)
    for sx, nm in ((1, "L"), (-1, "R")):
        gear(S, f"gear_{nm}", None, [sx * 2.12, 2.0, Z - 0.1], 0.78, 0.3, 10, "brass_dark", rot=[0, sx * 90, 0])
    # steam whistle on the dome
    S.bone("whistle", None, [0.5, 4.6, Z - 0.5], rot=[0, 0, -8])
    S.loft("whistle_l", "whistle", [([0, 0, 0], [0.5, 0.5]), ([0, 0.5, 0], [0.32, 0.32]), ([0, 0.9, 0], [0.5, 0.5]),
                                    ([0, 1.35, 0], [0.42, 0.42]), ([0, 1.45, 0], [0.2, 0.2])], "copper", sides=8, rnd=2.0, subdiv=1)
    S.box("whistle_lever", "whistle", [0.12, 0.1, 0.9], [0, 0.9, 0.2], "iron", offset=[0, 0, 0.4], rot=[-10, 0, 0])
    names = []
    puffs(S, "whistle", [0, 1.45, 0], names, seed=11)
    if PREVIEW:
        S.box("proxy_shoulders", None, [7, 2, 3.4], [0, -4.2, -0.3], "brass_dark")
    S.clip("idle", 4.0, [
        {"parts": ["gear_L"], "keys": [[0, [0, 0, 0]], [4.0, [0, 0, 360]]], "ease": "linear"},
        {"parts": ["gear_R"], "keys": [[0, [0, 0, 0]], [4.0, [0, 0, -360]]], "ease": "linear"},
        {"part": "lens_L", "channel": "scale", "osc": {"amp": [0.04, 0.04, 0], "cycles": 2}},
        {"part": "lens_R", "channel": "scale", "osc": {"amp": [0.04, 0.04, 0], "cycles": 2, "phase": 0.1}},
        {"part": "brow", "osc": {"axis": "x", "amp": 3, "cycles": 1}},
        {"part": "whistle", "osc": {"axis": "z", "amp": 2, "cycles": 2}},
    ] + [{"part": b, "channel": "scale", "keys": [[0, [-0.98] * 3], [4.0, [-0.98] * 3]], "ease": "step"} for b in names])
    S.clip("vent", 2.0, [
        {"parts": ["gear_L"], "keys": [[0, [0, 0, 0]], [2.0, [0, 0, 720]]], "ease": "linear"},
        {"parts": ["gear_R"], "keys": [[0, [0, 0, 0]], [2.0, [0, 0, -720]]], "ease": "linear"},
        {"part": "brow", "keys": [[0, [0, 0, 0]], [0.2, [-14, 0, 0], "out_back"], [1.6, [-12, 0, 0]], [2.0, [0, 0, 0]]]},
        {"part": "whistle", "osc": {"axis": "z", "amp": 7, "cycles": 14}},
        {"part": "whistle_lever", "keys": [[0, [0, 0, 0]], [0.15, [40, 0, 0]], [1.7, [40, 0, 0]], [2.0, [0, 0, 0]]]},
        {"part": "lens_L", "channel": "scale", "keys": [[0, [0, 0, 0]], [0.2, [0.18, 0.18, 0]], [1.6, [0.12, 0.12, 0]], [2.0, [0, 0, 0]]]},
        {"part": "lens_R", "channel": "scale", "keys": [[0, [0, 0, 0]], [0.2, [0.18, 0.18, 0]], [1.6, [0.12, 0.12, 0]], [2.0, [0, 0, 0]]]},
    ] + puff_tracks(names, 2.0, rise=3.5))
    return S.save()


# ------------------------------------------------------------------------------------------------ boiler (chest)
# Reference torso (the stocky cogborn body, chest-bone frame, units): front z 2.24 at y 0..1 sloping to 1.55 at y 3.2,
# half-width 3.05 (y 0..1) / 2.65 (y 3); back z -1.87; shoulder joints at (+-3.07, 3.14, -0.2); neck base x +-1.3 at y 4.3.
def chest_front(x):
    return 0.15 + 2.1 * max(0.0, 1 - abs(x / 3.05) ** 2.5) ** 0.4


def build_boiler():
    sfx = "_preview" if PREVIEW else ""
    S = Spec("cog_boiler" + sfx, "Cogborn Boiler Plate",
             "A riveted brass boiler housing over the chest with a pressure gauge and a copper valve wheel, copper pipes "
             "over the shoulders to a hooped back tank, and a little smokestack with a glowing ember mouth that puffs.",
             D, 3000, colors=96, bases=["robot", "pot_golem"])
    S.light = {"dir": [-0.5, 1.0, 0.7], "strength": 1.0, "gradient": 0.3, "ao": 0.7, "ao_height": 3.0}
    S.normal_strength = 2.4
    S.render = {"background": "#26302c", "hero": [32, 18], "shadow": 0.4}
    palette(S)
    S.style("plate", {"ramp": "brass", "tone": 6.0, "light": 0.55,
                      "rim": {"light": 1, "dark": 1, "light_shift": 1.8, "dark_shift": -1.4},
                      "layers": S.styles["brass"]["layers"],
                      "stamps": [{"faces": ["sides"], "at": "top", "offset": [0, 3], "art": RIVET, "key": RIVET_KEY},
                                 {"faces": ["sides"], "at": "bottom", "offset": [0, -3], "art": RIVET, "key": RIVET_KEY}]})
    # the housing: a thick curved plate following the chest, top leaning back with the ribcage
    S.bone("housing", None, [0, 1.5, 0.0], rot=[-11, 0, 0])
    pts = []
    for i in range(11):
        x = -2.55 + 5.1 * i / 10
        pts.append(([x, 0, chest_front(x) + 0.42], [0.52, 3.9]))  # loft along x: size = [depth, height]
    S.loft("plate", "housing", pts, "plate", sides=8, rnd=4.0, subdiv=0, caps=(True, True))
    # pressure gauge (needle on its own joint) and a copper valve wheel
    gz = chest_front(0.9) + 0.72
    S.bone("gauge", "housing", [0.95, 0.55, gz], rot=[0, 14, 0])
    S.prism("gauge_bezel", "gauge", 16, [1.5, 1.5, 0.36], [0, 0, 0.1], "brass",
            paint={"layers": [{"id": "bolts", "op": "rivets", "inset": 1, "spacing": 14}]})
    S.prism("gauge_dial", "gauge", 16, [1.18, 1.18, 0.1], [0, 0, 0.3], "dial", hide=["back"],
            paint={"stamps": [{"face": "front", "at": [0, 0], "art": dial_art(int(1.18 * D)),
                               "key": {**chars_key("ABCDE", "enamel", 0, 4), "k": "iron:0", "r": "red:1", "R": "red:2"}}]})
    S.bone("needle", "gauge", [0, 0, 0.38], rot=[0, 0, 60])
    S.box("needle_l", "needle", [0.07, 0.5, 0.04], [0, 0, 0], "needle", offset=[0, 0.2, 0])
    S.prism("needle_hub", "needle", 8, [0.14, 0.14, 0.08], [0, 0, 0.02], "brass")
    vz = chest_front(-1.1) + 0.72
    S.bone("valve", "housing", [-1.15, 0.9, vz], rot=[0, -16, 0])
    S.loft("valve_rim", "valve", [([0.55 * math.sin(2 * math.pi * i / 12), 0.55 * math.cos(2 * math.pi * i / 12), 0], [0.16, 0.16])
                                  for i in range(13)], "copper", sides=5, rnd=2.0, subdiv=0, caps=(False, False))
    for k in range(3):
        S.box(f"valve_spoke{k}", "valve", [0.09, 1.05, 0.08], [0, 0, 0], "copper", rot=[0, 0, 60 * k])
    S.prism("valve_stem", "valve", 8, [0.26, 0.26, 0.5], [0, 0, -0.2], "iron")
    S.taper("plate_badge", "housing", [1.3, 0.55, 0.12], [-1.0, -1.25, chest_front(-1.0) + 0.7], "brass_dark", fs=(0.85, 0.8))
    # back tank, hooped and riveted, with a domed top and the smokestack
    TZ, TX = -2.72, 0.0
    S.loft("tank", None, [([TX, -0.3, TZ], [2.7, 1.55]), ([TX, 0.5, TZ], [3.0, 1.75]), ([TX, 1.7, TZ], [3.1, 1.8]),
                          ([TX, 2.9, TZ], [3.0, 1.75]), ([TX, 3.5, TZ], [2.7, 1.55])], "brass", sides=14, rnd=2.0, subdiv=1,
           caps=(True, False))
    S.loft("tank_dome", None, [([TX, 3.5, TZ], [2.7, 1.55]), ([TX, 3.95, TZ], [2.1, 1.2]), ([TX, 4.2, TZ], [0.9, 0.6])], "brass",
           sides=14, rnd=2.0, subdiv=1, caps=(False, True))
    for k, y in enumerate((0.15, 1.7, 3.25)):
        ring_y(S, f"tank_hoop{k}", None, y, 1.55 + (0.05 if k == 1 else 0), 0.9 + (0.04 if k == 1 else 0), [0.24, 0.3], "hoop",
               z=TZ, n=14)
    S.bone("stack", None, [0.75, 3.75, TZ - 0.1], rot=[-6, 0, -5])
    S.loft("stack_pipe", "stack", [([0, 0, 0], [0.62, 0.62]), ([0, 1.2, 0], [0.56, 0.56]), ([0, 2.4, 0], [0.54, 0.54]),
                                   ([0, 2.75, 0], [0.9, 0.9]), ([0, 3.15, 0], [1.05, 1.05])], "iron", sides=10, rnd=2.0, subdiv=1,
           caps=(False, False), double_sided=True)
    S.prism("stack_collar", "stack", 10, [0.8, 0.8, 0.22], [0, 0.4, 0], "brass", rot=[90, 0, 0])
    S.prism("stack_ember", "stack", 10, [0.86, 0.86, 0.06], [0, 2.95, 0], "lens", rot=[90, 0, 0],
            paint={"stamps": [{"face": "front", "at": [0, 0], "art": lens_art(int(0.86 * D), seed=9, spokes=False),
                               "key": {**chars_key("ABCDEF", "glow", 1, 6), "k": "iron:1", "K": "iron:2", "w": "glow:6"}}]})
    names = []
    puffs(S, "stack", [0, 3.2, 0], names, seed=21)
    # copper pipes from the housing over the shoulders down into the tank
    for sx, nm in ((1, "L"), (-1, "R")):
        S.loft(f"pipe_{nm}", None, [([sx * 1.9, 3.15, 1.75], [0.36, 0.36]), ([sx * 2.0, 4.15, 1.0], [0.36, 0.36]),
                                    ([sx * 2.05, 4.65, -0.4], [0.36, 0.36]), ([sx * 1.85, 4.2, -1.9], [0.36, 0.36]),
                                    ([sx * 1.3, 3.65, -2.55], [0.36, 0.36])], "copper", sides=6, rnd=2.0, subdiv=1)
        S.prism(f"pipe_flange_{nm}", None, 8, [0.6, 0.6, 0.16], [sx * 1.9, 3.05, 1.85], "brass", rot=[-60, 0, 0])
        # leather strap round the ribs, buckled at the housing
        S.loft(f"strap_{nm}", None, [([sx * 2.45, 0.6, 1.6], [0.12, 0.62]), ([sx * 3.15, 0.55, 0.35], [0.12, 0.62]),
                                     ([sx * 3.05, 0.5, -1.0], [0.12, 0.62]), ([sx * 2.2, 0.5, -1.9], [0.12, 0.62]),
                                     ([sx * 1.3, 0.55, -2.0], [0.12, 0.62])], "leather", sides=4, rnd=6.0, subdiv=1)
        S.box(f"buckle_{nm}", None, [0.5, 0.75, 0.14], [sx * 2.95, 0.57, 0.85], "brass_dark", chamfer=0.05, rot=[0, sx * 62, 0])
    if PREVIEW:
        S.loft("proxy_torso", None, [([0, -2.5, 0.1], [5.6, 3.8]), ([0, 0.5, 0.15], [6.1, 4.1]), ([0, 3.2, 0.0], [5.3, 3.3]),
                                     ([0, 4.4, -0.1], [2.6, 2.3])], "iron", sides=10, rnd=2.4, subdiv=1)
    S.clip("idle", 3.0, [
        {"part": "needle", "keys": [[0, [0, 0, 0]], [0.9, [0, 0, -14]], [1.4, [0, 0, -9]], [2.2, [0, 0, -18]], [3.0, [0, 0, 0]]],
         "ease": "smooth"},
        {"part": "needle", "osc": {"axis": "z", "amp": 2.5, "cycles": 9}},
        {"part": "stack", "osc": {"axis": "z", "amp": 1.2, "cycles": 2}},
        {"part": "housing", "channel": "scale", "osc": {"amp": [0.012, 0.0, 0.02], "cycles": 1}},
        {"part": "stack_ember", "channel": "scale", "osc": {"amp": [0.08, 0.0, 0.08], "cycles": 3, "shape": "pulse"}},
    ] + [{"part": b, "channel": "scale", "keys": [[0, [-0.98] * 3], [3.0, [-0.98] * 3]], "ease": "step"} for b in names])
    S.clip("vent", 2.0, [
        {"part": "needle", "keys": [[0, [0, 0, 0]], [0.35, [0, 0, -105], "out_back"], [1.5, [0, 0, -98]], [2.0, [0, 0, 0]]]},
        {"part": "needle", "osc": {"axis": "z", "amp": 6, "cycles": 16}},
        {"part": "valve", "keys": [[0, [0, 0, 0]], [1.4, [0, 0, 540]], [2.0, [0, 0, 560]]], "ease": "out"},
        {"part": "stack", "osc": {"axis": "z", "amp": 5, "cycles": 12}},
        {"part": "stack_ember", "channel": "scale", "keys": [[0, [0, 0, 0]], [0.3, [0.4, 0, 0.4]], [1.6, [0.3, 0, 0.3]], [2.0, [0, 0, 0]]]},
    ] + puff_tracks(names, 2.0, rise=4.2))
    return S.save()


# ------------------------------------------------------------------------------------------------ pauldron (upper arm)
# Reference upper arm (uarmL frame, units): radius ~0.95 at the deltoid (y -0.5..-1), 0.7 at the elbow (y -4.6);
# the shoulder top at about y +0.8.
def build_pauldron():
    sfx = "_preview" if PREVIEW else ""
    S = Spec("cog_pauldron" + sfx, "Cogborn Pauldron",
             "Four riveted brass lames fanning down over the shoulder, a gear boss on the top plate, buckled under the "
             "arm with a leather strap.", D, 3000, colors=80, bases=["robot"])
    S.light = {"dir": [-0.5, 1.0, 0.7], "strength": 1.0, "gradient": 0.3, "ao": 0.7, "ao_height": 2.0}
    S.normal_strength = 2.4
    S.render = {"background": "#26302c", "hero": [40, 16], "shadow": 0.4}
    palette(S)
    S.style("lame", {"ramp": "brass", "tone": 6.2, "light": 0.55,
                     "rim": {"light": 1, "dark": 1, "light_shift": 1.8, "dark_shift": -1.5},
                     "layers": S.styles["brass"]["layers"],
                     "stamps": [{"faces": ["sides"], "at": "center", "art": RIVET, "key": RIVET_KEY}]})
    for k, (x, y, rz, w, L) in enumerate([(0.35, 1.15, -14, 2.3, 1.75), (0.95, 0.7, -36, 2.1, 1.85), (1.3, 0.05, -58, 1.9, 1.8),
                                          (1.45, -0.62, -76, 1.6, 1.7)]):
        b = f"lame_{k}"
        S.bone(b, None, [x, y, -0.05], rot=[0, 0, rz])
        pts = [([0, -0.42 * (z / L) ** 2, z], [w, 0.3]) for z in (-L, -L * 0.66, -L * 0.33, 0, L * 0.33, L * 0.66, L)]
        S.loft(b + "_plate", b, pts, "lame", sides=4, rnd=5.0, subdiv=0, caps=(True, True))
        S.loft(b + "_lip", b, [([w * 0.47, -0.42 * (z / L) ** 2 - 0.05, z], [0.16, 0.36]) for z in (-L, -L * 0.5, 0, L * 0.5, L)],
               "brass_dark", sides=4, rnd=4.0, subdiv=1)
    gear(S, "boss", "lame_0", [0.1, 0.25, 0.0], 0.62, 0.22, 9, "brass_dark", rot=[-90, 0, 0])
    S.prism("boss_cap", "boss", 8, [0.34, 0.34, 0.4], [0, 0, 0.1], "copper")
    ring_y(S, "strap", None, -1.7, 1.08, 1.08, [0.12, 0.55], "leather", n=14, sides=4)
    S.box("strap_buckle", None, [0.14, 0.7, 0.55], [1.12, -1.7, 0.1], "brass_dark", chamfer=0.04)
    if PREVIEW:
        S.loft("proxy_arm", None, [([0, 0.6, 0], [1.6, 1.6]), ([0, -0.8, 0], [1.9, 1.9]), ([0, -4.6, 0], [1.4, 1.4])], "iron",
               sides=10, rnd=2.2, subdiv=1)
    return S.save()


# ------------------------------------------------------------------------------------------------ piston (forearm)
# Reference forearm (farmL frame, units): radius ~0.72 below the elbow, 0.55 at the wrist (y -4.0; front-biased z +0.15).
def build_piston():
    sfx = "_preview" if PREVIEW else ""
    S = Spec("cog_piston" + sfx, "Cogborn Forearm Piston",
             "Two riveted brass bracers round the forearm carrying a steam piston on the outer side: an iron cylinder "
             "with brass caps, a polished rod that pumps down to the wrist, a copper feed pipe and a riveted elbow cap.",
             D * 2, 3000, colors=80, bases=["robot"])
    S.light = {"dir": [-0.5, 1.0, 0.7], "strength": 1.0, "gradient": 0.3, "ao": 0.7, "ao_height": 2.0}
    S.normal_strength = 2.4
    S.render = {"background": "#26302c", "hero": [50, 16], "shadow": 0.4}
    palette(S)
    S.style("rod", {"ramp": "iron", "tone": 5.4, "light": 0.6, "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -1.0},
                    "layers": [{"id": "polish", "op": "stripes", "axis": "y", "period": 0.6, "width": 0.25, "shift": 0.8}]})
    ring_y(S, "bracer_0", None, -0.75, 0.95, 0.95, [0.26, 0.62], "hoop", z=0.02, n=16)
    ring_y(S, "bracer_1", None, -3.55, 0.78, 0.8, [0.24, 0.56], "hoop", z=0.1, n=16)
    PX = 1.12
    S.bone("cyl", None, [PX, -1.0, 0.05])
    S.prism("cyl_body", "cyl", 10, [0.62, 0.62, 1.5], [0, 0, 0], "iron", offset=[0, 0, 0.75], rot=[90, 0, 0],
            paint={"layers": [{"id": "bands", "op": "stripes", "axis": "z", "period": 0.5, "width": 0.18, "shift": 1.0, "faces": ["sides"]}]})
    S.prism("cyl_cap_top", "cyl", 10, [0.78, 0.78, 0.2], [0, 0.05, 0], "brass", rot=[90, 0, 0])
    S.prism("cyl_cap_bot", "cyl", 10, [0.74, 0.74, 0.2], [0, -1.5, 0], "brass", rot=[90, 0, 0])
    S.bone("rod", "cyl", [0, -1.5, 0])
    S.prism("rod_l", "rod", 8, [0.2, 0.2, 1.9], [0, 0, 0], "rod", offset=[0, 0, 0.95], rot=[90, 0, 0])
    S.prism("rod_eye", "rod", 8, [0.34, 0.34, 0.22], [0, -1.95, 0], "brass", rot=[0, 90, 0])
    S.box("cyl_mount", None, [0.42, 0.5, 0.5], [0.78, -0.75, 0.05], "brass_dark", chamfer=0.06)
    S.box("rod_mount", None, [0.42, 0.42, 0.46], [0.7, -3.5, 0.1], "brass_dark", chamfer=0.06)
    S.loft("feed_pipe", None, [([PX, 0.05, 0.05], [0.22, 0.22]), ([PX - 0.1, 0.45, -0.25], [0.22, 0.22]),
                               ([PX - 0.45, 0.55, -0.75], [0.22, 0.22]), ([0.4, 0.3, -1.0], [0.22, 0.22])], "copper",
           sides=6, rnd=2.0, subdiv=1)
    S.prism("elbow_cap", None, 12, [1.25, 1.25, 0.26], [0.1, 0.05, -0.78], "brass", rot=[0, 0, 0],
            paint={"layers": [{"id": "bolts", "op": "rivets", "inset": 1, "spacing": 12}]})
    if PREVIEW:
        S.loft("proxy_farm", None, [([0, 0.4, 0], [1.4, 1.4]), ([0, -0.6, 0], [1.44, 1.44]), ([0, -4.0, 0.15], [1.1, 1.2])], "iron",
               sides=10, rnd=2.2, subdiv=1)
    S.clip("idle", 2.4, [
        {"part": "rod", "channel": "position", "keys": [[0, [0, 0, 0]], [1.2, [0, 0.5, 0]], [2.4, [0, 0, 0]]], "ease": "ease"},
    ])
    S.clip("vent", 1.2, [
        {"part": "rod", "channel": "position", "keys": [[0, [0, 0, 0]], [0.15, [0, 0.9, 0], "out"], [0.45, [0, -0.1, 0], "out_back"],
                                                     [0.75, [0, 0.8, 0], "out"], [1.2, [0, 0, 0]]]},
        {"part": "cyl", "osc": {"axis": "z", "amp": 1.5, "cycles": 6}},
    ], loop=True)
    return S.save()


if __name__ == "__main__":
    print(build_head())
    print(build_boiler())
    print(build_pauldron())
    print(build_piston())
