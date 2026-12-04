// SETPIECES: hand-made landmark models (lighthouse, docks, huts, the sea-giant's bones, the crab-shell arena, the
// Skyborn head and shrine, the Bluecoat fort, wrecks). Realistic lit PBR on CC0 photo materials (see mats.ts), real
// modelling (geo.ts) or CC0 Poly Haven GLBs re-materialed in the house look (glb.ts). API:
//   const lh = setpiece('lighthouse', { seed: 3, lit: true });  island.add(lh);   // Group, base at y = 0, front +Z
//   lh.userData -> { setpiece, colliders, collider, walk, lights, fx, points: { door, lamp, gallery, ... }, size, h }
//   lh.userData.tick?.(dt, night)   (animated parts: the lighthouse beam)       await lh.userData.ready (GLB pieces)
//   await preloadSetpieces(['dock', 'fort_wall']);                                  // GLBs + textures + warm cache
//   SETPIECES.lighthouse.size / .h / .anchors                                       // static registry data
import * as THREE from 'three';
import { Build, countTris, type AOOpts, type SetpieceInfo, type SetpieceOpts } from './core';
import { texturesReady } from './mats';
import { instanceModel, preloadModels, type ModelName } from '../models';
import { lighthouse, lighthouseLive } from './lighthouse';
import { loadGlb } from './glb';
import { dock, dockSection, DOCK_MODULE } from './dock';
import { hut } from './hut';
import { giantRib, giantVertebra, giantSkull, ropeBridge } from './bones';
import { fortWall, fortTower, fortGate, fortLive } from './fort';
import { crabArena, crabClaw, crabLeg } from './crab';
import { stoneHead, skybornTemple } from './skyborn';
import { wreckMast } from './wreck';

export type { SetpieceInfo, SetpieceOpts } from './core';
export { spMat, texSet, glassMat, lampMat } from './mats';

export interface SetpieceDef {
  desc: string;
  /** footprint (local x, z) and height (m) at default options */
  size: [number, number]; h: number;
  /** names of the anchor points in userData.points */
  anchors: string[];
  /** hero pieces get an automatic far LOD */
  hero?: boolean;
  /** GLB files (public/models/setpieces/<f>.glb) the piece needs */
  glb?: string[];
  /** dev stage: 'land' (default), 'shore' (built out over the water toward +Z), 'sea' (stands in the sea) */
  stage?: 'land' | 'shore' | 'sea';
  /** distance where LOD1 takes over (default 4 x the biggest dimension) */
  lodDist?: number;
  ao?: AOOpts | false;
  build: (b: Build) => void;
  live?: (g: THREE.Group, info: SetpieceInfo, o: SetpieceOpts) => void;
}

