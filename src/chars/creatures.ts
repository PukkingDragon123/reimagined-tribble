// Creatures of src/data/animals.ts: the character mesher + pixel painter + toon material on small per-species skeletons,
// with procedural animation behind the same API as Character (play / update / flash / setWet / dispose / height / radius).
// Anims: idle, walk, run (locomotion), attack, hit, ko, getup, special (= the species ability, also under its own
// name: belch, snip, bellow, flash_belly, bash, dive, inflate, unhinge), sleep, happy, eat.
// Events: 'hit' (attack contact), 'release' (belch / blast / flash leaves the body), 'step', 'end'.
import * as THREE from 'three';
import { ANIMALS } from '../data/animals';
import type { AnimalDef } from '../data/types';
import { addOutline } from '../gfx/toon';
import { seg, buildMesh, type Seg, type R4, type V3, type BuiltMesh } from './mesh';
import { spike as spikeSeg, aim } from './dress';
import { Pix, tone, lighten, darken, mix, vnoise, h2, sstep, type RGB } from './pix';
import type { Tx } from './paint';
import { charMaterial, type CharUniforms } from './material';
import type { AnimEvent } from './character';

export type CreatureId = 'woolwyrm' | 'crabbit' | 'bellowhog' | 'lanternray' | 'barnacow' | 'gulliath' | 'puffgrouse' | 'snapjaw';
export const CREATURE_IDS: CreatureId[] = ['woolwyrm', 'crabbit', 'bellowhog', 'lanternray', 'barnacow', 'gulliath', 'puffgrouse', 'snapjaw'];
export type EyeState = 'open' | 'blink' | 'happy' | 'angry' | 'ko' | 'wide' | 'sleep';
export interface CreaturePlayOpts { loop?: boolean; speed?: number; onEvent?: (e: AnimEvent) => void; dir?: THREE.Vector3; fade?: number }
export interface CreatureUpdateOpts { velocity?: THREE.Vector3 | null; lookAt?: THREE.Vector3 | null; inWater?: boolean }

type Loco = 'quad' | 'hop' | 'waddle' | 'fly' | 'slither';
interface Leg { up: string; lo?: string; ph: number; front?: boolean }
interface EyeSpec { c: V3; n: V3; r: number; style: 'derp' | 'bead' | 'mean' | 'calm'; cross?: number; pupil?: number }
interface Spec {
  id: CreatureId; bones: [string, string | null, V3][]; segs: Seg[]; eyes: EyeSpec[]; pal: Record<string, RGB>;
  loco: Loco; legs: Leg[]; height: number; radius: number; size: number;
  /** nominal walk / run speeds (m/s), metres per gait cycle, body bob (m), waddle roll (rad), leg swing (rad) */
  walk: number; run: number; stride: number; bob: number; roll: number; amp: number;
  hover?: number; pivot: number; koRoll: number; koDrop: number; sleepDrop: number;
  attack: 'bite' | 'butt' | 'snip' | 'peck' | 'slam';
  special: { dur: number; ev: [number, string][]; alias: string };
  outline: number; mouth: { bone: string; p: V3 }; glowS?: number;
}

// ================================================================== builder kit
type Add = (part: string, bone: string, mat: string, y0: number, y1: number, b: R4, t: R4 | null, o?: Partial<Seg>) => Seg;
type Ends = 'both' | 'none' | 'top' | 'bot';
const RX: V3 = [Math.PI / 2, 0, 0], RZ: V3 = [0, 0, -Math.PI / 2], O3: V3 = [0, 0, 0];
const capsOf = (i: number, n: number, ends: Ends): Seg['caps'] => {
  const b = i === 0 && (ends === 'both' || ends === 'bot'), t = i === n - 1 && (ends === 'both' || ends === 'top');
  return b && t ? 'both' : b ? 'bot' : t ? 'top' : 'none';
};
class Kit {
  S: Seg[] = []; B: [string, string | null, V3][] = []; E: EyeSpec[] = [];
  private gid = 0;
  add: Add = (part, bone, mat, y0, y1, b, t, o = {}) => { const s = seg(part, bone, mat, y0, y1, b, t, o); this.S.push(s); return s; };
  bone(n: string, parent: string | null, p: V3) { this.B.push([n, parent, p]); }
  /** loft along +z; stations [z, cy, hx, hy, cx?] */
  z(part: string, bone: string, mat: string, st: number[][], o: Partial<Seg> = {}, ends: Ends = 'both') {
    const g = o.group ?? part + '#' + this.gid++;
    for (let i = 0; i < st.length - 1; i++) {
      const a = st[i], b = st[i + 1];
      this.add(part, bone, mat, a[0], b[0], [a[4] ?? 0, -a[1], a[2], a[3]], [b[4] ?? 0, -b[1], b[2], b[3]], { sides: 10, ...o, group: g, caps: capsOf(i, st.length - 1, ends), rot: { p: O3, e: RX } });
    }
  }
  /** loft along +y; stations [y, cx, cz, hx, hz] */
  y(part: string, bone: string, mat: string, st: number[][], o: Partial<Seg> = {}, ends: Ends = 'both') {
    const g = o.group ?? part + '#' + this.gid++;
    for (let i = 0; i < st.length - 1; i++) {
      const a = st[i], b = st[i + 1];
      this.add(part, bone, mat, a[0], b[0], [a[1], a[2], a[3], a[4]], [b[1], b[2], b[3], b[4]], { sides: 10, ...o, group: g, caps: capsOf(i, st.length - 1, ends) });
    }
  }
  /** loft along +x; stations [x, cy, cz, hy, hz] */
  x(part: string, bone: string, mat: string, st: number[][], o: Partial<Seg> = {}, ends: Ends = 'both') {
    const g = o.group ?? part + '#' + this.gid++;
    for (let i = 0; i < st.length - 1; i++) {
      const a = st[i], b = st[i + 1];
      this.add(part, bone, mat, a[0], b[0], [-a[1], a[2], a[3], a[4]], [-b[1], b[2], b[3], b[4]], { sides: 8, ch: 0.45, ...o, group: g, caps: capsOf(i, st.length - 1, ends), rot: { p: O3, e: RZ } });
    }
  }
  spike(part: string, bone: string, mat: string, p: V3, dir: V3, len: number, r0: number, r1 = 0, o: Partial<Seg> = {}, rz = r0) {
    return spikeSeg(this.add, part, bone, mat, p, dir, len, r0, r1, o, rz);
  }
  /** two chained spikes (a bent horn / leg); returns the end point */
  bent(part: string, bone: string, mat: string, p: V3, d1: V3, l1: number, d2: V3, l2: number, r0: number, r1: number, r2: number, o: Partial<Seg> = {}): V3 {
    this.spike(part, bone, mat, p, d1, l1, r0, r1, { caps: 'bot', ...o });
    const n = nrm(d1), q: V3 = [p[0] + n[0] * l1, p[1] + n[1] * l1, p[2] + n[2] * l1];
    this.spike(part, bone, mat, q, d2, l2, r1, r2, { caps: 'both', ...o });
    const m = nrm(d2); return [q[0] + m[0] * l2, q[1] + m[1] * l2, q[2] + m[2] * l2];
  }
  /** a rounded lump (wool tuft, barnacle, cheek) growing along dir from p */
  puff(part: string, bone: string, mat: string, p: V3, dir: V3, r: number, o: Partial<Seg> = {}) {
    const e = aim(dir), g = part + '#' + this.gid++;
    this.add(part, bone, mat, p[1], p[1] + r * 0.55, [p[0], p[2], r * 0.62, r * 0.62], [p[0], p[2], r, r], { sides: 6, ...o, group: g, caps: 'bot', rot: { p, e } });
    this.add(part, bone, mat, p[1] + r * 0.55, p[1] + r * 1.2, [p[0], p[2], r, r], [p[0], p[2], r * 0.42, r * 0.42], { sides: 6, ...o, group: g, caps: 'top', rot: { p, e } });
  }
  ball(part: string, bone: string, mat: string, c: V3, r: V3, o: Partial<Seg> = {}) {
    const st = [[-1, 0.4], [-0.62, 0.84], [0, 1], [0.62, 0.84], [1, 0.4]].map(([k, s]) => [c[1] + r[1] * k, c[0], c[2], r[0] * s, r[2] * s]);
    this.y(part, bone, mat, st, { sides: 10, ...o });
  }
  eye(e: EyeSpec) { this.E.push(e); }
}
const nrm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** interpolate a z-loft station list at z -> [cy, hx, hy] */
function at(st: number[][], z: number): [number, number, number] {
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], b = st[i + 1];
    if (z <= b[0] || i === st.length - 2) { const t = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0]))); return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]; }
  }
  return [st[0][1], st[0][2], st[0][3]];
}
/** stick lumps over a z-loft body: [angle from top (rad, + = left), z, radius] */
function lumps(k: Kit, part: string, bone: string, mat: string, st: number[][], list: number[][], sink = 0.3, o: Partial<Seg> = {}) {
  for (const [th, z, r] of list) {
    const [cy, hx, hy] = at(st, z);
    const sx = Math.sin(th), cc = Math.cos(th);
    const n = nrm([sx / hx, cc / hy, 0]);
    const p: V3 = [sx * hx - n[0] * r * sink, cy + cc * hy - n[1] * r * sink, z];
    k.puff(part, bone, mat, p, n, r, o);
  }
}

// ================================================================== species
const C = (r: number, g: number, b: number): RGB => [r, g, b];

