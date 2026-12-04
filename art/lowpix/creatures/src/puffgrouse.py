"""Puffgrouse (balloon bird). Kitbashed from the owner's lowpix specs:
  * ibis_scribe.json   - bird build: egg torso loft, head loft + short tapering beak, folded wing with covert rows and a
                         dark primaries band, quill-striped tail fan
  * rexhood_bunny.json - the round, low-slung prey silhouette and its twitchy look-around idle beats
Grouse marks: barred rufous plumage, red comb over the eye, orange throat air sacs (prairie-chicken style), feathered feet,
black-tipped fan tail. `inflate`: the body balloons (children counter-scaled so the head stays bird-sized), the sacs
blow up and it floats off, legs dangling; `deflate` lets it all out. Photobash: Poly Haven wool_boucle (down),
leather_white (skin of the sacs and the legs).
"""
from __future__ import annotations

import sys

import lpkit as K
from eyes import eye_strip
from lpkit import R, keys, loft, osc, part, timeline, wave

CID = "puffgrouse"
DENSITY = 48.0
EYE = dict(skin="#4a3424", skin_dark="#1a0f08", iris="#3a2210", iris_dark="#120804", pupil_kind="round", pupil=0.5,
           iris_r=1.15, up=0.12, lo=0.06, look_l=(0.0, 0.0), look_r=(0.0, 0.0), sclera="#2c1a0c", rim=0.18, lash="#0a0604",
           fibres=15)
EYE_SIZE = (0.95, 0.78)

PALETTE = {
    "plumage": ["#1a120b", "#2a1d12", "#3c2a1a", "#503923", "#664a2e", "#7c5c3a", "#937048", "#a88558"],
    "dark": ["#0b0907", "#15110d", "#201a14", "#2c241c"],
    "pale": ["#6e6456", "#94897a", "#b8ad9c", "#d5ccbb", "#e9e3d6", "#f5f1e8"],
    "comb": ["#4d0c08", "#7a160f", "#a32419", "#c73627", "#e05444", "#ee7a6a"],
    "sac": ["#5e260b", "#873a11", "#b05418", "#d27022", "#ec9139", "#f8b462", "#fdd59a"],
    "beak": ["#17130e", "#2c261d", "#433a2d", "#5e5340", "#7b6e57"],
}


# baked per-texel roughness: matte plumage, waxy comb, taut glossy air sac, horn beak
ROUGH = [("eye_[lr]", 0.12), ("style:plumage", 0.86), ("style:head", 0.82), ("style:wing", 0.8), ("style:tail", 0.8),
         ("style:comb", 0.5), ("style:sac", 0.28), ("style:beak", 0.38), ("style:leg", 0.55), ("style:toe", 0.5)]

