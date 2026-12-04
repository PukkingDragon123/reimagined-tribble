// Bestiary runtime config: how each creature (sculpted by the OddWorld engine in src/chars/life from its bestiary data,
// species/brineBeasts.ts + species/brine.ts) is driven by src/chars/creatures.ts: its named clips (timed events, eye
// cues, glow keys, and the procedural motion each one drives), locomotion speeds, flat-eye character, named nodes.
import type { CreatureId } from '../creatures';

/** expression frames (flat painted eyes: lids, pupils, the KO cross) */
export const EYE_FRAMES = ['open', 'blink', 'happy', 'angry', 'ko', 'wide', 'sleep', 'cross'] as const;
export type EyeFrame = (typeof EYE_FRAMES)[number];

export interface ClipCfg {
  /** seconds (one cycle for loops) */
  dur: number;
  loop?: boolean;
  /** clamp on the last frame (ko, charges) */
  hold?: boolean;
  fade?: number;
  /** [time s, event] fired through onEvent / play({onEvent}) */
  ev?: [number, string][];
  /** [time s, eye frame] cues while the clip plays */
  eyes?: [number, EyeFrame][];
  /** [time s, glow] keys (the glowing texels: embers, lantern belly), linear */
  glow?: [number, number][];
  /** the procedural motion it drives (creatures.ts MOTIONS); default: the clip's own name */
  drive?: string;
}

export interface CreatureCfg {
  /** bounding height and radius (m): HUD bars, culling, picking */
  height: number; radius: number;
  /** flat-eye character: how far the upper lids hang at rest (0 open .. 1 shut), the lower lids, a fixed per-eye gaze
   *  offset ([lateral, vertical] x the free travel; the dopey misalignment), and how far the eyes travel */
  eyes: { lid: number; low?: number; off?: [[number, number], [number, number]]; travel?: number };
  /** look-at limits (deg) */
  look: { yaw: number; pitch: number };
  /** mouth point: a bone and a forward reach (x skull length) */
  mouth: { bone: string; fwd: number; up?: number };
  /** named nodes old code and effects ask for: bone + offset (m, bone space) */
  nodes?: Record<string, [string, [number, number, number]]>;
  /** natural ground speeds (m/s) of the walk and run */
  loco: { walk: number; run: number; swim?: boolean; fly?: { air: number; always?: boolean } };
  clips: Record<string, ClipCfg>;
  /** play() aliases: special / ability ids / old names -> clip */
  alias: Record<string, string>;
  special: string;
  /** idle ambience: emit `puff:<node>` events every `every` s (nostril smoke, bubbles) */
  puff?: { nodes: string[]; every: number };
  /** glow strength of the glowing texels at rest */
  glowBase: number;
  /** glow spill on the ground under `node` (additive light-pool decal, follows glow()): radius m, colour, opacity at glow 0 */
  pool?: { node: string; r: number; color: string; base: number };
}

const BASE = (o: Partial<Record<string, ClipCfg>> = {}): Record<string, ClipCfg> => ({
  idle: { dur: 1, loop: true, fade: 0.3 },
  walk: { dur: 1, loop: true, fade: 0.25 },
  run: { dur: 1, loop: true, fade: 0.18 },
  attack: { dur: 0.75, fade: 0.08, ev: [[0.36, 'hit']], eyes: [[0, 'angry'], [0.62, 'open']] },
  hit: { dur: 0.4, fade: 0.05, eyes: [[0, 'wide'], [0.12, 'blink'], [0.3, 'open']] },
  ko: { dur: 1.0, hold: true, fade: 0.08, eyes: [[0, 'wide'], [0.5, 'ko']] },
  happy: { dur: 1.2, loop: true, fade: 0.15, eyes: [[0, 'happy']] },
  sleep: { dur: 3.6, loop: true, fade: 0.5, eyes: [[0, 'sleep']] },
  eat: { dur: 1.2, loop: true, fade: 0.25, eyes: [[0, 'happy']] },
  ...(o as Record<string, ClipCfg>),
});

