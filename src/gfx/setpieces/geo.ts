// SETPIECES geometry toolkit: real modelling operations for hand-made landmarks, all in metres (+Y up).
//   surface()  parametric grid surface (smooth normals from the grid, metre UVs from arc lengths)
//   lathe()    revolved profile with displacement (towers, bollards, domes, lenses)
//   loft()     cross-section swept along a spline with rotation-minimising frames, per-ring scale/twist and
//              displacement (bones, ribs, crab legs, masts, roots, rope)
//   tube()     round loft (ropes, rails, rigging)
//   chamferBox() bevelled box (planks, beams, blocks) · extrude() bevelled extrusion of a 2D outline
//   sdfMesh()  implicit-surface sculpting (smooth unions/subtractions) polygonised with surface nets (skulls, shells)
//   bakeAO()   voxel ambient occlusion baked into aMask.x (crevices, overhangs, contact with the ground)
// Geometry carries position, normal, uv (metres) and aMask (x AO, y moss, z crust, w reveal) for spMat.
import * as THREE from 'three';

export type Mask = [number, number, number, number];
export const MASK0: Mask = [1, 1, 1, 0];
const V3 = THREE.Vector3;

// ------------------------------------------------------------------------------------------------ noise
function hash3(x: number, y: number, z: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + z * 1274126177 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** 3D value noise 0..1 */
export function noise3(x: number, y: number, z: number, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let xf = x - xi, yf = y - yi, zf = z - zi; xf = xf * xf * (3 - 2 * xf); yf = yf * yf * (3 - 2 * yf); zf = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi, s), hash3(xi + 1, yi, zi, s), xf), l(hash3(xi, yi + 1, zi, s), hash3(xi + 1, yi + 1, zi, s), xf), yf),
    l(l(hash3(xi, yi, zi + 1, s), hash3(xi + 1, yi, zi + 1, s), xf), l(hash3(xi, yi + 1, zi + 1, s), hash3(xi + 1, yi + 1, zi + 1, s), xf), yf), zf);
}
/** fbm -1..1 */
export function fbm3(x: number, y: number, z: number, oct = 3, s = 0) {
  let a = 0.5, f = 1, t = 0, n = 0;
  for (let i = 0; i < oct; i++) { t += a * (noise3(x * f, y * f, z * f, s + i * 31) * 2 - 1); n += a; a *= 0.5; f *= 2.07; }
  return t / n;
}
/** ridged noise 0..1 (cracks, fibres) */
export function ridge3(x: number, y: number, z: number, s = 0) { return 1 - Math.abs(noise3(x, y, z, s) * 2 - 1); }
export class Rand {
  s: number; constructor(seed = 1) { this.s = (seed * 9973 + 7) >>> 0; }
  next() { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  r(a = 0, b = 1) { return a + (b - a) * this.next(); }
  i(a: number, b: number) { return Math.floor(this.r(a, b + 1)); }
  pick<T>(a: readonly T[]) { return a[Math.floor(this.next() * a.length)]; }
}

// ------------------------------------------------------------------------------------------------ geometry assembly
const _v = new V3(), _n = new V3(), _m3 = new THREE.Matrix3();
/** growable mesh data for one material part */
export class Geo {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; msk: number[] = []; idx: number[] = [];
  get count() { return this.pos.length / 3; }
  get tris() { return this.idx.length / 3; }
  /** append a BufferGeometry (position, normal, [uv], [aMask]) through matrix m; mask = constant or fn(world p, world n) */
  add(g: THREE.BufferGeometry, m?: THREE.Matrix4 | null, mask?: Mask | ((p: THREE.Vector3, n: THREE.Vector3) => Mask), uvS = 1) {
    const P = g.attributes.position as THREE.BufferAttribute, N = g.attributes.normal as THREE.BufferAttribute | undefined;
    const U = g.attributes.uv as THREE.BufferAttribute | undefined, M = g.attributes.aMask as THREE.BufferAttribute | undefined;
    if (m) _m3.getNormalMatrix(m);
    const base = this.count; const fn = typeof mask === 'function' ? mask : null; const cm = (mask as Mask) ?? MASK0;
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i); if (m) _v.applyMatrix4(m);
      if (N) { _n.fromBufferAttribute(N, i); if (m) _n.applyMatrix3(_m3).normalize(); } else _n.set(0, 1, 0);
      this.pos.push(_v.x, _v.y, _v.z); this.nrm.push(_n.x, _n.y, _n.z);
      this.uv.push(U ? U.getX(i) * uvS : 0, U ? U.getY(i) * uvS : 0);
      const k = fn ? fn(_v, _n) : M ? [M.getX(i), M.getY(i), M.getZ(i), M.getW(i)] : cm;
      this.msk.push(k[0], k[1], k[2], k[3]);
    }
    if (g.index) { const I = g.index.array; for (let i = 0; i < I.length; i++) this.idx.push(base + I[i]); }
    else for (let i = 0; i < P.count; i++) this.idx.push(base + i);
    return this;
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aMask', new THREE.Float32BufferAttribute(this.msk, 4));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}
/** Matrix from position, yaw/pitch/roll (YXZ), scale */
export function mat(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V3(sx, sy, sz));
}
/** Matrix placing local +Y along a->b (a cylinder/loft built along +Y from 0..len) */
export function matAlong(a: THREE.Vector3, b: THREE.Vector3, roll = 0) {
  const d = new V3().subVectors(b, a); const len = d.length(); d.normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d);
  if (roll) q.multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), roll));
  return { m: new THREE.Matrix4().compose(a, q, new V3(1, 1, 1)), len };
}

