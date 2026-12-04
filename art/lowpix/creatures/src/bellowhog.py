"""Bellowhog (bellows-snout boar). Kitbashed from the owner's lowpix specs:
  * soul_bull.json      - barrel chest / rump proportions, leg -> shin -> hoof joints, head-down charge (ram) beats
  * polar_bear_cub.json - stubby limb lofting and the ear placement
The snout is a working forge bellows: a long flat accordion loft (alternating ring sizes, creased valleys) between two
wooden boards, brass collar, rivets and a nozzle whose face is the pig disc; the `pump` clip squeezes it along its axis.
Pink-grey mottled hide, bristle mane, pig ears, cloven hooves, corkscrew tail.
Photobash: Poly Haven brown_leather (bellows), leather_white (skin pores), dark_wood (boards).
"""
from __future__ import annotations

import sys

import lpkit as K
from eyes import eye_strip
from lpkit import R, keys, loft, osc, part, timeline, wave

CID = "bellowhog"
DENSITY = 21.0
EYE = dict(skin="#3a2e27", skin_dark="#15100d", iris="#5a3418", iris_dark="#1a0d05", pupil_kind="round", pupil=0.46,
           iris_r=0.6, up=0.3, lo=0.08, look_l=(0.2, 0.1), look_r=(0.25, 0.0), sclera="#cdbfa8", rim=0.22, lash="#100c0a")
EYE_SIZE = (1.8, 1.3)

PALETTE = {
    # pink-grey pig hide, dark mottling, paler pink belly / ear insides / snout disc
    "hide": ["#2e2627", "#43383a", "#5a4b4c", "#725f5f", "#8b7573", "#a48c88", "#bba19c", "#cfb6b0", "#e0c9c2"],
    "mottle": ["#2a2120", "#372c2a", "#453835", "#544541", "#64534e", "#74625c"],
    "pink": ["#4a2c2c", "#6a3f3f", "#8a5653", "#a86e68", "#c38981", "#d9a49a", "#e8bcb1"],
    "bristle": ["#0d0a08", "#1a1511", "#29221b", "#3a3027", "#4c4034", "#64584a", "#82766a"],
    "leather": ["#1c0f08", "#2f190c", "#472612", "#5e351b", "#774525", "#8f5731", "#a86c40", "#c08756"],
    "wood": ["#1d140d", "#2f2015", "#432e1d", "#583d27", "#6e4e33", "#856241", "#9c7752"],
    "brass": ["#2a1c0a", "#523716", "#845b20", "#b2842c", "#d6a943", "#eecb73", "#fbe9ad"],
    "ivory": ["#5e533f", "#857a62", "#ab9f84", "#cbc1a4", "#e3dbc5", "#f3efe3"],
    "hoof": ["#110e0c", "#1f1a17", "#2f2823", "#40372f", "#52473d", "#655a4f"],
    "mud": ["#1f170f", "#33261a", "#493726", "#5f4a33", "#755d42"],
    "hole": ["#050404", "#0c0a09", "#151211"],
}
PORES = "polyhaven:leather_white"
# baked per-texel roughness: hide satin-matte, leather waxed, brass polished, tusks + snout disc wet
ROUGH = [("nozzle|collar|rivet_\\d+", 0.32), ("tusk", 0.35), ("nostril_[lr]|disc", 0.3), ("eye_[lr]", 0.15),
         ("style:hide", 0.78), ("style:leg", 0.85), ("style:pink", 0.6), ("style:leather", 0.55), ("style:wood", 0.72), ("style:bristle", 0.9), ("style:mane", 0.92),
         ("style:hoof", 0.5), ("style:brass", 0.32), ("style:ivory", 0.35)]


def hide_layers():
    """Pink-grey skin, soft grey-brown mottling (two scales, the small one only inside the big blotches' halo)."""
    return [
        {"op": "gradient", "id": "belly", "axis": "y", "amount": -0.8},
        {"op": "patches", "id": "mot1", "scale": 1.7, "threshold": 0.62, "ramp": "mottle", "tone": 4.0, "seed": 3},
        {"op": "patches", "id": "mot2", "scale": 0.55, "threshold": 0.72, "ramp": "mottle", "tone": 3.4, "seed": 8},
        {"op": "photo", "src": PORES, "scale": 4, "amount": 1.0},
        {"op": "noise", "scale": 1.3, "amount": 0.45, "seed": 9}]


