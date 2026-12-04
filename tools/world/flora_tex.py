"""Compose photo foliage cards for the flora system from ambientCG CC0 atlases (Foliage008 long blades -> palm frond
leaflets, Foliage006 strands -> grass tufts). Output: public/models/flora/{frond,grass}.png (RGBA) + *_n.jpg (normal).
Usage: python3 tools/world/flora_tex.py <dir with Foliage006/ Foliage008/ extracted 2K-JPG zips>"""
import sys, math, random, os
import numpy as np
from PIL import Image, ImageFilter

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models', 'flora')
os.makedirs(OUT, exist_ok=True)


def load(name):
    c = Image.open(f'{SRC}/{name}/{name}_2K-JPG_Color.jpg').convert('RGB')
    a = Image.open(f'{SRC}/{name}/{name}_2K-JPG_Opacity.jpg').convert('L')
    rgba = c.copy(); rgba.putalpha(a)
    return rgba, np.asarray(a, dtype=np.float32) / 255.0


def bands(profile, thr, gap=6):
    on = profile > thr; out = []; i = 0; n = len(on)
    while i < n:
        if on[i]:
            j = i
            while j < n and (on[j] or (j + gap < n and on[j:j + gap].any())): j += 1
            out.append((i, j)); i = j
        else: i += 1
    return out


def blades_rows(rgba, a):  # Foliage008: one horizontal blade per row band; returns crops oriented base->tip along +x
    res = []
    for y0, y1 in bands(a.sum(1), 3.0):
        if y1 - y0 < 12: continue
        sub = a[y0:y1]; xs = np.where(sub.sum(0) > 0.5)[0]
        if len(xs) < 200: continue
        x0, x1 = xs[0], xs[-1] + 1; crop = rgba.crop((x0, y0, x1, y1)); w = x1 - x0
        thick = sub[:, x0:x1].sum(0)  # thicker end = base
        if thick[: w // 5].mean() < thick[-w // 5:].mean(): crop = crop.transpose(Image.FLIP_LEFT_RIGHT)
        res.append(crop)
    return res


def blades_cols(rgba, a):  # Foliage006: strands in row bands, separated by column gaps; base at the bottom
    res = []
    for y0, y1 in bands(a.sum(1), 2.0, gap=40):
        sub = a[y0:y1]
        for x0, x1 in bands(sub.sum(0), 1.0, gap=3):
            if x1 - x0 < 4: continue
            ys = np.where(sub[:, x0:x1].sum(1) > 0.3)[0]
            if len(ys) < 120: continue
            res.append(rgba.crop((x0 - 2, y0 + ys[0], x1 + 2, y0 + ys[-1] + 1)))
    return res


def normal_from(img, strength=2.2):
    al = np.asarray(img.split()[3], dtype=np.float32) / 255.0
    lum = np.asarray(img.convert('L'), dtype=np.float32) / 255.0
    h = np.asarray(Image.fromarray(((al * 0.6 + lum * 0.4) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), dtype=np.float32) / 255.0
    dx = np.roll(h, -1, 1) - np.roll(h, 1, 1); dy = np.roll(h, -1, 0) - np.roll(h, 1, 0)
    nx, ny, nz = -dx * strength, dy * strength, np.ones_like(h); l = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / l, ny / l, nz / l], -1) * 0.5 + 0.5
    return Image.fromarray((n * 255).astype(np.uint8), 'RGB')


def grade(img, hue=None, sat=1.0, val=1.0):
    a = img.split()[3]; hsv = np.asarray(img.convert('RGB').convert('HSV'), dtype=np.float32)
    if hue is not None: hsv[..., 0] = hsv[..., 0] * 0.25 + hue * 255 * 0.75
    hsv[..., 1] *= sat; hsv[..., 2] *= val
    out = Image.fromarray(np.clip(hsv, 0, 255).astype(np.uint8), 'HSV').convert('RGB'); out.putalpha(a); return out


