// SALTCROWN creatures (bestiary) on OddWorld's creature engine (src/chars/life, ported from the owner's automatic-disco):
// each species is sculpted, painted and rigged from its hand-written bestiary data (life/species/brineBeasts.ts +
// brine.ts), built off the main thread (a placeholder swaps to the full model when it lands), and moved by the
// engine's procedural Animator (gaits with terrain IK, tails, wings, jaws, breathing, blinks, ears, idle business,
// flinch). On top of it this file plays the named clips (bestiary/defs.ts) as procedural motions and drives the FLAT
// PAINTED EYES (lids, pupils, the KO cross; life/anatomy/flatEye.ts).
// API kept from the earlier versions: buildCreature() is sync (preloadCreatures() avoids the placeholder pop).
// Events (onEvent / play({onEvent})): 'hit', 'release', 'step', 'end', 'puff:<node>' (idle ambience: nostril smoke...).
import * as THREE from 'three';
import { ANIMALS } from '../data/animals';
import type { AnimalDef } from '../data/types';
import type { AnimEvent } from './character';
import { CREATURE_CFG, EYE_FRAMES, type ClipCfg, type CreatureCfg, type EyeFrame } from './bestiary/defs';
import { beastDesign } from './life/bestiary';
import { buildSpeciesModel, makeInstance, type SpeciesModel, type CreatureFx } from './life/creatureMesh';
import { Animator, type AnimIn } from './life/anim';
import { FLAT, flatEyeFrame } from './life/anatomy/flatEye';
import { TITAN_BUILD } from './life/titans/async';

export type CreatureId = 'woolwyrm' | 'crabbit' | 'bellowhog' | 'lanternray' | 'barnacow' | 'gulliath' | 'puffgrouse' | 'snapjaw';
export const CREATURE_IDS: CreatureId[] = ['woolwyrm', 'crabbit', 'bellowhog', 'lanternray', 'barnacow', 'gulliath', 'puffgrouse', 'snapjaw'];
export type EyeState = 'open' | 'blink' | 'happy' | 'angry' | 'ko' | 'wide' | 'sleep' | 'cross';
export interface CreaturePlayOpts { loop?: boolean; speed?: number; onEvent?: (e: AnimEvent) => void; dir?: THREE.Vector3; fade?: number }
export interface CreatureUpdateOpts {
  velocity?: THREE.Vector3 | null; lookAt?: THREE.Vector3 | null; inWater?: boolean;
  /** terrain height under a world (x, z) for the feet (default: flat at the creature's own height) */
  ground?: ((x: number, z: number) => number) | null;
}
export interface CreatureUniforms { uFlash: { value: THREE.Vector4 } }

// ------------------------------------------------------------------------------------------------ models
/** one built model per species (every instance shares its geometry and page) */
const MODELS = new Map<CreatureId, SpeciesModel>();
const SEED = 7;
function modelOf(id: CreatureId): SpeciesModel {
  let m = MODELS.get(id);
  if (!m) { m = buildSpeciesModel(beastDesign(id, SEED)); MODELS.set(id, m); }
  return m;
}
const isReady = (m: SpeciesModel) => TITAN_BUILD.mode === 'sync' || !!(m as unknown as { ready?: boolean }).ready;
/** Build creature models up front (all by default). Resolves when every full model is in (or after 60 s). */
export function preloadCreatures(ids: readonly string[] = CREATURE_IDS): Promise<void> {
  const ms = ids.filter((i) => (CREATURE_IDS as string[]).includes(i)).map((i) => modelOf(i as CreatureId));
  const t0 = performance.now();
  return new Promise((res) => { const tick = () => (ms.every(isReady) || performance.now() - t0 > 60000 ? res() : setTimeout(tick, 120)); tick(); });
}
export function clearCreatureCache() { MODELS.clear(); }

// ------------------------------------------------------------------------------------------------ clips
interface Act {
  name: string; clip: string; cfg: ClipCfg; t: number; prev: number; w: number; target: number; fade: number; speed: number;
  onEvent?: (e: AnimEvent) => void; hold: boolean; loop: boolean; reverse: boolean; ended: boolean;
}
const LOCO = new Set(['idle', 'walk', 'run', 'sprint', 'swim', 'fly', 'hover']);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4();
const _ax = new THREE.Vector3(), _sd = new THREE.Vector3(), _up = new THREE.Vector3();
const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bump = (a: number, b: number, c: number, x: number) => sm(a, b, x) * (1 - sm(b, c, x));
function keyAt(ks: [number, number][], t: number) {
  if (t <= ks[0][0]) return ks[0][1];
  for (let i = 1; i < ks.length; i++) if (t <= ks[i][0]) { const [t0, a] = ks[i - 1], [t1, b] = ks[i]; return a + ((b - a) * (t - t0)) / Math.max(t1 - t0, 1e-6); }
  return ks[ks.length - 1][1];
}

/** a flat eye's live state */
interface FlatEyeRig { eye: number; pupil: number; lid: number; llid: number; xeye: number; ax: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3; inner: number; s: number }
/** per-expression lid and pupil targets: upper lid (0 open .. 1 shut, <0 raised), lower lid (0 .. 1 up), slant (rad),
 *  pupil scale, gaze crossed (toward the nose) */
const EXPR: Record<EyeState, { up: number; low: number; slant: number; pupil: number; cross?: number; ko?: boolean; lidK?: number }> = {
  open: { up: 0, low: 0, slant: 0, pupil: 1, lidK: 1 },
  blink: { up: 1, low: 0.1, slant: 0, pupil: 1 },
  happy: { up: 0.3, low: 0.78, slant: -0.12, pupil: 1.05, lidK: 0.6 },
  angry: { up: 0.4, low: 0.28, slant: 0.34, pupil: 0.8, lidK: 1 },
  ko: { up: 0.2, low: 0.1, slant: 0, pupil: 1, ko: true, lidK: 1 },
  wide: { up: -0.24, low: -0.05, slant: -0.05, pupil: 0.62, lidK: 0 },
  sleep: { up: 1, low: 0.22, slant: 0, pupil: 1 },
  cross: { up: 0.15, low: 0.12, slant: 0.1, pupil: 0.85, cross: 1, lidK: 0.6 },
};

