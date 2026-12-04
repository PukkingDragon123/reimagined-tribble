// Island terrain: a heightfield shaped by handcrafted ops (coast outline, beach profile, plateaus, cliffs, pads,
// paths, digs, paint), rendered as one cel-shaded mesh whose pixel-art ground layers (sand / grass / path / rock,
// + wet sand at the waterline) are picked per texel with a dithered splat, so layer borders stay crunchy.
// heightAt() interpolates the exact rendered triangles. Beaches meet the sea (y = 0) at the coast outline.
import * as THREE from 'three';
import { atlas, type TexKey } from '../tex';
import { ATLAS_GLSL } from '../props/worldmat';

export type Pt = [number, number];
export interface TerrainLayers { sand: TexKey; grass: TexKey; path: TexKey; rock: TexKey; wet?: TexKey; tints?: Partial<Record<'sand' | 'grass' | 'path' | 'rock' | 'wet', string>> }
type Op =
  | { k: 'plateau'; x: number; z: number; rx: number; rz: number; rot: number; h: number; edge: number; cliff: number; mode: 'max' | 'set' | 'add'; clip: number }
  | { k: 'raise'; x: number; z: number; r: number; h: number; clip: number }
  | { k: 'flat'; x: number; z: number; w: number; d: number; rot: number; h: number | null; fall: number; layer?: number; amt?: number }
  | { k: 'path'; pts: Pt[]; w: number; layer: number; flatten: number; h?: number[] }
  | { k: 'dig'; x: number; z: number; r: number; depth: number; rz?: number; rot?: number }
  | { k: 'paint'; layer: number; x: number; z: number; r: number; amt: number }
  | { k: 'fn'; f: (x: number, z: number, h: number) => number };

const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function vnoise(x: number, z: number, seed: number) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const h = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return (h(xi, zi) * (1 - u) + h(xi + 1, zi) * u) * (1 - v) + (h(xi, zi + 1) * (1 - u) + h(xi + 1, zi + 1) * u) * v;
}
export function fbm(x: number, z: number, seed: number, oct = 3) { let a = 0, f = 1, s = 0, w = 1; for (let i = 0; i < oct; i++) { a += vnoise(x * f, z * f, seed + i * 17) * w; s += w; f *= 2.03; w *= 0.5; } return a / s; }

/** closed coastline (smoothed) with a signed distance query (+ inside) */
export class Coast {
  pts: Pt[];
  constructor(ctrl: Pt[], smooth = 4) {
    const out: Pt[] = []; const n = ctrl.length;
    for (let i = 0; i < n; i++) {
      const p0 = ctrl[(i - 1 + n) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
      for (let k = 0; k < smooth; k++) { const t = k / smooth, t2 = t * t, t3 = t2 * t; const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3); out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]); }
    }
    this.pts = out;
  }
  static ellipse(rx: number, rz: number, rot = 0, n = 24, wob = 0, seed = 1): Coast {
    const c: Pt[] = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; const k = 1 + wob * (fbm(Math.cos(a) * 2 + 5, Math.sin(a) * 2 + 5, seed) - 0.5) * 2; const x = Math.cos(a) * rx * k, z = Math.sin(a) * rz * k; c.push([x * Math.cos(rot) - z * Math.sin(rot), x * Math.sin(rot) + z * Math.cos(rot)]); }
    return new Coast(c, 3);
  }
  /** signed distance (m): + inside the island */
  sd(x: number, z: number) {
    let best = 1e9, inside = false; const P = this.pts, n = P.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, zi] = P[i], [xj, zj] = P[j];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      const dx = xj - xi, dz = zj - zi; const t = Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / (dx * dx + dz * dz || 1)));
      const ex = xi + dx * t - x, ez = zi + dz * t - z; const d = ex * ex + ez * ez; if (d < best) best = d;
    }
    const d = Math.sqrt(best); return inside ? d : -d;
  }
  bounds() { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of this.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return { x0, x1, z0, z1 }; }
}

export interface BaseProfile { beach?: number; beachH?: number; height?: number; rise?: number; noise?: number; noiseScale?: number; seed?: number; under?: number }
const LAYER = { sand: 0, grass: 1, path: 2, rock: 3 } as const;
export type LayerName = keyof typeof LAYER;