def styles():
    return {
        "hide": {"ramp": "hide", "tone": 4.1, "dither": 0.25, "light": 0.9, "layers": hide_layers()},
        # legs: same hide, caked in dried mud from the hooves up
        "leg": {"ramp": "hide", "tone": 4.4, "dither": 0.25, "light": 0.9, "layers": hide_layers() + [
            {"op": "band", "id": "mud", "axis": "y", "from": -1.0, "to": 0.35, "wobble": 0.45, "wobble_scale": 0.9,
             "ramp": "mud", "tone": 3.0},
            {"op": "patches", "id": "splat", "scale": 0.5, "threshold": 0.62, "ramp": "mud", "tone": 2.2, "seed": 4},
            {"op": "photo", "src": PORES, "scale": 3, "amount": 0.8}]},
        "pink": {"ramp": "pink", "tone": 3.6, "dither": 0.25, "layers": [
            {"op": "photo", "src": PORES, "scale": 2.5, "amount": 0.9}, {"op": "noise", "scale": 0.8, "amount": 0.4}]},
        "mane": {"ramp": "bristle", "tone": 2.8, "dither": 0.2, "layers": [
            {"op": "fur", "size": [0.25, 0.6], "length": 2.0, "curl": 0.1, "point": 1.4, "gradient": 0.9, "edge": 0.3,
             "side": 0.3, "outline": -0.4, "strands": 0.85, "under": -0.8, "shadow": -0.6, "jitter": 0.6,
             "flow": [0, 0.5, -1], "flow_cap": [0, 1, -0.3]},
            {"op": "noise", "scale": 0.6, "amount": 0.5, "seed": 12}]},
        "bristle": {"ramp": "bristle", "tone": 2.6, "dither": 0.2, "layers": [
            {"op": "gradient", "axis": "y", "amount": 3.0},
            {"op": "stripes", "axis": "z", "period": 0.22, "width": 0.45, "shift": 1.0, "wobble": 0.3}]},
        # pleated bellows leather: dark creased valleys between waxed ridges
        "leather": {"ramp": "leather", "tone": 4.4, "dither": 0.3, "light": 1.0, "layers": [
            {"op": "stripes", "id": "valley", "axis": "z", "period": 1.0, "width": 0.34, "phase": -0.33, "shift": -2.4},
            {"op": "photo", "src": "polyhaven:brown_leather", "scale": 3, "amount": 1.3},
            {"op": "noise", "scale": 0.7, "amount": 0.6, "seed": 4},
            {"op": "wear", "width": 1.5, "density": 0.4, "shift": 1.0}]},
        "wood": {"ramp": "wood", "tone": 3.6, "dither": 0.25, "layers": [
            {"op": "stripes", "axis": "z", "period": 0.6, "width": 0.5, "shift": -0.6, "wobble": 0.35, "wobble_scale": 1.2},
            {"op": "photo", "src": "polyhaven:dark_wood", "scale": 4, "amount": 1.2},
            {"op": "wear", "width": 1.2, "density": 0.5, "shift": 1.2}]},
        "brass": {"ramp": "brass", "tone": 3.8, "layers": [{"op": "noise", "scale": 0.5, "amount": 0.9},
                                                            {"op": "gradient", "axis": "y", "amount": 1.2},
                                                            {"op": "patches", "scale": 1.2, "threshold": 0.66, "shift": -1.6}]},
        "ivory": {"ramp": "ivory", "tone": 3.6, "layers": [{"op": "gradient", "axis": "path", "amount": 1.4},
                                                            {"op": "stripes", "axis": "path", "period": 0.5, "width": 0.25, "shift": -0.7}]},
        "hoof": {"ramp": "hoof", "tone": 2.6, "layers": [{"op": "stripes", "axis": "y", "period": 0.35, "width": 0.3, "shift": 0.7},
                                                          {"op": "gradient", "axis": "y", "amount": 1.0}]},
        "hole": {"ramp": "hole", "tone": 1.0},
    }