export class Creature {
  readonly root = new THREE.Group();
  /** in-place offset container (hover, wading, a clip's leaps and charges); the skinned mesh lives inside */
  readonly rig = new THREE.Group();
  readonly id: CreatureId;
  readonly def: AnimalDef | undefined;
  mesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  readonly bones: Record<string, THREE.Bone> = {};
  readonly uniforms: CreatureUniforms = { uFlash: { value: new THREE.Vector4(1, 1, 1, 0) } };
  readonly height: number;
  readonly radius: number;
  /** the engine's procedural animator (gaits, IK, tails, wings, blinks...) */
  readonly anim: Animator;
  onEvent: ((e: AnimEvent, anim: string) => void) | null = null;
  readonly ready: Promise<Creature>;
  loaded = false;

  private cfg: CreatureCfg;
  private model: SpeciesModel;
  private B: THREE.Bone[];
  private fx: CreatureFx;
  private acts: Act[] = [];
  private forced: string | null = null;
  private speed = 0; private yawPrev = 0; private turn = 0;
  private flying = false; private hover = 0; private wade = 0;
  private wet = 0; private wetShown = -1; private glowManual = 0; private glowNow = 0;
  private flashDur = 0.12; private flashT = 0;
  private baseEye: EyeState = 'open'; private eyeOver: EyeState | null = null; private eyeHold = 0;
  private eyes: FlatEyeRig[] = []; private eyeGeo: THREE.BufferGeometry | null = null;
  private lidNow = [[0, 0, 0, 1], [0, 0, 0, 1]]; private shutHist: number[] = [0, 0, 0, 0, 0];
  private puffT = 2 + Math.random() * 3;
  private look = new THREE.Vector2();
  private pool: THREE.Mesh | null = null; private poolMat: THREE.MeshBasicMaterial | null = null;
  private t = Math.random() * 10;
  private flapT = 3 + Math.random() * 4;
  /** clip offsets accumulated this frame (rig-local metres / radians) */
  private off = new THREE.Vector3(); private offR = new THREE.Euler();
  private groundFn: (x: number, z: number) => number;
  private gY = 0;

  constructor(id: CreatureId, opts: { outline?: boolean; shadows?: boolean } = {}) {
    this.id = id; this.def = ANIMALS[id];
    const cfg = CREATURE_CFG[id];
    if (!cfg) throw new Error('[creatures] no bestiary entry for ' + id);
    this.cfg = cfg; this.height = cfg.height; this.radius = cfg.radius;
    this.model = modelOf(id);
    const inst = makeInstance(this.model);
    this.mesh = inst.mesh; this.B = inst.bones; this.fx = inst.fx;
    this.skeleton = this.mesh.skeleton;
    for (const b of this.B) this.bones[b.name] = b;
    this.mesh.castShadow = opts.shadows !== false; this.mesh.receiveShadow = true;
    if (opts.outline === false) this.mesh.userData.noInk = true;
    this.mesh.userData.creature = this;
    this.rig.add(this.mesh); this.root.add(this.rig);
    this.root.userData.creature = this; this.root.userData.grassPush = true; this.root.userData.grassPushR = Math.max(0.5, cfg.radius * 1.3);
    this.anim = new Animator(this.model.rig, this.B, this.mesh);
    this.groundFn = () => this.gY;
    if (cfg.loco.fly?.always) this.flying = true;
    if (cfg.pool) this.makePool();
    this.loaded = true;
    this.ready = new Promise((res) => { const tick = () => (isReady(this.model) ? res(this) : setTimeout(tick, 150)); tick(); });
  }

  // ---------------------------------------------------------------- queries
  /** current locomotion / top clip name */
  get animName() { const a = this.topAct(); return a ? a.name : this.forced ?? (this.speed > 0.12 ? 'walk' : 'idle'); }
  get specialName() { return this.cfg.special; }
  /** clip names available on this creature */
  get clips(): string[] { return Object.keys(this.cfg.clips); }
  get tris() { const g = this.mesh.geometry; return g.index ? g.index.count / 3 : 0; }
  get atlas(): THREE.Texture | null { return (this.mesh.material as THREE.MeshLambertMaterial).map; }

