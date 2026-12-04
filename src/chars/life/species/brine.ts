// SALTCROWN bestiary sculpt recipes (the Wide Brine). Each species is written out by hand for the OddWorld vertebrate
// builder (anatomy/vertebrate.ts): trunk cross-sections, skull family and its proportions, flat painted eyes, ears,
// legs, the coat by zone, the kit's parts, and the parts only this species has (`extra`), each placed on the finished
// surfaces. Nothing is assembled at random: the seed only jitters a cluster's members or a lock's length.
//   woolwyrm   the belly furnace: curly fleece, golden belly scutes, small ram horns, Suffolk face, dopey lids, underbite tooth, stubby wings, tufted tail
//   crabbit    rabbit front, crab back: giant ears, coral saddle shell, two pincer arms
//   bellowhog  the snout is a smith's bellows: pleated leather, brass collar and nozzle on a pumping bone
//   lanternray a manta of the air: lofted pectoral wings, horn lobes, a whip tail, a belly that glows
//   barnacow   a sea cow the sea grows on: barnacle clusters (real cratered cones) and kelp strands
//   gulliath   a rowboat-sized gull: feathered two-bone wings, yellow hooked bill, webbed pink feet
//   puffgrouse a balloon grouse: round speckled body, comb, fanned tail, an air sac that inflates it
//   snapjaw    a moray that is mostly mouth: needle teeth in rows, tube nostrils, a fin ridge nose to tail
import type { SpeciesFn } from './index';
import type { VCtx, VertSpec } from '../anatomy/vertebrate';
import type { V3, Wt } from '../kit';
import type { RampName } from '../lib/palette';
import type { Piece, Chart, Body } from '../anatomy/core';
import { gridSurf } from '../anatomy/core';
import { Px, RP, h3 } from '../anatomy/paint';
import { coatPaint, keratinPaint } from '../anatomy/coat';
import { stalk, horn, sac, curve, fin } from '../anatomy/append';
import { tooth } from '../anatomy/face';
import { onTr, onSk, vT, fleshFlat } from '../anatomy/vparts';
import { newCM, tube, sheetGrid, type Grid, type Ring } from '../cage';
import { fur, hide, scales, wet } from './util';

type C2 = [RampName, number];
type Paint = (c: Chart, p: Piece, b: Body) => void;
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const nrm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const crs = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const sst = (a: number, b: number, x: number) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

/** a painter: one ramp step, optional drawn marks, ink creases, the light kept at `light` */
function paintWith(R: RampName, step: number, o: { light?: number; ink?: number; glow?: (i: number) => boolean; fn?: (px: Px) => void } = {}): Paint {
  const f = (ch: Chart, _p: Piece, b: Body) => {
    const px = new Px(ch, b);
    if (o.light !== undefined) px.lightK = o.light;
    px.base(() => [RP(R), step]);
    o.fn?.(px);
    if (o.ink) px.creaseInk(o.ink);
    px.flush(o.glow ? { glow: o.glow } : {});
  };
  (f as unknown as { tone: { ramp: number[]; step: number } }).tone = { ramp: RP(R), step };
  return f;
}
/** blend two bone weights */
const wt = (a: number, b: number, k: number): Wt => (k <= 0.01 ? [a, 1] : k >= 0.99 ? [b, 1] : [a, 1 - k, b, k]);
/** the snout's front: the centre and half sizes of the skull's last ring (station `st`) */
function snoutRing(X: VCtx, st = 7.2) {
  const pts: V3[] = [];
  for (let j = 0; j <= 6; j++) for (const s of [-1, 1] as const) pts.push(onSk(X, j, s, st).p);
  const c = scl(pts.reduce((a, b) => add(a, b), [0, 0, 0] as V3), 1 / pts.length);
  let rx = 0, ry = 0;
  for (const p of pts) { rx = Math.max(rx, Math.abs(p[0] - c[0])); ry = Math.max(ry, Math.abs(p[1] - c[1])); }
  return { c, rx, ry };
}
/** re-seat a bone at a world rest position (its children keep their offsets) */
function seatBone(X: VCtx, bi: number, p: V3) {
  const b = X.rig.bones[bi], par = b.parent >= 0 ? X.rest[b.parent] : [0, 0, 0];
  const d = sub(p, X.rest[bi]);
  b.pos = sub(p, par) as [number, number, number];
  // children are relative: their rest positions move with it
  const move = (i: number) => { X.rest[i] = add(X.rest[i], d); X.rig.bones.forEach((c, k) => { if (c.parent === i) move(k); }); };
  move(bi);
}

// ================================================================================================ WOOLWYRM
export const woolwyrm: SpeciesFn = (_d, rig) => {
  const W = rig.dims.W;
  const spec: VertSpec = {
    // a barrel of a belly: wide, round and deep, the hips and chest tucked in under the fleece
    trunk: { chest: [0.58, 0.56, 0.72], barrel: [0.84, 0.64, 0.84], waist: [0.82, 0.6, 0.8], hips: [0.62, 0.56, 0.6], prof: ['shoulder', 'barrel', 'barrel', 'hips'], neck: { r0: 1.05, r1: 0.9, dewlap: 0.25 }, tail: { r0: 0.4, taper: 0.7 } },
    head: {
      skull: 'grazer', len: 0.96, wid: 0.98, hgt: 1.06, muzzle: 0.86, pitch: 0.3,
      eyes: { r: 0.34, pupil: 'bar', iris: ['ochre', 5], sclera: ['bone', 5], fwd: 0.52, flat: { wide: 1.04, irisK: 0.56, pupilK: 0.56, lowArch: 0.55, proud: 0.09, face: 0.45 } },
      ears: { len: 0.95, wid: 0.46, up: -0.6, out: 1.0, back: 0.3, cup: 0.4, shape: [0.45, 0.8, 1.0, 0.95, 0.8, 0.55, 0.18], curl: 0.05 },
      nose: 'leather', tongue: 'plain',
    },
    legs: { fore: { kind: 'hoof', r: 1.25 }, hind: { kind: 'hoof', r: 1.3 } },
    coat: {
      base: ['bone', 4], belly: ['ochre', 5], bellyArc: 0.74,
      surf: { body: fur(W, 0.3), belly: scales(W, 0.5, 'scute'), limb: fur(W, 0.25), sock: fur(W, 0.18), face: fur(W, 0.15), muzzle: hide(W, 0.22), ear: fur(W, 0.18) },
      socks: { c: ['fur', 1], h: rig.dims.legLen * 0.95 },
      face: { head: ['fur', 1], ear: ['fur', 1], muzzle: ['fur', 2], chin: ['fur', 1], nose: ['ink', 1] }, horn: ['bone', 3], claw: ['basalt', 2],
    },
    parts: [
      { k: 'tuft', len: 0.62, c: ['bone', 5] },
    ],
    page: 1024, budget: 25000,
    extra: (X) => {
      // the coat: curls drawn into the wool between the locks, the locks themselves, horns, wings
      X.tr.paint = coatPaint(X.C, 'trunk', { light: 0.35, extra: (px) => curlMarks(px, X.W * 0.15, X.seed, RP('bone')) });
      curlCoat(X);
      curlHorns(X, ['sand', 4]);
      stubWings(X);
      // the underbite: one blunt lower tooth standing up past the lip, off centre
      const ch = X.chin, hw = X.hw, hh = X.hh;
      const r0: V3 = add(ch, [hw * 0.13, hh * 0.04, -X.hl * 0.05]);
      X.body.add(tooth({ name: 'underbite', ctrl: [add(r0, [0, -hh * 0.06, 0]), add(r0, [hw * 0.01, hh * 0.12, X.hl * 0.01]), add(r0, [hw * 0.03, hh * 0.27, X.hl * 0.025])], r: hw * 0.07, bone: X.iJ, paint: keratinPaint('bone', 5, { glint: false }) })).reg = 6;
      // a topknot of fleece between the horns, spilling over the brow
      const wp = curlPaint(X.W * 0.11, X.seed + 5);
      const seats: [number, number, number][] = [[0.2, 0.6, 1.0], [0.9, 0.8, 0.85], [0.4, 1.4, 0.8], [1.0, 1.55, 0.62], [0.15, 1.95, 0.55]];
      seats.forEach(([j, st, k], i) => { for (const s of [-1, 1] as const) { if (j < 0.3 && s > 0) continue; const q = onSk(X, j, s, st), R = X.hw * 0.32 * k; X.body.add(sac({ name: 'topknot' + i + s, at: sub(q.p, scl(q.n, R * 0.15)), n: q.n, up: [0, 0, 1], r: [R, R * 0.9, R * 0.62], sink: 0.35, skin: () => [X.iH, 1], paint: wp, levels: 1 })).reg = 5; } });
      // embers banked in the throat: only seen when the jaw drops (the furnace glow; the runtime turns it up to belch)
      const em = mix(X.hinge, X.chin, 0.22);
      X.body.add(sac({ name: 'ember', at: add(em, [0, X.hh * 0.06, 0]), n: [0, 1, 0], up: [0, 0, 1], r: [X.hw * 0.3, X.hw * 0.22, X.hl * 0.2], sink: 0, skin: () => [X.iJ, 0.5, X.iH, 0.5], paint: paintWith('glowAmber', 3, { light: 0, glow: () => true, fn: (px) => px.base((i) => (h3(i, 3, 7) < 0.3 ? [RP('rust'), 4] : undefined)) }), levels: 0 })).reg = 6;
    },
  };
  return spec;
};

