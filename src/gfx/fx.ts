// FX: the realistic VFX system. One instanced sprite layer (procedurally painted, lit volumetric flipbooks: billowing
// smoke with real shading, black-body fire, water crowns and columns; cross-faded, soft, fogged, blooming where hot),
// instanced PBR debris that floats on the sea, a small pool of flash lights, projectiles with trails, and DOM damage
// numbers. Effects are recipes layered from those parts, sized and timed like the real thing.
//
//   fx.play('explosion', pos, { scale: 1.5 });            // one-shot (returns a handle; .stop() for timed ones)
//   const h = fx.emitter('fire', mesh, { offset });        // looping, follows an Object3D or a live Vector3
//   h.stop();
//   fx.damageNumber(pos, 42, 'crit');
//   fx.fireballSplit(from, to, (p, i) => hurt(p));         // big ball that splits into 5 near the target
//   update: fx.update(dt, camera) — or let it auto-step (it hooks engine.onUpdate if a frame passes without a call)
//
// Effects: splash_small splash_big spray ripple wake_foam muzzle_flash muzzle_smoke cannon_smoke explosion fire embers
// smoke sparks slash_arc impact dust wood_chips coins feathers leaves heal_motes rally_ring water_lance fireball flash
// shockwave bubbles rain_hit. Sprite atlas: src/gfx/fx/paint.ts. Sounds are the caller's job (audio.sfx).
import * as THREE from 'three';
import { engine } from '../core/engine';
import { ENV } from './sky';
import { Sprites, type SpOpts } from './fx/sprites';
import { Debris, type DebrisKind } from './fx/debris';
import { Numbers, type DamageKind } from './fx/numbers';
import { RAMP_NAMES, type FxRamp, type SpriteName } from './fx/paint';

export type { DamageKind } from './fx/numbers';
export type { FxRamp, SpriteName } from './fx/paint';
export type { SpOpts } from './fx/sprites';
export type { DebrisKind } from './fx/debris';

export type FxName = 'splash_small' | 'splash_big' | 'spray' | 'ripple' | 'wake_foam' | 'muzzle_flash' | 'muzzle_smoke'
  | 'cannon_smoke' | 'explosion' | 'fire' | 'embers' | 'smoke' | 'sparks' | 'slash_arc' | 'impact' | 'dust' | 'wood_chips'
  | 'coins' | 'feathers' | 'leaves' | 'heal_motes' | 'rally_ring' | 'water_lance' | 'fireball' | 'flash' | 'shockwave'
  | 'bubbles' | 'rain_hit';
export const FX_NAMES: FxName[] = ['splash_small', 'splash_big', 'spray', 'ripple', 'wake_foam', 'muzzle_flash', 'muzzle_smoke',
  'cannon_smoke', 'explosion', 'fire', 'embers', 'smoke', 'sparks', 'slash_arc', 'impact', 'dust', 'wood_chips', 'coins',
  'feathers', 'leaves', 'heal_motes', 'rally_ring', 'water_lance', 'fireball', 'flash', 'shockwave', 'bubbles', 'rain_hit'];

export interface FxOpts {
  /** size multiplier (1 = the natural size: a 4 m cannonball plume, a 4.5 m explosion) */
  scale?: number;
  /** facing / throw direction: muzzle, spray, slash, water_lance, wood_chips (world space, need not be unit) */
  dir?: THREE.Vector3;
  /** particle count multiplier (or exact count for coins) */
  count?: number;
  /** palette ramp override (smoke: 'soot' | 'steam', dust: 'sand' | 'wood', ...) */
  ramp?: FxRamp;
  /** target: fireball, water_lance */
  to?: THREE.Vector3;
  /** projectile / lance reached its target */
  onHit?: (p: THREE.Vector3, i: number) => void;
  /** water_lance reach (m) when no `to` */
  length?: number;
  /** seconds a looping effect runs when played (fire, embers, smoke, bubbles, heal_motes); default 2 */
  duration?: number;
  delay?: number;
  /** mirror (slash_arc) */
  flip?: boolean;
  /** no camera shake / screen flash */
  quiet?: boolean;
  /** throw debris (explosion: default true) */
  debris?: boolean;
  /** inherit a velocity (moving ship) */
  vel?: THREE.Vector3;
}
export interface FxHandle { stop(): void; readonly alive: boolean }
export interface FxEmitterOpts extends FxOpts {
  /** local offset (Object3D targets: in the object's space) */
  offset?: THREE.Vector3;
  /** spawn-rate multiplier (live-editable on the handle) */
  rate?: number;
}
export interface FxEmitter extends FxHandle { rate: number; readonly pos: THREE.Vector3 }

const DEAD: FxHandle = { stop() {}, alive: false };
const TAU = Math.PI * 2;
const rr = (a: number, b: number) => a + Math.random() * (b - a);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _right = new THREE.Vector3(), _camUp = new THREE.Vector3(), _camPos = new THREE.Vector3();

// ------------------------------------------------------------------------------------------------ flash lights
interface FxLight { l: THREE.PointLight; t: number; dur: number; i0: number; owner: object | null; flick: number }

// ------------------------------------------------------------------------------------------------ emitters + shots
class Emitter implements FxEmitter {
  alive = true; rate = 1; acc = 0; age = 0; dur = Infinity;
  readonly pos = new THREE.Vector3();
  light: FxLight | null = null;
  constructor(readonly name: FxName, readonly target: THREE.Object3D | THREE.Vector3, readonly o: FxEmitterOpts) { this.rate = o.rate ?? 1; }
  stop() { this.alive = false; }
  resolve() {
    const t = this.target as THREE.Object3D;
    if ((t as THREE.Object3D).isObject3D) {
      if (this.o.offset) this.pos.copy(this.o.offset); else this.pos.set(0, 0, 0);
      t.updateWorldMatrix(true, false); this.pos.applyMatrix4(t.matrixWorld);
      if (!t.parent && !(t as THREE.Scene).isScene) this.alive = false;
    } else { this.pos.copy(this.target as THREE.Vector3); if (this.o.offset) this.pos.add(this.o.offset); }
  }
}
class Shot implements FxHandle {
  alive = true; t = 0; trail = 0; light: FxLight | null = null;
  readonly p0 = new THREE.Vector3(); readonly p1 = new THREE.Vector3(); readonly p2 = new THREE.Vector3(); readonly pos = new THREE.Vector3();
  constructor(public dur: number, public size: number, public onHit: ((p: THREE.Vector3, i: number) => void) | undefined, public index: number,
    public split: number, public splitAt: number, public spread: number, public quiet: boolean) {}
  stop() { this.alive = false; }
  at(t: number, out: THREE.Vector3) { const u = 1 - t; return out.set(0, 0, 0).addScaledVector(this.p0, u * u).addScaledVector(this.p1, 2 * u * t).addScaledVector(this.p2, t * t); }
}
class Lance implements FxHandle {
  alive = true; t = 0; hit = false;
  readonly from = new THREE.Vector3(); readonly dir = new THREE.Vector3(); readonly end = new THREE.Vector3();
  constructor(public dur: number, public length: number, public size: number, public onHit: ((p: THREE.Vector3, i: number) => void) | undefined, public quiet: boolean) {}
  stop() { this.alive = false; }
}

