// Pixel-art VFX flipbooks, painted once into one atlas the way an effects animator draws them: drawn polygons (lumpy
// clumps with angular facets, irregular bursts, teardrop beads, broken arcs), planar shading (each facet one ramp step,
// light from the upper left, one highlight pixel where the form turns), a selective outline, smear frames on the fast
// beats and holds on the slow ones. The atlas stores RAMP STEPS (1..6 in red), not colours: the sprite shader turns a
// step into a colour of the ramp picked per sprite, so one drawing serves sea-foam, smoke, sand or fire.
// Grid painter + the dust/impact/spark/slash/splash/smoke/poof/shock/glint/ripple/drop/rainhit drawings ported from
// automatic-disco src/game/vfx2d.ts; the rest (column, blast, flame, orb, muzzle, star, ring, foam, leaf, feather,
// plus, bubble, ember, dot, chip) drawn for SALTCROWN.
import * as THREE from 'three';

// ------------------------------------------------------------------------------------------------ the fx palette
const hex = (s: string) => parseInt(s.slice(1), 16);
const R = (...c: string[]) => c.map(hex);
/** saturated anime ramps, dark -> light (shadows lean cool, lights lean warm) */
export const FX_RAMPS = {
  water: R('#08264a', '#0b4374', '#126aa6', '#1f96c8', '#4cc4e0', '#9ae6f0', '#e8fdff'),
  foam: R('#1f5f8c', '#4596c0', '#84c8e0', '#bce8f2', '#e6f9fc', '#ffffff'),
  fire: R('#4a0c06', '#8c1c0a', '#d63c10', '#f8741a', '#ffae2c', '#ffe274', '#fffbe0'),
  flash: R('#8a4a10', '#d48c20', '#fac442', '#ffe892', '#fff8da', '#ffffff'),
  smoke: R('#1f1b26', '#332e3c', '#4a4554', '#655e6e', '#847c8c', '#a89fac', '#cbc4ca'),
  soot: R('#0d0b10', '#19161d', '#28242d', '#39343f', '#4d4753', '#655f6a'),
  steam: R('#5a6c80', '#7d8ea2', '#a2b0c0', '#c6d0da', '#e4eaee', '#f8fafb'),
  sand: R('#4a3520', '#6e5230', '#957446', '#b99760', '#d6b880', '#ecd6a6'),
  wood: R('#2e170c', '#4c2a14', '#6e401f', '#93592c', '#b6773d', '#d49a5a', '#ecc488'),
  gold: R('#3c2206', '#6c420a', '#a46c10', '#d89c1c', '#f6c83a', '#ffe680', '#fffbd0'),
  spark: R('#5c2008', '#a84a0c', '#ec8a1c', '#ffbe3a', '#ffe68a', '#fffbe0'),
  heal: R('#0c3a24', '#146436', '#20944a', '#40c060', '#86e47e', '#d0ffb8'),
  holy: R('#5a3a0c', '#9a6c14', '#d8a42a', '#f8d050', '#fff0a0', '#fffce8'),
  steel: R('#34405a', '#5e6c88', '#8a9ab4', '#b8c6da', '#e0e8f4', '#ffffff'),
  leaf: R('#123a1c', '#1e5a24', '#33802c', '#56a636', '#86c846', '#c2e670'),
  feather: R('#5e5450', '#8a7e76', '#b2a89c', '#d6cec2', '#f0eadf', '#ffffff'),
  bubble: R('#1c5a80', '#3c8cb0', '#7cc4dc', '#c0eaf4', '#ffffff'),
  arcane: R('#24104a', '#3e1c7a', '#6236b0', '#8c5ee0', '#b894f6', '#e2d2ff'),
  ink: R('#0c0a10', '#1a1620', '#2a2432'),
} as const;
export type FxRamp = keyof typeof FX_RAMPS;
export const RAMP_NAMES = Object.keys(FX_RAMPS) as FxRamp[];
export const RAMP_ROW = new Map(RAMP_NAMES.map((n, i) => [n, i]));

// ------------------------------------------------------------------------------------------------ pixel painting
// cell values are ramp steps: outline (darkest), shadow, mid, light, highlight, glint
const OUT = 1, SHD = 2, MID = 3, LIT = 4, HI = 5, GLINT = 6;
type Pt = [number, number];
/** light from the upper left (screen y runs down) */
const LX = -0.62, LY = -0.78;
/** sprites are drawn in design units and rasterised at K x */
const K = 2;

