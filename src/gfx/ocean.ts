// THE SEA (the Wide Brine). One draw call: a camera-following radial-LOD grid displaced by a Gerstner swell that the
// CPU evaluates identically (heightAt / normalAt / buoyancy / Floater), shaded physically:
//  - reflection: Fresnel (water F0 0.02) of the captured sky cube (ENV.skyCube, blurred by roughness) and a planar
//    mirror of islands / ships / floaters (half-res, oblique-clipped; ENV.noReflect objects are left out);
//  - sun (moon) specular: GGX on swell + ripple normals; sparkling glitter near the eye, a widening glitter road toward
//    the horizon (roughness grows with the ripples the pixels can no longer resolve);
//  - the water body: Beer-Lambert absorption along the refracted view ray (clear turquoise shallows -> deep blue), the
//    refracted sea bed (photo sand, coral and weed patches) lit through the water with animated, dispersed caustics;
//  - subsurface glow through backlit crests; ripples = two GPU-generated tiles of 40 dispersive waves each (16 m + 3 m),
//    sampled at three scales / angles (no visible repeat); rain rings; splash rings; Kelvin wake ridges;
//  - foam that breaks up and persists: whitecaps where the swell folds now AND where the same water folded 0.8 s / 1.9 s
//    ago (foam trails off the back of a crest and dissolves into lace), wind streaks in a gale, surf bands + swash at
//    every shore, ship trails (ping-pong trail map: churn spreads and fades, stirred water lies glassy), floater rings;
//  - seen from below: Snell's window + an underwater overlay. Writes alpha 0 (post: no ambient occlusion on water).
//
//   const ocean = createOcean(scene);
//   ocean.setIslands(ISLANDS.map((d) => islandSea(d)));            // or [{ x, z, r }]
//   ocean.setWeather({ wind: new THREE.Vector2(8, 3), storm: 0, rain: 0 });
//   each frame: ship code -> ocean.addWake(hullPos, forwardDir, beam, speed01, length); then ocean.update(dt, camera);
//   ocean.heightAt(x, z), ocean.normalAt(x, z, out), ocean.buoyancy(points), ocean.float(barrel), ocean.foam(p, r, k)
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { engine } from '../core/engine';
import { ENV, paintRadiance } from './sky';
import { clamp } from '../core/util';

// ================================================================================================ waves
export const WAVE_N = 8;
const G = 9.81;
/** long swell (from the region's prevailing direction) + wind sea (round the compass, weighted toward the wind) */
const SWELL_L = [66, 44, 30];
const WIND_L = [19, 12.5, 8.2, 5.4, 3.6];
const SWELL_A = [0, 0.33, -0.42];
/** foam memory: how long ago (s) the shader looks back at the same water particle's compression */
const MEM_A = 0.8, MEM_B = 1.9;

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** how much of a wave of length L survives over water `depth` deep (shoaling: the swell lies down over the shelves) */
export function shoalK(depth: number, L: number) { const t = clamp(depth / (L * 0.25)); return 0.15 + 0.85 * t * t * (3 - 2 * t); }

/** The sea state: fixed directions/lengths/phases (no phase jumps, ever); heights and steepness follow the weather. */
export class Swell {
  readonly dir = new Float32Array(WAVE_N * 2);
  readonly k = new Float32Array(WAVE_N);
  readonly w = new Float32Array(WAVE_N);
  readonly ph = new Float32Array(WAVE_N);
  readonly L = new Float32Array(WAVE_N);
  readonly ang = new Float32Array(WAVE_N);
  readonly rel = new Float32Array(WAVE_N);
  readonly amp = new Float32Array(WAVE_N);
  readonly Q = new Float32Array(WAVE_N);
  /** the prevailing swell direction (unit, xz) */
  readonly main = new THREE.Vector2(1, 0);
  readonly windDir = new THREE.Vector2(1, 0);
  /** crest-to-trough scale of the long swell / the wind sea (m) */
  swellH = 0.7; windH = 0.35;
  /** 0 smooth rollers .. 1 sharp storm crests */
  steep = 0.35;
  readonly U = {
    uWv: { value: Array.from({ length: WAVE_N }, () => new THREE.Vector4()) },
    uWq: { value: Array.from({ length: WAVE_N }, () => new THREE.Vector4()) },
    /** cos / sin(w * MEM_A), cos / sin(w * MEM_B): turn a wave's phase back in time without another sin() */
    uWc: { value: Array.from({ length: WAVE_N }, () => new THREE.Vector4()) },
    uSwellH: { value: 0.7 },
  };
  private wg = new Float32Array(WAVE_N);
  constructor(seed = 7) {
    const r = mulberry(seed ^ 0x5e11);
    const a0 = r() * Math.PI * 2;
    this.main.set(Math.cos(a0), Math.sin(a0));
    for (let i = 0; i < WAVE_N; i++) {
      let L: number, a: number;
      if (i < 3) { L = SWELL_L[i] * (0.92 + r() * 0.16); a = a0 + SWELL_A[i] + (r() - 0.5) * 0.12; }
      else { const j = i - 3; L = WIND_L[j] * (0.9 + r() * 0.2); a = a0 + (j / 5) * Math.PI * 2 + (r() - 0.5) * 0.5; }
      this.L[i] = L; this.ang[i] = a;
      this.dir[i * 2] = Math.cos(a); this.dir[i * 2 + 1] = Math.sin(a);
      this.k[i] = (Math.PI * 2) / L; this.w[i] = Math.sqrt(G * this.k[i]); this.ph[i] = r() * Math.PI * 2;
      this.rel[i] = Math.pow(L, 0.8);
      this.U.uWc.value[i].set(Math.cos(this.w[i] * MEM_A), Math.sin(this.w[i] * MEM_A), Math.cos(this.w[i] * MEM_B), Math.sin(this.w[i] * MEM_B));
    }
    this.windDir.copy(this.main);
    this.sync();
  }
  /** rewrite amplitudes / steepness / uniforms (after swellH, windH, steep or windDir change) */
  sync() {
    let sS = 0, sW = 0;
    const wa = Math.atan2(this.windDir.y, this.windDir.x);
    const wg = this.wg;
    for (let i = 0; i < WAVE_N; i++) {
      if (i < 3) { wg[i] = this.rel[i]; sS += wg[i]; }
      else { const al = Math.max(0, Math.cos(this.ang[i] - wa)); wg[i] = this.rel[i] * (0.1 + al * al * 1.4); sW += wg[i]; }
    }
    const S = 0.28 + 0.62 * clamp(this.steep);
    for (let i = 0; i < WAVE_N; i++) {
      const A = i < 3 ? (wg[i] / sS) * this.swellH * 0.5 : (wg[i] / sW) * this.windH * 0.5;
      this.amp[i] = A;
      const kA = this.k[i] * A;
      this.Q[i] = kA > 1e-6 ? S / (kA * WAVE_N) : 0;
      this.U.uWv.value[i].set(this.dir[i * 2], this.dir[i * 2 + 1], this.k[i], A);
      this.U.uWq.value[i].set(this.w[i], this.ph[i], this.Q[i], this.L[i]);
    }
    this.U.uSwellH.value = this.swellH + this.windH;
  }
  /** Gerstner displacement of the water particle resting at (x, z) at time t, over water `depth` deep */
  disp(x: number, z: number, t: number, depth: number, out: THREE.Vector3) {
    let dx = 0, dy = 0, dz = 0;
    for (let i = 0; i < WAVE_N; i++) {
      const A = this.amp[i] * shoalK(depth, this.L[i]); if (A < 1e-5) continue;
      const ax = this.dir[i * 2], az = this.dir[i * 2 + 1];
      const th = this.k[i] * (ax * x + az * z) - this.w[i] * t + this.ph[i], c = Math.cos(th);
      dx += this.Q[i] * A * ax * c; dz += this.Q[i] * A * az * c; dy += A * Math.sin(th);
    }
    return out.set(dx, dy, dz);
  }
  /** the rest point whose particle sits over world (x, z) now (fixed-point inversion of the horizontal motion) */
  rest(x: number, z: number, t: number, depth: number, out: THREE.Vector2) {
    let px = x, pz = z;
    for (let it = 0; it < 4; it++) { this.disp(px, pz, t, depth, _d); px = x - _d.x; pz = z - _d.z; }
    return out.set(px, pz);
  }
  /** surface height above the mean level at WORLD (x, z) */
  height(x: number, z: number, t: number, depth: number) { this.rest(x, z, t, depth, _r2); return this.disp(_r2.x, _r2.y, t, depth, _d).y; }
  /** unit surface normal at WORLD (x, z) */
  normal(x: number, z: number, t: number, depth: number, out: THREE.Vector3) {
    this.rest(x, z, t, depth, _r2);
    let nx = 0, ny = 1, nz = 0;
    for (let i = 0; i < WAVE_N; i++) {
      const A = this.amp[i] * shoalK(depth, this.L[i]); if (A < 1e-5) continue;
      const ax = this.dir[i * 2], az = this.dir[i * 2 + 1], k = this.k[i];
      const th = k * (ax * _r2.x + az * _r2.y) - this.w[i] * t + this.ph[i], kA = k * A;
      const c = Math.cos(th), s = Math.sin(th);
      nx -= ax * kA * c; nz -= az * kA * c; ny -= this.Q[i] * kA * s;
    }
    return out.set(nx, ny, nz).normalize();
  }
  /** compression of the surface at WORLD (x, z): 1 flat, < 1 where crests gather (crests break under ~0.3 .. 0.8) */
  jacobian(x: number, z: number, t: number, depth: number) {
    this.rest(x, z, t, depth, _r2);
    let xx = 1, zz = 1, xz = 0;
    for (let i = 0; i < WAVE_N; i++) {
      const A = this.amp[i] * shoalK(depth, this.L[i]); if (A < 1e-5) continue;
      const ax = this.dir[i * 2], az = this.dir[i * 2 + 1], k = this.k[i];
      const s = Math.sin(k * (ax * _r2.x + az * _r2.y) - this.w[i] * t + this.ph[i]) * this.Q[i] * k * A;
      xx -= ax * ax * s; zz -= az * az * s; xz -= ax * az * s;
    }
    return xx * zz - xz * xz;
  }
  /** horizontal velocity of the surface water at WORLD (x, z) (orbital motion; floaters drift on it) */
  velocity(x: number, z: number, t: number, depth: number, out: THREE.Vector2) {
    this.rest(x, z, t, depth, _r2);
    let vx = 0, vz = 0;
    for (let i = 0; i < WAVE_N; i++) {
      const A = this.amp[i] * shoalK(depth, this.L[i]); if (A < 1e-5) continue;
      const ax = this.dir[i * 2], az = this.dir[i * 2 + 1];
      const th = this.k[i] * (ax * _r2.x + az * _r2.y) - this.w[i] * t + this.ph[i], s = Math.sin(th) * this.w[i] * A;
      vx += ax * s; vz += az * s;
    }
    return out.set(vx, vz);
  }
}
const _d = new THREE.Vector3(), _r2 = new THREE.Vector2();

// ================================================================================================ islands
/** An island as the sea sees it: a shoreline (an exact distance field from the terrain, or a circle / ellipse) and the
 *  shallow shelf round it. */
export interface Island {
  x: number; z: number;
  /** shoreline radius (m) (with a field: the radius of a disc of the same land area; used for sorting) */
  r: number;
  /** ellipse: radius along local z (default r) and rotation (rad) */
  rz?: number; rot?: number;
  /** width of the shallow sandy shelf (m), default max(14, r * 0.45) */
  shelf?: number;
  /** organic shoreline wobble 0..0.15 (keep 0 when the terrain is an exact circle) */
  wobble?: number;
  /** the real coastline as a signed distance field (islandFromTerrain); overrides the ellipse */
  field?: ShoreField;
}
/** Signed distance to the shore (m, + over water) at the world points (x0 + i * size / (n - 1), z0 + j * size / (n - 1)),
 *  row-major in j. Outside the square the distance carries on from the nearest edge. */
export interface ShoreField { x0: number; z0: number; size: number; n: number; sd: Float32Array; half?: Uint16Array }
export const ISL_MAX = 16;
/** shore field resolution (texels per side); fields are packed 4 x 4 into one half-float atlas */
export const FIELD_N = 256;
const ATLAS_N = FIELD_N * 4;

const _tv = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _bb = new THREE.Box3();
/**
 * Measure an island's real coastline from its terrain: the terrain triangles (meshes whose name matches `match`,
 * default /terrain/; all meshes when none do) are rasterised into a height grid, the waterline is found between grid
 * points at sea `level` (sub-texel), and every point gets its exact distance to it (dead-reckoning distance transform).
 * Coves, bays, headlands and islets all come out right. ~20-60 ms once per island (cache the result).
 *   ocean.setIslands(islandModels.map((m) => islandFromTerrain(m.group)));
 */