// ------------------------------------------------------------------------------------------------ surfaces
export interface SurfOpts {
  wrapU?: boolean; wrapV?: boolean; /** flip winding */ flip?: boolean; /** uv mode: arc lengths in metres (default) */ uvU?: number; uvV?: number;
  /** leave out quads (openings): called with the quad's corner params */ skip?: (u0: number, v0: number, u1: number, v1: number) => boolean;
}
/** Parametric grid surface f(i/nu, j/nv) -> point; (nu+1) x (nv+1) samples. Normals from grid neighbours (wrap aware),
 *  uv = arc length along u (per row) and v (per column) in metres. Outward = (dP/du x dP/dv) unless flip. */
export function surface(nu: number, nv: number, f: (u: number, v: number, out: THREE.Vector3) => void, o: SurfOpts = {}): THREE.BufferGeometry {
  const W = nu + 1, H = nv + 1; const P = new Float32Array(W * H * 3); const t = new V3();
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { f(i / nu, j / nv, t); const k = (j * W + i) * 3; P[k] = t.x; P[k + 1] = t.y; P[k + 2] = t.z; }
  const get = (i: number, j: number, out: THREE.Vector3) => {
    if (o.wrapU) i = ((i % nu) + nu) % nu; else i = Math.max(0, Math.min(nu, i));
    if (o.wrapV) j = ((j % nv) + nv) % nv; else j = Math.max(0, Math.min(nv, j));
    const k = (j * W + i) * 3; return out.set(P[k], P[k + 1], P[k + 2]);
  };
  const N = new Float32Array(W * H * 3); const a = new V3(), b = new V3(), c = new V3(), d = new V3(), du = new V3(), dv = new V3(), n = new V3();
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    get(i + 1, j, a); get(i - 1, j, b); du.subVectors(a, b); if (du.lengthSq() < 1e-14) { get(i + 1, j + (j < nv ? 1 : -1), a); get(i - 1, j + (j < nv ? 1 : -1), b); du.subVectors(a, b); }
    get(i, j + 1, c); get(i, j - 1, d); dv.subVectors(c, d); if (dv.lengthSq() < 1e-14) { get(i + (i < nu ? 1 : -1), j + 1, c); get(i + (i < nu ? 1 : -1), j - 1, d); dv.subVectors(c, d); }
    n.crossVectors(du, dv); if (o.flip) n.negate(); n.normalize(); const k = (j * W + i) * 3; N[k] = n.x; N[k + 1] = n.y; N[k + 2] = n.z;
  }
  // uvs: arc lengths along rows / columns
  const UV = new Float32Array(W * H * 2);
  for (let j = 0; j < H; j++) { let s = 0; for (let i = 0; i < W; i++) { if (i) { get(i, j, a); get(i - 1, j, b); s += a.distanceTo(b); } UV[(j * W + i) * 2] = s * (o.uvU ?? 1); } }
  for (let i = 0; i < W; i++) { let s = 0; for (let j = 0; j < H; j++) { if (j) { get(i, j, a); get(i, j - 1, b); s += a.distanceTo(b); } UV[(j * W + i) * 2 + 1] = s * (o.uvV ?? 1); } }
  const idx: number[] = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const p0 = j * W + i, p1 = p0 + 1, p2 = p0 + W, p3 = p2 + 1;
    if (o.skip && o.skip(i / nu, j / nv, (i + 1) / nu, (j + 1) / nv)) continue;
    if (o.flip) idx.push(p0, p2, p1, p1, p2, p3); else idx.push(p0, p1, p2, p1, p3, p2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  g.setIndex(idx); return g;
}

