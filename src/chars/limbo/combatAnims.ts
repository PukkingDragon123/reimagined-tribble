// Combat body animation: charged wind-ups, heavy releases, jabs, lunges,
// stomps, ground slashes, dodges, tackles, struggling against a grip, being
// pinned, and the execution moves. Registered into the human animator's
// named-animation table (src/entities/humanAnim.ts registerPose), so
// Player.playAnim(name) and peers' mirrored actionAnim both play them.
import type { Pose, JointName } from './humanRig';
import type { AnimInput } from './humanAnim';
import { registerPose } from './humanAnim';

type V = [number, number, number];
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const S = (P: Pose, j: JointName, x: number, y = 0, z = 0) => { P[j] = [x, y, z]; };

const UPPER: JointName[] = ['spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];
const LEGS: JointName[] = ['hips', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const ALL: JointName[] = [...UPPER, ...LEGS];

type KF = [number, Partial<Record<JointName, V>> & { rootY?: number; rootZ?: number; bodyPitch?: number; bodyY?: number; bodyRoll?: number }];
/** Catmull-Rom through four keys: motion flows through a key instead of stopping on it (arcs, follow-through) */
const cr = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};
/**
 * keyframe track. Segments flow through their keys on a spline (eased into
 * the first key and out of the last); `sharp` marks the strike: it
 * accelerates hard into its end key (an ease-in snap) for the impact.
 */
function track(K: KF[], u: number, P: Pose, sharp = -1) {
  let i = 0; while (i < K.length - 2 && u > K[i + 1][0]) i++;
  const [u0, A] = K[i], [u1, B] = K[i + 1];
  const Z = K[Math.max(0, i - 1)][1], W = K[Math.min(K.length - 1, i + 2)][1];
  const f0 = clamp((u - u0) / Math.max(1e-4, u1 - u0), 0, 1);
  const edge = i === 0 || i === K.length - 2;
  const f = i === sharp ? f0 * f0 * f0 : edge ? ease(f0) : f0;
  const keys = new Set([...Object.keys(A), ...Object.keys(B)]);
  const val = (o: any, k: string, j: number, d: number) => { const v = o[k]; return v === undefined ? d : typeof v === 'number' ? v : v[j]; };
  for (const k of keys) {
    const a = (A as any)[k], b = (B as any)[k];
    const num = typeof a === 'number' || typeof b === 'number';
    const one = (j: number) => {
      const pa = val(A, k, j, 0), pb = val(B, k, j, 0);
      if (i === sharp) return lerp(pa, pb, f);
      return cr(val(Z, k, j, pa), pa, pb, val(W, k, j, pb), f);
    };
    if (num) (P as any)[k] = one(0);
    else S(P, k as JointName, one(0), one(1), one(2));
  }
}
/** weight shift: the hips turn under the chest over planted feet, the pelvis slides toward the lead foot */
function hipTwist(P: Pose, k = 0.4) {
  const cy = P.chest?.[1] ?? 0, sy = P.spine?.[1] ?? 0;
  const tw = (cy + sy) * k;
  const h = P.hips ?? [0, 0, 0];
  P.hips = [h[0], h[1] + tw, h[2] - tw * 0.12];
  if (P.chest) P.chest = [P.chest[0], P.chest[1] - tw * 0.6, P.chest[2]];
  if (P.spine) P.spine = [P.spine[0], P.spine[1] - tw * 0.4, P.spine[2]];
  P.rootX = (P.rootX ?? 0) - tw * 0.05;
}

/** which way the weapon class swings: thrust (fists, blades, spears) or chop (everything with weight) */
function style(inp: AnimInput): 'fist' | 'thrust' | 'chop' | 'chop2' {
  const w = inp.weapon || 'unarmed';
  if (w === 'unarmed') return 'fist';
  if (w === 'blade' || w === 'spear') return 'thrust';
  if (inp.twoHanded || w === 'axe') return 'chop2';
  return 'chop';
}
const braced = (P: Pose, k = 1) => { S(P, 'thighL', -0.32 * k, 0, 0.12 * k); S(P, 'shinL', 0.36 * k); S(P, 'thighR', 0.22 * k, 0, -0.1 * k); S(P, 'shinR', 0.3 * k); S(P, 'footR', -0.2 * k, -0.3 * k); P.rootY = -0.07 * k; };

// ------------------------------------------------------------------ charge: a held wind-up that trembles when full
registerPose('cb_charge', (t, dur, inp, time) => {
  const P: Pose = {};
  const k = ease(dur > 0 ? t / dur : 1), full = t >= dur ? 1 : 0;
  const tr = full * (Math.sin(time * 41) * 0.035 + Math.sin(time * 27 + 1) * 0.025) + k * Math.sin(time * 13) * 0.012;
  const st = style(inp);
  if (st === 'fist') {
    S(P, 'uarmR', lerp(-0.6, -0.35, k) + tr, lerp(0.15, 0.6, k), lerp(-0.3, -0.5, k)); S(P, 'farmR', lerp(-2.1, -2.3, k)); S(P, 'handR', 0.2);
    S(P, 'uarmL', -0.95, -0.3, 0.3); S(P, 'farmL', -1.9); S(P, 'handL', 0.2, 0, 0.2);
    S(P, 'chest', 0.08, lerp(-0.25, -0.75, k) + tr, 0); S(P, 'spine', 0.1, lerp(0, -0.25, k), 0); S(P, 'head', 0.1, lerp(0.2, 0.7, k), 0);
  } else if (st === 'thrust') {
    S(P, 'uarmR', lerp(-0.7, -0.3, k) + tr, lerp(0.1, 0.55, k), lerp(-0.25, -0.65, k)); S(P, 'farmR', lerp(-1.2, -2.0, k)); S(P, 'handR', lerp(0.9, 1.4, k));
    S(P, 'uarmL', lerp(-0.9, -1.25, k), -0.3, 0.35); S(P, 'farmL', lerp(-1.5, -0.6, k)); S(P, 'handL', 0, 0, 0.3);
    S(P, 'chest', 0.06, lerp(-0.2, -0.8, k) + tr, 0); S(P, 'spine', 0.08 + k * 0.08, lerp(0, -0.3, k), 0); S(P, 'head', 0.06, lerp(0.15, 0.75, k), 0);
  } else {
    // over the shoulder and back, the spine arching; two hands for the big ones
    const two = st === 'chop2';
    S(P, 'uarmR', lerp(-1.1, -2.85, k) + tr, lerp(0.3, 0.2, k), lerp(-0.7, -0.35, k)); S(P, 'farmR', lerp(-1.7, -1.55, k)); S(P, 'handR', lerp(-0.6, -0.9, k));
    if (two) { S(P, 'uarmL', lerp(-1.05, -2.6, k) + tr, -0.55, 0.35); S(P, 'farmL', lerp(-1.5, -1.4, k)); S(P, 'handL', -0.7); }
    else { S(P, 'uarmL', lerp(-0.7, -1.1, k), -0.2, 0.4); S(P, 'farmL', -1.3); }
    S(P, 'chest', lerp(0.04, -0.25, k), lerp(-0.3, -0.55, k) + tr, 0); S(P, 'spine', lerp(0.1, -0.18, k), lerp(0, -0.2, k), 0); S(P, 'head', lerp(0.05, -0.05, k), lerp(0.28, 0.5, k), 0);
  }
  braced(P, 0.7 + k * 0.6);
  P.rootY = (P.rootY ?? 0) - k * 0.05;
  P.gripR = 1; P.gripL = st === 'chop2' || st === 'fist' ? 1 : 0.6;
  return { pose: P, mask: ALL };
}, { aim: true, dur: 1 });

// ------------------------------------------------------------------ heavy release
const HEAVY: Record<string, KF[]> = {
  fist: [
    [0, { uarmR: [-0.35, 0.6, -0.5], farmR: [-2.3, 0, 0], chest: [0.08, -0.75, 0], spine: [0.1, -0.25, 0], uarmL: [-0.95, -0.3, 0.3], farmL: [-1.9, 0, 0], rootY: -0.1, rootZ: 0 }],
    [0.4, { uarmR: [-1.62, 0.05, -0.05], farmR: [-0.05, 0, 0], chest: [0.12, 0.75, 0], spine: [0.22, 0.3, 0], uarmL: [-0.4, 0, 0.5], farmL: [-1.9, 0, 0], rootY: -0.16, rootZ: 0.12 }],
    [0.62, { uarmR: [-1.58, 0.05, -0.05], farmR: [-0.08, 0, 0], chest: [0.12, 0.7, 0], spine: [0.22, 0.3, 0], uarmL: [-0.45, 0, 0.5], farmL: [-1.9, 0, 0], rootY: -0.15, rootZ: 0.12 }],
    [1, { uarmR: [-0.7, 0.2, -0.3], farmR: [-2.0, 0, 0], chest: [0.08, -0.2, 0], spine: [0.1, 0, 0], uarmL: [-0.9, -0.3, 0.3], farmL: [-1.9, 0, 0], rootY: -0.05, rootZ: 0 }],
  ],
  thrust: [
    [0, { uarmR: [-0.3, 0.55, -0.65], farmR: [-2.0, 0, 0], handR: [1.4, 0, 0], chest: [0.06, -0.8, 0], spine: [0.16, -0.3, 0], uarmL: [-1.25, -0.3, 0.35], farmL: [-0.6, 0, 0], rootY: -0.1 }],
    [0.4, { uarmR: [-1.6, 0.1, -0.1], farmR: [-0.02, 0, 0], handR: [1.25, 0, 0], chest: [0.15, 0.55, 0], spine: [0.3, 0.25, 0], uarmL: [-0.5, 0, 0.6], farmL: [-1.2, 0, 0], rootY: -0.2, rootZ: 0.16 }],
    [0.65, { uarmR: [-1.55, 0.1, -0.1], farmR: [-0.05, 0, 0], handR: [1.2, 0, 0], chest: [0.15, 0.5, 0], spine: [0.3, 0.25, 0], uarmL: [-0.5, 0, 0.6], farmL: [-1.2, 0, 0], rootY: -0.19, rootZ: 0.15 }],
    [1, { uarmR: [-0.75, 0.1, -0.25], farmR: [-1.2, 0, 0], handR: [0.9, 0, 0], chest: [0.06, -0.2, 0], spine: [0.1, 0, 0], uarmL: [-0.9, -0.2, 0.35], farmL: [-1.5, 0, 0], rootY: -0.05 }],
  ],
  chop: [
    [0, { uarmR: [-2.85, 0.2, -0.35], farmR: [-1.55, 0, 0], handR: [-0.9, 0, 0], chest: [-0.25, -0.55, 0], spine: [-0.18, -0.2, 0], head: [-0.05, 0.4, 0], uarmL: [-1.1, -0.2, 0.4], farmL: [-1.3, 0, 0], rootY: -0.08 }],
    [0.4, { uarmR: [-0.65, 0.1, -0.05], farmR: [-0.12, 0, 0], handR: [1.1, 0, 0], chest: [0.35, 0.3, 0], spine: [0.45, 0.15, 0], head: [0.3, -0.1, 0], uarmL: [-0.4, 0, 0.55], farmL: [-1.0, 0, 0], rootY: -0.22, rootZ: 0.1 }],
    [0.6, { uarmR: [-0.6, 0.1, -0.05], farmR: [-0.15, 0, 0], handR: [1.0, 0, 0], chest: [0.35, 0.3, 0], spine: [0.45, 0.15, 0], head: [0.3, -0.1, 0], uarmL: [-0.4, 0, 0.55], farmL: [-1.0, 0, 0], rootY: -0.21, rootZ: 0.1 }],
    [1, { uarmR: [-1.1, 0.25, -0.6], farmR: [-1.6, 0, 0], handR: [-0.4, 0, 0], chest: [0.05, -0.2, 0], spine: [0.1, 0, 0], head: [0.05, 0.2, 0], uarmL: [-0.7, -0.2, 0.35], farmL: [-1.4, 0, 0], rootY: -0.04 }],
  ],
  chop2: [
    [0, { uarmR: [-2.85, 0.2, -0.35], farmR: [-1.55, 0, 0], handR: [-0.9, 0, 0], uarmL: [-2.6, -0.55, 0.35], farmL: [-1.4, 0, 0], handL: [-0.7, 0, 0], chest: [-0.25, -0.55, 0], spine: [-0.18, -0.2, 0], head: [-0.05, 0.45, 0], rootY: -0.08 }],
    [0.42, { uarmR: [-0.55, 0.05, 0.05], farmR: [-0.1, 0, 0], handR: [1.2, 0, 0], uarmL: [-0.6, -0.1, 0.1], farmL: [-0.15, 0, 0], handL: [1.1, 0, 0], chest: [0.5, 0, 0], spine: [0.6, 0, 0], head: [0.35, 0, 0], rootY: -0.3, rootZ: 0.12 }],
    [0.64, { uarmR: [-0.5, 0.05, 0.05], farmR: [-0.12, 0, 0], handR: [1.15, 0, 0], uarmL: [-0.55, -0.1, 0.1], farmL: [-0.15, 0, 0], handL: [1.05, 0, 0], chest: [0.5, 0, 0], spine: [0.6, 0, 0], head: [0.35, 0, 0], rootY: -0.29, rootZ: 0.12 }],
    [1, { uarmR: [-0.6, 0.35, -0.55], farmR: [-2.0, 0.3, 0], handR: [-0.5, 0, 0], uarmL: [-1.05, -0.75, 0.45], farmL: [-1.5, 0, 0], handL: [-0.4, 0, 0], chest: [0.04, -0.4, 0], spine: [0.1, -0.1, 0], head: [0.05, 0.4, 0], rootY: -0.05 }],
  ],
};
registerPose('cb_heavy', (t, dur, inp) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const st = style(inp);
  track(HEAVY[st], u, P, 0);
  const s = u < 0.4 ? ease(u / 0.4) : 1 - ease((u - 0.65) / 0.35);
  S(P, 'thighL', -0.55 * s - 0.2, 0, 0.12); S(P, 'shinL', 0.5 * s + 0.25); S(P, 'thighR', 0.35 * s + 0.15, 0, -0.1); S(P, 'shinR', 0.25 + 0.2 * s); S(P, 'footR', -0.3 - 0.3 * s, -0.3);
  hipTwist(P, 0.45);
  // the impact shudders back up the arms for a moment after contact
  if (u > 0.4 && u < 0.55) { const j = Math.sin((u - 0.4) * 140) * (0.55 - u) * 0.5; P.uarmR![0] += j; if (P.chest) P.chest[0] += j * 0.3; }
  P.gripR = 1; P.gripL = st === 'chop2' ? 1 : 0.8;
  return { pose: P, mask: ALL };
}, { aim: true, dur: 0.5 });

