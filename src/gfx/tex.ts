// Procedural pixel-art textures (crunchy, hand-pixelled look): hue-shifted ramps, clustered tones (never smooth
// gradients), faceted stones lit from the top-left, 1px grain/cracks/stitches. Every recipe is deterministic,
// tileable unless it is a decal/card, painted once and cached.
//   tex('deck')             -> standalone THREE.CanvasTexture (RepeatWrapping, NearestFilter, sRGB)
//   texCanvas('sail')       -> the painted canvas (for UI / thumbnails)
//   atlas()                 -> every recipe packed in one 2048 atlas (used by gfx/props worldMat: one material for
//                              the whole world, so islands/ships/props merge into a handful of draw calls)
// World texel density is TEXEL px per metre (32): a 64 px tile covers 2 m.
// Ported/adapted from the owner's projects: didactic-broccoli src/gfx/pix.js + textures.js (Pix painter, planks,
// masonry), Lerfolese src/gfx/art/tiles.js (clustered tones, faceted stones, barrel tiles, thatch, bark),
// fictional-octo-train src/gfx/pixel.ts (hue-shifted ramps, clustered dither, grime/drips/stains).
import * as THREE from 'three';
import { Rng, hash2 } from '../core/util';

export const TEXEL = 32; // px per metre

// ---------------------------------------------------------------- colour helpers
export const hexN = (s: string) => parseInt(s.replace('#', ''), 16);
const ch = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const pack = (r: number, g: number, b: number) => (Math.max(0, Math.min(255, Math.round(r))) << 16) | (Math.max(0, Math.min(255, Math.round(g))) << 8) | Math.max(0, Math.min(255, Math.round(b)));
export function mixC(a: number, b: number, t: number) { const A = ch(a), B = ch(b); return pack(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
export function shadeC(c: number, f: number) { const A = ch(c); return pack(A[0] * f, A[1] * f, A[2] * f); }
function rgbToHsl(c: number): [number, number, number] {
  let [r, g, b] = ch(c); r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  return [h, s, l];
}
function hslToC(h: number, s: number, l: number) {
  h = ((h % 1) + 1) % 1; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
  if (s === 0) return pack(l * 255, l * 255, l * 255);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  return pack(f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255);
}
/** Hue-shifted pixel-art ramp around a base colour (shadows drift cool/violet, lights warm/straw). dark -> light. */
export function makeRamp(base: number | string, steps = 6, spread = 0.55, hueShift = 0.045): number[] {
  const c = typeof base === 'string' ? hexN(base) : base; const [h, s, l] = rgbToHsl(c); const out: number[] = []; const mid = (steps - 1) / 2;
  for (let i = 0; i < steps; i++) {
    const t = (i - mid) / Math.max(1, mid);
    const nl = Math.max(0.04, Math.min(0.96, l + t * spread * (t < 0 ? l : 1 - l)));
    const toward = t < 0 ? 0.68 : 0.13; const dh = ((toward - h + 1.5) % 1) - 0.5;
    out.push(hslToC(h + Math.sign(dh) * Math.min(Math.abs(dh), Math.abs(t) * hueShift), s + (t < 0 ? -0.05 * -t : 0.04 * t), nl));
  }
  return out;
}
const R = (...c: string[]) => c.map(hexN);

/** Master ramps (dark -> light). Saturated sea, golden sand, warm wood, brass; shadows lean blue-violet. */
export const RAMPS = {
  wood: R('#24160f', '#422817', '#653c20', '#8a5429', '#ac6f36', '#c98f4c', '#e3b26c'),
  woodDark: R('#160d0c', '#2a1812', '#40241a', '#583222', '#72422b', '#8e5636'),
  deck: R('#2c1b12', '#4b2e1a', '#704623', '#95602d', '#b67d3c', '#d19e56', '#e9c47e'),
  drift: R('#2a2528', '#44393a', '#625446', '#837259', '#a39274', '#c4b596', '#e2d7ba'),
  paint: R('#5c5a66', '#837f86', '#a8a3a4', '#c7c2bc', '#dedad2', '#efece6', '#fbfaf6'),
  sand: R('#5c4127', '#8a6538', '#b38b4c', '#d3ab62', '#e8c67f', '#f5dda4', '#fff0c8'),
  sandWet: R('#2f2620', '#4a3b2b', '#6a553b', '#88704d', '#a48a60', '#bca276'),
  grass: R('#0f2419', '#173b1f', '#205424', '#2f6e28', '#468a2c', '#6aa333', '#9abc45', '#c8d46a'),
  jungle: R('#081812', '#0e2618', '#163a1e', '#205022', '#2e6826', '#44822c', '#64992f'),
  dirt: R('#21140e', '#382315', '#54361f', '#704a2a', '#8c6037', '#a87b4b', '#c29a66'),
  mud: R('#160f0c', '#271b13', '#3a2a1c', '#4e3924', '#634a2e', '#7c5f3d'),
  rock: R('#1b1a24', '#2b2933', '#3e3a43', '#555052', '#6e6862', '#8a8276', '#a99f8e', '#c9bfa8'),
  stone: R('#2a2830', '#433f45', '#5f5a5b', '#7d7671', '#9d958a', '#bbb2a2', '#d8cfbc', '#eee8d6'),
  moss: R('#122010', '#1c3314', '#2a4a18', '#3c631d', '#527d24', '#6e962e', '#90ae3e'),
  plaster: R('#857a75', '#a79c93', '#c5bcae', '#dcd5c6', '#ece7dc', '#f8f5ee'),
  terra: R('#3a1410', '#5e1f18', '#86311f', '#ad4a29', '#cc6636', '#e48b50', '#f4b27a'),
  thatch: R('#2e1d12', '#53391c', '#7e5c28', '#a77f36', '#c9a24c', '#e3c370', '#f5e0a0'),
  brass: R('#2a1a0c', '#4d3013', '#784e1b', '#a57024', '#c99437', '#e5ba58', '#f8de92'),
  gold: R('#3a1f0a', '#6a390c', '#a26010', '#d48c18', '#f2b92c', '#ffde62', '#fff4b4'),
  iron: R('#111219', '#1c1d26', '#2a2c37', '#3b3f4b', '#525866', '#6f7784', '#949ca5'),
  copper: R('#2a1210', '#4c2114', '#73341b', '#9a4c26', '#bf6a36', '#da8f52', '#efb87c'),
  verdi: R('#123030', '#1c4a44', '#2a6a5a', '#3e8c70', '#5eac86', '#8ccca2'),
  bone: R('#4a3d2f', '#6c5c47', '#927f61', '#b7a47f', '#d4c5a0', '#eadfc2', '#f9f3e2'),
  crab: R('#2a0a0e', '#4e1112', '#781c16', '#a2301b', '#c64a22', '#e06e2c', '#f39a46', '#fcc47a'),
  coral: R('#3a1424', '#682232', '#983a40', '#c25a4c', '#de7e5c', '#f0a676', '#fbcca0'),
  sail: R('#605648', '#857a68', '#a99d86', '#c9bea4', '#e0d7bf', '#f0ead7', '#fbf8ee'),
  rope: R('#2c1f14', '#503a22', '#785834', '#9f7a4a', '#c19d66', '#dec08a', '#f2dcb0'),
  navy: R('#0b1330', '#132453', '#1c397a', '#2752a2', '#3a6fc2', '#5f93dc', '#97bbf0'),
  red: R('#2a080c', '#4c0f15', '#76191b', '#a12a22', '#c6402c', '#e06440', '#f2946a'),
  leaf: R('#0b1f18', '#12331e', '#1b4c23', '#286828', '#3e842c', '#5e9e32', '#8cba44', '#bcd466'),
  bark: R('#211a16', '#3a2e26', '#544336', '#6e5946', '#8a7258', '#a68e70', '#c4ad8c'),
  sky: R('#3b3f52', '#5a5f73', '#7d8395', '#a1a6b3', '#c2c5cb', '#dddedf', '#f2f1ec'),
  paper: R('#584735', '#7f6b52', '#a6926f', '#c8b691', '#e0d3b2', '#f1e9d2', '#fcf8ea'),
  ink: R('#09080c', '#141019', '#211a27', '#2f2638'),
  water: R('#06202a', '#0a3140', '#0f4556', '#155c69', '#1f777c', '#33938e', '#5cb3a4', '#9ad6c4'),
  char: R('#0b0909', '#181212', '#261b17', '#36261d', '#4a3424', '#5e432c'),
  ember: R('#3a0c08', '#741a0c', '#b4320e', '#e45e16', '#fb9a2c', '#ffd264'),
  burlap: R('#2e2216', '#4c3a24', '#6e5634', '#8e7348', '#ad905e', '#c9ad7c'),
  leather: R('#1c0d0b', '#361911', '#552818', '#753a21', '#94512e', '#b26e40'),
  lilac: R('#2a2038', '#463656', '#665076', '#896e96', '#ad93b4', '#d0bcd2'),
};
export type RampName = keyof typeof RAMPS;

// ---------------------------------------------------------------- tileable value noise
function pnoise(x: number, y: number, Px: number, Py: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const h = (a: number, b: number) => hash2(((a % Px) + Px) % Px, ((b % Py) + Py) % Py, s);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Tileable fbm over a W x H canvas; `cell` = feature size in px. */
export function pfbm(x: number, y: number, W: number, H: number, cell: number, seed: number, oct = 3) {
  let t = 0, n = 0, a = 0.5; let Px = Math.max(1, Math.round(W / cell)), Py = Math.max(1, Math.round(H / cell));
  for (let i = 0; i < oct; i++) { t += pnoise((x / W) * Px, (y / H) * Py, Px, Py, seed + i * 13) * a; n += a; a *= 0.5; Px *= 2; Py *= 2; }
  return t / n;
}

// ---------------------------------------------------------------- the painter
export class Pix {
  w: number; h: number; d: Uint8ClampedArray; wrap: boolean; rng: Rng;
  constructor(w: number, h: number, seed = 1, wrap = true) { this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4); this.wrap = wrap; this.rng = new Rng(seed * 7919 + 17); }
  r() { return this.rng.next(); }
  ri(a: number, b: number) { return Math.floor(a + this.r() * (b - a + 1)); }
  private ix(x: number, y: number) {
    x = Math.floor(x); y = Math.floor(y);
    if (this.wrap) { x = ((x % this.w) + this.w) % this.w; y = ((y % this.h) + this.h) % this.h; } else if (x < 0 || y < 0 || x >= this.w || y >= this.h) return -1;
    return (y * this.w + x) * 4;
  }
  px(x: number, y: number, c: number, a = 255) {
    const i = this.ix(x, y); if (i < 0) return this;
    if (a >= 255) { this.d[i] = (c >> 16) & 255; this.d[i + 1] = (c >> 8) & 255; this.d[i + 2] = c & 255; this.d[i + 3] = 255; }
    else if (a > 0) { const k = a / 255; this.d[i] += (((c >> 16) & 255) - this.d[i]) * k; this.d[i + 1] += (((c >> 8) & 255) - this.d[i + 1]) * k; this.d[i + 2] += ((c & 255) - this.d[i + 2]) * k; this.d[i + 3] = Math.max(this.d[i + 3], a); }
    return this;
  }
  get(x: number, y: number) { const i = this.ix(x, y); return i < 0 ? 0 : (this.d[i] << 16) | (this.d[i + 1] << 8) | this.d[i + 2]; }
  alpha(x: number, y: number) { const i = this.ix(x, y); return i < 0 ? 0 : this.d[i + 3]; }
  erase(x: number, y: number) { const i = this.ix(x, y); if (i >= 0) this.d[i + 3] = 0; }
  /** multiply one pixel's brightness */
  mul(x: number, y: number, f: number) { const i = this.ix(x, y); if (i < 0) return; this.d[i] *= f; this.d[i + 1] *= f; this.d[i + 2] *= f; }
  fill(c: number) { return this.rect(0, 0, this.w, this.h, c); }
  rect(x: number, y: number, w: number, h: number, c: number, a = 255) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c, a); return this; }
  frame(x: number, y: number, w: number, h: number, c: number) { for (let i = 0; i < w; i++) { this.px(x + i, y, c); this.px(x + i, y + h - 1, c); } for (let j = 0; j < h; j++) { this.px(x, y + j, c); this.px(x + w - 1, y + j, c); } return this; }
  hline(x0: number, x1: number, y: number, c: number, a = 255) { for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.px(x, y, c, a); return this; }
  vline(x: number, y0: number, y1: number, c: number, a = 255) { for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) this.px(x, y, c, a); return this; }
  line(x0: number, y0: number, x1: number, y1: number, c: number, a = 255) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1; let err = dx + dy;
    for (let n = 0; n < 4096; n++) { this.px(x0, y0, c, a); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
    return this;
  }
  thick(x0: number, y0: number, x1: number, y1: number, t: number, c: number) { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) + 1; for (let i = 0; i <= n; i++) { const k = i / n; this.ellipse(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, t / 2, t / 2, c); } return this; }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: number, a = 255) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; if (dx * dx + dy * dy <= 1) this.px(x, y, c, a);
    }
    return this;
  }
  poly(pts: number[][], c: number, a = 255) {
    let minY = Infinity, maxY = -Infinity; for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const xs: number[] = []; const yy = y + 0.5;
      for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; if ((p[1] <= yy && q[1] > yy) || (q[1] <= yy && p[1] > yy)) xs.push(p[0] + ((yy - p[1]) / (q[1] - p[1])) * (q[0] - p[0])); }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.round(xs[k]); x < Math.round(xs[k + 1]); x++) this.px(x, y, c, a);
    }
    return this;
  }
  /** brightness noise ±amt */
  noise(amt = 0.05) { for (let i = 0; i < this.d.length; i += 4) { const k = 1 + (this.r() * 2 - 1) * amt; this.d[i] *= k; this.d[i + 1] *= k; this.d[i + 2] *= k; } return this; }
  speckle(n: number, colors: number[], a = 255, x = 0, y = 0, w = this.w, h = this.h) { for (let k = 0; k < n; k++) this.px(x + Math.floor(this.r() * w), y + Math.floor(this.r() * h), colors[Math.floor(this.r() * colors.length)], a); return this; }
  /** dithered soft blob */
  blotch(cx: number, cy: number, rad: number, c: number, strength = 0.4) {
    for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) { const d = Math.sqrt(x * x + y * y) / rad; if (d > 1 || this.r() < d * 0.6) continue; this.px(cx + x, cy + y, c, 255 * strength * (1 - d * d)); }
    return this;
  }
  /** clustered flat tones: tileable fbm thresholded into ramp[tones[k]] (no gradients). */
  cluster(ramp: number[], tones: number[], cell = 14, seed = 1, spread = 0.6, x0 = 0, y0 = 0, w = this.w, h = this.h) {
    const n = tones.length;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const v = pfbm(x, y, this.w, this.h, cell, seed); let k = 0;
      while (k < n - 1 && v > 0.5 + ((k + 1) / n - 0.5) * spread) k++;
      this.px(x, y, ramp[tones[k]]);
    }
    return this;
  }
  /** shift a pixel up/down its ramp (finds the nearest ramp entry) */
  tone(x: number, y: number, ramp: number[], dt: number) {
    const c = this.get(x, y); let bi = 0, bd = 1e9;
    for (let i = 0; i < ramp.length; i++) { const A = ch(c), B = ch(ramp[i]); const d = (A[0] - B[0]) ** 2 + (A[1] - B[1]) ** 2 + (A[2] - B[2]) ** 2; if (d < bd) { bd = d; bi = i; } }
    this.px(x, y, ramp[Math.max(0, Math.min(ramp.length - 1, bi + dt))]);
  }
  /** faceted pebble/stone: jittered n-gon, flat table, lit top-left rim, shaded bottom-right, dark contact line */
  stone(cx: number, cy: number, rx: number, ry: number, ramp: number[], base: number, o: { n?: number; jit?: number; rot?: number; outline?: number; lit?: number } = {}) {
    const n = o.n ?? 7, jit = o.jit ?? 0.3, rot = o.rot ?? this.r() * 6.28;
    const pts: number[][] = []; for (let i = 0; i < n; i++) { const a = rot + (i / n) * Math.PI * 2; const k = 1 + (this.r() - 0.5) * jit; pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]); }
    const inside = (x: number, y: number) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) { const pi = pts[i], pj = pts[j]; if ((pi[1] > y) !== (pj[1] > y) && x < ((pj[0] - pi[0]) * (y - pi[1])) / (pj[1] - pi[1]) + pi[0]) c = !c; } return c; };
    const x0 = Math.floor(cx - rx * 1.3) - 1, x1 = Math.ceil(cx + rx * 1.3) + 1, y0 = Math.floor(cy - ry * 1.3) - 1, y1 = Math.ceil(cy + ry * 1.3) + 1;
    const W = x1 - x0 + 1, H = y1 - y0 + 1; const m = new Uint8Array(W * H);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inside(x + 0.5, y + 0.5)) m[(y - y0) * W + (x - x0)] = 1;
    const at = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && m[(y - y0) * W + (x - x0)] === 1;
    const L = ramp.length - 1, lit = o.lit ?? 1;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!at(x, y)) continue;
      let t = base;
      const up = !at(x, y - 1), left = !at(x - 1, y), down = !at(x, y + 1), right = !at(x + 1, y);
      if (up || left) t += lit; else if (down || right) t -= 1;
      else { const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; if (dx + dy < -0.9) t += lit; else if (dx + dy > 0.8) t -= 1; }
      this.px(x, y, ramp[Math.max(0, Math.min(L, t))]);
    }
    const oc = o.outline ?? 0;
    if (oc >= 0) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (at(x, y)) continue;
      if (at(x, y - 1) || at(x - 1, y)) this.px(x, y, ramp[oc]);
      else if (at(x + 1, y) || at(x, y + 1)) this.px(x, y, ramp[Math.min(L, oc + 1)], 160);
    }
    return this;
  }
  /** 1px darker outline around opaque pixels of an alpha card */
  outline(c: number, inner = false) {
    const src = this.d.slice(); const W = this.w, H = this.h; const op = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && src[(y * W + x) * 4 + 3] > 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (inner) { if (op(x, y) && (!op(x - 1, y) || !op(x + 1, y) || !op(x, y - 1) || !op(x, y + 1))) this.px(x, y, c); }
      else if (!op(x, y) && (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1))) { const i = (y * W + x) * 4; this.d[i] = (c >> 16) & 255; this.d[i + 1] = (c >> 8) & 255; this.d[i + 2] = c & 255; this.d[i + 3] = 255; }
    }
    return this;
  }
  /** vertical grime runs from y0 */
  drips(c: number, count: number, y0: number, maxLen: number, a = 90) { for (let k = 0; k < count; k++) { const x = this.ri(0, this.w - 1); const len = this.ri(Math.floor(maxLen * 0.3), maxLen); for (let y = 0; y < len; y++) this.px(x + (this.r() < 0.08 ? 1 : 0), y0 + y, c, a * (1 - y / len)); } return this; }
  crack(x: number, y: number, len: number, c: number, dir: 'v' | 'h' = 'v') { for (let i = 0; i < len; i++) { this.px(x, y, c); if (dir === 'v') { y++; x += this.r() < 0.5 ? 0 : this.r() < 0.5 ? -1 : 1; } else { x++; y += this.r() < 0.5 ? 0 : this.r() < 0.5 ? -1 : 1; } } return this; }
  /** stamp a 5x7 bitmap-font string */
  text(str: string, x: number, y: number, c: number, scale = 1, shadow?: number) {
    let cx = x;
    for (const chr of str.toUpperCase()) {
      const g = FONT[chr]; if (!g) { cx += 4 * scale; continue; }
      for (let j = 0; j < g.length; j++) for (let i = 0; i < g[j].length; i++) if (g[j][i] === '#') {
        if (shadow != null) this.rect(cx + i * scale + 1, y + j * scale + 1, scale, scale, shadow);
        this.rect(cx + i * scale, y + j * scale, scale, scale, c);
      }
      cx += (g[0].length + 1) * scale;
    }
    return cx - x;
  }
  canvas() { const c = document.createElement('canvas'); c.width = this.w; c.height = this.h; const ctx = c.getContext('2d')!; ctx.putImageData(new ImageData(this.d as any, this.w, this.h), 0, 0); return c; }
}
export const textWidth = (s: string, scale = 1) => [...s.toUpperCase()].reduce((a, c) => a + ((FONT[c]?.[0].length ?? 3) + 1) * scale, 0) - scale;

