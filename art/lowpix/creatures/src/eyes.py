"""Eye-frame painter for the bestiary (hand-tuned analytic painting, 4x supersampled).

Every creature eye is a lowpix `card` on the head. The runtime swaps its UVs onto a strip of painted frames
(`<id>_eyes.png`: one column per state, row 0 = left eye, row 1 = right eye) and picks a frame by texture offset,
so blinks / moods never touch geometry. The 'open' frame is also baked into the card `art` for lowpix previews.
"""
from __future__ import annotations

import numpy as np
from PIL import Image

FRAMES = ["open", "blink", "happy", "angry", "ko", "wide", "sleep", "cross"]

# per frame: upper-lid cover (0 open .. 1 shut), lower-lid cover, look (x toward the nose, y down), pupil scale,
# lash-line shape for shut eyes ('flat' | 'arch' | 'droop'), angry tilt (extra cover at the nose corner)
STATES = {
    "open":  dict(up=None, lo=None, look=None, ps=1.0),
    "blink": dict(up=1.0, lo=0.0, shut="flat"),
    "happy": dict(up=1.0, lo=0.0, shut="arch"),
    "angry": dict(up=0.34, lo=0.12, look=(0.35, 0.1), ps=0.85, tilt=0.36),
    "ko":    dict(up=0.55, lo=0.05, look=(0.0, -1.05), ps=0.8),
    "wide":  dict(up=0.0, lo=0.0, look=(0.0, 0.0), ps=0.62, iris=0.86),
    "sleep": dict(up=1.0, lo=0.0, shut="droop"),
    "cross": dict(up=0.12, lo=0.0, look=(0.95, 0.12), ps=1.0),
}


