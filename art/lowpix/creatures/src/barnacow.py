"""Barnacow (sea cow armoured in barnacles). Kitbashed from the owner's lowpix specs:
  * soul_bull.json      - bovine skeleton proportions: withers over the scapula, long barrel, hook/pin hip bones,
                          neck -> poll -> face -> muzzle head layout with horn bosses at the poll, leg -> shin -> hoof joints
  * oyster_cluster.json - the oyster shell build (keel / frill / layered lid) and its chalky `oyster` ramp, re-cut as the
                          crusted forehead ram plate; acorn barnacles = six-plated frustums with a dark operculum
Wet sea palette: slate hide with pale cow patches, algae grime low on the legs, kelp hanging off the crust.
Barnacles are real geometry: packed clusters (crust_cluster) of six-plated volcanoes, the big ones central; wet kelp
ribbons (weed_strand) drape over the crust and down the flanks.
Photobash: Poly Haven leather_white (hide pores), shell_floor_01 (barnacle crust), coral_ground_02 (algae mottling).
"""
from __future__ import annotations

import sys

import numpy as np

import lpkit as K
from eyes import eye_strip
from lpkit import R, keys, loft, osc, part, timeline, wave

CID = "barnacow"
DENSITY = 17.0
EYE = dict(skin="#2a3034", skin_dark="#0e1113", iris="#3b2414", iris_dark="#110803", pupil_kind="hbar", pupil=0.5,
           iris_r=0.84, up=0.36, lo=0.12, look_l=(0.04, 0.02), look_r=(0.0, 0.05), sclera="#b9b0a2", rim=0.2, lash="#08090a")
EYE_SIZE = (1.9, 1.35)

PALETTE = {
    "hide": ["#0f1315", "#171d20", "#20282c", "#2a3439", "#354146", "#414e54", "#4f5d63", "#606f75"],
    # cow patches: warm weathered grey-brown, kept well below the chalky barnacles so the crust reads as 3D shell
    "patch": ["#2c2824", "#3b352f", "#4b443c", "#5b534a", "#6b6258", "#7b7166", "#8a8074"],
    "algae": ["#12160c", "#1c2310", "#283116", "#36401d", "#455026", "#566230"],
    "barnacle": ["#2f2d2a", "#4a4641", "#68625a", "#878075", "#a59d90", "#c0b8aa", "#d8d1c4", "#ebe6dc"],
    "crater": ["#0c0b0b", "#191614", "#28231f", "#3a332c"],
    "oyster": ["#2c2a26", "#48443d", "#676157", "#878072", "#a69e8f", "#c3bcae", "#dcd6ca"],
    "nose": ["#2c2224", "#463437", "#62494b", "#7f6062", "#9b7a7a", "#b59595"],
    "horn": ["#1d1a16", "#352f27", "#524838", "#71644f", "#918268", "#b0a284", "#cbc0a5"],
    "hoof": ["#0e0d0c", "#1b1917", "#2a2724", "#3b3733", "#4d4843"],
    "udder": ["#3a2c2c", "#574241", "#755a58", "#937470", "#ae8f89"],
    "kelp": ["#0d0c06", "#17150a", "#211e0e", "#2c2812", "#383316", "#453f1b", "#544c21", "#645a28", "#766b31"],
    "fin": ["#141a1d", "#1f282d", "#2c383e", "#3a474e", "#4b585f"],
}


# baked per-texel roughness: wet hide, glistening kelp, chalky-wet shell, glossy nose
ROUGH = [("nose|nostril_[lr]", 0.28), ("eye_[lr]", 0.12), ("style:weed", 0.2), ("style:kelp", 0.25), ("style:barnacle", 0.5), ("style:crust", 0.55),
         ("style:oyster", 0.42), ("style:hide", 0.62), ("style:leg", 0.6), ("style:face", 0.6), ("style:udder", 0.45),
         ("style:horn", 0.5), ("style:hoof", 0.45), ("style:fin", 0.4)]