// 5x7 (variable width) bitmap font for signs/posters
const FONT: Record<string, string[]> = {
  A: ['.##.', '#..#', '#..#', '####', '#..#', '#..#', '#..#'], B: ['###.', '#..#', '#..#', '###.', '#..#', '#..#', '###.'], C: ['.###', '#...', '#...', '#...', '#...', '#...', '.###'],
  D: ['###.', '#..#', '#..#', '#..#', '#..#', '#..#', '###.'], E: ['####', '#...', '#...', '###.', '#...', '#...', '####'], F: ['####', '#...', '#...', '###.', '#...', '#...', '#...'],
  G: ['.###', '#...', '#...', '#.##', '#..#', '#..#', '.###'], H: ['#..#', '#..#', '#..#', '####', '#..#', '#..#', '#..#'], I: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###'],
  K: ['#..#', '#.#.', '##..', '#...', '##..', '#.#.', '#..#'], L: ['#...', '#...', '#...', '#...', '#...', '#...', '####'], M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#..#', '##.#', '##.#', '#.##', '#.##', '#..#', '#..#'], O: ['.##.', '#..#', '#..#', '#..#', '#..#', '#..#', '.##.'], P: ['###.', '#..#', '#..#', '###.', '#...', '#...', '#...'],
  R: ['###.', '#..#', '#..#', '###.', '#.#.', '#..#', '#..#'], S: ['.###', '#...', '#...', '.##.', '...#', '...#', '###.'], T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#..#', '#..#', '#..#', '#..#', '#..#', '#..#', '.##.'], V: ['#...#', '#...#', '#...#', '#...#', '.#.#.', '.#.#.', '..#..'], W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'], X: ['#...#', '.#.#.', '.#.#.', '..#..', '.#.#.', '.#.#.', '#...#'],
  '0': ['.##.', '#..#', '#.##', '##.#', '#..#', '#..#', '.##.'], '1': ['.#.', '##.', '.#.', '.#.', '.#.', '.#.', '###'], '2': ['.##.', '#..#', '...#', '..#.', '.#..', '#...', '####'],
  '3': ['###.', '...#', '...#', '.##.', '...#', '...#', '###.'], '4': ['#..#', '#..#', '#..#', '####', '...#', '...#', '...#'], '5': ['####', '#...', '###.', '...#', '...#', '#..#', '.##.'],
  '6': ['.##.', '#...', '#...', '###.', '#..#', '#..#', '.##.'], '7': ['####', '...#', '..#.', '..#.', '.#..', '.#..', '.#..'], '8': ['.##.', '#..#', '#..#', '.##.', '#..#', '#..#', '.##.'],
  '9': ['.##.', '#..#', '#..#', '.###', '...#', '...#', '.##.'], '!': ['#', '#', '#', '#', '#', '.', '#'], '.': ['.', '.', '.', '.', '.', '.', '#'], '-': ['...', '...', '...', '###', '...', '...', '...'],
};

// ---------------------------------------------------------------- shared painting routines
type P = Pix;
const RM = RAMPS;
/** wooden planks running along u (horizontal). plank = height in px. */
function planks(p: P, ramp: number[], plank: number, o: { base?: number; vary?: number; joints?: number; nails?: boolean; knots?: number; seam?: number; worn?: number; seed?: number } = {}) {
  const base = o.base ?? 4, L = ramp.length - 1;
  for (let y0 = 0, k = 0; y0 < p.h; y0 += plank, k++) {
    const v = hash2(k, 3, o.seed ?? 1); const t0 = base + (v < (o.vary ?? 0.25) ? -1 : v > 1 - (o.vary ?? 0.25) ? 1 : 0);
    for (let y = y0; y < y0 + plank; y++) for (let x = 0; x < p.w; x++) {
      const g = pfbm(x * 0.35, y * 2.2, p.w * 0.35, p.h * 2.2, 6, k * 7 + (o.seed ?? 1), 2);
      p.px(x, y, ramp[Math.max(0, Math.min(L, t0 + (g > 0.66 ? 1 : g < 0.32 ? -1 : 0)))]);
    }
    // grain streaks
    for (let i = 0; i < p.w / 5; i++) { const gx = p.ri(0, p.w - 1), gy = y0 + 1 + p.ri(0, plank - 3), gl = p.ri(3, 12); p.hline(gx, gx + gl, gy, ramp[Math.max(0, t0 - 1)]); }
    p.hline(0, p.w - 1, y0, ramp[Math.min(L, t0 + 1)]);                       // lit top edge
    p.hline(0, p.w - 1, y0 + plank - 1, ramp[o.seam ?? 0]);                  // caulked seam
    const nj = o.joints ?? 1;
    for (let j = 0; j < nj; j++) {
      const jx = Math.floor(hash2(k, 9 + j, o.seed ?? 1) * p.w);
      p.vline(jx, y0, y0 + plank - 2, ramp[Math.max(0, (o.seam ?? 0) + 1)]); p.vline(jx + 1, y0, y0 + plank - 2, ramp[Math.min(L, t0 + 1)]);
      if (o.nails !== false) { p.px(jx - 2, y0 + 2, ramp[0]); p.px(jx - 2, y0 + plank - 3, ramp[0]); p.px(jx + 3, y0 + 2, ramp[0]); p.px(jx + 3, y0 + plank - 3, ramp[0]); }
    }
    if (hash2(k, 5, o.seed ?? 1) < (o.knots ?? 0.5)) { const kx = Math.floor(hash2(k, 6, o.seed ?? 1) * p.w), ky = y0 + 2 + Math.floor(hash2(k, 7, o.seed ?? 1) * Math.max(1, plank - 4)); p.ellipse(kx + 0.5, ky + 0.5, 2, 1.3, ramp[Math.max(0, t0 - 2)]); p.px(kx, ky, ramp[Math.max(0, t0 - 3)]); p.px(kx - 1, ky - 1, ramp[Math.min(L, t0 + 1)]); }
  }
  if (o.worn) for (let i = 0; i < o.worn; i++) p.blotch(p.ri(0, p.w), p.ri(0, p.h), p.ri(3, 7), ramp[L], 0.25);
}
/** ashlar blocks in courses with mortar; blocks faceted (lit top/left, dark bottom/right). */
function masonry(p: P, ramp: number[], mortar: number[], rows: number, wmin: number, wmax: number, o: { base?: number; seed?: number; moss?: number; cracks?: number; bevel?: number } = {}) {
  const rh = p.h / rows; const L = ramp.length - 1; const base = o.base ?? 4;
  p.cluster(mortar, [2, 3], 8, (o.seed ?? 1) + 50);
  for (let j = 0; j < rows; j++) {
    let x = Math.floor(hash2(j, 1, o.seed ?? 1) * wmax); const start = x;
    while (x < start + p.w - 2) {
      const w = Math.round(wmin + hash2(x, j, o.seed ?? 1) * (wmax - wmin)); const y0 = Math.round(j * rh), y1 = Math.round((j + 1) * rh) - 1;
      const t = base + (hash2(x, j + 9, o.seed ?? 1) < 0.25 ? -1 : hash2(x, j + 5, o.seed ?? 1) > 0.8 ? 1 : 0);
      const bw = Math.min(w, start + p.w - 1 - x);
      for (let yy = y0; yy < y1; yy++) for (let xx = x; xx < x + bw - 1; xx++) {
        const g = pfbm(xx, yy, p.w, p.h, 5, (o.seed ?? 1) + 3, 2);
        let tt = t + (g > 0.68 ? 1 : g < 0.3 ? -1 : 0);
        if (yy === y0 || xx === x) tt = t + 1; else if (yy === y1 - 1 || xx === x + bw - 2) tt = t - 1;
        p.px(xx, yy, ramp[Math.max(0, Math.min(L, tt))]);
      }
      p.hline(x, x + bw - 2, y1, ramp[Math.max(0, t - 3)]); p.vline(x + bw - 1, y0, y1, ramp[Math.max(0, t - 3)]);
      if (hash2(x, j, 77) < (o.cracks ?? 0.15)) p.crack(x + 2 + p.ri(0, Math.max(1, bw - 6)), y0 + 1, p.ri(2, Math.max(2, Math.round(rh) - 3)), ramp[Math.max(0, t - 2)]);
      x += w;
    }
  }
  if (o.moss) for (let i = 0; i < o.moss; i++) { const mx = p.ri(0, p.w), my = Math.round(p.ri(1, rows) * rh) - 1; for (let k = 0; k < p.ri(2, 6); k++) { p.px(mx + k, my - (k % 2), RM.moss[p.ri(3, 5)]); p.px(mx + k, my - 1 - (k % 3 === 0 ? 1 : 0), RM.moss[p.ri(2, 4)]); } }
}
/** grass blade ticks: shadow pixel at the root, lit tips */
function blades(p: P, ramp: number[], n: number, hmin = 2, hmax = 4) {
  const L = ramp.length - 1;
  for (let i = 0; i < n; i++) {
    const x = p.ri(0, p.w - 1), y = p.ri(0, p.h - 1), h = p.ri(hmin, hmax), lean = p.r() < 0.35 ? (p.r() < 0.5 ? -1 : 1) : 0;
    const v = Math.min(L - 2, Math.max(1, 2 + p.ri(0, 2)));
    p.px(x, y + 1, ramp[Math.max(0, v - 2)]);
    for (let k = 0; k < h; k++) p.px(x + (k >= h - 1 ? lean : 0), y - k, ramp[Math.min(L, v + (k >= h - 2 ? 2 : 1))]);
  }
}
function flowers(p: P, n: number, cols: number[][]) { for (let i = 0; i < n; i++) { const x = p.ri(0, p.w - 1), y = p.ri(0, p.h - 1); const c = cols[i % cols.length]; p.px(x, y, c[1]); p.px(x + 1, y, c[0]); p.px(x, y + 1, c[0]); p.px(x - 1, y, c[0]); p.px(x, y - 1, c[2] ?? c[0]); } }
/** cloth weave shimmer */
function weave(p: P, ramp: number[], amt = 1) { for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if ((x + y) % 2 === 0 && y % 4 < 2) p.tone(x, y, ramp, -amt); }

