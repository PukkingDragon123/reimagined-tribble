// Realistic VFX flipbooks, painted once into one atlas: soft volumetric puffs (billowing smoke, dust, steam, spray mist)
// with self-shadowing, fireballs and flames carrying a temperature the shader turns into black-body light, water crowns
// and columns built from sheets and droplets, sparks, glints, rings, leaves, feathers and splinters. No outlines, no
// palette steps, no pixel snapping: linear-filtered, mipmapped, soft-edged.
//
// Atlas texel: A density (soft alpha) | RG the surface normal of the frontmost billow (x, y in the drawing plane, 0.5 =
// facing the eye): every billow is a lit dome, so a cluster shades as cauliflower from whatever side the sun is on | B
// temperature (0 cold .. 1 white-hot) for sprites that burn (emit > 0), else albedo variation (0 the ramp's dark colour ..
// 1 its light one). The sprite shader lights that with the sky's sun and ambient (plus taps through the density toward the
// sun for the big shadow) and the ramp's natural colours, so one drawing serves sea spray, smoke, sand or fire.
// Timings (holds at 24 fps), sizes (m) and anchors are what fx.ts expects.
import * as THREE from 'three';

// ------------------------------------------------------------------------------------------------ natural colour sets
/** per ramp: albedo dark / light (sRGB) and emission cool / hot (sRGB, scaled by the sprite's emit in the shader) */
export const FX_RAMPS = {
  water: { a: ['#6f9aaa', '#dfeef2'], e: ['#9fd6e8', '#ffffff'] },
  foam: { a: ['#b4c4c8', '#f4f7f7'], e: ['#bfe6f0', '#ffffff'] },
  fire: { a: ['#2b2521', '#5c5046'], e: ['#ff4a0a', '#ffd9a0'] },
  flash: { a: ['#6a5a48', '#cfc2b0'], e: ['#ff9a3c', '#fff4e2'] },
  smoke: { a: ['#9a9894', '#e4e2dd'], e: ['#ff5a14', '#ffc070'] },
  soot: { a: ['#24211e', '#5e5852'], e: ['#ff4a0a', '#ffb060'] },
  steam: { a: ['#b0b5ba', '#f0f2f4'], e: ['#ffffff', '#ffffff'] },
  sand: { a: ['#8a7458', '#d6c09c'], e: ['#ff8a3c', '#ffd8a0'] },
  wood: { a: ['#4a3220', '#9c7452'], e: ['#ff6a1a', '#ffc070'] },
  gold: { a: ['#8a6420', '#f2ca62'], e: ['#d8962a', '#fff2b8'] },
  spark: { a: ['#5a3a20', '#c09060'], e: ['#ff6a1a', '#ffe6b0'] },
  heal: { a: ['#4a7a58', '#b8e8c4'], e: ['#3ad07a', '#dcffe6'] },
  holy: { a: ['#8a7448', '#f0e0b8'], e: ['#ffb648', '#fff7e0'] },
  steel: { a: ['#7a8494', '#e2e8f0'], e: ['#9fb4d0', '#ffffff'] },
  leaf: { a: ['#2a481a', '#6e8e34'], e: ['#8ac850', '#d8f0a0'] },
  feather: { a: ['#8a8278', '#ece6dc'], e: ['#ffffff', '#ffffff'] },
  bubble: { a: ['#9cc8d4', '#f2fbfd'], e: ['#c8f0ff', '#ffffff'] },
  arcane: { a: ['#4a3a6a', '#b8a8e0'], e: ['#7a4cff', '#f0e6ff'] },
  ink: { a: ['#0a0a0c', '#1c1a1e'], e: ['#202024', '#404048'] },
} as const;
export type FxRamp = keyof typeof FX_RAMPS;
export const RAMP_NAMES = Object.keys(FX_RAMPS) as FxRamp[];
export const RAMP_ROW = new Map(RAMP_NAMES.map((n, i) => [n, i]));