def bristle_art(w, h, seed):
    import numpy as np
    rng = np.random.default_rng(seed)
    tops = np.clip(np.convolve(rng.random(w), np.ones(3) / 3, "same") * 0.9 + 0.1, 0, 1)
    spikes = (np.sin(np.arange(w) * 1.9 + seed) > 0.2) * 0.25
    hgt = (tops * 0.7 + spikes) * h * np.sin(np.linspace(0.15, np.pi - 0.15, w)) ** 0.6
    return ["".join("b" if (h - 1 - y) < hgt[x] else "." for x in range(w)) for y in range(h)]


def tuft_art(w, h, seed):
    import numpy as np
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w]
    u, v = (xx + 0.5) / w * 2 - 1, (yy + 0.5) / h            # v 0 at the tail tip (top row) .. 1 at the free end
    width = 0.25 + 0.75 * np.sin(np.clip(v, 0, 1) * np.pi * 0.85) ** 0.7
    strands = np.abs(np.sin(xx * 1.7 + rng.random() * 6)) > 0.25
    m = (np.abs(u) < width) & (strands | (v < 0.35)) & (v < 0.97 - 0.15 * np.abs(np.sin(xx * 0.9)))
    return ["".join("b" if m[y, x] else "." for x in range(w)) for y in range(h)]


