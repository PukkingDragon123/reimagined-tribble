// Pixel painter for every procedural UI surface (textures, frames, icons, paper, glyph art).
// Ported from the owner's PixelCanvas (Lerfolese src/gfx/pixel.js + ui2d/scholar.js) to TS:
// a Uint32 pixel buffer painted in hand-picked ramps, Bayer/checker dithering on band edges,
// SDF bevelled shapes lit from the top-left, 1 px dark outlines. Painted at art resolution and
// shown at integer scale with `image-rendering: pixelated`.

export type Ramp = number[];

/** '#rrggbb' | '#rrggbbaa' -> packed little-endian ABGR (what Uint32Array over ImageData wants). */
const packCache = new Map<string, number>();
export function pack(c: string | number): number {
  if (typeof c === 'number') return c >>> 0;
  let v = packCache.get(c);
  if (v === undefined) {
    const n = parseInt(c.slice(1, 7), 16);
    const a = c.length >= 9 ? parseInt(c.slice(7, 9), 16) : 255;
    v = ((a << 24) | ((n & 255) << 16) | (n & 0xff00) | ((n >> 16) & 255)) >>> 0;
    packCache.set(c, v);
  }
  return v;
}
export const ramp = (...hex: string[]): Ramp => hex.map(pack);
/** packed -> [r,g,b,a] */
export const unpack = (v: number): [number, number, number, number] => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24];
export const rgba = (r: number, g: number, b: number, a = 255) => (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
/** multiply a packed colour's rgb */
export function mul(v: number, f: number) { const [r, g, b, a] = unpack(v); return rgba(Math.min(255, r * f), Math.min(255, g * f), Math.min(255, b * f), a); }
export function mix(a: number, b: number, t: number) { const A = unpack(a), B = unpack(b); return rgba(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t, A[3] + (B[3] - A[3]) * t); }

// ---------------------------------------------------------------- noise (deterministic, optionally periodic)
export function h1(n: number) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
export function h2(x: number, y: number, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const sm = (t: number) => t * t * (3 - 2 * t);
/** smooth value noise, cell size s; period p (in cells) makes it tile */
export function vnoise(x: number, y: number, s: number, seed = 0, p = 0) {
  const X = x / s, Y = y / s, i = Math.floor(X), j = Math.floor(Y), u = sm(X - i), v = sm(Y - j);
  const w = (k: number) => (p ? ((k % p) + p) % p : k);
  const a = h2(w(i), w(j), seed), b = h2(w(i + 1), w(j), seed), c = h2(w(i), w(j + 1), seed), d = h2(w(i + 1), w(j + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** fbm over vnoise; tiles when size % s == 0 and p = size / s */
export function fbm(x: number, y: number, s: number, oct: number, seed = 0, size = 0) {
  let a = 0.5, f = 1, t = 0, n = 0;
  for (let i = 0; i < oct; i++) { const cs = s / f; t += a * vnoise(x, y, cs, seed + i * 31, size ? Math.max(1, Math.round(size / cs)) : 0); n += a; a *= 0.5; f *= 2; }
  return t / n;
}
/** Worley (cellular) distance to nearest feature point, tiles with period p cells of size s */
export function worley(x: number, y: number, s: number, seed = 0, p = 0) {
  const X = x / s, Y = y / s, i = Math.floor(X), j = Math.floor(Y);
  let d1 = 9, d2 = 9;
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const ci = i + ox, cj = j + oy;
    const wi = p ? ((ci % p) + p) % p : ci, wj = p ? ((cj % p) + p) % p : cj;
    const fx = ci + h2(wi, wj, seed), fy = cj + h2(wi, wj, seed + 7);
    const d = Math.hypot(fx - X, fy - Y);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return [d1, d2];
}
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
export const bayer = (x: number, y: number) => BAYER4[(y & 3) * 4 + (x & 3)];
/** continuous tone -> ramp index; band edges get a checkerboard so values turn softly but stay crisp */
export function band(t: number, x: number, y: number, lo = 0, hi = 99) {
  const f = t - Math.floor(t); let k = Math.floor(t);
  if (f > 0.4 && f < 0.6 && (x + y) & 1) k++; else if (f >= 0.6) k++;
  return Math.max(lo, Math.min(hi, k));
}
/** ordered-dither variant (softer, 4x4 Bayer) */
export function dband(t: number, x: number, y: number, lo = 0, hi = 99) { return Math.max(lo, Math.min(hi, Math.floor(t + bayer(x, y) - 0.5 + 0.5))); }

// ---------------------------------------------------------------- SDFs (negative inside)
export const sdBox = (x: number, y: number, cx: number, cy: number, hw: number, hh: number, r = 0) => {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
export const sdCircle = (x: number, y: number, cx: number, cy: number, r: number) => Math.hypot(x - cx, y - cy) - r;
export const sdSeg = (x: number, y: number, ax: number, ay: number, bx: number, by: number, r: number) => {
  const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
  const t = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay || 1)));
  return Math.hypot(pax - bax * t, pay - bay * t) - r;
};

// ---------------------------------------------------------------- the painter
export class Pix {
  w: number; h: number;
  c: HTMLCanvasElement; g: CanvasRenderingContext2D;
  img: ImageData; d: Uint32Array;
  wrap = false;
  constructor(w: number, h: number) {
    this.w = Math.max(1, w | 0); this.h = Math.max(1, h | 0);
    this.c = document.createElement('canvas'); this.c.width = this.w; this.c.height = this.h;
    this.g = this.c.getContext('2d', { willReadFrequently: true })!;
    this.img = this.g.createImageData(this.w, this.h);
    this.d = new Uint32Array(this.img.data.buffer);
  }
  idx(x: number, y: number) {
    x |= 0; y |= 0;
    if (this.wrap) { x = ((x % this.w) + this.w) % this.w; y = ((y % this.h) + this.h) % this.h; }
    else if (x < 0 || y < 0 || x >= this.w || y >= this.h) return -1;
    return y * this.w + x;
  }
  set(x: number, y: number, c: number | string) { const i = this.idx(x, y); if (i >= 0) this.d[i] = typeof c === 'number' ? c : pack(c); }
  get(x: number, y: number) { const i = this.idx(x, y); return i >= 0 ? this.d[i] : 0; }
  alpha(x: number, y: number) { return this.get(x, y) >>> 24; }
  clear(x: number, y: number) { const i = this.idx(x, y); if (i >= 0) this.d[i] = 0; }
  /** alpha-blend colour c over the pixel with opacity a (0..1) */
  blend(x: number, y: number, c: number, a: number) {
    const i = this.idx(x, y); if (i < 0 || a <= 0) return;
    const d = this.d[i]; const da = d >>> 24;
    if (da === 0) { this.d[i] = (c & 0xffffff) | ((Math.round(255 * Math.min(1, a)) & 255) << 24); return; }
    this.d[i] = (mix(d, c | 0xff000000, Math.min(1, a)) & 0xffffff) | (da << 24);
  }
  /** shift a pixel's tone by multiplying rgb (keeps alpha) */
  tone(x: number, y: number, f: number) { const i = this.idx(x, y); if (i < 0) return; const v = this.d[i]; if (v >>> 24) this.d[i] = (mul(v, f) & 0xffffff) | (v & 0xff000000); }
  fill(c: number | string) { this.d.fill(typeof c === 'number' ? c : pack(c)); return this; }
  rect(x: number, y: number, w: number, h: number, c: number | string) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c); return this; }
  hline(x0: number, x1: number, y: number, c: number | string) { for (let x = x0; x <= x1; x++) this.set(x, y, c); }
  vline(x: number, y0: number, y1: number, c: number | string) { for (let y = y0; y <= y1; y++) this.set(x, y, c); }
  line(x0: number, y0: number, x1: number, y1: number, c: number | string) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1; let err = dx + dy;
    for (;;) { this.set(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
  }
  disc(cx: number, cy: number, r: number, c: number | string) {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++)
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) this.set(x, y, c);
  }
  /** shade an SDF region with a ramp, lit from the top-left; band 0 = outline */
  shape(x0: number, y0: number, w: number, h: number, sdf: (x: number, y: number) => number, R: Ramp, o: { outline?: number | null; face?: (x: number, y: number, d: number) => number | null; bevel?: number } = {}) {
    const n = R.length, bev = o.bevel ?? 1.6;
    const at = (x: number, y: number) => sdf(x + 0.5, y + 0.5);
    for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
      const d = at(x, y);
      if (d > 0) {
        if (o.outline !== null && (at(x - 1, y) <= 0 || at(x + 1, y) <= 0 || at(x, y - 1) <= 0 || at(x, y + 1) <= 0)) this.set(x0 + x, y0 + y, o.outline ?? R[0]);
        continue;
      }
      const gx = at(x + 1, y) - at(x - 1, y), gy = at(x, y + 1) - at(x, y - 1);
      const L = Math.hypot(gx, gy) || 1; const lit = (-gx - gy) / (L * 1.414);
      let t: number;
      if (d > -bev) t = lit > 0.3 ? n - 1 : lit > -0.25 ? n - 3 : 1;
      else { const f = o.face?.(x, y, d); t = f != null ? f : n - 3 + (x + y < (w + h) * 0.35 ? 1 : 0); }
      this.set(x0 + x, y0 + y, R[Math.max(0, Math.min(n - 1, t))]);
    }
  }
  /** 1 px outline around opaque pixels */
  outline(c: number | string, diagonal = false) {
    const v = typeof c === 'number' ? c : pack(c); const src = this.d.slice(); const W = this.w, H = this.h;
    const op = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && (src[y * W + x] >>> 24) > 40;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (op(x, y)) continue;
      let e = op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1);
      if (!e && diagonal) e = op(x - 1, y - 1) || op(x + 1, y - 1) || op(x - 1, y + 1) || op(x + 1, y + 1);
      if (e) this.d[y * W + x] = v;
    }
    return this;
  }
  /** soft drop shadow under opaque pixels (dx, dy offset, alpha) */
  shadow(dx: number, dy: number, a = 0.35, c = 0x0a0604) {
    const src = this.d.slice(); const W = this.w, H = this.h;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if ((src[y * W + x] >>> 24) > 40) continue;
      const sx = x - dx, sy = y - dy;
      if (sx >= 0 && sy >= 0 && sx < W && sy < H && (src[sy * W + sx] >>> 24) > 40) this.d[y * W + x] = (c & 0xffffff) | ((Math.round(a * 255) & 255) << 24);
    }
  }
  blit(p: Pix, x: number, y: number) { for (let j = 0; j < p.h; j++) for (let i = 0; i < p.w; i++) { const v = p.d[j * p.w + i]; if (v >>> 24) this.set(x + i, y + j, v); } }
  done(): HTMLCanvasElement { this.g.putImageData(this.img, 0, 0); return this.c; }
  url(): string { return this.done().toDataURL(); }
  /** nearest-neighbour upscale into a new canvas */
  scaled(s: number): HTMLCanvasElement {
    this.done(); const c = document.createElement('canvas'); c.width = this.w * s; c.height = this.h * s;
    const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; g.drawImage(this.c, 0, 0, c.width, c.height); return c;
  }
}

