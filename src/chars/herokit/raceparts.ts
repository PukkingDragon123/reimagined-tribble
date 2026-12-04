// HEROKIT race parts: hand-authored lowpix models (art/lowpix/herokit/*.json, kitbashed from the owner's lowpix
// examples) baked to lit PBR GLBs (public/models/herokit/*.glb: pixel-hd albedo, normal, metal/rough, emissive) that
// bolt onto the Limbo Phobia HumanRig (src/chars/limbo/humanRig.ts) bones: gillfolk crests, gills and forearm fins,
// skyborn feather wings, the cogborn brass set, and the beastkin heads (crow / boar / raccoon) that replace the head.
//
// Every GLB's origin is its attach joint, in rig axes (+Y up, +Z the character's front, +X the character's left), in
// lowpix units (16 = 1 m), authored on the reference human (s = 1, headS 0.955). attachRaceParts() scales each part
// by the rig's size and the proportion pass (head size, arm thickness, trunk girth) so it fits any body.
//
//   const spec = bodySpec(look);                                    // src/chars/looks.ts
//   const rig = new HumanRig(spec.app, { proportions: spec.prop });
//   rig.setOutfit(spec.outfit);
//   const kit = await attachRaceParts(rig, racePartsForLook(look), { prop: spec.prop });
//   // per frame: rig.animate(dt, input); kit.update(dt);   kit.play('flap') / kit.play('flare', { loop: false })
import * as THREE from 'three';
import { loadLowpix, instanceLowpix, type LowpixInstance } from '../../gfx/lowpix';
import type { CharLook } from '../../data/types';

export type V3 = [number, number, number];

export interface RacePart {
  id: string;
  race: string;
  url: string;
  /** HumanRig bone (src/chars/limbo/humanModel.ts BONES); old Character names (armL, foreL...) are aliased */
  bone: string;
  /** metres, in the bone frame (added after the fit scale) */
  offset: V3;
  /** radians, Euler XYZ in the bone frame */
  rot: V3;
  /** GLB units -> metres (1/16) before the fit scale */
  scale: number;
  /** the part is a whole head: the rig's own head (and hair, face, lids) is collapsed under it */
  replacesHead?: boolean;
  /** also wear a mirrored copy on the opposite side's bone (L <-> R) */
  mirror?: boolean;
  /** what the part scales with: head size, arm thickness / length, trunk girth (default 'head' on head bones) */
  fit?: 'head' | 'arm' | 'body' | 'none';
  /** beastkin heads etc.: one of several alternatives for the race */
  variant?: string;
  /** clip started on attach (looping) */
  idle?: string;
}

const U = 1 / 16;
const M = 'models/herokit/';

export const RACE_PARTS: RacePart[] = [
  // ---- gillfolk (bases: lionfish, anglerfish)
  { id: 'gill_crest', race: 'gillfolk', url: M + 'gill_crest.glb', bone: 'head', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'head', idle: 'idle' },
  { id: 'gill_cheeks', race: 'gillfolk', url: M + 'gill_cheeks.glb', bone: 'head', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'head', idle: 'idle' },
  { id: 'gill_forearm_fin', race: 'gillfolk', url: M + 'gill_forearm_fin.glb', bone: 'farmL', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'arm', mirror: true, idle: 'idle' },
  // ---- skyborn (bases: duskmoth_griffin, voltwing_wyvern)
  { id: 'sky_wings', race: 'skyborn', url: M + 'sky_wings.glb', bone: 'chest', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'body', idle: 'folded' },
  // ---- cogborn brass set (bases: robot, pot_golem)
  { id: 'cog_head', race: 'cogborn', url: M + 'cog_head.glb', bone: 'head', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'head', replacesHead: true, idle: 'idle' },
  { id: 'cog_boiler', race: 'cogborn', url: M + 'cog_boiler.glb', bone: 'chest', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'body', idle: 'idle' },
  { id: 'cog_pauldron', race: 'cogborn', url: M + 'cog_pauldron.glb', bone: 'uarmL', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'arm', mirror: true },
  { id: 'cog_piston', race: 'cogborn', url: M + 'cog_piston.glb', bone: 'farmL', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'arm', mirror: true, idle: 'idle' },
  // ---- beastkin heads (bases: ibis_scribe, soul_bull, pipe_otter, rexhood_bunny)
  { id: 'beast_crow', race: 'beastkin', variant: 'crow', url: M + 'beast_crow.glb', bone: 'head', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'head', replacesHead: true, idle: 'idle' },
  { id: 'beast_boar', race: 'beastkin', variant: 'boar', url: M + 'beast_boar.glb', bone: 'head', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'head', replacesHead: true, idle: 'idle' },
  { id: 'beast_raccoon', race: 'beastkin', variant: 'raccoon', url: M + 'beast_raccoon.glb', bone: 'head', offset: [0, 0, 0], rot: [0, 0, 0], scale: U, fit: 'head', replacesHead: true, idle: 'idle' },
];