// ------------------------------------------------------------------------------------------------ noise
const NS = 256;
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** a tileable 4-octave value-noise table (one cell of the first octave = 32 texels = one noise unit) */
const NT = (() => {
  const r = rng(90210), out = new Float32Array(NS * NS);
  let amp = 0.5, tot = 0;
  for (const P of [32, 16, 8, 4]) {
    const n = NS / P, g = new Float32Array(n * n);
    for (let i = 0; i < g.length; i++) g[i] = r();
    for (let y = 0; y < NS; y++) for (let x = 0; x < NS; x++) {
      const gx = x / P, gy = y / P, ix = Math.floor(gx), iy = Math.floor(gy);
      let fx = gx - ix, fy = gy - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const x0 = ix % n, x1 = (ix + 1) % n, y0 = iy % n, y1 = (iy + 1) % n;
      out[y * NS + x] += ((g[y0 * n + x0] * (1 - fx) + g[y0 * n + x1] * fx) * (1 - fy) + (g[y1 * n + x0] * (1 - fx) + g[y1 * n + x1] * fx) * fy) * amp;
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, Math.max(0, (out[i] / tot - 0.5) * 2.6 + 0.5));
  return out;
})();
/** fbm noise 0..1 at (x, y) in noise units (wraps every 8) */
function nz(x: number, y: number) {
  x *= 32; y *= 32;
  let ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  ix &= 255; iy &= 255; const ix1 = (ix + 1) & 255, iy1 = (iy + 1) & 255;
  return (NT[iy * NS + ix] * (1 - fx) + NT[iy * NS + ix1] * fx) * (1 - fy) + (NT[iy1 * NS + ix] * (1 - fx) + NT[iy1 * NS + ix1] * fx) * fy;
}
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const TAU = Math.PI * 2;

// ------------------------------------------------------------------------------------------------ a frame being painted
/** u, v in [-0.5, 0.5], v up. D density (accumulates, saturated at the end), T heat, C albedo variation, H the height of
 *  the frontmost billow's dome (its gradient becomes the normal NX, NY at finish). */
class Frame {
  readonly D: Float32Array; readonly T: Float32Array; readonly C: Float32Array; readonly H: Float32Array;
  readonly NX: Float32Array; readonly NY: Float32Array;
  /** how softly overlapping billows merge (0 hard creases: cauliflower smoke .. 1 soft: water spray, mist) */
  soft = 0.25;
  constructor(readonly S: number) {
    const n = S * S;
    this.D = new Float32Array(n); this.T = new Float32Array(n); this.C = new Float32Array(n).fill(0.5); this.H = new Float32Array(n);
    this.NX = new Float32Array(n); this.NY = new Float32Array(n);
  }
  /** visit the pixels of a box (centre, half sizes in sprite units) */
  box(cx: number, cy: number, hx: number, hy: number, fn: (i: number, u: number, v: number) => void) {
    const S = this.S;
    const x0 = Math.max(0, Math.floor((cx - hx + 0.5) * S)), x1 = Math.min(S - 1, Math.ceil((cx + hx + 0.5) * S));
    const y0 = Math.max(0, Math.floor((0.5 - cy - hy) * S)), y1 = Math.min(S - 1, Math.ceil((0.5 - cy + hy) * S));
    for (let py = y0; py <= y1; py++) {
      const v = 0.5 - (py + 0.5) / S;
      for (let px = x0; px <= x1; px++) fn(py * S + px, (px + 0.5) / S - 0.5, v);
    }
  }
  /** a billowing ball: a bumpy (noise-eaten) edge and a denser core; heat adds temperature in proportion */
  puff(cx: number, cy: number, r: number, amp: number, sx: number, sy: number, bump = 0.42, heat = 0) {
    const k = 0.95 / r;
    this.box(cx, cy, r * 1.3, r * 1.3, (i, u, v) => {
      const dx = (u - cx) / r, dy = (v - cy) / r, d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1.3) return;
      const n = nz(u * k + sx, v * k + sy);
      const e = d + (0.5 - n) * bump;
      if (e >= 1) return;
      const a = amp * (1 - e * e) * (0.55 + 0.45 * n);
      this.D[i] += a;
      if (heat) this.T[i] += heat * a * (1 - e);
      // the billow's dome (its noisy edge makes the knuckles): the frontmost one is the surface we see, merged with
      // the ones behind through a smooth max so the creases between billows are as soft as the medium
      const h = r * Math.sqrt(1 - e * e), H0 = this.H[i], ks = this.soft * r + 1e-6, q = Math.max(ks - Math.abs(h - H0), 0) / ks;
      this.H[i] = Math.max(h, H0) + q * q * ks * 0.25;
    });
  }
  /** a soft gaussian glow (all light: density and heat together) */
  glow(cx: number, cy: number, r: number, amp: number, heat = 1) {
    this.box(cx, cy, r * 2.4, r * 2.4, (i, u, v) => {
      const q = ((u - cx) * (u - cx) + (v - cy) * (v - cy)) / (r * r);
      if (q > 5.6) return;
      const a = amp * Math.exp(-q);
      this.D[i] += a; this.T[i] += a * heat;
    });
  }
  /** a tapered soft stroke from (x0, y0) to (x1, y1), widths w0 -> w1 */
  streak(x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, amp: number, heat = 0) {
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1e-6, w = Math.max(w0, w1);
    this.box((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(dx) / 2 + w * 2, Math.abs(dy) / 2 + w * 2, (i, u, v) => {
      let t = ((u - x0) * dx + (v - y0) * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = x0 + dx * t - u, py = y0 + dy * t - v, ww = w0 + (w1 - w0) * t;
      const q = (px * px + py * py) / (ww * ww);
      if (q > 4) return;
      const a = amp * Math.exp(-q * 1.6);
      this.D[i] += a; if (heat) this.T[i] += a * heat;
    });
  }
  /** a soft ring, broken up by noise (brk 0 whole .. 1 in pieces) */
  ring(cx: number, cy: number, r: number, w: number, amp: number, brk: number, sx: number, heat = 0) {
    this.box(cx, cy, r + w * 3, r + w * 3, (i, u, v) => {
      const d = Math.hypot(u - cx, v - cy), x = (d - r) / w;
      if (x * x > 9) return;
      const ang = Math.atan2(v - cy, u - cx);
      const n = nz(Math.cos(ang) * 1.6 + sx + d * 3, Math.sin(ang) * 1.6 + sx * 0.7);
      const a = amp * Math.exp(-x * x) * (1 - brk + brk * sm(0.35, 0.7, n));
      this.D[i] += a; if (heat) this.T[i] += a * heat;
    });
  }
  /** dissolve: keep density where the noise is over a rising threshold (thin parts go first). warp > 0 drags the
   *  noise through itself so the holes open as curling wisps and strands, the way smoke actually thins */
  erode(thr: number, soft: number, sc: number, sx: number, sy: number, warp = 0) {
    if (thr <= 0) return;
    const S = this.S;
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const i = py * S + px; if (this.D[i] <= 0) continue;
      let x = ((px + 0.5) / S) * sc + sx, y = (1 - (py + 0.5) / S) * sc + sy;
      if (warp) { const wx = nz(x * 0.7 + 5.2, y * 0.7 + 1.3) - 0.5, wy = nz(x * 0.7 + 9.1, y * 0.7 + 4.7) - 0.5; x += wx * warp; y += wy * warp; }
      const n = nz(x, y);
      const k = sm(thr, thr + soft, n * 0.75 + Math.min(1, this.D[i]) * 0.25);
      this.D[i] *= k; this.T[i] *= k;
    }
  }
  /** uneven cooling: heat survives only in noisy pockets (amount 0 even .. 1 pockets only) */
  pockets(amount: number, sc: number, sx: number, sy: number) {
    if (amount <= 0) return;
    const S = this.S;
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const i = py * S + px; if (this.T[i] <= 0) continue;
      const n = nz(((px + 0.5) / S) * sc + sx, (1 - (py + 0.5) / S) * sc + sy);
      this.T[i] *= 1 - amount + amount * sm(0.42, 0.78, n);
    }
  }
  /** a cauliflower cluster: big billows in the body, smaller ones crowding the rim (J: >= 40 random numbers) */
  cluster(cx: number, cy: number, R: number, amp: number, J: number[], heat = 0, rimHeat = heat, flat = 0.85) {
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + J[k] * 1.1, d = R * (0.12 + J[k + 6] * 0.3);
      this.puff(cx + Math.cos(a) * d, cy + Math.sin(a) * d * flat, R * (0.46 + J[k + 12] * 0.16), amp, J[k] * 9, J[k + 6] * 9, 0.42, heat);
    }
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU + (J[k + 18] - 0.5) * 0.45, d = R * (0.62 + J[k + 28] * 0.14);
      const up = Math.sin(a) > 0 ? 1 : 0.8;
      this.puff(cx + Math.cos(a) * d, cy + Math.sin(a) * d * flat * up, R * (0.2 + J[k + 30] * 0.12) * (0.85 + 0.3 * up), amp * 0.95, J[k + 18] * 11, k * 1.7, 0.5, rimHeat);
    }
  }
  /** albedo variation from noise (and darker where dense: soot gathers in the core) */
  tone(sc: number, sx: number, dense = 0.3) {
    const S = this.S;
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const i = py * S + px; if (this.D[i] <= 0) continue;
      this.C[i] = clamp01(0.2 + nz(((px + 0.5) / S) * sc + sx, (1 - (py + 0.5) / S) * sc + sx * 0.3) * 0.8 - Math.min(1, this.D[i]) * dense + 0.15);
    }
  }
  /** saturate density 1 - e^(-kD), clamp heat, and turn the billow heights into surface normals */
  finish(k = 1.6) {
    for (let i = 0; i < this.D.length; i++) { this.D[i] = 1 - Math.exp(-this.D[i] * k); this.T[i] = clamp01(this.T[i]); }
    const S = this.S, H = this.H, inv = S / 2;
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const i = py * S + px; if (H[i] <= 0) continue;
      const gx = ((px < S - 1 ? H[i + 1] : H[i]) - (px > 0 ? H[i - 1] : H[i])) * inv;
      const gy = ((py > 0 ? H[i - S] : H[i]) - (py < S - 1 ? H[i + S] : H[i])) * inv;
      const l = Math.sqrt(gx * gx + gy * gy + 1);
      this.NX[i] = -gx / l; this.NY[i] = -gy / l;
    }
  }
}