export function islandFromTerrain(obj: THREE.Object3D, o: { level?: number; match?: RegExp; margin?: number; shelf?: number } = {}): Island {
  const level = o.level ?? 0, N = FIELD_N, re = o.match ?? /terrain/i;
  obj.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  obj.traverse((m) => { const mm = m as THREE.Mesh; if (mm.isMesh && !(mm as THREE.InstancedMesh).isInstancedMesh && re.test(mm.name)) meshes.push(mm); });
  if (!meshes.length) obj.traverse((m) => { const mm = m as THREE.Mesh; if (mm.isMesh && !(mm as THREE.InstancedMesh).isInstancedMesh) meshes.push(mm); });
  const box = new THREE.Box3();
  for (const m of meshes) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); box.union(_bb.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld)); }
  if (box.isEmpty()) return { x: obj.position.x, z: obj.position.z, r: 1 };
  const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
  const half = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 + (o.margin ?? 40);
  const x0 = cx - half, z0 = cz - half, size = half * 2, cell = size / (N - 1);
  // 1. the terrain's height on the grid (highest surface wins; nothing = deep water)
  const H = new Float32Array(N * N).fill(level - 30);
  for (const m of meshes) {
    const pos = m.geometry.attributes.position as THREE.BufferAttribute, idx = m.geometry.index;
    const nt = Math.floor((idx ? idx.count : pos.count) / 3);
    for (let t = 0; t < nt; t++) {
      for (let k = 0; k < 3; k++) _tv[k].fromBufferAttribute(pos, idx ? idx.getX(t * 3 + k) : t * 3 + k).applyMatrix4(m.matrixWorld);
      const A = _tv[0], B = _tv[1], C = _tv[2];
      const ax = (A.x - x0) / cell, az = (A.z - z0) / cell, bx = (B.x - x0) / cell, bz = (B.z - z0) / cell, gx = (C.x - x0) / cell, gz = (C.z - z0) / cell;
      const det = (bz - gz) * (ax - gx) + (gx - bx) * (az - gz);
      if (Math.abs(det) < 1e-9) continue;
      const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, gx))), i1 = Math.min(N - 1, Math.floor(Math.max(ax, bx, gx)));
      const j0 = Math.max(0, Math.ceil(Math.min(az, bz, gz))), j1 = Math.min(N - 1, Math.floor(Math.max(az, bz, gz)));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const u = ((bz - gz) * (i - gx) + (gx - bx) * (j - gz)) / det, v = ((gz - az) * (i - gx) + (ax - gx) * (j - gz)) / det, w = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
        const y = u * A.y + v * B.y + w * C.y, q = j * N + i;
        if (y > H[q]) H[q] = y;
      }
    }
  }
  // 2. seed: where a grid edge crosses the waterline, the crossing point (linear in height) is a point of the coast
  // (D holds squared distances in grid units until the end)
  const D = new Float32Array(N * N).fill(1e18), PX = new Float32Array(N * N), PZ = new Float32Array(N * N);
  let seeded = false, land = 0;
  const seed = (q: number, i: number, j: number, q2: number, i2: number, j2: number) => {
    const h0 = H[q] - level, h1 = H[q2] - level;
    if ((h0 > 0) === (h1 > 0)) return;
    const t = h0 / (h0 - h1), dx = (i2 - i) * t, dz = (j2 - j) * t, d = dx * dx + dz * dz;
    if (d < D[q]) { D[q] = d; PX[q] = i + dx; PZ[q] = j + dz; seeded = true; }
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const q = j * N + i;
    if (H[q] > level) land++;
    if (i > 0) seed(q, i, j, q - 1, i - 1, j);
    if (i < N - 1) seed(q, i, j, q + 1, i + 1, j);
    if (j > 0) seed(q, i, j, q - N, i, j - 1);
    if (j < N - 1) seed(q, i, j, q + N, i, j + 1);
  }
  const r = Math.max(2, Math.sqrt((land * cell * cell) / Math.PI));
  if (!seeded) return { x: cx, z: cz, r, shelf: o.shelf };
  // 3. dead reckoning: carry the nearest coast point across the grid (two sweeps each way)
  const relax = (q: number, i: number, j: number, nq: number) => {
    if (D[nq] >= 1e18) return;
    const dx = PX[nq] - i, dz = PZ[nq] - j, d = dx * dx + dz * dz;
    if (d < D[q]) { D[q] = d; PX[q] = PX[nq]; PZ[q] = PZ[nq]; }
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const q = j * N + i;
      if (i > 0) relax(q, i, j, q - 1);
      if (j > 0) { relax(q, i, j, q - N); if (i > 0) relax(q, i, j, q - N - 1); if (i < N - 1) relax(q, i, j, q - N + 1); }
    }
    for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) {
      const q = j * N + i;
      if (i < N - 1) relax(q, i, j, q + 1);
      if (j < N - 1) { relax(q, i, j, q + N); if (i < N - 1) relax(q, i, j, q + N + 1); if (i > 0) relax(q, i, j, q + N - 1); }
    }
  }
  const sd = new Float32Array(N * N);
  for (let q = 0; q < N * N; q++) sd[q] = (H[q] > level ? -1 : 1) * Math.sqrt(D[q]) * cell;
  return { x: cx, z: cz, r, shelf: o.shelf ?? Math.max(14, r * 0.45), field: { x0, z0, size, n: N, sd } };
}
/** CPU twin of the shader's field lookup (bilinear, distance carried on outside the square) */
function fieldSD(F: ShoreField, x: number, z: number) {
  const n = F.n, u = (x - F.x0) / F.size, v = (z - F.z0) / F.size;
  const cu = u < 0 ? 0 : u > 1 ? 1 : u, cv = v < 0 ? 0 : v > 1 ? 1 : v;
  const gx = cu * (n - 1), gz = cv * (n - 1);
  const i = Math.min(n - 2, Math.floor(gx)), j = Math.min(n - 2, Math.floor(gz)), fx = gx - i, fz = gz - j, s = F.sd, q = j * n + i;
  const a = s[q] + (s[q + 1] - s[q]) * fx, b = s[q + n] + (s[q + n + 1] - s[q + n]) * fx;
  return a + (b - a) * fz + Math.hypot(u - cu, v - cv) * F.size;
}
/** depth of the sea bed below the mean level for signed shore distance sd (m, + over water) */
export function bedDepth(sd: number, shelf: number) {
  if (sd <= 0) return 0;
  const u = Math.min(sd / shelf, 1);
  const ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  return 4 * Math.pow(u, 1.25) + 30 * ss(shelf, shelf * 3, sd) + 90 * ss(shelf * 3, shelf * 9, sd);
}
export const OPEN_DEPTH = 124;

// ================================================================================================ GLSL
const SHIP_MAX = 8;
const SPL_MAX = 16;
const COMMON = /* glsl */`
#define WAVE_N ${WAVE_N}
uniform vec4 uWv[WAVE_N];
uniform vec4 uWq[WAVE_N];
uniform float uTime, uLevel, uSwellH, uSwash;
uniform vec4 uIsl[${ISL_MAX}];
uniform vec4 uIslB[${ISL_MAX}];
uniform vec4 uIslF[${ISL_MAX}];
uniform sampler2D uShore;
uniform int uIslN;
float shoalK(float depth, float L) { float t = clamp(depth / (L * 0.25), 0.0, 1.0); return 0.15 + 0.85 * t * t * (3.0 - 2.0 * t); }
float islandSD(vec2 p, out float shelf) {
  float best = 1e5; shelf = 20.0;
  for (int i = 0; i < ${ISL_MAX}; i++) {
    if (i >= uIslN) break;
    vec4 I = uIsl[i], B = uIslB[i], F = uIslF[i];
    float d;
    if (F.w >= 0.0) {
      // the measured coastline: a tile of the shore-field atlas (bilinear; the distance carries on outside it)
      vec2 u = (p - F.xy) / F.z, c = clamp(u, 0.0, 1.0);
      vec2 tile = vec2(mod(F.w, 4.0), floor(F.w * 0.25 + 0.01));
      d = texture2D(uShore, (tile + (c * ${FIELD_N - 1}.0 + 0.5) / ${FIELD_N}.0) * 0.25).r + length(u - c) * F.z;
    } else {
      vec2 q = p - I.xy;
      q = vec2(q.x * B.y + q.y * B.z, -q.x * B.z + q.y * B.y);
      q.y /= B.x;
      d = (length(q) - I.z) * min(1.0, B.x);
      if (B.w > 0.0) { float a = atan(q.y, q.x); d -= I.z * B.w * (sin(a * 3.0 + I.x * 0.37) * 0.6 + sin(a * 7.0 + I.y * 0.23) * 0.4); }
    }
    if (d < best) { best = d; shelf = I.w; }
  }
  return best;
}
float bedDepth(float sd, float shelf) {
  if (sd <= 0.0) return 0.0;
  float u = min(sd / shelf, 1.0);
  return 4.0 * pow(u, 1.25) + 30.0 * smoothstep(shelf, shelf * 3.0, sd) + 90.0 * smoothstep(shelf * 3.0, shelf * 9.0, sd);
}
/** the swash: the water's edge runs up and down every beach with the swell (vertex lift and the wet line agree) */
float swashAt(float sd) { return sin(uTime * 0.75 + sd * 0.3); }
float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
/** where crests may break: whitecaps come in groups, and a crest only breaks where it runs into water that is 'ready'
 *  (a random field riding the water), so breaking is intermittent instead of lining up along every crest */
float capMask(vec2 rq, float t, float storm) {
  float group = smoothstep(0.2, 0.62, vn(rq * 0.017 + vec2(t * 0.005, -t * 0.003)));
  float ready = smoothstep(0.4, 0.72, vn(rq * 0.11 + vec2(7.3, 1.1)) * 0.6 + vn(rq * 0.29 + vec2(2.9, 5.7)) * 0.4);
  return mix(group * ready, 1.0, storm * storm * 0.6);
}
/** whitecap threshold on the surface compression (Jacobian) for the sea state */
float capThr(float foamK) { return mix(0.66, 0.75, foamK); }
`;

const OCEAN_VS = /* glsl */`
${COMMON}
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
attribute float aCell;
uniform vec2 uCenter;
varying vec3 vWp; varying vec2 vRest; varying float vSD; varying float vShelf; varying float vWaveY;
void main() {
  vec2 rest = position.xz + uCenter;
  float shelf; float sd = islandSD(rest, shelf);
  float depth = bedDepth(sd, shelf);
  vec3 d = vec3(0.0);
  for (int i = 0; i < WAVE_N; i++) {
    vec4 a = uWv[i], b = uWq[i];
    // waves too short for this cell of the grid are left to the fragment normals
    float A = a.w * shoalK(depth, b.w) * smoothstep(aCell * 2.5, aCell * 5.0, b.w);
    if (A < 1e-5) continue;
    float th = a.z * dot(a.xy, rest) - b.x * uTime + b.y;
    d.xz += b.z * A * a.xy * cos(th);
    d.y += A * sin(th);
  }
  d.y += (1.0 - smoothstep(0.0, 12.0, max(sd, 0.0))) * step(-8.0, sd) * uSwash * swashAt(sd);
  vec3 wp = vec3(rest.x, uLevel, rest.y) + d;
  vWp = wp; vRest = rest; vSD = sd; vShelf = shelf; vWaveY = d.y;
  vec4 worldPosition = vec4(wp, 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;

const OCEAN_FS = /* glsl */`
${COMMON}
#define SHIP_MAX ${SHIP_MAX}
#define SPL_MAX ${SPL_MAX}
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform sampler2D uWake; uniform vec2 uWakeC; uniform float uWakeSpan;
uniform vec4 uShips[SHIP_MAX]; uniform vec4 uShipsB[SHIP_MAX]; uniform int uShipN;
uniform vec4 uSpl[SPL_MAX]; uniform int uSplN;
uniform vec4 uWc[WAVE_N];
uniform sampler2D uDetail, uDetailF; uniform float uDetailT, uDetailFT, uDetailK;
uniform sampler2D uFoamTex, uSandTex, uCoralTex; uniform float uTexOn;
uniform samplerCube uSkyCube; uniform float uCubeOn;
uniform sampler2D uRefl; uniform mat4 uReflMat; uniform float uReflOn;
uniform vec3 uLightDir, uKeyCol, uAmbCol, uFogCol, uSigma, uScat, uSand, uFoamCol, uSssCol;
uniform vec3 uLagoon, uShallow, uMid, uDeepC, uOpen, uSkyZen, uSkyMid, uSkyHor;
uniform float uDay, uWindK, uFoamK, uStorm, uRain, uFar, uLightning, uSssK, uDbg;
uniform vec2 uWindDir;
varying vec3 vWp; varying vec2 vRest; varying float vSD; varying float vShelf; varying float vWaveY;

/** the sea bed under the shallows: photo sand (ripple-banded), coral rubble and weed further out */
vec3 seabed(vec2 q, float depth) {
  vec3 s;
  if (uTexOn > 0.5) {
    vec3 tx = texture2D(uSandTex, q * 0.31).rgb;
    float l = dot(tx, vec3(0.2126, 0.7152, 0.0722)) / 0.18;
    s = uSand * mix(vec3(l), tx / vec3(0.226, 0.173, 0.108), 0.3);
  } else s = uSand * (0.85 + 0.3 * vn(q * 7.0));
  s *= 0.9 + 0.1 * sin(dot(q, vec2(0.83, 0.55)) * 4.6 + vn(q * 0.6) * 4.0);
  float n = vn(q * 0.19) * 0.6 + vn(q * 0.9 + 4.0) * 0.4;
  float coral = smoothstep(0.56, 0.7, n) * smoothstep(0.8, 3.5, depth);
  if (coral > 0.0) {
    vec3 c = uTexOn > 0.5 ? texture2D(uCoralTex, q * 0.27).rgb * vec3(1.0, 1.15, 1.35) : uSand * vec3(0.6, 0.45, 0.4);
    s = mix(s, c, coral);
  }
  return mix(s, s * vec3(0.32, 0.42, 0.26), smoothstep(0.62, 0.74, vn(q * 0.33 + 21.0)) * smoothstep(2.0, 6.0, depth));
}
/** raindrop rings (slope), two staggered layers of cells, each drop a Gaussian ring running out */
vec2 rainRipples(vec2 p) {
  vec2 sl = vec2(0.0);
  for (int j = 0; j < 2; j++) {
    vec2 q = p * 1.6 + float(j) * vec2(0.37, 0.61);
    vec2 ci = floor(q), f = fract(q) - 0.5 - (vec2(h2(ci), h2(ci + 5.3)) - 0.5) * 0.5;
    float tc = uTime * 1.4 + h2(ci + 2.7 + float(j) * 3.1), ph = fract(tc);
    float on = step(h2(ci + floor(tc) * 1.31 + float(j)), uRain);
    float r = length(f), x = (r - ph * 0.42) / 0.035;
    sl += f / max(r, 1e-3) * (-2.0 * x * exp(-x * x)) * (1.0 - ph) * (1.0 - ph) * on;
  }
  return sl * 0.22;
}