// ------------------------------------------------------------------ jabs (barrage): fast, alternating
const jab = (left: boolean) => (t: number, dur: number, inp: AnimInput, time: number) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  // a hitch back first (anticipation), snap out, ease home
  const k = u < 0.12 ? -0.22 * ease(u / 0.12) : u < 0.42 ? lerp(-0.22, 1, ((u - 0.12) / 0.3) ** 0.6) : 1 - ease((u - 0.42) / 0.58);
  const w = inp.weapon || 'unarmed';
  const bob = Math.sin(time * 9) * 0.02;
  if (w === 'unarmed' || left) {
    // straight punches; a weapon hand jabs with the free fist between strikes
    const [a, o] = left ? ['L', 'R'] as const : ['R', 'L'] as const;
    const sg = left ? 1 : -1;
    S(P, ('uarm' + a) as JointName, lerp(-0.75, -1.6, k) + bob, lerp(-0.15 * sg, 0.05 * sg, k), lerp(0.32 * sg, 0.05 * sg, k)); S(P, ('farm' + a) as JointName, lerp(-2.0, -0.05, k)); S(P, ('hand' + a) as JointName, 0.15);
    S(P, ('uarm' + o) as JointName, -0.65 - bob, 0.15 * -sg, -0.3 * sg); S(P, ('farm' + o) as JointName, -2.1); S(P, ('hand' + o) as JointName, 0.2);
    S(P, 'chest', 0.08, lerp(-0.2, 0.45, k) * (left ? -1 : 1), 0); S(P, 'spine', 0.1 + k * 0.08, 0, 0); S(P, 'head', 0.12, 0.2 * (left ? 1 : -1), 0);
  } else {
    // quick weapon stabs / pokes
    S(P, 'uarmR', lerp(-0.7, -1.55, k), 0.1, lerp(-0.25, -0.05, k)); S(P, 'farmR', lerp(-1.4, -0.05, k)); S(P, 'handR', 1.1);
    S(P, 'uarmL', -0.9, -0.2, 0.35); S(P, 'farmL', -1.6);
    S(P, 'chest', 0.08, lerp(-0.25, 0.35, k), 0); S(P, 'spine', 0.12 + k * 0.08, 0, 0);
  }
  braced(P, 0.8);
  hipTwist(P, 0.35);
  P.rootZ = 0.04 * k; P.gripL = 1; P.gripR = 1;
  return { pose: P, mask: ALL };
};
registerPose('cb_jab', jab(false), { aim: true, dur: 0.16 });
registerPose('cb_jab2', jab(true), { aim: true, dur: 0.16 });

