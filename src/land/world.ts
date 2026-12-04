// The island on foot: sky + sea + weather + the GFX-WORLD island (island-local space, group at the origin, same as the
// combat Stage so street fights start on the same ground), plus LAND's own dressing props (fallback layouts only),
// collision (island + dressing colliders in a spatial hash, rebuilt when set pieces finish loading) and a small
// night-light pool for the dressing lanterns.
import * as THREE from 'three';
import { createSky, ENV, type Sky } from '../gfx/sky';
import { createOcean, islandFromTerrain, type Ocean } from '../gfx/ocean';
import { createWeather, type Weather, type WeatherKind } from '../gfx/weather';
import { buildIsland, type IslandModel, type WorldCollider } from '../gfx/island';
import { prop } from '../gfx/props';
import { WORLD } from '../gfx/props/worldmat';
import { fx } from '../gfx/fx';
import { G } from '../core/state';

const _v = new THREE.Vector3();
export interface Dressing { obj: THREE.Group; colliders: WorldCollider[]; points: Record<string, THREE.Vector3>; name: string }

export class LandWorld {
  scene = new THREE.Scene();
  sky: Sky; ocean: Ocean; weather: Weather; island: IslandModel;
  /** LAND dressing (fallback props) */
  extras = new THREE.Group();
  dressing: Dressing[] = [];
  private extraCols: WorldCollider[] = [];
  private ticks: ((dt: number, night: number) => void)[] = [];
  private lamps: { x: number; y: number; z: number; color: number; intensity: number; dist: number; night?: boolean }[] = [];
  private pool: THREE.PointLight[] = [];
  private grid = new Map<number, WorldCollider[]>(); private gridN = -1;
  night = 0;

