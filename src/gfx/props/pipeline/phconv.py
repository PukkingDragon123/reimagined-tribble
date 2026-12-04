#!/usr/bin/env python3
"""Poly Haven model -> game-ready low-poly GLB (GFX-WORLD asset pipeline).

Runs the owner's lowpix converter (repo PukkingDragon123/symmetrical-goggles) in its `realistic` style
(decimated, re-unwrapped, the source colour re-baked by exact closest-point transfer) and extends it with a PBR
bake on the same atlas layout:
  * ARM (R ambient occlusion, G roughness, B metalness) transferred from the source's arm/ORM texture,
  * a tangent-space normal map (OpenGL / glTF convention) baked from the detailed surface: the source's vertex
    normals perturbed by its own normal map, expressed in each low-poly chart's frame.
The GLB gets baseColor (JPEG), normal + ARM textures, linear mip filtering and real-world size (metres).

usage:  LOWPIX=/path/to/symmetrical-goggles python3 phconv.py manifest.json out_dir [ids...]
manifest: {"items": [{"id": "barrel_03", "name": "barrel", "tris": 3000, "atlas": 512, "yaw": 0,
                      "nodes": ["regex to keep"], "skip": ["regex to drop"], "height": null}]}
"""
import io, json, math, os, re, struct, sys, time

LOWPIX = os.environ.get("LOWPIX", "/tmp/claude-0/s/822644595756/scratchpad/lp/lowpix-repo")
sys.path.insert(0, LOWPIX)
import numpy as np
from PIL import Image
import lowpix.convert as LC
from lowpix.build import export_model

CACHE = os.environ.get("PH_CACHE", "/tmp/claude-0/s/822644595756/scratchpad/lp/src")


# ------------------------------------------------------------------ loader: colour + ARM + normal maps + normals
CUR = {"nodes": None, "skip": None}