// ------------------------------------------------------------------ sprint lunge: low, long, weapon arm fully out
registerPose('cb_lunge', (t, dur, inp) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const k = u < 0.35 ? ease(u / 0.35) : u < 0.7 ? 1 : 1 - ease((u - 0.7) / 0.3);
  const st = style(inp);
  if (st === 'chop' || st === 'chop2') {
    // a running blow: the weapon comes round flat
    S(P, 'uarmR', lerp(-1.0, -1.5, k), lerp(0.6, -0.4, k), lerp(-0.6, 0.1, k)); S(P, 'farmR', lerp(-1.6, -0.2, k)); S(P, 'handR', lerp(-0.4, 1.0, k));
    if (st === 'chop2') { S(P, 'uarmL', lerp(-1.1, -1.45, k), lerp(-0.8, -0.3, k), 0.3); S(P, 'farmL', lerp(-1.5, -0.3, k)); }
    else { S(P, 'uarmL', -0.3, 0, 0.7); S(P, 'farmL', -0.6); }
    S(P, 'chest', 0.15, lerp(-0.6, 0.6, k), 0);
  } else {
    S(P, 'uarmR', lerp(-0.6, -1.62, k), 0.05, lerp(-0.3, -0.05, k)); S(P, 'farmR', lerp(-1.8, -0.02, k)); S(P, 'handR', st === 'fist' ? 0.1 : 1.3);
    if (inp.twoHanded) { S(P, 'uarmL', lerp(-1.0, -1.5, k), -0.35, 0.15); S(P, 'farmL', lerp(-0.6, -0.1, k)); }
    else { S(P, 'uarmL', lerp(-0.6, 0.2, k), 0, lerp(0.4, 0.8, k)); S(P, 'farmL', -0.5); }
    S(P, 'chest', 0.12, lerp(-0.4, 0.45, k), 0);
  }
  S(P, 'spine', 0.2 + k * 0.25, 0, 0); S(P, 'head', -0.1 * k, 0, 0);
  S(P, 'thighL', -0.9 * k - 0.1, 0, 0.1); S(P, 'shinL', 0.7 * k + 0.2); S(P, 'footL', 0.2 * k);
  S(P, 'thighR', 0.7 * k, 0, -0.08); S(P, 'shinR', 0.25 + 0.15 * k); S(P, 'footR', -0.5 * k);
  hipTwist(P, 0.3);
  P.rootY = -0.28 * k; P.rootZ = 0.18 * k; P.gripR = 1; P.gripL = inp.twoHanded ? 1 : 0.4;
  return { pose: P, mask: ALL };
}, { aim: true, noIK: true, dur: 0.5 });

// ------------------------------------------------------------------ shoulder tackle
registerPose('cb_tackle', (t, dur) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const k = u < 0.3 ? ease(u / 0.3) : u < 0.65 ? 1 : 1 - ease((u - 0.65) / 0.35);
  S(P, 'spine', 0.55 * k, -0.35 * k, 0); S(P, 'chest', 0.2 * k, -0.4 * k, 0.1 * k); S(P, 'head', -0.35 * k, 0.4 * k, 0);
  S(P, 'uarmL', -0.9 * k, 0, 0.15); S(P, 'farmL', -2.0 * k); S(P, 'uarmR', -0.3, 0, -0.3 * k); S(P, 'farmR', -1.6 * k);
  S(P, 'thighL', -1.0 * k, 0, 0.1); S(P, 'shinL', 0.8 * k + 0.1); S(P, 'thighR', 0.6 * k, 0, -0.1); S(P, 'shinR', 0.3 + 0.2 * k); S(P, 'footR', -0.4 * k);
  P.rootY = -0.22 * k; P.rootZ = 0.15 * k; P.gripL = 1; P.gripR = 1;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 0.55 });

// ------------------------------------------------------------------ stomp: knee up high, then drive the heel down
registerPose('cb_stomp', (t, dur, _inp, time) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  track([
    [0, { thighR: [-0.2, 0, -0.05], shinR: [0.3, 0, 0], footR: [0, 0, 0], thighL: [-0.1, 0, 0.08], shinL: [0.2, 0, 0], spine: [0.05, 0, 0], uarmL: [-0.4, 0, 0.5], uarmR: [-0.4, 0, -0.5], rootY: -0.02 }],
    [0.42, { thighR: [-1.75, 0, -0.08], shinR: [2.0, 0, 0], footR: [0.4, 0, 0], thighL: [0.05, 0, 0.06], shinL: [0.25, 0, 0], spine: [-0.15, 0, 0], head: [0.45, 0, 0], uarmL: [-0.6, 0, 0.9], farmL: [-0.6, 0, 0], uarmR: [-0.6, 0, -0.9], farmR: [-0.6, 0, 0], rootY: 0.02 }],
    [0.55, { thighR: [-0.45, 0, -0.06], shinR: [0.15, 0, 0], footR: [-0.25, 0, 0], thighL: [-0.25, 0, 0.08], shinL: [0.65, 0, 0], spine: [0.35, 0, 0], head: [0.55, 0, 0], uarmL: [-0.2, 0, 0.75], farmL: [-0.8, 0, 0], uarmR: [-0.2, 0, -0.75], farmR: [-0.8, 0, 0], rootY: -0.17 }],
    [0.72, { thighR: [-0.5, 0, -0.06], shinR: [0.2, 0, 0], footR: [-0.25, 0, 0], thighL: [-0.25, 0, 0.08], shinL: [0.6, 0, 0], spine: [0.32, 0, 0], head: [0.5, 0, 0], uarmL: [-0.25, 0, 0.7], farmL: [-0.8, 0, 0], uarmR: [-0.25, 0, -0.7], farmR: [-0.8, 0, 0], rootY: -0.15 }],
    [1, { thighR: [-0.1, 0, -0.05], shinR: [0.2, 0, 0], thighL: [-0.1, 0, 0.08], shinL: [0.2, 0, 0], spine: [0.08, 0, 0], uarmL: [-0.4, 0, 0.4], uarmR: [-0.4, 0, -0.4], rootY: -0.02 }],
  ], u, P, 1);
  // a grinding twist when it is held (finishers)
  if (u > 0.55 && u < 0.75) P.footR![1] = Math.sin(time * 30) * 0.25;
  P.gripL = 0.8; P.gripR = 1;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 0.55 });

