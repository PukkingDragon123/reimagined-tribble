// SALTCROWN animation table on Limbo Phobia's HumanAnimator (src/chars/limbo/humanAnim.ts): every name a scene, a
// skill (data/skills.ts `anim`) or the story (data/story.ts) asks a Character to play maps onto Limbo's own actions,
// its combat / motion poses (limbo/combatAnims.ts, limbo/motionAnims.ts), its emotes and full-body states, plus the
// SALTCROWN poses registered below (block, one-handed pistol, laugh, talk, rally, wave-off, the hero pose, the
// personality idles). Limbo's animator crossfades every switch (inertialization), plants the feet, turns the head to
// look-at targets and reacts to hits; this table only says what to play, for how long, and when the events fire.
import type { Pose, JointName } from './limbo/humanRig';
import { registerPose, type AnimInput, type FullBody, type Stance, type PoseReach } from './limbo/humanAnim';

/** how a weapon is held and swung (looks.ts WEAPONS maps every weapon id to one) */
export type WeaponClass = 'blade' | 'knives' | 'pistol' | 'long' | 'spear' | 'blunt' | 'heavy' | 'fists';
/** Limbo's weapon style + two-handedness for a class (AnimInput.weapon / twoHanded) */
export const LIMBO_WEAPON: Record<WeaponClass, { weapon: string; two: boolean }> = {
  blade: { weapon: 'blade', two: false }, knives: { weapon: 'blade', two: false }, pistol: { weapon: 'firearm', two: false },
  long: { weapon: 'firearm', two: true }, spear: { weapon: 'spear', two: true }, blunt: { weapon: 'blunt', two: false },
  heavy: { weapon: 'axe', two: true }, fists: { weapon: 'unarmed', two: false },
};

export type AnimEventName = 'hit' | 'release' | 'step' | 'land' | 'end';

/** one resolved step of an animation (a chain such as a flurry has several) */
export interface AnimStep {
  /** Limbo action (AnimInput.action): an action, a registered pose ('cb_cut', 'sc_block'...) or 'emote:<name>' */
  act: string;
  /** seconds at speed 1 */
  dur: number;
  /** normalised times (0..1) of the events */
  ev?: [number, AnimEventName][];
}
export interface AnimDef {
  /** the steps (one for most anims), chosen by weapon class */
  steps: (wc: WeaponClass) => AnimStep[];
  loop?: boolean;
  /** stays on its last frame until something else plays (block, aim, windup) */
  hold?: boolean;
  /** full-body state (sit, lie, kneel, dead...) */
  full?: FullBody;
  /** swim / crawl */
  stance?: Stance;
  /** locomotion speed (m/s) shown when the scene does not move the character (previews) */
  speed?: number;
  /** face while it plays */
  expr?: string;
  /** physics: a knockdown gets up again, a KO stays down */
  ragdoll?: 'knock' | 'ko';
  /** the mouth moves */
  talk?: boolean;
  /** AnimInput extras while it plays */
  panic?: number; tired?: number;
  /** procedural hit reaction (Character.play('hit')) */
  react?: boolean;
}

const one = (act: string, dur: number, ev?: [number, AnimEventName][]) => (): AnimStep[] => [{ act, dur, ev }];
const H = (u: number): [number, AnimEventName][] => [[u, 'hit']];
const R = (u: number): [number, AnimEventName][] => [[u, 'release']];
const loco = (speed: number): AnimDef => ({ steps: one('', 1), loop: true, speed });
const emote = (name: string, dur: number, o: Partial<AnimDef> = {}): AnimDef => ({ steps: one('emote:' + name, dur), ...o });
const pose = (name: string, dur: number, o: Partial<AnimDef> = {}): AnimDef => ({ steps: one(name, dur), ...o });

/** the basic strike of each weapon class (hit at the end of the pose's sharp segment) */
function strike(wc: WeaponClass): AnimStep {
  switch (wc) {
    case 'blade': return { act: 'cb_cut', dur: 0.42, ev: H(0.36) };
    case 'knives': return { act: 'cb_jab', dur: 0.24, ev: H(0.42) };
    case 'blunt': return { act: 'cb_club', dur: 0.56, ev: H(0.5) };
    case 'heavy': return { act: 'swing2h', dur: 0.95, ev: H(0.52) };
    case 'spear': return { act: 'stab', dur: 0.62, ev: H(0.52) };
    case 'pistol': return { act: 'cb_club', dur: 0.5, ev: H(0.5) };
    case 'long': return { act: 'cb_bash', dur: 0.7, ev: H(0.52) };
    default: return { act: 'cb_jab', dur: 0.26, ev: H(0.42) };
  }
}
function heavy(wc: WeaponClass): AnimStep {
  switch (wc) {
    case 'heavy': case 'long': return { act: 'cb_overhead', dur: 0.9, ev: H(0.56) };
    case 'spear': return { act: 'cb_lunge', dur: 0.6, ev: H(0.4) };
    case 'knives': return { act: 'cb_counter', dur: 0.5, ev: H(0.35) };
    default: return { act: 'cb_heavy', dur: 0.62, ev: H(0.4) };
  }
}

