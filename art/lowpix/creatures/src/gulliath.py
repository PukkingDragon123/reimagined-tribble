"""Gulliath (a herring gull the size of a rowboat). Kitbashed from the owner's lowpix specs:
  * ibis_scribe.json - bird build: tilted torso loft, head loft + tapering ridged beak loft, folded wing with covert
                       `rows` stripes and a dark `primaries` band, quill-striped tail fan, plume style
  * voltwing_wyvern.json - the flight wing: chain-lofted arm (wing_0..4) driven by a lagged `wave` for flaps
Two wing rigs (as in production birds): the sculpted folded wing shows on the ground, the chain wing in the air;
clips collapse whichever is not in use (scale) and cross-fades read as the wing unfolding.
Gull marks: grey mantle, black primaries with white mirrors, yellow hooked bill with the red gonys spot,
pale mean eye in a red orbital ring, pink webbed feet. Photobash: Poly Haven leather_white (skin), wool_boucle (down).
"""
from __future__ import annotations

import sys

import lpkit as K
from eyes import eye_strip
from lpkit import R, keys, loft, osc, part, timeline, wave

CID = "gulliath"
DENSITY = 22.0
EYE = dict(skin="#e4e2dc", skin_dark="#c8392b", iris="#efdc8a", iris_dark="#9a7d2c", pupil_kind="round", pupil=0.3,
           iris_r=1.25, up=0.22, lo=0.08, look_l=(0.1, 0.05), look_r=(0.1, 0.05), sclera="#d8c46c", rim=0.26, lash="#5a1610",
           tilt=0.24, fibres=17)
EYE_SIZE = (1.95, 1.5)

PALETTE = {
    "white": ["#615f5a", "#7d7b75", "#99978f", "#b4b2ab", "#cbc9c3", "#dfded8", "#eeede8", "#f8f7f3"],
    "mantle": ["#272c30", "#353b40", "#444b51", "#545c63", "#656e75", "#788188", "#8c949a", "#a1a8ad"],
    "black": ["#08090a", "#111214", "#1a1b1e", "#232528", "#2e3034", "#3a3d41"],
    "bill": ["#4f3c0e", "#735814", "#97761b", "#b89324", "#d3ae31", "#e6c64e", "#f2dc80"],
    "red": ["#3f0b08", "#66140f", "#8c1f17", "#ad2d22", "#c74032"],
    "leg": ["#46302b", "#634640", "#815d54", "#9c7469", "#b48c7f", "#c9a496"],
    "streak": ["#3e3d3a", "#56544f", "#6e6c66", "#86847d"],
}


# baked per-texel roughness: matte feathers, horn-glossy bill, scaly legs
ROUGH = [("eye_[lr]", 0.12), ("style:plume", 0.84), ("style:head", 0.82), ("style:mantle", 0.82), ("style:fold", 0.8),
         ("style:wing", 0.78), ("style:tail", 0.8), ("style:bill", 0.38), ("style:jaw", 0.4), ("style:leg", 0.55),
         ("style:web", 0.5), ("style:mouth", 0.35)]