def styles():
    hair = {"op": "fur", "size": [0.28, 0.42], "length": 0.9, "curl": 0.05, "point": 1.4, "gradient": 0.5, "edge": 0.2,
            "side": 0.25, "outline": -0.25, "strands": 0.55, "under": -0.6, "shadow": -0.45, "jitter": 0.4,
            "flow": [0, -0.4, -1], "flow_cap": [0, -1, 0]}
    return {
        "hide": {"ramp": "hide", "tone": 3.6, "dither": 0.3, "layers": [
            {"op": "patches", "scale": 4.2, "threshold": 0.6, "ramp": "patch", "tone": 3.6, "seed": 11},
            {"op": "band", "axis": "y", "from": -1.0, "to": -0.7, "wobble": 0.22, "wobble_scale": 2.0, "ramp": "algae", "tone": 2.6},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 6, "amount": 1.3},
            {"op": "photo", "src": "polyhaven:coral_ground_02", "scale": 11, "amount": 0.6, "ramps": ["algae", "hide"]},
            hair,
            {"op": "noise", "scale": 1.8, "amount": 0.5, "seed": 9}]},
        "leg": {"ramp": "hide", "tone": 3.2, "dither": 0.3, "layers": [
            {"op": "patches", "scale": 3.0, "threshold": 0.62, "ramp": "patch", "tone": 3.4, "seed": 5},
            {"op": "band", "axis": "y", "from": -1.0, "to": -0.45, "wobble": 0.3, "wobble_scale": 1.5, "ramp": "algae", "tone": 2.4},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 4, "amount": 1.2}, hair]},
        "face": {"ramp": "hide", "tone": 3.4, "dither": 0.3, "layers": [
            {"op": "patches", "scale": 3.4, "threshold": 0.6, "ramp": "patch", "tone": 3.8, "seed": 2},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 4, "amount": 1.2},
            dict(hair, size=[0.22, 0.34], length=0.6)]},
        "barnacle": {"ramp": "barnacle", "tone": 4.6, "dither": 0.25, "layers": [
            {"op": "photo", "src": "polyhaven:shell_floor_01", "scale": 2.5, "amount": 1.6},
            {"op": "stripes", "axis": "around", "period": 0.166, "width": 0.12, "shift": -1.3},
            {"op": "gradient", "axis": "y", "amount": 1.0},
            {"op": "noise", "scale": 0.4, "amount": 0.8, "seed": 3}]},
        "crust": {"ramp": "barnacle", "tone": 3.4, "dither": 0.3, "layers": [
            {"op": "photo", "src": "polyhaven:shell_floor_01", "scale": 2.0, "amount": 1.8},
            {"op": "patches", "scale": 0.5, "threshold": 0.55, "ramp": "algae", "tone": 3.0, "seed": 2},
            {"op": "noise", "scale": 0.3, "amount": 1.0, "seed": 5}]},
        "oyster": {"ramp": "oyster", "tone": 4.0, "dither": 0.25, "layers": [
            {"op": "photo", "src": "polyhaven:shell_floor_01", "scale": 3, "amount": 1.5},
            {"op": "stripes", "axis": "path", "period": 0.42, "width": 0.3, "shift": -0.9, "wobble": 0.25},
            {"op": "band", "axis": "path", "from": 0.82, "to": 1.0, "shift": 1.2},
            {"op": "patches", "scale": 1.2, "threshold": 0.64, "ramp": "algae", "tone": 3.0, "seed": 7}]},
        "nose": {"ramp": "nose", "tone": 3.2, "dither": 0.3, "layers": [
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 1.6, "amount": 1.6},
            {"op": "patches", "scale": 0.9, "threshold": 0.6, "shift": -1.2, "seed": 4}]},
        "nostril": {"ramp": "crater", "tone": 0.6},
        "horn": {"ramp": "horn", "tone": 4.4, "layers": [{"op": "gradient", "axis": "path", "amount": -3.4},
                                                          {"op": "stripes", "axis": "path", "period": 0.3, "width": 0.25, "shift": -0.6},
                                                          {"op": "photo", "src": "polyhaven:brown_leather", "scale": 2, "amount": 0.8}]},
        "hoof": {"ramp": "hoof", "tone": 2.4, "layers": [{"op": "stripes", "axis": "y", "period": 0.35, "width": 0.3, "shift": 0.6},
                                                         {"op": "photo", "src": "polyhaven:brown_leather", "scale": 2, "amount": 0.8}]},
        "udder": {"ramp": "udder", "tone": 2.8, "dither": 0.3, "layers": [
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 2.5, "amount": 1.3},
            {"op": "gradient", "axis": "y", "amount": -1.0}]},
        "fin": {"ramp": "fin", "tone": 3.0, "dither": 0.25, "layers": [
            {"op": "stripes", "axis": "path", "period": 0.24, "width": 0.3, "shift": 0.9},
            {"op": "band", "axis": "around", "from": 0.35, "to": 0.65, "ramp": "nose", "tone": 2.6},
            {"op": "photo", "src": "polyhaven:leather_white", "scale": 3, "amount": 1.0}]},
        "kelp": {"ramp": "kelp", "tone": 3.6, "dither": 0.2, "layers": [
            {"op": "gradient", "axis": "y", "amount": 1.6}, {"op": "noise", "scale": 0.5, "amount": 1.2, "seed": 2},
            {"op": "stripes", "axis": "x", "period": 0.5, "width": 0.18, "shift": 0.8}]},
        # draped strands (3D ribbons): blade midrib + bubbly bladders, wet
        "weed": {"ramp": "kelp", "tone": 3.6, "dither": 0.2, "light": 1.0, "layers": [
            {"op": "band", "id": "rib", "axis": "around", "from": 0.45, "to": 0.55, "shift": -1.2},
            {"op": "stripes", "axis": "path", "period": 0.18, "width": 0.25, "shift": 0.7, "wobble": 0.4},
            {"op": "spots", "count": 30, "radius": [0.1, 0.2], "ramp": "kelp", "tone": 6.0, "seed": 4},
            {"op": "noise", "scale": 0.4, "amount": 0.9, "seed": 6}]},
    }