// ------------------------------------------------------------------------------------------------ the drawings
export type SpriteName = 'dust' | 'impact' | 'spark' | 'slash' | 'splash' | 'column' | 'smoke' | 'poof' | 'shock' | 'ring'
  | 'glint' | 'ripple' | 'drop' | 'rainhit' | 'foam' | 'blast' | 'flame' | 'orb' | 'muzzle' | 'star' | 'leaf' | 'feather'
  | 'plus' | 'bubble' | 'ember' | 'dot' | 'chip';

interface Def {
  /** design size (sets the texel budget: 3 texels per unit, 16..192) */
  size: number; holds: number[]; m: number; ramp: FxRamp; emit?: number; flat?: boolean;
  /** texels per frame side, overriding the design-size budget (big soft volumes and flames get more) */
  px?: number;
  /** posed flipbooks (a turning leaf, a muzzle's fixed beats) snap between frames instead of cross-fading */
  snap?: boolean;
  /** design-unit row (from the top) that sits on the spawn point (default: the centre) */
  anchor?: number;
  /** paint frame f of n (t = 0..1 over the flipbook), R: this sprite's random stream */
  draw(F: Frame, t: number, f: number, n: number, R: () => number): void;
}
/** frame time 0..1 */
const T = (f: number, n: number) => (n > 1 ? f / (n - 1) : 0);

