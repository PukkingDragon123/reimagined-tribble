"""Snapjaw eel (a reef eel that is 70% mouth). Kitbashed from the owner's lowpix specs:
  * salamander.json - the chain-lofted body (one loft, split into joints that a lagged `wave` drives) and the broad
                      flat head + separate jaw loft layout
  * anglerfish.json - the mouth: a jaw deeper than the skull, a dark maw floor, needle teeth as alpha cards along both
                      jaw rims and the front, the lunge (pull back, launch, stretch) and bite (gape, snap) beats
Moray reading: tube nostrils on the snout, tiny rude eyes high on the head, a continuous dorsal fin, wet mottled hide.
Moray palette: olive-brown hide, ochre marbling, near-black spots, pale throat; ~.3 roughness (wet).
Photobash: Poly Haven leather_white (slick skin).
"""
from __future__ import annotations

import sys

import numpy as np

import lpkit as K
from eyes import eye_strip
from lpkit import R, keys, loft, osc, part, timeline, wave

CID = "snapjaw"
DENSITY = 26.0
EYE = dict(skin="#3a2c18", skin_dark="#140e07", iris="#d8c27a", iris_dark="#6e5420", pupil_kind="round", pupil=0.34,
           iris_r=1.15, up=0.3, lo=0.14, look_l=(0.25, 0.1), look_r=(0.25, 0.1), sclera="#c9b06a", rim=0.24, lash="#0b0805",
           tilt=0.3, fibres=19)
EYE_SIZE = (1.75, 1.35)

PALETTE = {
    # moray: olive-brown hide, ochre marbling, near-black spots, pale cream throat + belly
    "skin": ["#110d07", "#1b150c", "#272011", "#342a17", "#42361d", "#514224", "#614f2c", "#725e35", "#846d3f"],
    "ochre": ["#3e2f12", "#574219", "#715621", "#8a6a2a", "#a27f35", "#b89443", "#cba855"],
    "spot": ["#070504", "#0e0a07", "#16100a", "#1f170e"],
    "belly": ["#4f4630", "#6b6044", "#877b5a", "#a29571", "#bbae8a", "#d0c4a2", "#e0d6b8"],
    "maw": ["#1a0606", "#2e0b0b", "#461212", "#621b1b", "#7e2626", "#9a3434", "#b04848"],
    "tooth": ["#6d675a", "#8e8778", "#ada695", "#c8c2b0", "#dedac9", "#efece0"],
    "fin": ["#100c07", "#1a140b", "#261e11", "#332817", "#41341e", "#9a8a62"],
}
# baked per-texel roughness: wet slime-glossy hide (~.3), mouth wetter, teeth enamel
ROUGH = [("teeth_|fangs_", 0.25), ("eye_[lr]", 0.12), ("style:skin", 0.3), ("style:maw", 0.22), ("style:fin", 0.38),
         ("style:nostril", 0.3), ("style:tooth", 0.25)]


