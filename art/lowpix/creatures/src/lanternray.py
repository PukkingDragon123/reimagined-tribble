"""Lanternray (flying manta). Kitbashed from the owner's lowpix specs:
  * voltwing_wyvern.json / duskmoth_griffin.json - wing logic: chain-lofted wings driven by a `wave` with lag + growth
    (follow-through toward the tips), glide = held spread with a slow roll
  * anglerfish.json - the lure: arched stalk chain + glowing esca bulb, lure_flash beat
Belly = a ship's lantern: amber glass panes in a dark frame (emissive in-engine). Photobash: Poly Haven leather_white (skin).
"""
from __future__ import annotations

import sys

import lpkit as K
from eyes import eye_strip
from lpkit import R, keys, loft, osc, part, timeline, wave

CID = "lanternray"
DENSITY = 24.0
EYE = dict(skin="#2a3a49", skin_dark="#0d1218", iris="#1d2a2e", iris_dark="#05090b", pupil_kind="round", pupil=0.55,
           iris_r=0.7, up=0.2, lo=0.1, look_l=(0.0, 0.1), look_r=(0.1, 0.0), sclera="#7f8f98", rim=0.2, lash="#080b0e")
EYE_SIZE = (1.4, 1.0)
HOVER = 14.0

PALETTE = {
    "dusk": ["#0b1016", "#121b24", "#1a2732", "#243442", "#2f4253", "#3b5165", "#4a6278", "#5c758b"],
    "pale": ["#353c45", "#525a64", "#737b84", "#949ba1", "#b4b9bd", "#d2d5d6"],
    "lantern": ["#3a1a06", "#6a320c", "#9c5214", "#cc7a22", "#f0a63a", "#ffcd6a", "#ffe9a8", "#fff8e0"],
    "frame": ["#0f0a07", "#20160e", "#332416", "#47331f"],
    "mouth": ["#0a0606", "#1b1010", "#2c1a1a"],
}


# baked per-texel roughness: slick wet ray skin, glassy lure bulb
ROUGH = [("eye_[lr]", 0.12), ("style:skin", 0.32), ("style:back", 0.36), ("style:lantern", 0.3), ("style:bulb", 0.18),
         ("style:mouth", 0.3)]

def styles():
    return {
        "skin": {"ramp": "dusk", "tone": 4.0, "dither": 0.3, "layers": [
            {"op": "band", "axis": "y", "from": -1.0, "to": -0.1, "ramp": "pale", "tone": 3.4, "wobble": 0.15, "wobble_scale": 3},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 5, "amount": 1.6},
            {"op": "spots", "count": 22, "radius": [0.25, 0.7], "shift": 1.0, "where": {"y": [0.0, 1.0]}, "roughness": 0.5,
             "rough_scale": 1.5, "seed": 4},
            {"op": "noise", "scale": 2.5, "amount": 0.7, "seed": 2},
            {"op": "gloss", "density": 0.3, "shift": 1.0}]},
        # dorsal: dark slate with the two pale "shoulder" chevrons a manta wears behind the head
        "back": {"ramp": "dusk", "tone": 3.6, "dither": 0.25, "layers": [
            {"op": "band", "axis": "y", "from": -1.0, "to": -0.1, "ramp": "pale", "tone": 3.4, "wobble": 0.15, "wobble_scale": 3},
            {"op": "spots", "centers": [[3.1, 1.6, 1.6, 2.1], [-3.1, 1.6, 1.6, 2.1], [4.6, 1.2, -0.6, 1.5], [-4.6, 1.2, -0.6, 1.5]],
             "stretch": [1.0, 1.0, 1.7], "roughness": 0.45, "rough_scale": 0.9, "ramp": "pale", "tone": 2.4, "seed": 8},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 5, "amount": 1.6},
            {"op": "spots", "count": 18, "radius": [0.25, 0.6], "shift": 0.9, "where": {"y": [0.0, 1.0]}, "roughness": 0.5,
             "rough_scale": 1.2, "seed": 4},
            {"op": "noise", "scale": 2.5, "amount": 0.5, "seed": 2},
            {"op": "gloss", "density": 0.3, "shift": 1.0}]},
        "lantern": {"ramp": "lantern", "tone": 4.6, "light": 0.0, "dither": 0.2, "layers": [
            {"op": "noise", "scale": 0.8, "amount": 1.1, "seed": 6},
            {"op": "gradient", "axis": "z", "amount": 0.8},
            {"op": "stripes", "axis": "x", "period": 1.6, "width": 0.16, "ramp": "frame", "tone": 1.6},
            {"op": "stripes", "axis": "z", "period": 1.9, "width": 0.14, "ramp": "frame", "tone": 1.6}]},
        "bulb": {"ramp": "lantern", "tone": 5.2, "light": 0.0, "layers": [{"op": "noise", "scale": 0.4, "amount": 0.9}]},
        "mouth": {"ramp": "mouth", "tone": 1.2},
    }


