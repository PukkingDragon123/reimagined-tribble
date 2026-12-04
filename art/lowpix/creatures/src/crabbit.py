"""Crabbit (rabbit-crab). Kitbashed from the owner's lowpix specs:
  * hermit_crab.json   - walking-leg rig (leg bone -> upper -> knee -92 -> lower -> ankle -24 -> dactyl), claw/pincer joints
  * rexhood_bunny.json - long-eared rabbit head on a hood: ear lofts, head/nose proportions, cotton tail
Rebuilt as lofts at high density (photobash: Poly Haven coral_ground_02 shell mottling, brown_leather pores).
Walk/run carry the body turned 90 degrees: whatever way it travels, a crabbit hops sideways.
"""
from __future__ import annotations

import sys

import lpkit as K
from eyes import eye_strip
from lpkit import R, keys, loft, osc, part, timeline, wave

CID = "crabbit"
DENSITY = 30.0
EYE = dict(skin="#6f5b49", skin_dark="#2c221b", iris="#4a2a14", iris_dark="#120804", pupil_kind="round", pupil=0.5,
           iris_r=0.62, up=0.12, lo=0.04, look_l=(0.1, 0.0), look_r=(0.15, 0.08), sclera="#d6c9b5", rim=0.2,
           lash="#1c140f", open_h=0.7)
EYE_SIZE = (1.25, 1.05)

PALETTE = {
    "fur": ["#231a14", "#3a2e25", "#534337", "#6c5a4a", "#86725e", "#a08b74", "#b9a58c", "#d0bea6"],
    "cream": ["#5e5142", "#847562", "#a69881", "#c4b8a0", "#ddd3bf", "#efe8da"],
    "shell": ["#2c0d08", "#4d170e", "#722414", "#95331c", "#b34726", "#cb6233", "#de8247", "#eca465"],
    "under": ["#6b3a26", "#8f5234", "#b06d47", "#ca8a5f", "#dfa97d", "#edc7a0"],
    "pink": ["#55282d", "#7a3f47", "#9d5862", "#bc747c", "#d4959a", "#e7b7b8"],
    "brass": ["#2a1c0a", "#523716", "#845b20", "#b2842c", "#d6a943", "#eecb73", "#fbe9ad"],
    "tip": ["#120b09", "#251814", "#3b2720", "#52382e"],
    "tooth": ["#7d7260", "#a89c84", "#cdc3ab", "#e8e1cf", "#f8f4ea"],
}


# baked per-texel roughness: soft fur, wet crab shell + legs, polished brass buttons, glossy nose + teeth
ROUGH = [("nose", 0.3), ("incisor_[lr]", 0.3), ("eye_[lr]", 0.12), ("button_\\d+", 0.32), ("style:fur", 0.9),
         ("style:cream", 0.88), ("style:shell", 0.38), ("style:leg", 0.42), ("style:tip", 0.35), ("style:pink", 0.55),
         ("style:brass", 0.32), ("style:tooth", 0.3)]

def styles():
    return {
        "fur": {"ramp": "fur", "tone": 4.2, "dither": 0.3, "layers": [
            {"op": "fur", "size": [0.32, 0.5], "length": 1.6, "curl": 0.2, "point": 1.0, "gradient": 0.9, "edge": 0.3,
             "side": 0.35, "outline": -0.3, "strands": 0.6, "under": -0.9, "shadow": -0.6, "jitter": 0.45,
             "flow": [0, -0.25, -1], "flow_cap": [0, -1, 0]},
            {"op": "noise", "scale": 1.2, "amount": 0.6, "seed": 3}]},
        "cream": {"ramp": "cream", "tone": 3.4, "dither": 0.3, "layers": [
            {"op": "fur", "size": [0.3, 0.45], "length": 1.5, "curl": 0.25, "strands": 0.6, "under": -0.8, "shadow": -0.5,
             "flow": [0, -1, -0.3]}]},
        "shell": {"ramp": "shell", "tone": 4.0, "dither": 0.3, "layers": [
            {"op": "gradient", "axis": "y", "amount": -1.0},
            {"op": "band", "axis": "y", "from": -1.0, "to": -0.45, "wobble": 0.12, "ramp": "under", "tone": 3.2},
            {"op": "photo", "src": "polyhaven:coral_ground_02", "scale": 6, "amount": 1.6},
            {"op": "spots", "count": 40, "radius": [0.18, 0.42], "shift": 1.1, "bevel": True, "seed": 7},
            {"op": "noise", "scale": 0.8, "amount": 0.6, "seed": 5}]},
        "leg": {"ramp": "shell", "tone": 4.4, "dither": 0.3, "layers": [
            {"op": "gradient", "axis": "path", "amount": -1.4},
            {"op": "photo", "src": "polyhaven:coral_ground_02", "scale": 4, "amount": 1.2},
            {"op": "band", "axis": "around", "from": 0.35, "to": 0.65, "ramp": "under", "tone": 3.6}]},
        "pink": {"ramp": "pink", "tone": 3.4, "dither": 0.3, "layers": [
            {"op": "photo", "src": "polyhaven:brown_leather", "scale": 2, "amount": 0.9}]},
        "brass": {"ramp": "brass", "tone": 4.0, "layers": [{"op": "noise", "scale": 0.5, "amount": 0.8},
                                                            {"op": "gradient", "axis": "y", "amount": 1.4}]},
        "tip": {"ramp": "tip", "tone": 1.6},
        "tooth": {"ramp": "tooth", "tone": 3.0, "layers": [{"op": "gradient", "axis": "y", "amount": -1.0}]},
    }