def styles():
    feathers = {"op": "scales", "along": "z", "size": [0.4, 0.32], "shape": "round", "gradient": 1.0, "rim": 1.0,
                "shadow": -1.0, "jitter": 0.7}
    bars = {"op": "stripes", "axis": "y", "period": 0.3, "width": 0.14, "ramp": "dark", "tone": 2.6, "wobble": 0.9}
    return {
        "plumage": {"ramp": "plumage", "tone": 4.4, "dither": 0.3, "layers": [
            {"op": "band", "axis": "y", "from": -1.0, "to": -0.25, "ramp": "pale", "tone": 3.8, "wobble": 0.2, "wobble_scale": 1.5},
            feathers, bars,
            {"op": "spots", "count": 110, "radius": [0.07, 0.15], "ramp": "pale", "tone": 4.4, "where": {"y": [-0.2, 1.0]}, "seed": 4},
            {"op": "photo", "src": "polyhaven:wool_boucle", "scale": 3, "amount": 1.0},
            {"op": "noise", "scale": 0.8, "amount": 0.5, "seed": 2}]},
        "head": {"ramp": "plumage", "tone": 4.6, "dither": 0.3, "layers": [
            dict(feathers, size=[0.28, 0.24]), dict(bars, period=0.3, width=0.2),
            {"op": "band", "axis": "y", "from": -1.0, "to": -0.72, "ramp": "pale", "tone": 4.0, "wobble": 0.1},
            {"op": "photo", "src": "polyhaven:wool_boucle", "scale": 2, "amount": 0.8}]},
        "wing": {"ramp": "plumage", "tone": 4.2, "dither": 0.25, "layers": [
            {"op": "stripes", "axis": "path", "period": 0.14, "width": 0.3, "shift": -1.0, "range": [0.0, 0.7]},
            {"op": "spots", "count": 30, "radius": [0.08, 0.16], "ramp": "pale", "tone": 4.6, "where": {"y": [-0.6, 1.0]}, "seed": 3},
            {"op": "band", "axis": "path", "from": 0.7, "to": 1.0, "ramp": "dark", "tone": 2.6},
            {"op": "stripes", "axis": "path", "period": 0.08, "width": 0.2, "shift": 1.3, "range": [0.7, 1.0]},
            {"op": "photo", "src": "polyhaven:wool_boucle", "scale": 3, "amount": 0.6}]},
        "tail": {"ramp": "plumage", "tone": 4.4, "dither": 0.25, "layers": [
            {"op": "stripes", "axis": "x", "period": 0.5, "width": 0.18, "shift": -1.0},
            {"op": "band", "axis": "path", "from": 0.72, "to": 0.9, "ramp": "dark", "tone": 1.8},
            {"op": "band", "axis": "path", "from": 0.9, "to": 1.0, "ramp": "pale", "tone": 4.4}]},
        "comb": {"ramp": "comb", "tone": 3.8, "dither": 0.2, "layers": [
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 1.0, "amount": 1.4},
            {"op": "stripes", "axis": "z", "period": 0.25, "width": 0.4, "shift": 0.7}]},
        "sac": {"ramp": "sac", "tone": 4.4, "dither": 0.2, "layers": [
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 1.2, "amount": 1.2},
            {"op": "gradient", "axis": "y", "amount": 1.2}]},
        "beak": {"ramp": "beak", "tone": 2.6, "layers": [{"op": "gradient", "axis": "path", "amount": 1.2}]},
        "leg": {"ramp": "pale", "tone": 4.2, "dither": 0.3, "layers": [
            dict(feathers, size=[0.22, 0.2], along="y"),
            {"op": "photo", "src": "polyhaven:wool_boucle", "scale": 1.2, "amount": 1.2}]},
        "toe": {"ramp": "beak", "tone": 3.0, "layers": [{"op": "stripes", "axis": "x", "period": 0.6, "width": 0.3, "shift": -1.0}]},
    }


def make_spec(density=DENSITY):
    P = []
    P.append(loft("body", [R([0, 0.6, -4.6], [3.4, 3.0]), R([0, 0.2, -3.2], [6.0, 5.6]), R([0, 0.0, -0.8], [7.2, 6.8]),
                           R([0, 0.2, 1.6], [7.0, 6.8]), R([0, 0.9, 3.4], [5.0, 5.2]), R([0, 1.9, 4.5], [2.8, 3.0])],
                  pivot=[0, 6.4, 0], sides=24, rnd=2.0, subdiv=2, style="plumage"))
    P.append(loft("head", [R([0, 0, -1.3], [2.4, 2.4]), R([0, 0.25, -0.3], [2.9, 2.9]), R([0, 0.15, 0.65], [2.75, 2.6]),
                           R([0, -0.15, 1.4], [1.95, 1.8]), R([0, -0.3, 1.8], [1.15, 1.0])],
                  parent="body", pivot=[0, 3.7, 4.5], sides=16, subdiv=1, style="head"))
    P.append(loft("beak", [R([0, 0, 0], [1.05, 0.9]), R([0, -0.15, 0.5], [0.75, 0.65]), R([0, -0.5, 0.85], [0.25, 0.25])],
                  parent="head", pivot=[0, -0.3, 1.7], sides=7, subdiv=0, style="beak"))
    for side, s in (("l", 1), ("r", -1)):
        P.append(loft(f"comb_{side}", [R([0, 0, -0.7], [0.55, 0.5]), R([0.15 * s, 0.3, 0.0], [0.8, 0.9]), R([0, 0.1, 0.7], [0.45, 0.45])],
                      parent="head", pivot=[1.0 * s, 0.82, 0.25], sides=7, subdiv=1, style="comb"))
        P.append(loft(f"sac_{side}", [R([0, 0, 0], [0.5, 0.5]), R([0.25 * s, 0, 0], [1.0, 1.0]), R([0.55 * s, 0, 0], [1.05, 1.05]),
                                      R([0.82 * s, 0, 0], [0.6, 0.6]), R([0.92 * s, 0, 0], [0.15, 0.15])],
                      parent="body", pivot=[1.45 * s, 2.3, 4.2], sides=10, subdiv=1, style="sac"))
    K.add_eyes(P, "head", [1.46, 0.3, 0.45], 70, EYE_SIZE, EYE, density)
    P.append(loft("wing", [R([0, 0, 0], [1.0, 3.6]), R([0.4, -0.2, -2.4], [1.2, 3.8]), R([0.3, 0, -4.6], [0.8, 2.4]),
                           R([0, 0.3, -5.6], [0.2, 0.6])],
                  parent="body", pivot=[3.0, 1.2, 1.8], sides=8, rnd=2.4, subdiv=1, mirror=True, style="wing"))
    P.append(loft("tail", [R([0, 0, 0], [3.0, 0.8]), R([0, 0.6, -1.4], [4.8, 0.6]), R([0, 1.2, -2.6], [5.6, 0.4]),
                           R([0, 1.4, -3.0], [4.2, 0.2])],
                  parent="body", pivot=[0, 1.2, -4.2], sides=8, rnd=2.4, subdiv=1, style="tail"))
    P.append(loft("leg", [R([0, 0.8, 0], [1.8, 1.8]), R([0, -0.8, 0.2], [1.3, 1.3]), R([0, -2.4, 0.3], [1.0, 1.0])],
                  parent="body", pivot=[1.6, -2.4, 0.6], sides=8, subdiv=0, mirror=True, style="leg", up=[0, 0, 1]))
    P.append(loft("foot", [R([0, 0, -0.4], [0.9, 0.4]), R([0, -0.05, 0.6], [1.8, 0.35]), R([0, -0.05, 1.3], [2.0, 0.25])],
                  parent="leg", pivot=[0, -2.8, 0.3], sides=6, rnd=2.6, subdiv=0, style="toe"))
    spec = {
        "name": "Puffgrouse", "density": density, "budget": {"tris": 4000, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.26, "gradient": 0.2, "ao": 0.8, "ao_height": 3.0},
        "render": {"background": "#28302a", "hero": [24, 20], "shadow": 0.5},
        "palette": {"ramps": PALETTE}, "styles": styles(), "parts": P,
    }
    K.rest_on_ground(P, density)
    spec["animations"] = animations()
    K.ground_lock(spec)
    return spec