def frond(leaflets, seed, dry=False, W=1024, H=512):
    rnd = random.Random(seed); can = Image.new('RGBA', (W, H), (0, 0, 0, 0)); cy = H // 2
    # leaflets: both sides of the rachis, swept toward the tip, longest mid-frond
    items = []
    for side in (-1, 1):
        u = 0.05
        while u < 0.97:
            if not (dry and rnd.random() < 0.22):
                L = 250 * (0.42 + 0.58 * math.sin(math.pi * min(1.0, u * 1.05)) ** 0.7) * (1 - 0.35 * u ** 3) * rnd.uniform(0.86, 1.06)
                if dry and rnd.random() < 0.3: L *= rnd.uniform(0.35, 0.7)  # broken
                ang = math.radians(rnd.uniform(-4, 4) + 58 - 26 * u)
                items.append((u, side, L, ang))
            u += rnd.uniform(0.011, 0.016)
    rnd.shuffle(items)
    for u, side, L, ang in items:
        b = rnd.choice(leaflets); t = max(7, int(L / 17 * rnd.uniform(0.9, 1.25)))
        bl = b.resize((max(8, int(L)), t), Image.LANCZOS)
        shade = rnd.uniform(0.78, 1.08) * (0.86 + 0.14 * u)
        bl = grade(bl, None, rnd.uniform(0.85, 1.05), shade)
        deg = math.degrees(ang) * side  # PIL rotates counter-clockwise; side -1 = upper half (y up in image is -)
        r = bl.rotate(deg, resample=Image.BICUBIC, expand=True)
        bx, by = int(u * W), cy
        # place so the blade base sits on the rachis: base is the left end of the unrotated blade
        ox = bx - (r.width // 2 - int(math.cos(ang) * L / 2)); oy = by - (r.height // 2 + int(side * math.sin(ang) * L / 2))
        can.paste(r, (ox, oy), r)
    # rachis: tapered, pale yellow-green
    rach = np.zeros((H, W), np.float32)
    yy = np.arange(H)[:, None]; xx = np.arange(W)[None, :]
    half = 7.5 * (1 - xx / W) + 1.2
    rach = np.clip(half - np.abs(yy - cy), 0, 1)
    col = np.array([150, 150, 92], np.float32) if not dry else np.array([150, 118, 78], np.float32)
    shade = 0.75 + 0.25 * np.clip(1 - np.abs(yy - cy) / (half + 0.01), 0, 1)
    base = np.asarray(can, dtype=np.float32)
    for k in range(3): base[..., k] = base[..., k] * (1 - rach) + (col[k] * shade) * rach
    base[..., 3] = np.maximum(base[..., 3], rach * 255)
    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), 'RGBA')
    if dry: img = grade(img, 0.085, 0.55, 0.95)
    return img


def tuft(strands, seed, W=512, H=512, n=56):
    rnd = random.Random(seed); can = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    items = sorted([(rnd.random(), rnd.choice(strands)) for _ in range(n)], key=lambda x: x[0])
    for depth, s in items:
        h = int(H * rnd.uniform(0.42, 0.98)); w = max(6, int(s.width * h / s.height * rnd.uniform(1.0, 1.6)))
        b = s.resize((w, h), Image.LANCZOS); b = grade(b, 0.2 + rnd.uniform(-0.03, 0.05), rnd.uniform(0.5, 0.75), rnd.uniform(0.72, 1.05) * (0.82 + 0.18 * depth))  # sun-bleached olive, not lawn green
        ang = rnd.uniform(-24, 24); r = b.rotate(ang, resample=Image.BICUBIC, expand=True)
        bx = W // 2 + int(rnd.gauss(0, W * 0.12)); ox = bx - r.width // 2 - int(math.sin(math.radians(ang)) * h / 2); oy = H - r.height
        can.paste(r, (ox, oy), r)
    arr = np.asarray(can, dtype=np.float32)
    ao = np.clip(0.5 + (1 - np.arange(H)[:, None] / H) * 1.1, 0.5, 1.0)  # darker toward the roots
    for k in range(3): arr[..., k] *= ao
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA')


def bleed(img, radius=24):  # fill transparent texels with the nearby leaf colour (no dark / sky-coloured fringes under mipmapping)
    arr = np.asarray(img, dtype=np.float32); a = arr[..., 3:4] / 255.0
    pre = Image.fromarray(np.clip(np.concatenate([arr[..., :3] * a, a * 255], -1), 0, 255).astype(np.uint8), 'RGBA')
    b = np.asarray(pre.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32); w = np.maximum(b[..., 3:4] / 255.0, 1e-4)
    fill = b[..., :3] / w; out = arr.copy(); out[..., :3] = arr[..., :3] * a + fill * (1 - a)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA')


r8, a8 = load('Foliage008'); leaf = blades_rows(r8, a8)
r6, a6 = load('Foliage006'); strands = blades_cols(r6, a6)
print('leaflets', len(leaf), 'strands', len(strands))
fr = Image.new('RGBA', (1024, 1024)); fr.paste(frond(leaf, 3), (0, 0)); fr.paste(frond(leaf, 9, dry=True), (0, 512))
fr = bleed(fr); fr.save(f'{OUT}/frond.png', optimize=True); normal_from(fr).save(f'{OUT}/frond_n.jpg', quality=90)
gr = Image.new('RGBA', (1024, 512)); gr.paste(tuft(strands, 1), (0, 0)); gr.paste(tuft(strands, 2, n=40), (512, 0))
gr = bleed(gr); gr.save(f'{OUT}/grass.png', optimize=True); normal_from(gr, 1.6).save(f'{OUT}/grass_n.jpg', quality=90)
print('ok', OUT)