/** Revolve a profile [[r, y], ...] (bottom -> top) around +Y. disp(angle, y, r) -> radial offset (m).
 *  phi0/phi = angular range (partial lathes), seg = radial segments. Normals face outward. */
export function lathe(profile: number[][], seg: number, o: { phi0?: number; phi?: number; disp?: (a: number, y: number, r: number) => number; flip?: boolean; skip?: SurfOpts['skip'] } = {}) {
  const full = o.phi == null || o.phi >= Math.PI * 2 - 1e-6; const phi0 = o.phi0 ?? 0, phi = o.phi ?? Math.PI * 2;
  const nv = profile.length - 1;
  return surface(seg, nv, (u, v, out) => {
    const j = Math.round(v * nv); const [r, y] = profile[j]; const a = phi0 + u * phi;
    const rr = r + (o.disp ? o.disp(a, y, r) : 0);
    out.set(Math.sin(a) * rr, y, Math.cos(a) * rr);
  }, { wrapU: full, flip: !!o.flip, skip: o.skip });
}

/** Rotation-minimising frames along a polyline (tangent T, normal N, binormal B). */
export function frames(pts: THREE.Vector3[], up = new V3(0, 1, 0)) {
  const n = pts.length; const T: THREE.Vector3[] = [], N: THREE.Vector3[] = [], B: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) T.push(new V3().subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize());
  let nn = up.clone().addScaledVector(T[0], -up.dot(T[0])); if (nn.lengthSq() < 1e-6) nn = new V3(1, 0, 0).addScaledVector(T[0], -T[0].x); nn.normalize();
  N.push(nn); B.push(new V3().crossVectors(T[0], nn).normalize());
  for (let i = 1; i < n; i++) { // double reflection (Wang et al.)
    const v1 = new V3().subVectors(pts[i], pts[i - 1]); const c1 = v1.dot(v1) || 1e-9;
    const rL = N[i - 1].clone().addScaledVector(v1, (-2 / c1) * v1.dot(N[i - 1])); const tL = T[i - 1].clone().addScaledVector(v1, (-2 / c1) * v1.dot(T[i - 1]));
    const v2 = new V3().subVectors(T[i], tL); const c2 = v2.dot(v2) || 1e-9;
    const ni = rL.addScaledVector(v2, (-2 / c2) * v2.dot(rL)).normalize(); N.push(ni); B.push(new V3().crossVectors(T[i], ni).normalize());
  }
  return { T, N, B };
}
/** Resample a smooth curve through pts into n points (Catmull-Rom, centripetal). */
export function spline(pts: THREE.Vector3[], n: number, closed = false) {
  if (pts.length === 2) { const out: THREE.Vector3[] = []; for (let i = 0; i <= n; i++) out.push(pts[0].clone().lerp(pts[1], i / n)); return out; }
  const c = new THREE.CatmullRomCurve3(pts, closed, 'centripetal'); return c.getSpacedPoints(n);
}
export interface LoftOpts {
  /** rings along the path (path is resampled), default = pts.length - 1 */ seg?: number;
  /** per-ring scale of the section (number or [sx, sy]) */ scale?: (t: number) => number | [number, number];
  /** per-ring twist (rad) */ twist?: (t: number) => number;
  /** radial displacement (m) at path t, section parameter s (0..1), point p (before displacement) */ disp?: (t: number, s: number, p: THREE.Vector3) => number;
  up?: THREE.Vector3; capStart?: boolean; capEnd?: boolean; closed?: boolean;
}
/** Sweep a closed 2D section (CCW, x along frame N, y along frame B) along a path. Returns outward-facing surface. */
export function loft(path: THREE.Vector3[], section: THREE.Vector2[], o: LoftOpts = {}) {
  const seg = o.seg ?? path.length - 1; const pts = o.seg != null ? spline(path, seg, o.closed) : path.map((p) => p.clone());
  const { N, B } = frames(pts, o.up); const ns = section.length;
  const g = surface(ns, pts.length - 1, (u, v, out) => {
    const i = Math.round(v * (pts.length - 1)); const k = Math.round(u * ns) % ns; const t = i / (pts.length - 1);
    const sc = o.scale ? o.scale(t) : 1; const sx = typeof sc === 'number' ? sc : sc[0], sy = typeof sc === 'number' ? sc : sc[1];
    let x = section[k].x * sx, y = section[k].y * sy;
    if (o.twist) { const a = o.twist(t), c = Math.cos(a), s = Math.sin(a); const x2 = x * c - y * s; y = x * s + y * c; x = x2; }
    out.copy(pts[i]).addScaledVector(N[i], x).addScaledVector(B[i], y);
    if (o.disp) { const d = o.disp(t, k / ns, out); if (d) { const r = Math.hypot(x, y) || 1; out.addScaledVector(N[i], (x / r) * d).addScaledVector(B[i], (y / r) * d); } }
  }, { wrapU: true });
  if (!o.capStart && !o.capEnd) return g;
  const parts = [g];
  const P = g.attributes.position as THREE.BufferAttribute; const W = ns + 1;
  for (const end of [0, 1]) {
    if ((end === 0 && !o.capStart) || (end === 1 && !o.capEnd)) continue;
    const row = end ? pts.length - 1 : 0; const ring: THREE.Vector3[] = [];
    for (let k = 0; k < ns; k++) ring.push(new V3().fromBufferAttribute(P, row * W + k));
    parts.push(capFan(ring, end ? 1 : -1, end ? pts[pts.length - 1].clone().sub(pts[pts.length - 2]) : pts[0].clone().sub(pts[1])));
  }
  return merge(parts);
}
/** flat fan cap over a ring (dir = outward axis) */
export function capFan(ring: THREE.Vector3[], _s: number, dir: THREE.Vector3) {
  const c = ring.reduce((a, p) => a.add(p), new V3()).multiplyScalar(1 / ring.length); dir.normalize();
  const pos: number[] = [c.x, c.y, c.z], nrm: number[] = [dir.x, dir.y, dir.z], uv: number[] = [0, 0], idx: number[] = [];
  const t1 = new V3().crossVectors(dir, Math.abs(dir.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0)).normalize(); const t2 = new V3().crossVectors(dir, t1);
  ring.forEach((p) => { pos.push(p.x, p.y, p.z); nrm.push(dir.x, dir.y, dir.z); const d = p.clone().sub(c); uv.push(d.dot(t1), d.dot(t2)); });
  for (let k = 0; k < ring.length; k++) {
    const a = 1 + k, b = 1 + ((k + 1) % ring.length);
    const cr = new V3().subVectors(ring[(k + 1) % ring.length], ring[k]).cross(new V3().subVectors(c, ring[k]));
    if (cr.dot(dir) >= 0) idx.push(a, b, 0); else idx.push(b, a, 0);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
/** circle / ellipse / superellipse section (n points, CCW) */
export function ring(n: number, rx = 1, ry = rx, pow = 2, phase = 0) {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < n; i++) { const a = phase + (i / n) * Math.PI * 2; const c = Math.cos(a), s = Math.sin(a); out.push(new THREE.Vector2(Math.sign(c) * Math.pow(Math.abs(c), 2 / pow) * rx, Math.sign(s) * Math.pow(Math.abs(s), 2 / pow) * ry)); }
  return out;
}
/** Round tube along points with radius r (number or fn of t). */
export function tube(pts: THREE.Vector3[], r: number | ((t: number) => number), radial = 6, o: LoftOpts = {}) {
  const rf = typeof r === 'number' ? () => r : r;
  return loft(pts, ring(radial, 1), { ...o, scale: (t) => rf(t) });
}

// ------------------------------------------------------------------------------------------------ hard-surface
/** Chamfered box centred on the origin (w x h x d, chamfer e): 44 tris, flat normals, box-projected metre UVs.
 *  `grainY` maps the long axis to v (planks: grain along the length). */
export function chamferBox(w: number, h: number, d: number, e = 0.02) {
  const a = w / 2, b = h / 2, c = d / 2; e = Math.min(e, a * 0.45, b * 0.45, c * 0.45);
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
  const L = w >= h && w >= d ? 0 : h >= d ? 1 : 2; // long axis: grain runs along v
  const push = (vs: number[][]) => {
    const p = vs.map((v) => new V3(v[0], v[1], v[2])); const n = new V3().subVectors(p[1], p[0]).cross(new V3().subVectors(p[2], p[0])).normalize();
    const base = pos.length / 3; const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    const A = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2; const plane = [0, 1, 2].filter((k) => k !== A);
    for (const q of p) {
      pos.push(q.x, q.y, q.z); nrm.push(n.x, n.y, n.z);
      const co = [q.x, q.y, q.z];
      if (plane.includes(L)) { const other = plane[0] === L ? plane[1] : plane[0]; uv.push(co[other] + (A === 1 ? 0.37 : 0), co[L]); }
      else uv.push(co[plane[0]], co[plane[1]]);
    }
    if (p.length === 3) idx.push(base, base + 1, base + 2); else idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const A = a - e, B = b - e, Cc = c - e;
  // 6 faces
  push([[a, -B, Cc], [a, -B, -Cc], [a, B, -Cc], [a, B, Cc]]); push([[-a, -B, -Cc], [-a, -B, Cc], [-a, B, Cc], [-a, B, -Cc]]);
  push([[-A, b, Cc], [A, b, Cc], [A, b, -Cc], [-A, b, -Cc]]); push([[-A, -b, -Cc], [A, -b, -Cc], [A, -b, Cc], [-A, -b, Cc]]);
  push([[-A, -B, c], [A, -B, c], [A, B, c], [-A, B, c]]); push([[A, -B, -c], [-A, -B, -c], [-A, B, -c], [A, B, -c]]);
  // 12 edge bevels
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) { // edges along z
    const q = [[sx * a, sy * B, -Cc], [sx * a, sy * B, Cc], [sx * A, sy * b, Cc], [sx * A, sy * b, -Cc]]; push(sx * sy > 0 ? [q[1], q[0], q[3], q[2]] : q);
  }
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) { // edges along x
    const q = [[-A, sy * b, sz * Cc], [A, sy * b, sz * Cc], [A, sy * B, sz * c], [-A, sy * B, sz * c]]; push(sy * sz > 0 ? [q[1], q[0], q[3], q[2]] : q);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { // edges along y
    const q = [[sx * A, -B, sz * c], [sx * A, B, sz * c], [sx * a, B, sz * Cc], [sx * a, -B, sz * Cc]]; push(sx * sz > 0 ? [q[1], q[0], q[3], q[2]] : q);
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { // 8 corners
    const q = [[sx * a, sy * B, sz * Cc], [sx * A, sy * b, sz * Cc], [sx * A, sy * B, sz * c]]; push(sx * sy * sz > 0 ? q : [q[1], q[0], q[2]]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
/** Extrude a 2D outline (xy, metres) along +z (centred) with a bevel; metre UVs. */
export function extrude(shape: THREE.Shape, depth: number, bevel = 0, o: { curveSegments?: number; bevelSegments?: number } = {}) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: o.bevelSegments ?? 2, curveSegments: o.curveSegments ?? 10 });
  g.translate(0, 0, -depth / 2);
  return g;
}
/** Merge geometries (position/normal/uv/[aMask]) into one indexed geometry. */
export function merge(list: THREE.BufferGeometry[]) {
  const G = new Geo(); for (const g of list) G.add(g); const out = G.geometry(); if (!list.some((g) => g.attributes.aMask)) out.deleteAttribute('aMask'); return out;
}
/** displace vertices along their normals by fn(p, n) (m); normals are NOT recomputed (keeps seams smooth) */
export function displace(g: THREE.BufferGeometry, fn: (p: THREE.Vector3, n: THREE.Vector3) => number) {
  const P = g.attributes.position as THREE.BufferAttribute, N = g.attributes.normal as THREE.BufferAttribute; const p = new V3(), n = new V3();
  for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i); const d = fn(p, n); P.setXYZ(i, p.x + n.x * d, p.y + n.y * d, p.z + n.z * d); }
  P.needsUpdate = true; return g;
}
/** smooth normals across coincident vertices (weld by position) while keeping uv seams */
export function smoothNormals(g: THREE.BufferGeometry, eps = 1e-4) {
  g.computeVertexNormals();
  const P = g.attributes.position as THREE.BufferAttribute, N = g.attributes.normal as THREE.BufferAttribute;
  const map = new Map<string, number[]>(); const key = (i: number) => `${Math.round(P.getX(i) / eps)},${Math.round(P.getY(i) / eps)},${Math.round(P.getZ(i) / eps)}`;
  for (let i = 0; i < P.count; i++) { const k = key(i); let a = map.get(k); if (!a) map.set(k, (a = [])); a.push(i); }
  const n = new V3();
  for (const list of map.values()) { if (list.length < 2) continue; n.set(0, 0, 0); for (const i of list) n.x += N.getX(i), n.y += N.getY(i), n.z += N.getZ(i); n.normalize(); for (const i of list) N.setXYZ(i, n.x, n.y, n.z); }
  N.needsUpdate = true; return g;
}

