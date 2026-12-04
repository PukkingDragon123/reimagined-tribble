// Keyframed action clips for humanoids. Bone eulers are radians, authored for the LEFT side convention; right-side
// bones (…R) are mirrored by the runtime (y and z negated), so z+ always abducts / raises an arm or leg outward.
//   spine/chest/neck/head: x+ bend forward, y+ turn to the character's left, z+ lean to the character's right
//   arm*: x- raise forward, x+ swing back, z+ raise sideways;   fore*: x- bend elbow;   hand*: x- flex
//   thigh*: x- leg forward, z+ leg outward;   shin*: x+ bend knee;   foot*: x+ toes down
// Positions (hips / root / feet offsets) are in units of the character's hip height, so one clip fits every size.
export type E3 = [number, number, number];
export type F4 = [number, number, number, number];
export interface PoseKey {
  b?: Record<string, E3>;
  /** hips offset, hips extra rotation */
  hips?: E3; hr?: E3;
  /** whole-rig offset and rotation (about the clip pivot) */
  root?: E3; rr?: E3;
  /** stance foot offsets for the leg IK: dx, dy, dz, pitch */
  fL?: F4; fR?: F4;
  /** wing spread 0 folded .. 1 spread */
  wing?: number;
}
export type Ease = 'io' | 'in' | 'out' | 'lin' | 'snap' | 'hold';
export interface Clip {
  dur: number;
  keys: [number, PoseKey, Ease?][];
  loop?: boolean;
  /** hold the last key until stop() / another play() */
  hold?: boolean;
  /** legs from the keys (thigh/shin/foot eulers) instead of the IK stance */
  legs?: 'fk';
  /** the gait keeps running underneath (upper-body overlay while moving) */
  move?: boolean;
  events?: [number, string][];
  expr?: string;
  fade?: number;
  /** rotation pivot height for rr, in hip heights */
  pivot?: number;
  next?: string;
  /** talking mouth while it plays */
  talk?: boolean;
}

const K = (t: number, b: Record<string, E3>, x: Omit<PoseKey, 'b'> = {}, e?: Ease): [number, PoseKey, Ease?] => [t, { b, ...x }, e];
const both = (arm: E3, fore: E3, o: Record<string, E3> = {}): Record<string, E3> => ({ armL: arm, armR: arm, foreL: fore, foreR: fore, ...o });

const READY = { armR: [-0.55, 0, 0.3] as E3, foreR: [-0.95, 0, 0] as E3, armL: [-0.3, 0, 0.4] as E3, foreL: [-1.2, 0, 0] as E3, chest: [0.06, -0.15, 0] as E3 };
const STANCE = { hips: [0, -0.05, 0] as E3, fL: [0.02, 0, 0.1, 0] as F4, fR: [-0.03, 0, -0.08, 0] as F4 };

