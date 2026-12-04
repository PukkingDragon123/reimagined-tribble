// Body plan for the low-poly people (ported from the Gacha Garage people, src/people/body.js + hair.js + acc.js):
// proportions from the rig's skeleton (Dims) and the rigid box segments of the body, hair, hats and garment
// shells in the rest pose (metres, feet on y = 0, facing +z, +x = the character's LEFT). Limb segments are
// authored on the left and mirrored onto the right bones; unlike the original, the mirror gets its own texture
// space so injuries, tattoos and the watch can differ left and right.
import type { Dims, BoneName, RegKey } from '../humanModel';
import type { Seg, GGSpec, Props, BoneKey, SecBone, Dress } from './types';

type Ring = number[]; // [cx, cz, hx, hz]
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Landmark heights / widths for a spec on the rig's skeleton. */
export function ggProps(sp: GGSpec, d: Dims): Props {
  const fem = sp.fem, F = (m: number, f: number) => m + (f - m) * fem;
  const r = d.rest, s = d.s;
  const ht = F(7.3, 7.1);
  // the head bone sits at the jaw hinge (chin + 0.2 head units): stature follows from it
  const H = r.head[1] / (1 - 0.8 / ht);
  const hu = H / ht;
  const w = sp.w;
  const sh = sp.face.shape;
  const P = {
    H, hu, fem, w, s, crown: H, chin: H - hu, sole: sp.sole,
    neckBase: 0.842 * H, shoulderY: r.uarmL[1], bustY: 0.728 * H, waistY: 0.632 * H, pelvisY: 0.588 * H,
    hipY: r.thighL[1], crotchY: Math.min(0.468 * H, r.thighL[1] - 0.075 * s), kneeY: r.shinL[1], ankleY: r.footL[1],
    elbowY: r.farmL[1], wristY: r.handL[1], knuckY: r.fing1L[1], fing2Y: r.fing2L[1], tipY: r.fing2L[1] - 0.052 * s * (1 - 0.06 * fem),
    shX: r.uarmL[0], armZ: r.uarmL[2], hipX: r.thighL[0],
    chestTopX: F(0.077, 0.07) * H * w, bustX: F(0.091, 0.084) * H * w, waistX: F(0.08, 0.066) * H * (w + (w - 1) * 0.6), hipsX: F(0.092, 0.103) * H * w, hipsZ: F(0.059, 0.066) * H * w,
    chestZ: 0.059 * H * w, waistZ: F(0.054, 0.051) * H * w,
    bust: fem > 0.45 ? 0.012 * H * sp.bust : 0, belly: sp.belly * 0.035 * H,
    thighX: F(0.047, 0.051) * H * w, armX: F(0.026, 0.0225) * H * (0.45 + 0.55 * w), footL: F(0.15, 0.14) * H, footX: F(0.03, 0.027) * H,
    hw: hu * F(0.335, 0.322) * sh.wide, hd: hu * 0.42, hcz: 0, zf: 0,
    eyeY: 0, browY: 0, noseY: 0, mouthY: 0, hairY: 0, earTop: 0, earBot: 0, napeY: 0,
    spineJ: r.spine[1], chestJ: r.chest[1], neckJ: r.neck[1], headJ: r.head[1],
  } as Props;
  P.hcz = r.head[2] + 0.12 * hu;
  P.zf = P.hcz + P.hd;
  const fy = (v: number) => P.chin + hu * v;
  const lo = sh.long;
  P.eyeY = fy(0.5 + (lo - 1) * 0.12); P.browY = fy(0.6 + (lo - 1) * 0.08); P.noseY = fy(0.29 * lo); P.mouthY = fy(0.18 * lo); P.hairY = fy(0.86);
  P.earTop = P.browY + hu * 0.02; P.earBot = P.noseY + hu * 0.01; P.napeY = P.chin + hu * 0.12;
  return P;
}

// ------------------------------------------------------------------ segment helpers
interface O { ch?: number; caps?: Seg['caps']; dens?: number; mirror?: boolean; block?: 'face'; rot?: { p: number[]; e: number[] }; cut?: string; inner?: boolean; open?: number; layer?: string }
class Plan {
  S: Seg[] = [];
  mirror = new Set<Seg>();
  add(part: string, bone: BoneKey, mat: string, reg: RegKey, y0: number, y1: number, b: Ring, t?: Ring | null, o: O = {}): Seg {
    const x: Seg = { part, bone, mat, reg, y0, y1, b: [...b], t: [...(t || b)], ch: o.ch ?? 0, caps: o.caps ?? 'both', dens: o.dens ?? 1, block: o.block, rot: o.rot, cut: o.cut, inner: o.inner, open: o.open, layer: o.layer, side: b[0] > 1e-4 ? 1 : b[0] < -1e-4 ? -1 : 0 };
    if (o.mirror) { x.side = 1; this.mirror.add(x); }
    this.S.push(x);
    return x;
  }
  /** split the matching (non-rotated) segments crossing y; returns the upper pieces */
  splitWhere(pred: (s: Seg) => boolean, y: number, onSplit?: (lo: Seg, hi: Seg) => void): Set<Seg> {
    const out: Seg[] = [], his = new Set<Seg>();
    for (const s of this.S) {
      if (pred(s) && !s.rot && s.y0 < y - 1e-4 && s.y1 > y + 1e-4) {
        const [a, b] = splitAt(s, y);
        onSplit?.(a, b);
        if (this.mirror.has(s)) { this.mirror.add(a); this.mirror.add(b); }
        out.push(a, b); his.add(b);
      } else out.push(s);
    }
    this.S = out;
    return his;
  }
}
const grow = (r: Ring, t: number, tz = t): Ring => [r[0], r[1], r[2] + t, r[3] + tz];
/** split a (non-rotated) segment at height y into a lower and an upper piece sharing the cut ring */
function splitAt(s: Seg, y: number): [Seg, Seg] {
  const u = (y - s.y0) / (s.y1 - s.y0);
  const m = s.b.map((v, i) => v + (s.t[i] - v) * u);
  const lo: Seg = { ...s, y1: y, t: m, caps: s.caps === 'both' || s.caps === 'bot' ? 'bot' : 'none' };
  const hi: Seg = { ...s, y0: y, b: [...m], caps: s.caps === 'both' || s.caps === 'top' ? 'top' : 'none' };
  return [lo, hi];
}
// ------------------------------------------------------------------ SALTCROWN anatomy (giants)
// A profile along a body part: keys [y, x scale, z scale, front push, back push] (pushes in metres), smoothly
// interpolated. sculpt() cuts the matching segments at extra heights (new rings where the muscles swell or narrow),
// reshapes every ring by the profile and makes them 16-sided: muscle masses, a belly, tapered limbs.
type Key = [number, number, number, number, number];
const _k: Key = [0, 1, 1, 0, 0];
function profileAt(K: Key[], y: number): Key {
  if (y <= K[0][0]) return K[0];
  for (let i = 0; i < K.length - 1; i++) {
    const a = K[i], b = K[i + 1];
    if (y > b[0]) continue;
    let t = (y - a[0]) / Math.max(1e-6, b[0] - a[0]); t = t * t * (3 - 2 * t);
    for (let j = 1; j < 5; j++) _k[j] = a[j] + (b[j] - a[j]) * t;
    _k[0] = y;
    return _k;
  }
  return K[K.length - 1];
}
/** a ring through a profile key; off-axis pieces (pockets, straps on the trunk) ride the surface instead of growing */
function shapeRing(r: Ring, k: Key, centred = true): Ring {
  const [cx, cz, hx, hz] = r;
  if (!centred) return [cx * k[1], cz + (cz >= 0 ? k[3] : -k[4]), hx, hz];
  return [cx, cz + (k[3] - k[4]) / 2, hx * k[1], hz * k[2] + (k[3] + k[4]) / 2];
}
function sculpt(pl: Plan, pred: (s: Seg) => boolean, ys: number[], K: Key[], round: number) {
  K.sort((a, b) => a[0] - b[0]);
  for (const y of ys) pl.splitWhere(pred, y, (a, b) => { a.blendTop = undefined; b.blendBot = undefined; });
  for (const s of pl.S) {
    if (!pred(s) || s.rot) continue;
    s.b = shapeRing(s.b, profileAt(K, s.y0)); s.t = shapeRing(s.t, profileAt(K, s.y1));
    if (round > 0) { s.round = true; s.ch = Math.max(s.ch, round); }
  }
}
/** the giant trunk: low round belly, rib cage, pec shelf, a heavy upper back and traps that swallow the neck */
function torsoKeys(P: Props, m: number, b: number): Key[] {
  const H = P.H, l = lerp;
  return [
    [P.crotchY, 1, 1, 0, 0],
    [P.hipY, 1.06, 1.02, 0, 0.006 * H * m],
    [l(P.hipY, P.pelvisY, 0.5), 1 + 0.1 * b, 1, 0.024 * H * b, 0.005 * H * m],
    [l(P.pelvisY, P.waistY, 0.35), 1 + 0.2 * b, 1, 0.062 * H * b, 0.002 * H],
    [P.waistY, 1 + 0.13 * b, 1, 0.044 * H * b, 0.003 * H * m],
    [l(P.waistY, P.bustY, 0.62), 1 + 0.07 * m, 1, 0.016 * H * b + 0.004 * H * m, 0.007 * H * m],
    [P.bustY + 0.01 * H, 1 + 0.08 * m, 1, 0.018 * H * m, 0.009 * H * m],
    [l(P.bustY, P.shoulderY, 0.6), 1 + 0.05 * m, 1, 0.007 * H * m, 0.014 * H * m],
    [P.shoulderY, 1 + 0.02 * m, 1, 0, 0.013 * H * m],
    [l(P.shoulderY, P.neckBase, 0.45), 1 + 0.36 * m, 1 + 0.14 * m, 0, 0.012 * H * m],
    [P.neckBase + 0.006 * H, 1 + 0.3 * m, 1 + 0.16 * m, 0, 0.006 * H * m],
  ];
}
function torsoCuts(P: Props) {
  const l = lerp;
  return [l(P.hipY, P.pelvisY, 0.5), l(P.pelvisY, P.waistY, 0.35), l(P.waistY, P.bustY, 0.62), P.bustY + 0.01 * P.H, l(P.bustY, P.shoulderY, 0.6), l(P.shoulderY, P.neckBase, 0.45)];
}
const TRUNK = new Set<BoneKey>(['hips', 'spine', 'chest']);

// ------------------------------------------------------------------ garments: silhouettes
const TOP_T: Record<string, number> = {
  tee: 0.0025, stripe: 0.0025, shirt: 0.003, knit: 0.006, hoodie: 0.009, scrubs: 0.003, uniform: 0.004, coverall: 0.007, guard: 0.005,
  pajama: 0.004, under: 0.001, jumpsuit: 0.006, hazmat: 0.02, bandeau: 0.001, bare: 0, blouse: 0.0025,
  smock: 0.004, rags: 0.003, robe: 0.006, plates: 0.012,
};
const OUTER_T: Record<string, number> = { jacket: 0.009, leather: 0.01, coat: 0.016, labcoat: 0.007, vest: 0.005, frock: 0.013, navy: 0.012, waistcoat: 0.005, apron: 0.003, cuirass: 0.014, harness: 0.002 };
const LEG_T: Record<string, number> = { jeans: 0.004, slacks: 0.004, sweats: 0.008, shorts: 0.005, pajama: 0.006, uniform: 0.006, scrubs: 0.006, jumpsuit: 0.007, coverall: 0.007, guard: 0.006, hazmat: 0.018, brief: 0.001, skirt: 0, breeches: 0.005, slops: 0.01, plates: 0.012, ragpants: 0.005 };

export interface PlanOpts { severed: Set<string>; lod: number }
export interface BodyPlan { segs: Seg[]; pivots: Partial<Record<SecBone, number[]>> }

