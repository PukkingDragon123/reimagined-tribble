// Hair, beards, hats and outfits as extra segments on the body plan. Geometry only: colours come from the painter
// (paint.ts) through the segment's mat id and data payload ({ c: palette key, pat: pattern id, ... }).
import * as THREE from 'three';
import { seg, type Seg, type R4, type V3 } from './mesh';
import type { Prop } from './body';

type Add = (part: string, bone: string, mat: string, y0: number, y1: number, b: R4, t: R4 | null, o?: Partial<Seg>) => Seg;
export const adder = (S: Seg[]): Add => (part, bone, mat, y0, y1, b, t, o = {}) => { const x = seg(part, bone, mat, y0, y1, b, t, o); S.push(x); return x; };

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _a = new THREE.Vector3(), _b = new THREE.Vector3(0, 1, 0);
/** euler (XYZ) that turns +y toward dir */
export function aim(dir: V3): V3 {
  _a.set(dir[0], dir[1], dir[2]).normalize();
  _q.setFromUnitVectors(_b, _a); _e.setFromQuaternion(_q, 'XYZ');
  return [_e.x, _e.y, _e.z];
}
/** a cone/prism of length len from base point p along dir (r0 base radius, r1 tip radius) */
export function spike(add: Add, part: string, bone: string, mat: string, p: V3, dir: V3, len: number, r0: number, r1 = 0, o: Partial<Seg> = {}, rz = r0) {
  return add(part, bone, mat, p[1], p[1] + len, [p[0], p[2], r0, rz], [p[0], p[2], r1, r1 * (rz / r0)], { sides: 6, ch: 0.3, caps: 'bot', ...o, rot: { p, e: aim(dir) } });
}