// ---------------------------------------------------------------- recipes
interface Recipe { w: number; h: number; wrap?: boolean; alpha?: boolean; draw: (p: Pix) => void }
const rec = (w: number, h: number, draw: (p: Pix) => void, wrap = true): Recipe => ({ w, h, draw, wrap });
/** tileable with transparency (nets, lattices): wraps like a texture, cut out like a card */
const recA = (w: number, h: number, draw: (p: Pix) => void): Recipe => ({ w, h, draw, wrap: true, alpha: true });

const RECIPES = {
  // ---------- wood
  deck: rec(64, 64, (p) => planks(p, RM.deck, 8, { base: 4, joints: 1, knots: 0.45, worn: 6, seed: 3 })),
  wood: rec(64, 64, (p) => planks(p, RM.wood, 8, { base: 4, joints: 1, knots: 0.5, seed: 5 })),
  woodDark: rec(64, 64, (p) => planks(p, RM.woodDark, 8, { base: 3, joints: 1, knots: 0.4, seed: 6 })),
  drift: rec(64, 64, (p) => { planks(p, RM.drift, 8, { base: 4, joints: 1, knots: 0.6, seed: 8, nails: false }); for (let i = 0; i < 10; i++) p.crack(p.ri(0, 63), p.ri(0, 63), p.ri(3, 9), RM.drift[1], 'h'); }),
  beam: rec(64, 64, (p) => { // rough-hewn timber: long grain, adze facets, checks
    p.cluster(RM.wood, [2, 3, 3, 4], 10, 21);
    for (let i = 0; i < 70; i++) { const y = p.ri(0, 63), x = p.ri(0, 63), l = p.ri(6, 22); p.hline(x, x + l, y, RM.wood[p.r() < 0.6 ? 2 : 4]); }
    for (let i = 0; i < 6; i++) p.crack(p.ri(0, 63), p.ri(0, 63), p.ri(6, 16), RM.wood[0], 'h');
    for (let i = 0; i < 5; i++) { const x = p.ri(0, 60), y = p.ri(0, 60); p.ellipse(x, y, 2, 1.2, RM.wood[1]); p.px(x, y, RM.wood[0]); }
  }),
  hull: rec(64, 64, (p) => { // painted strakes (neutral: tinted per ship), chipped to the wood
    planks(p, RM.paint, 8, { base: 4, vary: 0.2, joints: 1, knots: 0, seam: 1, seed: 11 });
    for (let i = 0; i < 18; i++) { const x = p.ri(0, 63), y = p.ri(0, 7) * 8 + p.ri(2, 5); const w = p.ri(1, 4); for (let k = 0; k < w; k++) { p.px(x + k, y, RM.paint[1]); if (p.r() < 0.5) p.px(x + k, y + 1, RM.paint[2]); } p.px(x - 1, y, RM.paint[5]); }
    for (let i = 0; i < 6; i++) p.blotch(p.ri(0, 64), p.ri(0, 64), 4, RM.paint[2], 0.18);
    p.drips(RM.paint[2], 6, 0, 30, 50);
  }),
  hullWood: rec(64, 64, (p) => { planks(p, RM.wood, 8, { base: 3, joints: 1, knots: 0.35, seed: 12 }); p.drips(RM.wood[1], 8, 0, 34, 70); }),
  copper: rec(64, 64, (p) => { // copper sheathing below the waterline: overlapping plates, nails, verdigris
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const x0 = i * 16 + (j % 2) * 8, y0 = j * 16; const t = 3 + (hash2(i, j, 4) < 0.3 ? -1 : 0);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) p.px(x0 + x, y0 + y, RM.copper[y === 0 || x === 0 ? t + 1 : y === 15 || x === 15 ? t - 2 : t + (pfbm(x0 + x, y0 + y, 64, 64, 6, 9) > 0.62 ? 1 : 0)]);
      for (let k = 1; k < 16; k += 3) { p.px(x0 + k, y0 + 1, RM.copper[1]); p.px(x0 + 1, y0 + k, RM.copper[1]); }
    }
    for (let i = 0; i < 14; i++) p.blotch(p.ri(0, 64), p.ri(0, 64), p.ri(2, 5), RM.verdi[p.ri(2, 4)], 0.55);
  }),
  shutter: rec(64, 64, (p) => { // louvred shutters (neutral paint, tinted): slats with shadow lips
    for (let y = 0; y < 64; y++) { const ph = y % 4; for (let x = 0; x < 64; x++) p.px(x, y, RM.paint[[5, 4, 3, 1][ph]]); }
    p.vline(0, 0, 63, RM.paint[1]); p.vline(31, 0, 63, RM.paint[1]); p.vline(32, 0, 63, RM.paint[5]);
    for (let i = 0; i < 14; i++) { const x = p.ri(0, 63), y = p.ri(0, 15) * 4 + 1; p.hline(x, x + p.ri(1, 3), y, RM.wood[3]); }
    p.drips(RM.paint[2], 5, 0, 40, 40);
  }),
  door: rec(64, 64, (p) => { // planked door, vertical boards, iron straps (neutral, tinted)
    for (let x = 0; x < 64; x++) for (let y = 0; y < 64; y++) { const b = Math.floor(x / 8); const g = pfbm(x * 2, y * 0.3, 128, 19.2, 6, b + 30, 2); p.px(x, y, RM.paint[x % 8 === 7 ? 1 : x % 8 === 0 ? 5 : 3 + (g > 0.62 ? 1 : 0)]); }
    for (const y of [10, 50]) { p.rect(0, y, 64, 3, RM.iron[3]); p.hline(0, 63, y, RM.iron[5]); p.hline(0, 63, y + 2, RM.iron[1]); for (let x = 3; x < 64; x += 8) p.px(x, y + 1, RM.iron[6]); }
    for (let i = 0; i < 10; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.px(x, y, RM.wood[3]); p.px(x + 1, y, RM.wood[2]); }
  }),
  // ---------- cloth, rope
  sail: rec(64, 64, (p) => {
    p.cluster(RM.sail, [4, 5, 5], 18, 31);
    weave(p, RM.sail, 1);
    for (let x = 0; x < 64; x += 16) { p.vline(x, 0, 63, RM.sail[2]); for (let y = 1; y < 64; y += 3) p.px(x + 2, y, RM.sail[3]); }
    for (let y = 0; y < 64; y += 32) p.hline(0, 63, y, RM.sail[3]);
    // patches with dashed stitches
    const patch = (x: number, y: number, w: number, h: number, t: number) => { p.rect(x, y, w, h, RM.sail[t]); for (let i = 0; i < w; i += 2) { p.px(x + i, y, RM.sail[1]); p.px(x + i, y + h - 1, RM.sail[1]); } for (let j = 0; j < h; j += 2) { p.px(x, y + j, RM.sail[1]); p.px(x + w - 1, y + j, RM.sail[1]); } };
    patch(37, 40, 11, 9, 3); patch(6, 9, 7, 6, 6);
    p.drips(RM.sail[2], 4, 0, 26, 40);
  }),
  cloth: rec(32, 32, (p) => { p.cluster(RM.paint, [4, 5, 5], 16, 41); weave(p, RM.paint, 1); }),
  canvas: rec(64, 64, (p) => { p.cluster(RM.sail, [3, 4, 4], 14, 43); weave(p, RM.sail, 1); for (let i = 0; i < 5; i++) p.blotch(p.ri(0, 64), p.ri(0, 64), 5, RM.sail[2], 0.25); }),
  burlap: rec(32, 32, (p) => { for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) p.px(x, y, RM.burlap[(x % 2 === 0) !== (y % 2 === 0) ? 4 : (x % 4 === 1 || y % 4 === 3) ? 2 : 3]); p.speckle(30, [RM.burlap[1], RM.burlap[5]]); }),
  straw: rec(32, 32, (p) => { p.cluster(RM.thatch, [2, 3], 8, 47); for (let i = 0; i < 90; i++) { const x = p.ri(0, 31), y = p.ri(0, 31), l = p.ri(3, 7); p.line(x, y, x + (p.r() < 0.5 ? 1 : -1), y + l, RM.thatch[p.ri(3, 6)]); } }),
  leather: rec(32, 32, (p) => { p.cluster(RM.leather, [2, 3, 3, 4], 8, 49); p.speckle(25, [RM.leather[1], RM.leather[5]]); for (let x = 1; x < 32; x += 3) { p.px(x, 2, RM.leather[5]); p.px(x, 29, RM.leather[5]); } }),
  rope: rec(32, 32, (p) => {
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const s = ((x + y * 2) % 12 + 12) % 12; p.px(x, y, RM.rope[s < 1 ? 1 : s < 3 ? 2 : s < 7 ? 4 : s < 9 ? 5 : 3]); }
    p.speckle(20, [RM.rope[2], RM.rope[6]]);
  }),
  awningRed: rec(64, 64, (p) => awning(p, RM.red)),
  awningBlue: rec(64, 64, (p) => awning(p, RM.navy)),
  awningGreen: rec(64, 64, (p) => awning(p, RM.leaf)),
  awningGold: rec(64, 64, (p) => awning(p, RM.gold)),
  // ---------- masonry, ground
  stone: rec(64, 64, (p) => masonry(p, RM.stone, RM.sand, 4, 14, 26, { base: 4, seed: 61, moss: 5 })),
  stoneDark: rec(64, 64, (p) => masonry(p, RM.rock, RM.mud, 4, 12, 22, { base: 4, seed: 62, moss: 9, cracks: 0.3 })),
  fortWall: rec(64, 64, (p) => { masonry(p, RM.paint, RM.plaster, 4, 16, 28, { base: 4, seed: 63 }); for (let i = 0; i < 10; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.blotch(x, y, p.ri(2, 4), RM.stone[3], 0.55); } p.drips(RM.paint[2], 8, 0, 40, 60); }),
  skystone: rec(64, 64, (p) => { // pale cool skyborn masonry with carved feather chevrons
    masonry(p, RM.sky, RM.sky.map((c) => shadeC(c, 0.8)), 4, 20, 32, { base: 4, seed: 64, cracks: 0.25 });
    for (let j = 0; j < 4; j += 2) for (let x = 4; x < 64; x += 8) { const y = j * 16 + 8; p.line(x, y - 3, x + 3, y, RM.sky[2]); p.line(x + 3, y, x + 6, y - 3, RM.sky[2]); p.line(x, y - 2, x + 3, y + 1, RM.sky[6]); }
  }),
  skystoneMoss: rec(64, 64, (p) => {
    masonry(p, RM.sky, RM.sky.map((c) => shadeC(c, 0.75)), 4, 20, 32, { base: 3, seed: 65, cracks: 0.35, moss: 26 });
    for (let i = 0; i < 9; i++) { const x = p.ri(0, 63); for (let y = p.ri(0, 30); y < 64; y++) if (pfbm(x, y, 64, 64, 6, 9) > 0.45) { p.px(x, y, RM.moss[p.ri(2, 5)]); if (p.r() < 0.5) p.px(x + 1, y, RM.moss[p.ri(2, 4)]); } }
    p.drips(RM.rock[2], 6, 0, 50, 60);
  }),
  cobble: rec(64, 64, (p) => {
    p.cluster(RM.sand, [1, 2], 8, 71);
    for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) { const cx = i * 10.67 + (j % 2) * 5.3 + 5, cy = j * 10.67 + 5; p.stone(cx + (p.r() - 0.5) * 1.5, cy + (p.r() - 0.5) * 1.5, 4.6 + p.r() * 0.6, 4.2 + p.r() * 0.6, p.r() < 0.7 ? RM.stone : RM.rock, p.ri(3, 4), { n: 7, outline: 0 }); }
    for (let i = 0; i < 26; i++) p.px(p.ri(0, 63), p.ri(0, 63), RM.moss[p.ri(2, 4)]);
  }),
  pavers: rec(64, 64, (p) => { // big flat flagstones for plazas
    p.cluster(RM.sand, [1, 2], 8, 72);
    const cells = [[0, 0, 30, 22], [31, 0, 33, 14], [31, 15, 20, 20], [52, 15, 12, 20], [0, 23, 18, 21], [19, 23, 12, 24], [31, 36, 33, 12], [0, 45, 25, 19], [26, 48, 38, 16]];
    for (const [x, y, w, h] of cells) { const t = 4 + (hash2(x, y, 5) < 0.35 ? -1 : 0); for (let yy = y; yy < y + h - 1; yy++) for (let xx = x; xx < x + w - 1; xx++) { const g = pfbm(xx, yy, 64, 64, 6, 7, 2); p.px(xx, yy, RM.stone[yy === y || xx === x ? t + 1 : yy === y + h - 2 || xx === x + w - 2 ? t - 1 : t + (g > 0.68 ? 1 : g < 0.3 ? -1 : 0)]); } }
    p.speckle(40, [RM.stone[2], RM.stone[6]]); for (let i = 0; i < 5; i++) p.crack(p.ri(0, 63), p.ri(0, 63), p.ri(3, 8), RM.stone[2]);
  }),
  rock: rec(64, 64, (p) => { // cliff rock: wavy strata, vertical joints, lit ledges, lichen
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const band = (y + Math.sin((x / 64) * Math.PI * 2) * 3 + Math.sin((x / 64) * Math.PI * 4 + 1) * 1.5) / 8; const b = Math.floor(band); const f = band - b;
      const g = pfbm(x, y, 64, 64, 9, 81, 3);
      let t = 3 + (hash2(b, 2, 3) < 0.4 ? 1 : 0) + (g > 0.64 ? 1 : g < 0.34 ? -1 : 0);
      if (f < 0.13) t += 2; else if (f > 0.84) t -= 2;
      p.px(x, y, RM.rock[Math.max(0, Math.min(7, t))]);
    }
    for (let i = 0; i < 9; i++) { const x = p.ri(0, 63); const y0 = p.ri(0, 63); for (let k = 0; k < p.ri(4, 10); k++) { p.px(x + (k % 3 === 2 ? 1 : 0), y0 + k, RM.rock[0]); p.px(x + 1 + (k % 3 === 2 ? 1 : 0), y0 + k, RM.rock[5]); } }
    for (let i = 0; i < 16; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.px(x, y, i % 3 ? RM.moss[4] : 0xc8c070); p.px(x + 1, y, RM.moss[3]); }
  }),
  rockMoss: rec(64, 64, (p) => { for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const g = pfbm(x, y, 64, 64, 10, 82, 3); const m = pfbm(x, y, 64, 64, 16, 83, 2); p.px(x, y, m > 0.52 ? RM.moss[2 + (g > 0.55 ? 2 : g > 0.42 ? 1 : 0)] : RM.rock[2 + (g > 0.6 ? 2 : g > 0.45 ? 1 : 0)]); } blades(p, RM.moss, 60, 1, 2); }),
  plaster: rec(64, 64, (p) => { // warm whitewash (neutral, tinted per house): trowel clusters, hairline cracks, chips to the stone
    p.cluster(RM.plaster, [3, 4, 4, 5], 20, 91);
    for (let i = 0; i < 4; i++) p.crack(p.ri(0, 63), p.ri(0, 63), p.ri(4, 10), RM.plaster[2]);
    for (let i = 0; i < 3; i++) { const x = p.ri(4, 58), y = p.ri(4, 58); p.stone(x, y, p.ri(2, 4), p.ri(2, 3), RM.stone, 3, { n: 6, outline: 1 }); }
    p.speckle(40, [RM.plaster[2], RM.plaster[5]]);
  }),
  roof: rec(64, 64, (p) => { // terracotta barrel tiles in courses, lichen
    const band = [1, 2, 3, 4, 5, 4, 3, 2];
    for (let row = 0; row < 4; row++) for (let c = 0; c < 8; c++) {
      const ox = c * 8 + (row % 2) * 4, oy = row * 16; const v = hash2(c, row, 3) < 0.25 ? -1 : hash2(c, row, 4) < 0.2 ? 1 : 0;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) { let t = band[x] + v; if (y >= 13) t -= 1; if (y === 15) t = 0; p.px(ox + x, oy + y, RM.terra[Math.max(0, Math.min(6, t))]); }
      p.px(ox, oy, RM.terra[0]); for (let y = 0; y < 16; y++) p.px(ox + 7, oy + y, RM.terra[1]);
    }
    for (let i = 0; i < 18; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.px(x, y, RM.moss[4]); p.px(x + 1, y, RM.moss[3]); p.px(x, y + 1, 0xd8d0a0); }
  }),
  thatch: rec(64, 64, (p) => {
    p.cluster(RM.thatch, [1, 2], 8, 101);
    for (let row = 0; row < 8; row++) for (let i = 0; i < 70; i++) { const x = p.ri(0, 63), y = row * 8 + p.ri(0, 3); const ln = p.ri(4, 8); const t = p.r() < 0.4 ? 4 : p.r() < 0.6 ? 3 : 2; for (let k = 0; k < ln; k++) p.px(x + (k > ln / 2 ? 1 : 0), y + k, RM.thatch[k === 0 ? Math.min(6, t + 1) : t]); p.px(x + 1, y + ln, RM.thatch[0]); }
  }),
  sand: rec(64, 64, (p) => {
    p.cluster(RM.sand, [3, 4, 4, 5], 16, 111);
    for (let i = 0; i < 7; i++) { const y = p.ri(0, 63), x0 = p.ri(0, 63), l = p.ri(6, 16); for (let k = 0; k < l; k++) { const yy = y + Math.round(Math.sin(k * 0.5) * 0.8); p.px(x0 + k, yy, RM.sand[5]); p.px(x0 + k, yy + 1, RM.sand[2]); } }
    p.speckle(90, [RM.sand[2], RM.sand[6], RM.sand[1]]);
    for (let i = 0; i < 4; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.px(x, y, 0xf8e8e0); p.px(x + 1, y, 0xe8b0a0); p.px(x, y + 1, RM.sand[2]); }
  }),
  sandWet: rec(64, 64, (p) => { p.cluster(RM.sandWet, [2, 3, 3, 4], 14, 112); p.speckle(60, [RM.sandWet[1], RM.sandWet[5]]); for (let i = 0; i < 8; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.hline(x, x + p.ri(1, 3), y, 0xd8e8e0, 150); } }),
  grass: rec(64, 64, (p) => {
    p.cluster(RM.grass, [2, 3, 4], 14, 121);
    blades(p, RM.grass, 320);
    flowers(p, 4, [[0xf8f4e0, 0xffe070], [0xf2d040, 0xc87020]]);
    for (let i = 0; i < 3; i++) p.stone(p.ri(0, 63), p.ri(0, 63), 1.6, 1.3, RM.stone, 4, { n: 5 });
  }),
  meadow: rec(64, 64, (p) => {
    p.cluster(RM.grass, [3, 4, 5], 14, 122);
    blades(p, RM.grass, 340);
    flowers(p, 14, [[0xf8f4e0, 0xffe070], [0xf28aa8, 0xffd0e0], [0xf2d040, 0xc87020], [0x9aa8f0, 0xe8ecff]]);
  }),
  jungle: rec(64, 64, (p) => {
    p.cluster(RM.jungle, [1, 2, 3], 12, 123);
    blades(p, RM.jungle, 260, 2, 5);
    for (let i = 0; i < 16; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); const c = [RM.dirt[4], RM.wood[5], RM.terra[4]][i % 3]; p.px(x, y, c); p.px(x + 1, y, shadeC(c, 0.8)); p.px(x, y + 1, shadeC(c, 0.6)); }
  }),
  dirt: rec(64, 64, (p) => {
    p.cluster(RM.dirt, [2, 3, 3, 4], 12, 131);
    for (let i = 0; i < 24; i++) p.stone(p.ri(0, 63), p.ri(0, 63), 1.4 + p.r() * 1.8, 1.2 + p.r() * 1.4, p.r() < 0.6 ? RM.stone : RM.dirt, 3, { n: 5 });
    for (let i = 0; i < 6; i++) p.crack(p.ri(0, 63), p.ri(0, 63), p.ri(3, 7), RM.dirt[0]);
    p.speckle(60, [RM.dirt[5], RM.dirt[1]]);
  }),
  path: rec(64, 64, (p) => { // trodden sandy earth path
    p.cluster(RM.sand, [2, 3, 3, 4], 14, 132);
    for (let i = 0; i < 14; i++) p.stone(p.ri(0, 63), p.ri(0, 63), 1.2 + p.r() * 1.5, 1 + p.r(), p.r() < 0.5 ? RM.stone : RM.dirt, 4, { n: 5 });
    for (let i = 0; i < 8; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); for (let k = 0; k < 5; k++) p.px(x + k, y + (k > 2 ? 1 : 0), RM.sand[2]); }
    p.speckle(50, [RM.sand[5], RM.dirt[3]]);
  }),
  mud: rec(64, 64, (p) => {
    p.cluster(RM.mud, [1, 2, 3, 3], 12, 141);
    for (let i = 0; i < 6; i++) { const x = p.ri(0, 63), y = p.ri(0, 63), w = p.ri(5, 12); p.ellipse(x, y, w / 2, w / 4, RM.mud[0]); p.hline(x - w / 4, x, y - 1, 0x9aa49a, 160); }
    p.speckle(40, [RM.mud[4], RM.mud[5]]);
  }),
  moss: rec(64, 64, (p) => {
    p.cluster(RM.moss, [2, 3, 4], 10, 151);
    for (let i = 0; i < 40; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.ellipse(x, y, 2.2, 1.6, RM.moss[4]); p.px(x - 1, y - 1, RM.moss[6]); p.hline(x - 1, x + 1, y + 2, RM.moss[1]); }
  }),
  // ---------- organics
  bark: rec(32, 64, (p) => {
    let x = 0; while (x < 32) { const w = p.ri(3, 6); const ph = p.r() * 6; for (let y = 0; y < 64; y++) { const sw = Math.round(Math.sin(y * 0.2 + ph) * 0.8); for (let k = 0; k < w; k++) p.px(x + k + sw, y, RM.bark[k === 0 ? 4 : k === w - 1 ? 2 : 3]); p.px(x + w + sw, y, RM.bark[0]); } x += w + 1; }
    for (let i = 0; i < 12; i++) { const cx = p.ri(0, 31), cy = p.ri(0, 63); p.px(cx, cy, RM.moss[4]); p.px(cx + 1, cy, RM.moss[3]); }
  }),
  palmBark: rec(32, 32, (p) => { // ringed palm trunk: overlapping leaf-scar collars
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const ry = y % 8; const d = ((x + (Math.floor(y / 8) % 2) * 4) % 8); p.px(x, y, RM.bark[ry === 0 ? 1 : ry === 1 ? 5 : ry < 4 ? 4 : ry < 7 ? 3 : 2 + (d === 0 ? -1 : 0)]); }
    for (let y = 0; y < 32; y += 8) for (let x = 0; x < 32; x += 4) p.px(x + (y / 8) % 2 * 2, y + 1, RM.bark[6]);
    p.speckle(30, [RM.bark[2], RM.bark[5]]);
  }),
  coral: rec(64, 64, (p) => {
    p.cluster(RM.coral, [2, 3, 4], 10, 161);
    for (let i = 0; i < 70; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.px(x, y, RM.coral[0]); p.px(x, y + 1, RM.coral[5]); p.px(x + 1, y, RM.coral[1]); }
    for (let i = 0; i < 12; i++) p.blotch(p.ri(0, 64), p.ri(0, 64), 4, RM.bone[4], 0.35);
  }),
  bone: rec(64, 64, (p) => { // ivory: long fibres, pores, cracks, yellowed grime
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const g = pfbm(x * 0.4, y * 2, 25.6, 128, 6, 171, 3); p.px(x, y, RM.bone[g > 0.62 ? 5 : g > 0.45 ? 4 : g > 0.32 ? 3 : 2]); }
    for (let i = 0; i < 80; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.px(x, y, RM.bone[1]); if (p.r() < 0.4) p.px(x + 1, y, RM.bone[2]); }
    for (let i = 0; i < 5; i++) p.crack(p.ri(0, 63), p.ri(0, 63), p.ri(5, 12), RM.bone[0], 'h');
    for (let i = 0; i < 8; i++) p.blotch(p.ri(0, 64), p.ri(0, 64), p.ri(3, 7), 0x8a7040, 0.3);
    for (let i = 0; i < 6; i++) p.blotch(p.ri(0, 64), p.ri(0, 64), p.ri(2, 4), RM.moss[3], 0.35);
  }),
  crab: rec(64, 64, (p) => { // crab chitin: mottled red-orange, raised bumps, ridge seams, pale barnacles
    p.cluster(RM.crab, [3, 4, 4, 5], 12, 181);
    for (let i = 0; i < 45; i++) { const x = p.ri(0, 63), y = p.ri(0, 63), r = 1 + p.r() * 1.6; p.ellipse(x, y, r, r * 0.8, RM.crab[5]); p.px(x - 1, y - 1, RM.crab[7]); p.px(x + 1, y + 1, RM.crab[2]); }
    for (let i = 0; i < 4; i++) { const y = p.ri(0, 63); for (let x = 0; x < 64; x++) { const yy = y + Math.round(Math.sin(x * 0.2 + i) * 2); p.px(x, yy, RM.crab[1]); p.px(x, yy + 1, RM.crab[6]); } }
    for (let i = 0; i < 9; i++) p.stone(p.ri(0, 63), p.ri(0, 63), 1.6, 1.4, RM.bone, 4, { n: 6, outline: 0 });
  }),
  // ---------- metals
  brass: rec(32, 32, (p) => { p.cluster(RM.brass, [3, 4, 4, 5], 10, 191); for (let i = 0; i < 14; i++) { const y = p.ri(0, 31), x = p.ri(0, 31); p.hline(x, x + p.ri(2, 7), y, RM.brass[6]); } for (let i = 0; i < 6; i++) p.blotch(p.ri(0, 32), p.ri(0, 32), 2, RM.verdi[2], 0.4); }),
  gold: rec(32, 32, (p) => { p.cluster(RM.gold, [3, 4, 5], 9, 192); for (let i = 0; i < 12; i++) { const x = p.ri(0, 31), y = p.ri(0, 31); p.px(x, y, RM.gold[6]); p.px(x + 1, y, RM.gold[5]); } }),
  gilt: rec(32, 32, (p) => { // carved gilded scrollwork band
    p.fill(RM.woodDark[1]);
    for (let x = 0; x < 32; x++) { const y = 16 + Math.round(Math.sin((x / 32) * Math.PI * 4) * 6); p.thick(x, y, x + 1, y, 3, RM.gold[3]); p.px(x, y - 1, RM.gold[5]); }
    for (let k = 0; k < 4; k++) { const cx = k * 8 + 4, cy = k % 2 ? 9 : 23; p.ellipse(cx, cy, 2.5, 2.5, RM.gold[4]); p.px(cx - 1, cy - 1, RM.gold[6]); p.px(cx + 1, cy + 1, RM.gold[1]); }
    p.hline(0, 31, 0, RM.gold[5]); p.hline(0, 31, 1, RM.gold[3]); p.hline(0, 31, 30, RM.gold[2]); p.hline(0, 31, 31, RM.gold[1]);
  }),
  iron: rec(32, 32, (p) => { p.cluster(RM.iron, [2, 3, 3, 4], 10, 201); for (let i = 0; i < 5; i++) p.blotch(p.ri(0, 32), p.ri(0, 32), p.ri(2, 4), RM.copper[2], 0.45); for (let i = 0; i < 8; i++) { const x = p.ri(0, 31), y = p.ri(0, 31); p.hline(x, x + p.ri(2, 5), y, RM.iron[5]); } }),
  ironDark: rec(32, 32, (p) => { p.cluster(RM.iron, [1, 2, 2], 9, 202); for (let i = 0; i < 10; i++) { const x = p.ri(0, 31), y = p.ri(0, 31); p.hline(x, x + p.ri(2, 6), y, RM.iron[4]); } p.speckle(20, [RM.iron[0], RM.iron[3]]); }),
  // ---------- painted
  paintWhite: rec(64, 64, (p) => { for (let x = 0; x < 64; x++) for (let y = 0; y < 64; y++) p.px(x, y, RM.paint[x % 8 === 7 ? 2 : x % 8 === 0 ? 6 : 5 - (pfbm(x, y, 64, 64, 10, 211, 2) > 0.62 ? 1 : 0)]); p.drips(RM.paint[3], 8, 0, 44, 60); for (let i = 0; i < 6; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.px(x, y, RM.wood[3]); p.px(x + 1, y, RM.wood[2]); } }),
  paintBlue: rec(64, 64, (p) => { for (let x = 0; x < 64; x++) for (let y = 0; y < 64; y++) p.px(x, y, RM.navy[x % 8 === 7 ? 1 : x % 8 === 0 ? 5 : 4 - (pfbm(x, y, 64, 64, 10, 212, 2) > 0.62 ? 1 : 0)]); for (let i = 0; i < 10; i++) { const x = p.ri(0, 63), y = p.ri(0, 63); p.hline(x, x + p.ri(1, 3), y, RM.wood[3]); } }),
  charred: rec(64, 64, (p) => { // alligator charring with ember cracks (ember pixels glow where emissive)
    p.cluster(RM.char, [1, 2, 3], 8, 221);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 6; i++) { const x = i * 11 + (j % 2) * 5, y = j * 8; p.hline(x, x + 10, y, RM.char[0]); p.vline(x, y, y + 7, RM.char[0]); p.px(x + 4, y + 3, RM.char[4]); }
    for (let i = 0; i < 12; i++) { const x = p.ri(0, 63), y = p.ri(0, 7) * 8; p.hline(x, x + p.ri(1, 4), y, RM.ember[p.ri(2, 4)]); }
  }),
  hole: rec(32, 32, (p) => { p.cluster([0x05060a, 0x0a0d16, 0x101522, 0x161c2c], [0, 1, 2], 8, 231); }),
  water: rec(64, 64, (p) => { // tide-pool / bilge water: flat bands, crisp crests, glints
    p.cluster(RM.water, [3, 4, 4], 22, 241);
    for (let i = 0; i < 26; i++) { const x = p.ri(0, 63), y = p.ri(0, 63), w = p.ri(3, 9); for (let k = 0; k < w; k++) p.px(x + k, y + (k === 0 || k === w - 1 ? 1 : 0), RM.water[k < w / 2 ? 7 : 6]); for (let k = 1; k < w - 1; k++) p.px(x + k, y + 1, RM.water[2]); }
    for (let i = 0; i < 6; i++) p.px(p.ri(0, 63), p.ri(0, 63), 0xffffff);
  }),
  window: rec(32, 32, (p) => { // 4-pane window: warm dim interior (glows when its emissive is on), mullions, glint
    p.fill(RM.woodDark[2]);
    for (const [x, y] of [[3, 3], [17, 3], [3, 17], [17, 17]]) {
      for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) p.px(x + i, y + j, j < 2 ? 0x6a4a2c : (i + j) % 7 === 0 ? 0xb08a4a : 0x8a6234);
      p.line(x + 2, y + 9, x + 7, y + 4, 0xd8b878); p.line(x + 3, y + 10, x + 8, y + 5, 0xc49c5c);
      p.hline(x, x + 11, y, RM.woodDark[1]); p.vline(x, y, y + 11, RM.woodDark[1]);
    }
    p.frame(0, 0, 32, 32, RM.woodDark[0]); p.hline(1, 30, 1, RM.woodDark[4]);
  }, false),
  windowDark: rec(32, 32, (p) => { // unlit glass: dusky panes reflecting the sky
    p.fill(RM.woodDark[2]);
    for (const [x, y] of [[3, 3], [17, 3], [3, 17], [17, 17]]) { for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) p.px(x + i, y + j, j < 3 ? 0x2a3448 : 0x1c2438); p.line(x + 2, y + 9, x + 7, y + 4, 0x6a7a94); }
    p.frame(0, 0, 32, 32, RM.woodDark[0]);
  }, false),
  paper: rec(32, 32, (p) => { p.cluster(RM.paper, [4, 5, 5], 12, 251); for (let y = 4; y < 32; y += 4) for (let x = 2; x < 30; x++) if (hash2(x >> 2, y, 3) > 0.25) p.px(x, y, RM.ink[2], 170); }),
  // ---------- alpha cards (no wrap)
  palmFrond: rec(64, 128, (p) => { // feather-palm frond: arching rachis, paired leaflets, light tips
    const cx = 32;
    for (let y = 124; y > 4; y--) {
      const t = 1 - y / 128; const x = cx + Math.sin(t * 2.2) * 3;
      const len = Math.sin(Math.min(1, t * 1.25) * Math.PI) * 26 + 3;
      if (y % 3 === 0) for (const s of [-1, 1]) {
        const ex = x + s * len, ey = y - len * 0.55;
        p.line(x, y, ex, ey, RM.leaf[3]); p.line(x, y - 1, ex, ey - 1, RM.leaf[5]); p.px(ex, ey, RM.leaf[7]); p.px(ex - s, ey + 1, RM.leaf[6]);
        p.line(x + s, y + 1, ex - s * 2, ey + 1, RM.leaf[2]);
      }
      p.px(x, y, RM.bark[5]); p.px(x + 1, y, RM.bark[3]);
    }
    p.outline(RM.leaf[0]);
  }, false),
  fern: rec(64, 64, (p) => {
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k - 2) * 0.55; let x = 32, y = 62; const L = 40 + (k % 2) * 8;
      for (let s = 0; s < L; s++) { const t = s / L; const ang = a + t * (k - 2) * 0.5; x += Math.cos(ang); y += Math.sin(ang); p.px(x, y, RM.leaf[3]); const ll = (1 - t) * 7 + 1; if (s % 2 === 0) for (const sg of [-1, 1]) { const nx = Math.cos(ang + sg * 1.2) * ll, ny = Math.sin(ang + sg * 1.2) * ll; p.line(x, y, x + nx, y + ny, RM.leaf[4 + (sg > 0 ? 1 : 0)]); p.px(x + nx, y + ny, RM.leaf[6]); } }
    }
    p.outline(RM.leaf[0]);
  }, false),
  bushLeaves: rec(64, 64, (p) => { // a rounded clump of glossy leaves: dark core, lit crown, leaf-tip silhouette
    const leaf = (x: number, y: number, a: number, L: number, tn: number) => {
      const cx = Math.cos(a), cy = Math.sin(a);
      for (let t = 0; t <= L; t += 0.5) { const wdt = Math.sin((t / L) * Math.PI) * 2.2 + 0.4; for (let s2 = -wdt; s2 <= wdt; s2 += 0.6) p.px(x + cx * t - cy * s2, y + cy * t + cx * s2, RM.leaf[Math.max(0, Math.min(7, tn + (s2 < -wdt * 0.3 ? 1 : 0)))]); }
      p.line(x, y, x + cx * L * 0.8, y + cy * L * 0.8, RM.leaf[Math.max(0, tn - 1)]); p.px(x + cx * L, y + cy * L, RM.leaf[Math.min(7, tn + 2)]);
    };
    for (let i = 0; i < 150; i++) {
      const k = i / 150; const a = p.r() * Math.PI * 2, rr = Math.sqrt(p.r()) * (26 - k * 10);
      const x = 32 + Math.cos(a) * rr, y = 36 + Math.sin(a) * rr * 0.78 - k * 4;
      const up = 1 - (y - 8) / 56; const tn = Math.round(1 + up * 4 + k * 1.5 + (p.r() - 0.5));
      leaf(x, y, a + (p.r() - 0.5) * 1.2 - 0.4, 5 + p.r() * 3, Math.min(6, tn));
    }
    p.outline(RM.leaf[0]);
  }, false),
  leafMass: rec(64, 64, (p) => { // wrapped foliage for bush bodies / canopies: overlapping leaves, dark gaps
    p.cluster(RM.leaf, [1, 2, 2], 10, 591);
    for (let i = 0; i < 170; i++) {
      const x = p.ri(0, 63), y = p.ri(0, 63), a = p.r() * Math.PI * 2, L = 3 + p.r() * 3.5; const tn = 2 + p.ri(0, 3);
      const cx = Math.cos(a), cy = Math.sin(a);
      for (let t = 0; t <= L; t += 0.5) { const wdt = Math.sin((t / L) * Math.PI) * 1.8 + 0.3; for (let s2 = -wdt; s2 <= wdt; s2 += 0.6) p.px(x + cx * t - cy * s2, y + cy * t + cx * s2, RM.leaf[Math.min(7, tn + (s2 > wdt * 0.3 ? 1 : 0))]); }
      p.px(x + cx * L, y + cy * L, RM.leaf[Math.min(7, tn + 2)]); p.px(x - cx, y - cy, RM.leaf[0]);
    }
  }),
  net: recA(32, 32, (p) => { // knotted fishing net (diamond mesh, transparent holes)
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const a = ((x + y) % 16 + 16) % 16, b = ((x - y) % 16 + 16) % 16; if (a < 1 || b < 1) p.px(x, y, RM.rope[a < 1 && b < 1 ? 1 : ((x + y) & 2) ? 3 : 4]); else p.erase(x, y); }
    for (const [x, y] of [[0, 0], [8, 8], [16, 0], [24, 8], [0, 16], [16, 16], [8, 24], [24, 24]]) { p.rect(x - 1, y - 1, 2, 2, RM.rope[2]); p.px(x - 1, y - 1, RM.rope[5]); }
  }),
  lattice: recA(32, 32, (p) => { // wooden trellis / balustrade gaps
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const a = ((x + y) % 16 + 16) % 16, b = ((x - y) % 16 + 16) % 16; if (a < 3 || b < 3) p.px(x, y, RM.wood[a < 1 || b < 1 ? 5 : a > 1 && b > 1 ? 3 : 4]); else p.erase(x, y); }
  }),
  flame: rec(32, 32, (p) => { // torch / brazier flame card (always emissive)
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const t = y / 31; const wdt = Math.sin(Math.pow(t, 0.7) * Math.PI) * (10 - t * 4) * (0.8 + 0.2 * Math.sin(y * 0.9));
      const dx = Math.abs(x - 15.5 - Math.sin(t * 5) * 2 * (1 - t)); if (dx > wdt || y < 2) continue;
      const k = dx / Math.max(1, wdt); p.px(x, y, k > 0.75 ? RM.ember[2] : k > 0.5 ? RM.ember[3] : t > 0.55 && k < 0.3 ? 0xfff4c0 : RM.ember[k > 0.25 ? 4 : 5]);
    }
  }, false),
  shirt: rec(32, 32, (p) => { // laundry shirt (neutral, tinted per piece)
    p.poly([[6, 3], [12, 2], [16, 5], [20, 2], [26, 3], [31, 11], [26, 14], [24, 11], [24, 30], [8, 30], [8, 11], [6, 14], [1, 11]], RM.paint[5]);
    p.line(16, 5, 16, 29, RM.paint[3]); for (let y = 9; y < 29; y += 5) p.px(17, y, RM.paint[2]); p.hline(8, 23, 29, RM.paint[3]); p.line(8, 11, 8, 29, RM.paint[4]); p.outline(RM.paint[2]);
  }, false),
  trousers: rec(32, 32, (p) => {
    p.poly([[7, 2], [25, 2], [27, 30], [19, 30], [16, 12], [13, 30], [5, 30]], RM.paint[4]); p.hline(7, 24, 4, RM.paint[2]); p.line(16, 5, 16, 12, RM.paint[3]); p.outline(RM.paint[2]);
  }, false),
  tilled: rec(64, 64, (p) => { // garden furrows: ridged rows of dark soil
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const r = y % 16; const g = pfbm(x, y, 64, 64, 6, 601, 2); p.px(x, y, RM.dirt[r < 3 ? 1 : r < 6 ? 2 : r < 10 ? 3 + (g > 0.6 ? 1 : 0) : r < 13 ? 4 : 2]); }
    p.speckle(40, [RM.dirt[0], RM.dirt[5]]);
  }),
  fruit: rec(32, 32, (p) => { // crate of fruit seen from above
    p.fill(RM.woodDark[1]);
    const cols = [[RM.ember[3], RM.ember[4], RM.ember[5]], [RM.red[3], RM.red[4], RM.red[6]], [0x8ac040, 0xb0d860, 0xe0f090], [0xe8c03a, 0xf8dc60, 0xfff4b0]];
    for (let i = 0; i < 26; i++) { const x = p.ri(2, 29), y = p.ri(2, 29); const c = cols[Math.floor(hash2(x >> 3, y >> 3, 5) * 4)]; p.ellipse(x, y, 3, 3, c[0]); p.ellipse(x - 0.5, y - 0.5, 2, 2, c[1]); p.px(x - 1, y - 1, c[2]); }
  }),
  featherStone: rec(64, 64, (p) => { // carved skyborn feathers in pale stone (statue wings)
    p.cluster(RM.sky, [3, 4], 12, 611);
    for (let row = 0; row < 8; row++) for (let i = 0; i < 9; i++) {
      const x0 = i * 8 + (row % 2) * 4, y0 = row * 8;
      for (let y = 0; y < 12; y++) for (let x = 0; x < 7; x++) { const dx = x - 3; if (Math.abs(dx) > 3.4 - y * 0.08 || y > 10 - Math.abs(dx) * 0.6) continue; p.px(x0 + x, y0 + y, RM.sky[dx < 0 ? 5 : dx === 0 ? 3 : 4]); }
      p.line(x0 + 3, y0, x0 + 3, y0 + 9, RM.sky[2]); p.px(x0 + 3, y0 + 10, RM.sky[1]);
    }
  }),
  banner_crab: rec(32, 64, (p) => { // Clawhold arena banner: red cloth, gold crab, fringe
    p.cluster(RM.red, [3, 4], 8, 621); weave(p, RM.red, 1); p.frame(0, 0, 32, 60, RM.gold[3]);
    p.ellipse(16, 26, 8, 6, RM.gold[4]); p.ellipse(16, 25, 6, 4, RM.gold[5]); for (const s of [-1, 1]) { p.thick(16 + s * 7, 22, 16 + s * 11, 14, 2, RM.gold[4]); p.ellipse(16 + s * 11, 12, 3, 2.5, RM.gold[5]); for (let k = 0; k < 3; k++) p.line(16 + s * 6, 28 + k * 2, 16 + s * 12, 31 + k * 3, RM.gold[3]); }
    p.px(14, 21, RM.ink[0]); p.px(18, 21, RM.ink[0]);
    for (let x = 1; x < 31; x += 2) p.vline(x, 60, 63, RM.gold[x % 4 === 1 ? 4 : 3]);
    for (let y = 0; y < 60; y++) if (y % 4 === 0) { p.px(0, y, RM.gold[2]); p.px(31, y, RM.gold[2]); }
  }, false),
  jungleLeaf: rec(64, 64, (p) => { // big split monstera-ish leaf, for understory and canopy cards
    const cx = 32, cy = 34;
    for (let y = 6; y < 60; y++) for (let x = 4; x < 60; x++) {
      const dx = (x - cx) / 26, dy = (y - cy) / 26; if (dx * dx + dy * dy * 1.2 > 1) continue;
      const ang = Math.atan2(dy, dx); if (Math.abs(Math.sin(ang * 5)) < 0.12 && dx * dx + dy * dy > 0.2) continue;
      p.px(x, y, RM.leaf[3 + (dx + dy < -0.3 ? 2 : dx + dy < 0.2 ? 1 : 0)]);
    }
    p.line(cx, 60, cx, 10, RM.leaf[6]); for (let k = -4; k <= 4; k++) p.line(cx, 34 + k * 5, cx + 18, 30 + k * 6, RM.leaf[2]);
    p.outline(RM.leaf[0]);
  }, false),
  grassTuft: rec(32, 32, (p) => { for (let i = 0; i < 24; i++) { const x0 = 16 + (p.r() - 0.5) * 10; const lean = (p.r() - 0.5) * 14; const h = 12 + p.r() * 16; for (let k = 0; k < h; k++) { const t = k / h; p.px(x0 + lean * t * t, 31 - k, RM.grass[Math.min(7, 2 + Math.floor(t * 5))]); } } }, false),
  flowerTuft: rec(32, 32, (p) => {
    for (let i = 0; i < 12; i++) { const x0 = 16 + (p.r() - 0.5) * 18; const h = 8 + p.r() * 14; const lean = (p.r() - 0.5) * 6; for (let k = 0; k < h; k++) p.px(x0 + lean * (k / h), 31 - k, RM.grass[2 + Math.floor((k / h) * 3)]); }
    const cols = [[0xf28aa8, 0xffd0e0], [0xffe070, 0xfff8d0], [0xf8f4f0, 0xffffff], [0xe86a40, 0xffb070], [0xa890f0, 0xe0d8ff]];
    for (let i = 0; i < 9; i++) { const x = 6 + p.ri(0, 20), y = 4 + p.ri(0, 14); const c = cols[i % cols.length]; p.ellipse(x, y, 2, 2, c[0]); p.px(x, y, 0xf8d048); p.px(x - 1, y - 1, c[1]); }
  }, false),
  vine: rec(32, 64, (p) => { for (let s = 0; s < 3; s++) { let x = 6 + s * 10; for (let y = 0; y < 64; y++) { x += Math.sin(y * 0.3 + s) * 0.5; p.px(x, y, RM.leaf[2]); if (y % 5 === s) { p.ellipse(x + 2, y + 1, 2, 1.3, RM.leaf[4]); p.px(x + 2, y, RM.leaf[6]); } } } p.outline(RM.leaf[0]); }, false),
  turnipTop: rec(32, 32, (p) => { p.ellipse(16, 27, 5, 4, 0xe8e0f0); p.ellipse(16, 25, 5, 2.5, 0x9a4aa0); p.px(14, 25, 0xc070c0); for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k - 2) * 0.45; p.thick(16, 23, 16 + Math.cos(a) * 14, 23 + Math.sin(a) * 18, 3, RM.leaf[4 + (k % 2)]); p.line(16, 23, 16 + Math.cos(a) * 13, 23 + Math.sin(a) * 17, RM.leaf[2]); } p.outline(RM.leaf[0]); }, false),
  seaweed: rec(32, 64, (p) => { for (let s = 0; s < 4; s++) { let x = 5 + s * 7; for (let y = 63; y > 8 + s * 6; y--) { x += Math.sin(y * 0.2 + s * 2) * 0.6; p.px(x, y, [0x2a4a20, 0x3a6a28, 0x5a8a34][s % 3]); p.px(x + 1, y, 0x1a2a14); } } }, false),
  // ---------- decals (no wrap)
  target: rec(64, 64, (p) => { for (let r = 30; r > 0; r -= 5) p.ellipse(32, 32, r, r, [0xf2ead6, 0xc6402c][(r / 5) % 2]); p.ellipse(32, 32, 3, 3, 0xf2b92c); p.outline(RM.woodDark[1]); }, false),
  xmark: rec(64, 64, (p) => { for (const s of [-1, 1]) for (let i = -24; i <= 24; i++) { const x = 32 + i, y = 32 + s * i; p.thick(x, y + Math.sin(i * 0.7) * 0.8, x + 1, y + 1, 5 + (Math.abs(i) < 20 ? 1 : 0), RM.red[3 + (i % 3 === 0 ? 1 : 0)]); } for (let i = 0; i < 20; i++) p.px(p.ri(6, 58), p.ri(6, 58), RM.red[2]); }, false),
  wanted: rec(48, 64, (p) => { // bounty poster: aged paper, WANTED, portrait, reward
    p.cluster(RM.paper, [4, 5, 5], 10, 261); p.frame(0, 0, 48, 64, RM.paper[2]);
    p.text('WANTED', 6, 4, RM.ink[1], 1);
    p.rect(10, 14, 28, 26, RM.paper[3]); p.frame(10, 14, 28, 26, RM.ink[2]);
    p.ellipse(24, 25, 6, 7, RM.ink[3]); p.ellipse(24, 40, 11, 7, RM.ink[3]); p.rect(14, 18, 20, 3, RM.ink[2]);
    p.text('1000', 12, 45, RM.red[3], 1); p.rect(10, 55, 28, 1, RM.ink[2]); p.rect(14, 58, 20, 1, RM.ink[2]);
    p.px(3, 3, RM.ink[0]); p.px(44, 3, RM.ink[0]); for (let i = 0; i < 4; i++) p.blotch(p.ri(0, 48), p.ri(0, 64), 4, RM.paper[2], 0.3);
  }, false),
  ledger: rec(64, 48, (p) => { // open ledger: two pages, ink columns, wax seal (glows in the shrine)
    p.cluster(RM.paper, [5, 6, 6], 12, 271);
    p.vline(31, 0, 47, RM.paper[2]); p.vline(32, 0, 47, RM.paper[3]);
    for (let y = 6; y < 44; y += 4) { for (let x = 4; x < 28; x++) if (hash2(x >> 1, y, 7) > 0.2) p.px(x, y, RM.ink[2]); for (let x = 36; x < 60; x++) if (hash2(x >> 1, y, 8) > 0.25) p.px(x, y, RM.ink[2]); p.px(26, y, RM.red[3]); p.px(58, y, RM.red[3]); }
    p.ellipse(46, 38, 4, 4, RM.red[3]); p.px(45, 37, RM.red[5]);
  }, false),
};
function awning(p: P, stripe: number[]) {
  for (let x = 0; x < 64; x++) for (let y = 0; y < 64; y++) { const s = Math.floor(x / 8) % 2 === 0; p.px(x, y, s ? stripe[4] : RM.sail[5]); }
  weave(p, RM.sail, 1);
  for (let x = 0; x < 64; x += 8) p.vline(x, 0, 63, RM.sail[2]);
  for (let i = 0; i < 5; i++) p.blotch(p.ri(0, 64), p.ri(0, 64), 6, RM.sail[2], 0.2);
}