export class Terrain {
  readonly cell: number; x0 = 0; z0 = 0; nx = 0; nz = 0;
  h!: Float32Array; w!: Float32Array; // weights per vertex: grass, path, rock
  sd!: Float32Array; // signed coast distance per vertex
  readonly ops: Op[] = [];
  base: BaseProfile = {};
  constructor(public coast: Coast, cell = 1, public pad = 24) { this.cell = cell; }
  // ------------------------------------------------------------ ops (call before build)
  profile(p: BaseProfile) { this.base = p; return this; }
  /** raise an elliptic table-land to height h; edge = slope width (m); cliff paints rock on the slope; clip > 0 keeps it
   *  inside the coast (fading in over `clip` m), giving sheer sea cliffs where it meets the shore */
  plateau(x: number, z: number, rx: number, rz: number, h: number, o: { rot?: number; edge?: number; cliff?: number; mode?: 'max' | 'set' | 'add'; clip?: number } = {}) { this.ops.push({ k: 'plateau', x, z, rx, rz, rot: o.rot ?? 0, h, edge: o.edge ?? 4, cliff: o.cliff ?? 0, mode: o.mode ?? 'max', clip: o.clip ?? 0 }); return this; }
  raise(x: number, z: number, r: number, h: number, clip = 0) { this.ops.push({ k: 'raise', x, z, r, h, clip }); return this; }
  flat(x: number, z: number, w: number, d: number, h: number | null = null, o: { rot?: number; fall?: number; layer?: LayerName; amt?: number } = {}) { this.ops.push({ k: 'flat', x, z, w, d, rot: o.rot ?? 0, h, fall: o.fall ?? 3, layer: o.layer ? LAYER[o.layer] : undefined, amt: o.amt }); return this; }
  path(pts: Pt[], w: number, o: { layer?: LayerName; flatten?: number } = {}) { this.ops.push({ k: 'path', pts, w, layer: LAYER[o.layer ?? 'path'], flatten: o.flatten ?? 0.85 }); return this; }
  dig(x: number, z: number, r: number, depth: number, rz?: number, rot?: number) { this.ops.push({ k: 'dig', x, z, r, depth, rz, rot }); return this; }
  paint(layer: LayerName, x: number, z: number, r: number, amt = 1) { this.ops.push({ k: 'paint', layer: LAYER[layer], x, z, r, amt }); return this; }
  fn(f: (x: number, z: number, h: number) => number) { this.ops.push({ k: 'fn', f }); return this; }

