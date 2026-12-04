// GLB-backed props: the realistic Poly Haven models (gfx/models.ts) wearing the same gameplay data as the procedural
// props (colliders, hp, breakable/throwable/explosive, lights, fx, points). A builder records model placements in
// info.models (matrices already include the KitSet's current at() stack, so nesting works); prop() clones them,
// islands instance them (one draw call per model material per island), scatter() instances them.
import * as THREE from 'three';
import { MODELS, MODEL_NAMES, type ModelName } from '../models';
import type { KitSet, PropBuilder, PropInfo, PropOpts } from './core';
import { V } from './core';

const UP = new THREE.Vector3(0, 1, 0);
/** record one model at local (x, y, z), yaw ry, uniform scale s (inside the current ks.at() stack) */
/** s: uniform scale or [x, y, z] (non-uniform: e.g. a cliff wall squeezed along the shore) */
export function putModel(ks: KitSet, info: PropInfo, name: ModelName, x = 0, y = 0, z = 0, ry = 0, s: number | [number, number, number] = 1, tint?: string, tilt?: THREE.Euler) {
  const q = new THREE.Quaternion().setFromAxisAngle(UP, ry); if (tilt) q.multiply(new THREE.Quaternion().setFromEuler(tilt));
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(s[0], s[1], s[2]));
  info.models.push({ name, m: ks.solid.top.clone().multiply(m), tint });
}
const sz = (n: ModelName) => MODELS[n].size;
const scl = (o: PropOpts) => (o.scale as number) ?? 1;
const pick = <T,>(arr: readonly T[], o: PropOpts) => arr[Math.abs(Math.floor((o.v as number) ?? (o.seed ?? 0))) % arr.length];
/** a plain model prop: circle or box collider from its size */
function simple(name: ModelName, f: (info: PropInfo, s: number, o: PropOpts) => void = () => {}, box?: boolean): PropBuilder {
  return (ks, o, info) => {
    const s = scl(o); putModel(ks, info, name, 0, 0, 0, 0, s, o.tint as string | undefined);
    const [w, h, d] = sz(name).map((v) => v * s);
    if (box ?? Math.max(w, d) / Math.max(0.01, Math.min(w, d)) > 1.4) info.colliders.push({ type: 'box', w, d, h }); else info.colliders.push({ type: 'circle', r: Math.max(w, d) * 0.48, h });
    info.size = [w, d]; info.h = h; f(info, s, o);
  };
}
/** single boulders (one shared texture set) */
const ROCKS: ModelName[] = ['rock_a', 'rock_b', 'rock_c', 'rock_d', 'rock_e', 'rock_f'];
/** scanned rock outcrops with their own ground skirt (sit them slightly into the terrain) */
const OUTCROPS: ModelName[] = ['coast_rocks', 'rock_red', 'land_rocks_b', 'land_rocks_c'];
const ROCK_TINT: Record<string, string> = { grey: '#e4e0d8', dark: '#9a948c', sand: '#f6e4c8', moss: '#d0e0b0', red: '#f0c8b0' };
const tintOf = (o: PropOpts) => ROCK_TINT[(o.tint as string) ?? ''] ?? (o.tint as string | undefined);
const yaw = (o: PropOpts) => ((o.seed ?? 0) * 2.399) % (Math.PI * 2);

