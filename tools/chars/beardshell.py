#!/usr/bin/env python3
"""
SALTCROWN / CHARS - the beard "shell": short hair painted into the HD head's skin under the beard cards.

  python3 tools/chars/beardshell.py        (after tools/chars/hdhead.py; reads its hd.json / hd.bin, ~30 s)

The cards (hdhead.py make_beards) give a beard its volume and silhouette; seen from the front most of them lie flat on
the jaw, so the skin between them read as bare. The shell fills that: ~14k tapered strokes drawn in the head's UV space,
each following the hair's growth over the face (down the cheeks and chin, out and down off the upper lip, back under
the jaw), with the strand-shadowed hair between them. Output (shared by every HD head; one file per zone):

  public/models/chars/hd/beard_shell_<full|moustache|goatee|chops|soul|strap>.webp, 512 x 1024 over the atlas's head
  slot (x 0..528, y 0..1000 px): RGB = albedo detail (0.5 = x1), A = coverage. Strokes thin out with the style's
  beard_zone() (evaluated per texel), so the edges break up strand by strand.
"""
import os, sys, json, math
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from hdhead import beard_zone, SLOT, A, OUT  # noqa: E402

W, H, S = 512, 1024, 4  # output size, supersampling
# shell file -> the beard_zone()s it covers (src/chars/hd/hd.ts SHELL maps the look's beard styles onto these)
STYLES = {'full': ('full', 'must'), 'moustache': ('must',), 'goatee': ('goatee', 'must'), 'chops': ('chops',),
          'soul': ('soul',), 'strap': ('strap',)}


def must_zone(P, land):
    """the moustache: under the nose over the upper lip's edge, sweeping down past the mouth's corners"""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax, my = np.abs(x), land['mouthY']
    top = my + 0.13 - 0.25 * np.clip(ax / 0.4, 0, 1) ** 2
    bot = my - 0.055 - 0.22 * np.clip((ax - 0.15) / 0.25, 0, 1)
    return np.clip((top - y) / 0.03, 0, 1) * np.clip((y - bot) / 0.03, 0, 1) * np.clip((0.42 - ax) / 0.06, 0, 1) * (z > 1.0)


def raster_pos(P, T, C):
    """per-texel 3D position and triangle id over the canvas (W x H), from the head's UV layout"""
    pos = np.zeros((H, W, 3)); tid = np.full((H, W), -1, int)
    for ti, tri in enumerate(T):
        q = C[tri] / S
        x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, W - 1), min(y1, H - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        (ax, ay), (bx, by), (cx, cy) = q
        d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-9:
            continue
        l0 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / d
        l1 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / d
        l2 = 1 - l0 - l1
        m = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)
        if not m.any():
            continue
        p3 = l0[..., None] * P[tri[0]] + l1[..., None] * P[tri[1]] + l2[..., None] * P[tri[2]]
        sl = (slice(y0, y1 + 1), slice(x0, x1 + 1))
        pos[sl][m] = p3[m]; tid[sl][m] = ti
    return pos, tid