// ------------------------------------------------------------------ hair
export function hairSegments(P: Prop, S: Seg[]) {
  const L = P.look, style = L.hair || 'none', add = adder(S);
  if (P.cog) return;
  const { hu, hw, hd, hcz: zc } = P;
  const capY = P.crown;
  const shell = (k: number, lo = P.eyeY - 0.04 * hu, front = 1.05) => {
    const r = (s: number): R4 => [0, zc - 0.015 * hu, hw * s, hd * s];
    add('hairLo', 'head', 'hair', lo, P.browY + 0.06 * hu, r(k * 0.99), r(k), { sides: 10, caps: 'none', open: [0, front], group: 'hair' });
    add('hairMid', 'head', 'hair', P.browY + 0.06 * hu, capY - 0.04 * hu, r(k), [0, zc - 0.04 * hu, hw * k * 0.9, hd * k * 0.92], { sides: 10, caps: 'none', group: 'hair' });
    add('hairTop', 'head', 'hair', capY - 0.04 * hu, capY + 0.04 * hu * k, [0, zc - 0.04 * hu, hw * k * 0.9, hd * k * 0.92], [0, zc - 0.07 * hu, hw * k * 0.42, hd * k * 0.45], { sides: 10, caps: 'top', group: 'hair' });
  };
  const tail = (bone: string, x: number, y: number, z: number, len: number, r: number, n = 3, mat = 'hair', taper = 0.45) => {
    // a hanging lock / braid / ponytail made of n stacked pieces
    for (let i = 0; i < n; i++) {
      const a = y - (len * i) / n, b = y - (len * (i + 1)) / n;
      const ra = r * (1 - (1 - taper) * (i / n)), rb = r * (1 - (1 - taper) * ((i + 1) / n));
      add('lock', bone, mat, b, a, [x, z - 0.01 * hu * i, rb, rb * 0.9], [x, z - 0.01 * hu * (i - 0.4), ra, ra * 0.9], { sides: 8, ch: 0.45, caps: i === n - 1 ? 'bot' : 'none', group: 'lock' + bone + x.toFixed(3) });
    }
  };
  const spikes = (n: number, len: number, r: number, spread = 1) => {
    for (let i = 0; i < n; i++) {
      const a = ((i / (n - 1)) - 0.5) * 2.4 * spread; // around the back/top
      const up = 0.55 + 0.3 * Math.cos(a * 1.3);
      const dir: V3 = [Math.sin(a) * 0.9, up, -0.55 - 0.25 * Math.cos(a)];
      const p: V3 = [Math.sin(a) * hw * 0.55, P.browY + 0.22 * hu + 0.08 * hu * Math.cos(a), zc - hd * 0.35 - Math.cos(a) * hd * 0.15];
      spike(add, 'spike', 'head', 'hair', p, dir, len * (0.8 + 0.4 * Math.cos(a * 0.8)), r, 0, { group: 'spk' + i });
    }
  };
  switch (style) {
    case 'none': break;
    case 'spiky': shell(1.08); spikes(7, 0.42 * hu, 0.16 * hu); spike(add, 'spike', 'head', 'hair', [0, capY - 0.02 * hu, zc + 0.1 * hd], [0, 0.5, 0.9], 0.36 * hu, 0.15 * hu); break;
    case 'wild': shell(1.14, P.noseY); spikes(9, 0.36 * hu, 0.18 * hu, 1.15);
      for (const s of [1, -1]) spike(add, 'spike', 'head', 'hair', [s * hw * 0.9, P.eyeY, zc - 0.1 * hd], [s * 1, -0.35, -0.3], 0.3 * hu, 0.14 * hu);
      break;
    case 'slick': shell(1.04); tail('hairB', 0, P.napeY + 0.08 * hu, zc - hd * 0.92, 0.18 * hu, 0.07 * hu, 2); break;
    case 'bun': shell(1.05); add('bun', 'head', 'hair', capY - 0.04 * hu, capY + 0.26 * hu, [0, zc - hd * 0.42, hw * 0.34, hw * 0.34], [0, zc - hd * 0.46, hw * 0.22, hw * 0.22], { sides: 10, ch: 0.5, group: 'bun' });
      add('bunTop', 'head', 'hair', capY + 0.26 * hu, capY + 0.34 * hu, [0, zc - hd * 0.46, hw * 0.22, hw * 0.22], [0, zc - hd * 0.46, hw * 0.06, hw * 0.06], { sides: 10, group: 'bun', caps: 'top' });
      break;
    case 'mohawk': {
      // shaved sides (painted) + a tall crest from brow to nape
      const crest: [number, number, number][] = [[zc + hd * 0.55, P.browY + 0.12 * hu, 0.34], [zc + hd * 0.1, capY, 0.42], [zc - hd * 0.45, capY - 0.06 * hu, 0.4], [zc - hd * 0.95, P.eyeY, 0.3]];
      for (let i = 0; i < crest.length; i++) {
        const [z, y, h] = crest[i];
        const dir: V3 = [0, 1, i === 0 ? 0.35 : i === 3 ? -0.8 : -0.15 * i];
        spike(add, 'crest', 'head', 'hair', [0, y - 0.04 * hu, z], dir, h * hu * 1.3, hw * 0.13, hw * 0.02, { sides: 8, group: 'crest' }, hd * 0.34);
      }
      break;
    }
    case 'topknot': shell(1.02, P.browY, 1.2);
      add('knot', 'head', 'hair', capY - 0.02 * hu, capY + 0.2 * hu, [0, zc - hd * 0.2, hw * 0.26, hw * 0.26], [0, zc - hd * 0.24, hw * 0.2, hw * 0.2], { sides: 10, ch: 0.5, group: 'knot' });
      add('knotTie', 'head', 'cloth', capY + 0.02 * hu, capY + 0.07 * hu, [0, zc - hd * 0.2, hw * 0.28, hw * 0.28], null, { sides: 10, data: { c: 'acc' } });
      tail('hairB', 0, capY + 0.2 * hu, zc - hd * 0.26, 0.3 * hu, 0.09 * hu, 2);
      break;
    case 'afro': {
      const k = 1.45;
      add('afroLo', 'head', 'hair', P.noseY, P.browY, [0, zc - 0.05 * hu, hw * k * 0.95, hd * k * 0.95], [0, zc - 0.05 * hu, hw * k, hd * k], { sides: 12, caps: 'bot', open: [0, 1.0], group: 'afro' });
      add('afroHi', 'head', 'hair', P.browY, capY + 0.25 * hu, [0, zc - 0.05 * hu, hw * k, hd * k], [0, zc - 0.08 * hu, hw * k * 0.62, hd * k * 0.62], { sides: 12, caps: 'none', open: [0, 0.38], group: 'afro' });
      add('afroTop', 'head', 'hair', capY + 0.25 * hu, capY + 0.36 * hu, [0, zc - 0.08 * hu, hw * k * 0.62, hd * k * 0.62], [0, zc - 0.08 * hu, hw * 0.2, hd * 0.2], { sides: 12, caps: 'top', group: 'afro' });
      break;
    }
    case 'pony': shell(1.05); add('ponyTie', 'hairB', 'cloth', P.napeY + 0.1 * hu, P.napeY + 0.17 * hu, [0, zc - hd * 0.98, hw * 0.16, hw * 0.16], null, { sides: 8, data: { c: 'acc' } });
      tail('hairB', 0, P.napeY + 0.14 * hu, zc - hd * 1.02, 0.75 * hu, 0.14 * hu, 3, 'hair', 0.35); break;
    case 'long': shell(1.07, P.mouthY);
      add('longBack', 'hairB', 'hair', P.neckBase - 0.32 * hu, P.napeY + 0.12 * hu, [0, zc - hd * 0.9, hw * 1.0, hd * 0.24], [0, zc - hd * 0.95, hw * 1.05, hd * 0.32], { sides: 8, ch: 0.5, caps: 'bot' });
      for (const s of [1, -1]) tail(s > 0 ? 'hairL' : 'hairR', s * hw * 0.86, P.eyeY, zc + hd * 0.15, 0.55 * hu, 0.1 * hu, 2, 'hair', 0.6);
      break;
    case 'braids': shell(1.05);
      for (const s of [1, -1]) {
        const bone = s > 0 ? 'hairL' : 'hairR';
        tail(bone, s * hw * 0.92, P.eyeY + 0.05 * hu, zc - hd * 0.25, 0.95 * hu, 0.085 * hu, 4, 'braid', 0.7);
        add('braidTie', bone, 'cloth', P.eyeY - 0.92 * hu, P.eyeY - 0.84 * hu, [s * hw * 0.92, zc - hd * 0.25 - 0.03 * hu, 0.07 * hu, 0.07 * hu], null, { sides: 8, data: { c: 'acc' } });
      }
      break;
    default: shell(1.06);
  }
}

