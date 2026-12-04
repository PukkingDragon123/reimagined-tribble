// Kit: build low-poly geometry for the world material. Every primitive is tagged with an atlas tile, a tint and
// effects; UVs are generated at constant world texel density (gfx/tex TEXEL px/m), so pixels are the same size on a
// barrel, a house and a ship. A kit merges into ONE indexed BufferGeometry -> one draw call (+ one for ink).
//   const k = new Kit(seed);
//   k.box(1, 2, 1, { t: 'plaster', c: '#f2c9a0' }, 0, 1, 0);           // centred box
//   k.at(2, 0, 0, Math.PI / 2, () => k.cyl(0.1, 0.1, 3, 8, { t: 'wood', rot: true }, 0, 1.5, 0));
//   const mesh = k.build('solid', { ink: true });
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { atlas, TEXEL, type TexKey } from '../tex';
import { worldMat, worldDepthMat, addInk, isWorldMat, smoothNormalGeometry, inkMat, type WorldVariant } from './worldmat';
import { Rng, hash2 } from '../../core/util';

export interface Surf {
  t: TexKey;                                   // atlas tile
  c?: THREE.ColorRepresentation;               // tint (sRGB), default white
  e?: number;                                  // emissive (>0 lit at night, <0 always)
  sway?: number | ((x: number, y: number, z: number) => number); // wind weight (fn gets the primitive's LOCAL vertex position, pre-transform)
  swayV?: ArrayLike<number>;                   // per-vertex wind weights (overrides sway)
  d?: number;                                  // texel density px/m (default TEXEL)
  uv?: 'box' | 'world' | 'cyl' | 'keep';       // box: per-face local projection; world: kit-space projection; cyl: around+along; keep: geometry uv * su/sv
  rot?: boolean;                               // swap u/v (grain runs vertically)
  su?: number; sv?: number;                    // repeats for 'keep'
  jit?: number;                                // per-primitive brightness jitter
  /** per-vertex colour multiplier from the primitive's LOCAL position (weathering gradients: damp, salt, streaks) */
  shade?: (x: number, y: number, z: number) => number | [number, number, number];
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _n3 = new THREE.Matrix3();
const _v = new THREE.Vector3(), _nv = new THREE.Vector3(), _c = new THREE.Color();
/** Matrix from position, yaw-pitch-roll (YXZ order), scale. */
export function mat4(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

// cached primitive geometries
const G = new Map<string, THREE.BufferGeometry>();
const gget = (k: string, f: () => THREE.BufferGeometry) => { let g = G.get(k); if (!g) { g = f(); G.set(k, g); } return g; };
export const prim = {
  box: () => gget('box', () => new THREE.BoxGeometry(1, 1, 1)),
  cyl: (seg: number, open = false) => gget('cyl' + seg + open, () => new THREE.CylinderGeometry(1, 1, 1, seg, 1, open)),
  cone: (seg: number) => gget('cone' + seg, () => new THREE.ConeGeometry(1, 1, seg, 1)),
  sphere: (w: number, h: number) => gget('sph' + w + h, () => new THREE.SphereGeometry(1, w, h)),
  plane: () => gget('plane', () => new THREE.PlaneGeometry(1, 1)),
  grid: (nx: number, ny: number) => gget('grid' + nx + 'x' + ny, () => new THREE.PlaneGeometry(1, 1, nx, ny)),
};

export class Kit {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; col: number[] = []; tile: number[] = []; fx: number[] = []; idx: number[] = [];
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  rng: Rng;
  constructor(seed = 1) { this.rng = new Rng(seed * 9973 + 7); }
  r() { return this.rng.next(); }
  rr(a: number, b: number) { return a + (b - a) * this.rng.next(); }
  get empty() { return this.pos.length === 0; }
  get vertexCount() { return this.pos.length / 3; }
  /** Run fn with an extra transform (position + yaw [+ pitch, roll] [+ scale]). */
  at(x: number, y: number, z: number, ry: number, fn: () => void, rx = 0, rz = 0, s = 1) { return this.with(mat4(x, y, z, rx, ry, rz, s), fn); }
  with(m: THREE.Matrix4, fn: () => void) { this.stack.push(this.top.clone().multiply(m)); try { fn(); } finally { this.stack.pop(); } return this; }
  get top() { return this.stack[this.stack.length - 1]; }

  /** Append a geometry (not modified) with a surface, through local matrix m (and the current at() stack). */
  add(geo: THREE.BufferGeometry, s: Surf, m?: THREE.Matrix4) {
    const full = m ? _m.multiplyMatrices(this.top, m) : _m.copy(this.top);
    full.decompose(_p, _q, _s); const sx = Math.abs(_s.x), sy = Math.abs(_s.y), sz = Math.abs(_s.z);
    _n3.getNormalMatrix(full);
    const P = geo.attributes.position as THREE.BufferAttribute, N = geo.attributes.normal as THREE.BufferAttribute | undefined, U = geo.attributes.uv as THREE.BufferAttribute | undefined;
    const VC = geo.attributes.color as THREE.BufferAttribute | undefined; // per-vertex tint multiplier (tile / thatch courses)
    const A = atlas(); const tl = A.tiles[s.t]; if (!tl) throw new Error('tex tile ' + s.t);
    const dens = s.d ?? TEXEL, ku = dens / (tl.mw * TEXEL), kv = dens / (tl.mh * TEXEL); const mode = s.uv ?? 'box';
    const tw = tl.clamp ? -tl.w : tl.w;
    _c.set(s.c ?? 0xffffff); if (s.jit) { const f = 1 + (this.r() - 0.5) * 2 * s.jit; _c.r *= f; _c.g *= f; _c.b *= f; }
    const base = this.pos.length / 3; const circ = (geo.userData.circ as number) ?? 1;
    for (let i = 0; i < P.count; i++) {
      const lx = P.getX(i), ly = P.getY(i), lz = P.getZ(i);
      _v.set(lx, ly, lz).applyMatrix4(full); this.pos.push(_v.x, _v.y, _v.z);
      let nx = 0, ny = 1, nz = 0; if (N) { nx = N.getX(i); ny = N.getY(i); nz = N.getZ(i); }
      _nv.set(nx, ny, nz).applyMatrix3(_n3).normalize(); this.nrm.push(_nv.x, _nv.y, _nv.z);
      let u = 0, w = 0;
      if (mode === 'keep') { u = (U ? U.getX(i) : 0) * (s.su ?? 1); w = (U ? U.getY(i) : 0) * (s.sv ?? 1); }
      else if (mode === 'world') {
        const ax = Math.abs(_nv.x), ay = Math.abs(_nv.y), az = Math.abs(_nv.z);
        if (ay >= ax && ay >= az) { u = _v.x; w = _v.z; } else if (ax >= az) { u = _v.z; w = _v.y; } else { u = _v.x; w = _v.y; }
        u *= ku; w *= kv;
      } else if (mode === 'cyl' && Math.abs(ny) < 0.85) { u = (U ? U.getX(i) : 0) * circ * Math.max(sx, sz) * ku; w = ly * sy * kv; }
      else {
        const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz); const X = lx * sx, Y = ly * sy, Z = lz * sz;
        if (ay >= ax && ay >= az) { u = X; w = Z; } else if (ax >= az) { u = nx > 0 ? -Z : Z; w = Y; } else { u = nz > 0 ? X : -X; w = Y; }
        u *= ku; w *= kv;
      }
      if (s.rot) { const t = u; u = w * (tl.mw / tl.mh); w = -t * (tl.mh / tl.mw); }
      this.uv.push(u, w);
      let cr = _c.r, cg = _c.g, cb = _c.b; if (VC) { cr *= VC.getX(i); cg *= VC.getY(i); cb *= VC.getZ(i); }
      if (s.shade) { const f = s.shade(lx, ly, lz); if (typeof f === 'number') { cr *= f; cg *= f; cb *= f; } else { cr *= f[0]; cg *= f[1]; cb *= f[2]; } }
      this.col.push(cr, cg, cb);
      this.tile.push(tl.x, tl.y, tw, tl.h);
      const sw = s.swayV ? s.swayV[i] ?? 0 : typeof s.sway === 'function' ? s.sway(lx, ly, lz) : s.sway ?? 0;
      this.fx.push(s.e ?? 0, sw);
    }
    if (geo.index) { const I = geo.index.array; for (let i = 0; i < I.length; i++) this.idx.push(base + I[i]); }
    else for (let i = 0; i < P.count; i++) this.idx.push(base + i);
    return this;
  }
  /** centred box */
  box(w: number, h: number, d: number, s: Surf, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(prim.box(), s, mat4(x, y, z, rx, ry, rz, w, h, d)); }
  /** box standing on y (bottom face at y) */
  boxB(w: number, h: number, d: number, s: Surf, x = 0, y = 0, z = 0, ry = 0) { return this.add(prim.box(), s, mat4(x, y + h / 2, z, 0, ry, 0, w, h, d)); }
  /** box spanning from a to b (a beam/plank/post between two points), cross-section w x h */
  beam(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, s: Surf, roll = 0) {
    const d = _v.copy(b).sub(a); const L = d.length(); const mid = a.clone().add(b).multiplyScalar(0.5);
    const yaw = Math.atan2(d.x, d.z), pitch = -Math.asin(Math.max(-1, Math.min(1, d.y / (L || 1))));
    return this.add(prim.box(), s, mat4(mid.x, mid.y, mid.z, pitch, yaw, roll, w, h, L));
  }
  /** cylinder centred at (x,y,z) along local y */
  cyl(rt: number, rb: number, h: number, seg: number, s: Surf, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, open = false) {
    const g = (rt === rb ? prim.cyl(seg, open) : gget(`cyl${seg}|${(rt / rb).toFixed(3)}|${open}`, () => new THREE.CylinderGeometry(rt / rb, 1, 1, seg, 1, open)));
    g.userData.circ = Math.PI * 2; return this.add(g, { uv: 'cyl', ...s }, mat4(x, y, z, rx, ry, rz, rb, h, rb));
  }
  /** cylinder between two points */
  rod(a: THREE.Vector3, b: THREE.Vector3, r: number, seg: number, s: Surf, r2 = r) {
    const d = _v.copy(b).sub(a); const L = d.length(); const mid = a.clone().add(b).multiplyScalar(0.5);
    _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    const g = r2 === r ? prim.cyl(seg) : gget(`cyl${seg}|${(r2 / r).toFixed(3)}|false`, () => new THREE.CylinderGeometry(r2 / r, 1, 1, seg, 1, false)); g.userData.circ = Math.PI * 2;
    return this.add(g, { uv: 'cyl', ...s }, new THREE.Matrix4().compose(mid, _q, new THREE.Vector3(r, L, r)));
  }
  cone(r: number, h: number, seg: number, s: Surf, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(prim.cone(seg), s, mat4(x, y, z, rx, ry, rz, r, h, r)); }
  sphere(r: number, ws: number, hs: number, s: Surf, x = 0, y = 0, z = 0, sy = 1, rx = 0, ry = 0, rz = 0) { return this.add(prim.sphere(ws, hs), s, mat4(x, y, z, rx, ry, rz, r, r * sy, r)); }
  /** lathe from [radius, y] profile pairs */
  lathe(profile: number[][], seg: number, s: Surf, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.LatheGeometry(profile.map(([a, b]) => new THREE.Vector2(a, b)), seg); g.userData.circ = Math.PI * 2 * Math.max(...profile.map((q) => q[0]));
    return this.add(g, { uv: 'cyl', ...s }, mat4(x, y, z, rx, ry, rz));
  }
  /** tube along points (ropes, rigging, vines) */
  tube(pts: THREE.Vector3[], r: number, s: Surf, radial = 4, closed = false, segs?: number) {
    if (pts.length < 2) return this;
    const curve = pts.length === 2 ? new THREE.LineCurve3(pts[0], pts[1]) : new THREE.CatmullRomCurve3(pts, closed);
    const L = curve.getLength(); const seg = segs ?? Math.max(1, Math.min(64, Math.round(pts.length === 2 ? 1 : L * 1.5 + pts.length)));
    const g = new THREE.TubeGeometry(curve as any, seg, r, radial, closed); const tl = atlas().tiles[s.t]; const dens = s.d ?? TEXEL;
    return this.add(g, { uv: 'keep', su: (L * dens) / (tl.mw * TEXEL), sv: Math.max(1, Math.round((2 * Math.PI * r * dens) / (tl.mh * TEXEL))), ...s });
  }
  /** flat quad from 4 corners (counter-clockwise seen from the front); wrapped tiles get world density from the edges
   *  (a->b = u, a->d = v) unless su/sv are given; decal tiles map 0..1 */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, s: Surf) {
    const g = new THREE.BufferGeometry(); const n = new THREE.Vector3().subVectors(c, a).cross(new THREE.Vector3().subVectors(d, b)).normalize(); // diagonals: robust for triangles (a == d)
    g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
    // wrapped tiles without explicit repeats: world texel density from the edge lengths
    const tl = atlas().tiles[s.t]; const dens = s.d ?? TEXEL;
    if (tl && !tl.clamp && s.su == null && s.sv == null) { const su = (a.distanceTo(b) * dens) / (tl.mw * TEXEL), sv = (a.distanceTo(d) * dens) / (tl.mh * TEXEL); return this.add(g, { uv: 'keep', su, sv, ...s }); }
    return this.add(g, { uv: 'keep', ...s });
  }
  /** card / decal plane (w x h) facing +z, uv 0..1 (clamped decal tiles) or repeats via su/sv */
  plane(w: number, h: number, s: Surf, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(prim.plane(), { uv: 'keep', ...s }, mat4(x, y, z, rx, ry, rz, w, h, 1)); }
  /** subdivided card (w x h) facing +z for cloth (flags, sails, laundry): uv 0..1 (or su/sv repeats); sway weight fn
   *  gets local coords in -0.5..0.5 (e.g. flag on a pole at the left edge: sway: (x) => x + 0.5) */
  sheet(w: number, h: number, nx: number, ny: number, s: Surf, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(prim.grid(nx, ny), { uv: 'keep', ...s }, mat4(x, y, z, rx, ry, rz, w, h, 1)); }
  /** ribbon along a polyline (leaves, fronds, banners): widths per point, `side` = across direction (default: horizontal
   *  perpendicular), uv u across 0..1, v along 0..1; per-vertex sway rises from `sway0` at the root to `sway1` at the tip */
  strip(pts: THREE.Vector3[], widths: number[], s: Surf, o: { side?: THREE.Vector3; sway0?: number; sway1?: number; fold?: number } = {}) {
    const n = pts.length; const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [], sw: number[] = [];
    let L = 0; const acc = [0]; for (let i = 1; i < n; i++) { L += pts[i].distanceTo(pts[i - 1]); acc.push(L); }
    const tan = new THREE.Vector3(), side = new THREE.Vector3(), nn = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      tan.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      if (o.side) side.copy(o.side); else { side.crossVectors(up, tan); if (side.lengthSq() < 1e-6) side.set(1, 0, 0); side.normalize(); }
      nn.crossVectors(side, tan).normalize(); if (nn.y < 0 && !o.side) nn.negate();
      const w = widths[Math.min(widths.length - 1, i)] / 2; const f = (o.fold ?? 0) * w;
      for (const k of [-1, 0, 1]) { const q = pts[i].clone().addScaledVector(side, k * w).addScaledVector(nn, k === 0 ? f : 0); pos.push(q.x, q.y, q.z); nrm.push(nn.x, nn.y, nn.z); uv.push((k + 1) / 2, acc[i] / (L || 1)); }
      const t = acc[i] / (L || 1); const wv = (o.sway0 ?? 0) + ((o.sway1 ?? 0) - (o.sway0 ?? 0)) * t; sw.push(wv, wv, wv);
      if (i < n - 1) { const a = i * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    return this.add(g, { uv: 'keep', swayV: sw, ...s });
  }
  /** tapered tube swept along a smooth curve (bones, ribs, trunks, legs): radius per t (0..1), cross-section
   *  squashed along the frame normal (squash < 1 = flat like a rib), `up` steers the frame */
  sweep(pts: THREE.Vector3[], radius: number[] | ((t: number) => number), s: Surf, o: { radial?: number; seg?: number; squash?: number; up?: THREE.Vector3; cap?: boolean } = {}) {
    const curve = new THREE.CatmullRomCurve3(pts); const L = curve.getLength(); const seg = o.seg ?? Math.max(4, Math.min(48, Math.round(L * 1.2))); const rad = o.radial ?? 6; const sq = o.squash ?? 1;
    const rf = typeof radius === 'function' ? radius : (t: number) => { const f = t * (radius.length - 1); const i = Math.min(radius.length - 2, Math.floor(f)); return radius[i] + (radius[i + 1] - radius[i]) * (f - i); };
    const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
    const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), U = (o.up ?? new THREE.Vector3(0, 1, 0)).clone(); let ravg = 0;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg; const p = curve.getPointAt(t); curve.getTangentAt(t, T);
      N.copy(U).addScaledVector(T, -U.dot(T)); if (N.lengthSq() < 1e-6) N.set(1, 0, 0).addScaledVector(T, -T.x); N.normalize(); B.crossVectors(T, N);
      const r = rf(t); ravg += r / (seg + 1);
      for (let j = 0; j <= rad; j++) { const a = (j / rad) * Math.PI * 2; const cx = Math.cos(a) * sq, cy = Math.sin(a);
        pos.push(p.x + (N.x * cx + B.x * cy) * r, p.y + (N.y * cx + B.y * cy) * r, p.z + (N.z * cx + B.z * cy) * r);
        const nx = N.x * Math.cos(a) / sq + B.x * cy, ny = N.y * Math.cos(a) / sq + B.y * cy, nz = N.z * Math.cos(a) / sq + B.z * cy; const l = Math.hypot(nx, ny, nz) || 1; nrm.push(nx / l, ny / l, nz / l);
        uv.push(j / rad, t); }
      if (i < seg) for (let j = 0; j < rad; j++) { const a = i * (rad + 1) + j, b = a + rad + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    }
    if (o.cap) for (const end of [0, 1]) { const p = curve.getPointAt(end); curve.getTangentAt(end, T); const c = pos.length / 3; pos.push(p.x, p.y, p.z); const sg = end ? 1 : -1; nrm.push(T.x * sg, T.y * sg, T.z * sg); uv.push(0.5, end); const ring = end * seg * (rad + 1); for (let j = 0; j < rad; j++) { if (end) idx.push(c, ring + j, ring + j + 1); else idx.push(c, ring + j + 1, ring + j); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const tl = atlas().tiles[s.t]; const dens = s.d ?? TEXEL;
    return this.add(g, { uv: 'keep', su: Math.max(1, Math.round((Math.PI * 2 * ravg * (1 + sq) / 2 * dens) / (tl.mw * TEXEL))), sv: (L * dens) / (tl.mh * TEXEL), ...s });
  }
  /** extruded 2D shape (in xy), depth along +z, centred in z */
  extrude(shape: THREE.Shape, depth: number, s: Surf, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, bevel = 0) {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 8 }); g.translate(0, 0, -depth / 2);
    return this.add(g, { uv: 'box', ...s }, mat4(x, y, z, rx, ry, rz));
  }
  /** faceted low-poly boulder (flat shaded), base flattened, centre at (x,y,z) */
  rock(rx: number, ry: number, rz: number, s: Surf, seed = 1, x = 0, y = 0, z = 0, yaw = 0, detail = 1, flat = -0.35) {
    const g = new THREE.IcosahedronGeometry(1, detail); const P = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < P.count; i++) {
      const px = P.getX(i), py = P.getY(i), pz = P.getZ(i);
      const k = 0.78 + hash2(Math.round(px * 100), Math.round(py * 100) + Math.round(pz * 37), seed) * 0.42;
      P.setXYZ(i, px * k, Math.max(flat, py * k), pz * k);
    }
    g.computeVertexNormals();
    return this.add(g, { uv: 'world', ...s }, mat4(x, y, z, 0, yaw, 0, rx, ry, rz));
  }
  /** Append another kit (through matrix m). */
  merge(o: Kit, m?: THREE.Matrix4) {
    const full = m ? _m.multiplyMatrices(this.top, m) : _m.copy(this.top); _n3.getNormalMatrix(full); const base = this.pos.length / 3;
    for (let i = 0; i < o.pos.length; i += 3) { _v.set(o.pos[i], o.pos[i + 1], o.pos[i + 2]).applyMatrix4(full); this.pos.push(_v.x, _v.y, _v.z); _nv.set(o.nrm[i], o.nrm[i + 1], o.nrm[i + 2]).applyMatrix3(_n3).normalize(); this.nrm.push(_nv.x, _nv.y, _nv.z); }
    // loops, not push(...spread): a merged town chunk holds hundreds of thousands of values (call stack limit)
    for (let i = 0; i < o.uv.length; i++) this.uv.push(o.uv[i]);
    for (let i = 0; i < o.col.length; i++) this.col.push(o.col[i]);
    for (let i = 0; i < o.tile.length; i++) this.tile.push(o.tile[i]);
    for (let i = 0; i < o.fx.length; i++) this.fx.push(o.fx[i]);
    for (const i of o.idx) this.idx.push(base + i);
    return this;
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aTile', new THREE.Float32BufferAttribute(this.tile, 4));
    g.setAttribute('aFx', new THREE.Float32BufferAttribute(this.fx, 2));
    const n = this.pos.length / 3; g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
  /** One mesh with the shared world material (+ optional ink outline child). */
  build(variant: WorldVariant = 'solid', o: { ink?: boolean | number; shadows?: boolean; receive?: boolean; name?: string } = {}): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(), worldMat(variant));
    m.castShadow = o.shadows !== false; m.receiveShadow = o.receive !== false;
    const dm = worldDepthMat(variant); if (dm) m.customDepthMaterial = dm;
    if (o.name) m.name = o.name;
    if (o.ink) addInk(m, 0x1a1210, typeof o.ink === 'number' ? o.ink : 0.035);
    return m;
  }
}