// ------------------------------------------------------------------ ground slash / down-stab at something on the floor
registerPose('cb_slash', (t, dur, inp) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const st = style(inp);
  const two = st === 'chop2' || inp.twoHanded;
  track([
    [0, { uarmR: [-2.7, 0.3, -0.45], farmR: [-1.4, 0, 0], handR: [-0.8, 0, 0], uarmL: two ? [-2.5, -0.5, 0.4] : [-0.8, -0.2, 0.5], farmL: two ? [-1.3, 0, 0] : [-1.2, 0, 0], chest: [-0.15, -0.5, 0], spine: [-0.1, -0.2, 0], head: [0.2, 0.3, 0], rootY: -0.05 }],
    [0.46, { uarmR: [-0.35, 0.0, 0.05], farmR: [-0.1, 0, 0], handR: [st === 'thrust' ? 1.5 : 1.2, 0, 0], uarmL: two ? [-0.4, -0.1, 0.1] : [-0.3, 0, 0.6], farmL: two ? [-0.15, 0, 0] : [-0.7, 0, 0], chest: [0.55, 0.25, 0], spine: [0.75, 0.1, 0], head: [0.5, 0, 0], rootY: -0.38, rootZ: 0.06 }],
    [0.66, { uarmR: [-0.4, 0.0, 0.05], farmR: [-0.12, 0, 0], handR: [1.1, 0, 0], uarmL: two ? [-0.45, -0.1, 0.1] : [-0.3, 0, 0.6], farmL: two ? [-0.2, 0, 0] : [-0.7, 0, 0], chest: [0.55, 0.25, 0], spine: [0.72, 0.1, 0], head: [0.5, 0, 0], rootY: -0.36, rootZ: 0.06 }],
    [1, { uarmR: [-0.8, 0.2, -0.3], farmR: [-1.3, 0, 0], handR: [0.2, 0, 0], uarmL: [-0.7, -0.2, 0.35], farmL: [-1.3, 0, 0], chest: [0.06, -0.1, 0], spine: [0.1, 0, 0], head: [0.1, 0, 0], rootY: -0.05 }],
  ], u, P, 0);
  const k = clamp(-(P.rootY ?? 0) / 0.38, 0, 1);
  S(P, 'thighL', -0.9 * k - 0.15, 0, 0.12); S(P, 'shinL', 1.1 * k + 0.2); S(P, 'thighR', 0.3 * k + 0.1, 0, -0.1); S(P, 'shinR', 0.9 * k + 0.2); S(P, 'footR', 0.3 * k);
  P.gripR = 1; P.gripL = two ? 1 : 0.6;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 0.5 });

// ------------------------------------------------------------------ dodge: a low sidestep / backstep
const dodge = (dir: 'l' | 'r' | 'b' | 'f') => (t: number, dur: number) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const k = u < 0.25 ? ease(u / 0.25) : 1 - ease((u - 0.45) / 0.55);
  const side = dir === 'l' ? 1 : dir === 'r' ? -1 : 0;
  P.rootY = -0.3 * k; P.bodyRoll = side * 0.22 * k; P.rootX = side * 0.12 * k;
  P.rootZ = (dir === 'b' ? -0.14 : dir === 'f' ? 0.12 : 0) * k;
  S(P, 'spine', (dir === 'b' ? -0.1 : 0.32) * k, 0, -side * 0.2 * k); S(P, 'chest', 0.1 * k, side * 0.3 * k, 0); S(P, 'head', 0.2 * k, -side * 0.3 * k, 0);
  S(P, 'thighL', -0.7 * k, 0, (0.35 + side * 0.25) * k); S(P, 'shinL', 1.0 * k); S(P, 'thighR', -0.5 * k, 0, (-0.35 + side * 0.25) * k); S(P, 'shinR', 0.9 * k);
  S(P, 'uarmL', -0.9 * k, -0.2, 0.55 * k); S(P, 'farmL', -1.6 * k); S(P, 'uarmR', -0.9 * k, 0.2, -0.55 * k); S(P, 'farmR', -1.6 * k);
  P.gripL = 1; P.gripR = 1;
  return { pose: P, mask: ALL };
};
registerPose('cb_dodge_l', dodge('l'), { noIK: true, dur: 0.3 });
registerPose('cb_dodge_r', dodge('r'), { noIK: true, dur: 0.3 });
registerPose('cb_dodge_b', dodge('b'), { noIK: true, dur: 0.3 });
registerPose('cb_dodge_f', dodge('f'), { noIK: true, dur: 0.3 });

// ------------------------------------------------------------------ struggling in a grip: arms locked out, shoving, shaking
registerPose('cb_struggle', (t, _dur, _inp, time) => {
  const P: Pose = {};
  const h = Math.sin(time * 19) * 0.08 + Math.sin(time * 7.3) * 0.06, j = Math.max(0, Math.sin(time * 5.1)) ** 6;
  S(P, 'uarmL', -1.35 + h, -0.25, 0.2); S(P, 'farmL', -0.45 - j * 0.6); S(P, 'handL', -0.9);
  S(P, 'uarmR', -1.35 - h, 0.25, -0.2); S(P, 'farmR', -0.45 - j * 0.6); S(P, 'handR', -0.9);
  S(P, 'spine', -0.18 + j * 0.25, 0, h * 0.4); S(P, 'chest', -0.1, h * 0.8, 0); S(P, 'head', 0.25 + h, -h * 2, 0);
  S(P, 'thighL', -0.45, 0, 0.14); S(P, 'shinL', 0.55); S(P, 'thighR', 0.4, 0, -0.12); S(P, 'shinR', 0.3); S(P, 'footR', -0.45);
  P.rootY = -0.14 + j * 0.04; P.rootZ = -0.1 + j * 0.06; P.gripL = 0.9; P.gripR = 0.9; P.blink = j > 0.5 ? 1 : 0;
  void t;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 3 });

// ------------------------------------------------------------------ pinned on the back, holding its head off
registerPose('cb_pinned', (t, _dur, _inp, time) => {
  const P: Pose = {};
  const fall = ease(t / 0.35);
  const h = Math.sin(time * 17) * 0.1 + Math.sin(time * 6.1) * 0.08, k = Math.max(0, Math.sin(time * 4.3)) ** 5;
  P.bodyPitch = -1.5708 * fall; P.bodyY = 0.13 * fall; P.rootY = -0.2 * (1 - fall);
  S(P, 'uarmL', -1.5 + h, -0.2, 0.25); S(P, 'farmL', -0.6 + k * 0.4); S(P, 'handL', -0.9);
  S(P, 'uarmR', -1.5 - h, 0.2, -0.25); S(P, 'farmR', -0.6 + k * 0.4); S(P, 'handR', -0.9);
  S(P, 'spine', 0.25 + k * 0.1, 0, 0); S(P, 'chest', 0.15, h, 0); S(P, 'head', 0.4 + h * 0.5, -h * 3, 0);
  S(P, 'thighL', -0.9 - k * 0.5, 0, 0.2); S(P, 'shinL', 1.2); S(P, 'thighR', -0.5 + k * 0.3, 0, -0.2); S(P, 'shinR', 0.9 + k * 0.6);
  P.gripL = 1; P.gripR = 1; P.blink = k > 0.5 ? 1 : 0;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 3 });

