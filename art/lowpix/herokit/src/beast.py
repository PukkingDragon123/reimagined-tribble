"""Beastkin heads that replace the human head on the Limbo HumanRig: crow (Capt. Rook Marrowby, the Gilded Gull),
boar (Bristlebarr) and raccoon (Mags).

Kitbashed from the owner's `ibis_scribe` (the loft skull + long chained beak, the brow loft, side-set eyes),
`soul_bull` (the heavy bovine cranium blocks, brow ridges, orbit sockets, the muzzle and nose pad), `pipe_otter`
(muzzle loft, prism eyes, whisker cards, round ears) and `rexhood_bunny` (ear lofts on the hood surface, the crest
card): re-proportioned to real heads at human-head scale and painted as fur / glossy plumage at high texel density.

Origin = the head joint (top of the neck), +Y up, +Z the face, 16 units = 1 m. Each head brings a fur / feather
neck sleeve that covers the rig's neck down to the collar.

    python art/lowpix/herokit/src/beast.py [--preview]   ->  art/lowpix/herokit/beast_*.json
"""
import math
import random
import sys

import numpy as np

from hk import Spec, feather, chars_key, quantise, _vnoise, merge_art, _seg_dist

PREVIEW = "--preview" in sys.argv
D = 128.0


# ------------------------------------------------------------------------------------------------ painters
def tuft_art(w, h, seed, n=None, spread=0.5, curl=0.0, chars="ABCDEF", root_dark=0.35, tip_light=0.25):
    """A tuft of hair / fur strands: roots along the bottom row, tapering to points at the top (image-up = +Y).
    Strand tone darkens at the root and lightens at the tips. Chars: dark..light."""
    rng = random.Random(seed)
    n = n or max(6, int(w * 0.5))
    ys, xs = np.mgrid[0:h, 0:w] + 0.5
    tone = np.full((h, w), -1.0)
    for _ in range(n):
        x0 = rng.uniform(0.2, 0.8) * w
        L = rng.uniform(0.55, 1.0) * h
        lean = (x0 / w - 0.5) * spread * w + rng.uniform(-0.12, 0.12) * w
        wid = rng.uniform(0.9, 1.9) * max(1.0, w / 40)
        base = rng.uniform(0.45, 0.75)
        for k in range(int(L)):
            t = k / max(1.0, L)
            y = h - 1 - k
            x = x0 + lean * t * t + curl * math.sin(t * 3.0) * w * 0.1
            half = wid * (1 - t) ** 0.8 + 0.35
            x0i, x1i = int(math.floor(x - half)), int(math.ceil(x + half))
            for xi in range(max(0, x0i), min(w, x1i + 1)):
                if abs(xi + 0.5 - x) <= half:
                    v = base - root_dark * (1 - t) ** 2 + tip_light * t ** 3 + rng.uniform(-0.04, 0.04)
                    tone[y, xi] = max(tone[y, xi], v)
    mask = tone >= 0
    return quantise(np.clip(tone, 0, 1), mask, chars, dither=0.35)


