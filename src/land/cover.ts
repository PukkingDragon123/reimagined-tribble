// Ground cover on foot: dense, lived-in soft ground. Samples the island terrain's splat weights (grass, not path /
// rock / dirt, off docks and decks, clear of colliders) and carpets it with the shared stylized grass
// (gfx/style.ts celGrass: instanced tufts, wind, parts around actors with userData.grassPush), in 16 m cells, each a
// THREE.LOD (full tufts near, light tufts mid, nothing far) so the whole island can be carpeted. On top: flower
// patches, ferns hugging walls / fences / rocks, pebbles in the yards and shells on the sand (gfx scatter()).
// One pass per visit; `avoid` keeps doorways, counters and spots clear of plants.
import * as THREE from 'three';
import { scatter, type ScatterPoint } from '../gfx/props';
import { celGrass, GRASS_PAL, type GrassPal } from '../gfx/style';
import { fbm, hash2 } from '../core/util';
import type { LandWorld } from './world';

interface CoverLook { dens: number; pal: GrassPal; ground: string; h: [number, number]; dry: number; ferns: number; bushes: number }
const LOOK: Record<string, CoverLook> = {
  // the quiet home rock: tall soft meadow, wildflowers, ferns along the hut and the garden fence
  mercy_rock: { dens: 5, pal: GRASS_PAL.lush, ground: '#3a7a2a', h: [0.36, 0.8], dry: 0.16, ferns: 0.3, bushes: 0.05 },
  // the town: shorter, trodden, drier grass between the lanes; weeds against every wall
  port_brindle: { dens: 3.6, pal: GRASS_PAL.tropic, ground: '#4a7a2c', h: [0.26, 0.56], dry: 0.3, ferns: 0.22, bushes: 0.02 },
};
const DEFAULT: CoverLook = { dens: 3, pal: GRASS_PAL.tropic, ground: '#4a7a2c', h: [0.25, 0.6], dry: 0.25, ferns: 0.15, bushes: 0.03 };
const CELL = 16;

export async function groundCover(world: LandWorld, island: string, avoid: THREE.Vector3[] = []): Promise<THREE.Group> {
  const g = new THREE.Group(); g.name = 'land-cover';
  const L = LOOK[island] ?? DEFAULT;
  const grass = new Map<string, number[][]>(); let nGrass = 0;
  const flowers: ScatterPoint[] = [], pebbles: ScatterPoint[] = [], shells: ScatterPoint[] = [], ferns: ScatterPoint[] = [], bushes: ScatterPoint[] = [];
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
          const ck = Math.floor(px / CELL) + ',' + Math.floor(pz / CELL);
          (grass.get(ck) ?? grass.set(ck, []).get(ck)!).push([px, world.heightAt(px, pz), pz, h, dry, 1 + hash2(px, pz, 5) * 0.6]); nGrass++;
        }
        // flower patches: clustered by noise
        if (fbm(x * 0.07, z * 0.07, 3, 41) > 0.58 && hash2(x, z, 23) < 0.34 && ok(world, x, z, 0.4)) flowers.push({ x, y, z, ry: hash2(x, z, 29) * 6.28, s: 0.7 + hash2(x, z, 31) * 0.5 });
        else if (hash2(x, z, 37) < 0.012 && ok(world, x, z, 0.3)) pebbles.push({ x, y, z, ry: hash2(x, z, 43) * 6.28, s: 0.16 + hash2(x, z, 47) * 0.2 });
        // weeds and ferns against walls, fences, rocks (free close by, blocked a little further): lived-in edges
        if (!world.onWalk(x, z) && world.free(x, z, 0.45) && !world.free(x, z, 1.5) && clear(x, z, 1.8)) {
          const hr = hash2(x, z, 79);
          if (hr < L.ferns) ferns.push({ x, y, z, ry: hash2(x, z, 83) * 6.28, s: 0.55 + hash2(x, z, 89) * 0.45 });
          else if (hr < L.ferns + L.bushes) bushes.push({ x, y, z, ry: hash2(x, z, 97) * 6.28, s: 0.45 + hash2(x, z, 101) * 0.3 });
        }
      } else if (wg < 0.25 && wr < 0.3 && y > 0.3 && y < 1.6 && hash2(x, z, 53) < 0.035 && ok(world, x, z, 0.3)) shells.push({ x, y, z, ry: hash2(x, z, 59) * 6.28, s: 0.7 + hash2(x, z, 61) * 0.5 });
      else if (wd > 0.5 && wp < 0.3 && hash2(x, z, 67) < 0.04 && ok(world, x, z, 0.3)) pebbles.push({ x, y, z, ry: hash2(x, z, 71) * 6.28, s: 0.14 + hash2(x, z, 73) * 0.18 });
    }
  });
  if (flowers.length) g.add(scatter('flowers', flowers, { variants: 6, shadows: false }));
  if (ferns.length) g.add(scatter('fern', ferns, { variants: 4, shadows: false }));
  if (bushes.length) g.add(scatter('bush', bushes, { variants: 3 }));
  if (pebbles.length) g.add(scatter('rock', pebbles, { variants: 6, tint: 'grey', shadows: false } as never));
  if (shells.length) g.add(scatter('shell', shells, { shadows: false }));
  // the grass carpet: per cell, full tufts near / light tufts mid / nothing past 64 m (the shader also sinks far tufts)
  const FAR = { x: 1e9, z: 1e9 };
  let seed = 3;
  for (const spots of grass.values()) {
    let cx = 0, cy = 0, cz = 0; for (const s of spots) { cx += s[0]; cy += s[1]; cz += s[2]; } cx /= spots.length; cy /= spots.length; cz /= spots.length;
    for (const s of spots) { s[0] -= cx; s[1] -= cy; s[2] -= cz; }
    const lod = new THREE.LOD(); lod.position.set(cx, cy, cz); lod.name = 'grass-cell';
    const o = { pal: L.pal, ground: L.ground, seed: seed++, blades: 13, fade: [34, 56] as [number, number] };
    lod.addLevel(cull(celGrass(spots, o)), 0);
    lod.addLevel(cull(celGrass(spots, { ...o, lodAt: FAR, lodNear: 0 })), 26);
    lod.addLevel(new THREE.Object3D(), 64);
    lod.userData.noStyle = true; lod.userData.noInk = true;
    g.add(lod);
  }
  g.userData.counts = { grass: nGrass, cells: grass.size, flowers: flowers.length, ferns: ferns.length, bushes: bushes.length, pebbles: pebbles.length, shells: shells.length };
  return g;
}
function ok(world: LandWorld, x: number, z: number, r: number) { return !world.onWalk(x, z) && world.free(x, z, r); }
/** a cell's tufts are local to the LOD: give the instanced meshes real bounds so off-screen cells are culled */
function cull(grp: THREE.Group) {
  grp.traverse((o) => { const im = o as THREE.InstancedMesh; if (!im.isInstancedMesh) return; im.computeBoundingSphere(); if (im.boundingSphere) im.boundingSphere.radius += 1.5; im.frustumCulled = true; });
  return grp;
}