def styles():
    feathers = {"op": "scales", "along": "z", "size": [0.7, 0.55], "shape": "round", "gradient": 0.5, "rim": -0.3,
                "shadow": -0.45, "jitter": 0.8}
    return {
        "plume": {"ramp": "white", "tone": 5.2, "dither": 0.3, "layers": [
            feathers,
            {"op": "photo", "src": "polyhaven:wool_boucle", "scale": 7, "amount": 0.7},
            {"op": "gradient", "axis": "y", "amount": 0.8},
            {"op": "noise", "scale": 1.4, "amount": 0.45, "seed": 3}]},
        "head": {"ramp": "white", "tone": 5.4, "dither": 0.3, "layers": [
            dict(feathers, size=[0.42, 0.34]),
            {"op": "patches", "scale": 0.35, "threshold": 0.72, "ramp": "streak", "tone": 3.0, "seed": 5,
             "where": {"y": [0.1, 1.0]}},
            {"op": "photo", "src": "polyhaven:wool_boucle", "scale": 5, "amount": 0.6}]},
        "mantle": {"ramp": "mantle", "tone": 4.4, "dither": 0.3, "layers": [
            dict(feathers, size=[1.0, 0.8], rim=0.8, shadow=-0.8),
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 6, "amount": 0.6},
            {"op": "noise", "scale": 1.2, "amount": 0.4, "seed": 4}]},
        # folded wing: covert rows -> tertials with white tips -> black primaries with white mirrors (ibis `rows`/`primaries`)
        "fold": {"ramp": "mantle", "tone": 4.4, "dither": 0.25, "layers": [
            {"op": "stripes", "axis": "path", "period": 0.09, "width": 0.3, "shift": -1.0, "range": [0.0, 0.58], "wobble": 0.2},
            {"op": "stripes", "axis": "path", "period": 0.09, "width": 0.14, "shift": 1.4, "range": [0.05, 0.58], "phase": 0.05},
            {"op": "band", "axis": "path", "from": 0.56, "to": 0.62, "ramp": "white", "tone": 5.4},
            {"op": "band", "axis": "path", "from": 0.62, "to": 1.0, "ramp": "black", "tone": 2.6},
            {"op": "stripes", "axis": "path", "period": 0.07, "width": 0.16, "shift": 1.2, "range": [0.62, 1.0]},
            {"op": "band", "axis": "path", "from": 0.9, "to": 0.95, "ramp": "white", "tone": 5.0},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 5, "amount": 0.6}]},
        # open wing: grey arm with a white trailing edge -> black hand with two white mirrors
        "wing": {"ramp": "mantle", "tone": 4.6, "dither": 0.25, "layers": [
            {"op": "stripes", "axis": "x", "period": 0.75, "width": 0.22, "shift": -0.9, "wobble": 0.15},
            {"op": "band", "axis": "z", "from": -1.0, "to": -0.55, "ramp": "white", "tone": 5.4},
            {"op": "band", "axis": "path", "from": 0.66, "to": 1.0, "ramp": "black", "tone": 2.6},
            {"op": "stripes", "axis": "x", "period": 0.55, "width": 0.16, "shift": 1.1, "range": [0.66, 1.0]},
            {"op": "spots", "count": 2, "radius": [0.8, 1.0], "ramp": "white", "tone": 5.2, "where": {"x": [0.78, 0.95]}, "seed": 6},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 6, "amount": 0.6}]},
        "tail": {"ramp": "white", "tone": 5.2, "dither": 0.25, "layers": [
            {"op": "stripes", "axis": "x", "period": 0.6, "width": 0.18, "shift": -0.9},
            {"op": "gradient", "axis": "path", "amount": -0.6}]},
        "bill": {"ramp": "bill", "tone": 4.6, "dither": 0.2, "layers": [
            {"op": "gradient", "axis": "y", "amount": 1.1},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 1.5, "amount": 0.7},
            {"op": "band", "axis": "path", "from": 0.9, "to": 1.0, "shift": 0.8}]},
        "jaw": {"ramp": "bill", "tone": 4.3, "dither": 0.2, "layers": [
            {"op": "band", "axis": "path", "from": 0.58, "to": 0.84, "ramp": "red", "tone": 3.4},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 1.5, "amount": 0.7}]},
        "leg": {"ramp": "leg", "tone": 3.6, "dither": 0.3, "layers": [
            {"op": "stripes", "axis": "y", "period": 0.28, "width": 0.25, "shift": -0.7, "wobble": 0.2},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 1.6, "amount": 1.3}]},
        "web": {"ramp": "leg", "tone": 3.2, "dither": 0.3, "layers": [
            {"op": "stripes", "axis": "x", "period": 0.95, "width": 0.22, "shift": -1.0},
            {"op": "band", "axis": "path", "from": 0.86, "to": 1.0, "ramp": "black", "tone": 2.2},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 1.6, "amount": 1.2}]},
        "mouth": {"ramp": "red", "tone": 2.0},
    }