// ------------------------------------------------------------------------------------------------ SDF sculpting
export type SDF = (x: number, y: number, z: number) => number;
export const sd = {
  sphere: (cx: number, cy: number, cz: number, r: number): SDF => (x, y, z) => Math.hypot(x - cx, y - cy, z - cz) - r,
  /** ellipsoid (approximate distance) */
  ellipsoid: (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): SDF => (x, y, z) => {
    const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz; const k0 = Math.hypot(px, py, pz); const k1 = Math.hypot(px / rx, py / ry, pz / rz);
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  },
  /** capsule a->b with radii ra/rb (round cone) */
  capsule: (ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb = ra): SDF => {
    const bax = bx - ax, bay = by - ay, baz = bz - az; const L2 = bax * bax + bay * bay + baz * baz || 1e-9;
    return (x, y, z) => { const pax = x - ax, pay = y - ay, paz = z - az; const h = Math.max(0, Math.min(1, (pax * bax + pay * bay + paz * baz) / L2));
      return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - (ra + (rb - ra) * h); };
  },
  box: (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, r = 0): SDF => (x, y, z) => {
    const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r, qz = Math.abs(z - cz) - hz + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
  },
  torus: (cx: number, cy: number, cz: number, R: number, r: number): SDF => (x, y, z) => Math.hypot(Math.hypot(x - cx, z - cz) - R, y - cy) - r,
  plane: (ny: number, h: number): SDF => (_x, y) => (y - h) * ny,
};
/** smooth union / subtraction / intersection (polynomial smin, k = blend radius in metres) */
export const smin = (a: number, b: number, k: number) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
export const union = (k: number, ...f: SDF[]): SDF => (x, y, z) => { let d = f[0](x, y, z); for (let i = 1; i < f.length; i++) d = smin(d, f[i](x, y, z), k); return d; };
export const subtract = (k: number, a: SDF, ...b: SDF[]): SDF => (x, y, z) => { let d = a(x, y, z); for (const f of b) d = smax(d, -f(x, y, z), k); return d; };

