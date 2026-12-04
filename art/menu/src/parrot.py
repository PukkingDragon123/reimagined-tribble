"""Cradle macaw (menu forest parrot). A big scarlet macaw-type parrot in realistic colours: scarlet body, a yellow
band across the wing coverts, deep blue flight feathers and tail tip, bare white face skin with fine feather lines,
a massive ivory hooked upper bill over a black lower mandible, flat pale-gold eye plates. Kitbashed from the owner's lowpix
bird specs (art/lowpix/creatures/src/gulliath.py, which kitbashed ibis_scribe.json + voltwing_wyvern.json):
  * the tilted body loft, head loft + ridged bill lofts, flat painted 2D eye plates (flat_eyes: no eyeballs)
  * two wing rigs: sculpted folded wing (perched) and the chain flight wing wing_0..4 driven by a lagged `wave`
Photobash: Poly Haven wool_boucle (down), leather_white (skin / bill).

Build (writes public/models/menu/parrot.glb + _n.jpg + _orm.jpg, spec + previews under art/menu):
    python3 art/menu/src/parrot.py [--quick]
"""
from __future__ import annotations

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(REPO, "art", "lowpix", "creatures", "src"))

import lpkit as K  # noqa: E402
from lpkit import R, keys, loft, osc, part, timeline, wave  # noqa: E402

# this driver publishes into the menu's own folders (not the bestiary's)
K.CREAT = os.path.join(REPO, "art", "menu")
K.OUT = os.path.join(REPO, "art", "menu", "out")
K.PUBLIC = os.path.join(REPO, "public", "models", "menu")

CID = "parrot"
DENSITY = 22.0
EYE_SIZE = (1.8, 1.6)


def flat_eye_art(cols, rows, side):
    """OddWorld-style flat pupil plate (no eyeball, no lids, no shading): a bare-skin ring, a flat pale-gold iris
    disc with a thin dark rim, a flat black pupil and one square catch-light. Transparent outside the ring."""
    pal = {"s": "#e9e2d6", "k": "#bdb2a2", "r": "#4a3a20", "i": "#efd77c", "p": "#0b0a09", "w": "#fbf8ef"}
    cx, cy = (cols - 1) / 2.0, (rows - 1) / 2.0
    rx, ry = cols / 2.0, rows / 2.0
    out = []
    for y in range(rows):
        row = ""
        for x in range(cols):
            u, v = (x - cx) / rx, (y - cy) / ry
            d = (u * u + v * v) ** 0.5
            if d > 1.0:
                row += "."
            elif d > 0.9:
                row += "k"
            elif d > 0.66:
                row += "s"
            elif d > 0.58:
                row += "r"
            elif d > 0.28:
                row += "i"
            else:
                row += "p"
        out.append(row)
    # one catch-light up-front (mirrored per side so both face the same light)
    hx = int(round(cx - side * rx * 0.16)); hy = int(round(cy - ry * 0.2))
    for yy in (hy, hy + 1):
        r = list(out[yy]); r[hx] = "w"; out[yy] = "".join(r)
    return out, pal


def flat_eyes(P, parent, pos, yaw, size, density, pitch=0.0):
    """eye_l / eye_r flat painted cards (2D eyes, laid proud of the face patch)."""
    cols, rows = max(6, round(size[0] * density)), max(5, round(size[1] * density))
    for s, sx in (("l", 1), ("r", -1)):
        art, key = flat_eye_art(cols, rows, sx)
        P.append(part(f"eye_{s}", "card", parent=parent, pivot=[pos[0] * sx, pos[1], pos[2]], plane="xy",
                      rotation=[pitch, yaw * sx, 0], art=art,
                      paint={"art_key": key, "light": 0.0, "brush": {"off": True}}))

