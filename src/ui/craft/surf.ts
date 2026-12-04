// CRAFT SURFACES (port of Lerfolese src/ui3d/craft.js, the owner's UI toolkit). Every UI object wears a LOW-RES,
// hand-placed pixel surface: each texel is (ramp, tone) inside a hue-shifted ramp, so grain, bevels, grooves, rivets and
// wear stay in hand-picked colours. Surfaces are painted at TEXEL css px per texel and uploaded pre-scaled by an integer
// K (crisp blocks under linear filtering, mipmapped when small). Matte: no specular, no env reflections.
//   const S = new Surf(64, 20); wood(S, 0, 0, 64, 20, RAMP.oak); S.bevel(); const tex = pxTex(S.toCanvas());
import * as THREE from 'three';
import { devPx } from '../studio';

/** css px per texel: the pixel-art grain of every UI object (2 = a texel is 2 px at 1080p) */
export const TEXEL = 2;

export type Ramp = readonly string[];
// ramps dark -> light, hue-shifted (warm lights, cool darks); the owner's Lerfolese ramps + the sea's own materials
export const RAMP = {
  walnut: ['#150b0c', '#2a1513', '#45231a', '#613522', '#7f4a2c', '#a0663c', '#c28a56'],
  oak: ['#1c0f0d', '#371d16', '#57311e', '#784626', '#9c6232', '#c08646', '#e0ae6c'],
  tar: ['#0c0a0c', '#171214', '#221a19', '#30241f', '#413026', '#57402f', '#6e523b'],
  drift: ['#18161a', '#2a2628', '#403a38', '#5a5149', '#776b5c', '#978a74', '#b8ab90'],
  brass: ['#24130f', '#4b2a17', '#7b4a1d', '#ad7826', '#d8a63a', '#f2d36c', '#fff4c4'],
  gold: ['#33150c', '#6c300e', '#a85e14', '#de9420', '#f8c63c', '#fff08a', '#fffde2'],
  verd: ['#0e1a18', '#173a32', '#246050', '#3a8a6c', '#64b48a', '#a2d6aa'],
  iron: ['#14131c', '#272837', '#3f4356', '#5f677c', '#8a95a6', '#bdc8d2', '#eef4f6'],
  rust: ['#1e0e0c', '#3e1a12', '#66301a', '#8e4a24', '#b46a34', '#d6925a'],
  leather: ['#1a0c0f', '#351816', '#56271c', '#7a3a24', '#9e542f', '#c07642', '#dc9e62'],
  leatherDark: ['#100809', '#1f1011', '#321a17', '#47261e', '#5e3426', '#784530', '#94593c'],
  rope: ['#251810', '#4a3220', '#755434', '#a07c4c', '#c6a46c', '#e6cc96'],
  twine: ['#2a1c12', '#523a24', '#7e6040', '#a88a60', '#cdb486', '#ecdcb6'],
  parch: ['#3a2216', '#6a4428', '#9e6e42', '#c89a64', '#e2c08a', '#f2dcaa', '#fcf0d0'],
  manila: ['#3a2a18', '#66492a', '#94703e', '#bc9658', '#d8b878', '#ecd6a0', '#f8ecca'],
  blue: ['#060c1a', '#0c1830', '#14284a', '#1e3c66', '#2c5486', '#4a74a6', '#8aaccc'],
  sail: ['#2a2822', '#48443a', '#6c6656', '#928a74', '#b6ac92', '#d6ceb4', '#eee8d4'],
  wax: ['#1c040e', '#480a1a', '#821424', '#bc2a2c', '#e25a40', '#fca07a'],
  lacquer: ['#1a0612', '#4a0c1c', '#7e1424', '#b42a2a', '#de5a3c', '#f89a6a'],
  slate: ['#0c0e14', '#181c26', '#252c3a', '#343e50', '#4a566c', '#66748a'],
  chalk: ['#7a8090', '#b4bac4', '#e8ecee'],
  cloth: ['#1a0610', '#3c0c18', '#681624', '#962632', '#c04444', '#e07a62'],
  teal: ['#08181c', '#0f2c30', '#184648', '#246660', '#368a7c', '#5cae98', '#98d4bc'],
  glass: ['#0a1612', '#142a22', '#1e4234', '#2e5e48', '#4a8064', '#7aa88a', '#c4e0c8'],
  rum: ['#1c0804', '#3e1406', '#6a2608', '#9a420c', '#c86a18', '#eaa03a', '#ffd88a'],
  sea: ['#06141e', '#0b2534', '#12384a', '#1c5264', '#2c7080', '#4c94a0', '#8cc2c4'],
  char: ['#0e0a0e', '#1c1418', '#2e2022', '#47302a', '#664232'],
  thread: ['#3a1408', '#7c3a10', '#c47a1c', '#f0b83a', '#ffe48a', '#fff8d0'],
  bone: ['#352a22', '#5c4c3c', '#86765c', '#b2a47e', '#d8cca6', '#f4ecd2'],
  ink: ['#08060c', '#120d1a', '#1e1628', '#2c2238', '#3e3250'],
} satisfies Record<string, Ramp>;
export type RampName = keyof typeof RAMP;