/** Race parts a CharLook asks for (race + `extra`: fins/gills, wings, snout 'crow' | 'boar' | 'raccoon'). */
export function racePartsForLook(look: Pick<CharLook, 'race' | 'extra'>): string[] {
  const x = (look.extra || {}) as Record<string, unknown>;
  switch (look.race) {
    case 'gillfolk': {
      const ids = ['gill_crest', 'gill_cheeks'];
      if (x.fins !== false) ids.push('gill_forearm_fin');
      return ids;
    }
    case 'skyborn': return x.wings === false ? [] : ['sky_wings'];
    case 'cogborn': return ['cog_head', 'cog_boiler', 'cog_pauldron', 'cog_piston'];
    case 'beastkin': {
      const v = String(x.snout || x.head || 'boar');
      const p = RACE_PARTS.find((r) => r.race === 'beastkin' && r.variant === v);
      return [p ? p.id : 'beast_boar'];
    }
    default: return [];
  }
}

/** Measurements the fit uses (HumanRig.dims + the reshape Proportions it was built with). */
export interface RaceFit {
  s?: number; headS?: number;
  prop?: { head?: number; armG?: number; arms?: number; girth?: number; chest?: number; torso?: number; shoulders?: number };
}

export interface RaceKit {
  parts: { def: RacePart; inst: LowpixInstance; holder: THREE.Object3D }[];
  /** advance every part's clips */
  update(dt: number): void;
  /** play a clip on every part that has it (e.g. 'flap', 'glide', 'flare', 'gasp', 'vent'); returns how many started */
  play(clip: string, o?: { loop?: boolean; fade?: number; speed?: number }): number;
  /** names of all clips across the kit */
  clips(): string[];
  /** remove the parts (and restore a replaced head) */
  dispose(): void;
}

type Boned = { bones?: Record<string, THREE.Object3D>; dims?: { s: number; headS: number }; root?: THREE.Object3D } | THREE.Object3D;

const ALIAS: Record<string, string[]> = {
  uarmL: ['armL'], uarmR: ['armR'], farmL: ['foreL'], farmR: ['foreR'],
  armL: ['uarmL'], armR: ['uarmR'], foreL: ['farmL'], foreR: ['farmR'],
};
const OTHER = (b: string) => (b.endsWith('L') ? b.slice(0, -1) + 'R' : b.endsWith('R') ? b.slice(0, -1) + 'L' : b);

function findBone(c: Boned, name: string): THREE.Object3D | null {
  const bones = (c as { bones?: Record<string, THREE.Object3D> }).bones;
  for (const n of [name, ...(ALIAS[name] || [])]) {
    if (bones && bones[n]) return bones[n];
    const root = (c as THREE.Object3D).isObject3D ? (c as THREE.Object3D) : (c as { root?: THREE.Object3D }).root;
    const o = root?.getObjectByName(n);
    if (o) return o;
  }
  return null;
}

