// IslandBuilder: the toolkit the handcrafted layouts use. Shape terrain (coast + ops), then place props: static ones
// are written straight into per-chunk KitSets (merged: a few draw calls per chunk), dynamic ones (barrels, kegs,
// crates...) stay separate objects. Collects colliders, walk surfaces, anchors, lights, fx points and scatter.
import * as THREE from 'three';
import type { IslandDef } from '../../data/islands';
import { Rng } from '../../core/util';
import { Coast, Terrain, type TerrainLayers, type Pt, type BaseProfile } from './terrain';
import { KitSet, newInfo, type PropInfo, type PropOpts, type PropCollider, type WalkSurface, type PropLight, type PropBuilder } from '../props/core';
import { BUILDERS, isDynamicProp, prop, scatter, type ScatterPoint } from '../props';
import { NavGrid } from './nav';
import { instanceModel, MODELS, type ModelName } from '../models';
import { floraGroup, type FloraPlacement } from '../props/flora';
import { putModel } from '../props/glb';
import { setpiece, dockAlong, SETPIECES, type SetpieceOpts } from '../setpieces';
import { celGrass, GRASS_PAL } from '../style';
import { celFlowers, FLOWER_KINDS, lilyPads, reeds } from '../props/grove';

/** collider in island space: y = base height (top = y + h), prop = prop / set piece name, ref = its object (dynamic props, pieces) */
export interface WorldCollider extends PropCollider { x: number; z: number; y?: number; rot?: number; prop?: string; ref?: THREE.Object3D }
/** walk surface in island space. upper = raised floor (wall walk, rib platform, rope bridge, balcony): not part of
 *  heightAt / the nav grid, reached by stairs/ladders; surfaceAt(x, z, y) finds it. */
export interface WorldWalk extends WalkSurface { upper?: boolean; prop?: string }
export interface PlaceOpts extends PropOpts { y?: number; dy?: number; far?: boolean; noCollide?: boolean; static?: boolean; sink?: boolean; anchor?: string }
/** IslandBuilder.piece() options: placement keys + everything else goes to setpiece() (len, h, n, v, open, y = dock deck...) */
export type PieceOpts = SetpieceOpts & {
  /** base height (island y) of the piece; default: ground (heightAt) under (x, z) */ base?: number;
  /** offset added to the base */ dy?: number;
  /** also in the 'far' (sea view) build, at LOD1 */ far?: boolean;
  /** skip its colliders */ noCollide?: boolean;
  /** lean the whole piece back (rad, about its local x: + tips the front up), e.g. stone heads gazing at the sky */ pitch?: number;
};
/** A set piece placed on an island (island space). points (door, end, moor, platform...) are stable Vector3s: a GLB
 *  piece (dock, stone_head, fort_*) fills them, its colliders and walks when its GLB has loaded (see ready). */
export interface IslandPiece { name: string; obj: THREE.Group; x: number; y: number; z: number; ry: number; points: Record<string, THREE.Vector3>; info: PropInfo | null; ready: Promise<void> }
export interface IslandAnchors { dock: THREE.Vector3; shrine?: THREE.Vector3; spawn: THREE.Vector3; shops: Record<string, THREE.Vector3>; arena?: THREE.Vector3; [k: string]: THREE.Vector3 | Record<string, THREE.Vector3> | undefined }

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
const CLIFF_ROCKS: ModelName[] = ['rock_a', 'rock_b', 'rock_c', 'rock_d', 'rock_e', 'rock_f'];
const CLIFF_SHELVES: ModelName[] = ['coast_rocks', 'land_rocks_b', 'land_rocks_c'];