/** an integer hash -> [0, 1) */
function hi(a: number, b: number, c: number, sd: number) {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1440662683) + Math.imul(sd, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** curly wool drawn into a chart: each cell of a jittered 3D grid (size cs) is one curl, with a lit crown, a groove
 *  hooked three quarters round it and dark creases where curls meet. `only`: just the texels already on that ramp. */
function curlMarks(px: Px, cs: number, seed: number, only?: number[]) {
  const P = px.gb.P, n = px.n, Ri = only ? px.ramp(only) : -1;
  for (let i = 0; i < n; i++) {
    if (Ri >= 0 && px.rampI[i] !== Ri) continue;
    const x = P[i * 3] / cs, y = P[i * 3 + 1] / cs, z = P[i * 3 + 2] / cs, ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let d1 = 9, d2 = 9, fx = 0, fy = 0, fz = 0, hk = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const cx = ix + a, cy = iy + b, cz = iz + c;
      const qx = cx + 0.15 + 0.7 * hi(cx, cy, cz, seed), qy = cy + 0.15 + 0.7 * hi(cx, cy, cz, seed + 1), qz = cz + 0.15 + 0.7 * hi(cx, cy, cz, seed + 2);
      const d = (qx - x) ** 2 + (qy - y) ** 2 + (qz - z) ** 2;
      if (d < d1) { d2 = d1; d1 = d; fx = x - qx; fy = y - qy; fz = z - qz; hk = hi(cx, cy, cz, seed + 3); } else if (d < d2) d2 = d;
    }
    // no crease network (that reads as cobbles): just the curl, a groove hooked round a lit crown, and a shadow
    // tucked under the hook's open end
    const e = Math.sqrt(d2) - Math.sqrt(d1), r = Math.sqrt(d1);
    if (e < 0.1) continue;
    const ang = Math.atan2(fy, fx + fz) + hk * TAU, sn = Math.sin(ang);
    let st = px.step[i];
    if (r > 0.19 && r < 0.3 && sn > -0.35) st -= 1;
    else if (r < 0.13) st += 1;
    else if (r > 0.3 && r < 0.38 && sn < -0.6) st -= 1;
    px.step[i] = cl(st, 0, 5);
  }
}
/** a wool painter: warm cream, lit on top and a step darker underneath, covered in curls */
function curlPaint(cs: number, seed: number): Paint {
  const f = (ch: Chart, _p: Piece, b: Body) => {
    // (almost no light baked in: the scene's light and the toon pass round each lock off softly)
    const px = new Px(ch, b), N = px.gb.N, B = RP('bone');
    px.lightK = 0.15;
    px.base((i) => { const ny = N[i * 3 + 1]; return [B, ny > 0.3 ? 5 : ny > -0.35 ? 4 : 3]; });
    curlMarks(px, cs, seed);
    px.flush();
  };
  (f as unknown as { tone: { ramp: number[]; step: number } }).tone = { ramp: RP('bone'), step: 4 };
  return f;
}
/** Dumpling's fleece: shingled rows of small rounded locks over the back and flanks, big along the spine and smaller
 *  toward the fleece's lower edge, each tipped back toward the rump; the golden belly is left bare underneath.
 *  Two pieces (the top runs and the flanks) so the triangle budget can coarsen the flanks first. */
function curlCoat(X: VCtx) {
  const W = X.W, mT = newCM(), mS = newCM(), gT: Grid[] = [], gS: Grid[] = [];
  const prof: [number, number][] = [[-0.55, 0.88], [0.12, 1.0], [0.66, 0.74]], C = 7;
  const len = Math.hypot(...sub(onTr(X, 0.5, vT(X, 0)).p, onTr(X, 0.5, vT(X, 1)).p));
  const rows = Math.max(6, Math.round(len / (W * 0.34)) + 1);
  for (let r = 0; r < rows; r++) {
    const t = -0.05 + (r / (rows - 1)) * 1.02, v = vT(X, t), per = 8, off = (r % 2) * 0.5;
    for (let k = 0; k < per; k++) {
      const id = r * 31 + k, u = 0.235 + ((k + off) / per) * 0.53 + (h3(id, 1, X.seed) - 0.5) * 0.03;
      const q = onTr(X, u, v + (h3(id, 2, X.seed) - 0.5) * 0.015);
      const edge = Math.abs(u - 0.5) / 0.265, end = t < 0.06 || t > 0.93 ? 0.8 : 1;
      const rr = W * (0.4 - 0.12 * edge) * (0.72 + 0.5 * h3(id, 3, X.seed)) * end, h = rr * 0.56;
      const ax = nrm(add(q.n, [0, 0, -0.28])), side = nrm(crs(Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], ax)), up = crs(ax, side);
      const at = sub(q.p, scl(q.n, rr * 0.16)), rot = h3(id, 4, X.seed) * TAU;
      const rings: Ring[] = prof.map(([f, kk]) => ({ c: add(at, scl(ax, f * h)), x: side, y: up, pts: Array.from({ length: C }, (_, j) => { const a = (j / C) * TAU + rot; return [Math.sin(a) * rr * kk, Math.cos(a) * rr * kk * 0.92] as [number, number]; }) }));
      const top = Math.abs(u - 0.5) < 0.14;
      (top ? gT : gS).push(tube(top ? mT : mS, rings, { tag: 0, capE: true }));
    }
  }
  const paint = curlPaint(W * 0.13, X.seed + 9);
  X.body.add(<Piece>{ name: 'woolTop', m: mT, grids: gT, levels: 1, skin: X.spine, paint }).reg = 2;
  X.body.add(<Piece>{ name: 'woolSide', m: mS, grids: gS, levels: 1, skin: X.spine, paint }).reg = 2;
}
/** small ram horns curled close against the head: up from the crown, round over and down behind the ear to the cheek */
function curlHorns(X: VCtx, c: C2) {
  const paint = keratinPaint(c[0], c[1], { rings: X.hl * 0.035 });
  for (const s of [-1, 1] as const) {
    const q = onSk(X, 1.0, s, 1.6), R = X.hl * 0.3, c0 = q.p, ctrl: V3[] = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, a = -0.3 + t * 4.9, r = R * (1 - t * 0.5);
      ctrl.push(add(c0, [s * (R * 0.1 + t * R * 0.34), Math.sin(a) * r + R * 0.22, -Math.cos(a) * r * 0.85 + R * 0.32]));
    }
    X.body.add(horn({ name: 'ram' + s, ctrl: [sub(c0, scl(q.n, R * 0.25)), ...ctrl], r0: X.hl * 0.15, skin: () => [X.iH, 1], paint, rings: 1, flat: 0.72, k: 1.3 })).reg = 5;
  }
}
const segD = (p: V3, a: V3, b: V3) => { const ab = sub(b, a), t = cl(dot(sub(p, a), ab) / (dot(ab, ab) || 1e-9), 0, 1); return Math.hypot(...sub(p, add(a, scl(ab, t)))); };
/** Dumpling's wings: far too small for her. A stubby arm, four thick finger bones and a scalloped leather membrane,
 *  dusky rose-brown at the root warming to ochre at the rim (her belly's gold), set high on the shoulders. */