// ---------------------------------------------------------------- deterministic noise
export function hash2(x: number, y: number, s = 0) { let h = (x | 0) * 374761393 + (y | 0) * 668265263 + s * 2147483647; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
export function vnoise(x: number, y: number, s = 0) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
export function fbm(x: number, y: number, s = 0, oct = 3) { let t = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < oct; i++) { t += vnoise(x * f, y * f, s + i * 17) * a; n += a; a *= 0.5; f *= 2; } return t / n; }
const hsh = hash2;

// ---------------------------------------------------------------- tone-indexed pixel surface
const rampIds = new Map<Ramp, number>(); const rampList: Ramp[] = []; const rampPack: Uint32Array[] = [];
const pack = (hex: string) => { const n = parseInt(hex.slice(1, 7), 16); return (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | ((n >> 16) & 255)) >>> 0; };
const RID = (r: Ramp) => { let i = rampIds.get(r); if (i == null) { i = rampList.length; rampList.push(r); rampPack.push(Uint32Array.from(r.map(pack))); rampIds.set(r, i); } return i; };
export const packHex = pack;

export class Surf {
  w: number; h: number; r: Int16Array; t: Int8Array; fx: Uint32Array;
  constructor(w: number, h: number) { this.w = Math.max(1, w | 0); this.h = Math.max(1, h | 0); const n = this.w * this.h; this.r = new Int16Array(n).fill(-1); this.t = new Int8Array(n); this.fx = new Uint32Array(n); }
  in(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  has(x: number, y: number) { x |= 0; y |= 0; return this.in(x, y) && (this.r[y * this.w + x] >= 0 || this.fx[y * this.w + x] !== 0); }
  set(x: number, y: number, ramp: Ramp, t: number) { x |= 0; y |= 0; if (!this.in(x, y)) return; const i = y * this.w + x; this.r[i] = RID(ramp); this.t[i] = Math.max(0, Math.min(ramp.length - 1, t | 0)); this.fx[i] = 0; }
  tone(x: number, y: number) { x |= 0; y |= 0; return this.in(x, y) && this.r[y * this.w + x] >= 0 ? this.t[y * this.w + x] : -1; }
  ramp(x: number, y: number): Ramp | null { x |= 0; y |= 0; const k = this.in(x, y) ? this.r[y * this.w + x] : -1; return k >= 0 ? rampList[k] : null; }
  shift(x: number, y: number, d: number) { x |= 0; y |= 0; if (!this.in(x, y)) return; const i = y * this.w + x; const k = this.r[i]; if (k < 0 || this.fx[i]) return; this.t[i] = Math.max(0, Math.min(rampList[k].length - 1, this.t[i] + d)); }
  setT(x: number, y: number, t: number) { x |= 0; y |= 0; if (!this.in(x, y)) return; const i = y * this.w + x; const k = this.r[i]; if (k < 0) return; this.t[i] = Math.max(0, Math.min(rampList[k].length - 1, t)); this.fx[i] = 0; }
  /** a fixed colour (hex) or erase (null) */
  pix(x: number, y: number, hex: string | null) { x |= 0; y |= 0; if (!this.in(x, y)) return; const i = y * this.w + x; if (hex == null) { this.r[i] = -1; this.fx[i] = 0; return; } this.fx[i] = pack(hex); }
  erase(x: number, y: number) { this.pix(x, y, null); }
  fill(mask: (x: number, y: number) => boolean, ramp: Ramp, tone: number | ((x: number, y: number) => number) = 3) { const tf = typeof tone === 'function'; for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (mask(x, y)) this.set(x, y, ramp, tf ? (tone as any)(x, y) : tone); return this; }
  rect(x0: number, y0: number, w: number, h: number, ramp: Ramp, tone: number | ((x: number, y: number) => number) = 3) { const tf = typeof tone === 'function'; for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.set(x, y, ramp, tf ? (tone as any)(x, y) : tone); return this; }
  /** inner bevel: lit top/left rim, shaded bottom/right rim (in-ramp shifts), w px wide */
  bevel(mask: ((x: number, y: number) => boolean) | null = null, { lit = 1, dark = -1, w = 1, lit2 = 0 } = {}) {
    const inside = mask || ((x: number, y: number) => this.has(x, y)); const ops: number[] = [];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (!inside(x, y) || !this.has(x, y)) continue;
      for (let k = 1; k <= w; k++) {
        const up = !inside(x, y - k), lf = !inside(x - k, y), dn = !inside(x, y + k), rt = !inside(x + k, y);
        if (up || lf) { ops.push(x, y, k === 1 ? lit : lit2 || Math.max(0, lit - 1)); break; }
        if (dn || rt) { ops.push(x, y, k === 1 ? dark : Math.min(0, dark + 1)); break; }
      }
    }
    for (let i = 0; i < ops.length; i += 3) this.shift(ops[i], ops[i + 1], ops[i + 2]); return this;
  }
  /** drawn ink outline: every filled texel that touches transparency becomes ink */
  inkEdge(color = '#1a0e12') { const ops: number[] = []; for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { if (!this.has(x, y)) continue; if (!this.has(x - 1, y) || !this.has(x + 1, y) || !this.has(x, y - 1) || !this.has(x, y + 1)) ops.push(x, y); } for (let i = 0; i < ops.length; i += 2) this.pix(ops[i], ops[i + 1], color); return this; }
  line(x0: number, y0: number, x1: number, y1: number, fn: (x: number, y: number) => void) { x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0; const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1; let e = dx + dy; for (;;) { fn(x0, y0); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } } }
  /** render pre-scaled by an integer K (nearest blocks), so linear sampling keeps every texel a crisp block */
  toCanvas(c?: HTMLCanvasElement, K = surfK(this.w, this.h)): HTMLCanvasElement {
    c = c || document.createElement('canvas'); const W = this.w * K, H = this.h * K; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d')!; const img = g.createImageData(W, H); const D = new Uint32Array(img.data.buffer);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const i = y * this.w + x; let v = this.fx[i]; if (!v) { const k = this.r[i]; if (k < 0) continue; v = rampPack[k][this.t[i]]; }
      for (let j = 0; j < K; j++) { const row = (y * K + j) * W + x * K; for (let q = 0; q < K; q++) D[row + q] = v; }
    }
    g.putImageData(img, 0, 0); (c as any).userData = { K }; return c;
  }
}
/** canvas px per texel: device-resolution blocks (>= 2 so linear magnification keeps them crisp), capped for big sheets */
export function surfK(w: number, h: number) { const want = Math.max(2, Math.min(6, Math.ceil(TEXEL * devPx()))); return Math.max(1, Math.min(want, Math.floor(4096 / Math.max(w, h)))); }

