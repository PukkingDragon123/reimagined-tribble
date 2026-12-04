"""Gillfolk race parts: brow-to-nape fin crest, cheek gill flaps, forearm fins.

Kitbashed from the lionfish (ray-fin card construction, membrane/ray/tip art key, veil + cream ramps, flutter clips)
and the anglerfish (abyss/milk ramps for the deep-water membrane, gill-slit flaps). Authored on the human rig:
crest + cheeks on the `head` joint, fins on `farmL` / `farmR` (same GLB, the card is symmetric across x).

    python art/lowpix/herokit/src/gillfolk.py [--preview]
"""
import sys
from hk import Spec, ray_fin, head_pt, proxy_head, ramp_of, U

D = 8  # 128 texels / m: the human page's density (humanModel.ts PAGE regions)
PREVIEW = "--preview" in sys.argv


def palette(S):
    # membrane: anglerfish 'abyss' blues carried up into the lionfish's pale veil (hue-shifted toward aqua)
    S.ramp("fin", ["#0c1a24", "#13293a", "#1b3d4c", "#255461", "#336e74", "#468a85", "#61a597", "#86c1ad", "#b3dbc8", "#dff1e3"])
    S.ramp("ray", ramp_of("lionfish", "cream"))  # bony rays: the lionfish's cream bands
    S.ramp("rayd", ["#1a1416", "#2e2427", "#47373a", "#634e4c"])
    S.ramp("gill", ["#2a070d", "#4a0e16", "#73171f", "#9c2629", "#c4423a", "#e2715a", "#f4a183"])
    S.ramp("skin", ["#0f2027", "#183440", "#22495a", "#2f6072", "#3f7889", "#5592a0", "#73adb6", "#9ccacd"])
    S.style("fin", {"ramp": "fin", "tone": 6.0, "light": 0.15, "brush": {"off": True}, "dither": 0,
                    "rim": {"light": 0, "dark": 0},
                    "art_key": {"m": "fin:6", "n": "fin:4", "e": "fin:8", "r": "ray:4", "j": "rayd:2", "t": "ray:6",
                                "s": "fin:3", "x": "fin:5"}})
    S.style("flap", {"ramp": "skin", "tone": 4.6, "dither": 0,
                     "rim": {"light": 1, "dark": 1, "light_shift": 0.8, "dark_shift": -1.0},
                     "layers": [{"id": "mottle", "op": "noise", "scale": 0.5, "amount": 0.45},
                                {"id": "freckle", "op": "spots", "count": 5, "radius": [0.05, 0.09], "shift": -1.2},
                                {"id": "edge", "op": "band", "axis": "z", "from": -1.0, "to": -0.55, "shift": 0.9,
                                 "faces": ["sides", "top"]},
                                {"id": "gloss", "op": "gloss", "post": True, "dash": True, "length": 2, "inset": 1,
                                 "density": 0.4, "shift": 1.4}]})
    S.style("rakers", {"ramp": "gill", "tone": 3, "light": 0.1, "brush": {"off": True}, "dither": 0,
                       "rim": {"light": 0, "dark": 0}, "art_key": {"g": "gill:3", "G": "gill:5", "d": "gill:1", "k": "gill:0"}})


# ---------------------------------------------------------------------------------------------- the crest
# base curve on the sagittal skull (units, head-local): brow -> crown -> nape; outward heights; ray sweep back
CREST = [  # (y, z, height, sweep)
    (2.25, 1.42, 0.55, 0.15),
    (2.62, 1.22, 0.95, 0.22),
    (2.92, 0.92, 1.35, 0.3),
    (3.14, 0.48, 1.75, 0.38),
    (3.24, -0.02, 2.1, 0.46),
    (3.16, -0.52, 2.35, 0.55),
    (2.92, -0.98, 2.45, 0.62),
    (2.55, -1.32, 2.3, 0.66),
    (2.05, -1.52, 2.0, 0.7),
    (1.5, -1.56, 1.6, 0.74),
    (0.95, -1.46, 1.15, 0.78),
    (0.45, -1.22, 0.65, 0.8),
]


