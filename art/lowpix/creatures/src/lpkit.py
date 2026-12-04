"""SALTCROWN bestiary kit: helpers + build driver for the creature lowpix specs.

Animation helpers `timeline`, `clamp`, `osc`, `wave`, `cycle`, `ground_lock` and `rest_on_ground` are vendored
(lightly trimmed) from the owner's lowpix examples (examples/src/hex_kit.py).

Driver (`build`):
  spec dict -> art/lowpix/creatures/<id>.json -> lowpix Model (4 px dilated gutters so linear+mips filtering
  does not bleed between faces) -> smooth (creased) normals on lofts -> lowpix export (glb + previews) ->
  tangent-space normal map from the atlas relief (island aware) -> eye-frame strip -> public/models/creatures/.

Env: LOWPIX_REPO (lowpix clone). Run a generator: `python3 art/lowpix/creatures/src/woolwyrm.py [--quick] [--strips]`.
"""
from __future__ import annotations

import json
import math
import os
import shutil
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CREAT = os.path.dirname(HERE)                       # art/lowpix/creatures
REPO = os.path.abspath(os.path.join(CREAT, "..", "..", ".."))
PUBLIC = os.path.join(REPO, "public", "models", "creatures")
OUT = os.path.join(CREAT, "out")
LP = os.environ.get("LOWPIX_REPO", "/tmp/claude-0/s/822644595756/scratchpad/lp/lowpix-repo")
if LP not in sys.path:
    sys.path.insert(0, LP)


# ====================================================================== spec helpers
def base(name):
    """An owner base spec this creature is kitbashed from (copied to art/lowpix/creatures/base)."""
    with open(os.path.join(CREAT, "base", name + ".json")) as fh:
        return json.load(fh)


def base_part(spec, pid):
    return next(p for p in spec["parts"] if p["id"] == pid)


def R(at, size, shift=None, roll=None):
    r = {"at": [round(float(v), 3) for v in at], "size": size if isinstance(size, (int, float)) else [round(float(v), 3) for v in size]}
    if shift:
        r["shift"] = shift
    if roll:
        r["roll"] = roll
    return r


def loft(pid, rings, parent=None, pivot=(0, 0, 0), sides=10, rnd=2.0, subdiv=1, caps=(True, True), **kw):
    p = {"id": pid, "shape": "loft", "pivot": [round(float(v), 3) for v in pivot], "rings": rings,
         "profile": {"sides": sides, "round": rnd}, "subdiv": subdiv, "caps": list(caps)}
    if parent:
        p["parent"] = parent
    p.update(kw)
    if "attach" in p:
        p.pop("pivot", None)
    return p


def euler_axes(x_axis, trail):
    """lowpix Euler degrees (matrix = Rz @ Ry @ Rx) for a joint whose local +X points along `x_axis` and whose
    local -Z leans toward `trail` (e.g. a wing arm and the way its membrane hangs)."""
    X = np.asarray(x_axis, float); X /= np.linalg.norm(X)
    D = np.asarray(trail, float); D = D - X * (D @ X); D /= np.linalg.norm(D)
    Z = -D
    Y = np.cross(Z, X)
    M = np.stack([X, Y, Z], 1)
    b = math.asin(max(-1.0, min(1.0, -M[2, 0])))
    a = math.atan2(M[2, 1], M[2, 2])
    c = math.atan2(M[1, 0], M[0, 0])
    return [round(math.degrees(v), 2) for v in (a, b, c)]


def part(pid, shape, parent=None, pivot=(0, 0, 0), **kw):
    p = {"id": pid, "shape": shape, "pivot": [round(float(v), 3) for v in pivot]}
    if parent:
        p["parent"] = parent
    p.update(kw)
    if "attach" in p:
        p.pop("pivot", None)
    return p


def arc(p0, p1, bulge, n):
    """n points from p0 to p1 bowed by `bulge` (vector at the midpoint)."""
    p0, p1, b = np.array(p0, float), np.array(p1, float), np.array(bulge, float)
    return [list(p0 + (p1 - p0) * t + b * 4 * t * (1 - t)) for t in np.linspace(0, 1, n)]