def eye_art(n, iris=(0.38, 0.5), pupil=0.22, seed=1, slit=False):
    """A glossy animal eye seen face-on: dark limbal ring, iris (chars 0..3), pupil k, glint w, sclera/rim r."""
    ys, xs = np.mgrid[0:n, 0:n] + 0.5
    c = n / 2
    r = np.hypot(xs - c, ys - c) / c
    mask = r < 1.0
    art = [["." for _ in range(n)] for _ in range(n)]
    nz = _vnoise(n, n, 2, seed)
    ang = np.arctan2(ys - c, xs - c)
    for y in range(n):
        for x in range(n):
            if not mask[y, x]:
                continue
            rr = r[y, x]
            if rr > 0.92:
                art[y][x] = "r"
            elif rr > iris[1] * 1.9:
                art[y][x] = "0"
            else:
                streak = 0.5 + 0.5 * math.sin(ang[y, x] * 9 + nz[y, x] * 6)
                t = rr / (iris[1] * 1.9)
                v = 0.25 + 0.55 * (1 - t) * streak + 0.2 * nz[y, x]
                art[y][x] = "0123"[int(np.clip(v * 4, 0, 3))]
            if (slit and abs(xs[y, x] - c) < n * 0.06 and rr < 0.7) or (not slit and rr < pupil):
                art[y][x] = "k"
    gx, gy = int(n * 0.32), int(n * 0.3)
    for dy in range(max(1, n // 9)):
        for dx in range(max(1, n // 9)):
            if mask[gy + dy, gx + dx]:
                art[gy + dy][gx + dx] = "w"
    art[int(n * 0.62)][int(n * 0.64)] = "w"
    return ["".join(r) for r in art]


def mask_art(w, h, seed):
    """Raccoon bandit mask: a dark band with ragged fur edges, darkest round the eyes. Chars A..D."""
    ys, xs = np.mgrid[0:h, 0:w] + 0.5
    u, v = xs / w, ys / h
    top = 0.18 + 0.12 * np.abs(u - 0.5) * 2 + 0.06 * _vnoise(w, h, 3, seed)
    bot = 0.86 - 0.3 * (np.abs(u - 0.5) * 2) ** 2 + 0.07 * _vnoise(w, h, 3, seed + 1)
    mid = np.abs(u - 0.5) < 0.07
    bot = np.where(mid, 0.98, bot)  # the stripe down the nose bridge
    edge = np.minimum(v - top, bot - v)
    mask = edge > 0
    # ragged fur edge: strands poking out
    frng = random.Random(seed)
    for _ in range(int(w * 1.2)):
        x = frng.randrange(w)
        yb = int(((bot[0, x] if frng.random() < 0.6 else top[0, x])) * h)
        L = frng.randint(2, max(3, h // 7))
        d = 1 if yb > h / 2 else -1
        for k in range(L):
            yy = yb + d * k
            if 0 <= yy < h:
                mask[yy, x] = True
    tone = np.clip(0.55 - 0.45 * np.clip(edge * 6, 0, 1) + 0.15 * _vnoise(w, h, 2, seed + 2), 0, 1)
    return quantise(tone, mask, "ABCD", dither=0.4)


def whisker_art(w, h, seed):
    rng = random.Random(seed)
    g = [["." for _ in range(w)] for _ in range(h)]
    for k in range(3):
        y0 = int(h * (0.25 + 0.25 * k))
        bend = rng.uniform(-0.25, 0.25) * h
        for x in range(w):
            t = x / w
            y = int(y0 + bend * t * t)
            if 0 <= y < h and rng.random() < 0.97 - t * 0.2:
                g[y][x] = "w" if t > 0.15 else "d"
    return ["".join(r) for r in g]


# ------------------------------------------------------------------------------------------------ shared
def neck_sleeve(S, style, r0=1.05, r1=1.2, z=-0.15):
    S.loft("neck_sleeve", None, [([0, -2.4, z - 0.15], [r1 * 2.25, r1 * 2.1]), ([0, -1.4, z - 0.05], [r0 * 2.05, r0 * 2.0]),
                                 ([0, -0.3, z], [r0 * 2.1, r0 * 2.15]), ([0, 0.7, z + 0.1], [r0 * 2.25, r0 * 2.3])],
           style, sides=12, rnd=2.2, subdiv=1, caps=(False, False))


def add_eye(S, name, pos, yaw, size, style_eye, lid_style, iris_key, pitch=0.0, art=None, lid=True):
    S.bone(name, None, pos, rot=[pitch, yaw, 0])
    S.prism(name + "_ball", name, 14, [size, size, size * 0.42], [0, 0, 0], style_eye, fs=None, hide=["back"],
            paint={"stamps": [{"face": "front", "at": [0, 0], "art": art or eye_art(int(size * D)), "key": iris_key}]},
            front_scale=[0.72, 0.72])
    if lid:
        n = 14
        pts = [([size * 0.56 * math.sin(2 * math.pi * i / n), size * 0.53 * math.cos(2 * math.pi * i / n), size * 0.12], [0.11, 0.14])
               for i in range(n + 1)]
        S.loft(name + "_lid", name, pts, lid_style, sides=5, rnd=2.0, subdiv=0, caps=(False, False))


def spec(slug, name, desc, bases):
    S = Spec(slug + ("_preview" if PREVIEW else ""), name, desc, D, 3000, colors=128, bases=bases)
    S.light = {"dir": [-0.5, 1.0, 0.75], "strength": 1.0, "gradient": 0.3, "ao": 0.7, "ao_height": 2.5}
    S.normal_strength = 2.2
    S.render = {"background": "#26302c", "hero": [28, 12], "shadow": 0.4}
    S.ramp("proxy", ["#2a2522", "#3b3430", "#4f4741", "#655b53"])
    S.style("proxy", {"ramp": "proxy", "tone": 2, "light": 0.8})
    return S


def preview_body(S):
    if PREVIEW:
        S.loft("proxy_shoulders", None, [([0, -4.6, -0.3], [8.6, 3.8]), ([0, -3.0, -0.3], [7.0, 3.2]), ([0, -2.3, -0.2], [2.6, 2.4])],
               "proxy", sides=10, rnd=2.4, subdiv=1)


# ------------------------------------------------------------------------------------------------ crow
def build_crow():
    S = spec("beast_crow", "Beastkin Crow Head (Capt. Rook Marrowby)",
             "A vain crow's head: glossy blue-black plumage in overlapping rows, a slicked-back crest, shaggy throat "
             "hackles, nasal bristles over a long ridged beak with a gold ring on its tip, dark side-set eyes and a gold "
             "monocle on a fine chain.", ["ibis_scribe", "rexhood_bunny"])
    S.ramp("plume", ["#030305", "#06070a", "#0a0c12", "#10131c", "#171c29", "#20283b", "#2c3752", "#3d4c70", "#566a96", "#7d92bf"])
    S.ramp("beak", ["#060606", "#0e0e0f", "#18181a", "#242427", "#323236", "#45454a", "#5e5e64"])
    S.ramp("gold", ["#2a1a06", "#4a300c", "#6e4a15", "#94671f", "#b8862c", "#d6a640", "#ecc865", "#f8e6a0"])
    S.ramp("eye", ["#0b0705", "#1d120a", "#2e1d10", "#3f2a18"])
    S.ramp("glint", ["#d8dde6", "#ffffff"])
    S.ramp("skin", ["#141416", "#222226", "#303036"])
    S.style("plumage", {"ramp": "plume", "tone": 3.4, "light": 0.6,
                        "brush": {"flow": "path", "length": 2.5, "width": 0.6, "rough": 0.4},
                        "rim": {"light": 1, "dark": 1, "light_shift": 1.8, "dark_shift": -1.0},
                        "layers": [{"id": "rows", "op": "scales", "shape": "round", "along": "x", "size": [0.42, 0.36], "gap": 0.25,
                                    "highlight": 1.6, "shadow": -1.2, "jitter": 0.6},
                                   {"id": "barbs", "op": "stripes", "axis": "path", "period": 0.09, "width": 0.3, "shift": -0.5,
                                    "wobble": 0.4},
                                   {"id": "sheen", "op": "gloss", "post": True, "dash": True, "length": 4, "inset": 1, "density": 0.5,
                                    "shift": 2.2}]})
    S.style("beak", {"ramp": "beak", "tone": 2.6, "light": 0.7, "rim": {"light": 1, "dark": 1, "light_shift": 2.0, "dark_shift": -1.0},
                     "layers": [{"id": "grain", "op": "stripes", "axis": "path", "period": 0.25, "width": 0.15, "shift": 0.8, "wobble": 0.3},
                                {"id": "scuff", "op": "wear", "width": 1, "density": 0.3, "shift": 1.4, "post": True},
                                {"id": "gloss", "op": "gloss", "post": True, "dash": True, "length": 5, "inset": 1, "density": 0.5,
                                 "shift": 2.4}]})
    S.style("gold", {"ramp": "gold", "tone": 5.0, "light": 0.6, "rim": {"light": 1, "dark": 1, "light_shift": 2.0, "dark_shift": -1.4},
                     "layers": [{"id": "wear", "op": "wear", "width": 1, "density": 0.4, "shift": 1.6, "post": True}]})
    S.style("eye", {"ramp": "eye", "tone": 1, "light": 0.0, "brush": {"off": True}, "rim": {"light": 0, "dark": 0}})
    S.style("lid", {"ramp": "skin", "tone": 1.2, "light": 0.5})
    fk = {"s": "plume:5", "C": "plume:6", "b": "plume:4", "a": "plume:3", "k": "plume:1", "w": "plume:8", "d": "plume:2"}
    S.style("feather", {"ramp": "plume", "tone": 4, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                        "art_key": fk})
    S.style("chain", {"ramp": "gold", "tone": 5, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                      "art_key": {"g": "gold:5", "d": "gold:2"}})
    S.mats.update({"plume": {"rough": 0.34, "relief": 1.2, "rough_var": 0.2}, "beak": {"rough": 0.3, "relief": 0.9},
                   "gold": {"metal": 0.9, "rough": 0.3, "relief": 1.0}, "eye": {"rough": 0.05, "relief": 0.1},
                   "glint": {"rough": 0.05, "relief": 0.0}, "skin": {"rough": 0.6, "relief": 0.8}})
    neck_sleeve(S, "plumage", r0=0.98, r1=1.15)
    S.loft("skull", None, [([0, 1.5, -1.75], [1.4, 1.6]), ([0, 1.62, -1.25], [2.3, 2.6]), ([0, 1.72, -0.35], [2.75, 3.0]),
                           ([0, 1.72, 0.5], [2.65, 2.85]), ([0, 1.58, 1.2], [2.15, 2.3]), ([0, 1.45, 1.75], [1.55, 1.6]),
                           ([0, 1.4, 2.1], [1.25, 1.2])], "plumage", sides=14, rnd=2.2, subdiv=2, caps=(True, True))
    # throat under the skull
    S.loft("throat", None, [([0, 0.2, -0.6], [1.9, 1.4]), ([0, 0.55, 0.5], [1.8, 1.3]), ([0, 0.95, 1.4], [1.2, 0.9])], "plumage",
           sides=10, rnd=2.2, subdiv=1)
    # beak: ridged upper mandible, a lower mandible on the jaw joint, a gold ring near the tip
    S.loft("beak_upper", None, [([0, 1.52, 1.85], [1.2, 1.05]), ([0, 1.5, 2.6], [0.95, 0.85]), ([0, 1.4, 3.4], [0.66, 0.62]),
                                ([0, 1.22, 4.1], [0.38, 0.38]), ([0, 1.0, 4.55], [0.14, 0.16]), ([0, 0.88, 4.72], [0.03, 0.03])],
           "beak", sides=6, rnd=2.0, angle=30, subdiv=2, caps=(True, True))
    S.bone("jaw", None, [0, 1.12, 1.75])
    S.loft("beak_lower", "jaw", [([0, 0.0, 0.1], [1.0, 0.48]), ([0, -0.06, 0.9], [0.8, 0.4]), ([0, -0.12, 1.7], [0.52, 0.28]),
                                 ([0, -0.17, 2.35], [0.2, 0.13]), ([0, -0.2, 2.6], [0.04, 0.04])], "beak", sides=6, rnd=2.0,
           subdiv=1, caps=(True, True))
    n = 12
    S.loft("beak_ring", None, [([0.25 * math.sin(2 * math.pi * i / n), 1.25 + 0.24 * math.cos(2 * math.pi * i / n), 3.98], [0.1, 0.13])
                               for i in range(n + 1)], "gold", sides=5, rnd=2.0, subdiv=0, caps=(False, False))
    # eyes (side-set), with the monocle on the left
    ik = {**chars_key("0123", "eye", 0, 3), "k": "eye:0", "w": "glint:1", "r": "skin:0"}
    for sx, nm in ((1, "L"), (-1, "R")):
        add_eye(S, f"eye_{nm}", [sx * 1.08, 2.02, 1.0], sx * 62, 0.52, "eye", "lid", ik, art=eye_art(int(0.52 * D), iris=(0.4, 0.5), pupil=0.24, seed=3))
    m = 16
    S.bone("monocle", "eye_L", [0, 0, 0.16])
    S.loft("monocle_rim", "monocle", [([0.45 * math.sin(2 * math.pi * i / m), 0.45 * math.cos(2 * math.pi * i / m), 0], [0.07, 0.1])
                                      for i in range(m + 1)], "gold", sides=5, rnd=2.0, subdiv=0, caps=(False, False))
    ch = ["." * 3 + ("g" if y % 4 < 2 else "d") + "." * 3 for y in range(int(2.6 * D * 0.5))]
    S.card("monocle_chain", "monocle", "xy", ch, pivot=[0.32, -0.32, 0], style="chain", offset=[0, -len(ch) / (2 * D), 0], rot=[0, 0, 18])
    # nasal bristles over the beak base
    for k, (x, rz) in enumerate(((0.0, 0), (0.32, -18), (-0.32, 18))):
        art = feather(int(0.42 * D), int(0.9 * D), lean=0.0, tip="point", lead=0.5, notches=0, seed=40 + k)
        S.card(f"bristle_{k}", None, "xz", art, pivot=[x, 1.98 - abs(x) * 0.4, 1.7], style="feather", offset=[0, 0, -0.45],
               rot=[-14, rz * 0.4, rz])
    # the slicked-back crest: feathers lying on the crown, tips lifting at the back
    crest = []
    for k in range(8):
        z = 1.15 - k * 0.36
        y = 3.05 + 0.18 * math.sin(k / 7 * math.pi) - 0.02 * k
        L = 1.1 + 0.08 * k
        art = feather(int(0.36 * D * (1 + 0.04 * k)), int(L * D), lean=0.25, tip="round", lead=0.45, notches=1, seed=60 + k)
        for sx in ((-1, 1) if k % 2 else (0,)):
            nm = f"crest_{k}" + ("" if sx == 0 else ("L" if sx > 0 else "R"))
            S.card(nm, None, "yz", art, pivot=[sx * 0.16, y, z], style="feather", offset=[0, L / 2, 0],
                   rot=[-(62 + k * 3), 0, sx * 10])
            crest.append(nm)
    # throat hackles + nape: a ruff of pointed feathers falling over the neck sleeve
    hackles = []
    for k in range(13):
        a = math.radians(-150 + 300 * k / 12)
        x, z = 1.0 * math.sin(a), -0.15 + 1.0 * math.cos(a)
        L = 1.2 + 0.35 * math.cos(a) ** 2
        art = feather(int(0.5 * D), int(L * D), lean=random.Random(k).uniform(-0.3, 0.3), tip="point", lead=0.5, notches=1, seed=80 + k)
        nm = f"hackle_{k}"
        S.card(nm, None, "xy", art, pivot=[x, 0.55 + 0.25 * math.cos(a), z], style="feather", offset=[0, -L / 2, 0],
               rot=[-16, math.degrees(a), 0])
        hackles.append(nm)
    preview_body(S)
    S.clip("idle", 4.0, [
        {"parts": crest, "wave": {"axis": "x", "amp": 2.0, "cycles": 1, "lag": 0.06}},
        {"parts": hackles, "wave": {"axis": "x", "amp": 2.5, "cycles": 1, "lag": 0.05}},
        {"part": "jaw", "keys": [[0, [0, 0, 0]], [2.9, [0, 0, 0]], [3.05, [8, 0, 0]], [3.2, [0, 0, 0]], [4.0, [0, 0, 0]]]},
        {"part": "eye_L", "channel": "scale", "keys": [[0, [0, 0, 0]], [1.6, [0, 0, 0]], [1.66, [0, -0.85, 0]], [1.74, [0, 0, 0]], [4.0, [0, 0, 0]]]},
        {"part": "eye_R", "channel": "scale", "keys": [[0, [0, 0, 0]], [1.6, [0, 0, 0]], [1.66, [0, -0.85, 0]], [1.74, [0, 0, 0]], [4.0, [0, 0, 0]]]},
        {"part": "monocle_chain", "osc": {"axis": "z", "amp": 4, "cycles": 1}},
    ])
    S.clip("flare", 1.6, [
        {"parts": crest, "keys": [[0, [0, 0, 0]], [0.25, [40, 0, 0], "out_back"], [1.2, [34, 0, 0]], [1.6, [0, 0, 0]]]},
        {"parts": hackles, "keys": [[0, [0, 0, 0]], [0.25, [-30, 0, 0], "out_back"], [1.2, [-26, 0, 0]], [1.6, [0, 0, 0]]]},
        {"part": "jaw", "keys": [[0, [0, 0, 0]], [0.2, [24, 0, 0], "out_back"], [0.9, [20, 0, 0]], [1.3, [0, 0, 0]]]},
    ], loop=False)
    return S.save()


# ------------------------------------------------------------------------------------------------ boar
def build_boar():
    S = spec("beast_boar", "Beastkin Boar Head (Bristlebarr)",
             "A big old boar's head: grizzled bristle fur, a stiff mane of bristles from brow to nape, a leathery snout "
             "disc, yellowed tusks curling up from the jaw, small deep-set eyes under heavy brows, leaf ears (one "
             "notched) and pale scars across the snout and cheek.", ["soul_bull", "pipe_otter"])
    S.ramp("fur", ["#0c0907", "#160f0b", "#21170f", "#2c1f15", "#3a2a1d", "#4a3726", "#5c4631", "#70573e", "#866b4f", "#a08566"])
    S.ramp("snout", ["#24191a", "#3a2828", "#553a39", "#70504c", "#8a6660", "#a37e75", "#bb978b"])
    S.ramp("ivory", ["#2f2818", "#4c4229", "#6c6040", "#8e8159", "#ada073", "#c8bc92", "#e0d6b4"])
    S.ramp("eye", ["#0a0604", "#2a1608", "#4a2a0e", "#6e4416"])
    S.ramp("glint", ["#d8dde6", "#ffffff"])
    S.ramp("scar", ["#7a5a50", "#9b786c", "#b8968a"])
    S.style("fur", {"ramp": "fur", "tone": 4.0, "light": 0.6,
                    "brush": {"flow": "path", "length": 3.0, "width": 0.5, "rough": 0.6},
                    "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -1.2},
                    "layers": [{"id": "streaks", "op": "stripes", "axis": "path", "period": 0.11, "width": 0.35, "shift": -1.0,
                                "wobble": 0.8},
                               {"id": "grizzle", "op": "noise", "scale": 0.08, "amount": 1.2},
                               {"id": "mottle", "op": "noise", "scale": 0.9, "amount": 0.8},
                               {"id": "scars", "op": "cracks", "scale": 1.4, "width": 0.035, "ramp": "scar", "tone": 1.2,
                                "faces": ["front", "flanks"]}]})
    S.style("snout", {"ramp": "snout", "tone": 3.6, "light": 0.6, "rim": {"light": 1, "dark": 1, "light_shift": 1.4, "dark_shift": -1.2},
                      "layers": [{"id": "wrinkles", "op": "stripes", "axis": "path", "period": 0.14, "width": 0.22, "shift": -1.0,
                                  "wobble": 1.2},
                                 {"id": "mud", "op": "patches", "scale": 0.5, "threshold": 0.6, "ramp": "fur", "tone": 3},
                                 {"id": "pores", "op": "noise", "scale": 0.05, "amount": 1.0}]})
    S.style("ivory", {"ramp": "ivory", "tone": 4.8, "light": 0.6, "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -1.2},
                      "layers": [{"id": "rings", "op": "stripes", "axis": "path", "period": 0.18, "width": 0.2, "shift": -0.8},
                                 {"id": "stain", "op": "band", "axis": "path", "from": 0.0, "to": 0.35, "shift": -1.6},
                                 {"id": "chips", "op": "wear", "width": 1, "density": 0.4, "shift": 1.4, "post": True}]})
    S.style("eye", {"ramp": "eye", "tone": 1, "light": 0.0, "brush": {"off": True}, "rim": {"light": 0, "dark": 0}})
    S.style("bristle", {"ramp": "fur", "tone": 4, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                        "art_key": chars_key("ABCDEF", "fur", 0, 9)})
    S.mats.update({"fur": {"rough": 0.82, "relief": 1.4, "rough_var": 0.1}, "snout": {"rough": 0.5, "relief": 1.3},
                   "ivory": {"rough": 0.42, "relief": 1.0}, "eye": {"rough": 0.05, "relief": 0.1}, "glint": {"rough": 0.05},
                   "scar": {"rough": 0.6, "relief": 0.6}})
    neck_sleeve(S, "fur", r0=1.3, r1=1.5, z=-0.35)
    S.loft("skull", None, [([0, 1.85, -1.75], [2.1, 2.3]), ([0, 1.95, -1.0], [3.2, 3.3]), ([0, 1.8, -0.05], [3.65, 3.4]),
                           ([0, 1.6, 0.85], [3.3, 3.0]), ([0, 1.35, 1.75], [2.5, 2.3]), ([0, 1.15, 2.6], [1.95, 1.8]),
                           ([0, 1.05, 3.3], [1.72, 1.58]), ([0, 1.0, 3.78], [1.62, 1.5])], "fur", sides=14, rnd=2.3, subdiv=2,
           caps=(True, False))
    S.prism("snout_disc", None, 16, [1.62, 1.5, 0.3], [0, 1.0, 3.82], "snout", front_scale=[0.92, 0.9],
            paint={"stamps": [{"face": "front", "at": [int(1.62 * D * 0.24), int(1.5 * D * 0.38)],
                               "art": ["." + "k" * 14 + "." if 1 <= y <= 24 else "." * 16 for y in range(26)], "key": {"k": "snout:0"}},
                              {"face": "front", "at": [int(1.62 * D * 0.62), int(1.5 * D * 0.38)],
                               "art": ["." + "k" * 14 + "." if 1 <= y <= 24 else "." * 16 for y in range(26)], "key": {"k": "snout:0"}}]})
    S.bone("jaw", None, [0, 0.62, 0.4])
    S.loft("jaw_l", "jaw", [([0, 0, -0.6], [2.6, 1.15]), ([0, -0.06, 0.6], [2.3, 1.0]), ([0, -0.02, 1.7], [1.7, 0.75]),
                            ([0, 0.04, 2.6], [1.25, 0.55]), ([0, 0.1, 3.0], [0.9, 0.4])], "fur", sides=10, rnd=2.2, subdiv=1)
    for sx, nm in ((1, "L"), (-1, "R")):
        S.loft(f"tusk_{nm}", "jaw", [([sx * 0.6, 0.25, 2.45], [0.38, 0.4]), ([sx * 0.82, 0.8, 2.66], [0.32, 0.34]),
                                     ([sx * 1.1, 1.32, 2.55], [0.24, 0.26]), ([sx * 1.28, 1.68, 2.28], [0.14, 0.15]),
                                     ([sx * 1.33, 1.84, 2.06], [0.03, 0.03])], "ivory", sides=7, rnd=2.0, subdiv=1)
        S.loft(f"tusk_up_{nm}", None, [([sx * 0.68, 0.9, 3.15], [0.22, 0.22]), ([sx * 0.86, 1.25, 3.22], [0.16, 0.16]),
                                       ([sx * 1.0, 1.5, 3.1], [0.04, 0.04])], "ivory", sides=6, rnd=2.0, subdiv=1)
        S.loft(f"brow_{nm}", None, [([sx * 0.55, 2.62, 1.55], [0.5, 0.42]), ([sx * 1.15, 2.6, 1.25], [0.62, 0.5]),
                                    ([sx * 1.6, 2.4, 0.75], [0.45, 0.4])], "fur", sides=8, rnd=2.2, subdiv=1)
        S.bone(f"ear_{nm}", None, [sx * 1.3, 3.05, -0.55], rot=[0, 0, -sx * 8])
        S.loft(f"ear_{nm}_l", f"ear_{nm}", [([0, 0, 0], [0.24, 1.0]), ([sx * 0.38, 0.75, 0.08], [0.2, 0.95]),
                                            ([sx * 0.68, 1.35, 0.25], [0.16, 0.62]), ([sx * 0.82, 1.62, 0.36], [0.06, 0.1])],
               "fur", sides=6, rnd=2.4, subdiv=1)
    ik = {**chars_key("0123", "eye", 0, 3), "k": "eye:0", "w": "glint:1", "r": "fur:1"}
    for sx, nm in ((1, "L"), (-1, "R")):
        add_eye(S, f"eye_{nm}", [sx * 1.32, 2.08, 1.08], sx * 52, 0.36, "eye", "snout", ik, pitch=-6,
                art=eye_art(int(0.36 * D), iris=(0.4, 0.5), pupil=0.2, seed=7))
    # the mane: stiff bristles from the brow back over the crown and down the nape
    mane = []
    for k in range(11):
        t = k / 10
        z = 1.2 - 3.3 * t
        y = 3.3 + 0.35 * math.sin(t * math.pi) - 1.8 * max(0.0, t - 0.7) ** 1.5 * 3
        L = 0.9 + 0.7 * math.sin(t * math.pi)
        art = tuft_art(int(0.95 * D), int(L * D), 120 + k, spread=0.35, chars="ABCDEF", root_dark=0.4, tip_light=0.35)
        nm = f"mane_{k}"
        S.card(nm, None, "yz", art, pivot=[0, y - 0.15, z], style="bristle", offset=[0, L / 2, 0], rot=[-(25 + 70 * t), 0, 0])
        mane.append(nm)
    for sx, nm in ((1, "L"), (-1, "R")):
        for k in range(3):
            L = 0.8 + 0.15 * k
            art = tuft_art(int(0.8 * D), int(L * D), 140 + k + (sx > 0) * 5, spread=0.6, chars="ABCDEF", tip_light=0.4)
            S.card(f"cheek_{nm}{k}", None, "xy", art, pivot=[sx * (1.55 - 0.1 * k), 1.05 + 0.35 * k, -0.2 - 0.25 * k], style="bristle",
                   offset=[0, L / 2, 0], rot=[-20, sx * (70 + 8 * k), sx * (-80 - 10 * k)])
    preview_body(S)
    S.clip("idle", 5.0, [
        {"parts": mane, "wave": {"axis": "x", "amp": 2.0, "cycles": 1, "lag": 0.05}},
        {"part": "ear_L", "keys": [[0, [0, 0, 0]], [1.0, [0, 0, 0]], [1.12, [10, 0, -12]], [1.3, [0, 0, 0]], [5.0, [0, 0, 0]]]},
        {"part": "ear_R", "keys": [[0, [0, 0, 0]], [3.2, [0, 0, 0]], [3.32, [10, 0, 12]], [3.5, [0, 0, 0]], [5.0, [0, 0, 0]]]},
        {"part": "snout_disc", "channel": "scale", "osc": {"amp": [0.04, 0.05, 0], "cycles": 5, "shape": "pulse"}},
        {"part": "jaw", "osc": {"axis": "x", "amp": 1.5, "cycles": 2}},
    ])
    S.clip("flare", 1.6, [
        {"parts": mane, "keys": [[0, [0, 0, 0]], [0.2, [26, 0, 0], "out_back"], [1.2, [22, 0, 0]], [1.6, [0, 0, 0]]]},
        {"part": "ear_L", "keys": [[0, [0, 0, 0]], [0.2, [-30, 0, 10]], [1.2, [-26, 0, 8]], [1.6, [0, 0, 0]]]},
        {"part": "ear_R", "keys": [[0, [0, 0, 0]], [0.2, [-30, 0, -10]], [1.2, [-26, 0, -8]], [1.6, [0, 0, 0]]]},
        {"part": "jaw", "keys": [[0, [0, 0, 0]], [0.2, [14, 0, 0], "out_back"], [1.0, [12, 0, 0]], [1.4, [0, 0, 0]]]},
        {"part": "snout_disc", "channel": "scale", "keys": [[0, [0, 0, 0]], [0.15, [0.12, 0.14, 0]], [0.4, [0, 0, 0]], [0.55, [0.12, 0.14, 0]], [0.8, [0, 0, 0]]]},
    ], loop=False)
    return S.save()


# ------------------------------------------------------------------------------------------------ raccoon
def build_raccoon():
    S = spec("beast_raccoon", "Beastkin Raccoon Head (Mags)",
             "A raccoon's head: grizzled grey-brown fur, the black bandit mask round bright eyes with white brows, a "
             "dark stripe down the nose to a glossy black nose, white muzzle and whiskers, fluffy cheek ruffs and round "
             "white-rimmed ears.", ["pipe_otter", "rexhood_bunny"])
    S.ramp("fur", ["#100f10", "#1c1a1b", "#2a2728", "#3b3735", "#4f4945", "#655d57", "#7d746c", "#978e85", "#b4aca2", "#d6d0c6"])
    S.ramp("white", ["#7f7a72", "#a39e95", "#c4bfb5", "#dedad0", "#efece4"])
    S.ramp("nose", ["#040404", "#0c0c0d", "#19191b", "#2b2b2e"])
    S.ramp("eye", ["#050302", "#140b05", "#24150a", "#352010"])
    S.ramp("glint", ["#d8dde6", "#ffffff"])
    S.ramp("pink", ["#3a2626", "#5a3a38", "#7a524e"])
    S.style("fur", {"ramp": "fur", "tone": 5.0, "light": 0.6,
                    "brush": {"flow": "path", "length": 3.0, "width": 0.5, "rough": 0.6},
                    "rim": {"light": 1, "dark": 1, "light_shift": 1.6, "dark_shift": -1.2},
                    "layers": [{"id": "streaks", "op": "stripes", "axis": "path", "period": 0.1, "width": 0.35, "shift": -1.0,
                                "wobble": 0.8},
                               {"id": "grizzle", "op": "noise", "scale": 0.07, "amount": 1.3},
                               {"id": "muzzle", "op": "band", "axis": "path", "from": 0.72, "to": 1.0, "ramp": "white", "tone": 3.0},
                               {"id": "nose_stripe", "op": "band", "axis": "x", "from": -0.11, "to": 0.11, "ramp": "fur", "tone": 0.8},
                               {"id": "mottle", "op": "noise", "scale": 0.9, "amount": 0.7}]})
    S.style("fur_plain", {"ramp": "fur", "tone": 4.6, "light": 0.6, "brush": {"flow": "path", "length": 3.0, "width": 0.5, "rough": 0.6},
                          "layers": [{"id": "streaks", "op": "stripes", "axis": "path", "period": 0.1, "width": 0.35, "shift": -1.0,
                                      "wobble": 0.8},
                                     {"id": "grizzle", "op": "noise", "scale": 0.07, "amount": 1.3},
                                     {"id": "rim", "op": "band", "axis": "path", "from": 0.75, "to": 1.0, "ramp": "white", "tone": 3.4}]})
    S.style("nose", {"ramp": "nose", "tone": 1.6, "light": 0.7, "rim": {"light": 1, "dark": 1, "light_shift": 2.0, "dark_shift": -0.6},
                     "layers": [{"id": "pebble", "op": "noise", "scale": 0.04, "amount": 1.2},
                                {"id": "wet", "op": "gloss", "post": True, "dash": True, "length": 3, "inset": 1, "density": 0.6, "shift": 2.2}]})
    S.style("eye", {"ramp": "eye", "tone": 1, "light": 0.0, "brush": {"off": True}, "rim": {"light": 0, "dark": 0}})
    S.style("lid", {"ramp": "nose", "tone": 1.0, "light": 0.5})
    S.style("tuft", {"ramp": "fur", "tone": 4, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                     "art_key": {**chars_key("ABCDEF", "fur", 3, 9)}})
    S.style("tuft_white", {"ramp": "white", "tone": 3, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                           "art_key": {**chars_key("ABCDEF", "white", 0, 4)}})
    S.style("mask", {"ramp": "fur", "tone": 1, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                     "art_key": {**chars_key("ABCD", "fur", 0, 3)}})
    S.style("whisker", {"ramp": "white", "tone": 3, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                        "art_key": {"w": "white:4", "d": "white:1"}})
    S.mats.update({"fur": {"rough": 0.82, "relief": 1.3}, "white": {"rough": 0.8, "relief": 1.0}, "nose": {"rough": 0.22, "relief": 1.2},
                   "eye": {"rough": 0.05, "relief": 0.1}, "glint": {"rough": 0.05}, "pink": {"rough": 0.6}})
    neck_sleeve(S, "fur_plain", r0=1.0, r1=1.15)
    S.loft("skull", None, [([0, 1.62, -1.55], [2.0, 2.2]), ([0, 1.7, -0.75], [3.0, 2.9]), ([0, 1.58, 0.15], [3.35, 2.75]),
                           ([0, 1.45, 0.95], [2.6, 2.15]), ([0, 1.27, 1.65], [1.6, 1.4]), ([0, 1.12, 2.25], [0.98, 0.86]),
                           ([0, 1.05, 2.68], [0.56, 0.5])], "fur", sides=14, rnd=2.3, subdiv=2, caps=(True, True))
    S.loft("chin", None, [([0, 0.5, -0.5], [2.2, 1.2]), ([0, 0.65, 0.6], [1.9, 1.0]), ([0, 0.85, 1.7], [0.9, 0.5])], "fur_plain",
           sides=10, rnd=2.2, subdiv=1)
    S.taper("nose_tip", None, [0.5, 0.36, 0.32], [0, 1.13, 2.8], "nose", fs=(0.8, 0.7), chamfer=0.08)
    ik = {**chars_key("0123", "eye", 0, 3), "k": "eye:0", "w": "glint:1", "r": "nose:0"}
    for sx, nm in ((1, "L"), (-1, "R")):
        add_eye(S, f"eye_{nm}", [sx * 0.78, 1.92, 1.32], sx * 34, 0.42, "eye", "lid", ik, art=eye_art(int(0.42 * D), iris=(0.45, 0.5), pupil=0.3, seed=11))
        S.bone(f"ear_{nm}", None, [sx * 1.05, 2.85, -0.45], rot=[0, -sx * 18, -sx * 10])
        S.loft(f"ear_{nm}_l", f"ear_{nm}", [([0, 0, 0], [0.22, 1.0]), ([sx * 0.15, 0.5, 0], [0.2, 1.05]), ([sx * 0.25, 0.85, 0], [0.16, 0.78]),
                                            ([sx * 0.3, 1.02, 0], [0.08, 0.2])], "fur_plain", sides=6, rnd=2.4, subdiv=1)
    # the bandit mask (three cards following the face) and white brows above it
    for k, (x, yaw, w) in enumerate(((0.0, 0, 1.3), (0.95, 46, 1.2), (-0.95, -46, 1.2))):
        art = mask_art(int(w * D), int(0.85 * D), 200 + k)
        z = 1.52 if k == 0 else 1.02
        S.card(f"mask_{k}", None, "xy", art, pivot=[x, 1.95, z], style="mask", rot=[-8, yaw, 0])
    for sx, nm in ((1, "L"), (-1, "R")):
        art = tuft_art(int(0.7 * D), int(0.42 * D), 220 + (sx > 0), spread=1.2, chars="ABCDEF", tip_light=0.3)
        S.card(f"brow_{nm}", None, "xy", art, pivot=[sx * 0.72, 2.32, 1.4], style="tuft_white", offset=[0, 0.12, 0],
               rot=[-30, sx * 30, -sx * 70])
    # cheek ruffs and whiskers
    ruff = []
    for sx, nm in ((1, "L"), (-1, "R")):
        for k in range(3):
            L = 0.95 + 0.1 * k
            art = tuft_art(int(0.85 * D), int(L * D), 240 + k + (sx > 0) * 7, spread=0.8, chars="ABCDEF", tip_light=0.45)
            n = f"ruff_{nm}{k}"
            S.card(n, None, "xy", art, pivot=[sx * (1.45 - 0.05 * k), 0.95 + 0.38 * k, 0.35 - 0.3 * k],
                   style="tuft_white" if k == 0 else "tuft", offset=[0, L / 2, 0], rot=[-10, sx * (75 + 6 * k), sx * (-72 - 14 * k)])
            ruff.append(n)
        for k in range(2):
            art = whisker_art(int(1.5 * D), int(0.4 * D), 260 + k + (sx > 0) * 3)
            S.card(f"whisker_{nm}{k}", None, "xy", art, pivot=[sx * 0.38, 1.0 - 0.12 * k, 2.35], style="whisker",
                   offset=[sx * 0.75, 0, 0], rot=[0, -sx * 30, -sx * (8 + 12 * k)])
    preview_body(S)
    S.clip("idle", 4.0, [
        {"part": "ear_L", "keys": [[0, [0, 0, 0]], [0.8, [0, 0, 0]], [0.9, [-14, 0, 8]], [1.05, [0, 0, 0]], [4.0, [0, 0, 0]]]},
        {"part": "ear_R", "keys": [[0, [0, 0, 0]], [2.6, [0, 0, 0]], [2.7, [-14, 0, -8]], [2.85, [0, 0, 0]], [4.0, [0, 0, 0]]]},
        {"part": "eye_L", "channel": "scale", "keys": [[0, [0, 0, 0]], [1.8, [0, 0, 0]], [1.86, [0, -0.85, 0]], [1.94, [0, 0, 0]], [4.0, [0, 0, 0]]]},
        {"part": "eye_R", "channel": "scale", "keys": [[0, [0, 0, 0]], [1.8, [0, 0, 0]], [1.86, [0, -0.85, 0]], [1.94, [0, 0, 0]], [4.0, [0, 0, 0]]]},
        {"parts": ruff, "wave": {"axis": "x", "amp": 2.0, "cycles": 1, "lag": 0.1}},
        {"part": "nose_tip", "channel": "scale", "osc": {"amp": [0.05, 0.06, 0], "cycles": 6, "shape": "pulse"}},
    ])
    S.clip("flare", 1.6, [
        {"part": "ear_L", "keys": [[0, [0, 0, 0]], [0.2, [-34, 0, 22], "out_back"], [1.2, [-30, 0, 18]], [1.6, [0, 0, 0]]]},
        {"part": "ear_R", "keys": [[0, [0, 0, 0]], [0.2, [-34, 0, -22], "out_back"], [1.2, [-30, 0, -18]], [1.6, [0, 0, 0]]]},
        {"parts": ruff, "keys": [[0, [0, 0, 0]], [0.2, [-24, 0, 0], "out_back"], [1.2, [-20, 0, 0]], [1.6, [0, 0, 0]]]},
    ], loop=False)
    return S.save()


if __name__ == "__main__":
    print(build_crow())
    print(build_boar())
    print(build_raccoon())