// ----- flags (64x40 decals): the six player flags + admiralty + Rook's
const flag = (draw: (p: P) => void) => rec(64, 40, (p) => { draw(p); for (let y = 0; y < 40; y++) for (let x = 0; x < 64; x++) if ((x + y) % 2 === 0 && y % 4 < 2) p.mul(x, y, 0.94); }, false);
const skull = (p: P, cx: number, cy: number, c: number, eye: number) => { p.ellipse(cx, cy, 7, 6.5, c); p.rect(cx - 4, cy + 4, 9, 4, c); p.ellipse(cx - 3, cy, 2, 2.2, eye); p.ellipse(cx + 3, cy, 2, 2.2, eye); p.px(cx, cy + 3, eye); for (let i = -3; i <= 3; i += 2) p.px(cx + i, cy + 6, eye); };
const FLAGS = {
  flag_jolly: flag((p) => { p.fill(0x14121a); skull(p, 32, 17, 0xf2ead6, 0x14121a); for (const s of [-1, 1]) p.thick(32 - 13 * s, 30, 32 + 13 * s, 36, 3, 0xf2ead6); }),
  flag_biscuit: flag((p) => { // the Soggy Biscuit: a cracked ship's biscuit with crossbones, on teal
    p.fill(0x1c4a52); for (const s of [-1, 1]) p.thick(32 - 16 * s, 8, 32 + 16 * s, 32, 3, 0xf2ead6);
    p.ellipse(32, 20, 11, 10, 0xd8a85e); p.ellipse(32, 20, 9, 8, 0xe8c07a); for (const [x, y] of [[28, 16], [36, 16], [32, 21], [27, 24], [37, 24]]) { p.px(x, y, 0x8a5a2a); p.px(x + 1, y + 1, 0xf6dca0); }
    p.line(32, 10, 30, 18, 0x8a5a2a); p.line(30, 18, 33, 24, 0x8a5a2a);
  }),
  flag_crossed_ladles: flag((p) => { p.fill(0x7a1a1a); for (const s of [-1, 1]) { p.thick(32 - 14 * s, 32, 32 + 10 * s, 10, 3, 0xd8d0c0); p.ellipse(32 + 12 * s, 9, 4, 3.2, 0xd8d0c0); p.ellipse(32 + 12 * s, 9, 2.5, 1.8, 0x7a1a1a); } skull(p, 32, 25, 0xf2ead6, 0x7a1a1a); }),
  flag_eye: flag((p) => { p.fill(0x1a1430); p.ellipse(32, 20, 18, 10, 0xf2ead6); p.ellipse(32, 20, 8, 8, 0x3ab0a0); p.ellipse(32, 20, 4, 4, 0x0a0810); p.px(29, 17, 0xffffff); for (let i = -16; i <= 16; i += 4) p.line(32 + i, 8, 32 + i * 1.2, 4, 0xf2ead6); }),
  flag_crown: flag((p) => { p.fill(0x14121a); p.poly([[18, 28], [18, 12], [25, 19], [32, 8], [39, 19], [46, 12], [46, 28]], 0xf2b92c); p.rect(18, 26, 29, 4, 0xd48c18); for (const x of [24, 32, 40]) p.px(x, 27, 0xc6402c); p.px(32, 8, 0xfff4b4); }),
  flag_wyrm: flag((p) => { // a woolwyrm: fat woolly blob with stubby wings and a dumb grin
    p.fill(0x2a5a3a); p.ellipse(32, 22, 14, 10, 0xf2ead6); for (let i = 0; i < 12; i++) p.ellipse(20 + i * 2.2, 14 + Math.sin(i) * 2, 3, 3, 0xe2d8c0);
    p.ellipse(44, 17, 5, 4, 0xc8a888); p.px(45, 16, 0x14121a); p.line(42, 19, 47, 19, 0x14121a); p.poly([[24, 12], [18, 4], [28, 10]], 0xc8a888); p.rect(24, 30, 3, 4, 0xc8a888); p.rect(37, 30, 3, 4, 0xc8a888);
  }),
  flag_admiralty: flag((p) => { p.fill(0x1c397a); p.rect(0, 0, 64, 4, 0xf2ead6); p.rect(0, 36, 64, 4, 0xf2ead6); p.ellipse(32, 20, 10, 10, 0xf2ead6); p.ellipse(32, 20, 8, 8, 0x1c397a); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; p.line(32, 20, 32 + Math.cos(a) * 12, 20 + Math.sin(a) * 12, 0xf2ead6); } p.ellipse(32, 20, 3, 3, 0xf2b92c); }),
  flag_magpie: flag((p) => { // Rook's colours: black, gold trim, a gilded gull with a coin
    p.fill(0x0e0c12); p.frame(1, 1, 62, 38, 0xd48c18); p.frame(2, 2, 60, 36, 0x6a390c);
    p.poly([[18, 22], [30, 14], [32, 18], [34, 14], [46, 22], [34, 20], [32, 26], [30, 20]], 0xf2b92c); p.px(32, 16, 0xffde62); p.ellipse(32, 30, 3, 3, 0xffde62); p.px(31, 29, 0xfff4b4);
  }),
};
// ----- hanging shop signs (48x40): board + painted pictogram, one per service id
const sign = (draw: (p: P) => void) => rec(48, 40, (p) => {
  planks(p, RM.wood, 8, { base: 4, joints: 0, knots: 0.2, seed: 301 });
  p.frame(0, 0, 48, 40, RM.woodDark[0]); p.frame(1, 1, 46, 38, RM.wood[5]); p.frame(2, 2, 44, 36, RM.wood[2]);
  draw(p);
}, false);
const SIGNS = {
  sign_food: sign((p) => { p.ellipse(24, 22, 14, 7, 0xd8a85e); p.ellipse(24, 20, 12, 5, 0xe8c07a); for (let x = 14; x < 34; x += 4) p.line(x, 18, x + 2, 22, 0xa06a30); p.ellipse(24, 27, 13, 3, 0x7a4a20); }),
  sign_restaurant: sign((p) => { p.ellipse(24, 21, 12, 12, 0xf2ead6); p.ellipse(24, 21, 8, 8, 0xd8d0c0); p.thick(8, 9, 8, 33, 2, 0x9aa2a8); for (const x of [6, 8, 10]) p.vline(x, 8, 14, 0x9aa2a8); p.thick(40, 9, 40, 33, 2, 0x9aa2a8); p.ellipse(40, 12, 2, 4, 0x9aa2a8); }),
  sign_candy: sign((p) => { p.ellipse(24, 20, 9, 9, 0xf28aa8); for (let a = 0; a < 6.28; a += 0.5) p.px(24 + Math.cos(a) * 5, 20 + Math.sin(a) * 5, 0xfff0f4); p.poly([[15, 20], [8, 14], [8, 26]], 0x6ac0f0); p.poly([[33, 20], [40, 14], [40, 26]], 0x6ac0f0); }),
  sign_toys: sign((p) => { p.poly([[24, 8], [34, 22], [24, 34], [14, 22]], 0xe8c03a); p.poly([[24, 8], [34, 22], [24, 22]], 0xc6402c); p.poly([[24, 22], [24, 34], [14, 22]], 0x3a6fc2); p.vline(24, 4, 8, 0x3b1a10); }),
  sign_weapons: sign((p) => { for (const s of [-1, 1]) { p.thick(24 - 14 * s, 32, 24 + 12 * s, 8, 2, 0xc8d0d8); p.line(24 - 14 * s, 32, 24 + 12 * s, 8, 0xf0f4f8); p.thick(24 - 10 * s, 24, 24 - 6 * s, 30, 3, 0xd48c18); } }),
  sign_doctor: sign((p) => { p.rect(19, 8, 10, 26, 0xc6402c); p.rect(11, 16, 26, 10, 0xc6402c); p.rect(20, 9, 2, 24, 0xe06440); p.rect(12, 17, 24, 2, 0xe06440); }),
  sign_shipwright: sign((p) => { p.thick(10, 30, 34, 10, 3, 0x8a5429); p.rect(30, 6, 10, 7, 0x6f7784); p.rect(31, 7, 8, 2, 0x949ca5); p.thick(38, 30, 14, 10, 2, 0x9aa2a8); p.ellipse(13, 9, 3, 3, 0x9aa2a8); }),
  sign_animals: sign((p) => { p.ellipse(24, 26, 8, 6, 0x3b1a10); for (const [x, y] of [[14, 16], [20, 11], [28, 11], [34, 16]]) p.ellipse(x, y, 3, 3.5, 0x3b1a10); }),
  sign_tavern: sign((p) => { p.rect(14, 10, 16, 22, 0xd48c18); p.rect(14, 8, 16, 4, 0xf8f4ee); p.ellipse(16, 8, 3, 2.5, 0xf8f4ee); p.ellipse(27, 8, 3, 2.5, 0xf8f4ee); p.frame(30, 14, 6, 12, 0xa26010); p.frame(31, 15, 4, 10, 0xa26010); for (let y = 14; y < 32; y += 6) p.hline(14, 29, y, 0xa26010); }),
  sign_black_market: sign((p) => { p.fill(0x1a1420); p.frame(0, 0, 48, 40, 0x0a080c); p.ellipse(24, 20, 14, 8, 0xd8d0c0); p.ellipse(24, 20, 5, 5, 0x6a2a8a); p.ellipse(24, 20, 2, 2, 0x0a080c); }),
  sign_training: sign((p) => { p.vline(24, 6, 34, 0x6e4a2a); p.hline(12, 36, 14, 0x6e4a2a); p.ellipse(24, 10, 4, 4, 0xc9a24c); p.rect(19, 14, 11, 14, 0xc9a24c); p.line(19, 18, 29, 24, 0xc6402c); }),
  sign_bounty: sign((p) => { p.rect(13, 6, 22, 28, 0xe0d3b2); p.text('W', 21, 8, 0x211a27); p.ellipse(24, 22, 5, 6, 0x584735); p.rect(16, 30, 16, 1, 0xc6402c); p.px(14, 7, 0x2a2c37); p.px(33, 7, 0x2a2c37); }),
  sign_warehouse: sign((p) => { p.rect(12, 12, 24, 20, 0xac6f36); p.frame(12, 12, 24, 20, 0x422817); p.line(12, 12, 35, 31, 0x653c20); p.line(35, 12, 12, 31, 0x653c20); }),
  sign_checkpoint: sign((p) => { p.vline(14, 6, 34, 0x3b3f4b); p.rect(15, 7, 20, 13, 0x1c397a); p.rect(15, 7, 20, 2, 0xf2ead6); p.ellipse(25, 14, 3, 3, 0xf2ead6); }),
  sign_arena: sign((p) => { for (const s of [-1, 1]) p.thick(24 - 12 * s, 30, 24 + 10 * s, 8, 3, 0xc8d0d8); p.ellipse(24, 22, 7, 8, 0xc6402c); p.ellipse(24, 22, 4, 5, 0xe06e2c); }),
  sign_taming: sign((p) => { p.ellipse(24, 24, 9, 7, 0xf2ead6); p.ellipse(32, 17, 5, 4, 0xc8a888); p.px(33, 16, 0x14121a); for (let i = 0; i < 5; i++) p.ellipse(17 + i * 3, 18, 2.5, 2.5, 0xe2d8c0); }),
};