// ------------------------------------------------------------------ execution moves
// kneel on one knee and drive the weapon (or the fist) straight down, twice
registerPose('cb_downstab', (t, dur, inp) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const two = inp.twoHanded || inp.weapon === 'spear';
  const beat = (a: number) => { const x = (u - a) / 0.18; return x < 0 ? 0 : x < 0.5 ? ease(x * 2) : x < 1 ? 1 - ease((x - 0.5) * 2) * 0.85 : 0.15; };
  const raise = u < 0.2 ? ease(u / 0.2) : 1 - Math.max(beat(0.22), beat(0.58));
  const dn = Math.max(beat(0.22), beat(0.58));
  S(P, 'thighL', -1.3, 0, 0.08); S(P, 'shinL', 1.5); S(P, 'footL', -0.1);
  S(P, 'thighR', 0.2, 0, -0.06); S(P, 'shinR', 1.7); S(P, 'footR', 0.7);
  S(P, 'uarmR', lerp(-0.6, -2.8, raise) + dn * 1.9, 0.1, -0.15); S(P, 'farmR', lerp(-1.2, -1.3, raise) + dn * 1.1); S(P, 'handR', lerp(0.3, -0.6, raise) + dn * 1.6);
  if (two) { S(P, 'uarmL', lerp(-0.6, -2.6, raise) + dn * 1.8, -0.4, 0.2); S(P, 'farmL', lerp(-1.2, -1.2, raise) + dn * 1.0); S(P, 'handL', -0.5 + dn * 1.4); }
  else { S(P, 'uarmL', -0.5, 0, 0.5); S(P, 'farmL', -0.4); S(P, 'handL', -1.0); }
  S(P, 'spine', 0.25 + dn * 0.45 - raise * 0.15, 0, 0); S(P, 'chest', 0.1 + dn * 0.2, 0, 0); S(P, 'head', 0.45 + dn * 0.2, 0, 0);
  P.rootY = -0.44 - dn * 0.04; P.gripL = two ? 1 : 0.6; P.gripR = 1;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 1.2 });

// two hands on a limb, foot braced, wrench back until it comes away
registerPose('cb_rip', (t, dur, _inp, time) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const grab = ease(u / 0.25), pull = ease((u - 0.3) / 0.45), snap = u > 0.75 ? ease((u - 0.75) / 0.1) : 0;
  const sh = (u > 0.3 && u < 0.75 ? 1 : 0) * Math.sin(time * 33) * 0.05;
  S(P, 'uarmL', lerp(-0.6, -1.45, grab) + pull * 0.6 + sh, -0.3, 0.15); S(P, 'farmL', lerp(-1.4, -0.3, grab) - pull * 1.2);
  S(P, 'uarmR', lerp(-0.6, -1.4, grab) + pull * 0.6 - sh, 0.3, -0.15); S(P, 'farmR', lerp(-1.4, -0.3, grab) - pull * 1.2);
  S(P, 'spine', 0.35 * grab - pull * 0.55 - snap * 0.15, pull * 0.3, 0); S(P, 'chest', -pull * 0.25, pull * 0.25, 0); S(P, 'head', 0.3 - pull * 0.5, 0, 0);
  S(P, 'thighL', -0.6 - pull * 0.5, 0, 0.12); S(P, 'shinL', 0.4 + pull * 0.2); S(P, 'thighR', 0.3 + pull * 0.2, 0, -0.1); S(P, 'shinR', 0.5);
  P.rootY = -0.16 - pull * 0.06; P.rootZ = -0.18 * pull - snap * 0.12; P.gripL = 1; P.gripR = 1;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 1.4 });

// a spear (or blade) driven in and the body lifted overhead on it
registerPose('cb_lift', (t, dur, _inp, time) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const thrust = ease(u / 0.22), up = ease((u - 0.3) / 0.35), hold = u > 0.65 ? Math.sin(time * 24) * 0.04 : 0;
  S(P, 'uarmR', lerp(-0.5, -1.6, thrust) - up * 1.35 + hold, 0.1, -0.1); S(P, 'farmR', lerp(-1.4, -0.05, thrust) - up * 0.4); S(P, 'handR', 1.3 - up * 0.8);
  S(P, 'uarmL', lerp(-1.0, -1.55, thrust) - up * 1.3 - hold, -0.35, 0.15); S(P, 'farmL', lerp(-0.6, -0.1, thrust) - up * 0.5); S(P, 'handL', 1.2 - up * 0.8);
  S(P, 'spine', 0.25 * thrust - up * 0.45, 0, 0); S(P, 'chest', -up * 0.2, 0, 0); S(P, 'head', -up * 0.35, 0, 0);
  braced(P, 1.2);
  P.rootY = -0.12 - up * 0.08; P.gripL = 1; P.gripR = 1;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 1.6 });

// a front kick (knock it over before the finish)
registerPose('cb_kick', (t, dur) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const ch = u < 0.3 ? ease(u / 0.3) : u < 0.6 ? 1 : 1 - ease((u - 0.6) / 0.4);
  const ex = u < 0.3 ? 0 : u < 0.42 ? ease((u - 0.3) / 0.12) : u < 0.6 ? 1 - ease((u - 0.42) / 0.18) : 0;
  S(P, 'thighR', -1.45 * ch - 0.2 * ex, 0, -0.04); S(P, 'shinR', 1.9 * ch - 1.85 * ex); S(P, 'footR', 0.3 * ch - 0.7 * ex);
  S(P, 'thighL', 0.05 * ch, 0, 0.03); S(P, 'shinL', 0.18 * ch);
  S(P, 'spine', -0.2 * ch - 0.15 * ex, 0, 0); S(P, 'head', 0.3 * ch);
  S(P, 'uarmL', -0.6 * ch, 0, 0.6 * ch); S(P, 'uarmR', 0.3 * ch, 0, -0.5 * ch); S(P, 'farmL', -0.8); S(P, 'farmR', -0.7);
  P.rootZ = -0.06 * ch; P.rootY = -0.03 * ch; P.gripL = 0.8; P.gripR = 1;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 0.6 });

// a jump onto something big: crouch, spring up, land with the weapon high
registerPose('cb_leap', (t, dur) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const cr = u < 0.2 ? ease(u / 0.2) : u < 0.3 ? 1 - ease((u - 0.2) / 0.1) : u > 0.75 ? ease((u - 0.75) / 0.25) * 0.7 : 0;
  const air = u > 0.25 && u < 0.78 ? Math.sin(((u - 0.25) / 0.53) * Math.PI) : 0;
  P.rootY = -0.4 * cr + air * 0.7;
  S(P, 'thighL', -1.2 * cr - air * 0.9, 0, 0.1); S(P, 'shinL', 1.6 * cr + air * 1.4); S(P, 'thighR', -1.0 * cr - air * 0.5, 0, -0.1); S(P, 'shinR', 1.5 * cr + air * 1.0);
  S(P, 'uarmR', -0.8 - air * 2.0 - cr * 0.5, 0.1, -0.2); S(P, 'farmR', -1.2); S(P, 'uarmL', -0.6 - air * 1.6, -0.2, 0.4); S(P, 'farmL', -1.0);
  S(P, 'spine', 0.3 * cr - air * 0.2, 0, 0); S(P, 'head', 0.2 * cr);
  P.gripL = 1; P.gripR = 1;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 0.8 });

// ------------------------------------------------------------------ round 24: each weapon swings like itself
// Weight and momentum in the keys: a wind-up that loads the hips, a snap into contact (the `sharp` segment),
// a follow-through that carries on past the target, and a recovery that takes as long as the thing is heavy.
// The hit lands where src/game/combat.ts ANIM_HIT says (the end of the sharp segment).