# ====================================================================== animation helpers (owner's hex_kit)
def timeline(length, keys, loop=False, extra=(), lift=None, lock=True):
    """keys: [(t, pose, ease)]; pose = {part: {"r": [x,y,z], "p": [...], "s": [...]}}. Every part named in any pose
    gets a track through every key (0 where a pose doesn't name it). `lock`: root height solved by ground_lock."""
    names = sorted({k for _, p, _ in keys for k in p})
    tracks = []
    for n in names:
        for ch, cname in (("r", "rotation"), ("p", "position"), ("s", "scale")):
            vals = [p.get(n, {}).get(ch, [0, 0, 0]) for _, p, _ in keys]
            if all(abs(v) < 1e-9 for vec in vals for v in vec):
                continue
            ks = []
            for (t, _, ease), v in zip(keys, vals):
                k = [round(t, 4), [round(float(a), 3) for a in v]]
                if ease:
                    k.append(ease)
                ks.append(k)
            if all(k[1] == ks[0][1] for k in ks):
                # a held pose (e.g. wings tucked for a whole clip): lowpix's glTF export drops channels that never
                # change, which would snap the joint back to rest - nudge one mid key by an invisible epsilon
                eps = {"r": 0.02, "p": 0.002, "s": 0.002}[ch]
                mid = [round((ks[0][0] + ks[-1][0]) / 2, 4), [v + (eps if i == 0 else 0) for i, v in enumerate(ks[0][1])]]
                ks = sorted(ks + [mid], key=lambda k: k[0])
            tracks.append({"part": n, "channel": cname, "keys": ks})
    clip = {"length": length, "loop": loop, "tracks": tracks + [clamp(tr, length) for tr in extra]}
    if lock:
        clip["_lock"] = {"lift": lift}
    return clip


def clamp(tr, length):
    ks = tr.get("keys")
    if not ks or ks[-1][0] <= length + 1e-9:
        return tr
    zero = [0, 0, 0] if isinstance(ks[0][1], list) else 0
    kept = [k for k in ks if k[0] < length - 0.03]
    return dict(tr, keys=kept + [[round(length, 4), zero]])


def osc(part_, axis, amp, cycles, phase=0.0, bias=None, ch=None, shape=None, **kw):
    o = {"amp": amp, "cycles": cycles, "phase": phase}
    if bias is not None:
        o["bias"] = bias
    if shape:
        o["shape"] = shape
    t = {"part": part_, "osc": o}
    if axis:
        t["axis"] = axis
    if ch:
        t["channel"] = ch
    t.update(kw)
    return t


def wave(parts, axis, amp, cycles, lag=0.12, growth=1.2, phase=0.0, bias=None, **kw):
    w = {"axis": axis, "amp": amp, "cycles": cycles, "lag": lag, "growth": growth, "phase": phase}
    if bias is not None:
        w["bias"] = bias
    t = {"parts": parts, "wave": w}
    t.update(kw)
    return t


def keys(part_, ks, axis=None, ch=None, ease=None, **kw):
    t = {"part": part_, "keys": [[round(k[0], 4)] + list(k[1:]) for k in ks]}
    if axis:
        t["axis"] = axis
    if ch:
        t["channel"] = ch
    if ease:
        t["ease"] = ease
    t.update(kw)
    return t


