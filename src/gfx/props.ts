// Props: prop(name, opts) -> Object3D: converted pixel-art GLB models (gfx/models.ts, props/glb.ts) where a real asset
// exists, else procedural low-poly on the shared pixel-art PBR atlas (lit MeshStandardMaterial, no outlines), with
// gameplay data in userData: { prop, collider, colliders, breakable, throwable, explosive, hp, walk,
// lights, fx, points, size, h }. scatter() instances small props (grass, flowers, ferns, rocks...) in one draw call
// per material layer. Islands batch static props through the same builders (gfx/island.ts).
//   const keg = prop('powder_keg');  keg.position.set(3, 0, 2); scene.add(keg);
//   keg.userData.explosive === true; keg.userData.collider -> { type: 'circle', r: 0.29 }
//   scene.add(scatter('grass', points));
import * as THREE from 'three';
import { floraGroup, floraInstances, type FloraPlacement } from './props/flora';
import { KitSet, newInfo, type PropInfo, type PropOpts, type PropBuilder, type PropCollider, type WalkSurface, type PropLight } from './props/core';
import { ITEMS } from './props/items';
import { NATURE } from './props/nature';
import { TOWN } from './props/town';
import { RUINS } from './props/ruins';
import { GLB_PROPS } from './props/glb';
import { model, instanceModel } from './models';
import { addInk } from './props/worldmat';
import { INK } from './props/core';

export { KitSet, newInfo };
export type { PropInfo, PropOpts, PropBuilder, PropCollider, WalkSurface, PropLight };
export { WORLD, worldMat } from './props/worldmat';
export { Kit, kitMesh, batchStatic } from './props/kit';

export const BUILDERS: Record<string, PropBuilder> = { ...ITEMS, ...NATURE, ...TOWN, ...RUINS, ...GLB_PROPS };
export { GLB_PROPS };
export type PropName =
  | 'barrel' | 'powder_keg' | 'crate' | 'chest' | 'lantern' | 'torch' | 'cannon' | 'anchor' | 'rope_coil' | 'net' | 'sack' | 'bucket'
  | 'table' | 'stool' | 'bench' | 'training_dummy' | 'target' | 'bounty_board' | 'signpost' | 'well' | 'fence' | 'banner' | 'flag'
  | 'brazier' | 'campfire' | 'crate_stack' | 'rowboat' | 'laundry'
  | 'palm' | 'bush' | 'fern' | 'flowers' | 'grass' | 'rock' | 'cliff' | 'tree' | 'driftwood' | 'log' | 'shell' | 'coral' | 'seaweed' | 'turnip_patch'
  | 'house' | 'hut' | 'market_stall' | 'dock' | 'stairs' | 'platform' | 'lighthouse' | 'tent' | 'warehouse' | 'slipway' | 'guard_booth' | 'forge'
  | 'weapon_rack' | 'hay_bale' | 'trough' | 'cage' | 'umbrella' | 'bunting' | 'crane'
  | 'giant_rib' | 'vertebra' | 'giant_skull' | 'crab_shell_arena' | 'crab_leg' | 'crab_claw' | 'ruin_pillar' | 'ruin_arch' | 'ruin_wall'
  | 'skyborn_statue' | 'stone_head' | 'vault_door' | 'temple_steps' | 'shrine' | 'fort_wall' | 'fort_tower' | 'fort_gate' | 'wreck_mast';
export const PROP_NAMES = Object.keys(BUILDERS) as PropName[];
/** Props gameplay moves/breaks: islands keep these as separate objects (others get merged into static batches). */
export const DYNAMIC_PROPS = new Set<string>(['barrel', 'powder_keg', 'crate', 'chest', 'lantern', 'sack', 'bucket', 'stool', 'training_dummy', 'target', 'cage', 'hay_bale']);
export const isDynamicProp = (name: string, o: PropOpts = {}) => DYNAMIC_PROPS.has(name) && !(name === 'lantern' && o.post) && o.static !== true;

/** Run a builder into a fresh KitSet (low level; islands call builders directly into their chunk kits). */
export function buildProp(name: string, o: PropOpts = {}, ks = new KitSet(o.seed ?? 1)): { ks: KitSet; info: PropInfo } {
  const b = BUILDERS[name]; if (!b) throw new Error('unknown prop ' + name);
  const info = newInfo(name); b(ks, o, info); return { ks, info };
}
/** A standalone prop: a Group (one mesh per material layer, ink on hero layers) with gameplay userData. */
export function prop(name: PropName | string, o: PropOpts = {}): THREE.Group {
  const { ks, info } = buildProp(name, o);
  if (o.ink === false) { ks.solid.merge(ks.ink); ks.ink = new KitSet(1).ink; }
  else if (o.ink === true && !ks.solid.empty) { ks.ink.merge(ks.solid); ks.solid = new KitSet(1).solid; }
  const g = ks.build({ name: 'prop:' + name });
  for (const e of info.extras) g.add(e);
  for (const mm of info.models) { const mg = model(mm.name, { tint: mm.tint }); mg.applyMatrix4(mm.m); g.add(mg); }
  if (info.flora.length) g.add(floraGroup(info.flora));
  applyInfo(g, info);
  if (o.lights) for (const l of info.lights) { const pl = new THREE.PointLight(l.color, l.intensity, l.dist, 2); pl.position.set(l.x, l.y, l.z); pl.userData.night = !!l.night; g.add(pl); }
  return g;
}
export function applyInfo(g: THREE.Object3D, info: PropInfo) {
  Object.assign(g.userData, {
    prop: info.name, collider: info.colliders[0], colliders: info.colliders, breakable: !!info.breakable, throwable: !!info.throwable,
    explosive: !!info.explosive, hp: info.hp ?? 0, walk: info.walk, lights: info.lights, fx: info.fx, points: info.points, size: info.size, h: info.h,
  });
  const ticks = info.extras.filter((e) => typeof e.userData.tick === 'function');
  if (ticks.length) g.userData.tick = (dt: number, night: number) => { for (const e of ticks) e.userData.tick(dt, night); };
}