export const ANIMS: Record<string, AnimDef> = {
  // ------------------------------------------------ locomotion (the gait; speed comes from the scene's velocity)
  idle: loco(0), stand: loco(0), walk: loco(1.35), run: loco(3.4), sprint: loco(5.6),
  // ------------------------------------------------ combat
  attack_slash: { steps: (wc) => [strike(wc)] },
  attack_heavy: { steps: (wc) => [heavy(wc)] },
  heavy: { steps: (wc) => [heavy(wc)] },
  flurry: {
    steps: (wc) => wc === 'knives' || wc === 'fists'
      ? [{ act: 'cb_jab', dur: 0.2, ev: H(0.42) }, { act: 'cb_jab2', dur: 0.2, ev: H(0.42) }, { act: 'cb_jab', dur: 0.2, ev: H(0.42) }, { act: 'cb_jab2', dur: 0.2, ev: H(0.42) }, heavy(wc)]
      : [strike(wc), { ...strike(wc), dur: strike(wc).dur * 0.85 }, heavy(wc)],
  },
  windup: { steps: one('cb_charge', 1.0), hold: true },
  tidefist_charge: { steps: one('cb_charge', 1.2), hold: true, expr: 'angry' },
  shoot: {
    steps: (wc) => wc === 'pistol' ? [{ act: 'sc_pistol_shot', dur: 0.75, ev: R(0.12) }]
      : wc === 'long' ? [{ act: 'shoot', dur: 0.8, ev: R(0.08) }]
        : wc === 'spear' ? [{ act: 'cb_lunge', dur: 0.6, ev: R(0.4) }]
          : [{ act: 'throw', dur: 0.6, ev: R(0.5) }],
  },
  aim: { steps: (wc) => [{ act: wc === 'pistol' ? 'sc_pistol' : wc === 'long' ? 'aim_gun' : wc === 'spear' ? 'aim_throw' : 'aim_melee', dur: 1 }], hold: true },
  throw: { steps: one('throw', 0.62, R(0.5)) },
  block: { steps: one('sc_block', 0.3), hold: true },
  dodge: { steps: one('cb_dodge_b', 0.42) },
  hit: { steps: one('flinch', 0.38), react: true, expr: 'pain' },
  stagger: { steps: one('mo_reel_b', 0.85), expr: 'pain' },
  knockdown: { steps: one('', 1.6), ragdoll: 'knock', expr: 'pain' },
  getup: { steps: one('mo_getup_back', 1.8) },
  ko: { steps: one('', 1), ragdoll: 'ko', hold: true, expr: 'dead' },
  charge: { steps: one('cb_tackle', 0.7, H(0.45)), expr: 'angry' },
  dash: { steps: one('cb_lunge', 0.5, H(0.4)) },
  leap: { steps: one('cb_leap', 0.9, [[0.3, 'release'], [0.78, 'land'], [0.8, 'hit']]) },
  dive: { steps: one('mo_land_roll', 1.0, [[0.35, 'land']]) },
  sweep: { steps: one('swing2h', 0.95, H(0.52)) },
  // ------------------------------------------------ emotes and talk
  cheer: emote('cheer', 2.0, { expr: 'happy' }),
  laugh: pose('sc_laugh', 2.2, { expr: 'happy', talk: true }),
  point: emote('point', 1.6),
  rally: pose('sc_rally', 1.8, { expr: 'grin', talk: true }),
  wave: emote('wave', 1.6, { loop: true, expr: 'smile' }),
  wave_off: pose('sc_wave_off', 1.4, { expr: 'sleepy' }),
  talk: pose('sc_talk', 2.4, { loop: true, talk: true }),
  serious: pose('sc_serious', 3, { loop: true, expr: 'angry' }),
  pose: pose('sc_pose', 3, { loop: true, expr: 'grin' }),
  calm: pose('breathe', 16, { loop: true }),
  glow: loco(0),
  shrug: emote('shrug', 1.6), salute: emote('salute', 1.8), bow: emote('bow', 1.8), clap: emote('clap', 1.6, { loop: true, expr: 'happy' }),
  facepalm: emote('facepalm', 1.8), flex: emote('flex', 2.2, { expr: 'grin' }), dance: emote('dance', 4, { loop: true, expr: 'happy' }),
  // ------------------------------------------------ work and life
  repair: pose('hammer', 0.625, { loop: true }),
  cook: pose('cook', 2, { loop: true }),
  eat: pose('eat', 1.6, { loop: true }),
  carry: pose('carry', 1, { loop: true }),
  pick_up: pose('pickup', 0.9, { steps: one('pickup', 0.9, R(0.5)) }),
  climb: pose('mo_climb', 1.2, { loop: true }),
  panic: pose('panic', 2, { loop: true, panic: 1, expr: 'fear' }),
  sit: { steps: one('', 1), full: 'sit', loop: true },
  // ------------------------------------------------ the Ledger King on the Ledgerstone (seated; rewind rises and sits again)
  king_idle: pose('kg_idle', 8, { loop: true }),
  king_write: pose('kg_write', 4, { loop: true }),
  king_gaze_down: pose('kg_gaze', 2.4, { hold: true }),
  king_rewind: pose('kg_rewind', 4.4),
  king_tear_page: pose('kg_tear', 2.4),
  sit_idle: { steps: one('', 1), full: 'sit', loop: true },
  kneel: { steps: one('', 1), full: 'kneel', loop: true },
  sleep: { steps: one('', 1), full: 'lie', loop: true, expr: 'sleepy' },
  swim: { steps: one('', 1), stance: 'swim', loop: true, speed: 1.2 },
  tread: { steps: one('', 1), stance: 'swim', loop: true, speed: 0 },
};
/** creature-only names a human ignores (plays idle): companions' skills */
for (const n of ['roar', 'bite', 'belch', 'belch_charge']) ANIMS[n] = loco(0);
/** every name Character.play() knows (charlab cycles through these) */
export const ANIM_LIST = Object.keys(ANIMS);
/** anims that are plain locomotion (no action) */
export const LOCO = new Set(['idle', 'stand', 'walk', 'run', 'sprint', 'glow', 'roar', 'bite', 'belch', 'belch_charge']);