/** Everything: body + garment shells + hair + hats + accessories. */
export function planBody(sp: GGSpec, P: Props, opts: PlanOpts): BodyPlan {
  const pl = new Plan();
  const { H, hu } = P, h = H;
  const D = sp.dress;
  const hz = D.suit === 'hazmat';
  const pivots: Partial<Record<SecBone, number[]>> = {};
  // ---- garment thickness
  const topK = D.top?.kind ?? '', outK = D.outer?.kind ?? '';
  const tTorso = (TOP_T[topK] ?? 0.003) * (D.top ? 1 : 0) + (OUTER_T[outK] ?? 0) * (D.outer ? 1 : 0);
  const tArm = D.sleeve === 'none' ? 0 : (D.top && D.top.sleeve !== 'none' ? (TOP_T[topK] ?? 0.003) * 0.8 : 0) + (D.outer && D.outer.sleeve !== 'none' ? (OUTER_T[outK] ?? 0) * 0.8 : 0);
  const tLeg = D.bottom ? (LEG_T[D.bottom.kind] ?? 0.004) : 0;
  const cuffY = D.sleeve === 'long' ? P.wristY + 0.008 * h : D.sleeve === 'short' ? P.elbowY + 0.065 * h : D.sleeve === 'cap' ? P.shoulderY - 0.03 * h : Infinity;
  const botHem = botHemOf(D, P);
  const shoe = D.feet?.kind ?? 'bare';
  const hzB = shoe === 'hazmat';
  const bootTop = hzB ? P.kneeY - 0.075 * h : shoe === 'boot' ? P.ankleY + 0.07 * h : shoe === 'tallboot' ? P.kneeY - 0.012 * h : shoe === 'plates' ? P.ankleY + 0.05 * h : 0;
  const gloves = !!D.hands;

  // ================================================================ torso (split at the rig's joints afterwards)
  const torso: Seg[] = [];
  const T = (part: string, y0: number, y1: number, b: Ring, t: Ring, o: O) => { const s = pl.add(part, 'hips', 'body', 'TORSO', y0, y1, grow(b, tTorso * (part === 'hipsLo' ? 0.6 : part === 'traps' ? 0.7 : 1)), grow(t, tTorso * (part === 'hipsLo' ? 0.8 : part === 'traps' ? 0.6 : 1)), o); torso.push(s); return s; };
  const bustRing = (sp.dress.badge ? 0 : P.bust);
  T('hipsLo', P.crotchY - 0.012 * h, P.hipY + 0.012 * h, [0, -0.004 * h, P.hipsX * 0.9, P.hipsZ * 0.92], [0, -0.003 * h, P.hipsX, P.hipsZ], { ch: 0.3 });
  T('hipsUp', P.hipY + 0.012 * h, P.pelvisY + 0.012 * h, [0, -0.003 * h, P.hipsX, P.hipsZ], [0, -0.001 * h, (P.hipsX + P.waistX) / 2 * 1.01, P.waistZ * 1.03], { ch: 0.32, caps: 'top' });
  T('spine', P.pelvisY - 0.008 * h, P.waistY + 0.01 * h, [0, 0.003 * h + P.belly / 2, (P.hipsX + P.waistX) / 2, P.waistZ + P.belly / 2], [0, 0.002 * h + P.belly / 3, P.waistX, P.waistZ + P.belly / 3], { ch: 0.38, caps: 'none' });
  T('chestLo', P.waistY - 0.004 * h, P.bustY, [0, 0.002 * h + P.belly / 3, P.waistX, P.waistZ + P.belly / 3], [0, 0.006 * h + bustRing / 2, P.bustX, P.chestZ + bustRing / 2], { ch: 0.36, caps: 'none' });
  T('chestHi', P.bustY, P.shoulderY + 0.004 * h, [0, 0.006 * h + bustRing / 2, P.bustX, P.chestZ + bustRing / 2], [0, -0.004 * h, P.chestTopX, P.chestZ * 0.8], { ch: 0.42, caps: 'none' });
  T('traps', P.shoulderY - 0.004 * h, P.neckBase + 0.006 * h, [0, -0.004 * h, P.chestTopX * 1.04, P.chestZ * 0.8], [0, -0.009 * h, hu * 0.3, P.chestZ * 0.55], { ch: 0.45, caps: 'top' });
  // split at the spine and chest joints: the cut rings are skinned half to each bone so the torso never cracks
  const isT = (x: Seg) => x.reg === 'TORSO' && x.part !== 'bust';
  pl.splitWhere(isT, P.spineJ, (a, b) => { a.blendTop = 'spine'; b.blendBot = 'hips'; });
  pl.splitWhere(isT, P.chestJ, (a, b) => { a.blendTop = 'chest'; b.blendBot = 'spine'; });
  for (const x of pl.S) if (isT(x)) { const m = (x.y0 + x.y1) / 2; x.bone = m < P.spineJ ? 'hips' : m < P.chestJ ? 'spine' : 'chest'; }
  void torso;
  // SALTCROWN: sculpted anatomy (giants) - the trunk
  const AN = D.anat, am = AN ? AN.mass : 0;
  if (AN) {
    sculpt(pl, isT, torsoCuts(P), torsoKeys(P, am, AN.belly), 0.85);
    // the traps climb the neck (a giant's neck is buried in them): the shoulder line slopes instead of a flat shelf
    const top = P.neckBase + 0.006 * h;
    for (const x of pl.S) if (isT(x) && Math.abs(x.y1 - top) < 1e-4) x.y1 = top + 0.014 * h * am;
  }
  const nTrunk = pl.S.length;
  // a soft bust (the researcher): its own little shell on a spring bone
  if (sp.dress.badge && P.bust > 0) {
    const by = P.bustY + 0.004 * h, z = P.chestZ + 0.004 * h;
    pivots.bust = [0, by + 0.03 * h, z - 0.03 * h];
    for (const sx of [1, -1]) pl.add('bust', 'bust', 'body', 'TORSO', by - 0.048 * h, by + 0.03 * h, [sx * P.bustX * 0.44, z + P.bust * 0.55 + tTorso, P.bustX * 0.36 + tTorso * 0.5, P.bust * 0.75 + 0.006 * h], [sx * P.bustX * 0.42, z - 0.004 * h + tTorso, P.bustX * 0.34, 0.012 * h], { ch: 0.42, caps: 'bot' });
  }
  // ---- neck + head
  const neckR = hz ? 1.25 : 1;
  pl.add('neck', 'neck', 'skin', 'NECK', P.neckBase - 0.03 * h, P.chin + 0.16 * hu, [0, -0.012 * h, hu * lerp(0.225, 0.2, P.fem) * neckR, hu * 0.22 * neckR], [0, -0.008 * h, hu * lerp(0.215, 0.19, P.fem) * neckR, hu * 0.21 * neckR], { ch: 0.38, caps: 'none' });
  const sl = 0.06 * hu; // forehead slope
  const shp = sp.face.shape;
  pl.add('cranium', 'head', 'head', 'HEAD', P.noseY, P.crown, [0, P.hcz, P.hw, P.hd], [0, P.hcz - sl * 0.6, P.hw * 0.9, P.hd - sl * 0.4], { ch: 0.3, block: 'face' });
  const jawTop = P.hw * lerp(0.95, 0.92, P.fem) * shp.cheek, chinW = hu * lerp(0.2, 0.165, P.fem) * shp.jaw * lerp(1, shp.chin, 0.5);
  pl.add('jaw', 'head', 'head', 'HEAD', P.chin, P.noseY + 0.02 * hu, [0, P.zf - 0.02 * hu * shp.chin - 0.15 * hu, chinW, 0.15 * hu], [0, P.zf - 0.33 * hu, jawTop, 0.33 * hu], { ch: 0.36, caps: 'bot', block: 'face' });
  const nk = noseShape(sp.face.nose), nz = lerp(1, 0.84, P.fem);
  pl.add('nose', 'head', 'nose', 'HEAD', P.noseY - 0.012 * hu, P.eyeY - 0.035 * hu, [nk.crook * hu, P.zf + 0.042 * hu * nz * nk.len * (1 - nk.flat * 0.45), 0.062 * hu * nz * nk.w, 0.046 * hu * nz], [nk.crook * hu * 0.4, P.zf + 0.004 * hu + nk.bump * hu, 0.03 * hu * nk.w, 0.02 * hu], { ch: 0.45, caps: 'bot', block: 'face' });
  const ek = earShape(sp.face.ears);
  if (!hz && !D.race?.ears) pl.add('ear', 'head', 'ear', 'HEAD', P.earBot - 0.01 * hu * (ek.size - 1) * 4, P.earTop + 0.01 * hu * (ek.size - 1) * 4, [P.hw + 0.012 * hu * ek.out, P.hcz - 0.1 * hu, 0.04 * hu * ek.size, 0.07 * hu * ek.size], [P.hw + 0.02 * hu * ek.out, P.hcz - 0.12 * hu, 0.045 * hu * ek.size, 0.08 * hu * ek.size], { ch: 0.4, mirror: true, dens: 1.3 });
  // ---- arms (left; mirrored)
  const ax = P.shX, aw = P.armX, az = P.armZ;
  const arm: Seg[] = [];
  arm.push(pl.add('uarm', 'uarmL', 'body', 'ARM_L', P.elbowY - 0.01 * h, P.shoulderY - 0.012 * h, [ax, az, aw * 0.76, aw * 0.8], [ax, az - 0.001 * h, aw * 0.98, aw * 1.04], { ch: 0.34, mirror: true, caps: 'bot' }));
  arm.push(pl.add('uarm', 'uarmL', 'body', 'ARM_L', P.shoulderY - 0.034 * h, P.shoulderY + 0.009 * h, [ax, az - 0.001 * h, aw * 1.0, aw * 1.06], [ax - aw * 0.2, az - 0.002 * h, aw * 0.62, aw * 0.72], { ch: 0.45, mirror: true, caps: 'top' }));
  arm.push(pl.add('farm', 'farmL', 'body', 'ARM_L', P.wristY, P.elbowY + 0.01 * h, [ax, az + 0.004 * h, aw * 0.5, aw * 0.62], [ax, az + 0.001 * h, aw * 0.72, aw * 0.78], { ch: 0.34, mirror: true }));
  // SALTCROWN anatomy: deltoid cap, biceps / triceps, a narrow elbow, forearm mass, a thick wrist
  if (AN) {
    const l = lerp, e = P.elbowY, sh = P.shoulderY, w = P.wristY;
    sculpt(pl, (x) => x.reg === 'ARM_L', [l(e, sh, 0.8), l(e, sh, 0.45), l(w, e, 0.72), l(w, e, 0.3)], [
      [sh + 0.01 * h, 1 + 0.25 * am, 1 + 0.2 * am, 0, 0],
      [sh - 0.035 * h, 1 + 0.38 * am, 1 + 0.3 * am, 0, 0],
      [l(e, sh, 0.8), 1 + 0.12 * am, 1 + 0.1 * am, 0, 0],
      [l(e, sh, 0.45), 1 + 0.2 * am, 1 + 0.18 * am, aw * 0.35 * am, aw * 0.2 * am],
      [e + 0.012 * h, 0.86, 0.86, 0, 0],
      [e - 0.01 * h, 0.9, 0.9, 0, aw * 0.05],
      [l(w, e, 0.72), 1 + 0.38 * am, 1 + 0.24 * am, aw * 0.1 * am, 0],
      [l(w, e, 0.3), 1 + 0.08 * am, 1.02, 0, 0],
      [w, 1 + 0.1 * am, 1 + 0.06 * am, 0, 0],
    ], 0.92);
  }
  // sleeves: the covered part of the arm is a little thicker (split at the cuff)
  void arm;
  if (tArm > 0 && cuffY < P.shoulderY) {
    const his = pl.splitWhere((x) => x.reg === 'ARM_L', cuffY);
    for (const x of pl.S) {
      if (x.reg !== 'ARM_L' || (x.y0 + x.y1) / 2 < cuffY) continue;
      x.b = grow(x.b, tArm + (his.has(x) ? 0.0015 : 0)); x.t = grow(x.t, tArm); x.layer = 'sleeve';
      if (his.has(x)) x.caps = x.caps === 'top' ? 'both' : 'bot';
    }
  }
  // hands
  const hzG = D.hands?.kind === 'hazmat';
  const hzz = az + 0.004 * h, hs = lerp(1, 0.92, P.fem), gt = gloves ? (hzG ? 0.0055 : 0.0025) : 0;
  pl.add('palm', 'handL', 'hand', 'HAND_L', P.knuckY - 0.004 * h, P.wristY + 0.004 * h, [ax - 0.001 * h, hzz, 0.0085 * h + gt, 0.0255 * h * hs + gt], [ax, hzz, 0.0085 * h + gt, 0.021 * h * hs + gt], { ch: 0.25, mirror: true, dens: 1.25 });
  pl.add('fingers', 'fing1L', 'hand', 'HAND_L', P.fing2Y, P.knuckY + 0.002 * h, [ax - 0.003 * h, hzz + 0.003 * h, 0.0066 * h + gt, 0.0235 * h * hs + gt], [ax - 0.002 * h, hzz + 0.002 * h, 0.0074 * h + gt, 0.0245 * h * hs + gt], { ch: 0.25, mirror: true, dens: 1.25, caps: 'none' });
  pl.add('fingers', 'fing2L', 'hand', 'HAND_L', P.tipY, P.fing2Y + 0.002 * h, [ax - 0.004 * h, hzz + 0.004 * h, 0.006 * h + gt, 0.021 * h * hs + gt], [ax - 0.003 * h, hzz + 0.003 * h, 0.0066 * h + gt, 0.0235 * h * hs + gt], { ch: 0.25, mirror: true, dens: 1.25, caps: 'bot' });
  pl.add('thumb', 'thumbL', 'hand', 'HAND_L', P.wristY - 0.042 * h * hs, P.wristY - 0.004 * h, [ax - 0.006 * h, hzz + 0.024 * h * hs, 0.0052 * h + gt, 0.0058 * h + gt], [ax - 0.003 * h, hzz + 0.018 * h * hs, 0.0062 * h + gt, 0.0072 * h + gt], { ch: 0.3, mirror: true, dens: 1.25, rot: { p: [ax, P.wristY, hzz + 0.02 * h], e: [-0.25, 0, 0.12] } });
  if (AN) {
    // a giant's hand has weight: a deep palm, a knuckle ridge, four separate thick fingers, a heavy thumb
    sculpt(pl, (x) => x.part === 'palm' && x.reg === 'HAND_L', [], [[P.wristY + 0.004 * h, 1 + 0.2 * am, 1.02, 0, 0], [P.knuckY - 0.004 * h, 1 + 0.32 * am, 1.04, 0, 0]], 0.6);
    const fs = pl.S.filter((x) => x.part === 'fingers' && x.reg === 'HAND_L');
    pl.S = pl.S.filter((x) => !fs.includes(x));
    // z runs from the little finger (back) to the index finger (front, by the thumb)
    const FL = [0.8, 0.96, 1, 0.92];
    for (const f of fs) for (let j = 0; j < 4; j++) {
      const off = -0.75 + 0.5 * j, tip = f.caps === 'bot';
      const fr = (r: number[]): Ring => [r[0], r[1] + r[3] * off, r[2] * (1 + 0.22 * am), r[3] * 0.24];
      const y0 = tip ? f.y1 - (f.y1 - f.y0) * FL[j] : f.y0;
      pl.add('fingers', f.bone, 'hand', 'HAND_L', y0, f.y1, fr(f.b), fr(f.t), { ch: 0.6, mirror: true, dens: f.dens, caps: f.caps });
    }
    for (const x of pl.S) if (x.part === 'thumb' && x.reg === 'HAND_L') { x.b = [x.b[0], x.b[1], x.b[2] * 1.25, x.b[3] * 1.2]; x.t = [x.t[0], x.t[1], x.t[2] * 1.25, x.t[3] * 1.2]; x.ch = 0.6; }
  }
  if (gloves) pl.add('cuff', 'farmL', 'hand', 'HAND_L', P.wristY - 0.004 * h, P.wristY + (hzG ? 0.07 : 0.03) * h, [ax, az + 0.004 * h, aw * 0.56 + gt * 2.2, aw * 0.68 + gt * 2.2], [ax, az + 0.003 * h, aw * (hzG ? 0.7 : 0.6) + gt * 2.2, aw * (hz ? 0.78 : 0.7) + gt * 2.2], { ch: 0.36, mirror: true, dens: 1.1, caps: 'top' });
  if (D.wrist && !gloves) pl.add('watch', 'farmL', 'acc', 'WATCH', P.wristY + 0.008 * h, P.wristY + 0.022 * h, [ax, az + 0.004 * h, aw * 0.58 + 0.0035, aw * 0.68 + 0.0035], null, { ch: 0.4, dens: 1.6 });
  // ---- legs (left; mirrored)
  const lx = P.hipX, tw = P.thighX, mid = P.kneeY - 0.1 * h;
  const leg: Seg[] = [];
  leg.push(pl.add('thigh', 'thighL', 'body', 'LEG_L', P.kneeY - 0.012 * h, P.hipY + 0.03 * h, [lx, 0.002 * h, tw * 0.64, tw * 0.68], [lx + 0.004 * h, -0.002 * h, tw, tw * 1.02], { ch: 0.34, mirror: true, caps: 'bot' }));
  leg.push(pl.add('calf', 'shinL', 'body', 'LEG_L', mid, P.kneeY + 0.01 * h, [lx, -0.005 * h, tw * 0.64, tw * 0.7], [lx, 0.001 * h, tw * 0.6, tw * 0.64], { ch: 0.36, mirror: true, caps: 'none' }));
  leg.push(pl.add('shin', 'shinL', 'body', 'LEG_L', P.ankleY - 0.006 * h, mid, [lx, 0, tw * 0.37, tw * 0.42], [lx, -0.005 * h, tw * 0.64, tw * 0.7], { ch: 0.34, mirror: true, caps: 'none' }));
  // SALTCROWN anatomy: glutes, quads with the teardrop above the knee, a calf, a heavy lower leg and ankle
  if (AN) {
    const l = lerp, k = P.kneeY, hp = P.hipY, a = P.ankleY;
    sculpt(pl, (x) => x.reg === 'LEG_L', [l(k, hp, 0.7), l(k, hp, 0.25), k - 0.06 * h, l(a, mid, 0.35)], [
      [hp + 0.03 * h, 1 + 0.04 * am, 1 + 0.06 * am, 0, tw * 0.08 * am],
      [l(k, hp, 0.7), 1 + 0.14 * am, 1 + 0.12 * am, tw * 0.14 * am, 0],
      [l(k, hp, 0.25), 1 + 0.06 * am, 1 + 0.04 * am, tw * 0.08 * am, 0],
      [k + 0.01 * h, 0.9, 0.92, 0, 0],
      [k - 0.012 * h, 0.9, 0.92, tw * 0.04, 0],
      [k - 0.06 * h, 1 + 0.2 * am, 1 + 0.28 * am, 0, tw * 0.2 * am],
      [l(a, mid, 0.35), 1 + 0.18 * am, 1 + 0.14 * am, 0, 0],
      [a - 0.006 * h, 1 + 0.28 * am, 1 + 0.22 * am, 0, 0],
    ], 0.92);
  }
  // trousers / boots: split at the hem and the boot top, thicken what is covered
  void leg;
  if (tLeg > 0 && botHem > P.ankleY + 0.02 * h && botHem < P.hipY) { const his = pl.splitWhere((x) => x.reg === 'LEG_L', botHem); for (const x of his) x.caps = x.caps === 'top' ? 'both' : 'bot'; }
  if (bootTop > 0) { pl.splitWhere((x) => x.reg === 'LEG_L', bootTop); }
  for (const x of pl.S) {
    if (x.reg !== 'LEG_L') continue;
    const m = (x.y0 + x.y1) / 2;
    let t = 0;
    if (tLeg > 0 && m > botHem) t += tLeg;
    if (bootTop > 0 && m < bootTop) { t += hzB ? 0.012 : shoe === 'tallboot' || shoe === 'plates' ? 0.008 : 0.006; if (Math.abs(x.y1 - bootTop) < 1e-4) x.caps = x.caps === 'bot' ? 'both' : 'top'; }
    if (t) { x.b = grow(x.b, t); x.t = grow(x.t, t); }
  }
  const fl = P.footL, fx = P.footX + (shoe === 'boot' || shoe === 'tallboot' || shoe === 'plates' ? 0.004 : shoe === 'sneaker' ? 0.002 : 0) + (hzB ? 0.01 : 0), fz0 = -0.24 * fl, sole = P.sole;
  const fk = hzB ? 1.06 : 1;
  pl.add('foot', 'footL', 'shoe', 'FOOT_L', -sole, P.ankleY + 0.012 * h, [lx + 0.003 * h, fz0 + 0.36 * fl * fk, fx, 0.36 * fl * fk], [lx + 0.002 * h, fz0 + 0.2 * fl, fx * 0.72, 0.18 * fl], { ch: 0.3, mirror: true });
  pl.add('toe', 'footL', 'shoe', 'FOOT_L', -sole, 0.026 * h + (hzB ? 0.01 : 0), [lx + 0.004 * h, fz0 + 0.84 * fl * fk, fx * 1.02, 0.16 * fl * fk], [lx + 0.004 * h, fz0 + 0.8 * fl * fk, fx * 0.92, 0.15 * fl * fk], { ch: 0.45, mirror: true });

  // ================================================================ garment extras
  hairSegs(pl, sp, P, pivots);
  accSegs(pl, sp, P, pivots, tTorso, tArm, bootTop);
  if (D.race) raceSegs(pl, D.race, P, tTorso);

  // SALTCROWN anatomy: what was hung on the trunk afterwards (belts, collars, straps, pockets) follows the sculpt
  if (AN) {
    const K = torsoKeys(P, am, AN.belly).sort((a, b) => a[0] - b[0]);
    for (let i = nTrunk; i < pl.S.length; i++) {
      const x = pl.S[i];
      if (x.rot || !TRUNK.has(x.bone) || x.reg === 'TORSO') continue;
      const c = Math.abs(x.b[0]) < 1e-4 && Math.abs(x.t[0]) < 1e-4;
      x.b = shapeRing(x.b, profileAt(K, x.y0), c); x.t = shapeRing(x.t, profileAt(K, x.y1), c);
    }
  }
  // ---- mirror the left side onto the right bones / regions (own texture space)
  const out: Seg[] = [];
  for (const s of pl.S) {
    out.push(s);
    if (!pl.mirror.has(s)) continue;
    const m: Seg = {
      ...s, side: -1, bone: (s.bone.endsWith('L') ? s.bone.slice(0, -1) + 'R' : s.bone) as BoneKey, reg: (s.reg.endsWith('_L') ? s.reg.slice(0, -2) + '_R' : s.reg) as RegKey,
      b: [-s.b[0], s.b[1], s.b[2], s.b[3]], t: [-s.t[0], s.t[1], s.t[2], s.t[3]],
      rot: s.rot ? { p: [-s.rot.p[0], s.rot.p[1], s.rot.p[2]], e: [s.rot.e[0], -s.rot.e[1], -s.rot.e[2]] } : undefined,
    };
    out.push(m);
  }
  // ---- SALTCROWN: a wooden peg below one knee (the shin bone carries it, so the knee still bends)
  let segs = out;
  if (D.peg) segs = pegLeg(segs, D.peg, P);
  // ---- limb loss: severed parts (and what hangs off them) are not built
  const gone = goneBones(opts.severed);
  return { segs: gone.size ? segs.filter((s) => !gone.has(s.bone as BoneName)) : segs, pivots };
}

