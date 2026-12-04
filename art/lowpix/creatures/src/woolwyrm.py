"""Dumpling the Woolwyrm (sheep-dragon). Kitbashed from the owner's lowpix specs:
  * polar_bear_cub.json  - body mass layout (body / belly split, stubby leg + paw joints, fluff tufts breaking the outline)
  * dragonling_baby.json - wing rig (wing bone -> arm -> membrane card -> tip bone -> fingers), tail joint chain,
                           head / snout / jaw / horn hierarchy, the jaw hinge and the dragon idle beats
Rebuilt as lofts at high density with a photobashed fleece (Poly Haven curly_teddy_natural, CC0).
Run: python3 art/lowpix/creatures/src/woolwyrm.py [--quick] [--strips] [--no-publish]
"""
from __future__ import annotations

import copy
import sys

import lpkit as K
from eyes import eye_art, eye_strip
from lpkit import R, arc, keys, loft, osc, part, timeline, wave

CID = "woolwyrm"
DENSITY = 19.0
DRAGON = K.base("dragonling_baby")
BEAR = K.base("polar_bear_cub")

EYE = dict(skin="#2b2623", skin_dark="#120f0e", iris="#d69a2a", iris_dark="#6a3a0e", pupil_kind="hbar", pupil=0.40,
           up=0.40, lo=0.06, look_l=(0.35, -0.25), look_r=(-0.2, 0.32), sclera="#e6dccb", rim=0.22)
EYE_SIZE = (2.6, 1.95)
FLEECE_PHOTO = "polyhaven:curly_teddy_natural"
LEATHER = "polyhaven:brown_leather"
PORES = "polyhaven:leather_white"

PALETTE = {
    "fleece": ["#3e3529", "#5c5141", "#7c705c", "#9a8e77", "#b5aa91", "#cbc1a8", "#dcd3bd", "#e9e2cf", "#f4efe2"],
    "dirt": ["#2e261e", "#46392d", "#5f503f", "#786852", "#918167", "#a6977d"],
    "face": ["#141110", "#1e1a18", "#29231f", "#342d28", "#403832", "#4d443d", "#5c5249", "#6e6357"],
    "lip": ["#241a19", "#352624", "#46332f", "#58403a", "#6b4f47", "#7f6056"],
    "belly": ["#4f1d14", "#743022", "#984633", "#b65f47", "#cd7a5e", "#de9677", "#ebb294", "#f5cdb3"],
    "horn": ["#2f2820", "#4b4135", "#685c4d", "#867a68", "#a39783", "#bdb29d", "#d3c9b4", "#e5ddca"],
    "nose": ["#030303", "#090808", "#121010", "#1d1a19", "#2c2827", "#413c3a", "#5d5754"],
    "ember": ["#2a0603", "#521004", "#86230a", "#bb420f", "#e86c1c", "#ffa23d", "#ffd88a", "#fff3cf"],
    "claw": ["#191512", "#2e2822", "#463d34", "#62574b", "#82766a", "#a2988a"],
    "membrane": ["#2e1a17", "#472823", "#623a32", "#7d4f44", "#966659", "#ad7f71", "#c29a8b"],
    "tooth": ["#5a503e", "#857a64", "#ada38a", "#cdc4ab", "#e4ddc8", "#f3efe2"],
}


