// SALTCROWN creatures (bestiary): hand-authored lowpix models (art/lowpix/creatures) rigged + animated in lowpix,
// loaded as GLBs (public/models/creatures) and driven here. API kept from the procedural version:
// buildCreature() is sync; the model swaps in as soon as its template has loaded (preloadCreatures() to avoid the pop).
// Clips: idle, walk, run, attack, hit, ko, happy (+ getup = ko reversed) and per-species specials (see bestiary/defs.ts).
// Events (onEvent / play({onEvent})): 'hit', 'release', 'step', 'end', 'puff:<node>' (idle ambience: nostril smoke...).
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { ANIMALS } from '../data/animals';
import type { AnimalDef } from '../data/types';
import type { AnimEvent } from './character';
import { CREATURE_CFG, EYE_FRAMES, type ClipCfg, type CreatureCfg, type EyeFrame } from './bestiary/defs';
import { clearTemplates, loadTemplate, templateNow, type CreatureTemplate } from './bestiary/loader';

export type CreatureId = 'woolwyrm' | 'crabbit' | 'bellowhog' | 'lanternray' | 'barnacow' | 'gulliath' | 'puffgrouse' | 'snapjaw';
export const CREATURE_IDS: CreatureId[] = ['woolwyrm', 'crabbit', 'bellowhog', 'lanternray', 'barnacow', 'gulliath', 'puffgrouse', 'snapjaw'];
export type EyeState = 'open' | 'blink' | 'happy' | 'angry' | 'ko' | 'wide' | 'sleep' | 'cross';
export interface CreaturePlayOpts { loop?: boolean; speed?: number; onEvent?: (e: AnimEvent) => void; dir?: THREE.Vector3; fade?: number }
export interface CreatureUpdateOpts { velocity?: THREE.Vector3 | null; lookAt?: THREE.Vector3 | null; inWater?: boolean }
export interface CreatureUniforms { uFlash: { value: THREE.Vector4 } }

/** Load creature models up front (all by default). Resolves when every template is ready. */
export function preloadCreatures(ids: readonly string[] = CREATURE_IDS): Promise<void> {
  return Promise.all(ids.filter((i) => CREATURE_CFG[i as CreatureId]).map((i) => loadTemplate(i as CreatureId).catch(() => null)))
    .then(() => undefined);
}
export function clearCreatureCache() { clearTemplates(); }

interface Act {
  name: string; clip: string; action: THREE.AnimationAction | null; cfg: ClipCfg; w: number; target: number; fade: number;
  prev: number; onEvent?: (e: AnimEvent) => void; hold: boolean; reverse: boolean; ended: boolean; loop?: boolean;
}
const LOCO = new Set(['idle', 'walk', 'run', 'sprint', 'swim', 'fly', 'hover']);
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4();
const FRAME_IX: Record<string, number> = Object.fromEntries(EYE_FRAMES.map((f, i) => [f, i]));

// glow spill decal: irradiance of a point light 0.45 r above a plane (h/(h²+r²)^1.5), windowed to 0 at the rim
let poolTex: THREE.Texture | null = null;
let poolGeo: THREE.BufferGeometry | null = null;
function poolAssets() {
  if (!poolTex) {
    const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d')!, img = g.createImageData(N, N), h = 0.45;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const r = Math.hypot((x + 0.5) / N * 2 - 1, (y + 0.5) / N * 2 - 1);
      const e = r >= 1 ? 0 : Math.pow(h * h / (h * h + r * r), 1.5) * (1 - r * r) ** 2;
      const i = (y * N + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(e * 255);
    }
    g.putImageData(img, 0, 0);
    poolTex = new THREE.CanvasTexture(c);
    poolGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  }
  return { tex: poolTex, geo: poolGeo! };
}

export class Creature {
  readonly root = new THREE.Group();
  /** scaled container (lowpix units -> metres); the model lives inside once loaded */
  readonly rig = new THREE.Group();
  readonly id: CreatureId;
  readonly def: AnimalDef | undefined;
  /** main (solid) skinned mesh; null until loaded */
  mesh: THREE.SkinnedMesh = null;
  skeleton: THREE.Skeleton = null;
  readonly bones: Record<string, THREE.Bone> = {};
  readonly uniforms: CreatureUniforms = { uFlash: { value: new THREE.Vector4(1, 1, 1, 0) } };
  readonly height: number;
  readonly radius: number;
  onEvent: ((e: AnimEvent, anim: string) => void) | null = null;
  /** resolves when the model is in */
  readonly ready: Promise<Creature>;
  loaded = false;