PALETTE = {
    "scarlet": ["#2e0405", "#4c0808", "#6d0d0c", "#8e1410", "#ad1d16", "#c92a1e", "#df402c", "#ee6448"],
    "gold": ["#4a2e03", "#6e4606", "#94620a", "#b88012", "#d69f22", "#e9bd3e", "#f4d672"],
    "blue": ["#061430", "#0b2250", "#123470", "#1a4892", "#245eb0", "#3474c6", "#4f8ed8", "#74aae6"],
    "teal": ["#062a2c", "#0b3e44", "#11565c", "#1a7074", "#2a8a8a"],
    "skin": ["#7c766e", "#9a948a", "#b8b2a8", "#d2cdc4", "#e6e2da", "#f4f2ec"],
    "bill": ["#2c261e", "#4a4034", "#6c604e", "#908268", "#b4a688", "#d2c6aa", "#e8e0cc"],
    "black": ["#060606", "#0d0d0f", "#161618", "#202023", "#2b2b2f"],
    "leg": ["#24201e", "#38322e", "#4e4640", "#665c54", "#7e746a"],
}

ROUGH = [("eye_[lr]", 0.1), ("style:plume", 0.8), ("style:head", 0.78), ("style:face", 0.6), ("style:fold", 0.74),
         ("style:wing", 0.72), ("style:tail", 0.74), ("style:bill", 0.32), ("style:jaw", 0.36), ("style:leg", 0.55)]


def styles():
    feathers = {"op": "scales", "along": "z", "size": [0.6, 0.48], "shape": "round", "gradient": 0.5, "rim": 0.4,
                "shadow": -0.5, "jitter": 0.8}
    return {
        "plume": {"ramp": "scarlet", "tone": 4.8, "dither": 0.3, "layers": [
            feathers,
            {"op": "photo", "src": "polyhaven:wool_boucle", "scale": 7, "amount": 0.55},
            {"op": "gradient", "axis": "y", "amount": 0.7},
            {"op": "noise", "scale": 1.4, "amount": 0.35, "seed": 3}]},
        "head": {"ramp": "scarlet", "tone": 5.2, "dither": 0.3, "layers": [
            dict(feathers, size=[0.36, 0.3]),
            {"op": "photo", "src": "polyhaven:wool_boucle", "scale": 5, "amount": 0.5},
            {"op": "gradient", "axis": "y", "amount": 0.6}]},
        # bare face: white skin crossed by rows of tiny dark feathers
        "face": {"ramp": "skin", "tone": 4.6, "dither": 0.2, "layers": [
            {"op": "stripes", "axis": "y", "period": 0.32, "width": 0.1, "shift": -1.6, "wobble": 0.3},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 2.5, "amount": 0.7}]},
        # folded wing: scarlet shoulder -> gold covert band (with green-tipped edge) -> blue flight feathers
        "fold": {"ramp": "scarlet", "tone": 4.6, "dither": 0.25, "layers": [
            {"op": "stripes", "axis": "path", "period": 0.08, "width": 0.25, "shift": -0.9, "range": [0.0, 0.34], "wobble": 0.2},
            {"op": "band", "axis": "path", "from": 0.3, "to": 0.5, "ramp": "gold", "tone": 4.8},
            {"op": "stripes", "axis": "path", "period": 0.06, "width": 0.22, "shift": -0.8, "range": [0.3, 0.5]},
            {"op": "band", "axis": "path", "from": 0.47, "to": 0.53, "ramp": "teal", "tone": 3.4},
            {"op": "band", "axis": "path", "from": 0.53, "to": 1.0, "ramp": "blue", "tone": 4.4},
            {"op": "stripes", "axis": "path", "period": 0.07, "width": 0.16, "shift": -1.1, "range": [0.53, 1.0]},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 5, "amount": 0.5}]},
        # open wing: scarlet arm coverts, the gold band, blue secondaries and long blue primaries (dark undersides)
        "wing": {"ramp": "scarlet", "tone": 4.6, "dither": 0.25, "layers": [
            {"op": "stripes", "axis": "x", "period": 0.7, "width": 0.22, "shift": -0.9, "wobble": 0.15},
            {"op": "band", "axis": "z", "from": 0.15, "to": 0.55, "ramp": "gold", "tone": 4.8, "where": {"x": [0.0, 0.55]}},
            {"op": "band", "axis": "z", "from": -1.0, "to": 0.15, "ramp": "blue", "tone": 4.2},
            {"op": "band", "axis": "path", "from": 0.55, "to": 1.0, "ramp": "blue", "tone": 4.0},
            {"op": "stripes", "axis": "x", "period": 0.5, "width": 0.18, "shift": -1.2, "range": [0.5, 1.0]},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 6, "amount": 0.5}]},
        "tail": {"ramp": "scarlet", "tone": 4.6, "dither": 0.25, "layers": [
            {"op": "stripes", "axis": "x", "period": 0.55, "width": 0.16, "shift": -1.0},
            {"op": "band", "axis": "path", "from": 0.62, "to": 1.0, "ramp": "blue", "tone": 4.4},
            {"op": "gradient", "axis": "path", "amount": -0.4}]},
        "bill": {"ramp": "bill", "tone": 5.2, "dither": 0.2, "layers": [
            {"op": "gradient", "axis": "y", "amount": 0.9},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 1.5, "amount": 0.6},
            {"op": "band", "axis": "path", "from": 0.82, "to": 1.0, "ramp": "black", "tone": 1.6}]},
        "jaw": {"ramp": "black", "tone": 2.4, "dither": 0.2, "layers": [
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 1.5, "amount": 0.6}]},
        "leg": {"ramp": "leg", "tone": 3.0, "dither": 0.3, "layers": [
            {"op": "stripes", "axis": "y", "period": 0.22, "width": 0.25, "shift": -0.7, "wobble": 0.2},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 1.6, "amount": 1.2}]},
    }