def styles():
    fleece_photo = {"op": "photo", "src": FLEECE_PHOTO, "scale": 13, "mode": "colour", "ramps": ["fleece"],
                    "relight": 0.35, "tint": "#f2e3c4", "tint_amount": 0.45, "shade": 0.16}
    dirt_photo = {"op": "photo", "src": FLEECE_PHOTO, "scale": 13, "mode": "colour", "ramps": ["dirt"],
                  "relight": 0.35, "tint": "#8a7558", "tint_amount": 0.8, "shade": 0.16}
    locks = {"op": "fur", "id": "locks", "size": [1.5, 1.25], "length": 1.5, "curl": 0.75, "point": 0.55,
             "taper": 0.35, "gradient": 1.0, "edge": 0.4, "side": 0.5, "outline": -0.3, "strands": 0.3,
             "under": -1.25, "shadow": -0.8, "jitter": 0.5, "flow": [0, -1, -0.35], "flow_cap": [0, 0, -1]}
    return {
        "fleece": {"ramp": "fleece", "tone": 5.2, "light": 1.0, "dither": 0.0,
                   "layers": [
                       {"op": "band", "id": "grime", "axis": "y", "from": -1.0, "to": -0.42, "wobble": 0.22,
                        "wobble_scale": 2.5, "ramp": "dirt", "tone": 3.0},
                       {"op": "patches", "id": "dirt", "scale": 3.2, "threshold": 0.64, "octaves": 3, "ramp": "dirt",
                        "tone": 3.4, "seed": 4},
                       fleece_photo, dirt_photo, locks,
                       {"op": "noise", "scale": 4.0, "amount": 0.7, "octaves": 3, "seed": 9},
                   ]},
        "face": {"ramp": "face", "tone": 3.8, "light": 1.0, "dither": 0.35,
                 "layers": [
                     {"op": "noise", "scale": 1.6, "amount": 0.7, "octaves": 3, "seed": 2},
                     {"op": "photo", "src": LEATHER, "scale": 5, "amount": 1.1},
                     {"op": "fur", "id": "hair", "size": [0.22, 0.42], "length": 1.6, "curl": 0.1, "point": 1.0,
                      "gradient": 0.5, "edge": 0.25, "side": 0.25, "outline": -0.2, "strands": 0.6, "under": -0.5,
                      "shadow": -0.4, "jitter": 0.35, "flow": [0, -0.35, -1], "flow_cap": [0, -1, 0]},
                 ]},
        "belly": {"ramp": "belly", "tone": 3.8, "light": 1.0, "dither": 0.3,
                  "layers": [
                      {"op": "scales", "along": "z", "size": [0.95, 0.75], "shape": "round", "gradient": 1.3,
                       "rim": -1.2, "shadow": -1.8, "jitter": 0.5},
                      {"op": "photo", "src": LEATHER, "scale": 4, "amount": 0.8},
                      {"op": "noise", "scale": 2.0, "amount": 0.5, "seed": 5},
                  ]},
        "horn": {"ramp": "horn", "tone": 4.4, "light": 1.0, "dither": 0.3,
                 "layers": [
                     {"op": "stripes", "axis": "path", "period": 0.42, "width": 0.3, "shift": -1.1, "wobble": 0.2},
                     {"op": "gradient", "axis": "path", "amount": -1.2},
                     {"op": "photo", "src": LEATHER, "scale": 3, "amount": 1.2},
                     {"op": "noise", "scale": 1.2, "amount": 0.5, "seed": 3},
                 ]},
        "nose": {"ramp": "nose", "tone": 2.6, "light": 1.0, "dither": 0.25,
                 "layers": [
                     {"op": "photo", "src": PORES, "scale": 2.2, "amount": 2.2},
                     {"op": "noise", "scale": 0.8, "amount": 0.5, "seed": 7},
                 ]},
        "ember": {"ramp": "ember", "tone": 2.4, "light": 0.0, "dither": 0.2,
                  "layers": [{"op": "noise", "scale": 0.8, "amount": 1.2, "seed": 13},
                             {"op": "gradient", "axis": "y", "amount": 1.0}]},
        "claw": {"ramp": "claw", "tone": 2.8, "light": 1.0, "dither": 0.2,
                 "layers": [{"op": "stripes", "axis": "path", "period": 0.3, "width": 0.4, "shift": -0.6},
                            {"op": "gradient", "axis": "path", "amount": 1.2}]},
        "membrane": {"ramp": "membrane", "tone": 3.6, "light": 0.6, "dither": 0.3,
                     "layers": [{"op": "noise", "scale": 0.9, "amount": 0.8, "seed": 21},
                                {"op": "stripes", "axis": "x", "period": 0.9, "width": 0.12, "shift": -1.2,
                                 "wobble": 0.35}]},
        "tooth": {"ramp": "tooth", "tone": 3.6, "light": 1.0,
                  "layers": [{"op": "gradient", "axis": "z", "amount": 1.0}]},
    }