export const CLIPS: Record<string, Clip> = {
  // ------------------------------------------------------------- personality idles (upper body; the gait keeps the feet)
  idle_proud: { dur: 3, loop: true, move: true, keys: [K(0, { chest: [-0.1, 0, 0], head: [-0.1, 0, 0], armL: [0.3, 0.2, 0.62], foreL: [-1.9, 0, 0], armR: [0.3, 0.2, 0.62], foreR: [-1.9, 0, 0] }), K(1.5, { chest: [-0.13, 0, 0], head: [-0.12, 0.1, 0], armL: [0.3, 0.2, 0.64], foreL: [-1.9, 0, 0], armR: [0.3, 0.2, 0.64], foreR: [-1.9, 0, 0] }), K(3, { chest: [-0.1, 0, 0], head: [-0.1, 0, 0], armL: [0.3, 0.2, 0.62], foreL: [-1.9, 0, 0], armR: [0.3, 0.2, 0.62], foreR: [-1.9, 0, 0] })] },
  idle_serious: { dur: 4, loop: true, move: true, expr: 'serious', keys: [K(0, { chest: [-0.04, 0, 0], neck: [0.08, 0, 0], head: [0.12, 0, 0], armL: [-0.62, -0.5, 0.2], foreL: [-1.95, -0.2, 0], armR: [-0.55, -0.5, 0.24], foreR: [-1.85, -0.2, 0] }), K(2, { chest: [-0.06, 0, 0], neck: [0.08, 0, 0], head: [0.14, 0.05, 0], armL: [-0.62, -0.5, 0.21], foreL: [-1.95, -0.2, 0], armR: [-0.55, -0.5, 0.25], foreR: [-1.85, -0.2, 0] }), K(4, { chest: [-0.04, 0, 0], neck: [0.08, 0, 0], head: [0.12, 0, 0], armL: [-0.62, -0.5, 0.2], foreL: [-1.95, -0.2, 0], armR: [-0.55, -0.5, 0.24], foreR: [-1.85, -0.2, 0] })] },
  idle_nervous: { dur: 1.6, loop: true, move: true, expr: 'scared', keys: [K(0, { chest: [0.14, 0, 0], neck: [0.1, 0, 0], armL: [-0.35, 0.5, 0.0], foreL: [-1.4, 0, 0], armR: [-0.35, 0.5, 0.0], foreR: [-1.4, 0, 0] }), K(0.8, { chest: [0.16, 0.08, 0], neck: [0.1, 0, 0], armL: [-0.4, 0.5, 0.02], foreL: [-1.55, 0, 0], armR: [-0.3, 0.5, 0.0], foreR: [-1.3, 0, 0] }), K(1.6, { chest: [0.14, 0, 0], neck: [0.1, 0, 0], armL: [-0.35, 0.5, 0.0], foreL: [-1.4, 0, 0], armR: [-0.35, 0.5, 0.0], foreR: [-1.4, 0, 0] })] },
  idle_lazy: { dur: 3.2, loop: true, move: true, expr: 'sleep', keys: [K(0, { spine: [0.1, 0, 0.04], chest: [0.12, 0, 0.03], neck: [0.12, 0, 0], head: [-0.05, 0, 0.12], armL: [0.05, 0, 0.12], armR: [0.05, 0, 0.12] }), K(1.6, { spine: [0.12, 0, -0.02], chest: [0.14, 0, -0.02], neck: [0.12, 0, 0], head: [0.05, 0, 0.18], armL: [0.05, 0, 0.12], armR: [0.05, 0, 0.12] }), K(3.2, { spine: [0.1, 0, 0.04], chest: [0.12, 0, 0.03], neck: [0.12, 0, 0], head: [-0.05, 0, 0.12], armL: [0.05, 0, 0.12], armR: [0.05, 0, 0.12] })] },
  idle_hyper: { dur: 0.5, loop: true, move: true, expr: 'happy', keys: [K(0, { armL: [-0.2, 0, 0.5], foreL: [-1.2, 0, 0], armR: [-0.2, 0, 0.5], foreR: [-1.2, 0, 0] }, { hips: [0, -0.02, 0] }), K(0.25, { armL: [-0.35, 0, 0.6], foreL: [-1.4, 0, 0], armR: [-0.35, 0, 0.6], foreR: [-1.4, 0, 0], head: [-0.06, 0, 0] }, { hips: [0, 0.03, 0] }), K(0.5, { armL: [-0.2, 0, 0.5], foreL: [-1.2, 0, 0], armR: [-0.2, 0, 0.5], foreR: [-1.2, 0, 0] }, { hips: [0, -0.02, 0] })] },
  idle_cocky: { dur: 3, loop: true, move: true, expr: 'smug', keys: [K(0, { chest: [-0.05, -0.12, 0], head: [-0.06, 0.15, -0.08], armR: [-0.7, 0.4, 0.95], foreR: [-2.1, 0, 0], handR: [0, 0, 0.3], armL: [0.3, 0.2, 0.62], foreL: [-1.9, 0, 0] }), K(1.5, { chest: [-0.06, -0.1, 0], head: [-0.05, 0.2, -0.1], armR: [-0.72, 0.4, 0.97], foreR: [-2.1, 0, 0], handR: [0, 0, 0.3], armL: [0.3, 0.2, 0.62], foreL: [-1.9, 0, 0] }), K(3, { chest: [-0.05, -0.12, 0], head: [-0.06, 0.15, -0.08], armR: [-0.7, 0.4, 0.95], foreR: [-2.1, 0, 0], handR: [0, 0, 0.3], armL: [0.3, 0.2, 0.62], foreL: [-1.9, 0, 0] })] },
  idle_aloof: { dur: 3.5, loop: true, move: true, keys: [K(0, { chest: [-0.03, 0.1, 0], head: [-0.04, -0.25, 0.1], armL: [-0.62, -0.5, 0.18], foreL: [-1.95, -0.2, 0], armR: [-0.55, -0.5, 0.22], foreR: [-1.85, -0.2, 0] }), K(1.8, { chest: [-0.03, 0.12, 0], head: [-0.06, -0.3, 0.12], armL: [-0.62, -0.5, 0.18], foreL: [-1.95, -0.2, 0], armR: [-0.55, -0.5, 0.22], foreR: [-1.85, -0.2, 0] }), K(3.5, { chest: [-0.03, 0.1, 0], head: [-0.04, -0.25, 0.1], armL: [-0.62, -0.5, 0.18], foreL: [-1.95, -0.2, 0], armR: [-0.55, -0.5, 0.22], foreR: [-1.85, -0.2, 0] })] },
  idle_sly: { dur: 2, loop: true, move: true, expr: 'smug', keys: [K(0, { chest: [-0.02, 0, 0], armL: [0.55, 0.6, 0.0], foreL: [-1.3, 0, 0], armR: [0.55, 0.6, 0.0], foreR: [-1.3, 0, 0] }, { hips: [0, 0, -0.01] }), K(1, { chest: [0.04, 0, 0], head: [0.05, 0.15, 0], armL: [0.55, 0.6, 0.0], foreL: [-1.3, 0, 0], armR: [0.55, 0.6, 0.0], foreR: [-1.3, 0, 0] }, { hips: [0, 0.015, 0.02], fL: [0, 0, 0, -0.25], fR: [0, 0, 0, -0.25] }), K(2, { chest: [-0.02, 0, 0], armL: [0.55, 0.6, 0.0], foreL: [-1.3, 0, 0], armR: [0.55, 0.6, 0.0], foreR: [-1.3, 0, 0] }, { hips: [0, 0, -0.01] })] },
  idle_cute: { dur: 2.4, loop: true, move: true, expr: 'happy', keys: [K(0, { chest: [0, 0, 0.06], head: [0, 0, 0.14], armL: [-0.3, 0.55, 0.02], foreL: [-1.25, 0, 0], armR: [-0.3, 0.55, 0.02], foreR: [-1.25, 0, 0] }), K(1.2, { chest: [0, 0, -0.06], head: [0, 0, -0.14], armL: [-0.3, 0.55, 0.02], foreL: [-1.25, 0, 0], armR: [-0.3, 0.55, 0.02], foreR: [-1.25, 0, 0] }), K(2.4, { chest: [0, 0, 0.06], head: [0, 0, 0.14], armL: [-0.3, 0.55, 0.02], foreL: [-1.25, 0, 0], armR: [-0.3, 0.55, 0.02], foreR: [-1.25, 0, 0] })] },
  idle_feral: { dur: 1.4, loop: true, move: true, expr: 'angry', keys: [K(0, { spine: [0.12, 0, 0], chest: [0.16, 0, 0], neck: [-0.05, 0, 0], head: [-0.2, 0, 0], armL: [-0.45, 0, 0.45], foreL: [-1.5, 0, 0], armR: [-0.45, 0, 0.45], foreR: [-1.5, 0, 0] }, { hips: [0, -0.06, 0] }), K(0.7, { spine: [0.14, 0, 0], chest: [0.2, 0, 0], neck: [-0.05, 0, 0], head: [-0.22, 0, 0], armL: [-0.5, 0, 0.5], foreL: [-1.6, 0, 0], armR: [-0.5, 0, 0.5], foreR: [-1.6, 0, 0] }, { hips: [0, -0.08, 0] }), K(1.4, { spine: [0.12, 0, 0], chest: [0.16, 0, 0], neck: [-0.05, 0, 0], head: [-0.2, 0, 0], armL: [-0.45, 0, 0.45], foreL: [-1.5, 0, 0], armR: [-0.45, 0, 0.45], foreR: [-1.5, 0, 0] }, { hips: [0, -0.06, 0] })] },
  idle_robot: { dur: 4, loop: true, move: true, keys: [K(0, { head: [0, 0, 0], armL: [0, 0, 0.12], armR: [0, 0, 0.12] }), K(1, { head: [0, 0.3, 0] }, {}, 'snap'), K(2, { head: [0, 0.3, 0.2] }, {}, 'snap'), K(3, { head: [0, -0.2, 0] }, {}, 'snap'), K(4, { head: [0, 0, 0] }, {}, 'snap')] },
  idle_guard: { dur: 4, loop: true, move: true, expr: 'serious', keys: [K(0, { chest: [-0.08, 0, 0], head: [-0.04, 0, 0], armL: [0, 0, 0.02], foreL: [-0.05, 0, 0] }), K(4, { chest: [-0.08, 0, 0], head: [-0.04, 0, 0], armL: [0, 0, 0.02], foreL: [-0.05, 0, 0] })] },

  // ------------------------------------------------------------- attacks
  attack_slash: {
    dur: 0.72, expr: 'angry', events: [[0.27, 'hit']], keys: [
      K(0, READY, STANCE),
      K(0.17, { chest: [-0.1, -0.75, 0.1], spine: [0, -0.25, 0], armR: [-0.7, -0.2, 1.55], foreR: [-1.3, 0, 0], handR: [0, 0, 0.5], armL: [-0.6, 0, 0.5], foreL: [-1.0, 0, 0], head: [0, 0.4, 0] }, { hips: [0, -0.06, -0.02], fL: [0.02, 0, 0.12, 0], fR: [-0.03, 0, -0.1, 0] }, 'out'),
      K(0.27, { chest: [0.18, 0.75, -0.1], spine: [0.05, 0.25, 0], armR: [-1.35, 0.3, -0.35], foreR: [-0.15, 0, 0], handR: [0.3, 0, -0.4], armL: [0.2, 0, 0.45], foreL: [-0.6, 0, 0], head: [0, -0.3, 0] }, { hips: [0, -0.1, 0.1], fL: [0.03, 0, 0.26, 0], fR: [-0.03, 0, -0.12, 0] }, 'snap'),
      K(0.4, { chest: [0.2, 0.95, -0.1], spine: [0.05, 0.3, 0], armR: [-0.95, 0.3, -0.6], foreR: [-0.4, 0, 0], handR: [0.2, 0, -0.3], armL: [0.25, 0, 0.5], foreL: [-0.6, 0, 0], head: [0, -0.4, 0] }, { hips: [0, -0.1, 0.11], fL: [0.03, 0, 0.26, 0], fR: [-0.03, 0, -0.12, 0] }, 'out'),
      K(0.72, READY, STANCE, 'io'),
    ],
  },
  'attack_slash:blunt': {
    dur: 0.75, expr: 'angry', events: [[0.33, 'hit']], keys: [
      K(0, READY, STANCE),
      K(0.2, { chest: [-0.3, -0.3, 0], armR: [-2.7, 0, 0.35], foreR: [-1.1, 0, 0], handR: [-0.4, 0, 0], armL: [-0.5, 0, 0.5], foreL: [-1.0, 0, 0], head: [-0.15, 0, 0] }, { hips: [0, -0.02, -0.04] }, 'out'),
      K(0.33, { chest: [0.45, 0.2, 0], spine: [0.15, 0, 0], armR: [-1.0, 0, 0.1], foreR: [-0.1, 0, 0], handR: [0.5, 0, 0], armL: [0.3, 0, 0.4], foreL: [-0.6, 0, 0], head: [0.1, 0, 0] }, { hips: [0, -0.12, 0.08], fL: [0.03, 0, 0.24, 0], fR: [-0.03, 0, -0.1, 0] }, 'snap'),
      K(0.48, { chest: [0.4, 0.2, 0], spine: [0.12, 0, 0], armR: [-0.85, 0, 0.1], foreR: [-0.2, 0, 0], handR: [0.5, 0, 0], armL: [0.3, 0, 0.4], foreL: [-0.6, 0, 0] }, { hips: [0, -0.12, 0.08], fL: [0.03, 0, 0.24, 0], fR: [-0.03, 0, -0.1, 0] }, 'out'),
      K(0.75, READY, STANCE, 'io'),
    ],
  },
  'attack_slash:fist': {
    dur: 0.55, expr: 'angry', events: [[0.2, 'hit']], keys: [
      K(0, { armL: [-0.7, 0, 0.35], foreL: [-1.9, 0, 0], armR: [-0.5, 0, 0.4], foreR: [-2.0, 0, 0], chest: [0.1, -0.2, 0] }, STANCE),
      K(0.12, { armL: [-0.7, 0, 0.35], foreL: [-1.9, 0, 0], armR: [0.35, 0, 0.5], foreR: [-2.2, 0, 0], chest: [0.05, -0.55, 0], spine: [0, -0.2, 0] }, { hips: [0, -0.07, -0.03], fL: [0.02, 0, 0.12, 0], fR: [-0.03, 0, -0.1, 0] }, 'out'),
      K(0.2, { armL: [-0.4, 0, 0.4], foreL: [-1.9, 0, 0], armR: [-1.55, 0, 0.05], foreR: [-0.05, 0, 0], chest: [0.2, 0.6, 0], spine: [0.05, 0.25, 0] }, { hips: [0, -0.1, 0.12], fL: [0.03, 0, 0.26, 0], fR: [-0.03, 0, -0.12, 0] }, 'snap'),
      K(0.3, { armL: [-0.4, 0, 0.4], foreL: [-1.9, 0, 0], armR: [-1.5, 0, 0.05], foreR: [-0.1, 0, 0], chest: [0.2, 0.62, 0], spine: [0.05, 0.25, 0] }, { hips: [0, -0.1, 0.12], fL: [0.03, 0, 0.26, 0], fR: [-0.03, 0, -0.12, 0] }),
      K(0.55, { armL: [-0.7, 0, 0.35], foreL: [-1.9, 0, 0], armR: [-0.5, 0, 0.4], foreR: [-2.0, 0, 0], chest: [0.1, -0.2, 0] }, STANCE, 'io'),
    ],
  },
  'attack_slash:staff': {
    dur: 0.7, expr: 'angry', events: [[0.3, 'hit']], keys: [
      K(0, { armR: [-0.4, 0.2, 0.3], foreR: [-1.55, 0, 0], handR: [1.3, 0, 0], armL: [-0.7, -0.3, 0.1], foreL: [-1.0, 0, 0], chest: [0, -0.3, 0] }, STANCE),
      K(0.18, { armR: [0.1, 0.2, 0.35], foreR: [-1.7, 0, 0], handR: [1.45, 0, 0], armL: [-0.5, -0.3, 0.1], foreL: [-1.3, 0, 0], chest: [-0.05, -0.55, 0] }, { hips: [0, -0.06, -0.06], fL: [0.02, 0, 0.12, 0], fR: [-0.03, 0, -0.12, 0] }, 'out'),
      K(0.3, { armR: [-1.4, 0.1, 0.1], foreR: [-0.15, 0, 0], handR: [1.5, 0, 0], armL: [-1.3, -0.3, -0.1], foreL: [-0.2, 0, 0], chest: [0.25, 0.25, 0] }, { hips: [0, -0.12, 0.14], fL: [0.03, 0, 0.3, 0], fR: [-0.03, 0, -0.14, 0] }, 'snap'),
      K(0.42, { armR: [-1.35, 0.1, 0.1], foreR: [-0.2, 0, 0], handR: [1.5, 0, 0], armL: [-1.25, -0.3, -0.1], foreL: [-0.25, 0, 0], chest: [0.22, 0.2, 0] }, { hips: [0, -0.12, 0.14], fL: [0.03, 0, 0.3, 0], fR: [-0.03, 0, -0.14, 0] }),
      K(0.7, { armR: [-0.4, 0.2, 0.3], foreR: [-1.55, 0, 0], handR: [1.3, 0, 0], armL: [-0.7, -0.3, 0.1], foreL: [-1.0, 0, 0], chest: [0, -0.3, 0] }, STANCE, 'io'),
    ],
  },
  attack_heavy: {
    dur: 1.1, expr: 'angry', events: [[0.58, 'hit']], fade: 0.12, keys: [
      K(0, READY, STANCE),
      K(0.4, { chest: [-0.35, -0.1, 0], spine: [-0.12, 0, 0], neck: [0.1, 0, 0], head: [0.05, 0, 0], armR: [-2.85, 0, 0.3], foreR: [-0.9, 0, 0], handR: [-0.5, 0, 0], armL: [-2.75, 0, 0.25], foreL: [-0.9, 0, 0] }, { hips: [0, 0.01, -0.06], fL: [0.03, 0, 0.12, 0], fR: [-0.03, 0, -0.14, 0] }, 'out'),
      K(0.5, { chest: [-0.38, -0.1, 0], spine: [-0.14, 0, 0], armR: [-2.95, 0, 0.3], foreR: [-1.0, 0, 0], handR: [-0.6, 0, 0], armL: [-2.85, 0, 0.25], foreL: [-1.0, 0, 0] }, { hips: [0, 0.02, -0.07], fL: [0.03, 0, 0.12, 0], fR: [-0.03, 0, -0.14, 0] }),
      K(0.58, { chest: [0.6, 0, 0], spine: [0.3, 0, 0], neck: [-0.1, 0, 0], head: [-0.2, 0, 0], armR: [-0.85, 0, 0.12], foreR: [-0.1, 0, 0], handR: [1.15, 0, 0], armL: [-0.8, 0, 0.1], foreL: [-0.1, 0, 0] }, { hips: [0, -0.2, 0.14], fL: [0.05, 0, 0.32, 0], fR: [-0.05, 0, -0.16, 0] }, 'snap'),
      K(0.8, { chest: [0.55, 0, 0], spine: [0.28, 0, 0], head: [-0.2, 0, 0], armR: [-0.8, 0, 0.12], foreR: [-0.15, 0, 0], handR: [1.2, 0, 0], armL: [-0.75, 0, 0.1], foreL: [-0.15, 0, 0] }, { hips: [0, -0.19, 0.14], fL: [0.05, 0, 0.32, 0], fR: [-0.05, 0, -0.16, 0] }),
      K(1.1, READY, STANCE, 'io'),
    ],
  },
  flurry: {
    dur: 0.95, expr: 'angry', events: [[0.16, 'hit'], [0.38, 'hit'], [0.64, 'hit']], keys: [
      K(0, READY, STANCE),
      K(0.09, { chest: [0, -0.6, 0], armR: [-0.8, 0, 1.3], foreR: [-1.2, 0, 0], armL: [-0.5, 0, 0.5], foreL: [-1.1, 0, 0] }, { hips: [0, -0.07, 0] }, 'out'),
      K(0.16, { chest: [0.15, 0.6, 0], armR: [-1.3, 0, -0.3], foreR: [-0.2, 0, 0], armL: [0.1, 0, 0.5], foreL: [-0.8, 0, 0] }, { hips: [0, -0.08, 0.06], fL: [0.02, 0, 0.18, 0] }, 'snap'),
      K(0.3, { chest: [0.1, 0.5, 0], armR: [-1.9, 0, -0.2], foreR: [-1.0, 0, 0], handR: [0, 0, -0.5], armL: [0.1, 0, 0.5], foreL: [-0.8, 0, 0] }, { hips: [0, -0.07, 0.06], fL: [0.02, 0, 0.18, 0] }, 'out'),
      K(0.38, { chest: [0.2, -0.5, 0], armR: [-1.1, 0, 1.0], foreR: [-0.2, 0, 0], handR: [0, 0, 0.4], armL: [-0.4, 0, 0.6], foreL: [-1.0, 0, 0] }, { hips: [0, -0.09, 0.1], fL: [0.02, 0, 0.22, 0] }, 'snap'),
      K(0.52, { chest: [-0.2, 0, 0], armR: [-2.8, 0, 0.3], foreR: [-0.8, 0, 0], armL: [-0.5, 0, 0.6], foreL: [-1.0, 0, 0] }, { hips: [0, -0.04, 0.04], fL: [0.02, 0, 0.22, 0] }, 'out'),
      K(0.64, { chest: [0.5, 0.1, 0], spine: [0.2, 0, 0], armR: [-1.0, 0, 0.1], foreR: [-0.1, 0, 0], handR: [0.4, 0, 0], armL: [0.2, 0, 0.5], foreL: [-0.6, 0, 0] }, { hips: [0, -0.15, 0.14], fL: [0.04, 0, 0.3, 0] }, 'snap'),
      K(0.95, READY, STANCE, 'io'),
    ],
  },
  windup: {
    dur: 0.5, hold: true, expr: 'angry', keys: [
      K(0, READY, STANCE),
      K(0.5, { chest: [-0.2, -0.8, 0.1], spine: [0, -0.3, 0], armR: [-1.0, -0.2, 1.6], foreR: [-1.5, 0, 0], handR: [0, 0, 0.6], armL: [-1.1, 0, 0.3], foreL: [-0.4, 0, 0], head: [0.1, 0.5, 0] }, { hips: [0, -0.12, -0.05], fL: [0.04, 0, 0.18, 0], fR: [-0.04, 0, -0.14, 0] }, 'out'),
    ],
  },
  shoot: {
    dur: 0.8, expr: 'determined', events: [[0.3, 'release']], keys: [
      K(0, { armR: [-0.2, 0, 0.1], foreR: [-0.3, 0, 0] }),
      K(0.22, { chest: [0, -0.35, 0], head: [0, 0.3, 0], armR: [-1.5, 0.05, -0.05], foreR: [-0.05, 0, 0], handR: [0.05, 0, 0], armL: [0.1, 0, 0.3] }, { fL: [0.02, 0, 0.08, 0], fR: [-0.03, 0, -0.08, 0] }, 'out'),
      K(0.3, { chest: [0, -0.35, 0], head: [0, 0.3, 0], armR: [-1.5, 0.05, -0.05], foreR: [-0.05, 0, 0], armL: [0.1, 0, 0.3] }, { fL: [0.02, 0, 0.08, 0], fR: [-0.03, 0, -0.08, 0] }),
      K(0.36, { chest: [-0.12, -0.3, 0], head: [-0.1, 0.3, 0], armR: [-2.0, 0.05, -0.05], foreR: [-0.35, 0, 0], handR: [-0.4, 0, 0], armL: [0.1, 0, 0.3] }, { hips: [0, 0, -0.03], fL: [0.02, 0, 0.08, 0], fR: [-0.03, 0, -0.08, 0] }, 'snap'),
      K(0.8, { armR: [-0.2, 0, 0.1], foreR: [-0.3, 0, 0] }, {}, 'io'),
    ],
  },
  'shoot:long': {
    dur: 1.0, expr: 'determined', events: [[0.45, 'release']], keys: [
      K(0, { armR: [-0.4, 0.2, 0.3], foreR: [-1.55, 0, 0], handR: [1.3, 0, 0] }),
      K(0.35, { chest: [0.05, 0.55, 0], spine: [0, 0.2, 0], head: [0.08, -0.6, 0], armR: [0.05, 0.1, 0.25], foreR: [-0.55, 0, 0], handR: [0.5, 0, 0], armL: [-1.25, -0.25, -0.3], foreL: [-0.5, 0, 0] }, { fL: [0.03, 0, 0.12, 0], fR: [-0.04, 0, -0.1, 0], hips: [0, -0.04, 0] }, 'out'),
      K(0.45, { chest: [0.05, 0.55, 0], spine: [0, 0.2, 0], head: [0.08, -0.6, 0], armR: [0.05, 0.1, 0.25], foreR: [-0.55, 0, 0], handR: [0.5, 0, 0], armL: [-1.25, -0.25, -0.3], foreL: [-0.5, 0, 0] }, { fL: [0.03, 0, 0.12, 0], fR: [-0.04, 0, -0.1, 0], hips: [0, -0.04, 0] }),
      K(0.52, { chest: [-0.15, 0.5, 0], spine: [-0.05, 0.2, 0], head: [-0.05, -0.6, 0], armR: [0.25, 0.1, 0.3], foreR: [-0.8, 0, 0], handR: [0.2, 0, 0], armL: [-1.45, -0.25, -0.3], foreL: [-0.7, 0, 0] }, { fL: [0.03, 0, 0.12, 0], fR: [-0.04, 0, -0.1, 0], hips: [0, -0.02, -0.04] }, 'snap'),
      K(1.0, { armR: [-0.4, 0.2, 0.3], foreR: [-1.55, 0, 0], handR: [1.3, 0, 0] }, {}, 'io'),
    ],
  },
  aim: { dur: 0.3, hold: true, expr: 'determined', keys: [K(0, {}), K(0.3, { chest: [0, -0.35, 0], head: [0, 0.3, 0], armR: [-1.5, 0.05, -0.05], foreR: [-0.05, 0, 0], armL: [0.1, 0, 0.3] }, { fL: [0.02, 0, 0.08, 0], fR: [-0.03, 0, -0.08, 0] }, 'out')] },
  'aim:long': { dur: 0.35, hold: true, expr: 'determined', keys: [K(0, {}), K(0.35, { chest: [0.05, 0.55, 0], spine: [0, 0.2, 0], head: [0.08, -0.6, 0], armR: [0.05, 0.1, 0.25], foreR: [-0.55, 0, 0], handR: [0.5, 0, 0], armL: [-1.25, -0.25, -0.3], foreL: [-0.5, 0, 0] }, { fL: [0.03, 0, 0.12, 0], fR: [-0.04, 0, -0.1, 0], hips: [0, -0.04, 0] }, 'out')] },
  throw: {
    dur: 0.8, expr: 'determined', events: [[0.34, 'release']], keys: [
      K(0, {}),
      K(0.25, { chest: [-0.25, -0.6, 0.1], spine: [-0.05, -0.2, 0], armR: [-2.4, 0.3, 0.7], foreR: [-1.6, 0, 0], handR: [-0.6, 0, 0], armL: [-1.4, 0, 0.3], foreL: [-0.2, 0, 0], head: [-0.1, 0.4, 0] }, { hips: [0, -0.04, -0.06], fL: [0.03, 0, 0.18, 0], fR: [-0.03, 0, -0.12, 0] }, 'out'),
      K(0.34, { chest: [0.35, 0.5, -0.1], spine: [0.1, 0.2, 0], armR: [-1.4, 0, 0.1], foreR: [-0.1, 0, 0], handR: [0.5, 0, 0], armL: [0.3, 0, 0.4], foreL: [-0.8, 0, 0], head: [0.05, -0.3, 0] }, { hips: [0, -0.08, 0.1], fL: [0.03, 0, 0.22, 0], fR: [-0.03, 0, -0.12, 0] }, 'snap'),
      K(0.5, { chest: [0.4, 0.6, -0.1], spine: [0.12, 0.2, 0], armR: [-0.6, 0, -0.2], foreR: [-0.3, 0, 0], armL: [0.4, 0, 0.4], foreL: [-0.8, 0, 0] }, { hips: [0, -0.09, 0.1], fL: [0.03, 0, 0.22, 0], fR: [-0.03, 0, -0.12, 0] }, 'out'),
      K(0.8, {}, {}, 'io'),
    ],
  },
  block: { dur: 0.16, hold: true, expr: 'determined', keys: [K(0, {}), K(0.16, { chest: [0.15, -0.1, 0], head: [0.1, 0, 0], armR: [-1.25, 0.35, 0.45], foreR: [-1.45, 0, 0], handR: [0, 0, 0.4], armL: [-1.1, -0.35, 0.25], foreL: [-1.6, 0, 0] }, { hips: [0, -0.07, -0.02], fL: [0.03, 0, 0.12, 0], fR: [-0.03, 0, -0.12, 0] }, 'snap')] },
  dodge: {
    dur: 0.62, legs: 'fk', pivot: 0.55, expr: 'determined', events: [[0.6, 'end']], keys: [
      K(0, {}, {}),
      K(0.1, { spine: [0.4, 0, 0], chest: [0.5, 0, 0], neck: [0.4, 0, 0], thighL: [-1.4, 0, 0.1], shinL: [2.0, 0, 0], thighR: [-1.2, 0, 0.1], shinR: [1.9, 0, 0], armL: [-1.0, 0, 0.2], foreL: [-1.8, 0, 0], armR: [-1.0, 0, 0.2], foreR: [-1.8, 0, 0] }, { hips: [0, -0.3, 0.05] }, 'out'),
      K(0.32, { spine: [0.55, 0, 0], chest: [0.6, 0, 0], neck: [0.5, 0, 0], thighL: [-2.1, 0, 0.1], shinL: [2.5, 0, 0], thighR: [-2.1, 0, 0.1], shinR: [2.5, 0, 0], armL: [-1.4, 0, 0.1], foreL: [-2.0, 0, 0], armR: [-1.4, 0, 0.1], foreR: [-2.0, 0, 0] }, { hips: [0, -0.35, 0.3], rr: [Math.PI, 0, 0], root: [0, 0.05, 0.6] }, 'lin'),
      K(0.5, { spine: [0.3, 0, 0], chest: [0.3, 0, 0], thighL: [-1.4, 0, 0.1], shinL: [2.0, 0, 0], thighR: [-1.2, 0, 0.1], shinR: [1.8, 0, 0], armL: [-0.6, 0, 0.4], foreL: [-1.2, 0, 0], armR: [-0.6, 0, 0.4], foreR: [-1.2, 0, 0] }, { hips: [0, -0.3, 0.05], rr: [Math.PI * 2, 0, 0], root: [0, 0, 1.0] }, 'lin'),
      K(0.62, {}, { root: [0, 0, 1.0], rr: [Math.PI * 2, 0, 0] }, 'io'),
    ],
  },
  hit_front: { dur: 0.42, expr: 'hurt', fade: 0.04, keys: [K(0, {}), K(0.06, { chest: [-0.4, 0, 0], head: [-0.35, 0, 0], spine: [-0.12, 0, 0], armL: [-0.4, 0, 0.6], armR: [-0.4, 0, 0.6], foreL: [-0.6, 0, 0], foreR: [-0.6, 0, 0] }, { hips: [0, -0.02, -0.06] }, 'snap'), K(0.42, {}, {}, 'io')] },
  hit_back: { dur: 0.42, expr: 'hurt', fade: 0.04, keys: [K(0, {}), K(0.06, { chest: [0.45, 0, 0], head: [0.25, 0, 0], spine: [0.15, 0, 0], armL: [0.4, 0, 0.5], armR: [0.4, 0, 0.5] }, { hips: [0, -0.03, 0.06] }, 'snap'), K(0.42, {}, {}, 'io')] },
  hit_left: { dur: 0.42, expr: 'hurt', fade: 0.04, keys: [K(0, {}), K(0.06, { chest: [0, 0.3, 0.42], head: [0, 0.2, 0.3], spine: [0, 0, 0.15], armL: [0, 0, 0.9], armR: [0, 0, 0.3] }, { hips: [-0.06, -0.02, 0] }, 'snap'), K(0.42, {}, {}, 'io')] },
  hit_right: { dur: 0.42, expr: 'hurt', fade: 0.04, keys: [K(0, {}), K(0.06, { chest: [0, -0.3, -0.42], head: [0, -0.2, -0.3], spine: [0, 0, -0.15], armL: [0, 0, 0.3], armR: [0, 0, 0.9] }, { hips: [0.06, -0.02, 0] }, 'snap'), K(0.42, {}, {}, 'io')] },
  stagger: {
    dur: 1.0, expr: 'hurt', keys: [
      K(0, {}),
      K(0.1, { chest: [-0.45, 0.1, 0], head: [-0.3, 0, 0], armL: [-1.2, 0, 1.2], armR: [-0.4, 0, 1.4], foreL: [-0.4, 0, 0], foreR: [-0.6, 0, 0] }, { hips: [0, -0.04, -0.12], fL: [0, 0.05, -0.1, 0], fR: [0, 0, -0.05, 0] }, 'snap'),
      K(0.35, { chest: [-0.3, -0.1, 0.1], head: [-0.2, 0, 0.1], armL: [-0.4, 0, 1.0], armR: [-1.4, 0, 1.0], foreL: [-0.6, 0, 0], foreR: [-0.4, 0, 0] }, { hips: [0, -0.06, -0.2], fL: [0, 0, -0.22, 0], fR: [0, 0.06, -0.12, 0] }, 'io'),
      K(0.6, { chest: [0.15, 0, -0.05], head: [0.1, 0, 0], armL: [-0.3, 0, 0.5], armR: [-0.3, 0, 0.5] }, { hips: [0, -0.08, -0.22], fL: [0, 0, -0.22, 0], fR: [0, 0, -0.26, 0] }, 'io'),
      K(1.0, {}, { root: [0, 0, -0.24] }, 'io'),
    ],
  },
  knockdown: {
    dur: 1.6, legs: 'fk', pivot: 0, expr: 'hurt', events: [[0.5, 'land']], next: 'getup', keys: [
      K(0, {}),
      K(0.12, { chest: [-0.5, 0, 0], head: [-0.4, 0, 0], armL: [-1.0, 0, 1.0], armR: [-1.0, 0, 1.0], thighL: [-0.3, 0, 0], shinL: [0.3, 0, 0], thighR: [0.1, 0, 0] }, { rr: [-0.25, 0, 0] }, 'snap'),
      K(0.5, { chest: [-0.2, 0, 0], head: [0.3, 0, 0], armL: [-0.3, 0, 1.4], armR: [-0.2, 0, 1.3], thighL: [-0.6, 0, 0.15], shinL: [0.4, 0, 0], thighR: [-0.25, 0, 0.1], shinR: [0.2, 0, 0], footL: [-0.4, 0, 0], footR: [-0.4, 0, 0] }, { rr: [-1.5, 0, 0], root: [0, 0.03, -0.12] }, 'in'),
      K(0.62, { chest: [-0.05, 0, 0], head: [0.1, 0, 0], armL: [-0.2, 0, 1.5], armR: [-0.1, 0, 1.4], thighL: [-0.4, 0, 0.15], shinL: [0.3, 0, 0], thighR: [-0.15, 0, 0.1], shinR: [0.15, 0, 0], footL: [-0.3, 0, 0], footR: [-0.3, 0, 0] }, { rr: [-1.42, 0, 0], root: [0, 0.03, -0.16] }, 'out'),
      K(1.6, { chest: [0, 0, 0], head: [0.05, 0.3, 0], armL: [-0.2, 0, 1.45], armR: [-0.1, 0, 1.35], thighL: [-0.35, 0, 0.15], shinL: [0.25, 0, 0], thighR: [-0.12, 0, 0.1], shinR: [0.12, 0, 0], footL: [-0.3, 0, 0], footR: [-0.3, 0, 0] }, { rr: [-1.5, 0, 0], root: [0, 0.03, -0.16] }, 'io'),
    ],
  },
  getup: {
    dur: 1.0, legs: 'fk', pivot: 0, expr: 'determined', keys: [
      K(0, { head: [0.05, 0.3, 0], armL: [-0.2, 0, 1.45], armR: [-0.1, 0, 1.35], thighL: [-0.35, 0, 0.15], shinL: [0.25, 0, 0], thighR: [-0.12, 0, 0.1], shinR: [0.12, 0, 0], footL: [-0.3, 0, 0], footR: [-0.3, 0, 0] }, { rr: [-1.5, 0, 0], root: [0, 0.03, -0.16] }),
      K(0.35, { spine: [0.6, 0, 0], chest: [0.4, 0, 0], head: [0.2, 0, 0], armL: [0.5, 0, 0.3], foreL: [-0.2, 0, 0], armR: [0.5, 0, 0.3], foreR: [-0.2, 0, 0], thighL: [-1.8, 0, 0.2], shinL: [2.3, 0, 0], thighR: [-1.6, 0, 0.15], shinR: [2.2, 0, 0], footL: [0.3, 0, 0], footR: [0.3, 0, 0] }, { rr: [-0.6, 0, 0], root: [0, 0, -0.3], hips: [0, -0.5, 0] }, 'io'),
      K(0.65, { spine: [0.45, 0, 0], chest: [0.3, 0, 0], armL: [-0.4, 0, 0.3], armR: [-0.4, 0, 0.3], thighL: [-1.7, 0, 0.15], shinL: [2.2, 0, 0], thighR: [-1.5, 0, 0.1], shinR: [2.0, 0, 0], footL: [0.4, 0, 0], footR: [0.4, 0, 0] }, { rr: [0, 0, 0], root: [0, 0, -0.08], hips: [0, -0.42, 0] }, 'io'),
      K(1.0, {}, {}, 'io'),
    ],
  },
  ko: {
    dur: 0.9, legs: 'fk', pivot: 0, expr: 'ko', hold: true, events: [[0.55, 'land']], keys: [
      K(0, {}),
      K(0.15, { chest: [-0.5, 0, 0.2], head: [-0.5, 0, 0], armL: [-1.4, 0, 1.2], armR: [-1.0, 0, 1.0] }, { rr: [-0.2, 0, 0.1] }, 'snap'),
      K(0.55, { head: [0.2, 0.6, 0], armL: [-0.1, 0, 1.6], armR: [0.0, 0, 1.2], foreR: [-0.6, 0, 0], thighL: [-0.3, 0, 0.3], shinL: [0.6, 0, 0], thighR: [0, 0, 0.1], footL: [-0.4, 0, 0], footR: [-0.4, 0, 0] }, { rr: [-1.55, 0, 0.05], root: [0, 0.03, -0.12] }, 'in'),
      K(0.65, { head: [0.1, 0.7, 0], armL: [-0.1, 0, 1.65], armR: [0.0, 0, 1.25], foreR: [-0.6, 0, 0], thighL: [-0.25, 0, 0.3], shinL: [0.5, 0, 0], footL: [-0.4, 0, 0], footR: [-0.4, 0, 0] }, { rr: [-1.48, 0, 0.05], root: [0, 0.03, -0.14] }, 'out'),
      K(0.9, { head: [0.1, 0.75, 0], armL: [-0.1, 0, 1.6], armR: [0.0, 0, 1.2], foreR: [-0.6, 0, 0], thighL: [-0.3, 0, 0.3], shinL: [0.6, 0, 0], footL: [-0.4, 0, 0], footR: [-0.4, 0, 0] }, { rr: [-1.55, 0, 0.05], root: [0, 0.03, -0.14] }, 'io'),
    ],
  },
  // ------------------------------------------------------------- social
  cheer: {
    dur: 0.9, loop: true, expr: 'laugh', keys: [
      K(0, both([-2.7, 0, 0.45], [-0.4, 0, 0], { chest: [-0.15, 0, 0], head: [-0.25, 0, 0] }), { hips: [0, -0.1, 0] }),
      K(0.3, both([-2.95, 0, 0.35], [-0.2, 0, 0], { chest: [-0.2, 0, 0], head: [-0.3, 0, 0] }), { root: [0, 0.22, 0], hips: [0, 0.02, 0], fL: [0, 0, 0, 0.5], fR: [0, 0, 0, 0.5] }, 'out'),
      K(0.6, both([-2.7, 0, 0.45], [-0.4, 0, 0], { chest: [-0.15, 0, 0], head: [-0.25, 0, 0] }), { hips: [0, -0.1, 0] }, 'in'),
      K(0.9, both([-2.7, 0, 0.45], [-0.4, 0, 0], { chest: [-0.15, 0, 0], head: [-0.25, 0, 0] }), { hips: [0, -0.06, 0] }),
    ],
  },
  laugh: {
    dur: 0.6, loop: true, move: true, expr: 'laugh', keys: [
      K(0, { chest: [-0.25, 0, 0], head: [-0.35, 0, 0], armL: [-0.3, 0.45, 0.15], foreL: [-1.7, 0, 0], armR: [0.1, 0, 0.35], foreR: [-0.6, 0, 0] }, { hips: [0, -0.02, 0] }),
      K(0.15, { chest: [-0.3, 0, 0.04], head: [-0.4, 0, 0.05], armL: [-0.3, 0.45, 0.15], foreL: [-1.75, 0, 0], armR: [0.1, 0, 0.4], foreR: [-0.7, 0, 0] }, { hips: [0, -0.01, 0] }, 'snap'),
      K(0.3, { chest: [-0.22, 0, 0], head: [-0.3, 0, 0], armL: [-0.3, 0.45, 0.15], foreL: [-1.7, 0, 0], armR: [0.1, 0, 0.35], foreR: [-0.6, 0, 0] }, { hips: [0, -0.03, 0] }, 'snap'),
      K(0.45, { chest: [-0.3, 0, -0.04], head: [-0.42, 0, -0.05], armL: [-0.3, 0.45, 0.15], foreL: [-1.75, 0, 0], armR: [0.1, 0, 0.4], foreR: [-0.7, 0, 0] }, { hips: [0, -0.01, 0] }, 'snap'),
      K(0.6, { chest: [-0.25, 0, 0], head: [-0.35, 0, 0], armL: [-0.3, 0.45, 0.15], foreL: [-1.7, 0, 0], armR: [0.1, 0, 0.35], foreR: [-0.6, 0, 0] }, { hips: [0, -0.02, 0] }, 'snap'),
    ],
  },
  point: { dur: 0.35, hold: true, move: true, expr: 'determined', keys: [K(0, {}), K(0.22, { chest: [-0.05, 0.25, 0], head: [-0.05, -0.2, 0], armR: [-1.65, -0.2, 0.08], foreR: [0, 0, 0], handR: [-0.2, 0, 0], armL: [0.2, 0.2, 0.55], foreL: [-1.8, 0, 0] }, {}, 'snap'), K(0.35, { chest: [-0.05, 0.25, 0], head: [-0.05, -0.2, 0], armR: [-1.6, -0.2, 0.08], foreR: [0, 0, 0], handR: [-0.2, 0, 0], armL: [0.2, 0.2, 0.55], foreL: [-1.8, 0, 0] }, {}, 'out')] },
  rally: {
    dur: 1.4, expr: 'shout', events: [[0.35, 'hit']], keys: [
      K(0, {}),
      K(0.3, { chest: [-0.25, 0, 0], head: [-0.3, 0, 0], armR: [-3.0, 0, 0.25], foreR: [-0.15, 0, 0], armL: [0.2, 0, 0.7], foreL: [-1.4, 0, 0] }, { hips: [0, -0.04, 0] }, 'snap'),
      K(0.45, { chest: [-0.28, 0, 0], head: [-0.32, 0, 0], armR: [-3.05, 0, 0.2], foreR: [-0.1, 0, 0], armL: [0.25, 0, 0.75], foreL: [-1.5, 0, 0] }, { hips: [0, -0.02, 0], root: [0, 0.03, 0] }),
      K(1.1, { chest: [-0.25, 0, 0], head: [-0.3, 0, 0], armR: [-3.0, 0, 0.25], foreR: [-0.15, 0, 0], armL: [0.2, 0, 0.7], foreL: [-1.4, 0, 0] }, { hips: [0, -0.04, 0] }),
      K(1.4, {}, {}, 'io'),
    ],
  },
  talk: {
    dur: 2.4, loop: true, move: true, talk: true, keys: [
      K(0, { armR: [-0.35, 0.2, 0.25], foreR: [-1.3, 0.4, 0], head: [0.02, 0, 0] }),
      K(0.6, { armR: [-0.55, 0.3, 0.35], foreR: [-1.0, 0.7, 0], head: [-0.05, 0.1, 0.05], chest: [0, 0.08, 0] }),
      K(1.2, { armL: [-0.5, 0.3, 0.3], foreL: [-1.1, 0.6, 0], armR: [-0.2, 0.2, 0.15], foreR: [-0.6, 0, 0], head: [0.05, -0.1, -0.04], chest: [0, -0.08, 0] }),
      K(1.8, { armL: [-0.35, 0.3, 0.2], foreL: [-1.3, 0.4, 0], head: [0, 0.05, 0] }),
      K(2.4, { armR: [-0.35, 0.2, 0.25], foreR: [-1.3, 0.4, 0], head: [0.02, 0, 0] }),
    ],
  },
  // ------------------------------------------------------------- big moves
  sweep: {
    dur: 1.3, expr: 'angry', events: [[0.72, 'hit']], fade: 0.15, keys: [
      K(0, READY, STANCE),
      K(0.5, { chest: [0.05, -1.1, 0.1], spine: [0, -0.45, 0], head: [0, 0.7, 0], armR: [-1.1, 0.2, 1.0], foreR: [-0.5, 0, 0], armL: [-1.4, -0.4, 0.1], foreL: [-0.6, 0, 0] }, { hips: [0, -0.1, 0], fL: [0.08, 0, 0.05, 0], fR: [-0.08, 0, -0.05, 0] }, 'out'),
      K(0.72, { chest: [0.15, 0.6, -0.1], spine: [0.05, 0.3, 0], head: [0, -0.2, 0], armR: [-1.45, 0, 0.3], foreR: [-0.1, 0, 0], armL: [-1.4, 0, -0.2], foreL: [-0.2, 0, 0] }, { hips: [0, -0.14, 0.04], fL: [0.08, 0, 0.1, 0], fR: [-0.08, 0, -0.05, 0] }, 'snap'),
      K(0.95, { chest: [0.2, 1.3, -0.1], spine: [0.05, 0.5, 0], head: [0, -0.5, 0], armR: [-1.2, 0, -0.4], foreR: [-0.3, 0, 0], armL: [-0.8, 0, 0.5], foreL: [-0.4, 0, 0] }, { hips: [0, -0.13, 0.04], fL: [0.08, 0, 0.1, 0], fR: [-0.08, 0, -0.05, 0] }, 'out'),
      K(1.3, READY, STANCE, 'io'),
    ],
  },
  charge: { dur: 0.5, loop: true, move: true, expr: 'angry', keys: [K(0, { spine: [0.25, 0, 0], chest: [0.4, 0, 0], neck: [-0.2, 0, 0], head: [-0.35, 0, 0], armL: [0.5, 0, 0.35], foreL: [-0.8, 0, 0], armR: [0.5, 0, 0.35], foreR: [-0.8, 0, 0] }), K(0.5, { spine: [0.25, 0, 0], chest: [0.4, 0, 0], neck: [-0.2, 0, 0], head: [-0.35, 0, 0], armL: [0.5, 0, 0.35], foreL: [-0.8, 0, 0], armR: [0.5, 0, 0.35], foreR: [-0.8, 0, 0] })] },
  leap: {
    dur: 1.1, legs: 'fk', expr: 'determined', events: [[0.28, 'release'], [1.0, 'land']], keys: [
      K(0, {}, { wing: 0.2 }),
      K(0.22, both([0.5, 0, 0.3], [-0.4, 0, 0], { spine: [0.3, 0, 0], chest: [0.3, 0, 0], thighL: [-1.2, 0, 0.1], shinL: [1.9, 0, 0], footL: [0.5, 0, 0], thighR: [-1.2, 0, 0.1], shinR: [1.9, 0, 0], footR: [0.5, 0, 0] }), { hips: [0, -0.35, 0], wing: 1 }, 'out'),
      K(0.45, both([-2.6, 0, 0.5], [-0.2, 0, 0], { chest: [-0.2, 0, 0], head: [-0.2, 0, 0], thighL: [0.1, 0, 0.05], shinL: [0.2, 0, 0], footL: [0.7, 0, 0], thighR: [0.2, 0, 0.05], shinR: [0.4, 0, 0], footR: [0.7, 0, 0] }), { root: [0, 1.6, 0.3], wing: 1 }, 'out'),
      K(0.75, both([-1.0, 0, 1.0], [-0.3, 0, 0], { thighL: [-0.6, 0, 0.1], shinL: [0.9, 0, 0], thighR: [-0.4, 0, 0.1], shinR: [0.7, 0, 0] }), { root: [0, 1.3, 0.7], wing: 1 }, 'io'),
      K(1.0, both([-0.4, 0, 0.6], [-0.6, 0, 0], { spine: [0.25, 0, 0], chest: [0.2, 0, 0], thighL: [-1.1, 0, 0.1], shinL: [1.7, 0, 0], footL: [0.5, 0, 0], thighR: [-1.0, 0, 0.1], shinR: [1.6, 0, 0], footR: [0.5, 0, 0] }), { root: [0, 0, 1.0], hips: [0, -0.3, 0], wing: 0.6 }, 'in'),
      K(1.1, {}, { root: [0, 0, 1.0], wing: 0.2 }, 'io'),
    ],
  },
  dive: {
    dur: 0.9, legs: 'fk', pivot: 0.6, expr: 'angry', events: [[0.62, 'hit']], keys: [
      K(0, {}, { root: [0, 1.4, 0], wing: 1 }),
      K(0.3, both([0.9, 0, 0.3], [-0.2, 0, 0], { head: [-0.6, 0, 0], thighL: [0.1, 0, 0.05], thighR: [0.15, 0, 0.05], footL: [0.8, 0, 0], footR: [0.8, 0, 0] }), { root: [0, 1.0, 0.6], rr: [1.0, 0, 0], wing: 0.15 }, 'in'),
      K(0.62, both([-1.3, 0, 0.6], [-0.2, 0, 0], { spine: [0.3, 0, 0], chest: [0.4, 0, 0], thighL: [-1.2, 0, 0.1], shinL: [1.7, 0, 0], thighR: [-0.7, 0, 0.1], shinR: [1.9, 0, 0] }), { root: [0, 0, 1.4], rr: [0, 0, 0], hips: [0, -0.32, 0], wing: 0.8 }, 'in'),
      K(0.9, {}, { root: [0, 0, 1.4], wing: 0.2 }, 'io'),
    ],
  },
  // ------------------------------------------------------------- work / life
  repair: {
    dur: 0.7, loop: true, legs: 'fk', expr: 'determined', events: [[0.32, 'hit']], keys: [
      K(0, { spine: [0.35, 0, 0], chest: [0.3, 0, 0], head: [0.3, 0, 0], armR: [-1.8, 0, 0.2], foreR: [-1.6, 0, 0], armL: [-0.9, 0, 0.1], foreL: [-0.6, 0, 0], thighL: [-1.55, 0, 0.12], shinL: [1.55, 0, 0], footL: [0, 0, 0], thighR: [-0.1, 0, 0.08], shinR: [2.3, 0, 0], footR: [0.8, 0, 0] }, { hips: [0, -0.48, 0] }),
      K(0.32, { spine: [0.4, 0, 0], chest: [0.38, 0, 0], head: [0.32, 0, 0], armR: [-0.8, 0, 0.15], foreR: [-0.5, 0, 0], armL: [-0.9, 0, 0.1], foreL: [-0.6, 0, 0], thighL: [-1.55, 0, 0.12], shinL: [1.55, 0, 0], thighR: [-0.1, 0, 0.08], shinR: [2.3, 0, 0], footR: [0.8, 0, 0] }, { hips: [0, -0.5, 0] }, 'snap'),
      K(0.7, { spine: [0.35, 0, 0], chest: [0.3, 0, 0], head: [0.3, 0, 0], armR: [-1.8, 0, 0.2], foreR: [-1.6, 0, 0], armL: [-0.9, 0, 0.1], foreL: [-0.6, 0, 0], thighL: [-1.55, 0, 0.12], shinL: [1.55, 0, 0], footL: [0, 0, 0], thighR: [-0.1, 0, 0.08], shinR: [2.3, 0, 0], footR: [0.8, 0, 0] }, { hips: [0, -0.48, 0] }, 'io'),
    ],
  },
  cook: {
    dur: 1.2, loop: true, move: true, expr: 'happy', keys: [
      K(0, { chest: [0.15, 0, 0], head: [0.25, 0, 0], armR: [-0.9, 0.2, 0.3], foreR: [-1.0, 0, 0], armL: [-0.7, -0.3, 0.2], foreL: [-1.2, 0, 0] }),
      K(0.3, { chest: [0.15, 0.05, 0], head: [0.25, 0, 0], armR: [-1.0, 0.6, 0.15], foreR: [-1.2, 0, 0], armL: [-0.7, -0.3, 0.2], foreL: [-1.2, 0, 0] }),
      K(0.6, { chest: [0.15, 0, 0], head: [0.28, 0, 0.05], armR: [-0.8, 0.3, 0.05], foreR: [-1.4, 0, 0], armL: [-0.7, -0.3, 0.2], foreL: [-1.2, 0, 0] }),
      K(0.9, { chest: [0.15, -0.05, 0], head: [0.25, 0, 0], armR: [-0.7, -0.1, 0.25], foreR: [-1.1, 0, 0], armL: [-0.7, -0.3, 0.2], foreL: [-1.2, 0, 0] }),
      K(1.2, { chest: [0.15, 0, 0], head: [0.25, 0, 0], armR: [-0.9, 0.2, 0.3], foreR: [-1.0, 0, 0], armL: [-0.7, -0.3, 0.2], foreL: [-1.2, 0, 0] }),
    ],
  },
  sit: { dur: 0.5, hold: true, legs: 'fk', keys: [K(0, {}), K(0.5, { spine: [0.05, 0, 0], thighL: [-1.5, 0, 0.12], shinL: [1.5, 0, 0], thighR: [-1.5, 0, 0.12], shinR: [1.5, 0, 0], armL: [-0.3, 0, 0.15], foreL: [-0.5, 0, 0], armR: [-0.3, 0, 0.15], foreR: [-0.5, 0, 0] }, { hips: [0, -0.5, -0.02] }, 'io')] },
  sit_idle: {
    dur: 3, loop: true, legs: 'fk', keys: [
      K(0, { spine: [0.1, 0, 0], chest: [0.08, 0, 0], head: [0.05, 0.2, 0], thighL: [-1.5, 0, 0.14], shinL: [1.3, 0, 0], thighR: [-1.5, 0, 0.12], shinR: [1.7, 0, 0], armL: [-0.4, 0, 0.12], foreL: [-0.8, 0, 0], armR: [-0.4, 0, 0.12], foreR: [-0.8, 0, 0] }, { hips: [0, -0.5, -0.02] }),
      K(1.5, { spine: [0.08, 0, 0], chest: [0.06, 0, 0], head: [-0.05, -0.25, 0.05], thighL: [-1.5, 0, 0.14], shinL: [1.7, 0, 0], thighR: [-1.5, 0, 0.12], shinR: [1.3, 0, 0], armL: [-0.4, 0, 0.12], foreL: [-0.8, 0, 0], armR: [-0.4, 0, 0.12], foreR: [-0.8, 0, 0] }, { hips: [0, -0.5, -0.02] }),
      K(3, { spine: [0.1, 0, 0], chest: [0.08, 0, 0], head: [0.05, 0.2, 0], thighL: [-1.5, 0, 0.14], shinL: [1.3, 0, 0], thighR: [-1.5, 0, 0.12], shinR: [1.7, 0, 0], armL: [-0.4, 0, 0.12], foreL: [-0.8, 0, 0], armR: [-0.4, 0, 0.12], foreR: [-0.8, 0, 0] }, { hips: [0, -0.5, -0.02] }),
    ],
  },
  sleep: {
    dur: 3.6, loop: true, legs: 'fk', pivot: 0, expr: 'sleep', keys: [
      K(0, { head: [0.1, 0.4, 0], armL: [-0.5, 0.5, 0.1], foreL: [-1.3, 0, 0], armR: [-0.5, 0.5, 0.1], foreR: [-1.3, 0, 0], thighL: [-0.25, 0, 0.12], shinL: [0.4, 0, 0], thighR: [0, 0, 0.1], footL: [-0.4, 0, 0], footR: [-0.4, 0, 0] }, { rr: [-1.55, 0, 0], root: [0, 0.03, -0.12] }),
      K(1.8, { chest: [-0.06, 0, 0], head: [0.12, 0.42, 0], armL: [-0.5, 0.5, 0.12], foreL: [-1.3, 0, 0], armR: [-0.5, 0.5, 0.12], foreR: [-1.3, 0, 0], thighL: [-0.25, 0, 0.12], shinL: [0.4, 0, 0], thighR: [0, 0, 0.1], footL: [-0.4, 0, 0], footR: [-0.4, 0, 0] }, { rr: [-1.55, 0, 0], root: [0, 0.03, -0.12] }),
      K(3.6, { head: [0.1, 0.4, 0], armL: [-0.5, 0.5, 0.1], foreL: [-1.3, 0, 0], armR: [-0.5, 0.5, 0.1], foreR: [-1.3, 0, 0], thighL: [-0.25, 0, 0.12], shinL: [0.4, 0, 0], thighR: [0, 0, 0.1], footL: [-0.4, 0, 0], footR: [-0.4, 0, 0] }, { rr: [-1.55, 0, 0], root: [0, 0.03, -0.12] }),
    ],
  },
  eat: {
    dur: 1.0, loop: true, move: true, events: [[0.45, 'hit']], keys: [
      K(0, { armR: [-0.7, 0.4, 0.25], foreR: [-1.3, 0, 0], head: [0.05, 0, 0] }),
      K(0.4, { armR: [-1.1, 0.55, 0.3], foreR: [-2.3, 0, 0], handR: [-0.3, 0, 0], head: [-0.12, 0, 0] }, {}, 'out'),
      K(0.55, { armR: [-1.1, 0.55, 0.3], foreR: [-2.3, 0, 0], handR: [-0.3, 0, 0], head: [-0.08, 0, 0] }),
      K(1.0, { armR: [-0.7, 0.4, 0.25], foreR: [-1.3, 0, 0], head: [0.05, 0, 0] }, {}, 'io'),
    ],
  },
  panic: {
    dur: 0.5, loop: true, move: true, expr: 'scared', keys: [
      K(0, { armL: [-2.6, 0, 0.9], foreL: [-0.6, 0, 0], armR: [-2.2, 0, 1.2], foreR: [-0.9, 0, 0], head: [-0.2, 0.3, 0], chest: [-0.1, 0.1, 0] }),
      K(0.25, { armL: [-2.2, 0, 1.2], foreL: [-0.9, 0, 0], armR: [-2.6, 0, 0.9], foreR: [-0.6, 0, 0], head: [-0.2, -0.3, 0], chest: [-0.1, -0.1, 0] }),
      K(0.5, { armL: [-2.6, 0, 0.9], foreL: [-0.6, 0, 0], armR: [-2.2, 0, 1.2], foreR: [-0.9, 0, 0], head: [-0.2, 0.3, 0], chest: [-0.1, 0.1, 0] }),
    ],
  },
  swim: {
    dur: 1.2, loop: true, legs: 'fk', pivot: 0.9, keys: [
      K(0, { head: [-0.9, 0, 0], neck: [-0.3, 0, 0], armL: [-3.0, 0, 0.2], foreL: [-0.1, 0, 0], armR: [-0.4, 0, 0.2], foreR: [-0.3, 0, 0], thighL: [0.15, 0, 0.05], thighR: [-0.15, 0, 0.05], footL: [0.8, 0, 0], footR: [0.8, 0, 0] }, { rr: [1.35, 0, 0.1], root: [0, -0.62, 0] }),
      K(0.3, { head: [-0.9, 0.25, 0], neck: [-0.3, 0, 0], armL: [-1.5, 0, 0.1], foreL: [-0.4, 0, 0], armR: [0.3, 0, 0.35], foreR: [-0.6, 0, 0], thighL: [-0.15, 0, 0.05], thighR: [0.15, 0, 0.05], footL: [0.8, 0, 0], footR: [0.8, 0, 0] }, { rr: [1.35, 0, 0], root: [0, -0.62, 0] }),
      K(0.6, { head: [-0.9, 0, 0], neck: [-0.3, 0, 0], armL: [-0.4, 0, 0.2], foreL: [-0.3, 0, 0], armR: [-3.0, 0, 0.2], foreR: [-0.1, 0, 0], thighL: [0.15, 0, 0.05], thighR: [-0.15, 0, 0.05], footL: [0.8, 0, 0], footR: [0.8, 0, 0] }, { rr: [1.35, 0, -0.1], root: [0, -0.62, 0] }),
      K(0.9, { head: [-0.9, -0.25, 0], neck: [-0.3, 0, 0], armL: [0.3, 0, 0.35], foreL: [-0.6, 0, 0], armR: [-1.5, 0, 0.1], foreR: [-0.4, 0, 0], thighL: [-0.15, 0, 0.05], thighR: [0.15, 0, 0.05], footL: [0.8, 0, 0], footR: [0.8, 0, 0] }, { rr: [1.35, 0, 0], root: [0, -0.62, 0] }),
      K(1.2, { head: [-0.9, 0, 0], neck: [-0.3, 0, 0], armL: [-3.0, 0, 0.2], foreL: [-0.1, 0, 0], armR: [-0.4, 0, 0.2], foreR: [-0.3, 0, 0], thighL: [0.15, 0, 0.05], thighR: [-0.15, 0, 0.05], footL: [0.8, 0, 0], footR: [0.8, 0, 0] }, { rr: [1.35, 0, 0.1], root: [0, -0.62, 0] }),
    ],
  },
  tread: {
    dur: 1.4, loop: true, legs: 'fk', keys: [
      K(0, { armL: [-0.4, 0, 0.9], foreL: [-0.5, 0, 0], armR: [-0.4, 0, 0.9], foreR: [-0.5, 0, 0], thighL: [-0.5, 0, 0.2], shinL: [0.9, 0, 0], thighR: [-0.1, 0, 0.2], shinR: [0.4, 0, 0] }, { root: [0, -0.95, 0] }),
      K(0.7, { armL: [-0.6, 0, 0.7], foreL: [-0.6, 0, 0], armR: [-0.6, 0, 0.7], foreR: [-0.6, 0, 0], thighL: [-0.1, 0, 0.2], shinL: [0.4, 0, 0], thighR: [-0.5, 0, 0.2], shinR: [0.9, 0, 0] }, { root: [0, -0.92, 0] }),
      K(1.4, { armL: [-0.4, 0, 0.9], foreL: [-0.5, 0, 0], armR: [-0.4, 0, 0.9], foreR: [-0.5, 0, 0], thighL: [-0.5, 0, 0.2], shinL: [0.9, 0, 0], thighR: [-0.1, 0, 0.2], shinR: [0.4, 0, 0] }, { root: [0, -0.95, 0] }),
    ],
  },
  climb: {
    dur: 1.0, loop: true, legs: 'fk', keys: [
      K(0, { armL: [-2.9, 0, 0.3], foreL: [-0.5, 0, 0], armR: [-2.2, 0, 0.3], foreR: [-1.3, 0, 0], thighL: [-0.4, 0, 0.1], shinL: [0.6, 0, 0], thighR: [-1.2, 0, 0.1], shinR: [1.6, 0, 0], head: [-0.4, 0, 0] }),
      K(0.5, { armL: [-2.2, 0, 0.3], foreL: [-1.3, 0, 0], armR: [-2.9, 0, 0.3], foreR: [-0.5, 0, 0], thighL: [-1.2, 0, 0.1], shinL: [1.6, 0, 0], thighR: [-0.4, 0, 0.1], shinR: [0.6, 0, 0], head: [-0.4, 0, 0] }, { root: [0, 0.08, 0] }),
      K(1.0, { armL: [-2.9, 0, 0.3], foreL: [-0.5, 0, 0], armR: [-2.2, 0, 0.3], foreR: [-1.3, 0, 0], thighL: [-0.4, 0, 0.1], shinL: [0.6, 0, 0], thighR: [-1.2, 0, 0.1], shinR: [1.6, 0, 0], head: [-0.4, 0, 0] }),
    ],
  },
  carry: { dur: 0.3, hold: true, move: true, keys: [K(0, {}), K(0.3, both([-2.75, 0, 0.32], [-0.75, 0, 0], { chest: [-0.06, 0, 0], head: [-0.1, 0, 0] }), {}, 'out')] },
  pick_up: {
    dur: 1.0, events: [[0.45, 'release']], keys: [
      K(0, {}),
      K(0.42, { spine: [0.55, 0, 0], chest: [0.45, 0, 0], head: [0.2, 0, 0], armR: [-0.8, 0, 0.12], foreR: [-0.1, 0, 0], armL: [-0.6, 0, 0.15], foreL: [-0.2, 0, 0] }, { hips: [0, -0.28, -0.06] }, 'io'),
      K(0.55, { spine: [0.55, 0, 0], chest: [0.45, 0, 0], head: [0.2, 0, 0], armR: [-0.8, 0, 0.12], foreR: [-0.3, 0, 0], armL: [-0.6, 0, 0.15], foreL: [-0.3, 0, 0] }, { hips: [0, -0.28, -0.06] }),
      K(1.0, { armR: [-0.6, 0.3, 0.2], foreR: [-1.4, 0, 0] }, {}, 'io'),
    ],
  },
  wave: { dur: 0.9, loop: true, move: true, expr: 'happy', keys: [K(0, { armR: [-0.3, 0, 2.6], foreR: [-0.6, 0, 0] }), K(0.22, { armR: [-0.3, 0, 2.4], foreR: [-0.9, 0, 0], head: [0, 0, 0.1] }), K(0.45, { armR: [-0.3, 0, 2.6], foreR: [-0.4, 0, 0] }), K(0.68, { armR: [-0.3, 0, 2.4], foreR: [-0.9, 0, 0], head: [0, 0, 0.1] }), K(0.9, { armR: [-0.3, 0, 2.6], foreR: [-0.6, 0, 0] })] },
};

/** weapon-class variants: `${name}:${class}` overrides `name` */
export function clipFor(name: string, wclass: string): Clip | undefined {
  return CLIPS[name + ':' + wclass] ?? (wclass === 'heavy' && name === 'attack_slash' ? CLIPS.attack_heavy : undefined) ?? (wclass === 'long' && (name === 'shoot' || name === 'aim') ? CLIPS[name + ':long'] : undefined) ?? CLIPS[name];
}
/** anims the Character treats as locomotion (gait, not clips) */
export const LOCO = new Set(['idle', 'walk', 'run', 'sprint']);
export const ANIM_LIST = ['idle', 'walk', 'run', 'sprint', 'attack_slash', 'attack_heavy', 'flurry', 'shoot', 'aim', 'throw', 'block', 'dodge', 'hit', 'stagger', 'knockdown', 'getup', 'ko', 'cheer', 'laugh', 'point', 'rally', 'sweep', 'charge', 'leap', 'dive', 'repair', 'cook', 'sit', 'sleep', 'eat', 'panic', 'swim', 'tread', 'climb', 'carry', 'pick_up', 'talk', 'sit_idle', 'windup', 'wave'];
