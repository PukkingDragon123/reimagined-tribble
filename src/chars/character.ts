// Character: a skinned, segmented humanoid built from a CharLook. One SkinnedMesh (+ its ink hull) per character.
// Animation = procedural gait (IK-planted feet, hips at the highest reachable height, pelvis sway / yaw / roll, arm
// swing) + idle personality overlays + keyframed action clips crossfaded on top, + look-at, spring secondaries
// (hair, tails, ears, belly, antenna, wings), verlet coat cloth and a verlet ragdoll.
import * as THREE from 'three';
import type { CharLook } from '../data/types';
import { addOutline } from '../gfx/toon';
import { BONES, BONE_INDEX, proportions, joints, bodySegments, type Prop } from './body';
import { buildMesh, type BuiltMesh, type Seg } from './mesh';
import { hairSegments, beardSegments, hatSegments, outfitSegments } from './dress';
import { raceSegments, weaponSegments, WEAPON_CLASS, dualWield, type WeaponClass } from './parts';
import { paintAtlas, type PaintCtx } from './paint';
import { paintFace, type FaceState, type Expr } from './face';
import type { Pix } from './pix';
import { charMaterial, type CharUniforms } from './material';
import { CLIPS, clipFor, LOCO, type Clip } from './anims';
import { SkinnedCloth } from './cloth';
import { Ragdoll } from './ragdoll';

export type AnimEvent = 'hit' | 'release' | 'step' | 'land' | 'end' | string;
export interface PlayOpts { loop?: boolean; speed?: number; onEvent?: (e: AnimEvent) => void; dir?: THREE.Vector3; fade?: number; hold?: boolean }
export interface UpdateOpts { velocity?: THREE.Vector3 | null; lookAt?: THREE.Vector3 | null; inWater?: boolean; talking?: boolean }
export interface CharOpts {
  /** idle personality: proud, serious, nervous, lazy, hyper, cocky, aloof, sly, cute, feral, robot, guard */
  personality?: string; seed?: number; outline?: boolean; shadows?: boolean; weapon?: string | null; inkColor?: number;
}

// ------------------------------------------------------------------ templates (geometry + painted atlas per look)
interface Template { P: Prop; J: Record<string, [number, number, number]>; built: BuiltMesh; pix: Pix; ctx: PaintCtx; wclass: WeaponClass; cloth: boolean; key: string }
const templates = new Map<string, Template>();
export function lookKey(look: CharLook, weapon?: string | null) { return JSON.stringify(look) + '|' + (weapon === undefined ? look.weapon : weapon); }
export function getTemplate(look: CharLook, weapon?: string | null): Template {
  const key = lookKey(look, weapon);
  let T = templates.get(key);
  if (T) return T;
  const P = proportions(look);
  const segs: Seg[] = bodySegments(P);
  raceSegments(P, segs); outfitSegments(P, segs); hairSegments(P, segs); beardSegments(P, segs); hatSegments(P, segs);
  const w = weapon === undefined ? look.weapon : weapon;
  weaponSegments(P, segs, w || undefined);
  const face = { hw: P.hw, crown: P.crown, chin: P.chin, px: 38 };
  let built = buildMesh(segs, BONE_INDEX, 128, face, 120);
  const sf = built.faces.find((f) => f.kind === 'side');
  const dens = sf ? sf.dens! / (sf.seg.dens || 1) : 100;
  if (dens < 62) built = buildMesh(segs, BONE_INDEX, 256, { ...face, px: 46 }, 120);
  const seed = hashStr(key);
  const { pix, ctx } = paintAtlas(P, built, seed);
  T = { P, J: joints(P), built, pix, ctx, wclass: WEAPON_CLASS[w || 'none'] ?? 'blade', cloth: built.cloth[1] > 0, key };
  templates.set(key, T);
  return T;
}
export function clearCharCache() { for (const T of templates.values()) { T.built.geometry.dispose(); T.pix.dispose(); } templates.clear(); }
function hashStr(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 100000; }

// ------------------------------------------------------------------ helpers
const NB = BONES.length;
const MIRROR = new Uint8Array(NB);
const ORDER: THREE.EulerOrder[] = [];
BONES.forEach(([b], i) => {
  MIRROR[i] = /R\d?$/.test(b) && b !== 'chest' ? 1 : 0;
  ORDER[i] = /^(arm|thigh)/.test(b) ? 'ZXY' : /^wing/.test(b) ? 'YXZ' : 'YXZ';
});
const BI = BONE_INDEX;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4();
const ease = (e: string | undefined, u: number) => e === 'in' ? u * u * u : e === 'out' ? 1 - (1 - u) * (1 - u) * (1 - u) : e === 'lin' ? u : e === 'snap' ? 1 - Math.pow(1 - u, 5) : e === 'hold' ? 0 : smooth(u);

/** a compiled clip: bone indices + per-key flat float arrays */
interface Compiled { bones: number[]; keys: { t: number; e?: string; v: Float32Array }[]; has: { hips: boolean; hr: boolean; root: boolean; rr: boolean; fL: boolean; fR: boolean; wing: boolean }; fk: boolean }
const compiled = new WeakMap<Clip, Compiled>();
const EXTRA = 3 + 3 + 3 + 3 + 4 + 4 + 1; // hips hr root rr fL fR wing
function compile(c: Clip): Compiled {
  let C = compiled.get(c);
  if (C) return C;
  const set = new Set<number>();
  const has = { hips: false, hr: false, root: false, rr: false, fL: false, fR: false, wing: false };
  for (const [, k] of c.keys) {
    for (const b in k.b || {}) if (BI[b] !== undefined) set.add(BI[b]);
    for (const h of Object.keys(has) as (keyof typeof has)[]) if ((k as Record<string, unknown>)[h] !== undefined) has[h] = true;
  }
  const bones = [...set].sort((a, b) => a - b);
  const keys = c.keys.map(([t, k, e]) => {
    const v = new Float32Array(bones.length * 3 + EXTRA);
    bones.forEach((bi, n) => { const e3 = k.b?.[BONES[bi][0]]; if (e3) { v[n * 3] = e3[0]; v[n * 3 + 1] = e3[1]; v[n * 3 + 2] = e3[2]; } });
    let o = bones.length * 3;
    const put = (a: number[] | undefined, n: number) => { if (a) for (let i = 0; i < n; i++) v[o + i] = a[i]; o += n; };
    put(k.hips, 3); put(k.hr, 3); put(k.root, 3); put(k.rr, 3); put(k.fL, 4); put(k.fR, 4);
    v[o] = k.wing ?? (has.wing ? 0 : 0);
    return { t, e, v };
  });
  // wing: keys without a value hold the previous one
  if (has.wing) { let last = 0; c.keys.forEach(([, k], i) => { if (k.wing !== undefined) last = k.wing; keys[i].v[keys[i].v.length - 1] = last; }); }
  C = { bones, keys, has, fk: c.legs === 'fk' };
  compiled.set(c, C);
  return C;
}