/** bones that are not built for a set of severed body parts (items' part keys) */
export function goneBones(sev: Set<string>): Set<BoneName> {
  const g = new Set<BoneName>();
  for (const p of sev) {
    const sd = p.endsWith('_l') ? 'L' : p.endsWith('_r') ? 'R' : '';
    if (!sd) continue;
    const k = p.slice(0, -2);
    const add = (...b: string[]) => b.forEach((x) => g.add((x + sd) as BoneName));
    if (k === 'uarm') add('uarm', 'farm', 'hand', 'fing1', 'fing2', 'thumb');
    else if (k === 'farm') add('farm', 'hand', 'fing1', 'fing2', 'thumb');
    else if (k === 'hand') add('hand', 'fing1', 'fing2', 'thumb');
    else if (k === 'thigh') add('thigh', 'shin', 'foot');
    else if (k === 'shin') add('shin', 'foot');
    else if (k === 'foot') add('foot');
  }
  return g;
}

/** where the trousers end (SALTCROWN: knee breeches, calf-length slops) */
export function botHemOf(D: GGSpec['dress'], P: Props): number {
  const h = P.H, bk = D.bottom?.kind;
  if (bk === 'breeches') return P.kneeY - 0.035 * h;
  if (bk === 'slops') return P.kneeY - 0.115 * h;
  if (bk === 'ragpants') return P.kneeY - 0.095 * h;
  return D.legsKind === 'shorts' ? P.kneeY + 0.05 * h : D.legsKind === 'pants' ? P.ankleY + 0.01 * h : D.legsKind === 'brief' ? P.crotchY - 0.01 * h : Infinity;
}