  // ---------------------------------------------------------------- control
  play(name: string, o: CreaturePlayOpts = {}) {
    const cfg = this.cfg;
    let clip = cfg.alias[name] ?? (name === this.def?.ability ? cfg.special : name);
    if (name === 'special') clip = cfg.special;
    if (LOCO.has(clip) || LOCO.has(name)) {
      const loco = clip === 'sprint' ? 'run' : clip === 'swim' ? 'walk' : clip === 'fly' || clip === 'hover' ? 'idle' : clip;
      if (clip === 'fly' || name === 'fly') this.flying = true;
      this.forced = o.loop === false || loco === 'idle' ? null : loco;
      for (const a of this.acts) { a.target = 0; a.fade = o.fade ?? 0.2; }
      return this;
    }
    if (clip === 'getup') {
      const ko = this.acts.find((a) => a.clip === 'ko' && a.target > 0);
      if (ko) { ko.reverse = true; ko.hold = false; ko.name = 'getup'; ko.speed = 1.6; }
      return this;
    }
    const cc = cfg.clips[clip];
    if (!cc) { console.warn('[creatures] unknown anim', this.id, name); return this; }
    const fade = o.fade ?? cc.fade ?? 0.12;
    for (const a of this.acts) { a.target = 0; a.fade = fade; }
    if (clip !== 'sleep' && clip !== 'eat') this.forced = null;
    const loop = o.loop ?? !!cc.loop;
    this.acts = this.acts.filter((a) => a.clip !== clip);
    this.acts.push({ name, clip, cfg: cc, t: 0, prev: -1e-4, w: 0, target: 1, fade, speed: o.speed ?? 1, onEvent: o.onEvent, hold: !!cc.hold && !loop, loop, reverse: false, ended: false });
    if (this.acts.length > 4) this.acts.splice(0, this.acts.length - 4);
    return this;
  }
  stop(name?: string) {
    for (const a of this.acts) if (!name || a.name === name || a.clip === name) { a.target = 0; a.fade = 0.2; }
    if (!name || name === this.forced) this.forced = null;
    return this;
  }
  isPlaying(name: string) { return this.acts.some((a) => (a.name === name || a.clip === name) && a.target > 0); }
  setExpression(e: EyeState | string, hold = 0) {
    const m: Record<string, EyeState> = { neutral: 'open', happy: 'happy', laugh: 'happy', angry: 'angry', ko: 'ko', sleep: 'sleep', surprised: 'wide', scared: 'wide', hurt: 'blink', blink: 'blink', open: 'open', wide: 'wide', cross: 'cross', dizzy: 'cross' };
    const s = m[e] ?? 'open';
    if (hold > 0) { this.eyeOver = s; this.eyeHold = hold; } else { this.baseEye = s; this.eyeOver = null; }
    return this;
  }
  /** flyers: take off / land */
  setFlying(on: boolean) { this.flying = on || !!this.cfg.loco.fly?.always; return this; }
  /** wet coat (matte: a darker, richer tone) */
  setWet(v = 1) { this.wet = Math.max(0, Math.min(1, v)); return this; }
  flash(color: THREE.ColorRepresentation = 0xffffff, dur = 0.12) {
    const c = new THREE.Color(color); this.uniforms.uFlash.value.set(c.r, c.g, c.b, 1); this.fx.flashCol.value.copy(c); this.flashT = this.flashDur = dur; return this;
  }
  /** manual extra glow (mouth embers / lantern belly); clips add their own keys on top */
  glow(v: number) { this.glowManual = v; return this; }

  // ---------------------------------------------------------------- points
  private node(name: string): [THREE.Bone | undefined, THREE.Vector3 | null] {
    const n = this.cfg.nodes?.[name];
    if (n) return [this.bones[n[0]], _v2.set(n[1][0], n[1][1], n[1][2])];
    return [this.bones[name], null];
  }
  /** world position of the mouth (fireballs, bites, pickups) */
  mouthPos(out = new THREE.Vector3()) {
    const M = this.cfg.mouth, b = this.bones[M.bone];
    if (!b) return out.copy(this.root.position).setY(this.root.position.y + this.height * 0.6);
    b.updateWorldMatrix(true, false);
    const hl = this.model.rig.dims.hl ?? 0.3;
    return out.set(0, (M.up ?? 0) * hl, M.fwd * hl).applyMatrix4(b.matrixWorld);
  }
  /** point above the head (bubbles / bars) */
  headTop(out = new THREE.Vector3()) {
    const h = this.bones.head;
    if (h) { h.updateWorldMatrix(true, false); out.setFromMatrixPosition(h.matrixWorld); } else out.copy(this.root.position);
    out.y = Math.max(out.y, this.root.position.y + this.height * 0.85) + 0.25;
    return out;
  }
  bonePos(bone: string, out = new THREE.Vector3()) {
    const [b, off] = this.node(bone);
    if (!b) return this.root.getWorldPosition(out);
    b.updateWorldMatrix(true, false);
    return off ? out.copy(off).applyMatrix4(b.matrixWorld) : out.setFromMatrixPosition(b.matrixWorld);
  }
  /** parent obj (sized in metres) to a bone or named node */
  attach(obj: THREE.Object3D, bone: string) {
    const [b, off] = this.node(bone);
    if (!b) { this.root.add(obj); return obj; }
    if (off) obj.position.add(off);
    b.add(obj);
    return obj;
  }
  dispose() {
    this.root.removeFromParent();
    (this.mesh.material as THREE.Material).dispose();
    this.poolMat?.dispose();
  }