export const SETPIECES = {
  lighthouse: {
    desc: 'Mercy Rock lighthouse: whitewashed rubble tower, gallery, lantern, verdigris dome; beam at night (o.h = height)',
    size: [7.6, 8.9], h: 18.9, hero: true, anchors: ['door', 'stairs', 'spawn', 'lamp', 'gallery', 'top', 'vane'],
    ao: { cell: 0.14, dist: 1.6, rays: 24, ground: 0, strength: 1.1 },
    build: lighthouse, live: lighthouseLive,
  },
  dock: {
    desc: 'Timber jetty (CC0 modular pier sections) with barnacled pilings, bollards, ladder, lamp post, cargo (o.len, o.y deck height)',
    size: [2.6, 15], h: 4.2, glb: ['pier'], stage: 'shore', anchors: ['start', 'end', 'moor', 'ladder', 'spawn', 'lamp', 'rope_0', 'rope_1'],
    ao: false, build: dock,
  },
  dock_section: {
    desc: 'One 3 m dock module for coastline layouts (o.v 0..2 look, o.end pier head, o.y deck height); see dockAlong()',
    size: [2.6, 3], h: 2.6, glb: ['pier'], stage: 'shore', anchors: ['start', 'end'], ao: false, build: dockSection,
  },
  hut: {
    desc: "Fisher's hut on stilts: board-and-batten walls, layered reed thatch, porch with rail and steps, lantern, nets (o.w, o.d, o.h floor)",
    size: [5.5, 6.7], h: 6.2, anchors: ['door', 'porch', 'steps', 'spawn', 'window', 'lamp'],
    ao: { cell: 0.1, dist: 1.2, rays: 20, ground: 0, strength: 1.0 }, build: hut,
  },
  giant_rib: {
    desc: "Sea-giant rib (Port Brindle): 24 m bleached bone arch with barnacles, moss; lashed timber platform + ladder (o.h, o.span, o.platform)",
    size: [18, 4], h: 25, hero: true, anchors: ['base', 'apex', 'rope_0', 'rope_1', 'rope_2', 'platform', 'ladder'],
    ao: { cell: 0.3, dist: 3, rays: 16, ground: 0, strength: 1.0 }, build: giantRib,
  },
  giant_vertebra: {
    desc: 'Sea-giant vertebra: sculpted drum, neural arch, spine and wings, half sunk (o.scale)',
    size: [11, 6], h: 10.5, hero: true, anchors: ['top', 'canal'], ao: { cell: 0.25, dist: 2.5, rays: 16, ground: 0, strength: 1.1 }, build: giantVertebra,
  },
  giant_skull: {
    desc: 'Sea-giant skull half buried in the sand: heavy brow, hollow sockets, worn teeth, broken crown (o.scale)',
    size: [12.5, 14], h: 10.5, hero: true, anchors: ['mouth', 'eye_l', 'eye_r', 'crown'], ao: { cell: 0.3, dist: 3, rays: 16, ground: 0, strength: 1.1 }, build: giantSkull,
  },
  rope_bridge: {
    desc: 'Sagging plank rope bridge along +Z (o.len span, o.sag, o.w); ends at y = 0 (start, end anchors)',
    size: [1.5, 12], h: 1.2, anchors: ['start', 'end'], ao: false, build: ropeBridge,
  },
  crab_shell_arena: {
    desc: "Clawhold arena: a dead giant crab's ribbed carapace, crown cracked open, gate of two crossed claws; roped pit, four tiers of timber stands, banners, fire pits",
    size: [48, 41], h: 12.5, hero: true, lodDist: 160, anchors: ['center', 'gate', 'spawn', 'pit', 'corner_a', 'corner_b', 'champion', 'seat_0'],
    ao: { cell: 0.45, dist: 4, rays: 16, ground: 0, strength: 1.1 }, build: crabArena,
  },
  crab_claw: {
    desc: 'Giant crab claw (chela with toothed fingers): upright monument / gatepost, or lying debris (o.lying, o.open, o.scale)',
    size: [3, 4.4], h: 6.9, anchors: ['tip'], ao: { cell: 0.2, dist: 2, rays: 16, ground: 0, strength: 1.0 }, build: crabClaw,
  },
  crab_leg: {
    desc: 'Giant crab walking leg lying as debris: merus, carpus, propodus, pointed dactyl, knuckles, spines (o.len)',
    size: [12, 4], h: 2.2, anchors: ['socket', 'tip'], ao: { cell: 0.2, dist: 2, rays: 16, ground: 0, strength: 1.0 }, build: crabLeg,
  },
  stone_head: {
    desc: 'Mossjaw colossal Skyborn head: weathered limestone bust (CC0 sculpt) sunk and tilted, carved stone wings (one snapped), moss, roots (o.scale, o.tilt)',
    size: [15, 9], h: 10, hero: true, glb: ['bust'], anchors: ['face', 'top', 'spawn', 'wing_l', 'wing_r'],
    ao: { cell: 0.25, dist: 2.5, rays: 16, ground: 0, strength: 1.1 }, build: stoneHead,
  },
  skyborn_temple: {
    desc: 'Mossjaw feather shrine: stepped round plinth, fluted columns with feather capitals (one fallen), feather frieze, cracked dome with oculus, great carved feather on the altar, roots',
    size: [9.6, 11], h: 9.7, hero: true, anchors: ['altar', 'steps', 'spawn', 'oculus'],
    ao: { cell: 0.15, dist: 1.6, rays: 20, ground: 0, strength: 1.1 }, build: skybornTemple,
  },
  wreck_mast: {
    desc: 'Wreck on the shoals: listing lower mast snapped in splinters, fallen yard with a torn sail draped to the sand, parted shrouds, hull ribs, salvage (o.h)',
    size: [12, 10], h: 11.3, anchors: ['top', 'yard', 'sail', 'spawn', 'loot'],
    ao: { cell: 0.15, dist: 1.6, rays: 16, ground: 0, strength: 1.0 }, build: wreckMast,
  },
  fort_wall: {
    desc: 'Bluecoat Watch curtain wall (CC0 modular fort, limewashed): crenellated parapet, casemate arches, guns in the crenels, Admiralty banners (o.n modules of 14 m, o.v 0 thick | 1 thin, o.guns)',
    size: [14, 4.6], h: 8.6, hero: true, lodDist: 90, glb: ['fort'], anchors: ['walk_l', 'walk_r', 'spawn', 'outside', 'crenel_0'],
    ao: false, build: fortWall, live: fortLive,
  },
  fort_tower: {
    desc: 'Bluecoat Watch round tower: battered base, gun platform with four cannons, Admiralty ensign (waves), raised door with timber stair, lanterns',
    size: [16.7, 19.2], h: 22.2, hero: true, lodDist: 110, glb: ['fort', 'door'], anchors: ['door', 'stairs', 'spawn', 'roof', 'flag', 'crenel_0'],
    ao: false, build: fortTower, live: fortLive,
  },
  fort_gate: {
    desc: 'Bluecoat Watch gatehouse wall: passage with CC0 castle doors (o.open 0..1), banners and lanterns either side, walk on top',
    size: [7.4, 3.7], h: 8.6, hero: true, lodDist: 80, glb: ['fort', 'door'], anchors: ['gate', 'outside', 'inside', 'spawn', 'walk'],
    ao: false, build: fortGate, live: fortLive,
  },
} satisfies Record<string, SetpieceDef>;
export type SetpieceName = keyof typeof SETPIECES;
export const SETPIECE_NAMES = Object.keys(SETPIECES) as SetpieceName[];
const DEFS = SETPIECES as Record<string, SetpieceDef>;