def crest(S):
    import math
    # outward normal of the base curve (in the yz plane, pointing away from the skull centre ~ (y 1.6, z -0.05))
    pts = []
    for i, (y, z, hgt, sw) in enumerate(CREST):
        p0 = CREST[max(0, i - 1)]
        p1 = CREST[min(len(CREST) - 1, i + 1)]
        ty, tz = p1[0] - p0[0], p1[1] - p0[1]
        L = math.hypot(ty, tz) or 1
        ny, nz = -tz / L, ty / L   # rotate the tangent (front -> back) by -90 deg: outward
        if (y - 1.55) * ny + (z + 0.05) * nz < 0:
            ny, nz = -ny, -nz
        # sweep the rays back: blend the normal toward -tangent (toward the nape)
        dy, dz = ny - sw * ty / L, nz - sw * tz / L
        M = math.hypot(dy, dz)
        tip = (y + dy / M * hgt, z + dz / M * hgt)
        # base sunk a little into the skull so the crest grows out of it
        base = (y - ny * 0.18, z - nz * 0.18)
        pts.append((base, tip))
    ys = [p[0][0] for p in pts] + [p[1][0] for p in pts]
    zs = [p[0][1] for p in pts] + [p[1][1] for p in pts]
    y_top, y_bot = max(ys) + 0.2, min(ys) - 0.2
    z_left, z_right = max(zs) + 0.2, min(zs) - 0.2   # image-right = -z (card in the yz plane faces +x)
    W, H = int(math.ceil((z_left - z_right) * D)), int(math.ceil((y_top - y_bot) * D))
    to_px = lambda p: ((z_left - p[1]) * D, (y_top - p[0]) * D)
    base = [to_px(b) for b, _ in pts]
    tips = [to_px(t) for _, t in pts]
    art = ray_fin(W, H, base, tips, scallop=0.34, joint=3, spots=10, seed=7, ray_w=1, frayed=0.06)
    # slice into three segments (brow, crown, nape) that pivot on their base: flare / ripple clips
    cuts = [0, int(to_px(pts[4][0])[0]) + 1, int(to_px(pts[8][0])[0]) + 1, W]
    piv_i = [1, 5, 9]
    names = []
    for k in range(3):
        c0, c1 = cuts[k], cuts[k + 1]
        sub = [row[c0:c1] for row in art]
        # trim empty rows top/bottom to save atlas space
        r0 = next(i for i, r in enumerate(sub) if r.strip("."))
        r1 = len(sub) - next(i for i, r in enumerate(reversed(sub)) if r.strip("."))
        sub = sub[r0:r1]
        zc = z_left - (c0 + c1) / 2 / D
        yc = y_top - (r0 + r1) / 2 / D
        b = pts[piv_i[k]][0]
        name = ["crest_brow", "crest_crown", "crest_nape"][k]
        S.card(name, "crest", "yz", sub, pivot=[0, b[0], b[1]], style="fin", offset=[0, yc - b[0], zc - b[1]])
        names.append(name)
    return names


# ---------------------------------------------------------------------------------------------- cheek gills
RAKERS = [
    "kd.dk.dk.dk.d",
    "dgdgdgdGdgdgd",
    "gGgGgGgGgGgGg",
    "GgGgGgGgGgGg.",
    "gdgdgdgdgdg..",
    "d.d.d.d.d....",
]


def cheeks(S):
    # three stacked opercula on each side of the jaw, opening at the trailing edge over red gill rakers
    S.bone("gills", None, [0, 0, 0])
    side = head_pt(0.02, 100)   # jaw side, below the ear
    flaps = []
    for k, (dy, dz, ln, yaw, pitch) in enumerate([(0.95, 0.15, 1.2, 14, 8), (0.55, -0.05, 1.12, 18, 4), (0.15, -0.22, 0.98, 22, 0)]):
        y = dy
        x = head_pt(y / (0.955 * U), 100)[0] + 0.04
        z = dz
        name = f"gill_{k}"
        # a hinge bone at the flap's leading edge so the breathing clip swings the trailing edge out
        S.bone(name, "gills", [x, y, z + 0.45], rot=[pitch, 0, -6], mirror=True)
        S.loft(name + "_flap", name, [([0.0, 0.05, 0.1], [0.14, 0.34]), ([0.08, 0.0, -0.4], [0.16, 0.42]),
                                     ([0.2, -0.06, -ln + 0.05], [0.12, 0.3]), ([0.24, -0.08, -ln - 0.08], [0.05, 0.12])],
               "flap", sides=4, rnd=2.0, subdiv=1, caps=(True, True), rot=[0, -yaw, 0])
        S.card(name + "_rakers", name, "yz", RAKERS, pivot=[-0.03, -0.05, -ln * 0.55], style="rakers", rot=[0, -yaw * 0.6, 0])
        flaps.append(name)
    return flaps


# ---------------------------------------------------------------------------------------------- forearm fin
def forearm_fin(S):
    import math
    # forearm (farm joint at the elbow, hand at y = -0.25 m): root along the back (ulnar) side, rays swept to the elbow
    root = [(-0.45, -0.62), (-1.05, -0.66), (-1.65, -0.66), (-2.25, -0.62), (-2.8, -0.56), (-3.3, -0.5)]
    hts = [1.65, 1.7, 1.5, 1.2, 0.85, 0.5]
    sweep = 0.55
    pts = []
    for (y, z), h in zip(root, hts):
        dy, dz = sweep, -1.0
        M = math.hypot(dy, dz)
        pts.append(((y, z + 0.18), (y + dy / M * h, z + dz / M * h)))
    ys = [p[0][0] for p in pts] + [p[1][0] for p in pts]
    zs = [p[0][1] for p in pts] + [p[1][1] for p in pts]
    y_top, y_bot = max(ys) + 0.15, min(ys) - 0.15
    z_left, z_right = max(zs) + 0.15, min(zs) - 0.15
    W, H = int(math.ceil((z_left - z_right) * D)), int(math.ceil((y_top - y_bot) * D))
    to_px = lambda p: ((z_left - p[1]) * D, (y_top - p[0]) * D)
    art = ray_fin(W, H, [to_px(b) for b, _ in pts], [to_px(t) for _, t in pts], scallop=0.4, joint=3, spots=4, seed=11,
                  frayed=0.05)
    zc, yc = z_left - W / 2 / D, y_top - H / 2 / D
    S.card("fin", None, "yz", art, pivot=[0, -0.5, -0.5], style="fin", offset=[0, yc + 0.5, zc + 0.5])