function stubWings(X: VCtx) {
  for (const wi of X.rig.wings) {
    const s = Math.sign(X.rig.bones[wi].pos[0]) || 1, wb = X.rest[wi], span = X.L * 0.17, T = X.L * 0.16;
    const wrist = add(wb, [s * span * 0.42, span * 0.16, T * 0.04]);
    const tips: V3[] = [add(wb, [s * span * 1.0, span * 0.4, -T * 0.06]), add(wb, [s * span * 1.02, span * 0.08, -T * 0.42]), add(wb, [s * span * 0.84, -span * 0.08, -T * 0.76]), add(wb, [s * span * 0.52, -span * 0.12, -T * 0.98])];
    const w: Wt = [wi, 1], R = X.D.lt * 0.25;
    const bone = fleshFlat(['clay', 3]);
    X.body.add(stalk({ name: 'sarm' + s, path: curve([add(wb, [-s * R, 0, 0]), add(wb, [s * span * 0.2, span * 0.1, T * 0.04]), wrist], 6), r: (t) => R * (1.1 - t * 0.45), around: 6, skin: () => w, paint: bone, levels: 1 })).reg = 11;
    tips.forEach((tp, k) => X.body.add(stalk({ name: 'sfing' + s + k, path: curve([wrist, mix(wrist, tp, 0.5), tp], 5), r: (t) => R * 0.38 * (1 - t * 0.6), around: 5, skin: () => w, paint: bone, levels: 1 })).reg = 11);
    X.body.add(horn({ name: 'sthumb' + s, ctrl: [wrist, add(wrist, [s * R * 0.4, R * 1.3, T * 0.08]), add(wrist, [s * R * 0.1, R * 1.9, T * 0.18])], r0: R * 0.45, skin: () => w, paint: keratinPaint('basalt', 3, { glint: false }), rings: 3 })).reg = 11;
    const roots: V3[] = [add(wb, [s * span * 0.06, 0, 0]), mix(wb, wrist, 0.5), wrist, wrist, wrist, add(wb, [s * span * 0.04, -span * 0.05, -T * 0.6])];
    const ends: V3[] = [wrist, tips[0], tips[1], tips[2], tips[3], add(wb, [s * span * 0.22, -span * 0.14, -T * 0.9])];
    const dirs = roots.map((r, k) => nrm(sub(ends[k], r))), lens = roots.map((r, k) => Math.hypot(...sub(ends[k], r)) || 1e-3), side = roots.map(() => [0, 1, 0] as V3);
    const segs: [V3, V3][] = tips.map((tp) => [wrist, tp]);
    const memb: Paint = (ch, _p, b) => {
      const px = new Px(ch, b), P = px.gb.P;
      px.base((i) => {
        const p: V3 = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], t = Math.hypot(...sub(p, wb)) / span;
        for (const [a, c] of segs) if (segD(p, a, c) < R * 0.32) return [RP('clay'), 2];
        return t < 0.5 ? [RP('hide'), 3] : t < 0.74 ? [RP('hide'), 4] : t < 0.9 ? [RP('clay'), 5] : [RP('ochre'), 4];
      });
      px.creaseInk(0.5);
      px.flush();
    };
    (memb as unknown as { tone: { ramp: number[]; step: number } }).tone = { ramp: RP('hide'), step: 4 };
    X.body.add(fin({ name: 'smemb' + s, roots, dirs, lens, side, ray: R * 0.28, web: R * 0.12, scallop: 0.42, steps: 4, skin: () => w, paint: memb, levels: 1 })).reg = 11;
  }
}

// ================================================================================================ CRABBIT
export const crabbit: SpeciesFn = (_d, rig) => {
  const W = rig.dims.W;
  return {
    trunk: { chest: [0.44, 0.5, 0.56], barrel: [0.5, 0.58, 0.6], waist: [0.5, 0.6, 0.56], hips: [0.54, 0.66, 0.54], prof: ['shoulder', 'barrel', 'barrel', 'hips'], neck: { r0: 1.0, r1: 0.85 }, tail: { r0: 0.3, taper: 0.5 } },
    head: {
      skull: 'grazer', len: 0.86, wid: 1.02, hgt: 1.05, muzzle: 0.55, pitch: 0.12,
      eyes: { r: 0.25, pupil: 'round', iris: ['ink', 2], sclera: ['snow', 5], fwd: 0.38, flat: { wide: 1.05, irisK: 0.8, pupilK: 0.55, lowArch: 0.5 } },
      ears: { len: 2.5, wid: 0.58, up: 1.0, out: 0.32, back: 0.42, cup: 0.8, shape: [0.5, 0.85, 1.0, 1.0, 0.92, 0.72, 0.32], curl: 0.18 },
      nose: 'leather', tongue: 'plain', whiskers: 5,
    },
    legs: { fore: { kind: 'paw', r: 0.75 }, hind: { kind: 'paw', r: 1.15 } },
    coat: {
      base: ['sand', 4], belly: ['bone', 5], bellyArc: 0.95,
      surf: { body: fur(W, 0.55), limb: fur(W, 0.35), face: fur(W, 0.3), muzzle: fur(W, 0.18), ear: fur(W, 0.18) },
      face: { muzzle: ['bone', 5], nose: ['flesh', 5], ear: ['sand', 3] }, claw: ['basalt', 2],
    },
    parts: [
      { k: 'carapace', t0: 0.2, t1: 0.98, bands: 4, lift: 1.14, spread: 1.45, c: ['coral', 4], rim: ['coral', 2], dome: true },
      { k: 'tuft', len: 0.45, c: ['bone', 5] },
    ],
    page: 1024,
    extra: (X) => pincers(X),
  };
};
/** two crab pincer arms: shoulder to wrist on the arm bone, a swollen palm and the fixed finger on the forearm, the
 *  movable finger on the pinch bone; coral shell, ink tips, a toothed inner edge */
function pincers(X: VCtx) {
  const shell = paintWith('coral', 4, { ink: 0.7, fn: (px) => { px.pebbles(X.W * 0.04, { depth: 0.5 }); } });
  const fingerP = (root: V3, tip: V3): Paint => paintWith('coral', 4, { ink: 0.8, fn: (px) => {
    const P = px.gb.P, L = Math.hypot(...sub(tip, root));
    for (let i = 0; i < px.n; i++) { const t = dot(sub([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], root), nrm(sub(tip, root))) / L; if (t > 0.72) px.put(i, RP('ink'), 2); else if (t > 0.55) px.put(i, RP('coral'), 2); }
  } });
  const lt = X.D.lt;
  for (const s of [-1, 1] as const) {
    const ia = X.bi('carm' + s), ifo = X.bi('cfore' + s), ip = X.bi('pinch' + s);
    const A = X.rest[ia], F = X.rest[ifo], Pn = X.rest[ip];
    const dir = nrm(sub(Pn, F)), up = nrm(crs(crs(dir, [0, 1, 0]), dir)), side = nrm(crs(up, dir));
    // the arm: buried in the chest, out and down to the wrist
    const arm = curve([add(A, [-s * lt * 0.35, lt * 0.15, -lt * 0.2]), A, add(mix(A, F, 0.5), [s * lt * 0.12, -lt * 0.05, 0]), F], 8);
    X.body.add(stalk({ name: 'carm' + s, path: arm, r: (t) => lt * (0.34 - 0.1 * t) * (Math.abs(t - 0.62) < 0.07 ? 1.12 : 1), around: 7, skin: (q) => (dot(sub(q, A), [0, 0, 1]) < 0 ? [X.bi('chest'), 0.5, ia, 0.5] : [ia, 1]), paint: shell, levels: 0, k: 1 })).reg = 9;
    const Lp = Math.hypot(...sub(Pn, F)), R = lt * 0.62;
    // the palm: a tall swollen pod, flattened side to side
    const palm = [add(F, scl(dir, -Lp * 0.12)), add(F, scl(dir, Lp * 0.25)), add(F, scl(dir, Lp * 0.62)), add(F, scl(dir, Lp * 1.02))];
    X.body.add(stalk({ name: 'cpalm' + s, path: curve(palm, 8), up, r: (t) => R * (0.55 + 0.5 * Math.sin(Math.PI * (0.15 + t * 0.8))), sec: (a) => 0.72 + 0.28 * Math.abs(Math.cos(a)), around: 10, capS: true, skin: () => [ifo, 1], paint: shell, levels: 0, k: 1.2 })).reg = 9;
    // the fixed finger from the palm's upper front, curving in; the movable one from the hinge below, curving up to meet it
    const Lf = Lp * 1.05, fr = add(Pn, scl(up, R * 0.42)), ft = add(add(fr, scl(dir, Lf)), add(scl(up, -R * 0.35), scl(side, -s * R * 0.25)));
    X.body.add(stalk({ name: 'cfix' + s, path: curve([add(fr, scl(dir, -R * 0.4)), fr, add(mix(fr, ft, 0.55), scl(up, R * 0.12)), ft], 7), up, r: (t) => R * 0.36 * (1 - t * 0.85) + 0.002, sec: (a) => 0.7 + 0.3 * Math.abs(Math.cos(a)), around: 6, skin: () => [ifo, 1], paint: fingerP(fr, ft), levels: 0 })).reg = 9;
    const mr = add(Pn, scl(up, -R * 0.38)), mt = add(add(mr, scl(dir, Lf * 0.96)), add(scl(up, R * 0.32), scl(side, -s * R * 0.25)));
    X.body.add(stalk({ name: 'cmov' + s, path: curve([add(mr, scl(dir, -R * 0.35)), mr, add(mix(mr, mt, 0.5), scl(up, -R * 0.14)), mt], 7), up, r: (t) => R * 0.33 * (1 - t * 0.85) + 0.002, sec: (a) => 0.7 + 0.3 * Math.abs(Math.cos(a)), around: 6, skin: () => [ip, 1], paint: fingerP(mr, mt), levels: 0 })).reg = 9;
  }
}

