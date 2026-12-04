// Prop plumbing: a KitSet (one Kit per world-material variant) that prop builders write into, and the PropInfo
// they fill (colliders, gameplay flags, lights, walkable surfaces, extra objects). The same builders feed both
// standalone props (prop() -> Group) and island batching (thousands of props merged per chunk).
import * as THREE from 'three';
import { Kit } from './kit';
import { addInk, WORLD, type WorldVariant } from './worldmat';
import type { ModelName } from '../models';
import type { FloraPlacement } from './flora';

export type KitLayer = 'solid' | 'ink' | 'cutout' | 'cloth' | 'double';
const LAYER_VARIANT: Record<KitLayer, WorldVariant> = { solid: 'solid', ink: 'solid', cutout: 'cutout', cloth: 'cloth', double: 'double' };
export const INK = { color: 0x1a1210, w: 0.03, maxPx: 2.2 };

/** One Kit per material variant; `ink` = solid with an ink outline (hero props, buildings). */
export class KitSet {
  solid: Kit; ink: Kit; cutout: Kit; cloth: Kit; double: Kit;
  constructor(seed = 1) { this.solid = new Kit(seed); this.ink = new Kit(seed + 1); this.cutout = new Kit(seed + 2); this.cloth = new Kit(seed + 3); this.double = new Kit(seed + 4); }
  get layers(): [KitLayer, Kit][] { return [['solid', this.solid], ['ink', this.ink], ['cutout', this.cutout], ['cloth', this.cloth], ['double', this.double]]; }
  /** run fn under an extra transform applied to every layer */
  with(m: THREE.Matrix4, fn: () => void) {
    const ks = this.layers.map((l) => l[1]); const step = (i: number): void => { if (i >= ks.length) fn(); else ks[i].with(m, () => step(i + 1)); };
    step(0); return this;
  }
  at(x: number, y: number, z: number, ry: number, fn: () => void, s = 1) { return this.with(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, s, s)), fn); }
  get vertexCount() { return this.layers.reduce((a, l) => a + l[1].vertexCount, 0); }
  /** Build the non-empty layers into meshes under a Group. */
  build(o: { shadows?: boolean; name?: string; inkW?: number } = {}): THREE.Group {
    const g = new THREE.Group(); if (o.name) g.name = o.name;
    if (!WORLD.ink && !this.ink.empty) { this.solid.merge(this.ink); this.ink = new Kit(1); } // no outlines: one solid mesh
    for (const [layer, k] of this.layers) {
      if (k.empty) continue;
      const m = k.build(LAYER_VARIANT[layer], { shadows: o.shadows });
      m.name = layer;
      if (layer === 'ink') addInk(m, INK.color, o.inkW ?? INK.w, INK.maxPx);
      g.add(m);
    }
    return g;
  }
}

export interface PropCollider {
  type: 'circle' | 'box';
  /** circle radius */ r?: number;
  /** box size (x, z) */ w?: number; d?: number;
  /** height (m) above the base, for line-of-sight / jumping */ h?: number;
  /** local offset + yaw (box) */ x?: number; z?: number; rot?: number;
}
/** A surface you can stand on above the terrain (docks, stairs, platforms): box in local space with a top height;
 *  y1 != y0 makes a ramp rising along local +z. */
export interface WalkSurface { x: number; z: number; w: number; d: number; rot?: number; y0: number; y1?: number }
export interface PropLight { x: number; y: number; z: number; color: number; intensity: number; dist: number; night?: boolean }
export interface PropInfo {
  name: string;
  colliders: PropCollider[];
  breakable?: boolean; throwable?: boolean; explosive?: boolean; hp?: number;
  walk: WalkSurface[];
  lights: PropLight[];
  /** points (local) for fx: fires/torches (embers), chimneys (smoke), shrine particles */
  fx: { kind: 'fire' | 'smoke' | 'ledger' | 'sparkle' | 'drip'; x: number; y: number; z: number }[];
  /** named local points (doors, seats, sign spots) */
  points: Record<string, THREE.Vector3>;
  /** objects that are not kit geometry (animated parts) */
  extras: THREE.Object3D[];
  /** GLB model placements (matrix includes the KitSet's at() stack): cloned by prop(), instanced by islands/scatter */
  models: { name: ModelName; m: THREE.Matrix4; tint?: string }[];
  /** flora placements (palms, grass): instanced + LOD'd by islands / scatter / prop() via flora.ts */
  flora: FloraPlacement[];
  /** footprint (m) and height, for placement spacing */
  size: [number, number]; h: number;
}
export const newInfo = (name: string): PropInfo => ({ name, colliders: [], walk: [], lights: [], fx: [], points: {}, extras: [], models: [], flora: [], size: [1, 1], h: 1 });

export interface PropOpts {
  seed?: number;
  /** variant index (0..n) for props with looks */
  v?: number;
  /** main colour (sRGB hex) for painted things */
  color?: string;
  /** secondary/trim colour */
  trim?: string;
  /** uniform scale */
  scale?: number;
  /** size overrides */
  w?: number; d?: number; h?: number; len?: number;
  /** lamp/window glow at night */
  lit?: boolean;
  /** text / sign / flag / service ids */
  text?: string; sign?: string; flag?: string; service?: string;
  /** stand-alone only: force/forbid an ink outline */
  ink?: boolean;
  /** far LOD: skip small details */
  far?: boolean;
  /** extra free-form params */
  [k: string]: unknown;
}
export type PropBuilder = (ks: KitSet, o: PropOpts, info: PropInfo) => void;

// small vector helpers used by builders
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const TAU = Math.PI * 2;
/** deterministic 0..1 from a seed and index */
export function h1(seed: number, i: number) { const s = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453; return s - Math.floor(s); }