class Grid {
  readonly d: Uint8Array;
  constructor(readonly s: number, readonly k = K) { this.d = new Uint8Array(s * s); }
  get(x: number, y: number) { x = Math.floor(x * this.k); y = Math.floor(y * this.k); return x < 0 || y < 0 || x >= this.s || y >= this.s ? 0 : this.d[y * this.s + x]; }
  /** a design-unit pixel: a k x k block */
  set(x: number, y: number, v: number) { const X = Math.floor(x) * this.k, Y = Math.floor(y) * this.k; for (let j = 0; j < this.k; j++) for (let i = 0; i < this.k; i++) this.px(X + i, Y + j, v); }
  /** one full-resolution pixel (fine detail: glints, inner lines) */
  dot(x: number, y: number, v: number) { this.px(Math.floor(x * this.k), Math.floor(y * this.k), v); }
  private px(x: number, y: number, v: number) { if (x >= 0 && y >= 0 && x < this.s && y < this.s) this.d[y * this.s + x] = v; }
  /** a filled polygon (pixel centres inside, even-odd); a value function gets design-unit coordinates */
  poly(P: Pt[], v: number | ((x: number, y: number) => number)) {
    const k = this.k;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let y = Math.max(0, Math.floor(y0 * k)); y <= Math.min(this.s - 1, Math.ceil(y1 * k)); y++) {
      const py = (y + 0.5) / k;
      for (let x = Math.max(0, Math.floor(x0 * k)); x <= Math.min(this.s - 1, Math.ceil(x1 * k)); x++) {
        const px = (x + 0.5) / k;
        let inside = false;
        for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
          const [xi, yi] = P[i], [xj, yj] = P[j];
          if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) this.d[y * this.s + x] = typeof v === 'number' ? v : v(px, py);
      }
    }
  }
  /** a drawn solid: facets round (cx, cy) each one ramp step by how it faces the light (soft volumes: planes split
   *  across the light); a contour where it overlaps a form drawn before; a highlight where the form turns */
  solid(P: Pt[], cx: number, cy: number, o: { base?: number; cloud?: boolean; gloss?: boolean } = {}) {
    let span = 0; for (const [x, y] of P) span = Math.max(span, Math.abs(x - cx), Math.abs(y - cy));
    if (span < 1.3) { this.set(cx, cy, o.base ?? MID); this.dot(cx + 0.5, cy, o.gloss ? GLINT : LIT); return; }
    const before = this.d.slice();
    if (o.cloud) {
      const r = Math.max(1, span);
      this.poly(P, (px, py) => { const d = ((px - cx) * LX + (py - cy) * LY) / r; return d > 0.32 ? LIT : d > -0.18 ? MID : SHD; });
    } else {
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length];
        let nx = b[1] - a[1], ny = -(b[0] - a[0]);
        const mx = (a[0] + b[0]) / 2 - cx, my = (a[1] + b[1]) / 2 - cy;
        if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
        const l = Math.hypot(nx, ny) || 1, dd = (nx * LX + ny * LY) / l;
        this.poly([[cx, cy], a, b], dd > 0.42 ? LIT : dd < -0.3 ? SHD : (o.base ?? MID));
      }
      if (span > 4.5) { const k = 0.42; this.poly(P.map(([x, y]) => [cx + (x - cx) * k - 0.4, cy + (y - cy) * k - 0.4] as Pt), o.base ?? MID); }
    }
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * this.k) + 1;
      for (let j = 0; j <= n; j++) {
        const x = a[0] + ((b[0] - a[0]) * j) / n, y = a[1] + ((b[1] - a[1]) * j) / n;
        if ((x - cx) * LX + (y - cy) * LY > 0.2 * span) continue;
        const X = Math.floor(x * this.k), Y = Math.floor(y * this.k);
        if (X >= 0 && Y >= 0 && X < this.s && Y < this.s && before[Y * this.s + X] >= SHD) this.d[Y * this.s + X] = SHD;
      }
    }
    let best = P[0], bd = -1e9;
    for (const p of P) { const d = (p[0] - cx) * LX + (p[1] - cy) * LY; if (d > bd) { bd = d; best = p; } }
    const hx = cx + (best[0] - cx) * 0.58, hy = cy + (best[1] - cy) * 0.58;
    if (this.get(hx, hy) >= MID) { this.dot(hx, hy, o.gloss ? GLINT : HI); this.dot(hx + 0.5, hy, o.gloss ? GLINT : HI); if (o.gloss && span > 2.5) this.dot(hx, hy + 0.5, GLINT); }
  }
  line(x0: number, y0: number, x1: number, y1: number, v: number) {
    const k = this.k, ax = x0 * k, ay = y0 * k, dx = (x1 - x0) * k, dy = (y1 - y0) * k, n = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let i = 0; i <= n; i++) this.px(Math.floor(ax + (dx * i) / n + 0.5), Math.floor(ay + (dy * i) / n + 0.5), v);
  }
  line2(x0: number, y0: number, x1: number, y1: number, v: number) { this.line(x0, y0, x1, y1, v); this.line(x0 + 0.5, y0, x1 + 0.5, y1, v); this.line(x0, y0 + 0.5, x1, y1 + 0.5, v); }
  /** a tapered stroke (a thin quad): streaks, spikes, sparks */
  stroke(x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, v: number) {
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    if (w0 < 0.45 && w1 < 0.45) { this.line(x0, y0, x1, y1, v); return; }
    this.poly([[x0 + nx * w0, y0 + ny * w0], [x1 + nx * w1, y1 + ny * w1], [x1 - nx * w1, y1 - ny * w1], [x0 - nx * w0, y0 - ny * w0]], v);
    this.line(x0, y0, x1, y1, v);
  }
  /** a broken hand-drawn arc: a polygon path of `sides` legs with per-vertex wobble; keep(i) drops legs */
  arcs(cx: number, cy: number, rx: number, ry: number, sides: number, wob: number[], v: number, keep?: (i: number) => boolean, rot = 0, heavy = false) {
    const P: Pt[] = [];
    for (let i = 0; i < sides; i++) { const a = rot + (i / sides) * Math.PI * 2, k = 1 + (wob[i % wob.length] - 0.5) * 0.22; P.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]); }
    for (let i = 0; i < sides; i++) { if (keep && !keep(i)) continue; const a = P[i], b = P[(i + 1) % sides]; if (heavy) this.line2(a[0], a[1], b[0], b[1], v); else this.line(a[0], a[1], b[0], b[1], v); }
  }
  clear(x0: number, y0: number, x1: number, y1: number) { const k = this.k; for (let y = Math.max(0, Math.floor(y0 * k)); y < Math.min(this.s, Math.floor(y1 * k)); y++) for (let x = Math.max(0, Math.floor(x0 * k)); x < Math.min(this.s, Math.floor(x1 * k)); x++) this.d[y * this.s + x] = 0; }
  clearBelow(y0: number) { this.clear(0, Math.ceil(y0), this.s / this.k, this.s / this.k); }
  /** remove orphan single pixels (highlights and glints are deliberate) */
  tidy() {
    const c = this.d.slice(), s = this.s;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const v = c[y * s + x]; if (!v || v >= HI) continue;
      let n = 0;
      if (x + 1 < s && c[y * s + x + 1]) n++; if (x > 0 && c[y * s + x - 1]) n++; if (y + 1 < s && c[(y + 1) * s + x]) n++; if (y > 0 && c[(y - 1) * s + x]) n++;
      if (!n) this.d[y * s + x] = 0;
    }
  }
  /** a bright edge along the silhouette where it faces the light */
  rim() {
    const c = this.d.slice(), s = this.s;
    const e = (X: number, Y: number) => X < 0 || Y < 0 || X >= s || Y >= s || c[Y * s + X] === 0;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const v = c[y * s + x]; if (v !== LIT && v !== MID) continue;
      if (e(x - 1, y) && e(x, y - 1)) this.d[y * s + x] = HI;
      else if ((e(x, y - 1) || e(x - 1, y)) && v === LIT) this.d[y * s + x] = HI;
    }
  }
  /** the outline: one full pixel of the darkest step round the silhouette (lit=false: a lighter line on the lit side) */
  outline(lit = true) {
    const c = this.d.slice(), s = this.s;
    const f = (x: number, y: number) => x >= 0 && y >= 0 && x < s && y < s && c[y * s + x] >= SHD;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      if (c[y * s + x] !== 0) continue;
      const dark = f(x - 1, y) || f(x, y - 1) || f(x - 1, y - 1) || f(x + 1, y - 1);
      const light = f(x + 1, y) || f(x, y + 1) || f(x + 1, y + 1) || f(x - 1, y + 1);
      if (dark || (light && lit)) this.d[y * s + x] = OUT;
      else if (light) this.d[y * s + x] = SHD;
    }
  }
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const TAU = Math.PI * 2;

// hand-picked clump silhouettes: radius per vertex (lobes, notches, a flattened side), never a regular polygon
const LUMPS: number[][] = [
  [1, 0.78, 0.96, 1.08, 0.7, 0.92, 0.84],
  [0.9, 1.06, 0.74, 0.98, 1.02, 0.66, 0.94, 0.86],
  [1.08, 0.86, 0.7, 0.94, 0.88, 1.04],
  [0.82, 1, 0.9, 0.62, 1.06, 0.96, 0.76, 1.02, 0.9],
];
function lump(cx: number, cy: number, r: number, k: number, rot: number, squash = 1): Pt[] {
  const P = LUMPS[((k % LUMPS.length) + LUMPS.length) % LUMPS.length], n = P.length;
  return P.map((m, i) => { const a = rot + (i / n) * TAU; return [cx + Math.cos(a) * r * m * squash, cy + Math.sin(a) * r * m] as Pt; });
}
/** a bead: pointed where it came from, blunt where it is going (dir in radians, screen space) */
function bead(cx: number, cy: number, len: number, w: number, dir: number): Pt[] {
  const ux = Math.cos(dir), uy = Math.sin(dir), vx = -uy, vy = ux;
  const at = (a: number, b: number): Pt => [cx + ux * a + vx * b, cy + uy * a + vy * b];
  return [at(-len, 0), at(-len * 0.15, w * 0.9), at(len * 0.35, w), at(len * 0.62, w * 0.45), at(len * 0.62, -w * 0.5), at(len * 0.3, -w), at(-len * 0.2, -w * 0.85)];
}
/** an irregular burst: n spikes with their own lengths and a jittered spacing */
function burst(cx: number, cy: number, n: number, rIn: number, rOut: number[], rot: number, jit: number[]): Pt[] {
  const P: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const a = rot + ((k + (jit[k % jit.length] - 0.5) * 0.35) / n) * TAU, b = rot + ((k + 0.5) / n) * TAU;
    P.push([cx + Math.cos(a) * rOut[k % rOut.length], cy + Math.sin(a) * rOut[k % rOut.length]]);
    P.push([cx + Math.cos(b) * rIn * (0.85 + jit[(k + 3) % jit.length] * 0.3), cy + Math.sin(b) * rIn * (0.85 + jit[(k + 3) % jit.length] * 0.3)]);
  }
  return P;
}
function leaf(g: Grid, x: number, y: number, o: number) {
  x = Math.round(x); y = Math.round(y);
  if (o === 0) { for (let i = -2; i <= 2; i++) g.set(x + i, y, MID); g.set(x - 1, y - 1, LIT); g.set(x, y - 1, LIT); g.set(x + 1, y - 1, MID); g.set(x, y + 1, SHD); g.set(x - 1, y + 1, SHD); g.set(x + 3, y, OUT); g.set(x - 3, y, LIT); }
  else if (o === 1) { for (let i = -2; i <= 2; i++) g.set(x + i, y - i, MID); g.set(x - 1, y, LIT); g.set(x, y - 1, LIT); g.set(x, y + 1, SHD); g.set(x + 1, y, SHD); }
  else if (o === 2) { for (let i = -2; i <= 2; i++) g.set(x, y + i, MID); g.set(x + 1, y - 1, LIT); g.set(x + 1, y, MID); g.set(x - 1, y + 1, SHD); g.set(x, y + 3, OUT); g.set(x, y - 3, LIT); }
  else { for (let i = -2; i <= 2; i++) g.set(x + i, y, i <= 0 ? LIT : SHD); g.set(x + 3, y, SHD); }
}

