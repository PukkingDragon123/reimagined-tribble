// Bestiary runtime config: how each lowpix creature GLB (public/models/creatures/<id>.glb) is assembled and driven.
// Geometry, paint and clips live in the lowpix specs (art/lowpix/creatures/*.json, generators in src/).
import type { CreatureId } from '../creatures';

/** eye-strip frame order (art/lowpix/creatures/src/eyes.py FRAMES) */
export const EYE_FRAMES = ['open', 'blink', 'happy', 'angry', 'ko', 'wide', 'sleep', 'cross'] as const;
export type EyeFrame = (typeof EYE_FRAMES)[number];

export type MatKind = 'solid' | 'fur' | 'card' | 'wet' | 'glow' | 'metal' | 'eyeL' | 'eyeR';

export interface ClipCfg {
  loop?: boolean;
  /** clamp on the last frame (ko, charges) */
  hold?: boolean;
  fade?: number;
  /** [time s, event] fired through onEvent / play({onEvent}) */
  ev?: [number, string][];
  /** [time s, eye frame] cues while the clip plays */
  eyes?: [number, EyeFrame][];
  /** [time s, glow 0..n] keys (glow materials), linear */
  glow?: [number, number][];
}

export interface CreatureCfg {
  /** metres per lowpix unit (specs are authored at 16 u/m) */
  scale: number;
  height: number;
  radius: number;
  /** part-instance id regexes -> material class (first match wins; default solid/card from the GLB) */
  mats: [RegExp, MatKind][];
  rough: Partial<Record<MatKind, number>>;
  /** roughness multipliers when the baked <id>_orm.jpg is present (default 1: the map carries the value) */
  ormRough?: Partial<Record<MatKind, number>>;
  /** baked AO strength (aoMapIntensity, default 1) */
  ao?: number;
  /** 'fur' class sheen (MeshPhysicalMaterial): sheen 0..1, sheen roughness, sheen colour */
  fur?: { sheen?: number; roughness?: number; color?: string };
  normal: number;
  /** emissive strength of glow materials at glow() = 0 */
  glowBase: number;
  eyes?: { l: string; r: string };
  head: string;
  look?: { yaw: number; pitch: number };
  mouth: { node: string; p: [number, number, number] };
  /** loco clips + their natural ground speed (m/s at timeScale 1) */
  loco: { idle: string; walk: string; run: string; walkSpeed: number; runSpeed: number; swim?: string; fly?: string };
  clips: Record<string, ClipCfg>;
  /** play() aliases: special / ability ids / old names -> clip */
  alias: Record<string, string>;
  special: string;
  /** idle ambience: emit `puff` events from these nodes every `every` s (nostril smoke, bubbles) */
  puff?: { nodes: string[]; every: number };
  /** culling sphere radius (m) when clips travel far from the root (default height + radius * 2.5) */
  bound?: number;
  /** glow spill on the ground under `node` (additive light-pool decal, follows glow()): radius m, colour, opacity at glow 0 */
  pool?: { node: string; r: number; color: string; base: number };
}

const W = 1 / 16;

