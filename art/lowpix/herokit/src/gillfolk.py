"""Gillfolk race parts: brow-to-nape fin crest, cheek gill flaps, forearm fins.

Kitbashed from the lionfish (ray-fin card construction: membrane + bony rays + ragged scalloped edge, the cream ray
ramp, fin flutter clips) and the anglerfish (abyss ramp carried into the membrane, gill-slit flaps). Pixel-hd: the
cards are painted texel by texel (hk.fin_card) at 512 texels / m. Authored on the human rig (hk.head_pt):
crest + cheeks on the `head` joint, fins on `farmL` / `farmR` (same GLB: the card is symmetric across x).

    python art/lowpix/herokit/src/gillfolk.py [--preview]
"""
import math
import sys

from hk import Spec, fin_card, head_pt, proxy_head, ramp_of, chars_key, CHARS, DIGITS, quantise, _vnoise, U

D = 64  # 1024 texels / m (2x the Lerfolese barrel reference)
KP = D / 32.0  # painter pixel scale
PREVIEW = "--preview" in sys.argv
MEM, RAY = CHARS[:12], DIGITS[:8]


def palette(S):
    # membrane: the anglerfish's abyss blues carried up into a pale sea-glass aqua (hue-shifted: cool shadows, warm lights)
    S.ramp("fin", ["#0a1620", "#0f2230", "#15303d", "#1c3f4a", "#245057", "#2e6264", "#3b7571", "#4c897e", "#629d8c",
                   "#7db29d", "#9fc8b2", "#c6dfcb"])
    S.ramp("ray", ["#2b2420", "#4a3e36", "#6d5f52", "#918170", "#b2a28c", "#cdbfa8", "#e2d8c5", "#f2ecdd"])  # lionfish cream
    S.ramp("gill", ["#24060b", "#3e0a12", "#5e121a", "#821d22", "#a52c2c", "#c4463a", "#dc6a52", "#ee9474", "#f8bfa0"])
    S.ramp("skin", ["#0b1a20", "#11262f", "#18343f", "#20444f", "#2a5560", "#356771", "#437a82", "#548e94", "#69a2a6",
                    "#82b6b8", "#a2cbca"])
    S.style("fin", {"ramp": "fin", "tone": 6, "light": 0.0, "brush": {"off": True}, "dither": 0,
                    "rim": {"light": 0, "dark": 0},
                    "art_key": {**chars_key(MEM, "fin", 0, 11), **chars_key(RAY, "ray", 0, 7)}})
    S.style("flap", {"ramp": "skin", "tone": 5.6, "light": 0.25, "dither": 0.3,
                     "brush": {"flow": "path", "length": 0.25, "width": 0.08, "rough": 0.55},
                     "rim": {"light": 1, "dark": 1, "light_shift": 1.0, "dark_shift": -1.2},
                     "layers": [{"id": "mottle", "op": "noise", "scale": 0.35, "amount": 0.9},
                                {"id": "fine", "op": "noise", "scale": 0.08, "amount": 0.45},
                                {"id": "photo", "op": "photo", "src": "polyhaven:leather_white", "scale": 1.6, "amount": 1.4},
                                {"id": "freckle", "op": "spots", "count": 9, "radius": [0.04, 0.08], "shift": -1.6,
                                 "roughness": 0.3},
                                {"id": "lip", "op": "band", "axis": "path", "from": 0.72, "to": 1.0, "shift": 1.3},
                                {"id": "gloss", "op": "gloss", "post": True, "dash": True, "length": 3, "inset": 1,
                                 "density": 0.5, "shift": 1.8}]})
    S.style("rakers", {"ramp": "gill", "tone": 4, "light": 0.0, "brush": {"off": True}, "dither": 0,
                       "rim": {"light": 0, "dark": 0}, "art_key": chars_key(CHARS[:9], "gill", 0, 8)})
    S.mats.update({
        "fin": {"rough": 0.38, "relief": 0.6, "rough_var": 0.2},      # wet membrane
        "ray": {"rough": 0.5, "relief": 1.2},
        "skin": {"rough": 0.42, "relief": 1.0, "rough_var": 0.25},    # wet, glossy skin
        "gill": {"rough": 0.3, "relief": 1.4},
    })