def claw(P, side, big):
    """Cheliped: shoulder bone -> arm -> palm (big loft) -> movable pincer finger (dactyl) on a hinge bone."""
    s = 1 if side == "l" else -1
    k = 1.35 if big else 0.85
    P.append(part(f"arm_{side}", "bone", parent="body", pivot=[2.4 * s, -0.4, 2.0], rotation=[-12, 38 * s, 22 * s]))
    P.append(loft(f"arm_{side}_up", [R([0, 0, 0], [0.9, 0.9]), R([1.4 * s, 0.2, 0], [0.85, 0.85]), R([2.6 * s, 0, 0], [0.75, 0.75])],
                  parent=f"arm_{side}", pivot=[0, 0, 0], sides=6, subdiv=0, style="leg"))
    P.append(part(f"wrist_{side}", "bone", parent=f"arm_{side}", pivot=[2.6 * s, 0, 0], rotation=[0, -70 * s, -30 * s]))
    P.append(loft(f"palm_{side}", [R([0, 0, -0.2], [1.0 * k, 0.9 * k]), R([0.9 * k * s, 0.1, 0], [2.0 * k, 1.6 * k]),
                                   R([2.0 * k * s, 0.1, 0], [2.1 * k, 1.5 * k]), R([3.2 * k * s, 0.25 * k, 0], [1.2 * k, 0.8 * k]),
                                   R([4.1 * k * s, 0.4 * k, 0], [0.15, 0.15])],
                  parent=f"wrist_{side}", pivot=[0, 0, 0], sides=8, subdiv=1, style="shell",
                  paint={"layers": [{"op": "gradient", "axis": "path", "amount": -1.2},
                                    {"op": "band", "axis": "path", "from": 0.82, "to": 1.0, "ramp": "tip", "tone": 1.6}]}))
    P.append(part(f"pincer_{side}", "bone", parent=f"wrist_{side}", pivot=[2.1 * k * s, -0.7 * k, 0], rotation=[0, 0, -8 * s]))
    P.append(loft(f"finger_{side}", [R([0, 0, 0], [0.9 * k, 0.75 * k]), R([1.0 * k * s, -0.15 * k, 0], [0.8 * k, 0.6 * k]),
                                     R([1.9 * k * s, 0.1 * k, 0], [0.12, 0.12])],
                  parent=f"pincer_{side}", pivot=[0, 0, 0], sides=6, subdiv=1, style="shell",
                  paint={"layers": [{"op": "band", "axis": "path", "from": 0.7, "to": 1.0, "ramp": "tip", "tone": 1.6}]}))