function woolwyrm(k: Kit): Partial<Spec> {
  k.bone('body', null, [0, 0.78, -0.05]);
  k.bone('belly', 'body', [0, 0.5, -0.05]);
  k.bone('neck', 'body', [0, 1.0, 0.56]);
  k.bone('head', 'neck', [0, 1.2, 0.78]);
  k.bone('jaw', 'head', [0, 1.05, 0.84]);
  k.bone('earL', 'head', [0.22, 1.29, 0.8]); k.bone('earR', 'head', [-0.22, 1.29, 0.8]);
  k.bone('wingL1', 'body', [0.2, 1.3, -0.1]); k.bone('wingL2', 'wingL1', [0.5, 1.38, -0.12]);
  k.bone('wingR1', 'body', [-0.2, 1.3, -0.1]); k.bone('wingR2', 'wingR1', [-0.5, 1.38, -0.12]);
  for (const [n, z] of [['F', 0.34], ['B', -0.44]] as [string, number][]) {
    k.bone('leg' + n + 'L', 'body', [0.42, 0.44, z]); k.bone('foot' + n + 'L', 'leg' + n + 'L', [0.42, 0.18, z]);
    k.bone('leg' + n + 'R', 'body', [-0.42, 0.44, z]); k.bone('foot' + n + 'R', 'leg' + n + 'R', [-0.42, 0.18, z]);
  }
  k.bone('tail1', 'body', [0, 0.76, -0.8]); k.bone('tail2', 'tail1', [0, 0.66, -1.02]); k.bone('tail3', 'tail2', [0, 0.57, -1.22]);
  // fat wool body over a huge furnace belly
  const body = [[-0.86, 0.82, 0.22, 0.2], [-0.72, 0.8, 0.5, 0.42], [-0.44, 0.8, 0.7, 0.5], [-0.06, 0.82, 0.76, 0.52], [0.3, 0.84, 0.68, 0.48], [0.56, 0.88, 0.48, 0.38], [0.72, 0.92, 0.25, 0.22]];
  k.z('body', 'body', 'wool', body, { sides: 12 });
  k.z('belly', 'belly', 'belly', [[-0.62, 0.52, 0.3, 0.2], [-0.42, 0.48, 0.58, 0.35], [-0.06, 0.46, 0.64, 0.37], [0.3, 0.5, 0.56, 0.33], [0.52, 0.58, 0.34, 0.22]], { sides: 12, data: { z0: -0.6 } });
  lumps(k, 'tuft', 'body', 'wool', body, [
    [0, -0.52, 0.17], [0, -0.14, 0.18], [0, 0.22, 0.17], [0.3, -0.74, 0.14],
    [0.72, -0.56, 0.16], [0.75, -0.2, 0.18], [0.72, 0.16, 0.17], [0.68, 0.46, 0.15],
    [1.42, -0.42, 0.16], [1.45, 0.02, 0.17], [1.4, 0.34, 0.15],
  ].flatMap(([a, z, r]) => (a === 0 ? [[a, z, r]] : [[a, z, r], [-a, z, r]])), 0.35);
  // chest bib
  for (const [x, y, r] of [[0, 0.98, 0.16], [0.2, 0.92, 0.15], [-0.2, 0.92, 0.15], [0.32, 0.76, 0.13], [-0.32, 0.76, 0.13]]) k.puff('bib', 'body', 'wool', [x, y, 0.62], [x * 1.4, 0.3, 1], r);
  // stubby legs: woolly trousers + dark paws with claws
  for (const [n, z] of [['F', 0.34], ['B', -0.44]] as [string, number][]) {
    k.y('pants', 'leg' + n + 'L', 'wool', [[0.2, 0.42, z, 0.14, 0.14], [0.36, 0.42, z, 0.17, 0.17], [0.56, 0.42, z, 0.15, 0.15]], { mirror: true, sides: 8, ch: 0.5 });
    k.y('paw', 'foot' + n + 'L', 'skin', [[0, 0.42, z + 0.03, 0.13, 0.14], [0.08, 0.42, z + 0.02, 0.13, 0.135], [0.24, 0.42, z, 0.1, 0.1]], { mirror: true, sides: 8, ch: 0.5 });
    for (const dx of [-0.06, 0, 0.06]) k.spike('claw', 'foot' + n + 'L', 'claw', [0.42 + dx, 0.035, z + 0.14], [0, -0.15, 1], 0.06, 0.024, 0, { mirror: true });
  }
  // neck ruff, head, jaw, mouth
  k.spike('neck', 'neck', 'wool', [0, 0.86, 0.5], [0, 1, 0.8], 0.36, 0.3, 0.25, { sides: 10, caps: 'none' });
  k.z('head', 'head', 'face', [[0.6, 1.22, 0.18, 0.18], [0.7, 1.24, 0.25, 0.24], [0.86, 1.23, 0.27, 0.24], [1.0, 1.18, 0.22, 0.18], [1.12, 1.13, 0.18, 0.11], [1.18, 1.12, 0.14, 0.08]], { dens: 3 });
  k.z('jaw', 'jaw', 'face', [[0.8, 1.02, 0.17, 0.055], [1.08, 1.0, 0.14, 0.05], [1.14, 1.01, 0.1, 0.04]], { dens: 2.5 });
  k.z('mouth', 'head', 'mouth', [[0.84, 1.045, 0.15, 0.04], [1.1, 1.05, 0.12, 0.035]], { dens: 2, data: { glow: 1 } });
  k.z('mouthLo', 'jaw', 'mouth', [[0.84, 1.02, 0.14, 0.03], [1.08, 1.02, 0.11, 0.025]], { dens: 2, data: { glow: 1 } });
  k.z('tongue', 'jaw', 'tongue', [[0.9, 1.05, 0.08, 0.018], [1.07, 1.045, 0.06, 0.015]], { dens: 2 });
  k.spike('fang', 'jaw', 'teeth', [0.075, 1.03, 1.08], [0, 1, 0.1], 0.06, 0.02, 0, { mirror: true });
  // wool fringe, curled horns, floppy ears
  for (const [x, y, z, r] of [[0, 1.42, 0.8, 0.12], [0.11, 1.4, 0.86, 0.1], [-0.11, 1.4, 0.86, 0.1], [0, 1.4, 0.68, 0.11]]) k.puff('fringe', 'head', 'wool', [x, y, z], [x * 2, 1, 0.5], r);
  k.bent('horn', 'head', 'horn', [0.19, 1.36, 0.74], [1, 0.55, -0.55], 0.13, [0.35, -0.8, 0.45], 0.12, 0.05, 0.038, 0.01, { mirror: true });
  k.spike('ear', 'earL', 'ear', [0.2, 1.29, 0.8], [1, -0.5, 0.05], 0.22, 0.024, 0.016, { mirror: true }, 0.07);
  // tiny bat wings on the back
  k.x('spar', 'wingL1', 'claw', [[0.18, 1.3, -0.1, 0.03, 0.03], [0.5, 1.38, -0.12, 0.024, 0.024]], { mirror: true, sides: 6 });
  k.x('memb', 'wingL1', 'wing', [[0.2, 1.29, -0.21, 0.012, 0.11], [0.5, 1.36, -0.25, 0.01, 0.12]], { mirror: true, sides: 4, flat: true });
  k.x('spar', 'wingL2', 'claw', [[0.5, 1.38, -0.12, 0.022, 0.022], [0.74, 1.45, -0.17, 0.01, 0.01]], { mirror: true, sides: 6 });
  k.x('memb', 'wingL2', 'wing', [[0.5, 1.36, -0.26, 0.01, 0.12], [0.72, 1.43, -0.3, 0.008, 0.05]], { mirror: true, sides: 4, flat: true });
  // dragon tail with a wool pom-pom
  k.z('tail', 'tail1', 'scale', [[-1.03, 0.66, 0.1, 0.09], [-0.76, 0.76, 0.16, 0.15]], {}, 'none');
  k.z('tail', 'tail2', 'scale', [[-1.23, 0.57, 0.07, 0.065], [-1.0, 0.66, 0.1, 0.09]], {}, 'none');
  k.z('tail', 'tail3', 'scale', [[-1.34, 0.52, 0.045, 0.045], [-1.21, 0.57, 0.07, 0.065]], {}, 'none');
  k.puff('pom', 'tail3', 'wool', [0, 0.53, -1.3], [0, -0.1, -1], 0.12);
  // big googly eyes, pupils drifting toward the nose
  k.eye({ c: [0.17, 1.28, 0.98], n: [0.5, 0.22, 0.84], r: 0.085, style: 'derp', cross: 0.3, pupil: 0.36 });
  k.eye({ c: [-0.17, 1.28, 0.98], n: [-0.5, 0.22, 0.84], r: 0.085, style: 'derp', cross: 0.3, pupil: 0.36 });
  return {
    pal: { wool: C(240, 230, 210), face: C(92, 78, 104), skin: C(92, 78, 104), ear: C(110, 92, 122), belly: C(246, 194, 146), horn: C(232, 214, 168), claw: C(62, 52, 66), wing: C(178, 140, 200), mouth: C(118, 28, 46), tongue: C(232, 116, 136), teeth: C(250, 246, 236), scale: C(170, 138, 198), blush: C(214, 112, 136) },
    loco: 'quad', legs: [{ up: 'legFL', lo: 'footFL', ph: 0, front: true }, { up: 'legBL', lo: 'footBL', ph: 0.06 }, { up: 'legFR', lo: 'footFR', ph: 0.5, front: true }, { up: 'legBR', lo: 'footBR', ph: 0.56 }],
    height: 1.5, radius: 0.85, size: 1.2, walk: 1.0, run: 2.6, stride: 0.55, bob: 0.05, roll: 0.09, amp: 0.55,
    pivot: 0.78, koRoll: 1.5, koDrop: 0.04, sleepDrop: 0.12, attack: 'bite',
    special: { dur: 2.3, ev: [[1.0, 'release']], alias: 'belch' }, outline: 0.014, mouth: { bone: 'head', p: [0, 1.06, 1.2] },
  };
}

function crabbit(k: Kit): Partial<Spec> {
  k.bone('body', null, [0, 0.27, 0]);
  k.bone('head', 'body', [0, 0.38, 0.18]);
  k.bone('earL', 'head', [0.06, 0.5, 0.2]); k.bone('earL2', 'earL', [0.1, 0.68, 0.17]);
  k.bone('earR', 'head', [-0.06, 0.5, 0.2]); k.bone('earR2', 'earR', [-0.1, 0.68, 0.17]);
  k.bone('armL', 'body', [0.2, 0.25, 0.16]); k.bone('clawL', 'armL', [0.3, 0.27, 0.34]); k.bone('pinL', 'clawL', [0.3, 0.24, 0.38]);
  k.bone('armR', 'body', [-0.2, 0.25, 0.16]); k.bone('clawR', 'armR', [-0.3, 0.27, 0.34]); k.bone('pinR', 'clawR', [-0.3, 0.24, 0.38]);
  k.bone('legFL', 'body', [0.22, 0.24, 0.05]); k.bone('legBL', 'body', [0.22, 0.24, -0.12]);
  k.bone('legFR', 'body', [-0.22, 0.24, 0.05]); k.bone('legBR', 'body', [-0.22, 0.24, -0.12]);
  const shell = [[-0.23, 0.27, 0.12, 0.08], [-0.16, 0.28, 0.27, 0.14], [0.02, 0.29, 0.31, 0.16], [0.14, 0.28, 0.25, 0.13], [0.2, 0.27, 0.12, 0.08]];
  k.z('shell', 'body', 'shell', shell, { sides: 10 });
  for (const z of [-0.08, 0.08]) k.spike('nub', 'body', 'shell', [0.29, 0.3, z], [1, 0.25, 0], 0.07, 0.03, 0, { mirror: true });
  k.ball('head', 'head', 'fur', [0, 0.42, 0.24], [0.12, 0.11, 0.12], { dens: 3 });
  k.ball('muzzle', 'head', 'fur', [0, 0.38, 0.33], [0.075, 0.055, 0.05], { dens: 3, data: { col: [246, 238, 228] } });
  k.spike('nose', 'head', 'nose', [0, 0.4, 0.37], [0, -0.1, 1], 0.025, 0.022, 0.006);
  k.spike('ear', 'earL', 'fur', [0.06, 0.5, 0.2], [0.25, 1, -0.15], 0.19, 0.04, 0.045, { data: { ear: 1 } }, 0.016);
  k.spike('ear', 'earL2', 'fur', [0.1, 0.68, 0.17], [0.2, 1, -0.3], 0.16, 0.045, 0.012, { data: { ear: 1 } }, 0.016);
  k.spike('arm', 'armL', 'shell', [0.18, 0.25, 0.14], [0.45, 0.1, 1], 0.21, 0.035, 0.03, { mirror: true });
  k.ball('palm', 'clawL', 'shell', [0.3, 0.27, 0.34], [0.075, 0.07, 0.09], { mirror: true });
  k.spike('pincer', 'clawL', 'shell', [0.3, 0.29, 0.4], [0.05, 0.12, 1], 0.17, 0.06, 0.01, { mirror: true, data: { tip: 1 } }, 0.04);
  k.spike('pincer', 'pinL', 'shell', [0.3, 0.24, 0.39], [0.05, -0.15, 1], 0.13, 0.035, 0.008, { mirror: true, data: { tip: 1 } });
  for (const [n, z, dz] of [['legFL', 0.05, 0.25], ['legBL', -0.12, -0.3]] as [string, number, number][]) k.bent('leg', n, 'shell', [0.22, 0.25, z], [1, 0.5, dz], 0.14, [0.35, -1, dz * 0.4], 0.27, 0.026, 0.02, 0.004, { mirror: true });
  k.ball('tail', 'body', 'fur', [0, 0.32, -0.24], [0.07, 0.07, 0.07], { data: { col: [248, 244, 238] } });
  k.eye({ c: [0.068, 0.45, 0.33], n: [0.45, 0.12, 0.88], r: 0.042, style: 'bead' });
  k.eye({ c: [-0.068, 0.45, 0.33], n: [-0.45, 0.12, 0.88], r: 0.042, style: 'bead' });
  return {
    pal: { shell: C(216, 94, 58), fur: C(226, 214, 200), nose: C(236, 138, 150), pink: C(240, 164, 172), tipc: C(70, 34, 36), spot: C(250, 214, 170) },
    loco: 'hop', legs: [{ up: 'legFL', ph: 0 }, { up: 'legBL', ph: 0.5 }, { up: 'legFR', ph: 0.5 }, { up: 'legBR', ph: 0 }],
    height: 0.75, radius: 0.4, size: 0.5, walk: 1.3, run: 3.2, stride: 0.5, bob: 0.16, roll: 0.05, amp: 0.35,
    pivot: 0.27, koRoll: 3.0, koDrop: -0.08, sleepDrop: 0.08, attack: 'snip',
    special: { dur: 1.3, ev: [[0.45, 'hit'], [0.75, 'hit'], [1.05, 'hit']], alias: 'snip' }, outline: 0.008, mouth: { bone: 'head', p: [0, 0.37, 0.36] },
  };
}

