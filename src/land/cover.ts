// Ground cover on foot: dense, lived-in soft ground. Samples the island terrain's splat weights (grass, not path /
// rock / dirt, off docks and decks, clear of colliders) and carpets it with the shared stylized grass
// (gfx/style.ts celGrass: instanced tufts, wind, parts around actors with userData.grassPush) plus the ported Lerfolese
// flora (gfx/props/grove.ts: celFlowers patches, Grove ferns / bushes hugging walls, fences and rocks) and small clutter
// (pebbles, shells). Everything is bucketed in 16 m cells, each a THREE.LOD (full detail near, light tufts + flowers
// mid, nothing far) and frustum-culled, to stay inside the near-view triangle budget (~150k for the cover).
// One pass per visit; `avoid` keeps doorways, counters and spots clear of plants.
import * as THREE from 'three';
import { scatter, type ScatterPoint } from '../gfx/props';
import { celGrass, GRASS_PAL, type GrassPal } from '../gfx/style';
import { Grove, celFlowers } from '../gfx/props/grove';
import { fbm, hash2 } from '../core/util';
import type { LandWorld } from './world';

interface CoverLook { dens: number; pal: GrassPal; ground: string; h: [number, number]; dry: number; ferns: number; bushes: number; flowers: string[]; bush: string }
const LOOK: Record<string, CoverLook> = {
  // the quiet home rock: tall soft meadow, wildflowers, ferns along the hut and the garden fence
  mercy_rock: { dens: 4, pal: GRASS_PAL.lush, ground: '#3a7a2a', h: [0.36, 0.8], dry: 0.16, ferns: 0.3, bushes: 0.05, flowers: ['marigold', 'glory', 'lily', 'hibiscus'], bush: 'hibiscus' },
  // the town: shorter, trodden, drier grass between the lanes; weeds against every wall
  port_brindle: { dens: 2.8, pal: GRASS_PAL.tropic, ground: '#4a7a2c', h: [0.26, 0.56], dry: 0.3, ferns: 0.22, bushes: 0.02, flowers: ['marigold', 'glory', 'hibiscus'], bush: 'bougain' },
};
const DEFAULT: CoverLook = { dens: 3, pal: GRASS_PAL.tropic, ground: '#4a7a2c', h: [0.25, 0.6], dry: 0.25, ferns: 0.15, bushes: 0.03, flowers: ['marigold', 'glory'], bush: 'shrub' };
const CELL = 16;
/** LOD distances (camera to cell centre): near detail until NEAR, light tufts + flowers until FAR, then nothing */
const NEAR = 20, FAR = 44;
const BLADES = 8;
interface Cell { grass: number[][]; flowers: Record<string, number[][]>; ferns: ScatterPoint[]; bushes: ScatterPoint[]; pebbles: ScatterPoint[]; shells: ScatterPoint[] }