def build():
    out = []
    # ---- crest
    S = Spec("gill_crest", "Gillfolk Fin Crest", "Brow-to-nape fin crest for the gillfolk: bony cream rays, an aqua "
             "membrane darkening at the root, scalloped ragged edge, three segments that ripple and flare.",
             D, 300, bases=["lionfish", "anglerfish"])
    S.light["ground"] = -3.0
    palette(S)
    S.bone("crest", None, [0, 0, 0])
    segs = crest(S)
    S.clip("idle", 3.2, [
        {"parts": segs, "wave": {"axis": "x", "amp": 2.5, "cycles": 1, "lag": 0.18, "growth": 1.2}},
        {"parts": segs, "channel": "scale", "wave": {"amp": [0, 0.04, 0.02], "cycles": 2, "lag": 0.12}},
    ])
    S.clip("flare", 1.6, [
        {"part": "crest_brow", "axis": "x", "keys": [[0, 0], [0.18, -9, "out_back"], [1.2, -8], [1.6, 0]]},
        {"part": "crest_crown", "channel": "scale", "keys": [[0, [0, 0, 0]], [0.2, [0, 0.22, 0.08], "out_back"], [1.2, [0, 0.2, 0.06]], [1.6, [0, 0, 0]]]},
        {"part": "crest_nape", "axis": "x", "keys": [[0, 0], [0.22, 10, "out_back"], [1.2, 9], [1.6, 0]]},
        {"part": "crest_nape", "channel": "scale", "keys": [[0, [0, 0, 0]], [0.22, [0, 0.16, 0.1], "out_back"], [1.2, [0, 0.14, 0.08]], [1.6, [0, 0, 0]]]},
    ], loop=False)
    S.clip("fold", 0.6, [
        {"parts": segs, "channel": "scale", "keys": [[0, [0, 0, 0]], [0.4, [0, -0.45, -0.2], "out"], [0.6, [0, -0.45, -0.2]]]},
    ], loop=False)
    if PREVIEW:
        proxy_head(S)
        S.slug += "_preview"
    out.append(S.save())

    # ---- cheek gills
    S = Spec("gill_cheeks", "Gillfolk Cheek Gills", "Three stacked opercula on each cheek (skin-toned, mottled, glossy) "
             "that breathe open over rows of red gill rakers.", D, 300, bases=["lionfish", "anglerfish"])
    S.light["ground"] = -3.0
    palette(S)
    flaps = cheeks(S)
    S.clip("idle", 3.0, [
        {"parts": flaps, "wave": {"axis": "y", "amp": -7, "cycles": 1, "lag": 0.1, "bias": -4}},
    ])
    S.clip("gasp", 0.9, [
        {"parts": flaps, "axis": "y", "keys": [[0, 0], [0.15, -26, "out_back"], [0.45, -20], [0.9, 0]]},
    ], loop=False)
    if PREVIEW:
        proxy_head(S)
        S.slug += "_preview"
    out.append(S.save())

    # ---- forearm fin
    S = Spec("gill_forearm_fin", "Gillfolk Forearm Fin", "A swept ray fin on the back of each forearm; one card, "
             "symmetric across x, worn on farmL and farmR.", D, 60, bases=["lionfish"])
    S.light["ground"] = -6.0
    palette(S)
    forearm_fin(S)
    S.clip("idle", 2.6, [{"part": "fin", "axis": "x", "osc": {"amp": 3, "cycles": 1}},
                         {"part": "fin", "channel": "scale", "osc": {"amp": [0, 0.03, 0.05], "cycles": 2}}])
    S.clip("flare", 1.2, [{"part": "fin", "axis": "x", "keys": [[0, 0], [0.18, -12, "out_back"], [0.9, -10], [1.2, 0]]},
                          {"part": "fin", "channel": "scale", "keys": [[0, [0, 0, 0]], [0.18, [0, 0.12, 0.16], "out_back"], [0.9, [0, 0.1, 0.12]], [1.2, [0, 0, 0]]]}],
           loop=False)
    if PREVIEW:
        S.loft("proxy_arm", None, [([0, 0.3, 0], [1.2, 1.2]), ([0, -2.0, -0.05], [1.0, 1.05]), ([0, -4.0, 0], [0.8, 0.85])],
               None, sides=8, rnd=2.2, subdiv=0, paint={"ramp": "skin", "tone": 4})
        S.slug += "_preview"
    out.append(S.save())
    return out


if __name__ == "__main__":
    for p in build():
        print(p)
