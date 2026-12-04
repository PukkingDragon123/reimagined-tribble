// SHATTER: the played card's frame breaks away by type while the real skill fires behind it. The card (its picture
// window already a clear portal onto the world) is photographed once into an HDR target, then replaced by shards
// cut from that photo: steel splinters, a powder blast, a burst of leather, claw-raked hide, sprung planks, an ember
// burn, a splash of sea-glass, a torn page. Shards fly on the GPU (analytic motion, no per-frame CPU work) and are
// re-lit as they turn; sparks / smoke / chips / embers / drops ride along. Overlay units, real seconds.
//   const s = shatter(card);  ...  s.update(dt) -> false when done (it disposes itself)
import * as THREE from 'three';
import { audio } from '../core/audio';
import { engine } from '../core/engine';
import { STYLE, type ShatterKind } from './assets';
import { overlay } from './overlay';
import type { Card } from './card';

// ------------------------------------------------------------------------------------------------ shaders
const SHARD_VS = /* glsl */`
uniform float uT, uG;
attribute vec3 aC, aV, aW; attribute vec2 aD;
varying vec2 vUv, vP; varying float vA; varying vec3 vN;
mat3 rot(vec3 a, float g){ float s = sin(g), c = cos(g), o = 1.0 - c;
  return mat3(a.x*a.x*o + c, a.y*a.x*o + a.z*s, a.z*a.x*o - a.y*s,  a.x*a.y*o - a.z*s, a.y*a.y*o + c, a.z*a.y*o + a.x*s,  a.x*a.z*o + a.y*s, a.y*a.z*o - a.x*s, a.z*a.z*o + c); }
void main(){
  float t = max(0.0, uT - aD.x), w = length(aW);
  mat3 R = w > 1e-4 ? rot(aW / w, w * t) : mat3(1.0);
  vec3 p = aC + R * (position - aC) + aV * t + vec3(0.0, -0.5 * uG * t * t, 0.0);
  vN = normalize(mat3(modelMatrix) * (R * vec3(0.0, 0.0, 1.0)));
  vA = 1.0 - smoothstep(aD.y * 0.5, aD.y, t);
  vUv = uv; vP = position.xy;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
}`;
const SHARD_FS = /* glsl */`
uniform sampler2D tSnap; uniform vec3 uKey, uN0, uEdge; uniform float uT, uBurn, uSpec; uniform vec2 uIgn;
varying vec2 vUv, vP; varying float vA; varying vec3 vN;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ return vn(p) * 0.55 + vn(p * 2.1 + 3.1) * 0.28 + vn(p * 4.3 + 7.7) * 0.17; }
void main(){
  vec4 s = texture2D(tSnap, vUv);
  if (s.a < 0.01) discard;
  vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  float l0 = 0.4 + 0.6 * max(dot(uN0, uKey), 0.0), l1 = 0.4 + 0.6 * max(dot(N, uKey), 0.0);
  vec3 c = gl_FrontFacing ? s.rgb * (l1 / l0) : s.rgb * 0.3 * (0.4 + l1) + uEdge * s.a * 0.06;
  // metal / glass pieces flash as they turn through the key light's mirror angle
  vec3 Rv = reflect(vec3(0.0, 0.0, -1.0), N);
  c += mix(uEdge, vec3(1.0), 0.5) * pow(max(dot(Rv, uKey), 0.0), 18.0) * 2.5 * uSpec * s.a * step(0.001, uT);
  float a = s.a * vA;
  if (uBurn > 0.0) {
    // an ember front eats the card from the ignition point; a char band and a glowing lip run ahead of the hole
    float k = length(vP - uIgn) * 0.8 + fbm(vP * 7.0) * 0.42 - uT * uBurn;
    if (k < 0.0) discard;
    float lip = 1.0 - smoothstep(0.0, 0.035, k), charb = 1.0 - smoothstep(0.0, 0.14, k);
    c = mix(c, c * 0.08, charb) + vec3(3.2, 1.05, 0.22) * lip * 2.2 * s.a;
    a = s.a;
  }
  gl_FragColor = vec4(c * vA, a);
}`;
const DOT_VS = /* glsl */`
uniform float uT, uG, uPx;
attribute vec3 aV, aCol; attribute vec3 aL; // delay, life, size(px)
varying float vA; varying vec3 vCol; varying float vK;
void main(){
  float t = uT - aL.x; vK = step(0.0, t); t = max(t, 0.0);
  float life = clamp(t / aL.y, 0.0, 1.0);
  vec3 p = position + aV * t * (1.0 - 0.35 * life) + vec3(0.0, -0.5 * uG * t * t, 0.0);
  vA = (1.0 - life) * vK * step(life, 0.999); vCol = aCol;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
  gl_PointSize = aL.z * uPx * (1.0 + life * 0.6);
}`;
const DOT_FS = /* glsl */`
uniform float uKind; varying float vA; varying vec3 vCol; varying float vK;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q);
  if (r > 1.0 || vA <= 0.0) discard;
  float a; vec3 c = vCol;
  if (uKind < 0.5) { a = exp(-r * 3.5) * vA; gl_FragColor = vec4(c * a, a * 0.25); return; }       // sparks / embers: hot, nearly additive
  if (uKind < 1.5) { a = smoothstep(1.0, 0.2, r) * vA * 0.55; gl_FragColor = vec4(c * a, a); return; } // smoke
  if (uKind < 2.5) { a = step(abs(q.x) + abs(q.y) * 1.4, 1.0) * vA; gl_FragColor = vec4(c * a, a); return; } // chips
  a = smoothstep(1.0, 0.7, r) * vA; c *= 0.7 + 0.6 * smoothstep(0.7, 0.0, length(q - vec2(-0.3, 0.3)));    // drops
  gl_FragColor = vec4(c * a, a * 0.8);
}`;

