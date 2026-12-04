// THE SEA (the Wide Brine). One draw call: a camera-following radial-LOD grid displaced by a Gerstner swell that the
// CPU evaluates identically (heightAt / normalAt / buoyancy / Floater), cel-shaded in hand-picked ramp steps:
//  - depth bands from the islands' distance field (deep navy -> blue -> teal -> turquoise -> aqua over sand), the seabed
//    (sand ripples + drawn caustic nets) visible through the shallows, facets one step lighter/darker by the light;
//  - stepped Fresnel reflection of the painted sky, subsurface glow through backlit crests, hard toon sun/moon glints
//    (pixel sparkles + a banded sun road), cel shadows from the key light;
//  - foam: whitecaps where crests fold (Gerstner Jacobian, grows with wind/storm), wind streaks in a gale, animated
//    shoreline bands + lace round every island, wake trails (a ping-pong trail map fed by addWake, plus analytic Kelvin
//    arms off each hull), splash rings (ocean.splash), raindrop rings;
//  - seen from below: Snell's window + an underwater tint/fog overlay.
// Features near the camera are drawn on a world texel grid so the water sits with the crunchy pixel-art props.
//
//   const ocean = createOcean(scene);
//   ocean.setIslands([{ x: 0, z: 0, r: 55 }]);
//   ocean.setWeather({ wind: new THREE.Vector2(8, 3), storm: 0, rain: 0 });
//   each frame: ship code -> ocean.addWake(sternPos, forwardDir, beam, speed01); then ocean.update(dt, camera);
//   ocean.heightAt(x, z), ocean.normalAt(x, z, out), ocean.buoyancy(points), ocean.float(barrel)
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { engine } from '../core/engine';
import { ENV } from './sky';
import { clamp, damp } from '../core/util';

// ================================================================================================ waves
export const WAVE_N = 8;
const G = 9.81;
/** long swell (from the region's prevailing direction) + wind sea (round the compass, weighted toward the wind) */
const SWELL_L = [66, 44, 30];
const WIND_L = [19, 12.5, 8.2, 5.4, 3.6];
const SWELL_A = [0, 0.33, -0.42];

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
    uSwellH: { value: 0.7 },
  };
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
    }
    this.windDir.copy(this.main);
    this.sync();
  }
  /** rewrite amplitudes / steepness / uniforms (after swellH, windH, steep or windDir change) */
  sync() {
    let sS = 0, sW = 0;
    const wa = Math.atan2(this.windDir.y, this.windDir.x);
    const wg = new Float32Array(WAVE_N);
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
/** An island as the sea sees it: a shoreline circle (or ellipse) and the shallow shelf round it. */
export interface Island {
  x: number; z: number;
  /** shoreline radius (m) */
  r: number;
  /** ellipse: radius along local z (default r) and rotation (rad) */
  rz?: number; rot?: number;
  /** width of the shallow sandy shelf (m), default max(14, r * 0.45) */
  shelf?: number;
  /** organic shoreline wobble 0..0.15 (keep 0 when the terrain is an exact circle) */
  wobble?: number;
}
export const ISL_MAX = 16;
/** depth of the sea bed below the mean level for signed shore distance sd (m, + over water) */
export function bedDepth(sd: number, shelf: number) {
  if (sd <= 0) return 0;
  const u = Math.min(sd / shelf, 1);
  const ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  return 4 * Math.pow(u, 1.25) + 30 * ss(shelf, shelf * 3, sd) + 90 * ss(shelf * 3, shelf * 9, sd);
}
export const OPEN_DEPTH = 124;

// ================================================================================================ GLSL
const COMMON = /* glsl */`
#define WAVE_N ${WAVE_N}
uniform vec4 uWv[WAVE_N];
uniform vec4 uWq[WAVE_N];
uniform float uTime, uLevel, uSwellH;
uniform vec4 uIsl[${ISL_MAX}];
uniform vec4 uIslB[${ISL_MAX}];
uniform int uIslN;
float shoalK(float depth, float L) { float t = clamp(depth / (L * 0.25), 0.0, 1.0); return 0.15 + 0.85 * t * t * (3.0 - 2.0 * t); }
float islandSD(vec2 p, out float shelf) {
  float best = 1e5; shelf = 20.0;
  for (int i = 0; i < ${ISL_MAX}; i++) {
    if (i >= uIslN) break;
    vec4 I = uIsl[i], B = uIslB[i];
    vec2 q = p - I.xy;
    q = vec2(q.x * B.y + q.y * B.z, -q.x * B.z + q.y * B.y);
    q.y /= B.x;
    float d = (length(q) - I.z) * min(1.0, B.x);
    if (B.w > 0.0) { float a = atan(q.y, q.x); d -= I.z * B.w * (sin(a * 3.0 + I.x * 0.37) * 0.6 + sin(a * 7.0 + I.y * 0.23) * 0.4); }
    if (d < best) { best = d; shelf = I.w; }
  }
  return best;
}
float bedDepth(float sd, float shelf) {
  if (sd <= 0.0) return 0.0;
  float u = min(sd / shelf, 1.0);
  return 4.0 * pow(u, 1.25) + 30.0 * smoothstep(shelf, shelf * 3.0, sd) + 90.0 * smoothstep(shelf * 3.0, shelf * 9.0, sd);
}
float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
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
  vec3 wp = vec3(rest.x, uLevel, rest.y) + d;
  vWp = wp; vRest = rest; vSD = sd; vShelf = shelf; vWaveY = d.y;
  vec4 worldPosition = vec4(wp, 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;

const SHIP_MAX = 8;
const OCEAN_FS = /* glsl */`
${COMMON}
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform sampler2D uWake; uniform vec2 uWakeC; uniform float uWakeSpan;
uniform vec4 uShips[${SHIP_MAX}]; uniform vec4 uShipsB[${SHIP_MAX}]; uniform int uShipN;
uniform vec3 uLightDir, uGlintDir, uGlintCol, uKeyCol;
uniform vec3 uSkyZen, uSkyHi, uSkyMid, uSkyLow, uSkyHor, uCloudLit, uSeaTint;
uniform float uSeaDesat, uDay, uWindK, uStorm, uRain, uFar, uTex, uLightning;
uniform vec2 uWindDir;
uniform vec3 uRamp[7];
uniform vec3 uSand, uSandDark, uFoamLit, uFoamShade, uFoamEdge, uSss;
varying vec3 vWp; varying vec2 vRest; varying float vSD; varying float vShelf; varying float vWaveY;

vec3 ramp(float k) { return uRamp[int(clamp(floor(k + 0.5), 0.0, 6.0))]; }
/** the painted sky in a direction (banded), what the surface mirrors */
vec3 skyCol(vec3 d) {
  float e = clamp(d.y, 0.0, 1.0);
  vec3 c = e < 0.035 ? uSkyHor : e < 0.1 ? uSkyLow : e < 0.3 ? uSkyHi : uSkyZen;
  // a hint of the clouds: soft blots of cloud colour in the reflection
  vec2 cp = d.xz / (e + 0.15) * 0.9 + uWindDir * uTime * 0.002;
  float cl = vn(cp * 1.3) * 0.65 + vn(cp * 3.1 + 7.1) * 0.35;
  return mix(c, uCloudLit, step(0.7, cl) * 0.55 * step(0.03, e));
}
/** drawn caustic nets: edges of slowly drifting cells, two layers */
float causticNet(vec2 q, float t) {
  float best = 0.0;
  for (int l = 0; l < 2; l++) {
    vec2 s = q * (l == 0 ? 0.6 : 0.95) + float(l) * 17.3;
    vec2 i = floor(s), f = fract(s);
    float d1 = 9.0, d2 = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)), o = vec2(h2(i + g), h2(i + g + 3.7));
      o = 0.5 + 0.38 * sin(t * (0.55 + float(l) * 0.25) + o * 6.2832);
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    best = max(best, 1.0 - smoothstep(0.04, 0.1, d2 - d1));
  }
  return best;
}
/** a drawn ring's radius: an octagon, never a perfect circle */
float octR(vec2 v) { v = abs(v); return max(max(v.x, v.y), (v.x + v.y) * 0.7071); }
float glintAt(vec2 q, vec3 N, vec3 V, vec3 Lg, float rough) {
  float tq = floor(uTime * 5.0 + h2(q) * 11.0);
  vec2 j = vec2(h2(q + tq * 1.7), h2(q * 1.3 + 4.1 + tq * 2.3)) - 0.5;
  vec3 Ng = normalize(N + vec3(j.x, 0.0, j.y) * rough);
  float s = dot(reflect(-V, Ng), Lg);
  return step(0.9935, s) + step(0.9984, s);
}
vec3 desat(vec3 c, float k) { float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); return mix(c, vec3(l), k); }