// ---------------------------------------------------------------------------------------------- templates
const LOD1_Q = 0.45;
interface Template { group: THREE.Group; info: SetpieceInfo; models: Build['models']; ms: number }
const templates = new Map<string, Template>();
const keyOf = (name: string, o: SetpieceOpts, q: number) => {
  const { lights: _l, lod: _d, ...rest } = o; void _l; void _d;
  return name + '|' + q + '|' + JSON.stringify(rest, Object.keys(rest).sort());
};
function template(name: string, o: SetpieceOpts, q: number): Template {
  const key = keyOf(name, o, q); let t = templates.get(key);
  if (t) return t;
  const def = DEFS[name]; if (!def) throw new Error('unknown setpiece ' + name);
  const t0 = performance.now();
  const b = new Build(name, o, q); def.build(b);
  const group = b.finish(def.ao ?? {}, { shadows: o.shadows });
  const info = b.info; info.tris = countTris(group);
  t = { group, info, models: b.models, ms: performance.now() - t0 };
  templates.set(key, t);
  return t;
}
/** Gameplay info of a piece (builds/caches its LOD0 template). */
export function setpieceInfo(name: SetpieceName | string, o: SetpieceOpts = {}): SetpieceInfo { return template(name, o, 1).info; }

// ---------------------------------------------------------------------------------------------- GLB sources
const glbDone = new Set<string>();
function loadGlbs(files: string[]): Promise<void> {
  return Promise.all(files.map((f) => loadGlb(f).then(() => { glbDone.add(f); }))).then(() => undefined);
}

