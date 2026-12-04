// SALTCROWN addition to the OddWorld anatomy library: FLAT 2D EYES (owner rule: every eye is painted and flat; no
// eyeballs). An eye is a set of near-flat painted plates laid on one shallow sphere buried in the skull (radius
// FLAT.K x the eye radius, so the plate bulges only ~a fifth of its radius and its rim sinks into the face):
//   white   the sclera plate with an ink rim and a lid shadow, fixed to the head; a skirt tucks the rim into the skull
//   iris    a flat disc on the eye bone (its pivot is the sphere centre, so a gaze turn slides it across the white)
//   pupil   a flat ink disc on the pupil bone (scaled to dilate) and a painted catchlight
//   lids    an upper and a lower lid: thick bands on two slightly larger spheres round the same centre, on the lid and
//           lower-lid bones; turning them about the eye's side axis slides them over the plate (blink, heavy lids,
//           the happy crescent, the angry slant by a roll about the facing axis)
//   X       a knocked-out cross on its own bone, kept collapsed (scale ~0) until a KO
// Everything is painted flat (no baked light) in master-palette ramp steps, like OddWorld's pupil plates.
// The runtime (src/chars/creatures.ts) drives the bones from `flatEyeFrame` (all of it derivable from the rest pose).
import type { V3 } from '../kit';
import { newCM, sheetGrid } from '../cage';
import type { Piece, Chart, Body } from './core';
import { Px, RP } from './paint';
import type { PupilKind } from './head';

type Paint = (c: Chart, p: Piece, b: Body) => void;
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const nrm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const crs = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** the plate sphere's radius over the eye's (vertical) radius, the radii of the layers over the plate's, the open lid
 *  margins (x the half-height angle) */
export const FLAT = { K: 2.6, iris: 1.008, pupil: 1.015, glint: 1.02, x: 1.019, lowIn: 1.024, lowOut: 1.04, upIn: 1.048, upOut: 1.072, margin: 1.06 };

/** the frame of a flat eye: facing axis, side axis (the lids' hinge) and up, all from its facing */
export function flatEyeFrame(ax0: V3) {
  const ax = nrm(ax0), sd = crs([0, 1, 0], ax), side = Math.hypot(sd[0], sd[1], sd[2]) > 0.2 ? nrm(sd) : nrm(crs([0, 0, 1], ax)), up = crs(ax, side);
  return { ax, side, up };
}

export interface FlatEyeSpec {
  name: string;
  /** the seat on the skull's surface, and the way the eye faces (already blended toward the front) */
  at: V3; ax: V3;
  /** vertical radius (m); width over height of the white's ellipse */
  r: number; wide?: number;
  /** which side of the head (-1 left, +1 right): the nose-ward corner for the catchlight */
  s: 1 | -1;
  sclera: [number[], number]; iris: [number[], number];
  /** iris radius over the eye's, pupil radius over the iris's, pupil shape */
  irisK?: number; pupilK?: number; pupil: PupilKind;
  /** how far proud of the skull the plate's centre stands (x r) */
  proud?: number;
  /** painter for the lids (the head's coat); the lash line is drawn over it */
  lidPaint: (extra: (px: Px) => void) => Paint;
  /** the arch of the lower lid's margin (x the half-height angle at the corners): the happy crescent */
  lowArch?: number;
  bones: { head: number; eye: number; pupil: number; lid: number; llid: number; xeye: number };
}
export interface FlatEyeOut { O: V3; pupilAt: V3; R: number; thX: number; thY: number; side: V3; up: V3; ax: V3; pieces: Piece[] }

/** build one flat eye: returns its sphere centre (where the eye, lid, lower-lid and X bones sit), the pupil bone's seat
 *  and the painted pieces (add them to the body) */