  // ---------------------------------------------------------------- update
  update(dt: number, o: CreatureUpdateOpts = {}) {
    dt = Math.min(dt, 0.1);
    if (dt <= 0) return;
    this.t += dt;
    const cfg = this.cfg, L = cfg.loco;
    if (o.velocity) this.speed = Math.hypot(o.velocity.x, o.velocity.z);
    else if (o.velocity === null) this.speed = 0;
    // turning rate from the root's heading
    const yaw = this.root.rotation.y; let dy = yaw - this.yawPrev; dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2; this.yawPrev = yaw;
    this.turn += (dy / dt - this.turn) * Math.min(1, dt * 6);
    this.gY = this.root.getWorldPosition(_v).y;
    const ground = o.ground ?? this.groundFn;
    // --- clips: time, weights, events, ends
    for (const a of this.acts) {
      const step = dt / Math.max(a.fade, 1e-3);
      a.w = a.target > a.w ? Math.min(a.target, a.w + step) : Math.max(a.target, a.w - step);
      if (a.target <= 0) continue;
      const d = a.cfg.dur;
      a.prev = a.t;
      a.t += dt * a.speed * (a.reverse ? -1 : 1);
      if (a.loop) { if (a.t >= d) a.t -= d; }
      if (!a.reverse) for (const [et, ev] of a.cfg.ev ?? []) {
        if (a.t >= a.prev ? et > a.prev && et <= a.t : et > a.prev || et <= a.t) this.emit(ev, a);
      }
      if (a.reverse) { if (a.t <= 0) { a.t = 0; a.target = 0; a.fade = 0.3; } }
      else if (!a.loop && !a.hold && !a.ended && a.t >= d - Math.min(a.fade, 0.25)) { a.ended = true; a.target = 0; a.fade = Math.max(a.fade, 0.18); this.emit('end', a); }
      else if (!a.loop && a.hold && a.t >= d) { a.t = d; if (!a.ended) { a.ended = true; this.emit('end', a); } }
    }
    for (let i = this.acts.length - 1; i >= 0; i--) { const a = this.acts[i]; if (a.target === 0 && a.w <= 0) this.acts.splice(i, 1); }
    const top = this.topAct();
    // --- the animator's input
    const f = this.forced;
    let spd = this.speed;
    if (f === 'walk' && spd < 0.05) spd = L.walk; else if (f === 'run' && spd < 0.05) spd = L.run;
    const swimming = !!o.inWater && !!L.swim;
    const flying = this.flying && !!L.fly;
    const inp: AnimIn = { speed: spd, turn: this.turn, state: flying ? 'fly' : spd > 0.05 ? 'move' : 'idle', act: 0, lookYaw: 0, lookPitch: 0, ground, air: 0 };
    this.anim.posture = f === 'sleep' || top?.clip === 'sleep' ? 'sleep' : 'relaxed';
    if (top && top.w > 0.3) {
      const c = top.clip, u = Math.min(1, top.t / top.cfg.dur);
      if (c === 'attack') { inp.state = 'attack'; inp.act = u; }
      else if (c === 'ko') inp.state = 'dead';
      else if (c === 'eat') inp.state = 'eat';
      else if (c === 'headbutt' && top.t > 1.12 && top.t < 1.9) inp.state = 'stunned';
      else if (c === 'snip' || c === 'pump' || c === 'lunge') { inp.state = 'attack'; inp.act = Math.min(1, u * 1.2); }
    }
    if (f === 'eat') inp.state = 'eat';
    // look-at
    if (o.lookAt) {
      this.root.updateWorldMatrix(true, false);
      _v.copy(o.lookAt).applyMatrix4(_m.copy(this.root.matrixWorld).invert());
      const Y = THREE.MathUtils.degToRad(cfg.look.yaw), P = THREE.MathUtils.degToRad(cfg.look.pitch);
      this.look.set(Math.max(-Y, Math.min(Y, Math.atan2(_v.x, _v.z))), Math.max(-P, Math.min(P, Math.atan2(_v.y - this.height * 0.7, Math.hypot(_v.x, _v.z)))));
    } else this.look.multiplyScalar(Math.exp(-dt * 2));
    inp.lookYaw = this.look.x; inp.lookPitch = this.look.y;
    // hover / wade
    this.hover += ((flying ? 1 : 0) - this.hover) * (1 - Math.exp(-dt * 2.5));
    this.wade += ((o.inWater && !L.swim && !flying ? 1 : 0) - this.wade) * (1 - Math.exp(-dt * 3));
    if (o.inWater) this.wet = 1;
    const koK = top?.clip === 'ko' ? top.w : 0;
    inp.air = (L.fly?.air ?? 0) * this.hover * (1 - koK) + (flying ? Math.sin(this.t * 1.9) * 0.06 : 0);
    if (inp.state === 'dead' && flying) inp.state = 'dead';
    this.rig.updateMatrixWorld(true);
    // the animator re-poses rotations and positions every frame but only the scales it drives: clear clip scales
    for (const b of this.B) b.scale.set(1, 1, 1);
    this.anim.update(dt, inp);
    // --- species and clip motions on top of the animator
    this.off.set(0, 0, 0); this.offR.set(0, 0, 0);
    SPECIES[this.id]?.(this, dt, spd, flying);
    for (const a of this.acts) if (a.w > 0.001) MOTIONS[a.cfg.drive ?? a.clip]?.(this, a.t, a.w, a);
    this.rig.position.set(this.off.x, this.off.y - this.wade * this.height * 0.3, this.off.z);
    this.rig.rotation.copy(this.offR);
    // --- idle ambience (nostril smoke, bubbles)
    if (cfg.puff && !top && (this.puffT -= dt) <= 0) {
      this.puffT = cfg.puff.every * (0.7 + Math.random() * 0.6);
      for (const n of cfg.puff.nodes) this.onEvent?.('puff:' + n, this.animName);
    }
    this.updateEyes(dt);
    this.updateMats(dt);
  }

  // ---------------------------------------------------------------- motion helpers (used by SPECIES / MOTIONS)
  /** a bone by name (undefined when this species has none) */
  b(name: string): THREE.Bone | undefined { return this.bones[name]; }
  /** turn a bone further by an euler (local, after what the animator set), scaled by k */
  rot(name: string | THREE.Bone | undefined, x: number, y: number, z: number, k = 1) {
    const b = typeof name === 'string' ? this.bones[name] : name; if (!b || !k) return;
    b.quaternion.multiply(_q.setFromEuler(_e.set(x * k, y * k, z * k, 'YXZ')));
  }
  /** blend a bone toward an absolute local rotation by k */
  setRot(b: THREE.Bone | undefined, q: THREE.Quaternion, k: number) { if (b && k > 0) b.quaternion.slerp(q, Math.min(1, k)); }
  /** scale a bone (multiplies what the animator set) */
  scl(name: string | THREE.Bone | undefined, x: number, y = x, z = x) { const b = typeof name === 'string' ? this.bones[name] : name; if (b) b.scale.multiply(_v.set(x, y, z)); }
  /** in-place body offsets for this frame */
  shift(x: number, y: number, z: number) { this.off.x += x; this.off.y += y; this.off.z += z; }
  tilt(x: number, y: number, z: number) { this.offR.x += x; this.offR.y += y; this.offR.z += z; }
  get tm() { return this.t; }
  get rigDims() { return this.model.rig.dims; }
  get rigData() { return this.model.rig; }
  get bonesArr() { return this.B; }
  /** wing flap bursts on the ground (tiny useless wings) */
  flapBurst(dt: number) { this.flapT -= dt; if (this.flapT < -0.9) this.flapT = 2.5 + Math.random() * 5; return this.flapT < 0 ? Math.sin(-this.flapT * Math.PI / 0.9) : 0; }