// ---------------------------------------------------------------------------------------------- instances
/** A set piece: Group with shared geometry/materials, base on y = 0, front facing +Z, gameplay data in userData. */
export function setpiece(name: SetpieceName | string, o: SetpieceOpts = {}): THREE.Group {
  const def = DEFS[name]; if (!def) throw new Error('unknown setpiece ' + name);
  const root = new THREE.Group(); root.name = 'setpiece:' + name;
  root.userData.setpiece = name; root.userData.size = def.size; root.userData.h = def.h;
  const fill = () => {
    const mode = o.lod ?? (def.hero ? 'auto' : 0);
    const t0 = template(name, o, mode === 1 ? LOD1_Q : 1);
    const near = new THREE.Group(); near.add(t0.group.clone());
    const byModel = new Map<string, { m: THREE.Matrix4[]; tint: (string | undefined)[] }>();
    for (const mm of t0.models) { let e = byModel.get(mm.name); if (!e) byModel.set(mm.name, (e = { m: [], tint: [] })); e.m.push(mm.m); e.tint.push(mm.tint); }
    for (const [mn, e] of byModel) near.add(instanceModel(mn as ModelName, e.m, { shadows: o.shadows !== false, tints: e.tint }));
    let body: THREE.Object3D = near;
    if (mode === 'auto') {
      const t1 = template(name, o, LOD1_Q); const lod = new THREE.LOD(); lod.name = 'lod';
      lod.addLevel(near, 0); lod.addLevel(t1.group.clone(), def.lodDist ?? Math.max(def.size[0], def.size[1], def.h) * 4, 0.05);
      t0.info.tris1 = t1.info.tris; body = lod;
    }
    root.add(body);
    const I = t0.info;
    Object.assign(root.userData, {
      prop: name, colliders: I.colliders, collider: I.colliders[0], walk: I.walk, lights: I.lights, fx: I.fx,
      points: Object.fromEntries(Object.entries(I.points).map(([k, v]) => [k, v.clone()])), size: I.size, h: I.h, tris: I.tris, tris1: I.tris1, buildMs: t0.ms,
    });
    if (o.lights) for (const l of I.lights) {
      if (o.lit === false && l.night) continue;
      const pl = new THREE.PointLight(l.color, l.intensity, l.dist, 2); pl.position.set(l.x, l.y, l.z); pl.userData.night = !!l.night; root.add(pl);
    }
    def.live?.(root, I, o);
    const ticks: THREE.Object3D[] = []; root.traverse((c) => { if (c !== root && typeof c.userData.tick === 'function') ticks.push(c); });
    if (ticks.length) root.userData.tick = (dt: number, night: number) => { for (const c of ticks) c.userData.tick(dt, night); };
  };
  if (def.glb && !def.glb.every((f) => glbDone.has(f))) root.userData.ready = loadGlbs(def.glb).then(fill).catch((e) => console.warn('[setpieces]', name, e));
  else { fill(); root.userData.ready = Promise.resolve(); }
  return root;
}

/** Load what the pieces need (GLBs, dressing models, textures) and build their default templates (no hitch later). */
export async function preloadSetpieces(names: readonly (SetpieceName | string)[] = SETPIECE_NAMES): Promise<void> {
  const files = [...new Set(names.flatMap((n) => DEFS[n]?.glb ?? []))];
  await loadGlbs(files);
  const models = new Set<ModelName>();
  for (const n of names) { if (!DEFS[n]) continue; const t = template(n, {}, 1); for (const mm of t.models) models.add(mm.name); if (DEFS[n].hero) template(n, {}, LOD1_Q); }
  await Promise.all([preloadModels([...models]), texturesReady()]);
}

// ---------------------------------------------------------------------------------------------- layouts
/** Dock modules following a coastline polyline (first point on shore, out to sea): one section per 3 m, a pier head
 *  at the end. Returns a Group (sections as children) whose userData merges walk surfaces and points (start, end). */
export function dockAlong(path: THREE.Vector3[], o: SetpieceOpts & { y?: number } = {}): THREE.Group {
  const g = new THREE.Group(); g.name = 'setpiece:dock_along';
  const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal'); const L = curve.getLength(); const n = Math.max(1, Math.round(L / DOCK_MODULE));
  const walk: SetpieceInfo['walk'] = []; const pts: Record<string, THREE.Vector3> = {};
  for (let k = 0; k < n; k++) {
    const t0 = (k * DOCK_MODULE) / L, t1 = Math.min(1, ((k + 1) * DOCK_MODULE) / L);
    const a = curve.getPointAt(Math.min(1, t0)), b = curve.getPointAt(t1); const ry = Math.atan2(b.x - a.x, b.z - a.z);
    const sec = setpiece('dock_section', { ...o, v: k % 3, end: k === n - 1, lod: o.lod ?? 0 });
    sec.position.set(a.x, path[0].y, a.z); sec.rotation.y = ry; g.add(sec);
    const c = a.clone().lerp(b, 0.5); walk.push({ x: c.x, z: c.z, w: 2.3, d: DOCK_MODULE, rot: ry, y0: path[0].y + (o.y ?? 1.4) });
    if (k === 0) pts.start = new THREE.Vector3(a.x, path[0].y + (o.y ?? 1.4), a.z);
    if (k === n - 1) pts.end = new THREE.Vector3(b.x, path[0].y + (o.y ?? 1.4), b.z);
  }
  Object.assign(g.userData, { setpiece: 'dock_along', walk, points: pts, colliders: [] });
  return g;
}