export function flatEye(o: FlatEyeSpec): FlatEyeOut {
  const { ax, side, up } = flatEyeFrame(o.ax);
  const r = o.r, R = FLAT.K * r, thY = Math.asin(1 / FLAT.K), thX = Math.asin(Math.min(0.9, (o.wide ?? 1.12) / FLAT.K));
  const apex = add(o.at, scl(ax, r * (o.proud ?? 0.05))), O = sub(apex, scl(ax, R));
  // nose-ward lateral sign along `side`
  const inner = Math.sign(dot(side, [-o.s * 0.6, 0, 1])) || 1;
  /** a point on a sphere round O at radius k*R: lateral angle a (along side), vertical angle b (along up) */
  const on = (a: number, b: number, k: number): V3 => {
    const v = add(scl(ax, Math.cos(b)), scl(up, Math.sin(b)));
    return add(O, scl(nrm(add(scl(v, Math.cos(a)), scl(side, Math.sin(a)))), R * k));
  };
  /** angles of a point round O */
  const ang = (p: V3): [number, number] => { const d = sub(p, O), z = dot(d, ax); return [Math.atan2(dot(d, side), Math.hypot(z, dot(d, up))), Math.atan2(dot(d, up), z)]; };
  const outF = (p: V3) => sub(p, O);
  const pieces: Piece[] = [];
  const B = o.bones;
  const flat = (paint: (px: Px) => void): Paint => (ch, _p, b) => { const px = new Px(ch, b); px.lightK = 0; paint(px); px.flush(); };
  const ring = (f: number, k: number, ex: number, ey: number, N: number, a0 = 0, b0 = 0) => Array.from({ length: N }, (_, j) => { const t = (j / N) * Math.PI * 2; return on(a0 + Math.cos(t) * ex * f, b0 + Math.sin(t) * ey * f, k); });

  // ---------------------------------------------------------------- the white: an elliptic plate, ink rim, skirt
  {
    const m = newCM(), N = 24;
    const rows = [0.22, 0.5, 0.74, 0.9, 1.0].map((f) => ring(f, 1, thX, thY, N));
    // the skirt: past the rim, sunk into the skull (the socket line)
    rows.push(ring(1.12, 1 - 0.14 / FLAT.K, thX, thY, N));
    const g = sheetGrid(m, rows, { tag: 0, out: outF, wrapCols: true, capS: true });
    const [sR, sS] = o.sclera;
    pieces.push({
      name: o.name + 'white', m, grids: [g], levels: 0, k: 3, noOcc: true, reg: 4, skin: () => [B.head, 1],
      paint: flat((px) => {
        const P = px.gb.P;
        for (let i = 0; i < px.n; i++) {
          const [a, b] = ang([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), e = Math.hypot(a / thX, b / thY);
          if (e > 0.9) px.put(i, RP('ink'), e > 1.0 ? 0 : 1);
          // the lid's shadow along the top and a cooler step in the far corners: flat bands, no gradient
          else px.put(i, sR, sS - (b / thY > 0.62 - 0.25 * (a / thX) ** 2 ? 1 : 0));
        }
      }),
    });
  }
  // ---------------------------------------------------------------- the iris and its catchlight (eye bone)
  const thI = thY * (o.irisK ?? 0.62);
  {
    const m = newCM(), N = 18;
    const rows = [0.3, 0.66, 1.0].map((f) => ring(f, FLAT.iris, thI, thI, N));
    const g = sheetGrid(m, rows, { tag: 0, out: outF, wrapCols: true, capS: true });
    const [iR, iS] = o.iris;
    pieces.push({
      name: o.name + 'iris', m, grids: [g], levels: 0, k: 3, noOcc: true, reg: 4, farSkip: true, skin: () => [B.eye, 1],
      paint: flat((px) => {
        const P = px.gb.P;
        for (let i = 0; i < px.n; i++) {
          const [a, b] = ang([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), e = Math.hypot(a, b) / thI;
          // a dark outer ring, the upper half a step darker under the lid, a lit crescent low on the far side
          if (e > 0.84) px.put(i, iR, Math.max(0, iS - 2));
          else px.put(i, iR, iS + (b > thI * 0.12 ? -1 : 0) + (b < -thI * 0.35 && e > 0.5 ? 1 : 0));
        }
      }),
    });
    // the catchlight: a small flat spot high on the outer side, over the pupil's rim
    const gm = newCM(), ga = -inner * thI * 0.34, gb = thI * 0.4, gr = thI * 0.2;
    const grows = [0.45, 1.0].map((f) => ring(f, FLAT.glint, gr * 1.15, gr, 10, ga, gb));
    const gg = sheetGrid(gm, grows, { tag: 0, out: outF, wrapCols: true, capS: true });
    pieces.push({ name: o.name + 'glint', m: gm, grids: [gg], levels: 0, k: 1, noOcc: true, reg: 4, farSkip: true, skin: () => [B.pupil, 1], paint: flat((px) => px.base(() => [RP('snow'), 5])) });
  }
  // ---------------------------------------------------------------- the pupil (pupil bone, scaled to dilate)
  const pupilAt = on(0, 0, FLAT.pupil);
  {
    const m = newCM(), N = 16, pr = thI * (o.pupilK ?? (o.pupil === 'slit' ? 0.9 : o.pupil === 'bar' || o.pupil === 'w' ? 0.92 : 0.5));
    const [ex, ey] = o.pupil === 'slit' ? [0.3, 1] : o.pupil === 'bar' || o.pupil === 'w' ? [1, 0.36] : o.pupil === 'pin' ? [0.5, 0.5] : [1, 1];
    const rows = [0.4, 1.0].map((f) => ring(f, FLAT.pupil, pr * ex, pr * ey, N));
    const g = sheetGrid(m, rows, { tag: 0, out: outF, wrapCols: true, capS: true });
    pieces.push({ name: o.name + 'pupil', m, grids: [g], levels: 0, k: 2, noOcc: true, reg: 4, farSkip: true, skin: () => [B.pupil, 1], paint: flat((px) => px.base(() => [RP('ink'), 0])) });
  }
  // ---------------------------------------------------------------- lids: closed bands (outer face, margin roll, inner face)
  const lid = (lower: boolean) => {
    const m = newCM(), cols = 9, sg = lower ? -1 : 1, kIn = lower ? FLAT.lowIn : FLAT.upIn, kOut = lower ? FLAT.lowOut : FLAT.upOut;
    const arch = lower ? (o.lowArch ?? 0.55) : 0;
    const span = lower ? 1.7 * thY : Math.min(1.45 - FLAT.margin * thY, 2.4 * thY);
    const rows: V3[][] = [];
    for (let c = 0; c < cols; c++) {
      const a = (-1.35 + (2.7 * c) / (cols - 1)) * thX, u = a / thX;
      const marg = FLAT.margin * thY + arch * thY * u * u, root = marg + span;
      const row: V3[] = [];
      for (let q = 0; q <= 4; q++) { const t = root + ((marg - root) * q) / 4; row.push(on(a, sg * t, kOut)); }
      for (let q = 4; q >= 0; q--) { const t = root + ((marg - root) * q) / 4 + 0.04 * thY; row.push(on(a, sg * t, kIn)); }
      rows.push(row);
    }
    const g = sheetGrid(m, rows, { tag: 0, out: outF, wrapCols: true, capS: true, capE: true });
    const lash = (px: Px) => {
      const P = px.gb.P;
      for (let i = 0; i < px.n; i++) {
        const [a, b] = ang([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), u = a / thX;
        const d = sg * b - (FLAT.margin * thY + arch * thY * u * u);
        // the margin and the lid's underside are drawn in the dark line that outlines the eye
        if (d < thY * (lower ? 0.16 : 0.22)) { px.put(i, RP('ink'), lower ? 1 : 0); px.mark[i] = 0; }
      }
    };
    pieces.push({ name: o.name + (lower ? 'llid' : 'lid'), m, grids: [g], levels: 0, k: 1.6, noOcc: true, reg: 4, skin: () => [lower ? B.llid : B.lid, 1], paint: o.lidPaint(lash) });
  };
  lid(false); lid(true);
  // ---------------------------------------------------------------- the KO cross (collapsed until needed)
  {
    const m = newCM(), grids = [];
    for (const dg of [1, -1]) {
      const rows: V3[][] = [[], []];
      for (let q = 0; q <= 6; q++) {
        const t = -0.78 + (1.56 * q) / 6, a = t * thX, b = dg * t * thY;
        // perpendicular offset in angle space
        const nx = -dg * thY, ny = thX, nl = Math.hypot(nx, ny), w = thY * 0.15;
        rows[0].push(on(a + (nx / nl) * w, b + (ny / nl) * w, FLAT.x + (dg > 0 ? 0 : 0.002)));
        rows[1].push(on(a - (nx / nl) * w, b - (ny / nl) * w, FLAT.x + (dg > 0 ? 0 : 0.002)));
      }
      grids.push(sheetGrid(m, rows, { tag: 0, out: outF }));
    }
    pieces.push({ name: o.name + 'ko', m, grids, levels: 0, k: 1, noOcc: true, reg: 4, farSkip: true, skin: () => [B.xeye, 1], paint: flat((px) => px.base(() => [RP('ink'), 0])) });
  }
  return { O, pupilAt, R, thX, thY, side, up, ax, pieces };
}