  private topAct(): Act | null {
    let best: Act | null = null;
    for (const a of this.acts) if (a.target > 0 && (!best || a.w >= best.w)) best = a;
    return best;
  }
  private emit(ev: string, a: Act) { a.onEvent?.(ev); this.onEvent?.(ev, a.name); }

  // ---------------------------------------------------------------- flat eyes
  private eyeNow(): EyeState {
    if (this.eyeOver) return this.eyeOver;
    const a = this.topAct();
    if (a && a.cfg.eyes) {
      let s: EyeFrame | null = null;
      for (const [t, e] of a.cfg.eyes) if (a.t >= t) s = e;
      if (s) return s as EyeState;
    }
    if (this.forced === 'sleep') return 'sleep';
    return this.baseEye;
  }
  /** the eyes' frames from the rest pose (re-read when the full model lands) */
  private setupEyes() {
    this.eyeGeo = this.mesh.geometry;
    const rig = this.model.rig;
    this.eyes = rig.eyes.map((e, k) => {
      const s = k === 0 ? -1 : 1;
      const pb = rig.bones[e.pupil].pos, fr = flatEyeFrame([pb[0], pb[1], pb[2]]);
      const inner = Math.sign(fr.side[0] * -s * 0.6 + fr.side[2]) || 1;
      return { eye: e.bone, pupil: e.pupil, lid: rig.lids[k]?.bone ?? -1, llid: rig.llids?.[k] ?? -1, xeye: rig.xeyes?.[k] ?? -1, ax: new THREE.Vector3(...fr.ax), side: new THREE.Vector3(...fr.side), up: new THREE.Vector3(...fr.up), inner, s };
    });
  }
  private updateEyes(dt: number) {
    if (this.eyeGeo !== this.mesh.geometry) this.setupEyes();
    if (this.eyeHold > 0 && (this.eyeHold -= dt) <= 0) this.eyeOver = null;
    const st = this.eyeNow(), X = EXPR[st], C = this.cfg.eyes, B = this.B;
    const thY = Math.asin(1 / FLAT.K), thX = thY * 1.1, travel = (C.travel ?? 1) * thX * 0.42;
    // the animator's blink (and sleep) read off its lid turn; the right eye lags a beat
    const l0 = this.eyes[0]?.lid ?? -1;
    const shut = l0 >= 0 ? Math.min(1, (2 * Math.acos(Math.min(1, Math.abs(B[l0].quaternion.w)))) / 1.62) : 0;
    this.shutHist.unshift(shut); this.shutHist.length = 5;
    // where the animator points the eyes (its saccades + the look), as a model-space direction
    const e0 = this.eyes[0];
    _e.setFromQuaternion(e0 ? B[e0.eye].quaternion : _q.identity(), 'YXZ');
    const gx = _e.y * 0.8 + this.look.x * 0.5, gy = -_e.x * 0.8 + this.look.y * 0.4;
    const gaze = _v.set(Math.sin(gx) * Math.cos(gy), Math.sin(gy), Math.cos(gx) * Math.cos(gy));
    this.eyes.forEach((E, k) => {
      const want = this.lidNow[k], kk = 1 - Math.exp(-dt * 18);
      const upT = X.lidK === undefined ? X.up : Math.max(X.up, C.lid * X.lidK + X.up * (1 - X.lidK));
      want[0] += (upT - want[0]) * kk; want[1] += (Math.max(X.low, C.low ?? 0) - want[1]) * kk; want[2] += (X.slant - want[2]) * kk; want[3] += (X.pupil - want[3]) * kk;
      const sh = this.shutHist[k === 0 ? 0 : 3] ?? 0;
      const up = Math.max(want[0], sh), low = want[1];
      // upper lid: slides down about the side axis, slants about the facing axis (inner corner down when angry)
      if (E.lid >= 0) {
        _q.setFromAxisAngle(E.side, up * 2.16 * thY);
        _q2.setFromAxisAngle(E.ax, -E.inner * want[2]);
        B[E.lid].quaternion.copy(_q2).multiply(_q);
      }
      if (E.llid >= 0) { _q.setFromAxisAngle(_sd.copy(E.side).negate(), low * 1.5 * thY); _q2.setFromAxisAngle(E.ax, E.inner * want[2] * 0.4); B[E.llid].quaternion.copy(_q2).multiply(_q); }
      // the iris: slid across the white toward the gaze (crossed for dizzy, a fixed dopey offset), hidden for a KO
      const off = C.off?.[k] ?? [0, 0];
      let a = Math.max(-1, Math.min(1, gaze.dot(E.side) * 1.6 + off[0])) * travel;
      let bb = Math.max(-1, Math.min(1, -gaze.dot(E.up) * 1.6 - off[1])) * travel * 0.7;
      if (X.cross) { a = E.inner * travel * 0.95; bb = (k ? -0.3 : 0.3) * travel; }
      _q.setFromAxisAngle(E.up, a); _q2.setFromAxisAngle(E.side, bb);
      B[E.eye].quaternion.copy(_q).multiply(_q2);
      B[E.eye].scale.setScalar(X.ko ? 0.001 : 1);
      B[E.pupil].scale.setScalar(Math.max(0.3, want[3] * (B[E.pupil].scale.x || 1)));
      if (E.xeye >= 0) B[E.xeye].scale.setScalar(X.ko ? 1 : 0.001);
    });
  }