def bake_card(S, name, parent, pts, style, slices=None, seed=7, scallop=0.32, spots=8, fray=0.05, pivot_i=None,
              ray_px=2.6, joint_px=9.0):
    """pts: [(base (y, z), tip (y, z))] in units on the yz plane (image-right = -z). Adds 1..n yz cards."""
    ys = [p[0][0] for p in pts] + [p[1][0] for p in pts]
    zs = [p[0][1] for p in pts] + [p[1][1] for p in pts]
    y_top, y_bot = max(ys) + 0.1, min(ys) - 0.1
    z_left, z_right = max(zs) + 0.1, min(zs) - 0.1
    W, H = int(math.ceil((z_left - z_right) * D)), int(math.ceil((y_top - y_bot) * D))
    to_px = lambda p: ((z_left - p[1]) * D, (y_top - p[0]) * D)
    art = fin_card(W, H, [to_px(b) for b, _ in pts], [to_px(t) for _, t in pts], scallop=scallop, seed=seed,
                   spots=spots, fray=fray, ray_px=ray_px * KP, joint_px=joint_px * KP, mem_chars=MEM, ray_chars=RAY, k=KP)
    slices = slices or [(0, len(pts) - 1)]
    names = []
    for k, (i0, i1) in enumerate(slices):
        c0 = 0 if k == 0 else int(round(to_px(pts[i0][0])[0]))
        c1 = W if k == len(slices) - 1 else int(round(to_px(pts[i1][0])[0]))
        sub = [row[c0:c1] for row in art]
        r0 = next(i for i, r in enumerate(sub) if r.strip("."))
        r1 = len(sub) - next(i for i, r in enumerate(reversed(sub)) if r.strip("."))
        sub = sub[r0:r1]
        zc = z_left - (c0 + c1) / 2 / D
        yc = y_top - (r0 + r1) / 2 / D
        pi = pivot_i[k] if pivot_i else (i0 + i1) // 2
        b = pts[pi][0]
        nm = name if len(slices) == 1 else f"{name}_{k}"
        S.card(nm, parent, "yz", sub, pivot=[0, b[0], b[1]], style=style, offset=[0, yc - b[0], zc - b[1]])
        names.append(nm)
    return names


# ---------------------------------------------------------------------------------------------- the crest
# base curve on the sagittal skull (units, head-local, from hk.head_pt): brow -> crown -> nape
CREST = [  # (y, z, height, sweep back)
    (2.22, 1.44, 0.5, 0.12), (2.5, 1.32, 0.8, 0.18), (2.78, 1.1, 1.1, 0.24), (3.0, 0.82, 1.4, 0.3),
    (3.17, 0.46, 1.7, 0.36), (3.25, 0.06, 2.0, 0.42), (3.22, -0.34, 2.25, 0.48), (3.08, -0.74, 2.45, 0.54),
    (2.84, -1.1, 2.5, 0.6), (2.5, -1.36, 2.42, 0.64), (2.08, -1.52, 2.2, 0.68), (1.62, -1.57, 1.9, 0.72),
    (1.16, -1.5, 1.5, 0.76), (0.72, -1.34, 1.05, 0.8), (0.32, -1.12, 0.6, 0.84),
]


def crest_pts():
    pts = []
    for i, (y, z, hgt, sw) in enumerate(CREST):
        p0, p1 = CREST[max(0, i - 1)], CREST[min(len(CREST) - 1, i + 1)]
        ty, tz = p1[0] - p0[0], p1[1] - p0[1]
        L = math.hypot(ty, tz) or 1
        ny, nz = -tz / L, ty / L
        if (y - 1.55) * ny + (z + 0.05) * nz < 0:
            ny, nz = -ny, -nz
        dy, dz = ny - sw * ty / L, nz - sw * tz / L
        M = math.hypot(dy, dz)
        pts.append(((y - ny * 0.22, z - nz * 0.22), (y + dy / M * hgt, z + dz / M * hgt)))
    return pts


# ---------------------------------------------------------------------------------------------- cheek gills
def rakers_art(w, h, seed):
    """Red gill filaments: a comb of tapering, lit lamellae (rows of thin vertical blades)."""
    import numpy as np
    ys, xs = np.mgrid[0:h, 0:w] + 0.5
    n = _vnoise(w, h, 4 * KP, seed)
    blade = np.abs(np.mod(xs, 3.0 * KP) - 1.5 * KP) / (1.5 * KP)          # 0 at the blade centre
    length = h * (0.62 + 0.38 * _vnoise(w, 1, 3 * KP, seed + 3)[0])
    inside = ys < length[None, :] * (1 - 0.25 * blade)
    tone = 0.75 - 0.45 * blade - 0.35 * (ys / h) + 0.15 * (n - 0.5)
    return quantise(np.clip(tone, 0, 1), inside, CHARS[:9], dither=0.4)