// ---------------------------------------------------------------- textures
export function pxTex(canvas: HTMLCanvasElement, { repeat = false } = {}) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (((canvas as any).userData?.K || 1) >= 2) { t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; }
  else { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
/** paint a surface w x h texels and return its texture */
export function paintTex(w: number, h: number, fn: (S: Surf) => void, o: { repeat?: boolean } = {}) { const S = new Surf(w, h); fn(S); return pxTex(S.toCanvas(), o); }
const sideCache = new Map<string, THREE.Texture>();
/** small repeating texture for slab edges (end grain / brushed metal / paper edge), mapped in world units */
export function sideTex(kind: RampName | 'paper') {
  let t = sideCache.get(kind); if (t) return t;
  const R: Ramp = kind === 'paper' ? RAMP.parch : RAMP[kind] || RAMP.walnut; const metal = kind === 'brass' || kind === 'iron' || kind === 'gold';
  const S = new Surf(16, 16); const mid = Math.floor(R.length / 2) - (kind === 'paper' || kind === 'parch' ? -1 : 1);
  S.rect(0, 0, 16, 16, R, (x, y) => (metal ? mid + (y % 5 === 0 ? -1 : 0) : kind === 'paper' || kind === 'parch' ? mid + (hash2(x, y, 3) > 0.8 ? 1 : 0) : mid + (((y + Math.round(Math.sin(x * 0.4) * 1.2)) % 4 === 0) ? -1 : 0) + (hash2(x >> 2, y, 7) > 0.85 ? 1 : 0)));
  t = pxTex(S.toCanvas(undefined, 4), { repeat: true }); sideCache.set(kind, t); return t;
}

// ---------------------------------------------------------------- material painters (hand-placed, deterministic)
type Mask = ((x: number, y: number) => boolean) | null;
const mid = (r: Ramp, d = 0) => Math.max(0, Math.min(r.length - 1, Math.floor((r.length - 1) / 2) + d));
/** wood: undulating broken grain streaks, a lit streak above some dark ones, knots, plank seams */
export function wood(S: Surf, x0: number, y0: number, w: number, h: number, ramp: Ramp = RAMP.walnut, { seed = 1, base = mid(ramp), vertical = false, knots = 1, seams = 0, mask = null as Mask, quiet = false, wear = 0 } = {}) {
  const inM = (x: number, y: number) => x >= x0 && y >= y0 && x < x0 + w && y < y0 + h && (!mask || mask(x, y));
  const gx = vertical ? 0.22 : 0.05, gy = vertical ? 0.05 : 0.22;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (inM(x, y)) S.set(x, y, ramp, base + (fbm(x * gx, y * gy, seed) > 0.62 ? 1 : 0) - (fbm(x * gx * 1.4 + 9, y * gy * 1.4, seed + 4) < 0.3 ? 1 : 0));
  const L = vertical ? h : w, Wd = vertical ? w : h;
  for (let j = 1; j < Wd - 1; j += (quiet ? 3 : 2) + ((hsh(j, seed, 2) * 2) | 0)) {
    let i = (hsh(j, seed, 3) * 6) | 0;
    while (i < L) {
      const len = 4 + ((hsh(i, j, seed) * 12) | 0); const lit = hsh(j, i, seed + 9) > 0.7;
      for (let k = 0; k < len && i + k < L; k++) {
        const u = i + k; const off = Math.round(Math.sin(u * 0.09 + j * 0.7 + seed) * 0.9);
        const x = vertical ? x0 + j + off : x0 + u, y = vertical ? y0 + u : y0 + j + off;
        if (!inM(x, y)) continue; S.shift(x, y, -1);
        if (lit) { const xl = vertical ? x - 1 : x, yl = vertical ? y : y - 1; if (inM(xl, yl) && S.tone(xl, yl) <= base) S.shift(xl, yl, 1); }
      }
      i += len + (quiet ? 6 : 2) + ((hsh(i, seed, 5) * 5) | 0);
    }
  }
  for (let k = 0; k < knots; k++) {
    if (hsh(k, seed, 11) > 0.75) continue;
    const cx = x0 + 4 + ((hsh(k, seed, 12) * Math.max(1, w - 8)) | 0), cy = y0 + 2 + ((hsh(k, seed, 13) * Math.max(1, h - 4)) | 0); const rx = vertical ? 1.6 : 3.2, ry = vertical ? 3.2 : 1.6;
    for (let y = -4; y <= 4; y++) for (let x = -6; x <= 6; x++) { const d = Math.hypot(x / rx, y / ry); const X = cx + x, Y = cy + y; if (!inM(X, Y)) continue; if (d < 0.6) S.setT(X, Y, 0); else if (d < 1.05) S.setT(X, Y, 1); else if (d < 1.5) S.setT(X, Y, base - 1); }
    if (inM(cx - 1, cy - 1)) S.setT(cx - 1, cy - 1, 2);
  }
  for (let s = 1; s <= seams; s++) { const p = Math.round((vertical ? w : h) * s / (seams + 1)); for (let u = 0; u < L; u++) { const x = vertical ? x0 + p : x0 + u, y = vertical ? y0 + u : y0 + p; if (!inM(x, y)) continue; S.setT(x, y, 0); const lx = vertical ? x + 1 : x, ly = vertical ? y : y + 1; if (inM(lx, ly)) S.setT(lx, ly, Math.min(ramp.length - 1, base + 1)); } }
  if (wear > 0) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { if (!inM(x, y)) continue; const e = Math.min(x - x0, y - y0, x0 + w - 1 - x, y0 + h - 1 - y); if (e < 3 && fbm(x * 0.3, y * 0.3, seed + 31) < 0.28 * wear) S.shift(x, y, 1); }
}
/** planks: boards side by side (vertical = boards run top-bottom), each with its own grain seed, dark seams, nails */
export function planks(S: Surf, x0: number, y0: number, w: number, h: number, ramp: Ramp = RAMP.walnut, { seed = 1, board = 22, vertical = true, nails = true, mask = null as Mask, base = mid(ramp) } = {}) {
  const L = vertical ? w : h; let p = 0, i = 0;
  while (p < L) {
    const bw = Math.min(L - p, board + ((hsh(i, seed, 41) * 7) | 0) - 3); const b0 = p; const sd = seed * 13 + i;
    const bx = vertical ? x0 + b0 : x0, by = vertical ? y0 : y0 + b0, bwW = vertical ? bw : w, bwH = vertical ? h : bw;
    const tone = base + (hsh(i, seed, 43) > 0.66 ? 1 : hsh(i, seed, 44) < 0.25 ? -1 : 0);
    wood(S, bx, by, bwW, bwH, ramp, { seed: sd, base: tone, vertical, knots: 1, mask, quiet: true });
    // seam: dark gap with a lit lip on the next board
    if (b0 > 0) for (let u = 0; u < (vertical ? h : w); u++) { const x = vertical ? bx : x0 + u, y = vertical ? y0 + u : by; if (mask && !mask(x, y)) continue; S.setT(x, y, 0); const lx = vertical ? x + 1 : x, ly = vertical ? y : y + 1; S.setT(lx, ly, Math.min(ramp.length - 1, tone + 1)); }
    if (nails) for (const f of [0.12, 0.88]) { const nx = vertical ? bx + Math.round(bw / 2) - 1 : x0 + Math.round(w * f), ny = vertical ? y0 + Math.round(h * f) : by + Math.round(bw / 2) - 1; if (!mask || mask(nx, ny)) nail(S, nx, ny); }
    p += bw; i++;
  }
}
/** brass: brushed streaks, one hard diagonal sheen plane, verdigris patina in corners */
export function brass(S: Surf, x0: number, y0: number, w: number, h: number, { seed = 1, ramp = RAMP.brass as Ramp, patina = 0.5, sheen = true, mask = null as Mask, base = 3 } = {}) {
  const inM = (x: number, y: number) => x >= x0 && y >= y0 && x < x0 + w && y < y0 + h && (!mask || mask(x, y));
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    if (!inM(x, y)) continue; let t = base;
    if (sheen) { const d = (x - x0) * 0.55 + (y - y0) - (w * 0.55 + h) * 0.32; if (d > 0 && d < h * 0.55) t = base + 1; if (d > h * 0.55 && d < h * 0.55 + 2) t = base; if (d < -h * 0.9) t = base - 1 + (hsh(x >> 2, y, seed) > 0.6 ? 1 : 0); }
    S.set(x, y, ramp, t);
  }
  for (let y = y0 + 1; y < y0 + h - 1; y++) { let x = x0 + ((hsh(y, seed, 1) * 6) | 0); while (x < x0 + w) { const len = 2 + ((hsh(x, y, seed) * 7) | 0); if (hsh(y, x, seed + 3) > 0.62) for (let k = 0; k < len; k++) if (inM(x + k, y)) S.shift(x + k, y, hsh(x, y, 9) > 0.5 ? 1 : -1); x += len + 3 + ((hsh(x, seed, y) * 9) | 0); } }
  if (patina > 0) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    if (!inM(x, y)) continue; const e = Math.min(x - x0, y - y0, x0 + w - 1 - x, y0 + h - 1 - y); const n = fbm(x * 0.18, y * 0.18, seed + 21);
    if (n + (e < 4 ? 0.22 : 0) - (e > 8 ? 0.15 : 0) > 1.02 - patina * 0.35) S.set(x, y, RAMP.verd, n > 0.78 ? 3 : 2 + (hsh(x, y, seed) > 0.7 ? 1 : 0));
  }
}
/** forged iron: hammer dimples, scale, rust blooms at the edges */
export function iron(S: Surf, x0: number, y0: number, w: number, h: number, { seed = 1, rust = 0.4, mask = null as Mask, base = 2 } = {}) {
  const inM = (x: number, y: number) => x >= x0 && y >= y0 && x < x0 + w && y < y0 + h && (!mask || mask(x, y));
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    if (!inM(x, y)) continue; const n = fbm(x * 0.2, y * 0.2, seed); let t = base + (n > 0.62 ? 1 : 0) - (n < 0.3 ? 1 : 0);
    if (hsh(x >> 1, y >> 1, seed + 2) > 0.93) t += 1; S.set(x, y, RAMP.iron, t);
    const e = Math.min(x - x0, y - y0, x0 + w - 1 - x, y0 + h - 1 - y);
    if (rust > 0 && fbm(x * 0.25, y * 0.25, seed + 9) + (e < 3 ? 0.18 : 0) > 1.05 - rust * 0.4) S.set(x, y, RAMP.rust, 2 + (hsh(x, y, seed) > 0.6 ? 1 : 0));
  }
}
/** 4x4 slotted screw head */
export function screw(S: Surf, x: number, y: number, ramp: Ramp = RAMP.brass, slot = 0) {
  const pts = [[1, 0], [2, 0], [0, 1], [3, 1], [0, 2], [3, 2], [1, 3], [2, 3]]; for (const [a, b] of pts) S.set(x + a, y + b, ramp, 1);
  S.set(x + 1, y + 1, ramp, 5); S.set(x + 2, y + 1, ramp, 4); S.set(x + 1, y + 2, ramp, 3); S.set(x + 2, y + 2, ramp, 2);
  if (slot === 0) { S.set(x + 1, y + 1, ramp, 0); S.set(x + 2, y + 2, ramp, 0); } else { S.set(x + 1, y + 2, ramp, 0); S.set(x + 2, y + 1, ramp, 0); }
  S.set(x + 1, y + 4, ramp, 1); S.set(x + 2, y + 4, ramp, 2);
}
export function rivet(S: Surf, x: number, y: number, ramp: Ramp = RAMP.brass) { S.set(x, y, ramp, 5); S.set(x + 1, y, ramp, 3); S.set(x, y + 1, ramp, 3); S.set(x + 1, y + 1, ramp, 1); S.set(x + 1, y + 2, ramp, 0); S.set(x + 2, y + 1, ramp, 1); }
/** square-headed iron boat nail with a rust stain under it */
export function nail(S: Surf, x: number, y: number) {
  S.set(x, y, RAMP.iron, 5); S.set(x + 1, y, RAMP.iron, 4); S.set(x, y + 1, RAMP.iron, 3); S.set(x + 1, y + 1, RAMP.iron, 1);
  S.set(x + 2, y + 1, RAMP.iron, 0); S.set(x + 1, y + 2, RAMP.iron, 0); S.set(x + 2, y + 2, RAMP.iron, 0);
  if (hsh(x, y, 5) > 0.4) { S.set(x + 1, y + 3, RAMP.rust, 1); if (hsh(x, y, 6) > 0.5) S.set(x + 1, y + 4, RAMP.rust, 1); }
}
/** engraved border groove (dark line + lit lip), inset px from the box */
export function groove(S: Surf, x0: number, y0: number, w: number, h: number, inset = 2, { cut = 2, deep = 0, lip = 5 } = {}) {
  const X0 = x0 + inset, Y0 = y0 + inset, X1 = x0 + w - 1 - inset, Y1 = y0 + h - 1 - inset;
  const path = [[X0 + cut, Y0], [X1 - cut, Y0], [X1, Y0 + cut], [X1, Y1 - cut], [X1 - cut, Y1], [X0 + cut, Y1], [X0, Y1 - cut], [X0, Y0 + cut], [X0 + cut, Y0]];
  for (let i = 0; i + 1 < path.length; i++) S.line(path[i][0], path[i][1], path[i + 1][0], path[i + 1][1], (x, y) => S.setT(x, y, deep));
  for (let i = 0; i + 1 < path.length; i++) S.line(path[i][0], path[i][1], path[i + 1][0], path[i + 1][1], (x, y) => { const top = y === Y0 || x === X0; if (top) { const ly = y === Y0 ? y + 1 : y, lx = x === X0 ? x + 1 : x; if (S.tone(lx, ly) > deep) S.setT(lx, ly, lip); } else { const lx = x === X1 ? x + 1 : x, ly = y === Y1 ? y + 1 : y; if (S.has(lx, ly)) S.shift(lx, ly, 1); } });
}
/** aged parchment: warm blotches, toned and darkened edges, fibres, foxing, optional torn alpha edge. Returns its mask. */
export function parchment(S: Surf, x0: number, y0: number, w: number, h: number, { seed = 1, torn = 2, tone = 4, age = 1, mask = null as Mask, crease = false, ramp = RAMP.parch as Ramp } = {}) {
  const R = ramp; const tear = (u: number, s: number) => (torn ? Math.floor(fbm(u * 0.35, s, seed) * torn * 2.2 + (hsh(u, s, seed) > 0.93 ? 1 : 0)) : 0);
  const inM = (x: number, y: number) => { if (x < x0 || y < y0 || x >= x0 + w || y >= y0 + h || (mask && !mask(x, y))) return false; return x - x0 >= tear(y, 1) && x0 + w - 1 - x >= tear(y, 2) && y - y0 >= tear(x, 3) && y0 + h - 1 - y >= tear(x, 4); };
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    if (!inM(x, y)) continue; const n = fbm(x * 0.06, y * 0.06, seed); let t = tone + (n > 0.64 ? 1 : 0) - (n < 0.3 ? 1 : 0);
    let e = 99; for (let k = 1; k <= 4; k++) if (!inM(x - k, y) || !inM(x + k, y) || !inM(x, y - k) || !inM(x, y + k)) { e = k; break; }
    if (e === 1) t = tone - 2 - (age > 1 ? 1 : 0); else if (e === 2) t = Math.min(t, tone - 1); else if (e <= 4 && fbm(x * 0.2, y * 0.2, seed + 3) < 0.45) t = Math.min(t, tone - 1);
    S.set(x, y, R, t);
  }
  for (let i = 0; i < (w * h) / 26; i++) { const x = x0 + ((hsh(i, 1, seed) * w) | 0), y = y0 + ((hsh(i, 2, seed) * h) | 0); const len = 2 + ((hsh(i, 3, seed) * 3) | 0); const d = hsh(i, 4, seed) > 0.45 ? -1 : 1; const dy = hsh(i, 5, seed) > 0.75 ? 1 : 0; for (let k = 0; k < len; k++) { const yy = y + (k > 1 ? dy : 0); if (inM(x + k, yy) && S.tone(x + k, yy) >= tone - 1) S.shift(x + k, yy, d); } }
  for (let i = 0; i < Math.max(1, (w * h) / 900) * age; i++) { const cx = Math.round(x0 + 3 + hsh(i, 7, seed) * (w - 6)), cy = Math.round(y0 + 3 + hsh(i, 8, seed) * (h - 6)); const r = 0.8 + hsh(i, 9, seed) * 1.6; for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const d = Math.hypot(x, y * 1.2); if (d <= r && inM(cx + x, cy + y)) S.setT(cx + x, cy + y, d < r * 0.5 ? tone - 2 : tone - 1); } }
  if (crease) { const cx = x0 + Math.round(w * (0.3 + hsh(1, 1, seed) * 0.4)); for (let y = y0; y < y0 + h; y++) { const x = cx + Math.round((y - y0) * 0.08); if (inM(x, y)) S.shift(x, y, -1); if (inM(x + 1, y)) S.shift(x + 1, y, 1); } }
  return inM;
}
/** stitched leather: pebbled grain, darker edge, cream stitches with dark holes inset px from the edge */
export function leather(S: Surf, x0: number, y0: number, w: number, h: number, { seed = 1, ramp = RAMP.leather as Ramp, base = 3, stitch = 3, mask = null as Mask } = {}) {
  const inM = (x: number, y: number) => x >= x0 && y >= y0 && x < x0 + w && y < y0 + h && (!mask || mask(x, y));
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (inM(x, y)) { const n = fbm(x * 0.12, y * 0.12, seed); S.set(x, y, ramp, base + (n > 0.62 ? 1 : 0) - (n < 0.32 ? 1 : 0) + ((hsh(x, y, seed) > 0.9 && (x + y) % 2) ? 1 : 0)); }
  S.bevel(inM, { lit: 1, dark: -1 });
  if (stitch) { let k = 0; const X0 = x0 + stitch, Y0 = y0 + stitch, X1 = x0 + w - 1 - stitch, Y1 = y0 + h - 1 - stitch; const run = (x: number, y: number) => { if (!inM(x, y)) return; const m = k++ % 4; if (m < 2) S.set(x, y, RAMP.twine, m ? 4 : 5); else if (m === 2) S.setT(x, y, 0); }; S.line(X0, Y0, X1, Y0, run); S.line(X1, Y0, X1, Y1, run); S.line(X1, Y1, X0, Y1, run); S.line(X0, Y1, X0, Y0, run); }
  return inM;
}
/** woven sailcloth: twill weave, weathering blotches, a sewn hem with twine stitches */
export function sailcloth(S: Surf, x0: number, y0: number, w: number, h: number, { seed = 1, ramp = RAMP.sail as Ramp, base = 4, hem = 3, mask = null as Mask } = {}) {
  const inM = (x: number, y: number) => x >= x0 && y >= y0 && x < x0 + w && y < y0 + h && (!mask || mask(x, y));
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (inM(x, y)) S.set(x, y, ramp, base + ((x + y * 2) % 5 === 0 ? -1 : 0) + (fbm(x * 0.04, y * 0.1, seed) > 0.68 ? 1 : 0) - (fbm(x * 0.05 + 7, y * 0.06, seed) < 0.3 ? 1 : 0) - (fbm(x * 0.15, y * 0.15, seed + 5) < 0.18 ? 1 : 0));
  if (hem) { let k = 0; const run = (x: number, y: number) => { if (!inM(x, y)) return; S.shift(x, y, -1); if (k++ % 3 === 0) S.set(x, y, RAMP.twine, 2); }; S.line(x0 + hem, y0 + hem, x0 + w - 1 - hem, y0 + hem, run); S.line(x0 + hem, y0 + h - 1 - hem, x0 + w - 1 - hem, y0 + h - 1 - hem, run); S.line(x0 + hem, y0 + hem, x0 + hem, y0 + h - 1 - hem, run); S.line(x0 + w - 1 - hem, y0 + hem, x0 + w - 1 - hem, y0 + h - 1 - hem, run); }
  return inM;
}
/** slate / stone: cleft layers, chisel marks, a chalky bloom */
export function slate(S: Surf, x0: number, y0: number, w: number, h: number, { seed = 1, ramp = RAMP.slate as Ramp, base = 3, mask = null as Mask } = {}) {
  const inM = (x: number, y: number) => x >= x0 && y >= y0 && x < x0 + w && y < y0 + h && (!mask || mask(x, y));
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (inM(x, y)) { const n = fbm(x * 0.03, y * 0.16, seed); S.set(x, y, ramp, base + (n > 0.6 ? 1 : 0) - (n < 0.34 ? 1 : 0) - (hsh(x >> 1, y, seed) > 0.95 ? 1 : 0)); }
}
/** red sealing wax blob with drips, pressed ring and a raised anchor-crown monogram */
export function waxSeal(S: Surf, cx: number, cy: number, r = 6, { seed = 1, ramp = RAMP.wax as Ramp } = {}) {
  const R2 = (a: number) => r + (fbm(Math.cos(a) * 2 + 5, Math.sin(a) * 2 + 5, seed) - 0.5) * 3.2;
  for (let y = -r - 3; y <= r + 5; y++) for (let x = -r - 3; x <= r + 3; x++) {
    const a = Math.atan2(y, x), d = Math.hypot(x, y); const drip = (Math.abs(x + 2) < 1.5 && y > 0 && y < r + 4 - ((hsh(seed, 1, 1) * 2) | 0)) || (Math.abs(x - 3) < 1 && y > 0 && y < r + 2);
    if (d <= R2(a) || drip) { const lit = (-x - y) / (r * 1.4); let t = 3 + (lit > 0.35 ? 1 : 0) - (lit < -0.45 ? 1 : 0); if (d > R2(a) - 1.2 && !drip) t = lit > 0 ? 3 : 1; S.set(cx + x, cy + y, ramp, t); }
  }
  const ri = r * 0.62; for (let a = 0; a < Math.PI * 2; a += 0.08) { const x = Math.round(cx + Math.cos(a) * ri), y = Math.round(cy + Math.sin(a) * ri); S.set(x, y, ramp, 1); const lx = Math.round(cx + Math.cos(a) * (ri + 1)), ly = Math.round(cy + Math.sin(a) * (ri + 1)); if (Math.sin(a) > 0.2 || Math.cos(a) > 0.5) S.set(lx, ly, ramp, 4); }
  const an = ['..#..', '.###.', '..#..', '#.#.#', '.###.']; for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) if (an[j][i] === '#') S.set(cx - 2 + i, cy - 2 + j, ramp, i + j < 3 ? 5 : i + j > 5 ? 2 : 4);
}
/** twisted rope band (horizontal, h texels thick) */
export function ropeBand(S: Surf, x0: number, y0: number, w: number, h: number, ramp: Ramp = RAMP.rope) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const v = (y - y0) / Math.max(1, h - 1); const ph = ((x - x0) + (y - y0) * 1.2) % 4; S.set(x, y, ramp, 1 + Math.round((1 - Math.abs(v - 0.4) * 1.6) * 3) - (ph < 1 ? 1 : 0)); }
}