/** Polygonise an SDF with surface nets over [min, max] at `cell` metres. Normals from the field gradient. */
export function sdfMesh(f: SDF, min: THREE.Vector3, max: THREE.Vector3, cell: number, o: { smooth?: number } = {}) {
  const nx = Math.max(2, Math.ceil((max.x - min.x) / cell) + 1), ny = Math.max(2, Math.ceil((max.y - min.y) / cell) + 1), nz = Math.max(2, Math.ceil((max.z - min.z) / cell) + 1);
  const F = new Float32Array(nx * ny * nz); const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[at(i, j, k)] = f(min.x + i * cell, min.y + j * cell, min.z + k * cell);
  const vid = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1); const cid = (i: number, j: number, k: number) => (k * (ny - 1) + j) * (nx - 1) + i;
  const pos: number[] = [];
  const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const val = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0; for (let c = 0; c < 8; c++) { const d = F[at(i + corner[c][0], j + corner[c][1], k + corner[c][2])]; val[c] = d; if (d < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (const [a, b] of edges) {
      const da = val[a], db = val[b]; if ((da < 0) === (db < 0)) continue;
      const t = da / (da - db); sx += corner[a][0] + (corner[b][0] - corner[a][0]) * t; sy += corner[a][1] + (corner[b][1] - corner[a][1]) * t; sz += corner[a][2] + (corner[b][2] - corner[a][2]) * t; cnt++;
    }
    vid[cid(i, j, k)] = pos.length / 3;
    pos.push(min.x + (i + sx / cnt) * cell, min.y + (j + sy / cnt) * cell, min.z + (k + sz / cnt) * cell);
  }
  const idx: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { // x edges
    const d0 = F[at(i, j, k)], d1 = F[at(i + 1, j, k)]; if ((d0 < 0) === (d1 < 0)) continue;
    quad(vid[cid(i, j - 1, k - 1)], vid[cid(i, j, k - 1)], vid[cid(i, j, k)], vid[cid(i, j - 1, k)], d0 < 0);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { // y edges
    const d0 = F[at(i, j, k)], d1 = F[at(i, j + 1, k)]; if ((d0 < 0) === (d1 < 0)) continue;
    quad(vid[cid(i - 1, j, k - 1)], vid[cid(i - 1, j, k)], vid[cid(i, j, k)], vid[cid(i, j, k - 1)], d0 < 0);
  }
  for (let k = 0; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { // z edges
    const d0 = F[at(i, j, k)], d1 = F[at(i, j, k + 1)]; if ((d0 < 0) === (d1 < 0)) continue;
    quad(vid[cid(i - 1, j - 1, k)], vid[cid(i, j - 1, k)], vid[cid(i, j, k)], vid[cid(i - 1, j, k)], d0 < 0);
  }
  // optional laplacian relax (keeps the silhouette, removes stair noise)
  const nv = pos.length / 3;
  for (let it = 0; it < (o.smooth ?? 1); it++) {
    const acc = new Float32Array(nv * 3), cnt = new Uint16Array(nv);
    for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const a = idx[t + e], b = idx[t + ((e + 1) % 3)]; acc[a * 3] += pos[b * 3]; acc[a * 3 + 1] += pos[b * 3 + 1]; acc[a * 3 + 2] += pos[b * 3 + 2]; cnt[a]++; acc[b * 3] += pos[a * 3]; acc[b * 3 + 1] += pos[a * 3 + 1]; acc[b * 3 + 2] += pos[a * 3 + 2]; cnt[b]++; }
    for (let v = 0; v < nv; v++) if (cnt[v]) for (let c = 0; c < 3; c++) pos[v * 3 + c] = pos[v * 3 + c] * 0.5 + (acc[v * 3 + c] / cnt[v]) * 0.5;
  }
  // normals from the field gradient
  const nrm: number[] = []; const h = cell * 0.5;
  for (let v = 0; v < nv; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const gx = f(x + h, y, z) - f(x - h, y, z), gy = f(x, y + h, z) - f(x, y - h, z), gz = f(x, y, z + h) - f(x, y, z - h); const l = Math.hypot(gx, gy, gz) || 1;
    nrm.push(gx / l, gy / l, gz / l);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(nv * 2), 2)); g.setIndex(idx);
  return g;
}