def _skin_pt(y_m, deg, out=0.0):
    """head_pt pushed `out` units along the skull's outward normal (horizontal)."""
    p = head_pt(y_m, deg)
    q = head_pt(y_m, deg + 2)
    tx, tz = q[0] - p[0], q[2] - p[2]
    L = math.hypot(tx, tz) or 1
    nx, nz = -tz / L, tx / L
    if nx * p[0] + nz * (p[2] - 0.1) < 0:
        nx, nz = -nx, -nz
    return [p[0] + nx * out, p[1], p[2] + nz * out]


def cheeks(S):
    S.bone("gills", None, [0, 0, 0])
    flaps = []
    # three stacked opercula behind the jaw, under the ear: each hugs the skull (lofted along its curve), hinges at
    # its front edge and lifts its trailing lip to show the red rakers beneath
    for k, (ym, a0, a1, hgt) in enumerate([(0.052, 86, 136, 0.5), (0.026, 84, 132, 0.48), (0.0, 82, 126, 0.42)]):
        name = f"gill_{k}"
        piv = _skin_pt(ym, a0, 0.06)
        S.bone(name, "gills", piv, mirror=True)
        n = 5
        rings = []
        for i in range(n):
            u = i / (n - 1)
            ang = a0 + (a1 - a0) * u
            p = _skin_pt(ym - 0.004 * u, ang, 0.05 + 0.07 * u * u)
            th = 0.12 * (1 - 0.6 * u) + 0.03
            hh = hgt * (0.82 + 0.3 * math.sin(math.pi * min(1.0, u * 1.2))) * (1 - 0.25 * u * u)
            rings.append(([p[0] - piv[0], p[1] - piv[1], p[2] - piv[2]], [th, hh]))
        S.loft(name + "_flap", name, rings, "flap", sides=6, rnd=2.4, subdiv=2, caps=(True, True))
        # gill rakers under the flap, on the skin's tangent plane
        am = (a0 + a1) / 2
        c = _skin_pt(ym - 0.006, am, 0.012)
        arc = math.radians(a1 - a0) * math.hypot(head_pt(ym, am)[0], head_pt(ym, am)[2] - 0.1)
        art = rakers_art(max(8, int(arc * 0.9 * D)), int(hgt * 0.9 * D), 20 + k)
        S.card(name + "_rakers", name, "yz", art, pivot=[c[0] - piv[0], c[1] - piv[1], c[2] - piv[2]], style="rakers",
               rot=[0, am - 90, 0])
        flaps.append(name)
    return flaps


# ---------------------------------------------------------------------------------------------- forearm fin
def forearm_pts():
    root = [(-0.3, -0.62), (-0.8, -0.67), (-1.3, -0.69), (-1.8, -0.68), (-2.3, -0.65), (-2.8, -0.6), (-3.25, -0.54)]
    hts = [1.6, 1.75, 1.7, 1.5, 1.2, 0.85, 0.5]
    pts = []
    for (y, z), h in zip(root, hts):
        dy, dz = 0.62, -1.0
        M = math.hypot(dy, dz)
        pts.append(((y, z + 0.2), (y + dy / M * h, z + dz / M * h)))
    return pts