def make_spec(density=DENSITY):
    import math
    P = []
    # long barrel body: shoulder hump, back sloping to a lower rump (pig, not bear)
    P.append(loft("body", [R([0, 0.6, -11.0], [3.6, 3.4]), R([0, 0.2, -9.8], [9.0, 8.8]), R([0, -0.2, -6.5], [11.0, 10.6]),
                           R([0, 0.2, -1.5], [11.8, 11.4]), R([0, 1.0, 3.0], [12.2, 12.6]), R([0, 1.1, 6.4], [11.0, 11.8]),
                           R([0, 0.6, 8.8], [8.6, 9.2]), R([0, 0.2, 10.0], [4.2, 4.6])],
                  pivot=[0, 9.4, 0], sides=14, rnd=2.2, subdiv=1, style="hide"))
    # bristle mane: a dark wedge ridge riding the spine (reads from above) + ragged bristle cards on top (silhouette)
    P.append(loft("mane", [R([0, 5.0, 9.6], [0.3, 0.3]), R([0, 6.7, 6.6], [1.5, 2.4]), R([0, 7.3, 3.0], [1.7, 2.9]),
                           R([0, 6.8, -0.2], [1.4, 2.4]), R([0, 6.0, -2.8], [0.9, 1.6]), R([0, 5.4, -4.6], [0.2, 0.2])],
                  parent="body", pivot=[0, 0, 0], sides=6, rnd=1.6, subdiv=1, style="mane"))
    for i in range(9):
        t = 0.36 + i * 0.07
        h = 2.6 + 1.8 * (1 - abs(i - 6.0) / 6.0)
        P.append(part(f"crest_{i}", "card", parent="body", plane="yz", attach={"t": t, "around": 0.0, "offset": -0.4, "align": "tangent"},
                      art=bristle_art(round(2.8 * density), round(h * density), i), style="bristle", rotation=[0, 0, 0]))
    # long wedge head, pitched down
    P.append(loft("head", [R([0, 1.2, -1.4], [8.0, 8.8]), R([0, 0.6, 1.4], [7.4, 7.8]), R([0, -0.3, 3.8], [6.3, 6.4]),
                           R([0, -0.9, 5.8], [5.3, 5.1]), R([0, -1.1, 7.0], [4.9, 4.4])],
                  parent="body", pivot=[0, 0.6, 9.4], rotation=[13, 0, 0], sides=12, rnd=2.2, subdiv=1, style="hide"))
    # heavy jowls under the cheeks
    P.append(loft("jowl", [R([0, 0, 0], [2.6, 3.0]), R([0.7, -0.2, 0.2], [2.9, 3.1]), R([1.3, -0.3, 0.3], [1.8, 2.0]),
                           R([1.55, -0.3, 0.3], [0.5, 0.5])],
                  parent="head", pivot=[2.0, -1.6, 2.4], sides=8, subdiv=0, mirror=True, style="hide", up=[0, 1, 0]))
    for i, (z, h) in enumerate(((0.2, 3.0), (2.2, 2.3))):
        P.append(part(f"crest_h{i}", "card", parent="head", plane="yz", attach={"t": 0.12 + 0.2 * i, "around": 0.0, "offset": -0.35,
                                                                               "align": "tangent"},
                      art=bristle_art(round(2.6 * density), round(h * density), 20 + i), style="bristle"))
    # the bellows snout: a long, flat, pleated leather accordion between two wooden boards, brass nozzle = pig disc
    rings = [R([0, 0, 0], [4.9, 4.0])]
    z = 0.0
    for k in range(7):
        z += 0.5
        rings.append(R([0, 0, z], [3.7 - k * 0.1, 2.5 - k * 0.07]))
        z += 0.5
        rings.append(R([0, 0, z], [4.75 - k * 0.13, 3.5 - k * 0.1]))
    rings.append(R([0, 0, z + 0.4], [2.7, 2.0]))
    P.append(loft("snout", rings, parent="head", pivot=[0, -1.1, 6.9], sides=12, rnd=2.4, subdiv=0, style="leather", hard=True))
    for nm, y in (("board_t", 1.62), ("board_b", -1.62)):
        P.append(loft(nm, [R([0, 0, -0.3], [3.0, 0.42]), R([0, 0, 2.0], [3.2, 0.46]), R([0, 0, z - 0.4], [2.5, 0.42]),
                           R([0, 0, z + 0.2], [2.1, 0.4])],
                      parent="snout", pivot=[0, y, 0], sides=8, rnd=3.0, subdiv=0, style="wood", hard=True))
    P.append(loft("collar", [R([0, 0, -0.5], [5.4, 4.6]), R([0, 0, 0.3], [5.4, 4.6])], parent="head", pivot=[0, -1.1, 6.6],
                  sides=12, rnd=2.4, subdiv=0, style="brass"))
    for k in range(8):
        P.append(part(f"rivet_{k}", "prism", parent="collar", sides=6, size=[0.45, 0.45, 0.22], rotation=[-90, 0, 0],
                      attach={"t": 0.5, "around": k / 8, "offset": 0.0, "align": "surface"}, style="brass"))
    P.append(part("nozzle", "prism", parent="snout", pivot=[0, 0, z + 0.3], sides=12, size=[3.0, 2.4, 1.3],
                  front_scale=[0.86, 0.86], offset=[0, 0, 0.65], style="brass"))
    # pig-snout disc on the nozzle: two dark nostril holes
    P.append(part("disc", "prism", parent="nozzle", pivot=[0, 0, 1.3], sides=12, size=[2.5, 2.0, 0.12], style="brass",
                  paint={"tone": 3.0}))
    for s, x in (("l", 0.5), ("r", -0.5)):
        P.append(part(f"nostril_{s}", "prism", parent="nozzle", pivot=[x, 0.0, 1.38], sides=8, size=[0.55, 0.85, 0.05],
                      style="hole"))
    # lower jaw + tusks curling up past the bellows collar
    P.append(loft("jaw", [R([0, 0, 0], [5.0, 2.0]), R([0, -0.2, 3.0], [4.2, 2.1]), R([0, 0, 5.4], [3.2, 1.5])],
                  parent="head", pivot=[0, -3.0, 1.6], sides=10, subdiv=1, style="hide"))
    P.append(loft("tusk", [R([0, 0, 0], [0.95, 0.95]), R([0.55, 1.0, 0.4], [0.8, 0.8]), R([1.0, 2.0, 0.25], [0.6, 0.6]),
                           R([0.9, 2.9, -0.45], [0.14, 0.14])],
                  parent="jaw", pivot=[2.0, 0.4, 4.7], sides=6, subdiv=1, mirror=True, style="ivory"))
    # pig ears: flat triangles standing up + flopping forward, pink insides
    P.append(loft("ear_l", [R([0, 0, 0], [3.6, 0.7]), R([0.6, 1.7, 0.6], [3.2, 0.6]), R([1.05, 3.4, 1.35], [1.9, 0.45]),
                            R([1.3, 4.5, 2.1], [0.3, 0.18])],
                  parent="head", pivot=[2.4, 3.2, -0.6], rotation=[0, 0, -14], sides=8, subdiv=1, style="hide", up=[0, 0, 1],
                  paint={"layers": [{"op": "band", "id": "in", "axis": "around", "from": 0.6, "to": 0.9, "ramp": "pink", "tone": 3.4}]}))
    P.append(loft("ear_r", [R([0, 0, 0], [3.6, 0.7]), R([-0.6, 1.7, 0.6], [3.2, 0.6]), R([-1.05, 3.4, 1.35], [1.9, 0.45]),
                            R([-1.3, 4.5, 2.1], [0.3, 0.18])],
                  parent="head", pivot=[-2.4, 3.2, -0.6], rotation=[0, 0, 14], sides=8, subdiv=1, style="hide", up=[0, 0, 1],
                  paint={"layers": [{"op": "band", "id": "in", "axis": "around", "from": 0.1, "to": 0.4, "ramp": "pink", "tone": 3.4}]}))
    K.add_eyes(P, "head", [2.75, 2.0, 3.3], 52, EYE_SIZE, EYE, density)
    # legs: shoulder/haunch -> shin bone -> shank -> hoof bone -> two cloven toes
    for nm, x, z, ln in (("f", 4.2, 6.2, 3.4), ("b", 4.4, -6.2, 3.6)):
        P.append(loft(f"leg_{nm}", [R([0, 1.0, 0], [4.6, 5.4]), R([0, -1.4, 0.2], [3.2, 3.5]), R([0, -ln * 0.75, 0.2], [2.2, 2.3])],
                      parent="body", pivot=[x, -3.2, z], sides=9, subdiv=0, mirror=True, style="hide", up=[0, 0, 1]))
        P.append(part(f"shin_{nm}", "bone", parent=f"leg_{nm}", pivot=[0, -ln * 0.75, 0.2]))
        P.append(loft(f"shank_{nm}", [R([0, 0.2, 0], [2.2, 2.3]), R([0, -1.2, 0.1], [1.7, 1.8]), R([0, -1.9, 0.15], [1.6, 1.65])],
                      parent=f"shin_{nm}", pivot=[0, 0, 0], sides=8, subdiv=0, style="leg", up=[0, 0, 1]))
        P.append(part(f"hoof_{nm}", "bone", parent=f"shin_{nm}", pivot=[0, -2.2, 0.25]))
        for k, tx in enumerate((0.45, -0.45)):
            P.append(loft(f"toe_{nm}{k}", [R([0, 0.15, -0.55], [0.85, 0.9]), R([0, -0.15, 0.25], [0.95, 0.95]),
                                           R([0, -0.4, 0.95], [0.7, 0.5]), R([0, -0.45, 1.25], [0.2, 0.15])],
                          parent=f"hoof_{nm}", pivot=[tx, 0, 0], sides=7, subdiv=0, style="hoof"))
    # corkscrew tail with a bristle tuft
    tr = []
    for k in range(9):
        a = k * 0.95
        tr.append(R([0.75 * math.cos(a) - 0.75, 0.32 * k + 0.75 * math.sin(a), -0.34 * k], [0.62 - 0.045 * k, 0.62 - 0.045 * k]))
    P.append(loft("tail", tr, parent="body", pivot=[0, 2.4, -10.6], sides=6, subdiv=1, chain=True, style="hide"))
    P.append(part("tuft", "card", parent="tail", plane="xy", attach={"t": 0.98, "around": 0.0, "offset": 0.0, "align": "tangent"},
                  art=tuft_art(round(1.2 * density), round(1.6 * density), 3), style="bristle", rotation=[90, 0, 0]))
    spec = {
        "name": "Bellowhog", "density": density, "budget": {"tris": 6000, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.26, "gradient": 0.2, "ao": 0.6, "ao_height": 5.0},
        "render": {"background": "#22302a", "hero": [38, 18], "shadow": 0.5},
        "palette": {"ramps": PALETTE}, "styles": styles(), "parts": P,
    }
    K.rest_on_ground(P, density)
    spec["animations"] = animations()
    K.ground_lock(spec)
    return spec