// ------------------------------------------------------------------------------------------------ patterns
type V2 = THREE.Vector2;
const RX = 0.53, RY = 0.73;
const rect = (): V2[] => [new THREE.Vector2(-RX, -RY), new THREE.Vector2(RX, -RY), new THREE.Vector2(RX, RY), new THREE.Vector2(-RX, RY)];
/** keep the part of a polygon where n.p >= c */
function clip(poly: V2[], nx: number, ny: number, c: number): V2[] {
  const out: V2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = a.x * nx + a.y * ny - c, db = b.x * nx + b.y * ny - c;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push(new THREE.Vector2(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)); }
  }
  return out;
}
const clipRect = (p: V2[]) => { p = clip(p, 1, 0, -RX); p = clip(p, -1, 0, -RX); p = clip(p, 0, 1, -RY); return clip(p, 0, -1, -RY); };
const area = (p: V2[]) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.x * b.y - b.x * a.y; } return s / 2; };

/** spokes and rings round an impact point (glass-like) */
function radial(r: () => number, cx: number, cy: number, rays: number, rings: number[]): V2[][] {
  const A: number[] = []; for (let i = 0; i < rays; i++) A.push((i + 0.2 + r() * 0.6) / rays * Math.PI * 2);
  const V = A.map((a, i) => rings.map((rr, j) => { const k = j === 0 ? 0 : rr * (0.82 + r() * 0.36), aa = a + (r() - 0.5) * 0.25 / rays * 6; return new THREE.Vector2(cx + Math.cos(aa) * k, cy + Math.sin(aa) * k); }));
  const out: V2[][] = [];
  for (let i = 0; i < rays; i++) for (let j = 0; j + 1 < rings.length; j++) {
    const i2 = (i + 1) % rays, p = j === 0 ? [V[i][0], V[i][1], V[i2][1]] : [V[i][j], V[i][j + 1], V[i2][j + 1], V[i2][j]];
    out.push(clipRect(p.map((v) => v.clone())));
  }
  return out;
}
/** long pieces along a direction, cut across at slanted jagged lines */
function strips(r: () => number, ang: number, n: number, cuts: number, slant = 0.5): V2[][] {
  const dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy, ny = dx;
  const proj = (fx: number, fy: number) => rect().map((p) => p.x * fx + p.y * fy);
  const pn = proj(nx, ny), pd = proj(dx, dy), n0 = Math.min(...pn), n1 = Math.max(...pn), d0 = Math.min(...pd), d1 = Math.max(...pd);
  const B: number[] = [n0 - 0.01]; for (let i = 1; i < n; i++) B.push(n0 + (n1 - n0) * (i + (r() - 0.5) * 0.6) / n); B.push(n1 + 0.01);
  const out: V2[][] = [];
  for (let i = 0; i < n; i++) {
    let s = clip(rect(), nx, ny, B[i]); s = clip(s, -nx, -ny, -B[i + 1]);
    const C: [number, number, number][] = [];
    for (let k = 0; k < cuts; k++) { const a = ang + (r() - 0.5) * slant * 2, t = d0 + (d1 - d0) * (k + 0.5 + (r() - 0.5) * 0.7) / cuts; C.push([Math.cos(a), Math.sin(a), t]); }
    C.sort((a, b) => a[2] - b[2]);
    let prev: [number, number, number] | null = null;
    for (let k = 0; k <= C.length; k++) {
      let piece = s.map((v) => v.clone());
      if (prev) piece = clip(piece, prev[0], prev[1], prev[2]);
      if (k < C.length) piece = clip(piece, -C[k][0], -C[k][1], -C[k][2]);
      out.push(piece); prev = k < C.length ? C[k] : null;
    }
  }
  return out;
}
/** a page torn in two down a ragged line */
function tear(r: () => number): V2[][] {
  const line: V2[] = []; const N = 16;
  for (let i = 0; i <= N; i++) { const y = RY - (2 * RY * i) / N; line.push(new THREE.Vector2(0.04 + (r() - 0.5) * 0.12 + Math.sin(i * 1.7) * 0.03, y)); }
  const left = [new THREE.Vector2(-RX, RY), ...line.map((v) => v.clone()), new THREE.Vector2(-RX, -RY)];
  const right = [new THREE.Vector2(RX, -RY), ...line.map((v) => v.clone()).reverse(), new THREE.Vector2(RX, RY)];
  return [left, right];
}