// ================================================================================================ BELLOWHOG
export const bellowhog: SpeciesFn = (_d, rig) => {
  const W = rig.dims.W;
  return {
    trunk: { chest: [0.54, 0.64, 0.78], barrel: [0.56, 0.62, 0.82], waist: [0.5, 0.56, 0.7], hips: [0.5, 0.6, 0.62], prof: ['shoulder', 'barrel', 'barrel', 'hips'], neck: { r0: 1.2, r1: 1.05, dewlap: 0.4 }, tail: { r0: 0.16, taper: 0.72 } },
    head: {
      skull: 'suid', len: 1.0, wid: 1.0, hgt: 0.95, muzzle: 0.72, pitch: 0.14,
      eyes: { r: 0.13, pupil: 'round', iris: ['fur', 1], sclera: ['bone', 5], fwd: 0.3, flat: { wide: 1.2, irisK: 0.78, pupilK: 0.48, lowArch: 0.45 } },
      ears: { len: 1.25, wid: 0.78, up: 0.45, out: 0.75, back: -0.55, cup: 0.45, shape: [0.55, 0.9, 1.0, 0.92, 0.72, 0.42, 0.1], curl: -0.25 },
      nose: 'none', teeth: { canine: 0.22 }, tongue: 'plain',
    },
    legs: { fore: { kind: 'hoof', r: 0.95 }, hind: { kind: 'hoof', r: 1.0 } },
    coat: {
      base: ['flesh', 5], belly: ['plum', 5], back: ['hide', 4], bellyArc: 0.85,
      pattern: { kind: 'blotches', c: ['hide', 3], scale: 1.1, on: { head: true, limbs: true } },
      surf: { body: hide(W, 0.55, 0.9), limb: hide(W, 0.4), face: hide(W, 0.4, 0.6), ear: hide(W, 0.3) },
      socks: { c: ['hide', 3], h: rig.dims.legLen * 0.35 },
      face: { muzzle: ['flesh', 5], ear: ['plum', 5] }, claw: ['basalt', 2],
    },
    parts: [{ k: 'crest', t0: -0.1, t1: 0.72, h: 0.2, kind: 'bristle', c: ['hide', 1] }],
    page: 1024,
    extra: (X) => bellows(X),
  };
};
/** the bellows snout: a pleated leather accordion from the nose plane (base on the bellows bone, front on the nozzle
 *  bone, so moving the nozzle squeezes the pleats), a brass collar and a brass nozzle */
function bellows(X: VCtx) {
  const iB = X.bi('bellows'), iN = X.bi('nozzle');
  const front = snoutRing(X, 7.0), back = snoutRing(X, 6.0);
  const ax = nrm(sub(front.c, back.c)), c0 = add(front.c, scl(ax, -X.hl * 0.05));
  const rx = Math.max(front.rx, X.hw * 0.42), ry = Math.max(front.ry, X.hh * 0.28), Lb = X.hl * 0.85, Ln = X.hl * 0.3;
  seatBone(X, iB, c0); seatBone(X, iN, add(c0, scl(ax, Lb)));
  const flatK = ry / rx, sec = (a: number) => 1 / Math.sqrt((Math.cos(a) / flatK) ** 2 + Math.sin(a) ** 2);
  const N = 7, pleat = (t: number) => { const f = (t * N) % 1; return 1 - 2 * Math.abs(f - 0.5); };
  const path = Array.from({ length: 4 * N + 3 }, (_, i) => add(c0, scl(ax, Lb * (i / (4 * N + 2)))));
  const leather = paintWith('clay', 2, { ink: 0.5, fn: (px) => {
    const P = px.gb.P;
    for (let i = 0; i < px.n; i++) { const t = dot(sub([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], c0), ax) / Lb, f = (t * N) % 1; if (f < 0.12 || f > 0.92) { px.put(i, RP('ink'), 1); px.mark[i] = 0; } else if (Math.abs(f - 0.5) < 0.12) px.mark[i] += 1; }
  } });
  X.body.add(stalk({ name: 'bellows', path, r: (t) => rx * (1.02 - 0.22 * t) * (0.86 + 0.2 * pleat(t)), sec, around: 12, capS: false, capE: false, skin: (p) => wt(iB, iN, cl(dot(sub(p, c0), ax) / Lb, 0, 1)), paint: leather, levels: 0, k: 1.3 })).reg = 6;
  const brass = paintWith('brass', 4, { ink: 0.9, fn: (px) => px.folds([0, 0, 1], c0, X.hl * 0.05, { depth: 0.6 }) });
  // the collar clamping the leather to the snout, studded
  X.body.add(stalk({ name: 'collar', path: curve([add(c0, scl(ax, -X.hl * 0.04)), add(c0, scl(ax, X.hl * 0.06))], 3), r: () => rx * 1.12, sec, around: 12, capS: false, capE: false, skin: () => [iB, 1], paint: brass, levels: 0 })).reg = 6;
  // the nozzle: a ring then a tapering cone to the mouth
  const n0 = add(c0, scl(ax, Lb * 0.97));
  X.body.add(stalk({ name: 'nozzle', path: curve([n0, add(n0, scl(ax, Ln * 0.25)), add(n0, scl(ax, Ln))], 6), r: (t) => rx * (t < 0.25 ? 0.9 : 0.9 - (t - 0.25) * 0.75), sec, around: 10, capS: true, capE: false, skin: () => [iN, 1], paint: brass, levels: 0 })).reg = 6;
  // the mouth of the nozzle: a dark open ring
  X.body.add(stalk({ name: 'nozmouth', path: [add(n0, scl(ax, Ln * 0.99)), add(n0, scl(ax, Ln * 0.9))], r: () => rx * 0.28, sec, around: 10, capS: false, capE: true, skin: () => [iN, 1], paint: paintWith('ink', 0, { light: 0 }), levels: 0 })).reg = 6;
}