def make_spec(density=DENSITY):
    P = []
    # carapace (hermit crab body, flattened into a wide rabbit-crab shell)
    P.append(loft("body", [R([0, 0.3, -2.9], [3.6, 1.4]), R([0, 0.1, -1.9], [7.0, 3.0]), R([0, 0, -0.2], [8.2, 3.7]),
                           R([0, 0.1, 1.5], [7.4, 3.4]), R([0, 0.2, 2.7], [4.8, 2.2]), R([0, 0.2, 3.2], [1.6, 0.8])],
                  pivot=[0, 4.6, 0], sides=14, subdiv=1, style="shell"))
    for i, (t, a) in enumerate(((0.45, 0.02), (0.58, 0.1), (0.34, -0.09), (0.66, -0.04), (0.5, 0.16))):
        P.append(part(f"button_{i}", "prism", parent="body", sides=10, size=[0.95, 0.95, 0.22], rotation=[-90, 0, 0],
                      attach={"t": t, "around": a % 1.0, "offset": 0.0, "align": "surface"}, style="brass"))
    P.append(loft("cotton", [R([0, -0.6, 0], [1.4, 1.4]), R([0, 0.2, 0], [1.9, 1.9]), R([0, 0.9, 0], [1.2, 1.2]),
                             R([0, 1.15, 0], [0.2, 0.2])], parent="body", sides=8, subdiv=0, style="cream", up=[0, 0, 1],
                  attach={"t": 0.08, "around": 0.12, "offset": -0.3, "align": "surface"}))
    # rabbit head (rexhood bunny head + ears)
    P.append(loft("head", [R([0, 0.1, -1.6], [2.8, 2.6]), R([0, 0.3, -0.4], [3.6, 3.3]), R([0, 0.1, 0.9], [3.2, 2.9]),
                           R([0, -0.3, 2.0], [2.2, 2.0]), R([0, -0.45, 2.6], [1.2, 1.1])],
                  parent="body", pivot=[0, 1.3, 2.7], sides=12, subdiv=1, style="fur",
                  paint={"layers": [{"op": "band", "id": "muzzle", "axis": "path", "from": 0.68, "to": 1.0, "ramp": "cream",
                                     "tone": 3.4, "wobble": 0.16, "wobble_scale": 3.5},
                                    {"op": "band", "id": "chin", "axis": "y", "from": -1.0, "to": -0.55, "ramp": "cream",
                                     "tone": 3.2, "wobble": 0.2, "wobble_scale": 3}]}))
    P.append(loft("nose", [R([0, 0, -0.2], [0.5, 0.35]), R([0, 0, 0.1], [0.7, 0.5]), R([0, -0.05, 0.3], [0.35, 0.25])],
                  parent="head", pivot=[0, -0.25, 2.65], sides=8, subdiv=0, style="pink"))
    for s in (1, -1):
        P.append(part(f"incisor_{'l' if s > 0 else 'r'}", "taper", parent="head", pivot=[0.17 * s, -0.95, 2.45],
                      size=[0.3, 0.5, 0.12], offset=[0, -0.2, 0], style="tooth"))
    for side, s in (("l", 1), ("r", -1)):
        P.append(loft(f"ear_{side}", [R([0, 0, 0], [0.9, 0.42]), R([0.25 * s, 1.8, -0.4], [1.35, 0.42]), R([0.4 * s, 3.6, -1.0], [1.3, 0.38]),
                                      R([0.5 * s, 4.9, -1.7], [0.9, 0.3]), R([0.5 * s, 5.5, -2.1], [0.2, 0.15])],
                      parent="head", pivot=[0.75 * s, 1.25, -0.5], rotation=[0, 0, -14 * s], sides=8, subdiv=1, chain=True,
                      style="fur", up=[0, 0, 1],
                      paint={"layers": [{"op": "band", "id": "inner", "axis": "around", "from": 0.9, "to": 0.1,
                                         "ramp": "pink", "tone": 3.6, "wobble": 0.05}]}))
    K.add_eyes(P, "head", [1.66, 0.6, 0.25], 64, EYE_SIZE, EYE, density)
    # claws: the left one is huge (fiddler joke), the right one dainty
    claw(P, "l", True)
    claw(P, "r", False)
    # 3 walking legs a side (hermit crab leg rig)
    for i, (z, yaw) in enumerate(((1.0, -26), (-0.3, 4), (-1.5, 30))):
        K.jleg(P, f"leg{i}", "body", [2.9, -0.5, z], [0, yaw, 36],
               [(2.6, 0.7, 0.55, [0, 0, -96]), (2.5, 0.55, 0.4, [0, 0, -22]), (1.5, 0.4, 0.06, None)], "leg")
    spec = {
        "name": "Crabbit", "density": density, "budget": {"tris": 6000, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.3, "gradient": 0.25, "ao": 1.0, "ao_height": 3.0},
        "render": {"background": "#22302a", "hero": [38, 22], "shadow": 0.5},
        "palette": {"ramps": PALETTE}, "styles": styles(), "parts": P,
    }
    K.rest_on_ground(P, density)
    spec["animations"] = animations()
    K.ground_lock(spec)
    return spec