function bellowhog(k: Kit): Partial<Spec> {
  k.bone('body', null, [0, 0.74, -0.1]);
  k.bone('chest', 'body', [0, 0.78, 0.3]);
  k.bone('neck', 'body', [0, 0.82, 0.6]);
  k.bone('head', 'neck', [0, 0.8, 0.8]);
  k.bone('snout', 'head', [0, 0.72, 0.98]);
  k.bone('jaw', 'head', [0, 0.64, 0.86]);
  k.bone('earL', 'head', [0.17, 0.98, 0.8]); k.bone('earR', 'head', [-0.17, 0.98, 0.8]);
  for (const [n, z] of [['F', 0.42], ['B', -0.52]] as [string, number][]) {
    k.bone('leg' + n + 'L', 'body', [0.3, 0.52, z]); k.bone('foot' + n + 'L', 'leg' + n + 'L', [0.3, 0.24, z]);
    k.bone('leg' + n + 'R', 'body', [-0.3, 0.52, z]); k.bone('foot' + n + 'R', 'leg' + n + 'R', [-0.3, 0.24, z]);
  }
  k.bone('tail1', 'body', [0, 0.88, -0.84]); k.bone('tail2', 'tail1', [0, 0.95, -0.94]);
  const rear = [[-0.86, 0.84, 0.2, 0.2], [-0.72, 0.8, 0.36, 0.34], [-0.32, 0.76, 0.42, 0.38], [0.0, 0.78, 0.45, 0.4]];
  k.z('rear', 'body', 'hide', rear, { sides: 10 }, 'bot');
  const barrel = [[-0.06, 0.78, 0.44, 0.4], [0.22, 0.78, 0.55, 0.48], [0.48, 0.8, 0.5, 0.45], [0.66, 0.82, 0.32, 0.3]];
  k.z('barrel', 'chest', 'hide', barrel, { sides: 10 }, 'top');
  // bristle mane down the spine
  for (let i = 0; i < 8; i++) {
    const z = -0.62 + i * 0.16, st = z < 0 ? rear : barrel, [cy, , hy] = at(st, z);
    k.spike('bristle', z < 0 ? 'body' : 'chest', 'bristle', [0, cy + hy - 0.03, z], [0, 1, -0.55], 0.13 + 0.06 * Math.sin(i * 1.7), 0.06, 0, { sides: 4 }, 0.018);
  }
  k.z('head', 'head', 'hide', [[0.62, 0.84, 0.22, 0.22], [0.78, 0.82, 0.29, 0.26], [0.94, 0.76, 0.23, 0.2], [1.0, 0.73, 0.18, 0.15]], { dens: 2.5 });
  // accordion bellows snout + nose plate + brass ring
  const pl = [[0.96, 0.14, 0.12], [1.02, 0.17, 0.15], [1.08, 0.12, 0.1], [1.14, 0.17, 0.15], [1.2, 0.12, 0.1], [1.26, 0.16, 0.14]];
  for (let i = 0; i < pl.length - 1; i++) k.add('pleat', 'snout', 'bellows', pl[i][0], pl[i + 1][0], [0, -0.72, pl[i][1], pl[i][2]], [0, -0.72, pl[i + 1][1], pl[i + 1][2]], { sides: 10, caps: 'none', flat: true, dens: 2, data: { pl: i & 1 }, rot: { p: O3, e: RX } });
  k.z('nose', 'snout', 'nose', [[1.26, 0.72, 0.16, 0.14], [1.31, 0.72, 0.14, 0.12]], { dens: 3 });
  k.x('ring', 'snout', 'brass', [[-0.045, 0.6, 1.3, 0.014, 0.014], [0.045, 0.6, 1.3, 0.014, 0.014]], { sides: 6 });
  k.y('ring', 'snout', 'brass', [[0.6, 0.045, 1.3, 0.014, 0.014], [0.67, 0.045, 1.3, 0.014, 0.014]], { sides: 6, mirror: true });
  k.z('jaw', 'jaw', 'hide', [[0.82, 0.63, 0.17, 0.06], [1.0, 0.61, 0.13, 0.05]], { dens: 2 });
  k.spike('tusk', 'jaw', 'tusk', [0.12, 0.63, 0.98], [0.35, 1, 0.35], 0.15, 0.03, 0.004, { mirror: true });
  k.spike('ear', 'earL', 'hide', [0.16, 0.98, 0.8], [0.6, 0.7, -0.2], 0.17, 0.02, 0.008, { mirror: true, data: { ear: 1 } }, 0.07);
  for (const [n, z] of [['F', 0.42], ['B', -0.52]] as [string, number][]) {
    k.y('thigh', 'leg' + n + 'L', 'hide', [[0.24, 0.3, z, 0.1, 0.11], [0.58, 0.3, z, 0.14, 0.15]], { mirror: true, sides: 8, ch: 0.5 });
    k.y('shank', 'foot' + n + 'L', 'hide', [[0.08, 0.3, z + 0.01, 0.08, 0.09], [0.28, 0.3, z, 0.095, 0.1]], { mirror: true, sides: 8, ch: 0.5 }, 'top');
    k.y('hoof', 'foot' + n + 'L', 'hoof', [[0, 0.3, z + 0.02, 0.095, 0.11], [0.09, 0.3, z + 0.01, 0.085, 0.095]], { mirror: true, sides: 8, ch: 0.4 });
  }
  k.spike('tail', 'tail1', 'hide', [0, 0.88, -0.84], [0, 0.5, -1], 0.12, 0.03, 0.025);
  k.spike('tail', 'tail2', 'hide', [0, 0.94, -0.95], [0, 1, 0.5], 0.1, 0.025, 0.01);
  k.eye({ c: [0.15, 0.9, 0.92], n: [0.55, 0.3, 0.78], r: 0.042, style: 'bead' });
  k.eye({ c: [-0.15, 0.9, 0.92], n: [-0.55, 0.3, 0.78], r: 0.042, style: 'bead' });
  return {
    pal: { hide: C(176, 116, 100), mud: C(112, 80, 58), bristle: C(70, 50, 46), bellows: C(132, 88, 54), nose: C(204, 136, 136), tusk: C(242, 234, 212), hoof: C(58, 46, 42), brass: C(220, 172, 70) },
    loco: 'quad', legs: [{ up: 'legFL', lo: 'footFL', ph: 0, front: true }, { up: 'legBR', lo: 'footBR', ph: 0 }, { up: 'legFR', lo: 'footFR', ph: 0.5, front: true }, { up: 'legBL', lo: 'footBL', ph: 0.5 }],
    height: 1.25, radius: 0.75, size: 1.1, walk: 1.2, run: 3.4, stride: 0.75, bob: 0.035, roll: 0.04, amp: 0.5,
    pivot: 0.76, koRoll: 1.5, koDrop: 0.24, sleepDrop: 0.16, attack: 'butt',
    special: { dur: 1.7, ev: [[0.8, 'release']], alias: 'bellow' }, outline: 0.014, mouth: { bone: 'snout', p: [0, 0.72, 1.33] },
  };
}

function lanternray(k: Kit): Partial<Spec> {
  const h = 1.75;
  k.bone('body', null, [0, h, 0]);
  k.bone('wingL1', 'body', [0.26, h, 0.02]); k.bone('wingL2', 'wingL1', [0.72, h, -0.08]);
  k.bone('wingR1', 'body', [-0.26, h, 0.02]); k.bone('wingR2', 'wingR1', [-0.72, h, -0.08]);
  k.bone('finL', 'body', [0.14, h, 0.42]); k.bone('finR', 'body', [-0.14, h, 0.42]);
  k.bone('tail1', 'body', [0, h, -0.4]); k.bone('tail2', 'tail1', [0, h, -0.74]); k.bone('tail3', 'tail2', [0, h, -1.04]);
  k.z('body', 'body', 'ray', [[-0.44, h, 0.12, 0.05], [-0.2, h + 0.01, 0.28, 0.1], [0.1, h + 0.02, 0.33, 0.12], [0.34, h + 0.01, 0.25, 0.09], [0.46, h, 0.16, 0.055]], { sides: 10, dens: 1.6 });
  k.x('wing', 'wingL1', 'ray', [[0.2, h + 0.01, 0.0, 0.085, 0.36], [0.5, h + 0.01, -0.05, 0.05, 0.27], [0.74, h, -0.09, 0.03, 0.17]], { mirror: true, sides: 8, ch: 0.6 }, 'top');
  k.x('wing', 'wingL2', 'ray', [[0.72, h, -0.09, 0.03, 0.17], [1.0, h, -0.17, 0.018, 0.09], [1.16, h, -0.24, 0.008, 0.03]], { mirror: true, sides: 8, ch: 0.6 }, 'top');
  k.spike('fin', 'finL', 'ray', [0.14, h, 0.4], [0.25, -0.15, 1], 0.22, 0.016, 0.012, { mirror: true }, 0.05);
  k.z('tail', 'tail1', 'ray', [[-0.76, h, 0.03, 0.03], [-0.38, h, 0.07, 0.05]], {}, 'none');
  k.z('tail', 'tail2', 'ray', [[-1.06, h, 0.018, 0.018], [-0.74, h, 0.03, 0.03]], {}, 'none');
  k.z('tail', 'tail3', 'ray', [[-1.3, h, 0.006, 0.006], [-1.04, h, 0.018, 0.018]], {}, 'none');
  k.ball('lure', 'tail3', 'lure', [0, h, -1.31], [0.035, 0.035, 0.035]);
  k.eye({ c: [0.2, h + 0.06, 0.36], n: [0.72, 0.42, 0.55], r: 0.042, style: 'bead' });
  k.eye({ c: [-0.2, h + 0.06, 0.36], n: [-0.72, 0.42, 0.55], r: 0.042, style: 'bead' });
  return {
    pal: { ray: C(48, 62, 118), edge: C(74, 150, 172), spot: C(170, 236, 255), glow: C(255, 236, 168), lure: C(255, 240, 180) },
    loco: 'fly', legs: [], height: 2.0, radius: 1.15, size: 1.1, walk: 1.4, run: 4.0, stride: 1.2, bob: 0.07, roll: 0.06, amp: 0.45,
    hover: 0, pivot: h, koRoll: 0.35, koDrop: h - 0.1, sleepDrop: h - 0.12, attack: 'slam',
    special: { dur: 1.2, ev: [[0.35, 'release']], alias: 'flash_belly' }, outline: 0.012, mouth: { bone: 'body', p: [0, h - 0.02, 0.48] }, glowS: 1.5,
  };
}

function barnacow(k: Kit): Partial<Spec> {
  k.bone('body', null, [0, 0.98, -0.1]);
  k.bone('neck', 'body', [0, 1.12, 0.74]);
  k.bone('head', 'neck', [0, 1.1, 0.98]);
  k.bone('jaw', 'head', [0, 0.92, 1.06]);
  k.bone('earL', 'head', [0.2, 1.2, 0.95]); k.bone('earR', 'head', [-0.2, 1.2, 0.95]);
  for (const [n, z] of [['F', 0.55], ['B', -0.64]] as [string, number][]) {
    k.bone('leg' + n + 'L', 'body', [0.33, 0.74, z]); k.bone('foot' + n + 'L', 'leg' + n + 'L', [0.33, 0.36, z]);
    k.bone('leg' + n + 'R', 'body', [-0.33, 0.74, z]); k.bone('foot' + n + 'R', 'leg' + n + 'R', [-0.33, 0.36, z]);
  }
  k.bone('tail1', 'body', [0, 1.22, -1.0]); k.bone('tail2', 'tail1', [0, 0.86, -1.1]);
  const body = [[-1.02, 1.02, 0.26, 0.26], [-0.9, 1.0, 0.45, 0.43], [-0.42, 0.98, 0.51, 0.47], [0.2, 1.0, 0.53, 0.48], [0.62, 1.04, 0.45, 0.43], [0.8, 1.08, 0.27, 0.29]];
  k.z('body', 'body', 'hide', body, { sides: 8, ch: 0.5 });
  lumps(k, 'barnacle', 'body', 'barnacle', body, [
    [0.1, -0.7, 0.08], [-0.2, -0.45, 0.1], [0.25, -0.2, 0.09], [-0.05, 0.05, 0.08], [0.3, 0.32, 0.07], [-0.3, 0.5, 0.08],
    [0.9, -0.6, 0.08], [1.1, -0.3, 0.07], [0.95, 0.1, 0.09], [-1.0, -0.5, 0.09], [-0.85, -0.1, 0.07], [-1.15, 0.25, 0.08], [1.25, 0.45, 0.06], [-0.6, -0.85, 0.07],
  ], 0.5, { sides: 6, data: { holes: 1 } });
  for (const [x, z] of [[0.5, -0.3], [-0.52, 0.12], [0.47, 0.35]]) k.spike('kelp', 'body', 'kelp', [x, 0.72, z], [x > 0 ? 0.25 : -0.25, -1, 0.05], 0.3, 0.008, 0.004, {}, 0.035);
  k.spike('neck', 'neck', 'hide', [0, 0.98, 0.64], [0, 0.55, 1], 0.32, 0.26, 0.22, { sides: 8, ch: 0.5, caps: 'none' });
  k.z('head', 'head', 'hide', [[0.84, 1.13, 0.2, 0.22], [0.98, 1.13, 0.24, 0.25], [1.12, 1.04, 0.21, 0.2], [1.26, 0.98, 0.19, 0.15], [1.3, 0.97, 0.16, 0.12]], { sides: 8, ch: 0.45, dens: 2.5 });
  k.z('jaw', 'jaw', 'hide', [[0.98, 0.88, 0.15, 0.05], [1.24, 0.86, 0.14, 0.05]], { sides: 8, ch: 0.45, dens: 2 });
  k.bent('horn', 'head', 'horn', [0.15, 1.3, 0.95], [1, 0.5, 0.1], 0.13, [0.25, 1, 0.3], 0.11, 0.045, 0.032, 0.006, { mirror: true });
  k.spike('ear', 'earL', 'hide', [0.2, 1.19, 0.95], [1, -0.25, -0.1], 0.17, 0.022, 0.016, { mirror: true, data: { ear: 1 } }, 0.065);
  for (const [n, z] of [['F', 0.55], ['B', -0.64]] as [string, number][]) {
    k.y('thigh', 'leg' + n + 'L', 'hide', [[0.38, 0.33, z, 0.12, 0.12], [0.82, 0.33, z, 0.16, 0.17]], { mirror: true, sides: 8, ch: 0.5 });
    k.y('shank', 'foot' + n + 'L', 'hide', [[0.1, 0.33, z + 0.01, 0.1, 0.1], [0.42, 0.33, z, 0.11, 0.11]], { mirror: true, sides: 8, ch: 0.5 }, 'top');
    k.y('hoof', 'foot' + n + 'L', 'hoof', [[0, 0.33, z + 0.02, 0.115, 0.125], [0.11, 0.33, z + 0.01, 0.105, 0.115]], { mirror: true, sides: 8, ch: 0.4 });
  }
  k.spike('tail', 'tail1', 'hide', [0, 1.22, -1.0], [0, -1, -0.25], 0.36, 0.035, 0.025);
  k.spike('fluke', 'tail2', 'fin', [0, 0.86, -1.09], [0, -1, -0.12], 0.2, 0.025, 0.13, {}, 0.012);
  k.eye({ c: [0.2, 1.17, 1.08], n: [0.78, 0.15, 0.6], r: 0.052, style: 'calm' });
  k.eye({ c: [-0.2, 1.17, 1.08], n: [-0.78, 0.15, 0.6], r: 0.052, style: 'calm' });
  return {
    pal: { hide: C(124, 160, 182), patch: C(232, 238, 234), muzzle: C(220, 164, 170), barnacle: C(218, 212, 196), hole: C(54, 50, 60), horn: C(224, 212, 184), hoof: C(52, 58, 72), kelp: C(70, 134, 72), fin: C(98, 142, 176) },
    loco: 'quad', legs: [{ up: 'legFL', lo: 'footFL', ph: 0, front: true }, { up: 'legBR', lo: 'footBR', ph: 0 }, { up: 'legFR', lo: 'footFR', ph: 0.5, front: true }, { up: 'legBL', lo: 'footBL', ph: 0.5 }],
    height: 1.5, radius: 0.95, size: 1.4, walk: 1.1, run: 3.0, stride: 0.9, bob: 0.03, roll: 0.035, amp: 0.42,
    pivot: 1.0, koRoll: 1.5, koDrop: 0.46, sleepDrop: 0.3, attack: 'butt',
    special: { dur: 1.3, ev: [[0.62, 'hit']], alias: 'bash' }, outline: 0.016, mouth: { bone: 'head', p: [0, 0.95, 1.32] },
  };
}