def kelp_art(w, h, seed, n=3):
    """hanging ribbons of kelp: wavy, widening then tapering; '.' = transparent"""
    rng = np.random.default_rng(seed)
    a = np.zeros((h, w), bool)
    yy = np.arange(h)
    for k in range(n):
        x0 = (k + 0.5) / n * w + rng.uniform(-0.15, 0.15) * w / n
        ln = rng.uniform(0.55, 1.0) * h
        amp = rng.uniform(0.6, 1.6) * w / (3 * n)
        ph = rng.uniform(0, 6.28)
        for y in range(int(ln)):
            t = y / max(ln, 1)
            xc = x0 + amp * np.sin(t * 7.0 + ph) * t
            wd = max(0.7, (w / (2.4 * n)) * np.sin(np.pi * min(1, t * 1.15 + 0.08)) ** 0.7)
            lo, hi = int(round(xc - wd)), int(round(xc + wd))
            a[y, max(0, lo):min(w, hi + 1)] = True
    return ["".join("k" if a[y, x] else "." for x in range(w)) for y in yy]


def barnacle(pid, parent, t, around, d, h, offset=-0.2, lean=(0.0, 0.0)):
    """acorn barnacle: six-plated volcano, base buried in the hide, dark operculum slit in the top"""
    return part(pid, "prism", parent=parent, sides=6, size=[d, d, h], front_scale=[0.46, 0.46], rotation=[-90 + lean[0], 0, lean[1]],
                hide=["back"],
                attach={"t": t, "around": around, "offset": offset, "align": "surface"}, style="barnacle",
                paint={"layers": [{"op": "spots", "faces": "front", "centers": [[0, 0, h / 2, d * 0.17]], "stretch": [1.0, 0.55, 1.0],
                                   "roughness": 0.25, "ramp": "crater", "tone": 1.0}]})


def _ring_at(body, z):
    """(centre y, half width, half height) of a body loft cross-section at local z (rings interpolated)."""
    rs = body["rings"]
    zs = [r["at"][2] for r in rs]
    z = min(max(z, zs[0]), zs[-1])
    for r0, r1 in zip(rs[:-1], rs[1:]):
        if r0["at"][2] <= z <= r1["at"][2]:
            f = (z - r0["at"][2]) / max(r1["at"][2] - r0["at"][2], 1e-6)
            y = r0["at"][1] + f * (r1["at"][1] - r0["at"][1])
            w = r0["size"][0] + f * (r1["size"][0] - r0["size"][0])
            h = r0["size"][1] + f * (r1["size"][1] - r0["size"][1])
            return y, w / 2, h / 2
    r = rs[-1]
    return r["at"][1], r["size"][0] / 2, r["size"][1] / 2


def crust_cluster(body, ct, ca, rad, cnt, rng):
    """Barnacles packed in a disc of `rad` units on the body surface at (t, around): biggest in the middle, no overlaps."""
    zs = [r["at"][2] for r in body["rings"]]
    blen = zs[-1] - zs[0]
    _, a_, b_ = _ring_at(body, zs[0] + ct * blen)
    circ = 2 * np.pi * np.sqrt((a_ ** 2 + b_ ** 2) / 2)
    placed = []
    for _ in range(cnt * 40):
        if len(placed) >= cnt:
            break
        r = rad * np.sqrt(rng.random()) * (0.0 if not placed else 1.0)
        ang = rng.random() * 2 * np.pi
        dx, dy = r * np.cos(ang), r * np.sin(ang)
        d = (2.7 - 1.6 * r / rad) * rng.uniform(0.8, 1.15)
        if any(np.hypot(dx - px, dy - py) < 0.4 * (d + pd) for px, py, pd in placed):
            continue
        placed.append((dx, dy, d))
    out = []
    for dx, dy, d in placed:
        t = float(np.clip(ct + dx / blen, 0.05, 0.93))
        a = float((ca + dy / circ) % 1.0)
        # outer ones lean away from the cluster centre (crowded growth)
        lean = (float(np.clip(dx, -1, 1) * 12), float(np.clip(-dy, -1, 1) * 12))
        out.append((round(t, 4), round(a, 4), round(float(d), 3), lean))
    return out