/** The reference skull the head parts were authored on (Limbo HEAD_ROWS at headS 0.955), metres from the head joint. */
const REF_HEAD = { x: 0.0745, y0: -0.029, y1: 0.2025, z0: -0.0955, z1: 0.102 };
export interface HeadBox { x: number; y0: number; y1: number; z0: number; z1: number }
const headCache = new WeakMap<THREE.BufferGeometry, HeadBox | null>();

/**
 * Measure the rig's real head (bind pose, vertices skinned mostly to `head`, 4th..96th percentile so ears, nose and
 * hair tufts do not count), so head parts follow whatever head the body builder makes.
 */
export function measureHead(c: Boned): HeadBox | null {
  const mesh = (c as { mesh?: THREE.SkinnedMesh }).mesh;
  const rest = (c as { dims?: { rest?: Record<string, number[]> } }).dims?.rest?.head;
  if (!mesh?.isSkinnedMesh || !rest) return null;
  const g = mesh.geometry;
  if (headCache.has(g)) return headCache.get(g) ?? null;
  const pos = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
  const hi = mesh.skeleton.bones.findIndex((b) => b.name === 'head');
  if (!pos || !si || !sw || hi < 0) { headCache.set(g, null); return null; }
  const xs: number[] = [], ys: number[] = [], zs: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hi) w += sw.getComponent(i, k);
    if (w < 0.6) continue;
    xs.push(Math.abs(pos.getX(i) - rest[0])); ys.push(pos.getY(i) - rest[1]); zs.push(pos.getZ(i) - rest[2]);
  }
  if (xs.length < 12) { headCache.set(g, null); return null; }
  const q = (a: number[], t: number) => { const b = a.slice().sort((m, n) => m - n); return b[Math.min(b.length - 1, Math.max(0, Math.round(t * (b.length - 1))))]; };
  const box = { x: q(xs, 0.96), y0: q(ys, 0.03), y1: q(ys, 0.985), z0: q(zs, 0.03), z1: q(zs, 0.94) };
  headCache.set(g, box);
  return box;
}

function fitScale(def: RacePart, f: RaceFit, side: 1 | -1): THREE.Vector3 {
  const s = f.s ?? 1, p = f.prop || {};
  const fit = def.fit ?? (def.bone === 'head' ? 'head' : 'none');
  const v = new THREE.Vector3(1, 1, 1).multiplyScalar(def.scale * s);
  if (fit === 'head') v.multiplyScalar(((f.headS ?? 0.955) / 0.955) * (p.head ?? 1));
  else if (fit === 'arm') v.set(v.x * (p.armG ?? 1), v.y * (p.arms ?? 1), v.z * (p.armG ?? 1));
  else if (fit === 'body') { const g = p.girth ?? 1; v.set(v.x * g * (0.7 + 0.3 * (p.shoulders ?? 1)), v.y * (p.torso ?? 1), v.z * g * (p.chest ?? 1)); }
  v.x *= side;
  return v;
}

/**
 * Attach race parts to a character: a HumanRig (bones by name, dims for the fit), the old Character (aliased bones)
 * or any Object3D with named bones. `what`: a race id ('gillfolk' | 'skyborn' | 'cogborn' | 'beastkin') or part ids.
 */
