// Coat-tail / skirt cloth (port of the owner's SkinnedCloth, Lerfolese limbo/cloth.js): the vertices skinned to the
// 'coat' bone are binned into a verlet grid round the hips (angle x depth). Each frame the grid feels gravity, the
// body's own motion (inertia), a breath of wind and the leg capsules; shape memory is stiff at the waist and free at
// the hem. The grid's lag is converted back into bind space and added to those vertices. Cheap: ~100 nodes.
import * as THREE from 'three';
import { BONE_INDEX } from './body';
import type { Character } from './character';

let windT = 0, windFrame = -1;
const WIND = new THREE.Vector3();
function wind(dt: number, frame: number) {
  if (frame !== windFrame) { windFrame = frame; windT += dt * 0.5; }
  return WIND.set(0.55 + Math.sin(windT * 1.3) * 0.35 + Math.sin(windT * 3.7) * 0.15, 0, 0.25 + Math.cos(windT * 0.9) * 0.3);
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
function capsule(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  _c.subVectors(b, a); const l2 = _c.lengthSq() || 1e-9;
  const t = Math.max(0, Math.min(1, _d.subVectors(p, a).dot(_c) / l2));
  _d.copy(a).addScaledVector(_c, t);
  const dx = p.x - _d.x, dy = p.y - _d.y, dz = p.z - _d.z, d = Math.hypot(dx, dy, dz);
  if (d < r && d > 1e-6) { const k = r / d; p.set(_d.x + dx * k, _d.y + dy * k, _d.z + dz * k); }
}
let frameNo = 0;
export function clothFrame() { frameNo++; }

export class SkinnedCloth {
  private ch: Character; private off = true;
  private NC = 16; private NR = 6; private has!: Uint8Array; private rest!: Float32Array;
  private vi!: Uint32Array; private vn!: Uint16Array; private vw!: Float32Array; private base!: Float32Array;
  private p!: Float32Array; private q!: Float32Array; private rw!: Float32Array; private dl!: Float32Array;
  private init = false; private depth = 0;
  private caps = [0, 1, 2, 3].map(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0.1 }));

  constructor(ch: Character, { cols = 16, rows = 6 } = {}) {
    this.ch = ch;
    const g = ch.mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute, si = (g.attributes.skinIndex as THREE.BufferAttribute).array;
    const ci = BONE_INDEX.coat;
    const vs: number[] = [];
    for (let i = 0; i < pos.count; i++) if (si[i * 4] === ci) vs.push(i);
    if (vs.length < 12) return;
    const pv = ch.template.J.coat; const NC = cols, NR = rows, TAU = Math.PI * 2;
    const rel = vs.map((i) => { const x = pos.getX(i) - pv[0], y = pos.getY(i) - pv[1], z = pos.getZ(i) - pv[2]; return { i, x, y, z, th: Math.atan2(x, z), d: -y, rad: Math.hypot(x, z) }; });
    let d0 = Infinity, d1 = -Infinity; for (const r of rel) { d0 = Math.min(d0, r.d); d1 = Math.max(d1, r.d); }
    if (d1 - d0 < 0.04) return;
    const sum = new Float32Array(NC * NR), cnt = new Float32Array(NC * NR), mx = new Float32Array(NC);
    for (const r of rel) { const c = Math.round(((r.th + Math.PI) / TAU) * NC) % NC, k = Math.round(((r.d - d0) / (d1 - d0)) * (NR - 1)); sum[k * NC + c] += r.rad; cnt[k * NC + c]++; mx[c] = Math.max(mx[c], r.rad); }
    const has = new Uint8Array(NC); for (let c = 0; c < NC; c++) for (let k = 0; k < NR; k++) if (cnt[k * NC + c]) has[c] = 1;
    const N = NC * NR; this.rest = new Float32Array(N * 3); this.NC = NC; this.NR = NR; this.has = has;
    for (let c = 0; c < NC; c++) { const th = (c / NC) * TAU - Math.PI; let last = mx[c] || 0.1; for (let k = 0; k < NR; k++) { const n = k * NC + c; const R = cnt[n] ? sum[n] / cnt[n] : last; last = R; this.rest[n * 3] = Math.sin(th) * R; this.rest[n * 3 + 1] = -(d0 + ((d1 - d0) * k) / (NR - 1)); this.rest[n * 3 + 2] = Math.cos(th) * R; } }
    this.vi = new Uint32Array(rel.length); this.vn = new Uint16Array(rel.length * 4); this.vw = new Float32Array(rel.length * 4);
    rel.forEach((r, j) => {
      const fc = ((r.th + Math.PI) / TAU) * NC, c0 = ((Math.floor(fc) % NC) + NC) % NC, c1 = (c0 + 1) % NC, tc = fc - Math.floor(fc);
      const fr = Math.max(0, Math.min(NR - 1, ((r.d - d0) / (d1 - d0)) * (NR - 1))), r0 = Math.floor(fr), r1 = Math.min(NR - 1, r0 + 1), tr = fr - r0;
      let wc0 = has[c0] ? 1 - tc : 0, wc1 = has[c1] ? tc : 0; const sc = wc0 + wc1 || 1; wc0 /= sc; wc1 /= sc; if (!has[c0] && !has[c1]) wc0 = 1;
      const ns = [r0 * NC + c0, r0 * NC + c1, r1 * NC + c0, r1 * NC + c1], ws = [wc0 * (1 - tr), wc1 * (1 - tr), wc0 * tr, wc1 * tr];
      this.vi[j] = r.i; for (let k = 0; k < 4; k++) { this.vn[j * 4 + k] = ns[k]; this.vw[j * 4 + k] = ws[k]; }
    });
    this.base = new Float32Array(rel.length * 3); rel.forEach((r, j) => { this.base[j * 3] = pos.getX(r.i); this.base[j * 3 + 1] = pos.getY(r.i); this.base[j * 3 + 2] = pos.getZ(r.i); });
    this.p = new Float32Array(N * 3); this.q = new Float32Array(N * 3); this.rw = new Float32Array(N * 3); this.dl = new Float32Array(N * 3);
    this.depth = d1 - d0; this.off = false;
    pos.setUsage(THREE.DynamicDrawUsage);
  }

  private legCaps(s: number) {
    const ch = this.ch, P = ch.P, b = ch.bones;
    const sides = ['L', 'R'];
    for (let i = 0; i < 2; i++) {
      const sd = sides[i];
      const c0 = this.caps[i * 2], c1 = this.caps[i * 2 + 1];
      b['thigh' + sd].getWorldPosition(c0.a); b['shin' + sd].getWorldPosition(c0.b); c0.r = P.thighX * 1.25 * s;
      c1.a.copy(c0.b); b['foot' + sd].getWorldPosition(c1.b); c1.r = P.calfX * 1.3 * s;
    }
    return this.caps;
  }

  step(dt: number) {
    if (this.off || dt <= 0) return;
    dt = Math.min(dt, 1 / 30);
    const NC = this.NC, NR = this.NR, N = NC * NR;
    const M = this.ch.bones.coat.matrixWorld.elements; const s = Math.hypot(M[0], M[1], M[2]) || 1;
    const R = this.rest, rw = this.rw, p = this.p, q = this.q;
    for (let n = 0; n < N; n++) { const x = R[n * 3], y = R[n * 3 + 1], z = R[n * 3 + 2]; rw[n * 3] = M[0] * x + M[4] * y + M[8] * z + M[12]; rw[n * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; rw[n * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14]; }
    let far = !this.init; if (!far) for (let n = 0; n < N; n += 7) if (Math.hypot(p[n * 3] - rw[n * 3], p[n * 3 + 1] - rw[n * 3 + 1], p[n * 3 + 2] - rw[n * 3 + 2]) > 0.7 * s * this.ch.P.H / 1.7) { far = true; break; }
    if (far) { p.set(rw); q.set(rw); this.init = true; }
    const W = wind(dt * 0.25, frameNo), g = -9.8 * dt * dt, k60 = dt * 60;
    for (let k = 1; k < NR; k++) {
      const u = k / (NR - 1); const shape = 1 - Math.pow(1 - (0.2 * Math.pow(1 - u, 1.6) + 0.035), k60); const wk = dt * dt * (0.4 + u);
      for (let c = 0; c < NC; c++) { const n = (k * NC + c) * 3; for (let a = 0; a < 3; a++) { const v = (p[n + a] - q[n + a]) * 0.955; q[n + a] = p[n + a]; p[n + a] += v + (a === 1 ? g : a === 0 ? W.x * wk : W.z * wk); p[n + a] += (rw[n + a] - p[n + a]) * shape; } }
    }
    for (let c = 0; c < NC; c++) { const n = c * 3; p[n] = q[n] = rw[n]; p[n + 1] = q[n + 1] = rw[n + 1]; p[n + 2] = q[n + 2] = rw[n + 2]; }
    const caps = this.legCaps(s); const has = this.has;
    for (let it = 0; it < 2; it++) {
      for (let k = 0; k < NR - 1; k++) for (let c = 0; c < NC; c++) { if (!has[c]) continue; this.link(k * NC + c, (k + 1) * NC + c, k === 0 ? 1 : 0.5, s); }
      for (let k = 1; k < NR; k++) for (let c = 0; c < NC; c++) { const c1 = (c + 1) % NC; if (has[c] && has[c1]) this.link(k * NC + c, k * NC + c1, 0.5, s); }
      for (let n = NC; n < N; n++) { _a.set(p[n * 3], p[n * 3 + 1], p[n * 3 + 2]); for (const cp of caps) capsule(_a, cp.a, cp.b, cp.r); p[n * 3] = _a.x; p[n * 3 + 1] = _a.y; p[n * 3 + 2] = _a.z; }
    }
    const dl = this.dl, i2 = 1 / (s * s); const lim = this.depth * 0.6;
    for (let n = 0; n < N; n++) { const dx = p[n * 3] - rw[n * 3], dy = p[n * 3 + 1] - rw[n * 3 + 1], dz = p[n * 3 + 2] - rw[n * 3 + 2]; let x = (M[0] * dx + M[1] * dy + M[2] * dz) * i2, y = (M[4] * dx + M[5] * dy + M[6] * dz) * i2, z = (M[8] * dx + M[9] * dy + M[10] * dz) * i2; const l = Math.hypot(x, y, z); if (l > lim) { const kk = lim / l; x *= kk; y *= kk; z *= kk; } dl[n * 3] = x; dl[n * 3 + 1] = y; dl[n * 3 + 2] = z; }
    const pa = this.ch.mesh.geometry.attributes.position as THREE.BufferAttribute, A = pa.array as Float32Array, vi = this.vi, vn = this.vn, vw = this.vw, B0 = this.base;
    for (let j = 0; j < vi.length; j++) { let x = B0[j * 3], y = B0[j * 3 + 1], z = B0[j * 3 + 2]; for (let k = 0; k < 4; k++) { const w = vw[j * 4 + k]; if (!w) continue; const n = vn[j * 4 + k] * 3; x += dl[n] * w; y += dl[n + 1] * w; z += dl[n + 2] * w; } const o = vi[j] * 3; A[o] = x; A[o + 1] = y; A[o + 2] = z; }
    pa.needsUpdate = true;
    void _b;
  }
  private link(a: number, b: number, wa: number, s: number) {
    const p = this.p, R = this.rest;
    const L0 = Math.hypot(R[a * 3] - R[b * 3], R[a * 3 + 1] - R[b * 3 + 1], R[a * 3 + 2] - R[b * 3 + 2]) * s;
    const dx = p[b * 3] - p[a * 3], dy = p[b * 3 + 1] - p[a * 3 + 1], dz = p[b * 3 + 2] - p[a * 3 + 2]; const d = Math.hypot(dx, dy, dz) || 1e-6; const e = (d - L0) / d;
    const ka = a < this.NC ? 0 : wa, kb = 1 - ka;
    p[a * 3] += dx * e * ka; p[a * 3 + 1] += dy * e * ka; p[a * 3 + 2] += dz * e * ka; p[b * 3] -= dx * e * kb; p[b * 3 + 1] -= dy * e * kb; p[b * 3 + 2] -= dz * e * kb;
  }
}