export type SpriteName = 'dust' | 'impact' | 'spark' | 'slash' | 'splash' | 'column' | 'smoke' | 'poof' | 'shock' | 'ring'
  | 'glint' | 'ripple' | 'drop' | 'rainhit' | 'foam' | 'blast' | 'flame' | 'orb' | 'muzzle' | 'star' | 'leaf' | 'feather'
  | 'plus' | 'bubble' | 'ember' | 'dot' | 'chip';

interface Def {
  size: number; holds: number[]; m: number; ramp: FxRamp; emit?: number; flat?: boolean;
  /** design-unit row (from the top) that sits on the spawn point (default: the centre) */
  anchor?: number;
  litLine?: boolean; noOutline?: boolean; noRim?: boolean;
  draw(g: Grid, f: number, n: number, R: () => number): void;
}

// ------------------------------------------------------------------------------------------------ the drawings
const DEFS: Record<SpriteName, Def> = {
  // a ground puff: lumpy clumps billow out and up from a flat base, eaten from the upper right, crumble
  dust: {
    size: 32, holds: [2, 2, 2, 3, 3, 3, 4], m: 0.9, ramp: 'sand', anchor: 25,
    draw(g, f, n, R) {
      const t = f / (n - 1), e = easeOut(Math.min(1, t * 1.3));
      for (let i = 0; i < 5; i++) {
        const bx = (i - 2) * 4.2 + (R() - 0.5) * 3, r0 = 3 + R() * 3, rise = 2 + R() * 8, k = Math.floor(R() * 4), rot = R() * TAU;
        const x = 16 + bx * (0.45 + e * 0.8), y = 25 - rise * e - (i % 2);
        const r = r0 * (0.55 + 0.65 * e) * (1 - sm(0.5, 1, t) * 0.75);
        if (r < 1) { if (t < 0.95 && i % 2) { g.set(x, y, MID); g.set(x + 1, y, MID); } continue; }
        g.solid(lump(x, y, r, k, rot, 1.15), x, y, { cloud: true });
        if (t > 0.55 && r > 1.6) g.poly(lump(x + r * 0.55, y - r * 0.6, r * (0.55 + (t - 0.55)), (k + 1) % 4, rot + 1, 1.1), 0);
      }
      if (t < 0.5) g.clearBelow(27.5);
    },
  },
  // the hit: an angular flash (smear), a jagged star, the star breaking open, shards flung off, flecks
  impact: {
    size: 40, holds: [1, 2, 2, 2, 3, 3], m: 1.1, emit: 1.3, ramp: 'spark', litLine: false,
    draw(g, f, _n, R) {
      const c = 20, rot = R() * TAU, J = [R(), R(), R(), R(), R(), R(), R(), R(), R()], L = J.map((v, k) => (k % 2 ? 11 : 17) * (0.78 + v * 0.3));
      if (f === 0) { g.poly(burst(c, c, 7, 6.5, J.map((v) => 9 + v * 3), rot, J), LIT); g.poly(burst(c, c, 7, 4, J.map((v) => 6 + v * 2), rot + 0.2, J), HI); return; }
      if (f === 1) { g.solid(burst(c, c, 9, 5, L, rot, J), c, c); g.poly(burst(c, c, 9, 3, L.map((l) => l * 0.45), rot, J), HI); return; }
      if (f === 2) { g.solid(burst(c, c, 9, 6.5, L.map((l) => l * 1.12), rot, J), c, c); g.poly(lump(c, c, 5.5, 2, rot), 0); return; }
      for (let k = 0; k < 9; k++) {
        const a = rot + ((k + (J[k] - 0.5) * 0.35) / 9) * TAU, ux = Math.cos(a), uy = Math.sin(a);
        const r0 = [0, 0, 0, 10, 14, 17][f] * (0.9 + J[k] * 0.2), len = [0, 0, 0, 7, 3, 1][f] * (k % 2 ? 0.6 : 1);
        if (f === 5 && k % 3) continue;
        g.stroke(c + ux * r0, c + uy * r0, c + ux * (r0 + len), c + uy * (r0 + len), f === 3 ? 1.6 : 0.6, 0.3, f === 3 ? LIT : MID);
      }
    },
  },
  // a glint cross, then hot streaks flung out on their own bearings, thinning to flecks
  spark: {
    size: 24, holds: [1, 1, 2, 2, 2], m: 0.6, emit: 1.6, ramp: 'spark', litLine: false,
    draw(g, f, _n, R) {
      const c = 12, A = [0, 1, 2, 3, 4, 5].map(() => R() * TAU), S = A.map(() => 0.7 + R() * 0.5);
      if (f === 0) { g.stroke(c - 8, c, c + 8, c, 0.4, 0.4, LIT); g.stroke(c, c - 6, c, c + 7, 0.4, 0.4, LIT); g.poly([[c - 2, c], [c, c - 2], [c + 2, c], [c, c + 2]], HI); return; }
      for (let k = 0; k < 6; k++) {
        const a = A[k], s = S[k], r0 = [0, 2, 5, 8.5, 10.5][f] * s, r1 = [0, 8, 10, 10.5, 11.5][f] * s, sag = f * f * 0.2;
        const x0 = c + Math.cos(a) * r0, y0 = c + Math.sin(a) * r0 + sag * 0.5, x1 = c + Math.cos(a) * r1, y1 = c + Math.sin(a) * r1 + sag;
        if (f <= 2) { g.stroke(x0, y0, x1, y1, 0.3, f === 1 ? 1.1 : 0.5, f === 1 ? LIT : MID); g.set(x1, y1, HI); }
        else if (k % 2 === 0 || f === 3) { g.set(x1, y1, f === 3 ? LIT : MID); g.set(x1 + Math.sign(Math.cos(a)), y1, f === 3 ? MID : SHD); }
      }
      if (f === 1) g.poly([[c - 1.5, c], [c, c - 1.5], [c + 1.5, c], [c, c + 1.5]], HI);
    },
  },
  // a crescent smear: drawn on, the full thick smear frame, the tail wiped away, broken slivers
  slash: {
    size: 48, holds: [1, 1, 2, 2, 3], m: 1.6, emit: 0.6, ramp: 'steel',
    draw(g, f) {
      const cx = 17, cy = 24, R0 = 20, a0 = -1.8, a1 = 1.8, N = 14;
      const span = [[0, 0.5], [0, 1], [0.3, 1], [0.6, 1], [0.84, 1]][f], W = [4, 9, 6, 4, 2][f];
      const outer: Pt[] = [], inner: Pt[] = [];
      for (let i = 0; i <= N; i++) {
        const u = span[0] + (span[1] - span[0]) * (i / N), a = a0 + (a1 - a0) * u;
        const th = W * Math.pow(Math.sin(Math.PI * Math.min(1, (i / N) * 0.88 + 0.06)), 0.7);
        outer.push([cx + Math.cos(a) * R0, cy + Math.sin(a) * R0]);
        inner.unshift([cx + Math.cos(a) * (R0 - th), cy + Math.sin(a) * (R0 - th)]);
      }
      g.poly([...outer, ...inner], MID);
      const band = outer.map(([x, y]) => [cx + (x - cx) * (1 - W * 0.022), cy + (y - cy) * (1 - W * 0.022)] as Pt);
      g.poly([...outer, ...band.reverse()], LIT);
      for (let i = 0; i < N; i++) g.line(outer[i][0], outer[i][1], outer[i + 1][0], outer[i + 1][1], HI);
      if (f >= 3) for (let i = 0; i < N; i += 3) { const [x, y] = outer[i]; g.poly(lump(x, y, 2.2, i % 4, i), 0); }
      if (f === 1 || f === 2) for (const [rr, s0, s1] of [[R0 - 12, 0.3, 0.72], [R0 - 15, 0.45, 0.64]]) {
        let px = 0, py = 0;
        for (let k = 0; k <= 6; k++) { const a = a0 + (a1 - a0) * (s0 + (s1 - s0) * (k / 6)), x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; if (k) g.line(px, py, x, y, LIT); px = x; py = y; }
      }
    },
  },
  // a water crown: a low dome, spikes thrown up with beads off their tips, collapse, broken arcs spreading
  splash: {
    size: 40, holds: [1, 2, 2, 2, 2, 3, 3, 4], m: 1.4, ramp: 'foam', anchor: 33,
    draw(g, f, _n, R) {
      const cx = 20, by = 33;
      const X = [-9, -5, 0, 5, 9], J = X.map(() => (R() - 0.5) * 2), D = X.map(() => 0.8 + R() * 0.5), W = [R(), R(), R(), R(), R(), R(), R(), R(), R(), R()];
      if (f === 0) { g.solid([[cx - 7, by], [cx - 5, by - 3], [cx - 1, by - 5], [cx + 3, by - 4.5], [cx + 6, by - 2], [cx + 7, by]], cx, by - 1); g.clearBelow(by + 0.5); return; }
      const H = [[0], [8, 12, 14, 12, 8], [10, 15, 18, 15, 10], [8, 11, 13, 11, 8], [4, 6, 7, 6, 4], [1, 2, 2, 2, 1], [0], [0]][f];
      const spread = [1, 1, 1.15, 1.3, 1.45, 1.6, 1.7, 1.8][f];
      if (f <= 5) {
        const rx = [0, 10, 12, 13, 14, 15][f];
        g.solid([[cx - rx, by], [cx - rx * 0.7, by - 2.5], [cx - rx * 0.2, by - 3.2], [cx + rx * 0.35, by - 3], [cx + rx * 0.8, by - 1.8], [cx + rx, by]], cx, by - 0.5);
        for (let k = 0; k < 5; k++) {
          const h = (H[k] ?? 0) * D[k]; if (h < 1) continue;
          const x = cx + X[k] * spread * 0.85 + J[k], lean = X[k] * (f >= 3 ? 0.35 : 0.12);
          g.poly([[x - 2.2, by - 1], [x + lean - 0.2, by - h], [x + 0.2, by - 1]], LIT);
          g.poly([[x + 0.2, by - 1], [x + lean + 0.1, by - h], [x + 2.2, by - 1]], MID);
          g.set(x + lean, by - h, HI);
        }
      }
      if (f >= 5) { const rx = [0, 0, 0, 0, 0, 15, 17, 19][f]; g.arcs(cx, by, rx, rx * 0.24, 10, W, f === 7 ? MID : LIT, (i) => (i + f) % 3 !== 0); }
      if (f >= 1 && f <= 6) for (let k = 0; k < 5; k++) {
        const tt = (f - 1) / 5, x = cx + X[k] * (1 + tt * 1.1) + J[k], h0 = 18 * D[k];
        const y = by - h0 * (0.6 + Math.sin(Math.min(1, tt * 1.15) * Math.PI) * 0.75) + (f >= 5 ? (f - 4) * 5 : 0);
        const falling = f >= 4, sz = f <= 3 ? 2.2 : 1.6;
        if (y < by - 1) g.solid(bead(x, Math.min(by - 2, y), sz * 1.3, sz * 0.8, falling ? Math.PI / 2 : -Math.PI / 2 + X[k] * 0.06), x, Math.min(by - 2, y), { gloss: true });
      }
      g.clearBelow(by + (f >= 5 ? 5 : 3));
    },
  },
  // a cannonball plume: a dome, a faceted column shooting up with a crown of whitewater that opens and falls back in
  // sheets, a skirt, broken arcs spreading, beads raining down
  column: {
    size: 64, holds: [1, 2, 2, 3, 3, 3, 3, 4, 4], m: 4.2, ramp: 'foam', anchor: 61,
    draw(g, f, _n, R) {
      const cx = 32, by = 62, W = Array.from({ length: 14 }, () => R());
      if (f === 0) { g.solid([[cx - 11, by], [cx - 8, by - 4], [cx - 2, by - 7], [cx + 4, by - 6.5], [cx + 9, by - 3], [cx + 11, by]], cx, by - 2); g.clearBelow(by + 0.5); return; }
      const H = [0, 30, 46, 54, 50, 38, 22, 8, 0][f], bw = [0, 7, 6.5, 7, 8, 9.5, 12, 16, 0][f], tw = [0, 4, 4.5, 5.5, 6.5, 7.5, 9, 0, 0][f];
      if (H > 3) {
        const P: Pt[] = [[cx - bw, by], [cx - bw * 0.78, by - H * 0.35], [cx - tw * 1.1, by - H * 0.72], [cx - tw, by - H], [cx + tw * 0.9, by - H - 1], [cx + tw * 1.1, by - H * 0.7], [cx + bw * 0.8, by - H * 0.3], [cx + bw, by]];
        g.solid(P, cx, by - H * 0.5, { cloud: true });
        for (let k = 0; k < 3; k++) { const x = cx - tw * 0.6 + k * tw * 0.6 + (W[k] - 0.5); g.line(x, by - H + 3, x + (x - cx) * 0.3, by - 3, k === 0 ? HI : k === 1 ? LIT : MID); }
      }
      // the crown on top: whitewater clumps that open outward and fall
      if (f >= 1 && f <= 6) {
        const open = [0, 0.2, 0.55, 1, 1.4, 1.8, 2.2][f], fall = [0, 0, 0, 0, 5, 12, 20][f], cr = [0, 6.5, 8, 9, 8, 6.5, 4.5][f];
        for (let k = 0; k < 5; k++) {
          const side = k - 2, d = Math.abs(side);
          const x = cx + side * (3 + open * 6.5) + (W[k + 3] - 0.5) * 2;
          const y = by - H - 1 - (2 - d) * (2 + open) + fall * (0.4 + d * 0.35) + d * d * open * 1.2;
          const r = cr * (d === 0 ? 0.95 : d === 1 ? 0.78 : 0.6) * (0.85 + W[k + 6] * 0.3);
          if (r < 1.2 || y > by - 2) continue;
          g.solid(lump(x, y, r, k % 4, W[k] * TAU, 1.1), x, y, { cloud: true });
        }
      }
      // sheets falling beside the trunk
      if (f >= 4 && f <= 7) for (let k = 0; k < 6; k++) {
        const side = k % 2 ? 1 : -1, x = cx + side * (bw + 3 + (k >> 1) * 2.4 + (f - 4) * 2.2);
        const y0 = by - H * 0.85 - 6 + (f - 4) * 7 + W[k] * 5, len = 6 + W[k + 5] * 7;
        if (y0 + len > by - 1 || y0 < 2) continue;
        g.stroke(x, y0, x + side * 1.4, y0 + len, 0.45, 1.2, k < 2 ? LIT : MID);
      }
      if (f >= 5) { const rx = [0, 0, 0, 0, 0, 18, 22, 26, 29][f]; g.arcs(cx, by - 1, rx, rx * 0.2, 12, W, f >= 7 ? MID : LIT, (i) => (i + f) % 3 !== 0, 0, f <= 6); }
      // beads flung from the crown
      if (f >= 2 && f <= 7) for (let k = 0; k < 6; k++) {
        const tt = (f - 2) / 5, side = (k - 2.5) / 2.5;
        const x = cx + side * (6 + tt * 20) + (W[k + 7] - 0.5) * 3;
        const y = by - H - 6 - Math.sin(Math.min(1, tt * 1.4) * Math.PI) * 8 + tt * tt * 46 * (0.6 + W[k] * 0.5);
        if (y > by - 3 || y < 2) continue;
        g.solid(bead(x, y, 2.6, 1.5, tt > 0.35 ? Math.PI / 2 : -Math.PI / 2 + side * 0.6), x, y, { gloss: true });
      }
      g.clearBelow(by + 1);
    },
  },
  // a smoke curl: clumps rising on a spiral, eaten away, a hooked wisp at the top
  smoke: {
    size: 32, holds: [2, 2, 2, 2, 3, 3, 3, 4, 4], m: 1.2, ramp: 'smoke', anchor: 24,
    draw(g, f, n, R) {
      const t = f / (n - 1);
      let tx = 16, ty = 28;
      for (let i = 0; i < 5; i++) {
        const ph = R() * TAU, sz = 2 + R() * 2.2, jx = (R() - 0.5) * 4, k = Math.floor(R() * 4);
        const tt = Math.min(1, Math.max(0, (t - i * 0.07) / 0.85));
        if (tt <= 0) continue;
        const x = 16 + jx + Math.sin(tt * 4.2 + ph) * 4 * tt, y = 28 - tt * 21 - i * 1.2;
        const r = sz * (0.6 + tt * 1.3) * (1 - sm(0.7, 1, tt) * 0.7);
        if (r < 1) continue;
        g.solid(lump(x, y, r, k, ph), x, y, { cloud: true });
        if (tt > 0.5 && r > 1.6) g.poly(lump(x + r * 0.5, y - r * 0.5, r * (0.55 + (tt - 0.5) * 0.9), k + 1, ph + 1), 0);
        if (y < ty) { ty = y; tx = x; }
      }
      if (t > 0.3 && t < 0.95) { const rr = 2.5 + t * 2; let px = 0, py = 0; for (let k = 0; k <= 6; k++) { const a = Math.PI * 0.6 + (k / 6) * Math.PI * 1.3, x = tx + 2 + Math.cos(a) * rr, y = ty - 3 + Math.sin(a) * rr; if (k) g.line(px, py, x, y, MID); px = x; py = y; } }
    },
  },
  // a billow: an angular burst cloud, clumps blown outward, eaten away, flecks
  poof: {
    size: 48, holds: [1, 2, 2, 3, 3, 4, 4, 5], m: 2.2, ramp: 'smoke',
    draw(g, f, _n, R) {
      const c = 24, A = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k / 8) * TAU + (R() - 0.5) * 0.5), S = A.map(() => 0.85 + R() * 0.3), Kk = A.map(() => Math.floor(R() * 4));
      if (f === 0) { g.solid(lump(c, c, 9.5, 3, A[0]), c, c, { cloud: true }); g.poly(lump(c - 1.5, c - 1.5, 5, 1, A[2]), HI); return; }
      const rr = [0, 8, 13, 17, 19, 21, 22, 23][f], pr = [0, 5.5, 6, 6, 5, 3.6, 2.4, 1.2][f], cr = [0, 9.5, 8, 5, 0, 0, 0, 0][f];
      if (cr > 0) g.solid(lump(c, c, cr, 0, A[1]), c, c, { cloud: true });
      for (let k = 0; k < 8; k++) {
        const x = c + Math.cos(A[k]) * rr * S[k], y = c + Math.sin(A[k]) * rr * S[k] - f * 0.8;
        if (pr * S[k] < 1.2) { if (k % 2) { g.set(x, y, MID); g.set(x + 1, y, SHD); } continue; }
        g.solid(lump(x, y, pr * S[k], Kk[k], A[k]), x, y, { cloud: true });
        if (f >= 3) g.poly(lump(x + Math.cos(A[k]) * pr * 0.55, y + Math.sin(A[k]) * pr * 0.55 - pr * 0.3, pr * S[k] * (0.5 + (f - 3) * 0.15), Kk[k] + 1, A[k]), 0);
      }
    },
  },
  // ground shockwave (flat): an angular flash, a torn ring of broken legs and thrown chunks over drawn cracks
  shock: {
    size: 64, holds: [1, 2, 2, 2, 3, 3, 4], m: 5, flat: true, ramp: 'sand',
    draw(g, f, _n, R) {
      const c = 32, A = [0, 1, 2, 3, 4, 5, 6].map((k) => (k / 7) * TAU + R() * 0.6), Lc = A.map(() => 12 + R() * 8), J = A.map(() => [R(), R(), R(), R()]), W = Array.from({ length: 13 }, () => R());
      if (f === 0) { g.solid(burst(c, c, 8, 5, W.map((v) => 7 + v * 2), 0.3, W), c, c); return; }
      const rr = [0, 12, 18, 23, 27, 29, 30][f];
      const reach = Math.min(rr, f >= 4 ? Lc[0] * (1 - (f - 4) * 0.3) : 99);
      for (let k = 0; k < 7; k++) {
        let px = c, py = c; const L = Math.min(Lc[k], reach);
        for (let s = 1; s <= 4; s++) { const d = (L * s) / 4, a = A[k] + (J[k][s - 1] - 0.5) * 0.5, nx = c + Math.cos(a) * d, ny = c + Math.sin(a) * d; g.line(px, py, nx, ny, OUT); px = nx; py = ny; }
      }
      const keep = f >= 3 ? (i: number) => (i * 7 + f) % (f >= 5 ? 3 : 4) !== 0 : undefined;
      const th = [0, 3, 2, 2, 1, 1, 1][f];
      for (let w = 0; w < th; w++) g.arcs(c, c, rr - w, rr - w, 13, W, w === 0 ? (f <= 2 ? HI : LIT) : MID, keep, 0.2);
      if (f >= 2) for (let k = 0; k < 8; k++) { const a = W[k] * TAU, d = rr + 2 + W[(k + 5) % 13] * 3, x = c + Math.cos(a) * d, y = c + Math.sin(a) * d; if (f < 6 || k % 2) g.poly([[x - 1, y - 1], [x + 1.4, y - 0.8], [x + 1, y + 1], [x - 1.2, y + 0.8]], k % 2 ? MID : SHD); }
    },
  },
  // a clean ring of light (flat): a heavy line spreading and breaking up, a thin echo inside
  ring: {
    size: 64, holds: [1, 2, 2, 2, 3, 3, 4], m: 5, flat: true, ramp: 'holy', emit: 1.5, noOutline: true,
    draw(g, f, _n, R) {
      const c = 32, W = Array.from({ length: 16 }, () => R()), r = [5, 11, 17, 22, 26, 29, 30.5][f];
      if (f === 0) { g.poly(lump(c, c, 5, 2, 0.4), HI); g.poly(lump(c, c, 2.5, 1, 0.9), GLINT); }
      const keep = (gap: number) => (i: number) => f < 3 || (i * 5 + f + gap) % (f >= 5 ? 3 : 4) !== 0;
      g.arcs(c, c, r, r, 16, W, f <= 1 ? GLINT : f <= 3 ? HI : LIT, keep(0), 0.2, f <= 4);
      if (f >= 1 && f <= 5) g.arcs(c, c, r - 1.5, r - 1.5, 16, W, f <= 2 ? LIT : MID, keep(1), 0.2);
      if (f >= 2) g.arcs(c, c, r - 6, r - 6, 12, W, f <= 4 ? MID : SHD, keep(2), 0.6);
    },
  },
  // a four-point twinkle
  glint: {
    size: 16, holds: [2, 2, 3, 2, 2], m: 0.45, emit: 1.8, ramp: 'flash', noOutline: true,
    draw(g, f) {
      const c = 8, arm = [1, 3, 6, 4, 1][f];
      g.stroke(c - arm, c, c + arm, c, 0.4, 0.4, MID); g.stroke(c, c - arm, c, c + arm, 0.4, 0.4, MID);
      if (arm > 2) { g.line(c - arm + 2, c, c + arm - 2, c, LIT); g.line(c, c - arm + 2, c, c + arm - 2, LIT); }
      g.set(c, c, HI); if (arm >= 3) { g.set(c - 1, c, HI); g.set(c, c - 1, HI); }
    },
  },
  // rings on water (flat): broken arcs, a darker line outside the bright one, spreading and breaking up
  ripple: {
    size: 48, holds: [3, 3, 3, 3, 3, 4, 4, 4], m: 2.2, flat: true, ramp: 'foam', noOutline: true,
    draw(g, f, _n, R) {
      const c = 24, r = 3 + f * 2.7, W = Array.from({ length: 11 }, () => R()), rot = R() * TAU;
      const keep = (gap: number) => (i: number) => (i * 5 + f + gap) % (f >= 5 ? 3 : 5) !== 0;
      g.arcs(c, c, r + 1.2, r + 1.2, 11, W, SHD, keep(0), rot);
      g.arcs(c, c, r, r, 11, W, f <= 2 ? HI : LIT, keep(0), rot);
      if (f >= 2) g.arcs(c, c, r - 5, r - 5, 9, W, f <= 4 ? LIT : MID, keep(2), rot + 0.4);
      if (f >= 4 && f <= 6) g.arcs(c, c, r - 10, r - 10, 7, W, MID, (i) => i % 2 === 0, rot + 0.9);
    },
  },
  // one bead of water: pointed tail up, blunt faceted head; stretched along its fall when aligned
  drop: {
    size: 8, holds: [4], m: 0.14, ramp: 'water',
    draw(g) { g.poly([[4, 0.5], [5.4, 3.5], [5.6, 5.4], [4.6, 6.6], [3.2, 6.6], [2.4, 5.4], [2.6, 3.5]], MID); g.poly([[4, 0.5], [2.6, 3.5], [2.4, 5.4], [3.4, 5]], LIT); g.poly([[5.4, 4.6], [5.6, 5.4], [4.6, 6.6], [4, 6.2]], SHD); g.dot(3.1, 3.9, GLINT); g.dot(3.1, 4.4, GLINT); g.dot(3.6, 3.9, HI); },
  },
  // a raindrop hitting water: two beads hop up, a flat broken arc
  rainhit: {
    size: 12, holds: [1, 2, 2, 2], m: 0.3, ramp: 'foam', noOutline: true, anchor: 9,
    draw(g, f) {
      const c = 6, by = 9;
      if (f === 0) { g.line(c - 1, by, c + 1, by, HI); return; }
      const h = [0, 3, 4, 2][f], dx = [0, 2, 3, 4][f];
      if (f < 3) { g.set(c - dx, by - h, HI); g.set(c - dx, by - h + 1, LIT); g.set(c + dx, by - h + 1, HI); g.set(c + dx, by - h + 2, LIT); }
      g.line(c - dx - 1, by, c - 1, by - (f === 3 ? 0 : 1), f === 3 ? MID : LIT); g.line(c + 1, by - (f === 3 ? 0 : 1), c + dx + 1, by, f === 3 ? MID : LIT);
    },
  },
  // whitewater on the surface (flat): lumpy patches drifting apart, holes opening, crumbling to flecks
  foam: {
    size: 32, holds: [3, 3, 3, 4, 4, 4, 5], m: 2, flat: true, ramp: 'foam', litLine: false,
    draw(g, f, n, R) {
      const c = 16, t = f / (n - 1);
      for (let i = 0; i < 6; i++) {
        const a = R() * TAU, d = 2 + R() * 7, r0 = 3 + R() * 3, k = Math.floor(R() * 4);
        const x = c + Math.cos(a) * d * (1 + t * 0.6), y = c + Math.sin(a) * d * (1 + t * 0.6);
        const r = r0 * (1 - t * 0.6);
        if (r < 1) { if (i % 2 && t < 0.95) g.set(x, y, LIT); continue; }
        g.solid(lump(x, y, r, k, a, 1.2), x, y, { cloud: true });
        if (t > 0.25) g.poly(lump(x + r * 0.15, y + r * 0.1, r * (0.25 + t * 0.55), (k + 2) % 4, a + 2), 0);
      }
    },
  },
  // the fireball of an explosion: a white star, a lumpy ball, lumps blown apart and rising, eaten away, flecks
  blast: {
    size: 64, holds: [1, 1, 2, 2, 2, 3, 3, 4], m: 4.5, ramp: 'fire', emit: 1.8, litLine: false,
    draw(g, f, _n, R) {
      const c = 32, rot = R() * TAU, J = Array.from({ length: 14 }, () => R());
      if (f === 0) { g.poly(burst(c, c, 9, 8, J.map((v) => 15 + v * 7), rot, J), LIT); g.poly(burst(c, c, 9, 5, J.map((v) => 10 + v * 3), rot + 0.2, J), HI); g.poly(lump(c, c, 5.5, 0, rot), GLINT); return; }
      const R0 = [0, 9, 15, 19, 22, 23, 23, 22][f], lr = [0, 10, 10, 9, 8, 6.5, 4.5, 2.6][f], lift = [0, 0, 1, 3, 6, 10, 14, 18][f];
      if (f <= 3) g.solid(lump(c, c - lift * 0.5, [0, 15, 14, 10][f], 2, rot, 1.05), c, c - lift * 0.5, { cloud: true });
      for (let k = 0; k < 7; k++) {
        const a = rot + (k / 7) * TAU + (J[k] - 0.5) * 0.5;
        const d = R0 * (0.75 + J[k + 3] * 0.4);
        const x = c + Math.cos(a) * d, y = c + Math.sin(a) * d * 0.85 - lift * (0.6 + J[k] * 0.6);
        const r = lr * (0.8 + J[(k + 5) % 14] * 0.45);
        if (r < 1.2) { if (k % 2) g.set(x, y, MID); continue; }
        g.solid(lump(x, y, r, k % 4, a, 1.1), x, y, { cloud: true });
        if (f >= 4) g.poly(lump(x + r * 0.5, y + r * 0.45, r * (0.35 + (f - 4) * 0.18), (k + 1) % 4, a + 1), 0);
      }
      if (f >= 1 && f <= 3) g.poly(lump(c - 2, c - 2 - lift * 0.5, [0, 8, 6.5, 3.5][f], 1, rot + 1), HI);
      if (f === 1) g.poly(lump(c - 2, c - 3, 3.5, 2, rot), GLINT);
      if (f >= 2 && f <= 4) for (let k = 0; k < 6; k++) {
        const a = rot + k * 1.1 + J[k + 6], r0 = R0 + lr * 0.5, r1 = r0 + [0, 0, 9, 7, 4][f];
        g.stroke(c + Math.cos(a) * r0, c + Math.sin(a) * r0 - lift * 0.5, c + Math.cos(a) * r1, c + Math.sin(a) * r1 - lift * 0.5, 1.5, 0.3, LIT);
      }
    },
  },
  // a flickering tongue of flame (loops): three tongues of their own heights round a white-hot core
  flame: {
    size: 24, holds: [2, 2, 2, 2, 2, 2], m: 1.1, ramp: 'fire', emit: 1.7, anchor: 21, litLine: false,
    draw(g, f, n) {
      const cx = 12, by = 22, ph = (f / n) * TAU;
      const T: [number, number, number][] = [[-4, 9, 0], [0, 17, 2.1], [4, 11, 4.2]];
      for (const [ox, h0, p] of T) {
        const h = h0 * (0.78 + 0.22 * Math.sin(ph + p) + 0.08 * Math.sin(ph * 2 + p * 1.7));
        const sway = Math.sin(ph + p * 1.3) * 2.2, x = cx + ox;
        g.solid([[x - 4, by], [x - 4.5, by - h * 0.3], [x - 2.5 + sway * 0.4, by - h * 0.62], [x + sway, by - h], [x + 2.4 + sway * 0.5, by - h * 0.6], [x + 4.2, by - h * 0.3], [x + 4, by]], x, by - h * 0.35, { cloud: true });
      }
      const ch = 9 * (0.8 + 0.2 * Math.sin(ph * 2));
      g.poly([[cx - 3.5, by], [cx - 2.5, by - ch * 0.5], [cx + Math.sin(ph) * 1.2, by - ch], [cx + 2.5, by - ch * 0.45], [cx + 3.5, by]], HI);
      g.poly([[cx - 1.5, by], [cx, by - ch * 0.55], [cx + 1.5, by]], GLINT);
      g.clearBelow(by + 0.5);
    },
  },
  // a ball of fire (loops): a lumpy flickering ball with a white core
  orb: {
    size: 20, holds: [2, 2, 2, 2], m: 0.9, ramp: 'fire', emit: 2.2, litLine: false,
    draw(g, f, _n, R) {
      const c = 10, rot = f * 1.7 + R();
      g.poly(burst(c, c, 7, 6.5, [8.5, 7.2, 9, 7.6, 8.2, 7, 8.8].map((v, i) => v * (0.92 + 0.08 * Math.sin(f * 2 + i))), rot, [0.2, 0.7, 0.4, 0.9, 0.1, 0.6, 0.3]), MID);
      g.solid(lump(c, c, 6.2, f % 4, rot), c, c, { cloud: true });
      g.poly(lump(c - 1, c - 1, 3.6, (f + 1) % 4, rot + 1), HI);
      g.poly(lump(c - 1.4, c - 1.4, 1.8, (f + 2) % 4, rot + 2), GLINT);
    },
  },
  // a muzzle flash pointing +x: a cone with side petals, breaking into three tongues, flecks
  muzzle: {
    size: 48, holds: [1, 1, 2, 2], m: 2.6, ramp: 'flash', emit: 2.6, litLine: false,
    draw(g, f, _n, R) {
      const x0 = 3, cy = 24, J = Array.from({ length: 8 }, () => R());
      if (f === 0) {
        g.poly([[x0, cy - 5], [x0 + 14, cy - 8], [x0 + 20, cy - 16], [x0 + 26, cy - 7], [x0 + 40, cy - 3], [x0 + 44, cy], [x0 + 40, cy + 3.5], [x0 + 27, cy + 8], [x0 + 19, cy + 15], [x0 + 13, cy + 8], [x0, cy + 5]], LIT);
        g.poly([[x0, cy - 3], [x0 + 14, cy - 5], [x0 + 31, cy - 1.8], [x0 + 35, cy], [x0 + 31, cy + 2], [x0 + 14, cy + 5], [x0, cy + 3]], HI);
        g.poly([[x0, cy - 1.5], [x0 + 18, cy - 1.2], [x0 + 23, cy], [x0 + 18, cy + 1.2], [x0, cy + 1.5]], GLINT);
        return;
      }
      if (f === 1) {
        g.poly([[x0 + 2, cy - 4], [x0 + 16, cy - 6], [x0 + 30, cy - 2.5], [x0 + 36, cy], [x0 + 30, cy + 3], [x0 + 16, cy + 6], [x0 + 2, cy + 4]], MID);
        g.poly([[x0 + 4, cy - 2.2], [x0 + 22, cy - 2], [x0 + 28, cy], [x0 + 22, cy + 2], [x0 + 4, cy + 2.2]], HI);
        g.stroke(x0 + 12, cy - 5, x0 + 20, cy - 15, 1.6, 0.4, LIT); g.stroke(x0 + 12, cy + 5, x0 + 19, cy + 14, 1.6, 0.4, LIT);
        return;
      }
      for (let k = 0; k < 3; k++) {
        const a = (k - 1) * 0.35 + (J[k] - 0.5) * 0.2, d0 = f === 2 ? 10 : 22, d1 = f === 2 ? 30 : 34;
        const sx = x0 + Math.cos(a) * d0, sy = cy + Math.sin(a) * d0, ex = x0 + Math.cos(a) * d1, ey = cy + Math.sin(a) * d1;
        if (f === 2) { g.stroke(sx, sy, ex, ey, 2.2, 0.6, MID); g.stroke(sx, sy, ex, ey, 1, 0.3, LIT); }
        else { g.set(ex, ey, MID); g.set(ex - 2, ey, SHD); }
      }
    },
  },
  // a flash starburst: eight points, then a long thin cross, then a spark
  star: {
    size: 32, holds: [1, 1, 2], m: 2, ramp: 'flash', emit: 3, noOutline: true,
    draw(g, f) {
      const c = 16;
      if (f === 0) {
        g.poly(burst(c, c, 8, 4.5, [15, 9, 15, 9, 15, 9, 15, 9], -Math.PI / 2, [0.5]), LIT);
        g.poly(burst(c, c, 8, 3, [10, 6, 10, 6, 10, 6, 10, 6], -Math.PI / 2, [0.5]), HI);
        g.poly(lump(c, c, 3.4, 1, 0.3), GLINT);
      } else if (f === 1) {
        g.stroke(c - 15, c, c + 15, c, 0.5, 0.5, LIT); g.stroke(c, c - 15, c, c + 15, 0.5, 0.5, LIT);
        g.poly([[c - 4, c], [c, c - 4], [c + 4, c], [c, c + 4]], HI); g.poly([[c - 2, c], [c, c - 2], [c + 2, c], [c, c + 2]], GLINT);
      } else {
        g.line(c - 6, c, c + 6, c, MID); g.line(c, c - 6, c, c + 6, MID); g.set(c, c, HI);
      }
    },
  },
  // one leaf tumbling: face-on, three-quarter, edge-on
  leaf: {
    size: 8, holds: [3, 3, 3, 3], m: 0.32, ramp: 'leaf',
    draw(g, f) { leaf(g, 4, 4, f); },
  },
  // one feather tumbling: face-on, three-quarter, edge-on, three-quarter mirrored
  feather: {
    size: 12, holds: [3, 3, 3, 3], m: 0.4, ramp: 'feather',
    draw(g, f) {
      if (f === 0) { g.poly([[2, 10.5], [2.6, 6.5], [5.5, 2.6], [9.5, 1.2], [8.6, 4.4], [5.4, 8.2]], MID); g.poly([[2, 10.5], [2.6, 6.5], [5.5, 2.6], [9.5, 1.2]], LIT); g.line(2, 10.5, 9.5, 1.5, HI); g.line(1, 11.5, 2.2, 10, SHD); }
      else if (f === 1) { g.poly([[3.5, 10.5], [4.2, 6.5], [6.2, 2.6], [8.4, 1.2], [7.6, 4.6], [5.4, 8.6]], MID); g.line(3.5, 10.5, 8.4, 1.4, HI); }
      else if (f === 2) { g.line(5.5, 10.5, 6.5, 1.2, HI); g.line(6, 10.5, 7, 1.6, MID); }
      else { g.poly([[8.5, 10.5], [7.8, 6.5], [5.8, 2.6], [3.6, 1.2], [4.4, 4.6], [6.6, 8.6]], MID); g.line(8.5, 10.5, 3.6, 1.4, HI); }
    },
  },
  // a healing mote: a plus that blooms and shrinks
  plus: {
    size: 10, holds: [2, 2, 3, 3, 2], m: 0.34, ramp: 'heal', emit: 1.3, litLine: false,
    draw(g, f) {
      const c = 5, s = [1, 2, 3, 2, 1][f];
      if (s >= 3) { g.stroke(c - s, c, c + s, c, 0.75, 0.75, LIT); g.stroke(c, c - s, c, c + s, 0.75, 0.75, LIT); }
      else { g.line(c - s, c, c + s, c, LIT); g.line(c, c - s, c, c + s, LIT); }
      g.set(c, c, HI); if (s >= 2) g.dot(c - 0.5, c - 0.5, GLINT);
    },
  },
  // a bubble: a ring with a highlight, wobbling, then a pop
  bubble: {
    size: 8, holds: [4, 4, 2], m: 0.2, ramp: 'bubble', noOutline: true, noRim: true,
    draw(g, f) {
      const c = 4;
      if (f === 2) { g.dot(c - 3, c, LIT); g.dot(c + 3, c, LIT); g.dot(c, c - 3, LIT); g.dot(c, c + 3, MID); return; }
      const rx = f === 0 ? 2.6 : 3, ry = f === 0 ? 2.6 : 2.2;
      g.arcs(c, c, rx, ry, 10, [0.5], MID);
      g.arcs(c, c, rx, ry, 10, [0.5], LIT, (i) => i >= 5 && i <= 7);
      g.dot(c - 1.2, c - 1.2, GLINT); g.dot(c - 0.7, c - 1.4, HI);
    },
  },
  // an ember: a hot fleck that flickers
  ember: {
    size: 4, holds: [3, 3], m: 0.09, ramp: 'spark', emit: 2.6, noOutline: true, noRim: true,
    draw(g, f) { if (f === 0) { g.poly([[1, 1], [3, 1], [3, 3], [1, 3]], LIT); g.dot(1, 1, HI); g.dot(1.5, 1, GLINT); } else { g.poly([[1.5, 1], [2.5, 1], [2.5, 3], [1.5, 3]], MID); g.dot(1.5, 1, HI); } },
  },
  // a fleck of water (or anything): a 2x2 cluster with a highlight
  dot: {
    size: 4, holds: [4], m: 0.08, ramp: 'foam', noOutline: true, noRim: true,
    draw(g) { g.poly([[1, 1], [3, 1], [3, 3], [1, 3]], LIT); g.dot(1, 1, GLINT); g.dot(2.5, 2.5, MID); },
  },
  // a wood splinter tumbling
  chip: {
    size: 8, holds: [2, 2, 2, 2], m: 0.24, ramp: 'wood',
    draw(g, f) {
      if (f === 0) { g.poly([[1.5, 3.2], [6.5, 3], [6.5, 4.8], [1.5, 5]], MID); g.line(1.5, 3.2, 6.5, 3, LIT); }
      else if (f === 1) { g.stroke(2, 6, 6, 2, 0.9, 0.7, MID); g.line(2, 5.5, 5.6, 1.9, LIT); }
      else if (f === 2) { g.poly([[3.2, 1.5], [4.8, 1.5], [4.8, 6.5], [3.2, 6.5]], MID); g.line(3.2, 1.5, 3.2, 6.5, LIT); }
      else { g.stroke(2, 2, 6, 6, 0.9, 0.7, MID); g.line(2, 2.5, 5.6, 6, LIT); }
    },
  },
};