// ------------------------------------------------------------------------------------------------ the system
export class FxSystem {
  readonly root = new THREE.Group();
  readonly sprites = new Sprites();
  readonly debris = new Debris();
  readonly numbers = new Numbers();
  /** custom ground height (decks, terrain); the sea is used where it is higher */
  ground: ((x: number, z: number) => number) | null = null;
  /** max flash lights (point lights live in the scene from the first frame; 0 disables) */
  readonly lightCount = 3;
  /** the camera of the last update */
  camera: THREE.Camera | null = null;
  time = 0;
  private lights: FxLight[] = [];
  private emitters: Emitter[] = [];
  private shots: Shot[] = [];
  private lances: Lance[] = [];
  private scene: THREE.Scene | null = null;
  private pinned = false;
  private manual = false;
  private hooked = false;

  constructor() {
    this.root.name = 'fx';
    this.root.add(this.sprites.mesh, this.debris.group);
    for (let i = 0; i < this.lightCount; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 20, 2);
      l.castShadow = false;
      this.root.add(l);
      this.lights.push({ l, t: 0, dur: 0, i0: 0, owner: null, flick: 0 });
    }
    const groundAt = (x: number, z: number) => this.groundAt(x, z);
    this.sprites.ground = groundAt;
    this.sprites.onLand = (x, y, z, size) => { if (Math.random() < 0.7) this.sprites.spawn('rainhit', x, y, z, { scale: 0.6 + size * 2.2 }); };
    this.debris.ground = (x, z) => (this.ground ? this.ground(x, z) : ENV.ocean ? -1e9 : 0);
    this.debris.water = (x, z) => (ENV.ocean ? ENV.ocean.heightAt(x, z) : -1e9);
    this.debris.onSplash = (x, y, z, s) => { _v.set(x, y, z); this.sprites.spawn('rainhit', x, y, z, { scale: 1.4 + s }); if (s > 0.8) this.sprites.spawn('splash', x, y, z, { scale: 0.35 * s }); };
  }

  /** ground under a point: the custom ground or the sea, whichever is higher (0 with neither) */
  groundAt(x: number, z: number) {
    const sea = ENV.ocean ? ENV.ocean.heightAt(x, z) : -1e9;
    const g = this.ground ? this.ground(x, z) : sea > -1e8 ? -1e9 : 0;
    return Math.max(sea, g);
  }
  /** is the sea the surface here (not a deck / terrain above it)? */
  onWater(x: number, y: number, z: number) {
    if (!ENV.ocean) return false;
    const sea = ENV.ocean.heightAt(x, z);
    if (this.ground && this.ground(x, z) > sea + 0.05) return false;
    return y < sea + 1.5;
  }

  /** Pin the fx layer to a scene (default: follows engine.scene). */
  attach(scene: THREE.Scene) { this.pinned = true; this.setScene(scene); }
  private setScene(s: THREE.Scene | null) {
    if (s === this.scene) return;
    this.clear();
    this.scene = s;
    if (s) s.add(this.root); else this.root.removeFromParent();
  }

  // ---------------------------------------------------------------------------------------------- public API
  /** Play an effect at a position. Looping effects (fire, embers, smoke, bubbles, heal_motes, wake_foam) run for
   *  opts.duration seconds; projectiles (fireball, water_lance) return a handle you can stop. */
  play(name: FxName, pos: THREE.Vector3, o: FxOpts = {}): FxHandle {
    this.hook();
    if (o.delay && o.delay > 0) { const p = pos.clone(), oo = { ...o, delay: 0 }; let h: FxHandle = DEAD; const tm = setTimeout(() => { h = this.play(name, p, oo); }, o.delay * 1000); return { stop() { clearTimeout(tm); h.stop(); }, get alive() { return h.alive; } }; }
    if (name === 'fireball') return o.to ? this.fireball(pos, o.to, o.onHit, o) : this.fireball(pos, _v3.copy(pos).addScaledVector(o.dir ?? _v2.set(0, 0, 1), o.length ?? 20), o.onHit, o);
    if (name === 'water_lance') return this.lance(pos, o);
    const R = RECIPES[name];
    if (!R) return DEAD;
    const s = o.scale ?? 1;
    if (R.burst) R.burst(this, pos, o, s);
    if (R.loop && !R.burst) {
      const e = new Emitter(name, pos.clone(), o); e.dur = o.duration ?? 2; this.startEmitter(e); return e;
    }
    return DEAD;
  }

  /** A looping effect that follows an Object3D (or reads a live Vector3 every frame) until .stop(). */
  emitter(name: FxName, target: THREE.Object3D | THREE.Vector3, o: FxEmitterOpts = {}): FxEmitter {
    this.hook();
    const e = new Emitter(name, target, o);
    this.startEmitter(e);
    return e;
  }

  /** Pop a damage number over a world position. */
  damageNumber(pos: THREE.Vector3, value: number | string, kind: DamageKind = 'dmg') {
    this.hook();
    this.numbers.spawn(pos, value, kind, this.time);
  }

  /** A fireball arcing from -> to, trailing flame, smoke and embers; explodes on arrival. */
  fireball(from: THREE.Vector3, to: THREE.Vector3, onHit?: (p: THREE.Vector3, i: number) => void, o: FxOpts & { speed?: number; arc?: number } = {}): FxHandle {
    this.hook();
    const s = o.scale ?? 1, d = from.distanceTo(to), sp = o.speed ?? 22;
    const sh = new Shot(Math.max(0.25, d / sp), 1.6 * s, onHit, 0, 0, 1, 0, !!o.quiet);
    sh.p0.copy(from); sh.p2.copy(to); sh.p1.copy(from).lerp(to, 0.5).addScaledVector(_up, o.arc ?? d * 0.22 + 1);
    sh.light = this.grabLight(sh, 0xff8a30, 18 * s, 14);
    this.shots.push(sh);
    return sh;
  }

  /** The Big Belch: one huge fireball arcs toward the target and, near it, splits into `count` (5) smaller ones that
   *  rain round it (one dead centre). onHit(p, i) fires for each landing. */
  fireballSplit(from: THREE.Vector3, to: THREE.Vector3, onHit?: (p: THREE.Vector3, i: number) => void, o: FxOpts & { speed?: number; arc?: number; spread?: number; splitAt?: number } = {}): FxHandle {
    this.hook();
    const s = o.scale ?? 1, d = from.distanceTo(to), sp = o.speed ?? 18;
    const sh = new Shot(Math.max(0.4, d / sp), 2.8 * s, onHit, 0, o.count ?? 5, o.splitAt ?? 0.66, o.spread ?? 3.6 * s, !!o.quiet);
    sh.p0.copy(from); sh.p2.copy(to); sh.p1.copy(from).lerp(to, 0.5).addScaledVector(_up, o.arc ?? d * 0.3 + 2);
    sh.light = this.grabLight(sh, 0xff8a30, 40 * s, 22);
    this.shots.push(sh);
    return sh;
  }

  /** Low level: one flipbook sprite (see fx/paint.ts for names, fx/sprites.ts for options). */
  sprite(name: SpriteName, pos: THREE.Vector3, o?: SpOpts) { this.hook(); return this.sprites.spawn(name, pos.x, pos.y, pos.z, o); }
  /** Low level: throw 3D debris. */
  throwDebris(kind: DebrisKind, pos: THREE.Vector3, n: number, o: { speed?: number; up?: number; scale?: number; dir?: THREE.Vector3; life?: number } = {}) {
    this.hook();
    const sp = o.speed ?? 3, up = o.up ?? 5;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, r = sp * (0.35 + Math.random() * 0.8);
      let vx = Math.cos(a) * r, vz = Math.sin(a) * r;
      if (o.dir) { vx += o.dir.x * sp * 0.8; vz += o.dir.z * sp * 0.8; }
      this.debris.spawn(kind, pos.x + Math.cos(a) * 0.2, pos.y, pos.z + Math.sin(a) * 0.2, vx, up * (0.55 + Math.random() * 0.7), vz, o.scale ?? 1, o.life ?? 7);
    }
  }
  /** A short point-light flash (muzzle, explosion, spell). */
  flashLight(pos: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, dur: number, range = 20) {
    const L = this.pickLight();
    if (!L) return;
    L.owner = null; L.t = 0; L.dur = dur; L.i0 = intensity; L.flick = 0;
    L.l.color.set(color); L.l.distance = range; L.l.position.copy(pos); L.l.intensity = intensity;
  }
  /** Remove everything live (mode change). */
  clear() {
    this.sprites.clear(); this.debris.clear(); this.numbers.clear();
    for (const e of this.emitters) e.alive = false;
    for (const s of this.shots) s.alive = false;
    for (const l of this.lances) l.alive = false;
    this.emitters.length = 0; this.shots.length = 0; this.lances.length = 0;
    for (const L of this.lights) { L.owner = null; L.dur = 0; L.l.intensity = 0; }
  }
  /** live counts (debug HUD) */
  get stats() { return { sprites: this.sprites.n, debris: this.debris.count, emitters: this.emitters.length, shots: this.shots.length + this.lances.length }; }

  /** Step everything. Call once a frame from the mode (after the ocean/sky update); if a frame passes without a call,
   *  fx steps itself from engine.onUpdate with engine.camera. */
  update(dt: number, camera?: THREE.Camera) {
    this.manual = true;
    this.step(dt, camera ?? engine.camera ?? null);
  }

  private hook() {
    if (this.hooked) return;
    this.hooked = true;
    engine.onUpdate((dt) => { if (!this.manual) this.step(dt, engine.camera ?? null); this.manual = false; });
  }

  private step(dt: number, camera: THREE.Camera | null) {
    this.time += dt;
    this.camera = camera;
    if (!this.pinned) this.setScene(engine.scene ?? null);
    if (camera) { camera.getWorldPosition(_camPos); }
    // (sprites are lit in their shader straight from the sky's key / ambient uniforms)
    this.debris.wind.copy(ENV.uWind.value);
    // emitters
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      e.age += dt;
      if (e.age > e.dur) e.alive = false;
      if (e.alive) e.resolve();
      if (!e.alive) { if (e.light) { e.light.owner = null; e.light.dur = 0.25; e.light.t = 0; e.light.i0 = e.light.l.intensity; } this.emitters.splice(i, 1); continue; }
      const R = RECIPES[e.name], s = e.o.scale ?? 1;
      if (!R?.loop) { e.alive = false; continue; }
      e.acc += dt * R.loop.rate * e.rate * Math.max(0.3, s);
      let n = 0;
      while (e.acc >= 1 && n < 12) { e.acc -= 1; n++; R.loop.spawn(this, e.pos, e.o, s); }
      if (R.loop.light) {
        if (!e.light || e.light.owner !== e) e.light = this.grabLight(e, R.loop.light[0], R.loop.light[1] * s, R.loop.light[2] * Math.sqrt(s), true);
        if (e.light && e.light.owner === e) {
          e.light.l.position.copy(e.pos).y += 0.8 * s;
          e.light.l.intensity = R.loop.light[1] * s * e.rate * (0.75 + 0.25 * Math.sin(this.time * 17 + i) * Math.sin(this.time * 7.3));
        }
      }
    }
    this.stepShots(dt);
    this.stepLances(dt);
    // lights
    for (const Lt of this.lights) {
      if (Lt.owner) continue;
      if (Lt.dur > 0) { Lt.t += dt; const q = 1 - Lt.t / Lt.dur; Lt.l.intensity = q > 0 ? Lt.i0 * q * q : 0; if (q <= 0) Lt.dur = 0; }
      else Lt.l.intensity = 0;
    }
    this.sprites.update(dt);
    this.debris.update(dt);
    this.numbers.update(dt, camera);
  }

  // ---------------------------------------------------------------------------------------------- lights
  private pickLight(): FxLight | null {
    let best: FxLight | null = null, bv = Infinity;
    for (const L of this.lights) {
      if (L.owner) continue;
      const v = L.dur > 0 ? L.i0 * (1 - L.t / L.dur) : -1;
      if (v < bv) { bv = v; best = L; }
    }
    return best;
  }
  private grabLight(owner: object, color: THREE.ColorRepresentation, intensity: number, range: number, onlyFree = false): FxLight | null {
    let L = this.pickLight();
    if (!L) return null;
    if (onlyFree && L.dur > 0) return null;
    L.owner = owner; L.dur = 0; L.t = 0; L.i0 = intensity;
    L.l.color.set(color); L.l.distance = range; L.l.intensity = intensity;
    return L;
  }
  private releaseLight(owner: object) { for (const L of this.lights) if (L.owner === owner) { L.owner = null; L.dur = 0.2; L.t = 0; L.i0 = L.l.intensity; } }

  private startEmitter(e: Emitter) { e.resolve(); this.emitters.push(e); const R = RECIPES[e.name]; if (R?.loop?.start) R.loop.start(this, e.pos, e.o, e.o.scale ?? 1); }

  // ---------------------------------------------------------------------------------------------- projectiles
  private stepShots(dt: number) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const sh = this.shots[i];
      if (!sh.alive) { this.releaseLight(sh); this.shots.splice(i, 1); continue; }
      sh.t = Math.min(1, sh.t + dt / sh.dur);
      const tEnd = sh.split ? sh.splitAt : 1;
      sh.at(Math.min(sh.t, tEnd), sh.pos);
      const p = sh.pos, s = sh.size;
      // the core: one flipbook sprite re-spawned each frame in phase
      this.sprites.spawn('orb', p.x, p.y, p.z, { scale: s, loop: Math.max(dt * 1.05, 0.02), phase: this.time });
      // the trail: flame puffs, then smoke, embers flung off
      sh.trail += dt * (28 + s * 6);
      while (sh.trail >= 1) {
        sh.trail -= 1;
        const j = s * 0.25;
        this.sprites.spawn('flame', p.x + rr(-j, j), p.y + rr(-j, j), p.z + rr(-j, j), { scale: s * rr(0.45, 0.75), loop: rr(0.18, 0.32), grow: 0.3, vy: rr(0.5, 1.5), fade: 0.4, phase: Math.random() });
        if (Math.random() < 0.35) this.sprites.spawn('smoke', p.x, p.y, p.z, { scale: s * rr(0.4, 0.7), ramp: 'soot', speed: rr(0.9, 1.3), vy: 0.8, fade: 0.5, delay: 0.08 });
        if (Math.random() < 0.5) this.sprites.spawn('ember', p.x, p.y, p.z, { vx: rr(-2, 2), vy: rr(0, 2.5), vz: rr(-2, 2), grav: 2, drag: 1.2, loop: rr(0.3, 0.7), fade: 0.5, scale: rr(0.8, 1.6), mode: 2 });
      }
      if (sh.light) sh.light.l.position.copy(p);
      if (sh.t >= tEnd) {
        if (sh.split) this.splitShot(sh);
        else this.boom(sh.pos, sh.size / 1.6, sh.onHit, sh.index, sh.quiet);
        this.releaseLight(sh);
        sh.alive = false;
        this.shots.splice(i, 1);
      }
    }
  }
  private splitShot(sh: Shot) {
    const p = sh.pos, s = sh.size / 2.8;
    this.sprites.spawn('star', p.x, p.y, p.z, { scale: 2.2 * s });
    this.sprites.spawn('poof', p.x, p.y, p.z, { scale: 1.3 * s, ramp: 'fire', emit: 1.6, speed: 1.4 });
    for (let k = 0; k < 10; k++) this.sprites.spawn('ember', p.x, p.y, p.z, { vx: rr(-6, 6), vy: rr(-2, 5), vz: rr(-6, 6), grav: 4, drag: 1, loop: rr(0.3, 0.6), fade: 0.4, scale: 1.4, mode: 2 });
    this.flashLight(p, 0xffb060, 60 * s, 0.25, 26);
    const n = sh.split, base = Math.random() * TAU;
    for (let k = 0; k < n; k++) {
      const c = new Shot(rr(0.32, 0.5) * (1 + sh.spread * 0.03), 1.35 * s, sh.onHit, k, 0, 1, 0, sh.quiet);
      c.p0.copy(p);
      if (k === 0) c.p2.copy(sh.p2);
      else { const a = base + ((k - 1) / Math.max(1, n - 1)) * TAU + rr(-0.3, 0.3), r = sh.spread * rr(0.8, 1.15); c.p2.set(sh.p2.x + Math.cos(a) * r, sh.p2.y, sh.p2.z + Math.sin(a) * r); if (ENV.ocean && this.onWater(c.p2.x, sh.p2.y, c.p2.z)) c.p2.y = ENV.ocean.heightAt(c.p2.x, c.p2.z); }
      c.p1.copy(c.p0).lerp(c.p2, 0.5).addScaledVector(_up, 1.2 + c.p0.distanceTo(c.p2) * 0.12);
      if (k < 2) c.light = this.grabLight(c, 0xff8a30, 16 * s, 12);
      this.shots.push(c);
    }
  }
  /** a fireball landing: explosion (or a hissing splash on the sea) + the caller's hit */
  private boom(p: THREE.Vector3, s: number, onHit: ((p: THREE.Vector3, i: number) => void) | undefined, i: number, quiet: boolean) {
    const wet = this.onWater(p.x, p.y, p.z);
    this.play('explosion', p, { scale: 0.8 * s, quiet, debris: !wet });
    if (wet) { this.play('splash_big', p, { scale: 0.55 * s }); for (let k = 0; k < 3; k++) this.sprites.spawn('smoke', p.x + rr(-1, 1) * s, p.y + 0.3, p.z + rr(-1, 1) * s, { ramp: 'steam', scale: 1.6 * s, vy: 1.6, delay: 0.25 + k * 0.1, speed: 0.6, grow: 1.3, fade: 0.3 }); }
    if (onHit) onHit(p.clone(), i);
  }

  private lance(pos: THREE.Vector3, o: FxOpts): FxHandle {
    const s = o.scale ?? 1;
    const L = new Lance(0.5, 10, s, o.onHit, !!o.quiet);
    L.from.copy(pos);
    if (o.to) { L.dir.copy(o.to).sub(pos); L.length = L.dir.length(); L.dir.normalize(); }
    else { L.dir.copy(o.dir ?? _v.set(0, 0, 1)).normalize(); L.length = o.length ?? 12 * s; }
    L.end.copy(L.from).addScaledVector(L.dir, L.length);
    this.lances.push(L);
    return L;
  }
  private stepLances(dt: number) {
    for (let i = this.lances.length - 1; i >= 0; i--) {
      const L = this.lances[i];
      if (!L.alive) { this.lances.splice(i, 1); continue; }
      L.t += dt;
      const speed = 26, s = L.size, life = L.length / speed;
      if (L.t < L.dur) {
        // the jet: big stretched beads in a tight line, flecks and mist peeling off
        const n = Math.max(1, Math.round(dt * 70));
        for (let k = 0; k < n; k++) {
          const j = 0.12 * s, f = rr(0.97, 1.03);
          this.sprites.spawn('drop', L.from.x + rr(-j, j), L.from.y + rr(-j, j), L.from.z + rr(-j, j), { vx: L.dir.x * speed * f, vy: L.dir.y * speed * f + 0.6, vz: L.dir.z * speed * f, grav: 2.5, loop: life, mode: 2, scale: s * rr(2.6, 3.6), ramp: 'foam' });
          if (Math.random() < 0.5) this.sprites.spawn('dot', L.from.x, L.from.y, L.from.z, { vx: L.dir.x * speed * 0.8 + rr(-2, 2), vy: L.dir.y * speed * 0.8 + rr(0, 2.5), vz: L.dir.z * speed * 0.8 + rr(-2, 2), grav: 9.8, loop: life * 1.2, scale: rr(1.5, 2.5), land: 1 });
        }
        if (Math.random() < dt * 14) { _v.copy(L.from).addScaledVector(L.dir, rr(0.5, L.length * 0.7)); this.sprites.spawn('dust', _v.x, _v.y - 0.2, _v.z, { ramp: 'foam', scale: s * rr(0.8, 1.3), vy: 0.6, fade: 0.5, speed: 1.3 }); }
      }
      if (!L.hit && L.t >= life) {
        L.hit = true;
        const wet = this.onWater(L.end.x, L.end.y, L.end.z);
        if (wet && ENV.ocean) L.end.y = ENV.ocean.heightAt(L.end.x, L.end.z);
        this.play(wet ? 'splash_big' : 'splash_small', L.end, { scale: wet ? 0.6 * s : 1.6 * s, quiet: L.quiet });
        L.onHit?.(L.end.clone(), 0);
      }
      if (L.hit && L.t > L.dur + life) { this.play('splash_small', L.end, { scale: 1.2 * s }); L.alive = false; }
    }
  }

  // ---------------------------------------------------------------------------------------------- helpers for recipes
  /** screen-plane angle of a world direction (for sprites drawn pointing +x) */
  screenAngle(dir: THREE.Vector3) {
    const c = this.camera;
    if (!c) return Math.atan2(dir.y, Math.hypot(dir.x, dir.z));
    c.updateMatrixWorld();
    _right.setFromMatrixColumn(c.matrixWorld, 0); _camUp.setFromMatrixColumn(c.matrixWorld, 1);
    return Math.atan2(dir.dot(_camUp), dir.dot(_right));
  }
  /** 0..1 how close a point is to the camera (shake falloff) */
  near(p: THREE.Vector3, range: number) { return this.camera ? Math.max(0, 1 - p.distanceTo(_camPos) / range) : 0.5; }
  /** water beads thrown up and out (they splash where they land) */
  drops(p: THREE.Vector3, n: number, speed: number, up: number, scale = 1, ramp: FxRamp = 'water', dir?: THREE.Vector3) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * TAU, r = speed * (0.35 + Math.random() * 0.8);
      let vx = Math.cos(a) * r, vz = Math.sin(a) * r;
      if (dir) { vx += dir.x; vz += dir.z; }
      this.sprites.spawn('drop', p.x + Math.cos(a) * 0.1, p.y + 0.1, p.z + Math.sin(a) * 0.1, { vx, vy: up * (0.55 + Math.random() * 0.7), vz, grav: 9.8, mode: 2, scale: scale * rr(0.7, 1.3), ramp, land: 2, loop: 4 });
    }
  }
}