def load_full(path):
    """lowpix.convert.load_gltf, extended: vertex normals and per-material ARM / normal textures."""
    import base64, urllib.parse
    base = os.path.dirname(os.path.abspath(path))
    raw = open(path, "rb").read()
    bin_chunk = None
    if raw[:4] == b"glTF":
        jl = struct.unpack_from("<I", raw, 12)[0]
        js = json.loads(raw[20:20 + jl]); off = 20 + jl
        if off + 8 <= len(raw):
            bl = struct.unpack_from("<I", raw, off)[0]; bin_chunk = raw[off + 8: off + 8 + bl]
    else:
        js = json.loads(raw)

    def uri_bytes(uri):
        if uri.startswith("data:"):
            return base64.b64decode(uri.split(",", 1)[1])
        return open(os.path.join(base, urllib.parse.unquote(uri)), "rb").read()
    buffers = [bin_chunk if "uri" not in b else uri_bytes(b["uri"]) for b in js.get("buffers", [])]

    def accessor(i):
        a = js["accessors"][i]; n = LC._NC[a["type"]]; dt = np.dtype(LC._CT[a["componentType"]])
        out = np.zeros((a["count"], n), dt)
        if "bufferView" in a:
            bv = js["bufferViews"][a["bufferView"]]; buf = buffers[bv["buffer"]]
            start = bv.get("byteOffset", 0) + a.get("byteOffset", 0); stride = bv.get("byteStride", 0) or n * dt.itemsize
            if stride == n * dt.itemsize:
                out = np.frombuffer(buf, dt, a["count"] * n, start).reshape(-1, n)
            else:
                rows = np.frombuffer(buf, np.uint8, stride * (a["count"] - 1) + n * dt.itemsize, start)
                out = np.ascontiguousarray(np.lib.stride_tricks.as_strided(rows, (a["count"], n * dt.itemsize), (stride, 1))).view(dt).reshape(-1, n)
        out = out.astype(np.float64)
        if a.get("normalized") and dt.kind in "iu":
            out /= float(np.iinfo(dt).max)
        return out
    images = {}

    def image(i):
        if i not in images:
            im = js["images"][i]
            if "uri" in im:
                data = uri_bytes(im["uri"])
            else:
                bv = js["bufferViews"][im["bufferView"]]
                data = buffers[bv["buffer"]][bv.get("byteOffset", 0): bv.get("byteOffset", 0) + bv["byteLength"]]
            try:
                images[i] = LC._load_image(data)
            except Exception:
                images[i] = None
        return images[i]

    def tex_of(ref):
        if not ref:
            return None
        t = js["textures"][ref["index"]]
        return image(t["source"]) if "source" in t else None
    mats, arms, nors = [], [], []
    for m in js.get("materials", []):
        pbr = m.get("pbrMetallicRoughness", {})
        mats.append((tex_of(pbr.get("baseColorTexture")), np.array(pbr.get("baseColorFactor", [1, 1, 1, 1])[:3], float)))
        mr = tex_of(pbr.get("metallicRoughnessTexture")); ao = tex_of(m.get("occlusionTexture"))
        rf, mf = float(pbr.get("roughnessFactor", 1.0)), float(pbr.get("metallicFactor", 1.0))
        arms.append((mr, ao, rf, mf))
        nors.append(tex_of(m.get("normalTexture")))
    mesh = LC.MeshData()
    mesh.materials = mats + [(None, np.array([0.8, 0.8, 0.8]))]
    arms.append((None, None, 0.85, 0.0)); nors.append(None)
    default_mat = len(mats)
    Ns = []
    keep_re = [re.compile(r, re.I) for r in (CUR["nodes"] or [])]
    skip_re = [re.compile(r, re.I) for r in (CUR["skip"] or [])]

    def walk(ni, parent, kept):
        n = js["nodes"][ni]; W = parent @ LC._node_matrix(n)
        name = n.get("name", "")
        k = kept or (not keep_re) or any(r.search(name) for r in keep_re)
        if skip_re and any(r.search(name) for r in skip_re):
            return
        if "mesh" in n and k:
            mname = js["meshes"][n["mesh"]].get("name", "")
            if skip_re and any(r.search(mname) for r in skip_re):
                pass
            else:
                for p in js["meshes"][n["mesh"]]["primitives"]:
                    if p.get("mode", 4) != 4 or "POSITION" not in p["attributes"]:
                        continue
                    P = accessor(p["attributes"]["POSITION"])[:, :3]
                    P = P @ W[:3, :3].T + W[:3, 3]
                    NM = np.linalg.inv(W[:3, :3]).T
                    if "NORMAL" in p["attributes"]:
                        N = accessor(p["attributes"]["NORMAL"])[:, :3] @ NM.T
                    else:
                        N = np.zeros_like(P)
                    UV = accessor(p["attributes"]["TEXCOORD_0"])[:, :2] if "TEXCOORD_0" in p["attributes"] else None
                    idx = accessor(p["indices"])[:, 0].astype(np.int64) if "indices" in p else np.arange(len(P))
                    F = idx[: len(idx) // 3 * 3].reshape(-1, 3)
                    if np.linalg.det(W[:3, :3]) < 0:
                        F = F[:, ::-1]
                    mesh.add(P, UV, F, p.get("material", default_mat)); Ns.append(N)
        for c in n.get("children", []):
            walk(c, W, k if keep_re else False)
    scene = js.get("scenes", [{}])[js.get("scene", 0)] if js.get("scenes") else {"nodes": list(range(len(js.get("nodes", []))))}
    for r in scene.get("nodes", []):
        walk(r, np.eye(4), False)
    mesh.finish()
    N = np.concatenate(Ns)
    ln = np.linalg.norm(N, axis=1)
    bad = ln < 1e-8
    N[~bad] /= ln[~bad, None]
    if bad.any():  # missing normals: face normals
        fn = np.cross(mesh.V[mesh.F[:, 1]] - mesh.V[mesh.F[:, 0]], mesh.V[mesh.F[:, 2]] - mesh.V[mesh.F[:, 0]])
        acc = np.zeros_like(mesh.V)
        for k in range(3):
            np.add.at(acc, mesh.F[:, k], fn)
        acc /= np.maximum(np.linalg.norm(acc, axis=1, keepdims=True), 1e-12)
        N[bad] = acc[bad]
    mesh.N = N; mesh.arms = arms; mesh.nors = nors
    return mesh


# ------------------------------------------------------------------ capture the texel queries of convert()
REC = {"texels": [], "tri": None, "bary": None, "found": None, "mesh": None}
_orig_chart_texels = LC._chart_texels


def chart_texels_rec(face, density):
    out = _orig_chart_texels(face, density)
    REC["texels"].append((face, out[0], out[1]))
    return out


def sampler_call(self, Q, chunk=20000):
    mesh = self.mesh
    out = np.zeros((len(Q), 3)); found = np.zeros(len(Q), bool)
    TRI = np.zeros(len(Q), np.int64); BARY = np.zeros((len(Q), 3))
    for s in range(0, len(Q), chunk):
        q = Q[s:s + chunk]
        key = self._key(np.floor((q - self.lo) / self.h).astype(np.int64))
        pos = np.clip(np.searchsorted(self.ukeys, key), 0, len(self.ukeys) - 1)
        hit = self.ukeys[pos] == key; qi = np.nonzero(hit)[0]
        if not len(qi):
            continue
        st, ct = self.start[pos[qi]], self.count[pos[qi]]
        qid = np.repeat(qi, ct)
        idx = np.repeat(st - np.cumsum(np.r_[0, ct[:-1]]), ct) + np.arange(ct.sum())
        tri = self.tris[idx]
        d2, bary = LC._closest_on_tris(q[qid], self.td, tri)
        order = np.lexsort((d2, qid)); qid_s = qid[order]
        first = np.r_[True, qid_s[1:] != qid_s[:-1]]; pick = order[first]
        ok = d2[pick] <= self.reach ** 2
        pick, qsel = pick[ok], qid[pick][ok]
        out[s + qsel] = LC._shade_source(mesh, tri[pick], bary[pick])
        found[s + qsel] = True; TRI[s + qsel] = tri[pick]; BARY[s + qsel] = bary[pick]
    REC["tri"], REC["bary"], REC["found"], REC["mesh"] = TRI, BARY, found, mesh
    return out, found


LC._chart_texels = chart_texels_rec
LC.SurfaceSampler.__call__ = sampler_call
LC.load_model = lambda path: load_full(path)


# ------------------------------------------------------------------ PBR bake on the converted atlas
def nrm(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def bake(model, yaw):
    mesh = REC["mesh"]; tri, bary, found = REC["tri"], REC["bary"], REC["found"]
    V, F, UV = mesh.V, mesh.F, mesh.UV
    a = math.radians(yaw); R = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    N = mesh.N @ R.T if yaw else mesh.N
    # per source triangle tangent frame from its UVs (T = dP/du, Bup = -dP/dv: image-up, glTF uv origin top-left)
    p0, p1, p2 = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    t0, t1, t2 = UV[F[:, 0]], UV[F[:, 1]], UV[F[:, 2]]
    e1, e2 = p1 - p0, p2 - p0; d1, d2 = t1 - t0, t2 - t0
    det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    det = np.where(np.abs(det) < 1e-14, 1e-14, det)
    Tt = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / det[:, None]
    Bt = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) / det[:, None]
    AH, AW = model.atlas.shape[:2]
    arm = np.zeros((AH, AW, 3), np.float32); arm[..., 0] = 1.0; arm[..., 1] = 0.8
    nor = np.zeros((AH, AW, 3), np.float32); nor[..., 2] = 1.0
    off = 0
    for face, P, Nn in REC["texels"]:
        H, W = face.H, face.W; n = H * W
        sl = slice(off, off + n); off += n
        fnd = found[sl]; tr = tri[sl]; b = bary[sl]
        Nlo = nrm(Nn.reshape(-1, 3))
        idx, U, Vax, Nc = face._chart[0], face._chart[1], face._chart[2], face._chart[3]
        T = nrm(U[None, :] - Nlo * (Nlo @ U)[:, None]); B = nrm(np.cross(Nlo, T))
        if float(np.dot(np.cross(Nc, U), Vax)) < 0:  # keep B along the chart's image-up axis
            B = -B
        B = np.where(((B @ Vax) < 0)[:, None], -B, B)
        nobj = Nlo.copy(); armv = np.tile(np.array([1.0, 0.8, 0.0]), (n, 1))
        if fnd.any():
            fi = np.nonzero(fnd)[0]; ft = tr[fi]; fb = b[fi]
            ns = nrm(fb[:, :1] * N[F[ft, 0]] + fb[:, 1:2] * N[F[ft, 1]] + fb[:, 2:] * N[F[ft, 2]])
            uv = fb[:, :1] * UV[F[ft, 0]] + fb[:, 1:2] * UV[F[ft, 1]] + fb[:, 2:] * UV[F[ft, 2]]
            mats = mesh.M[ft]
            nm = ns.copy(); av = np.tile(np.array([1.0, 0.8, 0.0]), (len(fi), 1))
            for mi in np.unique(mats):
                sel = mats == mi
                ntex = mesh.nors[mi]
                if ntex is not None:
                    tn = LC._bilinear(ntex, uv[sel]) * 2 - 1
                    ts = Tt[ft[sel]]; bs = -Bt[ft[sel]]; nn = ns[sel]
                    ts = nrm(ts - nn * (ts * nn).sum(1, keepdims=True)); bs = nrm(bs - nn * (bs * nn).sum(1, keepdims=True))
                    nm[sel] = nrm(ts * tn[:, :1] + bs * tn[:, 1:2] + nn * np.maximum(tn[:, 2:], 0.05))
                mr, ao, rf, mf = mesh.arms[mi]
                r = np.full(sel.sum(), rf); m_ = np.full(sel.sum(), mf); o = np.ones(sel.sum())
                if mr is not None:
                    s_ = LC._bilinear(mr, uv[sel]); r = s_[:, 1] * rf; m_ = s_[:, 2] * mf
                    if ao is None and float(s_[:, 0].mean()) > 0.05:
                        o = s_[:, 0]
                elif mf >= 1.0 and mr is None:
                    m_ = np.zeros(sel.sum()) + (mf if mf < 1 else 0.0)
                if ao is not None:
                    o = LC._bilinear(ao, uv[sel])[:, 0]
                av[sel] = np.stack([o, r, m_], 1)
            nobj[fi] = nm; armv[fi] = av
        ts_n = np.stack([(nobj * T).sum(1), (nobj * B).sum(1), (nobj * Nlo).sum(1)], 1)
        ts_n[:, 2] = np.maximum(ts_n[:, 2], 0.05); ts_n = nrm(ts_n)
        x, y = face.rect
        nor[y:y + H, x:x + W] = ts_n.reshape(H, W, 3)
        arm[y:y + H, x:x + W] = armv.reshape(H, W, 3)
        g = 2
        for k in range(1, g + 1):  # gutter like lowpix
            for A in (nor, arm):
                A[y - k, x:x + W] = A[y, x:x + W]; A[y + H - 1 + k, x:x + W] = A[y + H - 1, x:x + W]
                A[y - g:y + H + g, x - k] = A[y - g:y + H + g, x]; A[y - g:y + H + g, x + W - 1 + k] = A[y - g:y + H + g, x + W - 1]
    nor8 = np.clip((nor * 0.5 + 0.5) * 255 + 0.5, 0, 255).astype(np.uint8)
    arm8 = np.clip(arm * 255 + 0.5, 0, 255).astype(np.uint8)
    return nor8, arm8


# ------------------------------------------------------------------ GLB post-process
def patch_glb(path, nor8, arm8, rough_mul=1.0):
    raw = open(path, "rb").read()
    jl = struct.unpack_from("<I", raw, 12)[0]; js = json.loads(raw[20:20 + jl]); off = 20 + jl
    bl = struct.unpack_from("<I", raw, off)[0]; binc = bytearray(raw[off + 8: off + 8 + bl])

    def add_img(data, mime):
        nonlocal binc
        while len(binc) % 4:
            binc += b"\0"
        js["bufferViews"].append({"buffer": 0, "byteOffset": len(binc), "byteLength": len(data)}); binc += data
        js["images"].append({"bufferView": len(js["bufferViews"]) - 1, "mimeType": mime})
        js["textures"].append({"sampler": 0, "source": len(js["images"]) - 1})
        return len(js["textures"]) - 1
    # base colour -> JPEG (opaque) to keep files small; the old PNG view is dropped from the buffer by rebuilding
    im0 = js["images"][0]; bv0 = js["bufferViews"][im0["bufferView"]]
    png = bytes(binc[bv0.get("byteOffset", 0): bv0.get("byteOffset", 0) + bv0["byteLength"]])
    rgba = Image.open(io.BytesIO(png)).convert("RGBA"); a = np.asarray(rgba)
    jb = io.BytesIO(); Image.fromarray(a[..., :3]).save(jb, "JPEG", quality=88); jb = jb.getvalue()
    # drop the png from the buffer (remove a multiple of 4 bytes so later views stay aligned), append the jpeg
    s0, l0 = bv0.get("byteOffset", 0), bv0["byteLength"]
    cut = l0 - (l0 % 4)
    binc = bytearray(binc[:s0]) + bytearray(binc[s0 + cut:])
    for bv in js["bufferViews"]:
        if bv is not bv0 and bv.get("byteOffset", 0) > s0:
            bv["byteOffset"] = bv.get("byteOffset", 0) - cut
    while len(binc) % 4:
        binc += b"\0"
    bv0["byteOffset"] = len(binc); bv0["byteLength"] = len(jb); binc += jb; im0["mimeType"] = "image/jpeg"
    nb = io.BytesIO(); Image.fromarray(nor8).save(nb, "JPEG", quality=92); ni = add_img(nb.getvalue(), "image/jpeg")
    ab = io.BytesIO(); Image.fromarray(arm8).save(ab, "JPEG", quality=90); ai = add_img(ab.getvalue(), "image/jpeg")
    js["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}]
    for m in js["materials"]:
        m.pop("extensions", None)
        m["alphaMode"] = "OPAQUE"; m.pop("alphaCutoff", None)
        pbr = m.setdefault("pbrMetallicRoughness", {})
        pbr["metallicRoughnessTexture"] = {"index": ai}; pbr["roughnessFactor"] = rough_mul; pbr["metallicFactor"] = 1.0
        m["normalTexture"] = {"index": ni}; m["occlusionTexture"] = {"index": ai}
    js.pop("extensionsUsed", None)
    js["buffers"][0]["byteLength"] = len(binc)
    jbytes = json.dumps(js, separators=(",", ":")).encode()
    while len(jbytes) % 4:
        jbytes += b" "
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jbytes) + 8 + len(binc))
    out += struct.pack("<II", len(jbytes), 0x4E4F534A) + jbytes + struct.pack("<II", len(binc), 0x004E4942) + bytes(binc)
    open(path, "wb").write(out)