// ------------------------------------------------------------------------------------------------ kinds
interface Spray { kind: 0 | 1 | 2 | 3; n: number; col: [number, number, number]; col2?: [number, number, number]; size: [number, number]; speed: [number, number]; life: [number, number]; up?: number; g?: number; spread?: number; from?: 'edge' | 'all' | 'centre' }
interface Recipe { pieces(r: () => number): V2[][]; ox: number; oy: number; speed: [number, number]; spin: number; life: [number, number]; g: number; out?: number; dir?: [number, number]; burn?: number; spec?: number; sprays: Spray[] }
const RECIPES: Record<ShatterKind, Recipe> = {
  splinter: { pieces: (r) => strips(r, -0.95, 8, 2, 0.35), ox: -0.1, oy: 0.1, speed: [0.9, 2.1], spin: 11, life: [0.45, 0.75], g: 4.5, dir: [0.55, -0.35], spec: 1.4,
    sprays: [{ kind: 0, n: 56, col: [3.2, 3.4, 4.2], col2: [3.6, 2.4, 1.1], size: [4, 8], speed: [1.6, 3.8], life: [0.2, 0.45], g: 2, from: 'edge' }] },
  powder: { pieces: (r) => radial(r, 0.16, -0.12, 11, [0, 0.16, 0.38, 0.62, 1.6]), ox: 0.16, oy: -0.12, speed: [1.2, 2.8], spin: 9, life: [0.5, 0.8], g: 3.4, out: 1, spec: 0.6,
    sprays: [{ kind: 1, n: 26, col: [0.32, 0.3, 0.28], size: [22, 46], speed: [0.25, 0.8], life: [0.6, 1.1], up: 0.35, g: -0.25, from: 'centre' },
      { kind: 0, n: 30, col: [4, 2.2, 0.7], size: [3, 6], speed: [1.5, 3.5], life: [0.15, 0.35], g: 1.5, from: 'centre' }] },
  burst: { pieces: (r) => radial(r, 0, 0.04, 9, [0, 0.24, 0.55, 1.6]), ox: 0, oy: 0.04, speed: [1.3, 2.6], spin: 8, life: [0.5, 0.8], g: 4, out: 1, spec: 0.15,
    sprays: [{ kind: 2, n: 22, col: [0.28, 0.17, 0.1], size: [5, 9], speed: [0.8, 2.2], life: [0.4, 0.7], g: 3.5, from: 'all' },
      { kind: 1, n: 10, col: [0.5, 0.42, 0.34], size: [26, 40], speed: [0.2, 0.5], life: [0.4, 0.7], g: -0.2, from: 'centre' }] },
  claw: { pieces: (r) => strips(r, 1.05, 4, 2, 0.25), ox: 0.1, oy: -0.1, speed: [0.9, 1.9], spin: 7, life: [0.5, 0.8], g: 4, dir: [-0.5, -0.4], spec: 0.1,
    sprays: [{ kind: 2, n: 20, col: [0.36, 0.24, 0.14], size: [4, 8], speed: [0.8, 2.0], life: [0.4, 0.7], g: 3.5, from: 'all' }] },
  planks: { pieces: (r) => strips(r, 0, 7, 2, 0.15), ox: 0, oy: 0.2, speed: [0.6, 1.5], spin: 6, life: [0.6, 0.9], g: 5, out: 0.6, spec: 0.1,
    sprays: [{ kind: 2, n: 26, col: [0.34, 0.24, 0.15], col2: [0.55, 0.42, 0.28], size: [4, 9], speed: [0.8, 2.2], life: [0.4, 0.8], g: 4, from: 'all' },
      { kind: 1, n: 8, col: [0.45, 0.4, 0.34], size: [24, 36], speed: [0.15, 0.4], life: [0.5, 0.8], g: -0.15, from: 'all' }] },
  burn: { pieces: () => [rect()], ox: 0, oy: -0.62, speed: [0, 0], spin: 0, life: [1.2, 1.2], g: 0, burn: 1.45,
    sprays: [{ kind: 0, n: 70, col: [4.2, 1.6, 0.35], col2: [3.4, 0.9, 0.18], size: [3, 6], speed: [0.2, 0.7], life: [0.5, 1.0], up: 1.1, g: -0.6, from: 'all' },
      { kind: 1, n: 12, col: [0.16, 0.13, 0.12], size: [30, 52], speed: [0.15, 0.4], life: [0.7, 1.2], up: 0.5, g: -0.4, from: 'all' }] },
  splash: { pieces: (r) => radial(r, 0, 0.1, 10, [0, 0.3, 0.7, 1.6]), ox: 0, oy: 0.1, speed: [1.1, 2.2], spin: 7, life: [0.3, 0.5], g: 4, out: 1, spec: 1.2,
    sprays: [{ kind: 3, n: 70, col: [1.3, 1.7, 1.8], col2: [0.5, 1.1, 1.2], size: [4, 10], speed: [1.0, 2.8], life: [0.35, 0.7], up: 0.6, g: 5, from: 'all' }] },
  tear: { pieces: (r) => tear(r), ox: 0, oy: 0, speed: [0.35, 0.6], spin: 2.2, life: [0.8, 1.0], g: 2.4,
    sprays: [{ kind: 2, n: 14, col: [0.92, 0.86, 0.72], size: [4, 7], speed: [0.4, 1.2], life: [0.4, 0.8], g: 2.5, from: 'centre' }] },
};