def make_spec(density=DENSITY):
    P = []
    P.append(loft("body", [R([0, 1.0, -6.4], [4.6, 3.6]), R([0, 0.4, -4.0], [8.0, 7.6]), R([0, 0.0, -0.8], [10.0, 10.0]),
                           R([0, -0.2, 2.4], [10.2, 10.6]), R([0, 0.6, 5.0], [8.6, 9.2]), R([0, 1.6, 6.8], [6.2, 6.8])],
                  pivot=[0, 10.0, 0], rotation=[-34, 0, 0], sides=16, subdiv=1, style="plume"))
    P.append(loft("neck", [R([0, 0, 0], [6.2, 6.6]), R([0, 0.3, 1.8], [5.8, 6.0]), R([0, 0.5, 3.2], [5.8, 6.0])],
                  parent="body", pivot=[0, 1.6, 6.2], rotation=[-30, 0, 0], sides=12, subdiv=1, style="plume"))
    P.append(loft("head", [R([0, 0.2, -2.6], [5.6, 5.4]), R([0, 0.9, -0.6], [7.2, 7.0]), R([0, 0.8, 1.4], [7.0, 6.8]),
                           R([0, 0.2, 2.9], [5.6, 5.4]), R([0, -0.3, 3.8], [4.0, 4.0])],
                  parent="neck", pivot=[0, 0.6, 3.6], rotation=[56, 0, 0], sides=12, subdiv=1, style="head"))
    # the bare white face patches (one each side, laid over the cheek)
    P.append(loft("face", [R([0, 0, -0.6], [0.3, 3.2]), R([0.18, 0, 0.6], [0.45, 4.0]), R([0.14, -0.2, 2.0], [0.4, 3.4]),
                           R([0, -0.4, 2.8], [0.25, 2.0])],
                  parent="head", pivot=[3.02, -0.1, 0.9], rotation=[0, 8, 0], sides=6, subdiv=1, mirror=True, style="face"))
    # the great hooked bill: ivory upper mandible curling down past a short black lower one
    P.append(loft("beak", [R([0, 0, 0], [3.6, 3.4]), R([0, 0.35, 1.5], [3.1, 3.1]), R([0, 0.1, 2.9], [2.5, 2.5]),
                           R([0, -1.1, 3.9], [1.8, 1.9]), R([0, -2.6, 4.2], [1.1, 1.1]), R([0, -3.7, 3.8], [0.45, 0.45]),
                           R([0, -4.1, 3.2], [0.12, 0.12])],
                  parent="head", pivot=[0, 0.2, 3.4], sides=8, rnd=2.2, subdiv=1, style="bill"))
    P.append(loft("jaw", [R([0, 0, 0], [3.2, 1.8]), R([0, 0.2, 1.4], [2.6, 2.0]), R([0, 0.7, 2.4], [1.6, 1.2]),
                          R([0, 1.0, 2.8], [0.6, 0.5])],
                  parent="head", pivot=[0, -1.9, 3.2], sides=7, subdiv=1, style="jaw"))
    flat_eyes(P, "head", [3.62, 0.3, 2.15], 74, EYE_SIZE, density)
    # folded wing (perched rig)
    P.append(loft("fold", [R([0, 0, 0], [2.0, 5.8]), R([0.5, -0.2, -3.6], [2.2, 6.6]), R([0.5, 0.2, -7.6], [1.6, 5.2]),
                           R([0.2, 0.8, -11.6], [0.9, 3.2]), R([-0.4, 1.4, -15.0], [0.3, 1.0])],
                  parent="body", pivot=[4.2, 2.0, 3.4], sides=8, rnd=2.4, subdiv=1, mirror=True, style="fold"))
    # open wing (flight rig): chain arm -> long fingered hand
    P.append(loft("wing", [R([0, 0, 0], [7.4, 1.5]), R([4.4, 0.4, -0.6], [8.0, 1.2]), R([8.8, 0.7, -0.6], [7.6, 0.95]),
                           R([13.2, 0.5, -1.6], [6.6, 0.7]), R([17.6, 0.2, -3.4], [4.8, 0.45]), R([21.0, -0.2, -5.6], [1.4, 0.2])],
                  parent="body", pivot=[3.9, 2.2, 2.6], sides=10, rnd=2.2, subdiv=1, chain=True, mirror=True, style="wing"))
    # the long tail
    P.append(loft("tail", [R([0, 0, 0], [3.4, 1.2]), R([0, -0.2, -4.0], [3.9, 0.8]), R([0, -0.5, -9.0], [3.1, 0.6]),
                           R([0, -0.8, -14.0], [1.9, 0.4]), R([0, -1.0, -17.6], [0.6, 0.2])],
                  parent="body", pivot=[0, 1.2, -6.0], rotation=[-10, 0, 0], sides=8, rnd=2.4, subdiv=1, style="tail"))
    # legs: short grey tarsus, two toes forward and two back (zygodactyl), grasping
    P.append(part("leg", "bone", parent="body", pivot=[2.2, -4.2, 1.0], rotation=[30, 0, 0], mirror=True))
    P.append(loft("tarsus", [R([0, 0.4, 0], [1.8, 1.8]), R([0, -1.2, 0.2], [1.0, 1.0]), R([0, -2.8, 0.0], [0.9, 0.9])],
                  parent="leg", pivot=[0, 0, 0], sides=7, subdiv=0, style="leg", up=[0, 0, 1]))
    P.append(part("ankle", "bone", parent="leg", pivot=[0, -3.0, 0.0]))
    P.append(loft("toes_f", [R([0, 0, -0.3], [1.4, 0.5]), R([0, -0.1, 1.2], [1.6, 0.45]), R([0, -0.5, 2.2], [1.2, 0.35]),
                             R([0, -1.0, 2.6], [0.4, 0.2])],
                  parent="ankle", pivot=[0, -0.2, 0.0], sides=6, rnd=2.6, subdiv=0, style="leg"))
    P.append(loft("toes_b", [R([0, 0, 0.3], [1.2, 0.45]), R([0, -0.1, -1.0], [1.3, 0.4]), R([0, -0.5, -1.9], [0.9, 0.3]),
                             R([0, -1.0, -2.2], [0.3, 0.18])],
                  parent="ankle", pivot=[0, -0.2, 0.0], sides=6, rnd=2.6, subdiv=0, style="leg"))
    spec = {
        "name": "Parrot", "density": density, "budget": {"tris": 5200, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.22, "gradient": 0.2, "ao": 0.8, "ao_height": 4.0},
        "render": {"background": "#24323b", "hero": [30, 20], "shadow": 0.5},
        "palette": {"ramps": PALETTE}, "styles": styles(), "parts": P,
    }
    K.rest_on_ground(P, density)
    spec["animations"] = animations()
    K.mirror_chain_tracks(spec)
    return spec