export const CREATURE_CFG: Partial<Record<CreatureId, CreatureCfg>> = {
  woolwyrm: {
    scale: W * 1.0, height: 1.1, radius: 0.62,
    mats: [[/^eye_l$/, 'eyeL'], [/^eye_r$/, 'eyeR'], [/^(nose|nostril_[lr])$/, 'wet'], [/^maw$/, 'glow'], [/^tooth$/, 'wet'],
      [/^(body|neck|topknot|wool_\d+|collar_\d+)$/, 'fur']],
    rough: { solid: 0.8, fur: 0.97, card: 0.7, wet: 0.25, glow: 0.7, eyeL: 0.12, eyeR: 0.12 },
    fur: { sheen: 0.8, roughness: 0.5, color: '#f4d8a6' },
    normal: 1.0, glowBase: 0.35,
    eyes: { l: 'eye_l', r: 'eye_r' }, head: 'head', look: { yaw: 38, pitch: 18 },
    mouth: { node: 'jaw', p: [0, 0.9, 6.4] },
    loco: { idle: 'idle', walk: 'walk', run: 'run', walkSpeed: 0.75, runSpeed: 2.3 },
    clips: {
      idle: { loop: true, fade: 0.3 },
      walk: { loop: true, fade: 0.25, ev: [[0.0, 'step'], [0.46, 'step']] },
      run: { loop: true, fade: 0.18, ev: [[0.15, 'step'], [0.4, 'step']] },
      attack: { fade: 0.08, ev: [[0.4, 'hit']], eyes: [[0, 'angry'], [0.62, 'open']] },
      hit: { fade: 0.05, eyes: [[0, 'wide'], [0.12, 'blink'], [0.3, 'open']] },
      ko: { hold: true, fade: 0.08, eyes: [[0, 'wide'], [0.5, 'ko']] },
      happy: { loop: true, fade: 0.15, eyes: [[0, 'happy']] },
      belch_charge: { hold: true, fade: 0.12, eyes: [[0, 'open'], [0.35, 'cross']], glow: [[0, 1], [0.6, 6], [1.2, 15]],
        ev: [[0.5, 'puff:nostril_l'], [0.85, 'puff:nostril_r'], [1.15, 'puff:nostril_l']] },
      belch: { fade: 0.05, ev: [[0.1, 'release']], eyes: [[0, 'wide'], [0.55, 'blink'], [0.66, 'open']],
        glow: [[0, 15], [0.1, 22], [0.4, 4], [1.15, 0]] },
      sleep: { loop: true, fade: 0.5, eyes: [[0, 'sleep']], glow: [[0, 0], [1.8, 2.2], [3.6, 0]] },
      eat: { loop: true, fade: 0.25, eyes: [[0, 'happy']] },
    },
    alias: { big_belch: 'belch', special: 'belch', sprint: 'run' },
    special: 'belch',
    puff: { nodes: ['nostril_l', 'nostril_r'], every: 4.2 },
    // ember light spilling from the mouth onto the ground (charge / belch / snoring embers)
    pool: { node: 'maw', r: 1.4, color: '#ff6a1f', base: 0.03 },
  },
  crabbit: {
    scale: W, height: 0.66, radius: 0.42,
    mats: [[/^eye_l$/, 'eyeL'], [/^eye_r$/, 'eyeR'], [/^button_\d+$/, 'metal'], [/^(nose|incisor_[lr])$/, 'wet'],
      [/^(head|ear_[lr]_\d+)$/, 'fur']],
    rough: { solid: 0.85, fur: 0.9, card: 0.8, wet: 0.35, metal: 0.32, eyeL: 0.1, eyeR: 0.1 },
    fur: { sheen: 0.6, roughness: 0.55, color: '#efe2cf' },
    normal: 1.0, glowBase: 0,
    eyes: { l: 'eye_l', r: 'eye_r' }, head: 'head', look: { yaw: 45, pitch: 20 },
    mouth: { node: 'head', p: [0, -0.8, 2.6] },
    loco: { idle: 'idle', walk: 'walk', run: 'run', walkSpeed: 0.9, runSpeed: 2.6 },
    clips: {
      idle: { loop: true, fade: 0.25 },
      walk: { loop: true, fade: 0.2, ev: [[0.0, 'step'], [0.35, 'step']] },
      run: { loop: true, fade: 0.15, ev: [[0.0, 'step'], [0.23, 'step']] },
      attack: { fade: 0.06, ev: [[0.36, 'hit']], eyes: [[0, 'angry'], [0.6, 'open']] },
      hit: { fade: 0.05, eyes: [[0, 'wide'], [0.1, 'blink'], [0.25, 'open']] },
      ko: { hold: true, fade: 0.06, eyes: [[0, 'wide'], [0.55, 'ko']] },
      happy: { loop: true, fade: 0.12, eyes: [[0, 'happy']] },
      snip: { fade: 0.06, ev: [[0.24, 'hit'], [0.5, 'hit']], eyes: [[0, 'angry'], [0.7, 'open']] },
    },
    alias: { snip_scout: 'snip', special: 'snip', sprint: 'run' },
    special: 'snip',
  },
  bellowhog: {
    scale: W * 0.72, height: 0.86, radius: 0.55,
    mats: [[/^eye_l$/, 'eyeL'], [/^eye_r$/, 'eyeR'], [/^(collar|rivet_\d+|nozzle|disc)$/, 'metal'], [/^(snout|tusk(_mirror)?|nostril_[lr])$/, 'wet']],
    rough: { solid: 0.9, card: 0.85, wet: 0.5, metal: 0.38, eyeL: 0.12, eyeR: 0.12 },
    normal: 1.0, glowBase: 0,
    eyes: { l: 'eye_l', r: 'eye_r' }, head: 'head', look: { yaw: 30, pitch: 15 },
    mouth: { node: 'nozzle', p: [0, 0, 1.8] },
    loco: { idle: 'idle', walk: 'walk', run: 'run', walkSpeed: 0.9, runSpeed: 3.0 },
    clips: {
      idle: { loop: true, fade: 0.3 },
      walk: { loop: true, fade: 0.25, ev: [[0.0, 'step'], [0.4, 'step']] },
      run: { loop: true, fade: 0.15, ev: [[0.1, 'step'], [0.34, 'step']] },
      attack: { fade: 0.08, ev: [[0.42, 'hit']], eyes: [[0, 'angry'], [0.7, 'open']] },
      hit: { fade: 0.05, eyes: [[0, 'wide'], [0.12, 'blink'], [0.3, 'open']] },
      ko: { hold: true, fade: 0.08, eyes: [[0, 'wide'], [0.6, 'ko']] },
      happy: { loop: true, fade: 0.15, eyes: [[0, 'happy']] },
      pump: { fade: 0.1, ev: [[0.62, 'release']], eyes: [[0, 'angry'], [0.5, 'cross'], [0.62, 'wide'], [0.95, 'open']] },
    },
    alias: { bellows_blast: 'pump', special: 'pump', sprint: 'run' },
    special: 'pump',
  },
  lanternray: {
    scale: W, height: 1.15, radius: 0.95,
    mats: [[/^eye_l$/, 'eyeL'], [/^eye_r$/, 'eyeR'], [/^(belly|bulb)$/, 'glow'], [/^mouth$/, 'wet']],
    rough: { solid: 0.66, card: 0.7, wet: 0.3, glow: 0.3, eyeL: 0.1, eyeR: 0.1 },
    normal: 0.9, glowBase: 1.7,
    eyes: { l: 'eye_l', r: 'eye_r' }, head: 'body', look: { yaw: 22, pitch: 10 },
    mouth: { node: 'body', p: [0, -0.4, 6.9] },
    loco: { idle: 'idle', walk: 'fly', run: 'fly_fast', walkSpeed: 1.4, runSpeed: 3.8 },
    clips: {
      idle: { loop: true, fade: 0.4 },
      fly: { loop: true, fade: 0.3 },
      fly_fast: { loop: true, fade: 0.2 },
      glide: { loop: true, fade: 0.5 },
      attack: { fade: 0.1, ev: [[0.42, 'hit']], eyes: [[0, 'angry'], [0.7, 'open']] },
      // rears up, belly to the foe, blazes - and squints at its own light
      flash: { fade: 0.1, ev: [[0.5, 'release']], eyes: [[0, 'open'], [0.46, 'blink'], [0.62, 'happy'], [0.95, 'wide'], [1.15, 'open']],
        glow: [[0, 0], [0.38, 1.2], [0.5, 5], [0.7, 2.4], [1.3, 0]] },
      hit: { fade: 0.05, eyes: [[0, 'wide'], [0.12, 'blink'], [0.3, 'open']], glow: [[0, -0.6], [0.5, 0]] },
      ko: { hold: true, fade: 0.08, eyes: [[0, 'wide'], [0.7, 'ko']], glow: [[0, 0], [1.3, -0.75]] },
      happy: { loop: true, fade: 0.15, eyes: [[0, 'happy']], glow: [[0, 0.6]] },
    },
    alias: { lantern_flash: 'flash', special: 'flash', sprint: 'fly_fast', walk: 'fly', run: 'fly_fast', fly: 'fly', hover: 'idle' },
    special: 'flash',
    pool: { node: 'body', r: 1.45, color: '#ffa640', base: 0.3 },
  },
  barnacow: {
    scale: W, height: 1.55, radius: 0.95,
    mats: [[/^eye_l$/, 'eyeL'], [/^eye_r$/, 'eyeR'], [/^(nose|nostril_[lr])$/, 'wet'],
      [/^(crust_\d+|head_b\d+|horn_b0(_mirror)?|plate_\d+)$/, 'wet']],
    rough: { solid: 0.62, card: 0.72, wet: 0.36, eyeL: 0.1, eyeR: 0.1 },
    normal: 1.0, glowBase: 0,
    eyes: { l: 'eye_l', r: 'eye_r' }, head: 'head', look: { yaw: 35, pitch: 15 },
    mouth: { node: 'jaw', p: [0, 0.6, 5.4] },
    loco: { idle: 'idle', walk: 'walk', run: 'run', walkSpeed: 0.8, runSpeed: 2.6, swim: 'swim' },
    clips: {
      idle: { loop: true, fade: 0.4 },
      walk: { loop: true, fade: 0.3, ev: [[0.0, 'step'], [0.25, 'step'], [0.5, 'step'], [0.75, 'step']] },
      run: { loop: true, fade: 0.2, ev: [[0.1, 'step'], [0.35, 'step']] },
      swim: { loop: true, fade: 0.5 },
      attack: { fade: 0.08, ev: [[0.36, 'hit']], eyes: [[0, 'angry'], [0.7, 'open']] },
      // paws the ground twice, charges, BONK, sees stars
      headbutt: { fade: 0.1, ev: [[0.18, 'step'], [0.5, 'step'], [1.12, 'hit']],
        eyes: [[0, 'angry'], [1.1, 'wide'], [1.16, 'cross'], [1.95, 'open']] },
      hit: { fade: 0.05, eyes: [[0, 'wide'], [0.12, 'blink'], [0.3, 'open']] },
      ko: { hold: true, fade: 0.08, eyes: [[0, 'wide'], [0.9, 'ko']] },
      happy: { loop: true, fade: 0.15, eyes: [[0, 'happy']] },
    },
    alias: { barnacle_bash: 'headbutt', special: 'headbutt', sprint: 'run' },
    special: 'headbutt',
  },  gulliath: {
    scale: W, height: 1.45, radius: 0.7,
    mats: [[/^eye_l$/, 'eyeL'], [/^eye_r$/, 'eyeR'], [/^(beak|jaw)$/, 'wet']],
    rough: { solid: 0.82, card: 0.8, wet: 0.38, eyeL: 0.08, eyeR: 0.08 },
    normal: 0.9, glowBase: 0,
    eyes: { l: 'eye_l', r: 'eye_r' }, head: 'head', look: { yaw: 50, pitch: 25 },
    mouth: { node: 'beak', p: [0, -0.6, 5.8] },
    loco: { idle: 'idle', walk: 'walk', run: 'run', walkSpeed: 0.8, runSpeed: 2.6, fly: 'fly' },
    clips: {
      idle: { loop: true, fade: 0.3 },
      walk: { loop: true, fade: 0.2, ev: [[0.0, 'step'], [0.35, 'step']] },
      run: { loop: true, fade: 0.15, ev: [[0.0, 'step'], [0.21, 'step']] },
      fly: { loop: true, fade: 0.4 },
      glide: { loop: true, fade: 0.5 },
      attack: { fade: 0.06, ev: [[0.3, 'hit']], eyes: [[0, 'angry'], [0.55, 'open']] },
      // leap, stoop, snatch (hit), climb out, land smug
      dive_steal: { fade: 0.1, ev: [[1.0, 'hit']], eyes: [[0, 'angry'], [0.6, 'wide'], [0.98, 'angry'], [1.9, 'happy'], [2.25, 'open']] },
      hit: { fade: 0.05, eyes: [[0, 'wide'], [0.1, 'blink'], [0.25, 'angry'], [0.45, 'open']] },
      ko: { hold: true, fade: 0.06, eyes: [[0, 'wide'], [0.7, 'ko']] },
      // the long call: head down, then thrown back laughing
      happy: { loop: true, fade: 0.15, eyes: [[0, 'open'], [0.45, 'happy'], [1.5, 'open']] },
    },
    alias: { gull_dive: 'dive_steal', steal: 'dive_steal', special: 'dive_steal', sprint: 'run' },
    special: 'dive_steal',
  },  snapjaw: {
    scale: W, height: 0.75, radius: 0.6,
    mats: [[/^eye_l$/, 'eyeL'], [/^eye_r$/, 'eyeR'], [/^(maw|palate|nostril_[lr])$/, 'wet']],
    rough: { solid: 0.34, card: 0.3, wet: 0.2, eyeL: 0.08, eyeR: 0.08 },
    normal: 1.0, glowBase: 0,
    eyes: { l: 'eye_l', r: 'eye_r' }, head: 'head', look: { yaw: 35, pitch: 20 },
    mouth: { node: 'jaw', p: [0, 0.4, 7.0] },
    loco: { idle: 'idle', walk: 'slither', run: 'slither_fast', walkSpeed: 0.9, runSpeed: 2.4, swim: 'swim' },
    clips: {
      idle: { loop: true, fade: 0.3 },
      slither: { loop: true, fade: 0.25 },
      slither_fast: { loop: true, fade: 0.2 },
      swim: { loop: true, fade: 0.4 },
      attack: { fade: 0.06, ev: [[0.3, 'hit']], eyes: [[0, 'angry'], [0.55, 'open']] },
      // coils, the jaw unhinges, launches, SNAP, savours it
      lunge: { fade: 0.08, ev: [[0.62, 'hit']], eyes: [[0, 'angry'], [0.44, 'wide'], [0.64, 'angry'], [0.95, 'happy'], [1.4, 'open']] },
      hit: { fade: 0.05, eyes: [[0, 'wide'], [0.1, 'blink'], [0.3, 'angry'], [0.5, 'open']] },
      ko: { hold: true, fade: 0.06, eyes: [[0, 'wide'], [0.6, 'ko']] },
      happy: { loop: true, fade: 0.15, eyes: [[0, 'happy']] },
    },
    alias: { special: 'lunge', bite: 'attack', walk: 'slither', run: 'slither_fast', sprint: 'slither_fast' },
    special: 'lunge',
  },  puffgrouse: {
    scale: W, height: 0.62, radius: 0.32, bound: 3.2,
    mats: [[/^eye_l$/, 'eyeL'], [/^eye_r$/, 'eyeR'], [/^(beak|sac_[lr])$/, 'wet']],
    rough: { solid: 0.86, card: 0.8, wet: 0.42, eyeL: 0.06, eyeR: 0.06 },
    normal: 0.9, glowBase: 0,
    eyes: { l: 'eye_l', r: 'eye_r' }, head: 'head', look: { yaw: 60, pitch: 25 },
    mouth: { node: 'beak', p: [0, -0.3, 0.8] },
    loco: { idle: 'idle', walk: 'walk', run: 'run', walkSpeed: 0.7, runSpeed: 4.2 },
    clips: {
      idle: { loop: true, fade: 0.2 },
      walk: { loop: true, fade: 0.15, ev: [[0.0, 'step'], [0.25, 'step']] },
      run: { loop: true, fade: 0.1, ev: [[0.0, 'step'], [0.12, 'step']] },
      attack: { fade: 0.05, ev: [[0.22, 'hit'], [0.4, 'hit']], eyes: [[0, 'angry'], [0.5, 'open']] },
      hit: { fade: 0.04, eyes: [[0, 'wide'], [0.3, 'open']] },
      ko: { hold: true, fade: 0.05, eyes: [[0, 'wide'], [0.5, 'ko']] },
      happy: { loop: true, fade: 0.12, eyes: [[0, 'happy']] },
      // startle - BALLOON - float off (held at the top until deflate / despawn)
      inflate: { hold: true, fade: 0.06, ev: [[0.5, 'release']], eyes: [[0, 'wide'], [0.36, 'cross'], [0.75, 'wide']] },
      deflate: { fade: 0.08, ev: [[1.0, 'step']], eyes: [[0, 'wide'], [0.2, 'cross'], [1.0, 'ko'], [1.3, 'blink'], [1.45, 'open']] },
    },
    alias: { special: 'inflate', puff: 'inflate', float: 'inflate', sprint: 'run' },
    special: 'inflate',
  },
};