// ------------------------------------------------------------------ beards
export function beardSegments(P: Prop, S: Seg[]) {
  const b = P.look.beard; if (!b || b === 'none' || b === 'stubble' || P.cog) return;
  const add = adder(S), { hu, hw, hd, hcz: zc } = P;
  const jawR = (s: number, dz = 0): R4 => [0, zc + hd * 0.12 + dz, P.chinW + (hw - P.chinW) * s, hd * (0.62 + 0.3 * s)];
  if (b === 'moustache' || b === 'handlebar') {
    for (const s of [1, -1]) spike(add, 'stache', 'head', 'beard', [s * 0.03 * hu, P.mouthY + 0.06 * hu, P.zf + 0.02 * hu], [s, -0.35, 0.35], 0.2 * hu, 0.04 * hu, 0.01 * hu, { sides: 6 });
    return;
  }
  if (b === 'goatee') {
    add('goatee', 'head', 'beard', P.chin - 0.14 * hu, P.mouthY - 0.02 * hu, [0, P.zf - 0.08 * hu, 0.015 * hu, 0.015 * hu], [0, P.zf - 0.1 * hu, 0.12 * hu, 0.08 * hu], { sides: 8, ch: 0.4, caps: 'top' });
    return;
  }
  // full / long / braided / mutton: a mass round the jaw, open at the back of the neck
  const long = b === 'long' ? 0.75 : b === 'braided' ? 0.45 : 0.22;
  add('beardUp', 'head', 'beard', P.chin - 0.02 * hu, P.mouthY - 0.045 * hu, jawR(0.6), jawR(0.9, -0.03 * hu), { sides: 10, caps: 'none', open: [Math.PI, 1.5], inner: true, group: 'beard' });
  if (b !== 'mutton') for (const s of [1, -1]) spike(add, 'stache', 'head', 'beard', [s * 0.02 * hu, P.mouthY + 0.055 * hu, P.zf + 0.01 * hu], [s, -0.55, 0.3], (b === 'long' ? 0.26 : 0.2) * hu, 0.05 * hu, 0.012 * hu, { sides: 6 });
  add('beardLo', 'head', 'beard', P.chin - long * hu, P.chin - 0.02 * hu, [0, zc + hd * 0.48, P.chinW * 0.35, hd * 0.2], jawR(0.6), { sides: 10, caps: 'none', open: [Math.PI, 1.9], inner: true, group: 'beard' });
  if (b === 'braided') {
    for (let i = 0; i < 3; i++) {
      const y = P.chin - long * hu - i * 0.16 * hu;
      add('beardBraid', 'head', 'beard', y - 0.15 * hu, y, [0, zc + hd * 0.48, 0.05 * hu, 0.05 * hu], [0, zc + hd * 0.48, 0.075 * hu, 0.07 * hu], { sides: 8, ch: 0.4, caps: i === 2 ? 'bot' : 'none', group: 'braid' });
      if (i < 2) add('beardRing', 'head', 'brass', y - 0.04 * hu, y + 0.01 * hu, [0, zc + hd * 0.48, 0.085 * hu, 0.08 * hu], null, { sides: 8, ch: 0.3 });
    }
  }
}