// a blade: a quick diagonal cut, chambered high by the right ear, the wrist leading through, finishing low and left
const CUT: KF[] = [
  [0, { uarmR: [-1.0, 0.2, -0.5], farmR: [-1.6, 0, 0], handR: [-0.2, 0, 0], chest: [0.04, -0.2, 0], spine: [0.08, -0.05, 0], uarmL: [-0.6, 0, 0.4], farmL: [-1.3, 0, 0], rootY: -0.04, rootZ: 0 }],
  [0.22, { uarmR: [-2.15, 0.35, -0.95], farmR: [-1.95, 0, 0], handR: [-0.85, 0, 0], chest: [0.0, -0.8, 0], spine: [0.05, -0.28, 0], head: [0.05, 0.38, 0], uarmL: [-0.95, -0.1, 0.5], farmL: [-1.1, 0, 0], rootY: -0.08, rootZ: -0.02 }],
  [0.36, { uarmR: [-1.35, 0.1, 0.1], farmR: [-0.3, 0, 0], handR: [1.25, 0, 0], chest: [0.12, 0.38, 0], spine: [0.17, 0.16, 0], head: [0.1, -0.1, 0], uarmL: [-0.45, 0, 0.6], farmL: [-1.4, 0, 0], rootY: -0.1, rootZ: 0.07 }],
  [0.56, { uarmR: [-0.65, 0.0, 0.8], farmR: [-0.5, 0, 0], handR: [1.0, 0, 0], chest: [0.18, 0.9, 0], spine: [0.22, 0.32, 0], head: [0.12, -0.42, 0], uarmL: [-0.4, 0, 0.75], farmL: [-1.5, 0, 0], rootY: -0.11, rootZ: 0.08 }],
  [1, { uarmR: [-1.0, 0.2, -0.5], farmR: [-1.6, 0, 0], handR: [-0.1, 0, 0], chest: [0.04, -0.12, 0], spine: [0.08, 0, 0], head: [0.05, 0.05, 0], uarmL: [-0.6, 0, 0.4], farmL: [-1.3, 0, 0], rootY: -0.04, rootZ: 0 }],
];
registerPose('cb_cut', (t, dur) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  track(CUT, u, P, 1);
  const s = u < 0.36 ? ease(u / 0.36) : 1 - ease((u - 0.56) / 0.44);
  // a lead step into the cut, the back heel coming up
  S(P, 'thighL', -0.38 * s - 0.12, 0, 0.12); S(P, 'shinL', 0.4 * s + 0.2); S(P, 'thighR', 0.25 * s + 0.1, 0, -0.1); S(P, 'shinR', 0.28 + 0.15 * s); S(P, 'footR', -0.25 - 0.3 * s, -0.25);
  hipTwist(P, 0.45);
  P.gripR = 1; P.gripL = 0;
  return { pose: P, mask: ALL };
}, { aim: true, dur: 0.32 });

// a club, a pipe, a bat in one hand: thrown back over the head, the weight brings it down and on past the hip
const CLUB: KF[] = [
  [0, { uarmR: [-1.05, 0.3, -0.75], farmR: [-1.75, 0, 0], handR: [-0.7, 0, 0], chest: [0.04, -0.3, 0], spine: [0.1, 0, 0], head: [0.05, 0.25, 0], uarmL: [-0.75, -0.2, 0.35], farmL: [-1.45, 0, 0], rootY: -0.04, rootZ: 0 }],
  [0.3, { uarmR: [-2.85, 0.2, -0.35], farmR: [-1.65, 0, 0], handR: [-0.95, 0, 0], chest: [-0.12, -0.55, 0], spine: [-0.06, -0.16, 0], head: [-0.02, 0.32, 0], uarmL: [-1.25, -0.2, 0.3], farmL: [-0.8, 0, 0], rootY: -0.03, rootZ: -0.05 }],
  [0.5, { uarmR: [-1.2, 0.05, -0.05], farmR: [-0.18, 0, 0], handR: [1.05, 0, 0], chest: [0.32, 0.3, 0], spine: [0.27, 0.1, 0], head: [0.16, -0.12, 0], uarmL: [-0.4, 0, 0.55], farmL: [-1.2, 0, 0], rootY: -0.12, rootZ: 0.1 }],
  [0.7, { uarmR: [-0.35, 0, 0.3], farmR: [-0.3, 0, 0], handR: [0.8, 0, 0], chest: [0.44, 0.52, 0], spine: [0.34, 0.16, 0], head: [0.22, -0.22, 0], uarmL: [-0.3, 0, 0.7], farmL: [-1.3, 0, 0], rootY: -0.15, rootZ: 0.12 }],
  [1, { uarmR: [-1.05, 0.3, -0.75], farmR: [-1.75, 0, 0], handR: [-0.6, 0, 0], chest: [0.04, -0.25, 0], spine: [0.1, 0, 0], head: [0.05, 0.2, 0], uarmL: [-0.75, -0.2, 0.35], farmL: [-1.45, 0, 0], rootY: -0.04, rootZ: 0 }],
];
registerPose('cb_club', (t, dur) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  track(CLUB, u, P, 1);
  const s = u < 0.5 ? ease(u / 0.5) : 1 - ease((u - 0.7) / 0.3);
  S(P, 'thighL', -0.5 * s - 0.15, 0, 0.12); S(P, 'shinL', 0.5 * s + 0.22); S(P, 'thighR', 0.32 * s + 0.12, 0, -0.1); S(P, 'shinR', 0.25 + 0.2 * s); S(P, 'footR', -0.3 - 0.3 * s, -0.3);
  hipTwist(P, 0.4);
  // the jar of contact runs back up the arm
  if (u > 0.5 && u < 0.64) { const j = Math.sin((u - 0.5) * 150) * (0.64 - u) * 0.6; P.uarmR![0] += j; if (P.chest) P.chest[0] += j * 0.3; }
  P.gripR = 1; P.gripL = 0;
  return { pose: P, mask: ALL };
}, { aim: true, dur: 0.48 });

// something that is not a weapon (a chair, a fire extinguisher, a monitor): both hands, hoisted onto the right
// shoulder, brought down like an axe, and the weight of it pulls the body on a stumbling step
const BASH: KF[] = [
  [0, { uarmR: [-0.85, 0.3, -0.3], farmR: [-1.4, 0, 0], handR: [-0.2, 0, 0], uarmL: [-0.95, -0.5, 0.4], farmL: [-1.3, 0, 0], handL: [-0.2, 0, 0], chest: [0.05, -0.2, 0], spine: [0.1, 0, 0], rootY: -0.05, rootZ: 0 }],
  [0.32, { uarmR: [-2.6, 0.4, -0.6], farmR: [-1.7, 0, 0], handR: [-0.6, 0, 0], uarmL: [-2.4, -0.3, 0.1], farmL: [-1.6, 0, 0], handL: [-0.5, 0, 0], chest: [-0.15, -0.5, 0], spine: [-0.1, -0.2, 0], head: [0.05, 0.25, 0], rootY: -0.02, rootZ: -0.06 }],
  [0.52, { uarmR: [-1.3, 0.2, 0.1], farmR: [-0.3, 0, 0], handR: [0.9, 0, 0], uarmL: [-1.4, -0.3, 0.3], farmL: [-0.3, 0, 0], handL: [0.9, 0, 0], chest: [0.36, 0.2, 0], spine: [0.3, 0.08, 0], head: [0.18, 0, 0], rootY: -0.14, rootZ: 0.1 }],
  [0.72, { uarmR: [-0.5, 0.1, 0.25], farmR: [-0.4, 0, 0], handR: [0.7, 0, 0], uarmL: [-0.6, -0.2, 0.45], farmL: [-0.5, 0, 0], handL: [0.6, 0, 0], chest: [0.5, 0.3, 0], spine: [0.4, 0.1, 0], head: [0.26, 0, 0], rootY: -0.18, rootZ: 0.16 }],
  [1, { uarmR: [-0.85, 0.3, -0.3], farmR: [-1.4, 0, 0], handR: [-0.2, 0, 0], uarmL: [-0.95, -0.5, 0.4], farmL: [-1.3, 0, 0], handL: [-0.2, 0, 0], chest: [0.05, -0.2, 0], spine: [0.1, 0, 0], head: [0.05, 0, 0], rootY: -0.05, rootZ: 0 }],
];
registerPose('cb_bash', (t, dur, _inp, time) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  track(BASH, u, P, 1);
  // the stumble: the left foot goes out to catch the weight, the right drags after it
  const s = u < 0.52 ? ease(u / 0.52) : 1 - ease((u - 0.72) / 0.28);
  const hitch = u > 0.6 && u < 0.85 ? Math.sin(((u - 0.6) / 0.25) * Math.PI) : 0;
  S(P, 'thighL', -0.6 * s - 0.1, 0, 0.14); S(P, 'shinL', 0.6 * s + 0.2); S(P, 'thighR', 0.38 * s + 0.1 - hitch * 0.25, 0, -0.1); S(P, 'shinR', 0.3 + 0.35 * hitch); S(P, 'footR', -0.3 - 0.35 * s, -0.2);
  // it is not balanced for this: the arms waver at the top
  if (u > 0.2 && u < 0.34) { const w = Math.sin(time * 23) * 0.05; P.uarmR![0] += w; P.uarmL![0] -= w; }
  P.gripR = 1; P.gripL = 1;
  return { pose: P, mask: ALL };
}, { aim: true, dur: 0.58 });

