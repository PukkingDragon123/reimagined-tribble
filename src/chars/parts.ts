// Race features (fins, gills, snouts, tusks, ears, tails, wings, antenna, brow ridges) and hand-held weapons.
// Weapons ride the prop bones and are authored along the fist axis: local +z points out of the thumb side of a
// hanging fist (forward). Scaling a prop bone to 0 hides the built-in weapon (used by Character.hold / sheathe).
import { type Seg, type R4, type V3 } from './mesh';
import type { Prop } from './body';
import { adder, spike } from './dress';

export function raceSegments(P: Prop, S: Seg[]) {
  const add = adder(S), x = P.look.extra || {}, { hu, hw, hd, hcz: zc, B } = P;
  // ---------------- gillfolk: crest fin, ear fins, forearm fins
  if (P.gill || x.fins) {
    if (x.fins !== false) {
      add('crestFin', 'head', 'fin', P.crown - 0.12 * hu, P.crown + 0.34 * hu, [0, zc - 0.05 * hd, 0.022 * hu, hd * 0.78], [0, zc - 0.62 * hd, 0.012 * hu, hd * 0.32], { sides: 8, ch: 0.5, data: { spines: 1 } });
      for (const s of [1, -1]) spike(add, 'earFin', s > 0 ? 'earL' : 'earR', 'fin', [s * hw * 0.92, P.eyeY - 0.02 * hu, zc - 0.05 * hd], [s, 0.35, -0.7], 0.42 * hu, 0.16 * hu, 0.03 * hu, { sides: 4, data: { spines: 1 } }, 0.012 * hu);
      spike(add, 'armFin', 'foreL', 'fin', [P.shX + P.foreX * 0.6, P.elbowY - 0.1 * P.arm, -P.foreX * 0.4], [0.5, 0.25, -1], 0.17 * P.arm, 0.09 * P.arm, 0.01 * B, { sides: 4, mirror: true, data: { spines: 1 } }, 0.006 * B);
    }
  }
  // ---------------- beastkin: snouts, tusks, ears, tails
  const snout = x.snout || (P.beast ? 'cat' : 'none');
  if (P.beast || x.snout) {
    const ny = P.noseY;
    switch (snout) {
      case 'boar':
        spike(add, 'snout', 'head', 'snout', [0, ny - 0.02 * hu, P.zf - 0.14 * hu], [0, -0.12, 1], 0.33 * hu, 0.2 * hu, 0.18 * hu, { sides: 10, caps: 'both', data: { nose: 'boar' } }, 0.13 * hu);
        break;
      case 'raccoon':
        spike(add, 'snout', 'head', 'snout', [0, ny + 0.01 * hu, P.zf - 0.15 * hu], [0, -0.2, 1], 0.38 * hu, 0.17 * hu, 0.035 * hu, { sides: 10, data: { nose: 'raccoon' } }, 0.12 * hu);
        add('noseTip', 'head', 'nose', ny - 0.08 * hu, ny - 0.015 * hu, [0, P.zf + 0.2 * hu, 0.05 * hu, 0.04 * hu], [0, P.zf + 0.2 * hu, 0.045 * hu, 0.035 * hu], { sides: 8, ch: 0.5 });
        break;
      case 'crow':
        spike(add, 'beak', 'head', 'beak', [0, ny + 0.03 * hu, P.zf - 0.2 * hu], [0, -0.28, 1], 0.72 * hu, 0.15 * hu, 0, { sides: 8, data: { beak: 1 } }, 0.12 * hu);
        break;
      case 'cat':
        add('muzzle', 'head', 'snout', ny - 0.09 * hu, ny + 0.05 * hu, [0, P.zf - 0.02 * hu, 0.15 * hu, 0.07 * hu], [0, P.zf - 0.04 * hu, 0.11 * hu, 0.05 * hu], { sides: 10, ch: 0.5, data: { nose: 'cat' } });
        break;
    }
  }
  if (x.tusks) {
    const boar = snout === 'boar';
    for (const s of [1, -1]) spike(add, 'tusk', 'head', 'horn', [s * (boar ? 0.13 : 0.1) * hu, P.mouthY - 0.02 * hu, P.zf + (boar ? 0.1 : -0.02) * hu], [s * 0.35, 1, 0.45], (P.giant ? 0.26 : 0.2) * hu, 0.038 * hu, 0.004 * hu, { sides: 6 });
  }
  const ears = x.ears || (P.beast ? (snout === 'crow' ? 'tuft' : 'pointed') : P.sky ? 'tuft' : '');
  for (const s of [1, -1]) {
    const bone = s > 0 ? 'earL' : 'earR';
    switch (ears) {
      case 'boar': spike(add, 'ear', bone, 'ear', [s * hw * 0.78, P.browY + 0.12 * hu, zc - 0.1 * hd], [s * 0.85, 0.35, 0.35], 0.36 * hu, 0.15 * hu, 0.02 * hu, { sides: 6, data: { inner: 1 } }, 0.035 * hu); break;
      case 'round': spike(add, 'ear', bone, 'ear', [s * hw * 0.62, P.crown - 0.12 * hu, zc - 0.05 * hd], [s * 0.55, 1, -0.1], 0.22 * hu, 0.13 * hu, 0.07 * hu, { sides: 10, data: { inner: 1 } }, 0.04 * hu); break;
      case 'pointed': case 'cat': spike(add, 'ear', bone, 'ear', [s * hw * 0.6, P.crown - 0.1 * hu, zc - 0.05 * hd], [s * 0.38, 1, -0.05], 0.34 * hu, 0.13 * hu, 0.0, { sides: 6, data: { inner: 1 } }, 0.04 * hu); break;
      case 'long': spike(add, 'ear', bone, 'ear', [s * hw * 0.45, P.crown - 0.06 * hu, zc - 0.1 * hd], [s * 0.2, 1, -0.15], 0.62 * hu, 0.1 * hu, 0.04 * hu, { sides: 8, data: { inner: 1 } }, 0.035 * hu); break;
      case 'tuft':
        for (let i = 0; i < 2; i++) spike(add, 'tuft', bone, 'feather', [s * hw * 0.9, P.eyeY + (0.05 - i * 0.1) * hu, zc - 0.2 * hd], [s * 0.6, 0.55 - i * 0.4, -0.9], (0.3 - i * 0.06) * hu, 0.06 * hu, 0, { sides: 4 }, 0.015 * hu);
        break;
    }
  }
  const tail = x.tail || '';
  if (tail) {
    const t1: V3 = [0, P.hipY + 0.25 * (P.pelvisY - P.hipY), -P.hipsZ * 0.9];
    switch (tail) {
      case 'curl': {
        // a short corkscrew: three pieces winding upward
        const r = 0.035 * B;
        spike(add, 'tail', 'tail1', 'fur', t1, [0, 0.2, -1], 0.1 * B, r, r * 0.9, { sides: 8, caps: 'none' });
        spike(add, 'tail', 'tail2', 'fur', [0, t1[1] + 0.02 * B, t1[2] - 0.1 * B], [0.8, 0.9, -0.3], 0.09 * B, r * 0.9, r * 0.75, { sides: 8, caps: 'none' });
        spike(add, 'tail', 'tail3', 'fur', [0.07 * B, t1[1] + 0.09 * B, t1[2] - 0.12 * B], [-0.6, 0.6, 0.3], 0.08 * B, r * 0.75, r * 0.2, { sides: 8, caps: 'none' });
        break;
      }
      case 'ringed': case 'bushy': {
        const L = 0.36 * B, r = 0.075 * B;
        spike(add, 'tail', 'tail1', 'tailfur', t1, [0, -0.25, -1], L * 0.35, r * 0.55, r, { sides: 10, caps: 'none', group: 'tail', data: { ringed: tail === 'ringed' } });
        spike(add, 'tail', 'tail2', 'tailfur', [0, t1[1] - L * 0.08, t1[2] - L * 0.34], [0, 0.1, -1], L * 0.38, r, r * 0.95, { sides: 10, caps: 'none', group: 'tail', data: { ringed: tail === 'ringed' } });
        spike(add, 'tail', 'tail3', 'tailfur', [0, t1[1] - L * 0.04, t1[2] - L * 0.71], [0, 0.45, -1], L * 0.34, r * 0.95, r * 0.2, { sides: 10, caps: 'none', group: 'tail', data: { ringed: tail === 'ringed', tip: 1 } });
        break;
      }
      case 'long': case 'cat': {
        const L = 0.6 * B, r = 0.025 * B;
        spike(add, 'tail', 'tail1', 'fur', t1, [0, -0.6, -1], L * 0.34, r, r * 0.9, { sides: 8, caps: 'none' });
        spike(add, 'tail', 'tail2', 'fur', [0, t1[1] - L * 0.17, t1[2] - L * 0.3], [0, -0.2, -1], L * 0.34, r * 0.9, r * 0.8, { sides: 8, caps: 'none' });
        spike(add, 'tail', 'tail3', 'fur', [0, t1[1] - L * 0.24, t1[2] - L * 0.63], [0, 0.6, -1], L * 0.32, r * 0.8, r * 0.3, { sides: 8, caps: 'none' });
        break;
      }
      case 'fan': {
        for (let i = 0; i < 5; i++) {
          const a = (i / 4 - 0.5) * 1.1;
          spike(add, 'tailFeather', 'tail1', 'feather', t1, [Math.sin(a) * 0.8, -0.6, -1], 0.42 * B, 0.05 * B, 0.025 * B, { sides: 4, data: { dark: i % 2 } }, 0.008 * B);
        }
        break;
      }
    }
  }
  // ---------------- giants: heavy brow ridge
  if (P.giant) add('brow', 'head', 'head', P.browY - 0.06 * hu, P.browY + 0.05 * hu, [0, P.zf - 0.06 * hu, hw * 0.78, 0.07 * hu], [0, P.zf - 0.07 * hu, hw * 0.72, 0.06 * hu], { block: 'face', sides: 8, ch: 0.5 });
  // ---------------- skyborn: feather wings on the wing bones (built spread; animation folds them)
  if (P.sky || x.wings) wings(P, add);
  // ---------------- cogborn: antenna, bolts at the temples
  if (P.cog) {
    if (x.antenna !== false) {
      add('antRod', 'antenna', 'iron', P.crown - 0.02 * hu, P.crown + 0.42 * hu, [0, zc - 0.05 * hu, 0.016 * hu, 0.016 * hu], [0, zc - 0.05 * hu, 0.012 * hu, 0.012 * hu], { sides: 6 });
      add('antBulb', 'antenna', 'bulb', P.crown + 0.4 * hu, P.crown + 0.52 * hu, [0, zc - 0.05 * hu, 0.06 * hu, 0.06 * hu], [0, zc - 0.05 * hu, 0.04 * hu, 0.04 * hu], { sides: 10 });
    }
    add('bolt', 'head', 'iron', P.eyeY - 0.08 * hu, P.eyeY + 0.08 * hu, [hw + 0.03 * hu, zc, 0.04 * hu, 0.08 * hu], null, { sides: 8, mirror: true, rot: { p: [hw, P.eyeY, zc], e: [0, 0, Math.PI / 2] } });
    if (P.look.outfit !== 'plates') for (const s of [1, -1]) add('vent', 'back', 'iron', P.bustY, P.bustY + 0.2 * P.torso, [s * P.chestTopX * 0.45, -P.chestZ * 1.12, 0.03 * B, 0.03 * B], null, { sides: 8 });
  }
}

