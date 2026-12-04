// Proportion pass for the Limbo Phobia body (SALTCROWN races): the survivor body is built at life-size human
// proportions; this stretches the built bind-pose geometry segment by segment (longer or shorter legs and arms,
// bigger heads, broad shoulders, thick limbs, a round belly) the way skinning would, then hands back the new
// joint layout so the skeleton, the gait's leg IK and the ragdoll all agree with the new body.
// Every vertex moves by the blend of its bones' "proportion transforms" (scale about the joint + the joint's
// new position), so the seams at elbows, knees and the neck stay as smooth as the original weights make them.
import * as THREE from 'three';
import { BONES, BONE_PARENT, type BoneName, type Dims } from './humanModel';

export interface Proportions {
  /** thigh + shin length */
  legs?: number;
  /** upper arm + forearm length */
  arms?: number;
  /** spine + chest length */
  torso?: number;
  neck?: number;
  /** whole head (and lids) */
  head?: number;
  /** trunk width and depth */
  girth?: number;
  /** chest depth on top of girth (barrel chests) */
  chest?: number;
  /** arm thickness */
  armG?: number;
  /** leg thickness */
  legG?: number;
  /** shoulder joint spread */
  shoulders?: number;
  /** pelvis width */
  hips?: number;
  /** 0..1 round belly pushed out over the belt */
  belly?: number;
  hands?: number;
  feet?: number;
}

type V3 = [number, number, number];

/**
 * Reshape `geo` (bind pose, built with `d`) in place; returns the reshaped measurements. boneOf maps a skin index to
 * the bone whose transform it follows (secondary bones: their parent); pts are extra rest-pose points (secondary bone
 * pivots) moved in place the same way.
 */
export function reshapeBody(geo: THREE.BufferGeometry, d: Dims, p: Proportions, boneOf: (i: number) => BoneName | undefined = (i) => BONES[i], pts: { bone: BoneName; p: number[] }[] = []): Dims {
  const legs = p.legs ?? 1, arms = p.arms ?? 1, torso = p.torso ?? 1, neck = p.neck ?? 1, head = p.head ?? 1;
  const girth = p.girth ?? 1, chest = p.chest ?? 1, armG = p.armG ?? 1, legG = p.legG ?? 1;
  const shoulders = p.shoulders ?? 1, hipsW = p.hips ?? 1, hands = p.hands ?? 1, feet = p.feet ?? 1, belly = p.belly ?? 0;
  // per-bone scale about the joint (bind pose: bone axes = body axes)
  const S = {} as Record<BoneName, V3>;
  for (const b of BONES) S[b] = [1, 1, 1];
  S.hips = [girth * hipsW, 1, girth];
  S.spine = [girth, torso, girth];
  S.chest = [girth * (0.7 + 0.3 * shoulders), torso, girth * chest];
  S.neck = [0.6 + 0.4 * girth, neck, 0.6 + 0.4 * girth];
  S.head = [head, head, head]; S.lids = [head, head, head];
  for (const s of ['L', 'R'] as const) {
    S[('uarm' + s) as BoneName] = [armG, arms, armG];
    S[('farm' + s) as BoneName] = [armG, arms, armG];
    for (const b of ['hand', 'fing1', 'fing2', 'thumb']) S[(b + s) as BoneName] = [hands, hands, hands];
    S[('thigh' + s) as BoneName] = [legG, legs, legG];
    S[('shin' + s) as BoneName] = [legG, legs, legG];
    S[('foot' + s) as BoneName] = [feet, feet, feet];
  }
  // new joint offsets: a child joint sits where its parent's scaled segment now puts it
  const off = {} as Dims['off'];
  for (const b of BONES) {
    const o = d.off[b], par = BONE_PARENT[b];
    const ps = par ? S[par] : [1, 1, 1];
    off[b] = [o[0] * ps[0], o[1] * ps[1], o[2] * ps[2]];
    if (b === 'uarmL' || b === 'uarmR') off[b][0] *= shoulders;
    if (b === 'thighL' || b === 'thighR') off[b][0] = o[0] * girth * hipsW;
  }
  // stand on the ground: the sole sits as far under the ankle as before, scaled with the foot
  const ankle0 = d.rest.footL[1];
  const legDrop = off.thighL[1] + off.shinL[1] + off.footL[1];
  off.hips = [d.off.hips[0], ankle0 * feet - legDrop, d.off.hips[2]];
  const rest = {} as Dims['rest'];
  for (const b of BONES) {
    const par = BONE_PARENT[b], o = off[b];
    rest[b] = par ? [rest[par][0] + o[0], rest[par][1] + o[1], rest[par][2] + o[2]] : [o[0], o[1], o[2]];
  }
  // move every vertex by the blend of its bones' transforms
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const si = geo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const sw = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
  const n = pos.count;
  const s = d.s;
  const trunk = new Set<number>([BONES.indexOf('hips'), BONES.indexOf('spine'), BONES.indexOf('chest')]);
  // the belly: round, centred a hand below the bottom ribs, pushing forward most and a little to the sides
  const by = rest.spine[1] + 0.035 * s * torso, bs = 0.12 * s * torso, bamp = belly * 0.15 * s * girth;
  const bz = rest.spine[2];
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let nx = 0, ny = 0, nz = 0, tw = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w <= 0) continue;
      const b = boneOf(si.getComponent(i, k));
      if (!b) continue;
      const r0 = d.rest[b], r1 = rest[b], sc = S[b];
      nx += w * (r1[0] + sc[0] * (x - r0[0]));
      ny += w * (r1[1] + sc[1] * (y - r0[1]));
      nz += w * (r1[2] + sc[2] * (z - r0[2]));
      tw += w;
    }
    if (tw <= 0) continue;
    nx /= tw; ny /= tw; nz /= tw;
    if (bamp > 0) {
      let wt = 0;
      for (let k = 0; k < 4; k++) if (trunk.has(si.getComponent(i, k))) wt += sw.getComponent(i, k);
      if (wt > 0.01) {
        const dy = (ny - by) / bs;
        const g = Math.exp(-dy * dy * (dy > 0 ? 1.3 : 0.9));
        const ax = nx, az = nz - bz, r = Math.hypot(ax, az) || 1;
        const front = Math.max(0, az / r);
        const push = bamp * g * wt * (0.25 + 0.75 * front * front) * (r / (0.14 * s * girth));
        nx += (ax / r) * push * 0.55;
        nz += (az / r) * push;
        ny -= push * 0.12 * Math.max(0, -dy); // the weight sags a little
      }
    }
    pos.setXYZ(i, nx, ny, nz);
  }
  pos.needsUpdate = true;
  for (const q of pts) {
    const r0 = d.rest[q.bone], r1 = rest[q.bone], sc = S[q.bone];
    q.p[0] = r1[0] + sc[0] * (q.p[0] - r0[0]); q.p[1] = r1[1] + sc[1] * (q.p[1] - r0[1]); q.p[2] = r1[2] + sc[2] * (q.p[2] - r0[2]);
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  if (geo.getAttribute('normal')) geo.computeVertexNormals();
  return { ...d, s: d.s, headS: d.headS * head, off, rest, hipY: rest.hips[1] };
}