// thrown off: both arms drive it away from the chest and the body steps back out from under it
const THROWOFF: KF[] = [
  [0, { uarmL: [-1.3, -0.2, 0.15], farmL: [-1.9, 0, 0], handL: [-0.6, 0, 0], uarmR: [-1.3, 0.2, -0.15], farmR: [-1.9, 0, 0], handR: [-0.6, 0, 0], spine: [0.12, 0, 0], chest: [0.08, 0, 0], head: [0.2, 0, 0], rootY: -0.12, rootZ: 0 }],
  [0.22, { uarmL: [-1.75, -0.15, 0.0], farmL: [-0.08, 0, 0], handL: [-1.0, 0, 0], uarmR: [-1.75, 0.15, 0.0], farmR: [-0.08, 0, 0], handR: [-1.0, 0, 0], spine: [0.22, 0, 0], chest: [0.12, 0, 0], head: [0.1, 0, 0], rootY: -0.1, rootZ: 0.06 }],
  [0.55, { uarmL: [-1.2, -0.2, 0.3], farmL: [-0.5, 0, 0], handL: [-0.5, 0, 0], uarmR: [-1.2, 0.2, -0.3], farmR: [-0.5, 0, 0], handR: [-0.5, 0, 0], spine: [-0.14, 0, 0], chest: [-0.1, 0, 0], head: [0.05, 0, 0], rootY: -0.06, rootZ: -0.12 }],
  [1, { uarmL: [-0.45, -0.1, 0.3], farmL: [-0.9, 0, 0], handL: [0, 0, 0], uarmR: [-0.45, 0.1, -0.3], farmR: [-0.9, 0, 0], handR: [0, 0, 0], spine: [0.06, 0, 0], chest: [0.02, 0, 0], head: [0.05, 0, 0], rootY: -0.02, rootZ: 0 }],
];
registerPose('cb_throwoff', (t, dur, _inp, time) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  track(THROWOFF, u, P, 0);
  // the step back (right foot behind), breathing hard after
  const b = u < 0.55 ? ease(u / 0.55) : 1 - ease((u - 0.55) / 0.45);
  S(P, 'thighR', 0.38 * b, 0, -0.08); S(P, 'shinR', 0.3 * b + 0.1); S(P, 'thighL', -0.2 * b, 0, 0.08); S(P, 'shinL', 0.25 * b + 0.05);
  if (u > 0.55) { const br = Math.sin(time * 9) * 0.03 * (1 - u); P.spine![0] += br; }
  P.gripL = 0; P.gripR = 0.4;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 0.6 });

// ------------------------------------------------------------------ round 25: the lattice's unlockable moves
// (src/game/professions.ts, the Combat branch's Moves lane; picked in src/game/combat.ts animFor, previewed on the
// lattice's monitor). The hit lands at the end of each sharp segment (combat.ts ANIM_HIT).

// HEAVY OVERHEAD: both hands, the weapon hoisted straight up behind the head, the whole body dropping under it
// as it comes down on the crown; the knees give with the impact and the shoulders shudder
const OVERHEAD: KF[] = [
  [0, { uarmR: [-1.0, 0.25, -0.3], farmR: [-1.5, 0, 0], handR: [-0.3, 0, 0], uarmL: [-1.0, -0.25, 0.3], farmL: [-1.5, 0, 0], handL: [-0.3, 0, 0], chest: [0.02, 0, 0], spine: [0.06, 0, 0], rootY: -0.04, rootZ: 0 }],
  [0.38, { uarmR: [-3.05, 0.15, -0.12], farmR: [-1.55, 0, 0], handR: [-1.0, 0, 0], uarmL: [-3.0, -0.15, 0.12], farmL: [-1.5, 0, 0], handL: [-1.0, 0, 0], chest: [-0.24, 0, 0], spine: [-0.16, 0, 0], head: [-0.12, 0, 0], rootY: 0.02, rootZ: -0.07 }],
  [0.56, { uarmR: [-1.1, 0.05, 0.05], farmR: [-0.1, 0, 0], handR: [1.1, 0, 0], uarmL: [-1.1, -0.05, -0.05], farmL: [-0.1, 0, 0], handL: [1.1, 0, 0], chest: [0.48, 0, 0], spine: [0.36, 0, 0], head: [0.25, 0, 0], rootY: -0.2, rootZ: 0.12 }],
  [0.74, { uarmR: [-0.55, 0.05, 0.12], farmR: [-0.2, 0, 0], handR: [0.85, 0, 0], uarmL: [-0.55, -0.05, -0.12], farmL: [-0.2, 0, 0], handL: [0.85, 0, 0], chest: [0.58, 0, 0], spine: [0.42, 0, 0], head: [0.3, 0, 0], rootY: -0.24, rootZ: 0.14 }],
  [1, { uarmR: [-1.0, 0.25, -0.3], farmR: [-1.5, 0, 0], handR: [-0.3, 0, 0], uarmL: [-1.0, -0.25, 0.3], farmL: [-1.5, 0, 0], handL: [-0.3, 0, 0], chest: [0.02, 0, 0], spine: [0.06, 0, 0], head: [0.04, 0, 0], rootY: -0.04, rootZ: 0 }],
];
registerPose('cb_overhead', (t, dur) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  track(OVERHEAD, u, P, 1);
  const s = u < 0.56 ? ease(u / 0.56) : 1 - ease((u - 0.74) / 0.26);
  // a long step in under the blow, the back knee nearly to the floor at contact
  S(P, 'thighL', -0.7 * s - 0.15, 0, 0.14); S(P, 'shinL', 0.75 * s + 0.2); S(P, 'thighR', 0.42 * s + 0.1, 0, -0.12); S(P, 'shinR', 0.3 + 0.55 * s); S(P, 'footR', -0.35 - 0.35 * s, -0.2);
  if (u > 0.56 && u < 0.72) { const j = Math.sin((u - 0.56) * 160) * (0.72 - u) * 0.7; P.uarmR![0] += j; P.uarmL![0] += j; if (P.chest) P.chest[0] += j * 0.35; }
  P.gripR = 1; P.gripL = 1;
  return { pose: P, mask: ALL };
}, { aim: true, dur: 0.62 });