def make_spec(density=DENSITY):
    P = []
    P.append(loft("body", [R([0, 0.8, -9.0], [5.6, 4.0]), R([0, 0.4, -6.0], [9.6, 8.4]), R([0, 0.0, -2.0], [12.0, 11.4]),
                           R([0, -0.4, 2.0], [12.6, 12.4]), R([0, 0.4, 5.0], [11.0, 11.6]), R([0, 1.4, 7.5], [7.6, 8.6])],
                  pivot=[0, 12.6, 0], rotation=[-18, 0, 0], sides=16, subdiv=1, style="plume",
                  paint={"layers": [{"op": "band", "axis": "y", "from": 0.55, "to": 1.0, "ramp": "mantle", "tone": 4.4,
                                     "wobble": 0.08, "where": {"z": [-1.0, 0.4]}}]}))
    P.append(loft("neck", [R([0, 0, 0], [7.2, 7.8]), R([0, 0.4, 2.4], [6.2, 6.6]), R([0, 0.6, 4.2], [5.6, 6.0])],
                  parent="body", pivot=[0, 1.6, 7.0], rotation=[-40, 0, 0], sides=12, subdiv=1, style="plume"))
    P.append(loft("head", [R([0, 0.2, -2.6], [5.0, 5.0]), R([0, 0.7, -0.8], [6.4, 6.2]), R([0, 0.5, 1.2], [6.2, 5.9]),
                           R([0, -0.1, 2.8], [4.8, 4.6]), R([0, -0.4, 3.8], [3.2, 3.2])],
                  parent="neck", pivot=[0, 0.8, 4.6], rotation=[50, 0, 0], sides=12, subdiv=1, style="head"))
    P.append(loft("beak", [R([0, 0, 0], [3.0, 2.3]), R([0, -0.1, 2.0], [2.2, 1.9]), R([0, -0.1, 4.0], [1.6, 1.55]),
                           R([0, -0.4, 5.3], [1.15, 1.35]), R([0, -1.1, 5.95], [0.6, 0.8]), R([0, -1.7, 6.05], [0.16, 0.16])],
                  parent="head", pivot=[0, -0.1, 3.4], sides=7, rnd=2.2, subdiv=1, style="bill"))
    P.append(loft("jaw", [R([0, 0, 0], [2.8, 1.1]), R([0, 0.0, 2.2], [2.0, 1.0]), R([0, -0.25, 3.6], [1.6, 1.5]),
                          R([0, 0.15, 4.8], [1.0, 0.7]), R([0, 0.45, 5.3], [0.3, 0.3])],
                  parent="head", pivot=[0, -1.35, 3.3], sides=7, subdiv=1, style="jaw"))
    P.append(loft("gape", [R([0, 0, 0], [2.5, 0.45]), R([0, 0, 2.2], [1.6, 0.35])], parent="head", pivot=[0, -0.95, 3.3],
                  sides=6, subdiv=0, style="mouth"))
    K.add_eyes(P, "head", [3.45, 1.05, 0.55], 80, EYE_SIZE, EYE, density)
    for side, s in (("l", 1), ("r", -1)):  # the scowl: a feathered ridge over each eye
        P.append(loft(f"brow_{side}", [R([0, 0, -1.0], [0.9, 0.7]), R([0.25 * s, 0.1, 0.4], [1.1, 0.8]), R([0, -0.35, 1.5], [0.6, 0.45])],
                      parent="head", pivot=[2.8 * s, 1.85, 0.6], rotation=[0, 0, -14 * s], sides=6, subdiv=1, style="head"))
    # folded wing (ground rig)
    P.append(loft("fold", [R([0, 0, 0], [2.0, 6.4]), R([0.6, -0.2, -4.0], [2.4, 7.4]), R([0.6, 0.2, -8.5], [1.8, 6.0]),
                           R([0.2, 0.8, -13.0], [1.0, 3.6]), R([-0.5, 1.5, -17.5], [0.3, 1.2])],
                  parent="body", pivot=[5.0, 2.0, 3.8], sides=8, rnd=2.4, subdiv=1, mirror=True, style="fold"))
    # open wing (flight rig): chain arm -> hand
    P.append(loft("wing", [R([0, 0, 0], [8.0, 1.6]), R([5.0, 0.4, -0.6], [8.6, 1.3]), R([10.0, 0.8, -0.4], [7.8, 1.0]),
                           R([15.0, 0.6, -1.6], [6.4, 0.7]), R([20.0, 0.2, -3.6], [4.2, 0.45]), R([24.0, -0.2, -6.0], [1.0, 0.2])],
                  parent="body", pivot=[4.6, 2.4, 3.0], sides=10, rnd=2.2, subdiv=1, chain=True, mirror=True, style="wing"))
    P.append(loft("tail", [R([0, 0, 0], [4.8, 1.4]), R([0, -0.2, -2.6], [6.6, 1.0]), R([0, -0.4, -4.6], [7.0, 0.6]),
                           R([0, -0.5, -5.4], [5.8, 0.3])],
                  parent="body", pivot=[0, 1.0, -8.4], sides=8, rnd=2.4, subdiv=1, style="tail"))
    # legs: feathered thigh hidden in the belly, pink scaled tarsus, webbed foot
    P.append(part("leg", "bone", parent="body", pivot=[2.6, -4.6, 0.6], rotation=[18, 0, 0], mirror=True))
    P.append(loft("tarsus", [R([0, 0.6, 0], [2.0, 2.0]), R([0, -1.4, 0.3], [1.1, 1.1]), R([0, -4.6, -0.3], [0.8, 0.85]),
                             R([0, -7.0, -0.1], [0.9, 0.9])],
                  parent="leg", pivot=[0, 0, 0], sides=7, subdiv=0, style="leg", up=[0, 0, 1]))
    P.append(part("ankle", "bone", parent="leg", pivot=[0, -7.2, 0.0]))
    P.append(loft("foot", [R([0, 0, -0.5], [1.0, 0.5]), R([0, -0.05, 1.3], [2.9, 0.4]), R([0, -0.1, 2.9], [4.2, 0.3]),
                           R([0, -0.1, 3.6], [3.0, 0.2])],
                  parent="ankle", pivot=[0, -0.1, 0.0], sides=6, rnd=2.6, subdiv=0, style="web"))
    spec = {
        "name": "Gulliath", "density": density, "budget": {"tris": 6000, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.26, "gradient": 0.2, "ao": 0.8, "ao_height": 5.0},
        "render": {"background": "#24323b", "hero": [36, 24], "shadow": 0.5},
        "palette": {"ramps": PALETTE}, "styles": styles(), "parts": P,
    }
    K.rest_on_ground(P, density)
    spec["animations"] = animations()
    K.mirror_chain_tracks(spec)
    K.ground_lock(spec)
    return spec