function wings(P: Prop, add: ReturnType<typeof adder>) {
  const B = P.B;
  const big = P.look.extra?.wingSize ?? 1;
  const y = P.shoulderY - 0.06 * P.torso, z = -P.chestZ * 0.9;
  const x1 = P.chestTopX * 0.45, x2 = x1 + 0.25 * B * big, x3 = x1 + 0.5 * B * big;
  const d = 0.26 * B * big; // feather depth below the arm
  // inner wing: coverts (a fat panel), then secondaries, then splayed primaries off the wrist
  add('wingArm', 'wingL1', 'feather', y - 0.04 * B, y + 0.035 * B, [(x1 + x2) / 2, z - 0.01 * B, (x2 - x1) / 2 + 0.02 * B, 0.03 * B], [(x1 + x2) / 2, z, (x2 - x1) / 2 + 0.02 * B, 0.022 * B], { mirror: true, ch: 0.5, data: { covert: 1 } });
  add('wingIn', 'wingL1', 'feather', y - d, y - 0.03 * B, [(x1 + x2) / 2 + 0.02 * B, z - 0.03 * B, (x2 - x1) / 2 * 0.85, 0.012 * B], [(x1 + x2) / 2, z - 0.01 * B, (x2 - x1) / 2 + 0.015 * B, 0.02 * B], { mirror: true, sides: 4, data: { rows: 2 } });
  add('wingMid', 'wingL2', 'feather', y - d * 1.15, y + 0.02 * B, [(x2 + x3) / 2 + 0.03 * B, z - 0.04 * B, (x3 - x2) / 2 + 0.02 * B, 0.012 * B], [(x2 + x3) / 2, z - 0.01 * B, (x3 - x2) / 2 + 0.01 * B, 0.02 * B], { mirror: true, sides: 4, data: { rows: 2 } });
  for (let i = 0; i < 4; i++) {
    const a = i / 3;
    const dir: V3 = [0.35 + 0.65 * (1 - a), -0.25 - 0.9 * a, -0.18];
    spike(add, 'primary', 'wingL3', 'feather', [x3 - 0.02 * B * i, y - 0.03 * B - 0.03 * B * i, z - 0.015 * B], dir, (0.42 - 0.05 * i) * B * big, 0.05 * B, 0.022 * B, { sides: 4, mirror: true, data: { primary: 1 } }, 0.009 * B);
  }
}