function gulliath(k: Kit): Partial<Spec> {
  k.bone('body', null, [0, 0.92, 0]);
  k.bone('neck', 'body', [0, 1.16, 0.28]);
  k.bone('head', 'neck', [0, 1.4, 0.38]);
  k.bone('jaw', 'head', [0, 1.37, 0.52]);
  k.bone('wingL1', 'body', [0.24, 1.1, 0.06]); k.bone('wingL2', 'wingL1', [0.76, 1.1, 0.02]);
  k.bone('wingR1', 'body', [-0.24, 1.1, 0.06]); k.bone('wingR2', 'wingR1', [-0.76, 1.1, 0.02]);
  k.bone('legL', 'body', [0.14, 0.66, -0.02]); k.bone('footL', 'legL', [0.14, 0.12, 0]);
  k.bone('legR', 'body', [-0.14, 0.66, -0.02]); k.bone('footR', 'legR', [-0.14, 0.12, 0]);
  k.bone('tail1', 'body', [0, 0.94, -0.46]);
  k.z('body', 'body', 'feather', [[-0.62, 1.0, 0.05, 0.04], [-0.42, 0.95, 0.2, 0.17], [-0.1, 0.91, 0.31, 0.29], [0.15, 0.96, 0.31, 0.31], [0.32, 1.07, 0.23, 0.25], [0.42, 1.17, 0.12, 0.14]], { sides: 10 });
  k.spike('neck', 'neck', 'feather', [0, 1.1, 0.3], [0, 1, 0.3], 0.3, 0.16, 0.13, { sides: 10, caps: 'none' });
  k.ball('head', 'head', 'feather', [0, 1.47, 0.43], [0.15, 0.14, 0.17], { dens: 3 });
  k.z('beak', 'head', 'beak', [[0.54, 1.44, 0.065, 0.05], [0.78, 1.42, 0.04, 0.032], [0.86, 1.39, 0.026, 0.03]], { sides: 8, dens: 2 });
  k.spike('hook', 'head', 'beak', [0, 1.4, 0.85], [0, -1, 0.7], 0.06, 0.024, 0.004);
  k.z('beakLo', 'jaw', 'beak', [[0.54, 1.37, 0.055, 0.025], [0.83, 1.37, 0.028, 0.016]], { sides: 8, dens: 2, data: { spot: 1 } });
  k.x('wing', 'wingL1', 'wingG', [[0.22, 1.12, 0.0, 0.07, 0.25], [0.76, 1.12, -0.05, 0.05, 0.23]], { mirror: true }, 'none');
  k.x('wing', 'wingL2', 'wingG', [[0.76, 1.12, -0.05, 0.05, 0.23], [1.18, 1.12, -0.12, 0.03, 0.15], [1.36, 1.12, -0.17, 0.01, 0.05]], { mirror: true }, 'top');
  k.z('tail', 'tail1', 'feather', [[-0.78, 0.95, 0.16, 0.025], [-0.48, 0.95, 0.12, 0.045]], { sides: 8, ch: 0.4, data: { tail: 1 } });
  k.spike('thigh', 'legL', 'legs', [0.14, 0.4, -0.02], [0, 1, 0], 0.3, 0.05, 0.07, { mirror: true });
  k.spike('shin', 'legL', 'legs', [0.14, 0.1, 0.0], [0, 1, -0.05], 0.32, 0.026, 0.032, { mirror: true });
  k.z('foot', 'footL', 'legs', [[-0.04, 0.02, 0.03, 0.02, 0.14], [0.2, 0.015, 0.11, 0.01, 0.14]], { sides: 4, mirror: true });
  k.eye({ c: [0.125, 1.51, 0.53], n: [0.72, 0.2, 0.66], r: 0.038, style: 'mean' });
  k.eye({ c: [-0.125, 1.51, 0.53], n: [-0.72, 0.2, 0.66], r: 0.038, style: 'mean' });
  return {
    pal: { feather: C(246, 246, 242), wingG: C(150, 162, 180), tip: C(38, 38, 48), beak: C(248, 202, 62), spot: C(222, 52, 42), legs: C(238, 152, 102), iris: C(244, 222, 96) },
    loco: 'waddle', legs: [{ up: 'legL', lo: 'footL', ph: 0 }, { up: 'legR', lo: 'footR', ph: 0.5 }],
    height: 1.62, radius: 0.7, size: 1.0, walk: 1.0, run: 2.6, stride: 0.55, bob: 0.04, roll: 0.16, amp: 0.45,
    hover: 1.3, pivot: 0.92, koRoll: 1.45, koDrop: 0.6, sleepDrop: 0.36, attack: 'peck',
    special: { dur: 2.1, ev: [[1.5, 'hit']], alias: 'dive' }, outline: 0.012, mouth: { bone: 'head', p: [0, 1.4, 0.86] },
  };
}

function puffgrouse(k: Kit): Partial<Spec> {
  k.bone('body', null, [0, 0.27, 0]);
  k.bone('puff', 'body', [0, 0.27, 0]);
  k.bone('head', 'body', [0, 0.42, 0.1]);
  k.bone('wingL', 'body', [0.16, 0.32, 0.02]); k.bone('wingR', 'body', [-0.16, 0.32, 0.02]);
  k.bone('legL', 'body', [0.07, 0.15, 0]); k.bone('legR', 'body', [-0.07, 0.15, 0]);
  k.bone('tail1', 'body', [0, 0.32, -0.16]);
  k.ball('body', 'puff', 'plume', [0, 0.28, 0], [0.18, 0.16, 0.2], { dens: 1.5 });
  k.ball('head', 'head', 'plume', [0, 0.45, 0.12], [0.1, 0.095, 0.1], { dens: 3 });
  k.spike('beak', 'head', 'beak', [0, 0.44, 0.21], [0, -0.25, 1], 0.055, 0.026, 0.004);
  for (const [x, d] of [[0, 0], [0.03, 0.3], [-0.03, -0.3]]) k.spike('crest', 'head', 'plumeDk', [x, 0.53, 0.1], [d, 1, -0.6], 0.1, 0.018, 0.004, {}, 0.01);
  k.spike('wing', 'wingL', 'plumeDk', [0.16, 0.33, 0.06], [0.15, -0.12, -1], 0.19, 0.022, 0.012, { mirror: true }, 0.075);
  k.spike('leg', 'legL', 'legs', [0.07, 0.02, 0], [0, 1, 0], 0.15, 0.014, 0.018, { mirror: true });
  for (const d of [-0.5, 0, 0.5]) k.spike('toe', 'legL', 'legs', [0.07, 0.015, 0], [d, -0.1, 1], 0.06, 0.01, 0.003, { mirror: true });
  k.spike('tail', 'tail1', 'plumeDk', [0, 0.32, -0.15], [0, 0.6, -1], 0.15, 0.03, 0.09, {}, 0.012);
  k.eye({ c: [0.068, 0.48, 0.19], n: [0.62, 0.2, 0.76], r: 0.03, style: 'bead' });
  k.eye({ c: [-0.068, 0.48, 0.19], n: [-0.62, 0.2, 0.76], r: 0.03, style: 'bead' });
  return {
    pal: { plume: C(178, 132, 88), plumeDk: C(112, 80, 54), belly: C(238, 216, 180), beak: C(78, 64, 52), wattle: C(232, 72, 52), legs: C(204, 162, 112) },
    loco: 'hop', legs: [{ up: 'legL', ph: 0 }, { up: 'legR', ph: 0.5 }],
    height: 0.58, radius: 0.28, size: 0.45, walk: 1.2, run: 3.6, stride: 0.4, bob: 0.1, roll: 0.08, amp: 0.4,
    pivot: 0.27, koRoll: 1.5, koDrop: 0.08, sleepDrop: 0.08, attack: 'peck',
    special: { dur: 3.4, ev: [[0.2, 'inflate'], [2.9, 'release']], alias: 'inflate' }, outline: 0.007, mouth: { bone: 'head', p: [0, 0.44, 0.25] },
  };
}

function snapjaw(k: Kit): Partial<Spec> {
  k.bone('sp1', null, [0, 0.14, 0.1]);
  k.bone('head', 'sp1', [0, 0.44, 0.38]);
  k.bone('jaw', 'head', [0, 0.38, 0.36]);
  k.bone('sp2', 'sp1', [0, 0.12, -0.15]); k.bone('sp3', 'sp2', [0, 0.1, -0.5]); k.bone('sp4', 'sp3', [0, 0.1, -0.85]); k.bone('sp5', 'sp4', [0, 0.1, -1.15]);
  k.bone('finL', 'sp1', [0.1, 0.18, 0.1]); k.bone('finR', 'sp1', [-0.1, 0.18, 0.1]);
  k.spike('neck', 'sp1', 'eel', [0, 0.1, -0.16], [0, 0.62, 1], 0.6, 0.1, 0.12, { sides: 10, caps: 'none' });
  k.z('body', 'sp2', 'eel', [[-0.52, 0.1, 0.09, 0.11], [-0.14, 0.12, 0.1, 0.12]], {}, 'none');
  k.z('body', 'sp3', 'eel', [[-0.87, 0.1, 0.075, 0.1], [-0.5, 0.1, 0.09, 0.11]], {}, 'none');
  k.z('body', 'sp4', 'eel', [[-1.17, 0.1, 0.05, 0.08], [-0.85, 0.1, 0.075, 0.1]], {}, 'none');
  k.z('body', 'sp5', 'eel', [[-1.46, 0.1, 0.012, 0.05], [-1.15, 0.1, 0.05, 0.08]], {}, 'bot');
  k.z('tailfin', 'sp5', 'fin', [[-1.56, 0.13, 0.008, 0.1], [-1.2, 0.14, 0.008, 0.035]], { sides: 4 });
  for (const [b, z0, z1, y] of [['sp2', -0.5, -0.16, 0.23], ['sp3', -0.85, -0.52, 0.2], ['sp4', -1.13, -0.86, 0.18]] as [string, number, number, number][]) k.z('dorsal', b, 'fin', [[z0, y, 0.008, 0.01], [(z0 + z1) / 2, y + 0.03, 0.008, 0.045], [z1, y, 0.008, 0.01]], { sides: 4 });
  // head = upper jaw; huge lower jaw; mouth lining; teeth
  k.z('head', 'head', 'eel', [[0.24, 0.47, 0.12, 0.12], [0.42, 0.5, 0.17, 0.14], [0.64, 0.48, 0.16, 0.1], [0.82, 0.45, 0.1, 0.06]], { dens: 2.5 });
  k.z('jaw', 'jaw', 'eelBelly', [[0.3, 0.33, 0.14, 0.06], [0.58, 0.32, 0.16, 0.055], [0.8, 0.35, 0.09, 0.035]], { dens: 2 });
  k.z('mouth', 'head', 'mouth', [[0.32, 0.39, 0.13, 0.04], [0.76, 0.41, 0.09, 0.02]], { dens: 2 });
  k.z('mouthLo', 'jaw', 'mouth', [[0.32, 0.36, 0.13, 0.03], [0.76, 0.37, 0.08, 0.02]], { dens: 2 });
  for (let i = 0; i < 5; i++) {
    const z = 0.42 + i * 0.075, x = 0.13 - i * 0.013;
    k.spike('tooth', 'head', 'teeth', [x, 0.4, z], [0, -1, 0.1], 0.065 - i * 0.004, 0.016, 0, { mirror: true, sides: 4 });
    k.spike('tooth', 'jaw', 'teeth', [x - 0.004, 0.36, z + 0.035], [0, 1, 0.1], 0.055 - i * 0.004, 0.014, 0, { mirror: true, sides: 4 });
  }
  k.spike('crest', 'head', 'fin', [0, 0.6, 0.48], [0, 0.35, -1], 0.32, 0.008, 0.004, {}, 0.07);
  k.spike('pec', 'finL', 'fin', [0.1, 0.18, 0.1], [1, -0.3, -0.5], 0.14, 0.008, 0.006, { mirror: true }, 0.055);
  k.eye({ c: [0.125, 0.58, 0.55], n: [0.62, 0.62, 0.48], r: 0.036, style: 'mean' });
  k.eye({ c: [-0.125, 0.58, 0.55], n: [-0.62, 0.62, 0.48], r: 0.036, style: 'mean' });
  return {
    pal: { eel: C(58, 112, 94), eelBelly: C(216, 202, 122), spot: C(176, 206, 96), mouth: C(150, 40, 62), teeth: C(250, 248, 236), fin: C(206, 96, 62), iris: C(250, 196, 70) },
    loco: 'slither', legs: [], height: 0.72, radius: 0.6, size: 0.8, walk: 1.0, run: 2.8, stride: 0.9, bob: 0, roll: 0, amp: 0.4,
    pivot: 0.12, koRoll: 2.7, koDrop: -0.02, sleepDrop: 0.2, attack: 'bite',
    special: { dur: 1.5, ev: [[0.95, 'hit']], alias: 'unhinge' }, outline: 0.009, mouth: { bone: 'head', p: [0, 0.38, 0.8] },
  };
}

const BUILDERS: Record<CreatureId, (k: Kit) => Partial<Spec>> = { woolwyrm, crabbit, bellowhog, lanternray, barnacow, gulliath, puffgrouse, snapjaw };