def make_spec(density=DENSITY):
    P = []
    P.append(loft("body", [R([0, 0.2, -6.4], [4.6, 1.8]), R([0, 0.3, -3.4], [9.4, 3.2]), R([0, 0.4, 0.0], [10.6, 3.8]),
                           R([0, 0.3, 3.2], [9.2, 3.4]), R([0, 0.1, 5.6], [6.4, 2.4]), R([0, 0.0, 6.6], [4.2, 1.4])],
                  pivot=[0, HOVER, 0], sides=22, rnd=2.4, subdiv=2, style="back"))
    # lantern belly: amber panes in a dark frame, set flush under the body
    P.append(loft("belly", [R([0, 0, -4.2], [5.0, 0.6]), R([0, 0, -1.0], [7.6, 0.8]), R([0, 0, 2.2], [6.8, 0.8]), R([0, 0, 4.4], [3.6, 0.5])],
                  parent="body", pivot=[0, -1.45, 0], sides=14, rnd=2.6, subdiv=2, style="lantern"))
    # wings: chain lofts swept back, thin at the tips (voltwing wing chain)
    P.append(loft("wing", [R([0, 0, 1.2], [10.0, 1.6]), R([4.0, 0.2, 0.4], [7.8, 1.1]), R([8.0, 0.4, -0.8], [5.4, 0.7]),
                           R([12.0, 0.5, -2.6], [3.0, 0.4]), R([15.5, 0.4, -4.8], [0.4, 0.12])],
                  parent="body", pivot=[3.8, 0.3, 0.0], sides=14, rnd=2.2, subdiv=3, chain=True, mirror=True, style="skin"))
    for side, s in (("l", 1), ("r", -1)):  # cephalic fins (curled horn-lobes)
        P.append(loft(f"horn_{side}", [R([0, 0, 0], [1.4, 0.6]), R([0.4 * s, 0.2, 1.4], [1.3, 0.5]), R([0.2 * s, 0.1, 2.6], [0.9, 0.4]),
                                       R([-0.4 * s, -0.4, 3.2], [0.2, 0.15])],
                      parent="body", pivot=[2.3 * s, 0.1, 6.0], sides=8, subdiv=2, chain=True, style="skin"))
    P.append(loft("mouth", [R([0, 0, -0.3], [3.4, 0.5]), R([0, 0, 0.2], [3.6, 0.6])], parent="body", pivot=[0, -0.35, 6.5],
                  sides=8, subdiv=0, style="mouth"))
    K.add_eyes(P, "body", [2.55, 0.65, 5.0], 72, EYE_SIZE, EYE, density, pitch=-8)
    # anglerfish lure
    P.append(loft("lure", [R([0, 0, 0], [0.5, 0.5]), R([0, 2.2, 1.0], [0.42, 0.42]), R([0, 3.4, 3.2], [0.36, 0.36]),
                           R([0, 3.0, 5.4], [0.3, 0.3]), R([0, 2.0, 6.4], [0.25, 0.25])],
                  parent="body", pivot=[0, 1.6, 4.6], sides=8, subdiv=2, chain=True, style="skin"))
    P.append(loft("bulb", [R([0, 0, -0.2], [0.5, 0.5]), R([0, -0.6, 0], [1.3, 1.3]), R([0, -1.3, 0], [1.0, 1.0]), R([0, -1.6, 0], [0.2, 0.2])],
                  parent="lure", attach={"t": 1.0, "around": 0.5, "offset": 0.0, "align": "none"}, sides=10, subdiv=2,
                  up=[0, 0, 1], style="bulb"))
    P.append(loft("tail", [R([0, 0, 0], [1.6, 1.2]), R([0, -0.1, -4.0], [1.0, 0.8]), R([0, -0.3, -8.5], [0.6, 0.5]),
                           R([0, -0.4, -13.0], [0.35, 0.3]), R([0, -0.3, -17.5], [0.15, 0.12])],
                  parent="body", pivot=[0, 0.2, -6.0], sides=8, subdiv=2, chain=True, style="skin"))
    spec = {
        "name": "Lanternray", "density": density, "budget": {"tris": 5000, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.28, "gradient": 0.25, "ao": 0.0, "ao_height": 1.0},
        "render": {"background": "#1b2430", "hero": [30, 28], "shadow": 0.5},
        "palette": {"ramps": PALETTE}, "styles": styles(), "parts": P,
    }
    spec["animations"] = animations()
    K.mirror_chain_tracks(spec)
    return spec