/** SALTCROWN: swap the shin and foot of one leg for a turned wooden peg in a strapped leather knee cup */
function pegLeg(segs: Seg[], side: 'L' | 'R', P: Props): Seg[] {
  const h = P.H, sx = side === 'L' ? 1 : -1, bone = ('shin' + side) as BoneKey, reg = ('LEG_' + side) as RegKey;
  const out = segs.filter((s) => !((s.bone === bone || s.bone === 'foot' + side) && (s.part === 'calf' || s.part === 'shin' || s.part === 'foot' || s.part === 'toe')));
  const lx = sx * P.hipX, tw = P.thighX;
  const mk = (part: string, y0: number, y1: number, b: Ring, t: Ring, ch: number, dens = 1.2): Seg => ({ part, bone, mat: 'acc', reg, y0, y1, b, t, ch, caps: 'both', dens, side: sx });
  const cupY = P.kneeY - 0.075 * h;
  out.push(mk('pegCup', cupY, P.kneeY + 0.012 * h, [lx, -0.003 * h, tw * 0.6, tw * 0.62], [lx, 0, tw * 0.75, tw * 0.77], 0.4));
  out.push(mk('peg', 0.03 * h, cupY + 0.004 * h, [lx + sx * 0.002 * h, 0.004 * h, 0.0105 * h, 0.0105 * h], [lx, 0, 0.018 * h, 0.018 * h], 0.42, 1.4));
  out.push(mk('pegFoot', -P.sole, 0.034 * h, [lx + sx * 0.002 * h, 0.004 * h, 0.012 * h, 0.012 * h], [lx + sx * 0.002 * h, 0.004 * h, 0.0118 * h, 0.0118 * h], 0.42, 1.4));
  return out;
}

/** nose shapes (humanLooks NOSES): width, length, crooked x, bridge bump, flatness */
export function noseShape(n: number) {
  switch (n) {
    case 1: return { w: 0.88, len: 0.78, crook: 0, bump: 0, flat: 0 };
    case 2: return { w: 1.28, len: 0.95, crook: 0, bump: 0, flat: 0.25 };
    case 3: return { w: 0.95, len: 1.22, crook: 0, bump: 0, flat: 0 };
    case 4: return { w: 1.08, len: 1.0, crook: 0.012, bump: 0.008, flat: 0.1 };
    case 5: return { w: 1.0, len: 1.18, crook: 0, bump: 0.016, flat: 0 };
    case 6: return { w: 1.32, len: 0.7, crook: 0.006, bump: 0, flat: 0.6 };
    default: return { w: 1, len: 1, crook: 0, bump: 0, flat: 0 };
  }
}
/** ear shapes (humanLooks EARS): how far out, size */
export function earShape(n: number) {
  switch (n) {
    case 1: return { out: 0.6, size: 0.84 };
    case 2: return { out: 1.7, size: 1.16 };
    case 3: return { out: 1.2, size: 1.06 };
    default: return { out: 1, size: 1 };
  }
}

// ================================================================ hair and hats (hair.js)
/** Cranium cross-section at height y, grown by (ex, ez) and shifted by dz. */
function cs(P: Props, y: number, ex = 0, ez = 0, dz = 0): Ring {
  const sl = 0.06 * P.hu, t = Math.max(0, Math.min(1, (y - P.noseY) / (P.crown - P.noseY)));
  return [0, P.hcz - sl * 0.6 * t + dz, P.hw * (1 - 0.1 * t) + ex, P.hd - sl * 0.4 * t + ez];
}
/** Grow a top section so it still encloses the cranium's crown (no scalp poking through). */
function enclose(P: Props, c: Ring, m = 0.01 * P.hu, ch = 0.3): Ring {
  const k = cs(P, P.crown);
  m += Math.max(0, ch - 0.3) * 0.22 * P.hu;
  const front = Math.max(c[1] + c[3], k[1] + k[3] + m), back = Math.min(c[1] - c[3], k[1] - k[3] - m);
  return [c[0], (front + back) / 2, Math.max(c[2], k[2] + m), (front - back) / 2];
}

/** our hair styles onto the original's shells */
function hairStyleOf(st: string): { g: string; vol: number; flags: string } {
  switch (st) {
    case 'short': return { g: 'sidepart', vol: 1, flags: '' };
    case 'long': return { g: 'long', vol: 1, flags: '' };
    case 'buzz': return { g: 'buzz', vol: 1, flags: '' };
    case 'shaved': return { g: 'buzz', vol: 0.5, flags: 'shaved' };
    case 'bald': return { g: 'bald', vol: 1, flags: '' };
    case 'ponytail': return { g: 'ponytail', vol: 1, flags: '' };
    case 'curly': return { g: 'perm', vol: 0.75, flags: '' };
    case 'afro': return { g: 'perm', vol: 1.45, flags: 'afro' };
    case 'bob': return { g: 'bob', vol: 1, flags: '' };
    case 'receding': return { g: 'short', vol: 0.8, flags: 'receding' };
    case 'undercut': return { g: 'short', vol: 1.15, flags: 'undercut' };
    case 'spiky': return { g: 'messy', vol: 1.1, flags: 'spiky' };
    case 'mohawk': return { g: 'mohawk', vol: 1, flags: '' };
    case 'cornrows': return { g: 'buzz', vol: 1.2, flags: 'cornrows' };
    case 'mullet': return { g: 'short', vol: 1, flags: 'mullet' };
    case 'topknot': return { g: 'bun', vol: 1, flags: 'top' };
    case 'bun': return { g: 'bun', vol: 1, flags: '' };
    case 'wavy': return { g: 'long', vol: 1.15, flags: 'wavy' };
    case 'none': return { g: 'none', vol: 1, flags: '' };
    default: return { g: 'sidepart', vol: 1, flags: '' };
  }
}
export const hairShell = hairStyleOf;