WING = ["wing_0", "wing_1", "wing_2", "wing_3", "wing_4"]
SHRINK = [-0.97, -0.97, -0.97]
GROUND = {"wing_0": {"s": SHRINK}}
AIR = {"fold": {"s": SHRINK}, "leg": {"r": [70, 0, 0]}, "ankle": {"r": [60, 0, 0]}}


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


def tl(length, keys_, loop=True, extra=()):
    c = timeline(length, keys_, loop=loop, extra=extra, lock=False)
    c["grounded"] = False
    return c


def animations():
    A = {}
    # perched: head bobs and cocks, a slow tail sway
    A["idle"] = timeline(3.6, [(0, g(), None), (3.6, g(), None)], loop=True, extra=[
        osc("body", None, [0.02, 0.025, 0.0], 2, ch="scale"),
        keys("head", [[0, 0], [0.7, 0], [0.78, 28], [1.6, 28], [1.68, -20], [2.6, -20], [2.7, 0], [3.6, 0]], axis="y"),
        keys("head", [[0, 0], [1.6, 0], [1.7, 14], [2.4, 14], [2.5, 0], [3.6, 0]], axis="z"),
        osc("tail", "y", 5, 1, phase=0.3)])
    # flight: deep strong strokes, body level, tail streaming
    A["fly"] = tl(0.62, [(0, a({"body": {"r": [34, 0, 0]}, "neck": {"r": [-20, 0, 0]}, "head": {"r": [-26, 0, 0]}}), None),
                         (0.62, a({"body": {"r": [34, 0, 0]}, "neck": {"r": [-20, 0, 0]}, "head": {"r": [-26, 0, 0]}}), None)], extra=[
        wave(WING, "z", 40, 1, lag=0.09, growth=1.25), osc("body", "y", 1.2, 1, ch="position", phase=0.3),
        osc("tail", "x", 4, 1, phase=0.5), osc("neck", "x", 3, 1, phase=0.45)])
    A["glide"] = tl(3.0, [(0, a({"body": {"r": [32, 0, 0]}, "neck": {"r": [-20, 0, 0]}, "head": {"r": [-24, 0, 0]}, "wing_0": {"r": [0, 0, 8]}}), None),
                          (3.0, a({"body": {"r": [32, 0, 0]}, "neck": {"r": [-20, 0, 0]}, "head": {"r": [-24, 0, 0]}, "wing_0": {"r": [0, 0, 8]}}), None)], extra=[
        osc("body", "z", 8, 1, raw=True), wave(WING, "z", 3, 2, lag=0.2),
        keys("head", [[0, 0], [1.0, 0], [1.1, 20], [2.0, 20], [2.1, 0], [3.0, 0]], axis="y")])
    return A


if __name__ == "__main__":
    quick = "--quick" in sys.argv
    dens = DENSITY / 4 if quick else DENSITY
    spec = make_spec(dens)
    K.build(spec, CID, quick=quick, strips=["fly"] if "--strips" in sys.argv else [], publish=not quick, nstrength=1.4,
            orm=dict(rough=ROUGH), views=[("iso", dict(yaw=40, pitch=25)), ("side", dict(yaw=90, pitch=5)), ("head", dict(yaw=55, pitch=8, target=(0, 18, 8), radius=9))])