def styles():
    return {
        "skin": {"ramp": "skin", "tone": 4.6, "dither": 0.3, "layers": [
            {"op": "patches", "id": "marble", "scale": 1.3, "threshold": 0.64, "ramp": "ochre", "tone": 2.6, "seed": 3},
            {"op": "patches", "id": "marble2", "scale": 0.55, "threshold": 0.7, "ramp": "ochre", "tone": 2.2, "seed": 6},
            {"op": "spots", "id": "spots", "count": 240, "radius": [0.1, 0.24], "ramp": "spot", "tone": 2.0, "roughness": 0.5, "seed": 5},
            {"op": "band", "id": "belly", "axis": "y", "from": -1.0, "to": -0.42, "ramp": "belly", "tone": 3.8, "wobble": 0.12},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 4, "amount": 1.2},
            {"op": "noise", "scale": 0.9, "amount": 0.35, "seed": 7},
            {"op": "gloss", "density": 0.05, "shift": 1.2}]},
        "maw": {"ramp": "maw", "tone": 3.0, "dither": 0.3, "layers": [
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 2, "amount": 1.2},
            {"op": "stripes", "axis": "z", "period": 0.5, "width": 0.3, "shift": -0.7, "wobble": 0.3},
            {"op": "gradient", "axis": "z", "amount": 1.6}]},
        "tooth": {"ramp": "tooth", "tone": 4.2, "layers": [{"op": "gradient", "axis": "y", "amount": -1.2}]},
        "fin": {"ramp": "fin", "tone": 3.2, "dither": 0.2, "layers": [
            {"op": "stripes", "axis": "x", "period": 0.4, "width": 0.25, "shift": 1.0},
            {"op": "gradient", "axis": "y", "amount": 1.0},
            {"op": "spots", "count": 40, "radius": [0.1, 0.25], "ramp": "spot", "tone": 1.5, "seed": 9},
            {"op": "band", "axis": "y", "from": 0.75, "to": 1.0, "ramp": "fin", "tone": 5.0}]},
        "nostril": {"ramp": "skin", "tone": 3.6, "layers": [{"op": "band", "axis": "path", "from": 0.75, "to": 1.0, "ramp": "maw", "tone": 1.2}]},
    }


def teeth_art(w, h, seed, n, down=True):
    """a row of needle fangs, longest in the middle third, slightly raked back; '.' = transparent"""
    rng = np.random.default_rng(seed)
    a = np.zeros((h, w), bool)
    xs = np.linspace(0.04, 0.96, n) * w
    for i, x0 in enumerate(xs):
        t = i / max(n - 1, 1)
        ln = h * (0.45 + 0.55 * np.sin(np.pi * np.clip(t * 1.1, 0, 1)) ** 0.6) * rng.uniform(0.7, 1.0)
        base = max(1.2, w / n * 0.42)
        for y in range(int(ln)):
            k = 1 - y / ln
            half = base * k ** 0.9
            xc = x0 + (1 - k) * base * 0.6
            a[y, max(0, int(xc - half)):min(w, int(xc + half) + 1)] = True
    if not down:
        a = a[::-1]
    return ["".join("t" if a[y, x] else "." for x in range(w)) for y in range(h)]


def fin_art(w, h, seed):
    rng = np.random.default_rng(seed)
    a = np.zeros((h, w), bool)
    xs = np.arange(w)
    rays = 0.12 * np.abs(np.sin(xs / max(w, 1) * np.pi * 5 + seed))           # scalloped membrane between rays
    top = h * (0.55 + 0.3 * np.sin(np.linspace(0.15, np.pi - 0.15, w)) ** 0.6 - rays + rng.uniform(-0.03, 0.03, w))
    for x in range(w):
        a[h - int(top[x]):, x] = True
    return ["".join("f" if a[y, x] else "." for x in range(w)) for y in range(h)]