  // ------------------------------------------------------------ evaluation
  build() {
    const b = this.coast.bounds(); const c = this.cell, pad = this.pad;
    this.x0 = Math.floor((b.x0 - pad) / c) * c; this.z0 = Math.floor((b.z0 - pad) / c) * c;
    this.nx = Math.ceil((b.x1 + pad - this.x0) / c) + 1; this.nz = Math.ceil((b.z1 + pad - this.z0) / c) + 1;
    const N = this.nx * this.nz; this.h = new Float32Array(N); this.w = new Float32Array(N * 3);
    const B = this.base; const beach = B.beach ?? 7, beachH = B.beachH ?? 1.2, H = B.height ?? 3, rise = B.rise ?? 16, nA = B.noise ?? 1.0, nS = B.noiseScale ?? 0.045, seed = B.seed ?? 1, under = B.under ?? 12;
    const sdA = new Float32Array(N); this.sd = sdA;
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const x = this.x0 + i * c, z = this.z0 + j * c, k = j * this.nx + i; const d = this.coast.sd(x, z); sdA[k] = d;
      let h: number;
      if (d >= 0) h = beachH * ss(0, beach, d) + (H - beachH) * ss(beach, beach + rise, d) + (fbm(x * nS, z * nS, seed) - 0.5) * 2 * nA * ss(beach * 0.6, beach + rise * 0.5, d);
      else h = -Math.min(5, (-d / under) * 4 + Math.pow(-d / under, 2) * 2) + (fbm(x * 0.08, z * 0.08, seed + 9) - 0.5) * 0.4 * ss(0, -6, d);
      this.h[k] = h;
      // sand -> grass by distance inland (noisy edge)
      this.w[k * 3] = ss(beach * 0.75, beach * 1.25, d + (fbm(x * 0.12, z * 0.12, seed + 3) - 0.5) * beach * 0.6);
    }
    for (const op of this.ops) this.apply(op);
    // slope -> rock
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const k = j * this.nx + i; const hx = this.H(i + 1, j) - this.H(i - 1, j), hz = this.H(i, j + 1) - this.H(i, j - 1);
      const slope = Math.hypot(hx, hz) / (2 * c);
      this.w[k * 3 + 2] = Math.max(this.w[k * 3 + 2], ss(0.75, 1.15, slope));
    }
    return this;
  }
  private H(i: number, j: number) { i = Math.max(0, Math.min(this.nx - 1, i)); j = Math.max(0, Math.min(this.nz - 1, j)); return this.h[j * this.nx + i]; }
  private each(x0: number, z0: number, x1: number, z1: number, f: (k: number, x: number, z: number) => void) {
    const c = this.cell; const i0 = Math.max(0, Math.floor((x0 - this.x0) / c)), i1 = Math.min(this.nx - 1, Math.ceil((x1 - this.x0) / c));
    const j0 = Math.max(0, Math.floor((z0 - this.z0) / c)), j1 = Math.min(this.nz - 1, Math.ceil((z1 - this.z0) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * this.nx + i, this.x0 + i * c, this.z0 + j * c);
  }
  private apply(op: Op) {
    const W = this.w;
    switch (op.k) {
      case 'plateau': {
        const R = Math.max(op.rx, op.rz) + op.edge; const cs = Math.cos(op.rot), sn = Math.sin(op.rot);
        this.each(op.x - R, op.z - R, op.x + R, op.z + R, (k, x, z) => {
          const dx = x - op.x, dz = z - op.z; const lx = dx * cs + dz * sn, lz = -dx * sn + dz * cs;
          const e = Math.hypot(lx / op.rx, lz / op.rz); const rr = Math.min(op.rx, op.rz); const dist = (e - 1) * rr; // ~metres outside the rim
          const n = (fbm(x * 0.15, z * 0.15, 77) - 0.5) * op.edge * 0.6;
          let t = 1 - ss(-op.edge * 0.15, op.edge, dist + n);
          if (op.clip > 0) t *= ss(-0.5, op.clip, this.sd[k]);
          if (t <= 0) return;
          const cur = this.h[k];
          if (op.mode === 'add') this.h[k] = cur + op.h * t; else if (op.mode === 'set') this.h[k] = cur + (op.h - cur) * t; else this.h[k] = Math.max(cur, cur + (op.h - cur) * t);
          if (op.cliff > 0) { const band = ss(-op.edge * 0.5, 0, dist + n) * (1 - ss(op.edge * 0.6, op.edge, dist + n)); W[k * 3 + 2] = Math.max(W[k * 3 + 2], band * op.cliff); }
        });
        break;
      }
      case 'raise': this.each(op.x - op.r, op.z - op.r, op.x + op.r, op.z + op.r, (k, x, z) => { const d = Math.hypot(x - op.x, z - op.z) / op.r; if (d < 1) this.h[k] += op.h * (1 - ss(0, 1, d)) * (op.clip > 0 ? ss(-0.5, op.clip, this.sd[k]) : 1); }); break;
      case 'flat': {
        const R = Math.hypot(op.w, op.d) / 2 + op.fall; const cs = Math.cos(op.rot), sn = Math.sin(op.rot);
        const target = op.h ?? this.sample(op.x, op.z);
        this.each(op.x - R, op.z - R, op.x + R, op.z + R, (k, x, z) => {
          const dx = x - op.x, dz = z - op.z; const lx = Math.abs(dx * cs + dz * sn) - op.w / 2, lz = Math.abs(-dx * sn + dz * cs) - op.d / 2;
          const out = Math.hypot(Math.max(0, lx), Math.max(0, lz)); const t = 1 - ss(0, op.fall, out); if (t <= 0) return;
          this.h[k] += (target - this.h[k]) * t;
          if (op.layer != null) { const L = op.layer; if (L === 0) W[k * 3] = Math.min(W[k * 3], 1 - t * (op.amt ?? 1)); else W[k * 3 + L - 1] = Math.max(W[k * 3 + L - 1], (out <= 0.01 ? 1 : t) * (op.amt ?? 1)); }
        });
        break;
      }
      case 'path': {
        // heights along the path (sampled, then smoothed) so it follows the ground without bumps
        const pts = op.pts; const hs = pts.map(([x, z]) => this.sample(x, z)); const sm = hs.map((_, i) => (hs[Math.max(0, i - 1)] + hs[i] * 2 + hs[Math.min(hs.length - 1, i + 1)]) / 4);
        const R = op.w / 2 + 2.5; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        this.each(x0 - R, z0 - R, x1 + R, z1 + R, (k, x, z) => {
          let best = 1e9, bh = 0;
          for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const dx = bx - ax, dz = bz - az; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); const ex = ax + dx * t - x, ez = az + dz * t - z; const d = Math.hypot(ex, ez); if (d < best) { best = d; bh = sm[i] + (sm[i + 1] - sm[i]) * t; } }
          const n = (fbm(x * 0.3, z * 0.3, 41) - 0.5) * 0.8; const edge = op.w / 2 + n;
          const t = 1 - ss(edge - 0.4, edge + 0.6, best); if (t > 0) { const L = op.layer; if (L === 0) W[k * 3] = Math.min(W[k * 3], 1 - t); else W[k * 3 + L - 1] = Math.max(W[k * 3 + L - 1], t); }
          const tf = (1 - ss(op.w / 2, op.w / 2 + 2.2, best)) * op.flatten; if (tf > 0) this.h[k] += (bh - this.h[k]) * tf;
        });
        break;
      }
      case 'dig': { const rz = op.rz ?? op.r, rot = op.rot ?? 0, cs = Math.cos(rot), sn = Math.sin(rot); const R = Math.max(op.r, rz) * 1.3; this.each(op.x - R, op.z - R, op.x + R, op.z + R, (k, x, z) => { const dx = x - op.x, dz = z - op.z; const lx = dx * cs + dz * sn, lz = -dx * sn + dz * cs; const e = Math.hypot(lx / op.r, lz / rz); if (e < 1.25) { const t = 1 - ss(0.55, 1.25, e); this.h[k] -= op.depth * t; } }); break; }
      case 'paint': this.each(op.x - op.r, op.z - op.r, op.x + op.r, op.z + op.r, (k, x, z) => { const d = Math.hypot(x - op.x, z - op.z) / op.r + (fbm(x * 0.25, z * 0.25, 13) - 0.5) * 0.5; if (d >= 1) return; const t = (1 - ss(0.6, 1, d)) * op.amt; const L = op.layer; if (L === 0) W[k * 3] = Math.min(W[k * 3], 1 - t); else W[k * 3 + L - 1] = Math.max(W[k * 3 + L - 1], t); }); break;
      case 'fn': for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) { const k = j * this.nx + i; this.h[k] = op.f(this.x0 + i * this.cell, this.z0 + j * this.cell, this.h[k]); } break;
    }
  }
  /** bilinear sample of the current grid (used while building) */
  sample(x: number, z: number) { const fx = (x - this.x0) / this.cell, fz = (z - this.z0) / this.cell; const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j; return (this.H(i, j) * (1 - u) + this.H(i + 1, j) * u) * (1 - v) + (this.H(i, j + 1) * (1 - u) + this.H(i + 1, j + 1) * u) * v; }
  /** exact height of the rendered triangles at (x, z) */
  heightAt(x: number, z: number) {
    const fx = (x - this.x0) / this.cell, fz = (z - this.z0) / this.cell; const i = Math.floor(fx), j = Math.floor(fz); let u = fx - i, v = fz - j;
    const a = this.H(i, j), b = this.H(i + 1, j), c = this.H(i, j + 1), d = this.H(i + 1, j + 1);
    if (((i + j) & 1) === 0) { return u > v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v; } // split (0,0)-(1,1)
    if (u + v < 1) return a + (b - a) * u + (c - a) * v; u = 1 - u; v = 1 - v; return d + (c - d) * u + (b - d) * v;      // split (1,0)-(0,1)
  }
  /** terrain weight of a layer at (x, z): 0 sand .. (grass, path, rock) */
  weight(layer: LayerName, x: number, z: number) {
    const fx = Math.round((x - this.x0) / this.cell), fz = Math.round((z - this.z0) / this.cell); const i = Math.max(0, Math.min(this.nx - 1, fx)), j = Math.max(0, Math.min(this.nz - 1, fz)); const k = j * this.nx + i;
    if (layer === 'sand') return 1 - this.w[k * 3]; return this.w[k * 3 + LAYER[layer] - 1];
  }
  slopeAt(x: number, z: number) { const e = this.cell * 0.5; return Math.hypot(this.heightAt(x + e, z) - this.heightAt(x - e, z), this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e); }

  // ------------------------------------------------------------ mesh
  /** Build the mesh (cells deeper than `cutoff` are skipped), split into square chunks for culling. */
  mesh(layers: TerrainLayers, o: { cutoff?: number; chunk?: number; shadows?: boolean } = {}): THREE.Group {
    const cutoff = o.cutoff ?? -4.5, chunk = Math.max(8, Math.round((o.chunk ?? 64) / this.cell)); const g = new THREE.Group(); g.name = 'terrain';
    const mat = terrainMaterial(layers);
    for (let cj = 0; cj < this.nz - 1; cj += chunk) for (let ci = 0; ci < this.nx - 1; ci += chunk) {
      const i1 = Math.min(this.nx - 1, ci + chunk), j1 = Math.min(this.nz - 1, cj + chunk);
      const pos: number[] = [], wts: number[] = [], idx: number[] = []; const map = new Map<number, number>();
      const vid = (i: number, j: number) => { const k = j * this.nx + i; let v = map.get(k); if (v == null) { v = pos.length / 3; map.set(k, v); pos.push(this.x0 + i * this.cell, this.h[k], this.z0 + j * this.cell); wts.push(this.w[k * 3], this.w[k * 3 + 1], this.w[k * 3 + 2]); } return v; };
      for (let j = cj; j < j1; j++) for (let i = ci; i < i1; i++) {
        const ha = this.H(i, j), hb = this.H(i + 1, j), hc = this.H(i, j + 1), hd = this.H(i + 1, j + 1);
        if (Math.max(ha, hb, hc, hd) < cutoff) continue;
        const a = vid(i, j), b = vid(i + 1, j), c = vid(i, j + 1), d = vid(i + 1, j + 1);
        if (((i + j) & 1) === 0) idx.push(a, c, d, a, d, b); else idx.push(a, c, b, b, c, d);
      }
      if (!idx.length) continue;
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('aSplat', new THREE.Float32BufferAttribute(wts, 3)); geo.setIndex(idx);
      geo.computeVertexNormals(); geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.castShadow = o.shadows !== false; m.userData.noInk = true; m.name = 'terrain-chunk';
      g.add(m);
    }
    return g;
  }
}