TAIL = ["tail_0", "tail_1", "tail_2", "tail_3", "tail_4", "tail_5"]


def animations():
    A = {}
    A["idle"] = timeline(3.0, [(0, {}, None), (3.0, {}, None)], loop=True, extra=[
        osc("body", None, [0.02, 0.025, 0.0], 2, ch="scale"), osc("snout", None, [0, 0, -0.08], 2, ch="scale", phase=0.1),
        osc("head", "x", 3, 2, phase=0.2), keys("head", [[0, 0], [0.8, 7], [1.6, 7], [2.3, -6], [3.0, 0]], axis="y", ease="smooth"),
        keys("ear_l", [[0, 0], [1.3, 0], [1.36, -22], [1.46, 6], [1.6, 0], [3.0, 0]], axis="z"),
        wave(TAIL, "y", 14, 3, lag=0.1)])
    L = 0.8
    A["walk"] = timeline(L, [(0, {}, None), (L, {}, None)], loop=True, lift=[[0, 0], [L * 0.25, 0.4], [L * 0.5, 0], [L * 0.75, 0.4], [L, 0]], extra=[
        osc("leg_f", "x", 26, 1, mirror_phase=0.5), osc("leg_b", "x", 24, 1, phase=0.5, mirror_phase=0.5),
        osc("shin_f", "x", -16, 1, phase=0.15, mirror_phase=0.5, bias=-6), osc("shin_b", "x", 16, 1, phase=0.65, mirror_phase=0.5, bias=6),
        osc("body", "z", 3, 1, raw=True), osc("head", "x", 4, 2, phase=0.1), osc("ear_l", "z", 8, 2), osc("ear_r", "z", -8, 2),
        wave(TAIL, "y", 18, 2, lag=0.1)])
    L = 0.48
    A["run"] = timeline(L, [(0, {}, None), (L, {}, None)], loop=True, lift=[[0, 0], [L * 0.3, 1.8], [L * 0.6, 0.2], [L, 0]], extra=[
        osc("leg_f", "x", 40, 1, mirror_phase=0.08), osc("leg_b", "x", 40, 1, phase=0.45, mirror_phase=0.08),
        osc("shin_f", "x", -24, 1, phase=0.2, bias=-8), osc("shin_b", "x", 24, 1, phase=0.65, bias=8),
        osc("body", "x", 5, 1, phase=0.2, raw=True), osc("head", "x", -5, 1, phase=0.3, bias=6),
        osc("ear_l", "z", 22, 1, bias=-8), osc("ear_r", "z", -22, 1, bias=8), wave(TAIL, "x", 20, 2, lag=0.1)])
    # attack: head-down tusk hook. hit @ 0.42
    A["attack"] = timeline(0.85, [
        (0, {}, None),
        (0.24, {"body": {"p": [0, 0, -1.4], "r": [-6, 0, 0]}, "head": {"r": [22, 0, 0]}, "leg_f": {"r": [-14, 0, 0]}, "leg_b": {"r": [14, 0, 0]},
                "ear_l": {"r": [0, 0, 20]}, "ear_r": {"r": [0, 0, -20]}}, "ease"),
        (0.38, {"body": {"p": [0, 0, 3.4], "r": [6, 0, 0]}, "head": {"r": [30, 0, 0]}, "leg_f": {"r": [26, 0, 0]}, "leg_b": {"r": [-22, 0, 0]}}, "out"),
        (0.46, {"body": {"p": [0, 0, 3.8], "r": [4, 0, 0]}, "head": {"r": [-18, 8, 0]}, "jaw": {"r": [10, 0, 0]}}, "out"),
        (0.65, {"body": {"p": [0, 0, 2.2]}, "head": {"r": [-4, 0, 0]}}, "ease"), (0.85, {}, "ease")])
    A["hit"] = timeline(0.45, [
        (0, {}, None),
        (0.06, {"body": {"p": [0, 0, -1.6], "r": [-7, 0, 5], "s": [0.05, -0.06, 0.04]}, "head": {"r": [-20, 0, 0]}, "snout": {"s": [0, 0, -0.25]},
                "ear_l": {"r": [0, 0, 30]}, "ear_r": {"r": [0, 0, -30]}}, "out"),
        (0.2, {"body": {"p": [0, 0, -1.0], "r": [2, 0, -2]}, "head": {"r": [6, 0, 0]}}, "ease"), (0.45, {}, "ease")])
    back = {"body": {"r": [0, 0, 172]}, "head": {"r": [-18, 0, 0]}, "leg_f": {"r": [-30, 0, 0]}, "leg_b": {"r": [30, 0, 0]},
            "jaw": {"r": [16, 0, 0]}}
    A["ko"] = timeline(1.4, [
        (0, {}, None), (0.3, {"body": {"r": [0, 0, -10]}, "head": {"r": [-10, 0, 0]}}, "ease"),
        (0.68, {"body": {"r": [0, 0, 186]}, "head": {"r": [-22, 0, 0]}}, "in"), (0.85, back, "out"), (1.4, back, None)],
        extra=[osc("shin_f", "x", 14, 5, mirror_phase=0.5), osc("shin_b", "x", 14, 5, phase=0.3, mirror_phase=0.5)])
    A["happy"] = timeline(1.1, [(0, {}, None), (1.1, {}, None)], loop=True,
                          lift=[[0, 0], [0.18, 1.6], [0.36, 0], [0.55, 0], [0.73, 1.6], [0.91, 0], [1.1, 0]], extra=[
        osc("body", "y", 10, 2, raw=True), osc("body", "z", 6, 4, raw=True), wave(TAIL, "y", 40, 6, lag=0.08),
        osc("snout", None, [0, 0, -0.2], 4, ch="scale"), osc("ear_l", "z", 20, 4), osc("ear_r", "z", -20, 4)])
    # pump (bellows_blast): rear back, chest swells while the bellows draws in, then BLAST (release @ 0.62), recoil
    A["pump"] = timeline(1.3, [
        (0, {}, None),
        (0.5, {"body": {"p": [0, 0, -1.0], "r": [-8, 0, 0], "s": [0.08, 0.1, 0.04]}, "head": {"r": [-16, 0, 0]},
               "snout": {"s": [0.06, 0.06, 0.32]}, "leg_f": {"r": [-12, 0, 0]}, "ear_l": {"r": [0, 0, 24]}, "ear_r": {"r": [0, 0, -24]}}, "ease"),
        (0.62, {"body": {"p": [0, 0, -2.2], "r": [-4, 0, 0], "s": [-0.04, -0.05, 0]}, "head": {"r": [8, 0, 0]},
                "snout": {"s": [-0.05, -0.05, -0.42]}, "leg_f": {"r": [-20, 0, 0]}, "leg_b": {"r": [12, 0, 0]},
                "ear_l": {"r": [0, 0, -34]}, "ear_r": {"r": [0, 0, 34]}}, "out"),
        (0.85, {"body": {"p": [0, 0, -2.0]}, "head": {"r": [2, 0, 0]}, "snout": {"s": [0, 0, 0.08]}}, "ease"),
        (1.3, {}, "ease")])
    return A


if __name__ == "__main__":
    quick = "--quick" in sys.argv
    dens = DENSITY / 4 if quick else DENSITY
    spec = make_spec(dens)
    strips = ["idle", "walk", "attack", "ko", "pump"] if "--strips" in sys.argv else []
    eyes = eye_strip(EYE, 96, round(96 * EYE_SIZE[1] / EYE_SIZE[0]))
    K.build(spec, CID, quick=quick, strips=strips, publish=not quick, eyes=eyes, nstrength=1.6, orm=dict(rough=ROUGH),
            views=[("iso", dict(yaw=45, pitch=40)), ("head", dict(yaw=35, pitch=12, target=(0, 9, 14), radius=9))])