// ------------------------------------------------------------------ weapons
export type WeaponClass = 'blade' | 'blunt' | 'gun' | 'long' | 'fist' | 'staff' | 'heavy' | 'none';
export const WEAPON_CLASS: Record<string, WeaponClass> = {
  cutlass: 'blade', knives: 'blade', pan: 'blunt', wrench: 'blunt', flintlock: 'gun', musket: 'long', harpoon: 'staff', cane: 'staff', anchor: 'heavy', fists: 'fist', none: 'none',
};
/** does this weapon sit in both hands (knives) */
export const dualWield = (w?: string) => w === 'knives';

export function weaponSegments(P: Prop, S: Seg[], weapon = P.look.weapon) {
  if (!weapon || weapon === 'none') return;
  const add = adder(S);
  const k = Math.max(0.8, P.B) * (P.giant ? 0.9 : 1);
  const side = 'R';
  const jp = (s: string): V3 => s === 'L' ? [P.shX, P.wristY - P.handLen * 0.46, P.handW * 0.15] : [-P.shX, P.wristY - P.handLen * 0.46, P.handW * 0.15];
  /** a piece along the fist axis: d0..d1 along +z, ring [ox, oy, half thickness x, half height y] */
  const zs = (sd: string, part: string, mat: string, d0: number, d1: number, r0: [number, number, number, number], r1: [number, number, number, number] | null, o: Partial<Seg> = {}) => {
    const p = jp(sd);
    const ring = (r: [number, number, number, number]): R4 => [p[0] + r[0], p[2] - r[1], r[2], r[3]];
    return add(part, 'prop' + sd, mat, p[1] + d0, p[1] + d1, ring(r0), ring(r1 || r0), { sides: 8, ch: 0.35, ...o, rot: { p, e: [Math.PI / 2, 0, 0] } });
  };
  switch (weapon) {
    case 'cutlass': {
      zs(side, 'grip', 'leather', -0.07 * k, 0.07 * k, [0, 0, 0.018 * k, 0.02 * k], null);
      zs(side, 'pommel', 'brass', -0.1 * k, -0.065 * k, [0, 0, 0.026 * k, 0.026 * k], null, { sides: 8 });
      zs(side, 'guard', 'brass', 0.065 * k, 0.1 * k, [0, 0.03 * k, 0.04 * k, 0.07 * k], [0, 0.03 * k, 0.03 * k, 0.06 * k], { sides: 10, data: { shine: 1 } });
      zs(side, 'blade', 'steel', 0.1 * k, 0.42 * k, [0, -0.008 * k, 0.006 * k, 0.034 * k], [0, -0.01 * k, 0.005 * k, 0.04 * k], { sides: 4, data: { edge: 1 } });
      zs(side, 'blade', 'steel', 0.42 * k, 0.62 * k, [0, -0.01 * k, 0.005 * k, 0.04 * k], [0, 0.0, 0.005 * k, 0.036 * k], { sides: 4, data: { edge: 1 } });
      zs(side, 'bladeTip', 'steel', 0.62 * k, 0.74 * k, [0, 0.0, 0.005 * k, 0.036 * k], [0, 0.03 * k, 0.002 * k, 0.002 * k], { sides: 4, data: { edge: 1 } });
      break;
    }
    case 'knives': {
      for (const sd of ['L', 'R']) {
        zs(sd, 'grip', 'leather', -0.06 * k, 0.06 * k, [0, 0, 0.016 * k, 0.018 * k], null);
        zs(sd, 'guard', 'brass', 0.055 * k, 0.075 * k, [0, 0, 0.022 * k, 0.05 * k], null, { sides: 4 });
        zs(sd, 'blade', 'steel', 0.075 * k, 0.24 * k, [0, -0.005 * k, 0.005 * k, 0.026 * k], [0, 0.005 * k, 0.003 * k, 0.012 * k], { sides: 4, data: { edge: 1 } });
        zs(sd, 'bladeTip', 'steel', 0.24 * k, 0.3 * k, [0, 0.005 * k, 0.003 * k, 0.012 * k], [0, 0.012 * k, 0.001 * k, 0.001 * k], { sides: 4, data: { edge: 1 } });
      }
      break;
    }
    case 'pan': {
      zs(side, 'handle', 'wood', -0.06 * k, 0.2 * k, [0, 0, 0.016 * k, 0.016 * k], [0, -0.005 * k, 0.014 * k, 0.012 * k]);
      const r = 0.15 * k;
      // pan disc lies flat (horizontal) at the end of the handle
      const p = jp(side);
      add('pan', 'prop' + side, 'iron', p[1] - 0.015 * k, p[1] + 0.025 * k, [p[0], p[2] + 0.2 * k + r, r * 0.92, r * 0.92], [p[0], p[2] + 0.2 * k + r, r, r], { sides: 12, caps: 'both', data: { pan: 1 } });
      break;
    }
    case 'wrench': {
      zs(side, 'handle', 'iron', -0.08 * k, 0.32 * k, [0, 0, 0.02 * k, 0.026 * k], [0, 0, 0.022 * k, 0.03 * k], { sides: 8 });
      zs(side, 'jawBase', 'iron', 0.32 * k, 0.4 * k, [0, 0, 0.026 * k, 0.07 * k], null, { sides: 8 });
      zs(side, 'jaw', 'iron', 0.4 * k, 0.5 * k, [0, 0.045 * k, 0.026 * k, 0.025 * k], [0, 0.05 * k, 0.024 * k, 0.02 * k], { sides: 8 });
      zs(side, 'jaw', 'iron', 0.4 * k, 0.47 * k, [0, -0.045 * k, 0.026 * k, 0.025 * k], [0, -0.05 * k, 0.024 * k, 0.02 * k], { sides: 8 });
      zs(side, 'nut', 'brass', 0.2 * k, 0.27 * k, [0, 0, 0.03 * k, 0.034 * k], null, { sides: 8 });
      break;
    }
    case 'flintlock': {
      zs(side, 'grip', 'wood', -0.07 * k, 0.05 * k, [0, -0.005 * k, 0.02 * k, 0.025 * k], [0, 0.0, 0.017 * k, 0.022 * k]);
      zs(side, 'butt', 'brass', -0.1 * k, -0.065 * k, [0, -0.008 * k, 0.026 * k, 0.03 * k], null, { sides: 8 });
      // barrel points down the arm's length (-y) from the front of the grip
      const p = jp(side);
      add('barrel', 'prop' + side, 'iron', p[1] - 0.36 * k, p[1] + 0.02 * k, [p[0], p[2] + 0.07 * k, 0.017 * k, 0.017 * k], [p[0], p[2] + 0.06 * k, 0.022 * k, 0.026 * k], { sides: 8 });
      add('lock', 'prop' + side, 'brass', p[1] - 0.06 * k, p[1] + 0.02 * k, [p[0], p[2] + 0.04 * k, 0.026 * k, 0.03 * k], null, { sides: 4 });
      break;
    }
    case 'musket': {
      // held like a staff: muzzle up the fist axis (+z), butt down (-z)
      zs(side, 'stock', 'wood', -0.72 * k, -0.08 * k, [0, -0.02 * k, 0.03 * k, 0.07 * k], [0, -0.005 * k, 0.022 * k, 0.03 * k], { sides: 8 });
      zs(side, 'lock', 'brass', -0.12 * k, 0.0, [0, 0.0, 0.03 * k, 0.03 * k], null, { sides: 4 });
      zs(side, 'forestock', 'wood', 0.0, 0.42 * k, [0, 0.0, 0.022 * k, 0.026 * k], [0, 0.0, 0.018 * k, 0.022 * k], { sides: 8 });
      zs(side, 'barrel', 'iron', 0.0, 0.86 * k, [0, 0.022 * k, 0.012 * k, 0.012 * k], [0, 0.02 * k, 0.012 * k, 0.012 * k], { sides: 8 });
      zs(side, 'band', 'brass', 0.3 * k, 0.33 * k, [0, 0.01 * k, 0.026 * k, 0.034 * k], null, { sides: 8 });
      break;
    }
    case 'harpoon': {
      const L = 1.7 * k;
      zs(side, 'shaft', 'wood', -0.65 * L, 0.3 * L, [0, 0, 0.018 * k, 0.018 * k], [0, 0, 0.016 * k, 0.016 * k], { sides: 8 });
      zs(side, 'wrap', 'rope', -0.04 * k, 0.1 * k, [0, 0, 0.024 * k, 0.024 * k], null, { sides: 8 });
      zs(side, 'socket', 'iron', 0.3 * L, 0.3 * L + 0.06 * k, [0, 0, 0.022 * k, 0.022 * k], [0, 0, 0.018 * k, 0.018 * k], { sides: 8 });
      zs(side, 'head', 'steel', 0.3 * L + 0.06 * k, 0.3 * L + 0.26 * k, [0, 0, 0.012 * k, 0.05 * k], [0, 0, 0.002 * k, 0.002 * k], { sides: 4, data: { edge: 1 } });
      for (const s of [1, -1]) zs(side, 'barb', 'steel', 0.3 * L + 0.05 * k, 0.3 * L + 0.13 * k, [0, s * 0.05 * k, 0.008 * k, 0.012 * k], [0, s * 0.022 * k, 0.004 * k, 0.004 * k], { sides: 4 });
      break;
    }
    case 'cane': {
      const L = P.wristY * 0.92 + 0.02;
      zs(side, 'knob', 'brass', 0.02 * k, 0.09 * k, [0, 0, 0.03 * k, 0.03 * k], [0, 0, 0.022 * k, 0.022 * k], { sides: 8, data: { shine: 1 } });
      zs(side, 'cane', 'wood', -L, 0.02 * k, [0, 0, 0.014 * k, 0.014 * k], [0, 0, 0.019 * k, 0.019 * k], { sides: 8, data: { gnarl: 1 } });
      break;
    }
    case 'anchor': {
      // gripped near the ring like a club: shank out along the fist axis, crown + flukes at the far end
      const L = Math.max(0.9, P.wristY * 0.82);
      zs(side, 'ring', 'iron', -0.2 * k, -0.1 * k, [0, 0, 0.022 * k, 0.06 * k], [0, 0, 0.022 * k, 0.06 * k], { sides: 10 });
      zs(side, 'stock', 'wood', -0.1 * k, -0.02 * k, [0, 0, 0.32 * k, 0.045 * k], null, { sides: 4, data: { col: [122, 80, 46] } });
      zs(side, 'shank', 'iron', -0.1 * k, L, [0, 0, 0.042 * k, 0.042 * k], [0, 0, 0.05 * k, 0.05 * k], { sides: 8 });
      zs(side, 'crown', 'iron', L - 0.05 * k, L + 0.06 * k, [0, 0, 0.06 * k, 0.07 * k], [0, 0, 0.05 * k, 0.05 * k], { sides: 8 });
      const p = jp(side);
      // arms sweep back from the crown toward the fist, broad flukes on their tips (fist frame: +z out of the fist, y = the swing plane)
      for (const s of [1, -1]) {
        spike(add, 'anchorArm', 'prop' + side, 'iron', [p[0], p[1] + s * 0.03 * k, p[2] + L + 0.02 * k], [0, s * 1, -0.5], 0.4 * k, 0.05 * k, 0.035 * k, { sides: 8 });
        spike(add, 'fluke', 'prop' + side, 'iron', [p[0], p[1] + s * 0.33 * k, p[2] + L - 0.13 * k], [0, s * 0.35, -1], 0.24 * k, 0.085 * k, 0.006 * k, { sides: 4 }, 0.03 * k);
      }
      break;
    }
    case 'fists': {
      // knuckle wraps: a chunky band round each fist
      for (const sd of ['L']) {
        void sd;
        add('wrap', 'handL', 'wrap', P.wristY - P.handLen * 0.75, P.wristY + 0.01 * P.B, [P.shX - P.handT * 0.1, P.handW * 0.12, P.handT * 1.15, P.handW * 1.05], [P.shX, P.handW * 0.08, P.handT * 1.05, P.handW * 0.95], { mirror: true, ch: 0.4 });
      }
      break;
    }
  }
}