const DEFS: Record<SpriteName, Def> = {
  // a ground puff: soft clumps billow out low and wide from the spawn point, rise a little, thin and dissolve
  dust: {
    size: 32, px: 128, holds: [2, 2, 2, 3, 3, 3, 4], m: 0.9, ramp: 'sand', anchor: 25,
    draw(F, t, _f, _n, R) {
      const y0 = -0.28, J = Array.from({ length: 14 }, () => R());
      F.soft = 0.5;
      for (let k = 0; k < 7; k++) {
        const s = k / 6 - 0.5, sp = 0.2 + 0.62 * easeOut(t);
        F.puff(s * sp + (J[k] - 0.5) * 0.05, y0 + 0.08 + J[k + 7] * 0.08 * (0.4 + t) + t * 0.1 * (1 - Math.abs(s)), (0.085 + 0.11 * easeOut(t)) * (0.8 + J[k] * 0.4), 0.9 * (1 - t * 0.35), J[k] * 5, J[k + 7] * 5);
      }
      F.erode(t * 0.72 - 0.05, 0.3, 3.4, 1.3, 2.1); F.tone(3, 0.7, 0.25); F.finish(1.5);
    },
  },
  // a hit: a short hot flash and an irregular burst of motion-blurred sparks (uneven angles, lengths, brightness)
  impact: {
    size: 40, holds: [1, 2, 2, 2, 3, 3], m: 1.1, emit: 1.3, ramp: 'spark',
    draw(F, t, _f, _n, R) {
      const k = easeOut(t), fade = (1 - t) * (1 - t);
      F.glow(0, 0, 0.05 + 0.05 * k, 1.5 * fade + 0.04, 1);
      F.glow(0, 0, 0.12 + 0.08 * k, 0.25 * fade, 0.6);
      for (let i = 0; i < 14; i++) {
        const a = R() * TAU, sp = 0.5 + R() * 0.7, r0 = (0.03 + 0.3 * k) * sp, l = (0.03 + R() * 0.12) * sp * (1 - t * 0.6), br = 0.5 + R() * 0.8;
        F.streak(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * (r0 + l), Math.sin(a) * (r0 + l), 0.009 * (1 - t * 0.5), 0.002, br * (1 - t), 1 - t * 0.4);
      }
      F.finish(1.8);
    },
  },
  // a spray of sparks: thin hot motion-blurred streaks thrown out unevenly, shortening and cooling
  spark: {
    size: 24, holds: [1, 1, 2, 2, 2], m: 0.6, emit: 1.6, ramp: 'spark',
    draw(F, t, _f, _n, R) {
      F.glow(0, 0, 0.04 * (1 - t) + 0.01, 1.2 * (1 - t), 1);
      for (let i = 0; i < 11; i++) {
        const a = R() * TAU, sp = 0.45 + R() * 0.8, r0 = (0.05 + 0.26 * t) * sp, l = (0.06 + R() * 0.2) * sp * (1 - t * 0.7), br = 0.5 + R() * 0.9;
        F.streak(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * (r0 + l), Math.sin(a) * (r0 + l), 0.011, 0.003, br * (1 - t * 0.8), 1 - t * 0.5);
      }
      F.finish(1.8);
    },
  },
  // a sword's motion smear: a crescent swept round to the right (+x), bright leading edge, the tail wiped away
  slash: {
    snap: true, size: 48, holds: [1, 1, 2, 2, 3], m: 1.6, emit: 0.6, ramp: 'steel',
    draw(F, _t, f) {
      const cx = 17 / 48 - 0.5, cy = 0, R0 = 20 / 48, a0 = -1.8, a1 = 1.8;
      const span = [[0, 0.5], [0, 1], [0.3, 1], [0.6, 1], [0.84, 1]][f], W = [4, 9, 6, 4, 2][f] / 48, amp = [0.9, 1, 0.8, 0.55, 0.3][f];
      F.box(cx + R0 * 0.5, cy, R0 * 0.7 + 0.05, R0 + 0.05, (i, u, v) => {
        const d = Math.hypot(u - cx, v - cy), a = Math.atan2(v - cy, u - cx);
        const s = (a - a0) / (a1 - a0); if (s < span[0] || s > span[1]) return;
        const along = (s - span[0]) / Math.max(1e-3, span[1] - span[0]);
        const th = W * Math.pow(Math.sin(Math.PI * Math.min(1, along * 0.88 + 0.06)), 0.7);
        const x = (R0 - d) / Math.max(th, 1e-3);   // 0 at the leading (outer) edge .. 1 inside
        if (x < -0.15 || x > 1.2) return;
        const edge = Math.exp(-x * x * 18), body = sm(1.2, 0.0, x) * sm(-0.15, 0.05, x);
        const tail = sm(0, 0.35, along) * sm(1, 0.85, along);
        const a2 = amp * (body * 0.45 + edge * 0.9) * (0.3 + 0.7 * tail) * (0.8 + 0.2 * nz(a * 3, d * 9));
        F.D[i] += a2; F.T[i] += a2 * (0.3 + edge * 0.7); F.C[i] = 0.5 + edge * 0.5;
      });
      F.finish(1.4);
    },
  },
  // a water crown: a cup-shaped sheet thrown up round the impact (see-through face on, dense where we look along it at
  // its edges), its rim breaking into jets that shed beads; it tears open, falls and leaves churned water
  splash: {
    size: 40, px: 160, holds: [1, 2, 2, 2, 2, 3, 3, 4], m: 1.4, ramp: 'foam', anchor: 33,
    draw(F, t, _f, _n, R) {
      const y0 = -0.325, J = Array.from({ length: 64 }, () => R());
      F.soft = 0.8;
      const rise = Math.sin(Math.PI * Math.min(1, t * 1.4)), open = easeOut(Math.min(1, t * 1.3));
      const Hc = (0.14 + 0.24 * rise) * (t < 0.6 ? 1 : Math.max(0, 1 - (t - 0.6) * 1.8));
      const wb = 0.09 + 0.1 * open, wt = 0.15 + 0.25 * open;
      if (Hc > 0.02) F.box(0, y0 + Hc / 2, wt + 0.05, Hc / 2 + 0.05, (i, u, v) => {
        const h = (v - y0) / Hc; if (h < 0 || h > 1.05) return;
        const w = wb + (wt - wb) * Math.pow(h, 1.3), x = Math.abs(u) / w; if (x > 1) return;
        const top = 1 - 0.2 * nz(u * 9 + 3.7, 2.2) - Math.max(0, t - 0.45) * 0.7; if (h > top) return;
        const tear = sm(0.3, 0.62, nz(u * 6 + 1.3, v * 6 + t * 3));
        const a = (0.22 + 0.78 * Math.pow(x, 4)) * (1 - t * 0.55) * (0.45 + 0.55 * tear) * sm(top, top - 0.1, h) * sm(1, 0.88, x) * sm(0, 0.14, h);
        F.D[i] += a * 1.3;
        const hh = w * Math.sqrt(Math.max(0, 1 - x * x)) * 0.5 * sm(0, 0.2, h) * sm(top, top - 0.15, h); if (hh > F.H[i]) F.H[i] = hh;
      });
      // churned water at the foot
      F.puff(0, y0 + 0.03, (0.12 + 0.08 * t) * (1 - t * 0.3), 0.9 * (1 - t * 0.6), 1.1, 2.3, 0.5);
      // jets off the rim, beads breaking off them (falling after the peak)
      const fall = Math.max(0, t - 0.35) * 0.55;
      for (let k = 0; k < 11; k++) {
        const s = (k / 10 - 0.5) * 2, x0 = s * wt * 0.92, yt = y0 + Hc * (0.82 + J[k] * 0.1), L = (0.04 + J[k + 11] * 0.08) * rise;
        const x1 = x0 + s * L * 0.6, y1 = yt + L;
        if (t < 0.6 && L > 0.01) F.streak(x0, yt, x1, y1, 0.011, 0.005, 0.75 * (1 - t));
        for (let b = 0; b < 3; b++) F.puff(x1 + s * (0.015 + b * 0.022 + fall * 0.25) + (J[k + 22 + b] - 0.5) * 0.03, y1 + 0.015 - fall * (0.5 + b * 0.4 + J[k + 30] * 0.3), 0.008 + J[k + 40 + b] * 0.01, 1.1, J[k] * 9, b * 3, 0.15);
      }
      F.erode(Math.max(0, t - 0.4) * 0.9, 0.25, 5, 0.4, 1.7, 1); F.tone(4, 1.9, 0.15); F.finish(1.8);
    },
  },
  // a cannonball's water column: a jet of white water climbing, its crown blowing out into spray and beads, then the
  // whole thing collapsing into a spreading skirt of mist
  column: {
    size: 64, px: 256, holds: [1, 2, 2, 3, 3, 3, 3, 4, 4], m: 4.2, ramp: 'foam', anchor: 61,
    draw(F, t, _f, _n, R) {
      const y0 = -0.453, J = Array.from({ length: 80 }, () => R());
      F.soft = 0.8;
      const H = 0.82 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.2 + 0.08)), 0.6) * (t < 0.55 ? 1 : 1 - (t - 0.55) * 0.9);
      const N = 18;
      for (let k = 0; k < N; k++) {
        const h = k / (N - 1), y = y0 + 0.03 + h * H, w = (0.05 + 0.12 * h) * (0.85 + J[k] * 0.3) * (1 + t * 0.6);
        F.puff((J[k + 18] - 0.5) * 0.05 * h, y, w, (0.85 - h * 0.3) * (1 - Math.max(0, t - 0.5) * 1.2), J[k] * 7, J[k + 20] * 7, 0.6);
      }
      // the crown: spray flung out and up off the top, beads falling from it after the peak
      const fall = Math.max(0, t - 0.4) * 0.45;
      for (let k = 0; k < 22; k++) {
        const a = (J[k + 40] - 0.5) * 2.8, r = 0.07 + J[k + 14] * 0.16 + t * 0.12;
        F.puff(Math.sin(a) * r, y0 + H + Math.cos(a) * r * 0.45 - fall * (0.6 + J[k] * 0.8), 0.01 + J[k + 26] * 0.016, 1.2, k, 3, 0.2);
      }
      // the sheet's edge breaking into fine spray all down the sides
      for (let k = 0; k < 26; k++) {
        const h = J[k + 50], s = J[k + 30] < 0.5 ? -1 : 1, w = (0.05 + 0.12 * h) * (1 + t * 0.6);
        F.puff(s * w * (0.9 + J[k + 2] * 0.5), y0 + 0.05 + h * H * 0.95, 0.008 + J[k + 6] * 0.012, 0.9, k * 1.3, 7.7, 0.25);
      }
      // mist spreading at the foot as it falls back
      if (t > 0.3) for (let k = 0; k < 7; k++) F.puff((k / 6 - 0.5) * (0.3 + t * 0.55), y0 + 0.06 + J[k] * 0.07, 0.07 + t * 0.11, 0.45 * (t - 0.3) * 1.4, k * 2.3, 5.1, 0.5);
      // the top feathers out into mist; the rest thins as it falls
      F.erode(Math.max(0, t - 0.42) * 0.8, 0.3, 4.5, 2.2, 0.9, 1.2); F.tone(3.5, 0.3, 0.2); F.finish(1.5);
    },
  },
  // a rising puff of smoke (or steam): a cauliflower cluster that swells, rises and thins into curling wisps
  smoke: {
    size: 32, px: 160, holds: [2, 2, 2, 2, 3, 3, 3, 4, 4], m: 1.2, ramp: 'smoke', anchor: 24,
    draw(F, t, _f, _n, R) {
      const J = Array.from({ length: 48 }, () => R()), k = easeOut(t);
      F.soft = 0.25 + t * 0.5;
      F.cluster((J[40] - 0.5) * 0.04, -0.1 + t * 0.12, 0.19 + 0.13 * k, 0.95 - t * 0.5, J);
      F.erode(Math.pow(t, 1.3) * 0.6 - 0.04, 0.4 + t * 0.15, 2.8, J[41] * 3, J[42] * 3, 1.3);
      F.tone(2.6, J[43] * 3, 0.35); F.finish(1.35);
    },
  },
  // a burst puff: a ring of billows thrown out from the centre, hollowing and thinning into wisps
  poof: {
    size: 48, px: 192, holds: [1, 2, 2, 3, 3, 4, 4, 5], m: 2.2, ramp: 'smoke',
    draw(F, t, _f, _n, R) {
      const J = Array.from({ length: 48 }, () => R()), k = easeOut(t);
      F.soft = 0.25 + t * 0.5;
      F.puff(0, 0, (0.13 + 0.05 * k) * (1 - t * 0.55), 1 - t * 0.85, 1.5, 2.5);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + J[i] * 0.5, d = 0.06 + 0.24 * k;
        const r = (0.075 + 0.085 * k) * (0.8 + J[i + 9] * 0.4);
        F.puff(Math.cos(a) * d, Math.sin(a) * d * 0.85, r, 0.85 - t * 0.35, J[i] * 5, J[i + 9] * 5);
        // knuckles on each billow's outer side
        for (let b = 0; b < 2; b++) { const a2 = a + (b - 0.5) * 0.7, d2 = d + r * 0.62; F.puff(Math.cos(a2) * d2, Math.sin(a2) * d2 * 0.85, r * (0.38 + J[i + 20 + b] * 0.15), 0.8, J[i + 20] * 7, b * 3.3, 0.5); }
      }
      F.erode(Math.pow(t, 1.3) * 0.66 - 0.03, 0.38 + t * 0.15, 2.8, J[1] * 4, J[2] * 4, 1.2); F.tone(2.8, J[3] * 3, 0.35); F.finish(1.45);
    },
  },
  // a shockwave of dust lying on the ground: a broken ring racing out and thinning
  shock: {
    size: 64, holds: [1, 2, 2, 2, 3, 3, 4], m: 5, flat: true, ramp: 'sand',
    draw(F, t) {
      const r = 0.06 + 0.36 * easeOut(t);
      F.ring(0, 0, r, 0.02 + 0.05 * t, 1.1 * (1 - t * 0.7), 0.3 + t * 0.6, t * 2 + 1.3);
      F.ring(0, 0, r * 0.82, 0.03 + 0.04 * t, 0.35 * (1 - t), 0.6, t * 3 + 4.1);
      F.tone(3, 2.2, 0.2); F.finish(1.4);
    },
  },
  // a ring of light on the ground (a rally call, a blessing; or a foam ring on the water)
  ring: {
    size: 64, holds: [1, 2, 2, 2, 3, 3, 4], m: 5, flat: true, ramp: 'holy', emit: 1.5,
    draw(F, t) {
      const r = 0.1 + 0.33 * easeOut(t);
      F.ring(0, 0, r, 0.012 + 0.02 * t, 1.2 * (1 - t * 0.8), 0.15 + t * 0.5, 2.7, 1);
      F.ring(0, 0, r * 0.94, 0.03 + 0.03 * t, 0.25 * (1 - t), 0.3, 5.3, 1);
      F.finish(1.6);
    },
  },
  // a glint: a four-pointed twinkle that blooms and shrinks
  glint: {
    snap: true, size: 16, holds: [2, 2, 3, 2, 2], m: 0.45, emit: 1.8, ramp: 'flash',
    draw(F, _t, f) {
      const s = [0.45, 0.8, 1, 0.7, 0.3][f];
      F.glow(0, 0, 0.05 * s, 1.5, 1);
      F.streak(-0.42 * s, 0, 0.42 * s, 0, 0.018 * s, 0.018 * s, 0.9, 1);
      F.streak(0, -0.42 * s, 0, 0.42 * s, 0.018 * s, 0.018 * s, 0.9, 1);
      F.streak(-0.18 * s, -0.18 * s, 0.18 * s, 0.18 * s, 0.012 * s, 0.012 * s, 0.4, 1);
      F.streak(-0.18 * s, 0.18 * s, 0.18 * s, -0.18 * s, 0.012 * s, 0.012 * s, 0.4, 1);
      F.finish(1.6);
    },
  },
  // a ripple running out over the water: a bright thin ring and a fainter one behind it
  ripple: {
    size: 48, holds: [3, 3, 3, 3, 3, 4, 4, 4], m: 2.2, flat: true, ramp: 'foam',
    draw(F, t) {
      const r = 0.06 + 0.37 * t;
      F.ring(0, 0, r, 0.012 + 0.012 * t, 0.55 * (1 - t), 0.25, 1.7);
      F.ring(0, 0, r * 0.62, 0.012, 0.3 * (1 - t), 0.35, 3.9);
      F.finish(1.4);
    },
  },
  // a drop of water: an elongated bead with a bright cap (it is stretched along its flight)
  drop: {
    size: 8, holds: [4], m: 0.14, ramp: 'water',
    draw(F) {
      F.box(0, 0, 0.3, 0.45, (i, u, v) => {
        const q = (u * u) / (0.16 * 0.16) + (v * v) / (0.32 * 0.32); if (q > 1.6) return;
        F.D[i] += 1.4 * Math.exp(-q * 1.4); F.C[i] = clamp01(0.35 + (v + u * -0.5) * 1.6);
      });
      F.finish(1.6);
    },
  },
  // a raindrop / pebble hitting water: a tiny crown and its beads
  rainhit: {
    size: 12, holds: [1, 2, 2, 2], m: 0.3, ramp: 'foam', anchor: 9,
    draw(F, t, _f, _n, R) {
      const y0 = -0.25, rise = Math.sin(Math.PI * Math.min(1, t * 1.3));
      F.puff(0, y0 + 0.02, 0.1 * (1 - t * 0.5), 0.8 * (1 - t), 2.2, 1.1, 0.4);
      for (let k = 0; k < 5; k++) {
        const s = (k / 4 - 0.5) * 2, x1 = s * (0.08 + 0.18 * t), y1 = y0 + 0.05 + (0.12 + R() * 0.18) * rise;
        F.streak(s * 0.05, y0 + 0.02, x1, y1, 0.03, 0.012, 0.8 * (1 - t));
        F.puff(x1, y1 + 0.03, 0.035, 1.1 * (1 - t * 0.6), k * 3, 1, 0.2);
      }
      F.tone(3, 0.5, 0.1); F.finish(1.6);
    },
  },
  // a patch of foam lying on the water: a web of bubble walls over a faint milky film, holes opening as it ages and the
  // edge breaking up
  foam: {
    size: 32, px: 128, holds: [3, 3, 3, 4, 4, 4, 5], m: 2, flat: true, ramp: 'foam',
    draw(F, t) {
      F.box(0, 0, 0.5, 0.5, (i, u, v) => {
        const d = Math.hypot(u, v * 1.1);
        const body = sm(0.47, 0.12 + t * 0.12, d + (nz(u * 2.2 + 3.1, v * 2.2 + 1.7) - 0.5) * 0.3);
        if (body <= 0) return;
        const r1 = 1 - Math.abs(nz(u * 5 + 0.7, v * 5 + 2.9) * 2 - 1), r2 = 1 - Math.abs(nz(u * 11 + 5.5, v * 11 + 0.3) * 2 - 1);
        const k = sm(0.5 + t * 0.28, 0.8 + t * 0.15, r1 * 0.6 + r2 * 0.4 + (1 - d) * 0.22 * (1 - t));
        F.D[i] += body * (k * 1.15 + 0.07 * (1 - t)); F.C[i] = 0.55 + r2 * 0.45;
      });
      F.finish(1.6);
    },
  },
  // an explosion: a white-hot ball boiling out into a cauliflower fireball; the outer billows cool first (dark smoke
  // rolling over it) while fire keeps glowing in the folds and the core, then it chokes into rising smoke
  blast: {
    size: 64, px: 256, holds: [1, 1, 2, 2, 2, 3, 3, 4], m: 4.5, ramp: 'fire', emit: 1.8,
    draw(F, t, _f, _n, R) {
      const J = Array.from({ length: 48 }, () => R()), k = easeOut(Math.min(1, t * 1.5));
      const Rr = 0.16 + 0.2 * k, hot = Math.pow(1 - t, 1.1);
      F.soft = 0.3;
      F.cluster(0, t * 0.06, Rr, 1, J, hot * 1.6, hot * Math.max(0, 1 - t * 2.2) * 1.2, 0.9);
      if (t < 0.25) F.glow(0, 0, Rr * 0.45, 1.3 * (1 - t / 0.25), 1);
      F.pockets(Math.min(0.85, t * 1.8), 9, 1.7, 3.1);
      F.erode(Math.max(0, t - 0.4) * 0.75, 0.32, 3, 1.1, 4.4, 1.5); F.tone(2.5, 0.9, 0.45); F.finish(1.5);
    },
  },
  // flames: two or three ragged tongues off one root, licking and splitting, turbulence tearing wisps off the tips;
  // white-yellow at the root, cooling to orange and red at the tips (loops)
  flame: {
    size: 24, px: 128, holds: [2, 2, 2, 2, 2, 2], m: 1.1, ramp: 'fire', emit: 1.7, anchor: 21,
    draw(F, _t, f, n) {
      const base = -0.375, ph = (f / n) * 8;
      const tongues = [[0, 1, 0.2, 0], [-0.07, 0.72, 0.13, 2.1], [0.08, 0.62, 0.12, 4.3]];
      F.box(0, 0, 0.48, 0.5, (i, u, v) => {
        const h0 = (v - base) / 0.82; if (h0 < -0.06 || h0 > 1) return;
        // rising turbulence: the field is dragged upward through time so tongues lick and tear
        const tx = nz(u * 3.2 + 1.1, v * 2.2 - ph * 0.55), ty = nz(u * 3.2 + 7.3, v * 2.2 - ph * 0.55 + 3.1);
        const uu = u + (tx - 0.5) * 0.12 * Math.max(0, h0), vv = v + (ty - 0.5) * 0.06;
        let best = 0, heat = 0;
        for (const [ox, hs, ws, seed] of tongues) {
          const h = (vv - base) / (0.82 * hs); if (h < -0.06 || h > 1.05) continue;
          const sway = (nz(h * 1.3 + 3.3 + seed, ph * 0.25 + seed) - 0.5) * 0.26 * h;
          const w = ws * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, h) * 0.88 + 0.12)), 0.7) * (1 - h * 0.3);
          const x = (uu - ox - sway) / Math.max(w, 1e-3);
          const turb = nz(uu * 6 + seed, vv * 4.5 - ph * 0.7);
          const e = Math.abs(x) + (0.5 - turb) * 0.75 + Math.max(0, h - 0.55) * 0.9 * (0.6 + turb);
          if (e > 1) continue;
          const a = (1 - e) * (1 - h * 0.35) * sm(-0.06, 0.08, h);
          if (a > best) { best = a; heat = (1.02 - h * 1.05) * (1 - Math.abs(x) * 0.5); }
        }
        if (best <= 0) return;
        F.D[i] += best * 1.7; F.T[i] += best * 1.25 * clamp01(heat);
      });
      F.finish(1.5);
    },
  },
  // a fireball in flight: a hot core under a churning corona (loops)
  orb: {
    size: 20, px: 96, holds: [2, 2, 2, 2], m: 0.9, ramp: 'fire', emit: 2.2,
    draw(F, _t, f, n) {
      const ph = (f / n) * 6;
      F.box(0, 0, 0.5, 0.5, (i, u, v) => {
        const d = Math.hypot(u, v), a = Math.atan2(v, u);
        const tn = nz(Math.cos(a) * 1.3 + ph, Math.sin(a) * 1.3 + d * 4 - ph * 0.6);
        const e = d / 0.4 + (0.5 - tn) * 0.45; if (e > 1) return;
        const k = 1 - e * e;
        F.D[i] += k * 1.6; F.T[i] += k * (0.55 + 0.45 * sm(0.3, 0, d));
      });
      F.finish(1.6);
    },
  },
  // a cannon's muzzle flash pointing +x: a white-hot jet boiling out of the bore into a billowing fireball, then
  // cooling into tongues and flecks
  muzzle: {
    snap: true, size: 48, px: 160, holds: [1, 1, 2, 2], m: 2.6, ramp: 'flash', emit: 2.6,
    draw(F, _t, f, _n, R) {
      const x0 = -0.44, J = Array.from({ length: 40 }, () => R());
      F.soft = 0.4;
      const reach = [0.5, 0.74, 0.82, 0.86][f], hot = [1.3, 1.05, 0.6, 0.3][f], amp = [1, 1, 0.75, 0.45][f];
      // the jet: billows strung out along the bore line, swelling with distance
      for (let k = 0; k < 9; k++) {
        const q = k / 8, x = x0 + 0.04 + q * reach, r = (0.035 + 0.1 * q) * (0.8 + J[k] * 0.4) * (f >= 2 ? 1.2 : 1);
        F.puff(x, (J[k + 9] - 0.5) * 0.05 * q, r, amp * (1 - q * 0.25), J[k] * 7, J[k + 9] * 7, 0.55, hot * (1.15 - q * 0.5));
      }
      // side flare where the gas expands out of the bore
      if (f < 2) for (const s of [-1, 1]) F.puff(x0 + 0.1, s * 0.07, 0.06, 0.8 * amp, s * 3, 1.7, 0.5, hot);
      if (f === 0) F.glow(x0 + 0.06, 0, 0.07, 1.5, 1);
      if (f >= 2) F.erode(f === 2 ? 0.25 : 0.5, 0.3, 5, 1.3, 2.7, 1);
      F.finish(1.6);
    },
  },
  // a flash starburst: a blinding core with long rays, then a thin cross, then a point
  star: {
    snap: true, size: 32, holds: [1, 1, 2], m: 2, ramp: 'flash', emit: 3,
    draw(F, _t, f) {
      const s = [1, 0.75, 0.35][f], core = [0.12, 0.07, 0.04][f];
      F.glow(0, 0, core, 1.8, 1);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU + 0.12, l = (k % 2 ? 0.22 : 0.46) * s * (f === 1 && k % 2 ? 0.4 : 1);
        F.streak(0, 0, Math.cos(a) * l, Math.sin(a) * l, 0.03 * s, 0.004, f === 2 ? 0.5 : 0.9, 1);
      }
      F.finish(1.6);
    },
  },
  // a leaf tumbling: a pointed blade with a midrib, turning (frames show it edge-on and face-on)
  leaf: {
    snap: true, size: 8, holds: [3, 3, 3, 3], m: 0.32, ramp: 'leaf',
    draw(F, _t, f) {
      const rot = f * 0.8 + 0.3, sq = [1, 0.55, 0.2, 0.6][f], c = Math.cos(rot), s = Math.sin(rot);
      F.box(0, 0, 0.5, 0.5, (i, u, v) => {
        const a = u * c + v * s, b = (-u * s + v * c) / Math.max(sq, 0.15);
        const L = 0.44; if (Math.abs(a) > L) return;
        const w = 0.16 * Math.pow(Math.sin(Math.PI * (a / L * 0.5 + 0.5)), 0.85);
        const e = Math.abs(b) / Math.max(w, 1e-3); if (e > 1.15) return;
        F.D[i] += 2.5 * sm(1.15, 0.85, e);
        F.C[i] = clamp01((0.45 + (b > 0 ? 0.2 : -0.05) * sq - (Math.abs(b) < 0.012 ? 0.25 : 0) + nz(u * 9, v * 9) * 0.2) * (0.6 + 0.4 * sq));
      });
      F.finish(2);
    },
  },
  // a feather drifting: a long vane either side of a pale shaft, tip curling
  feather: {
    snap: true, size: 12, holds: [3, 3, 3, 3], m: 0.4, ramp: 'feather',
    draw(F, _t, f) {
      const rot = -0.6 + f * 0.45, sq = [1, 0.7, 0.4, 0.75][f], c = Math.cos(rot), s = Math.sin(rot);
      F.box(0, 0, 0.5, 0.5, (i, u, v) => {
        const a = u * c + v * s, b0 = -u * s + v * c, b = (b0 - a * a * 0.25) / Math.max(sq, 0.2);
        const L = 0.45; if (Math.abs(a) > L) return;
        const w = 0.11 * Math.pow(Math.sin(Math.PI * (a / L * 0.5 + 0.5)), 0.6) * (a < 0 ? 1 : 0.85);
        const e = Math.abs(b) / Math.max(w, 1e-3) + (nz(a * 12, b * 3) - 0.5) * 0.25; if (e > 1.1) return;
        const shaft = Math.abs(b) < 0.01;
        F.D[i] += 2.2 * sm(1.1, 0.8, e); F.C[i] = (shaft ? 0.95 : clamp01(0.45 + nz(a * 20, b * 2) * 0.45)) * (0.65 + 0.35 * sq);
      });
      F.finish(2);
    },
  },
  // a mote of healing light: a soft bead of light with a faint cross-shaped glint, pulsing
  plus: {
    snap: true, size: 10, holds: [2, 2, 3, 3, 2], m: 0.34, ramp: 'heal', emit: 1.3,
    draw(F, _t, f) {
      const s = [0.5, 0.8, 1, 0.8, 0.45][f];
      F.glow(0, 0, 0.1 * s, 1.3, 1);
      F.streak(-0.36 * s, 0, 0.36 * s, 0, 0.025 * s, 0.025 * s, 0.6, 1);
      F.streak(0, -0.36 * s, 0, 0.36 * s, 0.025 * s, 0.025 * s, 0.6, 1);
      F.finish(1.5);
    },
  },
  // a bubble: a thin bright skin with a window highlight, wobbling, then a pop into droplets
  bubble: {
    snap: true, size: 8, holds: [4, 4, 2], m: 0.2, ramp: 'bubble',
    draw(F, _t, f) {
      if (f === 2) { for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; F.puff(Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0.05, 1, k, 2, 0.1); } F.finish(1.6); return; }
      const rx = f === 0 ? 0.3 : 0.33, ry = f === 0 ? 0.3 : 0.26;
      F.box(0, 0, 0.45, 0.45, (i, u, v) => {
        const d = Math.hypot(u / rx, v / ry), x = (d - 1) / 0.12;
        let a = Math.exp(-x * x) * 0.85 + (d < 1 ? 0.06 : 0);
        const hl = Math.exp(-(((u + 0.1) ** 2 + (v - 0.11) ** 2) / 0.004));
        a += hl * 0.9; F.D[i] += a; F.C[i] = clamp01(0.5 + hl);
      });
      F.finish(1.6);
    },
  },
  // an ember: a hot fleck (flickers between two frames)
  ember: {
    snap: true, size: 4, holds: [3, 3], m: 0.09, ramp: 'spark', emit: 2.6,
    draw(F, _t, f) { F.glow(0, 0, f === 0 ? 0.16 : 0.12, f === 0 ? 2 : 1.4, 1); F.finish(1.6); },
  },
  // a fleck of water (or sand, or anything): a soft round droplet
  dot: {
    size: 4, holds: [4], m: 0.08, ramp: 'foam',
    draw(F) { F.box(0, 0, 0.5, 0.5, (i, u, v) => { const q = (u * u + v * v) / 0.05; if (q > 4) return; F.D[i] += 1.8 * Math.exp(-q); F.C[i] = clamp01(0.6 + v * 1.2); }); F.finish(1.6); },
  },
  // a splinter of wood tumbling: a ragged sliver with grain
  chip: {
    snap: true, size: 8, holds: [2, 2, 2, 2], m: 0.24, ramp: 'wood',
    draw(F, _t, f) {
      const rot = f * (Math.PI / 4) + 0.2, c = Math.cos(rot), s = Math.sin(rot), sq = [1, 0.5, 0.85, 0.35][f];
      F.box(0, 0, 0.5, 0.5, (i, u, v) => {
        const a = u * c + v * s, b = (-u * s + v * c) / sq;
        const L = 0.38 + (nz(b * 6 + 2, 1.1) - 0.5) * 0.12, W = 0.085 * (1 - Math.abs(a) * 0.9);
        if (Math.abs(a) > L || Math.abs(b) > W) return;
        F.D[i] += 2.5; F.C[i] = clamp01(0.35 + nz(a * 3, b * 40) * 0.5) * (0.55 + 0.45 * sq);
      });
      F.finish(2);
    },
  },
};