def make_spec(density=DENSITY):
    P = []
    P.append(part("root", "bone", pivot=[0, 0, 0]))
    # the eel, rigged from the middle (where it touches the ground) like a snake: a neck chain rears the front third up
    # in an S, a tail chain lies coiled loosely behind (salamander chain body, split at the centre of gravity)
    P.append(loft("neck", [R([0.4, 2.4, 0.6], [5.0, 4.6]), R([0, 4.6, 3.0], [5.0, 4.8]), R([0, 7.4, 4.6], [4.8, 5.0]),
                           R([0, 9.0, 6.4], [4.6, 5.0])],
                  parent="root", pivot=[0, 0, 0], sides=18, rnd=2.2, subdiv=2, chain=True, caps=(True, True), style="skin"))
    P.append(loft("tail", [R([0.4, 2.4, 0.6], [5.0, 4.6]), R([2.2, 2.3, -3.6], [4.8, 4.4]), R([2.4, 2.2, -8.4], [4.4, 4.0]),
                           R([-0.8, 2.0, -12.4], [4.0, 3.6]), R([-3.0, 1.7, -16.8], [3.4, 3.0]), R([-1.6, 1.4, -21.0], [2.6, 2.3]),
                           R([1.6, 1.1, -24.4], [1.7, 1.5]), R([3.0, 0.9, -27.0], [0.6, 0.5])],
                  parent="root", pivot=[0, 0, 0], sides=18, rnd=2.2, subdiv=2, chain=True, caps=(True, True), style="skin"))
    # head: the skull is the smaller half; the jaw is a deep scoop hinged far back
    P.append(loft("head", [R([0, 0.4, -2.6], [5.4, 5.0]), R([0, 1.0, -0.2], [6.8, 5.4]), R([0, 1.0, 2.8], [7.2, 4.8]),
                           R([0, 0.6, 5.4], [6.2, 3.6]), R([0, 0.0, 7.4], [4.4, 2.4]), R([0, -0.4, 8.4], [2.4, 1.4])],
                  parent="neck", pivot=[0, 9.3, 6.9], rotation=[-14, 0, 0],
                  sides=20, rnd=2.3, subdiv=1, style="skin"))
    P.append(loft("jaw", [R([0, 0, 0], [6.0, 2.6]), R([0, -1.3, 2.6], [8.2, 4.4]), R([0, -1.1, 5.4], [7.8, 3.6]),
                          R([0, -0.3, 7.6], [5.6, 2.0]), R([0, 0.3, 8.8], [2.8, 1.0])],
                  parent="head", pivot=[0, -1.2, -1.6], rotation=[16, 0, 0], sides=18, rnd=2.3, subdiv=1, style="skin"))
    P.append(loft("maw", [R([0, 0, 0], [5.0, 1.0]), R([0, 0, 3.0], [6.2, 1.2]), R([0, 0.2, 6.6], [3.6, 0.8])],
                  parent="jaw", pivot=[0, 0.6, 0.6], sides=8, subdiv=0, style="maw"))
    P.append(loft("palate", [R([0, 0, 0], [5.0, 1.0]), R([0, 0, 3.6], [6.2, 1.0]), R([0, -0.2, 7.0], [3.4, 0.6])],
                  parent="head", pivot=[0, -1.0, -0.6], sides=8, subdiv=0, style="maw"))
    # needle teeth (anglerfish teeth cards): two rows per jaw + the front fangs
    tw, th = 6.4, 1.5
    for side, s in (("l", 1), ("r", -1)):
        P.append(part(f"teeth_up_{side}", "card", parent="head", plane="yz", pivot=[2.85 * s, -1.25, 3.3], rotation=[0, 0, 6 * s],
                      art=teeth_art(round(tw * density), round(th * density), 1 + (s > 0), 9), offset=[0, -th / 2, 0], style="tooth"))
        P.append(part(f"teeth_lo_{side}", "card", parent="jaw", plane="yz", pivot=[3.0 * s, 0.2, 4.2], rotation=[0, 0, -6 * s],
                      art=teeth_art(round(tw * density), round(th * density), 3 + (s > 0), 9, down=False), offset=[0, th / 2, 0], style="tooth"))
    P.append(part("fangs_up", "card", parent="head", plane="xy", pivot=[0, -0.9, 7.5], rotation=[-10, 0, 0],
                  art=teeth_art(round(3.4 * density), round(2.0 * density), 7, 5), offset=[0, -1.0, 0], style="tooth"))
    P.append(part("fangs_lo", "card", parent="jaw", plane="xy", pivot=[0, 0.4, 8.0], rotation=[14, 0, 0],
                  art=teeth_art(round(2.8 * density), round(1.7 * density), 8, 4, down=False), offset=[0, 0.85, 0], style="tooth"))
    # tube nostrils (moray) + tiny rude eyes high on the skull
    for side, s in (("l", 1), ("r", -1)):
        P.append(loft(f"nostril_{side}", [R([0, 0, 0], [0.7, 0.7]), R([0.1 * s, 0.6, 0.6], [0.55, 0.55]), R([0.15 * s, 0.9, 1.3], [0.5, 0.5])],
                      parent="head", pivot=[0.9 * s, 0.2, 7.6], sides=6, subdiv=0, style="nostril"))
    K.add_eyes(P, "head", [2.85, 2.5, 3.4], 50, EYE_SIZE, EYE, density, pitch=-18)
    # continuous dorsal fin: one card per joint, riding that joint
    for i, (ch, t) in enumerate((("neck", 0.3), ("neck", 0.72), ("tail", 0.07), ("tail", 0.2), ("tail", 0.34), ("tail", 0.48),
                                 ("tail", 0.62), ("tail", 0.76))):
        h = 1.8 - 0.1 * i
        P.append(part(f"fin_{i}", "card", parent=ch, plane="yz", art=fin_art(round(3.4 * density), round(h * density), i),
                      attach={"t": t, "around": 0.0, "offset": -0.25, "align": "tangent"}, offset=[0, h / 2, 0], style="fin"))
    P.append(part("tailfin", "card", parent="tail", plane="yz", art=fin_art(round(3.0 * density), round(2.2 * density), 11),
                  attach={"t": 0.97, "around": 0.0, "offset": -0.6, "align": "tangent"}, offset=[0, 0.2, -1.2], style="fin"))
    spec = {
        "name": "Snapjaw", "density": density, "budget": {"tris": 6000, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.24, "gradient": 0.2, "ao": 0.8, "ao_height": 4.0},
        "render": {"background": "#16232a", "hero": [30, 18], "shadow": 0.5},
        "palette": {"ramps": PALETTE}, "styles": styles(), "parts": P,
    }
    K.rest_on_ground(P, density)
    spec["animations"] = animations()
    return spec