void main() {
  vec2 p = vRest;
  float dist = distance(cameraPosition, vWp);
  vec3 V = (cameraPosition - vWp) / max(dist, 1e-3);
  float fw = length(fwidth(p));
  // the pixel grid features are drawn on (rides the swell: rest frame)
  vec2 px = floor(p * uTex);
  vec2 pq = (px + 0.5) / uTex;
  // ---- islands: exact distance near the shore, interpolated far out
  float shelf = vShelf, sd = vSD;
  if (sd < 90.0) sd = islandSD(p, shelf);
  float depth = bedDepth(sd, shelf);
  // ---- swell normal and the surface's compression (Jacobian: < 1 where crests gather)
  vec3 N = vec3(0.0, 1.0, 0.0);
  // the cel bands follow the long swell (its crests run in long broken lines; the wind sea only wiggles their edges,
  // so crossing trains never stamp an egg-crate of blobs): hb its height, aS its amplitude, Nbxz its slope
  vec2 Nbxz = vec2(0.0);
  float hb = 0.0, aS = 1e-3;
  float jxx = 1.0, jzz = 1.0, jxz = 0.0;
  for (int i = 0; i < WAVE_N; i++) {
    vec4 a = uWv[i], b = uWq[i];
    float A = a.w * shoalK(depth, b.w) * (1.0 - smoothstep(b.w * 0.1, b.w * 0.25, fw));
    if (i < 3) aS += a.w;
    if (A < 1e-5) continue;
    float th = a.z * dot(a.xy, p) - b.x * uTime + b.y, s = sin(th), c = cos(th), kA = a.z * A;
    N.xz -= a.xy * kA * c;
    if (i < 3) { Nbxz -= a.xy * kA * c; hb += A * s; }
    else if (b.w > 7.0) hb += A * s * 0.3;
    float qs = b.z * kA * s;
    N.y -= qs;
    jxx -= qs * a.x * a.x; jzz -= qs * a.y * a.y; jxz -= qs * a.x * a.y;
  }
  float J = jxx * jzz - jxz * jxz;
  // ---- wind ripples near the eye: three short trains round the wind, fronts bent by a slow warp
  float near = 1.0 - smoothstep(0.04, 0.3, fw);
  vec2 wd = normalize(uWindDir + vec2(1e-4, 0.0));
  if (near > 0.01) {
    vec2 wq = p + (vec2(vn(p * 0.13), vn(p * 0.13 + 5.3)) - 0.5) * 5.0;
    vec2 chop = vec2(0.0);
    for (int i = 0; i < 3; i++) {
      float fi = float(i), an = (fi - 1.0) * 0.62 + 0.15 * sin(fi * 7.1);
      vec2 dd = vec2(wd.x * cos(an) - wd.y * sin(an), wd.x * sin(an) + wd.y * cos(an));
      float kk = 6.2832 / (1.1 + fi * 0.6), ph = dot(wq, dd) * kk - uTime * sqrt(9.81 * kk) * 0.7 + fi * 2.1;
      chop += dd * cos(ph) * (0.45 + 0.55 * vn(p * 0.31 + fi * 3.0)) / (1.0 + fi * 0.4);
    }
    N.xz -= chop * (0.06 + uWindK * 0.16) * near;
  }
  N = normalize(N);
  bool under = !gl_FrontFacing;
  vec3 Lk = normalize(uLightDir), Lg = normalize(uGlintDir);
  float t = uTime;
  vec3 col;
  if (!under) {
    float shadow = getShadowMask();
    // ---- the water body: a ramp step from the depth (contours follow the islands), one step up/down by the facet
    float kc = mix(1.85, 6.25, exp(-depth * 0.085));
    kc += (vn(pq * 0.08) - 0.5) * 0.35 * step(depth, 40.0);
    // facets: big-wave faces turned toward the light one step up, turned away one step down (the same count of bands
    // whatever the sun's height: the slope along the light's bearing, not N.L)
    vec2 lb = normalize(Lk.xz + vec2(1e-4, 0.0));
    float sl = dot(Nbxz, lb);
    float crest = hb / aS;
    float facet = crest * 1.25 + sl * 12.0 + (vn(pq * 0.045 + 3.1) - 0.5) * 0.55;
    float k = kc + (facet > 0.42 ? 1.0 : facet < -0.5 ? -1.0 : 0.0);
    // cast shadows: a step darker under a high sun, fading out as it sets (no mile-long mast shadows at dusk)
    k -= (1.0 - shadow) * smoothstep(0.1, 0.38, Lk.y);
    col = ramp(k);
    // ---- the bed showing through the shallows: sand, ripple marks, drawn caustic nets
    float T = exp(-depth * 0.32);
    float Tq = T > 0.78 ? 0.82 : T > 0.5 ? 0.58 : T > 0.24 ? 0.3 : T > 0.08 ? 0.1 : 0.0;
    if (Tq > 0.0) {
      vec2 bp = pq + N.xz * min(depth, 3.0) * 0.6;
      float rr = fract(sd * 0.85 + vn(bp * 0.3) * 2.6);
      vec3 bed = rr < 0.2 ? uSandDark : uSand;
      float cn = causticNet(bp * 0.9, t * 1.1);
      bed *= 1.0 + (cn > 0.6 ? 0.5 : cn > 0.25 ? 0.18 : 0.0) * shadow * min(1.0, depth * 1.6);
      bed *= mix(vec3(1.0), vec3(0.45, 0.88, 1.0), smoothstep(0.2, 3.0, depth));
      col = mix(col, bed, Tq);
    }
    // ---- the sky mirrored, in steps, more of it toward the horizon
    vec3 Nr = normalize(mix(normalize(vec3(Nbxz.x, 1.0, Nbxz.y)), N, 0.35));
    vec3 R = reflect(-V, Nr); R.y = abs(R.y);
    float F = pow(1.0 - max(dot(Nr, V), 0.0), 5.0);
    float Fn = F + crest * 0.05 + (vn(pq * vec2(0.09, 0.35) + 1.7) - 0.5) * 0.08;
    float Fq = Fn > 0.45 ? 0.72 : Fn > 0.2 ? 0.42 : Fn > 0.07 ? 0.18 : 0.0;
    col = mix(col, skyCol(R), Fq);
    // ---- light through the backlit crests (turquoise glow on the wave tops facing away from the sun)
    float hk = clamp(vWaveY / max(0.05, uSwellH * 0.5) * 0.5 + 0.5, 0.0, 1.0);
    float sss = pow(clamp(dot(V, -normalize(vec3(Lg.x, 0.0, Lg.z) + N * 0.35)), 0.0, 1.0), 2.5) * hk * hk * smoothstep(1.5, 6.0, depth) * uDay;
    if (sss > 0.22) col = mix(col, uSss, sss > 0.5 ? 0.55 : 0.32);
    // ---- foam, drawn
    float foam = 0.0;
    float wnoise = vn(pq * 0.9 + wd * t * 0.35) * 0.6 + vn(pq * 2.7 - t * 0.2) * 0.4;
    // whitecaps: crests folding in the wind (dashes along the crest lines)
    float thr = mix(0.5, 0.92, clamp(uWindK * 0.85 + uStorm * 0.4, 0.0, 1.0));
    float capF = smoothstep(thr, thr - 0.1, J + (wnoise - 0.5) * 0.42) * step(2.5, depth);
    foam = max(foam, capF);
    // a gale tears the foam into long streaks down the wind
    if (uStorm > 0.25) {
      vec2 sq = vec2(dot(pq, wd) * 0.12 - t * 0.6, dot(pq, vec2(-wd.y, wd.x)) * 1.6);
      float st = vn(sq + vec2(vn(sq * 0.3) * 2.0, 0.0));
      foam = max(foam, step(0.82 - (uStorm - 0.25) * 0.22, st) * 0.7 * step(2.0, depth) * step(0.75, J + 0.3));
    }
    // the shore: lines of surf rolling in along the island contours, lace where the water runs thin
    if (sd < 18.0) {
      float ph = sd / 3.3 + t * (0.22 + uWindK * 0.1) + vn(pq * 0.11 + 11.0) * 1.3;
      float band = fract(ph), id = floor(ph);
      float lineOn = step(0.33, vn(vec2(pq.x * 0.31 + id * 7.3, pq.y * 0.31 - id * 3.1)));
      float zone = smoothstep(15.0, 4.0, sd) * smoothstep(-1.0, 0.3, sd);
      float crestL = (1.0 - smoothstep(0.0, 0.07, band)) * lineOn;
      float trail = smoothstep(0.38, 0.0, band) * lineOn * step(0.55 - band * 0.6, wnoise);
      if (band > 0.86 && zone > 0.3) col = ramp(k - 1.0);
      foam = max(foam, max(crestL, trail * 0.75) * zone);
      float lace = smoothstep(1.8, 0.2, sd) * step(0.58, vn(pq * 2.4 + vec2(t * 0.3, 0.0)) * 0.5 + vn(pq * 5.1 - t * 0.2) * 0.5);
      foam = max(foam, max(lace * 0.8, smoothstep(0.5, -0.4, sd)));
    }
    // ---- wakes: trail map (churn + a bright edge line round the trail) and rings
    vec2 wuv = (pq - uWakeC) / uWakeSpan + 0.5;
    if (wuv.x > 0.0 && wuv.y > 0.0 && wuv.x < 1.0 && wuv.y < 1.0) {
      vec4 wk = texture2D(uWake, wuv);
      float edgeFade = smoothstep(0.0, 0.06, min(min(wuv.x, wuv.y), min(1.0 - wuv.x, 1.0 - wuv.y)));
      float wf = wk.r * edgeFade;
      float wn2 = vn(pq * 1.6 - wd * t * 0.25 + 3.0);
      float churn = step(1.0, wf * (0.3 + wnoise * 0.45 + wn2 * 0.6));
      float lace = step(0.78, wnoise * 0.5 + wn2 * 0.55 + min(wf, 1.0) * 0.35) * step(0.25, wf);
      float rim = (1.0 - smoothstep(0.0, 0.045, abs(wf - 0.13))) * step(0.42, wn2);
      foam = max(foam, max(churn, max(lace * 0.66, rim * 0.52)));
      float ring = wk.g * edgeFade;
      if (ring > 0.35) foam = max(foam, 0.8);
      else if (ring > 0.12) col = ramp(k + 1.0);
      else if (ring < -0.12) col = ramp(k - 1.0);
      // stirred water reads a little lighter
      if (wk.b * edgeFade > 0.18 && foam < 0.5) col = ramp(k + 1.0);
    }
    // ---- Kelvin arms off each hull (crisp V near the ships)
    for (int i = 0; i < ${SHIP_MAX}; i++) {
      if (i >= uShipN) break;
      vec4 s = uShips[i], sb = uShipsB[i];
      vec2 q = pq - s.xy;
      float along = -dot(q, s.zw);
      float across = dot(q, vec2(-s.w, s.z));
      float Lw = sb.z;
      if (along < -sb.x || along > Lw || abs(across) > Lw * 0.45 + sb.x) continue;
      float a2 = max(along, 0.0);
      float arm = abs(across) - (sb.x * 0.55 + a2 * 0.34);
      float u = a2 / Lw;
      float wdh = 0.32 + a2 * 0.03;
      float fade = (1.0 - u) * sb.y;
      float dn = vn(vec2(a2 * 0.5 - t * 1.4, across * 0.35 + float(i) * 13.0)) * 0.7 + wnoise * 0.3;
      float dash = step(0.3 + u * 0.4, dn);
      float line = (1.0 - smoothstep(wdh * 0.45, wdh, abs(arm))) * dash;
      float inner = (1.0 - smoothstep(wdh * 0.4, wdh, abs(arm + 0.8 + a2 * 0.06))) * step(0.45, dn);
      if (line > 0.3 && fade > 0.12) foam = max(foam, fade > 0.5 ? 0.8 : fade > 0.25 ? 0.64 : 0.5);
      else if (inner > 0.3 && fade > 0.2 && foam < 0.4) col = ramp(k + 1.0);
    }
    // ---- rain: rings popping everywhere
    if (uRain > 0.01 && fw < 0.6) {
      vec2 q = p * 1.5, ci = floor(q), f = fract(q) - 0.5 - (vec2(h2(ci), h2(ci + 5.3)) - 0.5) * 0.5;
      float tc = t * 1.5 + h2(ci + 2.7), rph = fract(tc);
      float rg = (1.0 - step(0.05, abs(octR(f) - rph * 0.38))) * step(h2(ci + floor(tc) * 1.3), uRain) * step(rph, 0.8);
      if (rg > 0.5) col = rph < 0.4 ? mix(col, uFoamShade, 0.7) : ramp(k - 1.0);
      col *= 1.0 - uRain * 0.06;
    }
    // ---- the foam in three tones: edge, shade, lit top
    if (foam > 0.45) {
      float lit = dot(N, Lk) * 0.5 + 0.5;
      vec3 fc = foam > 0.72 ? (lit > 0.5 && shadow > 0.5 ? uFoamLit : uFoamShade) : foam > 0.58 ? uFoamShade : uFoamEdge;
      col = fc * mix(0.5, 0.8, shadow); // lit foam stays under the bloom threshold: drawn white, never glowing
    }
    // ---- the sun (moon) on the water: pixel sparkles (the big ones drawn as a plus) and a banded sun road
    if (foam < 0.45) {
      float sunUp = smoothstep(-0.02, 0.08, Lg.y);
      float rough = 0.12 + uWindK * 0.12;
      vec3 Rf = reflect(-V, N);
      float spec = max(dot(Rf, Lg), 0.0);
      float road = pow(spec, mix(220.0, 90.0, uWindK));
      float glint = 0.0;
      if (fw < 0.45) {
        float gC = glintAt(px, N, V, Lg, rough);
        float gN = max(max(glintAt(px + vec2(1.0, 0.0), N, V, Lg, rough), glintAt(px - vec2(1.0, 0.0), N, V, Lg, rough)),
                       max(glintAt(px + vec2(0.0, 1.0), N, V, Lg, rough), glintAt(px - vec2(0.0, 1.0), N, V, Lg, rough)));
        glint = gC > 1.5 ? 1.0 : gC > 0.5 ? 0.7 : gN > 1.5 ? 0.45 : 0.0;
        glint *= 1.0 - smoothstep(0.2, 0.45, fw);
      }
      float sk = shadow * sunUp;
      if (road > 0.22) col = mix(col, col * 0.75 + uGlintCol * 0.07, (road > 0.55 ? 0.85 : 0.5) * sk);
      float spark = road > 0.55 ? step(0.95, h2(px + floor(t * 4.0 + h2(px) * 3.0))) * (fw < 0.45 ? 1.0 : 0.0) : 0.0;
      if (glint > 0.0) col = mix(col, uGlintCol, min(1.0, glint * sk));
      else if (spark > 0.0) col = mix(col, uGlintCol * 0.4, 0.8 * sk);
    }
    // ---- palette mood (time of day / storm) and lightning
    col = desat(col * uSeaTint, uSeaDesat);
    col += vec3(0.5, 0.55, 0.7) * uLightning * 0.5;
  } else {
    // ---- seen from below: Snell's window, total internal reflection outside it
    vec3 Tr = refract(-V, -N, 1.333);
    if (dot(Tr, Tr) < 0.5) {
      col = ramp(1.0 + floor(vn(p * 0.6 + t * 0.2) * 2.0));
      col *= 0.7;
    } else {
      col = mix(skyCol(Tr), ramp(5.0), 0.35);
      if (max(dot(Tr, Lg), 0.0) > 0.992) col = uGlintCol;
      float ring = 1.0 - smoothstep(0.0, 0.05, abs(dot(Tr, vec3(0.0, 1.0, 0.0)) - 0.25));
      col = mix(col, ramp(6.0), ring * 0.4);
    }
    col *= uSeaTint;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
  // the far edge sinks into the horizon colour (whatever the camera's far plane)
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uSkyHor, smoothstep(uFar * 0.55, uFar * 0.93, dist));
}`;

// ================================================================================================ wake trail map
const SIM_FS = /* glsl */`
uniform sampler2D uPrev; uniform vec2 uShift, uTexel; uniform float uDt;
varying vec2 vUv;
void main() {
  vec2 uv = vUv + uShift;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0); return; }
  vec4 c = texture2D(uPrev, uv);
  vec4 n = texture2D(uPrev, uv + vec2(uTexel.x, 0.0)) + texture2D(uPrev, uv - vec2(uTexel.x, 0.0)) + texture2D(uPrev, uv + vec2(0.0, uTexel.y)) + texture2D(uPrev, uv - vec2(0.0, uTexel.y));
  float kd = min(1.0, uDt * 3.0);
  float f = mix(c.r, n.r * 0.25, kd);
  f = max(0.0, f - uDt * (0.035 + f * 0.1));
  float s = mix(c.b, n.b * 0.25, kd);
  s = max(0.0, s - uDt * 0.03);
  gl_FragColor = vec4(min(f, 1.6), 0.0, min(s, 1.0), 1.0);
}`;
const STAMP_VS = /* glsl */`
attribute vec4 aA;  // x, z, dir.x, dir.z
attribute vec4 aB;  // half width, half length, amount, kind (0 blob, 1 ring)
attribute vec4 aR;  // ring: radius, width, amp
uniform vec2 uC; uniform float uSpan;
varying vec2 vQ; varying vec4 vB; varying vec4 vR;
void main() {
  vec2 fwd = aA.zw;
  vec2 sid = vec2(-fwd.y, fwd.x);
  vec2 ext = aB.xy;
  if (aB.w > 0.5) ext = vec2(aR.x + aR.y * 2.0);
  vec2 q = position.xy * 2.0 * ext;
  vec2 wp = aA.xy + sid * q.x + fwd * q.y;
  vQ = q; vB = aB; vR = aR;
  gl_Position = vec4((wp - uC) / (uSpan * 0.5), 0.0, 1.0);
}`;
const STAMP_FS = /* glsl */`
varying vec2 vQ; varying vec4 vB; varying vec4 vR;
void main() {
  if (vB.w > 0.5) {
    float d = length(vQ), x = d - vR.x;
    float h = cos(x * 6.2832 / max(vR.y * 2.0, 0.2)) * exp(-pow(x / max(vR.y, 0.1), 2.0)) * vR.z;
    gl_FragColor = vec4(0.0, h, 0.0, 0.0);
  } else {
    float e = length(vQ / max(vB.xy, vec2(0.01)));
    float a = 1.0 - smoothstep(0.55, 1.0, e);
    gl_FragColor = vec4(a * vB.z, 0.0, a * vB.z * 0.6, 0.0);
  }
}`;
const STAMP_MAX = 128;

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
  private aA: THREE.InstancedBufferAttribute; private aB: THREE.InstancedBufferAttribute; private aR: THREE.InstancedBufferAttribute;
  private stampU: Record<string, THREE.IUniform>;
  n = 0;
  constructor(readonly size = 512, readonly span = 240) {
    const mk = () => new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
    this.rt = [mk(), mk()];
    this.simU = { uPrev: { value: null }, uShift: { value: new THREE.Vector2() }, uTexel: { value: new THREE.Vector2(1 / size, 1 / size) }, uDt: { value: 0 } };
    this.sim = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.simU, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: SIM_FS, depthTest: false, depthWrite: false }));
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1);
    g.index = q.index; g.setAttribute('position', q.attributes.position);
    const mk2 = () => new THREE.InstancedBufferAttribute(new Float32Array(STAMP_MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aA = mk2(); this.aB = mk2(); this.aR = mk2();
    g.setAttribute('aA', this.aA); g.setAttribute('aB', this.aB); g.setAttribute('aR', this.aR);
    g.instanceCount = 0; this.geo = g;
    this.stampU = { uC: { value: this.center }, uSpan: { value: span } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.stampU, vertexShader: STAMP_VS, fragmentShader: STAMP_FS, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, transparent: true,
    });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
    this.stampScene.add(mesh);
  }
  get texture() { return this.rt[this.i].texture; }
  /** queue a foam blob (amount added this frame) */
  blob(x: number, z: number, dx: number, dz: number, halfW: number, halfL: number, amount: number) {
    if (this.n >= STAMP_MAX) return;
    const k = this.n++ * 4;
    this.aA.array.set([x, z, dx, dz], k); this.aB.array.set([halfW, halfL, amount, 0], k); this.aR.array.set([0, 0, 0, 0], k);
  }
  ring(x: number, z: number, radius: number, width: number, amp: number) {
    if (this.n >= STAMP_MAX) return;
    const k = this.n++ * 4;
    this.aA.array.set([x, z, 0, 1], k); this.aB.array.set([0, 0, 0, 1], k); this.aR.array.set([radius, width, amp, 0], k);
  }
  update(r: THREE.WebGLRenderer, dt: number, focusX: number, focusZ: number) {
    const texel = this.span / this.size;
    const cx = Math.round(focusX / texel) * texel, cz = Math.round(focusZ / texel) * texel;
    const prevT = r.getRenderTarget(), ac = r.autoClear;
    if (this.first) {
      this.first = false;
      const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha();
      for (const t of this.rt) { r.setRenderTarget(t); r.setClearColor(0x000000, 0); r.clear(true, false, false); }
      r.setClearColor(cc, ca);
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
      for (const a of [this.aA, this.aB, this.aR]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; }
      r.render(this.stampScene, this.stampCam);
    }
    r.setRenderTarget(prevT); r.autoClear = ac;
    this.i = 1 - this.i;
    this.n = 0;
  }
  dispose() { this.rt.forEach((t) => t.dispose()); this.sim.dispose(); this.geo.dispose(); }
}

// ================================================================================================ underwater overlay
const UNDER_FS = /* glsl */`
uniform float uTime, uK, uDepth; uniform vec3 uDeep, uShallow, uShaft; uniform vec2 uRes;
varying vec2 vUv;
float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 uv = vUv;
  // light shafts slanting down from the surface, in hard bands
  float sh = sin(uv.x * 23.0 + uv.y * 6.0 + uTime * 0.7) * sin(uv.x * 11.0 - uTime * 0.4 + 1.3);
  float shaft = step(0.72, sh) * smoothstep(0.1, 1.0, uv.y);
  vec3 c = mix(uDeep, uShallow, clamp(uv.y * 1.1 - uDepth * 0.02, 0.0, 1.0));
  float a = uK * (0.42 + (1.0 - uv.y) * 0.2);
  c += uShaft * shaft * 0.35;
  // marine snow: sparse flecks
  vec2 q = floor(gl_FragCoord.xy / 3.0); float s = h2(q + floor(uTime * 1.5 + h2(q) * 9.0));
  c = mix(c, uShallow * 1.6, step(0.9975, s));
  float v = length(uv - 0.5); a = mix(a, min(1.0, a + 0.35), smoothstep(0.35, 0.75, v));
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
  /** feature pixel grid (texels per metre) */
  texels?: number;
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