WING = ["wing_0", "wing_1", "wing_2", "wing_3", "wing_4"]
SHRINK = [-0.97, -0.97, -0.97]
GROUND = {"wing_0": {"s": SHRINK}}          # flight wing packed away
AIR = {"fold": {"s": SHRINK}, "leg": {"r": [62, 0, 0]}, "ankle": {"r": [70, 0, 0]}}  # folded wing away, feet tucked


def g(pose=None, **kw):
    out = dict(GROUND)
    out.update(pose or {})
    out.update(kw)
    return out


def a(pose=None, **kw):
    out = {k: dict(v) for k, v in AIR.items()}
    out.update(pose or {})
    out.update(kw)
    return out


def flap(amp, cycles, lag=0.1, phase=0.0, bias=0.0):
    return wave(WING, "z", amp, cycles, lag=lag, growth=1.2, phase=phase, bias=bias)


def tl(length, keys_, loop=True, extra=()):
    c = timeline(length, keys_, loop=loop, extra=extra, lock=False)
    c["grounded"] = False
    return c


def animations():
    A = {}
    # idle: chest out, snappy bird head-turns, one smug beak clack
    A["idle"] = timeline(3.2, [(0, g(), None), (3.2, g(), None)], loop=True, extra=[
        osc("body", None, [0.025, 0.03, 0.0], 2, ch="scale"),
        keys("head", [[0, 0], [0.5, 0], [0.56, 32], [1.4, 32], [1.46, -24], [2.3, -24], [2.36, 0], [3.2, 0]], axis="y"),
        keys("neck", [[0, 0], [1.4, 0], [1.5, -8], [2.3, -8], [2.4, 0], [3.2, 0]], axis="x"),
        keys("jaw", [[0, 0], [2.6, 0], [2.66, 16], [2.72, 0], [2.8, 12], [2.86, 0], [3.2, 0]], axis="x"),
        osc("tail", "y", 6, 2, phase=0.3)])
    L = 0.7  # walk: a bully's waddle
    A["walk"] = timeline(L, [(0, g(), None), (L, g(), None)], loop=True, lift=[[0, 0], [L * 0.25, 0.5], [L * 0.5, 0], [L * 0.75, 0.5], [L, 0]], extra=[
        osc("leg", "x", 30, 1, mirror_phase=0.5), osc("ankle", "x", -24, 1, phase=0.2, mirror_phase=0.5, bias=-6),
        osc("body", "z", 7, 1, raw=True), osc("body", "y", 6, 1, raw=True, phase=0.25),
        osc("neck", "x", 8, 2, phase=0.1), osc("head", "x", -6, 2, phase=0.15), osc("tail", "y", 10, 1, phase=0.5)])
    L = 0.42  # run: wings half up, flapping for balance
    A["run"] = timeline(L, [(0, g({"body": {"r": [14, 0, 0]}, "fold": {"r": [0, 0, 24]}}), None),
                            (L, g({"body": {"r": [14, 0, 0]}, "fold": {"r": [0, 0, 24]}}), None)], loop=True,
                        lift=[[0, 0], [L * 0.25, 1.2], [L * 0.5, 0], [L * 0.75, 1.2], [L, 0]], extra=[
        osc("leg", "x", 42, 1, mirror_phase=0.5), osc("ankle", "x", -34, 1, phase=0.2, mirror_phase=0.5, bias=-10),
        osc("body", "z", 8, 1, raw=True), osc("fold", "z", 26, 2, bias=24), osc("neck", "x", 10, 2), osc("tail", "y", 14, 1)])
    # attack: beak stab. hit @ 0.3
    A["attack"] = timeline(0.7, [
        (0, g(), None),
        (0.2, g({"body": {"r": [-8, 0, 0], "p": [0, 0, -1.0]}, "neck": {"r": [-20, 0, 0]}, "head": {"r": [-10, 0, 0]}, "jaw": {"r": [30, 0, 0]},
                 "fold": {"r": [0, 0, 14]}}), "ease"),
        (0.3, g({"body": {"r": [12, 0, 0], "p": [0, 0, 2.4]}, "neck": {"r": [36, 0, 0]}, "head": {"r": [8, 0, 0]}, "jaw": {"r": [0, 0, 0]}}), "out"),
        (0.45, g({"body": {"r": [6, 0, 0], "p": [0, 0, 1.4]}, "neck": {"r": [14, 0, 0]}, "head": {"r": [0, 0, 18]}}), "ease"),
        (0.7, g(), "ease")])
    A["hit"] = timeline(0.45, [
        (0, g(), None),
        (0.06, g({"body": {"r": [-14, 0, 6], "p": [0, 0, -1.6], "s": [0.1, 0.08, 0.06]}, "neck": {"r": [-24, 0, 0]}, "head": {"r": [-16, 14, 0]},
                  "jaw": {"r": [26, 0, 0]}, "fold": {"r": [0, 0, 30]}, "tail": {"r": [-20, 0, 0]}}), "out"),
        (0.22, g({"body": {"r": [4, 0, -2]}, "neck": {"r": [6, 0, 0]}, "jaw": {"r": [4, 0, 0]}}), "ease"), (0.45, g(), "ease")])
    # ko: keels over sideways onto its back - feet in the air twitching, wings splayed, beak agape.
    # Ground-locked, so whatever touches the turf (back, wing, head) rests exactly on it; a small bounce on impact.
    back = g({"body": {"r": [-14, 0, 170]}, "neck": {"r": [-28, 0, 0]}, "head": {"r": [-18, 0, 30]}, "jaw": {"r": [30, 0, 0]},
              "leg": {"r": [-26, 0, 0]}, "ankle": {"r": [34, 0, 0]}, "fold": {"r": [0, 0, 34]}, "tail": {"r": [-14, 0, 0]}})
    A["ko"] = timeline(1.4, [
        (0, g(), None), (0.25, g({"body": {"r": [12, 0, -12]}, "neck": {"r": [20, 0, 0]}, "jaw": {"r": [20, 0, 0]}}), "ease"),
        (0.7, dict(back, body={"r": [-14, 0, 182]}), "in"), (0.86, back, "out"), (1.4, back, None)],
        lift=[[0, 0], [0.7, 0], [0.78, 1.4], [0.9, 0], [1.4, 0]],
        extra=[osc("ankle", "x", 16, 5, mirror_phase=0.5)])
    # happy: the gull "long call" - head down, then thrown back laughing HA-HA-HA-HA
    down = g({"neck": {"r": [34, 0, 0]}, "head": {"r": [24, 0, 0]}, "body": {"r": [10, 0, 0]}})
    up = g({"neck": {"r": [-44, 0, 0]}, "head": {"r": [-46, 0, 0]}, "body": {"r": [-10, 0, 0], "s": [0.06, 0.04, 0.0]}, "jaw": {"r": [26, 0, 0]},
            "fold": {"r": [0, 0, 10]}})
    A["happy"] = timeline(1.8, [(0, g(), None), (0.3, down, "ease"), (0.48, up, "out"), (1.45, up, None), (1.8, g(), "ease")],
                          loop=True, extra=[keys("jaw", [[0, 0], [0.5, 0], [0.6, 22], [0.72, -14], [0.84, 22], [0.96, -14], [1.08, 22],
                                                         [1.2, -14], [1.32, 18], [1.45, -20], [1.8, -26]], axis="x"),
                                            osc("body", "y", 3, 4, raw=True)])
    # flight
    A["fly"] = tl(0.9, [(0, a({"body": {"r": [18, 0, 0]}}), None), (0.9, a({"body": {"r": [18, 0, 0]}}), None)], extra=[
        flap(30, 1, lag=0.1), osc("body", "y", 1.4, 1, ch="position", phase=0.3), osc("neck", "x", 4, 1, phase=0.45),
        osc("tail", "x", 5, 1, phase=0.5)])
    A["glide"] = tl(3.0, [(0, a({"body": {"r": [16, 0, 0]}, "wing_0": {"r": [0, 0, 6]}}), None),
                          (3.0, a({"body": {"r": [16, 0, 0]}, "wing_0": {"r": [0, 0, 6]}}), None)], extra=[
        osc("body", "z", 10, 1, raw=True), osc("body", "y", 0.8, 1, ch="position"), wave(WING, "z", 3, 2, lag=0.2),
        keys("head", [[0, 0], [1.0, 0], [1.1, 24], [2.0, 24], [2.1, 0], [3.0, 0]], axis="y")])
    # dive_steal (gull_dive): leap, wings snap open, climb, fold and stoop, SNATCH (hit @ 1.0), climb out, flare and land smug
    A["dive_steal"] = timeline(2.3, [
        (0, g(), None),
        (0.18, g({"body": {"p": [0, -2.0, -0.6], "r": [10, 0, 0]}, "neck": {"r": [20, 0, 0]}, "fold": {"r": [0, 0, 16]}}), "ease"),
        (0.36, a({"body": {"p": [0, 10.0, 0.0], "r": [-20, 0, 0]}, "wing_0": {"r": [0, 0, 40]}, "wing_1": {"r": [0, 0, 16]}}), "out"),
        (0.52, a({"body": {"p": [0, 22.0, 4.0], "r": [-6, 0, 0]}, "wing_0": {"r": [0, 0, -36]}, "wing_1": {"r": [0, 0, -18]}}), "ease"),
        (0.66, a({"body": {"p": [0, 26.0, 8.0], "r": [34, 0, 0]}, "wing_0": {"r": [0, 34, 10]}, "wing_1": {"r": [0, 40, 0]},
                  "wing_2": {"r": [0, 30, 0]}}), "ease"),
        (0.94, a({"body": {"p": [0, 3.0, 30.0], "r": [56, 0, 0]}, "neck": {"r": [10, 0, 0]}, "jaw": {"r": [34, 0, 0]},
                  "wing_0": {"r": [0, 50, 18]}, "wing_1": {"r": [0, 50, 0]}, "wing_2": {"r": [0, 40, 0]}}), "in"),
        (1.0, a({"body": {"p": [0, 2.0, 32.0], "r": [30, 0, 0]}, "neck": {"r": [24, 0, 0]}, "jaw": {"r": [0, 0, 0]},
                 "wing_0": {"r": [0, 0, 30]}}), "out"),
        (1.3, a({"body": {"p": [0, 12.0, 24.0], "r": [-24, 0, 0]}, "wing_0": {"r": [0, 0, -34]}, "wing_1": {"r": [0, 0, -16]}}), "ease"),
        (1.55, a({"body": {"p": [0, 14.0, 12.0], "r": [-10, 0, 0]}, "wing_0": {"r": [0, 0, 36]}, "wing_1": {"r": [0, 0, 14]}}), "ease"),
        (1.85, a({"body": {"p": [0, 4.0, 2.0], "r": [-34, 0, 0]}, "wing_0": {"r": [0, -10, 20]}, "leg": {"r": [-20, 0, 0]}, "ankle": {"r": [0, 0, 0]}}), "ease"),
        (2.0, g({"body": {"p": [0, -1.0, 0.0], "r": [6, 0, 0], "s": [0.06, -0.06, 0.0]}, "neck": {"r": [14, 0, 0]}}), "out"),
        (2.3, g({"neck": {"r": [-12, 0, 0]}, "head": {"r": [-10, 0, 0]}}), "ease")], lock=False)
    A["dive_steal"]["grounded"] = False
    return A


if __name__ == "__main__":
    quick = "--quick" in sys.argv
    dens = DENSITY / 4 if quick else DENSITY
    spec = make_spec(dens)
    strips = ["idle", "walk", "happy", "fly", "dive_steal"] if "--strips" in sys.argv else []
    eyes = eye_strip(EYE, 96, round(96 * EYE_SIZE[1] / EYE_SIZE[0]))
    K.build(spec, CID, quick=quick, strips=strips, publish=not quick, eyes=eyes, nstrength=1.4, orm=dict(rough=ROUGH),
            views=[("iso", dict(yaw=40, pitch=25)), ("head", dict(yaw=55, pitch=8, target=(0, 21, 10), radius=10))])
