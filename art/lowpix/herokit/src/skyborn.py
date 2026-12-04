"""Skyborn feathered wing (the left one; raceparts.ts hangs a mirrored copy on the other side, sharing the atlas).

Kitbashed from the owner's `voltwing_wyvern` (the wing skeleton: a root joint on the back, humerus -> forearm -> hand
chain, membrane cards hung on the segments, flap = root + forearm oscillation) and `duskmoth_griffin` (the
feathered wing root loft, layered wing cards), re-built as a real bird wing: ten primaries on the hand, ten
secondaries on the forearm, tertials and scapulars on the humerus, greater / median / primary coverts and the alula
layered dorsally over the flight-feather bases, under-wing coverts below, a feathered leading edge.

Rest pose = the wing spread flat in the body's coronal plane (bones along +X, feathers trailing toward -Y). Clips:
  folded  wing folded against the back the way a bird folds it (humerus down, forearm up, hand down; every
          feather turned on its root so the flight feathers stack in a hanging fan), wrist peeking over the shoulder
  open    spread, held (crossfade from folded opens it)
  flap    a full wing-beat cycle (downstroke spread, upstroke half-folded)
  glide   spread with the tips flexing on the air

Origin = the rig's chest joint, +Y up, +Z front, +X the character's left. 16 units = 1 m.

    python art/lowpix/herokit/src/skyborn.py [--preview]  ->  art/lowpix/herokit/sky_wings.json
"""
import math
import random
import sys

import numpy as np

from hk import Spec, chars_key, quantise, _vnoise, BAYER4
from beast import card_rot, nrm, R3, fur_op, fine_brush

PREVIEW = "--preview" in sys.argv
D = 44.0
Z3 = np.array([0, 0, 1.0])

QUILL = "abcdefghij"   # cream feather ramp, dark..light
TIP = "ABCDEFGH"       # slate tip ramp, dark..light


def flight_art(w, h, seed=1, lead=0.36, tip="round", emarg=0.0, band=0.3, curve=0.0, barb_px=2.6, base=0.64, splits=3):
    """A flight / covert feather texel by texel: root at the bottom row, tip at the top (cards: image-up = root -> tip).
    Asymmetric vanes (narrow leading vane on the left), a pale rachis, barbs sweeping toward the tip, a few splits
    between barbs, a downy root, emarginated outer primaries, and a darker tip band that frays in along the barbs.
    Chars: QUILL (cream, dark..light) and TIP (slate, dark..light)."""
    rng = np.random.default_rng(seed)
    ys, xs = np.mgrid[0:h, 0:w] + 0.5
    v = 1 - ys / h
    cx = w * lead + curve * v ** 2 * w * 0.22
    if tip == "round":
        prof = np.sqrt(np.clip(1 - np.clip((v - 0.8) / 0.2, 0, None) ** 2, 0, 1))
    else:
        prof = np.clip(1 - np.clip((v - 0.58) / 0.42, 0, None) ** 1.35, 0, 1)
    rootk = np.clip((v - 0.015) / 0.1, 0, 1) ** 0.6
    lw = (w * lead - 1.0) * prof * rootk
    if emarg > 0:
        lw = lw * (1 - emarg * np.clip((v - 0.56) / 0.07, 0, 1))
    rw = (w * (1 - lead) - 1.0) * prof * rootk
    dx = xs - cx
    mask = (dx >= -lw) & (dx <= rw) & (prof > 0.02)
    u = np.where(dx < 0, -dx / np.maximum(lw, 1e-3), dx / np.maximum(rw, 1e-3))
    lead_side = dx < 0
    n1 = _vnoise(w, h, max(3.0, w / 3.5), seed)
    n2 = _vnoise(w, h, max(2.0, w / 9), seed + 7)
    barb = np.sin((ys + np.abs(dx) * 1.05) * (2 * np.pi / barb_px) + n2 * 3.0)
    tone = base + 0.12 * (1 - np.clip(u, 0, 1)) ** 0.7 - 0.14 * np.clip(u, 0, 1) ** 4
    tone += np.where(lead_side, -0.07, 0.03)
    tone += 0.05 * barb * (u > 0.08)
    tone += 0.09 * (n1 - 0.5)
    tone -= 0.3 * np.clip(1 - v / 0.2, 0, 1)                       # shaded downy root (under the coverts)
    for _ in range(splits):                                         # separations between barbs
        y0 = rng.uniform(0.3, 0.88) * h
        sd = rng.choice([-1.0, 1.0])
        slit = (np.abs((ys - y0) + np.abs(dx) * 1.05) < 0.75) & (u > rng.uniform(0.35, 0.7)) & (np.sign(dx) == sd)
        mask &= ~slit
    shaft = (np.abs(dx) < 0.55 + 0.9 * (1 - v)) & (v < 0.96)
    tone = np.where(shaft, 0.9 - 0.12 * v, tone)
    # dark tip band, fraying in along the barbs (ordered dither across the boundary)
    if band > 0:
        tb = (v - (1 - band)) / 0.1 + 1.1 * (n2 - 0.5) + 0.35 * barb
        thr = BAYER4[np.arange(h)[:, None] % 4, np.arange(w)[None, :] % 4] * 1.6 - 0.3
        tipm = (tb > thr) & ~shaft
    else:
        tipm = np.zeros((h, w), bool)
    cream = quantise(np.clip(tone, 0, 1), mask, QUILL, dither=0.35)
    dark = quantise(np.clip(tone * 0.95 + 0.02, 0, 1), mask, TIP, dither=0.35)
    rows = []
    for y in range(h):
        rows.append("".join(dark[y][x] if tipm[y, x] else cream[y][x] for x in range(w)))
    return rows