void main() {
  vec2 p = vWp.xz;
  // ---- no sea inside a hull: clip the water to each ship's waterline plan (pointed bow, full quarters, a little
  // tuck to the transom), kept inside the planking so the hull's own sides and deck cover the seam
  for (int i = 0; i < SHIP_MAX; i++) {
    if (i >= uShipN) break;
    vec4 s = uShips[i], sb = uShipsB[i];
    if (sb.w <= 0.0) continue;
    vec2 q = p - s.xy;
    float a = -dot(q, s.zw) / sb.w;
    if (a <= 0.02 || a >= 0.99) continue;
    float hw = sb.x * 0.8 * pow(smoothstep(0.0, 0.42, a), 0.55) * (1.0 - 0.22 * smoothstep(0.7, 1.0, a));
    if (abs(dot(q, vec2(-s.w, s.z))) < hw) discard;
  }
  vec3 toEye = cameraPosition - vWp;
  float dist = length(toEye);
  vec3 V = toEye / max(dist, 1e-4);
  vec2 dpx = dFdx(p), dpy = dFdy(p);
  float fwp = max(abs(dpx.x) + abs(dpy.x), abs(dpx.y) + abs(dpy.y)) + 1e-5;   // metres per screen pixel
  float nearK = 1.0 - smoothstep(0.02, 0.1, fwp);                               // fine detail resolves
  float t = uTime;
  vec2 rq = vRest;
  // ---- islands: exact distance near the shore, interpolated far out
  float shelf = vShelf, sd = vSD;
  if (sd < 90.0) sd = islandSD(rq, shelf);
  float depth = bedDepth(sd, shelf);

  // ---- the swell: normal, and how compressed this water is now and was a moment ago (whitecap memory)
  vec3 Nm = vec3(0.0, 1.0, 0.0);
  float jxx = 1.0, jzz = 1.0, jxz = 0.0, axx = 1.0, azz = 1.0, axz = 0.0, bxx = 1.0, bzz = 1.0, bxz = 0.0;
  for (int i = 0; i < WAVE_N; i++) {
    vec4 a = uWv[i], b = uWq[i];
    float A = a.w * shoalK(depth, b.w) * smoothstep(fwp * 2.5, fwp * 6.0, b.w);
    if (A < 1e-5) continue;
    float th = a.z * dot(a.xy, rq) - b.x * t + b.y;
    float s = sin(th), c = cos(th), kA = a.z * A, q = b.z * kA;
    Nm.x -= a.x * kA * c; Nm.z -= a.y * kA * c; Nm.y -= q * s;
    vec3 dd = vec3(a.x * a.x, a.y * a.y, a.x * a.y) * q;
    vec4 m = uWc[i];
    float s1 = s * m.x + c * m.y, s2 = s * m.z + c * m.w;
    jxx -= dd.x * s; jzz -= dd.y * s; jxz -= dd.z * s;
    axx -= dd.x * s1; azz -= dd.y * s1; axz -= dd.z * s1;
    bxx -= dd.x * s2; bzz -= dd.y * s2; bxz -= dd.z * s2;
  }
  float J0 = jxx * jzz - jxz * jxz, J1 = axx * azz - axz * axz, J2 = bxx * bzz - bxz * bxz;

  // ---- trail map: churned foam (r), stirred glassy water (b)
  vec2 wuv = (p - uWakeC) / uWakeSpan + 0.5;
  vec4 wk = vec4(0.0); float inMap = 0.0;
  if (wuv.x > 0.0 && wuv.y > 0.0 && wuv.x < 1.0 && wuv.y < 1.0) {
    inMap = smoothstep(0.0, 0.06, min(min(wuv.x, wuv.y), min(1.0 - wuv.x, 1.0 - wuv.y)));
    wk = texture2D(uWake, wuv) * inMap;
  }

  // ---- ripples: two generated wave tiles at three scales / angles (never repeats visibly)
  const mat2 RB = mat2(0.454, 0.891, -0.891, 0.454);
  const mat2 RC = mat2(0.788, -0.616, 0.616, 0.788);
  vec4 dA = texture2D(uDetail, rq / uDetailT);
  vec4 dB = texture2D(uDetail, RB * rq / (uDetailT * 0.43) + vec2(0.31, 0.77));
  vec4 dC = texture2D(uDetailF, RC * rq / uDetailFT + vec2(0.17, 0.53));
  float calm = clamp(wk.b * 1.4, 0.0, 0.8);
  vec2 slope = (dA.xy + transpose(RB) * dB.xy * 0.85 + transpose(RC) * dC.xy * 0.7) * uDetailK * (1.0 - calm) * (0.35 + 0.65 * smoothstep(0.0, 1.5, depth));
  if (uRain > 0.01 && nearK > 0.0) slope += rainRipples(p) * uRain * nearK;
  float foamCov = 0.0;

  // ---- splashes: rings running out from where something hit the water
  for (int i = 0; i < SPL_MAX; i++) {
    if (i >= uSplN) break;
    vec4 s = uSpl[i];
    vec2 d = p - s.xy; float r = length(d);
    float w = 0.16 + s.z * 0.1;
    float x = (r - s.z) / w, x2 = (r - s.z * 0.62) / w;
    if (x2 < -3.0 || x > 3.0) continue;
    vec2 rd = d / max(r, 1e-3);
    slope += rd * ((-2.0 * x * exp(-x * x)) * 0.5 + (-2.0 * x2 * exp(-x2 * x2)) * 0.28) * s.w;
    foamCov = max(foamCov, (exp(-x * x) * 0.8 + exp(-r * r / max(s.z * s.z * 0.2, 0.05)) * 0.6) * s.w);
  }
  // ---- Kelvin wakes: divergent ridges along the arms, transverse waves trailing inside the V, foam on the arms
  for (int i = 0; i < SHIP_MAX; i++) {
    if (i >= uShipN) break;
    vec4 s = uShips[i], sb = uShipsB[i];   // bow xz, heading xz | half beam, speed 0..1, V length, hull length (mask)
    vec2 q = p - s.xy;
    float along = -dot(q, s.zw);
    vec2 perp = vec2(-s.w, s.z);
    float across = dot(q, perp), Lw = sb.z;
    if (along < -sb.x || along > Lw || abs(across) > Lw * 0.42 + sb.x * 2.0) continue;
    float a2 = max(along, 0.0), u = a2 / Lw;
    float fade = (1.0 - u) * (1.0 - u) * sb.y;
    float side = across < 0.0 ? -1.0 : 1.0;
    float off = abs(across) - (sb.x * 0.6 + a2 * 0.36);
    float w = 0.3 + a2 * 0.035, x = off / w, ridge = exp(-x * x);
    slope += perp * side * (-2.0 * x * ridge / w) * 0.14 * fade;
    float kt = 6.2832 / mix(1.4, 5.0, sb.y);
    slope -= s.zw * cos(a2 * kt) * kt * 0.045 * smoothstep(0.4, -1.6, off) * fade * smoothstep(0.0, sb.x * 2.0, a2);
    float brk = vn(vec2(a2 * 0.7 - t * 0.9, across * 0.4 + float(i) * 13.0));
    foamCov = max(foamCov, ridge * fade * (0.55 + 0.75 * brk) * (1.0 - u * 0.6));
  }

  // ---- the surface normal: swell slopes + ripple slopes
  vec3 N = normalize(vec3(Nm.x / Nm.y - slope.x, 1.0, Nm.z / Nm.y - slope.y));

  // ---- foam: whitecaps now and their fading memory, gale streaks, surf, trails, arms, splashes
  // the breaking crest now (analytic); the foam it leaves behind comes from the trail map (painted where crests broke,
  // dissolving over seconds); beyond the map, the same water's compression a moment ago stands in for that memory
  float thr = capThr(uFoamK);
  float capK = smoothstep(0.0, 0.06, uFoamK) * smoothstep(0.3, 2.0, depth) * capMask(rq, t, uStorm);
  float capNow = smoothstep(thr, thr - 0.14, J0) * capK;
  float capMem = max(smoothstep(thr, thr - 0.22, J1) * 0.6, smoothstep(thr, thr - 0.3, J2) * 0.3) * capK;
  float cap = max(capNow, mix(capMem, wk.g, inMap));
  vec2 wd = normalize(uWindDir + vec2(1e-4, 0.0));
  if (uStorm > 0.3) {
    // a gale tears the foam into streaks along the wind
    vec2 sp = vec2(dot(rq, wd), dot(rq, vec2(-wd.y, wd.x)));
    float st = vn(vec2(sp.x * 0.05, sp.y * 1.3)) * vn(vec2(sp.x * 0.13 + 3.0, sp.y * 0.55));
    cap = max(cap, smoothstep(0.3, 0.55, st) * smoothstep(0.3, 0.85, uStorm) * 0.5);
  }
  float surf = 0.0;
  if (sd < 20.0) {
    float wash = smoothstep(1.3 + swashAt(sd) * 0.7 * uSwash * 4.0, -0.3, sd);
    float ph = fract(sd * 0.1 + t * 0.12 + vn(rq * 0.12) * 0.35);
    float band = smoothstep(0.8, 0.94, ph) * (1.0 - smoothstep(0.95, 1.0, ph)) * (1.0 - smoothstep(3.0, 17.0, sd)) * step(-0.5, sd);
    surf = max(wash * 0.95, band * (0.75 + uStorm * 0.3));
  }
  float cov = clamp(max(max(cap, surf), max(foamCov, (1.0 - exp(-wk.r * 1.5)) * 0.74)), 0.0, 1.0);
#ifdef SEA_PBR
  float foam = 0.0, foamDet = 1.0;
  if (cov > 0.004) {
    // the foam texture rides the water (rest space); coverage dissolves it from solid to lace to nothing
    // wind-streaked: the lace is stretched along the wind and creeps downwind
    vec2 fq = vec2(dot(rq, wd), dot(rq, vec2(-wd.y, wd.x))) * vec2(0.062, 0.082) - vec2(t * 0.004, 0.0);
    vec4 f1 = texture2D(uFoamTex, fq), f2 = texture2D(uFoamTex, fq * 2.71 + vec2(0.37, 0.11));
    float pat = clamp((f1.r * 0.6 + f2.r * 0.4 - 0.23) * 1.95, 0.0, 1.0);   // ~uniform 0..1: coverage reads as area
    // feathered: translucent where the pattern just clears the threshold, dense where it stands well above it, and
    // broken by fine bubbles (G) so thin lace reads as froth, not as clean white lines
    float soft = 0.1 + clamp(fwp * 0.4, 0.0, 0.3);
    foam = smoothstep(1.0 - cov - soft, 1.0 - cov + soft * 2.2, pat);
    foam *= mix(0.55 + 0.45 * f2.g, 1.0, smoothstep(0.45, 0.9, cov));
    foamDet = (0.62 + 0.38 * f2.g) * (0.88 + 0.12 * f1.g);
  }

  // ---- light
  vec3 L = normalize(uLightDir);
  float sunUp = smoothstep(-0.03, 0.05, L.y);
  float sh = getShadowMask();
  vec3 Ekey = uKeyCol * sunUp;
  vec3 Eamb = uAmbCol + vec3(0.6, 0.66, 0.85) * uLightning * 2.5;
  vec3 E = Ekey * max(L.y, 0.0) * mix(0.45, 1.0, sh) + Eamb;
  vec3 deep = uScat * E;
  vec3 col;
  if (gl_FrontFacing) {
    float NdV = dot(N, V);
    if (NdV < 0.03) { N = normalize(N + V * (0.03 - NdV)); NdV = dot(N, V); }
    float rough = clamp(0.075 + 0.04 * uWindK + 0.06 * uStorm + 0.05 * log2(1.0 + fwp * 25.0) - calm * 0.03, 0.05, 0.45);
    // ---- reflection: the sky (blurred by roughness), and whatever stands over the water in the mirror
    vec3 R = reflect(-V, N);
    R = normalize(vec3(R.x, max(R.y, 0.02), R.z));
    vec3 sky = uCubeOn > 0.5 ? textureLod(uSkyCube, R, log2(1.0 + rough * rough * 160.0)).rgb : mix(uFogCol, uAmbCol * 0.3, R.y);
    if (uReflOn > 0.5) {
      vec4 rc = uReflMat * vec4(vWp.x, uLevel, vWp.z, 1.0);
      rc.xy += (N.xz - Nm.xz / Nm.y * 0.5) * 0.06 * rc.w;
      vec4 pr = textureProj(uRefl, rc);
      sky = mix(sky, pr.rgb, clamp(pr.a, 0.0, 1.0));
    }
    float F = min(0.02 + 0.98 * pow(1.0 - clamp(NdV, 0.0, 1.0), 5.0), 0.92);
    // ---- the water body: absorbed along the refracted ray; the sea bed shows through the shallows
    vec3 T = refract(-V, N, 0.7519);
    float cosT = max(-T.y, 0.12);
    float colm = max(depth + vWaveY, 0.0);
    float Lv = min(colm / cosT, 300.0);
    vec3 Tv = exp(-uSigma * Lv);
    vec3 body = deep;
    if (Tv.g > 0.003) {
      vec2 pb = p + T.xz * Lv;
      vec3 alb = seabed(pb, depth);
      vec3 Td = exp(-uSigma * colm * 1.2);
      vec3 cau = vec3(0.0);
      if (sunUp > 0.0 && colm < 16.0) {
        // caustics: two drifting nets, min() of the pair, a little dispersion between the channels
        vec2 cq = (pb - L.xz / max(L.y, 0.25) * colm * 0.75) * 0.11;
        vec2 o1 = vec2(t * 0.012, t * 0.007), o2 = vec2(-t * 0.009, t * 0.011) + 0.31;
        float k1 = 1.31, dsp = 0.0016 * (1.0 + colm * 0.25);
        vec3 c1 = vec3(texture2D(uFoamTex, cq + o1 - dsp).b, texture2D(uFoamTex, cq + o1).b, texture2D(uFoamTex, cq + o1 + dsp).b);
        vec3 c2 = vec3(texture2D(uFoamTex, cq * k1 + o2 - dsp).a, texture2D(uFoamTex, cq * k1 + o2).a, texture2D(uFoamTex, cq * k1 + o2 + dsp).a);
        cau = pow(min(c1, c2), vec3(1.8)) * 1.7 * exp(-colm * 0.16) * sh;
      }
      vec3 bedE = Ekey * max(L.y, 0.0) * mix(0.45, 1.0, sh) * (0.74 + cau * 1.5) + Eamb;
      body = alb * (1.0 / PI) * bedE * Td * Tv + deep * (1.0 - Tv);
    }
    // ---- aerated water: bubbles under churned / breaking water scatter light back up (pale turquoise under the lace)
    float aer = clamp(max(max(foamCov * 0.85, surf * 0.4), max(cap * 0.55, min(wk.r, 1.0) * 0.5)), 0.0, 1.0);
    body = mix(body, E * vec3(0.045, 0.085, 0.095), aer * 0.45);
    // ---- subsurface glow: light through thin crests between the eye and a low sun
    float crest = clamp(vWaveY / max(uSwellH * 0.45, 0.15) + 0.25, 0.0, 1.6);
    float back = pow(clamp(dot(V, normalize(-L + N * 0.55)), 0.0, 1.0), 4.0);
    vec3 sss = uSssCol * Ekey * (back * 0.8 + 0.05) * crest * mix(0.35, 1.0, sh) * (1.0 - F) * uSssK;
    // ---- the sun (moon) on the water: GGX on the full normal (ripples make the glitter)
    vec3 H = normalize(L + V);
    float NdH = max(dot(N, H), 0.0), NdL = max(dot(N, L), 0.0), NdVs = max(NdV, 0.02);
    float ar = rough * rough, a2 = ar * ar;
    float dn = NdH * NdH * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * dn * dn);
    float vis = 0.5 / (NdL * sqrt(NdVs * NdVs * (1.0 - a2) + a2) + NdVs * sqrt(NdL * NdL * (1.0 - a2) + a2) + 1e-5);
    float Fs = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    vec3 spec = Ekey * min(D * vis * Fs * NdL, 60.0) * sh * (1.0 - foam);
    col = body * (1.0 - F) + sky * F + spec + sss;
    // ---- foam on top: a rough white layer lit by the sun and the sky; thin lace lets the water through
    vec3 foamC = uFoamCol * foamDet * (1.0 / PI) * (Ekey * (max(dot(N, L), 0.0) * 0.75 + 0.25) * mix(0.3, 1.0, sh) + Eamb * 1.1);
    col = mix(col, foamC, max(foam * (0.22 + 0.78 * clamp(cov * 1.25, 0.0, 1.0)), cov * 0.12));   // thin old lace is milky, fresh foam opaque
  } else {
    // ---- seen from below: Snell's window, total internal reflection outside it
    vec3 Nd = -N;
    vec3 Tr = refract(-V, Nd, 1.333);
    vec3 c2 = deep * 1.4;
    if (dot(Tr, Tr) > 0.01) {
      vec3 sky = uCubeOn > 0.5 ? textureLod(uSkyCube, Tr, 1.5).rgb : uFogCol;
      c2 = mix(deep, sky, 0.75) + Ekey * pow(max(dot(Tr, L), 0.0), 400.0) * 3.0;
    }
    c2 = mix(c2, uFoamCol * Eamb * 0.2, foam * 0.8);
    vec3 Tu = exp(-uSigma * min(dist, 60.0) * 0.6);
    col = c2 * Tu + deep * (1.0 - Tu);
  }