// ================================================================================================ LANTERNRAY
export const lanternray: SpeciesFn = (_d, rig) => {
  const W = rig.dims.W;
  return {
    trunk: { chest: [0.6, 0.32, 0.26], barrel: [0.64, 0.34, 0.28], waist: [0.48, 0.3, 0.24], hips: [0.32, 0.26, 0.2], neck: { r0: 1.5, r1: 1.3 }, tail: { r0: 0.3, taper: 0.62 } },
    head: {
      skull: 'caudate', len: 0.72, wid: 1.4, hgt: 0.62, muzzle: 0.5, pitch: 0.0,
      eyes: { r: 0.12, pupil: 'round', iris: ['ink', 2], sclera: ['glowAmber', 4], fwd: 0.15, flat: { wide: 1.1, irisK: 0.75, pupilK: 0.5 } },
      nose: 'none', tongue: 'plain',
    },
    legs: { fore: { kind: 'paw', r: 0.4 }, hind: { kind: 'paw', r: 0.4 } },
    coat: {
      base: ['slate', 2], belly: ['glowAmber', 3], back: ['violet', 2], bellyArc: 1.35,
      pattern: { kind: 'speckle', c: ['sky', 4], scale: 0.7, on: { head: true, tail: true } },
      surf: { body: wet(W, 0, 0.6), face: wet(W, 0, 0.5), tail: wet(W, 0, 0.4) },
      face: { muzzle: ['slate', 1], chin: ['glowAmber', 3] },
    },
    parts: [],
    page: 1024,
    extra: (X) => {
      // the belly glows through the skin: the trunk's belly zone marked to glow, five pairs of gill slits drawn over it
      const ch = X.at('chest'), hp = X.at('hips');
      X.tr.paint = coatPaint(X.C, 'trunk', {
        glow: (_i, z) => z === 2,
        extra: (px) => {
          const P = px.gb.P;
          for (let i = 0; i < px.n; i++) {
            const x = Math.abs(P[i * 3]), y = P[i * 3 + 1], z = P[i * 3 + 2];
            if (y > ch[1] - X.H * 0.1) continue;
            for (let g = 0; g < 5; g++) { const gz = ch[2] + X.T * 0.12 - g * X.T * 0.07; if (Math.abs(z - gz) < X.T * 0.012 && x > X.W * 0.12 && x < X.W * 0.3) { px.put(i, RP('ink'), 1); px.mark[i] = 0; } }
          }
          void hp;
        },
      });
      mantaWings(X); hornLobes(X);
    },
  };
};
/** a manta's pectoral wings: lofted airfoils from the flank out to a swept tip, inner and outer bones */
function mantaWings(X: VCtx) {
  const ch = X.at('chest'), hp = X.at('hips'), iC = X.bi('chest');
  for (const s of [-1, 1] as const) {
    const wi = X.rig.wings.find((w) => Math.sign(X.rig.bones[w].pos[0]) === s) ?? X.rig.wings[0], wo = X.bi('wingB' + s);
    const m = newCM(), rows: V3[][] = [], NS = 8, NC = 6;
    const span = X.W * 1.6, x0 = X.W * 0.28, zL0 = ch[2] + X.T * 0.32, zT0 = hp[2] - X.T * 0.05, y0 = mix(ch, hp, 0.5)[1] - X.H * 0.04;
    for (let k = 0; k <= NS; k++) {
      const u = k / NS, x = s * (x0 + u * span);
      const zL = zL0 - Math.pow(u, 1.25) * X.T * 0.95, zT = zT0 + (zL0 - X.T * 0.98 - zT0) * Math.pow(u, 0.7) + Math.sin(Math.PI * u) * X.T * 0.12;
      const zt = Math.min(zL - X.T * 0.03, zT), chord = zL - zt, th = X.H * (0.16 - 0.13 * u) + 0.004, yc = y0 - u * u * X.H * 0.18;
      const ring: V3[] = [];
      for (let c = 0; c <= NC; c++) { const f = c / NC; ring.push([x, yc + th * 2.2 * Math.sqrt(Math.max(0, f)) * (1 - f) * 0.9, zL - f * chord]); }
      for (let c = NC - 1; c >= 1; c--) { const f = c / NC; ring.push([x, yc - th * 1.1 * Math.sqrt(Math.max(0, f)) * (1 - f), zL - f * chord]); }
      rows.push(ring);
    }
    const g = sheetGrid(m, rows, { tag: 0, out: (p) => [0, p[1] - y0, 0], wrapCols: true, capE: true });
    const paint: Paint = (chh, _p, b) => {
      const px = new Px(chh, b), P = px.gb.P, N = px.gb.N;
      px.base((i) => {
        const x = Math.abs(P[i * 3]), z = P[i * 3 + 2], top = N[i * 3 + 1] > 0, u = (x - x0) / span;
        if (!top) return [RP('glowAmber'), u < 0.3 ? 3 : 4 - Math.round(u)];
        const cx = Math.floor(x / (X.W * 0.09)), cz = Math.floor(z / (X.W * 0.09)), hs = h3(cx, cz, 11);
        const spot = hs < 0.3 && Math.hypot((x / (X.W * 0.09)) % 1 - 0.5, (z / (X.W * 0.09)) % 1 - 0.5) < 0.22;
        return spot ? [RP('sky'), 4] : [RP(u > 0.75 ? 'violet' : 'slate'), 2];
      });
      px.creaseInk(0.8);
      px.flush({ glow: (i) => N[i * 3 + 1] < -0.3 && Math.abs(P[i * 3]) < x0 + span * 0.25 });
    };
    X.body.add(<Piece>{ name: 'mwing' + s, m, grids: [g], levels: 0, k: 1.2, skin: (p) => { const u = (Math.abs(p[0]) - x0) / span; const kin = sst(-0.05, 0.25, u), kout = sst(0.35, 0.8, u); return kin < 0.01 ? [iC, 1] : kout > 0.01 ? [wi, 1 - kout, wo, kout] : [iC, 1 - kin, wi, kin]; }, paint }).reg = 11;
  }
}
/** the two curled horn-lobes beside the mouth */
function hornLobes(X: VCtx) {
  const fr = snoutRing(X, 6.6);
  for (const s of [-1, 1] as const) {
    const b = add(fr.c, [s * fr.rx * 0.95, 0, -X.hl * 0.05]), L = X.hl * 0.75;
    const ctrl: V3[] = [add(b, [-s * L * 0.1, 0, -L * 0.15]), b, add(b, [s * L * 0.18, -L * 0.05, L * 0.4]), add(b, [s * L * 0.08, -L * 0.22, L * 0.72]), add(b, [-s * L * 0.08, -L * 0.3, L * 0.62])];
    X.body.add(horn({ name: 'lobe' + s, ctrl, r0: X.hh * 0.42, flat: 0.45, skin: () => [X.iH, 1], paint: paintWith('slate', 2, { ink: 0.8 }), k: 1 })).reg = 5;
  }
}

