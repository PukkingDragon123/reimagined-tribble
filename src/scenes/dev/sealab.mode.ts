// SEA LAB (#dev=sealab): the open sea round Mercy Rock (real island kit), The Soggy Biscuit (gfx/ship) riding the swell
// with a wake and no sea inside her hull, floating props, sky + weather + fx.
// Keys: 1-9 fx at screen centre (Shift: second bank) · [ ] time of day · W weather · H hull sails/stops · C camera preset ·
// T time flows · B drop the floaters · F fireball split · N damage numbers · R reflections · Mouse drag orbit, wheel zoom ·
// Pad: RS orbit · LB/RB time · A next fx · X camera preset · Y weather · B hull sails/stops · View time flows.
// URL: #dev=sealab&t=17.5&w=storm&cam=wake&hull=1
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { input } from '../../core/input';
import { createSky, ENV, type Sky } from '../../gfx/sky';
import { createOcean, islandFromTerrain, type Ocean } from '../../gfx/ocean';
import { createWeather, type Weather, type WeatherKind } from '../../gfx/weather';
import { fx, type FxName } from '../../gfx/fx';
import { buildIsland, islandSea, type IslandModel } from '../../gfx/island';
import { buildShip, type ShipModel } from '../../gfx/ship';
import { prop } from '../../gfx/props';
import { ISLAND } from '../../data/islands';
import { el, clamp, damp, rnd } from '../../core/util';

export const MODE_ID = 'sealab';

const WEATHERS: WeatherKind[] = ['clear', 'breezy', 'rain', 'storm', 'fog'];
const FX_BANK1: FxName[] = ['splash_big', 'explosion', 'cannon_smoke', 'muzzle_flash', 'fire', 'wood_chips', 'coins', 'slash_arc', 'water_lance'];
const FX_BANK2: FxName[] = ['splash_small', 'sparks', 'impact', 'shockwave', 'heal_motes', 'rally_ring', 'feathers', 'leaves', 'bubbles'];
/** the controller's A button walks through every effect */
const PAD_FX: string[] = [...FX_BANK1, ...FX_BANK2, 'fireball', 'numbers'];
type CamPreset = { yaw: number; pitch: number; dist: number; fov: number };
const CAMS: Record<string, CamPreset> = {
  sail: { yaw: 2.4, pitch: 0.3, dist: 30, fov: 50 },
  wake: { yaw: 0.35, pitch: 0.42, dist: 30, fov: 50 },
  close: { yaw: 1.25, pitch: 0.16, dist: 13, fov: 45 },
  low: { yaw: 2.9, pitch: 0.05, dist: 22, fov: 55 },
  high: { yaw: 1.9, pitch: 0.9, dist: 70, fov: 50 },
  island: { yaw: -0.65, pitch: 0.22, dist: 75, fov: 50 },
  shore: { yaw: 1.85, pitch: 0.2, dist: 24, fov: 50 },
  under: { yaw: 2.0, pitch: -0.18, dist: 10, fov: 60 },
  /** open water beside the sloop, for effects (see spawnFx / window.__fx) */
  fx: { yaw: -2.214, pitch: 0.1, dist: 24, fov: 50 },
};