NECK = ["neck_0", "neck_1", "neck_2"]
TAIL = [f"tail_{i}" for i in range(7)]
HEAD_FIRST = NECK[::-1] + TAIL


def animations():
    A = {}
    tl = lambda L, ks, loop=True, extra=(): timeline(L, ks, loop=loop, extra=extra, lock=False)  # noqa: E731
    # idle: reared like a cobra, swaying; gulps water in and out (morays breathe through the mouth) - rude
    A["idle"] = tl(2.6, [(0, {}, None), (2.6, {}, None)], extra=[
        wave(NECK, "y", 6, 1, lag=0.12, growth=1.1), wave(NECK, "x", 3, 2, lag=0.1),
        keys("jaw", [[0, 0], [0.5, 14], [0.9, 2], [1.5, 2], [1.9, 18], [2.2, 0], [2.6, 0]], axis="x", ease="smooth"),
        osc("head", "z", 5, 1, phase=0.2), wave(TAIL[3:], "y", 6, 1, lag=0.15, growth=1.3)])
    # slither: travelling S-wave head -> tail, the head held steady, the front kept low
    L = 1.0
    low = {"neck_0": {"r": [22, 0, 0]}, "neck_1": {"r": [10, 0, 0]}, "head": {"r": [-20, 0, 0]}}
    A["slither"] = tl(L, [(0, low, None), (L, low, None)], extra=[
        wave(HEAD_FIRST, "y", 16, 1, lag=0.09, growth=1.06), osc("head", "y", -12, 1, phase=0.05), osc("jaw", "x", 4, 2, bias=4),
        osc("root", "y", 6, 1, phase=0.3)])
    L = 0.55
    lowf = {"neck_0": {"r": [30, 0, 0]}, "neck_1": {"r": [14, 0, 0]}, "head": {"r": [-26, 0, 0]}}
    A["slither_fast"] = tl(L, [(0, lowf, None), (L, lowf, None)], extra=[
        wave(HEAD_FIRST, "y", 22, 1, lag=0.09, growth=1.06), osc("head", "y", -16, 1, phase=0.05), osc("jaw", "x", 6, 2, bias=8),
        osc("root", "y", 9, 1, phase=0.3)])
    # swim: the same wave, sunk to the surface line, chin up
    L = 1.1
    sw = {"root": {"p": [0, -3.0, 0]}, "neck_0": {"r": [26, 0, 0]}, "head": {"r": [-16, 0, 0]}}
    A["swim"] = tl(L, [(0, sw, None), (L, sw, None)], extra=[
        wave(HEAD_FIRST, "y", 16, 1, lag=0.09, growth=1.08), osc("head", "y", -10, 1, phase=0.05), osc("root", "y", 0.4, 2, ch="position")])
    # attack (bite): coil back, strike, gape, SNAP (hit @ 0.3)
    A["attack"] = tl(0.7, [
        (0, {}, None),
        (0.16, {"neck_1": {"r": [-20, 0, 0]}, "neck_2": {"r": [-16, 0, 0]}, "head": {"r": [-10, 0, 0], "p": [0, 0.4, -1.2]}, "jaw": {"r": [52, 0, 0]}}, "out"),
        (0.27, {"neck_0": {"r": [16, 0, 0]}, "neck_1": {"r": [24, 0, 0]}, "neck_2": {"r": [12, 0, 0]}, "head": {"r": [4, 0, 0], "p": [0, -0.4, 2.6]},
                "jaw": {"r": [56, 0, 0]}}, "in"),
        (0.31, {"neck_0": {"r": [16, 0, 0]}, "neck_1": {"r": [22, 0, 0]}, "neck_2": {"r": [10, 0, 0]}, "head": {"r": [0, 0, 0], "p": [0, -0.4, 2.6]},
                "jaw": {"r": [-4, 0, 0]}}, "out"),
        (0.45, {"neck_1": {"r": [8, 0, 0]}, "head": {"r": [0, 6, 4]}}, "ease"), (0.7, {}, "ease")], loop=False)
    # lunge: coils tight, the jaw UNHINGES (drops ~100 deg and stretches), launches, snaps (hit @ 0.62), savours it
    coil = {"neck_0": {"r": [-12, 0, 0]}, "neck_1": {"r": [-26, 0, 0]}, "neck_2": {"r": [-14, 0, 0]}, "root": {"p": [0, 0, -2.6]},
            "tail_0": {"r": [0, 24, 0]}, "tail_1": {"r": [0, -30, 0]}}
    A["lunge"] = tl(1.6, [
        (0, {}, None),
        (0.28, dict(coil, head={"r": [-16, 0, 0]}, jaw={"r": [38, 0, 0]}), "ease"),
        (0.46, dict(coil, head={"r": [-30, 0, 0]}, jaw={"r": [100, 0, 0], "s": [0.18, 0.3, 0.35]}), "out"),
        (0.6, {"neck_0": {"r": [12, 0, 0]}, "neck_1": {"r": [6, 0, 0]}, "root": {"p": [0, 3.2, 22.0], "s": [-0.05, -0.05, 0.1]},
               "head": {"r": [-24, 0, 0]}, "jaw": {"r": [62, 0, 0], "s": [0.18, 0.2, 0.3]}}, "in"),
        (0.64, {"neck_0": {"r": [16, 0, 0]}, "neck_1": {"r": [8, 0, 0]}, "root": {"p": [0, 1.6, 23.0]}, "head": {"r": [-14, 0, 0]},
                "jaw": {"r": [-6, 0, 0]}}, "out"),
        (0.95, {"neck_0": {"r": [16, 0, 0]}, "root": {"p": [0, 0, 18.0]}, "head": {"r": [-14, 0, 8]}}, "ease"),
        (1.2, {"neck_0": {"r": [8, 0, 0]}, "root": {"p": [0, 0, 6.0]}, "head": {"r": [-10, 0, -6]}, "jaw": {"r": [6, 0, 0]}}, "ease"),
        (1.6, {}, "ease")], loop=False,
        extra=[keys("jaw", [[0, 0], [0.95, 0], [1.02, 8], [1.09, 0], [1.16, 8], [1.23, 0], [1.6, 0]], axis="y"),
               wave(TAIL, "y", 10, 2, lag=0.08)])
    A["hit"] = tl(0.5, [
        (0, {}, None),
        (0.06, {"neck_1": {"r": [-24, 0, 0]}, "neck_2": {"r": [-16, 0, 0]}, "head": {"r": [-24, 18, 0]}, "jaw": {"r": [34, 0, 0]}}, "out"),
        (0.22, {"neck_1": {"r": [6, 0, 0]}, "head": {"r": [6, -6, 0]}, "jaw": {"r": [4, 0, 0]}}, "ease"), (0.5, {}, "ease")], loop=False,
        extra=[wave(TAIL, "y", 16, 3, lag=0.06)])
    # ko: the front collapses, the eel rolls belly-up, jaw hanging
    # belly-up: the reared neck must fold FORWARD in root space (+x rot) so it lies along the ground, not through it
    flop = {"root": {"r": [0, 0, 170], "p": [0, 3.6, 0]}, "neck_0": {"r": [64, 0, 0]}, "neck_1": {"r": [22, 0, 0]}, "neck_2": {"r": [6, 0, 0]},
            "head": {"r": [8, 0, 0]}, "jaw": {"r": [-40, 0, 0]}}
    A["ko"] = tl(1.3, [(0, {}, None), (0.2, {"neck_1": {"r": [-16, 0, 0]}, "head": {"r": [-20, 0, 0]}, "jaw": {"r": [30, 0, 0]}}, "out"),
                       (0.42, {"neck_0": {"r": [40, 0, 0]}, "neck_1": {"r": [10, 0, 0]}, "root": {"r": [0, 0, 70], "p": [0, 4.0, 0]},
                               "head": {"r": [-10, 0, 0]}, "jaw": {"r": [20, 0, 0]}}, "ease"),
                       (0.62, dict(flop, root={"r": [0, 0, 180], "p": [0, 3.6, 0]}), "in"), (0.78, flop, "out"), (1.3, flop, None)], loop=False,
                 extra=[wave(TAIL, "y", 10, 2, lag=0.08)])
    # happy: a toothy grin, side-to-side shimmy, chattering
    A["happy"] = tl(1.0, [(0, {"jaw": {"r": [22, 0, 0]}}, None), (1.0, {"jaw": {"r": [22, 0, 0]}}, None)], extra=[
        wave(NECK, "z", 10, 2, lag=0.08), wave(TAIL, "y", 12, 2, lag=0.08), osc("head", "z", 10, 2),
        keys("jaw", [[0, 0], [0.08, 6], [0.16, 0], [0.24, 6], [0.32, 0], [0.5, 0], [0.58, 6], [0.66, 0], [0.74, 6], [0.82, 0], [1.0, 0]], axis="x")])
    return A


if __name__ == "__main__":
    quick = "--quick" in sys.argv
    dens = DENSITY / 4 if quick else DENSITY
    spec = make_spec(dens)
    strips = ["idle", "slither", "lunge", "ko"] if "--strips" in sys.argv else []
    eyes = eye_strip(EYE, 96, round(96 * EYE_SIZE[1] / EYE_SIZE[0]))
    K.build(spec, CID, quick=quick, strips=strips, publish=not quick, eyes=eyes, nstrength=1.5, orm=dict(rough=ROUGH),
            views=[("iso", dict(yaw=40, pitch=30)), ("head", dict(yaw=40, pitch=10, target=(0, 9, 10), radius=9))])