// ------------------------------------------------------------------------------------------------ atlas + ramps
export interface Frames { name: SpriteName; uv: Float32Array; cum: Float32Array; ticks: number; m: number; ramp: number; emit: number; flat: boolean; anchor: number; n: number }
/** the six steps a sprite paints with, from a ramp of any length: outline, shadow, base, lit, highlight, glint */
function steps(r: readonly number[]): number[] {
  const L = r.length;
  if (L >= 7) return [r[0], r[2], r[3], r[4], r[5], r[6]];
  if (L === 6) return [r[0], r[1], r[2], r[3], r[4], r[5]];
  if (L === 5) return [r[0], r[1], r[2], r[3], r[4], r[4]];
  if (L === 4) return [r[0], r[1], r[2], r[2], r[3], r[3]];
  return [r[0], r[0], r[1], r[1], r[L - 1], r[L - 1]];
}
export interface FxAtlas { tex: THREE.DataTexture; ramps: THREE.DataTexture; fx: Record<SpriteName, Frames>; w: number; h: number; rows: number; data: Uint8Array }
let ATLAS: FxAtlas | null = null;

/** Paint every flipbook into one atlas (once, lazily). */
export function fxAtlas(): FxAtlas {
  if (ATLAS) return ATLAS;
  const W = 2048;
  const names = (Object.keys(DEFS) as SpriteName[]).sort((a, b) => DEFS[b].size - DEFS[a].size);
  type Slot = { n: SpriteName; f: number; x: number; y: number; s: number };
  const slots: Slot[] = [];
  let x = 0, y = 0, rowH = 0;
  for (const n of names) {
    const d = DEFS[n];
    for (let f = 0; f < d.holds.length; f++) {
      const sz = d.size * K;
      if (x + sz > W) { x = 0; y += rowH + 1; rowH = 0; }
      slots.push({ n, f, x, y, s: sz });
      x += sz + 1; rowH = Math.max(rowH, sz);
    }
  }
  let H = 64; while (H < y + rowH + 1) H *= 2;
  const data = new Uint8Array(W * H * 4);
  const fx = {} as Record<SpriteName, Frames>;
  for (const n of names) {
    const d = DEFS[n], nf = d.holds.length;
    const cum = new Float32Array(nf); let acc = 0;
    d.holds.forEach((h, i) => { acc += h; cum[i] = acc; });
    fx[n] = { name: n, uv: new Float32Array(nf * 4), cum, ticks: acc, m: d.m, ramp: RAMP_ROW.get(d.ramp) ?? 0, emit: d.emit ?? 0, flat: !!d.flat, anchor: d.anchor === undefined ? 0 : d.anchor / d.size - 0.5, n: nf };
  }
  const seedOf = (n: string) => { let h = 2166136261; for (let i = 0; i < n.length; i++) h = Math.imul(h ^ n.charCodeAt(i), 16777619); return h >>> 0; };
  for (const sl of slots) {
    const d = DEFS[sl.n], g = new Grid(sl.s, K);
    d.draw(g, sl.f, d.holds.length, rng(seedOf(sl.n)));
    g.tidy();
    if (!d.noOutline) { if (!d.noRim) g.rim(); g.outline(d.litLine !== false); }
    for (let py = 0; py < sl.s; py++) for (let px = 0; px < sl.s; px++) {
      const v = g.d[py * sl.s + px]; if (!v) continue;
      const o = ((sl.y + sl.s - 1 - py) * W + sl.x + px) * 4;
      data[o] = v; data[o + 3] = 255;
    }
    fx[sl.n].uv.set([sl.x / W, sl.y / H, (sl.x + sl.s) / W, (sl.y + sl.s) / H], sl.f * 4);
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  const RH = RAMP_NAMES.length, rd = new Uint8Array(8 * RH * 4);
  RAMP_NAMES.forEach((n, row) => steps(FX_RAMPS[n]).forEach((c, i) => { const o = (row * 8 + i + 1) * 4; rd[o] = (c >> 16) & 255; rd[o + 1] = (c >> 8) & 255; rd[o + 2] = c & 255; rd[o + 3] = 255; }));
  const ramps = new THREE.DataTexture(rd, 8, RH, THREE.RGBAFormat, THREE.UnsignedByteType);
  ramps.colorSpace = THREE.SRGBColorSpace; ramps.magFilter = ramps.minFilter = THREE.NearestFilter; ramps.generateMipmaps = false; ramps.needsUpdate = true;
  ATLAS = { tex, ramps, fx, w: W, h: H, rows: RH, data };
  return ATLAS;
}

/** Debug: the atlas painted in a ramp as a canvas (for previews). */
export function fxAtlasCanvas(ramp: FxRamp = 'fire'): HTMLCanvasElement {
  const A = fxAtlas(), cv = document.createElement('canvas'); cv.width = A.w; cv.height = A.h;
  const ctx = cv.getContext('2d')!, img = ctx.createImageData(A.w, A.h), st = steps(FX_RAMPS[ramp]);
  for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) {
    const i = ((A.h - 1 - y) * A.w + x) * 4, v = A.data[i], o = (y * A.w + x) * 4;
    if (!v) { img.data[o] = 30; img.data[o + 1] = 34; img.data[o + 2] = 44; img.data[o + 3] = 255; continue; }
    const c = st[v - 1]; img.data[o] = (c >> 16) & 255; img.data[o + 1] = (c >> 8) & 255; img.data[o + 2] = c & 255; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}
