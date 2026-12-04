// Islands: buildIsland(def, { detail }) -> IslandModel. 'near' is the walkable handcrafted diorama (sculpted terrain,
// merged static props, dynamic props, instanced scatter, colliders, walk surfaces, anchors, nav grid, a pooled set of
// lantern lights); 'far' is a cheap silhouette for the sea view (coarse terrain, landmark buildings only, lit windows
// + lamp glows at night). Everything is island-local: the group sits at the origin; place it at (def.x, 0, def.z).
//   const isl = buildIsland(ISLAND.mercy_rock, { detail: 'near' }); scene.add(isl.group);
//   isl.update(dt, night, playerLocalPos);  isl.heightAt(x, z);  isl.navGrid?.path(a, b);  isl.anchors.dock
//   ocean.setIslands(ISLANDS.map((d) => islandSea(d)));
import * as THREE from 'three';
import type { IslandDef } from '../data/islands';
import { ISLAND } from '../data/islands';
import { IslandBuilder, walkTop, type WorldCollider, type WorldWalk, type IslandAnchors, type IslandPiece } from './island/builder';
import { NavGrid } from './island/nav';
import { setpiece } from './setpieces';
import type { PropInfo, PropLight } from './props/core';
import { WORLD } from './props/worldmat';
import { LAYOUTS, genericIsland } from './island/layouts';

export type { WorldCollider, WorldWalk, IslandAnchors, IslandPiece };
export { IslandBuilder, NavGrid };

export interface IslandSea { x: number; z: number; r: number; rz: number; rot: number; shelf: number }
export interface IslandModel {
  def: IslandDef; detail: 'near' | 'far';
  /** island-local scene graph: terrain, 'static' (merged props), 'scatter', 'dynamic' (one Object3D per movable prop), 'extras' */
  group: THREE.Group;
  /** movable / breakable props (barrels, kegs, crates, chests, dummies...): userData = prop info (collider, hp, explosive...) */
  dynamic: THREE.Group;
  /** ground height incl. docks/stairs/decks (island-local) */
  heightAt(x: number, z: number): number;
  /** terrain only */
  groundAt(x: number, z: number): number;
  /** highest walkable surface at or below y + step (terrain, docks, balconies, wall walks) */
  surfaceAt(x: number, z: number, y: number, step?: number): number;
  walkable(x: number, z: number): boolean;
  colliders: WorldCollider[];
  walks: WorldWalk[];
  anchors: IslandAnchors;
  /** 1 m walkability grid + A* (near only); rebuilt once late GLB set pieces have filled in (see ready) */
  navGrid: NavGrid | null;
  /** the set pieces on the island (lighthouse, docks, ribs, arena, fort...): name, object, island-space points */
  pieces: IslandPiece[];
  /** resolves when every set piece is complete (GLB pieces load async unless preloadIsland() ran first): colliders,
   *  walks, anchors and navGrid are final then. Already resolved when nothing was pending. */
  ready: Promise<void>;
  lights: PropLight[];
  fx: PropInfo['fx'];
  /** best-fit shoreline ellipse, island-local (see islandSea for world space) */
  sea: IslandSea;
  /** per frame: lights, flicker, lighthouse beam, glows. focus = island-local point the light pool follows (player). */
  update(dt: number, night: number, focus?: THREE.Vector3): void;
  drawEstimate: number;
  dispose(): void;
}

const _cache = new Map<string, IslandSea>();
const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));
/** Load + build everything an island's set pieces need (GLBs, templates for the exact options it uses), so that
 *  buildIsland() is complete at once (no late fill, no hitch). Call it on a loading screen / transition. */
export async function preloadIsland(def: IslandDef | string): Promise<void> {
  const D = typeof def === 'string' ? ISLAND[def] : def; if (!D) return;
  const B = new IslandBuilder(D, 'far'); B.dry = true; B.collectAll = true; (LAYOUTS[D.id] ?? genericIsland)(B);
  if (!_cache.has(D.id)) _cache.set(D.id, { ...B.sea });
  const seen = new Set<string>();
  for (const u of B.pieceUse) {
    const k = u.name + JSON.stringify(u.o); if (seen.has(k)) continue; seen.add(k);
    try {
      const g = u.make ? u.make() : setpiece(u.name, u.o); const rd: Promise<unknown>[] = [];
      g.traverse((c) => { if (c.userData.ready) rd.push(c.userData.ready as Promise<unknown>); }); await Promise.all(rd);
    } catch (e) { console.warn('[island] preload', u.name, e); }
    await nextTick();
  }
}
/** preloadIsland for several islands (default: every island) */
export async function preloadIslands(ids: string[] = Object.keys(ISLAND)): Promise<void> { for (const id of ids) await preloadIsland(id); }
/** world-space shoreline ellipse for GFX-SEA's ocean.setIslands (cheap: cached per island; builds the terrain once). */
export function islandSea(def: IslandDef): IslandSea {
  let s = _cache.get(def.id);
  if (!s) { const B = new IslandBuilder(def, 'far'); B.dry = true; (LAYOUTS[def.id] ?? genericIsland)(B); s = { ...B.sea }; _cache.set(def.id, s); }
  return { ...s, x: s.x + def.x, z: s.z + def.z };
}

