// Body plan: skeleton layout, anime-exaggerated proportions from a CharLook, rest-pose joints and the base body
// segments. Conventions (from the owner's low-poly people): metres, feet on y = 0, facing +z, +x = the character's
// LEFT, rest pose = arms hanging straight down, every bone axis-aligned. Limb segments are authored on the left and
// mirrored onto the right bones.
import type { CharLook } from '../data/types';
import { seg, type Seg, type R4 } from './mesh';

export const BONES: [string, string | null][] = [
  ['hips', null], ['spine', 'hips'], ['belly', 'spine'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck'], ['jaw', 'head'],
  ['armL', 'chest'], ['foreL', 'armL'], ['handL', 'foreL'], ['propL', 'handL'],
  ['armR', 'chest'], ['foreR', 'armR'], ['handR', 'foreR'], ['propR', 'handR'],
  ['thighL', 'hips'], ['shinL', 'thighL'], ['footL', 'shinL'],
  ['thighR', 'hips'], ['shinR', 'thighR'], ['footR', 'shinR'],
  ['coat', 'hips'],
  ['hairL', 'head'], ['hairR', 'head'], ['hairB', 'head'],
  ['earL', 'head'], ['earR', 'head'], ['antenna', 'head'],
  ['tail1', 'hips'], ['tail2', 'tail1'], ['tail3', 'tail2'],
  ['wingL1', 'chest'], ['wingL2', 'wingL1'], ['wingL3', 'wingL2'],
  ['wingR1', 'chest'], ['wingR2', 'wingR1'], ['wingR3', 'wingR2'],
  ['back', 'chest'],
];
export type BoneName = string;
export const BONE_INDEX: Record<string, number> = Object.fromEntries(BONES.map(([b], i) => [b, i]));

/** Landmarks (metres) for one character. */
export interface Prop {
  H: number; B: number; hu: number; race: string; look: CharLook;
  crown: number; chin: number; neckBase: number; shoulderY: number; bustY: number; waistY: number; pelvisY: number;
  hipY: number; crotchY: number; kneeY: number; ankleY: number; elbowY: number; wristY: number; tipY: number;
  torso: number; leg: number; arm: number; handLen: number;
  shX: number; hipX: number; chestTopX: number; bustX: number; waistX: number; hipsX: number; hipsZ: number; chestZ: number; waistZ: number;
  bellyZ: number; thighX: number; calfX: number; armX: number; foreX: number; handW: number; handT: number; footL: number; footX: number;
  hw: number; hd: number; hcz: number; zf: number; eyeY: number; browY: number; noseY: number; mouthY: number; hairY: number;
  earTop: number; earBot: number; napeY: number; chinW: number;
  /** derived flags */
  giant: boolean; cog: boolean; sky: boolean; gill: boolean; beast: boolean; old: boolean;
  forearm: number; muscle: number;
  /** chubby: round (elliptic) torso rings */
  round: boolean;
}

export function proportions(look: CharLook): Prop {
  const race = look.race, x = look.extra || {};
  const giant = race === 'giant', cog = race === 'cogborn', sky = race === 'skyborn', gill = race === 'gillfolk', beast = race === 'beastkin';
  const height = Math.max(0.5, look.height || 1);
  const H = 1.72 * height;
  const build = look.build || 1, sh = look.shoulders ?? 1, bellyK = look.belly ?? 0;
  const old = x.age === 'old';
  // heads grow slower than bodies: small folk read big-headed (chibi), giants small-headed
  const hu = 0.29 * Math.pow(height, 0.5) * (look.head || 1) * (cog ? 1.04 : giant ? 1.22 : 1);
  const Hb = H - hu;
  const B = Hb / 1.43; // body scale (widths)
  const wN = giant ? 0.026 : cog ? 0.03 : sky ? 0.07 : gill ? 0.055 : 0.048;
  const wT = 0.42 * (giant ? 1.08 : 1);
  const wL = 0.53 * (look.legs || 1);
  const s = Hb / (wN + wT + wL);
  const neck = wN * s, torso = wT * s, leg = wL * s;
  const P: any = { H, B, hu, race, look, torso, leg, giant, cog, sky, gill, beast, old };
  P.crown = H; P.chin = H - hu; P.neckBase = P.chin - neck;
  P.hipY = leg; P.ankleY = 0.065 * leg + (cog ? 0.02 * B : 0); P.kneeY = P.ankleY + 0.49 * (P.hipY - P.ankleY);
  P.crotchY = P.hipY - 0.07 * torso; P.pelvisY = P.hipY + 0.13 * torso; P.waistY = P.hipY + 0.36 * torso; P.bustY = P.hipY + 0.66 * torso;
  P.shoulderY = P.neckBase - (giant ? 0.1 : 0.05) * torso;
  const arm = (0.8 * torso + 0.44 * leg) * (look.arms || 1) * (giant ? 1.05 : 1);
  P.arm = arm;
  P.handLen = arm * (giant ? 0.27 : 0.25);
  P.elbowY = P.shoulderY - arm * 0.4; P.wristY = P.elbowY - arm * 0.35;
  P.tipY = Math.max(0.03, P.wristY - P.handLen);
  const muscle = x.muscle ?? (giant ? 1.3 : 1);
  P.muscle = muscle; P.forearm = x.forearm ?? (giant ? 1.25 : 1);
  // widths (body scale B)
  const w = build;
  P.shX = 0.17 * B * (0.55 + 0.45 * w) * sh * (sky ? 0.92 : 1);
  P.hipX = 0.085 * B * Math.pow(w, 0.6);
  P.chestTopX = 0.13 * B * (0.6 + 0.4 * w) * (0.6 + 0.4 * sh);
  // anime exaggeration: girth grows faster than linearly with build
  const vt = giant && bellyK < 0.3 ? 1 : 0; // giants: heroic V torso
  P.bustX = 0.15 * B * Math.pow(w, 1.15) * (0.75 + 0.25 * sh) * (1 + 0.12 * vt);
  P.waistX = 0.125 * B * Math.pow(w, 1.35) * (1 + bellyK * 0.5) * (sky ? 0.88 : 1) * (1 - 0.16 * vt);
  P.hipsX = 0.14 * B * Math.pow(w, 1.2) * (1 + bellyK * 0.25);
  P.hipsZ = 0.085 * B * Math.pow(w, 1.15);
  P.chestZ = 0.095 * B * Math.pow(w, 1.2) * (giant ? 1.15 : 1);
  P.waistZ = 0.082 * B * Math.pow(w, 1.25);
  P.bellyZ = bellyK * 0.2 * B * w;
  P.thighX = 0.072 * B * Math.pow(w, 1.0) * (giant ? 1.1 : 1);
  P.calfX = P.thighX * 0.72;
  P.armX = 0.042 * B * (0.45 + 0.55 * Math.pow(w, 1.2)) * muscle;
  P.round = w > 1.25 || bellyK > 0.4;
  P.foreX = P.armX * 0.9 * P.forearm;
  P.handW = 0.04 * B * (0.75 + 0.25 * w) * (giant ? 1.35 : 1) * Math.sqrt(P.forearm) * (cog ? 1.15 : 1);
  P.handT = P.handW * 0.55;
  P.footL = 0.25 * B * (giant ? 1.05 : 1) * (cog ? 1.1 : 1);
  P.footX = 0.052 * B * Math.pow(w, 0.5) * (cog ? 1.2 : 1);
  // head (anime: wide, round, eyes low)
  P.hw = hu * (cog ? 0.5 : gill ? 0.4 : giant ? 0.46 : 0.44);
  P.hd = hu * (cog ? 0.46 : gill ? 0.5 : 0.47);
  P.hcz = 0;
  P.zf = P.hcz + P.hd * (cog ? 1 : 0.951);
  P.eyeY = P.chin + hu * 0.4; P.browY = P.chin + hu * 0.53; P.noseY = P.chin + hu * 0.27; P.mouthY = P.chin + hu * 0.15;
  P.hairY = P.chin + hu * 0.77; P.earTop = P.eyeY + hu * 0.1; P.earBot = P.noseY; P.napeY = P.chin + hu * 0.12;
  P.chinW = P.hw * (giant ? 0.75 : beast ? 0.55 : 0.42);
  return P as Prop;
}

/** Rest-pose joint positions (absolute metres). Builders may override entries before the skeleton is made. */
export function joints(P: Prop): Record<string, [number, number, number]> {
  const J: Record<string, [number, number, number]> = {
    hips: [0, (P.hipY + P.pelvisY) / 2, 0], spine: [0, P.pelvisY, 0], belly: [0, (P.pelvisY + P.waistY) / 2, P.bellyZ * 0.5],
    chest: [0, P.waistY, 0], neck: [0, P.neckBase - 0.01 * P.H, -0.005 * P.B], head: [0, P.chin + 0.12 * P.hu, P.hcz - 0.12 * P.hu],
    jaw: [0, P.mouthY + 0.02 * P.hu, P.hcz + 0.1 * P.hu],
    armL: [P.shX, P.shoulderY, 0], foreL: [P.shX, P.elbowY, 0], handL: [P.shX, P.wristY, 0], propL: [P.shX, P.wristY - P.handLen * 0.46, P.handW * 0.15],
    armR: [-P.shX, P.shoulderY, 0], foreR: [-P.shX, P.elbowY, 0], handR: [-P.shX, P.wristY, 0], propR: [-P.shX, P.wristY - P.handLen * 0.46, P.handW * 0.15],
    thighL: [P.hipX, P.hipY, 0], shinL: [P.hipX, P.kneeY, 0], footL: [P.hipX, P.ankleY, 0],
    thighR: [-P.hipX, P.hipY, 0], shinR: [-P.hipX, P.kneeY, 0], footR: [-P.hipX, P.ankleY, 0],
    coat: [0, P.pelvisY, 0],
    hairL: [P.hw * 0.8, P.hairY, P.hcz - P.hd * 0.6], hairR: [-P.hw * 0.8, P.hairY, P.hcz - P.hd * 0.6], hairB: [0, P.napeY + 0.1 * P.hu, P.hcz - P.hd * 0.9],
    earL: [P.hw * 0.85, P.earTop, P.hcz - 0.05 * P.hu], earR: [-P.hw * 0.85, P.earTop, P.hcz - 0.05 * P.hu], antenna: [0, P.crown, P.hcz - 0.05 * P.hu],
    tail1: [0, P.hipY + 0.25 * (P.pelvisY - P.hipY), -P.hipsZ * 0.9], tail2: [0, P.hipY, -P.hipsZ - 0.12 * P.B], tail3: [0, P.hipY - 0.05 * P.B, -P.hipsZ - 0.24 * P.B],
    wingL1: [P.chestTopX * 0.45, P.shoulderY - 0.06 * P.torso, -P.chestZ * 0.9], wingL2: [P.chestTopX * 0.45 + 0.25 * P.B, P.shoulderY + 0.02 * P.torso, -P.chestZ - 0.03 * P.B], wingL3: [P.chestTopX * 0.45 + 0.5 * P.B, P.shoulderY - 0.02 * P.torso, -P.chestZ - 0.05 * P.B],
    wingR1: [-P.chestTopX * 0.45, P.shoulderY - 0.06 * P.torso, -P.chestZ * 0.9], wingR2: [-P.chestTopX * 0.45 - 0.25 * P.B, P.shoulderY + 0.02 * P.torso, -P.chestZ - 0.03 * P.B], wingR3: [-P.chestTopX * 0.45 - 0.5 * P.B, P.shoulderY - 0.02 * P.torso, -P.chestZ - 0.05 * P.B],
    back: [0, (P.bustY + P.shoulderY) / 2, -P.chestZ],
  };
  return J;
}

/** Base body segments for every race (race extras, outfits, hair and gear are added by their own builders). */
export function bodySegments(P: Prop): Seg[] {
  const S: Seg[] = [];
  const add = (part: string, bone: string, mat: string, y0: number, y1: number, b: R4, t: R4 | null, o: Partial<Seg> = {}) => { const x = seg(part, bone, mat, y0, y1, b, t, o); S.push(x); return x; };
  const { B, hu, leg } = P;
  const cog = P.cog, peg = !!P.look.extra?.peg;
  const ch = cog ? 0.22 : 0.5;
  const tsides = P.round ? 10 : 8;
  // ---- pelvis, abdomen (belly bone), chest
  const bz = P.bellyZ;
  add('hipsLo', 'hips', 'body', P.crotchY - 0.03 * leg, P.hipY + 0.03 * leg, [0, -0.004 * B, P.hipsX * 0.84, P.hipsZ * 0.9], [0, 0, P.hipsX, P.hipsZ], { ch, group: 'torso', sides: tsides, caps: 'bot' });
  add('hipsUp', 'hips', 'body', P.hipY + 0.03 * leg, P.pelvisY, [0, 0, P.hipsX, P.hipsZ], [0, bz * 0.35, (P.hipsX + P.waistX) / 2 * 1.02, P.waistZ + bz * 0.35], { ch, group: 'torso', sides: tsides, caps: 'none' });
  const mid = (P.pelvisY + P.waistY) / 2;
  add('abdLo', 'belly', 'body', P.pelvisY, mid, [0, bz * 0.35, (P.hipsX + P.waistX) / 2 * 1.02, P.waistZ + bz * 0.35], [0, bz * 0.5, P.waistX * (1 + bz * 1.2), P.waistZ + bz * 0.5], { ch: ch + 0.04, group: 'torso', sides: tsides, caps: 'none' });
  add('abdHi', 'belly', 'body', mid, P.waistY, [0, bz * 0.5, P.waistX * (1 + bz * 1.2), P.waistZ + bz * 0.5], [0, bz * 0.28, P.waistX * 1.02, P.waistZ + bz * 0.28], { ch: ch + 0.04, group: 'torso', sides: tsides, caps: 'none' });
  add('chestLo', 'chest', 'body', P.waistY, P.bustY, [0, bz * 0.28, P.waistX * 1.02, P.waistZ + bz * 0.28], [0, 0.004 * B, P.bustX, P.chestZ], { ch, group: 'torso', sides: tsides, caps: 'none' });
  add('chestHi', 'chest', 'body', P.bustY, P.shoulderY + 0.01 * B, [0, 0.004 * B, P.bustX, P.chestZ], [0, -0.006 * B, P.chestTopX * 1.04, P.chestZ * 0.86], { ch, group: 'torso', sides: tsides, caps: 'none' });
  const nw = P.hu * (P.giant ? 0.3 : cog ? 0.26 : P.sky ? 0.2 : 0.23) * (0.8 + 0.2 * (P.look.build || 1));
  add('traps', 'chest', 'body', P.shoulderY + 0.01 * B, P.neckBase + 0.012 * B, [0, -0.006 * B, P.chestTopX * 1.04, P.chestZ * 0.86], [0, -0.012 * B, nw * (P.giant ? 1.6 : 1.25), P.chestZ * 0.6], { ch: ch + 0.06, group: 'torso', sides: tsides, caps: 'top' });
  // ---- neck
  add('neck', 'neck', 'neck', P.neckBase - 0.02 * B, P.chin + 0.14 * hu, [0, -0.012 * B, nw, nw * 0.95], [0, -0.008 * B, nw * 0.92, nw * 0.9], { ch: 0.4, caps: 'none', sides: cog ? 8 : 10 });
  // ---- head (smoothed as one), face block on the front
  if (!cog) {
    const zc = P.hcz;
    const jawT: R4 = [0, zc, P.hw * 0.97, P.hd];
    const chinR: R4 = [0, zc + P.hd * 0.32, P.chinW, P.hd * 0.6];
    add('jaw', 'head', 'head', P.chin, P.noseY, chinR, jawT, { sides: 10, group: 'head', block: 'face', caps: 'bot' });
    add('cheek', 'head', 'head', P.noseY, P.browY, jawT, [0, zc, P.hw, P.hd], { sides: 10, group: 'head', block: 'face', caps: 'none' });
    add('skull', 'head', 'head', P.browY, P.crown - 0.06 * hu, [0, zc, P.hw, P.hd], [0, zc - 0.03 * hu, P.hw * 0.86, P.hd * 0.86], { sides: 10, group: 'head', block: 'face', caps: 'none' });
    add('skullTop', 'head', 'head', P.crown - 0.06 * hu, P.crown, [0, zc - 0.03 * hu, P.hw * 0.86, P.hd * 0.86], [0, zc - 0.05 * hu, P.hw * 0.5, P.hd * 0.5], { sides: 10, group: 'head', caps: 'top' });
    if (!P.beast && !P.gill) add('nose', 'head', 'head', P.noseY - 0.01 * hu, P.noseY + 0.09 * hu, [0, P.zf + 0.035 * hu, 0.055 * hu, 0.04 * hu], [0, P.zf - 0.005 * hu, 0.025 * hu, 0.02 * hu], { block: 'face', ch: 0.45, caps: 'bot', dens: 1.4 });
    if (P.race === 'human' || P.race === 'giant') add('ear', 'head', 'ear', P.earBot, P.earTop, [P.hw * 0.98, zc - 0.08 * hu, 0.05 * hu, 0.09 * hu], [P.hw * 1.02, zc - 0.1 * hu, 0.055 * hu, 0.1 * hu], { ch: 0.45, mirror: true, dens: 1.3 });
  } else {
    // cogborn: a boxy monitor head
    add('jaw', 'head', 'head', P.chin, P.noseY, [0, P.hcz, P.hw * 0.92, P.hd * 0.92], [0, P.hcz, P.hw, P.hd], { sides: 8, ch: 0.16, group: 'head', block: 'face', caps: 'bot' });
    add('cheek', 'head', 'head', P.noseY, P.crown - 0.06 * hu, [0, P.hcz, P.hw, P.hd], [0, P.hcz, P.hw, P.hd], { sides: 8, ch: 0.16, group: 'head', block: 'face', caps: 'none' });
    add('skullTop', 'head', 'head', P.crown - 0.06 * hu, P.crown, [0, P.hcz, P.hw, P.hd], [0, P.hcz, P.hw * 0.9, P.hd * 0.9], { sides: 8, ch: 0.2, group: 'head', block: 'face', caps: 'top' });
  }
  // ---- arms (left; mirrored)
  const ax = P.shX, aw = P.armX, fw = P.foreX;
  add('delt', 'armL', 'body', P.shoulderY - P.arm * 0.12, P.shoulderY + 0.035 * B, [ax, 0, aw * 1.12, aw * 1.15], [ax - aw * 0.25, 0, aw * 0.72, aw * 0.78], { ch: 0.45, mirror: true, caps: 'top', sides: cog ? 8 : 10, group: 'deltL' });
  add('uarm', 'armL', 'body', P.elbowY - 0.01 * B, P.shoulderY - P.arm * 0.05, [ax, 0, aw * 0.84, aw * 0.88], [ax, 0, aw, aw * 1.03], { ch, mirror: true, caps: 'bot' });
  if (cog) add('elbowBall', 'foreL', 'joint', P.elbowY - aw * 0.8, P.elbowY + aw * 0.8, [ax, 0, aw * 0.6, aw * 0.6], [ax, 0, aw * 0.6, aw * 0.6], { sides: 10, mirror: true });
  if (P.forearm > 1.35) {
    // popeye forearms: a big bulge toward the wrist
    const m = P.wristY + (P.elbowY - P.wristY) * 0.4;
    add('farm', 'foreL', 'body', m, P.elbowY + 0.01 * B, [ax, 0.003 * B, fw * 1.05, fw * 1.1], [ax, 0, aw * 0.85, aw * 0.9], { ch, mirror: true, caps: 'top', group: 'farmL' });
    add('farm', 'foreL', 'body', P.wristY - 0.005 * B, m, [ax, 0.004 * B, fw * 0.62, fw * 0.66], [ax, 0.003 * B, fw * 1.05, fw * 1.1], { ch, mirror: true, caps: 'bot', group: 'farmL' });
  } else add('farm', 'foreL', 'body', P.wristY - 0.004 * B, P.elbowY + 0.01 * B, [ax, 0.002 * B, fw * 0.72, fw * 0.78], [ax, 0, fw, fw * 1.02], { ch, mirror: true, caps: cog ? 'both' : 'top' });
  handSegs(P, add);
  // ---- legs (left; mirrored unless a peg replaces the right shin)
  const lx = P.hipX, tw = P.thighX, cw = P.calfX;
  const legSegs = (mir: boolean, side: 1 | -1) => {
    const o = (x: number) => side * x;
    const bn = (b: string) => (side > 0 ? b : b.replace(/L$/, 'R'));
    const m = { mirror: mir };
    add('thigh', bn('thighL'), 'body', P.kneeY - 0.01 * B, P.hipY + 0.04 * leg, [o(lx), 0.003 * B, tw * 0.74, tw * 0.78], [o(lx + 0.006 * B), -0.002 * B, tw, tw * 1.03], { ch, caps: 'bot', ...m });
    if (cog) add('kneeBall', bn('shinL'), 'joint', P.kneeY - cw * 0.8, P.kneeY + cw * 0.8, [o(lx), 0, cw * 0.72, cw * 0.72], [o(lx), 0, cw * 0.72, cw * 0.72], { sides: 10, ...m });
    const midY = P.kneeY - (P.kneeY - P.ankleY) * 0.38;
    add('calf', bn('shinL'), 'body', midY, P.kneeY + 0.012 * B, [o(lx), -0.008 * B, cw * 0.98, cw * 1.04], [o(lx), 0, cw * 0.86, cw * 0.9], { ch, caps: 'top', ...m, group: 'calf' + side });
    add('shin', bn('shinL'), 'body', P.ankleY - 0.004 * B, midY, [o(lx), 0, cw * 0.62, cw * 0.68], [o(lx), -0.008 * B, cw * 0.98, cw * 1.04], { ch, caps: 'none', ...m, group: 'calf' + side });
    footSegs(P, add, side, mir);
  };
  legSegs(!peg, 1);
  if (peg) {
    // right leg: thigh as usual, then a wooden peg from the knee down
    add('thigh', 'thighR', 'body', P.kneeY - 0.01 * B, P.hipY + 0.04 * leg, [-lx, 0.003 * B, tw * 0.74, tw * 0.78], [-lx - 0.006 * B, -0.002 * B, tw, tw * 1.03], { ch, caps: 'bot' });
    add('pegCup', 'shinR', 'wood', P.kneeY - 0.06 * B, P.kneeY + 0.02 * B, [-lx, 0, cw * 0.7, cw * 0.74], [-lx, 0, cw * 0.95, cw], { ch: 0.4, data: { col: [120, 78, 44] } });
    add('peg', 'shinR', 'wood', 0, P.kneeY - 0.05 * B, [-lx, 0.01 * B, cw * 0.3, cw * 0.3], [-lx, 0, cw * 0.48, cw * 0.48], { ch: 0.4, data: { col: [150, 104, 62] } });
    add('pegTip', 'shinR', 'metal', -0.002, 0.03 * B, [-lx, 0.01 * B, cw * 0.34, cw * 0.34], null, { ch: 0.4 });
  }
  return S;
}

type Adder = (part: string, bone: string, mat: string, y0: number, y1: number, b: R4, t: R4 | null, o?: Partial<Seg>) => Seg;

function handSegs(P: Prop, add: Adder) {
  const ax = P.shX, hw = P.handW, ht = P.handT, L = P.handLen, wy = P.wristY;
  const x = P.look.extra || {};
  const paw = P.beast && !x.gloves;
  const mat = 'hand';
  // palm (width runs front/back with the arm hanging, thickness across)
  add('palm', 'handL', mat, wy - L * 0.5, wy + 0.004 * P.B, [ax - ht * 0.05, hw * 0.12, ht * 1.0, hw * 0.92], [ax, hw * 0.05, ht * 0.9, hw * 0.78], { ch: 0.35, mirror: true, dens: 1.25, group: 'handL' });
  // curled fingers: a chunky block, slightly toward the palm side
  add('fingers', 'handL', mat, wy - L * (P.cog ? 0.88 : 0.95), wy - L * 0.48, [ax - ht * 0.25, hw * 0.16, ht * 0.95, hw * 0.88], [ax - ht * 0.08, hw * 0.14, ht * 1.04, hw * 0.94], { ch: 0.4, mirror: true, dens: 1.25, caps: 'bot', group: 'handL' });
  // thumb over the front
  add('thumb', 'handL', mat, wy - L * 0.62, wy - L * 0.12, [ax - ht * 0.45, hw * 0.98, ht * 0.5, ht * 0.55], [ax - ht * 0.2, hw * 0.82, ht * 0.62, ht * 0.62], { ch: 0.4, mirror: true, dens: 1.25, rot: { p: [ax, wy - L * 0.2, hw * 0.8], e: [-0.25, 0, 0.18] } });
  if (paw && x.claws !== false) {
    for (const k of [-0.5, 0, 0.5]) add('claw', 'handL', 'horn', wy - L * 1.06, wy - L * 0.9, [ax - ht * 0.6, hw * 0.14 + k * hw * 0.6, 0.004 * P.B, 0.006 * P.B], [ax - ht * 0.3, hw * 0.14 + k * hw * 0.6, 0.009 * P.B, 0.012 * P.B], { ch: 0.3, mirror: true, caps: 'top' });
  }
}

function footSegs(P: Prop, add: Adder, side: 1 | -1, mirror: boolean) {
  const lx = P.hipX * side, fl = P.footL, fx = P.footX, fz0 = -0.26 * fl, B = P.B;
  const bn = side > 0 ? 'footL' : 'footR';
  const o = { mirror, mat: 'shoe' };
  if (P.cog) {
    add('foot', bn, 'shoe', 0, P.ankleY + 0.01 * B, [lx, fz0 + 0.45 * fl, fx * 1.1, 0.5 * fl], [lx, fz0 + 0.35 * fl, fx * 0.85, 0.3 * fl], { ch: 0.2, ...o });
    return;
  }
  add('foot', bn, 'shoe', 0, P.ankleY + 0.015 * B, [lx, fz0 + 0.38 * fl, fx, 0.38 * fl], [lx, fz0 + 0.22 * fl, fx * 0.78, 0.2 * fl], { ch: 0.32, ...o });
  add('toe', bn, 'shoe', 0, P.ankleY * 0.62, [lx, fz0 + 0.84 * fl, fx * 1.04, 0.17 * fl], [lx, fz0 + 0.8 * fl, fx * 0.92, 0.15 * fl], { ch: 0.48, ...o });
}