#else
  // ================================================================ STYLIZED: the Saltcrown sea (painted bands, cel light)
  // depth-coloured bands, a stepped painted-sky reflection, crisp foam shapes with a light ring, cel swell shading,
  // stepped sun glints and pixel sparkles. Matte: nothing here is specular except the glint steps.
  vec3 L = normalize(uLightDir);
  float sunUp = smoothstep(-0.03, 0.05, L.y);
  float sh = getShadowMask();
  float shT = mix(0.6, 1.0, smoothstep(0.4, 0.6, sh));                  // cast shadows: one clean step
  vec3 Ekey = uKeyCol * sunUp;
  vec3 Eamb = uAmbCol + vec3(0.6, 0.66, 0.85) * uLightning * 2.5;
  vec3 Em = (Ekey * max(L.y, 0.0) * shT + Eamb) * (1.0 / PI);          // what a matte surface here receives
  // pixel grid: near the camera the patterns snap to 6 cm cells (pixel-art texture); once a cell is under a pixel they flow
  float gq = 0.06;
  vec2 pq = fwp < gq ? floor(rq / gq + 0.5) * gq : rq;
  vec2 sw = vec2(dot(pq, wd), dot(pq, vec2(-wd.y, wd.x)));                // wind space (along, across)
  // ---- foam: crisp shapes (hard edges, anti-aliased only), a thin pale ring round every patch
  vec2 fq0 = vec2(dot(rq, wd), dot(rq, vec2(-wd.y, wd.x))) * vec2(0.062, 0.082) - vec2(t * 0.004, 0.0);
  vec2 fgx = dFdx(fq0), fgy = dFdy(fq0);
  float foam = 0.0, ring = 0.0;
  if (cov > 0.004) {
    vec2 fq = sw * vec2(0.062, 0.082) - vec2(t * 0.004, 0.0);
    float f1 = textureGrad(uFoamTex, fq, fgx, fgy).r, f2 = textureGrad(uFoamTex, fq * 2.71 + vec2(0.37, 0.11), fgx * 2.71, fgy * 2.71).r;
    float pat = clamp((f1 * 0.6 + f2 * 0.4 - 0.23) * 1.95, 0.0, 1.0);
    float thrF = 1.0 - cov, aw = clamp(fwp * 0.3, 0.006, 0.09);
    foam = smoothstep(thrF - aw, thrF + aw, pat);
    ring = smoothstep(thrF - 0.1 - aw, thrF - 0.1 + aw, pat) * (1.0 - foam) * smoothstep(0.02, 0.12, cov);
  }
  vec3 col;
  if (gl_FrontFacing) {
    // ---- the body: clean depth bands (lagoon over sand, turquoise, teal, blue, open sea), contours wobbled organic
    float wob = (vn(rq * 0.045) - 0.5) * 0.4 + (vn(rq * 0.23 + 9.0) - 0.5) * 0.14;
    float dz = log2(1.0 + max(depth, 0.0)) + wob;                       // 1 at 1 m, 2.3 at 4 m, 3.9 at 14 m, 5.3 at 38 m
    float bw = 0.05 + clamp(fwp * 0.02, 0.0, 0.2);
    vec3 alb = uLagoon;
    alb = mix(alb, uShallow, smoothstep(1.15 - bw, 1.15 + bw, dz));
    alb = mix(alb, uMid, smoothstep(2.5 - bw, 2.5 + bw, dz));
    alb = mix(alb, uDeepC, smoothstep(3.8 - bw, 3.8 + bw, dz));
    alb = mix(alb, uOpen, smoothstep(5.2 - bw, 5.2 + bw, dz));
    // the bed through clear water: coral / weed patches, sand ripple lines, stepped caustic nets
    float shallowK = 1.0 - smoothstep(2.3, 3.0, dz);
    if (shallowK > 0.0) {
      float pn = vn(pq * 0.19) * 0.6 + vn(pq * 0.9 + 4.0) * 0.4;
      float coral = step(0.62, pn) * smoothstep(0.5, 1.0, dz) * shallowK;
      alb = mix(alb, alb * vec3(0.52, 0.7, 0.6), coral * 0.7);
      float rip = step(0.86, sin(dot(pq, vec2(0.83, 0.55)) * 4.6 + vn(pq * 0.6) * 4.0)) * (1.0 - smoothstep(0.6, 1.6, dz));
      alb = mix(alb, uLagoon * 1.18, rip * 0.35 * (1.0 - coral));
      if (sunUp > 0.0) {
        vec2 cq = pq * 0.11;
        float c1 = texture2D(uFoamTex, cq + vec2(t * 0.012, t * 0.007)).b, c2 = texture2D(uFoamTex, cq * 1.31 + vec2(-t * 0.009, t * 0.011) + 0.31).a;
        float cau = smoothstep(0.52, 0.56, min(c1, c2)) * shallowK * sunUp * step(0.5, sh);
        alb = mix(alb, uLagoon * 1.35, cau * 0.4);
      }
    }
    // weather greys the sea
    alb = mix(alb, vec3(dot(alb, vec3(0.3, 0.55, 0.15))) * vec3(0.8, 0.9, 0.95), uStorm * 0.45);
    // ---- the swell, cel-shaded: faces turned to the light one step brighter, away one step darker; crests light up
    vec3 Ns = normalize(vec3(Nm.x / Nm.y, 1.0, Nm.z / Nm.y));
    float lam = dot(Ns, L) - L.y;
    alb *= 1.0 + (step(0.03, lam) * 0.1 - step(lam, -0.03) * 0.12) * sunUp;
    float crest = clamp(vWaveY / max(uSwellH * 0.45, 0.15) + 0.25, 0.0, 1.6);
    float back = clamp(dot(V, -L) * 0.5 + 0.5, 0.0, 1.0);
    alb = mix(alb, uShallow * 1.1, step(0.9, crest) * (0.22 + 0.4 * back * back) * uSssK * (1.0 - uStorm * 0.6));
    vec3 body = alb * Em;
    // churned / aerated water: a clean lighter teal round wakes and breaking water
    float aer = clamp(max(max(foamCov * 0.85, surf * 0.4), max(cap * 0.55, min(wk.r, 1.0) * 0.5)), 0.0, 1.0);
    body = mix(body, uShallow * 1.15 * Em, smoothstep(0.22, 0.3, aer) * 0.5);
    // ---- the sky in it: a painted gradient, fresnel in four steps (ripples read as patches of sky)
    float NdV = max(dot(N, V), 0.0);
    vec3 R = reflect(-V, N);
    R = normalize(vec3(R.x, max(R.y, 0.02), R.z));
    vec3 sky = mix(uSkyHor, uSkyMid, smoothstep(0.02, 0.3, R.y));
    sky = mix(sky, uSkyZen, smoothstep(0.25, 0.85, R.y));
    if (uReflOn > 0.5) {
      vec4 rc = uReflMat * vec4(vWp.x, uLevel, vWp.z, 1.0);
      rc.xy += (N.xz - Nm.xz / Nm.y * 0.5) * 0.06 * rc.w;
      vec4 pr = textureProj(uRefl, rc);
      sky = mix(sky, pr.rgb, clamp(pr.a, 0.0, 1.0) * 0.85);
    }
    float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
    F = floor(F * 4.0 + 0.5) / 4.0;
    col = mix(body, sky, clamp(0.08 + F * 0.8, 0.0, 0.78));
    // ---- wind lines: thin streaks of sky along the wind, close in (the painted 'crest lines')
    float nearL = 1.0 - smoothstep(50.0, 160.0, dist);
    if (nearL > 0.0) {
      float streak = step(0.972, sin(sw.y * 0.9 + sin(sw.x * 0.11) * 1.6 + t * 0.25) * sin(sw.x * 0.3 - t * 0.45 + sw.y * 0.05));
      col = mix(col, sky, streak * 0.28 * nearL * (1.0 - calm) * (1.0 - foam));
    }
    // ---- the sun (moon) on the water: a stepped path, flat glints, pixel sparkles
    float rl = max(dot(R, L), 0.0);
    float path = step(0.3, pow(rl, 12.0)) * 0.1;
    float glint = step(0.42, pow(rl, 90.0));
    float spark = step(0.93, h2(floor(pq * 8.0) + floor(t * 2.5))) * step(0.1, pow(rl, 20.0));
    float gk = sunUp * step(0.5, sh) * (1.0 - foam) * (1.0 - uStorm * 0.8);
    col += uKeyCol * path * gk * 0.12;
    col = mix(col, uKeyCol * 0.55 + uSkyHor * 0.2, max(glint, spark) * gk);
    // ---- foam on top: flat lit white with a cel shade on the lee side, the ring a pale wash
    vec3 foamC = uFoamCol * (Ekey * max(L.y, 0.0) * shT * mix(0.8, 1.0, step(-0.03, lam)) + Eamb * 1.1) * (1.0 / PI) * 1.05;
    col = mix(col, mix(col, foamC, 0.5), ring);
    col = mix(col, foamC, foam);
  } else {
    // ---- seen from below: Snell's window, total internal reflection outside it
    vec3 deep = uScat * (Ekey * max(L.y, 0.0) * mix(0.45, 1.0, sh) + Eamb);
    vec3 Nd = -N;
    vec3 Tr = refract(-V, Nd, 1.333);
    vec3 c2 = deep * 1.4;
    if (dot(Tr, Tr) > 0.01) {
      vec3 sky = uCubeOn > 0.5 ? textureLod(uSkyCube, Tr, 1.5).rgb : uFogCol;
      c2 = mix(deep, sky, 0.75) + Ekey * pow(max(dot(Tr, L), 0.0), 400.0) * 3.0;
    }
    c2 = mix(c2, uFoamCol * Eamb * 0.2, foam * 0.8);
    vec3 Tu = exp(-uSigma * min(dist, 60.0) * 0.6);
    col = c2 * Tu + deep * (1.0 - Tu);
  }