// ------------------------------------------------------------------------------------------------ the photo
const _c = new THREE.Vector3(), _s = new THREE.Vector2();
interface Snap { rt: THREE.WebGLRenderTarget; x: number; y: number; w: number; h: number }
function photograph(card: Card): Snap | null {
  const r = engine.renderer; if (!r) return null;
  card.face.updateWorldMatrix(true, true);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-0.06, 0.06]) {
    _c.set(sx * RX, sy * RY, sz).applyMatrix4(card.face.matrixWorld); overlay.toScreen(_c, _s);
    x0 = Math.min(x0, _s.x); y0 = Math.min(y0, _s.y); x1 = Math.max(x1, _s.x); y1 = Math.max(y1, _s.y);
  }
  x0 = Math.floor(x0 - 4); y0 = Math.floor(y0 - 4); x1 = Math.ceil(x1 + 4); y1 = Math.ceil(y1 + 4);
  const w = x1 - x0, h = y1 - y0; if (w < 4 || h < 4 || w > 4000 || h > 4000) return null;
  const pr = overlay.pxRatio;
  const rt = new THREE.WebGLRenderTarget(Math.ceil(w * pr), Math.ceil(h * pr), { type: THREE.HalfFloatType, samples: 4 });
  const cam = overlay.camera.clone(); cam.setViewOffset(overlay.width, overlay.height, x0, y0, w, h); cam.updateProjectionMatrix();
  // only this card (the picture window left open: it is already the world)
  const sc = overlay.scene, hidden: THREE.Object3D[] = [];
  for (const o of sc.children) if (o.visible && o !== card.root && !(o as THREE.Light).isLight) { o.visible = false; hidden.push(o); }
  const artV = card.art.visible, porV = card.portal.visible; card.art.visible = false; card.portal.visible = false;
  const prevT = r.getRenderTarget(), prevA = r.getClearAlpha(), prevC = r.getClearColor(new THREE.Color()), prevAuto = r.autoClear, prevShadow = r.shadowMap.enabled;
  try {
    r.shadowMap.enabled = false; r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.autoClear = true; r.clear(true, true, false);
    r.render(sc, cam);
  } finally {
    r.setRenderTarget(prevT); r.setClearColor(prevC, prevA); r.autoClear = prevAuto; r.shadowMap.enabled = prevShadow;
    for (const o of hidden) o.visible = true; card.art.visible = artV; card.portal.visible = porV;
  }
  return { rt, x: x0, y: y0, w, h };
}

