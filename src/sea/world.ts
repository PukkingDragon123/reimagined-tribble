// The Cradle Shoals: sky + ocean + weather, every island of data/islands.ts at its place (far model always, the detailed
// model streamed in by distance), the sea's coastlines measured from the terrain (cached), the clock (G.hour / G.day),
// a weather director (fronts, storms) and the Wall of Weather at the rim.
import * as THREE from 'three';
import { createSky, ENV, type Sky } from '../gfx/sky';
import { createOcean, islandFromTerrain, type Ocean, type Island } from '../gfx/ocean';
import { createWeather, type Weather, type WeatherKind } from '../gfx/weather';
import { buildIsland, type IslandModel } from '../gfx/island';
import { ISLANDS, WORLD_RADIUS, type IslandDef } from '../data/islands';
import { SEA } from '../data/sea';
import { useFarTerrain, measureFarTerrain } from './farterrain';
import { G } from '../core/state';
import { clamp } from '../core/util';

export interface SeaIsland {
  def: IslandDef;
  far: IslandModel | null;
  near: IslandModel | null;
  /** the ocean's coastline record (shallows, surf) */
  field: Island | null;
  showingNear: boolean;
  /** cliffs / big rock: gulliaths roost */
  dist: number;
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const _f = new THREE.Vector3();

export class SeaWorld {
  sky!: Sky; ocean!: Ocean; weather!: Weather;
  islands: SeaIsland[] = [];
  built = false;
  /** 0 inside, 0..1 through the soft rim, >1 past the hard wall */
  wallK = 0;
  private weatherT = 0;
  private streamT = 0;
  private measureT = 0;
  private forced: WeatherKind | null = null;
  private baseKind: WeatherKind = 'clear';

  constructor(readonly scene: THREE.Scene) {}

  /** builds the sky, the sea and every island's far silhouette; coastlines are measured from the far terrain (the
   *  detailed model is streamed in by distance: streamNear). Yields frames so a transition keeps animating. */
  async build(progress?: (k: number) => void, only?: string[]) {
    if (this.built) return;
    this.sky = createSky(this.scene);
    this.ocean = createOcean(this.scene);
    this.weather = createWeather(this.scene, { sky: this.sky, ocean: this.ocean });
    const n = ISLANDS.length;
    let i = 0;
    for (const def of ISLANDS) {
      if (only && !only.includes(def.id)) { progress?.(++i / n); continue; }
      const s: SeaIsland = { def, far: null, near: null, field: null, showingNear: false, dist: 1e9 };
      try {
        s.far = buildIsland(def, { detail: 'far' }); s.far.group.position.set(def.x, 0, def.z); this.scene.add(s.far.group);
        s.far.group.updateMatrixWorld(true);
        s.field = islandFromTerrain(s.far.group);
        useFarTerrain(s.far.group);
      } catch (e) { console.warn('[sea] far island', def.id, e); }
      this.islands.push(s);
      progress?.(++i / n);
      await nextFrame();
    }
    this.ocean.setIslands(this.islands.filter((s) => s.field).map((s) => s.field!));
    this.built = true;
  }

  /** the detailed model of an island (built once on approach, dropped when far astern) */
  private loadNear(s: SeaIsland) {
    if (s.near) return;
    try {
      const m = buildIsland(s.def, { detail: 'near' });
      m.group.position.set(s.def.x, 0, s.def.z); m.group.visible = false; this.scene.add(m.group); s.near = m;
      m.group.updateMatrixWorld(true);
      // the real coastline from the detailed terrain
      s.field = islandFromTerrain(m.group);
      this.ocean.setIslands(this.islands.filter((x) => x.field).map((x) => x.field!));
    } catch (e) { console.warn('[sea] near island', s.def.id, e); }
  }
  private dropNear(s: SeaIsland) {
    if (!s.near) return;
    s.near.group.removeFromParent(); s.near.dispose(); s.near = null;
    if (s.showingNear) { s.showingNear = false; if (s.far) s.far.group.visible = true; }
  }
  /** detailed models near `p` now (scene start: no pop-in) */
  streamNow(p: THREE.Vector3) {
    for (const s of this.islands) { const d = Math.hypot(p.x - s.def.x, p.z - s.def.z) - s.def.radius; if (d < SEA.lod.island + 50) this.loadNear(s); }
  }