// ================================================================================================ BARNACOW
export const barnacow: SpeciesFn = (_d, rig) => {
  const W = rig.dims.W;
  return {
    trunk: { chest: [0.5, 0.62, 0.74], barrel: [0.56, 0.6, 0.84], waist: [0.52, 0.56, 0.76], hips: [0.54, 0.62, 0.64], prof: ['shoulder', 'barrel', 'barrel', 'hips'], neck: { r0: 1.0, r1: 0.82, dewlap: 0.55 }, tail: { r0: 0.2, taper: 0.82 } },
    head: {
      skull: 'grazer', len: 1.0, wid: 1.02, hgt: 1.0, muzzle: 0.95, pitch: 0.32,
      eyes: { r: 0.15, pupil: 'round', iris: ['fur', 1], sclera: ['bone', 5], fwd: 0.25, flat: { wide: 1.2, irisK: 0.75, pupilK: 0.5, lowArch: 0.55 } },
      ears: { len: 0.85, wid: 0.55, up: 0.1, out: 1.0, back: 0.25, cup: 0.6, shape: [0.4, 0.8, 1.0, 0.95, 0.75, 0.45, 0.12] },
      nose: 'leather', tongue: 'plain',
    },
    legs: { fore: { kind: 'hoof', r: 1.05 }, hind: { kind: 'hoof', r: 1.1 } },
    coat: {
      base: ['teal', 4], belly: ['bone', 4], back: ['teal', 3], bellyArc: 0.9,
      pattern: { kind: 'blotches', c: ['bone', 5], scale: 1.4, on: { head: true, limbs: true } },
      surf: { body: fur(W, 0.22), limb: fur(W, 0.16), face: fur(W, 0.14), muzzle: hide(W, 0.3), ear: fur(W, 0.15) },
      socks: { c: ['teal', 2], h: rig.dims.legLen * 0.28 },
      face: { muzzle: ['flesh', 5], nose: ['plum', 4] }, horn: ['bone', 4], claw: ['basalt', 2],
    },
    parts: [
      { k: 'horn', at: 'crown', len: 0.4, r: 0.14, rise: 0.55, out: 0.9, back: -0.15, curl: 0.5, c: ['bone', 4] },
      { k: 'tuft', len: 0.55, c: ['teal', 1] },
    ],
    page: 1024, budget: 15000,
    extra: (X) => barnacles(X),
  };
};
/** one barnacle: a six-plated cone flaring from a buried base, its rim folding over into a crater, the lid deep inside */
function barnacle(m: ReturnType<typeof newCM>, base: V3, n: V3, r: number, h: number, seed: number): Grid {
  const x = nrm(crs(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n)), y = crs(n, x);
  const prof: [number, number][] = [[-0.3, 1.04], [0.0, 1.0], [0.4, 0.8], [0.78, 0.58], [0.95, 0.46], [0.9, 0.3], [0.62, 0.22]];
  const C = 8, tw = h3(seed, 1, 5) * TAU, lean = (h3(seed, 2, 5) - 0.5) * 0.3;
  const rings: Ring[] = prof.map(([hf, rf]) => ({
    c: add(add(base, scl(n, hf * h)), scl(x, lean * hf * r)), x, y,
    pts: Array.from({ length: C }, (_, j) => { const a = (j / C) * TAU + tw, k = rf * r * (1 + 0.1 * Math.cos(a * 6 - tw) + (hf > 0.9 ? 0 : 0.04 * Math.sin(a * 3 + seed))); return [Math.sin(a) * k, Math.cos(a) * k]; }),
  }));
  return tube(m, rings, { tag: 0, capS: false, capE: true });
}
function barnacles(X: VCtx) {
  const sites: { q: { p: V3; n: V3; du: V3; dv: V3 }; n: number; size: number; head?: boolean; kelp?: number }[] = [];
  const tr = (u: number, t: number) => onTr(X, u, vT(X, t));
  sites.push({ q: tr(0.5, 0.12), n: 9, size: 1.0, kelp: 2 }, { q: tr(0.36, 0.2), n: 7, size: 0.85, kelp: 1 }, { q: tr(0.66, 0.24), n: 6, size: 0.8 },
    { q: tr(0.44, 0.5), n: 8, size: 0.9, kelp: 2 }, { q: tr(0.6, 0.78), n: 6, size: 0.75, kelp: 1 }, { q: tr(0.22, 0.46), n: 5, size: 0.7 }, { q: tr(0.8, 0.6), n: 5, size: 0.65 });
  sites.push({ q: onSk(X, 0.4, 1, 2.6), n: 5, size: 0.55, head: true }, { q: onSk(X, 2.2, -1, 3.8), n: 3, size: 0.45, head: true });
  const shellP: Paint = (ch, pc, b) => {
    const px = new Px(ch, b), P = px.gb.P, cs = (pc as unknown as { cones: { b: V3; n: V3; r: number; h: number }[] }).cones;
    px.base((i) => {
      const p: V3 = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
      let best = cs[0], bd = 1e9;
      for (const c of cs) { const d = Math.hypot(...sub(p, c.b)) / c.r; if (d < bd) { bd = d; best = c; } }
      const rel = sub(p, best.b), hf = dot(rel, best.n) / best.h, rr = Math.hypot(...sub(rel, scl(best.n, dot(rel, best.n)))) / best.r;
      if (hf > 0.55 && rr < 0.36) return [RP('ink'), hf > 0.85 ? 2 : 1];
      const x = nrm(crs(Math.abs(best.n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], best.n)), a = Math.atan2(dot(rel, crs(best.n, x)), dot(rel, x)), seam = Math.abs(((a / TAU) * 6 + 0.5) % 1 - 0.5) < 0.06;
      if (seam && hf < 0.85) return [RP('stone'), 2];
      return [RP(hf > 0.85 ? 'bone' : 'stone'), hf > 0.85 ? 4 : 4 + (hf > 0.5 ? 1 : 0) - (hf < 0.1 ? 1 : 0)];
    });
    px.creaseInk(0.6);
    px.flush();
  };
  const kelpP = paintWith('moss', 3, { ink: 0.8, fn: (px) => { px.folds([0, 1, 0], [0, 0, 0], X.W * 0.05, { depth: 0.6, wob: 0.4 }); } });
  sites.forEach((S, si) => {
    const m = newCM(), grids: Grid[] = [], cones: { b: V3; n: V3; r: number; h: number }[] = [];
    const t1 = nrm(S.q.du), t2 = nrm(crs(S.q.n, t1)), R0 = X.W * 0.075 * S.size;
    for (let k = 0; k < S.n; k++) {
      const a = k * 2.4 + h3(si, k, 3), d = k === 0 ? 0 : R0 * (0.9 + 0.55 * Math.sqrt(k)), r = R0 * (k === 0 ? 1 : 0.55 + 0.45 * h3(k, si, 9));
      const b = add(add(S.q.p, scl(t1, Math.cos(a) * d)), scl(t2, Math.sin(a) * d)), h = r * (1.0 + 0.5 * h3(si, k, 13));
      const bn = nrm(add(S.q.n, scl(sub(b, S.q.p), 0.8 / Math.max(X.W, 0.1))));
      grids.push(barnacle(m, add(b, scl(bn, -r * 0.15)), bn, r, h, si * 31 + k));
      cones.push({ b, n: bn, r, h });
    }
    const pc: Piece & { cones?: typeof cones } = { name: 'barn' + si, m, grids, levels: 0, k: 1.1, skin: S.head ? () => [X.iH, 1] : X.spine, paint: shellP, noOcc: true };
    pc.cones = cones;
    X.body.add(pc).reg = S.head ? 5 : 2;
    // kelp: flat ribbons hanging off the cluster, swept back and down
    for (let k = 0; k < (S.kelp ?? 0); k++) {
      const r0 = add(S.q.p, scl(t1, (k - 0.5) * R0 * 1.4)), out = nrm([S.q.n[0], 0, S.q.n[2]]), Lk = X.H * (0.55 + 0.3 * h3(si, k, 21));
      const ctrl: V3[] = [add(r0, scl(S.q.n, -R0 * 0.3)), add(r0, scl(S.q.n, R0 * 0.4)), add(add(r0, scl(out, Lk * 0.25)), [0, -Lk * 0.25, -Lk * 0.12]), add(add(r0, scl(out, Lk * 0.32)), [0, -Lk * 0.62, -Lk * 0.25]), add(add(r0, scl(out, Lk * 0.3)), [0, -Lk, -Lk * 0.3])];
      X.body.add(stalk({ name: 'kelp' + si + k, path: curve(ctrl, 10), up: out, r: (t) => X.W * 0.06 * (0.5 + 0.7 * Math.sin(Math.PI * (0.1 + t * 0.8))) * (1 + 0.15 * Math.sin(t * 19)), sec: (a) => 0.12 + 0.88 * Math.abs(Math.sin(a)), around: 6, skin: X.spine, paint: kelpP, levels: 0, k: 0.8 })).reg = 2;
    }
  });
}

// ================================================================================================ GULLIATH
export const gulliath: SpeciesFn = (_d, rig) => {
  const W = rig.dims.W;
  return {
    trunk: { chest: [0.46, 0.52, 0.68], barrel: [0.5, 0.52, 0.68], waist: [0.42, 0.46, 0.56], hips: [0.34, 0.4, 0.38], neck: { r0: 0.92, r1: 0.78 }, tail: { r0: 0.42, taper: 0.62, flat: 0.45 } },
    head: {
      skull: 'canid', len: 0.95, wid: 0.88, hgt: 0.95, muzzle: 1.35, pitch: 0.02,
      eyes: { r: 0.14, pupil: 'round', iris: ['straw', 5], sclera: ['coral', 4], fwd: 0.3, flat: { wide: 1.0, irisK: 0.84, pupilK: 0.36 } },
      nose: 'none', tongue: 'plain',
    },
    legs: { fore: { kind: 'bird', r: 0.6, toes: 3, web: 1 }, hind: { kind: 'bird', r: 0.6, toes: 3, web: 1 } },
    coat: {
      base: ['snow', 5], belly: ['snow', 5], back: ['sky', 3], bellyArc: 1.4,
      surf: { body: scales(W, 0.55, 'shield', { creases: 0.3 }), limb: scales(W, 0.3, 'pebble'), face: scales(W, 0.35, 'shield'), tail: scales(W, 0.6, 'shield') },
      socks: { c: ['coral', 5], h: rig.dims.legLen * 0.75 },
      face: { muzzle: ['ochre', 6], chin: ['ochre', 6] }, claw: ['basalt', 2],
    },
    parts: [
      { k: 'beak', c: ['ochre', 6], hook: 1.5 },
      { k: 'tailFan', size: 0.85, c: ['snow', 5], rays: 9 },
    ],
    page: 1024, budget: 14000,
    extra: (X) => {
      featherWings(X, { chord: 0.3, handK: 1.25, covert: ['sky', 3], sec: ['sky', 3], secTip: ['snow', 5], prim: ['ink', 2], mirror: ['snow', 5], nPrim: 8, primLen: 0.9 });
      // the red spot on the lower bill
      const sp = mix(X.hinge, X.chin, 0.92);
      X.body.add(sac({ name: 'gonys', at: add(sp, [0, -X.hh * 0.02, 0]), n: [0, -1, 0.3], up: [0, 0, 1], r: [X.hw * 0.12, X.hw * 0.1, X.hw * 0.05], sink: 0.5, skin: () => [X.iJ, 1], paint: paintWith('coral', 3, { light: 0.4 }), levels: 0 })).reg = 6;
    },
  };
};
/** feathered two-bone wings: an arm panel (coverts) and a fringe of secondaries on the wing bone, primaries fanned on
 *  the hand bone. Built spread (the flight pose); the runtime folds them along the flank. */
