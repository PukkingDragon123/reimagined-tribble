"""Build a herokit spec with lowpix and post-bake it into a lit PBR GLB for SALTCROWN.

    python art/lowpix/herokit/src/bake.py <slug> [<slug> ...] [--no-copy]
    python art/lowpix/herokit/src/bake.py --set <set> <slug> [<slug> ...]   (race-set atlas, see make_set)

1. `python -m lowpix build art/lowpix/herokit/<slug>.json -o <scratch>/<slug>` (pixel-hd atlas, rig, baked clips).
2. Post-bake, from the palette-quantised atlas: every texel's colour is looked up in the spec's ramps, so each ramp can
   carry its own material (`_herokit.materials` in the spec: metal, rough, relief, emit). Writes into the GLB:
   - baseColor  (RGB dilated into the gutters so mips do not bleed dark seams; alpha kept for the cards)
   - normalTexture (tangent space, OpenGL / glTF convention) from a relief height = albedo luminance x ramp relief,
     clamped at island edges (no seams across the atlas gutters)
   - metallicRoughnessTexture (G roughness, B metalness) per ramp, roughness breathing with the painted value
   - emissiveTexture + KHR_materials_emissive_strength for glowing ramps (eyes, flames, portholes)
   and drops KHR_materials_unlit, so three.js builds MeshStandardMaterial with the full map set.
3. Copies the GLB to public/models/herokit/<slug>.glb.
"""
import io
import json
import os
import shutil
import struct
import subprocess
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC_DIR = os.path.dirname(HERE)
REPO = os.path.abspath(os.path.join(SPEC_DIR, "..", "..", ".."))
LOWPIX = os.environ.get("LOWPIX_REPO", "/tmp/claude-0/s/822644595756/scratchpad/lp/lowpix-repo")
SCRATCH = os.environ.get("HK_OUT", "/tmp/claude-0/s/822644595756/scratchpad/hk/out")
PUBLIC = os.path.join(REPO, "public", "models", "herokit")

DEFAULT_MAT = {"metal": 0.0, "rough": 0.82, "relief": 1.0, "emit": 0.0, "rough_var": 0.12}


def build(slug, gif=False):
    spec = os.path.join(SPEC_DIR, slug + ".json")
    out = os.path.join(SCRATCH, slug)
    os.makedirs(out, exist_ok=True)
    cmd = [sys.executable, "-m", "lowpix", "build", spec, "-o", out] + (["--gif"] if gif else [])
    r = subprocess.run(cmd, cwd=LOWPIX, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout[-3000:], r.stderr[-3000:])
        raise SystemExit(f"lowpix build failed: {slug}")
    with open(spec) as fh:
        sp = json.load(fh)
    rep_path = [os.path.join(out, f) for f in os.listdir(out) if f.endswith("_report.json")][0]
    with open(rep_path) as fh:
        rep = json.load(fh)
    glb = [os.path.join(out, f) for f in os.listdir(out) if f.endswith(".glb") and not f.endswith("_lit.glb")][0]
    return sp, rep, glb


# ------------------------------------------------------------------------------------------------ glb io
def read_glb(path):
    b = open(path, "rb").read()
    magic, ver, total = struct.unpack("<III", b[:12])
    assert magic == 0x46546C67
    off = 12
    js, binc = None, b""
    while off < total:
        ln, typ = struct.unpack("<II", b[off:off + 8])
        chunk = b[off + 8:off + 8 + ln]
        if typ == 0x4E4F534A:
            js = json.loads(chunk)
        elif typ == 0x004E4942:
            binc = chunk
        off += 8 + ln
    return js, bytearray(binc)