def weed_strand(pid, body, z, side, th0, th1, w, rng, n=7):
    """A flat 3D blade of kelp draped from the back (angle th0) down the flank (th1), riding just off the hide, the
    last stretch hanging free below the flank; it twists and ripples so it never reads as a strap."""
    pts = []
    ph = rng.random() * 6.0
    for k in range(n):
        f = k / (n - 1)
        th = np.radians(th0 + (th1 - th0) * f)
        zz = z + 0.9 * np.sin(f * 4.2 + ph) + 1.2 * f
        yc, a, b = _ring_at(body, zz)
        lift = 0.5 + 0.35 * np.sin(f * 8.0 + ph)       # rides over the crust, sags between
        x = side * (a + lift) * np.cos(th)
        y = yc + (b + lift) * np.sin(th)
        pts.append((x, y, zz))
    x, y, zz = pts[-1]
    for k, drop in enumerate((1.8, 3.4)):              # free end dangling (wet weight)
        pts.append((x + side * 0.25 * (k + 1), y - drop, zz + 0.3 * (k + 1)))
    m = len(pts)
    rings = []
    for k, p in enumerate(pts):
        f = k / (m - 1)
        wid = w * (0.5 + 0.5 * np.sin(np.pi * min(1.0, f * 1.6 + 0.15))) * (0.85 + 0.3 * np.sin(f * 11 + ph))
        rings.append(R(p, [0.14, max(0.2, wid)], roll=round(float(35 * np.sin(f * 6.0 + ph)), 1)))
    rings[-1] = R(pts[-1], [0.06, 0.18])
    return loft(pid, rings, parent="body", pivot=[0, 0, 0], sides=4, rnd=1.0, subdiv=1, style="weed", up=[0, 0, 1])