  // ---------------------------------------------------------------- materials
  private makePool() {
    const pc = this.cfg.pool!;
    const N = 64, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d')!, img = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const r = Math.hypot((x + 0.5) / N * 2 - 1, (y + 0.5) / N * 2 - 1), e = r >= 1 ? 0 : Math.pow(0.2 / (0.2 + r * r), 1.5) * (1 - r * r) ** 2;
      const i = (y * N + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(e * 255);
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    this.poolMat = new THREE.MeshBasicMaterial({ map: tex, color: pc.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: pc.base });
    this.pool = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), this.poolMat);
    this.pool.userData.noStyle = true; this.pool.userData.noInk = true; this.pool.renderOrder = 2;
    this.root.add(this.pool);
  }
  private updateMats(dt: number) {
    let g = 0;
    const a = this.topAct();
    if (a && a.cfg.glow) g = keyAt(a.cfg.glow, a.t) * a.w;
    g += this.glowManual + 0.18 * Math.sin(this.t * 1.7) + 0.1 * Math.sin(this.t * 4.3);
    this.glowNow += (g - this.glowNow) * (1 - Math.exp(-dt * 10));
    this.fx.glow.value = this.cfg.glowBase * Math.max(0.1, 1 + this.glowNow);
    if (this.pool && this.poolMat) {
      const pc = this.cfg.pool!;
      this.bonePos(pc.node, _v); this.root.worldToLocal(_v);
      const up = Math.max(0, _v.y);
      this.pool.position.set(_v.x, 0.03, _v.z);
      this.pool.scale.setScalar(pc.r * (0.55 + 0.45 * Math.min(1.6, up / 0.9)));
      this.poolMat.opacity = pc.base * Math.max(0, 1 + this.glowNow) / (0.6 + 0.4 * Math.min(1.6, up / 0.9));
    }
    if (this.flashT > 0) { this.flashT -= dt; this.fx.flash.value = Math.max(0, this.flashT / this.flashDur); this.uniforms.uFlash.value.w = this.fx.flash.value; }
    else this.fx.flash.value = 0;
    if (Math.abs(this.wet - this.wetShown) > 0.01) {
      this.wetShown = this.wet;
      (this.mesh.material as THREE.MeshLambertMaterial).color.setScalar(1 - 0.22 * this.wet);
    }
  }
}

// ================================================================================================ motions
/** wing bases: the folded and spread rotations of a bird's two-bone wing (computed once per side) */
const FOLD = new Map<number, { arm: THREE.Quaternion; hand: THREE.Quaternion }>();
function birdFold(s: number) {
  let f = FOLD.get(s);
  if (f) return f;
  const a = new THREE.Vector3(s, 0, 0), fv = new THREE.Vector3(0, 0, -1), n = new THREE.Vector3().crossVectors(a, fv);
  const a2 = new THREE.Vector3(s * 0.16, -0.04, -1).normalize(), f2 = new THREE.Vector3(s * 0.12, -1, 0); f2.addScaledVector(a2, -f2.dot(a2)).normalize();
  const n2 = new THREE.Vector3().crossVectors(a2, f2);
  const M0 = new THREE.Matrix4().makeBasis(a, fv, n), M1 = new THREE.Matrix4().makeBasis(a2, f2, n2);
  const arm = new THREE.Quaternion().setFromRotationMatrix(M1.multiply(M0.transpose()));
  const hand = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s * 1.05);
  f = { arm, hand }; FOLD.set(s, f); return f;
}
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
/** a bird's wings: folded on the ground, beating in flight (k_fly 0..1), spread wide for a glide */
function birdWings(c: Creature, fly: number, beat: number, spread = 0) {
  for (const s of [-1, 1]) {
    const w = c.b('wing' + s), h = c.b('hand' + s); if (!w) continue;
    const F = birdFold(s);
    _qa.setFromEuler(_e.set(0, 0, -s * (0.15 + beat * 0.75 + spread * 0.1)));
    w.quaternion.copy(F.arm).slerp(_qa, fly);
    // a folded wing is compact: the feathers stack under the coverts (a uniform shrink keeps the hand unsheared)
    w.scale.setScalar(0.6 + 0.4 * Math.min(1, fly));
    if (h) { _qb.setFromEuler(_e.set(0, -s * 0.1 * (1 - spread), -s * beat * 0.45)); h.quaternion.copy(F.hand).slerp(_qb, fly); }
  }
}
type SpeciesFn = (c: Creature, dt: number, spd: number, flying: boolean) => void;
/** the always-on business of each species (on top of the engine's own) */
const SPECIES: Partial<Record<CreatureId, SpeciesFn>> = {
  woolwyrm: (c, dt, spd) => {
    // the tail curls up over itself; the tiny wings beat uselessly now and then (and all the time on a run)
    c.rigData.tail.forEach((ti, i) => c.rot(c.bonesArr[ti], -0.22 - i * 0.05, 0, 0));
    // (held half open and raised off the fleece, swept back; a buzz of beats in bursts that lifts nothing)
    const run = Math.min(1, spd / 2), burst = Math.max(c.flapBurst(dt), run);
    for (const s of [-1, 1]) { const w = c.b('wing' + s); if (w) w.quaternion.setFromEuler(_e.set(0, s * 0.42, s * (0.62 + burst * 0.5 * Math.sin(c.tm * 24 + s)), 'YXZ')); }
  },
  crabbit: (c, _dt, spd) => {
    // pincers held up in front, twitching open and shut; they swing with the gait
    const tw = Math.max(0, Math.sin(c.tm * 1.3) ** 15), gait = Math.sin(c.anim.phase * Math.PI * 2) * Math.min(1, spd);
    for (const s of [-1, 1]) {
      c.rot('carm' + s, -0.35 + gait * 0.25 * s, s * 0.1, 0);
      c.rot('pinch' + s, 0.15 + tw * 0.45 + Math.sin(c.tm * 9 + s) * 0.03, 0, 0);
    }
  },
  bellowhog: (c) => {
    // the bellows breathes with the hog; the tail is a corkscrew
    const n = c.b('nozzle'); if (n) n.position.z *= 1 + Math.sin(c.tm * 1.4) * 0.06;
    c.rigData.tail.forEach((ti, i) => c.rot(c.bonesArr[ti], -0.5, 0.6 + Math.sin(c.tm * 3 + i) * 0.1, 0.3));
  },
  lanternray: (c, _dt, spd) => {
    // the wings beat in a wave out along them; slower and deeper at rest, quick when it hurries
    const w = 2.1 + spd * 0.9, a = 0.42 - Math.min(0.15, spd * 0.05);
    for (const s of [-1, 1]) {
      const wi = c.b('wing' + s), wo = c.b('wingB' + s);
      if (wi) wi.quaternion.setFromEuler(_e.set(0, 0, s * a * Math.sin(c.tm * w)));
      if (wo) wo.quaternion.setFromEuler(_e.set(0, 0, s * a * 1.3 * Math.sin(c.tm * w - 0.9)));
    }
    c.rot('chest', Math.sin(c.tm * w - 0.4) * 0.05, 0, 0);
  },
  gulliath: (c, _dt, spd, flying) => {
    birdWings(c, flying ? 1 : 0, flying ? Math.sin(c.tm * (6 + spd)) : 0, flying ? 0.5 : 0);
  },
  puffgrouse: (c, _dt, _spd, flying) => {
    birdWings(c, flying ? 1 : 0, flying ? Math.sin(c.tm * 18) : 0);
    c.rigData.tail.forEach((ti) => c.rot(c.bonesArr[ti], -0.25, 0, 0));
  },
  snapjaw: (c, _dt, spd) => {
    // a mouth that never quite closes; a wave travelling down the body as it swims or slithers
    c.rot('jaw', 0.14 + Math.sin(c.tm * 0.9) * 0.04, 0, 0);
    const amp = 0.08 + Math.min(1, spd) * 0.32, ph = c.anim.phase * Math.PI * 4;
    c.rigData.tail.forEach((ti, i) => c.rot(c.bonesArr[ti], 0, Math.sin(ph - (i + 1) * 0.9 + c.tm * (spd > 0.05 ? 0 : 1.4)) * amp, 0));
    c.rot('neck', 0, Math.sin(c.tm * 1.1) * 0.08, 0);
  },
};