def mirror_chain_tracks(spec):
    """lowpix mirrors a track onto the mirrored copy only when it names the *part* ("wing"); a chain segment
    ("wing_2") is a single joint, so its twin "wing_2_mirror" needs its own track. Duplicate every track that names
    segments of a mirrored chain (the animator itself flips Y/Z rotation and X position on mirrored joints).
    Call once, right after building the animations (before ground_lock)."""
    import copy
    import re
    chains = sorted(p["id"] for p in spec["parts"] if p.get("chain") and p.get("mirror"))
    if not chains:
        return spec
    seg = re.compile(r"^(%s)_\d+$" % "|".join(map(re.escape, chains)))
    for cname, clip in spec.get("animations", {}).items():
        add = []
        for tr in clip["tracks"]:
            if tr.get("only"):
                continue
            if tr.get("parts"):
                hits = [bool(seg.match(n)) for n in tr["parts"]]
                if all(hits):
                    add.append(dict(copy.deepcopy(tr), parts=[n + "_mirror" for n in tr["parts"]]))
                elif any(hits):
                    raise ValueError(f"{cname}: a parts track mixes mirrored chain segments with other parts")
            elif seg.match(str(tr.get("part"))):
                if tr.get("mirror_phase"):
                    raise ValueError(f"{cname}: mirror_phase on chain segment {tr['part']!r} is not supported")
                add.append(dict(copy.deepcopy(tr), part=tr["part"] + "_mirror"))
        clip["tracks"] += add
    return spec


def ground_lock(spec, root="body", feet=None, step=1 / 60):
    """For every clip marked `_lock`: key the root's height so the lowest point of `feet` sits on the ground."""
    from lowpix.anim import Animator, eval_keys
    from lowpix.geometry import expand_instances
    from lowpix.mathutil import transform_points

    insts = expand_instances(spec["parts"], float(spec["density"]))
    probe = [i for i in insts if i.faces and (feet is None or i.id in feet)]

    class _M:
        pass

    for name, clip in spec["animations"].items():
        lock = clip.pop("_lock", None)
        if lock is None:
            continue
        length, loop = float(clip["length"]), bool(clip.get("loop", False))
        body_pos = [tr for tr in clip["tracks"] if tr.get("part") == root and tr.get("channel") == "position"]
        others = [tr for tr in clip["tracks"] if tr not in body_pos]
        m = _M()
        m.instances = insts
        n = max(2, int(round(length / step)))
        out = []
        for k in range(n + (0 if loop else 1)):
            t = length * k / n
            bp = np.zeros(3)
            for tr in body_pos:
                bp += eval_keys(tr["keys"], t, length, loop, tr.get("ease", "ease"), tr.get("axis"))
            lift = float(eval_keys(lock["lift"], t, length, loop, "ease")[0]) if lock.get("lift") else 0.0
            keep_y = bp[1]
            bp[1] = 0.0
            tracks = others + [{"part": root, "channel": "position", "keys": [[0, list(bp)], [length, list(bp)]],
                                "ease": "linear"}]
            m.spec = {"animations": {"_": {"length": length, "loop": loop, "tracks": tracks}}}
            W = Animator(m).world_matrices("_", t)
            lo = min(float(transform_points(W[i.id], f.pts)[:, 1].min()) for i in probe for f in i.faces)
            bp[1] = -lo + lift + (keep_y if lock.get("add_y") else 0.0)
            out.append([round(t, 4), [round(float(v), 3) for v in bp]])
        thin = [out[0]]
        for a, b in zip(out[1:-1], out[2:]):
            p = thin[-1]
            f = (a[0] - p[0]) / max(b[0] - p[0], 1e-9)
            if max(abs(p[1][i] + (b[1][i] - p[1][i]) * f - a[1][i]) for i in range(3)) > 0.02:
                thin.append(a)
        thin.append(out[-1])
        clip["tracks"] = others + [{"part": root, "channel": "position", "keys": thin, "ease": "linear"}]


def rest_on_ground(P, density, feet=None):
    """Lift the root so the rest pose's lowest point (of `feet`, default every part) sits exactly on y = 0."""
    from lowpix.geometry import expand_instances
    from lowpix.mathutil import transform_points
    lo = min(float(transform_points(i.world, f.pts)[:, 1].min()) for i in expand_instances(P, float(density))
             for f in i.faces if feet is None or i.id in feet)
    P[0]["pivot"][1] = round(P[0]["pivot"][1] - lo, 4)
    return lo


