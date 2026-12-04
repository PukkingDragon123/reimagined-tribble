#!/usr/bin/env python3
"""CARDS: build the 1K PBR sets in public/cards/pbr/<set>/{diff,nor,rough}.jpg from CC0 sources.
Sources (all CC0): Poly Haven rough_linen, fabric_leather_02, black_painted_planks; ambientCG Metal047B.
Run from the repo root:  python3 src/cards/tools/prep_textures.py
The UI kit's ui/pbr sets (brass, iron, darkwood, leather, leatherred, paper, gold) are used as they are (no copy)."""
import os, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.getcwd()
CACHE = os.path.join(ROOT, 'tools/ui-assets/.cache')
OUT = os.path.join(ROOT, 'public/cards/pbr')
N = 1024

def load(p, mode='RGB'):
    im = Image.open(p).convert(mode)
    if im.size != (N, N): im = im.resize((N, N), Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255.0

def save(a, p, q=88):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    a = np.clip(a * 255.0 + 0.5, 0, 255).astype(np.uint8)
    Image.fromarray(a).save(p, quality=q, optimize=True)
    print('wrote', os.path.relpath(p, ROOT), a.shape)

def noise(seed, scale, octaves=4):
    """tileable value-ish noise via blurred random fields summed over octaves (0..1)"""
    rng = np.random.default_rng(seed)
    acc = np.zeros((N, N), np.float32); amp = 1.0; tot = 0.0
    for o in range(octaves):
        cells = max(2, int(scale * (2 ** o)))
        f = rng.random((cells, cells)).astype(np.float32)
        big = np.tile(f, (3, 3))                                   # tileable: upsample a 3x3 tiling, keep the centre
        im = Image.fromarray((big * 255).astype(np.uint8)).resize((N * 3, N * 3), Image.BICUBIC)
        acc += np.asarray(im).astype(np.float32)[N:2 * N, N:2 * N] / 255.0 * amp; tot += amp; amp *= 0.5
    return acc / tot

def lum(a): return a[..., 0] * 0.299 + a[..., 1] * 0.587 + a[..., 2] * 0.114

# ---------------------------------------------------------------- scorched iron (ambientCG Metal047B)
def scorched():
    src = os.path.join(CACHE, 'acg/Metal047B')
    d = load(os.path.join(src, 'diff.jpg'))
    l = lum(d)[..., None]
    soot = noise(11, 3, 5)[..., None]
    # charred: mostly desaturated near-black iron with a warm rust undertone where the photo is brightest
    base = l * np.array([0.42, 0.36, 0.32]) + d * 0.18
    base *= 0.55 + 0.6 * soot
    heat = np.clip((noise(23, 2, 4) - 0.55) * 3.0, 0, 1)[..., None]       # blue-violet temper patches
    base = base * (1 - heat * 0.35) + heat * 0.35 * base * np.array([0.75, 0.8, 1.35])
    save(base, os.path.join(OUT, 'scorched/diff.jpg'))
    save(load(os.path.join(src, 'nor.jpg')), os.path.join(OUT, 'scorched/nor.jpg'))
    r = load(os.path.join(src, 'rough.jpg'), 'L')
    save(np.repeat(np.clip(r * 0.7 + 0.25 + (1 - soot[..., 0]) * 0.1, 0, 1)[..., None], 3, 2), os.path.join(OUT, 'scorched/rough.jpg'))

# ---------------------------------------------------------------- bandage linen (Poly Haven rough_linen)
def bandage():
    src = os.path.join(CACHE, 'ph/rough_linen')
    d = load(os.path.join(src, 'diff.jpg'))
    l = lum(d); l = (l - l.mean()) / (l.std() + 1e-6)
    stain = np.clip((noise(5, 2.5, 5) - 0.48) * 2.2, 0, 1)
    base = np.array([0.86, 0.80, 0.68]) + l[..., None] * 0.07
    base = base * (1 - stain[..., None] * 0.28) + stain[..., None] * 0.28 * np.array([0.62, 0.52, 0.38])
    save(base, os.path.join(OUT, 'bandage/diff.jpg'))
    save(load(os.path.join(src, 'nor.jpg')), os.path.join(OUT, 'bandage/nor.jpg'))
    save(load(os.path.join(src, 'rough.jpg')), os.path.join(OUT, 'bandage/rough.jpg'))

# ---------------------------------------------------------------- rawhide (Poly Haven fabric_leather_02)
def hide():
    src = os.path.join(CACHE, 'ph/fabric_leather_02')
    roll = lambda a: np.roll(a, N // 2, axis=1)                  # the photo's seam goes to the tile edge
    d = roll(load(os.path.join(src, 'diff.jpg')))
    l = lum(d); l = (l - l.mean()) / (l.std() + 1e-6)
    mott = noise(41, 4, 5)
    spots = np.clip((noise(43, 6, 3) - 0.62) * 4.0, 0, 1)
    base = np.array([0.62, 0.45, 0.30]) * (0.86 + 0.18 * mott[..., None]) + l[..., None] * 0.05
    base = base * (1 - spots[..., None] * 0.45) + spots[..., None] * 0.45 * np.array([0.30, 0.20, 0.13])
    save(base, os.path.join(OUT, 'hide/diff.jpg'))
    save(roll(load(os.path.join(src, 'nor.jpg'))), os.path.join(OUT, 'hide/nor.jpg'))
    save(roll(load(os.path.join(src, 'rough.jpg'))), os.path.join(OUT, 'hide/rough.jpg'))

# ---------------------------------------------------------------- tarred planks (Poly Haven black_painted_planks, the ship's 2K set)
def planks():
    src = os.path.join(ROOT, 'public/models/ship')
    d = load(os.path.join(src, 'black_painted_planks_diff.jpg'))
    tar = noise(61, 3, 4)[..., None]
    base = d * (0.85 + 0.3 * tar) * np.array([1.05, 0.98, 0.9])
    save(base, os.path.join(OUT, 'planks/diff.jpg'))
    save(load(os.path.join(src, 'black_painted_planks_nor.jpg')), os.path.join(OUT, 'planks/nor.jpg'))
    arm = load(os.path.join(src, 'black_painted_planks_arm.jpg'))
    r = np.clip(arm[..., 1] * 0.8 + 0.05 - tar[..., 0] * 0.12, 0, 1)     # tar is glossier
    save(np.repeat(r[..., None], 3, 2), os.path.join(OUT, 'planks/rough.jpg'))

if __name__ == '__main__':
    which = sys.argv[1:] or ['scorched', 'bandage', 'hide', 'planks']
    for w in which: globals()[w]()
