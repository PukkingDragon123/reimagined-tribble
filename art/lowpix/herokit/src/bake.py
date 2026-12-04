"""Build a herokit spec with lowpix and post-bake it into a lit PBR GLB for SALTCROWN.

    python art/lowpix/herokit/src/bake.py <slug> [<slug> ...] [--no-copy]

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


def main(argv):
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