def main():
    j = json.load(open(os.path.join(OUT, 'hd.json')))
    b = open(os.path.join(OUT, 'hd.bin'), 'rb').read()
    h = j['parts']['head']
    n = h['n']
    P = np.frombuffer(b, np.float32, n * 3, h['pos']).reshape(n, 3).astype(float)
    UV = np.frombuffer(b, np.float32, n * 2, h['uv']).reshape(n, 2).astype(float)
    T = np.frombuffer(b, np.uint16, h['ni'], h['idx']).reshape(-1, 3).astype(int)
    sub = np.frombuffer(b, np.uint8, n, h['sub']) if 'sub' in h else np.zeros(n, np.uint8)
    land = j['land']
    sx0, sy0, sw, sh = SLOT['head']
    # uv (bottom-left origin) -> supersampled canvas px over the head slot
    C = np.stack([UV[:, 0] * A / sw * W * S, (1 - UV[:, 1]) * A / sh * H * S], 1)
    a, bb, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
    nrm = np.cross(bb - a, c - a)
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-12
    okT = np.isin(sub[T], (0, 3)).all(1)
    pos, tid = raster_pos(P, T, C)
    inside = (tid >= 0)
    inside[inside] &= okT[tid[inside]]
    flat = pos.reshape(-1, 3)
    mouthY = land['mouthY']
    for name, zs in STYLES.items():
        rng = np.random.default_rng(sum(ord(ch) for ch in name) + 7)
        zone = np.zeros(H * W)
        for z in zs:
            zone = np.maximum(zone, must_zone(flat, land) if z == 'must' else beard_zone(flat, land, z))
        zone = zone.reshape(H, W) * inside
        det = Image.new('L', (W * S, H * S), 90)   # between strands: hair in its own shadow (x0.7)
        # the shadowed undercoat in the zone's dense middle
        under = np.clip((zone - 0.35) / 0.45, 0, 1) * 0.78
        cov = Image.fromarray((under * 255).astype(np.uint8)).resize((W * S, H * S), Image.BILINEAR)
        dd, dc = ImageDraw.Draw(det), ImageDraw.Draw(cov)
        wz = (zone ** 0.8).ravel()
        if wz.sum() <= 0:
            continue
        count = int(0.2 * wz.sum()) + 60
        picks = rng.choice(H * W, size=count, p=wz / wz.sum())
        for px in picks:
            yy, xx = divmod(int(px), W)
            ti = tid[yy, xx]
            tri = T[ti]
            p = flat[px]
            nn = nrm[ti]
            x, y = p[0], p[1]
            # growth field: down the face, out and down off the upper lip, back toward the throat under the jaw
            must = 1.0 if (mouthY - 0.06 < y < mouthY + 0.3 and abs(x) < 0.4) else 0.0
            g = np.array([0.6 * np.sign(x) * must + rng.normal(0, 0.12), -1.0, -0.3])
            g -= nn * (g @ nn)
            gl = np.linalg.norm(g)
            if gl < 1e-6:
                continue
            g /= gl
            L = rng.uniform(0.06, 0.15) * (0.7 if must else 1.0)
            # local affine map 3D -> canvas px for this triangle
            e1, e2 = P[tri[1]] - P[tri[0]], P[tri[2]] - P[tri[0]]
            f1, f2 = C[tri[1]] - C[tri[0]], C[tri[2]] - C[tri[0]]
            G = np.array([[e1 @ e1, e1 @ e2], [e1 @ e2, e2 @ e2]])
            if abs(np.linalg.det(G)) < 1e-12:
                continue
            Gi = np.linalg.inv(G)

            def to_px(d):
                st = Gi @ np.array([e1 @ d, e2 @ d])
                return st[0] * f1 + st[1] * f2

            c0 = np.array([(xx + rng.random()) * S, (yy + rng.random()) * S])
            side = np.cross(g, nn)
            bend = rng.normal(0, 0.18)
            pts = [c0]
            for k in (1, 2, 3):
                t = k / 3
                pts.append(c0 + to_px(g * L * t + side * L * bend * t * t))
            val = float(np.clip(rng.normal(1.0, 0.22), 0.55, 1.6))
            wid = int(rng.choice((3, 4, 4, 5)))
            for k in range(3):
                q0, q1 = tuple(pts[k]), tuple(pts[k + 1])
                wk = max(2, wid - k)
                # root darker, tips catch the light
                dv = int(np.clip(val * (0.8 + 0.18 * k) * 0.5 * 255, 0, 255))
                dd.line([q0, q1], fill=dv, width=wk)
                dc.line([q0, q1], fill=255, width=wk)
        d8 = np.asarray(det.resize((W, H), Image.LANCZOS), np.uint8)
        a8 = np.asarray(cov.resize((W, H), Image.LANCZOS), np.uint8)
        out = np.stack([d8, d8, d8, a8], -1)
        f = os.path.join(OUT, 'beard_shell_%s.webp' % name)
        Image.fromarray(out, 'RGBA').save(f, quality=85, method=6, exact=True)
        print('wrote', os.path.basename(f), os.path.getsize(f) // 1024, 'KB', count, 'strokes')


if __name__ == '__main__':
    main()