// ================================================================== painter
interface EyeData { idx: Int32Array; cols: Record<EyeState, Uint8Array> }
const EYE_STATES: EyeState[] = ['open', 'blink', 'happy', 'angry', 'ko', 'wide', 'sleep'];
const INK: RGB = [30, 20, 30];

function texel(sp: Spec, c: Tx, o: number[]) {
  const pal = sp.pal, d = c.s.data || {};
  let col: RGB = d.col ?? pal[c.mat] ?? [200, 0, 200];
  let k = 1 + 0.1 * c.ny + 0.04 * c.nz + (vnoise(c.x * 40, c.y * 40 + c.z * 23, 3) - 0.5) * 0.06;
  c.glow = 0;
  switch (c.mat) {
    case 'wool': {
      const n1 = vnoise(c.x * 16 + 1, c.y * 16 + c.z * 11, 5), n2 = vnoise(c.x * 40, c.y * 40 - c.z * 31, 9);
      k *= 0.93 + n1 * 0.12;
      if (n2 > 0.68) col = darken(col, 0.14); else if (n2 < 0.22) k *= 1.05;
      break;
    }
    case 'belly': {
      // furnace belly: scutes across the length; their seams glow when the belly fires up
      const q = (c.z - (d.z0 ?? 0)) / 0.11, f = q - Math.floor(q);
      if (f < 0.17 && c.ny < 0.55) { col = mix(col, [150, 70, 60], 0.6); c.glow = -0.9; } else k *= 0.98 + f * 0.06;
      break;
    }
    case 'mouth': if (d.glow) c.glow = -1; k = 0.92; break;
    case 'horn': case 'tusk': { if (Math.floor((c.x * 0.5 + c.y + c.z * 0.5) * 55) % 3 === 0) col = darken(col, 0.16); break; }
    case 'wing': { if (Math.abs(Math.sin((c.x * 10 + c.z * 3) * Math.PI)) < 0.16) col = darken(col, 0.28); break; }
    case 'face': {
      // nostrils on the muzzle cap, pink cheeks under the eyes
      if (c.kind === 'top' && c.z > 1.1 && Math.hypot(Math.abs(c.x) - 0.055, (c.y - 1.12) * 1.4) < 0.022) col = INK;
      else if (c.nz > 0.2 && Math.hypot(Math.abs(c.x) - 0.17, (c.y - 1.17) * 1.6) < 0.05 && c.z > 0.9) col = mix(col, pal.blush, 0.55);
      break;
    }
    case 'ear': if (c.ny < -0.2 || c.nz > 0.6) col = mix(col, [214, 140, 160], 0.5); break;
    case 'shell': {
      if (d.tip && c.v > 0.6) col = pal.tipc;
      else if (vnoise(c.x * 30, c.z * 30 + c.y * 20, 4) > 0.7) col = mix(col, pal.spot, 0.7);
      if (c.ny < -0.3) k *= 0.9;
      break;
    }
    case 'fur': { if (d.ear && c.nz > 0.5) col = pal.pink; else if (vnoise(c.x * 90, c.y * 25 + c.z * 90, 17) > 0.64) col = darken(col, 0.1); break; }
    case 'hide': {
      if (pal.patch) {
        const n = vnoise(c.x * 5 + 7, c.y * 5 + c.z * 5, 2);
        if (n > 0.6) col = n > 0.635 ? pal.patch : mix(col, INK, 0.35);
        if (c.z > 1.18 && (c.s.part === 'head' || c.s.part === 'jaw')) col = pal.muzzle;
        if (c.s.part === 'head' && c.kind === 'top' && Math.hypot(Math.abs(c.x) - 0.075, c.y - 0.98) < 0.03) col = INK;
      } else if (pal.mud) {
        const n = vnoise(c.x * 9, c.y * 9 + c.z * 9, 4);
        if (c.y < 0.62 && n > 0.45) col = pal.mud;
        else if (n > 0.72) col = mix(col, pal.mud, 0.5);
        if (d.ear && c.nz > 0.3) col = mix(col, [220, 150, 150], 0.4);
      }
      break;
    }
    case 'barnacle': {
      if (c.kind === 'top') { const r = Math.hypot(c.u - 0.5, c.v - 0.5); if (r < 0.28) col = pal.hole; else if (r < 0.36) col = darken(col, 0.3); }
      else if (Math.floor(c.v * 4) % 2) k *= 0.9;
      break;
    }
    case 'kelp': if (Math.floor(c.v * 6) % 2) col = darken(col, 0.15); break;
    case 'feather': {
      const row = Math.floor(c.y * 18 - c.z * 6), sc = (c.y * 18 - c.z * 6) - row;
      if (sc < 0.18 && c.ny < 0.8) col = darken(col, 0.1);
      if (d.tail && c.z < -0.66) col = pal.tip;
      break;
    }
    case 'wingG': {
      if (c.ny < -0.3) col = pal.feather;
      const ax = Math.abs(c.x);
      if (ax > 1.04) col = ax > 1.2 && Math.hypot(ax - 1.26, c.z + 0.15) < 0.035 ? pal.feather : pal.tip;
      else if (Math.abs(Math.sin(c.x * 26)) < 0.2 && c.ny > 0) col = darken(col, 0.12);
      if (c.z < -0.2 && ax < 1.04) col = lighten(col, 0.25);
      break;
    }
    case 'beak': if (d.spot && c.z > 0.7) col = pal.spot; break;
    case 'ray': {
      if (c.ny < -0.25) { col = pal.glow; c.glow = 0.75; }
      else if (c.ny < 0.2) col = pal.edge;
      else if (vnoise(c.x * 16, c.z * 16, 8) > 0.78) { col = pal.spot; c.glow = 0.35; }
      break;
    }
    case 'lure': c.glow = 1; break;
    case 'eel': {
      if (c.ny < -0.35) col = pal.eelBelly;
      else if (vnoise(c.x * 22, c.z * 22 + c.y * 22, 6) > 0.68) col = pal.spot;
      break;
    }
    case 'bellows': k += d.pl ? -0.14 : 0.06; if (Math.floor(c.u * 10) % 5 === 0) col = darken(col, 0.2); break;
    case 'nose': { if (c.kind === 'top' && Math.hypot(Math.abs(c.x) - 0.05, c.y - 0.72) < 0.03) col = INK; break; }
    case 'plume': {
      if (c.s.part === 'body' && c.nz > 0.35 && c.ny < 0.4) col = pal.belly;
      const n = h2(Math.floor(c.x * 70), Math.floor(c.y * 70 + c.z * 70), 3);
      if (n > 0.93) col = lighten(col, 0.6); else if (n < 0.07) col = darken(col, 0.3);
      if (c.s.part === 'head' && c.nz > 0.1 && Math.hypot(Math.abs(c.x) - 0.06, c.y - 0.52) < 0.025) col = pal.wattle;
      break;
    }
  }
  tone(o, col, k, c.i, c.j, 1);
}

function eyeCol(st: EyeState, e: EyeSpec, ex: number, ey: number, base: RGB, pal: Record<string, RGB>): RGB {
  const r2 = ex * ex + ey * ey;
  if (r2 > 1) return base;
  const nd = e.c[0] > 0 ? -1 : 1; // +1 toward the nose along ex
  const lid = darken(base, 0.12);
  const line = (y: number) => Math.abs(ey - y) < 0.17;
  switch (st) {
    case 'blink': return line(-0.08 + 0.3 * ex * ex) ? INK : lid;
    case 'sleep': return line(-0.2 + 0.35 * ex * ex) ? INK : lid;
    case 'happy': return line(0.05 - 0.55 * ex * ex + 0.25) && Math.abs(ex) < 0.86 ? INK : lid;
    case 'ko': return (Math.abs(ex - ey) < 0.2 || Math.abs(ex + ey) < 0.2) && r2 < 0.8 ? INK : lid;
  }
  // open / angry / wide
  if (e.style === 'calm' && st === 'open') { if (ey > 0.25) return ey < 0.42 ? INK : lid; }
  if (st === 'angry' || (e.style === 'mean' && st === 'open')) {
    const yl = 0.3 - 0.55 * ex * nd;
    if (ey > yl + 0.16) return lid;
    if (ey > yl - 0.02) return INK;
  }
  if (r2 > 0.7) return INK;
  const wide = st === 'wide';
  const cross = wide ? 0 : (e.cross ?? 0);
  const px = nd * cross, py = e.style === 'derp' ? -0.06 : 0;
  const pr = (e.pupil ?? (e.style === 'bead' ? 0.62 : 0.42)) * (wide ? 0.55 : 1);
  const dp = Math.hypot(ex - px, ey - py);
  const hx = px - pr * 0.4 * nd, hy = py + pr * 0.42;
  if (dp < pr) return Math.hypot(ex - hx, ey - hy) < Math.max(0.16, pr * 0.32) ? [255, 255, 250] : [24, 18, 30];
  if (e.style === 'mean') return dp < pr + 0.32 ? pal.iris ?? [240, 210, 90] : [246, 242, 230];
  if (e.style === 'bead') return dp < pr + 0.14 ? [70, 52, 60] : [246, 242, 232];
  return [252, 250, 244];
}

function paintCreature(sp: Spec, built: BuiltMesh): { pix: Pix; eyes: EyeData } {
  const S = built.size, pix = new Pix(S);
  const base = Object.values(sp.pal)[0];
  for (let q = 0; q < S * S; q++) { pix.d[q * 4] = base[0]; pix.d[q * 4 + 1] = base[1]; pix.d[q * 4 + 2] = base[2]; pix.d[q * 4 + 3] = 255; }
  const c = {} as Tx, o = [0, 0, 0];
  const frames = sp.eyes.map((e) => { const n = nrm(e.n), u = nrm([n[2], 0, -n[0]]), v: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]; return { e, n, u, v }; });
  const rec: { p: number; ex: number; ey: number; e: EyeSpec; base: RGB }[] = [];
  for (const f of built.faces) {
    const r = f.rect!, s0 = f.s0!, r1 = f.r1!, dens = f.dens!, U = f.U!, V = f.V!, O = f.o!;
    const iw = r.w - 2, ih = r.h - 2;
    c.f = f; c.s = f.seg; c.part = f.seg.part; c.mat = f.seg.mat; c.inner = !!f.inner; c.kind = f.kind; c.pw = iw; c.ph = ih;
    c.nx = f.N[0]; c.ny = f.N[1]; c.nz = f.N[2];
    const eyeOk = frames.filter((F) => f.N[0] * F.n[0] + f.N[1] * F.n[1] + f.N[2] * F.n[2] > 0.15 && (f.seg.bone === 'head' || f.seg.bone === 'body'));
    for (let jj = 0; jj < r.h; jj++) for (let ii = 0; ii < r.w; ii++) {
      const li = Math.min(iw - 1, Math.max(0, ii - 1)), lj = Math.min(ih - 1, Math.max(0, jj - 1));
      const su = s0 + (li + 0.5) / dens, sv = r1 - (lj + 0.5) / dens;
      c.x = O[0] + U[0] * su + V[0] * sv; c.y = O[1] + U[1] * su + V[1] * sv; c.z = O[2] + U[2] * su + V[2] * sv;
      c.u = (li + 0.5) / iw; c.v = (lj + 0.5) / ih; c.i = r.x! + ii; c.j = r.y! + jj;
      c.reg = 0; c.glow = 0; c.noInk = false;
      texel(sp, c, o);
      const p = (c.j * S + c.i) * 4;
      pix.d[p] = o[0]; pix.d[p + 1] = o[1]; pix.d[p + 2] = o[2];
      pix.d[p + 3] = c.glow > 0 ? 255 - Math.round(Math.min(1, c.glow) * 127) : c.glow < 0 ? 127 - Math.round(Math.min(1, -c.glow) * 127) : 255;
      for (const F of eyeOk) {
        const dx = c.x - F.e.c[0], dy = c.y - F.e.c[1], dz = c.z - F.e.c[2];
        if (Math.abs(dx * F.n[0] + dy * F.n[1] + dz * F.n[2]) > F.e.r * 1.3) continue;
        const ex = (dx * F.u[0] + dy * F.u[1] + dz * F.u[2]) / F.e.r, ey = (dx * F.v[0] + dy * F.v[1] + dz * F.v[2]) / F.e.r;
        if (ex * ex + ey * ey <= 1) { rec.push({ p, ex, ey, e: F.e, base: [o[0], o[1], o[2]] }); break; }
      }
    }
  }
  const idx = new Int32Array(rec.length), cols = {} as Record<EyeState, Uint8Array>;
  rec.forEach((r, i) => { idx[i] = r.p; });
  for (const st of EYE_STATES) {
    const a = new Uint8Array(rec.length * 3);
    rec.forEach((r, i) => { const v = eyeCol(st, r.e, r.ex, r.ey, r.base, sp.pal); a[i * 3] = v[0]; a[i * 3 + 1] = v[1]; a[i * 3 + 2] = v[2]; });
    cols[st] = a;
  }
  return { pix, eyes: { idx, cols } };
}

// ================================================================== templates
interface CTemplate { sp: Spec; built: BuiltMesh; pix: Pix; eyes: EyeData; bi: Record<string, number> }
const templates = new Map<string, CTemplate>();
function template(id: CreatureId): CTemplate {
  let T = templates.get(id);
  if (T) return T;
  const k = new Kit();
  const part = BUILDERS[id](k);
  const sp = { ...part, id, bones: k.B, segs: k.S, eyes: k.E } as Spec;
  const bi: Record<string, number> = {};
  sp.bones.forEach(([n], i) => { bi[n] = i; });
  let built = buildMesh(sp.segs, bi, 128, null, 120);
  const sf = built.faces.find((f) => f.kind === 'side' && (f.seg.dens || 1) === 1);
  if (sf && sf.dens! < 58) built = buildMesh(sp.segs, bi, 256, null, 120);
  const { pix, eyes } = paintCreature(sp, built);
  T = { sp, built, pix, eyes, bi };
  templates.set(id, T);
  return T;
}
export function clearCreatureCache() { for (const T of templates.values()) { T.built.geometry.dispose(); T.pix.dispose(); } templates.clear(); }