// ================================================================== personality idles (upper-body overlays)
/** proud, serious, nervous, lazy, hyper, cocky, aloof, sly, cute, feral, robot, guard: the pose each one idles in */
export const PERSONALITY_IDLE: Record<string, { act: string; panic?: number; tired?: number }> = {
  proud: { act: 'sc_idle_hips' }, cocky: { act: 'sc_idle_cocky' }, serious: { act: 'sc_idle_arms' }, guard: { act: 'sc_idle_behind' },
  aloof: { act: 'sc_idle_behind' }, nervous: { act: 'sc_idle_wring', panic: 0.35 }, lazy: { act: '', tired: 0.85 }, hyper: { act: 'sc_idle_bounce' },
  sly: { act: 'sc_idle_wring' }, cute: { act: 'sc_idle_clasp' }, feral: { act: 'sc_idle_feral' }, robot: { act: 'sc_idle_robot' },
};

// ================================================================== the SALTCROWN poses
type V = [number, number, number];
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const S = (P: Pose, j: JointName, x: number, y = 0, z = 0) => { P[j] = [x, y, z] as V; };
const UPPER: JointName[] = ['spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];
const ARMS_HEAD: JointName[] = ['chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];
const ARM_L: JointName[] = ['uarmL', 'farmL', 'handL'];
const LEGS: JointName[] = ['hips', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const WITH_LEGS: JointName[] = [...UPPER, ...LEGS];
/** fade in over the first `a`, out over the last `b` of a one-shot */
const env = (u: number, a = 0.18, b = 0.2) => (u < a ? ease(u / a) : u > 1 - b ? ease((1 - u) / b) : 1);
const braced = (P: Pose, k = 1) => { S(P, 'thighL', -0.28 * k, 0, 0.12 * k); S(P, 'shinL', 0.34 * k); S(P, 'footL', -0.06 * k, 0.15 * k); S(P, 'thighR', 0.2 * k, 0, -0.12 * k); S(P, 'shinR', 0.3 * k); S(P, 'footR', -0.2 * k, -0.3 * k); P.rootY = -0.06 * k; };
// ---- hand contact: the wrist placed by Limbo's arm IK on the dressed body (HumanRig.bodyExtents via AnimInput.body),
// so the same pose fits the tiny round cook, a giant and a beanpole. The FK angles beside each reach are what far LODs
// (no IK) show; they are close to the IK result.
type Reach = PoseReach;
const BODY = { waistX: 0.14, back: 0.1, front: 0.11, chestFront: 0.13 };
const body = (inp: AnimInput) => inp.body ?? BODY;
/** a fist / the heel of the hand on the hip, the elbow out to the side and a little back */
const handOnHip = (P: Pose, side: 'L' | 'R', e: number, inp: AnimInput, out: Reach[]) => {
  const k = side === 'L' ? 1 : -1, b = body(inp);
  S(P, ('uarm' + side) as JointName, 1.45 * e, -0.97 * k * e, 1.45 * k * e); S(P, ('farm' + side) as JointName, -1.75 * e); S(P, ('hand' + side) as JointName, 0.2 * e, 0, 0.45 * k * e);
  out.push({ side, w: e, x: k * (b.waistX + 0.045), y: 0.085, z: -0.01, space: 2, px: k * 0.95, py: -0.1, pz: -0.35 });
};
/** the hands held behind the back (one hand round the other wrist) */
const handsBehind = (P: Pose, e: number, inp: AnimInput, out: Reach[], left = true, right = true) => {
  const b = body(inp);
  if (left) { S(P, 'uarmL', 0.5 * e, -1.4 * e, 0); S(P, 'farmL', -1.45 * e); S(P, 'handL', 0.1 * e, 0, 0.3 * e); out.push({ side: 'L', w: e, x: 0.035, y: 0.03, z: -(b.back + 0.07), space: 2, px: 0.8, py: -0.25, pz: -0.6 }); }
  if (right) { S(P, 'uarmR', 0.5 * e, 1.4 * e, 0); S(P, 'farmR', -1.45 * e); S(P, 'handR', 0.1 * e, 0, -0.3 * e); out.push({ side: 'R', w: e, x: -0.02, y: 0.06, z: -(b.back + 0.09), space: 2, px: -0.8, py: -0.25, pz: -0.6 }); }
};
const weaponRest = (P: Pose, inp: AnimInput) => {
  // whatever the hand holds rests ready: a blade low and forward, a harpoon upright like a staff, a long gun / heavy
  // thing over the shoulder
  if (inp.weapon === 'spear') { S(P, 'uarmR', -0.1, 0.1, -0.14); S(P, 'farmR', -1.4, 0, 0); S(P, 'handR', 0.05, 0, 0.12); }
  else if (inp.twoHanded) { S(P, 'uarmR', -0.35, 0.3, -0.35); S(P, 'farmR', -1.95, 0.2, 0); S(P, 'handR', -0.4, 0, 0); }
  else { S(P, 'uarmR', -0.22, 0.08, -0.12); S(P, 'farmR', -0.75, 0, 0); S(P, 'handR', 0.35, 0, 0); }
  if (inp.heldL) { S(P, 'uarmL', -0.22, -0.08, 0.12); S(P, 'farmL', -0.75, 0, 0); S(P, 'handL', 0.35, 0, 0); P.gripL = 1; }
  P.gripR = 1;
};
const armed = (inp: AnimInput) => inp.holding && inp.weapon !== 'unarmed';

// ---- block: a parry across the face with the weapon, a two-hand guard with a long thing, a boxer's high guard
registerPose('sc_block', (t, _dur, inp, time) => {
  const P: Pose = {};
  const k = ease(t / 0.14);
  const bob = Math.sin(time * 4) * 0.015;
  const w = inp.weapon || 'unarmed';
  if (w === 'unarmed' || !inp.holding) {
    S(P, 'uarmL', -1.15 * k + bob, -0.35 * k, 0.28 * k); S(P, 'farmL', -2.35 * k); S(P, 'handL', 0.2, 0, 0.25 * k);
    S(P, 'uarmR', -1.05 * k - bob, 0.35 * k, -0.28 * k); S(P, 'farmR', -2.35 * k); S(P, 'handR', 0.2, 0, -0.25 * k);
    S(P, 'head', 0.28 * k, 0, 0); S(P, 'chest', 0.12 * k, 0, 0); S(P, 'spine', 0.1 * k, 0, 0);
    P.gripL = 1; P.gripR = 1;
  } else if (inp.twoHanded) {
    // haft held level across the chest, both arms braced out
    S(P, 'uarmR', -1.15 * k + bob, 0.55 * k, -0.35 * k); S(P, 'farmR', -1.15 * k); S(P, 'handR', 0.1, 0, 0.9 * k);
    S(P, 'uarmL', -1.15 * k + bob, -0.55 * k, 0.35 * k); S(P, 'farmL', -1.15 * k); S(P, 'handL', 0.1, 0, -0.9 * k);
    S(P, 'chest', 0.08 * k, 0, 0); S(P, 'head', 0.18 * k, 0, 0);
    P.gripL = 1; P.gripR = 1;
  } else {
    // a hanging parry: the hilt high by the right temple, the blade slanting down across the body
    S(P, 'uarmR', -1.55 * k + bob, 0.65 * k, -0.55 * k); S(P, 'farmR', -1.35 * k); S(P, 'handR', 0.5 * k, 0, 1.2 * k);
    if (inp.heldL) { S(P, 'uarmL', -1.2 * k - bob, -0.5 * k, 0.4 * k); S(P, 'farmL', -1.5 * k); S(P, 'handL', 0.4 * k, 0, -0.9 * k); }
    else { S(P, 'uarmL', -0.75 * k, -0.25 * k, 0.4 * k); S(P, 'farmL', -1.7 * k); S(P, 'handL', 0.2, 0, 0.2); }
    S(P, 'chest', 0.06 * k, -0.25 * k, 0); S(P, 'head', 0.15 * k, 0.2 * k, 0);
    P.gripR = 1; P.gripL = inp.heldL ? 1 : 0.7;
  }
  braced(P, k);
  return { pose: P, mask: WITH_LEGS };
}, { aim: true, dur: 0.3 });

// ---- one-handed pistol: side-on duelist, the arm straight out, the free hand on the hip; the shot kicks the muzzle up
const pistol = (shot: boolean) => (t: number, dur: number, inp: AnimInput, time: number): { pose: Pose; mask: JointName[]; reach: Reach[] } => {
  const P: Pose = {}, R: Reach[] = [];
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1;
  const k = shot ? env(u, 0.08, 0.25) : ease(t / 0.25);
  const kick = shot ? (u < 0.12 ? 0 : u < 0.2 ? ease((u - 0.12) / 0.08) : 1 - ease((u - 0.2) / 0.45)) : 0;
  const sway = Math.sin(time * 1.4) * 0.012;
  const ap = inp.aimPitch || 0;
  S(P, 'chest', 0.02, -0.38 * k, 0); S(P, 'spine', 0.02, -0.12 * k, 0); S(P, 'head', 0.04 - kick * 0.05, 0.48 * k, 0.04);
  S(P, 'uarmR', lerp(-0.4, -1.5 - ap, k) - kick * 0.35 + sway, 0.5 * k, lerp(-0.1, -0.05, k)); S(P, 'farmR', lerp(-0.6, -0.04, k) - kick * 0.25); S(P, 'handR', lerp(0.1, -0.02, k) - kick * 0.4, 0, 0);
  handOnHip(P, 'L', k, inp, R);
  braced(P, 0.6 * k);
  P.gripR = 1; P.gripL = 0.8;
  return { pose: P, mask: WITH_LEGS, reach: R };
};
registerPose('sc_pistol', pistol(false), { aim: true, dur: 1 });
registerPose('sc_pistol_shot', pistol(true), { aim: true, dur: 0.75 });

// ---- laugh: head back, hands on the belly, the shoulders shaking
registerPose('sc_laugh', (t, dur, inp, time) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1, e = env(u, 0.12, 0.22);
  const sh = (Math.abs(Math.sin(time * 13)) * 0.06 + Math.sin(time * 6.5) * 0.02) * e;
  const b = body(inp);
  S(P, 'spine', -0.08 * e + sh * 0.5, 0, 0); S(P, 'chest', -0.12 * e + sh, 0, 0); S(P, 'neck', -0.1 * e, 0, 0); S(P, 'head', -0.38 * e + sh * 0.8, 0, 0.06 * e);
  S(P, 'uarmL', -0.28 * e, -0.35 * e, 0.22 * e); S(P, 'farmL', -1.55 * e - sh, 0.3 * e, 0); S(P, 'handL', 0.2 * e, 0, 0.3 * e);
  S(P, 'uarmR', -0.28 * e, 0.35 * e, -0.22 * e); S(P, 'farmR', -1.55 * e - sh, -0.3 * e, 0); S(P, 'handR', 0.2 * e, 0, -0.3 * e);
  P.gripL = 0.2; P.gripR = 0.2;
  P.rootY = -sh * 0.15;
  const z = b.front + 0.045 + sh * 0.2;
  const reach: Reach[] = [
    { side: 'L', w: e, x: 0.075, y: 0.16 + sh * 0.3, z, space: 2, px: 0.9, py: -0.45, pz: -0.2 },
    { side: 'R', w: e, x: -0.085, y: 0.1 + sh * 0.3, z, space: 2, px: -0.9, py: -0.45, pz: -0.2 },
  ];
  if (inp.holding) reach.pop();
  return { pose: P, mask: UPPER, reach };
}, { dur: 2.2 });

// ---- talk: open-handed gestures that come and go with the phrases
registerPose('sc_talk', (t, _dur, _inp, time) => {
  const P: Pose = {};
  const ph = Math.sin(t * 1.7), ph2 = Math.sin(t * 2.9 + 1), beat = Math.max(0, Math.sin(t * 5.3)) * 0.08;
  const r = 0.5 + 0.5 * ph, l = 0.5 + 0.5 * Math.sin(t * 1.1 + 2.2);
  S(P, 'uarmR', -0.35 - r * 0.45 - beat, 0.25 * r, -0.2 - 0.15 * r); S(P, 'farmR', -0.9 - r * 0.55 + ph2 * 0.08); S(P, 'handR', -0.15 * r, 0, -0.7 * r);
  S(P, 'uarmL', -0.15 - l * 0.35, -0.15 * l, 0.12 + 0.1 * l); S(P, 'farmL', -0.5 - l * 0.7); S(P, 'handL', -0.1 * l, 0, 0.5 * l);
  S(P, 'chest', 0.02, Math.sin(time * 0.7) * 0.08, 0); S(P, 'head', 0.02 + beat * 0.4, Math.sin(t * 0.9) * 0.12, Math.sin(t * 1.3) * 0.05);
  P.gripR = 0.15; P.gripL = 0.25;
  return { pose: P, mask: ARMS_HEAD };
}, { dur: 2.4 });

// ---- rally: the weapon / fist thrust up, the other arm wide, chest out, shouting
registerPose('sc_rally', (t, dur, _inp, time) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1, e = env(u, 0.14, 0.2);
  const pump = Math.max(0, Math.sin(time * 7)) * 0.12 * e;
  S(P, 'uarmR', -0.25, 0.1, -2.75 * e - pump); S(P, 'farmR', -0.25 - pump); S(P, 'handR', 0, 0, 0);
  S(P, 'uarmL', -0.45 * e, 0, 0.9 * e); S(P, 'farmL', -0.7 * e); S(P, 'handL', 0, 0, 0.3 * e);
  S(P, 'chest', -0.18 * e, 0.1 * e, 0); S(P, 'spine', -0.06 * e, 0, 0); S(P, 'head', -0.28 * e, -0.1 * e, 0);
  braced(P, 0.7 * e);
  P.gripR = 1; P.gripL = 0.4;
  return { pose: P, mask: WITH_LEGS };
}, { dur: 1.8 });

// ---- wave-off: an old man's "bah": the head turns away, eyes shut, the back of the hand flicks twice
registerPose('sc_wave_off', (t, dur) => {
  const P: Pose = {};
  const u = dur > 0 ? clamp(t / dur, 0, 1) : 1, e = env(u, 0.15, 0.25);
  const fl = u > 0.25 && u < 0.75 ? Math.max(0, Math.sin((u - 0.25) / 0.5 * Math.PI * 4)) : 0;
  S(P, 'uarmR', -0.55 * e, 0.45 * e, -0.35 * e); S(P, 'farmR', -1.6 * e + fl * 0.35); S(P, 'handR', -0.2 * e, 0, (-0.3 - fl * 0.9) * e);
  S(P, 'head', -0.12 * e, -0.55 * e, 0.12 * e); S(P, 'chest', -0.05 * e, -0.12 * e, 0); S(P, 'neck', 0, -0.15 * e, 0);
  P.gripR = 0.1; P.blink = 0.85 * e;
  return { pose: P, mask: ['uarmR', 'farmR', 'handR', 'head', 'neck', 'chest'] };
}, { dur: 1.4 });

// ---- hero pose: fists on the hips, chest out, chin up, feet apart
const heroPose = (t: number, _d: number, inp: AnimInput, time: number): { pose: Pose; mask: JointName[]; reach: Reach[] } => {
  const P: Pose = {}, R: Reach[] = [];
  const e = ease(t / 0.5), br = Math.sin(time * 1.6) * 0.02;
  if (inp.heldL) weaponRest(P, inp); else handOnHip(P, 'L', e, inp, R);
  if (armed(inp)) weaponRest(P, inp); else handOnHip(P, 'R', e, inp, R);
  S(P, 'chest', (-0.16 + br) * e, 0, 0); S(P, 'spine', -0.05 * e, 0, 0); S(P, 'head', -0.14 * e, 0.12 * e, 0);
  S(P, 'thighL', -0.02, 0, 0.16 * e); S(P, 'thighR', -0.02, 0, -0.16 * e); S(P, 'footL', 0, 0, -0.12 * e); S(P, 'footR', 0, 0, 0.12 * e);
  P.gripL = P.gripL ?? 1; P.gripR = P.gripR ?? 1;
  return { pose: P, mask: [...UPPER, 'thighL', 'thighR', 'footL', 'footR'], reach: R };
};
registerPose('sc_pose', heroPose, { dur: 3 });
registerPose('sc_idle_hips', (t, d, inp, time) => { const r = heroPose(t, d, inp, time); r.pose.head![0] *= 0.4; r.pose.chest![0] *= 0.6; return { pose: r.pose, mask: UPPER, reach: r.reach }; }, { dur: 4 });

// ---- arms folded across the chest (serious; the weapon hand rests instead when armed)
const armsFolded = (t: number, _d: number, inp: AnimInput, time: number): { pose: Pose; mask: JointName[]; reach: Reach[] } => {
  const P: Pose = {}, R: Reach[] = [];
  const e = ease(t / 0.6), br = Math.sin(time * 1.3) * 0.004;
  const cf = body(inp).chestFront;
  if (armed(inp)) {
    // the weapon arm rests; the free forearm lies across the belly
    weaponRest(P, inp);
    if (!inp.heldL) { S(P, 'uarmL', -0.35 * e, -0.5 * e, 0.1 * e); S(P, 'farmL', -1.85 * e); S(P, 'handL', 0, 0, 0.2 * e); R.push({ side: 'L', w: e, x: -0.06, y: -0.2, z: cf + 0.06, space: 1, px: 0.9, py: -0.6, pz: 0.1 }); }
  } else {
    S(P, 'uarmR', -0.5 * e, 0.95 * e, -0.14 * e); S(P, 'farmR', -1.95 * e, -0.1 * e, 0); S(P, 'handR', 0, 0, -0.2 * e);
    S(P, 'uarmL', -0.42 * e, -0.92 * e, 0.16 * e); S(P, 'farmL', -1.85 * e, 0.1 * e, 0); S(P, 'handL', 0, 0, 0.2 * e);
    // the left forearm underneath, its hand tucked under the right upper arm; the right forearm on top, hand on the left biceps
    R.push({ side: 'L', w: e, x: -0.13, y: -0.13 + br, z: cf + 0.05, space: 1, px: 0.95, py: -0.5, pz: 0.25 });
    R.push({ side: 'R', w: e, x: 0.14, y: -0.08 + br, z: cf + 0.1, space: 1, px: -0.95, py: -0.45, pz: 0.3 });
  }
  S(P, 'chest', -0.06 * e, 0, 0); S(P, 'head', 0.06 * e, 0, 0);
  P.gripL = 0.6; P.gripR = P.gripR ?? 0.6;
  return { pose: P, mask: ARMS_HEAD, reach: R };
};
registerPose('sc_serious', armsFolded, { dur: 3 });
registerPose('sc_idle_arms', armsFolded, { dur: 4 });

// ---- hands clasped behind the back (guards, aloof poets)
registerPose('sc_idle_behind', (t, _d, inp, time) => {
  const P: Pose = {}, R: Reach[] = [];
  const e = ease(t / 0.6), br = Math.sin(time * 1.2) * 0.015;
  const a = armed(inp);
  if (a) weaponRest(P, inp);
  handsBehind(P, e, inp, R, !inp.heldL, !a);
  S(P, 'chest', (-0.1 + br) * e, 0, 0); S(P, 'head', -0.06 * e, Math.sin(time * 0.31) * 0.25, 0);
  P.gripL = P.gripL ?? 0.5; P.gripR = P.gripR ?? 0.5;
  return { pose: P, mask: ARMS_HEAD, reach: R };
}, { dur: 4 });

// ---- cocky: one hand on the hip, the weight on one leg, chin up
registerPose('sc_idle_cocky', (t, _d, inp, time) => {
  const P: Pose = {}, R: Reach[] = [];
  const e = ease(t / 0.5);
  if (inp.heldL) weaponRest(P, inp); else handOnHip(P, 'L', e, inp, R);
  if (armed(inp)) weaponRest(P, inp); else { S(P, 'uarmR', -0.12 * e, 0, -0.1 * e); S(P, 'farmR', -0.35 * e); }
  S(P, 'chest', -0.06 * e, 0.1 * e, -0.04 * e); S(P, 'head', -0.1 * e, 0.18 * e + Math.sin(time * 0.4) * 0.1, -0.1 * e);
  P.gripL = P.gripL ?? 0.8;
  return { pose: P, mask: ARMS_HEAD, reach: R };
}, { dur: 4 });

// ---- nervous / scheming: hands wringing in front of the belly
registerPose('sc_idle_wring', (t, _d, inp, time) => {
  const P: Pose = {}, R: Reach[] = [];
  const e = ease(t / 0.4), w = Math.sin(time * 5.5) * e;
  const b = body(inp);
  const a = armed(inp);
  if (a) weaponRest(P, inp);
  else { S(P, 'uarmR', -0.38 * e, 0.45 * e, -0.05); S(P, 'farmR', -1.35 * e + w * 0.12); S(P, 'handR', 0, w * 0.24, -0.5 * e); R.push({ side: 'R', w: e, x: -0.03 - w * 0.012, y: 0.14 + w * 0.012, z: b.front + 0.09, space: 2, px: -0.85, py: -0.6, pz: -0.25 }); }
  if (!inp.heldL) { S(P, 'uarmL', -0.38 * e, -0.45 * e, 0.05); S(P, 'farmL', -1.35 * e - w * 0.12); S(P, 'handL', 0, -w * 0.24, 0.5 * e); R.push({ side: 'L', w: e, x: a ? 0.02 : 0.03 + w * 0.012, y: 0.14 - w * 0.012, z: b.front + 0.09, space: 2, px: 0.85, py: -0.6, pz: -0.25 }); }
  S(P, 'chest', 0.1 * e, 0, 0); S(P, 'head', 0.12 * e, Math.sin(time * 1.9) * 0.18, 0);
  P.gripL = P.gripL ?? 0.4; P.gripR = P.gripR ?? 0.4;
  return { pose: P, mask: ARMS_HEAD, reach: R };
}, { dur: 4 });

// ---- cute: hands clasped low in front, the head tilting side to side
registerPose('sc_idle_clasp', (t, _d, inp, time) => {
  const P: Pose = {}, R: Reach[] = [];
  const e = ease(t / 0.5), tl = Math.sin(time * 1.3) * 0.14 * e;
  const b = body(inp);
  const a = armed(inp);
  if (a) weaponRest(P, inp);
  else { S(P, 'uarmR', -0.12 * e, 0.42 * e, 0); S(P, 'farmR', -0.85 * e); S(P, 'handR', 0, 0, -0.4 * e); R.push({ side: 'R', w: e, x: -0.02, y: -0.07, z: b.front + 0.07, space: 2, px: -0.6, py: -0.75, pz: -0.1 }); }
  if (!inp.heldL) { S(P, 'uarmL', -0.12 * e, -0.42 * e, 0); S(P, 'farmL', -0.85 * e); S(P, 'handL', 0, 0, 0.4 * e); R.push({ side: 'L', w: e, x: 0.02, y: -0.05, z: b.front + 0.08, space: 2, px: 0.6, py: -0.75, pz: -0.1 }); }
  S(P, 'chest', 0, 0, tl * 0.4); S(P, 'head', 0.04, 0, tl);
  P.gripL = P.gripL ?? 0.3; P.gripR = P.gripR ?? 0.3;
  return { pose: P, mask: ARMS_HEAD, reach: R };
}, { dur: 4 });

// ---- hyper: bouncing on the toes, fists pumping
registerPose('sc_idle_bounce', (t, _d, inp, time) => {
  const P: Pose = {};
  const e = ease(t / 0.3), b = Math.abs(Math.sin(time * 6.5)) * e;
  S(P, 'uarmL', -0.35 * e - b * 0.15, -0.1, 0.3 * e); S(P, 'farmL', -1.6 * e);
  if (armed(inp)) weaponRest(P, inp); else { S(P, 'uarmR', -0.35 * e - b * 0.15, 0.1, -0.3 * e); S(P, 'farmR', -1.6 * e); }
  S(P, 'head', -0.05, Math.sin(time * 2.1) * 0.2, 0);
  P.rootY = b * 0.025; P.gripL = 1; P.gripR = 1;
  return { pose: P, mask: ARMS_HEAD };
}, { dur: 4 });

// ---- feral: hunched forward, arms loose and ready, the head low
registerPose('sc_idle_feral', (t, _d, inp, time) => {
  const P: Pose = {};
  const e = ease(t / 0.5), br = Math.sin(time * 2.2) * 0.03;
  S(P, 'spine', 0.16 * e, 0, 0); S(P, 'chest', (0.18 + br) * e, 0, 0); S(P, 'neck', -0.1 * e, 0, 0); S(P, 'head', -0.22 * e, Math.sin(time * 0.8) * 0.2, 0);
  S(P, 'uarmL', -0.4 * e, 0, 0.42 * e); S(P, 'farmL', -1.2 * e);
  if (armed(inp)) weaponRest(P, inp); else { S(P, 'uarmR', -0.4 * e, 0, -0.42 * e); S(P, 'farmR', -1.2 * e); }
  P.gripL = 0.9; P.gripR = 0.9;
  return { pose: P, mask: UPPER };
}, { dur: 4 });

// ---- robot: arms straight, head snapping between fixed angles
registerPose('sc_idle_robot', (t, _d, inp, time) => {
  const P: Pose = {};
  const e = ease(t / 0.3);
  const step = Math.floor(time / 1.1) % 4, yaw = [0, 0.35, 0.35, -0.3][step], roll = [0, 0, 0.18, 0][step];
  S(P, 'uarmL', 0, 0, 0.1 * e); S(P, 'farmL', -0.12 * e);
  if (armed(inp)) weaponRest(P, inp); else { S(P, 'uarmR', 0, 0, -0.1 * e); S(P, 'farmR', -0.12 * e); }
  S(P, 'head', 0, yaw * e, roll * e); S(P, 'chest', -0.04 * e, 0, 0);
  P.gripL = P.gripL ?? 0.5; P.gripR = P.gripR ?? 0.5;
  return { pose: P, mask: ARMS_HEAD };
}, { dur: 4 });

// ---- carrying a harpoon / anchor when nothing else plays (idle or on the move): upright like a staff, or shouldered
registerPose('sc_carry', (t, _d, inp) => {
  const P: Pose = {};
  weaponRest(P, inp);
  const e = ease(t / 0.4);
  for (const j of ['uarmR', 'farmR', 'handR'] as JointName[]) { const v = P[j]; if (v) { v[0] *= e; v[1] *= e; v[2] *= e; } }
  return { pose: P, mask: ['uarmR', 'farmR', 'handR'] };
}, { dur: 4 });

// ================================================================== the Ledger King (seated, whole body, no foot IK)
/** seated legs and hips at weight k (0 standing .. 1 on the throne) */
const seated = (P: Pose, k: number, time: number) => {
  const sh = Math.sin(time * 0.21) * 0.04;
  P.rootY = -0.47 * k;
  S(P, 'hips', 0, 0, 0);
  S(P, 'thighL', -1.55 * k, -0.08 * k, 0.1 * k); S(P, 'thighR', -1.55 * k, 0.08 * k, -0.1 * k);
  S(P, 'shinL', (1.38 + sh) * k); S(P, 'shinR', (1.62 - sh) * k);
  S(P, 'footL', 0.12 * k); S(P, 'footR', 0.02 * k);
};
/** slow breath on the spine and chest */
const breathe = (P: Pose, time: number, lean: number) => {
  const b = Math.sin(time * 0.9) * 0.025;
  S(P, 'spine', lean + b * 0.5); S(P, 'chest', 0.02 + b, 0, 0); S(P, 'neck', 0.02 - b * 0.5);
};
const KMASK: JointName[] = [...UPPER, ...LEGS];
registerPose('kg_idle', (_t, _dur, _inp, time) => {
  const P: Pose = {};
  seated(P, 1, time);
  breathe(P, time, -0.1);
  // the left hand rests on the thigh; the right on the knee, its fingers tapping (bursts of three)
  S(P, 'uarmL', -0.4, -0.12, 0.14); S(P, 'farmL', -0.82); S(P, 'handL', -0.45, 0, 0.05);
  const ph = time % 3.4, tap = ph < 1.1 ? Math.max(0, Math.sin(ph * Math.PI * 2.7)) : 0;
  S(P, 'uarmR', -0.5, 0.1, -0.16); S(P, 'farmR', -0.62); S(P, 'handR', -0.3 - tap * 0.28, 0, -0.05);
  S(P, 'head', 0.1 + Math.sin(time * 0.17) * 0.05, Math.sin(time * 0.11) * 0.22, 0);
  P.gripL = 0.35; P.gripR = 0.2 + tap * 0.35;
  return { pose: P, mask: KMASK };
}, { noIK: true, dur: 8 });
registerPose('kg_write', (t, _dur, _inp, time) => {
  const P: Pose = {};
  seated(P, 1, time);
  breathe(P, time, 0.16);
  // writing on the lap: small looping strokes along a line, a return sweep every few seconds
  const line = (t % 4) / 4, sx = Math.sin(t * 9.5) * 0.06, sy = Math.cos(t * 9.5 * 0.5) * 0.05;
  S(P, 'uarmR', -0.72 + sy, 0.22, 0.02 + line * 0.18); S(P, 'farmR', -1.3 + sx); S(P, 'handR', 0.25 + sy * 1.5, 0, -0.15);
  S(P, 'uarmL', -0.52, -0.2, -0.04); S(P, 'farmL', -1.05); S(P, 'handL', -0.15, 0, 0.2);
  S(P, 'head', 0.42, -0.08 + line * 0.12, 0);
  P.gripR = 0.75; P.gripL = 0.25;
  return { pose: P, mask: KMASK };
}, { noIK: true, dur: 4 });
registerPose('kg_gaze', (t, _dur, _inp, time) => {
  const P: Pose = {};
  const k = ease(t / 1.6);
  seated(P, 1, time);
  breathe(P, time, lerp(-0.1, 0.3, k));
  // leans over the edge of the stone to look down at whoever stands below
  S(P, 'chest', 0.1 * k); S(P, 'neck', 0.12 * k);
  S(P, 'uarmL', -0.55, -0.1, 0.12); S(P, 'farmL', -0.55 * k - 0.3); S(P, 'handL', -0.2);
  S(P, 'uarmR', -0.55, 0.1, -0.12); S(P, 'farmR', -0.55 * k - 0.3); S(P, 'handR', -0.2);
  S(P, 'head', lerp(0.1, 0.5, k), Math.sin(time * 0.3) * 0.06, 0);
  P.gripL = 0.5; P.gripR = 0.5;
  return { pose: P, mask: KMASK };
}, { noIK: true, dur: 2.4 });
registerPose('kg_rewind', (t, dur, _inp, time) => {
  const P: Pose = {};
  // rises (0.3..1.4 s), the right hand up and open over his head, holds, sits again (3.3..4.4 s)
  const up = ease((t - 0.3) / 1.1) * (1 - ease((t - 3.3) / 1.0)), arm = ease((t - 0.7) / 0.9) * (1 - ease((t - 3.1) / 0.9));
  seated(P, 1 - up, time);
  breathe(P, time, lerp(-0.1, -0.06, up));
  S(P, 'chest', 0.02 - 0.12 * arm);
  S(P, 'uarmR', lerp(-0.5, -2.85, arm), 0.1, lerp(-0.16, -0.32, arm)); S(P, 'farmR', lerp(-0.62, -0.15, arm)); S(P, 'handR', lerp(-0.3, 0.35, arm), 0, 0);
  S(P, 'uarmL', lerp(-0.4, -0.1, up), -0.12, lerp(0.14, 0.35, up)); S(P, 'farmL', lerp(-0.82, -0.3, up)); S(P, 'handL', -0.2);
  S(P, 'head', lerp(0.1, -0.22, arm), 0, 0);
  P.gripR = lerp(0.2, 0, arm); P.gripL = 0.3;
  void dur;
  return { pose: P, mask: KMASK };
}, { noIK: true, dur: 4.4 });
registerPose('kg_tear', (t, _dur, _inp, time) => {
  const P: Pose = {};
  // both hands rise before the chest, pinch, and rip apart at 1.0 s; then settle back to the knees
  const lift = ease(t / 0.6) * (1 - ease((t - 1.7) / 0.7)), rip = ease((t - 0.95) / 0.16) * (1 - ease((t - 1.8) / 0.6));
  seated(P, 1, time);
  breathe(P, time, lerp(-0.1, 0.12, lift));
  S(P, 'uarmL', lerp(-0.4, -1.0, lift), lerp(-0.12, -0.35, lift), lerp(0.14, -0.25, lift) + rip * 0.75); S(P, 'farmL', lerp(-0.82, -1.65, lift) + rip * 0.7); S(P, 'handL', -0.1, 0, 0.3 * lift);
  S(P, 'uarmR', lerp(-0.5, -1.0, lift), lerp(0.1, 0.35, lift), lerp(-0.16, 0.25, lift) - rip * 0.75); S(P, 'farmR', lerp(-0.62, -1.65, lift) + rip * 0.7); S(P, 'handR', -0.1, 0, -0.3 * lift);
  S(P, 'head', lerp(0.1, 0.3, lift) - rip * 0.12, 0, rip * 0.08);
  P.gripL = lerp(0.35, 0.85, lift); P.gripR = lerp(0.2, 0.85, lift);
  return { pose: P, mask: KMASK };
}, { noIK: true, dur: 2.4 });

/** masks used by Character for weapon-hand overrides */
export const ARM_LEFT = ARM_L;