export function buildIsland(def: IslandDef | string, o: { detail?: 'near' | 'far'; lights?: number } = {}): IslandModel {
  const D = typeof def === 'string' ? ISLAND[def] : def; if (!D) throw new Error('unknown island ' + def);
  const detail = o.detail ?? 'near';
  const B = new IslandBuilder(D, detail);
  (LAYOUTS[D.id] ?? genericIsland)(B);
  const fin = B.finish(); const { group, ticks, drawEstimate } = fin; let nav = fin.nav;
  _cache.set(D.id, { ...B.sea });
  group.userData.island = D.id;

  // ---- light pool (near): the N lights nearest the focus get real PointLights; the rest glow only
  const poolN = o.lights ?? (detail === 'near' ? 6 : 0);
  const pool: THREE.PointLight[] = [];
  for (let i = 0; i < poolN; i++) { const l = new THREE.PointLight(0xffb060, 0, 10, 2); l.castShadow = false; l.name = 'island-light'; group.add(l); pool.push(l); }
  const lights = B.lights; let pick: PropLight[] = []; let repick = 0; const lastFocus = new THREE.Vector3(1e9, 0, 0);
  const fireish = (l: PropLight) => !l.night; // fires/braziers burn all day; lanterns only at night
  // ---- lamp glows: one additive point sprite per light (cheap night silhouette for far islands too)
  let glow = makeGlows(lights, detail === 'far' ? 2.6 : 1.4); if (glow) group.add(glow);
  let t = 0;
  const pieces = B.placed;

  const model: IslandModel = {
    def: D, detail, group, dynamic: B.dynamic,
    heightAt: (x, z) => B.heightAt(x, z), groundAt: (x, z) => B.ground(x, z),
    surfaceAt: (x, z, y, step = 0.6) => { let best = B.ground(x, z); for (const w of B.walks) { const h = walkTop(w, x, z); if (h != null && h <= y + step && h > best) best = h; } return best; },
    walkable: (x, z) => (nav ? nav.walkable(x, z) : B.ground(x, z) > 0),
    colliders: B.colliders, walks: B.walks, anchors: B.anchors, navGrid: nav, lights, fx: B.fx, sea: { ...B.sea }, pieces,
    ready: Promise.resolve(),
    update(dt, night, focus) {
      t += dt;
      for (const o of ticks) o.userData.tick(dt, night);
      for (let i = 0; i < pieces.length; i++) (pieces[i].obj.userData.tick as ((dt: number, n: number) => void) | undefined)?.(dt, night);
      if (glow) (glow.material as THREE.PointsMaterial).opacity = Math.min(1, night * 1.15) * (detail === 'far' ? 1 : 0.75);
      if (!pool.length) return;
      const f = focus ?? lastFocus.set(B.anchors.spawn.x, 0, B.anchors.spawn.z);
      repick -= dt;
      if (repick <= 0 || f.distanceToSquared(lastFocus) > 16) {
        repick = 0.5; lastFocus.copy(f);
        pick = lights.filter((l) => night > 0.05 || fireish(l)).sort((a, b) => ((a.x - f.x) ** 2 + (a.z - f.z) ** 2) / a.intensity - ((b.x - f.x) ** 2 + (b.z - f.z) ** 2) / b.intensity).slice(0, pool.length);
      }
      pool.forEach((pl, i) => {
        const l = pick[i]; if (!l) { pl.intensity = 0; pl.visible = false; return; }
        pl.visible = true; pl.position.set(l.x, l.y, l.z); pl.color.set(l.color); pl.distance = l.dist;
        const flick = fireish(l) ? 0.82 + 0.12 * Math.sin(t * 13 + i * 3.1) + 0.06 * Math.sin(t * 31 + i) : 1;
        pl.intensity = l.intensity * flick * (l.night ? night : Math.max(0.35, night));
      });
    },
    drawEstimate: drawEstimate + (glow ? 1 : 0),
    dispose() {
      // set pieces share their geometry/materials (setpieces template cache): only their instance buffers go
      group.getObjectByName('pieces')?.traverse((m) => { if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose(); });
      for (const name of ['terrain', 'static', 'dynamic']) group.getObjectByName(name)?.traverse((m) => { const g = (m as THREE.Mesh).geometry; if (g) g.dispose(); });
      group.getObjectByName('extras')?.traverse((m) => (m.userData.dispose as (() => void) | undefined)?.());
      if (glow) glow.geometry.dispose();
      group.removeFromParent();
    },
  };
  WORLD.lamps; // lamp emissives follow WORLD.lamps (set it from the time of day: 0 day .. 1 night)
  if (B.pending.length) {
    // GLB set pieces filled late: their colliders/walks/lights are recorded now -> new nav grid + lamp glows
    model.ready = Promise.all(B.pending).then(() => {
      if (detail === 'near') { nav = NavGrid.build(B); model.navGrid = nav; }
      if (glow) { group.remove(glow); glow.geometry.dispose(); }
      glow = makeGlows(lights, detail === 'far' ? 2.6 : 1.4); if (glow) group.add(glow);
    });
  }
  return model;
}

let glowTex: THREE.Texture | null = null;
function makeGlows(lights: PropLight[], size: number): THREE.Points | null {
  if (!lights.length) return null;
  if (!glowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d')!;
    // stepped (pixel) radial falloff: reads as a lantern halo without looking airbrushed
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const d = Math.hypot(x - 15.5, y - 15.5) / 16; const a = d > 1 ? 0 : Math.round((1 - d) ** 2.2 * 6) / 6; g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(x, y, 1, 1); }
    glowTex = new THREE.CanvasTexture(c); glowTex.magFilter = THREE.NearestFilter; glowTex.minFilter = THREE.LinearFilter; glowTex.colorSpace = THREE.SRGBColorSpace;
  }
  const pos: number[] = [], col: number[] = []; const c = new THREE.Color();
  for (const l of lights) { pos.push(l.x, l.y, l.z); c.set(l.color); col.push(c.r, c.g, c.b); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, sizeAttenuation: true, fog: true });
  const p = new THREE.Points(geo, mat); p.name = 'lamp-glows'; p.renderOrder = 2; p.frustumCulled = false;
  return p;
}