  constructor(readonly id: string) {
    const s = this.scene;
    this.sky = createSky(s, { shadows: true, fog: true, time: G?.hour ?? 10, environment: true });
    this.sky.timeSpeed = 0;
    this.ocean = createOcean(s);
    this.weather = createWeather(s, { sky: this.sky, ocean: this.ocean });
    this.weather.set(((G?.weather as WeatherKind) ?? 'clear'), 0); this.ocean.snapWeather?.();
    this.island = buildIsland(id, { detail: 'near', lights: 6 });
    s.add(this.island.group);
    this.island.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.receiveShadow = true; });
    this.ocean.setIslands([islandFromTerrain(this.island.group)]);
    this.extras.name = 'land-dressing'; s.add(this.extras);
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffb060, 0, 9, 2); l.visible = false; this.extras.add(l); this.pool.push(l); }
    fx.ground = (x, z) => this.heightAt(x, z);
    this.skyCube = ENV.skyCube; this.skyCubeU = ENV.uSkyCube.value;
  }
  private skyCube: typeof ENV.skyCube; private skyCubeU: typeof ENV.uSkyCube.value;
  /** after another scene (a battle) owned the globals: sky env cube, fx ground, re-capture the sky */
  reassert() {
    ENV.skyCube = this.skyCube; ENV.uSkyCube.value = this.skyCubeU;
    fx.ground = (x, z) => this.heightAt(x, z);
    this.sky.setTime(G?.hour ?? (this.sky as unknown as { time: number }).time);
  }

  // ---------------------------------------------------------------- ground
  heightAt = (x: number, z: number) => this.island.heightAt(x, z);
  /** standing height: island surfaces, or the swell when wading off the beach */
  standY(x: number, z: number) { const h = this.island.heightAt(x, z); return h < -0.2 ? Math.max(h, this.ocean.heightAt(x, z) - 0.9) : h; }
  /** true when a walker may stand here (dry or shallow, not a cliff face) */
  walkable(x: number, z: number) { const h = this.island.heightAt(x, z); if (h < -0.55) return false; const n = this.island.navGrid; return n ? n.walkable(x, z) || this.onWalk(x, z) : true; }
  onWalk(x: number, z: number) { const g = this.island.groundAt(x, z); return this.island.heightAt(x, z) > g + 0.25; }

  // ---------------------------------------------------------------- dressing (fallback layouts only)
  /** place a gfx prop on the island (island-local), register colliders, lights, ticks; blocks the nav grid under it */
  dress(name: string, x: number, z: number, ry = 0, o: Record<string, unknown> = {}, y?: number): Dressing {
    const obj = prop(name, o as never);
    const gy = y ?? this.heightAt(x, z);
    obj.position.set(x, gy, z); obj.rotation.y = ry;
    obj.traverse((m) => { const mm = m as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true; } });
    this.extras.add(obj);
    const u = obj.userData as { colliders?: { type: 'circle' | 'box'; r?: number; w?: number; d?: number; h?: number; x?: number; z?: number; rot?: number }[]; lights?: { x: number; y: number; z: number; color: number; intensity: number; dist: number; night?: boolean }[]; points?: Record<string, THREE.Vector3>; tick?: (dt: number, n: number) => void };
    const c = Math.cos(ry), s = Math.sin(ry); const tx = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
    const cols: WorldCollider[] = [];
    for (const col of u.colliders ?? []) { const [wx, wz] = tx(col.x ?? 0, col.z ?? 0); const wc = { ...col, x: wx, z: wz, y: gy, rot: (col.rot ?? 0) + ry, prop: name, ref: obj } as WorldCollider; cols.push(wc); this.extraCols.push(wc); this.blockNav(wc); }
    for (const l of u.lights ?? []) { const [wx, wz] = tx(l.x, l.z); this.lamps.push({ ...l, x: wx, y: l.y + gy, z: wz }); }
    const points: Record<string, THREE.Vector3> = {};
    for (const [k, p] of Object.entries(u.points ?? {})) { const [wx, wz] = tx(p.x, p.z); points[k] = new THREE.Vector3(wx, p.y + gy, wz); }
    obj.traverse((m) => { const t = m.userData.tick as ((dt: number, n: number) => void) | undefined; if (t) this.ticks.push(t); });
    const d: Dressing = { obj, colliders: cols, points, name }; this.dressing.push(d);
    this.gridN = -1;
    return d;
  }
  private blockNav(c: WorldCollider) {
    const n = this.island.navGrid; if (!n) return;
    const R = c.type === 'circle' ? (c.r ?? 0.5) : Math.hypot(c.w ?? 1, c.d ?? 1) / 2;
    for (let z = c.z - R - 0.5; z <= c.z + R + 0.5; z += n.cell * 0.5) for (let x = c.x - R - 0.5; x <= c.x + R + 0.5; x += n.cell * 0.5) {
      if (!hit(c, x, z, 0.3)) continue; const k = n.idx(x, z); if (k >= 0) (n.open as Uint8Array)[k] = 0;
    }
  }
  /** is a disc free of colliders (island + dressing) */
  free(x: number, z: number, r: number) { for (const c of this.near(x, z)) if (hit(c, x, z, r)) return false; return true; }
  /** nearest free, walkable spot within maxR of (x, z) for a footprint of radius r */
  freeSpot(x: number, z: number, r: number, maxR = 10): THREE.Vector3 {
    for (let rr = 0; rr <= maxR; rr += 0.75) for (let a = 0; a < 12; a++) {
      const px = x + Math.cos(a * 0.5236 + rr) * rr, pz = z + Math.sin(a * 0.5236 + rr) * rr;
      if (this.island.heightAt(px, pz) > 0.4 && this.allFree(px, pz, r)) return new THREE.Vector3(px, this.heightAt(px, pz), pz);
      if (rr === 0) break;
    }
    return new THREE.Vector3(x, this.heightAt(x, z), z);
  }
  private allFree(x: number, z: number, r: number) { for (const c of this.allColliders()) if (hit(c, x, z, r)) return false; return true; }
  allColliders(): WorldCollider[] { return this.island.colliders.length ? this.island.colliders.concat(this.extraCols) : this.extraCols; }

  // ---------------------------------------------------------------- collision
  private rebuild() {
    this.grid.clear();
    for (const c of this.allColliders()) {
      const R = c.type === 'circle' ? (c.r ?? 0.5) : Math.hypot(c.w ?? 1, c.d ?? 1) / 2;
      if ((c.h ?? 1) < 0.25) continue; // pebbles, rugs, puddles: walk over them
      const x0 = Math.floor((c.x - R) / 4), x1 = Math.floor((c.x + R) / 4), z0 = Math.floor((c.z - R) / 4), z1 = Math.floor((c.z + R) / 4);
      for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) { const k = (gx + 512) * 1024 + (gz + 512); let a = this.grid.get(k); if (!a) this.grid.set(k, (a = [])); a.push(c); }
    }
    this.gridN = this.island.colliders.length + this.extraCols.length;
  }
  near(x: number, z: number): WorldCollider[] {
    if (this.gridN !== this.island.colliders.length + this.extraCols.length) this.rebuild();
    return this.grid.get((Math.floor(x / 4) + 512) * 1024 + (Math.floor(z / 4) + 512)) ?? EMPTY;
  }
  /** move a walker of radius r from p by (dx, dz): slides along colliders, stops at cliffs / deep water. Writes p. */
  move(p: THREE.Vector3, dx: number, dz: number, r: number, maxStep = 0.75): boolean {
    let nx = p.x + dx, nz = p.z + dz;
    // push out of colliders (two passes for corners)
    for (let pass = 0; pass < 2; pass++) for (const c of this.near(nx, nz)) { const o = push(c, nx, nz, r); if (o) { nx += o[0]; nz += o[1]; } }
    const y0 = p.y, ny = this.standY(nx, nz);
    const ok = (x: number, z: number, y: number) => this.walkable(x, z) && y - y0 < maxStep;
    if (!ok(nx, nz, ny)) {
      // slide: try each axis alone
      const ax = this.standY(p.x + dx, p.z), az = this.standY(p.x, p.z + dz);
      if (Math.abs(dx) > 1e-5 && ok(p.x + dx, p.z, ax) && this.free(p.x + dx, p.z, r)) { nx = p.x + dx; nz = p.z; }
      else if (Math.abs(dz) > 1e-5 && ok(p.x, p.z + dz, az) && this.free(p.x, p.z + dz, r)) { nx = p.x; nz = p.z + dz; }
      else return false;
    }
    p.x = nx; p.z = nz; p.y = this.standY(nx, nz);
    return true;
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number, camera: THREE.Camera, focus: THREE.Vector3) {
    this.weather.update(dt, camera);
    this.sky.setFocus(focus, 46);
    this.sky.update(dt, camera);
    const day = (this.sky as unknown as { look?: { day: number } }).look?.day ?? ENV.uDay?.value ?? 1;
    this.night = 1 - day; WORLD.lamps.value = this.night;
    this.island.update(dt, this.night, focus);
    for (const t of this.ticks) t(dt, this.night);
    this.lightPool(focus);
    this.ocean.update(dt, camera);
  }
  private repick = 0;
  private lightPool(f: THREE.Vector3) {
    if (!this.lamps.length) return;
    if (--this.repick > 0) return; this.repick = 20;
    const on = this.night > 0.08;
    const pick = on ? this.lamps.slice().sort((a, b) => ((a.x - f.x) ** 2 + (a.z - f.z) ** 2) - ((b.x - f.x) ** 2 + (b.z - f.z) ** 2)).slice(0, this.pool.length) : [];
    this.pool.forEach((l, i) => { const p = pick[i]; l.visible = !!p; if (!p) { l.intensity = 0; return; } l.position.set(p.x, p.y, p.z); l.color.set(p.color); l.distance = p.dist; l.intensity = p.intensity * this.night; });
  }
  setWeather(kind: WeatherKind, sec = 6) { this.weather.set(kind, sec); }

  dispose() {
    fx.ground = null; WORLD.lamps.value = 0;
    this.island.dispose();
    for (const d of this.dressing) d.obj.traverse((m) => { const g = (m as THREE.Mesh).geometry; if (g) g.dispose(); });
    this.weather.dispose?.(); this.sky.dispose?.(); this.ocean.dispose?.();
    this.scene.clear();
  }
}
const EMPTY: WorldCollider[] = [];
_v.set(0, 0, 0);