// ------------------------------------------------------------------------------------------------ the lab
class SeaLab implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 6000);
  private root!: HTMLElement;
  private hud!: HTMLElement;
  private sky!: Sky;
  private ocean!: Ocean;
  private weather!: Weather;
  private islands: IslandModel[] = [];
  private built = false;
  private hull = new THREE.Group();
  private ship: ShipModel | null = null;
  private hullL = 11; private hullB = 3.8;
  private hullPose = { y: 0, pitch: 0, roll: 0, normal: new THREE.Vector3() };
  private heading = 2.2; private speed = 0; private moving = true; private sailT = 0;
  private yaw = 2.4; private pitch = 0.3; private dist = 30; private camName = 'sail';
  private wIdx = 0; private timeFlow = false; private padFx = 0;
  /** ms spent measuring the coastlines (islandFromTerrain) */
  fieldMs = 0;
  private floats: THREE.Object3D[] = [];
  private _v = new THREE.Vector3(); private _t = new THREE.Vector3(); private _f = new THREE.Vector3(); private _w = new THREE.Vector2();
  private drag = false; private lastX = 0; private lastY = 0;
  private onDown = (e: MouseEvent) => { this.drag = true; this.lastX = e.clientX; this.lastY = e.clientY; };
  private onUp = () => { this.drag = false; };
  private onMove = (e: MouseEvent) => { if (!this.drag) return; this.yaw -= (e.clientX - this.lastX) * 0.005; this.pitch = clamp(this.pitch + (e.clientY - this.lastY) * 0.004, -0.4, 1.45); this.lastX = e.clientX; this.lastY = e.clientY; };

  private build() {
    this.built = true;
    this.sky = createSky(this.scene);
    this.ocean = createOcean(this.scene);
    this.weather = createWeather(this.scene, { sky: this.sky, ocean: this.ocean });
    // Mercy Rock (walkable detail) and two far islets for the horizon, all from the island kit
    const defs = [{ id: 'mercy_rock', detail: 'near' as const }, { id: 'gull_spit', detail: 'far' as const }, { id: 'wreck_reef', detail: 'far' as const }];
    for (const d of defs) {
      const def = ISLAND[d.id]; if (!def) continue;
      try { const m = buildIsland(def, { detail: d.detail }); m.group.position.set(def.x, 0, def.z); this.scene.add(m.group); this.islands.push(m); }
      catch (e) { console.warn('sealab: island', d.id, e); }
    }
    // the sea's shallows, surf and swash follow each island's real coastline (measured from its terrain)
    const t0 = performance.now();
    this.ocean.setIslands(this.islands.map((m) => islandFromTerrain(m.group)));
    this.fieldMs = performance.now() - t0;
    // the ship: the starter (origin on the waterline amidships, bow +z)
    try {
      this.ship = buildShip('starter');
      this.hull = this.ship.group; this.hullL = this.ship.length; this.hullB = this.ship.beam;
      this.hull.traverse((m) => { const mm = m as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true; } });
    } catch (e) { console.warn('sealab: ship', e); }
    this.hull.position.set(70, 0, 40);
    this.scene.add(this.hull);
    // flotsam: real props bobbing about
    const kinds = ['barrel', 'barrel', 'crate', 'barrel', 'crate', 'barrel'];
    kinds.forEach((k, i) => {
      let o: THREE.Object3D;
      try { o = prop(k, { ink: false, seed: i + 1 }); } catch { return; }
      o.traverse((m) => { const mm = m as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true; } });
      o.position.set(58 + (i % 3) * 5.5, 0, 30 + Math.floor(i / 3) * 7 + (i % 2) * 2);
      this.scene.add(o); this.ocean.float(o, { radius: 0.45, draft: 0.25 }); this.floats.push(o);
    });
    // HUD
    this.root = el('div', 'sealab-root', document.getElementById('ui')!);
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;color:#f2e6cf;';
    this.hud = el('div', '', this.root);
    this.hud.style.cssText = 'position:absolute;left:12px;top:10px;font:16px var(--font-mono, monospace);text-shadow:0 1px 0 #000,1px 0 0 #000;white-space:pre;opacity:.85';
  }

  enter(p: Record<string, string> = {}) {
    if (!this.built) this.build();
    this.root.style.display = '';
    engine.view(this.scene, this.camera);
    this.sky.setTime(p.t != null ? +p.t : 10.5);
    const w = (p.w as WeatherKind) || 'breezy';
    this.wIdx = Math.max(0, WEATHERS.indexOf(w));
    this.weather.set(WEATHERS[this.wIdx], 0);
    this.ocean.snapWeather();
    this.moving = p.hull !== '0';
    this.speed = this.moving ? 8 : 0;
    if (p.refl === '0') this.ocean.reflections = false;
    if (p.dbg) this.ocean.debug = +p.dbg;
    if (p.hud === '0') this.hud.style.display = 'none';
    this.timeFlow = p.flow === '1';
    this.setCam(p.cam || 'sail');
    if (p.fx) setTimeout(() => this.spawnFx(p.fx), 400);
    addEventListener('mousedown', this.onDown); addEventListener('mouseup', this.onUp); addEventListener('mousemove', this.onMove);
    const w2 = window as unknown as Record<string, unknown>;
    w2.__sealab = this; w2.__engine = engine; w2.__fx = fx;
  }
  exit() {
    this.root.style.display = 'none';
    removeEventListener('mousedown', this.onDown); removeEventListener('mouseup', this.onUp); removeEventListener('mousemove', this.onMove);
  }
  setCam(name: string) {
    const c = CAMS[name] ?? CAMS.sail; this.camName = CAMS[name] ? name : 'sail';
    this.yaw = c.yaw; this.pitch = c.pitch; this.dist = c.dist; this.camera.fov = c.fov; this.camera.updateProjectionMatrix();
  }
  /** the waterline east of Mercy Rock (marched out from the centre with the sea's own shore distance) */
  private shoreT: THREE.Vector3 | null = null;
  private shorePoint() {
    if (this.shoreT) return this.shoreT;
    const s = islandSea(ISLAND.mercy_rock);
    let d = 0;
    while (d < s.r * 3 && this.ocean.shoreDist(s.x + d, s.z).sd <= 0) d += 0.5;
    return (this.shoreT = new THREE.Vector3(s.x + d + 3, 0.8, s.z));
  }
  /** spawn an fx by name at the screen centre (on the water) */
  spawnFx(name: string) {
    const p = this.screenCenter();
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const deck = this.hull.position.clone().add(new THREE.Vector3(0, 3, 0));
    if (name === 'fireball') { const from = this.hull.position.clone().add(new THREE.Vector3(0, 6, 0)); fx.fireballSplit(from, p, (q) => { fx.damageNumber(q.clone().setY(q.y + 2), 30 + Math.round(Math.random() * 40), 'dmg'); }); return; }
    if (name === 'numbers') { const kinds = ['dmg', 'crit', 'heal', 'gold', 'block', 'miss'] as const; kinds.forEach((k, i) => setTimeout(() => fx.damageNumber(p.clone().add(right.clone().multiplyScalar((i - 2.5) * 2.2)).setY(p.y + 2), k === 'crit' ? 248 : k === 'gold' ? 50 : 37 + i * 11, k), i * 120)); return; }
    const n = name as FxName;
    if (n === 'water_lance') { fx.play(n, deck, { to: p }); return; }
    if (n === 'fire' || n === 'embers' || n === 'smoke' || n === 'bubbles') { fx.play(n, p.clone().setY(p.y + 0.3), { duration: 4 }); return; }
    const up = n === 'slash_arc' || n === 'impact' || n === 'sparks' || n === 'muzzle_flash' || n === 'flash' || n === 'feathers' || n === 'leaves' || n === 'coins' || n === 'wood_chips' || n === 'heal_motes' ? 1.6 : n === 'explosion' ? 1.2 : 0;
    fx.play(n, p.clone().setY(p.y + up), { scale: 1, dir: right });
  }
  private screenCenter() {
    // ray from the screen centre onto the sea
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    let t = d.y < -0.01 ? (this.ocean.level - o.y) / d.y : 40;
    t = Math.min(t, 120);
    const p = o.clone().addScaledVector(d, t);
    p.y = this.ocean.heightAt(p.x, p.z);
    return p;
  }

  update(dt: number, realDt: number) {
    // ---- input
    if (input.key('BracketRight') || input.pressed('tabR')) this.sky.setTime(this.sky.time + 1);
    if (input.key('BracketLeft') || input.pressed('tabL')) this.sky.setTime(this.sky.time - 1);
    if (input.key('KeyW')) { this.wIdx = (this.wIdx + 1) % WEATHERS.length; this.weather.set(WEATHERS[this.wIdx], 4); }
    if (input.key('KeyH')) this.moving = !this.moving;
    if (input.key('KeyT')) this.timeFlow = !this.timeFlow;
    if (input.key('KeyR')) this.ocean.reflections = !this.ocean.reflections;
    if (input.key('KeyC')) { const ks = Object.keys(CAMS); this.setCam(ks[(ks.indexOf(this.camName) + 1) % ks.length]); }
    if (input.key('KeyF')) this.spawnFx('fireball');
    if (input.key('KeyN')) this.spawnFx('numbers');
    if (input.key('KeyB')) for (const b of this.floats) b.position.y += 6;
    const shift = input.down('block');
    for (let i = 1; i <= 9; i++) if (input.key('Digit' + i)) this.spawnFx((shift ? FX_BANK2 : FX_BANK1)[i - 1]);
    // controller: the same toggles on the face buttons (pad-only so Space / Enter / C keep their keyboard meaning)
    if (input.device === 'pad') {
      if (input.pressed('confirm')) { this.spawnFx(PAD_FX[this.padFx]); this.padFx = (this.padFx + 1) % PAD_FX.length; }
      if (input.pressed('interact')) { const ks = Object.keys(CAMS); this.setCam(ks[(ks.indexOf(this.camName) + 1) % ks.length]); }
      if (input.pressed('companion')) { this.wIdx = (this.wIdx + 1) % WEATHERS.length; this.weather.set(WEATHERS[this.wIdx], 4); }
      if (input.pressed('cancel')) this.moving = !this.moving;
      if (input.pressed('map')) this.timeFlow = !this.timeFlow;
    }
    const look = input.axis2('look');
    this.yaw -= look.x * realDt * 2; this.pitch = clamp(this.pitch + look.y * realDt * 1.5, -0.4, 1.45);
    if (input.mouse.wheel) this.dist = clamp(this.dist * (1 + input.mouse.wheel * 0.1), 6, 220);
    this.sky.timeSpeed = this.timeFlow ? 0.25 : 0;
    // ---- the hull: sails a slow circle, rides the swell, leaves a wake
    this.sailT += dt;
    const targetSpeed = this.moving ? 8 : 0;
    this.speed = damp(this.speed, targetSpeed, 0.6, dt);
    this.heading += dt * 0.07 * (this.speed / 8);
    const fwd = this._f.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    this.hull.position.x += fwd.x * this.speed * dt; this.hull.position.z += fwd.z * this.speed * dt;
    this.ocean.hullPose(this.hull.position.x, this.hull.position.z, this.heading, this.hullL, this.hullB, this.hullPose);
    this.hull.position.y = damp(this.hull.position.y, this.hullPose.y, 6, dt);
    this.hull.rotation.set(0, 0, 0);
    this.hull.rotateY(this.heading);
    const pitch = damp((this.hull.userData.p as number) ?? 0, this.hullPose.pitch, 5, dt); this.hull.userData.p = pitch;
    this.hull.rotateX(-pitch);
    this.hull.rotateZ(this.hullPose.roll * 0.9 + Math.sin(this.sailT * 0.7) * 0.02);
    this._v.copy(this.hull.position); this._v.y = this.ocean.level;
    this.ocean.addWake(this._v, fwd, this.hullB, this.speed / 11, this.hullL);
    if (this.ship) {
      // the wind into the ship's frame (it blows toward ENV.uWind's direction)
      const w = ENV.uWind.value, c = Math.cos(this.heading), sn = Math.sin(this.heading);
      this._w.set(w.x * c - w.y * sn, w.x * sn + w.y * c);
      this.ship.setWind(this._w, Math.min(1, w.length() / 14));
      this.ship.update(dt, 1 - ENV.uDay.value);
    }
    // ---- camera orbit round the hull (or the island / the shore)
    const tg = this._t.copy(this.hull.position).setY(this.camName === 'under' ? -2 : this.hull.position.y + 3);
    const fixed = this.camName === 'island' || this.camName === 'shore' || this.camName === 'fx';
    if (this.camName === 'island') tg.set(20, 6, 10);
    if (this.camName === 'fx') tg.set(100, 2.5, 75);
    if (this.camName === 'shore') tg.copy(this.shorePoint());
    const cp = Math.cos(this.pitch), r = this.dist, yaw = this.yaw + (fixed ? 0 : this.heading);
    this.camera.position.set(tg.x + Math.sin(yaw) * cp * r, tg.y + Math.sin(this.pitch) * r, tg.z + Math.cos(yaw) * cp * r);
    if (this.camName !== 'under') this.camera.position.y = Math.max(this.camera.position.y, this.ocean.heightAt(this.camera.position.x, this.camera.position.z) + 0.6);
    this.camera.lookAt(tg);
    this.sky.setFocus(fixed ? tg : this.hull.position, fixed ? 70 : 36);
    // ---- the world
    this.weather.update(dt, this.camera);
    this.sky.update(dt, this.camera);
    this.ocean.update(dt, this.camera);
    const night = 1 - ENV.uDay.value;
    for (const m of this.islands) m.update(dt, night);
    fx.update(dt, this.camera);
    if (rnd.next() < dt * 0.6 && this.speed > 3) {
      const bow = this.hull.position.clone().addScaledVector(fwd, this.hullL * 0.48); bow.y = this.ocean.heightAt(bow.x, bow.z) + 0.2;
      fx.play('spray', bow, { dir: fwd, scale: 0.7 });
    }
    this.hud.textContent = `SEA LAB  ${this.sky.time.toFixed(1)}h  ${WEATHERS[this.wIdx]}  cam:${this.camName}  fps:${engine.fps.toFixed(0)}  refl:${this.ocean.reflections ? 'on' : 'off'}\n` +
      (input.device === 'pad' ? `LB/RB time  Y weather  B hull  X camera  View flow  A next fx  RS orbit`
        : `[ ] time  W weather  H hull  C camera  T flow  R reflections  1-9 fx (Shift: bank 2)  F fireball  N numbers  B drop floats`) + (ENV.underwater ? '\nUNDERWATER' : '');
  }
}

export default () => new SeaLab();
