"""Bellowhog (bellows-snout boar). Kitbashed from the owner's lowpix specs:
  * soul_bull.json      - barrel chest / rump proportions, leg -> shin -> hoof joints, head-down charge (ram) beats
  * polar_bear_cub.json - stubby limb lofting and the ear placement
The snout is a working forge bellows: an accordion loft (alternating ring sizes) with a brass collar, rivets and nozzle;
the `pump` clip squeezes it along its axis. Photobash: Poly Haven brown_leather (bellows), coral_ground_02 (mud mottling).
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
EYE_SIZE = (1.5, 1.1)

PALETTE = {
    "hide": ["#18120f", "#271e19", "#372b24", "#47382f", "#58463b", "#6b5649", "#7f6858", "#957c6a"],
    "bristle": ["#0d0a08", "#1a1511", "#29221b", "#3a3027", "#4c4034", "#64584a", "#82766a"],
    "leather": ["#24130a", "#3c2010", "#562f18", "#704021", "#8a522c", "#a26739", "#b97f4d", "#cd9a68"],
    "brass": ["#2a1c0a", "#523716", "#845b20", "#b2842c", "#d6a943", "#eecb73", "#fbe9ad"],
    "ivory": ["#5e533f", "#857a62", "#ab9f84", "#cbc1a4", "#e3dbc5", "#f3efe3"],
    "hoof": ["#110e0c", "#1f1a17", "#2f2823", "#40372f", "#52473d"],
    "pink": ["#3f2725", "#58393a", "#734c4b", "#8f625e", "#a97b75", "#c2978f"],
    "mud": ["#1f170f", "#33261a", "#493726", "#5f4a33", "#755d42"],
}


def styles():
    return {
        "hide": {"ramp": "hide", "tone": 3.8, "dither": 0.3, "layers": [
            {"op": "band", "axis": "y", "from": -1.0, "to": -0.5, "wobble": 0.2, "wobble_scale": 2.5, "ramp": "mud", "tone": 3.0},
            {"op": "patches", "scale": 3.0, "threshold": 0.6, "shift": -0.9, "seed": 3},
            {"op": "photo", "src": "polyhaven:coral_ground_02", "scale": 9, "amount": 1.0},
            {"op": "fur", "size": [0.38, 0.65], "length": 1.7, "curl": 0.12, "point": 1.2, "gradient": 0.7, "edge": 0.3,
             "side": 0.35, "outline": -0.35, "strands": 0.75, "under": -0.9, "shadow": -0.6, "jitter": 0.5,
             "flow": [0, -0.3, -1], "flow_cap": [0, -1, 0]},
            {"op": "noise", "scale": 1.5, "amount": 0.6, "seed": 9}]},
        "bristle": {"ramp": "bristle", "tone": 2.6, "dither": 0.2, "layers": [
            {"op": "gradient", "axis": "y", "amount": 3.0},
            {"op": "stripes", "axis": "z", "period": 0.22, "width": 0.45, "shift": 1.0, "wobble": 0.3}]},
        "leather": {"ramp": "leather", "tone": 3.6, "dither": 0.3, "layers": [
            {"op": "photo", "src": "polyhaven:brown_leather", "scale": 3, "amount": 1.4},
            {"op": "noise", "scale": 0.7, "amount": 0.7, "seed": 4},
            {"op": "wear", "width": 1.5, "density": 0.4, "shift": 1.0}]},
        "brass": {"ramp": "brass", "tone": 3.8, "layers": [{"op": "noise", "scale": 0.5, "amount": 0.9},
                                                            {"op": "gradient", "axis": "y", "amount": 1.2},
                                                            {"op": "patches", "scale": 1.2, "threshold": 0.66, "shift": -1.6}]},
        "ivory": {"ramp": "ivory", "tone": 3.6, "layers": [{"op": "gradient", "axis": "path", "amount": 1.4},
                                                            {"op": "stripes", "axis": "path", "period": 0.5, "width": 0.25, "shift": -0.7}]},
        "hoof": {"ramp": "hoof", "tone": 2.4, "layers": [{"op": "stripes", "axis": "y", "period": 0.4, "width": 0.3, "shift": 0.6}]},
        "pink": {"ramp": "pink", "tone": 3.0, "dither": 0.3, "layers": [{"op": "photo", "src": "polyhaven:brown_leather", "scale": 2, "amount": 1.0}]},
    }


def bristle_art(w, h, seed):
    import numpy as np
    rng = np.random.default_rng(seed)
    tops = np.clip(np.convolve(rng.random(w), np.ones(3) / 3, "same") * 0.9 + 0.1, 0, 1)
    spikes = (np.sin(np.arange(w) * 1.9 + seed) > 0.2) * 0.25
    hgt = (tops * 0.7 + spikes) * h * np.sin(np.linspace(0.15, np.pi - 0.15, w)) ** 0.6
    return ["".join("b" if (h - 1 - y) < hgt[x] else "." for x in range(w)) for y in range(h)]


def make_spec(density=DENSITY):
    P = []
    # barrel body (soul bull chest, cut down to hog length)
    P.append(loft("body", [R([0, 0.4, -9.6], [4.0, 4.0]), R([0, 0.2, -8.2], [10.0, 9.6]), R([0, 0.1, -4.4], [12.0, 11.6]),
                           R([0, 0.5, 0.0], [13.0, 13.0]), R([0, 1.3, 4.0], [14.2, 15.0]), R([0, 1.2, 7.0], [12.4, 13.4]),
                           R([0, 0.8, 9.0], [7.6, 8.6])],
                  pivot=[0, 9.8, 0], sides=14, subdiv=1, style="hide"))
    for i in range(7):  # spinal bristle crest (taller over the shoulder hump)
        t = 0.3 + i * 0.085
        h = 1.4 + 1.2 * (1 - abs(i - 4.5) / 4.5)
        P.append(part(f"crest_{i}", "card", parent="body", plane="yz", attach={"t": t, "around": 0.0, "offset": -0.35, "align": "tangent"},
                      art=bristle_art(round(2.6 * density), round(h * density), i), style="bristle", rotation=[0, 0, 0]))
    P.append(loft("head", [R([0, 1.0, -1.6], [9.0, 9.8]), R([0, 0.9, 1.0], [8.8, 9.2]), R([0, 0.0, 3.6], [7.0, 7.0]),
                           R([0, -0.8, 5.8], [5.4, 5.0]), R([0, -1.0, 6.8], [4.8, 4.4])],
                  parent="body", pivot=[0, 1.2, 8.8], sides=12, subdiv=1, style="hide"))
    # bellows snout: pleated leather (alternating ring sizes), brass collar + nozzle
    rings = [R([0, 0, 0], [4.6, 4.2])]
    z = 0.0
    for k in range(6):
        z += 0.5
        rings.append(R([0, 0, z], [3.5 - k * 0.12, 3.2 - k * 0.12]))
        z += 0.5
        rings.append(R([0, 0, z], [4.4 - k * 0.14, 4.0 - k * 0.14]))
    rings.append(R([0, 0, z + 0.4], [2.2, 2.0]))
    P.append(loft("snout", rings, parent="head", pivot=[0, -1.0, 6.7], sides=10, subdiv=0, style="leather", hard=True))
    P.append(loft("collar", [R([0, 0, -0.5], [5.0, 4.7]), R([0, 0, 0.3], [5.0, 4.7])], parent="head", pivot=[0, -1.0, 6.6],
                  sides=12, subdiv=0, style="brass"))
    for k in range(8):
        P.append(part(f"rivet_{k}", "prism", parent="collar", sides=6, size=[0.45, 0.45, 0.22], rotation=[-90, 0, 0],
                      attach={"t": 0.5, "around": k / 8, "offset": 0.0, "align": "surface"}, style="brass"))
    P.append(part("nozzle", "prism", parent="snout", pivot=[0, 0, z + 0.3], sides=10, size=[2.4, 2.2, 1.6],
                  front_scale=[0.62, 0.62], offset=[0, 0, 0.8], style="brass"))
    P.append(part("nozzle_hole", "prism", parent="nozzle", pivot=[0, 0, 1.62], sides=10, size=[1.0, 0.9, 0.05],
                  style="bristle", paint={"tone": 0.2}))
    # lower jaw + tusks
    P.append(loft("jaw", [R([0, 0, 0], [5.2, 2.2]), R([0, -0.2, 3.2], [4.2, 2.2]), R([0, 0, 5.4], [3.2, 1.6])],
                  parent="head", pivot=[0, -3.0, 1.6], sides=10, subdiv=1, style="hide"))
    P.append(loft("tusk", [R([0, 0, 0], [0.9, 0.9]), R([0.5, 1.0, 0.4], [0.75, 0.75]), R([0.9, 2.0, 0.2], [0.55, 0.55]),
                           R([0.8, 2.8, -0.5], [0.12, 0.12])],
                  parent="jaw", pivot=[1.9, 0.4, 4.8], sides=6, subdiv=1, mirror=True, style="ivory"))
    for side, s in (("l", 1), ("r", -1)):
        P.append(loft(f"ear_{side}", [R([0, 0, 0], [2.0, 0.5]), R([1.2 * s, 1.0, -0.4], [2.8, 0.5]), R([2.4 * s, 1.5, -0.2], [2.2, 0.4]),
                                      R([3.3 * s, 1.4, 0.4], [0.5, 0.3])],
                      parent="head", pivot=[2.6 * s, 3.4, -0.4], rotation=[0, 0, 18 * s], sides=8, subdiv=1, style="hide",
                      paint={"layers": [{"op": "band", "axis": "around", "from": 0.4, "to": 0.6, "ramp": "pink", "tone": 3.0}]}))
    K.add_eyes(P, "head", [3.5, 1.9, 2.4], 50, EYE_SIZE, EYE, density)
    # legs (soul bull leg -> shin -> hoof, shortened)
    for nm, x, z, ln in (("f", 4.6, 5.8, 3.6), ("b", 4.8, -5.4, 3.8)):
        P.append(loft(f"leg_{nm}", [R([0, 1.0, 0], [4.6, 5.2]), R([0, -1.6, 0.2], [3.6, 3.8]), R([0, -ln * 0.75, 0.2], [2.6, 2.6])],
                      parent="body", pivot=[x, -3.4, z], sides=9, subdiv=0, mirror=True, style="hide", up=[0, 0, 1]))
        P.append(part(f"shin_{nm}", "bone", parent=f"leg_{nm}", pivot=[0, -ln * 0.75, 0.2]))
        P.append(loft(f"shank_{nm}", [R([0, 0.2, 0], [2.6, 2.6]), R([0, -1.1, 0.1], [2.2, 2.3]), R([0, -1.8, 0.15], [2.0, 2.1])],
                      parent=f"shin_{nm}", pivot=[0, 0, 0], sides=8, subdiv=0, style="hide", up=[0, 0, 1]))
        P.append(loft(f"hoof_{nm}", [R([0, 0, -0.9], [2.2, 1.2]), R([0, 0, 0.2], [2.5, 1.3]), R([0, -0.1, 1.2], [1.8, 0.9])],
                      parent=f"shin_{nm}", pivot=[0, -2.2, 0.2], sides=8, subdiv=0, style="hoof"))
    P.append(loft("tail", [R([0, 0, 0], [0.8, 0.8]), R([0, 0.8, -0.7], [0.65, 0.65]), R([0.6, 1.4, -0.4], [0.55, 0.55]),
                           R([0.3, 1.9, 0.2], [0.45, 0.45]), R([-0.4, 1.8, 0.0], [0.35, 0.35]), R([-0.3, 2.3, -0.5], [0.1, 0.1])],
                  parent="body", pivot=[0, 2.2, -9.4], sides=6, subdiv=1, chain=True, style="hide"))
    spec = {
        "name": "Bellowhog", "density": density, "budget": {"tris": 6000, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.28, "gradient": 0.22, "ao": 1.0, "ao_height": 5.0},
        "render": {"background": "#22302a", "hero": [38, 18], "shadow": 0.5},
        "palette": {"ramps": PALETTE}, "styles": styles(), "parts": P,
    }
    K.rest_on_ground(P, density)
    spec["animations"] = animations()
    K.ground_lock(spec)
    return spec


TAIL = ["tail_0", "tail_1", "tail_2", "tail_3", "tail_4"]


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
    K.build(spec, CID, quick=quick, strips=strips, publish=not quick, eyes=eyes, nstrength=1.6,
            views=[("iso", dict(yaw=45, pitch=40)), ("head", dict(yaw=35, pitch=12, target=(0, 9, 14), radius=9))])