# ------------------------------------------------------------------ driver
def run(item, out_dir):
    aid = item["id"]; name = item.get("name", aid)
    src_dir = os.path.join(CACHE, aid)
    gl = [f for f in os.listdir(src_dir) if f.endswith(".gltf")] if os.path.isdir(src_dir) else []
    src = os.path.join(src_dir, gl[0]) if gl else LC.polyhaven_fetch(aid, src_dir, res=item.get("res", "1k"))
    CUR["nodes"], CUR["skip"] = item.get("nodes"), item.get("skip")
    yaw = float(item.get("yaw", 0))
    h = item.get("height")
    if not h:  # real size: the source is in metres
        m0 = load_full(src); a = math.radians(yaw)
        R = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
        Vv = m0.V @ R.T; h = float(Vv[:, 1].max() - Vv[:, 1].min()) * float(item.get("scale", 1.0))
    REC["texels"] = []
    opts = {k: item[k] for k in ("tris", "atlas", "chart_angle", "density") if k in item}
    t0 = time.time()
    model = LC.convert(src, style="realistic", height=h, yaw=yaw, name=name, **opts)
    nor8, arm8 = bake(model, yaw)
    od = os.path.join(out_dir, name); rep = export_model(model, od, sheet=item.get("sheet", True))
    glb = os.path.join(od, f"{name}.glb")
    patch_glb(glb, nor8, arm8, item.get("rough", 1.0))
    Image.fromarray(nor8).save(os.path.join(od, f"{name}_normal.png")); Image.fromarray(arm8).save(os.path.join(od, f"{name}_arm.png"))
    tris = sum(len(f.tris) for i in model.instances for f in i.faces)
    print(f"ok {aid} -> {name}: h={h:.2f}m tris={tris} atlas={model.atlas.shape[1]}x{model.atlas.shape[0]} {os.path.getsize(glb) // 1024}KB {time.time() - t0:.0f}s", flush=True)
    return {"id": aid, "name": name, "height": h, "tris": tris, "kb": os.path.getsize(glb) // 1024}


if __name__ == "__main__":
    man = json.load(open(sys.argv[1])); out_dir = sys.argv[2]; only = set(sys.argv[3:])
    res = []
    for it in man["items"]:
        if only and it["id"] not in only and it.get("name") not in only:
            continue
        try:
            res.append(run(it, out_dir))
        except Exception as e:
            import traceback; traceback.print_exc()
            print("FAIL", it["id"], e, flush=True)
    json.dump(res, open(os.path.join(out_dir, "summary_%d.json" % int(time.time())), "w"), indent=1)
