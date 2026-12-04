// Verlet ragdoll (after the owner's humanRagdoll: joint particles, rigid torso braces, limb links, floor with
// friction, settle-to-sleep, then particles -> bone rotations). Built from the character's current pose.
import * as THREE from 'three';
import type { Character } from './character';

const DOWN = new THREE.Vector3(0, -1, 0), FWD = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qi = new THREE.Quaternion();

// particles: bone (+ optional offset in that bone's frame, in hip heights)
const PTS: [string, number, number, number][] = [
  ['hips', 0, 0, 0], ['chest', 0, 0, 0], ['head', 0, 0.25, 0.05],
  ['armL', 0, 0, 0], ['foreL', 0, 0, 0], ['handL', 0, 0, 0],
  ['armR', 0, 0, 0], ['foreR', 0, 0, 0], ['handR', 0, 0, 0],
  ['thighL', 0, 0, 0], ['shinL', 0, 0, 0], ['footL', 0, 0, 0],
  ['thighR', 0, 0, 0], ['shinR', 0, 0, 0], ['footR', 0, 0, 0],
  ['footL', 0, -0.05, 0.25], ['footR', 0, -0.05, 0.25], ['neck', 0, 0, 0],
];
const [PEL, CHE, HEAD, SHL, ELL, WRL, SHR, ELR, WRR, HIL, KNL, ANL, HIR, KNR, ANR, TOL, TOR, NEC] = PTS.map((_, i) => i);
const RIGID: [number, number][] = [[PEL, CHE], [PEL, HIL], [PEL, HIR], [HIL, HIR], [CHE, SHL], [CHE, SHR], [SHL, SHR], [SHL, HIL], [SHR, HIR], [SHL, HIR], [SHR, HIL], [CHE, NEC], [NEC, HEAD], [SHL, NEC], [SHR, NEC], [CHE, HEAD], [ANL, TOL], [ANR, TOR]];
const LIMB: [number, number][] = [[SHL, ELL], [ELL, WRL], [SHR, ELR], [ELR, WRR], [HIL, KNL], [KNL, ANL], [HIR, KNR], [KNR, ANR]];
const SOFT: [number, number, number][] = [[KNL, TOL, 0.9], [KNR, TOR, 0.9], [HIL, ANL, 0.35], [HIR, ANR, 0.35], [SHL, WRL, 0.3], [SHR, WRR, 0.3], [PEL, HEAD, 0.9]];

export class Ragdoll {
  private ch: Character;
  private p: Float32Array; private q: Float32Array; private rest: Float32Array; private inv: Float32Array;
  private ground: number; private still = 0; private asleep = false; private r: number;