  private cfg: CreatureCfg;
  private T: CreatureTemplate | null = null;
  private meshes: THREE.SkinnedMesh[] = [];
  private mats: THREE.MeshStandardMaterial[] = [];
  private glowMats: THREE.MeshStandardMaterial[] = [];
  private eyeL: THREE.Texture | null = null; private eyeR: THREE.Texture | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private locoActs: Record<string, THREE.AnimationAction> = {};
  private locoW: Record<string, number> = {};
  private acts: Act[] = [];
  private forced: string | null = null;
  private speed = 0;
  private flying = false; private hover = 0; private wade = 0;
  private wet = 0; private wetShown = -1; private glowManual = 0; private glowNow = 0;
  private flashT = 0; private flashDur = 0.12;
  private baseEye: EyeState = 'open'; private eyeOver: EyeState | null = null; private eyeHold = 0;
  private blinkT = 2 + Math.random() * 2; private blinkL = 0; private blinkR = 0;
  private puffT = 2 + Math.random() * 3;
  private look = new THREE.Vector2(); private lookRest = new THREE.Quaternion(); private headBone: THREE.Bone | null = null;
  private pendingAttach: [THREE.Object3D, string][] = [];
  private pool: THREE.Mesh | null = null; private poolMat: THREE.MeshBasicMaterial | null = null; private poolBone: THREE.Bone | null = null;
  private t = Math.random() * 10;
  private wantShadows: boolean;

  constructor(id: CreatureId, opts: { outline?: boolean; shadows?: boolean } = {}) {
    this.id = id; this.def = ANIMALS[id];
    const cfg = CREATURE_CFG[id];
    if (!cfg) throw new Error('[creatures] no bestiary model for ' + id);
    this.cfg = cfg;
    this.height = cfg.height; this.radius = cfg.radius;
    this.wantShadows = opts.shadows !== false;
    this.rig.scale.setScalar(cfg.scale);
    this.root.add(this.rig);
    this.root.userData.creature = this;
    const now = templateNow(id);
    if (now) { this.mount(now); this.ready = Promise.resolve(this); }
    else this.ready = loadTemplate(id).then((t) => { this.mount(t); return this; });
  }