def make_spec(density=DENSITY):
    P = []
    rng = np.random.default_rng(7)
    # barrel: soul-bull withers + hips, the belly slung low (ring centres sag)
    P.append(loft("body", [R([0, 1.6, -15.2], [6.0, 6.0]), R([0, 1.2, -13.4], [12.0, 12.4]), R([0, 0.6, -9.0], [13.6, 14.0]),
                           R([0, -0.4, -3.0], [14.8, 15.4]), R([0, -0.2, 2.6], [14.6, 15.2]), R([0, 0.8, 7.4], [13.0, 14.6]),
                           R([0, 1.8, 10.6], [9.6, 11.0]), R([0, 2.4, 12.0], [5.0, 6.0])],
                  pivot=[0, 15.6, 0], sides=18, subdiv=1, style="hide"))
    # neck + dewlap
    P.append(loft("neck", [R([0, 0, 0], [8.4, 10.0]), R([0, 0.6, 3.0], [7.0, 8.4]), R([0, 1.2, 5.6], [5.8, 6.8])],
                  parent="body", pivot=[0, 2.0, 10.2], rotation=[-14, 0, 0], sides=14, subdiv=1, style="hide"))
    P.append(loft("dewlap", [R([0, 0, 0], [1.6, 2.6]), R([0, -0.8, 2.6], [1.4, 4.0]), R([0, -0.4, 5.0], [1.2, 3.0]),
                             R([0, 0.4, 6.4], [0.8, 1.2])],
                  parent="neck", pivot=[0, -3.6, 0.0], sides=8, subdiv=1, style="hide"))
    # head (pitched nose-down) - soul bull poll / face / muzzle stations
    P.append(loft("head", [R([0, 1.3, -1.2], [7.8, 6.2]), R([0, 0.8, 1.4], [7.6, 7.6]), R([0, -0.2, 4.4], [6.2, 6.6]),
                           R([0, -0.9, 7.0], [5.0, 5.2]), R([0, -1.1, 8.9], [5.6, 4.9]), R([0, -1.3, 10.1], [5.3, 4.1]),
                           R([0, -1.5, 10.8], [3.8, 2.6])],
                  parent="neck", pivot=[0, 1.6, 5.6], rotation=[34, 0, 0], sides=14, subdiv=1, style="face"))
    P.append(loft("nose", [R([0, 0, 0], [4.8, 3.0]), R([0, 0.0, 0.5], [4.4, 2.6]), R([0, -0.1, 0.9], [3.2, 1.7])],
                  parent="head", pivot=[0, -1.4, 10.4], sides=10, subdiv=1, style="nose"))
    for side, s in (("l", 1), ("r", -1)):
        P.append(part(f"nostril_{side}", "prism", parent="nose", pivot=[0.95 * s, 0.2, 0.86], sides=7, size=[0.9, 0.55, 0.2],
                      rotation=[0, 14 * s, 18 * s], style="nostril"))
    P.append(loft("jaw", [R([0, 0, 0], [4.8, 2.2]), R([0, -0.2, 3.4], [4.2, 2.0]), R([0, 0.0, 5.4], [3.8, 1.4])],
                  parent="head", pivot=[0, -3.5, 4.9], sides=10, subdiv=1, style="face"))
    # a strand of kelp hanging out of the corner of the mouth: chewed forever
    P.append(part("cud", "card", parent="jaw", pivot=[1.9, 0.2, 4.6], rotation=[0, 70, 0],
                  art=kelp_art(round(1.6 * density), round(3.4 * density), 3, n=1), style="kelp", offset=[0, -1.5, 0]))
    # horns: short, forward-curving, crusted
    P.append(loft("horn", [R([0, 0, 0], [1.9, 1.9]), R([1.5, 0.5, 0.1], [1.5, 1.5]), R([2.6, 1.5, 0.6], [1.15, 1.15]),
                           R([3.0, 2.7, 1.4], [0.7, 0.7]), R([2.7, 3.5, 2.3], [0.16, 0.16])],
                  parent="head", pivot=[2.6, 2.6, -0.6], sides=8, subdiv=1, mirror=True, style="horn"))
    P.append(barnacle("horn_b0", "horn", 0.22, 0.05, 1.0, 0.7, -0.1))
    # fin-ears (a sea cow hears through fins)
    for side, s in (("l", 1), ("r", -1)):
        P.append(loft(f"ear_{side}", [R([0, 0, 0], [1.8, 0.7]), R([1.8 * s, -0.3, -0.3], [3.4, 0.55]), R([3.5 * s, -0.7, -0.1], [2.8, 0.4]),
                                      R([4.8 * s, -1.0, 0.3], [0.6, 0.2])],
                      parent="head", pivot=[3.1 * s, 0.8, -0.6], sides=8, subdiv=1, style="fin"))
    K.add_eyes(P, "head", [3.35, 0.7, 2.4], 64, EYE_SIZE, EYE, density, pitch=-6)
    # forehead ram: layered oyster plates (oyster_cluster keel / layer / lid)
    for k, (t, sz, ln, rot) in enumerate(((0.2, 6.4, 5.2, 0), (0.33, 5.4, 4.4, 14), (0.46, 4.2, 3.4, -16))):
        P.append(loft(f"plate_{k}", [R([0, 0, 0], [sz * 0.7, 0.6]), R([0, 0.35, ln * 0.25], [sz, 0.9]), R([0, 0.45, ln * 0.65], [sz * 0.86, 0.8]),
                                     R([0, 0.2, ln], [sz * 0.36, 0.4])],
                      parent="head", attach={"t": t, "around": 0.0, "offset": -0.25, "align": "surface"}, rotation=[-8, rot, 0],
                      sides=10, rnd=1.6, subdiv=1, style="oyster"))
    for k in range(5):
        d = rng.uniform(0.9, 1.5)
        P.append(barnacle(f"head_b{k}", "head", rng.uniform(0.18, 0.5), [0.12, 0.88, 0.2, 0.8, 0.06][k], d, d * 0.7))
    # barnacle crust: packed 3D clusters (a big central volcano ringed by smaller ones) over the withers, spine, flanks, rump
    body = P[0]
    clusters = [(0.66, 0.02, 3.4, 13), (0.55, 0.11, 2.8, 9), (0.52, 0.9, 2.6, 9), (0.4, 0.19, 2.2, 6), (0.33, 0.01, 3.0, 12),
                (0.24, 0.86, 2.4, 8), (0.14, 0.06, 2.4, 8), (0.72, 0.21, 2.0, 5), (0.61, 0.79, 2.0, 6), (0.45, 0.74, 2.0, 5)]
    n = 0
    for ci, (ct, ca, rad, cnt) in enumerate(clusters):
        # a crusted mound of dead shell under each cluster, so the colony reads as one growth, not loose dots
        k = rad / 3.0
        P.append(loft(f"mound_{ci}", [R([0, -0.9 * k, 0], [6.4 * k, 5.6 * k]), R([0, 0.05, 0], [6.6 * k, 5.8 * k]),
                                      R([0, 0.5 * k, 0], [4.6 * k, 4.0 * k]), R([0, 0.75 * k, 0], [1.6 * k, 1.4 * k])],
                      parent="body", pivot=[0, 0, 0], sides=8, rnd=2.2, subdiv=0, caps=[False, True], style="crust",
                      attach={"t": ct, "around": ca, "offset": -0.35, "align": "surface"}, up=[0, 0, 1], rotation=[0, ci * 37 % 90, 0]))
        for (t, a, d, lean) in crust_cluster(body, ct, ca, rad, cnt, rng):
            P.append(barnacle(f"crust_{n}", "body", t, a, d, d * rng.uniform(0.8, 1.15), offset=-0.18 * d + 0.25, lean=lean))
            n += 1
    # wet seaweed strands draped over the crust and hanging down the flanks
    for k, (z, side, th0, th1, w) in enumerate(((6.4, 1, 86, -18, 2.1), (-1.2, -1, 84, -22, 1.9), (-8.8, 1, 80, -12, 1.7),
                                                 (-11.6, -1, 70, -8, 1.5))):
        P.append(weed_strand(f"weed_{k}", body, z, side, th0, th1, w, rng))
    # udder (salty milk)
    P.append(loft("udder", [R([0, 0, 0], [5.0, 4.4]), R([0, -1.4, 0.1], [4.6, 4.0]), R([0, -2.4, 0.2], [3.2, 2.6])],
                  parent="body", pivot=[0, -6.6, -7.2], sides=10, subdiv=1, style="udder", up=[0, 0, 1]))
    for k, (x, z) in enumerate(((1.0, 0.9), (-1.0, 0.9), (1.0, -0.7), (-1.0, -0.7))):
        P.append(loft(f"teat_{k}", [R([0, 0, 0], [0.7, 0.7]), R([0, -1.1, 0], [0.5, 0.5]), R([0, -1.4, 0], [0.3, 0.3])],
                      parent="udder", pivot=[x, -2.0, z], sides=5, subdiv=0, style="udder", up=[0, 0, 1]))
    # legs: soul bull leg -> shin -> hoof, two-toed (cloven) hooves
    for nm, x, z, hind in (("f", 4.7, 7.2, False), ("b", 4.9, -10.2, True)):
        if hind:
            up_r = [R([0, 1.8, 0.6], [6.0, 8.4]), R([0, -2.2, -0.4], [4.0, 4.8]), R([0, -4.6, -1.5], [2.3, 2.7])]
            knee, foot = [0, -4.6, -1.5], [R([0, 0, 0], [2.3, 2.5]), R([0, -2.0, 0.6], [1.8, 1.9]), R([0, -4.1, 0.9], [2.0, 2.1])]
        else:
            up_r = [R([0, 1.2, 0], [5.2, 6.6]), R([0, -2.0, 0.3], [3.7, 4.0]), R([0, -4.6, 0.3], [2.5, 2.7])]
            knee, foot = [0, -4.6, 0.3], [R([0, 0, 0], [2.5, 2.7]), R([0, -2.3, 0.1], [1.8, 2.0]), R([0, -4.1, 0.2], [2.1, 2.2])]
        P.append(loft(f"leg_{nm}", up_r, parent="body", pivot=[x, -5.0 if not hind else -4.4, z], sides=10, subdiv=0, mirror=True,
                      style="hide", up=[0, 0, 1]))
        P.append(part(f"shin_{nm}", "bone", parent=f"leg_{nm}", pivot=knee))
        P.append(loft(f"shank_{nm}", foot, parent=f"shin_{nm}", pivot=[0, 0, 0], sides=8, subdiv=0, style="leg", up=[0, 0, 1]))
        fz = 0.9 if hind else 0.2
        for tk, tx in (("a", 0.55), ("b", -0.55)):
            P.append(loft(f"hoof_{nm}{tk}", [R([0, 0, -0.7], [1.05, 1.1]), R([0, -0.2, 0.3], [1.15, 1.3]), R([0, -0.5, 1.2], [0.7, 0.5])],
                          parent=f"shin_{nm}", pivot=[tx, -4.7, fz], sides=8, subdiv=0, style="hoof"))
    # tail with a kelp tuft
    P.append(loft("tail", [R([0, 0, 0], [1.3, 1.3]), R([0, -1.6, -1.0], [0.9, 0.9]), R([0, -4.4, -1.4], [0.7, 0.7]),
                           R([0, -7.4, -1.3], [0.6, 0.6]), R([0, -10.0, -1.1], [0.5, 0.5])],
                  parent="body", pivot=[0, 3.6, -14.6], sides=6, subdiv=1, chain=True, style="hide"))
    P.append(part("tuft", "card", parent="tail", plane="yz", art=kelp_art(round(1.8 * density), round(3.2 * density), 21, n=2),
                  attach={"t": 1.0, "around": 0.5, "offset": 0.0, "align": "none"}, offset=[0, -1.4, 0], style="kelp"))
    spec = {
        "name": "Barnacow", "density": density, "budget": {"tris": 6000, "colors": 4096},
        "light": {"dir": [-0.45, 1.0, 0.6], "strength": 0.26, "gradient": 0.22, "ao": 1.0, "ao_height": 6.0},
        "render": {"background": "#1e2b2f", "hero": [40, 20], "shadow": 0.5},
        "palette": {"ramps": PALETTE}, "styles": styles(), "parts": P,
    }
    K.rest_on_ground(P, density)
    spec["animations"] = animations()
    K.ground_lock(spec)
    return spec