type MotionFn = (c: Creature, t: number, w: number, a: Act) => void;
/** named clips as procedural motions on top of the animator (t: clip time s, w: blend weight) */
const MOTIONS: Record<string, MotionFn> = {
  happy: (c, t, w) => {
    const b = Math.abs(Math.sin(t * Math.PI * 2.5));
    c.shift(0, b * c.height * 0.06 * w, 0);
    c.rot('neck', -0.25, 0, 0, w); c.rot('head', -0.15, Math.sin(t * 5) * 0.15, 0, w);
    c.rigData.tail.forEach((ti, i) => c.rot(c.bonesArr[ti], 0, Math.sin(t * 14 - i) * 0.35, 0, w));
  },
  hit: (c, t, w) => { const k = Math.exp(-t * 8) * Math.sin(t * 30); c.tilt(-0.08 * k * w, 0, 0.06 * k * w); },
  // ---- woolwyrm
  belch_charge: (c, t, w) => {
    const k = sm(0, 1.1, t) * w, wob = Math.sin(t * 14) * 0.02 * k;
    c.scl('ribs', 1 + 0.3 * k + wob, 1 + 0.24 * k, 1 + 0.18 * k);
    c.scl('head', 1 + 0.07 * k, 1 + 0.03 * k, 1);
    c.rot('neck', -0.3, 0, 0, k); c.rot('head', -0.2, 0, Math.sin(t * 9) * 0.04, k);
    c.rot('jaw', -0.12, 0, 0, k);
    c.shift(0, 0, -0.04 * k); c.tilt(-0.05 * k, 0, 0);
    for (const s of [-1, 1]) c.rot('wing' + s, 0, 0, -s * Math.sin(t * 26) * 0.6, k);
  },
  belch: (c, t, w) => {
    const inf = (1 - sm(0.05, 0.35, t)) * w, open = bump(0.02, 0.12, 0.7, t) * w;
    c.scl('ribs', 1 + 0.3 * inf, 1 + 0.24 * inf, 1 + 0.18 * inf);
    c.rot('neck', -0.45 + sm(0.1, 0.9, t) * 0.45, 0, 0, w * (1 - sm(0.6, 1.2, t)));
    c.rot('jaw', 0.95, 0, 0, open);
    c.shift(0, 0, -0.18 * bump(0.05, 0.15, 0.9, t) * w); c.tilt(-0.12 * bump(0.05, 0.15, 0.9, t) * w, 0, 0);
    for (const s of [-1, 1]) c.rot('wing' + s, 0, 0, -s * Math.sin(t * 24) * 0.7, w * (1 - sm(0.5, 1.1, t)));
  },
  sleep: (c, t, w) => { c.rot('head', 0.15, 0, 0.12, w); c.scl('ribs', 1 + Math.sin(t * Math.PI * 2 / 3.6) * 0.05 * w); },
  // ---- crabbit
  snip: (c, t, w) => {
    const up = bump(0, 0.15, 0.8, t) * w;
    for (const s of [-1, 1]) {
      c.rot('carm' + s, -0.75, s * 0.25, 0, up);
      const ph = s < 0 ? 0 : 0.26, snap = bump(0.05 + ph, 0.18 + ph, 0.26 + ph, t);
      c.rot('pinch' + s, 0.7 * snap, 0, 0, w);
    }
    c.shift(0, Math.abs(Math.sin(t * 9)) * 0.03 * w, 0.05 * up);
  },
  // ---- bellowhog
  pump: (c, t, w) => {
    const draw = sm(0.0, 0.55, t) * (1 - sm(0.6, 0.68, t)), blast = bump(0.6, 0.66, 1.0, t);
    const n = c.b('nozzle'); if (n) n.position.z *= 1 + (0.35 * draw - 0.4 * blast) * w;
    c.rot('head', 0.18 * draw - 0.3 * blast, 0, 0, w); c.rot('neck', 0.15 * draw, 0, 0, w);
    c.shift(0, -0.05 * draw * w, -0.12 * blast * w); c.tilt(0.06 * draw * w - 0.08 * blast * w, 0, 0);
    c.scl('ribs', 1 + 0.18 * draw * w - 0.08 * blast * w);
  },
  // ---- lanternray
  flash: (c, t, w) => { const r = bump(0.2, 0.5, 1.2, t) * w; c.tilt(-0.95 * r, 0, 0); c.shift(0, 0.25 * r, 0); },
  glide: (c, _t, w) => { for (const s of [-1, 1]) { c.setRot(c.b('wing' + s), _qa.setFromEuler(_e.set(0, 0, -s * 0.12)), w * 0.85); c.setRot(c.b('wingB' + s), _qa.setFromEuler(_e.set(0, 0, -s * 0.05)), w * 0.85); } },
  // ---- barnacow
  headbutt: (c, t, w) => {
    const rock = Math.sin(Math.min(t, 0.9) * Math.PI * 2 / 0.45) * (1 - sm(0.7, 0.9, t));
    const charge = sm(0.9, 1.12, t) * (1 - sm(1.3, 2.0, t)), bonk = bump(1.1, 1.13, 1.35, t);
    c.tilt((0.06 * rock + 0.1 * charge) * w, 0, 0);
    c.rot('neck', 0.5, 0, 0, (sm(0.6, 0.95, t) * (1 - sm(1.4, 1.9, t))) * w);
    c.rot('head', 0.35 - 0.6 * bonk, 0, 0, sm(0.6, 0.95, t) * (1 - sm(1.4, 1.9, t)) * w);
    c.shift(0, 0, (0.9 * charge - 0.25 * bonk) * w);
  },
  // ---- gulliath
  dive_steal: (c, t, w) => {
    const up = sm(0.0, 0.6, t) * (1 - sm(0.75, 1.0, t)), dive = sm(0.75, 1.0, t) * (1 - sm(1.0, 1.4, t)), climb = bump(1.0, 1.3, 1.85, t);
    c.shift(0, (2.2 * up + 1.0 * climb) * w, (0.8 * dive + 0.4 * climb) * w);
    c.tilt((0.6 * dive - 0.3 * climb - 0.2 * up) * w, 0, 0);
    const airK = sm(0.0, 0.2, t) * (1 - sm(1.75, 1.95, t));
    birdWings(c, airK * w, Math.sin(t * 9) * (1 - dive) , dive);
    c.rot('jaw', 0.7, 0, 0, bump(0.8, 0.95, 1.05, t) * w);
  },
  happy_gulliath: (c, t, w) => {
    const down = bump(0, 0.35, 0.6, t), back = bump(0.5, 0.75, 1.6, t), cack = Math.sin(t * 22) * back;
    c.rot('neck', 0.5 * down - 0.9 * back, 0, 0, w); c.rot('head', 0.3 * down - 0.6 * back, 0, 0, w);
    c.rot('jaw', 0.25 * down + 0.6 * back + cack * 0.15, 0, 0, w);
    birdWings(c, 0.35 * back * w, Math.sin(t * 12) * back);
  },
  // ---- puffgrouse
  inflate: (c, t, w) => {
    const k = sm(0.12, 0.5, t), wob = Math.sin(t * 16) * 0.12 * (1 - sm(0.5, 1.2, t)) * k, s = 1 + (1.05 + wob) * k * w;
    c.scl('chest', s); c.scl('ribs', 1 + 0.25 * k * w);
    c.scl('neck', 1 / s); for (const sd of [-1, 1]) { c.scl('wing' + sd, 1 / s); c.scl('arm' + sd, 1 / s); }
    c.shift(0, sm(0.5, 2.2, t) * 1.4 * w + Math.sin(t * 2.2) * 0.05 * k, 0);
    birdWings(c, k * w, Math.sin(t * 20));
  },
  deflate: (c, t, w) => {
    const k = 1 - sm(0.0, 0.9, t), wob = Math.sin(t * 22) * 0.1 * k, s = 1 + (1.05 * k + wob) * w;
    c.scl('chest', s); c.scl('neck', 1 / s); for (const sd of [-1, 1]) { c.scl('wing' + sd, 1 / s); c.scl('arm' + sd, 1 / s); }
    c.shift(0, 1.4 * (1 - sm(0.0, 1.0, t)) * w, 0);
    c.tilt(0, 0, Math.sin(t * 7) * 0.4 * (1 - sm(0.6, 1.2, t)) * w);
  },
  // ---- snapjaw
  lunge: (c, t, w) => {
    const coil = sm(0, 0.44, t) * (1 - sm(0.5, 0.6, t)), strike = bump(0.48, 0.6, 1.0, t), snap = sm(0.6, 0.64, t), chew = Math.max(0, Math.sin((t - 0.9) * 14)) * bump(0.9, 1.0, 1.4, t);
    c.rigData.tail.forEach((ti, i) => c.rot(c.bonesArr[ti], 0, Math.sin(i * 1.3) * 0.5 * coil, 0, w));
    c.rot('neck', -0.35 * coil + 0.15 * strike, 0, 0, w); c.rot('head', -0.3 * coil, 0, 0, w);
    c.rot('jaw', (1.15 * sm(0.2, 0.45, t) * (1 - snap) + chew * 0.25), 0, 0, w);
    c.shift(0, 0.05 * strike * w, (-0.12 * coil + 0.55 * strike) * w);
  },
};
// species variants of a named motion
const SPECIES_MOTION: Partial<Record<CreatureId, Record<string, string>>> = { gulliath: { happy: 'happy_gulliath' } };
for (const id of Object.keys(SPECIES_MOTION) as CreatureId[]) for (const [clip, drive] of Object.entries(SPECIES_MOTION[id]!)) { const c = CREATURE_CFG[id].clips[clip]; if (c && !c.drive) c.drive = drive; }

void EYE_FRAMES; void _ax; void _up;

/** Build a creature for an animal def id (src/data/animals.ts). Unknown ids throw. */
export function buildCreature(id: string, opts: { outline?: boolean; shadows?: boolean } = {}): Creature {
  if (!(CREATURE_IDS as string[]).includes(id)) throw new Error('[creatures] unknown creature ' + id);
  return new Creature(id as CreatureId, opts);
}