// ------------------------------------------------------------------------------------------------ shatter
export interface Shatter { readonly group: THREE.Group; update(dt: number): boolean; dispose(): void }

/** break the card away (it is hidden; the caller disposes it when convenient) */
export function shatter(card: Card, kind: ShatterKind = STYLE[card.type].shatter, o: { sound?: boolean; seed?: number } = {}): Shatter | null {
  const snap = photograph(card); if (!snap) return null;
  const R = RECIPES[kind], st = STYLE[card.type];
  let seed = (o.seed ?? (Math.random() * 1e9)) | 0; const r = () => ((seed = (seed * 1664525 + 1013904223) | 0) >>> 0) / 4294967296;
  const rng = (a: [number, number]) => a[0] + (a[1] - a[0]) * r();
  const group = new THREE.Group(); group.name = 'card-shatter'; group.matrixAutoUpdate = false;
  group.matrix.copy(card.face.matrixWorld); group.matrixWorld.copy(group.matrix);
  const own: { dispose(): void }[] = [snap.rt];
  const z = 0.02;
  // UVs: every vertex through the camera that took the photo
  const M = card.face.matrixWorld;
  const uvOf = (x: number, y: number) => { _c.set(x, y, z).applyMatrix4(M); overlay.toScreen(_c, _s); return [(_s.x - snap.x) / snap.w, 1 - (_s.y - snap.y) / snap.h]; };
  // shards
  const P: number[] = [], UV: number[] = [], AC: number[] = [], AV: number[] = [], AW: number[] = [], AD: number[] = [];
  for (const poly of R.pieces(r)) {
    if (poly.length < 3 || Math.abs(area(poly)) < 1e-4) continue;
    const tris = THREE.ShapeUtils.triangulateShape(poly, []);
    let cx = 0, cy = 0; for (const p of poly) { cx += p.x; cy += p.y; } cx /= poly.length; cy /= poly.length;
    // flight: away from the break's origin, the recipe's direction, a kick toward the viewer
    let vx = cx - R.ox, vy = cy - R.oy; const l = Math.hypot(vx, vy) || 1; vx /= l; vy /= l;
    const sp = rng(R.speed), out = R.out ?? 0.6;
    const fx = (vx * out + (R.dir ? R.dir[0] : 0) + (r() - 0.5) * 0.5) * sp, fy = (vy * out + (R.dir ? R.dir[1] : 0) + (r() - 0.5) * 0.5) * sp + 0.35 * sp;
    const fz = (0.4 + r() * 0.9) * sp * 0.6;
    const ax = new THREE.Vector3(r() - 0.5, r() - 0.5, (r() - 0.5) * 0.6).normalize().multiplyScalar(R.spin * (0.5 + r()));
    if (kind === 'tear') ax.set(0.3 * (r() - 0.5), 0.8 * Math.sign(cx || 1), -Math.sign(cx || 1) * 1.1).multiplyScalar(R.spin);
    const delay = R.burn ? 0 : Math.max(0, Math.hypot(cx - R.ox, cy - R.oy) * 0.06 - 0.01), life = rng(R.life);
    for (const t of tris) {
      // counter-clockwise = facing the viewer (the back of a turning shard shows the material's cut colour)
      const [a, b, c] = t, A = poly[a], B = poly[b], C = poly[c];
      const order = (B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y) >= 0 ? [a, b, c] : [a, c, b];
      for (const k of order) {
        const p = poly[k]; P.push(p.x, p.y, z); UV.push(...uvOf(p.x, p.y));
        AC.push(cx, cy, z); AV.push(fx, fy, fz); AW.push(ax.x, ax.y, ax.z); AD.push(delay, life);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('aC', new THREE.Float32BufferAttribute(AC, 3)); g.setAttribute('aV', new THREE.Float32BufferAttribute(AV, 3));
  g.setAttribute('aW', new THREE.Float32BufferAttribute(AW, 3)); g.setAttribute('aD', new THREE.Float32BufferAttribute(AD, 2));
  const n0 = new THREE.Vector3(0, 0, 1).transformDirection(M);
  const U = { tSnap: { value: snap.rt.texture }, uT: { value: 0 }, uG: { value: R.g }, uKey: { value: overlay.lights.key.position.clone().normalize() }, uN0: { value: n0 },
    uEdge: { value: new THREE.Color(st.edge) }, uBurn: { value: R.burn ?? 0 }, uSpec: { value: R.spec ?? 0 }, uIgn: { value: new THREE.Vector2(R.ox, R.oy) } };
  const m = new THREE.ShaderMaterial({ uniforms: U, vertexShader: SHARD_VS, fragmentShader: SHARD_FS, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 40; group.add(mesh); own.push(g, m);
  // sprays
  const dots: Record<string, THREE.IUniform>[] = [];
  const scale = new THREE.Vector3(); M.decompose(_c, new THREE.Quaternion(), scale);
  for (const S of R.sprays) {
    const pos: number[] = [], vel: number[] = [], col: number[] = [], L: number[] = [];
    for (let i = 0; i < S.n; i++) {
      let x: number, y: number;
      if (S.from === 'centre') { x = R.ox + (r() - 0.5) * 0.3; y = R.oy + (r() - 0.5) * 0.3; }
      else if (S.from === 'edge') { const e = r() * 4.8; if (e < 2) { x = e < 1 ? e - 0.5 : e - 1.5; y = e < 1 ? 0.7 : -0.7; } else { x = e < 3.4 ? -0.5 : 0.5; y = ((e - 2) % 1.4) - 0.7; } }
      else { x = (r() - 0.5) * 1.0; y = (r() - 0.5) * 1.4; }
      let dx = x - R.ox, dy = y - R.oy; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const sp = rng(S.speed), a = (r() - 0.5) * (S.spread ?? 1.2);
      const vx = (dx * Math.cos(a) - dy * Math.sin(a)) * sp, vy = (dx * Math.sin(a) + dy * Math.cos(a)) * sp + (S.up ?? 0.2);
      const delay = R.burn ? Math.max(0, (Math.hypot(x - R.ox, y - R.oy) * 0.8) / R.burn - 0.05) + r() * 0.15 : r() * 0.06;
      const c = S.col2 && r() < 0.5 ? S.col2 : S.col, k = 0.75 + r() * 0.5;
      pos.push(x, y, z + 0.01); vel.push(vx, vy, (r() - 0.2) * sp * 0.5); col.push(c[0] * k, c[1] * k, c[2] * k); L.push(delay, rng(S.life), rng(S.size));
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); dg.setAttribute('aV', new THREE.Float32BufferAttribute(vel, 3));
    dg.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3)); dg.setAttribute('aL', new THREE.Float32BufferAttribute(L, 3));
    const du = { uT: { value: 0 }, uG: { value: S.g ?? 2 }, uPx: { value: overlay.pxRatio * Math.max(0.6, scale.x / 190) }, uKind: { value: S.kind } };
    const dm = new THREE.ShaderMaterial({ uniforms: du, vertexShader: DOT_VS, fragmentShader: DOT_FS, transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    const pts = new THREE.Points(dg, dm); pts.frustumCulled = false; pts.renderOrder = S.kind === 1 ? 39 : 41; group.add(pts); own.push(dg, dm); dots.push(du);
  }
  overlay.scene.add(group);
  card.root.visible = false; card.shadow.visible = false;
  if (o.sound !== false) { const ids = st.sfx; try { audio.sfx(ids[(Math.random() * ids.length) | 0], { vol: 0.8 }); } catch { /* audio not ready */ } }
  const end = Math.max(R.life[1] + 0.2, ...R.sprays.map((s) => s.life[1] + 0.5)) + (R.burn ? 0.4 : 0);
  let t = 0, dead = false;
  const S: Shatter = {
    group,
    update(dt: number) {
      if (dead) return false;
      t += dt; U.uT.value = t; for (const d of dots) d.uT.value = t;
      if (t > end) { S.dispose(); return false; }
      return true;
    },
    dispose() { if (dead) return; dead = true; group.removeFromParent(); for (const x of own) x.dispose(); },
  };
  return S;
}