# ====================================================================== build driver
GUTTER = 4


def build_model(spec, gutter=GUTTER):
    """lowpix.model.build_model with wider, dilated gutters (linear + mipmapped sampling stays inside each face)."""
    from lowpix.geometry import expand_instances
    from lowpix.model import Model
    from lowpix.pack import shelf_pack
    from lowpix.painter import Painter
    from lowpix.palette import Palette
    from lowpix.spec import SpecError, load_spec, resolve_paint, validate
    spec = load_spec(spec)
    errors, warnings = validate(spec)
    if errors:
        raise SpecError(errors)
    density = float(spec.get("density", 2.0))
    palette = Palette(spec["palette"]["ramps"])
    instances = expand_instances(spec["parts"], density)
    faces = []
    for inst in instances:
        for f in inst.faces:
            f.W, f.H = f.pixel_size(density)
            faces.append((inst, f))
    AW, AH, pos = shelf_pack([(f.W, f.H) for _, f in faces], gutter=gutter, max_size=8192)
    for (inst, f), p in zip(faces, pos):
        f.rect = p
    atlas = np.zeros((AH, AW, 4), dtype=np.uint8)
    painter = Painter(spec, palette, instances, faces)
    paints = {}
    g = gutter
    for fidx, (inst, f) in enumerate(faces):
        if inst.src_id not in paints:
            paints[inst.src_id] = resolve_paint(spec, inst.part)
        img = painter.paint_face(inst, f, fidx, paints[inst.src_id])
        x, y = f.rect
        # alpha-cut card texels: bleed the nearest opaque colour into them (no dark fringes when filtered)
        if img[..., 3].min() < 128 and img[..., 3].max() >= 128:
            img = _bleed_rgb(img)
        atlas[y:y + f.H, x:x + f.W] = img
        for k in range(1, g + 1):
            atlas[y - k, x:x + f.W] = img[0]
            atlas[y + f.H - 1 + k, x:x + f.W] = img[-1]
        for k in range(1, g + 1):
            atlas[y - g:y + f.H + g, x - k] = atlas[y - g:y + f.H + g, x]
            atlas[y - g:y + f.H + g, x + f.W - 1 + k] = atlas[y - g:y + f.H + g, x + f.W - 1]
    return Model(spec, palette, instances, atlas, density, warnings)


def _bleed_rgb(img, it=6):
    a = img.astype(np.float32)
    op = img[..., 3] >= 128
    rgb = a[..., :3] * op[..., None]
    w = op.astype(np.float32)
    acc, wacc = rgb.copy(), w.copy()
    for _ in range(it):
        acc2 = acc.copy()
        w2 = wacc.copy()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            acc2 += np.roll(np.roll(acc, dy, 0), dx, 1)
            w2 += np.roll(np.roll(wacc, dy, 0), dx, 1)
        acc, wacc = acc2, w2
    fill = acc / np.maximum(wacc[..., None], 1e-6)
    out = img.copy()
    m = ~op & (wacc > 0)
    out[..., :3][m] = np.clip(fill[m], 0, 255).astype(np.uint8)
    return out


def smooth_normals(model, crease=58.0, shapes=("loft",)):
    """Creased smooth vertex normals for organic parts (the export writes f.attrs['n'] when present)."""
    cosc = math.cos(math.radians(crease))
    for inst in model.instances:
        if inst.part.get("shape") not in shapes or inst.part.get("hard"):
            continue
        fs = [f for f in inst.faces if len(f.pts) >= 3]
        if not fs:
            continue
        keys_, nrm, area = {}, [], []
        for fi, f in enumerate(fs):
            n = np.array(f.normal, float)
            nrm.append(n / max(np.linalg.norm(n), 1e-9))
            for vi, p in enumerate(f.pts):
                keys_.setdefault(tuple(np.round(p, 3)), []).append(fi)
        nrm = np.array(nrm)
        for fi, f in enumerate(fs):
            out = np.zeros((len(f.pts), 3))
            for vi, p in enumerate(f.pts):
                acc = np.zeros(3)
                for fj in set(keys_[tuple(np.round(p, 3))]):
                    if nrm[fj] @ nrm[fi] >= cosc:
                        acc += nrm[fj]
                out[vi] = acc / max(np.linalg.norm(acc), 1e-9)
            f.attrs["n"] = out.astype(np.float32)