// ------------------------------------------------------------------------------------------------ baked AO
/** Voxel ambient occlusion over several geometries (in a shared space), written to aMask.x (multiplied in).
 *  cell = voxel size (m), dist = max occluder distance, ground = y of an implicit ground plane (null = none). */
export function bakeAO(list: { geo: THREE.BufferGeometry; m?: THREE.Matrix4 }[], o: { cell?: number; dist?: number; rays?: number; ground?: number | null; strength?: number; min?: number } = {}) {
  const box = new THREE.Box3(); const tmp = new V3();
  for (const it of list) { const P = it.geo.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { tmp.fromBufferAttribute(P, i); if (it.m) tmp.applyMatrix4(it.m); box.expandByPoint(tmp); } }
  if (box.isEmpty()) return;
  const dist = o.dist ?? 3; box.expandByScalar(dist * 0.5);
  const size = box.getSize(new V3()); let cell = o.cell ?? 0.25;
  while ((size.x / cell) * (size.y / cell) * (size.z / cell) > 2.5e6) cell *= 1.25;
  const nx = Math.ceil(size.x / cell) + 1, ny = Math.ceil(size.y / cell) + 1, nz = Math.ceil(size.z / cell) + 1;
  const vox = new Uint8Array(nx * ny * nz); const mn = box.min;
  const mark = (x: number, y: number, z: number) => { const i = Math.floor((x - mn.x) / cell), j = Math.floor((y - mn.y) / cell), k = Math.floor((z - mn.z) / cell); if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) vox[(k * ny + j) * nx + i] = 1; };
  const a = new V3(), b = new V3(), c = new V3(), p = new V3();
  for (const it of list) { // rasterise triangles by sampling
    const P = it.geo.attributes.position as THREE.BufferAttribute; const I = it.geo.index;
    const tri = (ia: number, ib: number, ic: number) => {
      a.fromBufferAttribute(P, ia); b.fromBufferAttribute(P, ib); c.fromBufferAttribute(P, ic); if (it.m) { a.applyMatrix4(it.m); b.applyMatrix4(it.m); c.applyMatrix4(it.m); }
      const L = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)); const n = Math.max(1, Math.ceil(L / (cell * 0.6)));
      for (let s = 0; s <= n; s++) for (let t = 0; s + t <= n; t++) { const u = s / n, v = t / n; p.copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v); mark(p.x, p.y, p.z); }
    };
    if (I) for (let t = 0; t < I.count; t += 3) tri(I.getX(t), I.getX(t + 1), I.getX(t + 2)); else for (let t = 0; t < P.count; t += 3) tri(t, t + 1, t + 2);
  }
  // hemisphere directions (fibonacci), cosine-ish weighting
  const R = o.rays ?? 20; const dirs: THREE.Vector3[] = [];
  for (let i = 0; i < R; i++) { const z = 1 - (i + 0.5) / R; const r = Math.sqrt(1 - z * z); const ph = i * 2.399963; dirs.push(new V3(Math.cos(ph) * r, Math.sin(ph) * r, z)); }
  const steps = Math.ceil(dist / cell); const str = o.strength ?? 1; const ground = o.ground ?? null; const minAO = o.min ?? 0.18;
  const n = new V3(), t1 = new V3(), t2 = new V3(), d = new V3(), q = new V3();
  for (const it of list) {
    const g = it.geo; const P = g.attributes.position as THREE.BufferAttribute, N = g.attributes.normal as THREE.BufferAttribute;
    if (!g.attributes.aMask) { const arr = new Float32Array(P.count * 4); for (let i = 0; i < P.count; i++) arr.set(MASK0, i * 4); g.setAttribute('aMask', new THREE.BufferAttribute(arr, 4)); }
    const M = g.attributes.aMask as THREE.BufferAttribute; const nm = it.m ? new THREE.Matrix3().getNormalMatrix(it.m) : null;
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i); if (it.m) { p.applyMatrix4(it.m); n.applyMatrix3(nm!).normalize(); }
      t1.set(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0).cross(n).normalize(); t2.crossVectors(n, t1);
      let occ = 0, wsum = 0;
      for (const dir of dirs) {
        d.copy(t1).multiplyScalar(dir.x).addScaledVector(t2, dir.y).addScaledVector(n, dir.z); const w = dir.z; wsum += w;
        q.copy(p).addScaledVector(n, cell * 1.2);
        for (let s = 1; s <= steps; s++) {
          q.addScaledVector(d, cell);
          if (ground != null && q.y < ground) { occ += w * (1 - (s / steps) * 0.6); break; }
          const ii = Math.floor((q.x - mn.x) / cell), jj = Math.floor((q.y - mn.y) / cell), kk = Math.floor((q.z - mn.z) / cell);
          if (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz) break;
          if (vox[(kk * ny + jj) * nx + ii]) { occ += w * (1 - (s / steps) * 0.75); break; }
        }
      }
      const ao = Math.max(minAO, 1 - (occ / wsum) * str);
      M.setX(i, M.getX(i) * ao);
    }
    M.needsUpdate = true;
  }
}