export const GLB_PROPS: Record<string, PropBuilder> = {
  barrel: simple('barrel', (i, s) => { i.breakable = true; i.throwable = true; i.hp = 20; i.colliders[0].r = 0.36 * s; }),
  powder_keg(ks, o, info) { // a small dark barrel, branded and roped: goes off when hit
    const s = scl(o) * 0.8; putModel(ks, info, 'barrel', 0, 0, 0, (o.seed ?? 0) % 6, s, '#9a6048');
    info.colliders.push({ type: 'circle', r: 0.3 * s, h: 0.87 * s }); info.breakable = true; info.throwable = true; info.explosive = true; info.hp = 10; info.size = [0.6 * s, 0.6 * s]; info.h = 0.87 * s;
  },
  crate: (ks, o, info) => simple(((o.v as number) ?? 1) % 2 === 0 ? 'crate_small' : 'crate', (i) => { i.breakable = true; i.throwable = (o.v as number) === 0; i.hp = 25; }, true)(ks, o, info),
  chest: simple('chest', (i, s) => { i.breakable = true; i.hp = 40; i.points.loot = V(0, 0.8 * s, 0); }, true),
  bucket: simple('bucket', (i) => { i.throwable = true; i.breakable = true; i.hp = 5; }),
  stool: (ks, o, info) => simple(((o.v as number) ?? 0) % 2 ? 'stool_b' : 'stool', (i) => { i.throwable = true; i.breakable = true; i.hp = 8; })(ks, o, info),
  table: (ks, o, info) => simple(((o.v as number) ?? 0) % 2 ? 'table_round' : 'table', (i, s) => { i.breakable = true; i.hp = 30; i.points.top = V(0, i.h, 0); void s; }, true)(ks, o, info),
  bench: simple('bench', (i) => { i.points.seat = V(0, 0.48, 0); }, true),
  cannon: simple('cannon', (i, s) => { i.hp = 120; i.points.muzzle = V(0, 0.62 * s, 1.15 * s); }, true),
  anchor(ks, o, info) { // leaning anchor (lean = tilt toward -z)
    const s = scl(o); const lean = (o.lean as number) ?? 0; putModel(ks, info, 'anchor', 0, 0, 0, 0, s, undefined, new THREE.Euler(-lean, 0, 0));
    info.colliders.push({ type: 'box', w: 1.3 * s, d: 0.5 * s, h: 1.5 * s }); info.size = [1.3 * s, 0.6 * s]; info.h = 1.5 * s;
  },
  campfire(ks, o, info) { // stone fire pit, a cooking pot on a spit, the fire itself is fx + light
    const s = scl(o); putModel(ks, info, 'fire_pit', 0, 0, 0, 0, s * 0.85);
    info.fx.push({ kind: 'fire', x: 0, y: 0.25 * s, z: 0 }); info.lights.push({ x: 0, y: 0.8 * s, z: 0, color: 0xff8030, intensity: 12, dist: 16 });
    info.colliders.push({ type: 'circle', r: 0.65 * s, h: 0.4 }); info.size = [1.4 * s, 1.4 * s]; info.h = 0.8;
  },
  rock(ks, o, info) { // a single boulder, ~1.6 m across at scale 1; v picks the stone, tint: grey | dark | sand | moss | red
    const s = scl(o); const n = pick(ROCKS, o); const [w0, h0, d0] = sz(n); const k = (1.6 * s) / Math.max(w0, d0);
    putModel(ks, info, n, 0, -0.06 * h0 * k, 0, yaw(o), k, tintOf(o));
    const w = w0 * k, h = h0 * k, d = d0 * k; info.colliders.push({ type: 'circle', r: Math.min(w, d) * 0.42, h }); info.size = [w, d]; info.h = h;
  },
  outcrop(ks, o, info) { // a scanned rock outcrop with its ground skirt (2.5-10 m), sunk 10 % so the skirt meets the terrain
    const s = scl(o); const n = pick(OUTCROPS, o); const [w, h, d] = sz(n).map((v) => v * s);
    putModel(ks, info, n, 0, -0.1 * h, 0, yaw(o), s, tintOf(o));
    info.colliders.push({ type: 'circle', r: Math.min(w, d) * 0.3, h }); info.size = [w, d]; info.h = h;
  },
  pebbles(ks, o, info) { // a beach patch of rounded stones (4.6 x 3.9 m at scale 1), walkable
    const s = scl(o); putModel(ks, info, 'sand_rocks', 0, -0.12 * s, 0, yaw(o), s, tintOf(o) ?? '#f4ead8');
    info.size = [4.6 * s, 3.9 * s]; info.h = 0.4 * s;
  },
  reef(ks, o, info) { // a wave-cut rock shelf (21-49 m) for shorelines; low, so no collider (the sea handles it)
    const s = scl(o); const n: ModelName = ((o.seed ?? 0) as number) % 2 ? 'coast_rocks_c' : 'coast_rocks_b'; const [w, h, d] = sz(n).map((v) => v * s);
    putModel(ks, info, n, 0, -h * 0.55, 0, yaw(o), s, tintOf(o)); info.size = [w, d]; info.h = h * 0.45;
  },
  sea_stack(ks, o, info) { // a weathered rock pillar: two boulders stacked and scaled to h (m), the lower one sunk into the sea
    const s = scl(o); const H = (o.h as number) ?? 8; const a = pick(ROCKS, o), b = pick(ROCKS, { ...o, v: ((o.v as number) ?? 0) + 3 });
    const ka = (H * 0.62) / sz(a)[1], kb = (H * 0.5) / sz(b)[1]; const t = tintOf(o) ?? '#d8d2c8';
    putModel(ks, info, a, 0, -H * 0.12, 0, yaw(o), ka * s, t, new THREE.Euler(0, 0, Math.PI / 2 * 0.0));
    putModel(ks, info, b, sz(a)[0] * ka * 0.08, H * 0.4, 0, yaw(o) + 2.1, kb * s, t, new THREE.Euler(0.08, 0, -0.06));
    const w = Math.max(sz(a)[0] * ka, sz(b)[0] * kb) * s, d = Math.max(sz(a)[2] * ka, sz(b)[2] * kb) * s;
    info.colliders.push({ type: 'circle', r: Math.min(w, d) * 0.42, h: H }); info.size = [w, d]; info.h = H;
  },
  cliff(ks, o, info) { // a scanned cliff wall (cliff_a 92 m / cliff_b 41 m long at 10 m) scaled to height h (m), along x
    const s = scl(o); const n: ModelName = ((o.seed ?? 0) as number) % 2 ? 'cliff_b' : 'cliff_a'; const H = (o.h as number) ?? 8; const k = (H / sz(n)[1]) * s;
    putModel(ks, info, n, 0, 0, 0, (o.ry as number) ?? 0, k, tintOf(o) ?? '#e0d8cc');
    const w = sz(n)[0] * k, d = sz(n)[2] * k; info.colliders.push({ type: 'box', w, d, h: H }); info.size = [w, d]; info.h = H;
  },
  driftwood(ks, o, info) {
    const s = scl(o); const n: ModelName = ((o.seed ?? 0) as number) % 3 === 0 ? 'driftwood_b' : 'driftwood'; putModel(ks, info, n, 0, 0, 0, 0, s * (n === 'driftwood_b' ? 0.7 : 1), '#e0d4c4');
    const [w, h, d] = sz(n).map((v) => v * s); info.colliders.push({ type: 'box', w: w * 0.8, d: d * 0.8, h }); info.size = [w, d]; info.h = h;
  },
  log(ks, o, info) { // a seat log by the fire
    const s = scl(o) * 0.6; putModel(ks, info, 'driftwood', 0, 0, 0, 0, s);
    info.colliders.push({ type: 'box', w: sz('driftwood')[0] * s, d: 0.35 * s, h: 0.35 * s }); info.size = [sz('driftwood')[0] * s, 0.4]; info.h = 0.35 * s; info.points.seat = V(0, 0.3 * s, 0);
  },
  stump: simple('stump', (i) => { i.points.seat = V(0, i.h, 0); }),
  cannonball_pile(ks, o, info) { // a pyramid of iron shot
    const s = scl(o); const r = 0.08 * s;
    for (let l = 0; l < 3; l++) for (let i = 0; i < 3 - l; i++) for (let j = 0; j < 3 - l; j++) ks.solid.sphere(r, 10, 8, { t: 'ironDark' }, (i - (2 - l) / 2) * r * 2, r + l * r * 1.55, (j - (2 - l) / 2) * r * 2);
    info.colliders.push({ type: 'circle', r: 0.3 * s, h: 0.4 * s }); info.size = [0.5 * s, 0.5 * s]; info.h = 0.4 * s;
  },
};
// every model is also a plain prop under its own name (statues, shelf dressing, beach dressing...)
for (const n of MODEL_NAMES) if (!GLB_PROPS[n]) GLB_PROPS[n] = simple(n);
/** props whose builders are GLB-backed (scatter() instances their models) */
export const isGlbProp = (name: string) => name in GLB_PROPS;