def build():
    out = []
    sfx = "_preview" if PREVIEW else ""
    # ---- crest
    S = Spec("gill_crest" + sfx, "Gillfolk Fin Crest", "Brow-to-nape fin crest: bony cream rays with joints, a sea-glass "
             "membrane that darkens at the root and goes thin and bright at the ragged scalloped edge, dark blotches; three "
             "segments that ripple and flare.", D, 900, colors=96, bases=["lionfish", "anglerfish"])
    S.light["ground"] = -3.0
    palette(S)
    S.bone("crest", None, [0, 0, 0])
    segs = bake_card(S, "crest", "crest", crest_pts(), "fin", slices=[(0, 5), (5, 10), (10, 14)], pivot_i=[2, 7, 12],
                     seed=7, spots=10)
    # the fleshy root ridge the rays grow out of (skin, mottled, wet)
    rr = []
    for i, (y, z, hgt, sw) in enumerate(CREST):
        p0, p1 = CREST[max(0, i - 1)], CREST[min(len(CREST) - 1, i + 1)]
        ty, tz = p1[0] - p0[0], p1[1] - p0[1]
        L = math.hypot(ty, tz) or 1
        ny, nz = -tz / L, ty / L
        if (y - 1.55) * ny + (z + 0.05) * nz < 0:
            ny, nz = -ny, -nz
        u = i / (len(CREST) - 1)
        w = 0.16 + 0.34 * math.sin(math.pi * (0.08 + 0.84 * u))
        rr.append(([0, y - ny * 0.02, z - nz * 0.02], [w, 0.12 + 0.16 * math.sin(math.pi * u)]))
    S.loft("crest_root", "crest", rr, "flap", sides=7, rnd=2.2, subdiv=2, caps=(True, True))
    S.clip("idle", 3.2, [
        {"parts": segs, "wave": {"axis": "x", "amp": 2.0, "cycles": 1, "lag": 0.18, "growth": 1.25}},
        {"parts": segs, "channel": "scale", "wave": {"amp": [0, 0.035, 0.02], "cycles": 2, "lag": 0.12}},
    ])
    S.clip("flare", 1.6, [
        {"part": segs[0], "axis": "x", "keys": [[0, 0], [0.18, -9, "out_back"], [1.2, -8], [1.6, 0]]},
        {"part": segs[1], "channel": "scale", "keys": [[0, [0, 0, 0]], [0.2, [0, 0.2, 0.08], "out_back"], [1.2, [0, 0.18, 0.06]], [1.6, [0, 0, 0]]]},
        {"part": segs[2], "axis": "x", "keys": [[0, 0], [0.22, 10, "out_back"], [1.2, 9], [1.6, 0]]},
        {"part": segs[2], "channel": "scale", "keys": [[0, [0, 0, 0]], [0.22, [0, 0.16, 0.1], "out_back"], [1.2, [0, 0.14, 0.08]], [1.6, [0, 0, 0]]]},
    ], loop=False)
    S.clip("fold", 0.6, [{"parts": segs, "channel": "scale", "keys": [[0, [0, 0, 0]], [0.4, [0, -0.45, -0.2], "out"], [0.6, [0, -0.45, -0.2]]]}],
           loop=False)
    if PREVIEW:
        proxy_head(S)
    out.append(S.save())

    # ---- cheek gills
    S = Spec("gill_cheeks" + sfx, "Gillfolk Cheek Gills", "Three stacked opercula per cheek (wet mottled skin with a pale "
             "lip) that breathe open over combs of red gill rakers.", D, 1400, colors=96, bases=["lionfish", "anglerfish"])
    S.light["ground"] = -3.0
    palette(S)
    flaps = cheeks(S)
    S.clip("idle", 3.0, [{"parts": flaps, "wave": {"axis": "y", "amp": -6, "cycles": 1, "lag": 0.1, "bias": -3}}])
    S.clip("gasp", 0.9, [{"parts": flaps, "axis": "y", "keys": [[0, 0], [0.15, -24, "out_back"], [0.45, -18], [0.9, 0]]}],
           loop=False)
    if PREVIEW:
        proxy_head(S)
    out.append(S.save())

    # ---- forearm fin
    S = Spec("gill_forearm_fin" + sfx, "Gillfolk Forearm Fin", "A swept ray fin on the back (ulnar side) of the forearm; one "
             "card symmetric across x, worn on farmL and farmR.", D, 60, colors=64, bases=["lionfish"])
    S.light["ground"] = -6.0
    palette(S)
    bake_card(S, "fin", None, forearm_pts(), "fin", seed=11, spots=4, fray=0.04)
    S.clip("idle", 2.6, [{"part": "fin", "axis": "x", "osc": {"amp": 2.5, "cycles": 1}},
                         {"part": "fin", "channel": "scale", "osc": {"amp": [0, 0.03, 0.05], "cycles": 2}}])
    S.clip("flare", 1.2, [{"part": "fin", "axis": "x", "keys": [[0, 0], [0.18, -12, "out_back"], [0.9, -10], [1.2, 0]]},
                          {"part": "fin", "channel": "scale", "keys": [[0, [0, 0, 0]], [0.18, [0, 0.12, 0.16], "out_back"], [0.9, [0, 0.1, 0.12]], [1.2, [0, 0, 0]]]}],
           loop=False)
    if PREVIEW:
        S.loft("proxy_arm", None, [([0, 0.3, 0], [1.2, 1.2]), ([0, -2.0, -0.05], [1.0, 1.05]), ([0, -4.0, 0], [0.8, 0.85])],
               None, sides=8, rnd=2.2, subdiv=0, paint={"ramp": "skin", "tone": 6})
    out.append(S.save())
    return out


if __name__ == "__main__":
    for p in build():
        print(p)