/** Build a kit-mesh in one go. */
export function kitMesh(fn: (k: Kit) => void, variant: WorldVariant = 'solid', o: { ink?: boolean | number; seed?: number; shadows?: boolean } = {}) {
  const k = new Kit(o.seed ?? 1); fn(k); return k.build(variant, o);
}

// ---------------------------------------------------------------- static batching
const _inv = new THREE.Matrix4(), _rel = new THREE.Matrix4(), _ctr = new THREE.Vector3();
/** Merge static meshes under root into a few meshes per chunk (by material), plus one merged ink mesh per chunk.
 *  Skips subtrees flagged userData.dynamic / noBatch, InstancedMeshes, skinned meshes and outline children
 *  (inked meshes get their ink rebuilt on the merged mesh). Returns the number of draw calls saved. */
export function batchStatic(root: THREE.Object3D, o: { chunk?: number; ink?: boolean; shadows?: boolean } = {}) {
  const chunk = o.chunk ?? 40;
  root.updateMatrixWorld(true); _inv.copy(root.matrixWorld).invert();
  type Bucket = { mat: THREE.Material; geos: THREE.BufferGeometry[]; inkGeos: THREE.BufferGeometry[]; inkMat?: THREE.Material; cast: boolean; recv: boolean; depth?: THREE.Material };
  const buckets = new Map<string, Bucket>(); const remove: THREE.Object3D[] = []; let before = 0;
  const visit = (obj: THREE.Object3D) => {
    if (obj.userData.dynamic || obj.userData.noBatch) return;
    const m = obj as THREE.Mesh;
    if (m.isMesh && !m.userData.isOutline && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && !Array.isArray(m.material) && m.visible) {
      const mat = m.material as THREE.Material; const geo = m.geometry;
      if (geo.attributes.position && !(mat as THREE.ShaderMaterial).isShaderMaterial) {
        _rel.multiplyMatrices(_inv, m.matrixWorld);
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        _ctr.copy(geo.boundingSphere!.center).applyMatrix4(_rel);
        const ck = `${Math.floor(_ctr.x / chunk)},${Math.floor(_ctr.z / chunk)}`;
        const sig = Object.keys(geo.attributes).sort().join(',') + (geo.index ? '|i' : '|n');
        const key = mat.uuid + '|' + sig + '|' + ck + '|' + m.castShadow;
        let b = buckets.get(key); if (!b) { b = { mat, geos: [], inkGeos: [], cast: m.castShadow, recv: m.receiveShadow, depth: m.customDepthMaterial }; buckets.set(key, b); }
        const g = geo.clone().applyMatrix4(_rel); if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
        b.geos.push(g); before++;
        const ol = m.children.find((c) => c.userData.isOutline) as THREE.Mesh | undefined;
        if (ol && o.ink !== false) { b.inkGeos.push(g); b.inkMat = ol.material as THREE.Material; before++; }
        remove.push(m);
      }
    }
    for (const c of obj.children) visit(c);
  };
  visit(root);
  for (const r of remove) { for (const c of r.children.slice()) if (c.userData.isOutline) r.remove(c); for (const c of r.children.slice()) root.attach(c); r.parent?.remove(r); }
  const out = new THREE.Group(); out.name = 'static-batch'; let after = 0;
  for (const b of buckets.values()) {
    const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, b.mat); mesh.castShadow = o.shadows === false ? false : b.cast; mesh.receiveShadow = b.recv; if (b.depth) mesh.customDepthMaterial = b.depth;
    out.add(mesh); after++;
    if (b.inkGeos.length) {
      const ig = b.inkGeos.length === 1 ? b.inkGeos[0] : mergeGeometries(b.inkGeos.map((g) => { const x = new THREE.BufferGeometry(); x.setAttribute('position', g.attributes.position); x.setAttribute('normal', g.attributes.normal); x.setIndex(g.index); return x; }), false);
      if (ig) { const ink = new THREE.Mesh(smoothNormalGeometry(ig), b.inkMat ?? inkMat()); ink.userData.isOutline = true; ink.castShadow = false; ink.receiveShadow = false; mesh.add(ink); after++; }
    }
  }
  root.add(out);
  return before - after;
}
export { isWorldMat };
