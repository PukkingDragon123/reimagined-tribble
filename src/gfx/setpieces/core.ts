// SETPIECES plumbing: the info a piece carries for gameplay (same shape as gfx/props PropInfo: colliders, walk
// surfaces, lights, fx points, named anchor points, footprint) and the Build that piece builders write geometry into.
// A Build collects geometry per material (one merged mesh per material = few draw calls), bakes voxel AO across all
// parts (so a gallery shades the tower under it), and records GLB dressing (barrels, lanterns...) that every
// instance adds as instanced models.
import * as THREE from 'three';
import { Geo, Rand, bakeAO, type Mask } from './geo';
import type { ModelName } from '../models';

export interface SpCollider {
  type: 'circle' | 'box';
  /** circle radius */ r?: number;
  /** box size (local x, z) */ w?: number; d?: number;
  /** height above the base (line of sight / jumping) */ h?: number;
  /** local offset + yaw (box) */ x?: number; z?: number; rot?: number;
}
/** A surface you can stand on (box in local space, top height y0; y1 != y0 = ramp rising along local +z). */
export interface SpWalk { x: number; z: number; w: number; d: number; rot?: number; y0: number; y1?: number }
export interface SpLight { x: number; y: number; z: number; color: number; intensity: number; dist: number; night?: boolean }
export interface SpFx { kind: 'fire' | 'smoke' | 'ledger' | 'sparkle' | 'drip'; x: number; y: number; z: number }
/** Gameplay data of a set piece (local space; +Y up, the piece's front faces +Z). Mirrors gfx/props PropInfo. */
export interface SetpieceInfo {
  name: string;
  colliders: SpCollider[];
  walk: SpWalk[];
  lights: SpLight[];
  fx: SpFx[];
  /** named anchors: door, stairs, spawn_0.., rope_0.. (rope attach), lamp, gallery, gate, seat_0... */
  points: Record<string, THREE.Vector3>;
  /** footprint (x, z) and height (m) */
  size: [number, number]; h: number;
  /** triangles of LOD0 / LOD1 (filled by setpiece()) */
  tris?: number; tris1?: number;
}
export const newSpInfo = (name: string): SetpieceInfo => ({ name, colliders: [], walk: [], lights: [], fx: [], points: {}, size: [1, 1], h: 1 });

export interface SetpieceOpts {
  seed?: number;
  /** 0 = full detail, 1 = far LOD (~40% tris), 'auto' = THREE.LOD switching by distance (default for heroes) */
  lod?: 0 | 1 | 'auto';
  /** add the piece's PointLights (otherwise only listed in userData.lights for the island's light budget) */
  lights?: boolean;
  /** lamps / windows / beacon glow at night (default true) */
  lit?: boolean;
  /** cast shadows (default true) */
  shadows?: boolean;
  /** size overrides (piece specific: h, len, w, d, n...) */
  h?: number; len?: number; w?: number; d?: number; n?: number;
  /** look variant */
  v?: number;
  /** free-form piece params */
  [k: string]: unknown;
}

export interface PartOpts { shadow?: boolean; ao?: boolean; name?: string }
interface Part { mat: THREE.Material; geo: Geo; shadow: boolean; ao: boolean; name: string }
export interface AOOpts { cell?: number; dist?: number; rays?: number; ground?: number | null; strength?: number; min?: number }

/** Geometry sink for one piece (one LOD). q = detail (1 = LOD0, ~0.45 = LOD1). */
export class Build {
  parts: Part[] = [];
  private byKey = new Map<string, Part>();
  /** objects that are not merged geometry (animated parts, beams) - cloned per instance */
  extras: THREE.Object3D[] = [];
  /** GLB dressing placed per instance (instanced per model name) */
  models: { name: ModelName; m: THREE.Matrix4; tint?: string }[] = [];
  info: SetpieceInfo;
  rand: Rand;
  constructor(name: string, readonly o: SetpieceOpts = {}, readonly q = 1) { this.info = newSpInfo(name); this.rand = new Rand(o.seed ?? 1); }
  get lod1() { return this.q < 0.75; }
  /** the geometry sink for a material */
  part(mat: THREE.Material, o: PartOpts = {}): Geo {
    const shadow = o.shadow ?? true, ao = o.ao ?? true; const key = mat.uuid + '|' + shadow + '|' + ao;
    let p = this.byKey.get(key);
    if (!p) { p = { mat, geo: new Geo(), shadow, ao, name: o.name ?? mat.name }; this.byKey.set(key, p); this.parts.push(p); }
    return p.geo;
  }
  /** append geometry (through matrix m) with a vertex mask (constant or fn(p, n) in piece space) */
  add(mat: THREE.Material, g: THREE.BufferGeometry, m?: THREE.Matrix4 | null, mask?: Mask | ((p: THREE.Vector3, n: THREE.Vector3) => Mask), o?: PartOpts) {
    this.part(mat, o).add(g, m, mask); return this;
  }
  /** segment count scaled by detail */
  n(full: number, min = 3) { return Math.max(min, Math.round(full * this.q)); }
  model(name: ModelName, m: THREE.Matrix4, tint?: string) { this.models.push({ name, m, tint }); return this; }
  point(name: string, x: number, y: number, z: number) { this.info.points[name] = new THREE.Vector3(x, y, z); return this; }
  get tris() { return this.parts.reduce((a, p) => a + p.geo.tris, 0); }
  /** Build the meshes (bakes AO across every part flagged ao). */
  finish(ao: AOOpts | false = {}, o: { shadows?: boolean; name?: string } = {}): THREE.Group {
    const g = new THREE.Group(); g.name = o.name ?? 'setpiece:' + this.info.name;
    const geos = this.parts.map((p) => p.geo.geometry());
    if (ao) bakeAO(this.parts.map((p, i) => ({ p, geo: geos[i] })).filter((e) => e.p.ao && e.geo.attributes.position.count).map((e) => ({ geo: e.geo })), ao);
    this.parts.forEach((p, i) => {
      if (!geos[i].attributes.position.count) return;
      const m = new THREE.Mesh(geos[i], p.mat); m.name = p.name;
      m.castShadow = p.shadow && o.shadows !== false; m.receiveShadow = true;
      g.add(m);
    });
    for (const e of this.extras) g.add(e);
    return g;
  }
}

/** Count triangles under an object (meshes, instanced meshes count once per instance). */
export function countTris(o: THREE.Object3D) {
  let t = 0;
  o.traverse((c) => {
    const m = c as THREE.Mesh; if (!m.isMesh || !m.geometry) return;
    const g = m.geometry; const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    t += n * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1);
  });
  return Math.round(t);
}