function hairSegs(pl: Plan, sp: GGSpec, P: Props, pivots: Partial<Record<SecBone, number[]>>) {
  const hu = P.hu, D = sp.dress;
  const { g: st0, vol: v0, flags } = hairStyleOf(sp.hair.style);
  let st = st0;
  const vol = v0 * (sp.hair.volume || 1);
  const hatKind = D.hat ? D.hat.kind : D.hatFlat ? 'flat' : '';
  const hz = D.suit === 'hazmat';
  const add = (part: string, bone: BoneKey, mat: string, y0: number, y1: number, b: Ring, t: Ring | null, o: O = {}) => pl.add(part, bone, mat, mat === 'hair' ? 'HAIR' : 'HAT', y0, y1, b, t, o);
  // a cosmetic hat or the hazmat hood presses the hair flat: only a thin cap shows (or nothing under the hood)
  if (hz) st = 'none';
  else if (hatKind === 'flat' && st !== 'bald' && st !== 'none') st = 'flat';
  const cap = (th: number, y0: number, o: { dz?: number; round?: number; ch?: number } = {}) => add('hairCap', 'head', 'hair', y0, P.crown + th * 0.9, cs(P, y0, th, th, o.dz || 0), (() => { const c = cs(P, P.crown, th * 0.75, th * 0.8, (o.dz || 0) - th * 0.15); c[2] *= o.round ?? 0.9; c[3] *= o.round ?? 0.9; return enclose(P, c, 0.004 * hu, o.ch ?? 0.38); })(), { ch: o.ch ?? 0.38, caps: 'top' });
  const sides = (th: number, y0: number, y1: number, zf: number, flare = 0, cut?: string) => {
    const zb = P.hcz - P.hd - th * 0.6, mid = (zf + zb) / 2, hzz = (zf - zb) / 2;
    const x0 = cs(P, y0)[2], x1 = cs(P, y1)[2];
    add('hairSide', 'head', 'hair', y0, y1, [x0 + th * (0.5 + flare) - 0.004, mid, th * (0.5 + flare) + 0.004, hzz], [x1 + th * 0.5 - 0.004, mid, th * 0.5 + 0.004, hzz], { ch: 0.3, mirror: true, caps: 'bot', cut });
  };
  const back = (th: number, y0: number, y1: number, w = 1, flare = 0, bone: BoneKey = 'head') => {
    const c0 = cs(P, y0), c1 = cs(P, y1);
    add('hairBack', bone, 'hair', y0, y1, [0, c0[1] - c0[3] + 0.03 * hu - th * (1 + flare) / 2, (c0[2] + th) * w + flare * th, th * (1 + flare) / 2 + 0.03 * hu], [0, c1[1] - c1[3] + 0.03 * hu - th / 2, (c1[2] + th) * w, th / 2 + 0.03 * hu], { ch: 0.35, caps: 'bot' });
  };
  const bangs = (yb: number, w = 0.86, th = 0.035 * hu, cut = 'straight') => {
    const c = cs(P, P.hairY);
    add('bangs', 'head', 'hair', yb, P.hairY + 0.06 * hu, [0, P.zf + th / 2 - 0.01 * hu, P.hw * w, th / 2], [0, c[1] + c[3] + th / 2 - 0.004, c[2] * w * 0.98, th / 2], { ch: 0.3, caps: 'bot', cut });
  };
  const tail = (len: number, w: number, x: number, y: number, z: number) => {
    pivots.hair = [x, y, z];
    add('tail', 'hair', 'hair', y - len, y + 0.02 * hu, [x, z - 0.03 * hu, w * 0.55, w * 0.5], [x, z, w, w * 0.9], { ch: 0.4, rot: { p: [x, y, z], e: [-0.12, 0, 0] } });
  };
  const hatOn = hatKind && hatKind !== 'flat';
  if (!hatOn) {
    if (st === 'short' || st === 'sidepart') {
      const recede = flags === 'receding';
      cap(0.05 * hu * vol, P.hairY - 0.015 * hu + (recede ? 0.07 * hu : 0), { dz: 0.005 * hu - (recede ? 0.03 * hu : 0) });
      if (flags !== 'undercut') sides(0.032 * hu, P.earTop - 0.03 * hu, P.hairY, P.zf - 0.2 * hu);
      else sides(0.01 * hu, P.earTop - 0.03 * hu, P.hairY - 0.04 * hu, P.zf - 0.2 * hu);
      back(flags === 'undercut' ? 0.012 * hu : 0.04 * hu, P.napeY, P.hairY);
      if (st === 'sidepart' && !recede) add('fringe', 'head', 'hair', P.hairY - 0.07 * hu, P.hairY + 0.07 * hu, [sp.hair.part * P.hw * 0.32, P.zf + 0.012 * hu, P.hw * 0.42, 0.022 * hu], [sp.hair.part * P.hw * 0.28, P.zf - 0.01 * hu, P.hw * 0.52, 0.03 * hu], { ch: 0.4, caps: 'none', cut: 'swept' });
      if (flags === 'mullet') { pivots.hair = [0, P.napeY + 0.05 * hu, P.hcz - P.hd]; back(0.04 * hu, P.chin - 0.3 * hu, P.napeY + 0.05 * hu, 0.9, 0.2, 'hair'); }
    } else if (st === 'buzz') {
      cap(0.016 * hu * vol, P.hairY - 0.01 * hu, { round: 0.95 });
      sides(0.012 * hu, P.earTop - 0.02 * hu, P.hairY, P.zf - 0.2 * hu);
      back(0.014 * hu, P.napeY, P.hairY);
    } else if (st === 'messy') {
      const th = 0.07 * hu * vol;
      cap(th, P.hairY - 0.03 * hu, { dz: 0.006 * hu, round: 0.88, ch: 0.45 });
      sides(0.028 * hu, P.earTop, P.hairY, P.zf - 0.19 * hu, 0, flags === 'spiky' ? 'messy' : undefined);
      back(0.04 * hu, P.napeY - 0.02 * hu, P.hairY, 1, 0.15);
      bangs(P.browY + 0.06 * hu, 0.88, 0.04 * hu, 'messy');
      if (flags === 'spiky') for (const [x, z] of [[0, 0.1], [-0.4, 0], [0.4, 0], [0, -0.3], [-0.3, -0.5], [0.3, -0.5]]) add('hairCap', 'head', 'hair', P.crown - 0.02 * hu, P.crown + 0.16 * hu, [x * P.hw, P.hcz + z * P.hd, 0.08 * hu, 0.08 * hu], [x * P.hw * 1.15, P.hcz + z * P.hd * 1.1, 0.012 * hu, 0.012 * hu], { ch: 0.4, caps: 'both' });
    } else if (st === 'mohawk') {
      sides(0.01 * hu, P.earTop - 0.02 * hu, P.hairY - 0.05 * hu, P.zf - 0.2 * hu);
      back(0.01 * hu, P.napeY, P.hairY - 0.05 * hu);
      const c0 = cs(P, P.hairY);
      add('hairCap', 'head', 'hair', P.hairY - 0.04 * hu, P.crown + 0.2 * hu, [0, c0[1] - 0.02 * hu, 0.07 * hu, c0[3] + 0.02 * hu], [0, P.hcz - 0.04 * hu, 0.03 * hu, P.hd * 0.9], { ch: 0.35, caps: 'top' });
    } else if (st === 'bob' || st === 'long' || st === 'ponytail' || st === 'bun') {
      const tight = st === 'ponytail' || st === 'bun';
      const th = (tight ? 0.035 : 0.055) * hu * vol;
      cap(th, P.hairY - 0.025 * hu, { dz: 0.004 * hu });
      if (st === 'bob' || st === 'long') {
        const yb = P.chin + (st === 'bob' ? 0.08 : -0.02) * hu;
        sides((st === 'long' ? 0.042 : 0.055) * hu * vol, yb, P.hairY, P.zf - (st === 'long' ? 0.12 : 0.07) * hu, st === 'long' ? 0.15 : 0.35, flags === 'wavy' ? 'curly' : undefined);
        back(0.055 * hu * vol, yb, P.hairY, 1.02, st === 'long' ? 0.2 : 0.35);
        bangs(P.browY + 0.03 * hu, 0.86, 0.04 * hu, st === 'long' && sp.hair.part ? 'side' : 'straight');
        if (st === 'long') {
          // the rest of the length hangs from the nape on the hair bone (it swings and lags the head)
          const w = P.hw * 1.05 * vol, zb = P.hcz - P.hd * 0.86;
          pivots.hair = [0, P.napeY + 0.06 * hu, zb];
          add('hairLong', 'hair', 'hair', P.bustY - 0.03 * P.H, P.napeY + 0.08 * hu, [0, -P.chestZ * 0.62 - 0.03 * hu, w * 1.1, 0.045 * hu * vol], [0, zb - 0.045 * hu, w, 0.06 * hu * vol], { ch: 0.35, caps: 'bot', cut: flags === 'wavy' ? 'curly' : undefined });
        }
      } else {
        sides(0.03 * hu, P.earTop - 0.02 * hu, P.hairY, P.zf - 0.16 * hu);
        back(0.035 * hu, P.napeY, P.hairY);
        bangs(P.browY + 0.05 * hu, 0.84, 0.035 * hu, 'side');
        const zb = P.hcz - P.hd;
        if (st === 'ponytail') tail(P.H * 0.15 * vol, 0.026 * P.H * Math.sqrt(vol), 0, P.eyeY + 0.12 * hu, zb - 0.02 * hu);
        else if (flags === 'top') add('bun', 'head', 'hair', P.crown - 0.04 * hu, P.crown + 0.2 * hu, [0, P.hcz - 0.02 * hu, 0.15 * hu, 0.13 * hu], [0, P.hcz - 0.03 * hu, 0.11 * hu, 0.1 * hu], { ch: 0.45 });
        else add('bun', 'head', 'hair', P.crown - 0.32 * hu, P.crown - 0.02 * hu, [0, zb - 0.06 * hu, 0.17 * hu, 0.13 * hu], [0, zb - 0.02 * hu, 0.14 * hu, 0.11 * hu], { ch: 0.45 });
      }
    } else if (st === 'perm') {
      const th = 0.1 * hu * vol;
      cap(th, P.hairY - 0.04 * hu, { dz: -0.01 * hu, round: 0.85, ch: 0.45 });
      sides(0.07 * hu * vol, P.earBot + 0.06 * hu, P.hairY, P.zf - 0.17 * hu, 0.2);
      back(0.08 * hu * vol, P.napeY + 0.02 * hu, P.hairY, 1.04, 0.2);
      add('fringe', 'head', 'hair', P.hairY - 0.08 * hu, P.hairY + 0.05 * hu, [0, P.zf + 0.01 * hu, P.hw * 0.8, 0.03 * hu], [0, P.zf - 0.02 * hu, P.hw * 0.86, 0.04 * hu], { ch: 0.45, caps: 'none', cut: 'curly' });
    } else if (st === 'bald') {
      sides(0.014 * hu, P.earBot + 0.02 * hu, P.earTop + 0.12 * hu, P.zf - 0.25 * hu);
      back(0.016 * hu, P.napeY, P.earTop + 0.1 * hu);
    } else if (st === 'flat') {
      cap(0.02 * hu, P.hairY - 0.01 * hu, { round: 0.95 });
      sides(0.018 * hu, P.earTop - 0.02 * hu, P.hairY, P.zf - 0.2 * hu);
      back(0.02 * hu, P.napeY, P.hairY);
    }
  }
  // a rounder skull top for bald heads (skin)
  if ((st === 'bald' || st === 'none' || st0 === 'buzz') && !hatOn && !hz) add('scalp', 'head', 'head', P.hairY + 0.02 * hu, P.crown + 0.04 * hu, cs(P, P.hairY + 0.02 * hu, 0.003 * hu, 0.003 * hu), (() => { const c = cs(P, P.crown, 0, 0, -0.04 * hu); c[2] *= 0.62; c[3] *= 0.64; return c; })(), { ch: 0.45, caps: 'top' });
  // facial hair with volume (the rest is painted)
  const fh = sp.face.facial;
  if (!hz && (fh === 'beard' || fh === 'goatee')) {
    const full = fh === 'beard';
    const yT = full ? P.noseY - 0.01 * hu : P.mouthY - 0.03 * hu;
    const jw = P.hw * lerp(0.95, 0.92, P.fem) * 1.02, cw = hu * lerp(0.2, 0.165, P.fem);
    if (full) add('beard', 'head', 'hair', P.chin - 0.07 * hu, yT, [0, P.zf - 0.03 * hu - 0.17 * hu, cw * 1.25, 0.17 * hu], [0, P.zf - 0.3 * hu, jw * 1.04, 0.3 * hu], { ch: 0.38, caps: 'bot', open: 0.92, cut: 'beard' });
    else add('beard', 'head', 'hair', P.chin - 0.05 * hu, yT, [0, P.zf - 0.06 * hu, cw * 0.55, 0.06 * hu], [0, P.zf - 0.04 * hu, cw * 0.62, 0.05 * hu], { ch: 0.4, caps: 'bot', cut: 'beard' });
  }
  if (!hatOn) return;
  // --- hats (hair below the hat band still shows)
  const th = st === 'perm' ? 0.08 * hu : 0.03 * hu;
  const yHat = P.browY + 0.2 * hu;
  if (st !== 'bald' && st !== 'none' && hatKind !== 'hood') {
    sides(0.026 * hu, P.earTop - 0.03 * hu, yHat + 0.015 * hu, P.zf - 0.2 * hu);
    back(0.03 * hu, P.napeY, yHat + 0.015 * hu);
    if (st === 'long' || st === 'bob') {
      const yb = P.chin + (st === 'bob' ? 0.08 : -0.02) * hu;
      back(0.05 * hu * vol, yb, P.napeY + 0.05 * hu, 1.02, 0.25);
      if (st === 'long') { const w = P.hw * 1.05 * vol, zb = P.hcz - P.hd * 0.86; pivots.hair = [0, P.napeY + 0.06 * hu, zb]; add('hairLong', 'hair', 'hair', P.bustY - 0.03 * P.H, P.napeY + 0.08 * hu, [0, -P.chestZ * 0.62 - 0.03 * hu, w * 1.1, 0.045 * hu * vol], [0, zb - 0.045 * hu, w, 0.06 * hu * vol], { ch: 0.35, caps: 'bot' }); }
    }
    if (st === 'ponytail') tail(P.H * 0.15 * vol, 0.026 * P.H * Math.sqrt(vol), 0, P.eyeY + 0.06 * hu, P.hcz - P.hd - 0.02 * hu);
  }
  const y0 = yHat;
  if (hatKind === 'cap') {
    add('hatCrown', 'head', 'hat', y0, P.crown + 0.05 * hu, cs(P, y0, th + 0.012 * hu, th + 0.01 * hu), (() => { const c = cs(P, P.crown, th * 0.6, th * 0.6, -0.02 * hu); c[2] *= 0.82; c[3] *= 0.84; return enclose(P, c, 0.01 * hu, 0.42); })(), { ch: 0.42, caps: 'top' });
    add('visor', 'head', 'hat2', y0 - 0.005 * hu, y0 + 0.022 * hu, [0, P.zf + 0.2 * hu, P.hw * 0.78, 0.2 * hu], [0, P.zf + 0.2 * hu, P.hw * 0.78, 0.2 * hu], { ch: 0.5, rot: { p: [0, y0, P.zf], e: [0.18, 0, 0] } });
  } else if (hatKind === 'beanie') {
    const yb = P.browY + 0.14 * hu;
    add('hatCrown', 'head', 'hat', yb, P.crown + 0.08 * hu, cs(P, yb, th + 0.016 * hu, th + 0.016 * hu), (() => { const c = cs(P, P.crown, th * 0.4, th * 0.4, -0.03 * hu); c[2] *= 0.7; c[3] *= 0.74; return enclose(P, c, 0.012 * hu, 0.5); })(), { ch: 0.48, caps: 'top' });
    add('hatBand', 'head', 'hat', yb - 0.012 * hu, yb + 0.1 * hu, cs(P, yb, th + 0.026 * hu, th + 0.026 * hu), cs(P, yb + 0.1 * hu, th + 0.022 * hu, th + 0.022 * hu), { ch: 0.4, caps: 'bot' });
  } else if (hatKind === 'hardhat' || hatKind === 'helmet' || hatKind === 'riot') {
    const big = hatKind === 'riot' ? 1.15 : 1;
    add('hatCrown', 'head', 'hat', y0, P.crown + 0.1 * hu * big, cs(P, y0, (th + 0.035 * hu) * big, (th + 0.04 * hu) * big), (() => { const c = cs(P, P.crown, th, th, -0.01 * hu); c[2] *= 0.78 * big; c[3] *= 0.8 * big; return enclose(P, c, 0.01 * hu, 0.5); })(), { ch: 0.5, caps: 'top' });
    if (hatKind === 'hardhat') { const c = cs(P, y0, th + 0.07 * hu, th + 0.09 * hu, 0.03 * hu); add('brim', 'head', 'hat2', y0 - 0.02 * hu, y0 + 0.008 * hu, c, c, { ch: 0.45, dens: 0.8 }); }
    else if (hatKind === 'riot') add('visorShield', 'head', 'hat2', P.noseY - 0.1 * hu, y0 + 0.02 * hu, [0, P.zf + 0.06 * hu, P.hw * 1.08, 0.012 * hu], [0, P.zf + 0.07 * hu, P.hw * 1.1, 0.012 * hu], { ch: 0.4, dens: 0.9 });
    else add('hatBand', 'head', 'hat2', y0 - 0.03 * hu, y0 + 0.01 * hu, cs(P, y0, th + 0.045 * hu, th + 0.05 * hu), null, { ch: 0.45, dens: 0.8 });
  } else pirateHat(pl, hatKind, P, th, yHat, pivots, add);
}