const ALL: Record<string, Recipe> = { ...RECIPES, ...FLAGS, ...SIGNS };
export type TexKey = keyof typeof RECIPES | keyof typeof FLAGS | keyof typeof SIGNS;
export const TEX_KEYS = Object.keys(ALL) as TexKey[];
export const hasTex = (k: string): k is TexKey => k in ALL;

// ---------------------------------------------------------------- public API
const canvases = new Map<string, HTMLCanvasElement>();
const textures = new Map<string, THREE.CanvasTexture>();
export function texPix(key: TexKey): Pix { const r = ALL[key]; const p = new Pix(r.w, r.h, hashSeed(key), r.wrap !== false); r.draw(p); return p; }
function hashSeed(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) % 100000; }
/** The painted canvas for a recipe (cached). */
export function texCanvas(key: TexKey): HTMLCanvasElement {
  let c = canvases.get(key); if (!c) { c = texPix(key).canvas(); canvases.set(key, c); } return c;
}
/** Standalone tileable texture (cached; clone() it before changing repeat). Nearest magnification, sRGB. */
export function tex(key: TexKey): THREE.CanvasTexture {
  let t = textures.get(key);
  if (!t) {
    t = new THREE.CanvasTexture(texCanvas(key)); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
    if (ALL[key].wrap !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    textures.set(key, t);
  }
  return t;
}
/** Size of one repeat in metres at world density. */
export function texSize(key: TexKey): [number, number] { const ph = PHOTO[key]; if (ph) return [ph.m, ph.m]; const r = ALL[key]; return [r.w / TEXEL, r.h / TEXEL]; }
export const texInfo = (key: TexKey) => ({ w: ALL[key].w, h: ALL[key].h, wrap: ALL[key].wrap !== false });

// ---------------------------------------------------------------- PBR atlas
// Real-world surfaces come from Poly Haven CC0 photo materials (diffuse + OpenGL normal + ARM, 1k downsampled to
// 512 in public/models/tex); the painted recipes above stay for decals, signs, flags, cards and as the placeholder
// until a photo arrives (and offline). Three atlases share one layout: albedo (4096, sRGB), normal + ARM (2048,
// linear: R ambient occlusion, G roughness, B metalness). Procedural tiles are upscaled 2x (nearest) so pixel
// signs stay crisp under linear filtering; their normal comes from the painted luminance, ARM from MATERIAL below.
/** photo material per key: Poly Haven id, metres per repeat, optional tint (sRGB multiply) */
export const PHOTO: Partial<Record<TexKey, { id: string; m: number; tint?: string }>> = {
  deck: { id: 'wood_floor_deck', m: 1.8, tint: '#e8d8c8' }, wood: { id: 'weathered_planks', m: 2.0 }, woodDark: { id: 'old_planks_02', m: 2.0 },
  drift: { id: 'wood_planks_grey', m: 1.5 }, beam: { id: 'rough_wood', m: 1.1 }, hull: { id: 'weathered_plank_siding', m: 1.6 },
  hullWood: { id: 'weathered_planks', m: 2.0, tint: '#d8c8b8' }, stone: { id: 'old_stone_wall', m: 2.2 }, stoneDark: { id: 'castle_wall_slates', m: 2.5 },
  fortWall: { id: 'coral_fort_wall_01', m: 2.2 }, skystone: { id: 'white_sandstone_blocks_02', m: 2.4 }, skystoneMoss: { id: 'mossy_sandstone', m: 2.2 },
  cobble: { id: 'cobblestone_floor_01', m: 1.6 }, pavers: { id: 'monastery_stone_floor', m: 2.4 }, rock: { id: 'rock_face', m: 4.0 },
  rockMoss: { id: 'mossy_rock', m: 3.5 }, plaster: { id: 'white_plaster_rough_01', m: 1.8 }, roof: { id: 'clay_roof_tiles', m: 3.0 },
  thatch: { id: 'thatch_roof_angled', m: 1.2 }, sand: { id: 'coast_sand_01', m: 5.0, tint: '#fff0d0' }, sandWet: { id: 'damp_beach_sand', m: 3.0 },
  grass: { id: 'leafy_grass', m: 3.0, tint: '#d8f0a0' }, meadow: { id: 'sparse_grass', m: 3.0, tint: '#e0f0a8' }, jungle: { id: 'forest_leaves_02', m: 3.0 },
  dirt: { id: 'dry_ground_rocks', m: 3.5 }, path: { id: 'stony_dirt_path', m: 2.5 }, mud: { id: 'brown_mud_02', m: 2.5 }, moss: { id: 'mossy_rock', m: 2.0 },
  bark: { id: 'bark_brown_01', m: 1.2 }, palmBark: { id: 'palm_bark', m: 1.4 }, coral: { id: 'coral_ground_02', m: 2.0 },
  paintWhite: { id: 'distressed_painted_planks', m: 1.6 }, paintBlue: { id: 'blue_painted_planks', m: 1.5 }, tilled: { id: 'brown_mud_02', m: 1.6 },
};
/** roughness / metalness of the painted tiles (photo tiles carry their own ARM) */
const MATERIAL: Partial<Record<TexKey, [number, number]>> = {
  brass: [0.32, 1], gold: [0.28, 1], gilt: [0.3, 1], copper: [0.42, 1], iron: [0.5, 0.85], ironDark: [0.58, 0.8],
  window: [0.08, 0], windowDark: [0.12, 0], water: [0.06, 0], paper: [0.92, 0], ledger: [0.9, 0], flame: [1, 0],
  sail: [0.95, 0], cloth: [0.95, 0], canvas: [0.95, 0], burlap: [1, 0], straw: [0.95, 0], rope: [0.95, 0], leather: [0.6, 0],
  bone: [0.7, 0], crab: [0.45, 0], charred: [0.95, 0], hole: [1, 0], featherStone: [0.75, 0], fruit: [0.45, 0],
};
export interface AtlasTile {
  /** content origin in the albedo atlas (px) */ x: number; y: number;
  /** period in the albedo atlas (px) */ w: number; h: number;
  /** metres per period on world geometry */ mw: number; mh: number;
  clamp: boolean; key: TexKey; photo?: string;
}
export interface Atlas {
  texture: THREE.CanvasTexture; normal: THREE.CanvasTexture; arm: THREE.CanvasTexture; size: number;
  tiles: Record<string, AtlasTile>; canvas: HTMLCanvasElement;
  /** resolves when every photo material is in the atlas */
  ready: Promise<void>;
}
const PITCH = 144, GRID = 28, GUT = 8, ASIZE = 4096, NSIZE = 2048;
let _atlas: Atlas | null = null;
const photoBase = () => import.meta.env.BASE_URL + 'models/tex/';
/** hero photo sets (what the camera meets up close: decks, planking, beams, hulls, paint, plaster, roofs) get 5x5 blocks
 *  (704 px per repeat) from 1k sources in public/models/tex1k (falls back to the 512 set) */
/** photo albedos flattened toward their mean before posterising (0..1): calm washes instead of blotchy grime */
const SOFT: Partial<Record<TexKey, number>> = { plaster: 0.6, paintWhite: 0.35, paintBlue: 0.35, fortWall: 0.4, skystone: 0.25 };
const BIG: Partial<Record<TexKey, 1>> = { deck: 1, wood: 1, woodDark: 1, beam: 1, hull: 1, paintWhite: 1, paintBlue: 1, plaster: 1, roof: 1 };
const photo1kBase = () => import.meta.env.BASE_URL + 'models/tex1k/';
/** Photo -> pixel art (the house look, same recipe as style.ts pixelMap): box-downscale to P x P, posterise luminance
 *  into 7 hue-shifted bands (cool shade, warm light). `post` false: plain downscale (normal / ARM maps on the same grid). */
export function pixelArt(im: CanvasImageSource, P: number, o: { tint?: string; post?: boolean; soft?: number } = {}): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = P; const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, P, P);
  if (o.tint) { g.globalCompositeOperation = 'multiply'; g.fillStyle = o.tint; g.fillRect(0, 0, P, P); g.globalCompositeOperation = 'source-over'; }
  if (o.post === false) return c;
  const id = g.getImageData(0, 0, P, P), d = id.data; const BANDS = 7;
  if (o.soft) { // flatten the photo's blotches toward its mean (lime wash, paint): pixel art wants calm big shapes
    let mr = 0, mg = 0, mb = 0; const n = d.length / 4; for (let i = 0; i < d.length; i += 4) { mr += d[i]; mg += d[i + 1]; mb += d[i + 2]; } mr /= n; mg /= n; mb /= n;
    const k = 1 - o.soft; for (let i = 0; i < d.length; i += 4) { d[i] = mr + (d[i] - mr) * k; d[i + 1] = mg + (d[i + 1] - mg) * k; d[i + 2] = mb + (d[i + 2] - mb) * k; }
  }
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2]; const L = (r * 0.3 + gg * 0.59 + b * 0.11) / 255;
    const q = Math.min(BANDS - 1, Math.floor(L * BANDS)); const f = (0.1 + ((q + 0.5) / BANDS) * 0.88) / Math.max(L, 1e-3);
    const tw = (q - (BANDS - 1) / 2) / ((BANDS - 1) / 2);
    d[i] = Math.min(255, r * f * (1 + 0.06 * tw)); d[i + 1] = Math.min(255, gg * f * (1 + 0.012 * tw)); d[i + 2] = Math.min(255, b * f * (1 - 0.08 * tw));
  }
  g.putImageData(id, 0, 0); return c;
}
/** pixel-art grid for a repeat of `m` metres drawn at `size` px: the divisor of size closest to ~44 px per metre */
export function pixelGrid(size: number, m: number, ppm = 72): number {
  let best = size, bd = 1e9; for (let k = 2; k <= 16; k++) { if (size % k) continue; const P = size / k; const dd = Math.abs(P - m * ppm); if (dd < bd) { bd = dd; best = P; } } return best;
}
/** All materials packed into the shared PBR atlas (albedo 4096 sRGB + normal / ARM 2048 linear, same layout): Poly Haven
 *  photo sets (3x3 blocks, 416 px per repeat from 512 sources; BIG hero sets 5x5 blocks, 704 px from 1k) and painted recipes
 *  (2x2 blocks). Linear + mips + anisotropy 8.
 *  Photos stream in (painted placeholder first); atlas().ready resolves when done. */