interface Layer { name: string; clip: Clip; C: Compiled; t: number; w: number; target: number; fade: number; speed: number; loop: boolean; hold: boolean; onEvent?: (e: AnimEvent) => void; idle?: boolean; done: boolean; buf: Float32Array }
interface Spring { x: number; z: number; vx: number; vz: number }
const spring = (): Spring => ({ x: 0, z: 0, vx: 0, vz: 0 });
const PERSONALITY_IDLE: Record<string, string> = { proud: 'idle_proud', serious: 'idle_serious', nervous: 'idle_nervous', lazy: 'idle_lazy', hyper: 'idle_hyper', cocky: 'idle_cocky', aloof: 'idle_aloof', sly: 'idle_sly', cute: 'idle_cute', feral: 'idle_feral', robot: 'idle_robot', guard: 'idle_guard' };

export class Character {
  readonly root = new THREE.Group();
  readonly rig = new THREE.Group();
  readonly look: CharLook;
  readonly P: Prop;
  readonly mesh: THREE.SkinnedMesh;
  readonly skeleton: THREE.Skeleton;
  readonly bones: Record<string, THREE.Bone> = {};
  readonly uniforms: CharUniforms;
  readonly height: number;
  readonly radius: number;
  readonly weaponClass: WeaponClass;
  /** called for every clip event (hit / release / step / land / end) */
  onEvent: ((e: AnimEvent, anim: string) => void) | null = null;
  personality: string;

  private T: Template;
  private pix: Pix;
  private tex: THREE.Texture;
  private geo: THREE.BufferGeometry;
  private restPos: THREE.Vector3[] = [];
  private E = new Float32Array(NB * 3);
  private Efk = new Float32Array(NB * 3);
  private layers: Layer[] = [];
  private loco: 'idle' | 'walk' | 'run' | 'sprint' = 'idle';
  private k: number;
  private t = 0;
  private seed: number;
  // gait state
  private phase = 0.05; private spd = 0; private walkW = 0; private walkV = 0; private runW = 0;
  private feet = [{ x: 0, y: 0, z: 0, p: 0 }, { x: 0, y: 0, z: 0, p: 0 }];
  private hipsY = 0; private hipsYV = 0; private shift = 0; private shiftV = 0; private shiftT = 2; private shiftTarget = 0;
  private glance = [0, 0]; private glanceT = 1; private glanceTarget = [0, 0];
  private prevPos = new THREE.Vector3(); private hasPrev = false; private vel = new THREE.Vector3(); private acc = new THREE.Vector3();
  private prevYaw: number | null = null; private yawRate = 0;
  private thighLen: number; private shinLen: number;
  private lastStep = [false, false];
  private look2 = [0, 0];
  // secondary
  private hairS = [spring(), spring(), spring()]; private tailS = [spring(), spring(), spring()]; private earS = [spring(), spring()];
  private antS = spring(); private bellyS = { y: 0, v: 0 }; private hipsVY = 0; private prevHipsY = 0;
  private wingState: 'fold' | 'spread' | 'flap' | 'glide' = 'fold'; private wingW = 0; private flapT = 0;
  // face
  private face: FaceState = { expr: 'neutral', blink: 0, mouth: 0, look: 0 };
  private painted = '';
  private baseExpr: string = 'neutral';
  private exprHold = 0; private exprOverride: string | null = null;
  private blinkT = 2; private mouthT = 0;
  // fx
  private flashT = 0; private flashDur = 0.12; private wet = 0;
  private holders: Record<string, THREE.Object3D | null> = { L: null, R: null };
  private cloth: SkinnedCloth | null = null;
  private rd: Ragdoll | null = null;
  private recoverT = 0; private recoverQ: THREE.Quaternion[] | null = null;

  constructor(look: CharLook, opts: CharOpts = {}) {
    this.look = look;
    const T = this.T = getTemplate(look, opts.weapon);
    const P = this.P = T.P;
    this.k = P.H / 1.72;
    this.seed = opts.seed ?? Math.floor(Math.random() * 1e6);
    this.weaponClass = T.wclass;
    this.personality = opts.personality ?? defaultPersonality(look);
    // ---- skeleton
    const list: THREE.Bone[] = [];
    for (const [name, parent] of BONES) {
      const b = new THREE.Bone(); b.name = name;
      const j = T.J[name], pj = parent ? T.J[parent] : [0, 0, 0];
      b.position.set(j[0] - pj[0], j[1] - pj[1], j[2] - pj[2]);
      if (parent) this.bones[parent].add(b);
      this.bones[name] = b; list.push(b); this.restPos.push(b.position.clone());
    }
    this.thighLen = T.J.thighL[1] - T.J.shinL[1];
    this.shinLen = T.J.shinL[1] - T.J.footL[1];
    this.rig.add(this.bones.hips);
    this.bones.hips.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(list);
    // ---- geometry (own position buffer when the coat cloth rewrites it)
    this.geo = T.built.geometry;
    if (T.cloth) {
      const g = new THREE.BufferGeometry();
      for (const n of Object.keys(T.built.geometry.attributes)) g.setAttribute(n, T.built.geometry.attributes[n]);
      g.setAttribute('position', (T.built.geometry.attributes.position as THREE.BufferAttribute).clone());
      g.setIndex(T.built.geometry.index); g.boundingSphere = T.built.geometry.boundingSphere;
      this.geo = g;
    }
    this.pix = T.pix.clone();
    this.tex = this.pix.texture();
    const m = charMaterial(this.tex, { shimmer: P.gill ? 1 : 0 });
    this.uniforms = m.u;
    this.mesh = new THREE.SkinnedMesh(this.geo, m.mat);
    this.mesh.castShadow = opts.shadows !== false; this.mesh.receiveShadow = true;
    this.rig.add(this.mesh);
    this.mesh.bind(this.skeleton);
    if (opts.outline !== false) addOutline(this.mesh, opts.inkColor ?? 0x1a1210, 0.012 * (P.giant ? 1.15 : 1));
    const bs = new THREE.Sphere(new THREE.Vector3(0, P.H * 0.5, 0), P.H * 1.25 + (P.sky ? P.B * 0.8 : 0));
    this.mesh.traverse((o) => { const s = o as THREE.SkinnedMesh; if (s.isSkinnedMesh) { s.boundingSphere = bs; } });
    this.root.add(this.rig);
    this.root.userData.character = this;
    this.height = P.H;
    this.radius = Math.max(P.shX + P.armX * 1.6, P.hipsX * 1.4, 0.18) * (P.giant ? 1.05 : 1);
    if (T.cloth) this.cloth = new SkinnedCloth(this);
    // pose init
    this.hipsY = T.J.hips[1];
    for (let s = 0; s < 2; s++) { const F = this.feet[s]; F.x = (s ? -1 : 1) * P.hipX; F.y = P.ankleY; F.z = 0; }
    this.baseExpr = this.personality === 'serious' ? 'serious' : 'neutral';
    if (P.sky || look.extra?.wings) this.wingState = 'fold';
    this.repaintFace(true);
    this.update(0.016);
  }