def feather(S, name, parent, root, ang, L, W, style="feather", **art):
    """An xy feather card rooted at `root` (parent frame) pointing at in-plane angle `ang` (degrees from +X toward +Y)."""
    d = np.array([math.cos(math.radians(ang)), math.sin(math.radians(ang)), 0.0])
    a = flight_art(max(6, int(W * D)), max(8, int(L * D)), **art)
    S.card(name, parent, "xy", a, pivot=R3(root), style=style, offset=[0, round(L / 2, 3), 0], rot=card_rot("xy", d, Z3))
    return name


def build():
    S = Spec("sky_wings" + ("_preview" if PREVIEW else ""), "Skyborn Feathered Wing",
             "A big pale skyborn wing (the left; the right is its mirror): cream flight feathers with slate tips, "
             "layered coverts, a feathered leading edge, folding flat against the back like a bird's.",
             D, 3000, colors=96, bases=["voltwing_wyvern", "duskmoth_griffin"])
    S.light = {"dir": [-0.4, 1.0, -0.7], "strength": 0.9, "gradient": 0.25, "ao": 0.6, "ao_height": 3.0}
    S.normal_strength = 2.0
    S.render = {"background": "#26302c", "hero": [200, 18], "shadow": 0.3}
    S.ramp("quill", ["#2e2925", "#4b443c", "#675e53", "#83796c", "#9e9486", "#b6ac9d", "#cac1b2", "#dbd4c6", "#e9e3d7", "#f5f1e9"])
    S.ramp("tip", ["#14171f", "#1d222d", "#272e3d", "#323b4f", "#3e4962", "#4c5875", "#5d6a88", "#73809c"])
    S.style("feather", {"ramp": "quill", "tone": 6, "light": 0.0, "brush": {"off": True}, "dither": 0, "rim": {"light": 0, "dark": 0},
                        "art_key": {**chars_key(QUILL, "quill", 0, 9), **chars_key(TIP, "tip", 0, 7)}})
    S.style("edge", {"ramp": "quill", "tone": 6.6, "light": 0.45, "brush": fine_brush(["quill"]),
                     "rim": {"light": 1, "dark": 1, "light_shift": 1.0, "dark_shift": -1.0},
                     "layers": [fur_op([0, -1, 0], [0.16, 0.12], flow_cap=[1, 0, 0], length=2.2, taper=0.5, point=1.6, curl=0.1,
                                       gradient=1.2, edge=0.45, side=0.3, outline=-0.6, strands=0.35, jitter=0.3, under=-1.2,
                                       shadow=-0.8, tip_shift=0.7),
                                {"id": "mottle", "op": "noise", "scale": 0.8, "amount": 0.5}]})
    S.mats.update({"quill": {"rough": 0.72, "relief": 0.55, "rough_var": 0.12}, "tip": {"rough": 0.62, "relief": 0.5, "rough_var": 0.1}})
    rnd = random.Random(5)

    # ---- skeleton: root on the shoulder blade (tuck / flap sweep), in-plane arm joint, elbow, wrist
    S.bone("wing_root", None, [1.15, 2.6, -2.3])
    S.bone("wing_arm", "wing_root", [0, 0, 0])
    S.bone("elbow", "wing_arm", [4.6, 0, -0.1])
    S.bone("wrist", "elbow", [6.6, 0, 0.15])
    # feathered leading edge (lesser + marginal coverts) over the bones: size = [thickness (z), depth (y)]
    S.loft("humerus", "wing_arm", [([-0.5, -0.15, 0], [1.1, 1.7]), ([1.4, -0.05, 0], [0.95, 1.55]), ([3.2, 0, 0], [0.8, 1.32]),
                                   ([4.9, -0.05, 0], [0.62, 1.08])], "edge", sides=8, rnd=2.2, subdiv=1, caps=(True, True))
    S.loft("forearm", "elbow", [([-0.25, 0, 0], [0.6, 1.04]), ([2.4, 0.04, 0], [0.52, 0.92]), ([4.8, 0, 0], [0.46, 0.8]),
                                ([6.85, -0.02, 0], [0.4, 0.7])], "edge", sides=8, rnd=2.2, subdiv=1, caps=(True, True))
    S.loft("hand", "wrist", [([-0.25, 0, 0], [0.42, 0.72]), ([1.9, 0, 0], [0.36, 0.6]), ([3.9, -0.05, 0], [0.26, 0.42]),
                             ([5.25, -0.1, 0], [0.1, 0.14])], "edge", sides=8, rnd=2.2, subdiv=1, caps=(True, True))

    # folded pose: in-plane world angles of the bones (humerus down, forearm up, hand down) and of the feathers
    B_FOLD = {"wing_arm": -88.0, "elbow": 80.0, "wrist": -85.0}
    fold = []   # (part, z rotation that turns the feather from its spread angle to its folded one)

    def add(name, bone, root, ang, L, W, target, **art):
        feather(S, name, bone, root, ang, L, W, **art)
        fold.append((name, round(target - (B_FOLD[bone] + ang), 2)))

    # primaries on the hand: P1 (inner, at the wrist) .. P10 (outer, at the tip); inner ones lie on top dorsally (-Z)
    for i in range(1, 11):
        q = (i - 1) / 9
        ang = -84 + 78 * q ** 0.95
        L = [7.6, 7.9, 8.2, 8.6, 9.0, 9.4, 9.8, 10.0, 9.6, 8.6][i - 1]
        W = 1.85 - 0.35 * q
        add(f"primary_{i}", "wrist", [0.3 + 4.6 * q, -0.15, 0.04 + 0.009 * i], ang, L, W, -86 - (10 - i) * 0.6,
            seed=300 + i, lead=0.38 - 0.13 * q, tip="round" if i < 8 else "point", emarg=0.32 if i >= 7 else 0.0,
            band=0.36 - 0.06 * (1 - q), curve=0.25 + 0.3 * q, splits=2 + i % 3)
    # secondaries on the forearm: S1 (at the wrist) .. S10 (at the elbow)
    for j in range(1, 11):
        q = (j - 1) / 9
        ang = -95 - 11 * q
        add(f"secondary_{j}", "elbow", [6.3 - 5.8 * q, -0.1, -0.02 - 0.008 * j], ang, 7.2 - 0.6 * q, 2.0, -84 - 16 * q + rnd.uniform(-1.5, 1.5),
            seed=400 + j, lead=0.42, tip="round", band=0.24, curve=-0.1, splits=2 + j % 2)
    # tertials + scapulars on the humerus, falling over the inner secondaries
    for k in range(1, 4):
        add(f"tertial_{k}", "wing_arm", [4.4 - 0.85 * k, -0.25, -0.1 - 0.02 * k], -108 - 6 * k, 6.6 - 0.45 * k, 2.25, -95 - k,
            seed=500 + k, lead=0.46, tip="round", band=0.16, curve=-0.2, splits=2)
    for k in range(5):
        add(f"scapular_{k}", "wing_arm", [0.2 + 0.6 * k, -0.15, -0.28 - 0.015 * k], -112 + 2 * k, 4.2 - 0.12 * k, 1.9, -96,
            seed=520 + k, lead=0.45, tip="round", band=0.0, base=0.7, splits=1)
    for k in range(5):
        add(f"humeral_covert_{k}", "wing_arm", [0.8 + 0.8 * k, -0.42, -0.2], -100, 2.6, 1.6, -93,
            seed=540 + k, lead=0.46, band=0.0, base=0.72, splits=1)
    # greater + median coverts over the secondaries, primary coverts over the primaries, under-wing coverts below
    for j in range(8):
        q = j / 7
        add(f"greater_covert_{j}", "elbow", [6.2 - 5.6 * q, -0.42, -0.13], -96 - 6 * q, 3.3, 1.7, -92,
            seed=600 + j, lead=0.44, band=0.22, base=0.7, splits=1)   # slate wing-bar
        add(f"under_covert_{j}", "elbow", [6.0 - 5.4 * q, -0.3, 0.15], -95 - 4 * q, 2.6, 1.6, -92,
            seed=640 + j, lead=0.46, band=0.0, base=0.6, splits=1)
    for j in range(9):
        q = j / 8
        add(f"median_covert_{j}", "elbow", [6.0 - 5.6 * q, -0.32, -0.21], -97 - 5 * q, 2.1, 1.45, -92,
            seed=620 + j, lead=0.46, band=0.0, base=0.74, splits=0)
    for i in range(5):
        q = i / 4
        ang = -78 + 62 * q + 5
        add(f"primary_covert_{i}", "wrist", [0.4 + 3.8 * q, -0.32, -0.03], ang, 3.6 - 0.3 * q, 1.5, -87,
            seed=660 + i, lead=0.4, band=0.34, base=0.66, splits=1)
    for k, (ang, L) in enumerate(((10, 2.4), (4, 2.0), (-3, 1.6))):
        add(f"alula_{k}", "wrist", [0.2, 0.12, -0.06 - 0.01 * k], ang, L, 0.62, -84,
            seed=680 + k, lead=0.3, tip="point", band=0.4, splits=0)

    if PREVIEW:
        S.ramp("proxy", ["#2a2522", "#3b3430", "#4f4741", "#655b53"])
        S.style("proxy", {"ramp": "proxy", "tone": 2, "light": 0.8})
        S.loft("proxy_torso", None, [([0, -3.5, -0.2], [5.2, 3.4]), ([0, 0, -0.1], [5.8, 3.9]), ([0, 3.4, -0.2], [6.6, 3.6]),
                                     ([0, 4.4, -0.2], [2.4, 2.2])], "proxy", sides=10, rnd=2.4, subdiv=1)

    # ---- clips. lowpix drops channels that hold still (it assumes they equal the rest pose), so every held pose
    # breathes a little: held() adds a slow sub-degree sway, which also keeps the folded wing alive.
    def held(val, length, k=0, amp=0.35, axis=0):
        v0 = list(val)
        v1 = list(val)
        v1[axis] += amp
        ph = (k * 0.37) % 1.0
        return [[0, v0], [length * (0.25 + 0.5 * ph), v1], [length, v0]]

    prim = [f"primary_{i}" for i in range(10, 0, -1)]
    sec = [f"secondary_{j}" for j in range(1, 11)]
    folded_tracks = [
        {"part": "wing_root", "keys": held([14, 22, 0], 4.0, amp=0.6)},
        {"part": "wing_arm", "keys": held([0, 0, B_FOLD["wing_arm"]], 4.0, amp=1.2, axis=2)},
        {"part": "elbow", "keys": held([0, 0, B_FOLD["elbow"] - B_FOLD["wing_arm"]], 4.0, 1, amp=-0.8, axis=2)},
        {"part": "wrist", "keys": held([0, 0, B_FOLD["wrist"] - B_FOLD["elbow"]], 4.0, 2, amp=0.8, axis=2)},
    ] + [{"part": n, "keys": held([0, 0, r], 4.0, k + 3)} for k, (n, r) in enumerate(fold)]
    S.clip("folded", 4.0, folded_tracks)
    S.clip("open", 3.0, [
        {"part": "wing_root", "keys": held([0, 10, 0], 3.0, amp=0.8, axis=1)},
        {"part": "wing_arm", "keys": [[0, [0, 0, 10]], [1.5, [0, 0, 12]], [3.0, [0, 0, 10]]]},
        {"part": "elbow", "keys": held([0, 0, -5], 3.0, 1, amp=-1.0, axis=2)},
        {"part": "wrist", "keys": [[0, [0, 0, 4]], [1.5, [0, 0, 5.5]], [3.0, [0, 0, 4]]]},
        {"parts": prim, "wave": {"axis": "x", "amp": 2.0, "cycles": 1, "lag": 0.05}},
    ])
    # wing-beat: downstroke spread and swept forward, upstroke half-folded (elbow + wrist flex), tips trailing
    S.clip("flap", 1.0, [
        {"part": "wing_root", "keys": [[0, [0, 18, 0]], [0.45, [0, -8, 0], "smooth"], [1.0, [0, 18, 0], "smooth"]]},
        {"part": "wing_arm", "keys": [[0, [0, 0, 52]], [0.45, [0, 0, -34], "in_out"], [1.0, [0, 0, 52], "in_out"]]},
        {"part": "elbow", "keys": [[0, [0, 0, -24]], [0.2, [0, 0, -2]], [0.45, [0, 0, 0]], [0.75, [0, 0, -30]], [1.0, [0, 0, -24]]]},
        {"part": "wrist", "keys": [[0, [0, 0, 26]], [0.2, [0, 0, 8]], [0.45, [0, 0, -6]], [0.75, [0, 0, 34]], [1.0, [0, 0, 26]]]},
        {"parts": prim, "wave": {"axis": "x", "amp": 9, "cycles": 1, "lag": 0.03, "phase": 0.3}},
        {"parts": sec, "wave": {"axis": "x", "amp": 5, "cycles": 1, "lag": 0.02, "phase": 0.35}},
    ])
    S.clip("glide", 3.2, [
        {"part": "wing_root", "keys": held([0, 6, 0], 3.2, amp=0.8, axis=1)},
        {"part": "wing_arm", "keys": [[0, [0, 0, 6]], [1.6, [0, 0, 9]], [3.2, [0, 0, 6]]]},
        {"part": "elbow", "keys": [[0, [0, 0, -3]], [1.6, [0, 0, -5]], [3.2, [0, 0, -3]]]},
        {"part": "wrist", "keys": [[0, [0, 0, 7]], [1.6, [0, 0, 11]], [3.2, [0, 0, 7]]]},
        {"parts": prim, "wave": {"axis": "x", "amp": 4, "cycles": 2, "lag": 0.06}},
        {"parts": sec, "wave": {"axis": "x", "amp": 2, "cycles": 2, "lag": 0.05}},
    ])
    return S.save()


if __name__ == "__main__":
    print(build())