function featherWings(X: VCtx, o: { chord: number; handK: number; covert: C2; sec: C2; secTip?: C2; prim: C2; mirror?: C2; under?: C2; bars?: C2; nPrim: number; primLen: number }) {
  const iC = X.bi('chest');
  for (const wi of X.rig.wings) {
    const s = (Math.sign(X.rig.bones[wi].pos[0]) || 1) as 1 | -1, ih = X.bi('hand' + s);
    const S = X.rest[wi], Wr = X.rest[ih], armL = Math.hypot(...sub(Wr, S)), handL = armL * o.handK, chord = X.L * o.chord;
    const Tip = add(Wr, [s * handL, 0, -handL * 0.12]);
    // 1) the arm panel: a thick airfoil, the leading edge along the bone, coverts painted on top
    {
      const m = newCM(), rows: V3[][] = [], NS = 6, NC = 4;
      for (let k = 0; k <= NS; k++) {
        const u = k / NS, P = mix(add(S, [-s * armL * 0.12, 0, 0]), add(Wr, [s * armL * 0.08, 0, 0]), u), c = chord * (0.72 - 0.22 * u), th = chord * (0.2 - 0.1 * u);
        const ring: V3[] = [];
        for (let j = 0; j <= NC; j++) { const f = j / NC; ring.push(add(P, [0, th * 0.9 * Math.sin(Math.PI * Math.sqrt(f)) * (1 - f * 0.6), chord * 0.08 - f * c])); }
        for (let j = NC - 1; j >= 1; j--) { const f = j / NC; ring.push(add(P, [0, -th * 0.35 * Math.sin(Math.PI * f), chord * 0.08 - f * c])); }
        rows.push(ring);
      }
      const g = sheetGrid(m, rows, { tag: 0, out: (p) => [0, p[1] - S[1], 0], wrapCols: true, capE: true });
      const pt = paintWith(o.covert[0], o.covert[1], { ink: 0.6, fn: (px) => {
        px.scales({ size: chord * 0.16, kind: 'shield', flow: -1, ink: 1.2 });
        const N = px.gb.N; if (o.under) for (let i = 0; i < px.n; i++) if (N[i * 3 + 1] < -0.2) px.put(i, RP(o.under[0]), o.under[1]);
      } });
      X.body.add(<Piece>{ name: 'warm' + s, m, grids: [g], levels: 0, k: 1, skin: (p) => wt(iC, wi, sst(0.0, 0.25, Math.abs(p[0] - S[0]) / armL)), paint: pt }).reg = 11;
    }
    // 2) secondaries: a fringe of overlapping feather tips trailing the arm panel
    {
      const m = newCM(), NS = 12, rows: V3[][] = [[], [], []];
      for (let k = 0; k <= NS; k++) {
        const u = k / NS, P = mix(add(S, [s * armL * 0.05, 0, 0]), add(Wr, [s * armL * 0.06, 0, 0]), u), c = chord * (0.72 - 0.22 * u), tip = (k % 2 ? 0.92 : 1.0) * chord * 0.55;
        rows[0].push(add(P, [0, 0.002, chord * 0.08 - c * 0.7]));
        rows[1].push(add(P, [0, -chord * 0.01, chord * 0.08 - c - tip * 0.5]));
        rows[2].push(add(P, [0, -chord * 0.03, chord * 0.08 - c - tip]));
      }
      const g = sheetGrid(m, rows, { tag: 0, out: () => [0, 1, 0] });
      const z0 = S[2] + chord * 0.08;
      const pt = paintWith(o.sec[0], o.sec[1], { ink: 0.5, fn: (px) => {
        const P = px.gb.P;
        for (let i = 0; i < px.n; i++) {
          const x = Math.abs(P[i * 3] - S[0]), z = z0 - P[i * 3 + 2], fe = (x / (armL / 6.5)) % 1;
          if (fe < 0.08) { px.put(i, RP('ink'), 1); continue; }
          if (o.secTip && z > chord * 0.95) px.put(i, RP(o.secTip[0]), o.secTip[1]);
          if (o.bars && Math.floor(z / (chord * 0.12)) % 2) px.put(i, RP(o.bars[0]), o.bars[1]);
        }
      } });
      X.body.add(<Piece>{ name: 'wsec' + s, m, grids: [g], levels: 0, k: 0.9, skin: (p) => wt(iC, wi, sst(0.0, 0.25, Math.abs(p[0] - S[0]) / armL)), paint: pt }).reg = 11;
    }
    // 3) the hand: a thin covert blade along the bone, then the primaries fanned from it
    {
      const m = newCM(), rows: V3[][] = [], NS = 4;
      for (let k = 0; k <= NS; k++) {
        const u = k / NS, P = mix(add(Wr, [-s * armL * 0.06, 0, 0]), mix(Wr, Tip, 0.75), u), c = chord * (0.5 - 0.3 * u), th = chord * 0.1 * (1 - u * 0.6);
        rows.push([add(P, [0, th, chord * 0.06]), add(P, [0, th * 0.6, -c * 0.5]), add(P, [0, 0, -c]), add(P, [0, -th * 0.3, -c * 0.5])]);
      }
      const g = sheetGrid(m, rows, { tag: 0, out: (p) => [0, p[1] - Wr[1], 0], wrapCols: true, capE: true });
      X.body.add(<Piece>{ name: 'whand' + s, m, grids: [g], levels: 0, k: 0.8, skin: (p) => wt(wi, ih, sst(-0.05, 0.1, (Math.abs(p[0] - Wr[0])) / handL)), paint: paintWith(o.covert[0], o.covert[1], { ink: 0.6 }) }).reg = 11;
      for (let k = 0; k < o.nPrim; k++) {
        const f = k / (o.nPrim - 1), root = add(mix(Wr, Tip, 0.1 + f * 0.62), [0, -0.002 * k, -chord * 0.1]);
        // fanned from pointing back (the innermost) to pointing out along the hand (the tip)
        const ang = 0.3 + f * 1.2, dir: V3 = nrm([s * Math.sin(ang), -0.04, -Math.cos(ang)]);
        const len = X.L * o.primLen * (0.55 + 0.45 * Math.sin(Math.PI * (0.25 + f * 0.6))), wdt = len * 0.13;
        const side = nrm(crs([0, 1, 0], dir)), fm = newCM(), frows: V3[][] = [];
        for (let q = 0; q <= 4; q++) { const t = q / 4, w = wdt * (t < 0.8 ? 1 : 1 - (t - 0.8) * 3.5) * (q === 0 ? 0.6 : 1), c = add(root, scl(dir, len * t)); frows.push([add(c, scl(side, w * 0.4)), add(c, [0, wdt * 0.06, 0]), add(c, scl(side, -w * 0.6))]); }
        const fg = sheetGrid(fm, frows, { tag: 0, out: () => [0, 1, 0] });
        const pt = paintWith(o.prim[0], o.prim[1], { ink: 0.4, fn: (px) => {
          const P = px.gb.P;
          for (let i = 0; i < px.n; i++) {
            const rel = sub([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], root), t = dot(rel, dir) / len, sd = dot(rel, side) / wdt;
            if (Math.abs(sd) < 0.06) { px.put(i, RP('bone'), 3); continue; }
            if (o.mirror && f > 0.55 && Math.abs(t - 0.8) < 0.08 && Math.abs(sd) < 0.4) px.put(i, RP(o.mirror[0]), o.mirror[1]);
            if (o.bars && Math.floor(t * 7) % 2) px.put(i, RP(o.bars[0]), o.bars[1]);
          }
        } });
        X.body.add(<Piece>{ name: 'wprim' + s + k, m: fm, grids: [fg], levels: 0, k: 0.6, skin: () => [ih, 1], paint: pt, noOcc: true }).reg = 11;
      }
    }
  }
}