  // ================================================================== public API
  get anim() { const a = this.layers.find((l) => !l.idle && l.target > 0); return a ? a.name : this.loco; }
  /** play an animation; locomotion names (idle/walk/run/sprint) just set the gait mode */
  play(name: string, o: PlayOpts = {}) {
    if (LOCO.has(name)) { this.loco = name as 'idle'; for (const l of this.layers) if (!l.idle) l.target = 0; return this; }
    if (name === 'hit') name = this.hitDir(o.dir);
    const clip = clipFor(name, this.weaponClass) ?? clipFor(name.replace(/^attack$/, 'attack_slash'), this.weaponClass);
    if (!clip) { console.warn('[chars] unknown anim', name); return this; }
    const fade = o.fade ?? clip.fade ?? 0.1;
    for (const l of this.layers) if (!l.idle) { l.target = 0; l.fade = fade; }
    const C = compile(clip);
    const sp = (o.speed ?? 1) * (this.P.giant && !o.speed ? 0.85 : 1);
    this.layers.push({ name, clip, C, t: 0, w: 0, target: 1, fade, speed: sp, loop: o.loop ?? !!clip.loop, hold: o.hold ?? !!clip.hold, onEvent: o.onEvent, done: false, buf: new Float32Array(C.bones.length * 3 + EXTRA) });
    if (this.layers.length > 6) this.layers.splice(0, this.layers.length - 6);
    if (clip.expr) this.exprOverride = clip.expr;
    return this;
  }
  stop(name?: string) { for (const l of this.layers) if (!l.idle && (!name || l.name === name)) { l.target = 0; } return this; }
  isPlaying(name: string) { return this.layers.some((l) => l.name === name && l.target > 0); }
  setExpression(expr: Expr | string, hold = 0) { if (hold > 0) { this.exprOverride = expr; this.exprHold = hold; } else { this.baseExpr = expr; this.exprOverride = null; this.exprHold = 0; } return this; }
  setWings(state: 'fold' | 'spread' | 'flap' | 'glide') { this.wingState = state; return this; }
  setWet(v = 1) { this.wet = clamp(v, 0, 1); return this; }
  flash(color: THREE.ColorRepresentation = 0xffffff, dur = 0.12) { const c = new THREE.Color(color); this.uniforms.uFlash.value.set(c.r, c.g, c.b, 1); this.flashT = this.flashDur = dur; return this; }
  /** dynamic glow channel (painted 'belly' glow on creatures); 0 off */
  glow(v: number) { this.uniforms.uGlowD.value = v; return this; }
  attach(obj: THREE.Object3D, bone: string) { (this.bones[bone] ?? this.bones.hips).add(obj); return obj; }
  /** put a mesh in a hand (authored along +z out of the fist); hides the built-in weapon on that side. null restores it. */
  hold(obj: THREE.Object3D | null, hand: 'L' | 'R' = 'R') {
    const prop = this.bones['prop' + hand], handB = this.bones['hand' + hand];
    const old = this.holders[hand]; if (old) handB.remove(old);
    if (!obj) { prop.scale.setScalar(1); this.holders[hand] = null; return this; }
    const h = new THREE.Object3D(); h.position.copy(prop.position); h.add(obj); handB.add(h);
    this.holders[hand] = h; prop.scale.setScalar(1e-4);
    return this;
  }
  /** hide / show the built-in weapons */
  sheathe(on = true) { for (const s of ['L', 'R']) if (!this.holders[s]) this.bones['prop' + s].scale.setScalar(on ? 1e-4 : 1); return this; }
  /** go limp: verlet ragdoll from the current pose; impulse in world m/s */
  ragdoll(impulse?: THREE.Vector3) { this.root.updateMatrixWorld(true); this.rd = new Ragdoll(this); if (impulse) this.rd.kick(impulse); this.setExpression('ko', 1e9); return this; }
  get ragdolled() { return !!this.rd; }
  /** stand back up from the ragdoll (moves root to where the body lies, plays a get-up) */
  recover() {
    if (!this.rd) return this;
    const info = this.rd.restInfo();
    this.rd.dispose(); this.rd = null;
    // move the root under the pelvis, face the way the body lies
    this.root.position.x = info.pos.x; this.root.position.z = info.pos.z;
    this.root.rotation.y = info.yaw;
    this.recoverQ = this.skeleton.bones.map((b) => b.quaternion.clone());
    this.recoverT = 0.35;
    this.rig.position.set(0, 0, 0); this.rig.quaternion.identity();
    this.exprOverride = null; this.exprHold = 0;
    this.layers.length = 0;
    this.play('getup');
    return this;
  }
  dispose() {
    this.root.removeFromParent();
    (this.mesh.material as THREE.Material).dispose(); this.tex.dispose();
    if (this.geo !== this.T.built.geometry) { (this.geo.attributes.position as THREE.BufferAttribute).array = new Float32Array(0); this.geo.dispose(); }
    this.cloth = null; this.rd = null;
  }
  /** world position of a bone (e.g. 'handR', 'head') */
  bonePos(bone: string, out = new THREE.Vector3()) { return (this.bones[bone] ?? this.bones.hips).getWorldPosition(out); }
  /** point above the head (for bubbles / bars) */
  headTop(out = new THREE.Vector3()) { this.bones.head.getWorldPosition(out); out.y += (this.P.crown - this.T.J.head[1]) * 1.15 + (this.look.hat && this.look.hat !== 'none' ? this.P.hu * 0.4 : 0); return out; }
  /** private: template data for cloth/ragdoll/portrait */
  get template() { return this.T; }
  get restOffsets() { return this.restPos; }