  constructor(ch: Character) {
    this.ch = ch;
    const n = PTS.length, U = ch.P.hipY;
    this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3); this.inv = new Float32Array(n);
    PTS.forEach(([bn, ox, oy, oz], i) => {
      const b = ch.bones[bn]; _v.set(ox * U, oy * U, oz * U); b.localToWorld(_v);
      this.p.set([_v.x, _v.y, _v.z], i * 3); this.inv[i] = i === PEL || i === CHE ? 0.5 : i === HEAD ? 0.8 : 1;
    });
    this.q.set(this.p);
    // rest lengths between every linked pair
    const pairs = [...RIGID, ...LIMB, ...SOFT.map(([a, b]) => [a, b] as [number, number])];
    this.rest = new Float32Array(pairs.length);
    pairs.forEach(([a, b], i) => { this.rest[i] = this.dist(a, b); });
    this.ground = ch.root.getWorldPosition(_v).y;
    this.r = 0.05 * ch.P.H / 1.72;
    // inherit the body's motion a little
  }
  private dist(a: number, b: number) { const p = this.p; return Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]); }
  kick(imp: THREE.Vector3) {
    const dt = 1 / 60;
    for (let i = 0; i < PTS.length; i++) { const w = i === HEAD || i === CHE ? 1.3 : i >= HIL && i <= ANR ? 0.6 : 1; this.q[i * 3] -= imp.x * dt * w; this.q[i * 3 + 1] -= imp.y * dt * w; this.q[i * 3 + 2] -= imp.z * dt * w; }
    this.asleep = false; this.still = 0;
  }
  step(dt: number) {
    if (this.asleep) return;
    dt = Math.min(dt, 1 / 30);
    const p = this.p, q = this.q, n = PTS.length, g = -9.8 * dt * dt * (this.ch.P.H / 1.72 > 1.5 ? 0.8 : 1);
    let e = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      for (let a = 0; a < 3; a++) { const v = (p[o + a] - q[o + a]) * 0.985; q[o + a] = p[o + a]; p[o + a] += v + (a === 1 ? g : 0); e += v * v; }
    }
    const pairsR = RIGID.length, pairsL = LIMB.length;
    for (let it = 0; it < 8; it++) {
      for (let k = 0; k < pairsR; k++) this.link(RIGID[k][0], RIGID[k][1], this.rest[k], 1);
      for (let k = 0; k < pairsL; k++) this.link(LIMB[k][0], LIMB[k][1], this.rest[pairsR + k], 1);
      for (let k = 0; k < SOFT.length; k++) { const [a, b, mn] = SOFT[k]; const d = this.dist(a, b), r = this.rest[pairsR + pairsL + k]; if (d < r * mn) this.link(a, b, r * mn, 0.5); }
      // floor with friction
      for (let i = 0; i < n; i++) {
        const o = i * 3, fl = this.ground + this.r * (i === HEAD ? 2.2 : i === PEL || i === CHE ? 1.8 : 1);
        if (p[o + 1] < fl) { p[o + 1] = fl; q[o] = p[o] - (p[o] - q[o]) * 0.6; q[o + 2] = p[o + 2] - (p[o + 2] - q[o + 2]) * 0.6; }
      }
    }
    if (e < 1e-7 * n) { this.still += dt; if (this.still > 0.6) this.asleep = true; } else this.still = 0;
  }
  private link(a: number, b: number, L: number, k: number) {
    const p = this.p, wa = this.inv[a], wb = this.inv[b], ws = wa + wb || 1;
    const dx = p[b * 3] - p[a * 3], dy = p[b * 3 + 1] - p[a * 3 + 1], dz = p[b * 3 + 2] - p[a * 3 + 2];
    const d = Math.hypot(dx, dy, dz) || 1e-6, e = ((d - L) / d) * k;
    const fa = (wa / ws) * e, fb = (wb / ws) * e;
    p[a * 3] += dx * fa; p[a * 3 + 1] += dy * fa; p[a * 3 + 2] += dz * fa;
    p[b * 3] -= dx * fb; p[b * 3 + 1] -= dy * fb; p[b * 3 + 2] -= dz * fb;
  }
  private P(i: number, out: THREE.Vector3) { return out.set(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]); }

  /** particles -> bone rotations (rig at identity; the hips bone carries the body) */
  apply() {
    const ch = this.ch, b = ch.bones;
    ch.rig.position.set(0, 0, 0); ch.rig.quaternion.identity(); ch.rig.updateMatrixWorld(true);
    const rigQ = ch.rig.getWorldQuaternion(new THREE.Quaternion());
    // torso frame from the hip joints and the chest
    const frame = (left: number, right: number, lo: number, hi: number, out: THREE.Quaternion) => {
      this.P(left, _x).sub(this.P(right, _v2)).normalize();
      this.P(hi, _y).sub(this.P(lo, _v2));
      _y.addScaledVector(_x, -_y.dot(_x)).normalize();
      _z.crossVectors(_x, _y).normalize();
      _m.makeBasis(_x, _y, _z); return out.setFromRotationMatrix(_m);
    };
    const hipsW = frame(HIL, HIR, PEL, CHE, new THREE.Quaternion());
    const chestW = frame(SHL, SHR, CHE, NEC, new THREE.Quaternion());
    // hips position: pelvis particle into rig space
    this.P(PEL, _v); ch.rig.worldToLocal(_v); b.hips.position.copy(_v);
    b.hips.quaternion.copy(_qi.copy(rigQ).invert().multiply(hipsW));
    b.spine.quaternion.identity(); b.belly.quaternion.identity();
    b.chest.quaternion.copy(_qp.copy(hipsW).invert().multiply(chestW));
    b.neck.quaternion.identity();
    // head: aim the neck->head direction
    this.limb(b.head, chestW, NEC, HEAD, new THREE.Vector3(0, 1, 0));
    const limbs: [string, string, number, number][] = [['armL', 'chest', SHL, ELL], ['foreL', 'armL', ELL, WRL], ['armR', 'chest', SHR, ELR], ['foreR', 'armR', ELR, WRR], ['thighL', 'hips', HIL, KNL], ['shinL', 'thighL', KNL, ANL], ['thighR', 'hips', HIR, KNR], ['shinR', 'thighR', KNR, ANR]];
    const W: Record<string, THREE.Quaternion> = { hips: hipsW, chest: chestW };
    for (const [bn, parent, a, c] of limbs) W[bn] = this.limb(b[bn], W[parent], a, c, DOWN);
    this.limbF(b.footL, W.shinL, ANL, TOL); this.limbF(b.footR, W.shinR, ANR, TOR);
    b.handL.quaternion.identity(); b.handR.quaternion.identity();
  }
  /** set a bone so its rest axis (in its own frame) points from particle a to c; returns its world quaternion */
  private limb(bone: THREE.Bone, parentW: THREE.Quaternion, a: number, c: number, axis: THREE.Vector3) {
    this.P(c, _v).sub(this.P(a, _v2)).normalize();
    _qp.copy(parentW).invert(); _v.applyQuaternion(_qp);
    bone.quaternion.setFromUnitVectors(axis, _v);
    return parentW.clone().multiply(bone.quaternion);
  }
  private limbF(bone: THREE.Bone, parentW: THREE.Quaternion, a: number, c: number) { this.limb(bone, parentW, a, c, FWD); }

  /** where the body lies (for recover): ground point under the feet-end and the yaw that lays the body along -z */
  restInfo() {
    const pel = this.P(PEL, new THREE.Vector3()), head = this.P(HEAD, new THREE.Vector3());
    const d = head.sub(pel); d.y = 0; if (d.lengthSq() < 1e-6) d.set(0, 0, -1); d.normalize();
    const U = this.ch.P.hipY;
    const pos = pel.clone().addScaledVector(d, -U); pos.y = this.ground;
    return { pos, yaw: Math.atan2(-d.x, -d.z) };
  }
  dispose() { /* nothing pooled */ }
}