LEGS = ["leg0", "leg1", "leg2"]
EARS = [["ear_l_0", "ear_l_1", "ear_l_2", "ear_l_3"], ["ear_r_0", "ear_r_1", "ear_r_2", "ear_r_3"]]


def legs_osc(amp, phase0=0.0, cycles=1):
    out = []
    for i, l in enumerate(LEGS):
        out.append(osc(l, "y", amp, cycles, phase=phase0 + i * 0.33, mirror_phase=0.5))
        out.append(osc(f"{l}_j1", "z", amp * 0.6, cycles, phase=phase0 + i * 0.33 + 0.25, mirror_phase=0.5))
    return out


def ears(amp, cycles, lag=0.12, axis="x", phase=0.0):
    return [wave(EARS[0], axis, amp, cycles, lag=lag, growth=1.3, phase=phase),
            wave(EARS[1], axis, amp, cycles, lag=lag, growth=1.3, phase=phase + 0.08)]


def animations():
    A = {}
    A["idle"] = timeline(2.8, [(0, {}, None), (2.8, {}, None)], loop=True, extra=[
        osc("body", None, [0.0, 0.025, 0.0], 2, ch="scale"), osc("head", "y", 6, 1, phase=0.2), osc("nose", None, [0.12, 0.12, 0], 7, ch="scale"),
        keys("ear_l_1", [[0, 0], [1.1, 0], [1.17, -24], [1.27, 8], [1.4, 0], [2.8, 0]], axis="x"),
        keys("pincer_l", [[0, 0], [1.9, 0], [1.95, 22], [2.02, 0], [2.08, 22], [2.15, 0], [2.8, 0]], axis="z"),
        osc("arm_r", "x", 5, 1, phase=0.5), *ears(4, 1, lag=0.15)])
    L = 0.7
    side = {"body": {"r": [0, 90, 0]}, "head": {"r": [0, -55, 0]}, "arm_l": {"r": [-20, 0, 0]}, "arm_r": {"r": [-20, 0, 0]}}
    A["walk"] = timeline(L, [(0, side, None), (L, side, None)], loop=True,
                         lift=[[0, 0], [L * 0.25, 1.1], [L * 0.5, 0], [L * 0.75, 1.1], [L, 0]], extra=[
        *legs_osc(16, cycles=2), osc("body", "z", 5, 2, phase=0.1), *ears(10, 2, phase=0.2),
        osc("body", None, [0.04, -0.06, 0.04], 2, ch="scale", phase=0.45)])
    L = 0.46
    A["run"] = timeline(L, [(0, side, None), (L, side, None)], loop=True,
                        lift=[[0, 0], [L * 0.25, 2.0], [L * 0.5, 0], [L * 0.75, 2.0], [L, 0]], extra=[
        *legs_osc(24, cycles=2), osc("body", "z", 8, 2, phase=0.1), *ears(18, 2, phase=0.25),
        osc("arm_l", "z", 14, 2), osc("body", None, [0.06, -0.09, 0.06], 2, ch="scale", phase=0.45)])
    # attack: big claw wind-up, snap. hit @ 0.36
    A["attack"] = timeline(0.75, [
        (0, {}, None),
        (0.22, {"arm_l": {"r": [-40, 10, 18]}, "pincer_l": {"r": [0, 0, 34]}, "body": {"r": [-6, -14, 0], "p": [-0.3, 0, -0.5]},
                "ear_l_0": {"r": [-20, 0, 0]}, "ear_r_0": {"r": [-20, 0, 0]}}, "ease"),
        (0.34, {"arm_l": {"r": [18, -28, -10]}, "pincer_l": {"r": [0, 0, 30]}, "body": {"r": [4, 18, 0], "p": [0.2, 0, 1.0]}}, "out"),
        (0.38, {"arm_l": {"r": [22, -32, -12]}, "pincer_l": {"r": [0, 0, -4]}, "body": {"r": [5, 20, 0], "p": [0.2, 0, 1.1]}}, "out"),
        (0.55, {"arm_l": {"r": [6, -10, -2]}, "pincer_l": {"r": [0, 0, 6]}, "body": {"r": [1, 6, 0], "p": [0, 0, 0.4]}}, "ease"),
        (0.75, {}, "ease")])
    A["hit"] = timeline(0.45, [
        (0, {}, None),
        (0.06, {"body": {"r": [-10, 0, 8], "p": [0, 0, -1.0], "s": [0.08, -0.1, 0.08]}, "ear_l_0": {"r": [-40, 0, 0]},
                "ear_r_0": {"r": [-40, 0, 0]}, "arm_l": {"r": [-26, 0, 0]}, "arm_r": {"r": [-26, 0, 0]}}, "out"),
        (0.2, {"body": {"r": [3, 0, -3], "p": [0, 0, -0.6]}}, "ease"), (0.45, {}, "ease")])
    flip = {"body": {"r": [0, 0, 180]}, "head": {"r": [-20, 0, 0]}, "arm_l": {"r": [-30, 0, 0]}, "arm_r": {"r": [-30, 0, 0]}}
    A["ko"] = timeline(1.4, [
        (0, {}, None),
        (0.25, {"body": {"r": [0, 0, -14]}, "ear_l_0": {"r": [-30, 0, 0]}}, "ease"),
        (0.6, {"body": {"r": [0, 0, 196]}, "head": {"r": [-24, 0, 0]}}, "in"),
        (0.75, {"body": {"r": [0, 0, 172]}}, "out"), (0.9, flip, "ease"), (1.4, flip, None)],
        extra=[osc("leg0_j1", "z", 18, 6, mirror_phase=0.5), osc("leg2_j1", "z", 18, 6, phase=0.3, mirror_phase=0.5)])
    up = {"arm_l": {"r": [-55, 0, 30]}, "arm_r": {"r": [-55, 0, 30]}}
    A["happy"] = timeline(1.0, [(0, {}, None), (0.15, up, "out"), (0.85, up, None), (1.0, {}, "ease")], loop=True,
                          lift=[[0, 0], [0.25, 1.6], [0.5, 0], [0.75, 1.6], [1.0, 0]], extra=[
        osc("pincer_l", "z", 18, 8, bias=12), osc("pincer_r", "z", 18, 8, phase=0.5, bias=12), *ears(16, 2), osc("body", "y", 12, 2)])
    # snip (snip_scout): scissor-snip twice, quick and nasty
    A["snip"] = timeline(0.9, [
        (0, {}, None),
        (0.14, {"arm_l": {"r": [-20, 20, 10]}, "arm_r": {"r": [-20, 20, 10]}, "pincer_l": {"r": [0, 0, 32]}, "pincer_r": {"r": [0, 0, 32]},
                "body": {"p": [0, 0, -0.4]}}, "ease"),
        (0.24, {"arm_l": {"r": [10, -20, 0]}, "arm_r": {"r": [10, -20, 0]}, "pincer_l": {"r": [0, 0, -4]}, "pincer_r": {"r": [0, 0, -4]},
                "body": {"p": [0, 0, 0.8]}}, "out"),
        (0.4, {"arm_l": {"r": [-14, 16, 6]}, "arm_r": {"r": [-14, 16, 6]}, "pincer_l": {"r": [0, 0, 30]}, "pincer_r": {"r": [0, 0, 30]}}, "ease"),
        (0.5, {"arm_l": {"r": [12, -22, 0]}, "arm_r": {"r": [12, -22, 0]}, "pincer_l": {"r": [0, 0, -4]}, "pincer_r": {"r": [0, 0, -4]},
               "body": {"p": [0, 0, 1.0]}}, "out"),
        (0.9, {}, "ease")])
    return A


if __name__ == "__main__":
    quick = "--quick" in sys.argv
    dens = DENSITY / 4 if quick else DENSITY
    spec = make_spec(dens)
    strips = ["idle", "walk", "attack", "ko", "happy", "snip"] if "--strips" in sys.argv else []
    eyes = eye_strip(EYE, 96, round(96 * EYE_SIZE[1] / EYE_SIZE[0]))
    K.build(spec, CID, quick=quick, strips=strips, publish=not quick, eyes=eyes, nstrength=1.6, orm=dict(rough=ROUGH),
            views=[("iso", dict(yaw=45, pitch=40)), ("head", dict(yaw=25, pitch=12, zoom=2.0))])