export async function attachRaceParts(character: Boned, what: string | string[], o: RaceFit & { variant?: string; shadows?: boolean } = {}): Promise<RaceKit> {
  let defs: RacePart[];
  if (Array.isArray(what)) defs = what.map((id) => RACE_PARTS.find((p) => p.id === id)).filter((p): p is RacePart => !!p);
  else {
    const all = RACE_PARTS.filter((p) => p.race === what);
    const variants = [...new Set(all.map((p) => p.variant).filter(Boolean))] as string[];
    const v = o.variant ?? variants[0];
    defs = all.filter((p) => !p.variant || p.variant === v);
  }
  const dims = (character as { dims?: { s: number; headS: number } }).dims;
  const fit: RaceFit = { s: o.s ?? dims?.s ?? 1, headS: o.headS ?? dims?.headS ?? 0.955, prop: o.prop };
  const temps = await Promise.all(defs.map((d) => loadLowpix(d.url, { shadows: o.shadows !== false, filter: 'pixel' })
    .catch((e) => { console.warn('[herokit] missing part', d.id, String(e).slice(0, 80)); return null; })));
  const parts: RaceKit['parts'] = [];
  const restore: (() => void)[] = [];
  defs.forEach((def, i) => {
    const tmpl = temps[i];
    if (!tmpl) return;
    const sides: (1 | -1)[] = def.mirror ? [1, -1] : [1];
    for (const side of sides) {
      const bone = findBone(character, side === 1 ? def.bone : OTHER(def.bone));
      if (!bone) { console.warn('[herokit] no bone', def.bone, 'for', def.id); continue; }
      const inst = instanceLowpix(tmpl);
      let parent: THREE.Object3D = bone;
      if (def.replacesHead) {
        // collapse the rig's head (skinned to this bone: face, hair, lids, ears) and hang the new head on a
        // compensating group, so the part keeps its own size while the bone keeps turning it
        const k = 1e-3, prev = bone.scale.clone();
        bone.scale.setScalar(k);
        const comp = new THREE.Group(); comp.name = 'herokit:headComp'; comp.scale.setScalar(1 / k);
        bone.add(comp); parent = comp;
        restore.push(() => { bone.scale.copy(prev); comp.removeFromParent(); });
      }
      const holder = new THREE.Group();
      holder.name = 'herokit:' + def.id + (side < 0 ? '_R' : '');
      holder.position.set(def.offset[0] * side, def.offset[1], def.offset[2]);
      holder.rotation.set(def.rot[0], def.rot[1] * side, def.rot[2] * side);
      holder.scale.copy(fitScale(def, fit, side));
      const hb = def.bone === 'head' && !def.replacesHead && (def.fit ?? 'head') === 'head' ? measureHead(character) : null;
      if (hb) {
        // stretch the part from the reference skull onto the measured one (per axis), keeping it centred
        const R = REF_HEAD, sx = hb.x / R.x, sy = (hb.y1 - hb.y0) / (R.y1 - R.y0), sz = (hb.z1 - hb.z0) / (R.z1 - R.z0);
        holder.scale.set(side * def.scale * sx, def.scale * sy, def.scale * sz);
        holder.position.set(def.offset[0] * side, def.offset[1] + hb.y0 - R.y0 * sy, def.offset[2] + hb.z0 - R.z0 * sz);
      }
      holder.add(inst.root);
      parent.add(holder);
      if (def.idle && inst.actions.has(def.idle)) {
        const a = inst.play(def.idle, { fade: 0 });
        if (a) a.time = Math.random() * a.getClip().duration;
      }
      parts.push({ def, inst, holder });
    }
  });
  return {
    parts,
    update(dt) { for (const p of parts) p.inst.mixer.update(dt); },
    play(clip, po = {}) {
      let n = 0;
      for (const p of parts) if (p.inst.actions.has(clip)) { p.inst.play(clip, { loop: po.loop ?? true, fade: po.fade ?? 0.25, speed: po.speed }); n++; }
      return n;
    },
    clips() { const s = new Set<string>(); for (const p of parts) for (const k of p.inst.actions.keys()) s.add(k); return [...s]; },
    dispose() { for (const p of parts) { p.inst.dispose(); p.holder.removeFromParent(); } for (const r of restore) r(); parts.length = 0; },
  };
}

/** Preload every race-part GLB (menus, loading screens). */
export function preloadRaceParts(ids?: string[]) {
  const defs = ids ? RACE_PARTS.filter((p) => ids.includes(p.id)) : RACE_PARTS;
  return Promise.all(defs.map((d) => loadLowpix(d.url, { filter: 'pixel' })));
}