// ---------------------------------------------------------------- instanced scatter
export interface ScatterPoint { x: number; y: number; z: number; ry?: number; s?: number; tint?: THREE.ColorRepresentation }
const glbScatter = new Map<string, { name: import('./models').ModelName; m: THREE.Matrix4; tint?: string }[]>();
const floraScatter = new Map<string, FloraPlacement[]>();
const scatterGeo = new Map<string, { layer: string; geo: THREE.BufferGeometry; mat: THREE.Material; depth?: THREE.Material; ink: boolean }[]>();
/** Instance one prop look over many points: one InstancedMesh per material layer (grass, flowers, ferns, rocks,
 *  shells, bushes...). Per-instance yaw, scale and tint. Shadows off by default for tiny things. */
export function scatter(name: PropName | string, pts: ScatterPoint[], o: PropOpts & { shadows?: boolean; variants?: number } = {}): THREE.Group {
  const g = new THREE.Group(); g.name = 'scatter:' + name;
  if (!pts.length) return g;
  const nv = Math.max(1, o.variants ?? 1);
  const buckets: ScatterPoint[][] = Array.from({ length: nv }, () => []);
  pts.forEach((p, i) => buckets[i % nv].push(p));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  buckets.forEach((list, vi) => {
    if (!list.length) return;
    const key = name + '|' + JSON.stringify({ ...o, seed: (o.seed ?? 1) + vi * 101 });
    let parts = scatterGeo.get(key);
    if (!parts) {
      const { ks } = buildProp(name, { ...o, seed: (o.seed ?? 1) + vi * 101 });
      const built = ks.build({ shadows: o.shadows ?? false });
      parts = [];
      for (const c of built.children) { const mesh = c as THREE.Mesh; if (!mesh.isMesh) continue; parts.push({ layer: mesh.name, geo: mesh.geometry, mat: mesh.material as THREE.Material, depth: mesh.customDepthMaterial, ink: mesh.name === 'ink' }); }
      scatterGeo.set(key, parts);
    }
    const fl = floraScatter.get(key) ?? floraScatter.set(key, buildProp(name, { ...o, seed: (o.seed ?? 1) + vi * 101 }).info.flora).get(key)!;
    for (const f of fl) { // flora-backed (grass tufts, palms): instanced + LOD'd per kind
      const mats = list.map((p) => { q.setFromAxisAngle(up, p.ry ?? 0); const s = p.s ?? 1; return { m: new THREE.Matrix4().compose(v.set(p.x, p.y, p.z), q, sc.set(s, s, s)).multiply(f.m), tint: (p.tint as string) ?? f.tint }; });
      g.add(floraInstances(f.kind, mats, { shadows: o.shadows }));
    }
    const glb = glbScatter.get(key) ?? glbScatter.set(key, buildProp(name, { ...o, seed: (o.seed ?? 1) + vi * 101 }).info.models).get(key)!;
    for (const mm of glb) { // GLB-backed: one instanced model per placement
      const mats = list.map((p) => { q.setFromAxisAngle(up, p.ry ?? 0); const s = p.s ?? 1; return new THREE.Matrix4().compose(v.set(p.x, p.y, p.z), q, sc.set(s, s, s)).multiply(mm.m); });
      g.add(instanceModel(mm.name, mats, { shadows: o.shadows ?? false, tints: list.map((p) => (p.tint as string) ?? mm.tint) }));
    }
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geo, part.mat, list.length);
      list.forEach((p, i) => { q.setFromAxisAngle(up, p.ry ?? 0); const s = p.s ?? 1; m4.compose(v.set(p.x, p.y, p.z), q, sc.set(s, s, s)); im.setMatrixAt(i, m4); if (p.tint != null) im.setColorAt(i, col.set(p.tint)); });
      if (im.instanceColor) { for (let i = 0; i < list.length; i++) if (list[i].tint == null) im.setColorAt(i, col.set(0xffffff)); im.instanceColor.needsUpdate = true; }
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
      im.castShadow = !!o.shadows; im.receiveShadow = true; if (part.depth) im.customDepthMaterial = part.depth;
      if (part.ink) addInk(im, INK.color, INK.w, INK.maxPx);
      im.name = part.layer;
      g.add(im);
    }
  });
  return g;
}