def write_glb(path, js, binc):
    jb = json.dumps(js, separators=(",", ":")).encode()
    jb += b" " * ((-len(jb)) % 4)
    bb = bytes(binc) + b"\x00" * ((-len(binc)) % 4)
    js["buffers"][0]["byteLength"] = len(bb)
    jb = json.dumps(js, separators=(",", ":")).encode()
    jb += b" " * ((-len(jb)) % 4)
    total = 12 + 8 + len(jb) + 8 + len(bb)
    with open(path, "wb") as fh:
        fh.write(struct.pack("<III", 0x46546C67, 2, total))
        fh.write(struct.pack("<II", len(jb), 0x4E4F534A) + jb)
        fh.write(struct.pack("<II", len(bb), 0x004E4942) + bb)


def add_image(js, binc, png_bytes, name, mime="image/png"):
    pad = (-len(binc)) % 4
    binc.extend(b"\x00" * pad)
    off = len(binc)
    binc.extend(png_bytes)
    js["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": len(png_bytes)})
    js["images"].append({"bufferView": len(js["bufferViews"]) - 1, "mimeType": mime, "name": name})
    js["textures"].append({"sampler": 0, "source": len(js["images"]) - 1})
    return len(js["textures"]) - 1


def png(arr, mode):
    bio = io.BytesIO()
    Image.fromarray(arr.astype(np.uint8), mode).save(bio, "PNG", optimize=True)
    return bio.getvalue()


def jpg(arr, half=False, q=88):
    im = Image.fromarray(arr.astype(np.uint8), "RGB")
    if half:
        im = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
    bio = io.BytesIO()
    im.save(bio, "JPEG", quality=q, optimize=True, subsampling=0 if q >= 90 else 2)
    return bio.getvalue()


# ------------------------------------------------------------------------------------------------ maps
def _shift(a, dy, dx):
    out = np.empty_like(a)
    H, W = a.shape[:2]
    ys, yd = (slice(0, H - dy), slice(dy, H)) if dy >= 0 else (slice(-dy, H), slice(0, H + dy))
    xs, xd = (slice(0, W - dx), slice(dx, W)) if dx >= 0 else (slice(-dx, W), slice(0, W + dx))
    out[...] = a
    out[yd, xd] = a[ys, xs]
    return out