export class IslandBuilder {
  readonly far: boolean; readonly rng: Rng;
  /** dry run (shape only, e.g. for islandSea): place/scatter do nothing */
  dry = false;
  T!: Terrain; layers!: TerrainLayers;
  readonly group = new THREE.Group(); readonly dynamic = new THREE.Group(); readonly extras = new THREE.Group(); readonly pieces = new THREE.Group();
  /** set pieces placed (setpiece()); pieceUse: what a dry run asked for (preloadIsland); pending: GLB pieces still loading */
  readonly placed: IslandPiece[] = []; readonly pieceUse: { name: string; o: SetpieceOpts; make?: () => THREE.Object3D }[] = []; readonly pending: Promise<void>[] = [];
  /** dry run that lists every set piece (near opts), whatever the detail (preloadIsland) */
  collectAll = false;
  readonly colliders: WorldCollider[] = []; readonly walks: WorldWalk[] = []; readonly lights: PropLight[] = []; readonly fx: PropInfo['fx'] = [];
  readonly anchors: IslandAnchors = { dock: new THREE.Vector3(), spawn: new THREE.Vector3(), shops: {} };
  readonly scatterPts = new Map<string, { pts: ScatterPoint[]; o: PropOpts & { shadows?: boolean; variants?: number } }>();
  private chunks = new Map<string, KitSet>(); private chunkSize: number;
  /** near build: per 40 m cell, the distant level (far versions of `far: true` props) + the GLB placements of each level */
  private farChunks = new Map<string, KitSet>();
  private cellModels = new Map<string, Map<ModelName, { m: THREE.Matrix4[]; tint: (string | undefined)[] }>>();
  /** distance (m, camera to cell centre) where a cell drops to its distant level: small props, scatter and flowers vanish */
  static CELL_FAR = 64;
  /** GLB model placements (island space), instanced per model in finish() */
  readonly models = new Map<ModelName, { m: THREE.Matrix4[]; tint: (string | undefined)[] }>();
  /** flora placements (palms...), instanced + LOD'd in finish() */
  readonly flora: FloraPlacement[] = [];
  sea = { x: 0, z: 0, r: 50, rz: 50, rot: 0, shelf: 20 };
  constructor(readonly def: IslandDef, detail: 'near' | 'far') {
    this.far = detail === 'far'; this.rng = new Rng(hashStr(def.id) + (this.far ? 7 : 0));
    this.group.name = 'island:' + def.id + ':' + detail; this.dynamic.name = 'dynamic'; this.extras.name = 'extras'; this.pieces.name = 'pieces';
    this.chunkSize = this.far ? 1e5 : 40;
  }
  r() { return this.rng.next(); }
  rr(a: number, b: number) { return a + (b - a) * this.rng.next(); }
  // ------------------------------------------------------------ terrain
  coast(pts: Pt[] | Coast, cell?: number) { const c = pts instanceof Coast ? pts : new Coast(pts, 4); this.T = new Terrain(c, cell ?? (this.far ? 4 : this.def.radius > 70 ? 1.25 : 1)); return this.T; }
  profile(p: BaseProfile) { this.T.profile(p); return this.T; }
  shape(layers: TerrainLayers) { this.layers = layers; this.T.build(); this.fitSea(); return this.T; }
  private fitSea() { // best-fit ellipse of the coast (2nd moments) for the ocean's shallows (ocean.setIslands)
    const P = this.T.coast.pts; const n = P.length; let cx = 0, cz = 0; for (const [x, z] of P) { cx += x; cz += z; } cx /= n; cz /= n;
    let sxx = 0, szz = 0, sxz = 0; for (const [x, z] of P) { sxx += (x - cx) ** 2; szz += (z - cz) ** 2; sxz += (x - cx) * (z - cz); }
    sxx /= n; szz /= n; sxz /= n;
    const rot = 0.5 * Math.atan2(2 * sxz, sxx - szz); const m = (sxx + szz) / 2, q = Math.sqrt(((sxx - szz) / 2) ** 2 + sxz * sxz);
    const ra = Math.sqrt(2 * (m + q)), rb = Math.sqrt(2 * Math.max(1, m - q)); // exact for a parametric ellipse
    // same convention as ocean.ts: local x = dx cos(rot) + dz sin(rot). The sea treats the inside of the ellipse as
    // land (no water, swash foam at its rim), so shrink it until no open water (coves, bays) is left inside it.
    const c = Math.cos(rot), sn = Math.sin(rot); let k = 1;
    const inside = (x: number, z: number, kk: number) => { const dx = x - cx, dz = z - cz; const lx = dx * c + dz * sn, lz = -dx * sn + dz * c; return (lx / (ra * kk)) ** 2 + (lz / (rb * kk)) ** 2 < 1; };
    const R = Math.max(ra, rb), step = Math.max(1, R / 40); const wet: [number, number][] = [];
    for (let x = cx - R; x <= cx + R; x += step) for (let z = cz - R; z <= cz + R; z += step) if (inside(x, z, 1) && this.T.heightAt(x, z) < 0.15) wet.push([x, z]);
    while (k > 0.35 && wet.some(([x, z]) => inside(x, z, k))) k -= 0.02;
    this.sea = { x: cx, z: cz, r: ra * k, rz: rb * k, rot, shelf: Math.max(14, Math.max(ra, rb) * 0.45) };
  }
  ground(x: number, z: number) { return this.T.heightAt(x, z); }
  /** ground or the top of a (non-upper) walk surface under (x, z) */
  heightAt(x: number, z: number) { let h = this.T.heightAt(x, z); for (const w of this.walks) { if (w.upper) continue; const t = walkTop(w, x, z); if (t != null && t > h) h = t; } return h; }
  // ------------------------------------------------------------ placement
  private cellKey(x: number, z: number) { return `${Math.floor(x / this.chunkSize)},${Math.floor(z / this.chunkSize)}`; }
  private kit(x: number, z: number, far = false) { const k = this.cellKey(x, z); const M = far ? this.farChunks : this.chunks; let ks = M.get(k); if (!ks) { ks = new KitSet(M.size * 31 + (far ? 13 : 7)); M.set(k, ks); } return ks; }
  private addModels(models: PropInfo['models'], key: string | null, distant = false) {
    let M = this.models; if (key) { let c = this.cellModels.get(key); if (!c) this.cellModels.set(key, (c = new Map())); M = c; }
    for (const mm0 of models) { const fn = (mm0.name + '_far') as ModelName; const mm = distant && MODELS[fn] ? { ...mm0, name: fn } : mm0; let e = M.get(mm.name); if (!e) { e = { m: [], tint: [] }; M.set(mm.name, e); } e.m.push(mm.m); e.tint.push(mm.tint); }
  }
  /** Place a prop (or a custom builder) at island-local (x, z) facing yaw ry. Returns its info in island space. */
  place(name: string | PropBuilder, x: number, z: number, ry = 0, o: PlaceOpts = {}): PropInfo | null {
    if ((this.far && !o.far) || this.dry) return null;
    const pname = typeof name === 'string' ? name : (o.name as string) ?? 'custom';
    let y = o.y ?? this.heightAt(x, z);
    const po: PropOpts = { seed: o.seed ?? Math.floor(this.r() * 1e5), ...o, far: this.far };
    let info: PropInfo;
    if (typeof name === 'string' && !this.far && isDynamicProp(name, o) && !o.static) {
      const obj = prop(name, po); info = newInfo(name);
      Object.assign(info, { colliders: obj.userData.colliders, walk: obj.userData.walk, lights: obj.userData.lights, fx: obj.userData.fx, points: obj.userData.points, size: obj.userData.size, h: obj.userData.h });
      y += o.dy ?? 0; obj.position.set(x, y, z); obj.rotation.y = ry; obj.userData.dynamic = true; this.dynamic.add(obj);
      return this.record(info, x, y, z, ry, o, obj);
    }
    const builder = typeof name === 'string' ? BUILDERS[name] : name; if (!builder) throw new Error('unknown prop ' + name);
    info = newInfo(pname);
    if (o.sink) { const s = 1.6; let mn = y; for (const [dx, dz] of [[-s, -s], [s, -s], [-s, s], [s, s]]) mn = Math.min(mn, this.heightAt(x + dx, z + dz)); y = mn; }
    y += o.dy ?? 0;
    const ks = this.kit(x, z); ks.at(x, y, z, ry, () => builder(ks, po, info));
    for (const e of info.extras) { e.position.applyAxisAngle(_up, ry).add(new THREE.Vector3(x, y, z)); e.rotation.y += ry; this.extras.add(e); }
    if (this.far) this.addModels(info.models, null, true);   // distant build: decimated '_far' GLBs where they exist
    else {
      // near build: this prop is in its cell's near level; a `far: true` prop also gets its far version (house -> block,
      // rock -> same GLB) in the cell's distant level, so the island stays whole from a distance at a fraction of the tris
      const key = this.cellKey(x, z); this.addModels(info.models, key + ':n');
      if (o.far) { const fi = newInfo(pname); const fks = this.kit(x, z, true); fks.at(x, y, z, ry, () => builder(fks, { ...po, far: true }, fi)); this.addModels(fi.models, key + ':f', true); }
    }
    this.flora.push(...info.flora);
    return this.record(info, x, y, z, ry, o);
  }
  private record(info: PropInfo, x: number, y: number, z: number, ry: number, o: { noCollide?: boolean; anchor?: string }, ref?: THREE.Object3D, piece = false): PropInfo {
    const c = Math.cos(ry), s = Math.sin(ry); const tx = (lx: number, lz: number) => [x + lx * c + lz * s, z - lx * s + lz * c];
    const out = newInfo(info.name); out.size = info.size; out.h = info.h; out.breakable = info.breakable; out.throwable = info.throwable; out.explosive = info.explosive; out.hp = info.hp;
    if (!o.noCollide) for (const col of info.colliders) { const [wx, wz] = tx(col.x ?? 0, col.z ?? 0); const wc: WorldCollider = { ...col, x: wx, z: wz, y, rot: (col.rot ?? 0) + ry, prop: info.name, ref }; this.colliders.push(wc); out.colliders.push(wc); }
    for (const w of info.walk) {
      const [wx, wz] = tx(w.x, w.z); const y0 = w.y0 + y, y1 = w.y1 != null ? w.y1 + y : undefined;
      // set pieces: a floor standing > 2.2 m over the ground (or the sea) is an upper floor; props keep their own rule
      const upper = piece ? Math.min(y0, y1 ?? y0) - Math.max(0, this.T.heightAt(wx, wz)) > 2.2
        : w.y0 > 2.2 && info.name !== 'dock' && info.name !== 'stairs' && info.name !== 'platform' && info.name !== 'temple_steps' && info.name !== 'fort_wall' && info.name !== 'fort_gate';
      const ww: WorldWalk = { ...w, x: wx, z: wz, rot: (w.rot ?? 0) + ry, y0, y1, upper, prop: info.name }; this.walks.push(ww); out.walk.push(ww);
    }
    for (const l of info.lights) { const [wx, wz] = tx(l.x, l.z); const wl = { ...l, x: wx, y: l.y + y, z: wz }; this.lights.push(wl); out.lights.push(wl); }
    for (const f of info.fx) { const [wx, wz] = tx(f.x, f.z); const wf = { ...f, x: wx, y: f.y + y, z: wz }; this.fx.push(wf); out.fx.push(wf); }
    for (const [k, p] of Object.entries(info.points)) { const [wx, wz] = tx(p.x, p.z); out.points[k] = new THREE.Vector3(wx, p.y + y, wz); }
    if (o.anchor) (this.anchors as Record<string, unknown>)[o.anchor] = out.points.door ?? out.points.use ?? new THREE.Vector3(x, y, z);
    return out;
  }
  /** Place a set piece (gfx/setpieces: lighthouse, dock, hut, giant_rib, crab_shell_arena, fort_wall...) at (x, z)
   *  facing ry (its front, +Z local, turned by ry). Its colliders, walks (upper floors flagged), lights (island light
   *  pool) and fx are recorded in island space; returns its points (stable Vector3s, filled when a GLB piece loads). */
  piece(name: string, x: number, z: number, ry = 0, o: PieceOpts = {}): IslandPiece | null {
    if (this.dry) { if (this.collectAll) { this.pieceUse.push({ name, o: this.spOpts(o, false) }); if (o.far) this.pieceUse.push({ name, o: this.spOpts(o, true) }); } return null; }
    if (this.far && !o.far) return null;
    const y = (o.base ?? this.heightAt(x, z)) + (o.dy ?? 0);
    const obj = setpiece(name, this.spOpts(o, this.far)); obj.position.set(x, y, z); obj.rotation.set(-(o.pitch ?? 0), ry, 0, 'YXZ'); this.pieces.add(obj);
    const p: IslandPiece = { name, obj, x, y, z, ry, points: {}, info: null, ready: Promise.resolve() };
    for (const a of (SETPIECES as Record<string, { anchors: string[] }>)[name]?.anchors ?? []) p.points[a] = new THREE.Vector3(x, y, z);
    const apply = () => {
      const u = obj.userData; if (!u.colliders) return;
      const info = newInfo(name); Object.assign(info, { colliders: u.colliders, walk: u.walk, lights: u.lights, fx: u.fx, points: u.points, size: u.size, h: u.h });
      p.info = this.record(info, x, y, z, ry, o, obj, true);
      for (const [k, v] of Object.entries(p.info.points)) (p.points[k] ??= new THREE.Vector3()).copy(v);
    };
    if (obj.userData.colliders) apply();
    else { p.ready = ((obj.userData.ready as Promise<void> | undefined) ?? Promise.resolve()).then(apply); this.pending.push(p.ready); }
    this.placed.push(p);
    return p;
  }
  /** A timber wharf: 3 m dock modules (setpieces dockAlong) following a shoreline polyline (island x, z; first point
   *  on shore), deck y m over the sea (base = sea level). Walk + points (start, end) recorded; returns them. */
  wharf(pts: Pt[], o: { y?: number; base?: number; far?: boolean } = {}): IslandPiece | null {
    const base = o.base ?? 0; const path = () => pts.map(([x, z]) => new THREE.Vector3(x, base, z));
    if (this.dry) { if (this.collectAll) this.pieceUse.push({ name: 'dock_section', o: { y: o.y }, make: () => dockAlong(path(), { y: o.y ?? 1.4 }) }); return null; }
    if (this.far && !o.far) return null;
    const g = dockAlong(path(), { y: o.y ?? 1.4, lod: this.far ? 1 : 0 }); this.pieces.add(g);
    const info = newInfo('wharf'); Object.assign(info, { walk: g.userData.walk ?? [], points: g.userData.points ?? {}, size: [1, 1], h: (o.y ?? 1.4) + 1 });
    const out = this.record(info, 0, 0, 0, 0, {}, g, true);
    const p: IslandPiece = { name: 'wharf', obj: g, x: pts[0][0], y: base, z: pts[0][1], ry: 0, points: out.points, info: out, ready: Promise.resolve() };
    this.placed.push(p); return p;
  }
  private spOpts(o: PieceOpts, far: boolean): SetpieceOpts {
    const { base: _b, dy: _d, far: _f, noCollide: _n, pitch: _p, ...rest } = o; void _b; void _d; void _f; void _n; void _p;
    return far ? { ...rest, lod: 1, lights: false } : { ...rest, lights: false };
  }
  /** a point in a piece's local space (front +Z) -> island space */
  local(p: { x: number; y: number; z: number; ry: number }, lx: number, lz: number, ly = 0) { const c = Math.cos(p.ry), s = Math.sin(p.ry); return new THREE.Vector3(p.x + lx * c + lz * s, p.y + ly, p.z - lx * s + lz * c); }
  anchor(name: string, x: number, z: number, y?: number) { const v = new THREE.Vector3(x, y ?? this.heightAt(x, z), z); (this.anchors as Record<string, unknown>)[name] = v; return v; }
  shop(service: string, p: THREE.Vector3 | { x: number; z: number }) { this.anchors.shops[service] = p instanceof THREE.Vector3 ? p.clone() : new THREE.Vector3(p.x, this.heightAt(p.x, p.z), p.z); }
  /** is (x, z) inside any collider (inflated by pad)? */
  /** grass carpet (style.ts celGrass): finish() grows tufts on every soft (grass-layer) ground; tune per island */
  grass: { pal?: keyof typeof GRASS_PAL; spacing?: number; h?: [number, number]; min?: number; off?: boolean } = {};
  /** celGrass spots [x, y, z, height, dry, width] (carpet + scatter('grass') clumps) */
  readonly grassSpots: number[][] = [];
  /** fill the carpet: jittered grid over the island, kept on grass ground off paths, rock, props and walkways */
  carpet() {
    const sp = this.grass.spacing ?? 0.72, b = this.T.coast.bounds(), min = this.grass.min ?? 0.42; const [h0, h1] = this.grass.h ?? [0.26, 0.5];
    for (let z = b.z0; z < b.z1; z += sp) for (let x = b.x0; x < b.x1; x += sp) {
      const px = x + (this.r() - 0.5) * sp, pz = z + (this.r() - 0.5) * sp; const h = this.T.heightAt(px, pz); if (h < 0.4) continue;
      const gw = this.T.weight('grass', px, pz); if (gw < min) continue;
      if (this.T.weight('path', px, pz) > 0.3 || this.T.weight('rock', px, pz) > 0.35 || this.T.slopeAt(px, pz) > 0.9) continue;
      if (this.blocked(px, pz, 0.08) || this.onWalk(px, pz)) continue;
      this.grassSpots.push([px, h - 0.03, pz, (h0 + this.r() * (h1 - h0)) * (0.55 + 0.45 * gw), Math.min(1, this.T.weight('sand', px, pz) * 1.6), 0.85 + this.r() * 0.45]);
    }
  }
  /** celFlowers spots per kind [x, y, z, size] (scatter('flowers') patches + flowerPatch) */
  readonly flowerSpots = new Map<string, number[][]>();
  readonly reedSpots: number[][] = []; readonly lilySpots: number[][] = [];
  /** a clump of one flower kind (kind by default from a 30 m noise field, so meadows read as drifts of colour) */
  flowerPatch(x: number, z: number, r = 0.9, n = 7, kind?: string, size: [number, number] = [0.75, 1.15]) {
    if (this.far || this.dry) return;
    const k = kind ?? FLOWER_KINDS[Math.floor((Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2) * 0.5 + 0.5) * 0.999 * FLOWER_KINDS.length + this.r() * 0.6) % FLOWER_KINDS.length];
    let L = this.flowerSpots.get(k); if (!L) this.flowerSpots.set(k, (L = []));
    for (let i = 0; i < n; i++) {
      const a = this.r() * Math.PI * 2, d = Math.sqrt(this.r()) * r; const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      const h = this.T.heightAt(px, pz); if (h < 0.3 || this.T.weight('path', px, pz) > 0.4 || this.T.weight('rock', px, pz) > 0.5 || this.blocked(px, pz, 0.05) || this.onWalk(px, pz)) continue;
      L.push([px, h - 0.02, pz, this.rr(size[0], size[1])]);
    }
  }
  /** reed beds along a polyline (stream banks, pond rims, wet sand behind a lagoon) */
  reedBed(pts: Pt[], width = 1.6, density = 3.5) {
    if (this.far || this.dry) return;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const L = Math.hypot(bx - ax, bz - az); const n = Math.round(L * width * density);
      for (let j = 0; j < n; j++) { const t = this.r(), o = (this.r() - 0.5) * width; const x = ax + (bx - ax) * t + (-(bz - az) / L) * o, z = az + (bz - az) * t + ((bx - ax) / L) * o; const h = this.T.heightAt(x, z); if (this.blocked(x, z, 0.05)) continue; this.reedSpots.push([x, Math.max(h, -0.6) - 0.03, z, 0.8 + this.r() * 0.9]); }
    }
  }
  /** lily pads floating at water level y over a disc (ponds, a lagoon corner) */
  lilies(x: number, z: number, r: number, n: number, y = 0.02) { if (this.far || this.dry) return; for (let i = 0; i < n; i++) { const a = this.r() * Math.PI * 2, d = Math.sqrt(this.r()) * r; this.lilySpots.push([x + Math.cos(a) * d, y, z + Math.sin(a) * d, 0.6 + this.r() * 0.7]); } }
  blocked(x: number, z: number, pad = 0) {
    for (const c of this.colliders) {
      const dx = x - c.x, dz = z - c.z;
      if (c.type === 'circle') { const r = (c.r ?? 0.5) + pad; if (dx * dx + dz * dz < r * r) return true; }
      else { const cs = Math.cos(c.rot ?? 0), sn = Math.sin(c.rot ?? 0); const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs; if (Math.abs(lx) < (c.w ?? 1) / 2 + pad && Math.abs(lz) < (c.d ?? 1) / 2 + pad) return true; }
    }
    return false;
  }
  // ------------------------------------------------------------ scatter
  /** Scatter instanced props over the island: candidates are rejected by the filter, by colliders, and by water. */
  scatter(name: string, count: number, o: { area?: { x: number; z: number; r: number } | { x0: number; x1: number; z0: number; z1: number }; layer?: 'sand' | 'grass' | 'path' | 'rock'; min?: number; avoidPath?: boolean; minH?: number; maxH?: number; maxSlope?: number; pad?: number; s?: [number, number]; tints?: string[]; filter?: (x: number, z: number) => boolean; opts?: PropOpts & { shadows?: boolean; variants?: number } } = {}) {
    if (this.far || this.dry) return;
    let entry = this.scatterPts.get(name + JSON.stringify(o.opts ?? {})); if (!entry) { entry = { pts: [], o: o.opts ?? {} }; this.scatterPts.set(name + JSON.stringify(o.opts ?? {}), entry); }
    const b = this.T.coast.bounds(); const A = o.area ?? { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1 };
    let tries = count * 6;
    for (let n = 0; n < count && tries > 0; tries--) {
      let x: number, z: number;
      if ('r' in A) { const a = this.r() * Math.PI * 2, d = Math.sqrt(this.r()) * A.r; x = A.x + Math.cos(a) * d; z = A.z + Math.sin(a) * d; } else { x = this.rr(A.x0, A.x1); z = this.rr(A.z0, A.z1); }
      const h = this.T.heightAt(x, z); if (h < (o.minH ?? 0.15) || h > (o.maxH ?? 1e9)) continue;
      if (o.layer && this.T.weight(o.layer, x, z) < (o.min ?? 0.6)) continue;
      if (o.avoidPath !== false && this.T.weight('path', x, z) > 0.35) continue;
      if (o.layer !== 'rock' && this.T.weight('rock', x, z) > 0.4) continue;
      if (o.maxSlope != null && this.T.slopeAt(x, z) > o.maxSlope) continue;
      if (o.filter && !o.filter(x, z)) continue;
      if (this.blocked(x, z, o.pad ?? 0.2)) continue;
      if (this.onWalk(x, z)) continue;
      const s = o.s ? this.rr(o.s[0], o.s[1]) : 0.8 + this.r() * 0.5;
      if (name === 'grass') { this.grassSpots.push([x, h - 0.03, z, 0.42 + this.r() * 0.3, 0, 1.15]); n++; continue; }   // taller clumps in the carpet
      if (name === 'flowers') { this.flowerPatch(x, z, 0.5 + s * 0.6, 4 + Math.floor(this.r() * 6)); n++; continue; }   // drifts of one kind
      entry.pts.push({ x, y: h - 0.02, z, ry: this.r() * Math.PI * 2, s, tint: o.tints ? o.tints[Math.floor(this.r() * o.tints.length)] : undefined });
      n++;
    }
  }
  /** place `count` static props randomly in an area (same filters as scatter), e.g. palms along a beach */
  sprinkle(name: string, count: number, area: { x: number; z: number; r: number } | { x0: number; x1: number; z0: number; z1: number }, o: PlaceOpts & { layer?: 'sand' | 'grass' | 'path' | 'rock'; min?: number; minH?: number; maxH?: number; pad?: number; spacing?: number; filter?: (x: number, z: number) => boolean } = {}) {
    if (this.dry || (this.far && !o.far)) return;
    const placed: [number, number][] = []; let tries = count * 12;
    for (let n = 0; n < count && tries > 0; tries--) {
      let x: number, z: number;
      if ('r' in area) { const a = this.r() * Math.PI * 2, d = Math.sqrt(this.r()) * area.r; x = area.x + Math.cos(a) * d; z = area.z + Math.sin(a) * d; } else { x = this.rr(area.x0, area.x1); z = this.rr(area.z0, area.z1); }
      const h = this.T.heightAt(x, z); if (h < (o.minH ?? 0.2) || h > (o.maxH ?? 1e9)) continue;
      if (o.layer && this.T.weight(o.layer, x, z) < (o.min ?? 0.5)) continue;
      if (this.T.weight('path', x, z) > 0.3) continue;
      if (o.filter && !o.filter(x, z)) continue;
      if (this.blocked(x, z, o.pad ?? 0.6) || this.onWalk(x, z)) continue;
      const sp = o.spacing ?? 0; if (sp && placed.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < sp * sp)) continue;
      placed.push([x, z]); this.place(name, x, z, this.r() * Math.PI * 2, { ...o, seed: Math.floor(this.r() * 1e5) }); n++;
    }
  }
  /** Scanned sea-cliff walls wherever the island meets the sea high: walks the (smoothed) coast every `step` m and,
   *  where the ground a few metres inland stands >= minTop m, sets a cliff_b piece facing out to sea: squeezed along
   *  the shore to follow its curve, base sunk below the waterline, crest just proud of the brink so the terrain's
   *  clipped edge hides inside real rock. Colliders are a thin strip along the brink (the cliff top stays walkable).
   *  Returns the number of pieces. */
  seaCliffs(o: { minTop?: number; sink?: number; step?: number; tint?: string; area?: { x0: number; x1: number; z0: number; z1: number } } = {}) {
    if (this.dry || !this.T) return 0;
    const T = this.T, P = T.coast.pts, N = P.length; const step = o.step ?? 24, minTop = o.minTop ?? 4; const [W0, H0, D0] = MODELS.cliff_b.size;
    const segL: number[] = []; let perim = 0;
    for (let i = 0; i < N; i++) { const [ax, az] = P[i], [bx, bz] = P[(i + 1) % N]; const L = Math.hypot(bx - ax, bz - az); segL.push(L); perim += L; }
    const at = (s: number): Pt => { s = ((s % perim) + perim) % perim; for (let i = 0; i < N; i++) { if (s <= segL[i]) { const [ax, az] = P[i], [bx, bz] = P[(i + 1) % N]; const t = s / (segL[i] || 1); return [ax + (bx - ax) * t, az + (bz - az) * t]; } s -= segL[i]; } return P[0]; };
    const cnt = Math.max(3, Math.round(perim / (step * 0.5))); let n = 0;   // half-step samples: pieces overlap ~2x
    for (let c = 0; c < cnt; c++) {
      const s = (c / cnt) * perim; const [px, pz] = at(s); const [ax, az] = at(s - step * 0.5), [bx, bz] = at(s + step * 0.5);
      if (o.area && (px < o.area.x0 || px > o.area.x1 || pz < o.area.z0 || pz > o.area.z1)) continue;
      let tx = bx - ax, tz = bz - az; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      let nx = tz, nz = -tx; if (T.coast.sd(px + nx * 2, pz + nz * 2) > T.coast.sd(px - nx * 2, pz - nz * 2)) { nx = -nx; nz = -nz; } // outward
      let top = -1e9; for (const d of [2, 3.5, 5]) top = Math.max(top, T.heightAt(px - nx * d, pz - nz * d));
      if (top < minTop) continue;
      const roll = this.r(); const sink = (o.sink ?? 2.5) + roll * 1.5; const ky = (top + sink + 0.3) / H0; const kx = (step * (1.05 + roll * 0.2)) / W0; const kz = Math.min(ky * 0.7, 9 / D0);
      const d = D0 * kz, w = W0 * kx; const off = d / 2 - 1.8;                   // face ~1.8 m out to sea, back d - 1.8 m inland
      const b: PropBuilder = (ks, _o, info) => {
        putModel(ks, info, 'cliff_b', 0, 0, 0, (roll - 0.5) * 0.12, [kx, ky, kz], o.tint ?? '#d8d2c6');
        info.colliders.push({ type: 'box', w, d: 1.6, h: ky * H0, z: d / 2 - 2.2 }); info.size = [w, d]; info.h = ky * H0;
      };
      this.place(b, px - nx * off, pz - nz * off, Math.atan2(nx, nz), { name: 'sea_cliff', y: -sink, far: true });
      n++;
    }
    return n;
  }
  /** Rock GLBs on steep ground (cliff faces, banks, shelves), sunk into the slope and turned downhill, so cliffs are
   *  built from scanned rock instead of painted on. Returns the number placed. */
  cliffRocks(o: { minSlope?: number; spacing?: number; s?: [number, number]; tint?: string; minH?: number; area?: { x0: number; x1: number; z0: number; z1: number }; far?: boolean } = {}) {
    if (this.dry || !this.T) return 0;
    const T = this.T; const sp = o.spacing ?? 3.4; const b = o.area ?? T.coast.bounds(); const [s0, s1] = o.s ?? [1.2, 2.4]; let n = 0;
    for (let z = b.z0; z <= b.z1; z += sp) for (let x = b.x0; x <= b.x1; x += sp) {
      const jx = x + (this.r() - 0.5) * sp * 0.8, jz = z + (this.r() - 0.5) * sp * 0.8; const roll = this.r();
      const sl = T.slopeAt(jx, jz), y = T.heightAt(jx, jz);
      if (sl < (o.minSlope ?? 0.75) || y < (o.minH ?? -0.3) || T.weight('path', jx, jz) > 0.25 || this.blocked(jx, jz, 0.4)) continue;
      const e = 0.6; const gx = T.heightAt(jx + e, jz) - T.heightAt(jx - e, jz), gz = T.heightAt(jx, jz + e) - T.heightAt(jx, jz - e);
      // bands, not polka dots: rock shows where a low-frequency field says the soil is thin
      const band = Math.sin(jx * 0.21 + Math.sin(jz * 0.13) * 2.1) * 0.5 + Math.sin(jz * 0.17 - jx * 0.07) * 0.5; if (band < -0.35 + (sl - 0.7) * 0.8) { if (roll < 0.75) continue; }
      const sc = s0 + roll * (s1 - s0) * Math.min(1, sl / 1.2);
      // banks: low scanned outcrops (exposed bedrock) laid along the slope; steep faces: boulders
      const out = sl < 1.25 && roll < 0.55; const nm = out ? CLIFF_SHELVES[Math.floor(roll * 97) % CLIFF_SHELVES.length] : CLIFF_ROCKS[Math.floor(roll * 60) % CLIFF_ROCKS.length];
      const sz = MODELS[nm].size; const k = ((out ? 2.6 : 1.6) * sc) / Math.max(sz[0], sz[2]); const W = Math.max(sz[0], sz[2]) * k, H = sz[1] * k;
      const tilt = -Math.atan(sl) * 0.6; const dy = -Math.min(H * 0.55, sl * W * 0.32) - 0.1;
      // rock emerging from the slope: leaned outward with it, uphill half buried, downhill edge just sunk
      const b: PropBuilder = (ks, _o, info) => { putModel(ks, info, nm, 0, 0, 0, 0, k, o.tint ?? '#d6cab8', new THREE.Euler(tilt, roll * 6.283, 0, 'XYZ')); info.colliders.push({ type: 'circle', r: W * 0.38, h: H }); info.size = [W, W]; info.h = H; };
      this.place(b, jx, jz, Math.atan2(gx, gz), { name: 'cliff_rock', dy, far: o.far ?? true, seed: Math.floor(roll * 1e5) });
      n++;
    }
    return n;
  }
  /** near build: one THREE.LOD per 40 m cell. Level 0 (camera < CELL_FAR from the cell centre): every kit prop, GLB
   *  placement, scatter and flower drift in the cell. Level 1: the far versions of `far: true` props only (house blocks,
   *  rocks, cliffs, stacks). Colliders, walks and nav are unaffected. Returns the draw estimate (near level). */
  private buildCells(): number {
    const root = new THREE.Group(); root.name = 'cells'; let draws = 0; const C = this.chunkSize;
    const keys = new Set<string>([...this.chunks.keys(), ...this.farChunks.keys()]);
    const binned = new Map<string, Map<string, { pts: ScatterPoint[]; o: PropOpts & { shadows?: boolean; variants?: number } }>>();
    for (const [key, e] of this.scatterPts) for (const p of e.pts) { const k = this.cellKey(p.x, p.z); keys.add(k); let B = binned.get(k); if (!B) binned.set(k, (B = new Map())); let b = B.get(key); if (!b) B.set(key, (b = { pts: [], o: e.o })); b.pts.push(p); }
    const fl = new Map<string, Map<string, number[][]>>();
    for (const [kind, L] of this.flowerSpots) for (const sp of L) { const k = this.cellKey(sp[0], sp[2]); keys.add(k); let F = fl.get(k); if (!F) fl.set(k, (F = new Map())); let a = F.get(kind); if (!a) F.set(kind, (a = [])); a.push(sp); }
    for (const k of this.cellModels.keys()) keys.add(k.slice(0, k.indexOf(':')));
    const models = (key: string, g: THREE.Group, shadows: boolean) => { const M = this.cellModels.get(key); if (M) for (const [name, e] of M) { g.add(instanceModel(name, e.m, { tints: e.tint, shadows })); } };
    for (const k of keys) {
      const [ix, iz] = k.split(',').map(Number); const cx = (ix + 0.5) * C, cz = (iz + 0.5) * C;
      const near = new THREE.Group(); near.name = 'near'; const far = new THREE.Group(); far.name = 'far';
      const ks = this.chunks.get(k); if (ks) near.add(...ks.build({ shadows: true }).children.slice());
      models(k + ':n', near, true);
      const B = binned.get(k); if (B) for (const [key, { pts, o }] of B) near.add(scatter(key.slice(0, key.indexOf('{')), pts, o));
      const F = fl.get(k); if (F) for (const [kind, L] of F) near.add(celFlowers(kind, L));
      const fk = this.farChunks.get(k); if (fk) far.add(...fk.build({ shadows: true }).children.slice());
      models(k + ':f', far, true);
      near.traverse((m) => { if ((m as THREE.Mesh).isMesh) draws++; });
      const lod = new THREE.LOD(); lod.name = 'cell:' + k; lod.position.set(cx, 0, cz); near.position.set(-cx, 0, -cz); far.position.set(-cx, 0, -cz);
      lod.addLevel(near, 0); lod.addLevel(far, IslandBuilder.CELL_FAR); root.add(lod);
    }
    // reeds and lily pads are few and mark water edges: kept whole
    if (this.reedSpots.length) root.add(reeds(this.reedSpots));
    if (this.lilySpots.length) root.add(lilyPads(this.lilySpots));
    this.group.add(root);
    return draws;
  }
  /** the carpet in 20 m cells, each a THREE.LOD: full tufts (8 blades) to 20 m from the camera, light tufts at half density
   *  to 48 m, nothing beyond (the terrain's grass colour carries it). Instanced, frustum-culled per cell. */
  private grassLod(): THREE.Group {
    const C = 20, cells = new Map<string, number[][]>(); const pal = GRASS_PAL[this.grass.pal ?? 'tropic'];
    for (const s of this.grassSpots) { const k = Math.floor(s[0] / C) + ',' + Math.floor(s[2] / C); let L = cells.get(k); if (!L) cells.set(k, (L = [])); L.push(s); }
    const root = new THREE.Group(); root.name = 'grass'; root.userData.noStyle = true; root.userData.noInk = true;
    const cull = (g: THREE.Group) => { g.traverse((m) => { const im = m as THREE.InstancedMesh; if (im.isInstancedMesh) { im.computeBoundingSphere(); im.frustumCulled = true; } }); return g; };
    let n = 0;
    for (const [k, L] of cells) {
      const [cx, cz] = k.split(',').map((v) => (+v + 0.5) * C);
      const lod = new THREE.LOD(); lod.position.set(cx, 0, cz); lod.userData.noStyle = true;
      const loc = (list: number[][]) => list.map((s) => [s[0] - cx, s[1], s[2] - cz, s[3], s[4], s[5]]);
      lod.addLevel(cull(celGrass(loc(L), { pal, blades: 8, seed: 5 + n })), 0);
      lod.addLevel(cull(celGrass(loc(L.filter((_, i) => i % 2 === 0)).map((s) => [s[0], s[1], s[2], s[3], s[4], (s[5] ?? 1) * 1.3]), { pal, blades: 8, lodAt: { x: 1e6, z: 1e6 }, lodNear: 0, seed: 6 + n })), C + 6);
      lod.addLevel(new THREE.Object3D(), 48 + C / 2);
      root.add(lod); n++;
    }
    return root;
  }
  onWalk(x: number, z: number) { for (const w of this.walks) if (walkTop(w, x, z) != null) return true; return false; }
  // ------------------------------------------------------------ finish
  finish(): { group: THREE.Group; nav: NavGrid | null; ticks: THREE.Object3D[]; drawEstimate: number } {
    if (this.layers && !this.layers.grassCol) { const pal = GRASS_PAL[this.grass.pal ?? 'tropic']; this.layers.grassCol = '#' + new THREE.Color(pal[0]).lerp(new THREE.Color(pal[1]), 0.55).getHexString(); }
    const terrain = this.T.mesh(this.layers, { chunk: this.far ? 1e4 : 64, cutoff: this.far ? -2 : -4.5, shadows: !this.far });
    this.group.add(terrain);
    let draws = terrain.children.length;
    if (!this.far && !this.dry && !this.grass.off) this.carpet();
    if (this.grassSpots.length) { const g = this.grassLod(); this.group.add(g); draws += g.children.length; }
    if (this.far) {
      const statics = new THREE.Group(); statics.name = 'static';
      for (const ks of this.chunks.values()) { const g = ks.build({ shadows: false }); for (const m of g.children.slice()) { statics.add(m); draws += 1 + m.children.length; } }
      this.group.add(statics);
      const sc = new THREE.Group(); sc.name = 'scatter';
      for (const [key, { pts, o }] of this.scatterPts) { if (!pts.length) continue; const name = key.slice(0, key.indexOf('{')); const g = scatter(name, pts, o); sc.add(g); draws += g.children.length; }
      this.group.add(sc);
      const mg = new THREE.Group(); mg.name = 'models';
      for (const [name, e] of this.models) { mg.add(instanceModel(name, e.m, { tints: e.tint, shadows: false })); draws += MODELS[name] ? 1 : 0; }
      this.group.add(mg);
    } else draws += this.buildCells();
    if (this.flora.length) { const fg = floraGroup(this.flora, { shadows: !this.far }); this.group.add(fg); draws += fg.children.length * 2; }
    this.group.add(this.dynamic); this.dynamic.traverse((m) => { if ((m as THREE.Mesh).isMesh) draws++; });
    this.group.add(this.extras);
    const ticks: THREE.Object3D[] = []; this.group.traverse((o) => { if (typeof o.userData.tick === 'function') ticks.push(o); });
    this.group.add(this.pieces); draws += this.placed.length * 4;   // set pieces tick themselves (island.update)
    const nav = this.far ? null : NavGrid.build(this);
    return { group: this.group, nav, ticks, drawEstimate: draws };
  }
}

export function walkTop(w: WalkSurface, x: number, z: number): number | null {
  const cs = Math.cos(w.rot ?? 0), sn = Math.sin(w.rot ?? 0); const dx = x - w.x, dz = z - w.z; const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
  if (Math.abs(lx) > w.w / 2 || Math.abs(lz) > w.d / 2) return null;
  if (w.y1 == null) return w.y0; const t = lz / w.d + 0.5; return w.y0 + (w.y1 - w.y0) * t;
}
export function hashStr(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) % 1e6; }
void _m; void _q;