TAIL = ["tail_0", "tail_1", "tail_2", "tail_3"]


def animations():
    A = {}
    # idle: chews the cud sideways with a blank stare, tail swats, ear-fins flick; one slow blink of a head turn
    A["idle"] = timeline(4.0, [(0, {}, None), (4.0, {}, None)], loop=True, extra=[
        osc("body", None, [0.015, 0.02, 0.0], 2, ch="scale"),
        osc("jaw", "y", 7, 6), osc("jaw", "x", 3, 12, bias=3), osc("cud", "z", 10, 6, phase=0.2),
        keys("neck", [[0, 0], [1.2, 0], [1.9, 9], [3.0, 9], [3.6, 0], [4.0, 0]], axis="y", ease="smooth"),
        keys("head", [[0, 0], [1.9, 0], [2.2, 4], [3.2, 4], [3.6, 0], [4.0, 0]], axis="z", ease="smooth"),
        keys("ear_l", [[0, 0], [0.9, 0], [0.95, -26], [1.05, 8], [1.2, 0], [4.0, 0]], axis="z"),
        keys("ear_r", [[0, 0], [2.6, 0], [2.65, 26], [2.75, -8], [2.9, 0], [4.0, 0]], axis="z"),
        keys("tail_0", [[0, 0], [0.4, 26], [0.8, -22], [1.2, 0], [2.6, 0], [3.0, -24], [3.4, 18], [4.0, 0]], axis="z", ease="smooth"),
        wave(TAIL[1:], "z", 14, 2, lag=0.12)])
    L = 1.0  # walk: lateral-sequence 4-beat, head nods with each forefoot
    A["walk"] = timeline(L, [(0, {}, None), (L, {}, None)], loop=True, lift=[[0, 0], [L * 0.25, 0.3], [L * 0.5, 0], [L * 0.75, 0.3], [L, 0]], extra=[
        osc("leg_f", "x", 22, 1, mirror_phase=0.5), osc("leg_b", "x", 22, 1, phase=0.25, mirror_phase=0.5),
        osc("shin_f", "x", -18, 1, phase=0.15, mirror_phase=0.5, bias=-8), osc("shin_b", "x", 18, 1, phase=0.4, mirror_phase=0.5, bias=8),
        osc("body", "z", 2.5, 1, raw=True), osc("body", None, [0.01, 0.025, 0], 2, ch="scale", phase=0.1),
        osc("neck", "x", 5, 2, phase=0.05), osc("head", "x", -3, 2, phase=0.15), osc("jaw", "y", 5, 3),
        osc("ear_l", "z", 6, 2), osc("ear_r", "z", -6, 2), wave(TAIL, "z", 12, 1, lag=0.12)])
    L = 0.62  # run: lumbering canter, belly jiggles a beat late
    A["run"] = timeline(L, [(0, {}, None), (L, {}, None)], loop=True, lift=[[0, 0], [L * 0.3, 1.8], [L * 0.6, 0.3], [L, 0]], extra=[
        osc("leg_f", "x", 36, 1, mirror_phase=0.1), osc("leg_b", "x", 36, 1, phase=0.45, mirror_phase=0.1),
        osc("shin_f", "x", -24, 1, phase=0.2, bias=-10), osc("shin_b", "x", 22, 1, phase=0.65, bias=8),
        osc("body", "x", 5, 1, phase=0.2, raw=True), osc("body", None, [0.03, -0.04, 0], 1, ch="scale", phase=0.45),
        osc("neck", "x", -7, 1, phase=0.3, bias=-4), osc("head", "x", 5, 1, phase=0.4),
        osc("udder", "x", 14, 1, phase=0.5), osc("ear_l", "z", 18, 1, bias=-10), osc("ear_r", "z", -18, 1, bias=10),
        wave(TAIL, "x", 24, 1, lag=0.1, bias=20)])
    # swim: body settles, legs paddle under water, chin up
    L = 1.2
    A["swim"] = timeline(L, [(0, {"body": {"p": [0, -9.0, 0], "r": [-4, 0, 0]}, "neck": {"r": [-14, 0, 0]}, "head": {"r": [-12, 0, 0]}},
                              None), (L, {"body": {"p": [0, -9.0, 0], "r": [-4, 0, 0]}, "neck": {"r": [-14, 0, 0]}, "head": {"r": [-12, 0, 0]}}, None)],
                         loop=True, lock=False, extra=[
        osc("leg_f", "x", 40, 1, mirror_phase=0.5), osc("leg_b", "x", 36, 1, phase=0.5, mirror_phase=0.5),
        osc("shin_f", "x", -30, 1, phase=0.2, mirror_phase=0.5, bias=-20), osc("shin_b", "x", 26, 1, phase=0.7, mirror_phase=0.5),
        osc("body", "y", 0.4, 1, ch="position"), osc("body", "z", 4, 1, raw=True), osc("ear_l", "z", 10, 1), osc("ear_r", "z", -10, 1),
        wave(TAIL, "y", 20, 1, lag=0.12)])
    # attack: quick head-swipe with the plated poll. hit @ 0.36
    A["attack"] = timeline(0.85, [
        (0, {}, None),
        (0.22, {"body": {"p": [0, 0, -1.2], "r": [-4, 6, 0]}, "neck": {"r": [10, -14, 0]}, "head": {"r": [6, -10, 0]}, "leg_f": {"r": [-10, 0, 0]}}, "ease"),
        (0.36, {"body": {"p": [0, 0, 2.6], "r": [4, -8, 0]}, "neck": {"r": [24, 18, 0]}, "head": {"r": [18, 16, 6]}, "leg_f": {"r": [18, 0, 0]},
                "leg_b": {"r": [-12, 0, 0]}}, "out"),
        (0.55, {"body": {"p": [0, 0, 1.6]}, "neck": {"r": [8, 6, 0]}, "head": {"r": [4, 4, 0]}}, "ease"), (0.85, {}, "ease")])
    # headbutt (barnacle_bash): paws the ground twice, lowers the oyster ram, charges, BONK (hit @ 1.12), dazed wobble
    paw = {"leg_f": {"r": [-34, 0, 0]}, "shin_f": {"r": [-40, 0, 0]}}
    low = {"body": {"p": [0, -0.8, -1.8], "r": [6, 0, 0]}, "neck": {"r": [26, 0, 0]}, "head": {"r": [22, 0, 0]}, "ear_l": {"r": [0, 0, 24]},
           "ear_r": {"r": [0, 0, -24]}, "tail_0": {"r": [-40, 0, 0]}}
    A["headbutt"] = timeline(2.1, [
        (0, {}, None),
        (0.18, dict(low, **paw), "ease"), (0.34, low, "in"), (0.5, dict(low, **paw), "ease"), (0.66, low, "in"),
        (0.86, dict(low, body={"p": [0, -1.0, -3.0], "r": [8, 0, 0]}, leg_b={"r": [16, 0, 0]}), "ease"),
        (1.08, {"body": {"p": [0, 0.6, 6.4], "r": [-2, 0, 0]}, "neck": {"r": [30, 0, 0]}, "head": {"r": [26, 0, 0]}, "leg_f": {"r": [30, 0, 0]},
                "leg_b": {"r": [-30, 0, 0]}, "tail_0": {"r": [-60, 0, 0]}}, "in"),
        (1.14, {"body": {"p": [0, 0.2, 5.2], "r": [-6, 0, 0], "s": [0.04, -0.05, -0.06]}, "neck": {"r": [8, 0, 0]}, "head": {"r": [-8, 0, 0]},
                "leg_f": {"r": [-14, 0, 0]}, "ear_l": {"r": [0, 0, -30]}, "ear_r": {"r": [0, 0, 30]}}, "out"),
        (1.5, {"body": {"p": [0, 0, 4.4]}, "neck": {"r": [0, 12, 0]}, "head": {"r": [0, 0, 16]}}, "ease"),
        (1.75, {"body": {"p": [0, 0, 4.0]}, "neck": {"r": [0, -12, 0]}, "head": {"r": [0, 0, -16]}}, "ease"),
        (2.1, {}, "ease")])
    A["hit"] = timeline(0.5, [
        (0, {}, None),
        (0.07, {"body": {"p": [0, 0, -1.4], "r": [-5, 0, 4], "s": [0.03, -0.04, 0.02]}, "neck": {"r": [-14, 0, 0]}, "head": {"r": [-10, 0, 0]},
                "ear_l": {"r": [0, 0, 30]}, "ear_r": {"r": [0, 0, -30]}, "tail_0": {"r": [-30, 0, 0]}}, "out"),
        (0.24, {"body": {"p": [0, 0, -0.8], "r": [2, 0, -2]}, "neck": {"r": [4, 0, 0]}}, "ease"), (0.5, {}, "ease")])
    # ko: tips over like a cow on a slope, legs stiff in the air
    side = {"body": {"r": [0, 0, 96], "p": [0, -7.2, 0]}, "neck": {"r": [10, 0, -24]}, "head": {"r": [0, 0, -20]}, "jaw": {"r": [14, 0, 0]},
            "leg_f": {"r": [-12, 0, 6]}, "leg_b": {"r": [12, 0, 6]}, "shin_f": {"r": [0, 0, 0]}, "shin_b": {"r": [0, 0, 0]}}
    A["ko"] = timeline(1.5, [
        (0, {}, None), (0.35, {"body": {"r": [0, 0, -8]}, "neck": {"r": [-10, 0, 0]}}, "ease"),
        (0.8, dict(side, body={"r": [0, 0, 104], "p": [0, -7.0, 0]}), "in"), (0.95, side, "out"), (1.5, side, None)],
        lock=False, extra=[osc("tail_1", "z", 20, 3)])
    # happy: a clumsy two-hop frolic, tail windmill, ears out
    A["happy"] = timeline(1.2, [(0, {}, None), (1.2, {}, None)], loop=True,
                          lift=[[0, 0], [0.2, 2.6], [0.4, 0], [0.6, 0], [0.8, 2.6], [1.0, 0], [1.2, 0]], extra=[
        osc("body", "x", 8, 2, raw=True, phase=0.1), osc("body", "z", 5, 2, raw=True), osc("neck", "x", -10, 2, phase=0.2),
        keys("tail_0", [[0, 0], [0.3, 180], [0.6, 360], [0.9, 540], [1.2, 720]], axis="z"), osc("ear_l", "z", -22, 4, bias=-10), osc("ear_r", "z", 22, 4, bias=10),
        osc("leg_f", "x", 22, 2, mirror_phase=0.0), osc("leg_b", "x", -22, 2), osc("jaw", "x", 10, 4, bias=8)])
    return A


if __name__ == "__main__":
    quick = "--quick" in sys.argv
    dens = DENSITY / 4 if quick else DENSITY
    spec = make_spec(dens)
    strips = ["idle", "walk", "headbutt", "ko", "swim"] if "--strips" in sys.argv else []
    eyes = eye_strip(EYE, 96, round(96 * EYE_SIZE[1] / EYE_SIZE[0]))
    K.build(spec, CID, quick=quick, strips=strips, publish=not quick, eyes=eyes, nstrength=1.6, orm=dict(rough=ROUGH),
            views=[("iso", dict(yaw=45, pitch=35)), ("head", dict(yaw=30, pitch=10, target=(0, 18, 18), radius=14))])