export function atlas(): Atlas {
  if (_atlas) return _atlas;
  const mk = (n: number) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
  const cv = mk(ASIZE), cn = mk(NSIZE), ca = mk(NSIZE);
  const ctx = cv.getContext('2d')!, ctn = cn.getContext('2d')!, cta = ca.getContext('2d')!;
  ctn.fillStyle = 'rgb(128,128,255)'; ctn.fillRect(0, 0, NSIZE, NSIZE); cta.fillStyle = 'rgb(255,216,0)'; cta.fillRect(0, 0, NSIZE, NSIZE);
  const used = new Uint8Array(GRID * GRID);
  const alloc = (n: number): [number, number] => {
    for (let j = 0; j + n <= GRID; j++) for (let i = 0; i + n <= GRID; i++) {
      let ok = true; for (let b = 0; b < n && ok; b++) for (let a = 0; a < n && ok; a++) if (used[(j + b) * GRID + i + a]) ok = false;
      if (ok) { for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) used[(j + b) * GRID + i + a] = 1; return [i * PITCH, j * PITCH]; }
    }
    throw new Error('atlas full');
  };
  const tiles: Record<string, AtlasTile> = {};
  const photoKeys = TEX_KEYS.filter((k) => PHOTO[k]); const paintKeys = TEX_KEYS.filter((k) => !PHOTO[k]);
  const jobs: Promise<void>[] = [];
  const blit = (pix: Pix, k: number, clamp: boolean, alpha: boolean, bx: number, by: number, cw: number, chh: number, g: number, ctx2: CanvasRenderingContext2D, fn: (si: number, D: Uint8ClampedArray, di: number) => void) => {
    const W = cw + g * 2, H = chh + g * 2; const img = ctx2.createImageData(W, H); const D = img.data;
    for (let y = -g; y < chh + g; y++) for (let x = -g; x < cw + g; x++) {
      let u: number, v: number;
      if (clamp) { u = Math.max(0, Math.min(pix.w - 1, Math.floor(x / k))); v = Math.max(0, Math.min(pix.h - 1, Math.floor(y / k))); }
      else { const X = Math.floor(x / k), Y = Math.floor(y / k); u = ((X % pix.w) + pix.w) % pix.w; v = ((Y % pix.h) + pix.h) % pix.h; }
      const si = (v * pix.w + u) * 4, di = ((y + g) * W + (x + g)) * 4; fn(si, D, di); if (!alpha) D[di + 3] = 255;
    }
    ctx2.putImageData(img, bx - g, by - g);
  };
  const paint = (key: TexKey, bx: number, by: number, room: number) => { // painted recipe into a block (content origin bx,by; room px)
    const r = ALL[key]; const p = texPix(key); const clamp = r.wrap === false;
    const k = clamp ? Math.max(1, Math.floor(Math.min(room / r.w, room / r.h))) : 2;
    const cw = clamp ? r.w * k : room, chh = clamp ? r.h * k : room;
    blit(p, k, clamp, clamp || !!r.alpha, bx, by, cw, chh, GUT, ctx, (si, D, di) => { D[di] = p.d[si]; D[di + 1] = p.d[si + 1]; D[di + 2] = p.d[si + 2]; D[di + 3] = p.d[si + 3]; });
    const lum = (x: number, y: number) => { if (clamp) { x = Math.max(0, Math.min(p.w - 1, x)); y = Math.max(0, Math.min(p.h - 1, y)); } else { x = ((x % p.w) + p.w) % p.w; y = ((y % p.h) + p.h) % p.h; } const i = (y * p.w + x) * 4; return (p.d[i] * 0.3 + p.d[i + 1] * 0.59 + p.d[i + 2] * 0.11) / 255; };
    const kn = k / 2; const [ro, me] = MATERIAL[key] ?? [0.85, 0];
    const nb = new Pix(p.w, p.h, 1, !clamp); const ab = new Pix(p.w, p.h, 1, !clamp);
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const dx = (lum(x + 1, y) - lum(x - 1, y)) * 1.6, dup = (lum(x, y - 1) - lum(x, y + 1)) * 1.6;
      const l = Math.hypot(dx, dup, 1); const i = (y * p.w + x) * 4;
      nb.d[i] = (-dx / l * 0.5 + 0.5) * 255; nb.d[i + 1] = (-dup / l * 0.5 + 0.5) * 255; nb.d[i + 2] = (1 / l * 0.5 + 0.5) * 255; nb.d[i + 3] = 255;
      const L = lum(x, y); ab.d[i] = 255 * (0.75 + 0.25 * Math.min(1, L * 2)); ab.d[i + 1] = 255 * Math.min(1, ro * (1.08 - L * 0.16)); ab.d[i + 2] = 255 * me; ab.d[i + 3] = 255;
    }
    const ncw = Math.round(cw / 2), nch = Math.round(chh / 2);
    blit(nb, kn, clamp, false, bx / 2, by / 2, ncw, nch, GUT / 2, ctn, (si, D, di) => { D[di] = nb.d[si]; D[di + 1] = nb.d[si + 1]; D[di + 2] = nb.d[si + 2]; });
    blit(ab, kn, clamp, false, bx / 2, by / 2, ncw, nch, GUT / 2, cta, (si, D, di) => { D[di] = ab.d[si]; D[di + 1] = ab.d[si + 1]; D[di + 2] = ab.d[si + 2]; });
    return { cw, chh, clamp, k };
  };
  for (const key of [...photoKeys.filter((q) => BIG[q]), ...photoKeys.filter((q) => !BIG[q])]) { // big blocks first (packing)
    const ph = PHOTO[key]!; const nb = BIG[key] ? 5 : 3; const [bx0, by0] = alloc(nb); const bx = bx0 + GUT, by = by0 + GUT; const C = PITCH * nb - GUT * 2; // 704 | 416
    paint(key, bx, by, C); // placeholder until the photo arrives
    tiles[key] = { x: bx, y: by, w: C, h: C, mw: ph.m, mh: ph.m, clamp: false, key, photo: ph.id };
    if (typeof Image === 'undefined') continue;
    const load = (suf: string, big = !!BIG[key]): Promise<HTMLImageElement | null> => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => (big ? load(suf, false).then(res) : res(null)); im.src = (big ? photo1kBase() : photoBase()) + ph.id + '_' + suf + '.jpg'; });
    jobs.push(Promise.all([load('diff'), load('nor'), load('arm')]).then(([d, n, a]) => {
      // pixel art: every photo set is resampled onto one pixel grid (albedo posterised), drawn back with nearest
      const P = pixelGrid(C, ph.m);
      const tile = (c2: CanvasRenderingContext2D, im: HTMLImageElement | null, x: number, y: number, size: number, g: number, tint?: string, post = false) => {
        if (!im) return; const src = pixelArt(im, post ? P : Math.max(8, Math.round(P * size / C)), { tint, post, soft: post ? SOFT[key] : undefined });
        c2.save(); c2.beginPath(); c2.rect(x - g, y - g, size + g * 2, size + g * 2); c2.clip(); c2.imageSmoothingEnabled = false;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) c2.drawImage(src, x + i * size, y + j * size, size, size);
        c2.restore();
      };
      tile(ctx, d, bx, by, C, GUT, ph.tint, true); tile(ctn, n, bx / 2, by / 2, C / 2, GUT / 2); tile(cta, a, bx / 2, by / 2, C / 2, GUT / 2);
    }));
  }
  for (const key of paintKeys) {
    const [bx0, by0] = alloc(2); const bx = bx0 + GUT, by = by0 + GUT; const room = PITCH * 2 - GUT * 2 - 16; // 256
    const r = ALL[key]; const o = paint(key, bx, by, room);
    tiles[key] = { x: bx, y: by, w: o.clamp ? o.cw : r.w * 2, h: o.clamp ? o.chh : r.h * 2, mw: r.w / TEXEL, mh: r.h / TEXEL, clamp: o.clamp, key };
  }
  const tex = (c: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.magFilter = THREE.NearestFilter; t.userData.px = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.flipY = false; t.generateMipmaps = true; return t; };
  const t = tex(cv, true), tn = tex(cn, false), ta = tex(ca, false);
  const ready = Promise.all(jobs).then(() => { t.needsUpdate = true; tn.needsUpdate = true; ta.needsUpdate = true; });
  _atlas = { texture: t, normal: tn, arm: ta, size: ASIZE, tiles, canvas: cv, ready };
  return _atlas;
}