/**
 * SALTCROWN hats in the same kit (chamfered prisms painted on the page, alpha-cut silhouettes): the tricorn (brim cocked
 * into three braided walls, a corner over the brow), the bicorne worn athwart (two crescent walls leaning together), the
 * wide straw hat (flat brim, drooping rim), the chef's toque, the knotted bandana with tails on the hair bone, the cloth
 * hood (drape in accSegs), the flat cap. Big brims use the PACK / MASK regions, which pirates leave empty.
 */
type AddFn = (part: string, bone: BoneKey, mat: string, y0: number, y1: number, b: Ring, t: Ring | null, o?: O) => Seg;
export function pirateHatDims(P: Props) {
  const hu = P.hu, yHat = P.browY + 0.2 * hu;
  return { yb: yHat - 0.01 * hu, bicTop: P.crown + 0.42 * hu, bicBot: yHat - 0.04 * hu, bicHalf: P.hw + 0.72 * hu, rin: P.hw + 0.2 * hu, strawR: P.hw + 0.9 * hu };
}
function pirateHat(pl: Plan, k: string, P: Props, th: number, yHat: number, pivots: Partial<Record<SecBone, number[]>>, add: AddFn) {
  const hu = P.hu, G = pirateHatDims(P), yb = G.yb;
  const crown = (y0: number, top: number, grow: number, round: number, dz = -0.015 * hu) => add('hatCrown', 'head', 'hat', y0, top, cs(P, y0, th + grow, th + grow), (() => { const c = cs(P, P.crown, th * 0.7, th * 0.7, dz); c[2] *= round; c[3] *= round + 0.02; return enclose(P, c, 0.012 * hu, 0.45); })(), { ch: 0.45, caps: 'top' });
  if (k === 'tricorn') {
    crown(yb, P.crown + 0.1 * hu, 0.02 * hu, 0.86);
    const rin = G.rin, L = 2 * Math.sqrt(3) * rin, cz = P.hcz;
    for (const a of [Math.PI, Math.PI / 3, -Math.PI / 3]) {
      const rot = { p: [0, yb, cz], e: [0, a, 0] };
      pl.add('brimFloor', 'head', 'hat2', 'PACK', yb - 0.016 * hu, yb, [0, cz + rin * 0.55, L * 0.36, rin * 0.5], [0, cz + rin * 0.55, L * 0.36, rin * 0.5], { ch: 0.2, rot, dens: 0.8 });
      pl.add('brimWall', 'head', 'hat2', 'MASK', yb - 0.014 * hu, yb + 0.34 * hu, [0, cz + rin, L * 0.5, 0.012 * hu], [0, cz + rin + 0.1 * hu, L * 0.53, 0.012 * hu], { ch: 0.3, rot, dens: 0.9 });
    }
  } else if (k === 'bicorne') {
    crown(yb, P.crown + 0.08 * hu, 0.018 * hu, 0.84);
    const front = P.hd + th + 0.04 * hu;
    for (const sz of [1, -1]) pl.add('bicWall', 'head', 'hat2', sz > 0 ? 'MASK' : 'PACK', G.bicBot, G.bicTop, [0, P.hcz + sz * front, G.bicHalf, 0.012 * hu], [0, P.hcz + sz * 0.05 * hu, G.bicHalf * 0.92, 0.012 * hu], { ch: 0.3, dens: 0.9 });
  } else if (k === 'strawWide') {
    const y0 = yHat - 0.03 * hu, R = G.strawR, cz = P.hcz + 0.01 * hu;
    crown(y0, P.crown + 0.1 * hu, 0.03 * hu, 0.9, -0.01 * hu);
    pl.add('brim', 'head', 'hat2', 'PACK', y0 - 0.018 * hu, y0 + 0.004 * hu, [0, cz, R * 0.78, R * 0.76], [0, cz, R * 0.78 - 0.012 * hu, R * 0.76 - 0.012 * hu], { ch: 0.3, dens: 0.75 });
    pl.add('brimEdge', 'head', 'hat2', 'MASK', y0 - 0.2 * hu, y0 - 0.012 * hu, [0, cz, R, R * 0.97], [0, cz, R * 0.78, R * 0.76], { ch: 0.3, caps: 'none', inner: true, dens: 0.75 });
  } else if (k === 'chef') {
    const y0 = P.browY + 0.12 * hu, yt = y0 + 0.24 * hu;
    add('hatBand', 'head', 'hat', y0, yt, cs(P, y0, th + 0.016 * hu, th + 0.016 * hu), cs(P, yt, th + 0.02 * hu, th + 0.02 * hu), { ch: 0.42, caps: 'bot' });
    const top: Ring = [0, P.hcz - 0.02 * hu, P.hw * 1.32, P.hd * 1.22];
    add('puff', 'head', 'hat', yt, yt + 0.62 * hu, cs(P, yt, th + 0.02 * hu, th + 0.02 * hu), top, { ch: 0.45, caps: 'none' });
    add('puffTop', 'head', 'hat', yt + 0.62 * hu, yt + 0.8 * hu, top, [0, P.hcz - 0.02 * hu, P.hw * 0.9, P.hd * 0.8], { ch: 0.5, caps: 'top' });
  } else if (k === 'bandana') {
    const y0 = P.browY + 0.1 * hu;
    add('hatCrown', 'head', 'hat', y0, P.crown + 0.04 * hu, cs(P, y0, th * 0.5 + 0.01 * hu, th * 0.5 + 0.012 * hu), (() => { const c = cs(P, P.crown, th * 0.4, th * 0.4, -0.02 * hu); c[2] *= 0.72; c[3] *= 0.76; return enclose(P, c, 0.006 * hu, 0.48); })(), { ch: 0.46, caps: 'top' });
    const kz = P.hcz - P.hd - th * 0.5 - 0.02 * hu, ky = P.browY + 0.14 * hu;
    add('knot', 'head', 'hat', ky - 0.06 * hu, ky + 0.06 * hu, [0, kz - 0.02 * hu, 0.07 * hu, 0.04 * hu], [0, kz - 0.015 * hu, 0.06 * hu, 0.035 * hu], { ch: 0.45 });
    pivots.hair = [0, ky, kz - 0.03 * hu];
    for (const sx of [1, -1]) add('tails', 'hair', 'hat', ky - 0.5 * hu, ky - 0.02 * hu, [sx * 0.07 * hu, kz - 0.05 * hu, 0.035 * hu, 0.008 * hu], [sx * 0.03 * hu, kz - 0.03 * hu, 0.05 * hu, 0.008 * hu], { ch: 0.3, caps: 'bot' });
  } else if (k === 'hood') {
    const t = 0.065 * hu;
    pl.add('hoodNeck', 'neck', 'hat', 'HAT', P.neckBase - 0.006 * P.H, P.chin + 0.05 * hu, [0, -0.012 * P.H, hu * 0.37, hu * 0.35], [0, P.hcz - 0.1 * hu, P.hw + t * 0.7, P.hd * 0.86 + t * 0.6], { ch: 0.4, caps: 'none' });
    pl.add('hood', 'head', 'hat', 'HAT', P.chin + 0.01 * hu, P.crown + 0.02 * hu, cs(P, P.chin + 0.3 * hu, t * 1.05, t * 0.9, -0.03 * hu), (() => { const c = cs(P, P.crown, t * 1.2, t, -0.05 * hu); c[2] *= 0.94; c[3] *= 0.98; return c; })(), { ch: 0.42, caps: 'top', open: 0.72, inner: true });
    pl.add('hoodTop', 'head', 'hat', 'HAT', P.crown + 0.01 * hu, P.crown + 0.12 * hu, (() => { const c = cs(P, P.crown, t * 1.2, t, -0.05 * hu); c[2] *= 0.94; c[3] *= 0.98; return c; })(), (() => { const c = cs(P, P.crown, t * 0.2, t * 0.4, -0.12 * hu); c[2] *= 0.5; c[3] *= 0.6; return c; })(), { ch: 0.45, caps: 'top' });
  } else if (k === 'flatcap') {
    add('hatCrown', 'head', 'hat', yb, P.crown + 0.05 * hu, cs(P, yb, th + 0.012 * hu, th + 0.01 * hu), [0, P.hcz + 0.05 * hu, P.hw * 1.12 + th, P.hd * 1.08 + th], { ch: 0.42, caps: 'top' });
    add('visor', 'head', 'hat2', yb - 0.008 * hu, yb + 0.016 * hu, [0, P.zf + 0.1 * hu, P.hw * 0.72, 0.1 * hu], null, { ch: 0.5, rot: { p: [0, yb, P.zf], e: [0.25, 0, 0] } });
  }
}

// ================================================================ SALTCROWN race features (interim, until HEROKIT's parts)
/**
 * Beastkin muzzles (a boar's blunt snout, a crow's hooked beak, a raccoon's pointed muzzle), ears, tusks and tails;
 * skyborn folded wings; cogborn antenna and back boiler. Same kit as the body: chamfered prisms on the bones, painted
 * on the page by the 'race' painter (paint.ts), feather and fur edges alpha-cut.
 */
/**
 * Euler XYZ (three.js order) turning a prism's local +y onto direction d with its flat face (local +z) toward f
 * (orthogonalised against d). The rotation's columns are (d x n, d, n).
 */
function aim(d: number[], f: number[]): number[] {
  const dl = Math.hypot(d[0], d[1], d[2]) || 1, dx = d[0] / dl, dy = d[1] / dl, dz = d[2] / dl;
  const k = f[0] * dx + f[1] * dy + f[2] * dz;
  let nx = f[0] - k * dx, ny = f[1] - k * dy, nz = f[2] - k * dz;
  const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
  const ux = dy * nz - dz * ny;
  return [Math.atan2(-ny, nz), Math.asin(Math.max(-1, Math.min(1, nx))), Math.atan2(-dx, ux)];
}