// ================================================================== animation
interface Act { name: string; kind: string; t: number; dur: number; loop: boolean; hold: boolean; speed: number; w: number; target: number; fade: number; ev: [number, string][]; onEvent?: (e: AnimEvent) => void; done: boolean; dir: THREE.Vector3 | null }
const ACTS: Record<string, { dur: number; loop?: boolean; hold?: boolean; ev?: [number, string][]; fade?: number }> = {
  attack: { dur: 0.75, ev: [[0.36, 'hit']] },
  hit: { dur: 0.42, fade: 0.05 },
  ko: { dur: 1.0, hold: true, fade: 0.08 },
  getup: { dur: 0.9, fade: 0.05 },
  sleep: { dur: 3, loop: true, fade: 0.5 },
  happy: { dur: 1.2 },
  eat: { dur: 1.6, loop: true, fade: 0.25 },
};
const LOCO = new Set(['idle', 'walk', 'run', 'sprint']);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const env = (u: number, a: number, b: number, c: number, d: number) => sstep(a, b, u) * (1 - sstep(c, d, u));
const TAU = Math.PI * 2;
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _m = new THREE.Matrix4();

export class Creature {
  readonly root = new THREE.Group();
  readonly rig = new THREE.Group();
  readonly id: CreatureId;
  readonly def: AnimalDef | undefined;
  readonly mesh: THREE.SkinnedMesh;
  readonly skeleton: THREE.Skeleton;
  readonly bones: Record<string, THREE.Bone> = {};
  readonly uniforms: CharUniforms;
  readonly height: number;
  readonly radius: number;
  /** called for every anim event ('hit' | 'release' | 'step' | 'end' | 'inflate') */
  onEvent: ((e: AnimEvent, anim: string) => void) | null = null;

  private T: CTemplate; private sp: Spec; private pix: Pix; private tex: THREE.Texture;
  private nb: number; private rest: THREE.Vector3[] = [];
  private E: Float32Array; private D: Float32Array; private Sc: Float32Array; private mirror: Uint8Array;
  private acts: Act[] = [];
  private loco: 'idle' | 'walk' | 'run' | 'sprint' = 'idle';
  private t = 0; private phase = 0; private spd = 0; private W = 0; private R = 0;
  private vel = new THREE.Vector3(); private prevPos = new THREE.Vector3(); private hasPrev = false;
  private rigP = new THREE.Vector3(); private rigR = new THREE.Vector3();
  private look = [0, 0]; private glance = [0, 0]; private glanceT = 1.5; private glanceTo = [0, 0];
  private eye: EyeState = 'open'; private painted: EyeState | '' = ''; private baseEye: EyeState = 'open'; private eyeHold = 0; private eyeOver: EyeState | null = null;
  private blinkT = 2;
  private flashT = 0; private flashDur = 0.12; private wet = 0; private glowManual = 0;
  private flying = false; private flyW = 0; private flutter = 0; private flutterT = 3;
  private lastStep = 0; private seed = Math.random() * 100;
  private idx: Record<string, number>;

  constructor(id: CreatureId, opts: { outline?: boolean; shadows?: boolean } = {}) {
    const T = this.T = template(id);
    const sp = this.sp = T.sp;
    this.id = id; this.def = ANIMALS[id];
    this.idx = T.bi;
    const list: THREE.Bone[] = [];
    const J: Record<string, V3> = {};
    for (const [n, , p] of sp.bones) J[n] = p;
    for (const [n, parent, p] of sp.bones) {
      const b = new THREE.Bone(); b.name = n;
      const pp = parent ? J[parent] : [0, 0, 0];
      b.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
      if (parent) this.bones[parent].add(b);
      this.bones[n] = b; list.push(b); this.rest.push(b.position.clone());
    }
    this.nb = list.length;
    this.E = new Float32Array(this.nb * 3); this.D = new Float32Array(this.nb * 3); this.Sc = new Float32Array(this.nb * 3);
    this.mirror = new Uint8Array(this.nb);
    sp.bones.forEach(([n], i) => { this.mirror[i] = /R\d?$/.test(n) ? 1 : 0; });
    this.rig.add(list[0]);
    list[0].updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(list);
    this.pix = T.pix.clone();
    this.tex = this.pix.texture();
    const m = charMaterial(this.tex, { glow: sp.glowS ?? 1.6 });
    this.uniforms = m.u;
    this.mesh = new THREE.SkinnedMesh(T.built.geometry, m.mat);
    this.mesh.castShadow = opts.shadows !== false; this.mesh.receiveShadow = true;
    this.rig.add(this.mesh);
    this.mesh.bind(this.skeleton);
    if (opts.outline !== false) addOutline(this.mesh, 0x1a1210, sp.outline);
    const bs = new THREE.Sphere(new THREE.Vector3(0, sp.height * 0.5, 0), sp.radius * 2.2 + sp.height + (sp.hover ?? 0));
    this.mesh.traverse((o) => { const s = o as THREE.SkinnedMesh; if (s.isSkinnedMesh) s.boundingSphere = bs; });
    this.root.add(this.rig);
    this.root.userData.creature = this;
    this.height = sp.height; this.radius = sp.radius;
    this.baseEye = sp.eyes[0]?.style === 'mean' ? 'angry' : 'open';
    this.update(0.016);
  }

  // ---------------------------------------------------------------- public API
  get anim() { const a = this.acts.find((x) => x.target > 0); return a ? a.name : this.loco; }
  get specialName() { return this.sp.special.alias; }
  play(name: string, o: CreaturePlayOpts = {}) {
    if (LOCO.has(name)) { this.loco = name as 'idle'; for (const a of this.acts) a.target = 0; return this; }
    let kind = name;
    if (name === this.sp.special.alias || name === this.def?.ability || name === 'special') kind = 'special';
    if (name === 'getup' && !this.acts.some((a) => a.kind === 'ko')) return this;
    const A = kind === 'special' ? { dur: this.sp.special.dur, ev: this.sp.special.ev, fade: 0.12 } : ACTS[kind];
    if (!A) { console.warn('[creatures] unknown anim', name); return this; }
    const fade = o.fade ?? A.fade ?? 0.12;
    for (const a of this.acts) { a.target = 0; a.fade = fade; }
    this.acts.push({ name, kind, t: 0, dur: A.dur, loop: o.loop ?? !!A.loop, hold: !!A.hold, speed: o.speed ?? 1, w: kind === 'getup' ? 1 : 0, target: 1, fade, ev: A.ev ?? [], onEvent: o.onEvent, done: false, dir: o.dir ? o.dir.clone() : null });
    if (this.acts.length > 4) this.acts.splice(0, this.acts.length - 4);
    return this;
  }
  stop(name?: string) { for (const a of this.acts) if (!name || a.name === name) a.target = 0; return this; }
  isPlaying(name: string) { return this.acts.some((a) => a.name === name && a.target > 0); }
  setExpression(e: EyeState | string, hold = 0) {
    const m: Record<string, EyeState> = { neutral: 'open', happy: 'happy', laugh: 'happy', angry: 'angry', ko: 'ko', sleep: 'sleep', surprised: 'wide', scared: 'wide', hurt: 'blink', blink: 'blink', open: 'open', wide: 'wide' };
    const s = m[e] ?? 'open';
    if (hold > 0) { this.eyeOver = s; this.eyeHold = hold; } else { this.baseEye = s; this.eyeOver = null; }
    return this;
  }
  /** gulliath (and other flyers): take off / land */
  setFlying(on: boolean) { this.flying = on; return this; }
  setWet(v = 1) { this.wet = clamp(v, 0, 1); return this; }
  flash(color: THREE.ColorRepresentation = 0xffffff, dur = 0.12) { const c = new THREE.Color(color); this.uniforms.uFlash.value.set(c.r, c.g, c.b, 1); this.flashT = this.flashDur = dur; return this; }
  /** manual dynamic glow (belly furnace / mouth); anims add their own on top */
  glow(v: number) { this.glowManual = v; return this; }
  /** world position of the mouth (fireballs, bites, pickups) */
  mouthPos(out = new THREE.Vector3()) {
    const b = this.bones[this.sp.mouth.bone] ?? this.bones[this.sp.bones[0][0]];
    const J = this.sp.bones.find((x) => x[0] === b.name)![2], p = this.sp.mouth.p;
    out.set(p[0] - J[0], p[1] - J[1], p[2] - J[2]); b.updateWorldMatrix(true, false); return out.applyMatrix4(b.matrixWorld);
  }
  /** point above the head (bubbles / bars) */
  headTop(out = new THREE.Vector3()) { const b = this.bones.head ?? this.bones[this.sp.bones[0][0]]; b.getWorldPosition(out); out.y = Math.max(out.y, this.root.position.y + this.sp.height * 0.8) + 0.25; return out; }
  bonePos(bone: string, out = new THREE.Vector3()) { return (this.bones[bone] ?? this.bones[this.sp.bones[0][0]]).getWorldPosition(out); }
  attach(obj: THREE.Object3D, bone: string) { (this.bones[bone] ?? this.bones[this.sp.bones[0][0]]).add(obj); return obj; }
  dispose() { this.root.removeFromParent(); (this.mesh.material as THREE.Material).dispose(); this.tex.dispose(); }
  get tris() { return this.T.built.tris; }
  get atlas() { return this.pix; }

  // ---------------------------------------------------------------- update
  update(dt: number, o: CreatureUpdateOpts = {}) {
    dt = Math.min(dt, 0.1);
    if (dt <= 0) return;
    this.t += dt;
    const u = this.uniforms;
    u.uTime.value = this.t;
    if (this.flashT > 0) { this.flashT -= dt; u.uFlash.value.w = Math.max(0, this.flashT / this.flashDur); }
    if (this.wet > 0) this.wet = Math.max(0, this.wet - dt / 24);
    if (o.inWater) this.wet = 1;
    u.uWet.value = this.wet * 0.8;
    // velocity (given, or from root motion)
    const pos = this.root.position;
    if (o.velocity) _v.copy(o.velocity); else if (this.hasPrev) _v.subVectors(pos, this.prevPos).divideScalar(dt); else _v.set(0, 0, 0);
    this.vel.lerp(_v, 1 - Math.exp(-dt * 16)); this.prevPos.copy(pos); this.hasPrev = true;
    this.tickActs(dt);
    this.compose(dt, o);
    this.eyes(dt);
  }

  private tickActs(dt: number) {
    for (let i = this.acts.length - 1; i >= 0; i--) {
      const a = this.acts[i], prev = a.t;
      a.t += dt * a.speed;
      for (const [et, en] of a.ev) {
        const crossed = a.loop ? (prev % a.dur) < et && (a.t % a.dur) >= et || ((a.t % a.dur) < (prev % a.dur) && et > prev % a.dur) : prev < et && a.t >= et;
        if (crossed && a.target > 0) this.emit(a, en);
      }
      if (!a.loop && a.t >= a.dur) {
        a.t = a.dur;
        if (!a.done) { a.done = true; if (!a.hold) { a.target = 0; this.emit(a, 'end'); } }
      }
      const rate = a.fade > 0 ? dt / a.fade : 1;
      a.w = a.target > a.w ? Math.min(a.target, a.w + rate) : Math.max(a.target, a.w - rate);
      if (a.w <= 0 && a.target <= 0) this.acts.splice(i, 1);
    }
  }
  private emit(a: Act, e: AnimEvent) { a.onEvent?.(e); this.onEvent?.(e, a.name); }

  private bx(n: string) { return this.idx[n] ?? -1; }
  private addE(n: string, x: number, y: number, z: number) { const i = this.idx[n]; if (i === undefined) return; this.E[i * 3] += x; this.E[i * 3 + 1] += y; this.E[i * 3 + 2] += z; }
  /** add to a left bone and its mirrored right twin */
  private lr(n: string, x: number, y: number, z: number) { this.addE(n, x, y, z); this.addE(n.replace(/L(\d?)$/, 'R$1'), x, y, z); }
  private scl(n: string, x: number, y: number, z: number) { const i = this.idx[n]; if (i === undefined) return; this.Sc[i * 3] *= x; this.Sc[i * 3 + 1] *= y; this.Sc[i * 3 + 2] *= z; }