/** String-grid sprite: rows of chars mapped through a palette (missing/'.' = transparent). */
export function grid(rows: string[], pal: Record<string, number | string>): Pix {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length));
  const p = new Pix(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < rows[y].length; x++) { const ch = rows[y][x]; const c = pal[ch]; if (c != null) p.set(x, y, c); }
  return p;
}

// ---------------------------------------------------------------- shared ramps (dark -> light)
export const R = {
  ink: ramp('#0b0705', '#1a100a', '#2a1a10'),
  brass: ramp('#24130a', '#4b2a12', '#7b4a1a', '#ad7826', '#d8a63a', '#f2d36c', '#fff4c4'),
  gold: ramp('#3a1e04', '#7a4a0a', '#b87a10', '#e8a820', '#ffd44a', '#fff09a', '#ffffff'),
  iron: ramp('#0e0f12', '#22252c', '#3a3f4a', '#5a6170', '#8089a0', '#b4bccc', '#eef2f8'),
  silver: ramp('#14161e', '#2c3040', '#4a5068', '#727a96', '#a0a8c4', '#d0d6ec', '#ffffff'),
  oak: ramp('#1a0e08', '#2e1a0e', '#452914', '#5e3a1c', '#7a4e28', '#966236', '#b07a48'),
  walnut: ramp('#0e0705', '#1c0f09', '#2c180e', '#3e2314', '#53301c', '#6a3f26', '#82502f'),
  teak: ramp('#1c0a06', '#341409', '#4e1f0e', '#6a2c14', '#86391a', '#a24a24', '#bc6030'),
  drift: ramp('#16130f', '#2a2520', '#3e3830', '#565046', '#70695c', '#8c8474', '#aaa290'),
  deck: ramp('#22160c', '#3c2714', '#58391e', '#76502a', '#946838', '#b08248', '#c89c60'),
  leather: ramp('#12050a', '#2a0c10', '#461814', '#64261c', '#843a26', '#a45232', '#c06e44'),
  leatherBlack: ramp('#060406', '#120c0e', '#1e1416', '#2c1e1e', '#3c2a28', '#4e3832'),
  parch: ramp('#4e3018', '#7a5530', '#a37c4c', '#c49e68', '#dcbc84', '#ead09c', '#f4e2b8', '#fbf0d4'),
  poster: ramp('#3e2810', '#6a4a22', '#94703a', '#b48e52', '#cca868', '#dcbe80', '#e8d098', '#f2e0b0'),
  blue: ramp('#04101e', '#08203a', '#0e3058', '#164274', '#20568e', '#3070aa', '#5a96cc', '#9cc8ee'),
  stone: ramp('#07060a', '#0e0c12', '#16131c', '#1f1b27', '#2a2534', '#373044', '#463d56'),
  blood: ramp('#1c0204', '#3a0608', '#6a0e12', '#9a1a1c', '#c8302a', '#e8584a', '#ff9a80'),
  teal: ramp('#02100f', '#04201e', '#0a3a38', '#12605a', '#1e8a80', '#3ab8a8', '#8ae8d8'),
  sea: ramp('#030a16', '#061428', '#0c2a4a', '#164a78', '#2a72a8', '#4a9ed0', '#9ad4f0'),
  green: ramp('#04140a', '#0a2a14', '#14481e', '#226a2a', '#3a9038', '#6cbc4a', '#b4e88a'),
  cream: ramp('#3a2a1c', '#6a5640', '#9a8466', '#c4b08e', '#e2d2b0', '#f6ecd4', '#fffaf0'),
  violet: ramp('#0a0614', '#180e2a', '#2a1a48', '#40286a', '#5a3c90', '#7c5cb8', '#b9a6ff'),
  bone: ramp('#2a2418', '#4e4632', '#7a6e52', '#a89a78', '#cec2a0', '#ece2c6', '#fffbea'),
  rope: ramp('#2a1a08', '#4a3014', '#6e4c22', '#94703a', '#b89452', '#d8b878'),
  fire: ramp('#3a0a02', '#8a1e04', '#d04a08', '#f88a10', '#ffc838', '#fff0a0', '#ffffff'),
};
export const INKC = pack('#140a06');