const RAMP = ['#06183a', '#0a2c68', '#0d4a9a', '#1370c2', '#149cba', '#29c8bc', '#86ecd2'];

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
  /** palette (edit .value colours to restyle the sea; linear) */
  readonly palette: { ramp: THREE.Color[]; sand: THREE.Color; sandDark: THREE.Color; foamLit: THREE.Color; foamShade: THREE.Color; foamEdge: THREE.Color; sss: THREE.Color };
  readonly floaters: Floater[] = [];
  private U: Record<string, THREE.IUniform>;
  private target = { wind: new THREE.Vector2(4, 1.5), storm: 0, rain: 0 };
  private wake: WakeMap;
  private ships: { x: number; z: number; dx: number; dz: number; w: number; s: number; l: number }[] = [];
  private splashes: { x: number; z: number; age: number; size: number }[] = [];
  private under: THREE.Mesh;
  private underU: Record<string, THREE.IUniform>;
  private savedFog: { color: THREE.Color; density: number; near: number; far: number } | null = null;
  private center = new THREE.Vector2();
  private islandsDirty = true;
  private _v = new THREE.Vector3(); private _v2 = new THREE.Vector2(); private _n = new THREE.Vector3();
  private _cam = new THREE.Vector3(); private _fwd = new THREE.Vector3();

  constructor(readonly scene: THREE.Scene, o: OceanOpts = {}) {
    this.level = o.level ?? 0;
    this.swell = new Swell(o.seed ?? 7);
    this.wake = new WakeMap(o.wakeSize ?? 512, o.wakeSpan ?? 240);
    const C = (h: string) => new THREE.Color(h);
    this.palette = { ramp: RAMP.map(C), sand: C('#f2dca2'), sandDark: C('#cfae72'), foamLit: C('#ffffff'), foamShade: C('#c4e6f4'), foamEdge: C('#8ed6e8'), sss: C('#3ff2d2') };
    const P = this.palette;
    this.U = {
      ...this.swell.U,
      uTime: { value: 0 }, uLevel: { value: this.level }, uCenter: { value: this.center },
      uIsl: { value: Array.from({ length: ISL_MAX }, () => new THREE.Vector4()) },
      uIslB: { value: Array.from({ length: ISL_MAX }, () => new THREE.Vector4(1, 1, 0, 0)) },
      uIslN: { value: 0 },
      uWake: { value: this.wake.texture }, uWakeC: { value: this.wake.center }, uWakeSpan: { value: this.wake.span },
      uShips: { value: Array.from({ length: SHIP_MAX }, () => new THREE.Vector4()) },
      uShipsB: { value: Array.from({ length: SHIP_MAX }, () => new THREE.Vector4()) },
      uShipN: { value: 0 },
      uLightDir: ENV.uLightDir, uGlintDir: { value: new THREE.Vector3(0.3, 0.6, 0.4).normalize() }, uGlintCol: ENV.uGlintCol, uKeyCol: ENV.uKeyCol,
      uSkyZen: ENV.uSkyZen, uSkyHi: ENV.uSkyHi, uSkyMid: ENV.uSkyMid, uSkyLow: ENV.uSkyLow, uSkyHor: ENV.uSkyHor, uCloudLit: ENV.uCloudLit,
      uSeaTint: ENV.uSeaTint, uSeaDesat: ENV.uSeaDesat, uDay: ENV.uDay, uLightning: ENV.uLightning,
      uWindK: { value: 0.3 }, uWindDir: { value: new THREE.Vector2(1, 0) }, uStorm: { value: 0 }, uRain: { value: 0 },
      uFar: { value: 4000 }, uTex: { value: o.texels ?? 10 },
      uRamp: { value: P.ramp }, uSand: { value: P.sand }, uSandDark: { value: P.sandDark },
      uFoamLit: { value: P.foamLit }, uFoamShade: { value: P.foamShade }, uFoamEdge: { value: P.foamEdge }, uSss: { value: P.sss },
    };
    const uniforms = { ...THREE.UniformsUtils.merge([THREE.UniformsLib.fog, THREE.UniformsLib.lights]), ...this.U };
    this.material = new THREE.ShaderMaterial({ uniforms, vertexShader: OCEAN_VS, fragmentShader: OCEAN_FS, lights: true, fog: true, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(radialGrid(o.spokes ?? 192, 0.4, 14, o.far ?? 6000), this.material);
    this.mesh.name = 'ocean';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true; this.mesh.castShadow = false;
    this.mesh.userData.noInk = true;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    // underwater overlay (drawn last over everything)
    this.underU = { uTime: { value: 0 }, uK: { value: 0 }, uDepth: { value: 0 }, uDeep: { value: C('#062a4a') }, uShallow: { value: C('#1a8aa0') }, uShaft: { value: C('#9ef8ea') }, uRes: { value: new THREE.Vector2(1, 1) } };
    this.under = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.underU, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: UNDER_FS, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    this.under.frustumCulled = false; this.under.renderOrder = 10000; this.under.visible = false; this.under.userData.noInk = true;
    scene.add(this.under);
    ENV.ocean = this;
  }

  // ------------------------------------------------------------------------------------------------ setup
  /** Islands the sea shallows round (depth bands, sand, caustics, surf). Up to 16 nearest the camera are drawn. */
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
   */
  addWake(pos: THREE.Vector3, dir: THREE.Vector3 | THREE.Vector2, width: number, strength: number, length?: number) {
    const dx = (dir as THREE.Vector3).isVector3 ? (dir as THREE.Vector3).x : (dir as THREE.Vector2).x;
    const dz = (dir as THREE.Vector3).isVector3 ? (dir as THREE.Vector3).z : (dir as THREE.Vector2).y;
    const l = Math.hypot(dx, dz) || 1;
    const s = clamp(strength);
    const len = length ?? width * 2.6;
    if (this.ships.length < SHIP_MAX) this.ships.push({ x: pos.x, z: pos.z, dx: dx / l, dz: dz / l, w: width, s, l: len });
    this.pendingWake.push(pos.x, pos.z, dx / l, dz / l, width, s, len);
  }
  private pendingWake: number[] = [];
  /** Something hit the water: expanding rings + a foam patch. size ~ metres (0.3 a bottle .. 4 a cannonball .. 10 a whale). */
  splash(pos: THREE.Vector3, size = 1) {
    if (this.splashes.length > 40) this.splashes.shift();
    this.splashes.push({ x: pos.x, z: pos.z, age: 0, size });
    this.wake.blob(pos.x, pos.z, 0, 1, size * 0.9, size * 0.9, Math.min(1.4, 0.5 + size * 0.25));
  }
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
    (this.U.uWindDir.value as THREE.Vector2).set(wdx, wdz);
    this.U.uStorm.value = this.storm; this.U.uRain.value = this.rain;
  }

  update(dt: number, camera?: THREE.Camera) {
    this.time += dt;
    this.U.uTime.value = this.time;
    ENV.ocean = this;
    this.applyWeather(dt);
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
    // glints follow the sun by day, the moon by night (true direction, kept just above the horizon)
    const gd = this.U.uGlintDir.value as THREE.Vector3;
    if (ENV.uDay.value > 0.4) gd.copy(ENV.uSunDir.value); else gd.copy(ENV.uLightDir.value);
    if (gd.y < 0.03) { gd.y = 0.03; gd.normalize(); }
    // ---- wakes: per-ship uniforms (Kelvin arms) and foam stamps into the trail map
    const S = this.U.uShips.value as THREE.Vector4[], SB = this.U.uShipsB.value as THREE.Vector4[];
    this.U.uShipN.value = this.ships.length;
    this.ships.forEach((s, i) => { S[i].set(s.x + s.dx * s.l * 0.5, s.z + s.dz * s.l * 0.5, s.dx, s.dz); SB[i].set(s.w * 0.5, s.s, s.l * (1.5 + s.s * 2.4), 0); });
    this.ships.length = 0;
    const pw = this.pendingWake;
    for (let i = 0; i < pw.length; i += 7) {
      const x = pw[i], z = pw[i + 1], dx = pw[i + 2], dz = pw[i + 3], w = pw[i + 4], s = pw[i + 5], l = pw[i + 6];
      // hull contact foam + churned water at the stern (amount per second -> per frame)
      this.wake.blob(x, z, dx, dz, w * 0.62, l * 0.55, (0.25 + s * 1.6) * Math.min(dt, 0.1) * 4.0);
      this.wake.blob(x - dx * l * 0.48, z - dz * l * 0.48, dx, dz, w * 0.42, w * 0.5, s * 3.2 * Math.min(dt, 0.1) * 4.0);
    }
    pw.length = 0;
    // ---- splash rings (drawn fresh each frame)
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const sp = this.splashes[i];
      sp.age += dt;
      const life = 2.2 + sp.size * 0.35;
      if (sp.age > life) { this.splashes.splice(i, 1); continue; }
      const k = sp.age / life;
      const rad = 0.3 + sp.age * (1.6 + sp.size * 0.9) * (1 - k * 0.35);
      const amp = (1 - k) * (1 - k) * Math.min(1.2, 0.5 + sp.size * 0.2);
      this.wake.ring(sp.x, sp.z, rad, 0.22 + sp.size * 0.05 + k * 0.3, amp);
      if (sp.age > 0.35) this.wake.ring(sp.x, sp.z, rad * 0.62, 0.2 + k * 0.25, amp * 0.6);
    }
    const r = engine.renderer;
    if (r) { this.wake.update(r, dt, this.center.x, this.center.y); this.U.uWake.value = this.wake.texture; }
    // ---- floaters
    for (let i = this.floaters.length - 1; i >= 0; i--) this.floaters[i].update(dt);
  }

  private uploadIslands(cx: number, cz: number) {
    this.islandsDirty = false;
    let list = this.islands;
    if (list.length > ISL_MAX) list = list.slice().sort((a, b) => (Math.hypot(a.x - cx, a.z - cz) - a.r) - (Math.hypot(b.x - cx, b.z - cz) - b.r)).slice(0, ISL_MAX);
    const A = this.U.uIsl.value as THREE.Vector4[], B = this.U.uIslB.value as THREE.Vector4[];
    list.forEach((I, i) => {
      const rot = I.rot ?? 0;
      A[i].set(I.x, I.z, I.r, I.shelf ?? Math.max(14, I.r * 0.45));
      B[i].set((I.rz ?? I.r) / I.r, Math.cos(rot), Math.sin(rot), I.wobble ?? 0);
    });
    this.U.uIslN.value = list.length;
  }

  private applyUnderwater(depthBelow: number) {
    const on = depthBelow > 0.02;
    this.under.visible = on;
    const fog = this.scene.fog as THREE.FogExp2 | THREE.Fog | null;
    if (on) {
      this.underU.uK.value = clamp(0.6 + depthBelow * 0.05, 0, 0.85);
      this.underU.uDepth.value = depthBelow; this.underU.uTime.value = this.time;
      if (fog) {
        if (!this.savedFog) this.savedFog = { color: fog.color.clone(), density: (fog as THREE.FogExp2).density ?? 0, near: (fog as THREE.Fog).near ?? 0, far: (fog as THREE.Fog).far ?? 0 };
        fog.color.set(0x0d4a66).multiply(ENV.uSeaTint.value);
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
    this.wake.dispose();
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
}
/** A barrel, crate, plank, gull...: bobs on the swell, tilts with the surface, drifts with the wind and the waves. */
export class Floater {
  ocean: Ocean | null = null;
  readonly vel = new THREE.Vector3();
  radius: number; draft: number; drag: number; windage: number; tilt: number; spin: number;
  private yaw = Math.random() * Math.PI * 2;
  private q = new THREE.Quaternion(); private n = new THREE.Vector3(); private c = new THREE.Vector2();
  private yq = new THREE.Quaternion();
  constructor(readonly obj: THREE.Object3D, o: FloaterOpts = {}) {
    this.radius = o.radius ?? 0.5; this.draft = o.draft ?? this.radius * 0.35; this.drag = o.drag ?? 0.9;
    this.windage = o.windage ?? 0.03; this.tilt = o.tilt ?? 0.8; this.spin = o.spin ?? (Math.random() - 0.5) * 0.3;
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
  }
  remove() { this.ocean?.unfloat(this); }
}
const _up = new THREE.Vector3(0, 1, 0);

/** Create the sea in `scene`. Call ocean.update(dt, camera) every frame (after sky.update). */
export function createOcean(scene: THREE.Scene, o: OceanOpts = {}) { return new Ocean(scene, o); }
void damp;