function raceSegs(pl: Plan, R: NonNullable<Dress['race']>, P: Props, tTorso: number) {
  const hu = P.hu, H = P.H;
  const add = (part: string, bone: BoneKey, reg: RegKey, y0: number, y1: number, b: Ring, t: Ring | null, o: O = {}) => pl.add(part, bone, 'race', reg, y0, y1, b, t, o);
  /** a prism grown forward (+z) from the face: local y runs along z, local z maps to -y */
  const fwd = (part: string, y: number, z0: number, len: number, base: number[], tip: number[], droop: number, o: O = {}) =>
    add(part, 'head', 'HEAD', z0, z0 + len, [0, y, base[0], base[1]], [0, y + droop, tip[0], tip[1]], { ch: 0.45, caps: 'top', ...o, rot: { p: [0, y, y], e: [Math.PI / 2, 0, 0] } });
  // a forward prism: rot about (0, y, y) maps local (x, Y, Z) -> (x, y - (Z - y), y + (Y - y)): so Y = z0..z0+len runs along +z,
  // and the ring's cz (= y) sits at height y
  const sn = R.snout || '';
  const ym = (P.noseY + P.mouthY) / 2;
  const zIn = P.zf - 0.1 * hu;
  if (sn === 'boar') {
    fwd('snout', ym, zIn, 0.46 * hu, [0.19 * hu, 0.15 * hu], [0.16 * hu, 0.125 * hu], 0.015 * hu);
    fwd('snoutDisc', ym + 0.015 * hu, zIn + 0.46 * hu, 0.035 * hu, [0.165 * hu, 0.13 * hu], [0.15 * hu, 0.115 * hu], 0.004 * hu);
  } else if (sn === 'crow') {
    // a big crow's beak over the nose and mouth, hooked at the tip
    const yc = ym + 0.01 * hu;
    fwd('beak', yc, zIn, 0.52 * hu, [0.15 * hu, 0.16 * hu], [0.045 * hu, 0.055 * hu], 0.05 * hu);
    fwd('beakTip', yc + 0.05 * hu, zIn + 0.52 * hu, 0.15 * hu, [0.045 * hu, 0.055 * hu], [0.008 * hu, 0.014 * hu], 0.075 * hu, { ch: 0.3 });
  } else if (sn === 'raccoon' || sn === 'dog' || sn === 'cat') {
    const L = sn === 'cat' ? 0.2 : sn === 'dog' ? 0.42 : 0.36;
    fwd('snout', ym + 0.01 * hu, zIn, L * hu, [0.16 * hu, 0.12 * hu], [0.06 * hu, 0.05 * hu], 0.03 * hu);
    fwd('noseTip', ym + 0.04 * hu, zIn + L * hu, 0.04 * hu, [0.055 * hu, 0.045 * hu], [0.03 * hu, 0.025 * hu], 0.004 * hu);
  }
  if (R.tusks) {
    const x = (sn === 'boar' ? 0.17 : 0.12) * hu, z = P.zf + 0.05 * hu, y = P.mouthY - 0.04 * hu;
    add('tusk', 'head', 'HEAD', y, y + 0.17 * hu, [x, z, 0.028 * hu, 0.028 * hu], [x + 0.03 * hu, z + 0.02 * hu, 0.006 * hu, 0.006 * hu], { ch: 0.4, caps: 'top', mirror: true, rot: { p: [x, y, z], e: [0.55, 0, -0.3] } });
  }
  // ears: flat prisms (local y along the ear) on the head bone
  const ek = R.ears || '';
  if (ek) {
    const top = P.crown - 0.04 * hu;
    if (ek === 'boar') {
      // broad flaps off the top corners of the head, flopping out and forward, the hollow facing forward
      const x = P.hw * 0.82, y = P.crown - 0.12 * hu, z = P.hcz - 0.01 * hu;
      add('ear', 'head', 'HAIR', y, y + 0.44 * hu, [x, z, 0.13 * hu, 0.016 * hu], [x, z, 0.03 * hu, 0.011 * hu], { ch: 0.3, mirror: true, rot: { p: [x, y, z], e: aim([0.8, 0.32, 0.42], [0, 0.35, 1]) } });
    } else if (ek === 'round') {
      const x = P.hw * 0.62, z = P.hcz - 0.04 * hu;
      add('ear', 'head', 'HAIR', top - 0.02 * hu, top + 0.17 * hu, [x, z, 0.07 * hu, 0.022 * hu], [x, z, 0.045 * hu, 0.016 * hu], { ch: 0.5, mirror: true, rot: { p: [x, top, z], e: [-0.15, 0.1, -0.38] } });
    } else if (ek === 'pointed') {
      const x = P.hw * 0.6, z = P.hcz - 0.03 * hu;
      add('ear', 'head', 'HAIR', top - 0.02 * hu, top + 0.26 * hu, [x, z, 0.07 * hu, 0.02 * hu], [x, z, 0.006 * hu, 0.01 * hu], { ch: 0.3, mirror: true, rot: { p: [x, top, z], e: [-0.1, 0.1, -0.3] } });
    } else if (ek === 'tuft') {
      const x = P.hw * 0.55, z = P.hcz - 0.05 * hu;
      add('ear', 'head', 'HAIR', top - 0.03 * hu, top + 0.3 * hu, [x, z, 0.05 * hu, 0.012 * hu], [x, z, 0.006 * hu, 0.008 * hu], { ch: 0.3, mirror: true, rot: { p: [x, top, z], e: [-0.75, 0.15, -0.35] } });
    }
  }
  // tails on the hips bone, from the small of the back: chains of links, each aimed along a direction
  const link = (part: string, p: number[], d: number[], L: number, r0: number[], r1: number[], o: O = {}): number[] => {
    const n = Math.hypot(d[0], d[1], d[2]) || 1, dx = d[0] / n, dy = d[1] / n, dz = d[2] / n;
    add(part, 'hips', 'SKIRT', p[1], p[1] + L, [p[0], p[2], r0[0], r0[1]], [p[0], p[2], r1[0], r1[1]], { ch: 0.45, caps: 'none', ...o, rot: { p: [p[0], p[1], p[2]], e: [Math.atan2(dz, dy), 0, -Math.asin(dx)] } });
    return [p[0] + dx * L, p[1] + dy * L, p[2] + dz * L];
  };
  const tk = R.tail || '';
  if (tk) {
    const y = P.pelvisY - 0.015 * H, z = -(P.hipsZ * 1.02 + tTorso) + 0.006;
    if (tk === 'curl') {
      // a pig's corkscrew
      let q = [0, y, z];
      const dirs = [[0, 0.3, -1], [0.35, 1, -0.35], [0.25, 0.45, 0.9], [-0.7, -0.25, 0.7], [-0.4, -0.9, -0.3]];
      dirs.forEach((d, i) => { const r = 0.0075 * H * (1 - i * 0.12); q = link('tail', q, d, 0.024 * H, [r, r], [r * 0.9, r * 0.9], { caps: i === dirs.length - 1 ? 'top' : 'none' }); });
    } else if (tk === 'fan') {
      // a crow's fan of tail feathers spread down behind the legs
      link('tailFan', [0, y + 0.01 * H, z - 0.004 * H], [0, -0.9, -0.42], 0.25 * H, [0.03 * H, 0.008 * H], [0.085 * H, 0.006 * H], { caps: 'both', ch: 0.3 });
    } else {
      // ringed / bushy: a thick brush out behind and curling down
      let q = [0, y, z];
      q = link('tail', q, [0, -0.35, -1], 0.13 * H, [0.022 * H, 0.022 * H], [0.036 * H, 0.036 * H]);
      q = link('tail', q, [0.12, -0.85, -0.5], 0.13 * H, [0.036 * H, 0.036 * H], [0.034 * H, 0.034 * H]);
      link('tailEnd', q, [0.2, -0.98, 0.05], 0.11 * H, [0.034 * H, 0.034 * H], [0.012 * H, 0.012 * H], { caps: 'top' });
    }
  }
  // skyborn: folded wings on the shoulder blades, the primaries hanging to the back of the knees
  if (R.wings) {
    const x = 0.052 * H, zb = -(P.chestZ + tTorso) - 0.012 * H, yTop = P.shoulderY + 0.07 * H, yMid = P.waistY - 0.01 * H, yLow = P.kneeY + 0.03 * H;
    add('wingArm', 'chest', 'PACK', yMid, yTop, [x + 0.012 * H, zb - 0.02 * H, 0.05 * H, 0.016 * H], [x + 0.03 * H, zb - 0.008 * H, 0.03 * H, 0.012 * H], { ch: 0.45, mirror: true, rot: { p: [x, yTop, zb], e: [0.06, -0.25, 0.1] } });
    add('wingPrim', 'chest', 'PACK', yLow, yMid + 0.02 * H, [x - 0.005 * H, zb - 0.06 * H, 0.04 * H, 0.006 * H], [x + 0.012 * H, zb - 0.022 * H, 0.06 * H, 0.01 * H], { ch: 0.3, mirror: true, rot: { p: [x, yMid, zb], e: [0.1, -0.25, 0.07] } });
  }
  // cogborn: an antenna off the crown and a boiler on the back with its stack
  if (R.cog) {
    if (R.cog.antenna) {
      const x = P.hw * 0.42, y = P.crown - 0.03 * hu, z = P.hcz - 0.05 * hu;
      add('antenna', 'head', 'WATCH', y, y + 0.42 * hu, [x, z, 0.014 * hu, 0.014 * hu], [x, z, 0.01 * hu, 0.01 * hu], { ch: 0.4, caps: 'none' });
      add('antTip', 'head', 'WATCH', y + 0.42 * hu, y + 0.5 * hu, [x, z, 0.04 * hu, 0.04 * hu], [x, z, 0.03 * hu, 0.03 * hu], { ch: 0.5 });
      add('antBase', 'head', 'WATCH', y - 0.02 * hu, y + 0.04 * hu, [x, z, 0.045 * hu, 0.045 * hu], [x, z, 0.035 * hu, 0.035 * hu], { ch: 0.45, caps: 'top' });
    }
    if (R.cog.boiler) {
      const zb = -(P.chestZ + tTorso) - 0.004 * H, d = 0.045 * H, y0 = P.waistY - 0.03 * H, y1 = P.shoulderY - 0.01 * H;
      add('boiler', 'chest', 'PACK', y0, y1, [0, zb - d, 0.06 * H, d], [0, zb - d, 0.058 * H, d * 0.96], { ch: 0.48 });
      add('boilerCap', 'chest', 'PACK', y1, y1 + 0.012 * H, [0, zb - d, 0.05 * H, d * 0.8], [0, zb - d, 0.035 * H, d * 0.55], { ch: 0.48, caps: 'top' });
      add('stack', 'chest', 'PACK', y1, y1 + 0.1 * H, [0.035 * H, zb - d * 1.3, 0.012 * H, 0.012 * H], [0.035 * H, zb - d * 1.3, 0.014 * H, 0.014 * H], { ch: 0.45, caps: 'top' });
    }
  }
}