  // ---------------------------------------------------------------- assembly
  private mount(T: CreatureTemplate) {
    if (this.loaded) return;
    this.T = T;
    const model = skeletonClone(T.root);
    const sk: THREE.Skeleton[] = [];
    model.traverse((o) => {
      const b = o as THREE.Bone;
      if (b.isBone) this.bones[b.name] = b;
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) { this.meshes.push(m); sk.push(m.skeleton); }
    });
    // one skeleton for every material group (one bone texture update per frame)
    const shared = sk[0];
    for (const m of this.meshes) {
      if (m.skeleton !== shared) m.bind(shared, m.bindMatrix);
      const kind = m.userData.kind as string;
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      if (kind === 'eyeL' || kind === 'eyeR') {
        const tx = mat.map!.clone(); mat.map = tx;
        if (kind === 'eyeL') this.eyeL = tx; else this.eyeR = tx;
      }
      mat.userData.baseRough = mat.roughness;
      mat.userData.kind = kind;
      this.injectFlash(mat);
      m.material = mat; this.mats.push(mat);
      if (kind === 'glow') this.glowMats.push(mat);
      m.castShadow = this.wantShadows && m.castShadow;
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, this.cfg.height * 0.5 / this.cfg.scale, 0),
        (this.cfg.bound ?? this.cfg.height + this.cfg.radius * 2.5) / this.cfg.scale);
    }
    this.skeleton = shared;
    this.mesh = this.meshes.find((m) => m.userData.kind === 'solid') ?? this.meshes[0];
    this.rig.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    const L = this.cfg.loco;
    for (const n of new Set([L.idle, L.walk, L.run, L.swim, L.fly].filter(Boolean) as string[])) {
      const clip = T.clips.get(n);
      if (!clip) continue;
      const a = this.mixer.clipAction(clip);
      a.setLoop(THREE.LoopRepeat, Infinity); a.play(); a.setEffectiveWeight(n === L.idle ? 1 : 0);
      a.time = Math.random() * clip.duration;
      this.locoActs[n] = a; this.locoW[n] = n === L.idle ? 1 : 0;
    }
    this.headBone = this.bones[this.cfg.head] ?? null;
    if (this.headBone) this.lookRest.copy(this.headBone.quaternion);
    if (this.cfg.pool) {
      const P = poolAssets();
      this.poolMat = new THREE.MeshBasicMaterial({ map: P.tex, color: this.cfg.pool.color, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, opacity: this.cfg.pool.base, fog: true });
      this.pool = new THREE.Mesh(P.geo, this.poolMat);
      this.pool.renderOrder = 2; this.pool.scale.setScalar(this.cfg.pool.r); this.pool.name = 'glowPool';
      this.poolBone = this.bones[this.cfg.pool.node] ?? null;
      this.root.add(this.pool);
    }
    this.loaded = true;
    for (const [o, b] of this.pendingAttach.splice(0)) this.attach(o, b);
    // re-issue a one-shot requested before the model arrived
    for (const a of this.acts.splice(0)) this.play(a.name, { onEvent: a.onEvent, loop: a.loop });
    this.update(0.001);
  }

  private injectFlash(mat: THREE.MeshStandardMaterial) {
    const u = this.uniforms;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uFlash = u.uFlash;
      sh.fragmentShader = 'uniform vec4 uFlash;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance = mix(totalEmissiveRadiance, uFlash.rgb * 2.0, uFlash.a);');
    };
    mat.customProgramCacheKey = () => 'creatureFlash';
  }

  // ---------------------------------------------------------------- public API
  /** current clip name (one-shot if any, else locomotion) */
  get anim() {
    const a = this.topAct();
    if (a) return a.name;
    if (this.forced) return this.forced;
    let best = 'idle', bw = -1;
    for (const n in this.locoW) if (this.locoW[n] > bw) { bw = this.locoW[n]; best = n; }
    return best;
  }
  get specialName() { return this.cfg.special; }
  /** clip names available on this creature */
  get clips(): string[] { return this.T ? [...this.T.clips.keys()] : Object.keys(this.cfg.clips); }

  play(name: string, o: CreaturePlayOpts = {}) {
    const cfg = this.cfg;
    let clip = cfg.alias[name] ?? (name === this.def?.ability ? cfg.special : name);
    if (name === 'special') clip = cfg.special;
    if (LOCO.has(name) && (name === 'sprint' || !cfg.clips[clip] || cfg.clips[clip].loop) && Object.values(cfg.loco).includes(clip === 'sprint' ? cfg.loco.run : clip)) {
      this.forced = o.loop === false || clip === cfg.loco.idle ? null : name === 'sprint' ? 'sprint' : clip;
      for (const a of this.acts) { a.target = 0; a.fade = o.fade ?? 0.2; }
      return this;
    }
    if (clip === 'getup') {
      const ko = this.acts.find((a) => a.clip === (cfg.alias.ko ?? 'ko') && a.target > 0);
      if (ko && ko.action) { ko.reverse = true; ko.hold = false; ko.action.paused = false; ko.action.timeScale = -1.5; ko.name = 'getup'; }
      return this;
    }
    const cc = cfg.clips[clip] ?? {};
    if (!this.T) {
      this.acts.push({ name, clip, action: null, cfg: cc, w: 0, target: 1, fade: 0, prev: 0, onEvent: o.onEvent, hold: false, reverse: false, ended: false, loop: o.loop });
      return this;
    }
    const ac = this.T.clips.get(clip);
    if (!ac) { console.warn('[creatures] unknown anim', this.id, name); return this; }
    const fade = o.fade ?? cc.fade ?? 0.12;
    for (const a of this.acts) { a.target = 0; a.fade = fade; }
    this.forced = null;
    const action = this.mixer!.clipAction(ac);
    const loop = o.loop ?? !!cc.loop;
    action.reset();
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = true;
    action.timeScale = o.speed ?? 1;
    action.setEffectiveWeight(0);
    action.play();
    this.acts = this.acts.filter((a) => a.action !== action);
    this.acts.push({ name, clip, action, cfg: cc, w: 0, target: 1, fade, prev: -1e-4, onEvent: o.onEvent, hold: !!cc.hold && !loop, reverse: false, ended: false, loop });
    if (this.acts.length > 4) for (const a of this.acts.splice(0, this.acts.length - 4)) a.action?.stop();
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
  /** flyers: take off / land (fly clip becomes the locomotion) */
  setFlying(on: boolean) { this.flying = on; return this; }
  setWet(v = 1) { this.wet = Math.max(0, Math.min(1, v)); return this; }
  flash(color: THREE.ColorRepresentation = 0xffffff, dur = 0.12) {
    const c = new THREE.Color(color); this.uniforms.uFlash.value.set(c.r, c.g, c.b, 1); this.flashT = this.flashDur = dur; return this;
  }
  /** manual extra glow (mouth embers / lantern belly / lure); clips add their own keys on top */
  glow(v: number) { this.glowManual = v; return this; }
  /** world position of the mouth (fireballs, bites, pickups) */
  mouthPos(out = new THREE.Vector3()) {
    const b = this.bones[this.cfg.mouth.node];
    if (!b) return out.copy(this.root.position).setY(this.root.position.y + this.height * 0.6);
    b.updateWorldMatrix(true, false);
    return out.fromArray(this.cfg.mouth.p).applyMatrix4(b.matrixWorld);
  }
  /** point above the head (bubbles / bars) */
  headTop(out = new THREE.Vector3()) {
    if (this.headBone) { this.headBone.updateWorldMatrix(true, false); out.setFromMatrixPosition(this.headBone.matrixWorld); }
    else out.copy(this.root.position);
    out.y = Math.max(out.y, this.root.position.y + this.height * 0.85) + 0.25;
    return out;
  }
  bonePos(bone: string, out = new THREE.Vector3()) {
    const b = this.bones[bone];
    if (!b) return this.root.getWorldPosition(out);
    b.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(b.matrixWorld);
  }
  /** parent obj (sized in metres) to a part joint */
  attach(obj: THREE.Object3D, bone: string) {
    const b = this.bones[bone];
    if (!b) { if (!this.loaded) this.pendingAttach.push([obj, bone]); this.root.add(obj); return obj; }
    let holder = b.children.find((c) => c.userData.creatureHolder);
    if (!holder) { holder = new THREE.Object3D(); holder.userData.creatureHolder = true; holder.scale.setScalar(1 / this.cfg.scale); b.add(holder); }
    holder.add(obj);
    return obj;
  }
  dispose() {
    this.root.removeFromParent();
    this.mixer?.stopAllAction();
    for (const m of this.mats) m.dispose();
    this.eyeL?.dispose(); this.eyeR?.dispose();
    this.poolMat?.dispose();
  }
  get tris() { return this.T?.tris ?? 0; }
  get atlas(): THREE.Texture | null { return this.T?.atlas ?? null; }

  // ---------------------------------------------------------------- update
  update(dt: number, o: CreatureUpdateOpts = {}) {
    dt = Math.min(dt, 0.1);
    if (dt <= 0) return;
    this.t += dt;
    if (!this.loaded) return;
    const cfg = this.cfg, L = cfg.loco;
    if (o.velocity) this.speed = Math.hypot(o.velocity.x, o.velocity.z);
    else if (o.velocity === null) this.speed = 0;
    const swimming = !!o.inWater && !!L.swim;
    // --- locomotion: pick a clip, scale its playback to the ground speed
    let want = L.idle, ts = 1;
    const f = this.forced;
    if (f) want = f === 'sprint' ? L.run : this.locoActs[f] ? f : f === 'swim' ? L.swim ?? L.walk : f === 'fly' || f === 'hover' ? L.fly ?? L.idle : f;
    else if (this.flying && L.fly) { want = L.fly; ts = 0.85 + (this.speed / Math.max(L.runSpeed, 0.1)) * 0.5; }
    else if (swimming) { want = L.swim!; ts = 0.7 + (this.speed / Math.max(L.walkSpeed, 0.1)) * 0.5; }
    else if (this.speed > L.walkSpeed * 1.6) { want = L.run; ts = this.speed / L.runSpeed; }
    else if (this.speed > 0.12) { want = L.walk; ts = this.speed / L.walkSpeed; }
    if (f === 'sprint') ts = 1.35;
    if (!this.locoActs[want]) want = L.idle;
    ts = Math.max(0.5, Math.min(ts, 2.2));
    const topW = Math.min(1, this.acts.reduce((s, a) => s + a.w, 0));
    const k = 1 - Math.exp(-dt * 8);
    for (const n in this.locoActs) {
      const w = this.locoW[n] + ((n === want ? 1 : 0) - this.locoW[n]) * k;
      this.locoW[n] = w;
      this.locoActs[n].setEffectiveWeight(w * (1 - topW));
      this.locoActs[n].setEffectiveTimeScale(n === want ? ts : 1);
    }
    // --- one-shots: fades
    for (const a of this.acts) {
      if (!a.action) continue;
      const step = dt / Math.max(a.fade, 1e-3);
      a.w = a.target > a.w ? Math.min(a.target, a.w + step) : Math.max(a.target, a.w - step);
      a.action.setEffectiveWeight(a.w);
    }
    if (this.headBone) this.headBone.quaternion.copy(this.lookRest);
    this.mixer!.update(dt);
    // --- events + ends
    for (const a of this.acts) {
      if (!a.action || a.target <= 0) continue;
      const tm = a.action.time, dur = a.action.getClip().duration;
      if (!a.reverse) for (const [et, ev] of a.cfg.ev ?? []) {
        if (tm >= a.prev ? et > a.prev && et <= tm : et > a.prev || et <= tm) this.emit(ev, a);
      }
      a.prev = tm;
      const loop = a.action.loop === THREE.LoopRepeat;
      if (a.reverse) { if (tm <= 0.02) { a.target = 0; a.fade = 0.25; } }
      else if (!loop && !a.hold && !a.ended && tm >= dur - Math.min(a.fade, 0.25)) { a.ended = true; a.target = 0; a.fade = Math.max(a.fade, 0.18); this.emit('end', a); }
      else if (!loop && a.hold && !a.ended && tm >= dur) { a.ended = true; this.emit('end', a); }
    }
    for (let i = this.acts.length - 1; i >= 0; i--) {
      const a = this.acts[i];
      if (a.target === 0 && a.w <= 0) { a.action?.stop(); this.acts.splice(i, 1); }
    }
    // --- look-at (additive head turn on top of the clip)
    if (this.headBone && cfg.look) {
      let yaw = 0, pitch = 0;
      if (o.lookAt) {
        this.root.updateWorldMatrix(true, false);
        _v.copy(o.lookAt).applyMatrix4(_m.copy(this.root.matrixWorld).invert());
        yaw = Math.atan2(_v.x, _v.z); pitch = -Math.atan2(_v.y - this.height * 0.7, Math.hypot(_v.x, _v.z));
        const Y = THREE.MathUtils.degToRad(cfg.look.yaw), P = THREE.MathUtils.degToRad(cfg.look.pitch);
        yaw = Math.max(-Y, Math.min(Y, yaw)); pitch = Math.max(-P, Math.min(P, pitch));
      }
      const kk = 1 - Math.exp(-dt * 5);
      this.look.x += (yaw - this.look.x) * kk; this.look.y += (pitch - this.look.y) * kk;
      if (Math.abs(this.look.x) + Math.abs(this.look.y) > 1e-3) this.headBone.quaternion.premultiply(_q.setFromEuler(_e.set(this.look.y, this.look.x, 0, 'YXZ')));
    }
    // --- hover (flyers)
    this.hover += ((this.flying ? 1 : 0) - this.hover) * (1 - Math.exp(-dt * 2.5));
    // waders (no swim clip) sink a third of their height in water
    this.wade += ((o.inWater && !L.swim && !L.fly && !this.flying ? 1 : 0) - this.wade) * (1 - Math.exp(-dt * 3));
    if (o.inWater) this.wet = 1;
    this.rig.position.y = this.hover * (cfg.loco.fly ? 1.4 : 0) + (this.flying ? Math.sin(this.t * 2.1) * 0.06 : 0) - this.wade * this.height * 0.3;
    // --- idle ambience (nostril smoke, bubbles)
    if (cfg.puff && !this.topAct() && (this.puffT -= dt) <= 0) {
      this.puffT = cfg.puff.every * (0.7 + Math.random() * 0.6);
      for (const n of cfg.puff.nodes) this.onEvent?.('puff:' + n, this.anim);
    }
    this.updateEyes(dt);
    this.updateMats(dt);
  }

  private topAct(): Act | null {
    let best: Act | null = null;
    for (const a of this.acts) if (a.target > 0 && (!best || a.w >= best.w)) best = a;
    return best;
  }
  private emit(ev: string, a: Act) { a.onEvent?.(ev); this.onEvent?.(ev, a.name); }

  private eyeNow(): EyeState {
    if (this.eyeOver) return this.eyeOver;
    const a = this.topAct();
    if (a && a.action && a.cfg.eyes) {
      let s: EyeFrame | null = null;
      for (const [t, e] of a.cfg.eyes) if (a.action.time >= t) s = e;
      if (s) return s as EyeState;
    }
    if (this.forced === 'sleep') return 'sleep';
    return this.baseEye;
  }
  private updateEyes(dt: number) {
    if (this.eyeHold > 0 && (this.eyeHold -= dt) <= 0) this.eyeOver = null;
    const s = this.eyeNow();
    if ((s === 'open' || s === 'angry' || s === 'wide' || s === 'cross') && (this.blinkT -= dt) <= 0) {
      this.blinkT = 1.8 + Math.random() * 3.6;
      this.blinkL = 0.13; this.blinkR = 0.13 + 0.07 + Math.random() * 0.05;  // the right eye always lags a beat behind
    }
    this.blinkL = Math.max(0, this.blinkL - dt); this.blinkR = Math.max(0, this.blinkR - dt);
    const n = EYE_FRAMES.length, fs = FRAME_IX[s] ?? 0;
    if (this.eyeL) this.eyeL.offset.x = (this.blinkL > 0 ? FRAME_IX.blink : fs) / n;
    if (this.eyeR) this.eyeR.offset.x = (this.blinkR > 0 && this.blinkR < 0.13 ? FRAME_IX.blink : fs) / n;
  }
  private updateMats(dt: number) {
    let g = 0;
    const a = this.topAct();
    if (a && a.action && a.cfg.glow) g = keyAt(a.cfg.glow, a.action.time) * a.w;
    g += this.glowManual + 0.18 * Math.sin(this.t * 1.7) + 0.1 * Math.sin(this.t * 4.3);
    this.glowNow += (g - this.glowNow) * (1 - Math.exp(-dt * 10));
    for (const m of this.glowMats) m.emissiveIntensity = this.cfg.glowBase * Math.max(0.15, 1 + this.glowNow);
    if (this.pool && this.poolBone) {
      this.poolBone.updateWorldMatrix(true, false);
      _v.setFromMatrixPosition(this.poolBone.matrixWorld);
      this.root.updateWorldMatrix(true, false);
      this.root.worldToLocal(_v);
      const up = Math.max(0, _v.y), pc = this.cfg.pool!;
      this.pool.position.set(_v.x, 0.03, _v.z);
      this.pool.scale.setScalar(pc.r * (0.55 + 0.45 * Math.min(1.6, up / 0.9)));
      this.poolMat!.opacity = pc.base * Math.max(0, 1 + this.glowNow) / (0.6 + 0.4 * Math.min(1.6, up / 0.9));
    }
    if (this.flashT > 0) { this.flashT -= dt; this.uniforms.uFlash.value.w = Math.max(0, this.flashT / this.flashDur); }
    if (Math.abs(this.wet - this.wetShown) > 0.01) {
      this.wetShown = this.wet;
      for (const m of this.mats) {
        if (m.userData.kind === 'glow') continue;
        m.roughness = m.userData.baseRough * (1 - 0.55 * this.wet);
        m.color.setScalar(1 - 0.28 * this.wet);
      }
    }
  }
}

function keyAt(ks: [number, number][], t: number) {
  if (t <= ks[0][0]) return ks[0][1];
  for (let i = 1; i < ks.length; i++) if (t <= ks[i][0]) { const [t0, a] = ks[i - 1], [t1, b] = ks[i]; return a + ((b - a) * (t - t0)) / Math.max(t1 - t0, 1e-6); }
  return ks[ks.length - 1][1];
}

/** Build a creature for an animal def id (src/data/animals.ts). Creatures without a bestiary model yet throw. */
export function buildCreature(id: string, opts: { outline?: boolean; shadows?: boolean } = {}): Creature {
  if (!(CREATURE_IDS as string[]).includes(id)) throw new Error('[creatures] unknown creature ' + id);
  return new Creature(id as CreatureId, opts);
}