// ---------------------------------------------------------------- material
const tmats = new Map<string, THREE.MeshStandardMaterial>();
/** Physically based terrain: five photo layers from the shared atlas (sand, grass, path, rock, wet sand), height-
 *  blended (the layer whose texture stands proud wins at borders), normal-mapped, rock projected on cliff faces. */
export function terrainMaterial(L: TerrainLayers): THREE.MeshStandardMaterial {
  const key = JSON.stringify(L); let m = tmats.get(key); if (m) return m;
  const A = atlas(); const tl = (k: TexKey) => { const t = A.tiles[k]; return new THREE.Vector4(t.x, t.y, t.w, t.h); };
  const tm = (k: TexKey) => { const t = A.tiles[k]; return new THREE.Vector2(t.mw, t.mh); };
  const tint = (k: keyof NonNullable<TerrainLayers['tints']>) => new THREE.Color(L.tints?.[k] ?? '#ffffff');
  const keys: TexKey[] = [L.sand, L.grass, L.path, L.rock, L.wet ?? 'sandWet'];
  const tiles = keys.map(tl), mets = keys.map(tm);
  const tints = [tint('sand'), tint('grass'), tint('path'), tint('rock'), tint('wet')];
  m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uAtlas = { value: A.texture }; sh.uniforms.uAtlasN = { value: A.normal }; sh.uniforms.uAtlasR = { value: A.arm }; sh.uniforms.uAtlasSize = { value: A.size };
    sh.uniforms.uLamps = { value: 0 }; sh.uniforms.uEmitBoost = { value: 0 };
    sh.uniforms.uTiles = { value: tiles }; sh.uniforms.uTints = { value: tints }; sh.uniforms.uTileM = { value: mets };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSplat; varying vec3 vSplat; varying vec3 vWPos; varying vec3 vWNrm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSplat = aSplat; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
${ATLAS_GLSL}
uniform vec4 uTiles[5]; uniform vec3 uTints[5]; uniform vec2 uTileM[5];
varying vec3 vSplat; varying vec3 vWPos; varying vec3 vWNrm;
float th(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tvn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(th(i), th(i + vec2(1, 0)), u.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), u.x), u.y); }
vec4 tAlb[5]; vec4 tArm[5]; vec3 tNrm[5];
void tLayer(int i, vec2 wuv) {
  vec4 T = uTiles[i]; vec2 uv = atlasUv(T, wuv / uTileM[i]);
  tAlb[i] = atlasTex(uAtlas, T, uv, false); tArm[i] = atlasTex(uAtlasR, T, uv, false); tNrm[i] = atlasTex(uAtlasN, T, uv, false).xyz * 2.0 - 1.0;
}`)
      .replace('#include <map_fragment>', `
      vec3 an = abs(normalize(vWNrm));
      vec2 wTop = vWPos.xz * vec2(1.0, -1.0);
      vec2 wSide = an.x > an.z ? vec2(vWPos.z * sign(vWNrm.x), vWPos.y) : vec2(-vWPos.x * sign(vWNrm.z), vWPos.y);
      float steep = smoothstep(0.55, 0.78, 1.0 - an.y);
      vec2 wuv = steep > 0.5 ? wSide : wTop;
      float lo = tvn(vWPos.xz * 0.35) - 0.5, lo2 = tvn(vWPos.xz * 1.7 + 7.0) - 0.5;
      // splat weights: sand / grass by vSplat.x, path and rock over the top; wet sand at the waterline
      float wG = clamp(vSplat.x + lo * 0.45 + lo2 * 0.12, 0.0, 1.0);
      float wP = clamp(vSplat.y * 1.2 + lo * 0.25 + lo2 * 0.15 - 0.08, 0.0, 1.0);
      float wR = clamp(max(vSplat.z * 1.25 + lo2 * 0.2 - 0.1, steep), 0.0, 1.0);
      float wet = (1.0 - smoothstep(0.05, 0.55, vWPos.y + lo * 0.35)) * (1.0 - wG);
      float w[5]; w[0] = (1.0 - wG) * (1.0 - wet); w[1] = wG; w[4] = (1.0 - wG) * wet;
      w[0] *= 1.0 - wP; w[1] *= 1.0 - wP; w[4] *= 1.0 - wP; w[2] = wP;
      for (int i = 0; i < 5; i++) if (i != 3) w[i] *= 1.0 - wR;
      w[3] = wR;
      // height blend: the layer whose texture stands proud wins the border
      float hmax = 0.0; float hb[5];
      for (int i = 0; i < 5; i++) { hb[i] = 0.0; if (w[i] > 0.01) { tLayer(i, i == 3 ? wuv : wTop); hb[i] = w[i] + dot(tAlb[i].rgb, vec3(0.3, 0.59, 0.11)) * 0.35 * (i == 1 ? 1.4 : 1.0); hmax = max(hmax, hb[i]); } }
      float ws = 0.0; vec3 col = vec3(0.0), nT = vec3(0.0); vec3 armT = vec3(0.0);
      for (int i = 0; i < 5; i++) { float k = max(hb[i] - hmax + 0.12, 0.0) * step(0.01, w[i]); if (k > 0.0) { ws += k; col += tAlb[i].rgb * uTints[i] * k; nT += tNrm[i] * k; armT += tArm[i].rgb * k; } }
      col /= max(ws, 1e-4); nT /= max(ws, 1e-4); armT /= max(ws, 1e-4);
      float wetK = w[4] / max(ws, 1e-4);
      if (vWPos.y < 0.0) col = mix(col, col * vec3(0.55, 0.78, 0.8), clamp(-vWPos.y * 0.45, 0.0, 0.85));   // under the sea
      col *= 1.0 - 0.18 * smoothstep(0.35, -0.05, vWPos.y);                                               // damp line
      diffuseColor.rgb *= col;
      float tRough = mix(armT.g, 0.22, smoothstep(0.3, -0.1, vWPos.y) * (1.0 - wR));
      float tAO = armT.r;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(tRough, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', `
      { mat3 tbn = atlasTBN(-vViewPosition, normal, steep > 0.5 ? wSide : wTop); vec3 mapN = normalize(nT); mapN.xy *= 1.1 * (1.0 - atlasFar * 0.5); normal = normalize(tbn * mapN); }`)
      .replace('#include <aomap_fragment>', '{ float ao = mix(1.0, tAO, 0.8); reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao; }');
  };
  m.customProgramCacheKey = () => 'terrain-pbr-v2';
  tmats.set(key, m);
  return m;
}
