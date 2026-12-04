#!/usr/bin/env python3
"""
SALTCROWN / CHARS - real-fabric detail layers for the character bodies (fidelity pass).

  python3 tools/chars/fabrics.py        (downloads once into art/chars/.cache/fabric, ~20 s)

Sources (all CC0): Poly Haven rough_linen, caban, brown_leather, hessian_380, floral_jacquard; ambientCG Fabric034
(felt), Wicker005 (plaited straw), Metal038 (scratched steel). 1k albedo + OpenGL normal + roughness each.

Output: public/models/chars/fabric/fabrics.webp, a 1024 x (1024 * 8) strip, one layer per fabric in the order of
src/chars/limbo/gg/paint.ts FABRIC ids 1..8 (linen, wool, leather, canvas, brocade, felt, straw, metal):
  R, G = tangent-space normal x, y (OpenGL, +y up the fabric's v)
  B    = albedo detail: luminance over its local mean (large-scale shading flattened), 0.5 = x1.0, 1.0 = x2.0
  A    = roughness
The colour itself comes from the painted page; these layers only add the weave, grain, nap and wear under the light.
"""
import os, io, json, zipfile, subprocess
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
CACHE = os.path.join(ROOT, 'art', 'chars', '.cache', 'fabric')
OUT = os.path.join(ROOT, 'public', 'models', 'chars', 'fabric')
N = 1024
# id order = FABRIC in paint.ts (1-based there); (source, asset, detail blur radius px, detail contrast, normal strength)
LAYERS = [
    ('linen', 'ph', 'rough_linen', 48, 1.0, 1.0),
    ('wool', 'ph', 'caban', 64, 1.2, 1.0),
    ('leather', 'ph', 'brown_leather', 96, 1.0, 1.0),
    ('canvas', 'ph', 'hessian_380', 48, 1.0, 1.0),
    ('brocade', 'ph', 'floral_jacquard', 160, 1.3, 1.2),
    ('felt', 'acg', 'Fabric034', 64, 1.4, 1.0),
    ('straw', 'acg', 'Wicker005', 128, 1.0, 1.0),
    ('metal', 'acg', 'Metal038', 96, 1.0, 0.8),
]


def log(*a):
    print(*a, flush=True)


def fetch(url, path):
    if os.path.exists(path):
        return
    tmp = path + '.part'
    subprocess.run(['curl', '-sfL', '-o', tmp, url], check=True)
    os.replace(tmp, path)


def get_ph(asset):
    d = os.path.join(CACHE, asset)
    os.makedirs(d, exist_ok=True)
    meta = os.path.join(d, 'files.json')
    fetch('https://api.polyhaven.com/files/' + asset, meta)
    j = json.load(open(meta))
    out = {}
    for k, key in (('col', 'Diffuse'), ('nor', 'nor_gl'), ('rough', 'Rough')):
        url = j[key]['1k']['jpg']['url']
        p = os.path.join(d, k + '.jpg')
        fetch(url, p)
        out[k] = p
    return out


def get_acg(asset):
    d = os.path.join(CACHE, asset)
    os.makedirs(d, exist_ok=True)
    z = os.path.join(d, asset + '_1K-JPG.zip')
    fetch('https://ambientcg.com/get?file=%s_1K-JPG.zip' % asset, z)
    out = {}
    with zipfile.ZipFile(z) as zf:
        names = zf.namelist()
        for k, suf in (('col', '_Color.jpg'), ('nor', '_NormalGL.jpg'), ('rough', '_Roughness.jpg')):
            n = [x for x in names if x.endswith(suf)][0]
            p = os.path.join(d, k + '.jpg')
            if not os.path.exists(p):
                with open(p + '.part', 'wb') as f:
                    f.write(zf.read(n))
                os.replace(p + '.part', p)
            out[k] = p
    return out


def load(p, mode):
    im = Image.open(p).convert(mode)
    if im.size != (N, N):
        im = im.resize((N, N), Image.LANCZOS)
    return np.asarray(im, float) / 255


def blur_wrap(a, r):
    """box blur x3 with wrap-around (the layers tile)"""
    out = a.astype(float)
    k = max(1, int(r))
    for _ in range(3):
        for ax in (0, 1):
            c = np.cumsum(np.concatenate([np.take(out, range(-k, 0), ax), out, np.take(out, range(0, k + 1), ax)], ax), ax)
            hi = np.take(c, range(2 * k + 1, c.shape[ax]), ax)
            lo = np.take(c, range(0, c.shape[ax] - 2 * k - 1), ax)
            out = (hi - lo) / (2 * k + 1)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    strip = np.zeros((N * len(LAYERS), N, 4))
    for li, (name, src, asset, rad, con, nk) in enumerate(LAYERS):
        f = get_ph(asset) if src == 'ph' else get_acg(asset)
        col = load(f['col'], 'RGB')
        lin = np.where(col <= 0.04045, col / 12.92, ((col + 0.055) / 1.055) ** 2.4)
        L = lin @ np.array([0.2126, 0.7152, 0.0722])
        d = L / np.maximum(blur_wrap(L, rad), 1e-4)
        d = 1 + (d - 1) * con
        nor = load(f['nor'], 'RGB')
        n = nor * 2 - 1
        # high-pass: the scans' drape wrinkles would swirl across the painted folds; keep the weave and grain
        n[..., 0] -= blur_wrap(n[..., 0], rad)
        n[..., 1] -= blur_wrap(n[..., 1], rad)
        n[..., :2] *= nk
        n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
        rough = load(f['rough'], 'L')
        strip[li * N:(li + 1) * N, :, 0] = n[..., 0] * 0.5 + 0.5
        strip[li * N:(li + 1) * N, :, 1] = n[..., 1] * 0.5 + 0.5
        strip[li * N:(li + 1) * N, :, 2] = np.clip(d * 0.5, 0, 1)
        strip[li * N:(li + 1) * N, :, 3] = np.clip(rough, 0.05, 1)
        log(name, asset, 'detail sd %.3f' % d.std(), 'rough %.2f' % rough.mean())
    img = Image.fromarray((np.clip(strip, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
    path = os.path.join(OUT, 'fabrics.webp')
    img.save(path, quality=75, method=6, exact=True)
    log('wrote', path, os.path.getsize(path) // 1024, 'KB')


if __name__ == '__main__':
    main()