def dilate(rgb, mask, iters=6):
    """Grow coloured texels into empty ones (mip-safe gutters)."""
    rgb = rgb.astype(np.float32).copy()
    m = mask.copy()
    for _ in range(iters):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(m.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sm = _shift(m, dy, dx)
            acc += _shift(rgb, dy, dx) * sm[..., None]
            cnt += sm
        grow = (~m) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        m = m | grow
    return rgb


def blur3(h):
    k = np.array([0.25, 0.5, 0.25])
    h = h * k[1] + _shift(h, 0, 1) * k[0] + _shift(h, 0, -1) * k[2]
    h = h * k[1] + _shift(h, 1, 0) * k[0] + _shift(h, -1, 0) * k[2]
    return h


def compact(js, binc):
    """Drop bufferViews nothing references any more (the original unlit atlas) and repack the binary chunk."""
    used = set()
    for a in js.get("accessors", []):
        if "bufferView" in a:
            used.add(a["bufferView"])
    for im in js.get("images", []):
        if "bufferView" in im:
            used.add(im["bufferView"])
    order = sorted(used)
    remap = {}
    out = bytearray()
    views = []
    for i in order:
        bv = dict(js["bufferViews"][i])
        o, n = bv.get("byteOffset", 0), bv["byteLength"]
        out.extend(b"\x00" * ((-len(out)) % 4))
        bv["byteOffset"] = len(out)
        out.extend(binc[o:o + n])
        remap[i] = len(views)
        views.append(bv)
    for a in js.get("accessors", []):
        if "bufferView" in a:
            a["bufferView"] = remap[a["bufferView"]]
    for im in js.get("images", []):
        if "bufferView" in im:
            im["bufferView"] = remap[im["bufferView"]]
    js["bufferViews"] = views
    return js, out


def postbake(sp, glb_in, glb_out):
    js, binc = read_glb(glb_in)
    img = js["images"][0]
    bv = js["bufferViews"][img["bufferView"]]
    atlas = np.asarray(Image.open(io.BytesIO(bytes(binc[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]))).convert("RGBA")).copy()
    H, W = atlas.shape[:2]
    rgb = atlas[..., :3].astype(np.float32)
    alpha = atlas[..., 3]
    solid = alpha > 0

    # ---- palette lookup: which ramp (and step) painted each texel
    hk = sp.get("_herokit", {})
    mats = hk.get("materials", {})
    ramps = sp["palette"]["ramps"]
    names = list(ramps.keys())
    cols, rid, step = [], [], []
    for i, n in enumerate(names):
        r = ramps[n]
        for k, c in enumerate(r):
            c = c.lstrip("#")
            cols.append([int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)])
            rid.append(i)
            step.append(k / max(1, len(r) - 1))
    cols = np.array(cols, np.float32)
    rid = np.array(rid)
    step = np.array(step, np.float32)
    flat = rgb.reshape(-1, 3)
    # nearest palette colour (exact for quantised texels; nearest for photo-coloured ones)
    best = np.zeros(flat.shape[0], np.int64)
    bestd = np.full(flat.shape[0], 1e9, np.float32)
    for i in range(0, len(cols), 16):
        d = ((flat[:, None, :] - cols[None, i:i + 16, :]) ** 2).sum(-1)
        j = d.argmin(1)
        dj = d[np.arange(len(j)), j]
        upd = dj < bestd
        best[upd] = j[upd] + i
        bestd[upd] = dj[upd]
    tex_r = rid[best].reshape(H, W)
    tex_s = step[best].reshape(H, W)

    def prop(key):
        arr = np.array([float(mats.get(n, {}).get(key, DEFAULT_MAT[key])) for n in names], np.float32)
        return arr[tex_r]

    metal, rough, relief, emit, rvar = prop("metal"), prop("rough"), prop("relief"), prop("emit"), prop("rough_var")

    # ---- relief height -> tangent-space normal map
    lum = (rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)) / 255.0
    hgt = np.where(solid, lum * relief, 0)
    hgt = blur3(hgt) * 0.5 + hgt * 0.5
    strength = float(hk.get("normal_strength", 2.2))

    def nb(dy, dx):
        s = _shift(hgt, dy, dx)
        sm = _shift(solid, dy, dx)
        return np.where(sm, s, hgt)        # no slope across island edges (gutters)
    dhdx = (nb(0, -1) - nb(0, 1)) * 0.5      # h(x+1) - h(x-1): _shift(.., 0, -1) brings x+1 to x
    dhdy_up = (nb(1, 0) - nb(-1, 0)) * 0.5   # h(row-1) - h(row+1): image up = +Y
    nx, ny = -dhdx * strength * 8, -dhdy_up * strength * 8
    nz = np.ones_like(nx)
    L = np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm = np.dstack([nx / L, ny / L, nz / L])
    nrm_img = ((nrm * 0.5 + 0.5) * 255).clip(0, 255)
    nrm_img = dilate(nrm_img, solid)

    # ---- metal / roughness (G rough, B metal); highlights a touch smoother, crevices rougher
    r = np.clip(rough + (0.5 - tex_s) * rvar, 0.04, 1.0)
    orm = np.dstack([np.full((H, W), 255.0), r * 255, metal * 255])
    orm = dilate(orm, solid)

    # ---- emissive
    emax = float(emit.max())
    base = dilate(rgb, solid)
    out_rgba = np.dstack([base, alpha.astype(np.float32)])

    # replace the base colour image in place (new bufferView appended; old one left unused)
    js["images"] = []
    js["textures"] = []
    smooth = hk.get("finish") == "smooth"
    cards = any(m.get("alphaMode") == "MASK" and m.get("doubleSided") for m in js["materials"]) and (alpha < 255).any()
    if smooth:
        # big set pieces: linear-filtered photo-painted atlas; JPEG keeps a 2k set under a few MB
        t_base = (add_image(js, binc, png(out_rgba.clip(0, 255), "RGBA"), "baseColor") if cards else
                  add_image(js, binc, jpg(base.clip(0, 255), q=90), "baseColor", "image/jpeg"))
        t_nrm = add_image(js, binc, jpg(nrm_img.clip(0, 255), half=True, q=92), "normal", "image/jpeg")
        t_orm = add_image(js, binc, jpg(orm.clip(0, 255), half=True, q=85), "metalRough", "image/jpeg")
    else:
        t_base = add_image(js, binc, png(out_rgba.clip(0, 255), "RGBA"), "baseColor")
        t_nrm = add_image(js, binc, png(nrm_img.clip(0, 255), "RGB"), "normal")
        t_orm = add_image(js, binc, png(orm.clip(0, 255), "RGB"), "metalRough")
    t_emi = None
    if emax > 0:
        e = (base * (emit / emax)[..., None]) * solid[..., None]
        t_emi = add_image(js, binc, jpg(e.clip(0, 255), half=False, q=90) if smooth else png(e.clip(0, 255), "RGB"),
                          "emissive", "image/jpeg" if smooth else "image/png")
    js["samplers"] = [{"magFilter": 9729 if smooth else 9728, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}]
    used = set(js.get("extensionsUsed", [])) - {"KHR_materials_unlit"}
    for m in js["materials"]:
        m.pop("extensions", None)
        m["pbrMetallicRoughness"] = {"baseColorTexture": {"index": t_base}, "metallicRoughnessTexture": {"index": t_orm},
                                     "metallicFactor": 1.0, "roughnessFactor": 1.0}
        m["normalTexture"] = {"index": t_nrm, "scale": 1.0}
        if t_emi is not None:
            m["emissiveTexture"] = {"index": t_emi}
            m["emissiveFactor"] = [1.0, 1.0, 1.0]
            if emax > 1:
                m["extensions"] = {"KHR_materials_emissive_strength": {"emissiveStrength": emax}}
                used.add("KHR_materials_emissive_strength")
    if used:
        js["extensionsUsed"] = sorted(used)
    else:
        js.pop("extensionsUsed", None)
    js, binc = compact(js, binc)
    write_glb(glb_out, js, binc)
    # previews of the maps (scratch)
    d = os.path.dirname(glb_in)
    Image.fromarray(nrm_img.clip(0, 255).astype(np.uint8), "RGB").save(os.path.join(d, "maps_normal.png"))
    Image.fromarray(orm.clip(0, 255).astype(np.uint8), "RGB").save(os.path.join(d, "maps_orm.png"))
    return {"atlas": f"{W}x{H}", "emissive": emax}