#endif
  gl_FragColor = vec4(col, 1.0);
  // debug views (ocean.debug): 1 foam coverage (r whitecaps, g wakes/splashes/surf, b final foam), 2 specular + sky only
  if (uDbg > 0.5 && uDbg < 1.5) { gl_FragColor = vec4(cap, max(max(foamCov, surf), wk.r), foam, 1.0); gl_FragColor.a = 0.0; return; }
  #include <fog_fragment>
  // the far edge sinks into the horizon colour (whatever the camera's far plane)
  if (gl_FrontFacing) gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogCol, smoothstep(uFar * 0.55, uFar * 0.93, dist));
  gl_FragColor.a = 0.0;
}`;

// ================================================================================================ ripple tiles
/** 40 dispersive waves on a tile's integer lattice (tileable), tile/2.2 .. tile/40 long, regenerated every frame on the GPU */
const DN = 40;
const DETAIL_FS = /* glsl */`
#define DN ${DN}
uniform vec4 uK[DN];
uniform float uW[DN];
uniform float uTime, uT;
varying vec2 vUv;
void main() {
  vec2 p = vUv * uT;
  float h = 0.0, hx = 0.0, hz = 0.0, lap = 0.0;
  for (int i = 0; i < DN; i++) {
    vec4 k = uK[i];
    float th = dot(k.xy, p) - uW[i] * uTime + k.w;
    float s = sin(th), c = cos(th);
    h += k.z * s; hx += k.z * k.x * c; hz += k.z * k.y * c; lap -= k.z * dot(k.xy, k.xy) * s;
  }
  gl_FragColor = vec4(hx, hz, h, lap);
}`;
const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
class DetailMap {
  readonly rt: THREE.WebGLRenderTarget;
  private quad: FullScreenQuad;
  private U: { uK: { value: THREE.Vector4[] }; uW: { value: number[] }; uTime: { value: number }; uT: { value: number } };
  private ang = new Float32Array(DN); private kk = new Float32Array(DN); private wt = new Float32Array(DN);
  private wa = 1e9; private rms = -1;
  constructor(readonly size = 256, readonly tile = 16, seed = 11) {
    this.rt = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, stencilBuffer: false, anisotropy: 8,
    });
    this.U = { uK: { value: Array.from({ length: DN }, () => new THREE.Vector4()) }, uW: { value: new Array(DN).fill(0) }, uTime: { value: 0 }, uT: { value: tile } };
    const r = mulberry(seed);
    const used = new Set<string>();
    for (let i = 0; i < DN; i++) {
      const n = 2.2 * Math.pow(40 / 2.2, i / (DN - 1)) * (0.94 + r() * 0.12);
      let m = 0, q = 0;
      for (let tries = 0; tries < 24; tries++) {
        const a = r() * Math.PI * 2;
        m = Math.round(n * Math.cos(a)); q = Math.round(n * Math.sin(a));
        if ((m !== 0 || q !== 0) && !used.has(m + ',' + q)) break;
      }
      used.add(m + ',' + q);
      const kx = (Math.PI * 2 * m) / tile, kz = (Math.PI * 2 * q) / tile, k = Math.hypot(kx, kz);
      this.ang[i] = Math.atan2(kz, kx); this.kk[i] = k;
      this.U.uK.value[i].set(kx, kz, 0, r() * Math.PI * 2);
      // gravity + capillary dispersion
      this.U.uW.value[i] = Math.sqrt(G * k + 7.4e-5 * k * k * k);
    }
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: QUAD_VS, fragmentShader: DETAIL_FS, depthTest: false, depthWrite: false }));
  }
  get texture() { return this.rt.texture; }
  /** wind direction (rad) and the ripples' slope RMS: waves along the wind carry most of it, a little runs across */
  setWind(windAngle: number, rms: number) {
    if (Math.abs(windAngle - this.wa) < 0.02 && Math.abs(rms - this.rms) < 0.002) return;
    this.wa = windAngle; this.rms = rms;
    let s2 = 0;
    const w = this.wt;
    for (let i = 0; i < DN; i++) { const c = Math.max(0, Math.cos(this.ang[i] - windAngle)); w[i] = 0.3 + 0.7 * c * c; s2 += w[i] * w[i]; }
    const s0 = rms / Math.sqrt(s2 * 0.5);
    for (let i = 0; i < DN; i++) this.U.uK.value[i].z = (s0 * w[i]) / this.kk[i];
  }
  update(r: THREE.WebGLRenderer, t: number) {
    this.U.uTime.value = t;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.rt);
    this.quad.render(r);
    r.setRenderTarget(prev);
  }
  dispose() { this.rt.dispose(); this.quad.dispose(); }
}

// ================================================================================================ foam + caustic texture
/** Made once on the GPU, tileable 512^2: R foam structure (patches, lace along bubble walls, holes), G fine bubbles,
 *  B / A two caustic nets (cell walls of different sizes; the shader drifts them apart and takes the min). */
const FOAMGEN_FS = /* glsl */`
varying vec2 vUv;
float hh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 x, float P) {
  vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, P), b = mod(i + 1.0, P);
  return mix(mix(hh(a), hh(vec2(b.x, a.y)), f.x), mix(hh(vec2(a.x, b.y)), hh(b), f.x), f.y);
}
vec2 tw(vec2 x, float P, float jit) {
  vec2 n = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 o = vec2(float(i), float(j));
    vec2 c = mod(n + o, P);
    vec2 r = o + 0.5 + (vec2(hh(c), hh(c + 17.31)) - 0.5) * jit - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(vec2(d1, d2));
}
void main() {
  vec2 uv = vUv;
  float fb = tn(uv * 4.0, 4.0) * 0.45 + tn(uv * 8.0, 8.0) * 0.27 + tn(uv * 16.0, 16.0) * 0.17 + tn(uv * 32.0, 32.0) * 0.11;
  // R is ordered so a rising coverage threshold reveals a broken web along bubble-cell walls first, then thicker
  // lace with cells filling in, then solid foam with a few holes (the look of whitewater dissolving)
  float fl = tn(uv * 3.0, 3.0) * 0.6 + tn(uv * 6.0, 6.0) * 0.4;
  vec2 w1 = tw(uv * 9.0 + (vec2(tn(uv * 6.0, 6.0), tn(uv * 6.0 + 3.7, 6.0)) - 0.5) * 0.9, 9.0, 0.9);
  vec2 w2 = tw(uv * 22.0 + (vec2(tn(uv * 11.0 + 5.1, 11.0), tn(uv * 11.0 + 1.9, 11.0)) - 0.5) * 1.1, 22.0, 0.95);
  // soft bubble walls, broken into strands and clumps (real lace is never a clean, even web)
  float wall1 = 1.0 - smoothstep(0.0, 0.42, w1.y - w1.x), wall2 = 1.0 - smoothstep(0.0, 0.34, w2.y - w2.x);
  float brk = smoothstep(0.28, 0.72, tn(uv * 14.0 + 2.7, 14.0) * 0.6 + tn(uv * 28.0 + 8.1, 28.0) * 0.4);
  float web = max(wall1, wall2 * 0.7) * (0.3 + 0.7 * smoothstep(0.3, 0.7, fl)) * (0.45 + 0.55 * brk);
  float R = clamp(web * 0.5 + fb * 0.5 + (fl - 0.5) * 0.35 - 0.02, 0.0, 1.0);
  vec2 w3 = tw(uv * 64.0, 64.0, 0.9);
  float Gc = 0.55 + 0.45 * smoothstep(0.08, 0.32, w3.x) * (0.7 + 0.3 * tn(uv * 128.0, 128.0));
  vec2 c1 = tw(uv * 6.0 + (vec2(tn(uv * 3.0, 3.0), tn(uv * 3.0 + 7.1, 3.0)) - 0.5) * 0.7, 6.0, 0.85);
  vec2 c2 = tw(uv * 8.0 + (vec2(tn(uv * 4.0 + 2.3, 4.0), tn(uv * 4.0 + 9.4, 4.0)) - 0.5) * 0.7, 8.0, 0.85);
  float B = pow(1.0 - smoothstep(0.0, 0.32, c1.y - c1.x), 1.8);
  float A = pow(1.0 - smoothstep(0.0, 0.32, c2.y - c2.x), 1.8);
  gl_FragColor = vec4(R, Gc, B * 0.85 + 0.15 * B * B, A * 0.85 + 0.15 * A * A);
}`;
function makeFoamTexture(r: THREE.WebGLRenderer) {
  const rt = new THREE.WebGLRenderTarget(512, 512, {
    type: THREE.UnsignedByteType, format: THREE.RGBAFormat, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, stencilBuffer: false, anisotropy: 8,
  });
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: FOAMGEN_FS, depthTest: false, depthWrite: false }));
  const prev = r.getRenderTarget();
  r.setRenderTarget(rt); quad.render(r); r.setRenderTarget(prev);
  quad.dispose(); (quad.material as THREE.Material).dispose();
  return rt;
}

// ================================================================================================ wake trail map
const SIM_FS = /* glsl */`
${COMMON}
uniform sampler2D uPrev; uniform vec2 uShift, uTexel, uC; uniform float uDt, uSpan, uFoamK, uStorm;
varying vec2 vUv;
void main() {
  vec2 uv = vUv + uShift;
  vec4 c = vec4(0.0), n = vec4(0.0);
  if (uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0) {
    c = texture2D(uPrev, uv);
    n = texture2D(uPrev, uv + vec2(uTexel.x, 0.0)) + texture2D(uPrev, uv - vec2(uTexel.x, 0.0)) + texture2D(uPrev, uv + vec2(0.0, uTexel.y)) + texture2D(uPrev, uv - vec2(0.0, uTexel.y));
  }
  float kd = min(1.0, uDt * 2.2);
  // r: churned foam (wakes, splashes, things bobbing) | b: stirred, glassy water
  float f = mix(c.r, n.r * 0.25, kd);
  f = max(0.0, f - uDt * (0.03 + f * 0.09));
  float s = mix(c.b, n.b * 0.25, kd * 0.6);
  s = max(0.0, s - uDt * 0.022);
  // g: whitecaps. A breaking crest paints foam onto the water it passes over; the crest runs on, the foam stays and
  // dissolves over a few seconds (dense patch -> lace -> nothing)
  float w = mix(c.g, n.g * 0.25, kd * 0.2);
  w = max(0.0, w - uDt * (0.05 + w * 0.3));
  if (uFoamK > 0.002) {
    vec2 p = uC + (vUv - 0.5) * uSpan;
    float shelf; float sd = islandSD(p, shelf);
    float depth = bedDepth(sd, shelf);
    // the rest position of the water now over p (one fixed-point step), and how compressed it is
    vec2 dsp = vec2(0.0);
    for (int i = 0; i < WAVE_N; i++) {
      vec4 a = uWv[i], b = uWq[i];
      float A = a.w * shoalK(depth, b.w);
      dsp += b.z * A * a.xy * cos(a.z * dot(a.xy, p) - b.x * uTime + b.y);
    }
    vec2 rq = p - dsp;
    float jxx = 1.0, jzz = 1.0, jxz = 0.0;
    for (int i = 0; i < WAVE_N; i++) {
      vec4 a = uWv[i], b = uWq[i];
      float A = a.w * shoalK(depth, b.w);
      float q = b.z * a.z * A * sin(a.z * dot(a.xy, rq) - b.x * uTime + b.y);
      jxx -= a.x * a.x * q; jzz -= a.y * a.y * q; jxz -= a.x * a.y * q;
    }
    float J = jxx * jzz - jxz * jxz, thr = capThr(uFoamK);
    float gen = smoothstep(thr, thr - 0.14, J) * smoothstep(0.0, 0.06, uFoamK) * smoothstep(0.3, 2.0, depth) * capMask(rq, uTime, uStorm);
    w = max(w, gen);
  }
  gl_FragColor = vec4(min(f, 1.6), min(w, 1.0), min(s, 1.0), 1.0);
}`;
const STAMP_VS = /* glsl */`
attribute vec4 aA;  // x, z, dir.x, dir.z
attribute vec4 aB;  // half width, half length, amount (foam), amount (stir)
uniform vec2 uC; uniform float uSpan;
varying vec2 vQ; varying vec4 vB;
void main() {
  vec2 fwd = aA.zw;
  vec2 sid = vec2(-fwd.y, fwd.x);
  vec2 q = position.xy * 2.0 * aB.xy;
  vec2 wp = aA.xy + sid * q.x + fwd * q.y;
  vQ = q; vB = aB;
  gl_Position = vec4((wp - uC) / (uSpan * 0.5), 0.0, 1.0);
}`;
const STAMP_FS = /* glsl */`
varying vec2 vQ; varying vec4 vB;
void main() {
  float e = length(vQ / max(vB.xy, vec2(0.01)));
  float a = 1.0 - smoothstep(0.55, 1.0, e);
  gl_FragColor = vec4(a * vB.z, 0.0, a * vB.w, 0.0);
}`;
const STAMP_MAX = 160;

class WakeMap {
  readonly rt: THREE.WebGLRenderTarget[];
  private i = 0;
  readonly center = new THREE.Vector2();
  private first = true;
  private sim: FullScreenQuad;
  private simU: Record<string, THREE.IUniform>;
  private stampScene = new THREE.Scene();
  private stampCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private geo: THREE.InstancedBufferGeometry;
  private aA: THREE.InstancedBufferAttribute; private aB: THREE.InstancedBufferAttribute;
  private cc = new THREE.Color();
  n = 0;
  constructor(readonly size = 512, readonly span = 240) {
    const mk = () => new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
    this.rt = [mk(), mk()];
    this.simU = { uPrev: { value: null }, uShift: { value: new THREE.Vector2() }, uTexel: { value: new THREE.Vector2(1 / size, 1 / size) }, uDt: { value: 0 }, uC: { value: this.center }, uSpan: { value: span }, uFoamK: { value: 0 }, uStorm: { value: 0 } };
    this.sim = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.simU, vertexShader: QUAD_VS, fragmentShader: SIM_FS, depthTest: false, depthWrite: false }));
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1);
    g.index = q.index; g.setAttribute('position', q.attributes.position);
    const mk2 = () => new THREE.InstancedBufferAttribute(new Float32Array(STAMP_MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aA = mk2(); this.aB = mk2();
    g.setAttribute('aA', this.aA); g.setAttribute('aB', this.aB);
    g.instanceCount = 0; this.geo = g;
    const m = new THREE.ShaderMaterial({
      uniforms: { uC: { value: this.center }, uSpan: { value: span } }, vertexShader: STAMP_VS, fragmentShader: STAMP_FS, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, transparent: true,
    });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
    this.stampScene.add(mesh);
  }
  get texture() { return this.rt[this.i].texture; }
  /** share the sea's wave / island / weather uniforms with the sim (it paints the whitecaps) */
  link(U: Record<string, THREE.IUniform>) {
    for (const k of ['uWv', 'uWq', 'uTime', 'uLevel', 'uSwellH', 'uSwash', 'uIsl', 'uIslB', 'uIslF', 'uShore', 'uIslN', 'uFoamK', 'uStorm']) if (U[k]) this.simU[k] = U[k];
  }
  /** queue a foam / stir ellipse (amounts added this frame) */
  blob(x: number, z: number, dx: number, dz: number, halfW: number, halfL: number, foam: number, stir = foam * 0.6) {
    if (this.n >= STAMP_MAX) return;
    const k = this.n++ * 4, A = this.aA.array as Float32Array, B = this.aB.array as Float32Array;
    A[k] = x; A[k + 1] = z; A[k + 2] = dx; A[k + 3] = dz;
    B[k] = halfW; B[k + 1] = halfL; B[k + 2] = foam; B[k + 3] = stir;
  }
  update(r: THREE.WebGLRenderer, dt: number, focusX: number, focusZ: number) {
    const texel = this.span / this.size;
    const cx = Math.round(focusX / texel) * texel, cz = Math.round(focusZ / texel) * texel;
    const prevT = r.getRenderTarget(), ac = r.autoClear;
    if (this.first) {
      this.first = false;
      r.getClearColor(this.cc); const ca = r.getClearAlpha();
      for (const t of this.rt) { r.setRenderTarget(t); r.setClearColor(0x000000, 0); r.clear(true, false, false); }
      r.setClearColor(this.cc, ca);
      this.center.set(cx, cz);
    }
    const src = this.rt[this.i], dst = this.rt[1 - this.i];
    this.simU.uPrev.value = src.texture;
    (this.simU.uShift.value as THREE.Vector2).set((cx - this.center.x) / this.span, (cz - this.center.y) / this.span);
    this.simU.uDt.value = Math.min(dt, 0.1);
    this.center.set(cx, cz);
    r.autoClear = false;
    r.setRenderTarget(dst);
    this.sim.render(r);
    if (this.n > 0) {
      this.geo.instanceCount = this.n;
      for (const a of [this.aA, this.aB]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; }
      r.render(this.stampScene, this.stampCam);
    }
    r.setRenderTarget(prevT); r.autoClear = ac;
    this.i = 1 - this.i;
    this.n = 0;
  }
  dispose() { this.rt.forEach((t) => t.dispose()); this.sim.dispose(); this.geo.dispose(); }
}

// ================================================================================================ planar mirror
/** The mirrored scene over the water plane (three's Reflector technique: mirrored eye + oblique near plane). Rendered
 *  from the water's onBeforeRender so it always matches the frame's camera. Sky pixels stay alpha 0 (the shader uses
 *  the sky cube there); objects in ENV.noReflect (sky dome, rain...) are hidden. */
class Mirror {
  readonly rt: THREE.WebGLRenderTarget;
  readonly cam = new THREE.PerspectiveCamera();
  readonly mat = new THREE.Matrix4();
  scale = 0.5;
  private n = new THREE.Vector3(0, 1, 0);
  private plane = new THREE.Plane(); private clip = new THREE.Vector4(); private q = new THREE.Vector4();
  private mp = new THREE.Vector3(); private cp = new THREE.Vector3(); private rot = new THREE.Matrix4();
  private look = new THREE.Vector3(); private tgt = new THREE.Vector3(); private eye = new THREE.Vector3();
  private size = new THREE.Vector2(); private cc = new THREE.Color(); private hidden: THREE.Object3D[] = [];
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false });
  }
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, level: number, self: THREE.Object3D[]): boolean {
    const pc = camera as THREE.PerspectiveCamera;
    if (!pc.isPerspectiveCamera) return false;
    this.cp.setFromMatrixPosition(camera.matrixWorld);
    if (this.cp.y <= level + 0.05) return false;
    r.getDrawingBufferSize(this.size);
    const w = Math.max(16, Math.round(this.size.x * this.scale)), h = Math.max(16, Math.round(this.size.y * this.scale));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    this.mp.set(this.cp.x, level, this.cp.z);
    this.eye.subVectors(this.mp, this.cp).reflect(this.n).negate().add(this.mp);
    this.rot.extractRotation(camera.matrixWorld);
    this.look.set(0, 0, -1).applyMatrix4(this.rot).add(this.cp);
    this.tgt.subVectors(this.mp, this.look).reflect(this.n).negate().add(this.mp);
    const vc = this.cam;
    vc.position.copy(this.eye);
    vc.up.set(0, 1, 0).applyMatrix4(this.rot).reflect(this.n);
    vc.lookAt(this.tgt);
    vc.near = pc.near; vc.far = pc.far;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(pc.projectionMatrix);
    this.mat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // oblique near plane on the water (nothing under the sea shows in the mirror); a little under it for wave troughs
    this.mp.y = level - 0.15;
    this.plane.setFromNormalAndCoplanarPoint(this.n, this.mp).applyMatrix4(vc.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = vc.projectionMatrix.elements;
    this.q.set((Math.sign(this.clip.x) + e[8]) / e[0], (Math.sign(this.clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    e[2] = this.clip.x; e[6] = this.clip.y; e[10] = this.clip.z + 1; e[14] = this.clip.w;
    vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();
    // hide what must not reflect
    const hid = this.hidden; hid.length = 0;
    for (const o of self) if (o.visible) { o.visible = false; hid.push(o); }
    for (const o of ENV.noReflect) if (o.visible) { o.visible = false; hid.push(o); }
    const prevRT = r.getRenderTarget(), prevShadow = r.shadowMap.autoUpdate, prevXr = r.xr.enabled, bg = scene.background;
    r.getClearColor(this.cc); const ca = r.getClearAlpha();
    r.xr.enabled = false; r.shadowMap.autoUpdate = false; scene.background = null;
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.state.buffers.depth.setMask(true);
    r.clear(true, true, false);
    r.render(scene, vc);
    r.setClearColor(this.cc, ca);
    r.xr.enabled = prevXr; r.shadowMap.autoUpdate = prevShadow; scene.background = bg;
    r.setRenderTarget(prevRT);
    const vp = (camera as THREE.PerspectiveCamera & { viewport?: THREE.Vector4 }).viewport;
    if (vp !== undefined) r.state.viewport(vp);
    for (const o of hid) o.visible = true;
    hid.length = 0;
    return true;
  }
  dispose() { this.rt.dispose(); }
}

// ================================================================================================ underwater overlay
const UNDER_FS = /* glsl */`
uniform float uTime, uK, uDepth, uAsp; uniform vec3 uDeep, uShallow, uShaft;
varying vec2 vUv;
float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  vec2 uv = vUv;
  // god rays slanting down from the surface, breathing with the waves, fading with depth
  float s = vn(vec2(uv.x * 7.0 + uv.y * 2.2 + uTime * 0.21, uTime * 0.07)) * vn(vec2(uv.x * 19.0 - uv.y * 3.0 - uTime * 0.33, 3.0));
  float shaft = smoothstep(0.22, 0.62, s) * smoothstep(0.05, 1.0, uv.y) * exp(-uDepth * 0.07);
  vec3 c = mix(uDeep, uShallow, clamp(uv.y * 1.1 - uDepth * 0.03, 0.0, 1.0));
  c += uShaft * shaft * 0.22;
  float a = uK * (0.5 + (1.0 - uv.y) * 0.2);
  // marine snow: soft round flecks of many sizes sinking and drifting, two layers (near = bigger, faster, blurrier)
  float snow = 0.0;
  for (int j = 0; j < 2; j++) {
    float fj = float(j), sc = mix(34.0, 17.0, fj);
    vec2 Q = vec2(uv.x * uAsp, uv.y) * sc + vec2(uTime * (0.05 + 0.04 * fj), uTime * (0.09 + 0.07 * fj));
    vec2 ci = floor(Q), f = fract(Q) - 0.5 - (vec2(h2(ci), h2(ci + 7.1)) - 0.5) * 0.6;
    f += 0.06 * vec2(sin(uTime * 0.7 + h2(ci + 2.3) * 6.28), cos(uTime * 0.5 + h2(ci + 5.9) * 6.28));
    float sz = mix(0.03, 0.08, h2(ci + 9.2)) * (1.0 + fj * 0.6);
    snow += step(0.9, h2(ci + 3.3)) * exp(-dot(f, f) / (sz * sz)) * mix(0.16, 0.24, fj) * (0.4 + 0.6 * h2(ci + 1.7));
  }
  // lit from above: brighter near the surface and toward the top of the view
  snow *= exp(-uDepth * 0.03) * (0.45 + 0.55 * uv.y);
  c = mix(c, uShaft * 0.9 + uShallow * 0.4, clamp(snow, 0.0, 1.0));
  a = mix(a, min(1.0, a + 0.25), clamp(snow, 0.0, 1.0));
  a = mix(a, min(1.0, a + 0.3), smoothstep(0.35, 0.75, length(uv - 0.5)));
  gl_FragColor = vec4(c, a);
}`;

// ================================================================================================ the Ocean
export interface OceanOpts {
  /** mean sea level (world y), default 0 */
  level?: number;
  seed?: number;
  /** grid spokes (192 default; 128 on low quality) */
  spokes?: number;
  /** grid outer radius (m) */
  far?: number;
  /** wake trail map texels / world span (m) */
  wakeSize?: number; wakeSpan?: number;
  /** planar mirror of islands / ships (default true) and its resolution scale (default 0.5) */
  reflections?: boolean; reflectScale?: number;
  /** the old physically based shading instead of the stylized sea (default false) */
  pbr?: boolean;
}
export interface SeaWeather { wind?: THREE.Vector2; storm?: number; rain?: number }
export interface BuoyancyResult {
  /** surface height over each point */
  heights: number[];
  /** how deep each point is under the surface (m, <= 0 when above) */
  depths: number[];
  /** fraction of points under water 0..1 */
  submerged: number;
  /** mean surface height under the points */
  surface: number;
  /** mean surface normal */
  normal: THREE.Vector3;
  /** upward force (sum of clamped depths) and torque about the points' centroid (unit density, unit area per point) */
  force: THREE.Vector3; torque: THREE.Vector3; center: THREE.Vector3;
}
export interface HullPose { y: number; pitch: number; roll: number; normal: THREE.Vector3 }
/** Edit in place to restyle the sea (all linear). */
export interface SeaPalette {
  /** extinction per metre (r, g, b): red dies first -> turquoise shallows, blue deeps */
  sigma: THREE.Vector3;
  /** deep water: radiance per unit irradiance (the colour of bottomless water) */
  scatter: THREE.Color;
  /** sea bed sand albedo (mean) */
  sand: THREE.Color;
  foam: THREE.Color;
  /** light through thin crests */
  sss: THREE.Color;
  /** stylized sea (default): the depth bands' albedo, linear (ocean.paint() sets them from on-screen colours) */
  lagoon: THREE.Color; shallow: THREE.Color; mid: THREE.Color; deep: THREE.Color; open: THREE.Color;
}
/** On-screen colours of the stylized sea's depth bands at noon (any CSS hex). */
export interface SeaPaint { lagoon?: string; shallow?: string; mid?: string; deep?: string; open?: string; foam?: string }
/** the Cradle Shoals: pale aqua over sand, turquoise, teal, blue-teal, the open blue */
export const SEA_PAINT: Required<SeaPaint> = { lagoon: '#8edcc6', shallow: '#3fc0b4', mid: '#1d9cac', deep: '#1876a4', open: '#155c94', foam: '#f4fbf4' };

function radialGrid(spokes: number, step0: number, inner: number, far: number) {
  const radii = [0];
  let r = 0, step = step0;
  while (r < inner) { r += step; radii.push(r); }
  const grow = (Math.PI * 2) / spokes;
  while (r < far) { step = Math.max(step, r * grow); r = Math.min(far, r + step); radii.push(r); }
  const nR = radii.length;
  const pos = new Float32Array((1 + (nR - 1) * spokes) * 3), cell = new Float32Array(1 + (nR - 1) * spokes);
  cell[0] = step0;
  let v = 1;
  for (let i = 1; i < nR; i++) {
    const rr = radii[i], dr = radii[Math.min(nR - 1, i + 1)] - radii[i - 1];
    for (let j = 0; j < spokes; j++) {
      const a = (j / spokes) * Math.PI * 2 + (i % 2) * (Math.PI / spokes);
      pos[v * 3] = Math.cos(a) * rr; pos[v * 3 + 1] = 0; pos[v * 3 + 2] = Math.sin(a) * rr;
      cell[v] = Math.max(dr * 0.5, rr * grow);
      v++;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < spokes; j++) idx.push(0, 1 + ((j + 1) % spokes), 1 + j);
  for (let i = 1; i < nR - 1; i++) {
    const a0 = 1 + (i - 1) * spokes, b0 = 1 + i * spokes, odd = i % 2;
    for (let j = 0; j < spokes; j++) {
      const j1 = (j + 1) % spokes;
      const a = a0 + j, b = a0 + j1, c = b0 + j, d = b0 + j1;
      // alternate diagonals with the staggered rings for even triangles
      if (odd) idx.push(a, b, c, b, d, c); else idx.push(a, b, d, a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aCell', new THREE.BufferAttribute(cell, 1));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), far * 2);
  return g;
}

// shared photo textures for the sea bed (CC0 Poly Haven 2k sets, shared with the island terrain in public/models/terrain)
let _bedTex: { sand: THREE.Texture; coral: THREE.Texture; ready: number } | null = null;
function bedTextures() {
  if (_bedTex) return _bedTex;
  // the same 2k Poly Haven albedo maps the island terrain uses (public/models/terrain/), trilinear + anisotropic
  const base = (import.meta.env?.BASE_URL ?? '/') + 'models/terrain/';
  const L = new THREE.TextureLoader();
  const t = { sand: null as unknown as THREE.Texture, coral: null as unknown as THREE.Texture, ready: 0 };
  const mk = (f: string) => L.load(base + f, (tx) => { t.ready++; tx.needsUpdate = true; }, undefined, () => { /* missing: procedural fallback */ });
  t.sand = mk('coast_sand_01_diff.jpg'); t.coral = mk('coral_ground_02_diff.jpg');
  for (const x of [t.sand, t.coral]) {
    x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 8;
    x.generateMipmaps = true; x.minFilter = THREE.LinearMipmapLinearFilter; x.magFilter = THREE.LinearFilter;
  }
  _bedTex = t;
  return t;
}

export class Ocean {
  readonly mesh: THREE.Mesh;
  readonly swell: Swell;
  readonly material: THREE.ShaderMaterial;
  /** mean sea level (world y) */
  level = 0;
  /** the sea's own clock (game time; pauses in hitstop) */
  time = 0;
  islands: Island[] = [];
  /** live weather (smoothed toward the last setWeather) */
  readonly wind = new THREE.Vector2(4, 1.5); storm = 0; rain = 0;
  /** camera is under the surface */
  underwater = false;
  /** planar mirror on/off (islands, ships, floaters in the water) */
  reflections = true;
  readonly palette: SeaPalette;
  readonly floaters: Floater[] = [];
  private U: Record<string, THREE.IUniform>;
  private target = { wind: new THREE.Vector2(4, 1.5), storm: 0, rain: 0 };
  private wake: WakeMap;
  private detail: DetailMap;
  private detailF: DetailMap;
  private foamRT: THREE.WebGLRenderTarget | null = null;
  private mirror: Mirror;
  /** the photo sea bed: only the PBR shading samples it (not loaded for the stylized sea) */
  private bed: { sand: THREE.Texture | null; coral: THREE.Texture | null; ready: number } = { sand: null, coral: null, ready: 0 };
  private ships: { x: number; z: number; dx: number; dz: number; w: number; s: number; l: number; m: boolean }[] = [];
  private splashes: { x: number; z: number; age: number; size: number }[] = [];
  private under: THREE.Mesh;
  private underU: Record<string, THREE.IUniform>;
  private savedFog: { color: THREE.Color; density: number; near: number; far: number } | null = null;
  private center = new THREE.Vector2();
  private islandsDirty = true;
  /** shore-field atlas (4 x 4 tiles, R16F) and which field each tile holds */
  private shoreTex = (() => {
    const t = new THREE.DataTexture(new Uint16Array(ATLAS_N * ATLAS_N), ATLAS_N, ATLAS_N, THREE.RedFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
    return t;
  })();
  private tileOwner: (ShoreField | null)[] = new Array(ISL_MAX).fill(null);
  private selfHide: THREE.Object3D[];
  private _n = new THREE.Vector3();
  private _cam = new THREE.Vector3(); private _fwd = new THREE.Vector3();

  constructor(readonly scene: THREE.Scene, o: OceanOpts = {}) {
    this.level = o.level ?? 0;
    this.swell = new Swell(o.seed ?? 7);
    this.wake = new WakeMap(o.wakeSize ?? 512, o.wakeSpan ?? 240);
    this.detail = new DetailMap(256, 16, (o.seed ?? 7) * 13 + 5);
    this.detailF = new DetailMap(256, 3, (o.seed ?? 7) * 29 + 3);
    this.mirror = new Mirror();
    this.mirror.scale = o.reflectScale ?? 0.5;
    this.reflections = o.reflections ?? true;
    if (o.pbr) this.bed = bedTextures();
    const C = (h: string) => new THREE.Color(h);
    this.palette = {
      sigma: new THREE.Vector3(0.42, 0.083, 0.05),
      scatter: new THREE.Color().setRGB(0.0024, 0.0145, 0.036),
      sand: C('#e8dcc0'), foam: C('#f1f3ef'), sss: new THREE.Color().setRGB(0.05, 0.42, 0.34),
      lagoon: new THREE.Color(), shallow: new THREE.Color(), mid: new THREE.Color(), deep: new THREE.Color(), open: new THREE.Color(),
    };
    const P = this.palette;
    this.U = {
      ...this.swell.U,
      uTime: { value: 0 }, uLevel: { value: this.level }, uCenter: { value: this.center }, uSwash: { value: 0.12 },
      uIsl: { value: Array.from({ length: ISL_MAX }, () => new THREE.Vector4()) },
      uIslB: { value: Array.from({ length: ISL_MAX }, () => new THREE.Vector4(1, 1, 0, 0)) },
      uIslF: { value: Array.from({ length: ISL_MAX }, () => new THREE.Vector4(0, 0, 1, -1)) },
      uShore: { value: this.shoreTex },
      uIslN: { value: 0 },
      uWake: { value: this.wake.texture }, uWakeC: { value: this.wake.center }, uWakeSpan: { value: this.wake.span },
      uShips: { value: Array.from({ length: SHIP_MAX }, () => new THREE.Vector4()) },
      uShipsB: { value: Array.from({ length: SHIP_MAX }, () => new THREE.Vector4()) },
      uShipN: { value: 0 },
      uSpl: { value: Array.from({ length: SPL_MAX }, () => new THREE.Vector4()) }, uSplN: { value: 0 },
      uDetail: { value: this.detail.texture }, uDetailT: { value: this.detail.tile },
      uDetailF: { value: this.detailF.texture }, uDetailFT: { value: this.detailF.tile }, uDetailK: { value: 1 },
      uFoamTex: { value: null }, uSandTex: { value: this.bed.sand }, uCoralTex: { value: this.bed.coral }, uTexOn: { value: 0 },
      uSkyCube: ENV.uSkyCube, uCubeOn: { value: 0 },
      uRefl: { value: this.mirror.rt.texture }, uReflMat: { value: this.mirror.mat }, uReflOn: { value: 0 },
      uLightDir: ENV.uLightDir, uKeyCol: ENV.uKeyCol, uAmbCol: ENV.uAmbCol, uFogCol: ENV.uFogCol,
      uDay: ENV.uDay, uLightning: ENV.uLightning,
      uWindK: { value: 0.3 }, uFoamK: { value: 0.1 }, uWindDir: { value: new THREE.Vector2(1, 0) }, uStorm: { value: 0 }, uRain: { value: 0 },
      uFar: { value: 4000 }, uSssK: { value: 1 }, uDbg: { value: 0 },
      uSigma: { value: P.sigma }, uScat: { value: P.scatter }, uSand: { value: P.sand }, uFoamCol: { value: P.foam }, uSssCol: { value: P.sss },
      uLagoon: { value: P.lagoon }, uShallow: { value: P.shallow }, uMid: { value: P.mid }, uDeepC: { value: P.deep }, uOpen: { value: P.open },
      uSkyZen: ENV.uSkyZen, uSkyMid: ENV.uSkyMid, uSkyHor: ENV.uSkyHor,
    };
    if (!o.pbr) this.paint(SEA_PAINT);
    this.wake.link(this.U);
    const uniforms = { ...THREE.UniformsUtils.merge([THREE.UniformsLib.fog, THREE.UniformsLib.lights]), ...this.U };
    this.material = new THREE.ShaderMaterial({ uniforms, vertexShader: OCEAN_VS, fragmentShader: OCEAN_FS, lights: true, fog: true, side: THREE.DoubleSide });
    if (o.pbr) this.material.defines.SEA_PBR = '';
    this.mesh = new THREE.Mesh(radialGrid(o.spokes ?? 192, 0.4, 14, o.far ?? 6000), this.material);
    this.mesh.name = 'ocean';
    // the sea is styled here: the engine's toon / ink layer leaves it alone
    this.mesh.userData.noStyle = true; this.mesh.userData.noInk = true;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true; this.mesh.castShadow = false;
    this.mesh.renderOrder = 1;
    this.mesh.onBeforeRender = (r, scene, cam) => {
      const on = this.reflections && !this.underwater && this.mirror.render(r, scene as THREE.Scene, cam, this.level, this.selfHide);
      this.U.uReflOn.value = on ? 1 : 0;
    };
    scene.add(this.mesh);
    // underwater overlay (drawn last over everything)
    this.underU = { uTime: { value: 0 }, uK: { value: 0 }, uDepth: { value: 0 }, uAsp: { value: 16 / 9 }, uDeep: { value: C('#05222e') }, uShallow: { value: C('#16707a') }, uShaft: { value: C('#bfeee0') } };
    this.under = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.underU, vertexShader: QUAD_VS, fragmentShader: UNDER_FS, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    this.under.frustumCulled = false; this.under.renderOrder = 10000; this.under.visible = false;
    this.under.userData.noStyle = true; this.under.userData.noInk = true;
    scene.add(this.under);
    this.selfHide = [this.mesh, this.under];
    ENV.ocean = this;
  }

  // ------------------------------------------------------------------------------------------------ setup
  /** Restyle the stylized sea: each band as it should look on screen at noon (the foam too). */
  paint(p: SeaPaint) {
    const P = this.palette;
    // a matte surface under the noon sun + sky receives ~1.1 (engine units) and keeps ~0.9 of it past the sky's sheen
    const k = 1 / 1.02;
    if (p.lagoon) paintRadiance(p.lagoon, 1, 1.04, P.lagoon).multiplyScalar(k);
    if (p.shallow) paintRadiance(p.shallow, 1, 1.04, P.shallow).multiplyScalar(k);
    if (p.mid) paintRadiance(p.mid, 1, 1.04, P.mid).multiplyScalar(k);
    if (p.deep) paintRadiance(p.deep, 1, 1.04, P.deep).multiplyScalar(k);
    if (p.open) paintRadiance(p.open, 1, 1.04, P.open).multiplyScalar(k);
    if (p.foam) paintRadiance(p.foam, 1, 1.04, P.foam).multiplyScalar(k);
  }
  /** Islands the sea shallows round (depth, sand, caustics, surf). Up to 16 nearest the camera are drawn. */
  setIslands(list: Island[]) { this.islands = list.slice(); this.islandsDirty = true; }
  /** Target weather; the sea eases toward it (swell height, steepness, whitecaps, rain rings). wind in m/s (xz). */
  setWeather(w: SeaWeather) {
    if (w.wind) this.target.wind.copy(w.wind);
    if (w.storm != null) this.target.storm = clamp(w.storm);
    if (w.rain != null) this.target.rain = clamp(w.rain);
  }
  /** Snap to the target weather now (scene start). */
  snapWeather() { this.wind.copy(this.target.wind); this.storm = this.target.storm; this.rain = this.target.rain; this.applyWeather(0, true); }

  // ------------------------------------------------------------------------------------------------ queries (CPU == GPU)
  /** signed distance to the nearest island shore (m, + over water) and its shelf */
  shoreDist(x: number, z: number): { sd: number; shelf: number } {
    let best = 1e5, shelf = 20;
    for (const I of this.islands) {
      if (I.field) { const d = fieldSD(I.field, x, z); if (d < best) { best = d; shelf = I.shelf ?? Math.max(14, I.r * 0.45); } continue; }
      let qx = x - I.x, qz = z - I.z;
      const rot = I.rot ?? 0, c = Math.cos(rot), s = Math.sin(rot);
      const rx = qx * c + qz * s, rz = -qx * s + qz * c;
      const asp = (I.rz ?? I.r) / I.r;
      qx = rx; qz = rz / asp;
      let d = (Math.hypot(qx, qz) - I.r) * Math.min(1, asp);
      const wob = I.wobble ?? 0;
      if (wob > 0) { const a = Math.atan2(qz, qx); d -= I.r * wob * (Math.sin(a * 3 + I.x * 0.37) * 0.6 + Math.sin(a * 7 + I.z * 0.23) * 0.4); }
      if (d < best) { best = d; shelf = I.shelf ?? Math.max(14, I.r * 0.45); }
    }
    _sd.sd = best; _sd.shelf = shelf; return _sd;
  }
  /** sea-bed depth below the mean level (m) */
  depthAt(x: number, z: number) { const s = this.shoreDist(x, z); return s.sd > 9e4 ? OPEN_DEPTH : bedDepth(s.sd, s.shelf); }
  /** water surface height (world y) at world (x, z), waves included */
  heightAt(x: number, z: number) { return this.level + this.swell.height(x, z, this.time, this.depthAt(x, z)); }
  /** unit surface normal at world (x, z) */
  normalAt(x: number, z: number, out = new THREE.Vector3()) { return this.swell.normal(x, z, this.time, this.depthAt(x, z), out); }
  /** horizontal surface-water velocity (wave orbital motion) at (x, z) */
  currentAt(x: number, z: number, out = new THREE.Vector2()) { return this.swell.velocity(x, z, this.time, this.depthAt(x, z), out); }
  /** surface compression at (x, z): 1 flat; a crest breaks (foam, spray) under breakAt */
  foldAt(x: number, z: number) { return this.swell.jacobian(x, z, this.time, this.depthAt(x, z)); }
  /** debug view: 0 off, 1 foam coverage (r whitecaps, g wakes / splashes / surf, b the final foam mask) */
  get debug() { return this.U.uDbg.value as number; }
  set debug(v: number) { this.U.uDbg.value = v; }
  /** the compression under which crests break now (rises with wind and storm), and the whitecap amount 0..1 */
  get breakAt() { return 0.64 + 0.09 * (this.U.uFoamK.value as number); }
  get whitecaps() { return this.U.uFoamK.value as number; }
  /** is world point p under the water surface */
  isUnder(p: THREE.Vector3) { return p.y < this.heightAt(p.x, p.z); }
  /**
   * Buoyancy over a set of world points (hull corners, keel samples...). Returns heights/depths per point, the mean
   * surface, mean normal, and a simple force + torque (each submerged point pushes up by its depth).
   */
  buoyancy(points: THREE.Vector3[], out?: BuoyancyResult): BuoyancyResult {
    const r = out ?? { heights: [], depths: [], submerged: 0, surface: 0, normal: new THREE.Vector3(), force: new THREE.Vector3(), torque: new THREE.Vector3(), center: new THREE.Vector3() };
    r.heights.length = points.length; r.depths.length = points.length;
    r.center.set(0, 0, 0); r.normal.set(0, 0, 0); r.force.set(0, 0, 0); r.torque.set(0, 0, 0);
    let sub = 0, surf = 0;
    for (const p of points) r.center.add(p);
    if (points.length) r.center.multiplyScalar(1 / points.length);
    for (let i = 0; i < points.length; i++) {
      const p = points[i], depth = this.depthAt(p.x, p.z);
      const h = this.level + this.swell.height(p.x, p.z, this.time, depth);
      r.heights[i] = h; r.depths[i] = h - p.y; surf += h;
      r.normal.add(this.swell.normal(p.x, p.z, this.time, depth, this._n));
      const d = Math.max(0, h - p.y);
      if (d > 0) {
        sub++;
        r.force.y += d;
        // torque = (p - c) x F, F = (0, d, 0)
        const rx = p.x - r.center.x, rz = p.z - r.center.z;
        r.torque.x += -rz * d; r.torque.z += rx * d;
      }
    }
    r.submerged = points.length ? sub / points.length : 0;
    r.surface = points.length ? surf / points.length : this.level;
    if (points.length) r.normal.normalize(); else r.normal.set(0, 1, 0);
    return r;
  }
  /** Kinematic pose for a hull riding the swell: centre height and pitch (bow up +) / roll (to starboard +) in radians. */
  hullPose(x: number, z: number, heading: number, length: number, beam: number, out?: HullPose): HullPose {
    const o = out ?? { y: 0, pitch: 0, roll: 0, normal: new THREE.Vector3() };
    const fx = Math.sin(heading), fz = Math.cos(heading), sx = fz, sz = -fx;
    const hl = length * 0.42, hb = beam * 0.45;
    const hb0 = this.heightAt(x + fx * hl, z + fz * hl), hs0 = this.heightAt(x - fx * hl, z - fz * hl);
    const hp = this.heightAt(x - sx * hb, z - sz * hb), hsb = this.heightAt(x + sx * hb, z + sz * hb);
    const hc = this.heightAt(x, z);
    o.y = (hb0 + hs0 + hp + hsb) * 0.18 + hc * 0.28;
    o.pitch = Math.atan2(hb0 - hs0, hl * 2);
    o.roll = Math.atan2(hp - hsb, hb * 2);
    this.normalAt(x, z, o.normal);
    return o;
  }

  // ------------------------------------------------------------------------------------------------ disturbances
  /**
   * A hull moving through the water this frame (call every frame per ship). pos: hull centre at the waterline,
   * dir: forward (xz used), width: beam (m), strength: 0..1 (speed / max speed), length: hull length (default 2.6 x beam).
   * Draws the Kelvin V (ridges, transverse waves, arm foam), hull contact foam and the churned, glassy trail, and (mask,
   * default true) clips the sea inside the hull's waterline plan so a crest never shows through the deck. Pass
   * mask false for things that are not hulls (a swimming beast).
   */
  addWake(pos: THREE.Vector3, dir: THREE.Vector3 | THREE.Vector2, width: number, strength: number, length?: number, mask = true) {
    const dx = (dir as THREE.Vector3).isVector3 ? (dir as THREE.Vector3).x : (dir as THREE.Vector2).x;
    const dz = (dir as THREE.Vector3).isVector3 ? (dir as THREE.Vector3).z : (dir as THREE.Vector2).y;
    const l = Math.hypot(dx, dz) || 1;
    const s = clamp(strength);
    const len = length ?? width * 2.6;
    if (this.ships.length < SHIP_MAX) this.ships.push({ x: pos.x, z: pos.z, dx: dx / l, dz: dz / l, w: width, s, l: len, m: mask });
    this.pendingWake.push(pos.x, pos.z, dx / l, dz / l, width, s, len);
  }
  private pendingWake: number[] = [];
  /** Something hit the water: expanding rings + a foam patch. size ~ metres (0.3 a bottle .. 4 a cannonball .. 10 a whale). */
  splash(pos: THREE.Vector3, size = 1) {
    if (this.splashes.length >= SPL_MAX) this.splashes.shift();
    this.splashes.push({ x: pos.x, z: pos.z, age: 0, size });
    this.wake.blob(pos.x, pos.z, 0, 1, size * 0.9, size * 0.9, Math.min(0.9, 0.35 + size * 0.18), 0.3);
  }
  /** Add foam at p (this frame): radius (m), amount (~0.02/frame keeps a ring round a bobbing barrel; 1 = a fresh patch). */
  foam(p: THREE.Vector3, radius: number, amount: number) { this.wake.blob(p.x, p.z, 0, 1, radius, radius, amount, amount * 0.3); }
  /** Make an object float: bobs on the swell, tilts with the surface, drifts with wind and waves. */
  float(obj: THREE.Object3D, o: FloaterOpts = {}) { const f = new Floater(obj, o); f.ocean = this; this.floaters.push(f); return f; }
  unfloat(f: Floater) { const i = this.floaters.indexOf(f); if (i >= 0) this.floaters.splice(i, 1); f.ocean = null; }

  // ------------------------------------------------------------------------------------------------ frame
  private applyWeather(dt: number, snap = false) {
    const k = snap ? 1 : 1 - Math.exp(-0.5 * dt);
    if (!snap) {
      this.wind.lerp(this.target.wind, k);
      this.storm += (this.target.storm - this.storm) * k;
      this.rain += (this.target.rain - this.rain) * (1 - Math.exp(-1.2 * dt));
    }
    const sw = this.swell, ws = this.wind.length();
    const swellH = 0.55 + ws * 0.035 + this.storm * 3.4;
    const windH = 0.12 + ws * 0.035 + this.storm * 1.4;
    const steep = clamp(0.25 + ws / 30 + this.storm * 0.55);
    const wdx = ws > 0.05 ? this.wind.x / ws : sw.windDir.x, wdz = ws > 0.05 ? this.wind.y / ws : sw.windDir.y;
    const changed = Math.abs(sw.swellH - swellH) > 1e-4 || Math.abs(sw.windH - windH) > 1e-4 || Math.abs(sw.steep - steep) > 1e-4 || Math.abs(sw.windDir.x - wdx) > 1e-4 || Math.abs(sw.windDir.y - wdz) > 1e-4;
    if (changed) { sw.swellH = swellH; sw.windH = windH; sw.steep = steep; sw.windDir.set(wdx, wdz); sw.sync(); }
    this.U.uWindK.value = clamp((ws - 2) / 16 + this.storm * 0.5);
    // whitecaps: a few from a fresh breeze (Beaufort 4, ~6 m/s), everywhere in a gale
    this.U.uFoamK.value = clamp(clamp((ws - 4.5) / 11) * 0.62 + this.storm * 0.6);
    (this.U.uWindDir.value as THREE.Vector2).set(wdx, wdz);
    this.U.uStorm.value = this.storm; this.U.uRain.value = this.rain;
    this.U.uSwash.value = 0.1 + ws * 0.006 + this.storm * 0.3;
    const wa = Math.atan2(wdz, wdx), rms = 0.05 + ws * 0.0038 + this.storm * 0.05;
    this.detail.setWind(wa, rms); this.detailF.setWind(wa, rms * 0.8);
  }

  update(dt: number, camera?: THREE.Camera) {
    this.time += dt;
    this.U.uTime.value = this.time;
    ENV.ocean = this;
    this.applyWeather(dt);
    this.U.uCubeOn.value = ENV.uSkyCube.value ? 1 : 0;
    this.U.uTexOn.value = this.bed.ready >= 2 ? 1 : 0;
    const cam = camera ?? engine.camera;
    if (cam) {
      cam.getWorldPosition(this._cam);
      cam.getWorldDirection(this._fwd);
      // grid centre: ahead of the camera where it looks at the sea (detail where the eye is), never far
      const h = Math.max(1, this._cam.y - this.level);
      const down = Math.max(0.05, -this._fwd.y);
      const ahead = Math.min(h / down, 60);
      const fl = Math.hypot(this._fwd.x, this._fwd.z) || 1;
      this.center.set(this._cam.x + (this._fwd.x / fl) * ahead * 0.7, this._cam.z + (this._fwd.z / fl) * ahead * 0.7);
      const far = (cam as THREE.PerspectiveCamera).far ?? 4000;
      this.U.uFar.value = far;
      // islands nearest the camera
      if (this.islandsDirty || this.islands.length > ISL_MAX) this.uploadIslands(this._cam.x, this._cam.z);
      // underwater?
      const surf = this.heightAt(this._cam.x, this._cam.z);
      const depthBelow = surf - this._cam.y;
      this.underwater = depthBelow > 0.02;
      ENV.underwater = this.underwater ? depthBelow : 0;
      this.applyUnderwater(depthBelow);
    }
    // ---- wakes: per-ship uniforms (Kelvin V) and foam / stir stamps into the trail map
    const S = this.U.uShips.value as THREE.Vector4[], SB = this.U.uShipsB.value as THREE.Vector4[];
    this.U.uShipN.value = this.ships.length;
    for (let i = 0; i < this.ships.length; i++) {
      const s = this.ships[i];
      S[i].set(s.x + s.dx * s.l * 0.5, s.z + s.dz * s.l * 0.5, s.dx, s.dz); SB[i].set(s.w * 0.5, s.s, s.l * (1.5 + s.s * 2.4), s.m ? s.l : 0);
    }
    this.ships.length = 0;
    const pw = this.pendingWake, fk = Math.min(dt, 0.1);
    for (let i = 0; i < pw.length; i += 7) {
      const x = pw[i], z = pw[i + 1], dx = pw[i + 2], dz = pw[i + 3], w = pw[i + 4], s = pw[i + 5], l = pw[i + 6];
      // rates per second (a point alongside a moving hull is stamped only while the hull passes it); the trail map
      // decays them, so a hull at rest keeps a thin ring and a hull under way leaves a fading lace of churned water
      this.wake.blob(x, z, dx, dz, w * 0.6, l * 0.52, (0.07 + s * 0.42) * fk, (0.12 + s * 0.9) * fk);           // hull contact
      this.wake.blob(x + dx * l * 0.42, z + dz * l * 0.42, dx, dz, w * 0.5, w * 0.4, s * 0.9 * fk, 0);          // bow wave
      this.wake.blob(x - dx * l * 0.52, z - dz * l * 0.52, dx, dz, w * 0.36, w * 0.6, s * 2.4 * fk, s * 2.0 * fk); // stern churn
    }
    pw.length = 0;
    // ---- splash rings (analytic in the shader)
    const SP = this.U.uSpl.value as THREE.Vector4[];
    let n = 0;
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const sp = this.splashes[i];
      sp.age += dt;
      const life = 2.4 + sp.size * 0.35;
      if (sp.age > life) { this.splashes.splice(i, 1); continue; }
      const k = sp.age / life;
      const rad = 0.25 + sp.age * (1.5 + sp.size * 0.8) * (1 - k * 0.35);
      const amp = (1 - k) * (1 - k) * Math.min(1.2, 0.45 + sp.size * 0.18);
      if (n < SPL_MAX) SP[n++].set(sp.x, sp.z, rad, amp);
    }
    this.U.uSplN.value = n;
    const r = engine.renderer;
    if (r) {
      if (!this.foamRT) { this.foamRT = makeFoamTexture(r); this.U.uFoamTex.value = this.foamRT.texture; }
      this.wake.update(r, dt, this.center.x, this.center.y); this.U.uWake.value = this.wake.texture;
      this.detail.update(r, this.time); this.detailF.update(r, this.time);
    }
    // ---- floaters
    for (let i = this.floaters.length - 1; i >= 0; i--) this.floaters[i].update(dt);
  }

  private uploadIslands(cx: number, cz: number) {
    this.islandsDirty = false;
    let list = this.islands;
    if (list.length > ISL_MAX) list = list.slice().sort((a, b) => (Math.hypot(a.x - cx, a.z - cz) - a.r) - (Math.hypot(b.x - cx, b.z - cz) - b.r)).slice(0, ISL_MAX);
    const A = this.U.uIsl.value as THREE.Vector4[], B = this.U.uIslB.value as THREE.Vector4[], F = this.U.uIslF.value as THREE.Vector4[];
    list.forEach((I, i) => {
      const rot = I.rot ?? 0;
      A[i].set(I.x, I.z, I.r, I.shelf ?? Math.max(14, I.r * 0.45));
      B[i].set((I.rz ?? I.r) / I.r, Math.cos(rot), Math.sin(rot), I.wobble ?? 0);
      const f = I.field && I.field.n === FIELD_N ? I.field : null;
      if (f) { F[i].set(f.x0, f.z0, f.size, i); if (this.tileOwner[i] !== f) this.packTile(i, f); } else F[i].set(0, 0, 1, -1);
    });
    this.U.uIslN.value = list.length;
  }

  /** copy a shore field into atlas tile i (half floats, converted once per field) */
  private packTile(i: number, f: ShoreField) {
    this.tileOwner[i] = f;
    if (!f.half) { f.half = new Uint16Array(f.sd.length); for (let q = 0; q < f.sd.length; q++) f.half[q] = THREE.DataUtils.toHalfFloat(Math.max(-6e4, Math.min(6e4, f.sd[q]))); }
    const data = this.shoreTex.image.data as Uint16Array, tx = (i % 4) * FIELD_N, ty = Math.floor(i / 4) * FIELD_N;
    for (let j = 0; j < FIELD_N; j++) data.set(f.half.subarray(j * FIELD_N, (j + 1) * FIELD_N), (ty + j) * ATLAS_N + tx);
    this.shoreTex.needsUpdate = true;
  }

  private applyUnderwater(depthBelow: number) {
    const on = depthBelow > 0.02;
    this.under.visible = on;
    const fog = this.scene.fog as THREE.FogExp2 | THREE.Fog | null;
    if (on) {
      this.underU.uK.value = clamp(0.6 + depthBelow * 0.05, 0, 0.85);
      this.underU.uDepth.value = depthBelow; this.underU.uTime.value = this.time;
      const cv = engine.renderer.domElement; this.underU.uAsp.value = cv.width / Math.max(1, cv.height);
      // the water's colour at a distance (fog, and the sky dome's horizon below the sea, so the two meet seamlessly)
      ENV.uUnderCol.value.set(0x0b3a48).multiplyScalar((0.4 + ENV.uDay.value * 0.6) * Math.exp(-depthBelow * 0.02));
      if (fog) {
        if (!this.savedFog) this.savedFog = { color: fog.color.clone(), density: (fog as THREE.FogExp2).density ?? 0, near: (fog as THREE.Fog).near ?? 0, far: (fog as THREE.Fog).far ?? 0 };
        fog.color.copy(ENV.uUnderCol.value);
        if ((fog as THREE.FogExp2).isFogExp2) (fog as THREE.FogExp2).density = 0.045 + depthBelow * 0.002;
        else { (fog as THREE.Fog).near = 0.5; (fog as THREE.Fog).far = 28; }
      }
    } else if (this.savedFog && fog) {
      fog.color.copy(this.savedFog.color);
      if ((fog as THREE.FogExp2).isFogExp2) (fog as THREE.FogExp2).density = this.savedFog.density; else { (fog as THREE.Fog).near = this.savedFog.near; (fog as THREE.Fog).far = this.savedFog.far; }
      this.savedFog = null;
    }
  }

  dispose() {
    this.mesh.removeFromParent(); this.under.removeFromParent();
    this.mesh.geometry.dispose(); this.material.dispose(); this.under.geometry.dispose(); (this.under.material as THREE.Material).dispose();
    this.wake.dispose(); this.detail.dispose(); this.detailF.dispose(); this.mirror.dispose(); this.foamRT?.dispose();
    if (ENV.ocean === this) ENV.ocean = null;
  }
}
const _sd = { sd: 0, shelf: 20 };

// ================================================================================================ floaters
export interface FloaterOpts {
  /** body radius (m): bigger things ride the long swell, ignore the chop */
  radius?: number;
  /** how deep it sits (m below the surface at rest; negative = sits on top) */
  draft?: number;
  /** horizontal water drag (1/s) */
  drag?: number;
  /** how much the wind pushes it (0..1) */
  windage?: number;
  /** how much it tilts with the surface 0..1 */
  tilt?: number;
  /** random slow spin (rad/s) */
  spin?: number;
  /** foam ring where it meets the water (0 none .. 1 default .. 2 a lot) */
  foam?: number;
}
/** A barrel, crate, plank, gull...: bobs on the swell, tilts with the surface, drifts with the wind and the waves. */
export class Floater {
  ocean: Ocean | null = null;
  readonly vel = new THREE.Vector3();
  radius: number; draft: number; drag: number; windage: number; tilt: number; spin: number; foamK: number;
  private yaw = Math.random() * Math.PI * 2;
  private q = new THREE.Quaternion(); private n = new THREE.Vector3(); private c = new THREE.Vector2();
  private yq = new THREE.Quaternion();
  constructor(readonly obj: THREE.Object3D, o: FloaterOpts = {}) {
    this.radius = o.radius ?? 0.5; this.draft = o.draft ?? this.radius * 0.35; this.drag = o.drag ?? 0.9;
    this.windage = o.windage ?? 0.03; this.tilt = o.tilt ?? 0.8; this.spin = o.spin ?? (Math.random() - 0.5) * 0.3;
    this.foamK = o.foam ?? 1;
  }
  update(dt: number) {
    const oc = this.ocean; if (!oc || dt <= 0) return;
    const p = this.obj.position;
    const surf = oc.heightAt(p.x, p.z);
    // vertical: spring to the surface (bobbing overshoot), heavier damping when under
    const goal = surf - this.draft;
    const k = 14 / (0.6 + this.radius), damping = 3.2;
    this.vel.y += ((goal - p.y) * k - this.vel.y * damping) * dt;
    if (p.y > surf + 0.2) this.vel.y -= 9.81 * dt; // falling in from above
    // horizontal: carried by the wave orbits, pushed by the wind, slowed by the water
    oc.currentAt(p.x, p.z, this.c);
    const w = ENV.uWind.value;
    const tx = this.c.x * 0.6 + w.x * this.windage, tz = this.c.y * 0.6 + w.y * this.windage;
    const dk = 1 - Math.exp(-this.drag * dt);
    this.vel.x += (tx - this.vel.x) * dk; this.vel.z += (tz - this.vel.z) * dk;
    p.addScaledVector(this.vel, dt);
    // tilt with the surface, slow spin
    this.yaw += this.spin * dt;
    oc.normalAt(p.x, p.z, this.n).lerp(_up, 1 - this.tilt).normalize();
    this.q.setFromUnitVectors(_up, this.n);
    this.yq.setFromAxisAngle(_up, this.yaw);
    this.obj.quaternion.copy(this.q).multiply(this.yq);
    // a ring of foam where it meets the water: more while it bobs hard or drifts fast
    if (this.foamK > 0 && Math.abs(p.y - goal) < this.radius * 1.5) {
      const stir = 0.1 + Math.min(2, Math.abs(this.vel.y) * 1.6 + Math.hypot(this.vel.x, this.vel.z) * 0.6);
      oc.foam(p, this.radius * 1.35, stir * this.foamK * Math.min(dt, 0.1) * 0.12);
    }
  }
  remove() { this.ocean?.unfloat(this); }
}
const _up = new THREE.Vector3(0, 1, 0);

/** Create the sea in `scene`. Call ocean.update(dt, camera) every frame (after sky.update). */
export function createOcean(scene: THREE.Scene, o: OceanOpts = {}) { return new Ocean(scene, o); }