// ================================================================ accessories and garment shells (acc.js)
function accSegs(pl: Plan, sp: GGSpec, P: Props, pivots: Partial<Record<SecBone, number[]>>, tTorso: number, tArm = 0, bootTop = 0) {
  const D = sp.dress, h = P.H, H = P.H, hu = P.hu;
  const add = (part: string, bone: BoneKey, reg: RegKey, y0: number, y1: number, b: Ring, t: Ring | null, o: O = {}) => pl.add(part, bone, 'acc', reg, y0, y1, b, t, o);
  const hz = D.suit === 'hazmat';
  // --- skirts and coat tails (on the coat bone, which follows the thighs)
  const coatPivot = () => { pivots.coat = [0, P.pelvisY, 0]; };
  if (D.legsKind === 'skirt' && D.bottom) {
    coatPivot();
    const hem = P.kneeY + 0.06 * H, flare = 1.25;
    const yh = P.hipY - 0.01 * H, top = [0, -0.001 * H, P.waistX * 1.08, P.waistZ * 1.1], hip = [0, -0.003 * H, P.hipsX * 1.07, P.hipsZ * 1.12];
    add('skirtUp', 'coat', 'SKIRT', yh, P.pelvisY + 0.016 * H, hip, top, { ch: 0.4, caps: 'top' });
    add('skirt', 'coat', 'SKIRT', hem, yh, [0, -0.005 * H, P.hipsX * flare, P.hipsZ * (flare + 0.12)], hip, { ch: 0.4, caps: 'bot', dens: 0.9 });
  }
  const ok = D.outer?.kind;
  if (ok === 'coat' || ok === 'labcoat' || ok === 'frock' || ok === 'navy') {
    coatPivot();
    const lab = ok === 'labcoat', sc = ok === 'frock' || ok === 'navy';
    const hem = sc ? P.kneeY - 0.012 * H : lab ? P.kneeY + 0.035 * H : P.kneeY + 0.02 * H;
    const yt = P.hipY + 0.035 * H, t = tTorso;
    const top = [0, -0.002 * H, P.hipsX * 1.02 + t, P.hipsZ * 1.04 + t], bot = [0, -0.008 * H, P.hipsX * (lab ? 1.22 : sc ? 1.36 : 1.3) + t, P.hipsZ * (lab ? 1.32 : sc ? 1.48 : 1.4) + t];
    add('coatTail', 'coat', 'SKIRT', hem, yt, bot, top, { ch: 0.36, caps: 'none', dens: 0.9, open: lab ? 0.85 : sc ? 0.62 : 2, inner: true });
  }
  // ---- SALTCROWN garment shells
  const tk = D.top?.kind;
  if (tk === 'robe') {
    coatPivot();
    const t = tTorso, yt = P.hipY + 0.03 * H;
    add('robeSkirt', 'coat', 'SKIRT', P.ankleY + 0.05 * H, yt, [0, -0.008 * H, P.hipsX * 1.42 + t, P.hipsZ * 1.56 + t], [0, -0.002 * H, P.hipsX * 1.03 + t, P.hipsZ * 1.06 + t], { ch: 0.38, caps: 'none', dens: 0.85, open: 0.93, inner: true });
  }
  if (ok === 'apron') {
    coatPivot();
    const z0 = P.hipsZ * 1.05 + tTorso + 0.012, z1 = P.waistZ + tTorso + 0.008;
    add('apronSkirt', 'coat', 'SKIRT', P.kneeY - 0.025 * H, P.pelvisY, [0, z0 + 0.01 * H, P.hipsX * 1.08, 0.0035], [0, z1, P.waistX * 1.04, 0.0035], { ch: 0.2, caps: 'bot', dens: 1 });
  }
  if ((ok === 'frock' || ok === 'navy') && D.outer?.sleeve === 'long') {
    // big turned-back cuffs with buttons
    const ax = P.shX, aw = P.armX, az = P.armZ, g = tArm + 0.007;
    add('coatCuff', 'farmL', 'GEAR', P.wristY + 0.012 * H, P.wristY + 0.072 * H, [ax, az + 0.004 * H, aw * 0.6 + g, aw * 0.7 + g], [ax, az + 0.003 * H, aw * 0.68 + g + 0.002, aw * 0.76 + g + 0.002], { ch: 0.36, mirror: true, dens: 1.1 });
  }
  if (ok === 'cuirass') {
    // shoulder guards: three lames over the deltoid
    const ax = P.shX, aw = P.armX, az = P.armZ;
    add('pauldron', 'uarmL', 'GEAR', P.shoulderY - 0.075 * H, P.shoulderY + 0.018 * H, [ax + 0.003 * H, az, aw * 1.25 + tArm + 0.004, aw * 1.32 + tArm + 0.004], [ax - aw * 0.1, az - 0.002 * H, aw * 1.02, aw * 1.08], { ch: 0.42, caps: 'top', mirror: true, dens: 1.1 });
  }
  if (D.feet?.kind === 'tallboot' && bootTop > 0) {
    // the boot's folded-down cuff under the knee
    const lx = P.hipX, tw = P.thighX;
    add('bootCuff', 'shinL', 'LIDS', bootTop - 0.034 * H, bootTop + 0.008 * H, [lx, -0.003 * H, tw * 0.66 + 0.016, tw * 0.7 + 0.016], [lx, -0.002 * H, tw * 0.7 + 0.019, tw * 0.74 + 0.019], { ch: 0.4, mirror: true, dens: 1.2 });
  }
  if (D.hat?.kind === 'hood') {
    // the hood's capelet over the shoulders
    add('hoodDrape', 'chest', 'COLLAR', P.shoulderY - 0.04 * H, P.neckBase + 0.006 * H, [0, -0.012 * H, P.chestTopX * 1.1 + tTorso + 0.01, P.chestZ * 0.95 + tTorso + 0.01], [0, -0.012 * H, hu * 0.38, hu * 0.36], { ch: 0.42, caps: 'none', dens: 0.9 });
  }
  if (D.sash) {
    // the knot and two tails at the left hip (they swing with the coat bone)
    coatPivot();
    const x = P.hipsX * 0.78, z = P.hipsZ * 0.55;
    add('sashKnot', 'hips', 'WATCH', P.pelvisY - 0.03 * H, P.pelvisY + 0.006 * H, [x, z, 0.022 * H, 0.012 * H + tTorso], null, { ch: 0.45, dens: 1.2 });
    for (const dx of [-0.012, 0.014]) add('sashTail', 'coat', 'WATCH', P.crotchY - 0.06 * H + dx * H, P.pelvisY - 0.025 * H, [x + dx * H, z + 0.004, 0.016 * H, 0.003], [x + dx * 0.5 * H, z + 0.002, 0.012 * H, 0.003], { ch: 0.2, caps: 'bot', dens: 1.2 });
  }
  // --- hoodie: the hood bunched on the upper back
  if (D.top?.kind === 'hoodie' && !D.outer) add('hood', 'chest', 'COLLAR', P.shoulderY - 0.035 * H, P.neckBase + 0.012 * H, [0, -P.chestZ * 0.72 - 0.012 * H, P.chestTopX * 0.62, 0.026 * H], [0, -P.chestZ * 0.6 - 0.01 * H, P.chestTopX * 0.72, 0.03 * H], { ch: 0.45 });
  // --- jacket / coat collar standing up round the neck
  if (ok === 'coat' || ok === 'jacket' || ok === 'leather' || ok === 'frock' || ok === 'navy') add('collar', 'chest', 'COLLAR', P.neckBase - 0.012 * H, P.neckBase + 0.02 * H, [0, -0.012 * h, hu * 0.33, hu * 0.31], [0, -0.012 * h, hu * 0.31, hu * 0.29], { ch: 0.4, caps: 'none', open: 0.75, inner: true });
  // --- backpack
  if (D.back) {
    const sz = Math.max(0.7, Math.min(1.25, D.back.size || 1));
    const hiking = D.back.kind === 'hiking';
    const y0 = P.waistY - (hiking ? 0.09 : 0.05) * H, y1 = P.shoulderY + (hiking ? 0.03 : -0.01) * H;
    const zb = -P.chestZ - tTorso - 0.004, d = 0.075 * sz + 0.01, w = 0.14 * Math.sqrt(sz);
    pivots.pack = [0, y1 - 0.02 * H, zb - 0.005];
    add('backpack', 'pack', 'PACK', y0, y1, [0, zb - d, w, d], [0, zb - d + 0.01, w * 0.95, d * 0.9], { ch: 0.35 });
    add('packPocket', 'pack', 'PACK', y0 + 0.01, y0 + (y1 - y0) * 0.5, [0, zb - 2 * d - 0.02, w * 0.7, 0.03], [0, zb - 2 * d - 0.01, w * 0.68, 0.025], { ch: 0.4 });
    if (hiking) add('bedroll', 'pack', 'PACK', y1 - 0.005, y1 + 0.075, [0, zb - d, w * 1.15, 0.04], null, { ch: 0.45 });
  }
  // --- scarf / gas mask / face mask
  const mk = D.mask?.kind;
  if (mk === 'scarf') add('scarf', 'neck', 'COLLAR', P.neckBase - 0.03 * H, P.chin + 0.06 * hu, [0, -0.012 * h, hu * 0.3, hu * 0.29], [0, -0.008 * h, hu * 0.27, hu * 0.27], { ch: 0.42 });
  if (mk === 'gasmask' && !hz) {
    add('maskFace', 'head', 'MASK', P.chin - 0.03 * hu, P.browY + 0.06 * hu, [0, P.zf - 0.06 * hu, P.hw * 0.86, 0.12 * hu], [0, P.zf - 0.08 * hu, P.hw * 0.98, 0.1 * hu], { ch: 0.4, caps: 'bot' });
    add('canister', 'head', 'MASK', P.mouthY - 0.1 * hu, P.mouthY + 0.1 * hu, [0, P.zf + 0.12 * hu, 0.11 * hu, 0.11 * hu], null, { ch: 0.42, rot: { p: [0, P.mouthY, P.zf + 0.12 * hu], e: [Math.PI / 2 - 0.4, 0, 0] } });
  }
  // --- the hazmat hood: a rubber shell round the head with an opening for the visor, the visor frame, the respirator
  if (hz) {
    const t = 0.07 * hu;
    // gorget round the neck (closed), then the hood (open at the face)
    pl.add('hoodNeck', 'neck', 'hat', 'HAT', P.neckBase - 0.035 * H, P.chin + 0.02 * hu, [0, -0.01 * h, hu * 0.36, hu * 0.36], [0, P.hcz - 0.1 * hu, P.hw + t * 0.7, P.hd * 0.86 + t * 0.6], { ch: 0.4, caps: 'none' });
    pl.add('hood', 'head', 'hat', 'HAT', P.chin + 0.01 * hu, P.crown + 0.02 * hu, cs(P, P.chin + 0.3 * hu, t * 1.05, t * 0.9, -0.03 * hu), (() => { const c = cs(P, P.crown, t * 1.2, t, -0.05 * hu); c[2] *= 0.94; c[3] *= 0.98; return c; })(), { ch: 0.42, caps: 'top', open: 0.72, inner: true });
    pl.add('hoodTop', 'head', 'hat', 'HAT', P.crown + 0.01 * hu, P.crown + 0.1 * hu, (() => { const c = cs(P, P.crown, t * 1.2, t, -0.05 * hu); c[2] *= 0.94; c[3] *= 0.98; return c; })(), (() => { const c = cs(P, P.crown, t * 0.4, t * 0.4, -0.06 * hu); c[2] *= 0.62; c[3] *= 0.7; return c; })(), { ch: 0.45, caps: 'top' });
    // visor frame: four bars round the face opening
    const zf = P.zf + 0.035 * hu, top = P.browY + 0.16 * hu, bot = P.chin - 0.015 * hu, xs = P.hw + 0.03 * hu;
    add('visorFrame', 'head', 'MASK', top - 0.03 * hu, top + 0.035 * hu, [0, zf - 0.03 * hu, xs, 0.045 * hu], null, { ch: 0.4 });
    add('visorFrame', 'head', 'MASK', bot - 0.03 * hu, bot + 0.03 * hu, [0, zf - 0.06 * hu, xs * 0.86, 0.06 * hu], null, { ch: 0.4 });
    add('visorSide', 'head', 'MASK', bot, top, [xs - 0.01 * hu, zf - 0.07 * hu, 0.022 * hu, 0.06 * hu], [xs, zf - 0.05 * hu, 0.022 * hu, 0.05 * hu], { ch: 0.35, caps: 'none', mirror: true });
    // respirator: a chin canister and twin cartridges low on the jaw
    add('respirator', 'head', 'MASK', P.chin - 0.1 * hu, P.chin + 0.06 * hu, [0, zf + 0.03 * hu, 0.11 * hu, 0.07 * hu], [0, zf + 0.0 * hu, 0.13 * hu, 0.06 * hu], { ch: 0.42 });
    add('cartridge', 'head', 'MASK', P.chin - 0.07 * hu, P.chin + 0.07 * hu, [P.hw * 0.62, zf + 0.04 * hu, 0.085 * hu, 0.085 * hu], null, { ch: 0.42, mirror: true, rot: { p: [P.hw * 0.62, P.chin, zf + 0.04 * hu], e: [Math.PI / 2 - 0.25, -0.5, 0] } });
    // air hose from the canister to a filter pack on the hip
    add('hose', 'chest', 'MASK', P.bustY - 0.02 * H, P.neckBase - 0.005 * H, [-0.035 * H, P.chestZ + tTorso + 0.004, 0.012, 0.012], [-0.02 * H, P.chestZ * 0.9 + tTorso + 0.01, 0.011, 0.011], { ch: 0.42, caps: 'none' });
    add('filterPack', 'hips', 'PACK', P.hipY - 0.02 * H, P.pelvisY + 0.02 * H, [-P.hipsX * 0.85, P.hipsZ * 0.15, 0.03, 0.05], null, { ch: 0.35, dens: 1.3 });
  }
  // --- the researcher's ID badge on its lanyard
  if (D.badge) {
    // hangs on the lanyard below the bust, in front of the open coat
    const by = P.waistY + 0.045 * H, z = P.waistZ + tTorso + 0.012 * H;
    pivots.badge = [0, P.neckBase - 0.01 * H, P.chestZ * 0.6];
    add('badge', 'badge', 'GEAR', by - 0.032 * H, by + 0.008 * H, [0.004 * H, z, 0.0125 * H, 0.0022], null, { ch: 0.2, dens: 2.2 });
    add('clip', 'badge', 'GEAR', by + 0.006 * H, by + 0.014 * H, [0.004 * H, z, 0.0035 * H, 0.0026], null, { ch: 0.3, dens: 2 });
  }
}