export const CREATURE_CFG: Record<CreatureId, CreatureCfg> = {
  woolwyrm: {
    height: 1.1, radius: 0.62, glowBase: 0.25,
    eyes: { lid: 0.42, low: 0.12, off: [[0.18, 0.12], [-0.1, -0.2]] },
    look: { yaw: 38, pitch: 18 }, mouth: { bone: 'jaw', fwd: 0.9 },
    nodes: { nostril_l: ['head', [-0.05, 0.02, 0.42]], nostril_r: ['head', [0.05, 0.02, 0.42]], maw: ['jaw', [0, 0.05, 0.3]] },
    loco: { walk: 0.75, run: 2.3 },
    clips: BASE({
      walk: { dur: 1, loop: true, fade: 0.25, ev: [[0.0, 'step'], [0.5, 'step']] },
      run: { dur: 1, loop: true, fade: 0.18, ev: [[0.15, 'step'], [0.4, 'step']] },
      attack: { dur: 0.8, fade: 0.08, ev: [[0.4, 'hit']], eyes: [[0, 'angry'], [0.62, 'open']] },
      ko: { dur: 1.0, hold: true, fade: 0.08, eyes: [[0, 'wide'], [0.5, 'ko']] },
      // the furnace stokes: belly swells, cheeks puff, embers show in the throat, eyes cross with effort
      belch_charge: { dur: 1.3, hold: true, fade: 0.12, eyes: [[0, 'open'], [0.35, 'cross']], glow: [[0, 1], [0.6, 6], [1.2, 15]],
        ev: [[0.5, 'puff:nostril_l'], [0.85, 'puff:nostril_r'], [1.15, 'puff:nostril_l']] },
      belch: { dur: 1.2, fade: 0.05, ev: [[0.1, 'release']], eyes: [[0, 'wide'], [0.55, 'blink'], [0.66, 'open']], glow: [[0, 15], [0.1, 22], [0.4, 4], [1.15, 0]] },
      sleep: { dur: 3.6, loop: true, fade: 0.5, eyes: [[0, 'sleep']], glow: [[0, 0], [1.8, 2.2], [3.6, 0]] },
    }),
    alias: { big_belch: 'belch', special: 'belch', sprint: 'run' },
    special: 'belch',
    puff: { nodes: ['nostril_l', 'nostril_r'], every: 4.2 },
    pool: { node: 'maw', r: 1.4, color: '#ff6a1f', base: 0.03 },
  },
  crabbit: {
    height: 0.66, radius: 0.42, glowBase: 0,
    eyes: { lid: 0.08, low: 0.08 },
    look: { yaw: 45, pitch: 20 }, mouth: { bone: 'jaw', fwd: 0.7 },
    loco: { walk: 0.9, run: 2.6 },
    clips: BASE({
      walk: { dur: 1, loop: true, fade: 0.2, ev: [[0.0, 'step'], [0.35, 'step']] },
      snip: { dur: 0.9, fade: 0.06, ev: [[0.24, 'hit'], [0.5, 'hit']], eyes: [[0, 'angry'], [0.7, 'open']] },
    }),
    alias: { snip_scout: 'snip', special: 'snip', sprint: 'run' },
    special: 'snip',
  },
  bellowhog: {
    height: 0.86, radius: 0.55, glowBase: 0,
    eyes: { lid: 0.3, low: 0.15 },
    look: { yaw: 30, pitch: 15 }, mouth: { bone: 'nozzle', fwd: 0.35 },
    loco: { walk: 0.9, run: 3.0 },
    clips: BASE({
      pump: { dur: 1.2, fade: 0.1, ev: [[0.62, 'release']], eyes: [[0, 'angry'], [0.5, 'cross'], [0.62, 'wide'], [0.95, 'open']] },
    }),
    alias: { bellows_blast: 'pump', special: 'pump', sprint: 'run' },
    special: 'pump',
  },
  lanternray: {
    height: 1.15, radius: 0.95, glowBase: 0.9,
    eyes: { lid: 0.18, low: 0.1 },
    look: { yaw: 22, pitch: 10 }, mouth: { bone: 'head', fwd: 0.6 },
    nodes: { body: ['chest', [0, 0, 0]] },
    loco: { walk: 1.4, run: 3.8, fly: { air: 1.1, always: true } },
    clips: BASE({
      glide: { dur: 4, loop: true, fade: 0.5 },
      attack: { dur: 0.9, fade: 0.1, ev: [[0.42, 'hit']], eyes: [[0, 'angry'], [0.7, 'open']] },
      // rears up, belly to the foe, blazes - and squints at its own light
      flash: { dur: 1.4, fade: 0.1, ev: [[0.5, 'release']], eyes: [[0, 'open'], [0.46, 'blink'], [0.62, 'happy'], [0.95, 'wide'], [1.15, 'open']], glow: [[0, 0], [0.38, 1.2], [0.5, 5], [0.7, 2.4], [1.3, 0]] },
      hit: { dur: 0.5, fade: 0.05, eyes: [[0, 'wide'], [0.12, 'blink'], [0.3, 'open']], glow: [[0, -0.6], [0.5, 0]] },
      ko: { dur: 1.3, hold: true, fade: 0.08, eyes: [[0, 'wide'], [0.7, 'ko']], glow: [[0, 0], [1.3, -0.75]] },
      happy: { dur: 1.6, loop: true, fade: 0.15, eyes: [[0, 'happy']], glow: [[0, 0.6]] },
    }),
    alias: { lantern_flash: 'flash', special: 'flash', sprint: 'run', fly: 'walk', fly_fast: 'run', hover: 'idle' },
    special: 'flash',
    pool: { node: 'body', r: 1.45, color: '#ffa640', base: 0.3 },
  },
  barnacow: {
    height: 1.55, radius: 0.95, glowBase: 0,
    eyes: { lid: 0.34, low: 0.14 },
    look: { yaw: 35, pitch: 15 }, mouth: { bone: 'jaw', fwd: 0.9 },
    loco: { walk: 0.8, run: 2.6, swim: true },
    clips: BASE({
      walk: { dur: 1, loop: true, fade: 0.3, ev: [[0.0, 'step'], [0.25, 'step'], [0.5, 'step'], [0.75, 'step']] },
      // paws the ground twice, charges, BONK, sees stars
      headbutt: { dur: 2.1, fade: 0.1, ev: [[0.18, 'step'], [0.5, 'step'], [1.12, 'hit']], eyes: [[0, 'angry'], [1.1, 'wide'], [1.16, 'cross'], [1.95, 'open']] },
      ko: { dur: 1.4, hold: true, fade: 0.08, eyes: [[0, 'wide'], [0.9, 'ko']] },
    }),
    alias: { barnacle_bash: 'headbutt', special: 'headbutt', sprint: 'run' },
    special: 'headbutt',
  },
  gulliath: {
    height: 1.45, radius: 0.7, glowBase: 0,
    eyes: { lid: 0.36, low: 0.22 },
    look: { yaw: 50, pitch: 25 }, mouth: { bone: 'jaw', fwd: 1.2 },
    nodes: { beak: ['head', [0, 0, 0.3]] },
    loco: { walk: 0.8, run: 2.6, fly: { air: 1.6 } },
    clips: BASE({
      walk: { dur: 1, loop: true, fade: 0.2, ev: [[0.0, 'step'], [0.35, 'step']] },
      glide: { dur: 3, loop: true, fade: 0.5 },
      attack: { dur: 0.6, fade: 0.06, ev: [[0.3, 'hit']], eyes: [[0, 'angry'], [0.55, 'open']] },
      // leap, stoop, snatch (hit), climb out, land smug
      dive_steal: { dur: 2.4, fade: 0.1, ev: [[1.0, 'hit']], eyes: [[0, 'angry'], [0.6, 'wide'], [0.98, 'angry'], [1.9, 'happy'], [2.25, 'open']] },
      hit: { dur: 0.5, fade: 0.05, eyes: [[0, 'wide'], [0.1, 'blink'], [0.25, 'angry'], [0.45, 'open']] },
      // the long call: head down, then thrown back laughing
      happy: { dur: 2.0, loop: true, fade: 0.15, eyes: [[0, 'open'], [0.45, 'happy'], [1.5, 'open']] },
    }),
    alias: { gull_dive: 'dive_steal', steal: 'dive_steal', special: 'dive_steal', sprint: 'run', fly: 'walk' },
    special: 'dive_steal',
  },
  puffgrouse: {
    height: 0.62, radius: 0.32, glowBase: 0,
    eyes: { lid: 0.12, low: 0.08 },
    look: { yaw: 60, pitch: 25 }, mouth: { bone: 'jaw', fwd: 0.8 },
    loco: { walk: 0.7, run: 4.2 },
    clips: BASE({
      walk: { dur: 1, loop: true, fade: 0.15, ev: [[0.0, 'step'], [0.25, 'step']] },
      attack: { dur: 0.55, fade: 0.05, ev: [[0.22, 'hit'], [0.4, 'hit']], eyes: [[0, 'angry'], [0.5, 'open']] },
      // startle - BALLOON - float off (held at the top until deflate / despawn)
      inflate: { dur: 2.2, hold: true, fade: 0.06, ev: [[0.5, 'release']], eyes: [[0, 'wide'], [0.36, 'cross'], [0.75, 'wide']] },
      deflate: { dur: 1.6, fade: 0.08, ev: [[1.0, 'step']], eyes: [[0, 'wide'], [0.2, 'cross'], [1.0, 'ko'], [1.3, 'blink'], [1.45, 'open']] },
    }),
    alias: { special: 'inflate', puff: 'inflate', float: 'inflate', sprint: 'run' },
    special: 'inflate',
  },
  snapjaw: {
    height: 0.75, radius: 0.6, glowBase: 0,
    eyes: { lid: 0.3, low: 0.2 },
    look: { yaw: 35, pitch: 20 }, mouth: { bone: 'jaw', fwd: 1.0 },
    loco: { walk: 0.9, run: 2.4, swim: true },
    clips: BASE({
      attack: { dur: 0.6, fade: 0.06, ev: [[0.3, 'hit']], eyes: [[0, 'angry'], [0.55, 'open']] },
      // coils, the jaw unhinges, launches, SNAP, savours it
      lunge: { dur: 1.6, fade: 0.08, ev: [[0.62, 'hit']], eyes: [[0, 'angry'], [0.44, 'wide'], [0.64, 'angry'], [0.95, 'happy'], [1.4, 'open']] },
      hit: { dur: 0.6, fade: 0.05, eyes: [[0, 'wide'], [0.1, 'blink'], [0.3, 'angry'], [0.5, 'open']] },
    }),
    alias: { special: 'lunge', bite: 'attack', slither: 'walk', slither_fast: 'run', sprint: 'run' },
    special: 'lunge',
  },
};