KIDS = ["head", "wing", "tail", "leg"]


def puffed(k, extra=None, up=0.0, sac=0.14):
    """body balloons by (1+k); children counter-scale to stay bird-sized; sacs blow up on top"""
    inv = 1.0 / (1.0 + k) - 1.0
    p = {"body": {"s": [k, k, k], "p": [0, up, 0]}}
    # pivots scale with the balloon: pull each child back so it sits on the new surface instead of floating off it
    f = k / 1.2
    pull = {"head": [0, -0.84 * f, -1.02 * f], "leg": [0, -0.8 * f, 0], "wing": [0.6 * f, 0, 0], "tail": [0, 0, 0]}
    for n in KIDS:
        p[n] = {"s": [inv, inv, inv], "p": pull[n]}
    p["sac_l"] = {"s": [inv + sac, inv + sac, inv + sac]}
    p["sac_r"] = {"s": [inv + sac, inv + sac, inv + sac]}
    for n, v in (extra or {}).items():
        p[n] = dict(p.get(n, {}), **v)
    return p


def animations():
    A = {}
    # idle: twitchy prey - pecks, freezes, looks around in jerks, tail flicks
    A["idle"] = timeline(2.8, [(0, {}, None), (2.8, {}, None)], loop=True, extra=[
        osc("body", None, [0.02, 0.025, 0.0], 3, ch="scale"),
        keys("head", [[0, 0], [0.3, 0], [0.34, 34], [0.9, 34], [0.94, -30], [1.5, -30], [1.54, 0], [2.8, 0]], axis="y"),
        keys("head", [[0, 0], [1.7, 0], [1.85, 40], [1.95, 10], [2.05, 40], [2.2, 0], [2.8, 0]], axis="x", ease="smooth"),
        keys("tail", [[0, 0], [1.0, 0], [1.05, -16], [1.12, 0], [2.4, 0], [2.45, -16], [2.52, 0], [2.8, 0]], axis="x"),
        osc("wing", "z", 3, 3)])
    L = 0.5
    A["walk"] = timeline(L, [(0, {}, None), (L, {}, None)], loop=True, lift=[[0, 0], [L * 0.25, 0.5], [L * 0.5, 0], [L * 0.75, 0.5], [L, 0]], extra=[
        osc("leg", "x", 34, 1, mirror_phase=0.5), osc("foot", "x", -30, 1, phase=0.2, mirror_phase=0.5, bias=-6),
        osc("body", "z", 6, 1, raw=True), osc("head", "x", 10, 2, phase=0.1), osc("tail", "x", 8, 2)])
    L = 0.24  # run: annoyingly fast - a blur of legs, head down like a sprinter
    A["run"] = timeline(L, [(0, {"body": {"r": [16, 0, 0]}, "head": {"r": [-14, 0, 0]}, "wing": {"r": [0, 0, 16]}}, None),
                            (L, {"body": {"r": [16, 0, 0]}, "head": {"r": [-14, 0, 0]}, "wing": {"r": [0, 0, 16]}}, None)],
                        loop=True, lift=[[0, 0], [L * 0.25, 1.0], [L * 0.5, 0], [L * 0.75, 1.0], [L, 0]], extra=[
        osc("leg", "x", 56, 1, mirror_phase=0.5), osc("foot", "x", -44, 1, phase=0.2, mirror_phase=0.5, bias=-10),
        osc("body", "z", 5, 1, raw=True), osc("wing", "z", 22, 2, bias=16), osc("tail", "x", 14, 2, bias=-10)])
    # attack: a frantic peck flurry. hit @ 0.22
    A["attack"] = timeline(0.6, [
        (0, {}, None), (0.12, {"body": {"r": [-10, 0, 0], "p": [0, 0.4, -0.6]}, "head": {"r": [-20, 0, 0]}}, "ease"),
        (0.22, {"body": {"r": [22, 0, 0], "p": [0, 0, 1.0]}, "head": {"r": [30, 0, 0]}}, "in"),
        (0.32, {"body": {"r": [10, 0, 0]}, "head": {"r": [-6, 0, 0]}}, "out"),
        (0.4, {"body": {"r": [20, 0, 0], "p": [0, 0, 0.8]}, "head": {"r": [26, 0, 0]}}, "in"), (0.6, {}, "ease")])
    A["hit"] = timeline(0.45, [
        (0, {}, None),
        (0.06, {"body": {"r": [-16, 0, 8], "p": [0, 1.6, -0.8], "s": [0.14, 0.14, 0.14]}, "head": {"r": [-18, 20, 0]},
                "wing": {"r": [0, 0, 50]}, "tail": {"r": [-30, 0, 0]}}, "out"),
        (0.2, {"body": {"r": [4, 0, -2], "s": [0.04, 0.04, 0.04]}, "wing": {"r": [0, 0, 10]}}, "ease"), (0.45, {}, "ease")])
    back = {"body": {"r": [-170, 0, 0], "p": [0, 0.8, 0]}, "head": {"r": [20, 0, 30]}, "leg": {"r": [-20, 0, 0]}, "foot": {"r": [50, 0, 0]},
            "wing": {"r": [0, 0, 30]}}
    A["ko"] = timeline(1.1, [(0, {}, None), (0.2, {"body": {"p": [0, 2.4, 0], "r": [-40, 0, 0]}, "wing": {"r": [0, 0, 60]}}, "out"),
                             (0.55, dict(back, body={"r": [-176, 0, 0], "p": [0, 0.6, 0]}), "in"), (0.68, back, "out"), (1.1, back, None)],
                       lock=False, extra=[osc("foot", "x", 20, 6, mirror_phase=0.5)])
    # happy: a lek dance - stomping, tail fanned, sacs flashing
    A["happy"] = timeline(1.0, [(0, {"tail": {"r": [-40, 0, 0], "s": [0.2, 0, 0]}}, None), (1.0, {"tail": {"r": [-40, 0, 0], "s": [0.2, 0, 0]}}, None)],
                          loop=True, lift=[[0, 0], [0.12, 0.8], [0.25, 0], [0.37, 0.8], [0.5, 0], [0.62, 0.8], [0.75, 0], [0.87, 0.8], [1.0, 0]],
                          extra=[osc("leg", "x", 24, 4, mirror_phase=0.5), osc("body", "y", 12, 2, raw=True),
                                 keys("sac_l", [[0, [0.3, 0.3, 0.3]], [0.12, [1.0, 1.0, 1.0]], [0.25, [0.3, 0.3, 0.3]], [0.37, [1.0, 1.0, 1.0]], [0.5, [0.3, 0.3, 0.3]], [0.62, [1.0, 1.0, 1.0]], [0.75, [0.3, 0.3, 0.3]], [0.87, [1.0, 1.0, 1.0]], [1.0, [0.3, 0.3, 0.3]]], ch="scale"),
                                 keys("sac_r", [[0, [0.3, 0.3, 0.3]], [0.12, [1.0, 1.0, 1.0]], [0.25, [0.3, 0.3, 0.3]], [0.37, [1.0, 1.0, 1.0]], [0.5, [0.3, 0.3, 0.3]], [0.62, [1.0, 1.0, 1.0]], [0.75, [0.3, 0.3, 0.3]], [0.87, [1.0, 1.0, 1.0]], [1.0, [0.3, 0.3, 0.3]]], ch="scale"),
                                 osc("wing", "z", 14, 4, bias=10), osc("head", "x", 14, 4)])
    # inflate: startle freeze, BALLOON (x2.2, sacs blow up), lifts off and drifts up, legs dangling, wings flapping uselessly
    A["inflate"] = timeline(2.6, [
        (0, {}, None),
        (0.18, {"body": {"p": [0, 0.6, 0]}, "head": {"r": [-24, 0, 0]}, "tail": {"r": [-30, 0, 0]}}, "out"),
        (0.36, {"body": {"p": [0, 0.6, 0]}, "head": {"r": [-24, 0, 0]}, "tail": {"r": [-30, 0, 0]}}, None),
        (0.7, puffed(1.2, {"head": {"r": [-10, 0, 0]}, "leg": {"r": [10, 0, 0]}}, up=3.0), "out"),
        (1.1, puffed(1.25, {"leg": {"r": [24, 0, 0]}, "foot": {"r": [40, 0, 0]}}, up=10.0), "ease"),
        (1.8, puffed(1.2, {"body": {"r": [0, 0, 10]}, "leg": {"r": [30, 0, 8]}, "foot": {"r": [50, 0, 0]}}, up=22.0), "ease"),
        (2.6, puffed(1.2, {"body": {"r": [0, 0, -6]}, "leg": {"r": [26, 0, -6]}, "foot": {"r": [50, 0, 0]}}, up=30.0), "ease")],
        lock=False, extra=[osc("wing", "z", 40, 8, bias=20), keys("head", [[0, 0], [0.7, 0], [1.2, 30], [1.7, -30], [2.2, 30], [2.6, 0]], axis="y",
                                                                       ease="smooth")])
    A["inflate"]["grounded"] = False
    # deflate: the air rushes out - it zips around in a spin and drops into a flustered heap
    A["deflate"] = timeline(1.6, [
        (0, puffed(1.2, {"leg": {"r": [26, 0, -6]}, "foot": {"r": [50, 0, 0]}}, up=30.0), None),
        (0.2, puffed(0.9, {"body": {"r": [30, 200, 0]}, "leg": {"r": [40, 0, 0]}}, up=26.0, sac=0.0), "in"),
        (0.55, puffed(0.35, {"body": {"r": [-20, 560, 30]}, "leg": {"r": [50, 0, 20]}}, up=18.0, sac=-0.3), "linear"),
        (0.9, puffed(0.0, {"body": {"r": [10, 720, 0]}, "leg": {"r": [-30, 0, 0]}, "wing": {"r": [0, 0, 70]}}, up=4.0, sac=-0.5), "in"),
        (1.0, {"body": {"r": [0, 720, 0], "s": [0.2, -0.2, 0.2], "p": [0, -0.6, 0]}, "wing": {"r": [0, 0, 40]}}, "out"),
        (1.6, {"body": {"r": [0, 720, 0]}}, "ease")], lock=False)
    A["deflate"]["grounded"] = False
    return A


if __name__ == "__main__":
    quick = "--quick" in sys.argv
    dens = DENSITY / 4 if quick else DENSITY
    spec = make_spec(dens)
    strips = ["idle", "run", "inflate", "deflate"] if "--strips" in sys.argv else []
    eyes = eye_strip(EYE, 96, round(96 * EYE_SIZE[1] / EYE_SIZE[0]))
    K.build(spec, CID, quick=quick, strips=strips, publish=not quick, eyes=eyes, nstrength=1.4, orm=dict(rough=ROUGH),
            views=[("iso", dict(yaw=40, pitch=25)), ("head", dict(yaw=50, pitch=10, target=(0, 9, 4), radius=6))])