// ================================================================================================ PUFFGROUSE
export const puffgrouse: SpeciesFn = (_d, rig) => {
  const W = rig.dims.W;
  return {
    trunk: { chest: [0.56, 0.62, 0.72], barrel: [0.62, 0.64, 0.76], waist: [0.58, 0.58, 0.66], hips: [0.46, 0.5, 0.46], neck: { r0: 1.15, r1: 0.92 }, tail: { r0: 0.42, taper: 0.6, flat: 0.5 } },
    head: {
      skull: 'felid', len: 0.82, wid: 0.95, hgt: 1.0, muzzle: 0.45, pitch: 0.05,
      eyes: { r: 0.22, pupil: 'round', iris: ['ink', 2], sclera: ['snow', 5], fwd: 0.3, flat: { wide: 1.0, irisK: 0.82, pupilK: 0.6, lowArch: 0.5 } },
      nose: 'none', tongue: 'plain',
    },
    legs: { fore: { kind: 'bird', r: 0.85, toes: 3 }, hind: { kind: 'bird', r: 0.85, toes: 3 } },
    coat: {
      base: ['rust', 4], belly: ['straw', 5], back: ['soil', 4], bellyArc: 1.1,
      pattern: { kind: 'speckle', c: ['soil', 2], scale: 0.55, on: { head: true, tail: true } },
      surf: { body: scales(W, 0.42, 'shield', { creases: 0.3 }), face: scales(W, 0.3, 'shield'), limb: fur(W, 0.3), tail: scales(W, 0.5, 'shield') },
      face: { muzzle: ['basalt', 4], chin: ['bone', 5], mask: ['soil', 2] }, claw: ['basalt', 2],
    },
    parts: [
      { k: 'beak', c: ['basalt', 4], hook: 0.6 },
      { k: 'tailFan', size: 1.1, c: ['soil', 3], rays: 11 },
      { k: 'feathering', len: 0.35, c: ['straw', 5] },
    ],
    page: 512,
    extra: (X) => {
      featherWings(X, { chord: 0.34, handK: 0.9, covert: ['rust', 4], sec: ['soil', 4], prim: ['soil', 3], bars: ['soil', 2], nPrim: 6, primLen: 0.42 });
      // the red combs over the eyes
      const seat = X.fam.seat!;
      for (const s of [-1, 1] as const) {
        const q = onSk(X, Math.max(0, seat.eye[1] - 1.0), s, seat.eye[0] + 0.1);
        X.body.add(sac({ name: 'comb' + s, at: q.p, n: q.n, up: [0, 0, 1], r: [X.hw * 0.3, X.hw * 0.12, X.hw * 0.1], sink: 0.35, skin: () => [X.iH, 1], paint: paintWith('coral', 4, { ink: 0.5, fn: (px) => px.pebbles(X.hw * 0.05, { depth: 0.8 }) }), levels: 0 })).reg = 5;
      }
      // the air sac: bare orange skin on the breast, stretched big when it gulps air
      const q = onTr(X, 0.0, vT(X, -0.02));
      X.body.add(sac({ name: 'airsac', at: q.p, n: nrm(add(q.n, [0, 0, 0.6])), up: [0, 1, 0], r: [X.W * 0.24, X.W * 0.28, X.W * 0.1], sink: 0.4, skin: () => [X.bi('chest'), 1], paint: paintWith('rust', 5, { ink: 0.5, fn: (px) => px.folds([0, 1, 0], [0, 0, 0], X.W * 0.04, { depth: 0.5 }) }), levels: 0 })).reg = 1;
    },
  };
};

// ================================================================================================ SNAPJAW
export const snapjaw: SpeciesFn = (_d, rig) => {
  const W = rig.dims.W;
  return {
    trunk: { chest: [0.42, 0.52, 0.52], barrel: [0.42, 0.52, 0.52], waist: [0.38, 0.48, 0.48], hips: [0.34, 0.44, 0.44], neck: { r0: 1.05, r1: 1.02 }, tail: { r0: 1.0, taper: 0.88, flat: 0.55 } },
    head: {
      skull: 'lacertid', len: 1.2, wid: 0.95, hgt: 1.05, muzzle: 1.3, pitch: -0.02,
      eyes: { r: 0.13, pupil: 'round', iris: ['straw', 5], sclera: ['straw', 6], fwd: 0.35, flat: { wide: 1.1, irisK: 0.88, pupilK: 0.36, lowArch: 0.4 } },
      nose: 'none', teeth: { canine: 0.3 }, tongue: 'plain',
    },
    legs: { fore: { kind: 'paw', r: 0.3 }, hind: { kind: 'paw', r: 0.3 } },
    coat: {
      base: ['olive', 4], belly: ['straw', 5], back: ['olive', 3], bellyArc: 0.8,
      pattern: { kind: 'blotches', c: ['ochre', 5], scale: 0.9, on: { head: true, tail: true } },
      surf: { body: wet(W, 0.15, 0.7), face: wet(W, 0.1, 0.6), tail: wet(W, 0.15, 0.7) },
      face: { muzzle: ['olive', 3], chin: ['straw', 5] },
    },
    parts: [
      { k: 'crest', t0: -0.4, t1: 1.08, h: 0.32, kind: 'fin', c: ['olive', 3] },
      { k: 'tailFin', h: 0.5, c: ['olive', 3], below: true },
    ],
    page: 1024,
    extra: (X) => {
      // dark spots over the mottle (trunk and head)
      const spots = (px: Px) => { const P = px.gb.P, sz = X.W * 0.13; for (let i = 0; i < px.n; i++) { const x = P[i * 3] / sz, y = P[i * 3 + 1] / sz, z = P[i * 3 + 2] / sz, cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z); if (h3(cx * 7 + cy, cz, 5) < 0.4 && Math.hypot(x - cx - 0.5, y - cy - 0.5, z - cz - 0.5) < 0.3) { px.put(i, RP('olive'), 1); } } };
      X.tr.paint = coatPaint(X.C, 'trunk', { extra: spots });
      // needle teeth: a row along each side of the upper lip and of the jaw, longest at the front
      const seat = X.fam.seat!, tp = keratinPaint('bone', 5, { glint: false });
      for (const s of [-1, 1] as const) {
        for (let k = 0; k < 7; k++) {
          const st = seat.eye[0] + 0.6 + k * ((7.4 - seat.eye[0] - 0.6) / 6), q = onSk(X, 5.4, s, st), L = X.hh * (0.16 + 0.1 * (k / 6)), b0 = add(q.p, scl(q.n, -L * 0.25));
          X.body.add(tooth({ name: 'nu' + s + k, ctrl: [b0, add(b0, [-s * L * 0.08, -L * 0.5, -L * 0.04]), add(b0, [-s * L * 0.14, -L, -L * 0.14])], r: L * 0.14, bone: X.iH, paint: tp })).reg = 6;
        }
        for (let k = 0; k < 6; k++) {
          const t = 0.3 + k * 0.13, p = mix(X.hinge, X.chin, t), wj = X.hw * 0.42 * (1 - t * 0.55), L = X.hh * (0.14 + 0.1 * t), b0 = add(p, [s * wj, X.hh * 0.06, 0]);
          X.body.add(tooth({ name: 'nl' + s + k, ctrl: [b0, add(b0, [-s * L * 0.06, L * 0.5, -L * 0.05]), add(b0, [-s * L * 0.12, L, -L * 0.16])], r: L * 0.14, bone: X.iJ, paint: tp })).reg = 6;
        }
        // tube nostrils at the tip of the snout
        const nq = onSk(X, 1.6, s, 7.1), nd = nrm(add(nq.n, [0, 0.3, 0.9]));
        X.body.add(stalk({ name: 'tnos' + s, path: curve([add(nq.p, scl(nq.n, -X.hw * 0.04)), add(nq.p, scl(nd, X.hw * 0.1)), add(nq.p, scl(nd, X.hw * 0.2))], 4), r: (t) => X.hw * (0.07 - 0.015 * t), around: 6, capE: false, skin: () => [X.iH, 1], paint: paintWith('olive', 3, { ink: 0.8 }), levels: 0 })).reg = 6;
      }
      void gridSurf;
    },
  };
};

export const BRINE_SPECIES: Record<string, SpeciesFn> = { woolwyrm, crabbit, bellowhog, lanternray, barnacow, gulliath, puffgrouse, snapjaw };