export async function groundCover(world: LandWorld, island: string, avoid: THREE.Vector3[] = []): Promise<THREE.Group> {
  const g = new THREE.Group(); g.name = 'land-cover';
  const L = LOOK[island] ?? DEFAULT;
  const cells = new Map<string, Cell>(); const N = { grass: 0, flowers: 0, ferns: 0, bushes: 0, pebbles: 0, shells: 0 };
  const cellAt = (x: number, z: number) => { const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL); let c = cells.get(k); if (!c) cells.set(k, (c = { grass: [], flowers: {}, ferns: [], bushes: [], pebbles: [], shells: [] })); return c; };
  const clear = (x: number, z: number, r: number) => { for (const a of avoid) if ((a.x - x) ** 2 + (a.z - z) ** 2 < r * r) return false; return true; };
  const seen = new Set<number>();
  world.island.group.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh || m.name !== 'terrain-chunk') return;
    const P = m.geometry.getAttribute('position'), W = m.geometry.getAttribute('aSplat'); if (!P || !W) return;
    const cell = Math.max(0.5, Math.min(2, P.count > 1 ? Math.abs(P.getX(1) - P.getX(0)) || 1 : 1));
    const per = L.dens * cell * cell;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const key = Math.round(x * 4) * 100003 + Math.round(z * 4); if (seen.has(key)) continue; seen.add(key); // chunk seams share vertices
      const wg = W.getX(i), wp = W.getY(i), wr = W.getZ(i), wd = W.getW(i);
      if (y < 0.15) continue;
      const soft = wg > 0.5 && wp < 0.25 && wr < 0.3 && wd < 0.5 && y > 0.45;
      if (soft) {
        // thinner and shorter where the ground turns to path or dirt (trodden edges)
        const trod = Math.min(1, wp * 3 + wd * 1.2 + (1 - wg) * 0.8);
        const n = Math.floor(per * (1 - trod * 0.55) + hash2(x, z, 3));
        for (let k = 0; k < n; k++) {
          const px = x + (hash2(x + k, z, 11) - 0.5) * cell * 1.1, pz = z + (hash2(x, z + k, 17) - 0.5) * cell * 1.1;
          if (!ok(world, px, pz, 0.25)) continue;
          const r = hash2(px, pz, 7), h = (L.h[0] + r * (L.h[1] - L.h[0])) * (1 - trod * 0.45);
          const dry = hash2(px, pz, 19) < L.dry + trod * 0.4 ? 0.3 + hash2(pz, px, 21) * 0.7 : 0;
          cellAt(px, pz).grass.push([px, world.heightAt(px, pz), pz, h, dry, 1.1 + hash2(px, pz, 5) * 0.7]); N.grass++;
        }
        // flower patches: clustered by noise
        const fp = fbm(x * 0.07, z * 0.07, 3, 41);
        if (fp > 0.56 && hash2(x, z, 23) < 0.5 && ok(world, x, z, 0.3)) {
          // one species per patch (noise-picked), a few heads per vertex
          const kind = L.flowers[Math.floor(fbm(x * 0.03 + 9, z * 0.03, 2, 43) * 2.4 * L.flowers.length) % L.flowers.length];
          const fl = cellAt(x, z).flowers; const list = fl[kind] ?? (fl[kind] = []);
          for (let k = 0; k < 2; k++) { const px = x + (hash2(x, z + k, 29) - 0.5) * 0.9, pz = z + (hash2(x + k, z, 31) - 0.5) * 0.9; list.push([px, world.heightAt(px, pz), pz, 0.8 + hash2(px, pz, 33) * 0.6]); N.flowers++; }
        } else if (hash2(x, z, 37) < 0.012 && ok(world, x, z, 0.3)) { cellAt(x, z).pebbles.push({ x, y, z, ry: hash2(x, z, 43) * 6.28, s: 0.16 + hash2(x, z, 47) * 0.2 }); N.pebbles++; }
        // weeds and ferns against walls, fences, rocks (free close by, blocked a little further): lived-in edges
        if (!world.onWalk(x, z) && world.free(x, z, 0.45) && !world.free(x, z, 1.5) && clear(x, z, 1.8)) {
          const hr = hash2(x, z, 79);
          if (hr < L.ferns) { cellAt(x, z).ferns.push({ x, y, z, ry: hash2(x, z, 83) * 6.28, s: 0.6 + hash2(x, z, 89) * 0.4 }); N.ferns++; }
          else if (hr < L.ferns + L.bushes) { cellAt(x, z).bushes.push({ x, y, z, ry: hash2(x, z, 97) * 6.28, s: 0.55 + hash2(x, z, 101) * 0.3 }); N.bushes++; }
        }
      } else if (wg < 0.25 && wr < 0.3 && y > 0.3 && y < 1.6 && hash2(x, z, 53) < 0.035 && ok(world, x, z, 0.3)) { cellAt(x, z).shells.push({ x, y, z, ry: hash2(x, z, 59) * 6.28, s: 0.7 + hash2(x, z, 61) * 0.5 }); N.shells++; }
      else if (wd > 0.5 && wp < 0.3 && hash2(x, z, 67) < 0.04 && ok(world, x, z, 0.3)) { cellAt(x, z).pebbles.push({ x, y, z, ry: hash2(x, z, 71) * 6.28, s: 0.14 + hash2(x, z, 73) * 0.18 }); N.pebbles++; }
    }
  });
  // per cell: LOD 0 = full tufts + flowers + ferns / bushes + pebbles / shells; LOD 1 = light tufts + flowers; LOD 2 = nothing
  const FARPT = { x: 1e9, z: 1e9 };
  let seed = 3;
  for (const c of cells.values()) {
    const pts: { x: number; y: number; z: number }[] = [...c.grass.map((s) => ({ x: s[0], y: s[1], z: s[2] })), ...c.ferns, ...c.bushes, ...c.pebbles, ...c.shells];
    for (const l of Object.values(c.flowers)) for (const s of l) pts.push({ x: s[0], y: s[1], z: s[2] });
    if (!pts.length) continue;
    let cx = 0, cy = 0, cz = 0; for (const p of pts) { cx += p.x; cy += p.y; cz += p.z; } cx /= pts.length; cy /= pts.length; cz /= pts.length;
    const loc = (a: number[][]) => a.map((s) => { const t = s.slice(); t[0] -= cx; t[1] -= cy; t[2] -= cz; return t; });
    const locP = (a: ScatterPoint[]) => a.map((p) => ({ ...p, x: p.x - cx, y: p.y - cy, z: p.z - cz }));
    const near = new THREE.Group(), mid = new THREE.Group();
    if (c.grass.length) {
      const o = { pal: L.pal, ground: L.ground, seed: seed++, blades: BLADES, fade: [30, FAR - 4] as [number, number] };
      const gl = loc(c.grass); near.add(celGrass(gl, o)); mid.add(celGrass(gl, { ...o, lodAt: FARPT, lodNear: 0 }));
    }
    for (const [kind, l] of Object.entries(c.flowers)) { const fl = loc(l); near.add(celFlowers(kind, fl)); mid.add(celFlowers(kind, fl)); }
    if (c.ferns.length || c.bushes.length) {
      const gv = new Grove(false);
      for (const p of locP(c.ferns)) gv.add('fern', p.x, p.y, p.z, { s: p.s, ry: p.ry });
      for (const p of locP(c.bushes)) gv.add(L.bush, p.x, p.y, p.z, { s: p.s, ry: p.ry });
      near.add(gv.build());
    }
    if (c.pebbles.length) near.add(scatter('rock', locP(c.pebbles), { variants: 3, tint: 'grey', shadows: false } as never));
    if (c.shells.length) near.add(scatter('shell', locP(c.shells), { shadows: false }));
    const lod = new THREE.LOD(); lod.name = 'cover-cell'; lod.position.set(cx, cy, cz);
    lod.addLevel(cull(near), 0); lod.addLevel(cull(mid), NEAR); lod.addLevel(new THREE.Object3D(), FAR);
    g.add(lod);
  }
  g.userData.counts = { ...N, cells: cells.size };
  return g;
}
function ok(world: LandWorld, x: number, z: number, r: number) { return !world.onWalk(x, z) && world.free(x, z, r); }
/** a cell's instances are local to the LOD: give the instanced meshes real bounds so off-screen cells are culled */
function cull(grp: THREE.Group) {
  grp.userData.noInk = true;
  grp.traverse((o) => { const im = o as THREE.InstancedMesh; if (!im.isInstancedMesh) return; im.computeBoundingSphere(); if (im.boundingSphere) im.boundingSphere.radius += 1.5; im.frustumCulled = true; });
  return grp;
}