// SHOVE-KICK: the shove's two hands go out to make room, then the lead knee chambers and the heel drives
// straight through the middle; the body leans back over the standing leg and the arms counter-balance
registerPose('cb_shove_kick', (t, dur) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const push = u < 0.18 ? ease(u / 0.18) : u < 0.34 ? 1 - ease((u - 0.18) / 0.16) : 0;
  const ch = u < 0.24 ? 0 : u < 0.42 ? ease((u - 0.24) / 0.18) : u < 0.7 ? 1 : 1 - ease((u - 0.7) / 0.3);
  const ex = u < 0.42 ? 0 : u < 0.5 ? ((u - 0.42) / 0.08) ** 2 : u < 0.66 ? 1 - ease((u - 0.5) / 0.16) * 0.6 : 0.4 * (1 - ease((u - 0.66) / 0.2));
  S(P, 'uarmR', -1.1 - push * 0.45 + ch * 0.6, 0.1, -0.25 - ch * 0.35); S(P, 'farmR', -0.4 - ch * 1.1); S(P, 'handR', 0.5 * push);
  S(P, 'uarmL', -1.1 - push * 0.45 + ch * 0.4, -0.1, 0.25 + ch * 0.55); S(P, 'farmL', -0.4 - ch * 0.9); S(P, 'handL', 0.5 * push);
  S(P, 'thighR', -1.55 * ch + 0.1 * ex, 0, -0.04); S(P, 'shinR', 2.0 * ch - 2.05 * ex); S(P, 'footR', 0.25 * ch - 0.9 * ex);
  S(P, 'thighL', 0.08 * ch, 0, 0.03); S(P, 'shinL', 0.22 * ch); S(P, 'footL', -0.1 * ch);
  S(P, 'spine', 0.2 * push - 0.3 * ch - 0.12 * ex, 0, 0); S(P, 'chest', 0.1 * push - 0.1 * ch, 0, 0); S(P, 'head', 0.3 * ch, 0, 0);
  P.rootZ = 0.08 * push - 0.08 * ch + 0.05 * ex; P.rootY = -0.04 * ch; P.gripL = 0.6; P.gripR = 0.9;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 0.62 });

// COUNTER: a short slip to the outside (the head off the line), then the weapon comes back across from the
// low side in a rising backhand with the hips snapping round behind it
const COUNTER: KF[] = [
  [0, { uarmR: [-0.9, 0.2, -0.4], farmR: [-1.6, 0, 0], handR: [-0.2, 0, 0], uarmL: [-0.8, -0.2, 0.5], farmL: [-1.5, 0, 0], chest: [0.05, 0, 0], spine: [0.1, 0, 0], head: [0.05, 0, 0], rootY: -0.06, rootZ: 0, bodyRoll: 0 }],
  [0.2, { uarmR: [-0.5, 0.4, 0.35], farmR: [-1.4, 0, 0], handR: [0.2, 0, 0], uarmL: [-1.25, -0.3, 0.6], farmL: [-1.7, 0, 0], chest: [0.14, 0.5, 0], spine: [0.2, 0.2, 0], head: [0.1, -0.35, 0.2], rootY: -0.14, rootZ: -0.06, bodyRoll: 0.16 }],
  [0.35, { uarmR: [-1.75, -0.1, -0.7], farmR: [-0.25, 0, 0], handR: [0.9, 0, 0], uarmL: [-0.5, 0, 0.75], farmL: [-1.3, 0, 0], chest: [0.08, -0.75, 0], spine: [0.12, -0.3, 0], head: [0.06, 0.32, 0], rootY: -0.1, rootZ: 0.08, bodyRoll: -0.05 }],
  [0.58, { uarmR: [-2.25, -0.2, -1.05], farmR: [-0.45, 0, 0], handR: [0.6, 0, 0], uarmL: [-0.4, 0, 0.8], farmL: [-1.4, 0, 0], chest: [0.02, -1.0, 0], spine: [0.08, -0.38, 0], head: [0.02, 0.45, 0], rootY: -0.08, rootZ: 0.06, bodyRoll: -0.06 }],
  [1, { uarmR: [-0.9, 0.2, -0.4], farmR: [-1.6, 0, 0], handR: [-0.2, 0, 0], uarmL: [-0.8, -0.2, 0.5], farmL: [-1.5, 0, 0], chest: [0.05, 0, 0], spine: [0.1, 0, 0], head: [0.05, 0, 0], rootY: -0.06, rootZ: 0, bodyRoll: 0 }],
];
registerPose('cb_counter', (t, dur) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  track(COUNTER, u, P, 1);
  const slip = u < 0.2 ? ease(u / 0.2) : 1 - ease((u - 0.2) / 0.3);
  const s = u < 0.35 ? ease(u / 0.35) : 1 - ease((u - 0.58) / 0.42);
  S(P, 'thighL', -0.3 * s - 0.25 * slip - 0.1, 0, 0.2 * slip + 0.1); S(P, 'shinL', 0.45 * s + 0.4 * slip + 0.15);
  S(P, 'thighR', 0.3 * s + 0.1, 0, -0.08 - 0.1 * slip); S(P, 'shinR', 0.3 + 0.25 * s); S(P, 'footR', -0.3 * s, -0.3);
  hipTwist(P, 0.55);
  P.gripR = 1; P.gripL = 0.7;
  return { pose: P, mask: ALL };
}, { aim: true, dur: 0.42 });

// FINISHER: over a thing on the floor: a step across it, the weapon raised two-handed high over the right
// shoulder, and brought straight down into it from full height, the body following it down to one knee
registerPose('cb_finisher', (t, dur) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const raise = u < 0.4 ? ease(u / 0.4) : 0;
  const dn = u < 0.4 ? 0 : u < 0.52 ? ((u - 0.4) / 0.12) ** 3 : 1;
  const rec = u > 0.75 ? ease((u - 0.75) / 0.25) : 0;
  const k = 1 - rec;
  S(P, 'uarmR', (lerp(-0.9, -3.0, raise) * (1 - dn) + dn * -0.55) * k - 0.9 * rec, 0.15, -0.2); S(P, 'farmR', (-1.4 * (1 - dn) - 0.15 * dn) * k - 1.4 * rec); S(P, 'handR', lerp(-0.2, -0.9, raise) * (1 - dn) + dn * 1.2 * k);
  S(P, 'uarmL', (lerp(-0.9, -2.85, raise) * (1 - dn) + dn * -0.6) * k - 0.8 * rec, -0.15, 0.2); S(P, 'farmL', (-1.4 * (1 - dn) - 0.2 * dn) * k - 1.4 * rec); S(P, 'handL', lerp(-0.2, -0.9, raise) * (1 - dn) + dn * 1.1 * k);
  S(P, 'spine', (-0.2 * raise + 0.75 * dn) * k + 0.1 * rec, 0, 0); S(P, 'chest', (-0.15 * raise + 0.35 * dn) * k, 0, 0); S(P, 'head', (0.1 + 0.45 * dn) * k, 0, 0);
  // down onto the right knee as it lands
  S(P, 'thighL', (-0.4 * raise - 1.1 * dn) * k - 0.1, 0, 0.1); S(P, 'shinL', (0.4 * raise + 1.3 * dn) * k + 0.1);
  S(P, 'thighR', (0.25 * raise + 0.1 * dn) * k, 0, -0.08); S(P, 'shinR', (0.3 + 1.45 * dn) * k + 0.1); S(P, 'footR', 0.6 * dn * k);
  P.rootY = (0.03 * raise - 0.42 * dn) * k; P.rootZ = 0.12 * dn * k;
  if (u > 0.52 && u < 0.66) { const j = Math.sin((u - 0.52) * 170) * (0.66 - u) * 0.8; P.uarmR![0] += j; P.uarmL![0] += j; }
  P.gripR = 1; P.gripL = 1;
  return { pose: P, mask: ALL };
}, { noIK: true, dur: 0.9 });