def membrane_art(w, h, seed, ragged=0.18):
    """Crumpled little wing membrane: scalloped trailing edge between finger tips (cols = w, rows = h)."""
    import numpy as np
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w]
    u, v = (xx + 0.5) / w, (yy + 0.5) / h          # u along the arm (root -> tip), v 0 at arm .. 1 trailing edge
    edge = 0.92 - 0.55 * u ** 1.4                    # trailing edge narrows toward the tip
    scal = 0.11 * np.abs(np.sin(u * np.pi * 3.0)) + ragged * 0.25 * rng.random(w)[None, :]
    m = (v < edge - scal) & (u < 0.98)
    return ["".join("m" if m[y, x] else "." for x in range(w)) for y in range(h)]


def fin_art(w, h):
    import numpy as np
    yy, xx = np.mgrid[0:h, 0:w]
    u, v = (xx + 0.5) / w, 1 - (yy + 0.5) / h       # u along the tail (back -> front), v up
    top = 0.95 * np.sin(np.clip(u, 0, 1) * np.pi) ** 0.8 * (0.55 + 0.45 * u) - 0.12 * np.abs(np.sin(u * 9.4))
    m = v < top
    return ["".join("f" if m[y, x] else "." for x in range(w)) for y in range(h)]


def make_spec(density=DENSITY):
    P = []
    # ---------------------------------------------------------------- body (bear-cub body/belly split, sheep egg)
    P.append(loft("body", [R([0, 0.5, -10.4], [3.0, 3.0]), R([0, 0.4, -9.3], [10.2, 9.6]), R([0, 0.2, -6.4], [14.6, 13.4]),
                           R([0, 0.2, -2.0], [16.4, 14.4]), R([0, 0.5, 2.4], [15.8, 14.0]), R([0, 1.1, 6.0], [13.0, 12.2]),
                           R([0, 1.8, 8.5], [8.6, 9.0]), R([0, 2.1, 9.9], [3.2, 3.4])],
                  pivot=[0, 8.6, 0], sides=16, subdiv=1, style="fleece"))
    P.append(loft("belly", [R([0, 0.6, -8.6], [6.0, 4.0]), R([0, 0.1, -6.6], [13.2, 8.0]), R([0, -0.3, -2.6], [16.8, 9.6]),
                            R([0, -0.2, 1.8], [16.4, 9.4]), R([0, 0.3, 5.4], [13.0, 8.0]), R([0, 0.8, 7.4], [7.0, 5.0])],
                  parent="body", pivot=[0, -2.6, 0], sides=16, subdiv=1, style="fleece",
                  paint={"layers": [{"op": "band", "id": "under", "axis": "around", "from": 0.36, "to": 0.64,
                                     "wobble": 0.05, "wobble_scale": 3, "ramp": "belly", "tone": 3.6},
                                    {"op": "spots", "id": "chest", "centers": [[0, -2.6, 6.2, 3.4]], "ramp": "belly",
                                     "tone": 3.8, "roughness": 0.45, "rough_scale": 1.5}]}))
    # fleece clumps that break the outline (bear-cub fluff tufts, rebuilt as lofted locks on the body surface)
    clumps = [(0.16, 0.0, 4.6), (0.31, 0.02, 5.6), (0.47, -0.01, 6.0), (0.63, 0.01, 5.6), (0.78, 0.0, 4.6),
              (0.22, 0.11, 5.0), (0.40, 0.1, 5.6), (0.58, 0.12, 5.4), (0.74, 0.1, 4.6),
              (0.25, -0.1, 5.0), (0.43, -0.11, 5.6), (0.60, -0.1, 5.2), (0.76, -0.12, 4.4),
              (0.18, 0.2, 4.8), (0.36, 0.21, 5.4), (0.54, 0.2, 5.6), (0.70, 0.21, 4.8),
              (0.20, -0.2, 4.8), (0.38, -0.2, 5.6), (0.56, -0.21, 5.2), (0.72, -0.2, 4.8),
              (0.30, 0.29, 4.8), (0.50, 0.3, 5.0), (0.32, -0.29, 4.8), (0.52, -0.3, 5.0),
              (0.06, 0.08, 4.2), (0.06, -0.08, 4.2)]
    for i, (t, a, s) in enumerate(clumps):
        k = s / 5.0
        P.append(loft(f"wool_{i}", [R([0, -1.3 * k, 0], [3.4 * k, 3.0 * k]), R([0, -0.3 * k, 0], [5.0 * k, 4.4 * k]),
                                     R([0, 0.55 * k, 0], [4.4 * k, 3.9 * k]), R([0, 1.12 * k, 0], [2.7 * k, 2.4 * k]),
                                     R([0, 1.38 * k, 0], [0.6 * k, 0.5 * k])],
                      parent="body", pivot=[0, 0, 0], sides=8, subdiv=0, caps=[False, True], style="fleece",
                      attach={"t": t, "around": a % 1.0, "offset": -0.35, "align": "surface"}, up=[0, 0, 1],
                      rotation=[0, (i * 47) % 90, 0]))
    # ---------------------------------------------------------------- legs (bear-cub leg -> paw joints, shortened)
    for nm, z, x in (("f", 4.7, 5.0), ("b", -4.6, 5.3)):
        P.append(loft(f"leg_{nm}", [R([0, 0.6, 0], [3.7, 3.7]), R([0, -1.8, 0.1], [3.5, 3.5]), R([0, -4.0, 0.2], [3.1, 3.1])],
                      parent="body", pivot=[x, -3.4, z], sides=10, subdiv=1, mirror=True, style="face", up=[0, 0, 1]))
        P.append(loft(f"foot_{nm}", [R([0, -0.5, -1.4], [2.7, 1.5]), R([0, -0.4, -0.3], [3.7, 2.1]), R([0, -0.6, 1.1], [3.8, 1.7]),
                                     R([0, -0.8, 1.9], [2.6, 1.0])],
                      parent=f"leg_{nm}", pivot=[0, -4.0, 0.2], sides=10, subdiv=0, style="face"))
        for c, cx in enumerate((-1.05, 0.0, 1.05)):
            P.append(loft(f"claw_{nm}{c}", [R([0, 0, 0], [0.75, 0.55]), R([0, -0.2, 0.55], [0.55, 0.42]), R([0, -0.45, 0.9], [0.0, 0.0])],
                          parent=f"foot_{nm}", pivot=[cx, -0.85, 1.75], sides=6, subdiv=1, style="claw"))
    # ---------------------------------------------------------------- neck + head (dragonling neck/head/snout/jaw)
    P.append(loft("neck", [R([0, -0.4, -1.4], [10.0, 9.6]), R([0, 0.4, 1.4], [9.0, 8.4]), R([0, 0.9, 3.2], [7.0, 6.6])],
                  parent="body", pivot=[0, 2.6, 7.6], sides=12, subdiv=1, style="fleece"))
    P.append(loft("head", [R([0, 0.9, -1.8], [5.0, 5.2]), R([0, 1.0, 0.2], [6.2, 6.4]), R([0, 0.6, 2.6], [5.8, 5.6]),
                           R([0, -0.2, 4.8], [4.6, 4.3]), R([0, -0.6, 6.6], [3.9, 3.5]), R([0, -0.7, 7.5], [2.9, 2.4])],
                  parent="neck", pivot=[0, 1.1, 3.3], sides=12, rnd=2.2, subdiv=2, style="face"))
    P.append(loft("topknot", [R([0, -1.0, 0], [4.8, 4.2]), R([0, 0.2, 0], [5.2, 4.6]), R([0, 1.0, 0], [3.9, 3.5]),
                              R([0, 1.55, 0], [1.6, 1.4]), R([0, 1.7, 0], [0.2, 0.2])],
                  parent="head", pivot=[0, 3.2, -0.2], sides=9, subdiv=1, style="fleece", up=[0, 0, 1], rotation=[-12, 0, 0]))
    P.append(loft("nose", [R([0, 0, -0.7], [3.9, 2.6]), R([0, 0.15, 0.4], [4.6, 3.0]), R([0, 0.05, 1.25], [4.2, 2.6]),
                           R([0, -0.1, 1.75], [2.8, 1.5])],
                  parent="head", pivot=[0, -0.4, 7.1], sides=12, subdiv=2, style="nose"))
    for s, x in (("l", 1.0), ("r", -1.0)):
        P.append(part(f"nostril_{s}", "prism", parent="nose", pivot=[x, 0.15, 1.62], sides=8, size=[1.0, 0.55, 0.3],
                      rotation=[8, 18 if x > 0 else -18, 0], style="ember", paint={"tone": 1.6}))
    P.append(loft("jaw", [R([0, 0, -0.2], [4.4, 1.5]), R([0, -0.25, 2.4], [4.0, 1.8]), R([0, -0.15, 4.8], [3.4, 1.7]),
                          R([0, 0.1, 6.5], [3.0, 1.3]), R([0, 0.25, 7.2], [2.0, 0.9])],
                  parent="head", pivot=[0, -2.15, 1.5], sides=10, subdiv=1, style="face",
                  paint={"layers": [{"op": "band", "id": "lip", "axis": "y", "from": 0.5, "to": 1.0, "wobble": 0.08,
                                     "ramp": "lip", "tone": 2.4}]}))
    P.append(part("tooth", "prism", parent="jaw", pivot=[1.3, 0.4, 6.3], sides=6, size=[0.8, 0.7, 1.5],
                  front_scale=[0.3, 0.34], offset=[0, 0, 0.75], rotation=[-100, 0, -14], style="tooth"))
    P.append(loft("maw", [R([0, 0, -2.2], [3.2, 1.0]), R([0, 0.05, 1.8], [3.3, 1.4]), R([0, 0, 3.8], [2.4, 1.0])],
                  parent="head", pivot=[0, -1.55, 3.4], sides=8, subdiv=1, style="ember"))
    ew, eh = EYE_SIZE
    cols, rows = max(4, round(ew * density)), max(3, round(eh * density))
    for s, x, side in (("l", 2.86, +1), ("r", -2.86, -1)):
        art, key = eye_art(EYE, side, cols, rows)
        P.append(part(f"eye_{s}", "card", parent="head", pivot=[x * 0.98, 1.7, 3.1], plane="xy",
                      rotation=[6, 46 if x > 0 else -46, 0], art=art, paint={"art_key": key, "light": 0.0, "brush": {"off": True}}))
        P.append(loft(f"brow_{s}", [R([0, 0, -1.3], [0.5, 0.4]), R([0, 0.1, -0.2], [1.2, 0.75]), R([0, 0.05, 0.9], [1.0, 0.6]),
                                    R([0, -0.15, 1.5], [0.3, 0.3])],
                      parent="head", pivot=[x * 0.9, 2.35, 2.9], sides=7, subdiv=1, style="face",
                      rotation=[0, 46 if x > 0 else -46, 0]))
    P.append(loft("ear", [R([0, 0, 0], [0.5, 1.2], roll=20), R([1.2, -0.7, -0.2], [0.55, 2.3], roll=30),
                          R([2.3, -1.6, -0.3], [0.45, 2.1], roll=35), R([3.0, -2.3, -0.3], [0.3, 0.7], roll=35)],
                  parent="head", pivot=[2.6, 1.7, -0.5], sides=8, subdiv=1, mirror=True, style="face"))
    horn = [R(p, [s, s]) for p, s in zip([[0, 0, 0], [0.5, 0.75, -0.65], [1.15, 0.95, -1.45], [1.85, 0.45, -1.9],
                                          [2.3, -0.45, -1.6], [2.3, -1.1, -0.8], [2.0, -1.25, -0.05], [1.75, -1.0, 0.35]],
                                         [2.1, 2.0, 1.85, 1.65, 1.4, 1.1, 0.75, 0.25])]
    P.append(loft("horn", horn, parent="head", pivot=[2.0, 2.9, 0.0], sides=8, subdiv=1, mirror=True, style="horn"))
    # ---------------------------------------------------------------- wings (dragonling wing rig, shrunk + crumpled)
    dw = K.base_part(DRAGON, "wing_l")
    P.append(part("wing", "bone", parent="body", pivot=[4.3, 6.3, 3.6],
                  rotation=[dw["rotation"][0] * 0.2, dw["rotation"][1] * -1.0, dw["rotation"][2] * 1.1], mirror=True))
    P.append(loft("wing_arm", [R([0, 0, 0], [1.0, 0.9]), R([1.9, 0.15, 0], [0.8, 0.7]), R([3.5, 0, 0], [0.6, 0.55])],
                  parent="wing", pivot=[0, 0, 0], sides=6, subdiv=1, style="face"))
    mw, mh = 3.6, 3.0
    P.append(part("wing_m", "card", parent="wing", pivot=[1.8, -0.05, -1.45], plane="xz",
                  art=membrane_art(round(mw * density), round(mh * density), 1), style="membrane",
                  flip_on_mirror=True, paint={"art_key": {"m": "membrane:3"}}))
    P.append(part("wing_tip", "bone", parent="wing", pivot=[3.5, 0, 0], rotation=[0, -18, -40]))
    P.append(part("wing_tip_m", "card", parent="wing_tip", pivot=[1.4, -0.05, -1.15], plane="xz",
                  art=membrane_art(round(2.8 * density), round(2.3 * density), 2, 0.3), style="membrane",
                  flip_on_mirror=True, paint={"art_key": {"m": "membrane:3"}}))
    for f, (yaw, ln) in enumerate(((8, 3.0), (38, 2.6), (68, 2.0))):
        P.append(loft(f"wing_finger{f}", [R([0, 0, 0], [0.45, 0.4]), R([ln * 0.6, 0.05, 0], [0.32, 0.3]), R([ln, 0, 0], [0.05, 0.05])],
                      parent="wing_tip", pivot=[0, 0, 0], rotation=[0, yaw, 0], sides=5, subdiv=1, style="face"))
    # ---------------------------------------------------------------- tail (dragonling tail chain as one chain loft)
    P.append(loft("tail", [R([0, 0, 0], [5.6, 5.0]), R([0, -2.0, -2.6], [4.3, 3.7]), R([0, -3.7, -5.0], [3.2, 2.7]),
                           R([0, -4.7, -7.4], [2.2, 1.9]), R([0, -5.0, -9.5], [1.2, 1.0]), R([0, -4.4, -10.9], [0.15, 0.15])],
                  parent="body", pivot=[0, -0.4, -8.6], sides=10, subdiv=2, chain=True, style="belly",
                  paint={"layers": [{"op": "band", "id": "dorsal", "axis": "around", "from": 0.78, "to": 1.0,
                                     "ramp": "face", "tone": 3.4, "wobble": 0.05},
                                    {"op": "band", "id": "dorsal2", "axis": "around", "from": 0.0, "to": 0.22,
                                     "ramp": "face", "tone": 3.4, "wobble": 0.05},
                                    {"op": "band", "id": "wooly", "axis": "path", "from": 0.0, "to": 0.3, "wobble": 0.08,
                                     "ramp": "fleece", "tone": 5.0}]}))
    P.append(part("tail_fin", "card", parent="tail", plane="yz", attach={"t": 0.66, "around": 0.0, "offset": -0.25, "align": "tangent"},
                  art=fin_art(round(2.3 * density), round(1.35 * density)), style="membrane",
                  paint={"art_key": {"f": "membrane:3"}}, rotation=[0, 0, 0]))
    spec = {
        "name": "Woolwyrm",
        "density": density,
        "budget": {"tris": 8000, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.28, "gradient": 0.22, "ao": 1.1, "ao_height": 5.0},
        "render": {"background": "#22302a", "hero": [38, 18], "shadow": 0.5},
        "palette": {"ramps": PALETTE},
        "styles": styles(),
        "parts": P,
    }
    K.rest_on_ground(P, density)
    spec["animations"] = animations()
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
        keys("wing", [[0, 0], [2.3, 0], [2.38, 22], [2.46, -10], [2.56, 14], [2.7, 0], [3.2, 0]], axis="z"),
        wave(["tail_0", "tail_1", "tail_2", "tail_3", "tail_4"], "y", 5, 1, lag=0.12, growth=1.25),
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
        osc("wing", "z", 7, 2, phase=0.35),
        wave(["tail_0", "tail_1", "tail_2", "tail_3", "tail_4"], "y", 9, 1, lag=0.14, growth=1.2),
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
        wave(["tail_0", "tail_1", "tail_2", "tail_3", "tail_4"], "x", 14, 1, lag=0.12, growth=1.2),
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
        wave(["tail_0", "tail_1", "tail_2", "tail_3", "tail_4"], "y", 22, 4, lag=0.1, growth=1.15),
        osc("jaw", "x", 8, 2, bias=8),
    ])
    # belch_charge: belly balloons, cheeks puff, head pulls back, braced legs, a building tremble. hold last frame
    swell = {"belly": {"s": [0.2, 0.26, 0.12]}, "body": {"s": [0.05, 0.06, 0.03]}, "head": {"r": [-16, 0, 0], "s": [0.12, 0.04, 0]},
             "neck": {"r": [-8, 0, 0]}, "leg_f": {"r": [-16, 0, 0]}, "leg_b": {"r": [8, 0, 0]}, "jaw": {"r": [-2, 0, 0]},
             "ear": {"r": [0, 0, 18]}, "wing": {"r": [0, 0, 18]}, "tail_0": {"r": [-14, 0, 0]}}
    A["belch_charge"] = timeline(1.2, [
        (0.0, {}, None),
        (0.25, {"belly": {"s": [0.04, 0.05, 0.02]}, "head": {"r": [4, 0, 0]}, "jaw": {"r": [6, 0, 0]}}, "ease"),
        (0.95, swell, "out"),
        (1.2, swell, None),
    ], extra=[osc("body", "z", 1.6, 9, phase=0.0, raw=True), osc("head", "y", 2.0, 11),
              keys("belly", [[0, [0, 0, 0]], [0.6, [0, 0, 0]], [0.8, [0.02, -0.02, 0]], [0.9, [-0.02, 0.02, 0]],
                             [1.0, [0.02, -0.02, 0]], [1.2, [0, 0, 0]]], ch="scale")])
    # belch: release (event @ 0.1), head thrust + jaw wide, belly deflates, recoil hop backwards, dazed wobble
    A["belch"] = timeline(1.15, [
        (0.0, swell, None),
        (0.09, {"belly": {"s": [0.12, 0.14, 0.06]}, "head": {"r": [14, 0, 0], "s": [0.06, 0, 0]}, "neck": {"r": [8, 0, 0]},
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
        wave(["tail_0", "tail_1", "tail_2", "tail_3", "tail_4"], "y", 3, 1, lag=0.2)])
    # eat: head down to the ground, chewing
    down = {"neck": {"r": [28, 0, 0]}, "head": {"r": [34, 0, 0]}, "leg_f": {"r": [-6, 0, 0]}}
    A["eat"] = timeline(1.4, [(0, down, None), (1.4, down, None)], loop=True, extra=[
        osc("jaw", "x", 9, 4, bias=9), osc("head", "y", 4, 2), osc("ear", "z", 6, 2),
        wave(["tail_0", "tail_1", "tail_2", "tail_3", "tail_4"], "y", 8, 2, lag=0.12)])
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
                           eyes=eyes, nstrength=1.6, views=[("front", dict(yaw=0, pitch=8)), ("iso", dict(yaw=45, pitch=40)),
                                             ("head", dict(yaw=25, pitch=10, zoom=2.6, target=(0, 13, 12)))])