/** does collider c overlap a disc at (x, z) of radius r */
export function hit(c: WorldCollider, x: number, z: number, r: number): boolean {
  const dx = x - c.x, dz = z - c.z;
  if (c.type === 'circle') { const R = (c.r ?? 0.5) + r; return dx * dx + dz * dz < R * R; }
  const cs = Math.cos(c.rot ?? 0), sn = Math.sin(c.rot ?? 0); const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
  const hx = (c.w ?? 1) / 2, hz = (c.d ?? 1) / 2;
  const qx = Math.max(-hx, Math.min(hx, lx)), qz = Math.max(-hz, Math.min(hz, lz));
  return (lx - qx) ** 2 + (lz - qz) ** 2 < r * r;
}
/** push vector to get a disc out of collider c (null = not touching) */
function push(c: WorldCollider, x: number, z: number, r: number): [number, number] | null {
  if ((c.h ?? 1) < 0.25) return null;
  const dx = x - c.x, dz = z - c.z;
  if (c.type === 'circle') {
    const R = (c.r ?? 0.5) + r; const d2 = dx * dx + dz * dz; if (d2 >= R * R) return null;
    const d = Math.sqrt(d2) || 1e-4; const k = (R - d) / d; return [dx * k, dz * k];
  }
  const cs = Math.cos(c.rot ?? 0), sn = Math.sin(c.rot ?? 0); const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
  const hx = (c.w ?? 1) / 2, hz = (c.d ?? 1) / 2;
  let px: number, pz: number;
  if (Math.abs(lx) < hx && Math.abs(lz) < hz) { // centre inside the box: out through the nearest face
    const ex = hx - Math.abs(lx), ez = hz - Math.abs(lz);
    if (ex < ez) { px = Math.sign(lx || 1) * (ex + r); pz = 0; } else { px = 0; pz = Math.sign(lz || 1) * (ez + r); }
  } else {
    const qx = Math.max(-hx, Math.min(hx, lx)), qz = Math.max(-hz, Math.min(hz, lz));
    const ox = lx - qx, oz = lz - qz; const d2 = ox * ox + oz * oz; if (d2 >= r * r) return null;
    const d = Math.sqrt(d2) || 1e-4; const k = (r - d) / d; px = ox * k; pz = oz * k;
  }
  // back to island space (inverse of the local transform)
  return [px * cs + pz * sn, -px * sn + pz * cs];
}