  // ================================================================== update
  update(dt: number, o: UpdateOpts = {}) {
    dt = Math.min(dt, 0.1);
    if (dt <= 0) return;
    this.t += dt;
    const u = this.uniforms;
    u.uTime.value = this.t;
    if (this.flashT > 0) { this.flashT -= dt; u.uFlash.value.w = Math.max(0, this.flashT / this.flashDur); }
    if (this.wet > 0) { this.wet = Math.max(0, this.wet - dt / 24); }
    u.uWet.value = o.inWater ? 1 : this.wet;
    if (o.inWater) this.wet = 1;
    if (this.rd) { this.rd.step(dt); this.rd.apply(); this.faceTick(dt, !!o.talking); return; }
    this.trackRoot(dt, o.velocity ?? null);
    this.tickLayers(dt, o);
    this.compose(dt, o);
    if (this.recoverQ && this.recoverT > 0) {
      this.recoverT -= dt; const w = smooth(this.recoverT / 0.35);
      this.skeleton.bones.forEach((b, i) => b.quaternion.slerp(this.recoverQ![i], w));
      if (this.recoverT <= 0) this.recoverQ = null;
    }
    this.faceTick(dt, !!o.talking || this.layers.some((l) => l.clip.talk && l.w > 0.5));
    if (this.cloth) { this.root.updateMatrixWorld(true); this.cloth.step(dt); }
  }

  private trackRoot(dt: number, vel: THREE.Vector3 | null) {
    const yaw = this.root.rotation.y;
    if (this.prevYaw === null) this.prevYaw = yaw;
    const yr = wrap(yaw - this.prevYaw) / dt; this.prevYaw = yaw;
    this.yawRate = lerp(this.yawRate, yr, 1 - Math.exp(-dt * 8));
    const pos = this.root.position;
    if (vel) { _v.copy(vel); }
    else if (this.hasPrev) _v.subVectors(pos, this.prevPos).divideScalar(dt);
    else _v.set(0, 0, 0);
    if (this.hasPrev) this.acc.subVectors(_v, this.vel).divideScalar(dt).clampLength(0, 30);
    this.vel.lerp(_v, 1 - Math.exp(-dt * 20));
    this.prevPos.copy(pos); this.hasPrev = true;
  }

  private hitDir(dir?: THREE.Vector3) {
    if (!dir) return 'hit_front';
    // dir = direction the blow travels (world); compare with facing
    const yaw = this.root.rotation.y;
    const lx = dir.x * Math.cos(yaw) - dir.z * Math.sin(yaw), lz = dir.x * Math.sin(yaw) + dir.z * Math.cos(yaw);
    if (Math.abs(lz) > Math.abs(lx)) return lz < 0 ? 'hit_front' : 'hit_back';
    return lx < 0 ? 'hit_left' : 'hit_right';
  }