def island_map(model, gutter=GUTTER):
    AH, AW = model.atlas.shape[:2]
    ids = np.full((AH, AW), -1, np.int32)
    k = 0
    for inst in model.instances:
        for f in inst.faces:
            x, y = f.rect
            ids[y - gutter:y + f.H + gutter, x - gutter:x + f.W + gutter] = k
            k += 1
    return ids


def normal_map(model, strength=2.2, sigma=2.5, gutter=GUTTER):
    """Tangent-space (OpenGL, +Y up) normal map from the atlas relief: high-passed luminance, island-aware gradients.
    three.js: load with flipY=false and normalScale (s, -s) (derivative tangents, glTF uv)."""
    from PIL import Image, ImageFilter
    A = model.atlas
    lum = (A[..., :3].astype(np.float32) @ np.array([0.3, 0.59, 0.11], np.float32)) / 255.0
    im = Image.fromarray((lum * 255).astype(np.uint8))
    blur = np.asarray(im.filter(ImageFilter.GaussianBlur(sigma * 4)), np.float32) / 255.0
    fine = np.asarray(im.filter(ImageFilter.GaussianBlur(0.6)), np.float32) / 255.0
    h = fine - blur
    ids = island_map(model, gutter)

    def d(axis):
        hp, hm = np.roll(h, -1, axis), np.roll(h, 1, axis)
        ip, im_ = np.roll(ids, -1, axis), np.roll(ids, 1, axis)
        hp = np.where(ip == ids, hp, h)
        hm = np.where(im_ == ids, hm, h)
        return (hp - hm) * 0.5

    dx, dy = d(1), d(0)
    n = np.stack([-dx * strength * 10, dy * strength * 10, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    rgb = ((n * 0.5 + 0.5) * 255).round().astype(np.uint8)
    rgb[ids < 0] = (128, 128, 255)
    return Image.fromarray(rgb, "RGB")


def _fill_gutter(img, x, y, W, H, g):
    """Replicate a face's edge texels into its gutter (same rule as the colour atlas)."""
    for k in range(1, g + 1):
        img[y - k, x:x + W] = img[y, x:x + W]
        img[y + H - 1 + k, x:x + W] = img[y + H - 1, x:x + W]
    for k in range(1, g + 1):
        img[y - g:y + H + g, x - k] = img[y - g:y + H + g, x]
        img[y - g:y + H + g, x + W - 1 + k] = img[y - g:y + H + g, x + W - 1]


def _hemisphere(k, seed=7):
    """k cosine-weighted unit directions around +Z (Hammersley set)."""
    i = np.arange(k)
    u = (i + 0.5) / k
    v = np.array([int(bin(j)[2:][::-1], 2) / (1 << len(bin(j)[2:])) if j else 0.0 for j in i])
    v = (v + np.random.default_rng(seed).random()) % 1.0
    r, phi = np.sqrt(u), 2 * np.pi * v
    return np.stack([r * np.cos(phi), r * np.sin(phi), np.sqrt(np.maximum(0, 1 - u))], -1)


def orm_map(model, rough=(), default_rough=0.85, ao_dist=None, ao_strength=1.0, ao_min=0.18, cavity=0.9,
            step=3, rays=24, gutter=GUTTER, seed=3):
    """Per-texel occlusion / roughness map baked from the atlas layout (glTF ORM packing: R = AO, G = roughness).
    AO: rest-pose ray marching through a voxelised shell of every face (texel positions + smooth normals), at 1/step
    of the texel rate and upsampled per face, times a cavity term from the painted relief.
    Roughness: per part from `rough` rules [(regex on instance id | 'style:<name>', value)], first match wins,
    varied by the painted relief (crevices rougher, raised lit texels slicker) and a little noise.
    three.js: aoMap = roughnessMap = this texture (flipY false, NoColorSpace)."""
    import re
    from PIL import Image, ImageFilter
    A = model.atlas
    AH, AW = A.shape[:2]
    rules = [(re.compile(p[6:]) if p.startswith("style:") else re.compile(p), p.startswith("style:"), float(v)) for p, v in rough]

    def rough_of(inst):
        st = str(inst.part.get("style", ""))
        for rx, by_style, v in rules:
            if (by_style and rx.fullmatch(st)) or (not by_style and (rx.fullmatch(inst.id) or rx.fullmatch(inst.src_id))):
                return v
        return default_rough

    # ---- samples (world rest pose) per face, at 1/step of the texel rate
    faces = []
    allp = []
    for inst in model.instances:
        R, t = inst.world[:3, :3], inst.world[:3, 3]
        card = inst.part.get("shape") == "card"
        for f in inst.faces:
            w, h = max(2, -(-f.W // step)), max(2, -(-f.H // step))
            P = f.texel_positions(w, h) @ R.T + t
            nl = f.texel_attr("n", w, h)
            N = (nl @ R.T) if nl is not None else np.broadcast_to(R @ f.normal, P.shape)
            N = N / np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-9)
            x, y = f.rect
            ys = np.clip((np.arange(h) + 0.5) * f.H / h, 0, f.H - 1).astype(int) + y
            xs = np.clip((np.arange(w) + 0.5) * f.W / w, 0, f.W - 1).astype(int) + x
            opaque = A[ys[:, None], xs[None, :], 3] >= 128
            faces.append((inst, f, w, h, P, N, opaque, card))
            allp.append(P[opaque])
    pts = np.concatenate([p.reshape(-1, 3) for p in allp])
    lo, hi = pts.min(0), pts.max(0)
    size = float((hi - lo).max())
    ao_dist = float(ao_dist or size * 0.22)
    vox = max(size / 150.0, 0.08)
    lo = lo - ao_dist - vox
    dims = np.ceil((hi + ao_dist + vox - lo) / vox).astype(int) + 1
    occ = np.zeros(dims, bool)
    ij = np.floor((pts - lo) / vox).astype(int)
    occ[ij[:, 0], ij[:, 1], ij[:, 2]] = True

    dirs0 = _hemisphere(rays, seed)
    nsteps = max(4, int(math.ceil(ao_dist / (vox * 0.8))))
    ts = vox * 1.0 + np.arange(nsteps) * (ao_dist - vox) / max(nsteps - 1, 1)
    rng = np.random.default_rng(seed)

    def occlusion(P, N):
        """P, N: (n, 3) -> AO (n,) in 0..1 (1 = open)."""
        out = np.empty(len(P))
        for c0 in range(0, len(P), 3072):
            p, n = P[c0:c0 + 3072], N[c0:c0 + 3072]
            a = np.where(np.abs(n[:, 0:1]) < 0.9, np.array([[1.0, 0, 0]]), np.array([[0, 1.0, 0]]))
            tx = np.cross(n, a); tx /= np.maximum(np.linalg.norm(tx, axis=-1, keepdims=True), 1e-9)
            ty = np.cross(n, tx)
            rot = rng.random(len(p)) * 2 * np.pi
            c, s = np.cos(rot)[:, None], np.sin(rot)[:, None]
            tx, ty = tx * c + ty * s, ty * c - tx * s
            d = dirs0[None, :, 0:1] * tx[:, None] + dirs0[None, :, 1:2] * ty[:, None] + dirs0[None, :, 2:3] * n[:, None]
            start = p + n * vox * 1.1
            q = start[:, None, None, :] + d[:, :, None, :] * ts[None, None, :, None]
            k = np.floor((q - lo) / vox).astype(np.int32)
            k = np.clip(k, 0, dims - 1)
            hit = occ[k[..., 0], k[..., 1], k[..., 2]]
            first = np.where(hit.any(-1), hit.argmax(-1), -1)
            dist = np.where(first >= 0, ts[np.maximum(first, 0)], ao_dist)
            contrib = np.where(first >= 0, 1.0 - (dist / ao_dist) ** 2, 0.0)
            out[c0:c0 + 3072] = 1.0 - contrib.mean(-1)
        return out

    lum = (A[..., :3].astype(np.float32) @ np.array([0.3, 0.59, 0.11], np.float32)) / 255.0
    im = Image.fromarray((lum * 255).astype(np.uint8))
    hp = (np.asarray(im.filter(ImageFilter.GaussianBlur(0.8)), np.float32)
          - np.asarray(im.filter(ImageFilter.GaussianBlur(6)), np.float32)) / 255.0
    ao_img = np.ones((AH, AW), np.float32)
    ro_img = np.full((AH, AW), default_rough, np.float32)
    for inst, f, w, h, P, N, opaque, card in faces:
        flat_p, flat_n = P.reshape(-1, 3), N.reshape(-1, 3)
        ao = occlusion(flat_p, flat_n)
        if card:  # double-sided: average both hemispheres
            ao = 0.5 * (ao + occlusion(flat_p, -flat_n))
        ao = ao.reshape(h, w)
        ao = 1.0 - ao_strength * (1.0 - ao)
        x, y = f.rect
        up = np.asarray(Image.fromarray((ao * 255).astype(np.uint8)).resize((f.W, f.H), Image.BILINEAR), np.float32) / 255.0
        cav = np.clip(1.0 + cavity * 2.5 * hp[y:y + f.H, x:x + f.W], 0.55, 1.0)
        ao_img[y:y + f.H, x:x + f.W] = np.clip(up * cav, ao_min, 1.0)
        r0 = rough_of(inst)
        var = 0.6 * (1 - r0) + 0.25 * r0          # slick surfaces vary less in absolute terms
        rr = r0 - var * 1.6 * hp[y:y + f.H, x:x + f.W]
        ro_img[y:y + f.H, x:x + f.W] = np.clip(rr, 0.04, 1.0)
    for inst, f, *_ in faces:
        x, y = f.rect
        _fill_gutter(ao_img, x, y, f.W, f.H, gutter)
        _fill_gutter(ro_img, x, y, f.W, f.H, gutter)
    rgb = np.stack([ao_img, ro_img, np.zeros_like(ao_img)], -1)
    return Image.fromarray((rgb * 255).round().astype(np.uint8), "RGB")


def uv_rects(model):
    """part instance id -> [u0, v0, u1, v1] atlas uv bounds of its faces (for eye-strip remapping in the runtime)."""
    AH, AW = model.atlas.shape[:2]
    out = {}
    for inst in model.instances:
        for f in inst.faces:
            x, y = f.rect
            r = out.setdefault(inst.id, [1e9, 1e9, -1e9, -1e9])
            r[0], r[1] = min(r[0], x / AW), min(r[1], y / AH)
            r[2], r[3] = max(r[2], (x + f.W) / AW), max(r[3], (y + f.H) / AH)
    return out


def write_spec(spec, cid):
    path = os.path.join(CREAT, cid + ".json")
    with open(path, "w") as fh:
        json.dump(spec, fh, indent=1)
    return path


def build(spec, cid, quick=False, strips=(), publish=True, eyes=None, nstrength=2.2, views=(), orm=None):
    """Build + preview (+ publish to public/models/creatures). quick: density / 4, no publish.
    orm: orm_map kwargs (rough rules, ao_dist...) -> <id>_orm.jpg (R = AO, G = roughness); {} for defaults."""
    import copy
    from lowpix.build import export_model
    from lowpix.render import filmstrip, render
    t0 = __import__("time").time()
    path = write_spec(spec, cid)
    s = copy.deepcopy(spec)
    if quick:
        publish = False
    out = os.path.join(OUT, cid + ("_q" if quick else ""))
    os.makedirs(out, exist_ok=True)
    m = build_model(s)
    smooth_normals(m)
    rep = export_model(m, out, sheet=True, hero_size=(900, 700))
    print(f"[{cid}] tris={rep.get('tris')} atlas={rep.get('atlas')} warnings={len(rep.get('warnings', []))} "
          f"{__import__('time').time() - t0:.0f}s")
    for w in rep.get("warnings", [])[:12]:
        print("  warn:", w)
    for clip in strips:
        filmstrip(m, clip, frames=8, cell=(300, 240)).save(os.path.join(out, f"strip_{clip}.png"))
    for name, kw in views:
        render(m, 700, 560, **kw).save(os.path.join(out, f"view_{name}.png"))
    meta = {"id": cid, "tris": rep.get("tris"), "atlas": rep.get("atlas"), "density": s["density"],
            "uv": uv_rects(m), "clips": {k: v["length"] for k, v in s.get("animations", {}).items()}}
    if publish:
        os.makedirs(PUBLIC, exist_ok=True)
        slug = "".join(c if c.isalnum() else "_" for c in m.name.lower()).strip("_")
        shutil.copy(os.path.join(out, slug + ".glb"), os.path.join(PUBLIC, cid + ".glb"))
        normal_map(m, nstrength).save(os.path.join(PUBLIC, cid + "_n.jpg"), quality=92)
        if orm is not None:
            t1 = __import__("time").time()
            om = orm_map(m, **orm)
            om.save(os.path.join(PUBLIC, cid + "_orm.jpg"), quality=90)
            om.save(os.path.join(out, "orm.png"))
            print(f"[{cid}] orm baked {__import__('time').time() - t1:.0f}s")
        if eyes is not None:
            eyes.save(os.path.join(PUBLIC, cid + "_eyes.png"), optimize=True)
        with open(os.path.join(out, "meta.json"), "w") as fh:
            json.dump(meta, fh, indent=1)
    return m, rep, meta


# ====================================================================== shared part builders
def add_eyes(P, parent, pos, yaw, size, design, density, pitch=0.0, roll=0.0):
    """eye_l / eye_r cards (lowpix preview art = the painted 'open' frame; runtime swaps in the eye strip)."""
    from eyes import eye_art
    cols, rows = max(4, round(size[0] * density)), max(3, round(size[1] * density))
    for s, sx, side in (("l", 1, +1), ("r", -1, -1)):
        art, key = eye_art(design, side, cols, rows)
        P.append(part(f"eye_{s}", "card", parent=parent, pivot=[pos[0] * sx, pos[1], pos[2]], plane="xy",
                      rotation=[pitch, yaw * sx, roll * sx], art=art,
                      paint={"art_key": key, "light": 0.0, "brush": {"off": True}}))


def jleg(P, pid, parent, pivot, rot, segs, style, mirror=True, sides=6):
    """Jointed leg (owner's hermit-crab leg rig: bone -> segment -> knee bone -> segment ...), lofted segments.
    segs: [(length, r0, r1, bend_rotation_for_next_joint)], each segment runs along the joint's +X."""
    P.append(part(pid, "bone", parent=parent, pivot=pivot, rotation=rot, mirror=mirror))
    par = pid
    for k, (ln, r0, r1, bend) in enumerate(segs):
        P.append(loft(f"{pid}_s{k}", [R([0, 0, 0], [r0, r0]), R([ln * 0.5, 0, 0], [(r0 + r1) * 0.55, (r0 + r1) * 0.55]),
                                       R([ln, 0, 0], [r1, r1])], parent=par, pivot=[0, 0, 0], sides=sides, subdiv=0,
                      style=style))
        if k < len(segs) - 1:
            P.append(part(f"{pid}_j{k + 1}", "bone", parent=par, pivot=[ln, 0, 0], rotation=bend))
            par = f"{pid}_j{k + 1}"
    return par