def _hex(c):
    c = c.lstrip("#")
    return np.array([int(c[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def _smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0 + 1e-9), 0, 1)
    return t * t * (3 - 2 * t)


def _noise(shape, scale, seed):
    rng = np.random.default_rng(seed)
    h, w = shape
    g = rng.random((h // scale + 3, w // scale + 3)).astype(np.float32)
    im = Image.fromarray((g * 255).astype(np.uint8)).resize((w + scale * 2, h + scale * 2), Image.BICUBIC)
    return np.asarray(im, np.float32)[scale:scale + h, scale:scale + w] / 255.0


def paint_frame(d, state, side, W, H, ss=4):
    """RGBA uint8 (H, W). side: +1 left eye (nose at image-left), -1 right eye (nose at image-right)."""
    st = dict(STATES[state])
    w, h = W * ss, H * ss
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    x = (xx + 0.5) / w * 2 - 1          # -1..1 across the card
    y = (yy + 0.5) / h * 2 - 1          # -1 top .. 1 bottom
    nose = -1.0 if side > 0 else 1.0    # image-x direction of the nose
    hw, hh = d.get("open_w", 0.8), d.get("open_h", 0.62)
    cy = d.get("cy", 0.04)
    # almond opening: pointed corners, flatter lower lid, inner (nose) corner a touch lower
    u = np.clip(x / hw, -1.2, 1.2)
    prof = np.clip(1 - np.abs(u) ** d.get("corner", 1.7), 0, 1) ** 0.62
    tilt0 = d.get("tilt", 0.08) * (x * nose)
    top = cy - hh * prof + tilt0 * 0.5
    bot = cy + hh * d.get("lower", 0.78) * prof + tilt0 * 0.5
    inside = (np.abs(u) <= 1) & (y > top) & (y < bot)
    skin = _hex(d["skin"])
    skin_dk = _hex(d.get("skin_dark", d["skin"])) * 0.6
    rim_w = d.get("rim", 0.2)
    # skin rim around the opening (alpha), soft-edged in supersample then cut at 0.5 by the material
    hw2, hh2 = hw + rim_w * 0.55, hh + rim_w
    u2 = np.clip(x / hw2, -1.2, 1.2)
    prof2 = np.clip(1 - np.abs(u2) ** d.get("corner", 1.7), 0, 1) ** 0.55
    top2 = cy - hh2 * prof2 + tilt0 * 0.5
    bot2 = cy + (hh * d.get("lower", 0.78) + rim_w * 0.8) * prof2 + tilt0 * 0.5
    alpha = ((np.abs(u2) <= 1) & (y > top2) & (y < bot2)).astype(np.float32)
    dist_out = np.where(inside, 0.0, np.maximum(top - y, y - bot))
    n1 = _noise((h, w), 10 * ss, 3 + side)
    col = skin[None, None] * (0.82 + 0.3 * n1[..., None])
    # skin shading: crease above the eye, darker toward the opening
    crease = np.exp(-((y - (top - hh * 0.32)) / (0.07 + 0.0 * x)) ** 2) * (np.abs(u) < 1)
    col *= (1 - 0.45 * crease)[..., None]
    near = _smooth(0.22, 0.0, dist_out)
    col = col * (1 - 0.35 * near[..., None]) + skin_dk[None, None] * 0.35 * near[..., None]

    up = d.get("up", 0.36) if st.get("up") is None else st["up"]
    lo = d.get("lo", 0.06) if st.get("lo") is None else st["lo"]
    span = bot - top
    lid_y = top + span * np.clip(up + st.get("tilt", 0.0) * (x * nose * 0.5 + 0.5), 0, 1)
    low_y = bot - span * lo
    if up >= 1.0:  # shut: a lash line inside the opening
        k = st.get("shut", "flat")
        mid = top + span * (0.62 if k != "droop" else 0.7)
        if k == "arch":
            mid = top + span * (1.0 - 0.75 * np.clip(1 - u ** 2, 0, 1) ** 0.7)
        elif k == "droop":
            mid = mid + span * 0.12 * np.clip(1 - u ** 2, 0, 1)
        lid = inside.copy()
        lid_col = skin[None, None] * (0.78 + 0.25 * n1[..., None])
        lid_col *= (0.75 + 0.35 * _smooth(top - 0.05, mid, y))[..., None]          # lit lid dome
        col = np.where(lid[..., None], lid_col, col)
        lash = inside & (np.abs(y - mid) < 0.045 + 0.02 * (1 - np.abs(u)))
        col = np.where(lash[..., None], _hex(d.get("lash", "#0b0908"))[None, None], col)
        if k == "arch":  # cheek pushed up under a happy squint
            cheek = inside & (y > mid + 0.04)
            col = np.where(cheek[..., None], col * 1.25, col)
    else:
        ball = inside & (y > lid_y) & (y < low_y)
        lids = inside & ~ball
        lid_col = skin[None, None] * (0.8 + 0.25 * n1[..., None])
        col = np.where(lids[..., None], lid_col, col)
        # eyeball: sclera + iris + pupil
        sc = _hex(d.get("sclera", "#e8dccb"))
        lk = st.get("look") or (d.get("look_l") if side > 0 else d.get("look_r")) or (0.0, 0.0)
        ix = cy * 0 + lk[0] * nose * hw * 0.38
        iy = cy + lk[1] * hh * 0.45
        ri = d.get("iris_r", 0.48) * st.get("iris", 1.0) * hh * 1.25
        ax = (x - ix) / (ri * d.get("iris_sq", 1.0))
        ay = (y - iy) / ri
        r = np.sqrt(ax * ax + ay * ay)
        ball_col = sc[None, None] * (0.86 + 0.14 * _smooth(top, cy + hh, y))[..., None]
        ball_col *= (1 - 0.25 * (np.abs(u) ** 3))[..., None]   # corners darker
        iris = _hex(d.get("iris", "#c98a2a"))
        iris_dk = _hex(d.get("iris_dark", "#5a2f0c"))
        ang = np.arctan2(ay, ax)
        fib = 0.5 + 0.5 * np.sin(ang * d.get("fibres", 23) + _noise((h, w), 6 * ss, 11) * 6)
        ic = iris[None, None] * (0.75 + 0.35 * fib[..., None]) * (1.05 - 0.35 * r[..., None])
        ic = ic * (1 - 0.6 * _smooth(0.78, 1.0, r)[..., None]) + iris_dk[None, None] * 0.6 * _smooth(0.78, 1.0, r)[..., None]
        ic = ic * (1 - 0.35 * _smooth(0.45, 0.0, r)[..., None])
        eye_col = np.where((r < 1.0)[..., None], ic, ball_col)
        # pupil
        ps = st.get("ps", 1.0) * d.get("pupil", 0.42)
        kind = d.get("pupil_kind", "round")
        if kind == "hbar":
            pm = (np.abs(ax) / (ps * 1.55)) ** 4 + (np.abs(ay) / (ps * 0.62)) ** 4 < 1
        elif kind == "slit":
            pm = (np.abs(ax) / (ps * 0.34)) ** 2 + (np.abs(ay) / (ps * 1.7)) ** 2 < 1
        else:
            pm = r < ps
        eye_col = np.where((pm & (r < 1.0))[..., None], _hex(d.get("pupil_col", "#070606"))[None, None], eye_col)
        # wet highlight + lid shadow on the ball
        hl = ((x - (ix - 0.28 * ri)) ** 2 + (y - (iy - 0.38 * ri)) ** 2) < (0.17 * ri) ** 2
        hl2 = ((x - (ix + 0.32 * ri)) ** 2 + (y - (iy + 0.30 * ri)) ** 2) < (0.07 * ri) ** 2
        eye_col = np.where((hl | hl2)[..., None], np.array([0.97, 0.96, 0.92])[None, None], eye_col)
        shadow = _smooth(0.16, 0.0, y - lid_y)
        eye_col *= (1 - 0.55 * shadow)[..., None]
        col = np.where(ball[..., None], eye_col, col)
        # lash line along the lid edge and a wet lower rim
        lash = inside & (np.abs(y - lid_y) < 0.05)
        col = np.where(lash[..., None], _hex(d.get("lash", "#0b0908"))[None, None], col)
        wet = inside & (np.abs(y - low_y) < 0.03)
        col = np.where(wet[..., None], col * 0.55 + _hex(d.get("rim_wet", "#7a4a40"))[None, None] * 0.45, col)
    rgba = np.concatenate([np.clip(col, 0, 1), alpha[..., None]], -1)
    im = Image.fromarray((rgba * 255).astype(np.uint8), "RGBA").resize((W, H), Image.BOX)
    a = np.asarray(im).copy()
    a[..., 3] = np.where(a[..., 3] >= 128, 255, 0)
    return a


def eye_strip(d, W, H):
    """(len(FRAMES)*W) x (2*H) RGBA strip: row 0 left eye, row 1 right eye."""
    out = np.zeros((2 * H, len(FRAMES) * W, 4), np.uint8)
    for i, s in enumerate(FRAMES):
        out[0:H, i * W:(i + 1) * W] = paint_frame(d, s, +1, W, H)
        out[H:2 * H, i * W:(i + 1) * W] = paint_frame(d, s, -1, W, H)
    # transparent texels take the nearest opaque colour so filtering never pulls in black
    from lpkit import _bleed_rgb
    return Image.fromarray(_bleed_rgb(out, 8), "RGBA")


def eye_art(d, side, cols, rows, ncol=14):
    """lowpix card `art` + `art_key` approximating the open frame (previews only)."""
    a = paint_frame(d, "open", side, cols, rows)
    op = a[..., 3] >= 128
    px = a[..., :3][op].reshape(-1, 3).astype(np.float32)
    if len(px) == 0:
        return ["." * cols] * rows, {}
    # tiny k-means palette
    rng = np.random.default_rng(1)
    cen = px[rng.choice(len(px), min(ncol, len(px)), replace=False)]
    for _ in range(8):
        lab = np.argmin(((px[:, None] - cen[None]) ** 2).sum(-1), 1)
        for k in range(len(cen)):
            if (lab == k).any():
                cen[k] = px[lab == k].mean(0)
    chars = "abcdefghijklmnopqrstuvwxyz"
    full = np.full(op.shape, -1)
    full[op] = np.argmin(((px[:, None] - cen[None]) ** 2).sum(-1), 1)
    art = ["".join("." if v < 0 else chars[v] for v in row) for row in full]
    key = {chars[k]: "#%02x%02x%02x" % tuple(int(c) for c in cen[k]) for k in range(len(cen))}
    return art, key