// ------------------------------------------------------------------ hats
export function hatSegments(P: Prop, S: Seg[]) {
  const h = P.look.hat; if (!h || h === 'none') return;
  const add = adder(S), { hu, hw, hd, hcz: zc } = P;
  const bulk = ['wild', 'afro', 'spiky'].includes(P.look.hair || '') ? 1.1 : 1;
  const hb = P.chin + hu * 0.74; // where a hat band sits
  const R = (k: number, dz = 0): R4 => [0, zc + dz, hw * k * bulk, hd * k * bulk];
  const dome = (top: number, k = 1.04, mat = 'hat') => {
    add('hatCrown', 'head', mat, hb - 0.04 * hu, top - 0.06 * hu, R(k), R(k * 0.9, -0.02 * hu), { sides: 10, caps: 'none', group: 'hatc' });
    add('hatTop', 'head', mat, top - 0.06 * hu, top, R(k * 0.9, -0.02 * hu), R(k * 0.55, -0.03 * hu), { sides: 10, caps: 'top', group: 'hatc' });
  };
  switch (h) {
    case 'tricorn': {
      dome(P.crown + 0.16 * hu, 1.02);
      const r0 = hw * 1.75 * bulk, r1 = hw * 2.0 * bulk;
      add('brim', 'head', 'hat', hb - 0.06 * hu, hb + 0.2 * hu, [0, zc - 0.03 * hu, r0, r0 * 0.95], [0, zc - 0.03 * hu, r1, r1 * 0.95], { sides: 3, caps: 'bot', inner: true, rot: { p: [0, hb, zc], e: [0.08, Math.PI, 0] }, data: { trim: 1 } });
      break;
    }
    case 'bicorne': {
      dome(P.crown + 0.1 * hu, 1.0);
      const y0 = hb - 0.02 * hu;
      add('bicorne', 'head', 'hat', y0, y0 + 0.3 * hu, [0, zc - 0.02 * hu, hw * 2.0 * bulk, hd * 0.42], [0, zc - 0.02 * hu, hw * 1.55 * bulk, hd * 0.3], { sides: 10, caps: 'bot', group: 'bic', data: { trim: 1 } });
      add('bicorne', 'head', 'hat', y0 + 0.3 * hu, y0 + 0.56 * hu, [0, zc - 0.02 * hu, hw * 1.55 * bulk, hd * 0.3], [0, zc - 0.02 * hu, hw * 0.45, hd * 0.16], { sides: 10, caps: 'top', group: 'bic', data: { trim: 1 } });
      add('cockade', 'head', 'cloth', y0 + 0.14 * hu, y0 + 0.34 * hu, [hw * 0.6, zc + hd * 0.36, 0.1 * hu, 0.03 * hu], null, { sides: 10, data: { c: 'acc', pat: 'cockade' } });
      break;
    }
    case 'chef': {
      add('toqueBand', 'head', 'hat', hb - 0.06 * hu, hb + 0.18 * hu, R(1.04), R(1.06), { sides: 10, caps: 'none', data: { c: 'white' } });
      add('toque', 'head', 'hat', hb + 0.18 * hu, hb + 0.52 * hu, R(1.06), R(1.36, -0.04 * hu), { sides: 10, caps: 'none', group: 'toque', data: { c: 'white', pat: 'pleat' } });
      add('toqueTop', 'head', 'hat', hb + 0.52 * hu, hb + 0.66 * hu, R(1.36, -0.04 * hu), R(0.55, -0.05 * hu), { sides: 10, caps: 'top', group: 'toque', data: { c: 'white', pat: 'pleat' } });
      break;
    }
    case 'strawWide': {
      dome(P.crown + 0.12 * hu, 1.03, 'straw');
      const r = hw * 2.6 * bulk;
      add('strawBrim', 'head', 'straw', hb - 0.16 * hu, hb, [0, zc, r, r], R(1.02), { sides: 12, caps: 'none', inner: true });
      add('strawBand', 'head', 'cloth', hb - 0.02 * hu, hb + 0.12 * hu, R(1.045), R(0.98), { sides: 10, caps: 'none', data: { c: 'acc' } });
      break;
    }
    case 'cap': {
      dome(P.crown + 0.08 * hu, 1.04);
      add('visor', 'head', 'hat', hb - 0.04 * hu, hb, [0, zc + hd * 1.18, hw * 0.78, hd * 0.42], [0, zc + hd * 1.12, hw * 0.74, hd * 0.36], { sides: 10, ch: 0.5, data: { dark: 1 } });
      break;
    }
    case 'hood': {
      const k = 1.2;
      add('hoodDrape', 'neck', 'hood', P.shoulderY - 0.02 * P.B, P.chin + 0.15 * hu, [0, -0.01 * P.B, P.chestTopX * 1.45, P.chestZ * 1.25], [0, zc - 0.04 * hu, hw * k, hd * k], { sides: 10, caps: 'none', open: [0, 0.62], inner: true, group: 'hood' });
      add('hoodHi', 'head', 'hood', P.chin + 0.15 * hu, P.crown + 0.06 * hu, [0, zc - 0.04 * hu, hw * k, hd * k], [0, zc - 0.2 * hu, hw * 0.86, hd * 0.9], { sides: 10, caps: 'none', open: [0, 0.78], inner: true, group: 'hood' });
      add('hoodTip', 'head', 'hood', P.crown + 0.06 * hu, P.crown + 0.2 * hu, [0, zc - 0.2 * hu, hw * 0.86, hd * 0.9], [0, zc - hd * 0.9, 0.02 * hu, 0.02 * hu], { sides: 10, caps: 'none', group: 'hood' });
      break;
    }
    case 'helmet': {
      add('helm', 'head', 'metal', P.browY - 0.02 * hu, P.crown + 0.04 * hu, R(1.1), R(0.86, -0.02 * hu), { sides: 10, caps: 'none', group: 'helm' });
      add('helmTop', 'head', 'metal', P.crown + 0.04 * hu, P.crown + 0.14 * hu, R(0.86, -0.02 * hu), R(0.3, -0.03 * hu), { sides: 10, caps: 'top', group: 'helm' });
      add('helmRim', 'head', 'metal', P.browY - 0.07 * hu, P.browY + 0.02 * hu, R(1.32), R(1.12), { sides: 10, caps: 'none', inner: true });
      add('helmCrest', 'head', 'cloth', P.crown - 0.04 * hu, P.crown + 0.34 * hu, [0, zc - 0.05 * hu, 0.035 * hu, hd * 0.8], [0, zc - 0.25 * hu, 0.02 * hu, hd * 0.45], { sides: 8, ch: 0.5, data: { c: 'acc' } });
      break;
    }
    case 'bandana': {
      add('bandana', 'head', 'bandana', P.browY - 0.02 * hu, P.crown - 0.03 * hu, R(1.04), R(0.92, -0.02 * hu), { sides: 10, caps: 'none', group: 'band' });
      add('bandanaTop', 'head', 'bandana', P.crown - 0.03 * hu, P.crown + 0.03 * hu, R(0.92, -0.02 * hu), R(0.45, -0.04 * hu), { sides: 10, caps: 'top', group: 'band' });
      for (const s of [1, -1]) spike(add, 'bandanaTail', 'hairB', 'bandana', [s * 0.03 * hu, P.browY + 0.04 * hu, zc - hd * 1.02], [s * 0.4, -1, -0.45], 0.36 * hu, 0.07 * hu, 0.02 * hu, { sides: 4 }, 0.02 * hu);
      break;
    }
  }
}