  /** set the clock + weather from the run */
  syncFromRun(p: Record<string, string> = {}) {
    const hour = p.t != null && p.t !== '' ? +p.t : G?.hour ?? 10;
    this.sky.setTime(hour);
    const kind = ((p.w as WeatherKind) || (G?.weather as WeatherKind) || 'breezy');
    this.baseKind = kind;
    this.weather.set(kind, 0);
    this.ocean.snapWeather();
    this.sky.timeSpeed = p.t != null && p.t !== '' && p.flow !== '1' ? 0 : SEA.hoursPerSec;
    this.weatherT = 1.5 + Math.random() * 2.5;
  }

  get night() { return 1 - (ENV.uDay.value as number); }
  get wind() { return this.weather.wind; }
  get hour() { return this.sky.time; }

  /** nearest island (by distance beyond its radius) */
  nearest(x: number, z: number) {
    let best: SeaIsland | null = null, bd = 1e9;
    for (const s of this.islands) { const d = Math.hypot(x - s.def.x, z - s.def.z) - s.def.radius; if (d < bd) { bd = d; best = s; } }
    return { island: best, dist: bd };
  }

  /** per frame, before the ships: weather, rim storm; after: sky, ocean, island LOD + lights */
  preUpdate(dt: number, camera: THREE.Camera, focus: THREE.Vector3) {
    // ---- the clock (G.hour follows the sky; a new day at midnight)
    if (G) {
      const prev = G.hour; G.hour = +this.sky.time.toFixed(3);
      if (this.sky.timeSpeed > 0 && G.hour < prev - 12) G.day++;
    }
    // ---- weather fronts every few in-game hours; the rim is always storm
    const r = Math.hypot(focus.x, focus.z);
    this.wallK = r < SEA.wall.soft ? 0 : (r - SEA.wall.soft) / (SEA.wall.hard - SEA.wall.soft);
    if (this.wallK > 0.15 && this.forced !== 'storm') { this.forced = 'storm'; this.weather.set('storm', 8); }
    else if (this.wallK <= 0.05 && this.forced === 'storm') { this.forced = null; this.weather.set(this.baseKind, 12); }
    if (this.sky.timeSpeed > 0 && !this.forced) {
      this.weatherT -= dt * this.sky.timeSpeed;
      if (this.weatherT <= 0) {
        this.weatherT = 1.5 + Math.random() * 3;
        const roll = Math.random();
        const next: WeatherKind = roll < 0.36 ? 'clear' : roll < 0.7 ? 'breezy' : roll < 0.83 ? 'rain' : roll < 0.92 ? 'fog' : 'storm';
        if (next !== this.baseKind) { this.baseKind = next; this.weather.set(next, 25); }
      }
    }
    if (G) G.weather = this.baseKind;
    this.weather.update(dt, camera);
  }

  postUpdate(dt: number, camera: THREE.Camera, focus: THREE.Vector3) {
    this.sky.setFocus(focus, 46);
    this.sky.update(dt, camera);
    this.ocean.update(dt, camera);
    const night = this.night;
    const cp = camera.position;
    this.streamT -= dt;
    this.measureT -= dt;
    if (this.measureT <= 0) { this.measureT = 1.5; measureFarTerrain(); }
    let loaded = false;
    for (const s of this.islands) {
      const d = Math.hypot(cp.x - s.def.x, cp.z - s.def.z) - s.def.radius;
      s.dist = d;
      // stream: one detailed island per half second at most, well before the LOD switch
      if (!s.near && !loaded && this.streamT <= 0 && d < SEA.lod.island + 50) { this.loadNear(s); loaded = true; this.streamT = 0.5; }
      else if (s.near && d > SEA.lod.island + 380) this.dropNear(s);
      const near = !!s.near && d < SEA.lod.island + (s.showingNear ? 30 : 0);
      if (near !== s.showingNear) {
        s.showingNear = near;
        if (s.near) s.near.group.visible = near;
        if (s.far) s.far.group.visible = !near;
      }
      const m = s.showingNear ? s.near : s.far;
      if (m) { _f.set(focus.x - s.def.x, focus.y, focus.z - s.def.z); m.update(dt, night, _f); }
    }
  }

  /** push-back past the Wall of Weather: returns an acceleration toward the centre */
  wallForce(p: THREE.Vector3, out: THREE.Vector3) {
    const r = Math.hypot(p.x, p.z);
    if (r < SEA.wall.hard) return out.set(0, 0, 0);
    const k = clamp((r - SEA.wall.hard) / 60, 0, 1) * 6;
    return out.set(-p.x / r * k, 0, -p.z / r * k);
  }

  /** world rim for the chart */
  get radius() { return WORLD_RADIUS; }
}