// ------------------------------------------------------------------------------------------------ the recipes
interface Recipe {
  burst?(fx: FxSystem, p: THREE.Vector3, o: FxOpts, s: number): void;
  loop?: { rate: number; spawn(fx: FxSystem, p: THREE.Vector3, o: FxOpts, s: number): void; start?(fx: FxSystem, p: THREE.Vector3, o: FxOpts, s: number): void; light?: [number, number, number] };
}
const sp = (fx: FxSystem, n: SpriteName, x: number, y: number, z: number, o?: SpOpts) => fx.sprites.spawn(n, x, y, z, o);
const windX = (k: number) => ENV.uWind.value.x * k, windZ = (k: number) => ENV.uWind.value.y * k;
function surf(fx: FxSystem, p: THREE.Vector3) { return fx.onWater(p.x, p.y, p.z) && ENV.ocean ? ENV.ocean.heightAt(p.x, p.z) : p.y; }

const RECIPES: Record<FxName, Recipe> = {
  splash_small: {
    burst(fx, p, o, s) {
      const y = surf(fx, p);
      sp(fx, 'splash', p.x, y, p.z, { scale: s, ramp: o.ramp ?? 'foam', flip: Math.random() < 0.5 });
      fx.drops(_v.set(p.x, y, p.z), Math.round(6 * s * (o.count ?? 1)), 1.6 * s, 3.4 * Math.sqrt(s), 0.9 + s * 0.2, 'water');
      for (let k = 0; k < 4; k++) sp(fx, 'dot', p.x, y + 0.2, p.z, { vx: rr(-2, 2) * s, vy: rr(2, 4) * s, vz: rr(-2, 2) * s, grav: 9.8, land: 1, loop: 2, scale: rr(1, 1.8) });
      if (fx.onWater(p.x, y, p.z)) ENV.ocean?.splash?.(_v.set(p.x, y, p.z), 0.7 * s);
    },
  },
  splash_big: {
    burst(fx, p, o, s) {
      const y = surf(fx, p), fl = Math.random() < 0.5;
      sp(fx, 'column', p.x, y, p.z, { scale: 1.5 * s, ramp: o.ramp ?? 'foam', flip: fl, speed: 0.6 });
      sp(fx, 'column', p.x + rr(-0.4, 0.4) * s, y, p.z + rr(-0.4, 0.4) * s, { scale: 1.05 * s, ramp: o.ramp ?? 'foam', flip: !fl, speed: 0.75, delay: 0.05 });
      sp(fx, 'splash', p.x - 1.3 * s, y, p.z, { scale: 2.2 * s, delay: 0.04, flip: true, speed: 0.75 });
      sp(fx, 'splash', p.x + 1.3 * s, y, p.z, { scale: 2 * s, delay: 0.07, speed: 0.8 });
      fx.drops(_v.set(p.x, y + 0.5 * s, p.z), Math.round(34 * s * (o.count ?? 1)), 3.6 * s, 11 * Math.sqrt(s), 0.9 + s * 0.3, 'foam');
      for (let k = 0; k < 14; k++) sp(fx, 'dot', p.x, y + 1, p.z, { vx: rr(-4, 4) * s, vy: rr(5, 12) * s, vz: rr(-4, 4) * s, grav: 9.8, land: 1, loop: 3, scale: rr(1.5, 3) });
      // spray mist hanging where the column stood, drifting downwind as it settles
      for (let k = 0; k < 6; k++) sp(fx, 'dust', p.x + rr(-1.4, 1.4) * s, y + rr(0.6, 4.5) * s, p.z + rr(-1.4, 1.4) * s, { ramp: 'foam', scale: 2.8 * s * rr(0.8, 1.2), delay: 0.45 + k * 0.1, vy: rr(-0.6, 0.1), vx: windX(0.2), vz: windZ(0.2), fade: 0.6, grow: 1.9, speed: rr(0.26, 0.34), alpha: 0.5 });
      if (fx.onWater(p.x, y, p.z)) {
        sp(fx, 'foam', p.x, y, p.z, { scale: 2.3 * s, ride: true, delay: 0.5, rot: Math.random() * TAU, speed: 0.35, fade: 0.4, grow: 1.6 });
        ENV.ocean?.splash?.(_v.set(p.x, y, p.z), 2 * s);
      }
      if (!o.quiet) engine.shake(0.12 * s * fx.near(p, 50), 5);
    },
  },
  spray: {
    burst(fx, p, o, s) {
      const d = _v2.copy(o.dir ?? _v3.set(0, 0, 1)); d.y = 0; d.normalize();
      const side = _v3.set(-d.z, 0, d.x);
      const n = Math.round(10 * s * (o.count ?? 1));
      for (let k = 0; k < n; k++) {
        const f = rr(1, 3.4) * s, sd = rr(-2.2, 2.2) * s;
        sp(fx, 'drop', p.x, p.y, p.z, { vx: d.x * f + side.x * sd + (o.vel?.x ?? 0), vy: rr(2.4, 5.2) * Math.sqrt(s), vz: d.z * f + side.z * sd + (o.vel?.z ?? 0), grav: 9.8, mode: 2, land: 2, loop: 3, scale: rr(0.8, 1.5) * (0.8 + s * 0.3), ramp: 'foam' });
      }
      for (let k = 0; k < 5; k++) sp(fx, 'dot', p.x, p.y, p.z, { vx: d.x * rr(1, 4) + rr(-1, 1), vy: rr(2, 5), vz: d.z * rr(1, 4) + rr(-1, 1), grav: 9.8, land: 1, loop: 2, scale: rr(1.2, 2.2) });
      sp(fx, 'dust', p.x, p.y + 0.2, p.z, { ramp: 'foam', scale: 1.5 * s, vx: d.x * 1.5 + windX(0.12), vy: 0.8, vz: d.z * 1.5 + windZ(0.12), drag: 1, fade: 0.5, grow: 1.5, speed: 1.1 });
    },
  },
  ripple: {
    burst(fx, p, _o, s) {
      const y = surf(fx, p);
      if (fx.onWater(p.x, y, p.z) && ENV.ocean?.splash) { ENV.ocean.splash(_v.set(p.x, y, p.z), 0.6 * s); sp(fx, 'rainhit', p.x, y, p.z, { scale: 1.6 * s }); }
      else sp(fx, 'ripple', p.x, y + 0.03, p.z, { scale: s, ride: true, rot: Math.random() * TAU });
    },
  },
  wake_foam: {
    burst(fx, p, o, s) {
      const y = surf(fx, p);
      sp(fx, 'foam', p.x + rr(-0.5, 0.5) * s, y, p.z + rr(-0.5, 0.5) * s, { scale: s * rr(0.9, 1.4), ride: true, rot: Math.random() * TAU, speed: rr(0.5, 0.8), fade: 0.3 });
      if (o.dir && ENV.ocean?.addWake) ENV.ocean.addWake(_v.set(p.x, y, p.z), o.dir, 2 * s, 0.6, undefined, false);
    },
    loop: { rate: 8, spawn(fx, p, o, s) { const y = surf(fx, p); sp(fx, 'foam', p.x + rr(-0.6, 0.6) * s, y, p.z + rr(-0.6, 0.6) * s, { scale: s * rr(0.7, 1.2), ride: true, rot: Math.random() * TAU, speed: rr(0.45, 0.7), fade: 0.3 }); void o; } },
  },
  muzzle_flash: {
    burst(fx, p, o, s) {
      const d = o.dir ?? _v2.set(1, 0, 0);
      const a = fx.screenAngle(d);
      sp(fx, 'muzzle', p.x, p.y, p.z, { scale: s, rot: a });
      sp(fx, 'star', p.x, p.y, p.z, { scale: 0.55 * s, alpha: 0.7 });
      const dl = d.length() || 1;
      for (let k = 0; k < 8; k++) { const f = rr(6, 14) * s; sp(fx, 'ember', p.x, p.y, p.z, { vx: (d.x / dl) * f + rr(-2, 2), vy: (d.y / dl) * f + rr(-1, 2.5), vz: (d.z / dl) * f + rr(-2, 2), grav: 5, drag: 2.2, mode: 2, loop: rr(0.15, 0.4), fade: 0.4, scale: rr(1.2, 2) }); }
      fx.flashLight(p, 0xffb050, 45 * s, 0.14, 16 * Math.sqrt(s));
      if (!o.quiet) engine.shake(0.05 * s * fx.near(p, 30), 10);
    },
  },
  muzzle_smoke: {
    burst(fx, p, o, s) {
      const d = _v2.copy(o.dir ?? _v3.set(1, 0, 0)).normalize();
      for (let k = 0; k < 5; k++) {
        const f = (4.5 - k * 0.7) * s;
        sp(fx, k % 2 ? 'smoke' : 'poof', p.x + d.x * k * 0.5 * s, p.y + d.y * k * 0.5 * s, p.z + d.z * k * 0.5 * s, { scale: s * (k % 2 ? 1.3 : 0.65) * (0.8 + k * 0.15), ramp: o.ramp ?? 'smoke', vx: d.x * f + windX(0.1), vy: d.y * f + 0.4, vz: d.z * f + windZ(0.1), drag: 1.6, delay: 0.03 + k * 0.035, fade: 0.4, grow: 2.1, speed: rr(0.3, 0.38) });
      }
    },
  },
  cannon_smoke: {
    burst(fx, p, o, s) {
      const r = o.ramp ?? 'smoke', d = _v2.set(0, 0, 0);
      if (o.dir) { d.copy(o.dir); d.y = 0; if (d.lengthSq() > 1e-6) d.normalize(); }
      sp(fx, 'poof', p.x, p.y, p.z, { scale: 1.6 * s, ramp: r, grow: 1.9, speed: 0.3, fade: 0.4, vx: d.x * 3 * s + windX(0.12), vy: 0.35, vz: d.z * 3 * s + windZ(0.12), drag: 0.9 });
      for (let k = 0; k < 7; k++) {
        const f = rr(0.8, 4.5) * s;
        sp(fx, 'smoke', p.x + d.x * k * 0.5 * s + rr(-0.7, 0.7) * s, p.y + rr(-0.4, 0.5) * s, p.z + d.z * k * 0.5 * s + rr(-0.7, 0.7) * s, { scale: s * rr(1.7, 2.5), ramp: r, vx: d.x * f + windX(0.15), vy: rr(0.15, 0.55), vz: d.z * f + windZ(0.15), drag: 0.7, delay: 0.04 + k * 0.06, speed: rr(0.16, 0.22), fade: 0.45, grow: rr(2, 2.6), flip: Math.random() < 0.5 });
      }
    },
  },
  explosion: {
    burst(fx, p, o, s) {
      sp(fx, 'star', p.x, p.y, p.z, { scale: 2.6 * s });
      // the smoke goes in first (drawn under the fire), rolling up off the fireball into a column that hangs and drifts
      for (let k = 0; k < 3; k++) sp(fx, 'poof', p.x + rr(-1, 1) * s, p.y + rr(1.2, 2.2) * s, p.z + rr(-1, 1) * s, { scale: 1.8 * s * rr(0.85, 1.15), ramp: 'soot', delay: 0.3 + k * 0.07, speed: 0.32, grow: 1.8, vy: 1.2, drag: 0.4, vx: windX(0.1), vz: windZ(0.1), fade: 0.4 });
      for (let k = 0; k < 6; k++) sp(fx, 'smoke', p.x + rr(-1.2, 1.2) * s, p.y + rr(1.4, 3) * s, p.z + rr(-1.2, 1.2) * s, { scale: 2.6 * s * rr(0.8, 1.2), ramp: 'soot', delay: 0.42 + k * 0.1, speed: rr(0.17, 0.22), grow: rr(2, 2.5), vy: rr(1.6, 2.8), drag: 0.35, vx: windX(0.15), vz: windZ(0.15), fade: 0.45, flip: Math.random() < 0.5 });
      for (let k = 0; k < 3; k++) sp(fx, 'smoke', p.x + rr(-0.8, 0.8) * s, p.y + rr(0.3, 1) * s, p.z + rr(-0.8, 0.8) * s, { scale: 2.2 * s * rr(0.85, 1.15), ramp: 'soot', delay: 0.6 + k * 0.15, speed: rr(0.2, 0.26), grow: 2.2, vy: rr(0.5, 1), drag: 0.3, vx: windX(0.15), vz: windZ(0.15), fade: 0.5, flip: Math.random() < 0.5 });
      sp(fx, 'blast', p.x, p.y, p.z, { scale: 1.25 * s, flip: Math.random() < 0.5, speed: 0.85 });
      sp(fx, 'blast', p.x + rr(-0.6, 0.6) * s, p.y + 0.9 * s, p.z + rr(-0.6, 0.6) * s, { scale: 0.75 * s, delay: 0.08, speed: 1, flip: true });
      for (let k = 0; k < Math.round(22 * s * (o.count ?? 1)); k++) {
        const a = Math.random() * TAU, e = rr(-0.2, 1), f = rr(7, 16) * Math.sqrt(s), c = Math.sqrt(1 - e * e);
        sp(fx, 'ember', p.x, p.y, p.z, { vx: Math.cos(a) * c * f, vy: e * f + 2, vz: Math.sin(a) * c * f, grav: 7, drag: 0.9, mode: 2, loop: rr(0.4, 1.2), fade: 0.35, scale: rr(1.4, 2.6) });
      }
      sp(fx, 'spark', p.x, p.y, p.z, { scale: 2.4 * s });
      if (o.debris !== false) { fx.throwDebris('chip', p, Math.round(10 * s), { speed: 5 * s, up: 7 * Math.sqrt(s), scale: 1.2 }); fx.throwDebris('plank', p, Math.max(1, Math.round(2 * s)), { speed: 4 * s, up: 6 * Math.sqrt(s) }); }
      const y = surf(fx, p);
      if (fx.onWater(p.x, p.y, p.z) && p.y - y < 2.5 * s) ENV.ocean?.splash?.(_v.set(p.x, y, p.z), 2.4 * s);
      else if (p.y - fx.groundAt(p.x, p.z) < 1.5 * s) sp(fx, 'shock', p.x, fx.groundAt(p.x, p.z) + 0.05, p.z, { scale: 0.9 * s, ramp: 'soot', speed: 1.2 });
      fx.flashLight(_v.copy(p).setY(p.y + 1.2 * s), 0xff9a40, 140 * s, 0.55, 34 * Math.sqrt(s));
      if (!o.quiet) { const nk = fx.near(p, 70); engine.shake(0.45 * s * nk, 3.5); if (nk > 0.4) engine.flash(0xfff0c8, 0.18 * nk, 8); }
    },
  },
  fire: {
    loop: {
      rate: 16, light: [0xff8030, 26, 12],
      spawn(fx, p, o, s) {
        const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.45 * s;
        sp(fx, 'flame', p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r, { scale: s * rr(0.7, 1.25), vy: rr(0.4, 1.4) * s, vx: windX(0.04), vz: windZ(0.04), loop: rr(0.35, 0.7), grow: 0.45, fade: 0.3, phase: Math.random(), flip: Math.random() < 0.5 });
        if (Math.random() < 0.3) sp(fx, 'ember', p.x + rr(-0.3, 0.3) * s, p.y + 0.6 * s, p.z + rr(-0.3, 0.3) * s, { vx: windX(0.12) + rr(-0.5, 0.5), vy: rr(1.5, 3.2), vz: windZ(0.12) + rr(-0.5, 0.5), grav: -0.3, wobble: 0.8, loop: rr(0.9, 1.8), fade: 0.5, scale: rr(1, 1.6) });
        // smoke peels off the flame tips: slow at first, buoyancy carries it up and the wind leans the column
        if (Math.random() < 0.34) sp(fx, 'smoke', p.x + rr(-0.2, 0.2) * s, p.y + 0.85 * s, p.z + rr(-0.2, 0.2) * s, { scale: s * rr(0.9, 1.3), ramp: o.ramp ?? 'soot', vy: rr(0.5, 0.9), grav: -0.7, drag: 0.25, vx: windX(0.14), vz: windZ(0.14), speed: rr(0.28, 0.36), fade: 0.45, grow: 2.6, flip: Math.random() < 0.5 });
      },
    },
  },
  embers: {
    loop: {
      rate: 12,
      spawn(fx, p, _o, s) { sp(fx, 'ember', p.x + rr(-0.5, 0.5) * s, p.y + rr(0, 0.4) * s, p.z + rr(-0.5, 0.5) * s, { vx: windX(0.1) + rr(-0.6, 0.6), vy: rr(1.2, 3), vz: windZ(0.1) + rr(-0.6, 0.6), grav: -0.2, wobble: 0.9, loop: rr(1, 2.2), fade: 0.5, scale: rr(1, 1.8) }); },
    },
    burst(fx, p, o, s) { for (let k = 0; k < Math.round(16 * s * (o.count ?? 1)); k++) RECIPES.embers.loop!.spawn(fx, p, o, s); },
  },
  smoke: {
    loop: {
      rate: 4,
      spawn(fx, p, o, s) { sp(fx, 'smoke', p.x + rr(-0.3, 0.3) * s, p.y, p.z + rr(-0.3, 0.3) * s, { scale: s * rr(1.1, 1.6), ramp: o.ramp ?? 'smoke', vy: rr(0.6, 1.2), vx: windX(0.14), vz: windZ(0.14), speed: rr(0.26, 0.34), fade: 0.45, grow: 2.1, flip: Math.random() < 0.5 }); },
    },
    burst(fx, p, o, s) { for (let k = 0; k < 3; k++) RECIPES.smoke.loop!.spawn(fx, p, o, s); },
  },
  sparks: {
    burst(fx, p, o, s) {
      sp(fx, 'spark', p.x, p.y, p.z, { scale: s * 1.3, ramp: o.ramp });
      for (let k = 0; k < Math.round(12 * s * (o.count ?? 1)); k++) {
        const a = Math.random() * TAU, e = rr(-0.1, 1), f = rr(4, 9) * s, c = Math.sqrt(1 - e * e);
        sp(fx, 'ember', p.x, p.y, p.z, { vx: Math.cos(a) * c * f, vy: e * f, vz: Math.sin(a) * c * f, grav: 12, drag: 0.6, mode: 2, loop: rr(0.25, 0.6), fade: 0.3, scale: rr(1.2, 2), ramp: o.ramp });
      }
      fx.flashLight(p, 0xffc060, 12 * s, 0.1, 8);
    },
  },
  slash_arc: {
    burst(fx, p, o, s) {
      const a = o.dir ? fx.screenAngle(o.dir) : 0;
      sp(fx, 'slash', p.x, p.y, p.z, { scale: s, rot: a, flip: o.flip, ramp: o.ramp ?? 'steel' });
      sp(fx, 'glint', p.x + Math.cos(a) * 0.4 * s, p.y + Math.sin(a) * 0.4 * s, p.z, { scale: 1.4 * s, delay: 0.04 });
    },
  },
  impact: {
    burst(fx, p, o, s) {
      sp(fx, 'impact', p.x, p.y, p.z, { scale: s, rot: Math.random() * TAU, ramp: o.ramp });
      for (let k = 0; k < 6; k++) { const a = Math.random() * TAU, f = rr(3, 7) * s; sp(fx, 'ember', p.x, p.y, p.z, { vx: Math.cos(a) * f, vy: rr(0, 5) * s, vz: Math.sin(a) * f, grav: 10, drag: 1, mode: 2, loop: rr(0.2, 0.45), fade: 0.3, scale: 1.4, ramp: o.ramp }); }
      fx.flashLight(p, 0xffd080, 14 * s, 0.1, 8);
      if (!o.quiet) engine.shake(0.08 * s * fx.near(p, 25), 12);
    },
  },
  dust: {
    burst(fx, p, o, s) {
      const y = Math.max(p.y, fx.groundAt(p.x, p.z));
      sp(fx, 'dust', p.x, y, p.z, { scale: s, ramp: o.ramp ?? 'sand', flip: Math.random() < 0.5 });
      sp(fx, 'dust', p.x + rr(-0.5, 0.5) * s, y, p.z + rr(-0.5, 0.5) * s, { scale: 0.7 * s, ramp: o.ramp ?? 'sand', delay: 0.06, flip: true });
      for (let k = 0; k < 5; k++) sp(fx, 'dot', p.x, y + 0.1, p.z, { vx: rr(-1.5, 1.5) * s, vy: rr(1, 3) * s, vz: rr(-1.5, 1.5) * s, grav: 9.8, land: 1, loop: 1.5, scale: rr(1, 1.8), ramp: o.ramp ?? 'sand' });
    },
    loop: { rate: 5, spawn(fx, p, o, s) { sp(fx, 'dust', p.x + rr(-0.4, 0.4) * s, p.y, p.z + rr(-0.4, 0.4) * s, { scale: s * rr(0.6, 1), ramp: o.ramp ?? 'sand', flip: Math.random() < 0.5 }); } },
  },
  wood_chips: {
    burst(fx, p, o, s) {
      const n = Math.round(9 * s * (o.count ?? 1));
      fx.throwDebris('chip', p, n, { speed: 3 * s, up: 5 * Math.sqrt(s), dir: o.dir, scale: 1 });
      if (s > 1.4) fx.throwDebris('plank', p, Math.round(s), { speed: 2.5 * s, up: 4.5, dir: o.dir });
      for (let k = 0; k < 7; k++) { const a = Math.random() * TAU, f = rr(2, 5) * s; sp(fx, 'chip', p.x, p.y, p.z, { vx: Math.cos(a) * f + (o.dir?.x ?? 0) * 2, vy: rr(2, 6) * s, vz: Math.sin(a) * f + (o.dir?.z ?? 0) * 2, grav: 9.8, land: 1, loop: 2.5, scale: rr(1, 1.6), phase: Math.random() }); }
      sp(fx, 'dust', p.x, p.y, p.z, { ramp: 'wood', scale: 0.8 * s, speed: 1.3 });
    },
  },
  coins: {
    burst(fx, p, o, s) {
      const n = Math.round(o.count ?? 10 * s);
      fx.throwDebris('coin', p, n, { speed: 2.2 * s, up: 6, dir: o.dir, life: 5 });
      for (let k = 0; k < 5; k++) sp(fx, 'glint', p.x + rr(-0.8, 0.8) * s, p.y + rr(0.3, 1.6) * s, p.z + rr(-0.8, 0.8) * s, { ramp: 'gold', scale: rr(1, 1.8), delay: rr(0, 0.5) });
      fx.flashLight(p, 0xffd860, 8 * s, 0.3, 6);
    },
  },
  feathers: {
    burst(fx, p, o, s) {
      const n = Math.round(10 * s * (o.count ?? 1));
      for (let k = 0; k < n; k++) { const a = Math.random() * TAU, f = rr(1, 3) * s; sp(fx, 'feather', p.x, p.y, p.z, { vx: Math.cos(a) * f + windX(0.1), vy: rr(1.5, 3.5), vz: Math.sin(a) * f + windZ(0.1), grav: 1.1, drag: 1.6, wobble: 0.9, loop: rr(2.2, 3.6), fade: 0.25, scale: rr(1.1, 1.8) * Math.sqrt(s), ramp: o.ramp ?? 'feather', phase: Math.random(), speed: rr(0.7, 1.2), land: 1 }); }
    },
  },
  leaves: {
    burst(fx, p, o, s) {
      const n = Math.round(12 * s * (o.count ?? 1));
      for (let k = 0; k < n; k++) { const a = Math.random() * TAU, f = rr(1, 3.5) * s; sp(fx, 'leaf', p.x, p.y, p.z, { vx: Math.cos(a) * f + windX(0.12), vy: rr(1, 3), vz: Math.sin(a) * f + windZ(0.12), grav: 1.3, drag: 1.5, wobble: 1, loop: rr(2, 3.5), fade: 0.25, scale: rr(1.2, 2) * Math.sqrt(s), ramp: o.ramp ?? 'leaf', phase: Math.random(), speed: rr(0.7, 1.3), land: 1 }); }
    },
    loop: { rate: 4, spawn(fx, p, o, s) { sp(fx, 'leaf', p.x + rr(-2, 2) * s, p.y + rr(0, 1) * s, p.z + rr(-2, 2) * s, { vx: windX(0.2), vy: rr(-0.4, 0.4), vz: windZ(0.2), grav: 0.6, drag: 1, wobble: 1.2, loop: rr(2.5, 4), fade: 0.25, scale: rr(1.2, 2), ramp: o.ramp ?? 'leaf', phase: Math.random(), land: 1 }); } },
  },
  heal_motes: {
    loop: {
      rate: 9, light: [0x60ff80, 5, 6],
      spawn(fx, p, o, s) { const a = Math.random() * TAU, r = rr(0.2, 0.7) * s; sp(fx, 'plus', p.x + Math.cos(a) * r, p.y + rr(0, 0.6) * s, p.z + Math.sin(a) * r, { vy: rr(0.7, 1.5), wobble: 0.15, loop: rr(0.8, 1.4), fade: 0.35, scale: rr(1.2, 2) * Math.sqrt(s), ramp: o.ramp ?? 'heal', phase: Math.random() }); },
    },
    burst(fx, p, o, s) {
      for (let k = 0; k < Math.round(12 * s * (o.count ?? 1)); k++) RECIPES.heal_motes.loop!.spawn(fx, p, o, s);
      sp(fx, 'ring', p.x, fx.groundAt(p.x, p.z) > p.y - 3 ? Math.max(p.y, fx.groundAt(p.x, p.z)) + 0.05 : p.y, p.z, { scale: 0.32 * s, ramp: o.ramp ?? 'heal', emit: 1.3, speed: 1.2 });
      fx.flashLight(p, 0x70ff90, 8 * s, 0.5, 7);
    },
  },
  rally_ring: {
    burst(fx, p, o, s) {
      const r = o.ramp ?? 'holy';
      sp(fx, 'ring', p.x, p.y + 0.06, p.z, { scale: s, ramp: r, emit: 1.7 });
      sp(fx, 'ring', p.x, p.y + 0.07, p.z, { scale: 0.6 * s, ramp: r, emit: 1.5, delay: 0.12 });
      for (let k = 0; k < Math.round(16 * s); k++) { const a = Math.random() * TAU, rd = rr(0.5, 2.2) * s; sp(fx, 'plus', p.x + Math.cos(a) * rd, p.y + rr(0, 0.4), p.z + Math.sin(a) * rd, { vy: rr(1, 2.4), loop: rr(0.6, 1.2), fade: 0.4, scale: rr(1.2, 2.2), ramp: r, delay: rr(0.05, 0.4), phase: Math.random() }); }
      for (let k = 0; k < 4; k++) sp(fx, 'glint', p.x + rr(-1.5, 1.5) * s, p.y + rr(0.5, 2) * s, p.z + rr(-1.5, 1.5) * s, { ramp: r, scale: rr(1.4, 2.2), delay: rr(0.1, 0.6) });
      fx.flashLight(_v.copy(p).setY(p.y + 1), 0xffe080, 22 * s, 0.7, 12 * s);
    },
  },
  water_lance: {},
  fireball: {},
  flash: {
    burst(fx, p, o, s) {
      sp(fx, 'star', p.x, p.y, p.z, { scale: 1.6 * s, ramp: o.ramp ?? 'flash' });
      fx.flashLight(p, 0xfff2d8, 60 * s, 0.22, 20 * s);
    },
  },
  shockwave: {
    burst(fx, p, o, s) {
      const y = surf(fx, p);
      if (fx.onWater(p.x, y, p.z)) { ENV.ocean?.splash?.(_v.set(p.x, y, p.z), 3 * s); sp(fx, 'ring', p.x, y, p.z, { scale: 1.2 * s, ramp: o.ramp ?? 'foam', emit: 0, ride: true, speed: 0.8, alpha: 0.7 }); }
      else sp(fx, 'shock', p.x, fx.groundAt(p.x, p.z) + 0.05, p.z, { scale: s, ramp: o.ramp ?? 'sand' });
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + rr(-0.3, 0.3), r = rr(1.8, 2.4) * s; sp(fx, 'dust', p.x + Math.cos(a) * r, y, p.z + Math.sin(a) * r, { ramp: fx.onWater(p.x, y, p.z) ? 'foam' : o.ramp ?? 'sand', scale: s * rr(0.9, 1.3), delay: 0.08 + rr(0, 0.08), vx: Math.cos(a) * 2, vz: Math.sin(a) * 2, drag: 2 }); }
      if (!o.quiet) engine.shake(0.3 * s * fx.near(p, 50), 5);
    },
  },
  bubbles: {
    loop: { rate: 7, spawn(fx, p, _o, s) { sp(fx, 'bubble', p.x + rr(-0.4, 0.4) * s, p.y, p.z + rr(-0.4, 0.4) * s, { vy: rr(0.6, 1.4), wobble: 0.3, loop: rr(0.7, 1.5), scale: rr(1, 2) * Math.sqrt(s), phase: Math.random() }); } },
    burst(fx, p, o, s) { for (let k = 0; k < Math.round(8 * s * (o.count ?? 1)); k++) RECIPES.bubbles.loop!.spawn(fx, p, o, s); },
  },
  rain_hit: {
    burst(fx, p, _o, s) { sp(fx, 'rainhit', p.x, p.y, p.z, { scale: s }); },
  },
};
void RAMP_NAMES;

/** The fx singleton. */
export const fx = new FxSystem();