// ------------------------------------------------------------------ outfits
export function outfitSegments(P: Prop, S: Seg[]) {
  const o = P.look.outfit, add = adder(S), B = P.B, x = P.look.extra || {};
  const { hu } = P;
  const bz = P.bellyZ;
  const waist = (k: number, dy = 0): R4 => [0, bz * 0.3, P.waistX * (1 + bz * 1.2) * k, (P.waistZ + bz * 0.3) * k + dy];
  const hipsR = (k: number, kz = k): R4 => [0, 0, P.hipsX * k, P.hipsZ * kz];
  const belt = (mat = 'leather', k = 1.07) => add('belt', 'hips', mat, P.pelvisY - 0.03 * P.torso, P.pelvisY + 0.05 * P.torso, [0, bz * 0.3, (P.hipsX + P.waistX) / 2 * k, (P.waistZ + bz * 0.35) * k], null, { caps: 'none', ch: 0.45, data: { buckle: 1 } });
  const cuffs = (len: number, k: number, mat = 'coat', bell = 1) => {
    const ax = P.shX, fw = P.foreX;
    add('cuff', 'foreL', mat, P.wristY - 0.01 * B * bell, P.wristY + len, [ax, 0, fw * k * bell, fw * k * 1.05 * bell], [ax, 0, fw * k * 0.92, fw * k * 0.97], { mirror: true, caps: 'none', inner: true, ch: 0.4, group: 'cuffL' });
  };
  const bootTops = (mat = 'shoe') => {
    const lx = P.hipX, cw = P.calfX;
    const y0 = P.kneeY - (P.kneeY - P.ankleY) * 0.32;
    add('bootTop', 'shinL', mat, y0, P.kneeY - 0.02 * P.leg, [lx, -0.004 * B, cw * 1.05, cw * 1.12], [lx, -0.006 * B, cw * 1.22, cw * 1.28], { mirror: !x.peg, caps: 'none', inner: true, ch: 0.4 });
  };
  const skirt = (bone: string, mat: string, top: number, hem: number, flare: number, open: [number, number] | undefined, cloth = true, rows = 3, kz = 1) => {
    // stacked rings so the cloth grid has rows to bend
    const rings: { y: number; r: R4 }[] = [];
    for (let i = 0; i <= rows; i++) {
      const u = i / rows;
      const y = top + (hem - top) * u;
      const k = 1.06 + (flare - 1.06) * Math.pow(u, 0.85);
      const baseX = u < 0.3 ? P.waistX + (P.hipsX - P.waistX) * (u / 0.3) : P.hipsX;
      rings.push({ y, r: [0, bz * 0.3 * (1 - u), baseX * k * (1 + bz * 0.4 * (1 - u)), (u < 0.3 ? P.waistZ : P.hipsZ) * k * kz + bz * 0.3 * (1 - u)] });
    }
    for (let i = 0; i < rows; i++) add('skirt', bone, mat, rings[i + 1].y, rings[i].y, rings[i + 1].r, rings[i].r, { caps: 'none', inner: true, open, cloth, ch: 0.42, group: 'skirt' + mat, sides: 10 });
  };
  const collar = (h: number, k: number, open: [number, number], mat = 'coat') => {
    const nb = P.neckBase, nw = P.hu * (P.giant ? 0.3 : 0.23) * (0.8 + 0.2 * (P.look.build || 1));
    add('collar', 'chest', mat, nb - 0.03 * B, nb + h, [0, -0.012 * B, nw * 1.45 * k, P.chestZ * 0.66 * k], [0, -0.02 * B, nw * 1.35 * k, nw * 1.25 * k], { caps: 'none', inner: true, open, sides: 10 });
  };
  const epaulettes = () => {
    for (const s of [1]) {
      void s;
      add('epaulette', 'armL', 'gold', P.shoulderY + 0.005 * B, P.shoulderY + 0.035 * B, [P.shX + P.armX * 0.1, 0, P.armX * 1.5, P.armX * 1.2], null, { mirror: true, ch: 0.5, data: { fringe: 1 } });
    }
  };
  const pauldron = (k = 1.6, mat = 'metal') => {
    add('pauldron', 'armL', mat, P.shoulderY - P.arm * 0.16, P.shoulderY + 0.06 * B, [P.shX + P.armX * 0.15, 0, P.armX * k, P.armX * k * 1.05], [P.shX - P.armX * 0.1, 0, P.armX * k * 0.65, P.armX * k * 0.7], { mirror: true, caps: 'top', inner: true, sides: 10, ch: 0.4 });
  };
  switch (o) {
    case 'captainCoat': {
      const long = x.coatLen ?? 1;
      collar(0.09 * hu, 1.12, [0, 0.75]);
      cuffs(0.13 * P.arm, 1.38);
      skirt('coat', 'coat', P.waistY - 0.02 * P.torso, P.kneeY - (0.1 + 0.2 * long) * P.leg * 0.5, 1.5, [0, 0.62]);
      belt('leather', 1.1);
      bootTops();
      if (x.epaulettes) epaulettes();
      break;
    }
    case 'uniform': {
      collar(0.07 * hu, 1.05, [0, 0.35]);
      cuffs(0.08 * P.arm, 1.22);
      skirt('coat', 'coat', P.waistY - 0.02 * P.torso, P.crotchY - 0.12 * P.leg, 1.28, [0, 0.62], true, 2);
      belt('belt', 1.1);
      bootTops();
      if (x.officer) epaulettes();
      break;
    }
    case 'cookApron': {
      skirt('coat', 'apron', P.waistY + 0.02 * P.torso, P.kneeY - 0.02 * P.leg, 1.32, [Math.PI, 1.85], true, 2, 1.1);
      add('neckerchief', 'chest', 'cloth', P.neckBase - 0.05 * B, P.neckBase + 0.01 * B, [0, -0.01 * B, P.hu * 0.32, P.chestZ * 0.62], [0, -0.012 * B, P.hu * 0.26, P.hu * 0.25], { caps: 'none', sides: 10, data: { c: 'acc', pat: 'dots' } });
      // rolled sleeves bunch at the elbow
      add('rolled', 'foreL', 'shirt', P.elbowY - 0.05 * P.arm, P.elbowY + 0.02 * P.arm, [P.shX, 0, P.foreX * 1.22, P.foreX * 1.25], [P.shX, 0, P.armX * 1.12, P.armX * 1.15], { mirror: true, caps: 'none', ch: 0.45 });
      break;
    }
    case 'vest': {
      add('sash', 'hips', 'cloth', P.pelvisY - 0.02 * P.torso, P.pelvisY + 0.1 * P.torso, waist(1.08), waist(1.1), { caps: 'none', ch: 0.45, data: { c: 'acc', pat: 'sash' } });
      spike(add, 'sashEnd', 'coat', 'cloth', [P.waistX * 0.7, P.pelvisY + 0.02 * P.torso, P.waistZ * 0.85 + bz * 0.3], [0.3, -1, 0.15], 0.22 * P.torso + 0.06, 0.035 * B, 0.03 * B, { sides: 4, data: { c: 'acc', pat: 'sash' } }, 0.012 * B);
      add('rolledLeg', 'shinL', 'trousers', P.kneeY - 0.3 * (P.kneeY - P.ankleY), P.kneeY - 0.18 * (P.kneeY - P.ankleY), [P.hipX, 0, P.calfX * 1.15, P.calfX * 1.2], [P.hipX, 0, P.calfX * 1.12, P.calfX * 1.17], { mirror: !x.peg, caps: 'none', ch: 0.45 });
      break;
    }
    case 'robe': {
      collar(0.05 * hu, 1.0, [0, 0.45], 'robe');
      skirt('coat', 'robe', P.waistY - 0.01 * P.torso, P.ankleY + 0.04 * P.leg, 1.75, [0, 0.3], true, 3);
      add('sash', 'hips', 'cloth', P.pelvisY - 0.02 * P.torso, P.pelvisY + 0.12 * P.torso, waist(1.12), waist(1.14), { caps: 'none', ch: 0.45, data: { c: 'acc', pat: 'sash' } });
      // bell sleeves
      add('bell', 'foreL', 'robe', P.wristY - 0.05 * P.arm, P.elbowY - 0.02 * P.arm, [P.shX, 0.01 * B, P.foreX * 2.0, P.foreX * 2.1], [P.shX, 0, P.foreX * 1.18, P.foreX * 1.2], { mirror: true, caps: 'none', inner: true, sides: 10 });
      break;
    }
    case 'armor': {
      add('cuirass', 'chest', 'metal', P.waistY - 0.04 * P.torso, P.shoulderY - 0.02 * P.torso, waist(1.1, 0.005), [0, 0.01 * B, P.bustX * 1.1, P.chestZ * 1.16], { caps: 'none', ch: 0.4, group: 'cuir', data: { rivets: 1 } });
      add('cuirassTop', 'chest', 'metal', P.shoulderY - 0.02 * P.torso, P.shoulderY + 0.03 * B, [0, 0.01 * B, P.bustX * 1.1, P.chestZ * 1.16], [0, -0.004 * B, P.chestTopX * 0.85, P.chestZ * 0.85], { caps: 'none', ch: 0.4, group: 'cuir', data: { rivets: 1 } });
      pauldron(1.75);
      add('bracer', 'foreL', 'leather', P.wristY - 0.01 * B, P.wristY + 0.45 * (P.elbowY - P.wristY), [P.shX, 0, P.foreX * 0.98, P.foreX * 1.02], [P.shX, 0, P.foreX * 1.12, P.foreX * 1.16], { mirror: true, caps: 'none', ch: 0.4, data: { studs: 1 } });
      belt('leather', 1.12);
      skirt('hips', 'tasset', P.pelvisY - 0.04 * P.torso, P.crotchY - 0.16 * P.leg, 1.32, [0, 0.36], false, 1);
      bootTops('shoe');
      break;
    }
    case 'rags': {
      add('ropeBelt', 'hips', 'rope', P.pelvisY - 0.01 * P.torso, P.pelvisY + 0.04 * P.torso, waist(1.07), null, { caps: 'none', ch: 0.45 });
      break;
    }
    case 'harness': {
      belt('leather', 1.12);
      skirt('coat', 'kilt', P.pelvisY - 0.02 * P.torso, P.kneeY + 0.12 * P.leg, 1.3, [0, 0.42], true, 2);
      add('bracer', 'foreL', 'leather', P.wristY - 0.01 * B, P.wristY + 0.5 * (P.elbowY - P.wristY), [P.shX, 0, P.foreX * 0.96, P.foreX * 1.0], [P.shX, 0, P.foreX * 1.12, P.foreX * 1.14], { mirror: true, caps: 'none', ch: 0.4, data: { studs: 1 } });
      add('shoulderPad', 'armR', 'leather', P.shoulderY - P.arm * 0.12, P.shoulderY + 0.05 * B, [-P.shX - P.armX * 0.1, 0, P.armX * 1.45, P.armX * 1.5], [-P.shX + P.armX * 0.2, 0, P.armX * 0.85, P.armX * 0.95], { caps: 'top', inner: true, sides: 10, data: { studs: 1 } });
      break;
    }
    case 'plates': {
      // cogborn: a boxy chest shell, shoulder caps, a hip skirt of plates, vents on the back
      add('chestPlate', 'chest', 'brass', P.waistY + 0.04 * P.torso, P.shoulderY + 0.02 * B, [0, 0.02 * B, P.bustX * 1.12, P.chestZ * 1.22], [0, 0.01 * B, P.bustX * 1.18, P.chestZ * 1.18], { sides: 8, ch: 0.12, caps: 'both', data: { rivets: 1, c: 'prim' } });
      pauldron(1.55, 'brass');
      skirt('hips', 'plate', P.pelvisY, P.crotchY - 0.05 * P.leg, 1.22, undefined, false, 1);
      for (const s of [1, -1]) {
        const p: V3 = [s * P.chestTopX * 0.45, P.bustY, -P.chestZ * 1.1];
        add('vent', 'back', 'iron', p[1], p[1] + 0.2 * P.torso + 0.04, [p[0], p[2] - 0.02 * B, 0.03 * B, 0.03 * B], [p[0], p[2] - 0.05 * B, 0.026 * B, 0.026 * B], { sides: 8, caps: 'both' });
      }
      break;
    }
  }
}