# ------------------------------------------------------------------------------------------------ race-set atlases
def read_images(js, binc):
    out = {}
    for im in js.get("images", []):
        bv = js["bufferViews"][im["bufferView"]]
        o = bv.get("byteOffset", 0)
        out[im.get("name")] = Image.open(io.BytesIO(bytes(binc[o:o + bv["byteLength"]])))
    return out


def pack_rects(sizes):
    """Guillotine-pack (w, h) rects, largest first, into the smallest power-of-two atlas that holds them."""
    order = sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0]))
    for W, H in ((1024, 1024), (2048, 1024), (2048, 2048), (4096, 2048), (4096, 4096)):
        free, pos, ok = [(0, 0, W, H)], {}, True
        for i in order:
            w, h = sizes[i]
            fits = [(fw * fh - w * h, k) for k, (fx, fy, fw, fh) in enumerate(free) if w <= fw and h <= fh]
            if not fits:
                ok = False
                break
            fx, fy, fw, fh = free.pop(min(fits)[1])
            pos[i] = (fx, fy)
            if fw > w:
                free.append((fx + w, fy, fw - w, h))
            if fh > h:
                free.append((fx, fy + h, fw, fh - h))
        if ok:
            return W, H, pos
    raise SystemExit("set too large")


def make_set(name, slugs, copy=True):
    """Pack the lit atlases of `slugs` (scratch <slug>_lit.glb from a previous bake) into one texture set, so a race's
    parts merge into ONE draw call at runtime (src/chars/herokit/merge.ts). Writes public/models/herokit/<name>.glb,
    a one-triangle carrier of the set material (base / normal / metal-rough / emissive), and every member GLB with its
    UVs remapped into the set, its own textures dropped and material extras.herokitAtlas = <name>. Re-run after
    re-baking a member (a plain bake restores the member's own atlas: still correct, just its own draw call)."""
    mem = []
    for slug in slugs:
        js, binc = read_glb(os.path.join(SCRATCH, slug, slug + "_lit.glb"))
        ims = read_images(js, binc)
        st = 0.0
        for m in js["materials"]:
            if "emissiveTexture" in m:
                st = max(st, float(m.get("extensions", {}).get("KHR_materials_emissive_strength", {}).get("emissiveStrength", 1.0)))
        mem.append({"slug": slug, "js": js, "bin": binc, "ims": ims, "emit": st})
    W, H, pos = pack_rects([m["ims"]["baseColor"].size for m in mem])
    emax = max(m["emit"] for m in mem)
    base = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    nrm = Image.new("RGB", (W, H), (128, 128, 255))
    orm = Image.new("RGB", (W, H), (255, 209, 0))
    emi = Image.new("RGB", (W, H), (0, 0, 0)) if emax > 0 else None
    for i, m in enumerate(mem):
        x, y = pos[i]
        base.paste(m["ims"]["baseColor"].convert("RGBA"), (x, y))
        bw, bh = m["ims"]["baseColor"].size
        nrm.paste(m["ims"]["normal"].convert("RGB").resize((bw, bh), Image.BILINEAR), (x, y))
        orm.paste(m["ims"]["metalRough"].convert("RGB").resize((bw, bh), Image.BILINEAR), (x, y))
        if emi is not None and "emissive" in m["ims"]:
            e = np.asarray(m["ims"]["emissive"].convert("RGB").resize((bw, bh), Image.BILINEAR), np.float32) * (m["emit"] / emax)
            emi.paste(Image.fromarray(e.clip(0, 255).astype(np.uint8), "RGB"), (x, y))
        # members: UVs into the set rect, textures dropped, the set named in the material extras
        js, binc = m["js"], m["bin"]
        sx, sy, ox, oy = bw / W, bh / H, x / W, y / H
        done = set()
        for mesh in js["meshes"]:
            for prim in mesh["primitives"]:
                ai = prim["attributes"].get("TEXCOORD_0")
                if ai is None or ai in done:
                    continue
                done.add(ai)
                acc = js["accessors"][ai]
                bv = js["bufferViews"][acc["bufferView"]]
                o = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
                stride = bv.get("byteStride", 8)
                assert acc["componentType"] == 5126 and acc["type"] == "VEC2"
                for k in range(acc["count"]):
                    u, v = struct.unpack_from("<ff", binc, o + k * stride)
                    struct.pack_into("<ff", binc, o + k * stride, ox + u * sx, oy + v * sy)
                if "min" in acc:
                    acc["min"] = [ox + acc["min"][0] * sx, oy + acc["min"][1] * sy]
                    acc["max"] = [ox + acc["max"][0] * sx, oy + acc["max"][1] * sy]
        for mt in js["materials"]:
            pbr = mt.get("pbrMetallicRoughness", {})
            pbr.pop("baseColorTexture", None)
            pbr.pop("metallicRoughnessTexture", None)
            mt.pop("normalTexture", None)
            mt.pop("emissiveTexture", None)
            mt.pop("emissiveFactor", None)
            mt.pop("extensions", None)
            mt["extras"] = {"herokitAtlas": name}
        js["images"], js["textures"] = [], []
        js.pop("samplers", None)
        js.pop("extensionsUsed", None)
        js, binc = compact(js, binc)
        if copy:
            write_glb(os.path.join(PUBLIC, m["slug"] + ".glb"), js, binc)
    # the carrier: one degenerate-small triangle wearing the set material
    tri = struct.pack("<9f", 0, 0, 0, 0.001, 0, 0, 0, 0.001, 0) + struct.pack("<6f", 0, 0, 1, 0, 0, 1)
    cj = {"asset": {"version": "2.0", "generator": "herokit bake.py --set"}, "scene": 0, "scenes": [{"nodes": [0]}],
          "nodes": [{"mesh": 0, "name": name}], "buffers": [{"byteLength": 0}],
          "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": 36}, {"buffer": 0, "byteOffset": 36, "byteLength": 24}],
          "accessors": [{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0, 0, 0], "max": [0.001, 0.001, 0]},
                        {"bufferView": 1, "componentType": 5126, "count": 3, "type": "VEC2"}],
          "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "TEXCOORD_0": 1}, "material": 0}]}],
          "images": [], "textures": [],
          "samplers": [{"magFilter": 9728, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}]}
    cb = bytearray(tri)
    t_base = add_image(cj, cb, png(np.asarray(base, np.float32), "RGBA"), "baseColor")
    t_nrm = add_image(cj, cb, png(np.asarray(nrm, np.float32), "RGB"), "normal")
    t_orm = add_image(cj, cb, png(np.asarray(orm, np.float32), "RGB"), "metalRough")
    mat = {"name": name, "alphaMode": "MASK", "alphaCutoff": 0.5, "doubleSided": True,
           "pbrMetallicRoughness": {"baseColorTexture": {"index": t_base}, "metallicRoughnessTexture": {"index": t_orm},
                                    "metallicFactor": 1.0, "roughnessFactor": 1.0},
           "normalTexture": {"index": t_nrm, "scale": 1.0}}
    if emi is not None:
        mat["emissiveTexture"] = {"index": add_image(cj, cb, png(np.asarray(emi, np.float32), "RGB"), "emissive")}
        mat["emissiveFactor"] = [1.0, 1.0, 1.0]
        if emax > 1:
            mat["extensions"] = {"KHR_materials_emissive_strength": {"emissiveStrength": emax}}
            cj["extensionsUsed"] = ["KHR_materials_emissive_strength"]
    cj["materials"] = [mat]
    if copy:
        write_glb(os.path.join(PUBLIC, name + ".glb"), cj, cb)
    base.save(os.path.join(SCRATCH, name + "_set_base.png"))
    print(f"set {name}: {W}x{H} " + ", ".join(f"{m['slug']}@{pos[i]}" for i, m in enumerate(mem)) + f" emit {emax}")


def main(argv):
    if "--set" in argv:
        k = argv.index("--set")
        rest = [a for a in argv[k + 1:] if not a.startswith("--")]
        make_set(rest[0], rest[1:], copy="--no-copy" not in argv)
        return
    copy = "--no-copy" not in argv
    gif = "--gif" in argv
    slugs = [a for a in argv if not a.startswith("--")]
    os.makedirs(PUBLIC, exist_ok=True)
    for slug in slugs:
        sp, rep, glb = build(slug, gif)
        out = os.path.join(os.path.dirname(glb), slug + "_lit.glb")
        info = postbake(sp, glb, out)
        warn = rep.get("warnings", [])
        print(f"{slug}: tris {rep.get('triangles', rep.get('tris'))} atlas {info['atlas']} colours {rep.get('colors_used', rep.get('colors'))} "
              f"emit {info['emissive']} warnings {len(warn)}")
        for w in warn[:12]:
            print("   !", w)
        if copy and not slug.endswith("_preview"):
            shutil.copy(out, os.path.join(PUBLIC, slug + ".glb"))


if __name__ == "__main__":
    main(sys.argv[1:])