  private compose(dt: number, o: CreatureUpdateOpts) {
    const sp = this.sp, E = this.E, sz = sp.size;
    E.fill(0); this.D.fill(0); this.Sc.fill(1);
    this.rigP.set(0, 0, 0); this.rigR.set(0, 0, 0);
    let glowD = this.glowManual, glowS = sp.glowS ?? 1.6;
    this.eye = this.eyeOver ?? this.baseEye;
    // ---- speed / gait weights
    const yaw = this.root.rotation.y, cy = Math.cos(yaw), sy = Math.sin(yaw);
    const vz = this.vel.x * sy + this.vel.z * cy, vx = this.vel.x * cy - this.vel.z * sy;
    let speed = Math.hypot(vx, vz);
    if (!o.velocity && speed < 0.05 && this.loco !== 'idle') speed = this.loco === 'walk' ? sp.walk : this.loco === 'run' ? sp.run : sp.run * 1.3;
    this.spd = lerp(this.spd, speed, 1 - Math.exp(-dt * 8));
    const s = this.spd, W = this.W = lerp(this.W, smooth(s / (sp.walk * 0.5)), 1 - Math.exp(-dt * 8));
    const R = this.R = lerp(this.R, smooth((s - sp.walk) / (sp.run - sp.walk)), 1 - Math.exp(-dt * 6));
    const busy = this.acts.reduce((m, a) => Math.max(m, a.kind === 'ko' || a.kind === 'getup' || a.kind === 'sleep' ? smooth(a.w) : 0), 0);
    const strideK = sp.stride * (1 + R * 0.6);
    if (s > 0.02) this.phase = (this.phase + (s * dt) / strideK) % 1;
    const ph = this.phase, t = this.t, Wg = W * (1 - busy);
    // ---- idle life
    const br = Math.sin(t * (sp.size < 0.6 ? 4 : 2.1) + this.seed);
    this.scl(sp.bones[0][0], 1 + br * 0.012, 1 + br * 0.02, 1 + br * 0.008);
    this.lr('earL', 0, 0, Math.sin(t * 1.3 + this.seed) * 0.05 + (Math.sin(t * 17 + this.seed) > 0.97 ? 0.25 : 0));
    const wag = Math.sin(t * (2.2 + R * 6)) * (0.18 + (this.eye === 'happy' ? 0.35 : 0));
    this.addE('tail1', 0, wag * 0.6, 0); this.addE('tail2', 0, Math.sin(t * 2.2 - 0.7) * 0.25, 0); this.addE('tail3', 0, Math.sin(t * 2.2 - 1.4) * 0.3, 0);
    // occasional wing flutter (woolwyrm's tiny wings)
    this.flutterT -= dt;
    if (this.flutterT < 0) { this.flutterT = 2.5 + Math.random() * 5; this.flutter = 0.7; }
    this.flutter = Math.max(0, this.flutter - dt);
    // ---- gait
    this.flyW = lerp(this.flyW, this.flying || sp.loco === 'fly' ? 1 : 0, 1 - Math.exp(-dt * 3));
    if (sp.loco === 'fly' || this.flyW > 0.01) this.gFly(Wg, R, s, this.flyW);
    if (sp.loco === 'quad') this.gQuad(Wg, R, ph);
    else if (sp.loco === 'hop') this.gHop(Wg, R, ph);
    else if (sp.loco === 'waddle') this.gWaddle(Wg * (1 - this.flyW), R, ph);
    else if (sp.loco === 'slither') this.gSlither(W, R, ph, t);
    // wings at rest (woolwyrm: perky little wings, flapping when it runs or flutters)
    if (sp.id === 'woolwyrm') {
      const f = Math.sin(t * 26) * (Math.max(this.flutter > 0 ? 0.6 : 0, R * 0.7, Wg * 0.25));
      this.lr('wingL1', 0, 0.15, 0.4 + f); this.lr('wingL2', 0, 0, 0.25 + f * 0.6);
    }
    if (sp.id === 'gulliath') {
      const fold = 1 - this.flyW;
      this.lr('wingL1', 0.05 * fold, 1.45 * fold, -0.12 * fold); this.lr('wingL2', 0, -0.12 * fold, 0.05 * fold);
      this.lr('legL', 0.9 * this.flyW, 0, 0); this.lr('footL', 0.6 * this.flyW, 0, 0);
    }
    // ---- in water: sink and paddle
    if (o.inWater && sp.loco !== 'fly') { this.rigP.y -= sp.height * 0.35; for (const L of sp.legs) this.addE(L.up, Math.sin(t * 6 + L.ph * TAU) * 0.5, 0, 0); }
    // ---- actions
    for (const a of this.acts) {
      if (a.w <= 0.001) continue;
      const w = smooth(a.w), u = clamp(a.t / a.dur, 0, 1), tt = a.loop ? a.t % a.dur : a.t;
      const g = this.act(a, u, tt, w);
      glowD += g.d * w; glowS += g.s * w;
    }
    // ---- look-at / glances
    this.glanceT -= dt;
    if (this.glanceT < 0) { this.glanceT = 1.2 + Math.random() * 3.5; const away = Math.random() < 0.55; this.glanceTo[0] = away ? (Math.random() * 2 - 1) * 0.6 : 0; this.glanceTo[1] = away ? (Math.random() * 2 - 1) * 0.15 : 0; }
    let ly = this.glance[0] = lerp(this.glance[0], this.glanceTo[0], 1 - Math.exp(-dt * 3));
    let lp = this.glance[1] = lerp(this.glance[1], this.glanceTo[1], 1 - Math.exp(-dt * 3));
    if (o.lookAt) {
      this.root.updateMatrixWorld(); _m.copy(this.root.matrixWorld).invert(); _v.copy(o.lookAt).applyMatrix4(_m);
      ly = clamp(Math.atan2(_v.x, Math.max(0.01, _v.z)), -1.0, 1.0); lp = clamp(-Math.atan2(_v.y - sp.height * 0.8, Math.hypot(_v.x, _v.z)), -0.5, 0.5);
    }
    const kk = 1 - busy;
    this.look[0] = lerp(this.look[0], ly * kk, 1 - Math.exp(-dt * 5)); this.look[1] = lerp(this.look[1], lp * kk, 1 - Math.exp(-dt * 5));
    this.addE('head', this.look[1] * 0.6, this.look[0] * 0.6, 0); this.addE('neck', this.look[1] * 0.3, this.look[0] * 0.35, 0);
    if (sp.loco === 'slither') this.addE('sp1', 0, this.look[0] * 0.3, 0);
    // ---- write bones
    for (let i = 0; i < this.nb; i++) {
      const b = this.skeleton.bones[i], m = this.mirror[i] ? -1 : 1, o3 = i * 3;
      b.quaternion.setFromEuler(_e.set(E[o3], E[o3 + 1] * m, E[o3 + 2] * m, 'YXZ'));
      const r = this.rest[i];
      b.position.set(r.x + this.D[o3] * m, r.y + this.D[o3 + 1], r.z + this.D[o3 + 2]);
      b.scale.set(this.Sc[o3], this.Sc[o3 + 1], this.Sc[o3 + 2]);
    }
    // ---- rig: offset + rotation about the body pivot
    const pv = sp.pivot;
    _q.setFromEuler(_e.set(this.rigR.x, this.rigR.y, this.rigR.z, 'YXZ'));
    this.rig.quaternion.copy(_q);
    _v.set(0, pv, 0).applyQuaternion(_q);
    this.rig.position.set(this.rigP.x - _v.x, this.rigP.y + pv - _v.y, this.rigP.z - _v.z);
    this.uniforms.uGlowD.value = Math.max(0, glowD);
    this.uniforms.uGlowS.value = glowS;
  }

  // ---- gaits
  private gQuad(W: number, R: number, ph: number) {
    const sp = this.sp, amp = sp.amp * (1 + R * 0.5) * W;
    for (const L of sp.legs) {
      const a = TAU * (ph + L.ph), sn = Math.sin(a), cs = Math.cos(a);
      this.addE(L.up, -sn * amp, 0, 0);
      if (L.lo) this.addE(L.lo, Math.max(0, cs) * amp * (L.front ? 1.1 : -0.9) + sn * amp * 0.3, 0, 0);
    }
    const b2 = 0.5 - 0.5 * Math.cos(ph * TAU * 2);
    this.rigP.y -= sp.bob * (1 + R) * W * b2 * sp.size;
    this.rigR.z += Math.sin(ph * TAU) * sp.roll * W;
    this.rigR.x += (Math.sin(ph * TAU * 2) * 0.03 + R * 0.05) * W;
    this.addE('neck', -Math.sin(ph * TAU * 2) * 0.06 * W - R * 0.1 * W, 0, 0);
    this.addE('tail1', 0, Math.sin(ph * TAU) * 0.3 * W, 0);
    this.stepEvent(ph, W);
  }
  private gHop(W: number, R: number, ph: number) {
    const sp = this.sp, u = ph % 1, air = u < 0.62 ? Math.sin(Math.PI * u / 0.62) : 0;
    const land = u >= 0.62 ? Math.sin(Math.PI * (u - 0.62) / 0.38) : 0;
    this.rigP.y += air * sp.bob * (1 + R * 0.6) * W;
    this.scl(sp.bones[0][0], 1 + land * 0.1 * W, 1 - land * 0.16 * W + air * 0.06 * W, 1 + land * 0.08 * W);
    for (const L of sp.legs) this.addE(L.up, air * 0.5 * W, 0, air * 0.35 * W);
    if (sp.id === 'crabbit') {
      // crabbits travel sideways, head still looking where they go
      this.rigR.y += W * 1.35; this.addE('head', 0, -W * 0.95, 0);
      this.lr('earL', -air * 0.5 * W, 0, 0); this.lr('armL', -air * 0.3 * W, 0, 0.2 * air * W);
    } else { this.rigR.x += (air * -0.15 + land * 0.12) * W; this.lr('wingL', 0, 0, air * 0.9 * W * Math.abs(Math.sin(this.t * 30))); }
    if (u >= 0.62 && this.lastStep < 0.62 && W > 0.5) this.onEvent?.('step', this.loco);
    this.lastStep = u;
  }
  private gWaddle(W: number, R: number, ph: number) {
    const sp = this.sp, amp = sp.amp * (1 + R * 0.4) * W;
    for (const L of sp.legs) { const a = TAU * (ph + L.ph); this.addE(L.up, -Math.sin(a) * amp, 0, 0); if (L.lo) this.addE(L.lo, Math.max(0, Math.cos(a)) * amp * 0.8, 0, 0); }
    this.rigR.z += Math.sin(ph * TAU) * sp.roll * W;
    this.rigR.y += Math.sin(ph * TAU) * 0.08 * W;
    this.rigP.y -= sp.bob * W * (0.5 - 0.5 * Math.cos(ph * TAU * 2));
    this.rigR.x += R * 0.15 * W;
    this.addE('neck', Math.sin(ph * TAU * 2) * 0.12 * W, 0, 0);
    this.lr('wingL1', 0, 0, R * 0.25 * W);
    this.stepEvent(ph, W);
  }
  private gFly(W: number, R: number, s: number, fw: number) {
    const sp = this.sp, t = this.t;
    const rate = lerp(1.1, 2.6, clamp(s / sp.run, 0, 1)) * (sp.id === 'gulliath' ? 1.6 : 1);
    const f = Math.sin(t * TAU * rate), f2 = Math.sin(t * TAU * rate - 0.9);
    this.rigP.y += ((sp.hover ?? 0) + Math.sin(t * 1.7) * sp.bob) * fw;
    this.rigR.x += (0.12 * clamp(s / sp.run, 0, 1) + Math.sin(t * TAU * rate + 0.5) * 0.03) * fw;
    this.rigR.z += Math.sin(t * 0.9) * sp.roll * fw;
    this.lr('wingL1', 0, 0, f * 0.42 * fw); this.lr('wingL2', 0, 0, f2 * 0.5 * fw);
    this.lr('finL', Math.sin(t * 3) * 0.2, 0, 0);
    this.addE('tail1', Math.sin(t * 2.4) * 0.1, Math.sin(t * 1.7) * 0.2, 0); this.addE('tail2', Math.sin(t * 2.4 - 1) * 0.15, Math.sin(t * 1.7 - 1) * 0.25, 0); this.addE('tail3', Math.sin(t * 2.4 - 2) * 0.2, Math.sin(t * 1.7 - 2) * 0.3, 0);
    void W; void R;
  }
  private gSlither(W: number, R: number, ph: number, t: number) {
    const amp = lerp(0.14, 0.42, W) * (1 + R * 0.2), p = W > 0.05 ? ph * TAU : t * 1.3;
    let acc = 0;
    ['sp2', 'sp3', 'sp4', 'sp5'].forEach((n, i) => { const y = Math.sin(p - (i + 1) * 1.1) * amp; this.addE(n, 0, y, 0); acc += y; });
    this.addE('sp1', 0, Math.sin(p) * amp * 0.6, 0);
    this.addE('head', Math.sin(t * 2.1) * 0.04, -Math.sin(p) * amp * 0.5 - acc * 0.1, 0);
    this.addE('sp1', W * 0.18 + Math.sin(t * 1.6) * 0.04, 0, 0);
    this.rigR.y += Math.sin(p - 0.5) * amp * 0.25;
    this.lr('finL', 0, Math.sin(t * 5) * 0.3, 0);
  }
  private stepEvent(ph: number, W: number) {
    const q = (ph * 2) % 1;
    if (q < this.lastStep && W > 0.5) this.onEvent?.('step', this.loco);
    this.lastStep = q;
  }