  private tickLayers(dt: number, o: UpdateOpts) {
    // idle personality overlay: fades with walking and with any action
    const idleName = PERSONALITY_IDLE[this.personality];
    let idle = this.layers.find((l) => l.idle);
    if (idleName && !idle && CLIPS[idleName]) {
      const clip = CLIPS[idleName], C = compile(clip);
      idle = { name: idleName, clip, C, t: (this.seed % 97) / 10, w: 0, target: 1, fade: 0.4, speed: 1, loop: true, hold: false, idle: true, done: false, buf: new Float32Array(C.bones.length * 3 + EXTRA) };
      this.layers.unshift(idle);
    }
    const acting = this.layers.some((l) => !l.idle && l.target > 0);
    if (idle) idle.target = acting || o.inWater ? 0 : 1 - smooth(this.walkW * 1.3);
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const l = this.layers[i], c = l.clip;
      const prev = l.t;
      const q = this.P.cog && !l.idle ? 1 / 15 : 0;
      l.t += dt * l.speed;
      // events
      if (c.events && !l.idle) for (const [et, en] of c.events) {
        const a = prev % c.dur, b = l.t % c.dur;
        const crossed = l.loop ? (a <= b ? et > a && et <= b : et > a || et <= b) : et > prev && et <= l.t;
        if (crossed && l.target > 0) this.emit(l, en);
      }
      if (l.t >= c.dur && !l.loop) {
        if (!l.done) {
          l.done = true;
          if (!l.hold) { l.target = 0; this.emit(l, 'end'); if (c.next && l.target === 0 && !this.layers.some((x) => x !== l && !x.idle && x.target > 0)) { this.play(c.next); } }
        }
        l.t = c.dur;
      }
      void q;
      const rate = l.fade > 0 ? dt / l.fade : 1;
      l.w = l.target > l.w ? Math.min(l.target, l.w + rate) : Math.max(l.target, l.w - rate);
      if (l.w <= 0 && l.target <= 0) { this.layers.splice(i, 1); if (!l.idle && this.exprOverride && this.exprOverride === c.expr && !this.layers.some((x) => !x.idle && x.target > 0 && x.clip.expr)) this.exprOverride = null; }
    }
  }
  private emit(l: Layer, e: AnimEvent) { l.onEvent?.(e); this.onEvent?.(e, l.name); }

  /** sample a layer's clip into its buffer */
  private sample(l: Layer) {
    const C = l.C, c = l.clip;
    let t = l.loop ? l.t % c.dur : Math.min(l.t, c.dur);
    if (this.P.cog && !l.idle) t = Math.floor(t * 15) / 15;
    const ks = C.keys;
    let i = 0;
    while (i < ks.length - 2 && t >= ks[i + 1].t) i++;
    const a = ks[i], b = ks[Math.min(i + 1, ks.length - 1)];
    const span = b.t - a.t;
    const w = span > 1e-5 ? ease(b.e, clamp((t - a.t) / span, 0, 1)) : 1;
    const out = l.buf, va = a.v, vb = b.v;
    for (let n = 0; n < out.length; n++) out[n] = va[n] + (vb[n] - va[n]) * w;
    return out;
  }

  // ------------------------------------------------------------------ the pose
  private compose(dt: number, o: UpdateOpts) {
    const P = this.P, k = this.k, E = this.E, b = this.bones, J = this.T.J;
    E.fill(0);
    // ---- velocity in the body frame
    const yaw = this.root.rotation.y, cy = Math.cos(yaw), sy = Math.sin(yaw);
    let vx = this.vel.x * cy - this.vel.z * sy, vz = this.vel.x * sy + this.vel.z * cy;
    let speed = Math.hypot(vx, vz);
    if (!o.velocity && speed < 0.05 * k && this.loco !== 'idle') { speed = (this.loco === 'walk' ? 1.3 : this.loco === 'run' ? 3.6 : 6.2) * k * (this.P.giant ? 0.8 : 1); vx = 0; vz = speed; }
    const moveAng = speed > 0.05 * k ? Math.atan2(vx, vz) : 0;
    const style = this.style();
    // ---- gait (port of the owner's people gait)
    const turnStep = Math.min(0.32 * k, Math.abs(this.yawRate) * 0.14 * k) * (1 - smooth(speed / (0.4 * k)));
    const spdT = Math.max(0, speed) + turnStep;
    this.spd = lerp(this.spd, spdT, 1 - Math.exp(-dt * 9));
    const sn = this.spd / k;
    const wT = smooth((sn - 0.04) / 0.3);
    this.walkV += ((wT - this.walkW) * 90 - this.walkV * 19) * dt; this.walkW = clamp(this.walkW + this.walkV * dt, 0, 1);
    const W = this.walkW;
    this.runW = lerp(this.runW, smooth((sn - 2.0) / 1.5), 1 - Math.exp(-dt * 6));
    const R = this.runW;
    const legLen = this.thighLen + this.shinLen;
    const inPlace = turnStep > 0.05 * k && speed < 0.2 * k;
    const stepLen = clamp(legLen * (0.3 + 0.42 * Math.min(sn, 1.6) + 0.22 * Math.max(0, sn - 1.6)), 0.16 * k, legLen * 2.1) * style.step * (inPlace ? 0.3 : 1);
    const prevPhase = this.phase;
    if (this.spd > 0.01 * k) this.phase = (this.phase + this.spd * dt / (2 * stepLen * (inPlace ? 3.3 : 1))) % 1;
    else if (W < 0.02) this.phase = 0.05;
    const SS = lerp(0.6, 0.36, R), half = SS * stepLen;
    const fl = P.footL, ah = P.ankleY, heel = 0.22 * fl, ball = 0.56 * fl;
    const liftH = (0.04 + 0.03 * Math.min(sn, 3)) * k * style.lift * (1 + R * 1.4);
    // idle weight shift
    this.shiftT -= dt;
    if (this.shiftT < 0) { this.shiftT = 3 + Math.random() * 6; this.shiftTarget = Math.random() < 0.25 ? 0 : (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.4); }
    this.shiftV += ((this.shiftTarget - this.shift) * 5 - this.shiftV * 4.2) * dt; this.shift += this.shiftV * dt;
    const idleW = 1 - W, sh = this.shift * idleW;
    const mc = Math.cos(moveAng), ms = Math.sin(moveAng);
    for (let s = 0; s < 2; s++) {
      const sd = s === 0 ? 1 : -1;
      const q = (this.phase + (s === 0 ? 0 : 0.5)) % 1;
      let fz: number, pitch = 0, lift = 0;
      if (q < SS) {
        const uu = q / SS;
        fz = half * (1 - 2 * uu);
        pitch = uu < 0.14 ? -0.24 * (1 - smooth(uu / 0.14)) : uu > 0.6 ? 0.6 * smooth((uu - 0.6) / 0.4) : 0;
      } else {
        const uu = (q - SS) / (1 - SS);
        fz = lerp(-half, half, smooth(uu));
        lift = liftH * Math.sin(Math.PI * Math.pow(uu, 0.8));
        pitch = uu < 0.4 ? lerp(0.6, 0.12, smooth(uu / 0.4)) : lerp(0.12, -0.24, smooth((uu - 0.4) / 0.6));
      }
      // step event when a foot plants
      const planted = q < SS * 0.5;
      if (planted && !this.lastStep[s] && W > 0.5) this.onEvent?.('step', this.loco);
      this.lastStep[s] = planted;
      let ay = ah, az = fz;
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      if (pitch < 0) { ay = ah * cp - heel * sp; az = fz - heel + heel * cp + ah * sp; }
      else if (pitch > 0) { ay = ah * cp + ball * sp; az = fz + ball - ball * cp + ah * sp; }
      ay += lift;
      const ix = sd * P.hipX * 1.05 * style.wide, iz = (sd > 0 ? 0.03 : -0.012) * k;
      const F = this.feet[s];
      const gx = sd * P.hipX * 0.9 * style.wide + ms * az, gz = mc * az;
      F.x = lerp(ix, gx, W); F.y = lerp(ah, ay, W); F.z = lerp(iz, gz, W); F.p = pitch * W * (mc > 0 ? 1 : 0.4);
    }
    void prevPhase;
    // ---- layers: sample + blend
    const hipsOff = _hipsOff.set(0, 0, 0), hr = _hr.set(0, 0, 0), rootOff = _rootOff.set(0, 0, 0), rr = _rr.set(0, 0, 0);
    let fkW = 0, wingV = -1, wingWt = 0, pivot = 0.6;
    const fo = this.footOff; fo.fill(0);
    // base upper body from the gait first (written into E), then the layers override
    this.gaitUpper(dt, W, R, sn, sh, style);
    const Efk = this.Efk; Efk.fill(0);
    for (const l of this.layers) {
      if (l.w <= 0.001) continue;
      const v = this.sample(l), C = l.C, w = smooth(l.w);
      const isFk = C.fk;
      for (let n = 0; n < C.bones.length; n++) {
        const bi = C.bones[n], o3 = bi * 3;
        const legBone = bi >= BI.thighL && bi <= BI.footR;
        if (legBone && !isFk) continue;
        const dst = legBone ? Efk : E;
        for (let a = 0; a < 3; a++) dst[o3 + a] += (v[n * 3 + a] - dst[o3 + a]) * (legBone ? 1 : w);
      }
      if (isFk) fkW = Math.max(fkW, w);
      let off = C.bones.length * 3;
      const U = P.hipY;
      if (C.has.hips) hipsOff.addScaledVector(_v.set(v[off], v[off + 1], v[off + 2]), w * U); off += 3;
      if (C.has.hr) hr.addScaledVector(_v.set(v[off], v[off + 1], v[off + 2]), w); off += 3;
      if (C.has.root) rootOff.addScaledVector(_v.set(v[off], v[off + 1], v[off + 2]), w * U); off += 3;
      if (C.has.rr) { rr.addScaledVector(_v.set(v[off], v[off + 1], v[off + 2]), w); pivot = l.clip.pivot ?? 0.6; } off += 3;
      if (C.has.fL) for (let a = 0; a < 4; a++) fo[a] += v[off + a] * w * (a < 3 ? U : 1); off += 4;
      if (C.has.fR) for (let a = 0; a < 4; a++) fo[4 + a] += v[off + a] * w * (a < 3 ? U : 1); off += 4;
      if (C.has.wing) { wingV = v[off]; wingWt = w; }
    }
    // ---- feet offsets (stance changes from clips; right x mirrored)
    for (let s = 0; s < 2; s++) { const F = this.feet[s], o4 = s * 4; F.x += (s ? -fo[o4] : fo[o4]); F.y += fo[o4 + 1]; F.z += fo[o4 + 2]; F.p += fo[o4 + 3]; }
    // ---- pelvis: sway over the stance leg, rotate with the stride, roll with the swing leg
    const sway = Math.cos(Math.PI * 2 * (this.phase - 0.3)) * W;
    const fwdL = (this.feet[0].z - this.feet[1].z) / Math.max(0.05, 2 * half);
    const hipsYaw = -0.12 * fwdL * W * Math.min(1, 0.3 + sn) * style.twist;
    const hipsRoll = (0.035 * sway + sh * 0.04) * style.twist;
    const hipsX = (0.014 * sway + sh * 0.024) * k * style.sway + hipsOff.x;
    let hy = J.hips[1] - style.knee * P.H - style.hunch * 0.03 * P.H;
    const Lmax = legLen * 0.992;
    for (let s = 0; s < 2; s++) {
      const F = this.feet[s], sd = s === 0 ? 1 : -1;
      const dx = F.x - (hipsX + sd * P.hipX), dz = F.z - hipsOff.z;
      hy = Math.min(hy, F.y + Math.sqrt(Math.max(0, Lmax * Lmax - dx * dx - dz * dz)));
    }
    hy += R * 0.025 * P.H * Math.max(0, Math.sin(this.phase * Math.PI * 4 - 0.6));
    if (style.bounce > 1.2) hy += W * 0.008 * P.H * Math.abs(Math.sin(this.phase * Math.PI * 2)) * style.bounce;
    hy -= Math.abs(sh) * 0.006 * P.H;
    this.hipsYV += ((hy - this.hipsY) * 1200 - this.hipsYV * 60) * dt; this.hipsY += this.hipsYV * dt;
    if (Math.abs(this.hipsY - hy) > 0.04 * k) { this.hipsY = hy; this.hipsYV = 0; }
    const hips = b.hips;
    hips.position.set(hipsX, this.hipsY + hipsOff.y, hipsOff.z);
    const hipsPitch = hr.x + R * 0.08;
    hips.quaternion.setFromEuler(_e.set(hipsPitch, hipsYaw + hr.y, hipsRoll + hr.z, 'YXZ'));
    // counter-rotate the chest
    E[BI.chest * 3 + 1] -= hipsYaw * 0.9 * style.twist;
    E[BI.spine * 3 + 2] -= hipsRoll * 0.6;
    // ---- look-at / glances (head, neck, chest)
    this.lookAt(dt, o.lookAt ?? null, W);
    // ---- wings
    if (P.sky || this.look.extra?.wings) this.wings(dt, wingV, wingWt, sn);
    // ---- write bone rotations (mirroring the right side)
    for (let i = 1; i < NB; i++) {
      const bone = this.skeleton.bones[i];
      if (i >= BI.thighL && i <= BI.footR) continue; // legs below
      const m = MIRROR[i] ? -1 : 1, o3 = i * 3;
      bone.quaternion.setFromEuler(_e.set(E[o3], E[o3 + 1] * m, E[o3 + 2] * m, ORDER[i]));
    }
    // ---- legs: IK to the feet, blended toward FK clips
    for (let s = 0; s < 2; s++) this.legIK(s, hipsPitch);
    if (fkW > 0.001) {
      for (const nm of ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']) {
        const i = BI[nm], m = MIRROR[i] ? -1 : 1, o3 = i * 3;
        _q.setFromEuler(_e.set(Efk[o3], Efk[o3 + 1] * m, Efk[o3 + 2] * m, ORDER[i]));
        this.bones[nm].quaternion.slerp(_q, fkW);
      }
    }
    // ---- rig offset / rotation about a pivot (rolls, falls, swims)
    if (rr.lengthSq() > 1e-8 || rootOff.lengthSq() > 1e-8) {
      const pv = pivot * P.hipY;
      _q.setFromEuler(_e.set(rr.x, rr.y, rr.z, 'XYZ'));
      this.rig.quaternion.copy(_q);
      _v.set(0, pv, 0).applyQuaternion(_q);
      this.rig.position.set(rootOff.x, rootOff.y + pv - _v.y, rootOff.z - _v.z);
      this.rig.position.x -= _v.x;
    } else { this.rig.position.set(0, 0, 0); this.rig.quaternion.identity(); }
    // ---- secondaries
    this.secondary(dt, W, sn);
  }

  private footOff = new Float32Array(8);

  private style() {
    const P = this.P, x = this.look.extra || {};
    const s = _style; s.step = 1; s.lift = 1; s.knee = 0; s.hunch = 0; s.bounce = 1; s.twist = 1; s.wide = 1; s.sway = 1;
    if (P.giant) { s.step = 0.85; s.knee = 0.012; s.wide = 1.25; s.sway = 1.8; s.lift = 0.8; }
    if (P.cog) { s.twist = 0.2; s.lift = 0.7; s.sway = 0.4; }
    if (P.sky) { s.bounce = 1.6; s.step = 1.08; }
    if (P.beast) { s.knee = 0.006; s.hunch = 0.25; s.wide = 1.1; }
    if (x.age === 'old') { s.hunch = 0.5; s.step = 0.8; s.lift = 0.7; }
    if ((this.look.build || 1) > 1.3) { s.wide *= 1.15; s.sway *= 1.4; }
    if (this.personality === 'hyper') s.bounce = 2;
    return s;
  }

  /** base upper body from the gait / idle into E */
  private gaitUpper(dt: number, W: number, R: number, sn: number, sh: number, st: typeof _style) {
    const E = this.E, P = this.P, L = this.look;
    const breath = Math.sin(this.t * 1.7 + this.seed) * (1 - W * 0.5);
    const fwdL = (this.feet[0].z - this.feet[1].z) / Math.max(0.05, P.hipY);
    const amp = W * (0.22 + 0.22 * Math.min(sn, 2)) + R * 0.55;
    const abd = 0.07 + 0.12 * Math.max(0, (L.build || 1) - 1) + 0.18 * (L.belly || 0) + (P.giant ? 0.1 : 0) + (P.cog ? 0.12 : 0) + R * 0.12 + ((L.shoulders ?? 1) - 1) * 0.1;
    const elbow = -(0.12 + 0.25 * W * Math.min(sn, 1.5) + R * 1.25) * (P.cog ? 0.4 : 1);
    const set = (nm: string, x: number, y: number, z: number) => { const o = BI[nm] * 3; E[o] = x; E[o + 1] = y; E[o + 2] = z; };
    const lean = R * 0.2 + (sn > 5 ? 0.12 : 0) + st.hunch * 0.25;
    set('spine', lean * 0.4 + st.hunch * 0.1, 0, sh * 0.02);
    set('chest', lean * 0.6 + breath * 0.018 - (this.personality === 'proud' ? 0.05 : 0), 0, -sh * 0.03);
    set('neck', -lean * 0.3, 0, 0);
    set('head', -lean * 0.35 - st.hunch * 0.15, 0, 0);
    set('armL', fwdL * amp, 0, abd + breath * 0.012);
    set('armR', -fwdL * amp, 0, abd + breath * 0.012);
    set('foreL', elbow, 0, 0);
    set('foreR', elbow, 0, 0);
    // weapon carry
    const wc = this.weaponClass;
    if (!this.holders.R) {
      if (wc === 'staff' || wc === 'long') { set('armR', -0.15 - fwdL * amp * 0.25, 0, abd + 0.05); set('foreR', -1.45, 0, 0); set('handR', 0, 0, 0); }
      else if (wc === 'heavy') { set('armR', -0.3 - fwdL * amp * 0.2, 0, abd + 0.22); set('foreR', -1.75, 0, 0); set('handR', -0.45, 0, 0.1); }
      else if (wc === 'blade' || wc === 'blunt') { set('foreR', Math.min(elbow, -0.5), 0, 0); set('handR', 0.25, 0, 0); }
      else if (wc === 'fist') { set('foreR', Math.min(elbow, -0.35), 0, 0); set('foreL', Math.min(elbow, -0.35), 0, 0); }
    }
    if (dualWield(L.weapon) && !this.holders.L) { set('foreL', Math.min(elbow, -0.5), 0, 0); set('handL', 0.25, 0, 0); }
    if (L.extra?.age === 'old' && wc === 'staff') { set('armR', -0.32, 0.1, abd + 0.12); set('foreR', -1.2, 0, 0); }
    // tail idle wag + ears handled in secondary
    void dt;
  }

  private lookAt(dt: number, target: THREE.Vector3 | null, W: number) {
    const E = this.E;
    this.glanceT -= dt;
    if (this.glanceT < 0) {
      this.glanceT = 1.5 + Math.random() * 4;
      const away = Math.random() < 0.5 * (1 - W) + 0.12;
      this.glanceTarget[0] = away ? (Math.random() * 2 - 1) * (0.7 - W * 0.45) : 0;
      this.glanceTarget[1] = away ? (Math.random() * 2 - 1) * 0.14 - 0.03 : 0;
    }
    this.glance[0] = lerp(this.glance[0], this.glanceTarget[0], 1 - Math.exp(-dt * 2.5));
    this.glance[1] = lerp(this.glance[1], this.glanceTarget[1], 1 - Math.exp(-dt * 2.5));
    let ly = this.glance[0] + clamp(this.yawRate * 0.2, -0.55, 0.55), lp = this.glance[1];
    if (target) {
      this.root.updateMatrixWorld(); _m.copy(this.root.matrixWorld).invert();
      _v.copy(target).applyMatrix4(_m);
      const hy = this.P.eyeY;
      ly = clamp(Math.atan2(_v.x, Math.max(0.01, _v.z)), -1.25, 1.25);
      if (_v.z < 0) ly = Math.sign(_v.x || 1) * 1.25;
      lp = clamp(-Math.atan2(_v.y - hy, Math.hypot(_v.x, _v.z)), -0.6, 0.6);
    }
    const acting = this.layers.some((l) => !l.idle && l.w > 0.5);
    const kk = acting ? 0.35 : 1;
    this.look2[0] = lerp(this.look2[0], ly * kk, 1 - Math.exp(-dt * (this.P.cog ? 20 : 6)));
    this.look2[1] = lerp(this.look2[1], lp * kk, 1 - Math.exp(-dt * 6));
    E[BI.chest * 3 + 1] += this.look2[0] * 0.2;
    E[BI.neck * 3 + 1] += this.look2[0] * 0.3; E[BI.neck * 3] += this.look2[1] * 0.4;
    E[BI.head * 3 + 1] += this.look2[0] * 0.5; E[BI.head * 3] += this.look2[1] * 0.6;
    this.face.look = clamp(this.look2[0] * 2.5, -1, 1);
  }

  private legIK(s: number, hipsPitch: number) {
    const side = s === 0 ? 'L' : 'R', sd = s === 0 ? 1 : -1;
    const F = this.feet[s], hips = this.bones.hips;
    _v.copy(this.restPos[BI['thigh' + side]]).applyQuaternion(hips.quaternion).add(hips.position);
    _v2.set(F.x, F.y, F.z).sub(_v);
    _q.copy(hips.quaternion).invert();
    _v2.applyQuaternion(_q);
    const a = this.thighLen, c = this.shinLen;
    const l = clamp(_v2.length(), (a + c) * 0.35, (a + c) * 0.9995);
    const abd = Math.atan2(_v2.x, -_v2.y);
    const fwd = Math.atan2(_v2.z, Math.hypot(_v2.y, _v2.x));
    const cosA = clamp((a * a + l * l - c * c) / (2 * a * l), -1, 1);
    const cosK = clamp((a * a + c * c - l * l) / (2 * a * c), -1, 1);
    const thighFwd = fwd + Math.acos(cosA), knee = Math.PI - Math.acos(cosK);
    this.bones['thigh' + side].quaternion.setFromEuler(_e.set(-thighFwd, sd * 0.03, abd, 'ZXY'));
    this.bones['shin' + side].quaternion.setFromEuler(_e.set(knee, 0, 0, 'YXZ'));
    this.bones['foot' + side].quaternion.setFromEuler(_e.set(F.p + thighFwd - knee - hipsPitch, sd * 0.1, -abd * 0.6, 'YXZ'));
  }

  private wings(dt: number, clipV: number, clipW: number, sn: number) {
    let target = this.wingState === 'fold' ? 0 : 1;
    if (this.wingState === 'fold' && sn > 4.5) target = 0.35;
    if (clipW > 0) target = lerp(target, clipV, clipW);
    this.wingW = lerp(this.wingW, target, 1 - Math.exp(-dt * 7));
    const flapping = this.wingState === 'flap' || (clipW > 0 && clipV > 0.9);
    this.flapT += dt * (flapping ? 9 : 1.2);
    const f = flapping ? Math.sin(this.flapT) : Math.sin(this.flapT) * 0.03;
    const s = this.wingW, E = this.E;
    // folded: hanging down the back; spread: out to the sides (rest pose)
    const set = (nm: string, x: number, y: number, z: number) => { const o = BI[nm] * 3; E[o] = x; E[o + 1] = y; E[o + 2] = z; };
    set('wingL1', lerp(0.12, 0, s), lerp(0.35, -0.1, s), lerp(-1.42, 0.25 + f * 0.8, s));
    set('wingL2', 0, lerp(0.15, 0, s), lerp(-0.05, -f * 0.35, s));
    set('wingL3', 0, lerp(0.1, 0, s), lerp(0.0, -f * 0.3, s));
    set('wingR1', lerp(0.16, 0, s), lerp(0.42, -0.1, s), lerp(-1.42, 0.25 + f * 0.8, s));
    set('wingR2', 0, lerp(0.15, 0, s), lerp(-0.05, -f * 0.35, s));
    set('wingR3', 0, lerp(0.1, 0, s), lerp(0.0, -f * 0.3, s));
  }

  private secondary(dt: number, W: number, sn: number) {
    const E = this.E, b = this.bones;
    const yaw = this.root.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
    const ax = this.acc.x * c - this.acc.z * s, az = this.acc.x * s + this.acc.z * c;
    const bounce = W * Math.sin(this.phase * Math.PI * 4) * (0.5 + sn);
    const sway = W * Math.cos(Math.PI * 2 * (this.phase - 0.3)) * Math.min(sn, 3);
    const turn = this.yawRate;
    const step = (S: Spring, fx: number, fz: number, k: number, d: number) => {
      S.vx += (-S.x * k - S.vx * d + fx) * dt; S.vz += (-S.z * k - S.vz * d + fz) * dt;
      S.x = clamp(S.x + S.vx * dt, -0.9, 0.9); S.z = clamp(S.z + S.vz * dt, -0.7, 0.7);
    };
    const q = (bone: THREE.Bone, x: number, y: number, z: number) => bone.quaternion.multiply(_q2.setFromEuler(_e.set(x, y, z, 'YXZ')));
    // hair locks / ponytail / braids
    for (let i = 0; i < 3; i++) {
      const S = this.hairS[i];
      step(S, az * 0.9 + bounce * 2.5, -ax * 0.8 + sway * 4 + turn * 1.5, 38, 5);
      const bone = i === 0 ? b.hairL : i === 1 ? b.hairR : b.hairB;
      q(bone, S.x * 0.6 + W * sn * 0.06 + (i === 2 ? 0.05 : 0), 0, S.z * 0.6);
    }
    // tail: springy root + lagging chain, idle wag
    const wag = Math.sin(this.t * (this.look.extra?.tail === 'curl' ? 6 : 2.2)) * (0.25 + (this.exprOverride === 'happy' ? 0.4 : 0));
    for (let i = 0; i < 3; i++) {
      const S = this.tailS[i];
      step(S, az * 0.7 + bounce * 2, -ax * 0.7 + turn * 1.2 + (i > 0 ? this.tailS[i - 1].z * 8 : 0), 30, 4.5);
      q(i === 0 ? b.tail1 : i === 1 ? b.tail2 : b.tail3, S.x * 0.5 - W * sn * 0.04, wag * (0.6 + i * 0.3), S.z * 0.5);
    }
    // ears: spring + random twitch
    for (let i = 0; i < 2; i++) {
      const S = this.earS[i];
      const tw = Math.sin(this.t * 23 + i) > 0.985 ? 30 : 0;
      step(S, az * 0.5 + bounce * 1.5 + tw, (i ? 1 : -1) * tw * 0.3 - ax * 0.4, 60, 7);
      q(i === 0 ? b.earL : b.earR, S.x * 0.5, 0, S.z * 0.4);
    }
    // antenna wobble
    step(this.antS, az * 1.2 + bounce * 3, -ax * 1.2 + turn * 2, 55, 3.2);
    q(b.antenna, this.antS.x * 0.5, 0, this.antS.z * 0.5);
    // belly jiggle from the hips' vertical motion
    const hv = (b.hips.position.y - this.prevHipsY) / dt; this.prevHipsY = b.hips.position.y;
    const ha = clamp((hv - this.hipsVY) / dt, -30, 30); this.hipsVY = hv;
    const B = this.bellyS; B.v += (-B.y * 160 - B.v * 9 - ha * 0.35) * dt; B.y = clamp(B.y + B.v * dt, -0.12, 0.12);
    const bel = (this.look.belly || 0) + Math.max(0, (this.look.build || 1) - 1.2) * 0.5;
    b.belly.scale.set(1 + B.y * bel * 0.6, 1 - B.y * bel, 1 + B.y * bel * 0.8);
    void E;
  }

  // ------------------------------------------------------------------ face
  private faceTick(dt: number, talking: boolean) {
    const F = this.face;
    if (this.exprHold > 0) { this.exprHold -= dt; if (this.exprHold <= 0) this.exprOverride = null; }
    const expr = this.exprOverride ?? this.baseExpr;
    this.blinkT -= dt;
    if (this.blinkT < 0) { F.blink = 1; if (this.blinkT < -0.11) { F.blink = 0; this.blinkT = 1.8 + Math.random() * 3.5; } }
    if (talking) { this.mouthT -= dt; if (this.mouthT < 0) { F.mouth = F.mouth > 0.5 ? 0 : 1; this.mouthT = 0.07 + Math.random() * 0.1; } }
    else F.mouth = 0;
    F.expr = expr;
    this.repaintFace(false);
  }
  private repaintFace(force: boolean) {
    const F = this.face;
    const key = `${F.expr}|${F.blink > 0.5 ? 1 : 0}|${F.mouth > 0.5 ? 1 : 0}|${Math.round(F.look * 1.2)}`;
    if (!force && key === this.painted) return;
    this.painted = key;
    const B = this.T.built.block; if (!B) return;
    paintFace(this.pix, B, this.T.ctx, F);
    this.pix.flush();
  }
}

const _hipsOff = new THREE.Vector3(), _hr = new THREE.Vector3(), _rootOff = new THREE.Vector3(), _rr = new THREE.Vector3();
const _style = { step: 1, lift: 1, knee: 0, hunch: 0, bounce: 1, twist: 1, wide: 1, sway: 1 };

export function defaultPersonality(look: CharLook): string {
  if (look.extra?.personality) return look.extra.personality;
  if (look.race === 'cogborn') return 'robot';
  if (look.outfit === 'uniform') return 'guard';
  return '';
}

/** Build a character from a look. */
export function buildCharacter(look: CharLook, opts: CharOpts = {}) { return new Character(look, opts); }