// ------------------------------------------------------------------------------------------------ atlas + ramps
export interface Frames { name: SpriteName; uv: Float32Array; cum: Float32Array; ticks: number; m: number; ramp: number; emit: number; flat: boolean; anchor: number; n: number; blend: boolean }
export interface FxAtlas { tex: THREE.DataTexture; ramps: THREE.DataTexture; fx: Record<SpriteName, Frames>; w: number; h: number; rows: number; data: Uint8Array }
let ATLAS: FxAtlas | null = null;
const texelsOf = (d: Def) => d.px ?? Math.max(16, Math.min(192, d.size * 3));

/** Paint every flipbook into one atlas (once, lazily). */
export function fxAtlas(): FxAtlas {
  if (ATLAS) return ATLAS;
  const W = 2048, GUT = 3;
  const names = (Object.keys(DEFS) as SpriteName[]).sort((a, b) => texelsOf(DEFS[b]) - texelsOf(DEFS[a]));
  type Slot = { n: SpriteName; f: number; x: number; y: number; s: number };
  const slots: Slot[] = [];
  let x = 0, y = 0, rowH = 0;
  for (const n of names) {
    const d = DEFS[n], sz = texelsOf(d);
    for (let f = 0; f < d.holds.length; f++) {
      if (x + sz > W) { x = 0; y += rowH + GUT; rowH = 0; }
      slots.push({ n, f, x, y, s: sz });
      x += sz + GUT; rowH = Math.max(rowH, sz);
    }
  }
  let H = 64; while (H < y + rowH + GUT) H *= 2;
  const data = new Uint8Array(W * H * 4);
  const fx = {} as Record<SpriteName, Frames>;
  for (const n of names) {
    const d = DEFS[n], nf = d.holds.length;
    const cum = new Float32Array(nf); let acc = 0;
    d.holds.forEach((h, i) => { acc += h; cum[i] = acc; });
    fx[n] = { name: n, uv: new Float32Array(nf * 4), cum, ticks: acc, m: d.m, ramp: RAMP_ROW.get(d.ramp) ?? 0, emit: d.emit ?? 0, flat: !!d.flat, anchor: d.anchor === undefined ? 0 : d.anchor / d.size - 0.5, n: nf, blend: !d.snap };
  }
  const seedOf = (n: string) => { let h = 2166136261; for (let i = 0; i < n.length; i++) h = Math.imul(h ^ n.charCodeAt(i), 16777619); return h >>> 0; };
  for (const sl of slots) {
    const d = DEFS[sl.n], F = new Frame(sl.s), nf = d.holds.length, hot = (d.emit ?? 0) > 0;
    d.draw(F, T(sl.f, nf), sl.f, nf, rng(seedOf(sl.n)));
    for (let py = 0; py < sl.s; py++) for (let px = 0; px < sl.s; px++) {
      const i = py * sl.s + px, a = F.D[i];
      const o = ((sl.y + sl.s - 1 - py) * W + sl.x + px) * 4;
      // empty texels carry neutral values (facing the eye, mid albedo, cold) so filtering and mips do not skew edges
      data[o] = Math.round(127.5 + F.NX[i] * 127.5); data[o + 1] = Math.round(127.5 + F.NY[i] * 127.5);
      if (a <= 0.002) { data[o + 2] = hot ? 0 : 128; continue; }
      data[o + 2] = Math.round((hot ? F.T[i] : F.C[i]) * 255); data[o + 3] = Math.round(clamp01(a) * 255);
    }
    fx[sl.n].uv.set([sl.x / W, sl.y / H, (sl.x + sl.s) / W, (sl.y + sl.s) / H], sl.f * 4);
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;
  // ramps: per row albedo dark, albedo light, emission cool, emission hot (linear)
  const RH = RAMP_NAMES.length, rd = new Float32Array(4 * RH * 4), c = new THREE.Color();
  RAMP_NAMES.forEach((n, row) => {
    const R = FX_RAMPS[n], cols = [R.a[0], R.a[1], R.e[0], R.e[1]];
    cols.forEach((h, i) => { c.set(h); const o = (row * 4 + i) * 4; rd[o] = c.r; rd[o + 1] = c.g; rd[o + 2] = c.b; rd[o + 3] = 1; });
  });
  const ramps = new THREE.DataTexture(rd, 4, RH, THREE.RGBAFormat, THREE.FloatType);
  ramps.magFilter = ramps.minFilter = THREE.NearestFilter; ramps.generateMipmaps = false; ramps.needsUpdate = true;
  ATLAS = { tex, ramps, fx, w: W, h: H, rows: RH, data };
  return ATLAS;
}

/** Debug: the atlas as a canvas (density over a dark ground; billows lit from the upper left in the ramp's mid albedo;
 *  B shown as heat in the ramp's emission when `hot`, else as albedo variation). */
export function fxAtlasCanvas(ramp: FxRamp = 'fire', hot = ramp === 'fire'): HTMLCanvasElement {
  const A = fxAtlas(), cv = document.createElement('canvas'); cv.width = A.w; cv.height = A.h;
  const ctx = cv.getContext('2d')!, img = ctx.createImageData(A.w, A.h), R = FX_RAMPS[ramp];
  const ca = new THREE.Color(R.a[0]), cb = new THREE.Color(R.a[1]), ea = new THREE.Color(R.e[0]), eb = new THREE.Color(R.e[1]);
  for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) {
    const i = ((A.h - 1 - y) * A.w + x) * 4, o = (y * A.w + x) * 4;
    const a = A.data[i + 3] / 255, nx = A.data[i] / 127.5 - 1, ny = A.data[i + 1] / 127.5 - 1, bb = A.data[i + 2] / 255;
    const nz2 = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)), lit = 0.3 + 0.7 * Math.max(0, -nx * 0.5 + ny * 0.6 + nz2 * 0.62);
    const al = hot ? 0.5 : bb, h = hot ? bb : 0;
    const r = (ca.r + (cb.r - ca.r) * al) * lit + (ea.r + (eb.r - ea.r) * h) * h * 2, gg = (ca.g + (cb.g - ca.g) * al) * lit + (ea.g + (eb.g - ea.g) * h) * h * 2, b = (ca.b + (cb.b - ca.b) * al) * lit + (ea.b + (eb.b - ea.b) * h) * h * 2;
    img.data[o] = Math.min(255, (0.12 * (1 - a) + Math.pow(Math.min(1, r), 1 / 2.2) * a) * 255);
    img.data[o + 1] = Math.min(255, (0.13 * (1 - a) + Math.pow(Math.min(1, gg), 1 / 2.2) * a) * 255);
    img.data[o + 2] = Math.min(255, (0.16 * (1 - a) + Math.pow(Math.min(1, b), 1 / 2.2) * a) * 255);
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}