  // ---- actions: pose into E / rig; returns glow (dynamic d, static s) contributions
  private act(a: Act, u: number, t: number, w: number): { d: number; s: number } {
    const sp = this.sp, sz = sp.size, out = _glow; out.d = 0; out.s = 0;
    const E = (n: string, x: number, y: number, z: number) => this.addE(n, x * w, y * w, z * w);
    const LR = (n: string, x: number, y: number, z: number) => this.lr(n, x * w, y * w, z * w);
    const eyes = (e: EyeState) => { if (w > 0.5) this.eye = e; };
    switch (a.kind) {
      case 'attack': {
        const wind = env(u, 0, 0.32, 0.36, 0.46), strike = env(u, 0.32, 0.42, 0.55, 0.95);
        eyes('angry');
        if (sp.attack === 'bite') {
          E(sp.id === 'snapjaw' ? 'sp1' : 'neck', -0.35 * wind + 0.45 * strike, 0, 0); E('head', -0.2 * wind + 0.2 * strike, 0, 0);
          E('jaw', 0.75 * wind * (u < 0.36 ? 1 : 0) + 0.1 * strike, 0, 0);
          this.rigP.z += (0.2 * strike - 0.05 * wind) * sz * w;
        } else if (sp.attack === 'butt') {
          E('neck', 0.4 * wind + 0.1 * strike, 0, 0); E('head', 0.2 * wind - 0.5 * strike, 0, 0);
          this.rigP.z += (0.35 * strike - 0.08 * wind) * sz * w; this.rigR.x += (0.08 * wind - 0.1 * strike) * w;
        } else if (sp.attack === 'snip') {
          LR('armL', -0.5 * (wind + strike), -0.3 * strike, 0.2 * wind); LR('pinL', 0.7 * wind, 0, 0);
          this.rigP.z += 0.15 * strike * w; this.rigR.x -= 0.25 * (wind + strike) * w;
        } else if (sp.attack === 'peck') {
          E('neck', -0.35 * wind + 0.95 * strike, 0, 0); E('head', 0.4 * strike, 0, 0); E('jaw', 0.5 * wind, 0, 0);
          this.rigR.x += 0.3 * strike * w; LR('wingL1', 0, -0.4 * wind, 0.3 * wind);
        } else {
          this.rigR.x += (-0.25 * wind + 0.6 * strike) * w; this.rigP.z += 0.5 * strike * sz * w; this.rigP.y += (0.2 * wind - 0.55 * strike) * w;
          LR('wingL1', 0, 0, 0.6 * wind - 0.5 * strike);
        }
        break;
      }
      case 'hit': {
        const k = env(u, 0, 0.12, 0.35, 1);
        let dz = -1, dx = 0;
        if (a.dir) { const yaw = this.root.rotation.y; dx = a.dir.x * Math.cos(yaw) - a.dir.z * Math.sin(yaw); dz = a.dir.x * Math.sin(yaw) + a.dir.z * Math.cos(yaw); const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
        this.rigP.x += dx * 0.12 * sz * k * w; this.rigP.z += dz * 0.12 * sz * k * w;
        this.rigR.x += dz * 0.18 * k * w; this.rigR.z -= dx * 0.18 * k * w;
        E('head', -0.35 * k, 0, 0); E('neck', -0.2 * k, 0, 0); E('jaw', 0.35 * k, 0, 0); E('sp1', -0.3 * k, 0, 0);
        LR('wingL1', 0, 0, 0.5 * k); LR('earL', -0.4 * k, 0, 0);
        if (u < 0.75) eyes('blink');
        break;
      }
      case 'ko': case 'getup': {
        const k = a.kind === 'ko' ? smooth(u / 0.5) + Math.sin(clamp((u - 0.5) / 0.3, 0, 1) * Math.PI) * 0.06 : 1 - smooth(u / 0.75);
        this.rigR.z += sp.koRoll * k * w; this.rigP.y -= sp.koDrop * k * w;
        for (const L of sp.legs) { this.addE(L.up, 0, 0, 0.35 * k * w); if (L.lo) this.addE(L.lo, 0, 0, 0); }
        E('jaw', 0.4 * k, 0, 0); E('neck', 0.25 * k, 0, 0); E('head', 0.2 * k, 0, -0.3 * k);
        LR('wingL1', 0, 0, -0.5 * k); LR('earL', 0.5 * k, 0, 0.3 * k); E('tail1', 0.3 * k, 0, 0);
        if (sp.loco === 'slither') { for (const n of ['sp2', 'sp3', 'sp4', 'sp5']) E(n, 0, 0.25 * k, 0); E('sp1', 0.5 * k, 0, 0); }
        if (k > 0.5) eyes('ko');
        break;
      }
      case 'sleep': {
        const b = Math.sin(t * 1.4);
        this.rigP.y -= sp.sleepDrop * w; E('neck', 0.45, 0, 0); E('head', 0.2 + b * 0.03, 0, 0.1); E('sp1', 0.6, 0, 0);
        for (const L of sp.legs) this.addE(L.up, (L.front ? -1 : 1) * 0.7 * w, 0, 0.2 * w);
        this.scl(sp.bones[0][0], 1 + b * 0.03 * w, 1 + b * 0.04 * w, 1);
        LR('earL', 0.4, 0, 0.3); LR('wingL1', 0, 0, -0.3);
        eyes('sleep');
        break;
      }
      case 'happy': {
        const h = Math.abs(Math.sin(u * Math.PI * 3));
        this.rigP.y += h * 0.12 * sz * w; E('head', -0.15 * h, 0, Math.sin(u * TAU * 1.5) * 0.15);
        LR('wingL1', 0, 0, Math.sin(t * 28) * 0.6); E('tail1', 0, Math.sin(t * 18) * 0.5, 0);
        eyes('happy');
        break;
      }
      case 'eat': {
        const ch = 0.5 + 0.5 * Math.sin(t * TAU * 3);
        E('neck', 0.55, 0, 0); E('head', 0.3, 0, 0); E('jaw', 0.35 * ch, 0, 0); E('sp1', 0.3, 0, 0);
        eyes(ch > 0.5 ? 'happy' : 'blink');
        break;
      }
      case 'special': this.special(a, u, t, w, out); break;
    }
    return out;
  }

  private special(a: Act, u: number, t: number, w: number, out: { d: number; s: number }) {
    const sp = this.sp, sz = sp.size;
    const E = (n: string, x: number, y: number, z: number) => this.addE(n, x * w, y * w, z * w);
    const LR = (n: string, x: number, y: number, z: number) => this.lr(n, x * w, y * w, z * w);
    const eyes = (e: EyeState) => { if (w > 0.5) this.eye = e; };
    switch (sp.id) {
      case 'woolwyrm': {
        // Big Belch: gulp air, swell, tremble, BELCH (release at 1.0s), wobble, satisfied grin
        const inh = sstep(0.05, 0.8, t) * (1 - sstep(1.0, 1.06, t)), blast = sstep(0.98, 1.05, t) * (1 - sstep(1.45, 2.1, t));
        const shake = sstep(0.65, 0.95, t) * (1 - sstep(1.0, 1.02, t));
        E('neck', -0.55 * inh + 0.5 * blast, Math.sin(t * 70) * 0.04 * shake, 0); E('head', -0.3 * inh + 0.25 * blast, 0, 0);
        E('jaw', 0.06 * inh + 0.9 * blast, 0, 0);
        this.scl('belly', 1 + 0.26 * inh * w, 1 + 0.3 * inh * w, 1 + 0.18 * inh * w);
        this.scl('body', 1 + 0.07 * inh * w, 1 + 0.08 * inh * w, 1 + 0.04 * inh * w);
        this.rigP.y += 0.05 * inh * w; this.rigP.z -= 0.14 * blast * w; this.rigP.x += Math.sin(t * 60) * 0.015 * shake * w;
        this.rigR.x += (-0.1 * inh + 0.1 * blast) * w;
        LR('wingL1', 0, 0, Math.sin(t * 30) * 0.7 * (inh + blast * 0.5)); LR('earL', -0.5 * blast, 0, 0.4 * blast);
        out.d = (sstep(0.15, 0.95, t) * 1.4 + blast * 2.6) * (1 - sstep(1.3, 2.2, t));
        eyes(t < 0.35 ? 'wide' : t < 1.0 ? 'blink' : t < 1.45 ? 'wide' : 'happy');
        break;
      }
      case 'crabbit': {
        const up = env(u, 0, 0.2, 0.85, 1), clack = Math.max(0, Math.sin((t - 0.3) * TAU / 0.3));
        this.rigR.x -= 0.6 * up * w; this.rigP.y += 0.05 * up * w;
        LR('armL', -1.5 * up, -0.2, 0.3 * up); LR('clawL', -0.3 * up, 0, 0); LR('pinL', 0.6 * clack * up, 0, 0);
        LR('earL', -0.3 * up, 0, -0.15 * up); LR('earL2', -0.2 * up, 0, 0);
        eyes('wide');
        break;
      }
      case 'bellowhog': {
        const inh = sstep(0.05, 0.72, t) * (1 - sstep(0.78, 0.86, t)), blast = sstep(0.78, 0.86, t) * (1 - sstep(1.2, 1.65, t));
        this.scl('chest', 1 + 0.2 * inh * w, 1 + 0.22 * inh * w, 1 + 0.12 * inh * w);
        this.scl('snout', 1 + 0.1 * inh * w, 1 + 0.1 * inh * w, 1 - 0.32 * inh * w + 0.4 * blast * w);
        E('neck', -0.3 * inh + 0.25 * blast, 0, 0); E('head', -0.15 * inh, 0, 0);
        this.rigP.z -= 0.1 * blast * w; this.rigR.x += (-0.06 * inh + 0.05 * blast) * w;
        LR('earL', -0.6 * blast, 0, 0.5 * blast);
        eyes(inh > 0.3 ? 'blink' : blast > 0.3 ? 'angry' : 'open');
        break;
      }
      case 'lanternray': {
        const k = env(u, 0, 0.25, 0.5, 1), pk = env(u, 0.2, 0.32, 0.4, 0.9);
        LR('wingL1', 0, 0, 0.7 * k); LR('wingL2', 0, 0, 0.4 * k); this.rigR.x -= 0.35 * k * w; this.rigP.y += 0.2 * k * w;
        out.s = 7 * pk;
        eyes('wide');
        break;
      }
      case 'barnacow': {
        const low = env(u, 0, 0.3, 0.45, 0.6), lunge = env(u, 0.42, 0.6, 0.7, 1), up = env(u, 0.55, 0.62, 0.7, 0.95);
        E('neck', 0.5 * low + 0.2 * lunge, 0, 0); E('head', 0.25 * low - 0.7 * up, 0, 0);
        this.addE('legFL', -0.5 * Math.max(0, Math.sin(t * 18)) * low * w, 0, 0);
        this.rigP.z += (0.7 * lunge - 0.1 * low) * sz * w; this.rigR.x += (0.06 * low - 0.12 * up) * w;
        eyes('angry');
        break;
      }
      case 'gulliath': {
        const crouch = env(t, 0, 0.3, 0.38, 0.5), rise = env(t, 0.4, 1.0, 1.1, 1.45), dive = env(t, 1.1, 1.45, 1.55, 2.05);
        const spread = env(t, 0.1, 0.4, 1.05, 1.2), fl = Math.sin(t * 22) * env(t, 0.35, 0.5, 1.0, 1.1);
        this.rigP.y += (-0.12 * crouch + 1.3 * rise + 0.15 * dive) * w; this.rigP.z += (-0.2 * rise + 1.1 * dive) * w;
        this.rigR.x += (0.7 * dive - 0.15 * rise) * w;
        LR('wingL1', 0, -1.45 * spread + 0.6 * dive, fl * 0.9 + 0.1 * spread); LR('wingL2', 0, 0.3 * dive, fl * 0.6);
        LR('legL', 0.9 * rise, 0, 0); E('neck', 0.5 * dive, 0, 0); E('jaw', 0.5 * dive, 0, 0);
        eyes('angry');
        break;
      }
      case 'puffgrouse': {
        const inf = sstep(0.0, 0.22, t) * (1 - sstep(2.85, 3.05, t)), wob = Math.sin(t * 9) * 0.04 * inf;
        this.scl('puff', 1 + 0.95 * inf * w + wob, 1 + 0.85 * inf * w - wob, 1 + 0.9 * inf * w);
        this.D[this.bx('head') * 3 + 1] += 0.12 * inf * w; this.D[this.bx('head') * 3 + 2] += 0.1 * inf * w;
        const fl = sstep(0.2, 1.1, t) * (1 - sstep(2.9, 3.3, t));
        this.rigP.y += (0.9 * fl + Math.sin(t * 3) * 0.08 * fl) * w;
        LR('wingL', 0, 0, Math.abs(Math.sin(t * 34)) * 1.0 * fl); LR('legL', 0.6 * inf, 0, 0.2 * inf);
        LR('wingL', 0, 0, 0.3 * inf);
        eyes('wide');
        break;
      }
      case 'snapjaw': {
        const rear = env(u, 0, 0.35, 0.6, 0.75), gape = env(u, 0.15, 0.4, 0.6, 0.64), snap = env(u, 0.6, 0.64, 0.75, 1);
        E('sp1', -0.45 * rear, 0, 0); E('head', -0.25 * gape + 0.15 * snap, Math.sin(t * 26) * 0.12 * env(u, 0.38, 0.45, 0.55, 0.6), 0);
        E('jaw', 1.25 * gape, 0, 0); this.rigP.z += 0.3 * snap * sz * w;
        eyes('angry');
        break;
      }
    }
    void a;
  }

  // ---------------------------------------------------------------- eyes
  private eyes(dt: number) {
    if (this.eyeHold > 0) { this.eyeHold -= dt; if (this.eyeHold <= 0) this.eyeOver = null; }
    let st = this.eye;
    this.blinkT -= dt;
    if (this.blinkT < 0) { if (st === 'open' || st === 'angry' || st === 'wide') st = 'blink'; if (this.blinkT < -0.12) this.blinkT = 1.8 + Math.random() * 3.5; }
    if (st === this.painted) return;
    this.painted = st;
    const D = this.T.eyes, c = D.cols[st], d = this.pix.d;
    for (let i = 0; i < D.idx.length; i++) { const p = D.idx[i]; d[p] = c[i * 3]; d[p + 1] = c[i * 3 + 1]; d[p + 2] = c[i * 3 + 2]; }
    this.pix.flush();
  }
}
const _glow = { d: 0, s: 0 };

/** Build a creature for an animal def id (src/data/animals.ts). */
export function buildCreature(id: string, opts: { outline?: boolean; shadows?: boolean } = {}): Creature {
  if (!(CREATURE_IDS as string[]).includes(id)) throw new Error('[creatures] unknown creature ' + id);
  return new Creature(id as CreatureId, opts);
}