WING = ["wing_0", "wing_1", "wing_2", "wing_3"]
TAIL = ["tail_0", "tail_1", "tail_2", "tail_3"]
LURE = ["lure_0", "lure_1", "lure_2", "lure_3"]


def flap(amp, cycles, lag=0.1, phase=0.0, bias=0.0):
    return wave(WING, "z", amp, cycles, lag=lag, growth=1.25, phase=phase, bias=bias)


def tl(length, keys_, loop=True, extra=()):
    c = timeline(length, keys_, loop=loop, extra=extra, lock=False)
    c["grounded"] = False
    return c


def animations():
    A = {}
    A["idle"] = tl(2.4, [(0, {}, None), (2.4, {}, None)], extra=[
        flap(16, 1, lag=0.12), osc("body", "y", 0.7, 1, ch="position", phase=0.3), osc("body", "x", 3, 1, phase=0.55),
        wave(TAIL, "y", 10, 1, lag=0.12, growth=1.3), wave(LURE, "x", 6, 1, lag=0.15, phase=0.4),
        osc("horn_l", "y", 8, 2), osc("horn_r", "y", -8, 2)])
    A["fly"] = tl(1.2, [(0, {"body": {"r": [6, 0, 0]}}, None), (1.2, {"body": {"r": [6, 0, 0]}}, None)], extra=[
        flap(26, 1, lag=0.1), osc("body", "y", 1.0, 1, ch="position", phase=0.3), osc("body", "x", 4, 1, phase=0.55),
        wave(TAIL, "y", 14, 1, lag=0.1, growth=1.3), wave(LURE, "x", 10, 1, lag=0.12, phase=0.5)])
    A["fly_fast"] = tl(0.7, [(0, {"body": {"r": [12, 0, 0]}}, None), (0.7, {"body": {"r": [12, 0, 0]}}, None)], extra=[
        flap(34, 1, lag=0.08), osc("body", "y", 1.4, 1, ch="position", phase=0.3), osc("body", "x", 6, 1, phase=0.55),
        wave(TAIL, "x", 10, 2, lag=0.1, growth=1.3), wave(LURE, "x", 14, 1, lag=0.1, phase=0.5)])
    A["glide"] = tl(3.0, [(0, {"wing_0": {"r": [0, 0, 6]}}, None), (3.0, {"wing_0": {"r": [0, 0, 6]}}, None)], extra=[
        osc("body", "z", 8, 1, raw=True), osc("body", "y", 0.5, 1, ch="position"), wave(WING, "z", 3, 2, lag=0.15),
        wave(TAIL, "y", 8, 1, lag=0.15, growth=1.2)])
    # attack: tail-whip swoop. hit @ 0.45
    A["attack"] = tl(0.9, [
        (0, {}, None),
        (0.25, {"body": {"r": [-18, 0, 0], "p": [0, 1.6, -1.6]}, "wing_0": {"r": [0, 0, 30]}, "tail_0": {"r": [-20, 0, 0]}}, "ease"),
        (0.42, {"body": {"r": [20, 0, 0], "p": [0, -1.2, 3.0]}, "wing_0": {"r": [0, 0, -26]}, "tail_0": {"r": [40, 0, 0]}, "tail_1": {"r": [30, 0, 0]}}, "out"),
        (0.6, {"body": {"r": [6, 0, 0], "p": [0, -0.4, 1.6]}, "tail_0": {"r": [-10, 0, 0]}}, "ease"), (0.9, {}, "ease")], loop=False)
    # flash (lantern_flash): rear up, belly to the foe, BLAZE (release @ 0.5), fold back
    A["flash"] = tl(1.3, [
        (0, {}, None),
        (0.38, {"body": {"r": [-62, 0, 0], "p": [0, 2.4, -1.0]}, "wing_0": {"r": [0, 0, 34]}, "wing_1": {"r": [0, 0, 10]},
                "tail_0": {"r": [30, 0, 0]}, "lure_0": {"r": [30, 0, 0]}}, "ease"),
        (0.55, {"body": {"r": [-74, 0, 0], "p": [0, 2.8, -1.2]}, "wing_0": {"r": [0, 0, -12]}, "wing_1": {"r": [0, 0, -14]},
                "tail_0": {"r": [36, 0, 0]}}, "out"),
        (0.9, {"body": {"r": [-40, 0, 0], "p": [0, 1.6, -0.5]}, "wing_0": {"r": [0, 0, 18]}}, "ease"), (1.3, {}, "ease")], loop=False)
    A["hit"] = tl(0.5, [
        (0, {}, None),
        (0.07, {"body": {"r": [-14, 0, 12], "p": [0, 0.8, -1.4]}, "wing_0": {"r": [0, 0, -30]}, "wing_1": {"r": [0, 0, -20]}}, "out"),
        (0.25, {"body": {"r": [4, 0, -4], "p": [0, -0.3, -0.6]}}, "ease"), (0.5, {}, "ease")], loop=False)
    down = {"body": {"p": [0, -HOVER + 1.4, 0], "r": [4, 0, 8]}, "wing_0": {"r": [0, 0, -14]}, "wing_1": {"r": [0, 0, -8]},
            "wing_2": {"r": [0, 0, -6]}, "tail_0": {"r": [8, 0, 0]}, "lure_0": {"r": [60, 0, 0]}, "lure_1": {"r": [30, 0, 0]}}
    A["ko"] = tl(1.3, [
        (0, {}, None), (0.2, {"body": {"r": [-10, 0, 20], "p": [0, 1.2, 0]}, "wing_0": {"r": [0, 0, 40]}}, "out"),
        (0.7, dict(down, body={"p": [0, -HOVER + 1.2, 0], "r": [8, 0, -10]}), "in"),
        (0.85, dict(down, body={"p": [0, -HOVER + 2.0, 0], "r": [2, 0, 6]}), "out"), (1.0, down, "in"), (1.3, down, None)], loop=False)
    # happy: a barrel roll, lure bobbing
    A["happy"] = tl(1.6, [(0, {}, None), (0.2, {"body": {"p": [0, 1.2, 0]}}, "ease"),
                          (0.95, {"body": {"r": [0, 0, 360], "p": [0, 2.2, 0]}}, "inout_back"), (1.6, {"body": {"r": [0, 0, 360]}}, "ease")],
                     extra=[flap(24, 2, lag=0.1), wave(TAIL, "y", 20, 2, lag=0.1, growth=1.2), wave(LURE, "x", 16, 2, lag=0.1)])
    return A


if __name__ == "__main__":
    quick = "--quick" in sys.argv
    dens = DENSITY / 4 if quick else DENSITY
    spec = make_spec(dens)
    strips = ["idle", "fly", "flash", "ko", "happy"] if "--strips" in sys.argv else []
    eyes = eye_strip(EYE, 96, round(96 * EYE_SIZE[1] / EYE_SIZE[0]))
    K.build(spec, CID, quick=quick, strips=strips, publish=not quick, eyes=eyes, nstrength=1.4, orm=dict(rough=ROUGH),
            views=[("iso", dict(yaw=45, pitch=40)), ("under", dict(yaw=20, pitch=-25))])