// ------------------------------------------------------------------------------------------------ small helpers
/** rotate / scale / offset a geometry's uvs in place (swap = rotate 90deg: grain along the other axis) */
export function uvXform(g: THREE.BufferGeometry, o: { swap?: boolean; su?: number; sv?: number; ou?: number; ov?: number }) {
  const U = g.attributes.uv as THREE.BufferAttribute; if (!U) return g;
  for (let i = 0; i < U.count; i++) { let u = U.getX(i), v = U.getY(i); if (o.swap) { const t = u; u = v; v = t; } U.setXY(i, u * (o.su ?? 1) + (o.ou ?? 0), v * (o.sv ?? 1) + (o.ov ?? 0)); }
  U.needsUpdate = true; return g;
}
/** torus ring around +Y at height y (ring radius R, tube radius r) */
export function torusRing(R: number, r: number, y: number, seg: number, tseg = 6, o: { phi0?: number; phi?: number } = {}) {
  const prof: number[][] = []; for (let i = 0; i <= tseg; i++) { const t = (i / tseg) * Math.PI * 2; prof.push([R + Math.cos(t) * r, y + Math.sin(t) * r]); }
  return lathe(prof, seg, o);
}
/** a quad (two triangles) a-b-c-d (CCW seen from the front), metre uvs */
export function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) {
  return surface(1, 1, (u, v, out) => { const p = a.clone().lerp(b, u); const q = d.clone().lerp(c, u); out.copy(p.lerp(q, v)); });
}
export const smooth01 = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
