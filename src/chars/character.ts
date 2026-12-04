// Character: a SALTCROWN person built from a CharLook on Limbo Phobia's latest human (src/chars/limbo/humanRig.ts:
// the gg body, one rigidly skinned low-poly SkinnedMesh with its own painted page, Limbo's animator, ragdoll and
// painted face). looks.ts turns the look into Limbo's Appearance + Outfit + a proportion pass (giants, the tiny round
// cook...), anims.ts maps every SALTCROWN animation name onto Limbo's actions and poses, weapons.ts puts real weapon
// models in the hands, and HEROKIT's race parts (src/chars/herokit/raceparts.ts) bolt onto the bones.
//   const c = buildCharacter(look, { detail: 2 });
//   scene.add(c.root);
//   c.play('attack_slash', { onEvent: (e) => e === 'hit' && dealDamage() });
//   c.update(dt, { velocity, lookAt });   // every frame
import * as THREE from 'three';
import type { CharLook } from '../data/types';
import { HumanRig, type JointName } from './limbo/humanRig';
import type { AnimInput } from './limbo/humanAnim';
import type { RagWorld } from './limbo/humanRagdoll';
import { bodySpec, type BodySpec } from './looks';
import { ANIMS, LOCO, LIMBO_WEAPON, PERSONALITY_IDLE, type AnimDef, type AnimStep, type WeaponClass } from './anims';
import { WEAPONS, isWeapon, loadWeapon, seatWeapon, weaponClass, type WeaponId } from './weapons';
import { attachRaceParts, racePartsForLook, RACE_PARTS, type RaceKit } from './herokit/raceparts';
import { buildHD, type HDHead } from './hd/hd';

export type AnimEvent = 'hit' | 'release' | 'step' | 'land' | 'end' | string;
export interface PlayOpts {
  loop?: boolean; speed?: number;
  /** events of this play: 'hit' (strike lands), 'release' (shot / throw leaves), 'land', 'end' */
  onEvent?: (e: AnimEvent) => void;
  /** world direction: the blow's push for hit / stagger / knockdown, the way to go for dodge */
  dir?: THREE.Vector3;
  /** unused (Limbo's animator crossfades every switch itself); kept for API compatibility */
  fade?: number;
  /** stay on the last frame */
  hold?: boolean;
}
export interface UpdateOpts {
  /** world velocity (m/s); omitted: measured from the root's movement */
  velocity?: THREE.Vector3 | null;
  /** world point to look at (head, neck, a little chest) */
  lookAt?: THREE.Vector3 | null;
  inWater?: boolean;
  talking?: boolean;
  /** world floor height under (x, z): feet land on steps, the ragdoll lies on it */
  ground?: ((x: number, z: number) => number) | null;
}
export interface CharOpts {
  /** idle personality: proud, serious, nervous, lazy, hyper, cocky, aloof, sly, cute, feral, robot, guard ('' = Limbo's own fidgets) */
  personality?: string;
  seed?: number;
  shadows?: boolean;
  /** override look.weapon (null: unarmed) */
  weapon?: string | null;
  /** texture page: 1 = Limbo's in-world page (256 px; crowds), 2 = named characters / close-ups: a 1024 page under the
   * real-fabric layers when lod is 0 and hd is not 'off' (else Limbo's 512 hd page), 4 = the 1024 page always */
  detail?: 1 | 2 | 4;
  /** body mesh LOD: 0 full, 1 coarse (no thumbs / ears detail: far crowds) */
  lod?: number;
  /** HEROKIT race parts (default true) */
  raceParts?: boolean;
  /** secondary bones (coat tails, long hair); default true */
  secondary?: boolean;
  /** HD head + hands (src/chars/hd: sculpted head, photo skin, eyes, hair cards, five-finger hands): 'auto' (default)
   * swaps them in within `hdNear` metres of the camera and back to the painted Limbo head (the LOD1) beyond; 'on' always,
   * 'off' never */
  hd?: 'auto' | 'on' | 'off';
  /** HD swap distance in metres (default 16; 9 for lod 1 crowds), scaled by the character's size */
  hdNear?: number;
  /** deprecated (toon era): ignored */
  outline?: boolean; inkColor?: number;
}

// ------------------------------------------------------------------ look -> spec cache
const specs = new Map<string, BodySpec>();
export function lookKey(look: CharLook, weapon?: string | null) { return JSON.stringify(look) + '|' + (weapon === undefined ? look.weapon : weapon); }
/** the body spec a look builds (cached): Limbo appearance + outfit + proportions + scale */
export function getTemplate(look: CharLook): BodySpec {
  const k = JSON.stringify(look);
  let s = specs.get(k);
  if (!s) { s = bodySpec(look); specs.set(k, s); }
  return s;
}
export function clearCharCache() { specs.clear(); }

const RACE_PERSONALITY: Record<string, string> = { cogborn: 'robot' };
export function defaultPersonality(look: CharLook): string {
  const p = (look.extra as Record<string, unknown> | undefined)?.personality;
  if (typeof p === 'string') return p;
  if (RACE_PERSONALITY[look.race]) return RACE_PERSONALITY[look.race];
  if (look.outfit === 'uniform') return 'guard';
  return '';
}

interface Playing {
  name: string; def: AnimDef; steps: AnimStep[]; si: number; t: number; lastU: number;
  speed: number; loop: boolean; hold: boolean; onEvent?: (e: AnimEvent) => void; act: string; done: boolean;
}

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _cd = new THREE.Vector3(), _cd2 = new THREE.Vector3();

export class Character {
  /** world placement (the scene positions / turns this) */
  readonly root = new THREE.Group();
  /** the Limbo rig (bones `rig.bones`, joints `rig.j`, skinned mesh `rig.mesh`, painted page) */
  readonly rig: HumanRig;
  readonly look: CharLook;
  readonly spec: BodySpec;
  /** standing height to the crown, metres (world scale 1) */
  readonly height: number;
  /** collision radius, metres */
  readonly radius: number;
  readonly weaponClass: WeaponClass;
  readonly weapon: WeaponId | null;
  /** called for every event (hit / release / step / land / end) of every play */
  onEvent: ((e: AnimEvent, anim: string) => void) | null = null;
  personality: string;
  /** the HD head / hands once loaded (null: none for this race, or opts.hd 'off') */
  hd: HDHead | null = null;
  private hdMode: 'auto' | 'on' | 'off';
  private hdNear: number;
  private camDist = 0;
  /** HEROKIT race parts once loaded */
  raceKit: RaceKit | null = null;
  /** resolves when the weapon and race parts are on */
  readonly ready: Promise<void>;
  /** IK / look-at detail: 0 full, 1 no IK, 2 minimal (off screen) */
  animLod = 0;

  private cur: Playing | null = null;
  private locoName = 'idle';
  private locoSpeed = 0;
  private inp: AnimInput;
  private idleT = 0;
  private carryT = 0;
  private lastPos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private hasLast = false;
  private steps = 0;
  private flashT = 0; private flashDur = 0.12;
  private disposed = false;
  private weaponMeshes: THREE.Object3D[] = [];
  private sheath: THREE.Group | null = null;
  private sheathed = false;
  private knock: { t: number; recoverAt: number; ko: boolean; landed: boolean } | null = null;
  private groundFn: ((x: number, z: number) => number) | null = null;
  private ragWorld: RagWorld;
  private headProxy: THREE.Group | null = null;

  constructor(look: CharLook, opts: CharOpts = {}) {
    this.look = look;
    this.spec = getTemplate(look);
    const S = this.spec;
    this.personality = opts.personality ?? defaultPersonality(look);
    const wid = opts.weapon === undefined ? S.weapon : opts.weapon;
    this.weapon = isWeapon(wid) && wid !== 'fists' ? wid : null;
    this.weaponClass = weaponClass(wid);
    // named / close-up characters (detail 2, lod 0, HD not off) paint a 1024 page, smooth-filtered under the real-fabric
    // layers (fabric.ts); crowds (detail 1) keep Limbo's 256 page
    const d0 = opts.detail ?? 1;
    const page = d0 >= 2 && !opts.lod && opts.hd !== 'off' ? 4 : d0;
    this.rig = new HumanRig(S.app, { paint: page, proportions: S.prop, lod: opts.lod ?? 0, secondary: opts.secondary !== false, outfit: S.outfit });
    this.rig.root.scale.setScalar(S.scale);
    this.root.add(this.rig.root);
    this.root.name = 'char';
    const sh = opts.shadows !== false;
    this.rig.mesh.castShadow = sh;
    // measurements
    const d = this.rig.dims;
    this.height = (d.rest.head[1] + 0.215 * d.headS * d.s) * S.scale;
    this.radius = 0.26 * d.s * S.scale * Math.max(1, (S.prop.girth ?? 1) * (S.prop.shoulders ?? 1) * 0.95);
    const lw = LIMBO_WEAPON[this.weaponClass];
    this.inp = {
      speed: 0, stance: 'stand', full: '', action: '', actionT: 0, actionDur: 1, twoHanded: lw.two, limp: 0, tired: 0, panic: 0, cold: 0,
      aimPitch: 0, holdingLight: false, holding: false, heldL: false, lookYaw: 0, fidget: true, hasPack: false, hasWatch: false, weapon: lw.weapon,
      wx: 0, wy: 0, wz: 0, wyaw: 0, lookW: 0, lookX: 0, lookY: 0, lookZ: 0, lod: 0,
    } as AnimInput;
    if (S.peg) this.inp.limbs = { armL: 0, armR: 0, legL: S.peg === 'L' ? 2 : 0, legR: S.peg === 'R' ? 2 : 0, gait: 'peg', mirror: false, crutchL: false, crutchR: false, pegL: S.peg === 'L', pegR: S.peg === 'R' };
    const self = this;
    this.ragWorld = { ground(x: number, z: number) { return self.groundFn ? self.groundFn(x, z) : self.root.getWorldPosition(_v3).y; } };
    this.rig.ragWorld = this.ragWorld;
    this.hdMode = opts.hd ?? 'auto';
    this.hdNear = (opts.hdNear ?? (opts.lod ? 9 : 16)) * Math.max(1, S.scale);
    const rp = opts.raceParts === false ? Promise.resolve() : this.addRaceParts(sh);
    this.ready = Promise.all([this.equip(sh), rp, this.hdMode === 'off' ? null : rp.then(() => this.addHD(sh))]).then(() => undefined);
    // the camera distance for the HD swap (any perspective camera that draws the body; shadow passes are orthographic)
    this.rig.mesh.onBeforeRender = (_r, _s, cam) => {
      if (!(cam as THREE.PerspectiveCamera).isPerspectiveCamera) return;
      _cd.setFromMatrixPosition(cam.matrixWorld);
      _cd2.setFromMatrixPosition(this.root.matrixWorld);
      this.camDist = _cd.distanceTo(_cd2);
    };
  }

  // ================================================================== equipment
  private async equip(shadows: boolean) {
    const id = this.weapon;
    if (!id) return;
    const m = await loadWeapon(id);
    if (!m || this.disposed) return;
    const def = WEAPONS[id];
    for (const side of def.dual ? (['R', 'L'] as const) : (['R'] as const)) {
      const h = seatWeapon(id, m, side);
      h.traverse((o) => { o.castShadow = shadows; });
      this.rig.hold(side, h, 'raw');
      this.weaponMeshes.push(h);
    }
    this.inp.holding = true;
    this.inp.heldL = !!def.dual;
    if (this.sheathed) { this.sheathed = false; this.sheathe(true); }
  }
  private async addRaceParts(shadows: boolean) {
    const ids = racePartsForLook(this.look);
    if (!ids.length) return;
    // a stand-in head bone: HEROKIT collapses a replaced head by scaling its bone; it scales this proxy instead, and the
    // real head is cut out of the mesh (rig.setHeadHidden), which keeps the hat
    const proxy = new THREE.Group(); proxy.name = 'head';
    this.rig.bones.head.add(proxy);
    this.headProxy = proxy;
    const bones: Record<string, THREE.Object3D> = { ...this.rig.bones, head: proxy };
    // skyborn wings: the look's two feather tones (looks.ts raceDress wings.col / .tip) recolour HEROKIT's wing atlas
    const wg = this.spec.outfit.race?.wings;
    const tint = wg ? { feather: wg.col, tip: wg.tip } : undefined;
    const kit = await attachRaceParts({ bones, dims: this.rig.dims, root: this.rig.root, mesh: this.rig.mesh } as unknown as Parameters<typeof attachRaceParts>[0], ids, { prop: this.spec.prop, shadows, tint });
    if (this.disposed) { kit.dispose(); return; }
    this.raceKit = kit;
    // HEROKIT's part replaces the interim Limbo-kit feature it covers (wings, the boiler); head parts hide the head with
    // the interim muzzle / ears / antenna on it
    const has = (id: string) => kit.parts.some((p) => p.def.id === id);
    const r = this.rig.outfit.race;
    if (r && ((r.wings && has('sky_wings')) || (r.cog?.boiler && has('cog_boiler')))) {
      const race = { ...r, wings: has('sky_wings') ? null : r.wings, cog: r.cog ? { ...r.cog, boiler: r.cog.boiler && !has('cog_boiler') } : r.cog };
      this.rig.setOutfit({ ...this.rig.outfit, race });
    }
    if (kit.parts.some((p) => p.def.replacesHead)) this.rig.setHeadHidden(true, true);
  }
  private async addHD(shadows: boolean) {
    const beastHead = !!this.raceKit?.parts.some((p) => p.def.replacesHead);
    const hd = await buildHD(this.rig, this.look, this.spec, shadows, !beastHead);
    if (!hd || this.disposed) { hd?.dispose(); return; }
    this.hd = hd;
    (this.rig.mesh.parent ?? this.rig.root).add(hd.mesh);
    this.rig.setHatFit(hd.hatFit);
    this.rig.setHDParts(hd.head, hd.hands);
    this.rig.hdActive = true;
  }
  /** race part ids HEROKIT defines for this look (whether or not their models exist yet) */
  get racePartIds() { return racePartsForLook(this.look).filter((id) => RACE_PARTS.some((p) => p.id === id)); }

  /** put the weapon away (blades / pistols to the left hip, long things across the back) or draw it */
  sheathe(on = true) {
    if (on === this.sheathed || !this.weapon) { this.sheathed = on; return; }
    this.sheathed = on;
    const def = WEAPONS[this.weapon];
    if (!this.weaponMeshes.length) return;
    if (on) {
      if (!this.sheath) {
        this.sheath = new THREE.Group();
        const long = def.cls === 'long' || def.cls === 'spear' || def.cls === 'heavy';
        if (long) { this.rig.backSlot.add(this.sheath); this.sheath.rotation.set(0, Math.PI / 2, Math.PI * 0.72); }
        else { this.rig.bones.hips.add(this.sheath); const s = this.rig.dims.s; this.sheath.position.set(0.15 * s, 0.02 * s, 0.03 * s); this.sheath.rotation.set(0.3, 0, -1.75); }
      }
      for (const w of this.weaponMeshes) this.sheath.add(w);
      this.inp.holding = false; this.inp.heldL = false;
    } else {
      const [r, l] = this.weaponMeshes;
      if (r) this.rig.hold('R', r, 'raw');
      if (l) this.rig.hold('L', l, 'raw');
      this.inp.holding = true; this.inp.heldL = !!l;
    }
  }

  /** world bones by name (rig joints + fingers + lids + secondary: hair, coat, pack, badge, bust) */
  get bones(): Record<string, THREE.Object3D> { return this.rig.bones as unknown as Record<string, THREE.Object3D>; }
  get dims() { return this.rig.dims; }
  get mesh() { return this.rig.mesh; }

  /** hide the human head (keep the neck and, by default, the hat) so another head can ride the head bone */
  setHeadHidden(v: boolean, keepHat = true) { this.rig.setHeadHidden(v, keepHat); }
  /**
   * Replace the head: hides the painted human head and hangs `obj` on the head bone (bone frame: +Y up, +Z the
   * face's front, metres at the rig's unscaled size). Pass null to restore.
   */
  replaceHead(obj: THREE.Object3D | null, keepHat = true): THREE.Object3D | null {
    const hb = this.rig.bones.head;
    for (const c of [...hb.children]) if (c.userData.charHead) hb.remove(c);
    if (!obj) { this.rig.setHeadHidden(false); return null; }
    obj.userData.charHead = true;
    hb.add(obj);
    this.rig.setHeadHidden(true, keepHat);
    return obj;
  }

  // ================================================================== animation
  /** the anim playing (or the locomotion state) */
  get anim() { return this.cur && !this.cur.done ? this.cur.name : this.locoName; }
  isPlaying(name: string) { return this.anim === name; }

  play(name: string, o: PlayOpts = {}): this {
    let def = ANIMS[name];
    if (!def) {
      if ((this.rig.emotes as readonly string[]).includes(name)) def = { steps: () => [{ act: 'emote:' + name, dur: 2 }] };
      else { if (!warned.has(name)) { warned.add(name); console.warn('[chars] unknown anim', name); } def = ANIMS.idle; }
    }
    const prev = this.cur;
    if (LOCO.has(name) || (!def.full && !def.stance && def.steps(this.weaponClass)[0]?.act === '' && !def.ragdoll)) {
      this.locoName = name; this.locoSpeed = def.speed ?? 0;
      if (prev && !this.knock) { if (prev.def.expr) this.rig.setExpression('neutral'); this.cur = null; }
      if (name === 'glow') this.glow(0xffd890, 0.6);
      return this;
    }
    if (this.knock && !def.ragdoll && name !== 'getup') return this; // down: only the get-up interrupts
    let steps = def.steps(this.weaponClass);
    // direction-dependent picks: dodge toward `dir`; stagger reels the way the blow pushes
    if (name === 'dodge' || name === 'stagger') {
      const k = this.localDir(o.dir);
      const key = Math.abs(k.x) > Math.abs(k.z) ? (k.x > 0 ? 'l' : 'r') : k.z > 0 ? 'f' : 'b';
      steps = [{ ...steps[0], act: (name === 'dodge' ? 'cb_dodge_' : 'mo_reel_') + key }];
    }
    if (def.react) {
      const d = o.dir ?? this.forward(_v2).multiplyScalar(-1);
      this.rig.hit(d.x, d.z, 'torso_u', 0.8);
    }
    if (def.expr) this.rig.setExpression(def.expr, def.loop || def.hold ? 0 : steps.reduce((a, s) => a + s.dur, 0) / (o.speed ?? 1) + 0.4);
    else if (prev?.def.expr) this.rig.setExpression('neutral');
    this.cur = { name, def, steps, si: 0, t: 0, lastU: -1, speed: o.speed ?? 1, loop: o.loop ?? !!def.loop, hold: o.hold ?? !!def.hold, onEvent: o.onEvent, act: steps[0]?.act ?? '', done: false };
    if (def.ragdoll) this.knockDown(o.dir, def.ragdoll === 'ko');
    return this;
  }
  /** stop the playing anim (or only if it is `name`), back to locomotion / idle */
  stop(name?: string) {
    if (!this.cur || (name && this.cur.name !== name)) return;
    if (this.cur.def.expr) this.rig.setExpression('neutral');
    this.cur = null;
  }

  private fire(e: AnimEvent, p: Playing | null) {
    const name = p?.name ?? this.anim;
    p?.onEvent?.(e);
    this.onEvent?.(e, name);
  }

  /** local (root space) xz of a world direction; default: from the front */
  private localDir(dir?: THREE.Vector3) {
    if (!dir) return _v.set(0, 0, -1);
    this.root.updateWorldMatrix(true, false);
    _q.setFromRotationMatrix(this.root.matrixWorld).invert();
    return _v.set(dir.x, 0, dir.z).applyQuaternion(_q).setY(0).normalize();
  }
  private forward(out: THREE.Vector3) {
    this.root.updateWorldMatrix(true, false);
    const e = this.root.matrixWorld.elements;
    return out.set(e[8], 0, e[10]).normalize();
  }

  // ================================================================== physics
  /** ragdoll: impulse = world velocity (m/s) given to the body; stays down until recover() (or the knockdown anim gets up) */
  ragdoll(impulse?: THREE.Vector3, part = 'torso_u') {
    this.root.updateWorldMatrix(true, true);
    const imp = impulse ?? this.forward(_v2).multiplyScalar(-3).setY(1.5);
    this.rig.startRagdoll(_v3.copy(this.vel), imp, part, Infinity, { slack: true });
    if (!this.knock) this.knock = { t: 0, recoverAt: Infinity, ko: true, landed: false };
  }
  get ragdolled() { return this.rig.ragdolling; }
  private knockDown(dir: THREE.Vector3 | undefined, ko: boolean) {
    this.root.updateWorldMatrix(true, true);
    const push = dir ? _v2.copy(dir).setY(0).normalize() : this.forward(_v2).multiplyScalar(-1);
    const imp = push.multiplyScalar(ko ? 4.2 : 3.4).setY(1.6);
    this.rig.startRagdoll(_v3.copy(this.vel), imp, 'torso_u', Infinity, { slack: ko });
    this.knock = { t: 0, recoverAt: ko ? Infinity : 1.35, ko, landed: false };
  }
  /**
   * Get up from a ragdoll: the root moves to where the body lies (read root.position afterwards) and turns so the
   * get-up starts from the fallen pose; plays mo_getup_front / _back, then idles. Returns the new root position.
   */
  recover(): THREE.Vector3 {
    const R = this.rig.ragdoll;
    if (!R?.active) { this.knock = null; return this.root.position; }
    const up = _v, belly = _v2;
    R.trunkWorld(up, belly);
    const faceDown = belly.y < 0;
    const pel = R.pelvisWorld(new THREE.Vector3());
    const toward = faceDown ? R.headWorld(new THREE.Vector3()) : R.feetWorld(new THREE.Vector3());
    const yaw = Math.atan2(toward.x - pel.x, toward.z - pel.z);
    // root in its parent's frame
    this.root.updateWorldMatrix(true, false);
    const wy = this.root.getWorldPosition(_v3).y;
    const parent = this.root.parent;
    const target = new THREE.Vector3(pel.x, wy, pel.z);
    if (parent) { parent.updateWorldMatrix(true, false); parent.worldToLocal(target); parent.getWorldQuaternion(_q); }
    else _q.identity();
    this.root.position.copy(target);
    _e.setFromQuaternion(_q, 'YXZ');
    this.root.rotation.y = yaw - _e.y;
    this.root.updateMatrixWorld(true);
    this.knock = null;
    const def = ANIMS.getup;
    const act = faceDown ? 'mo_getup_front' : 'mo_getup_back';
    this.cur = { name: 'getup', def, steps: [{ act, dur: 1.8 }], si: 0, t: 0, lastU: -1, speed: 1, loop: false, hold: false, act, done: false };
    this.rig.recoverRagdoll(0.35);
    this.rig.anim.resetFeet();
    this.hasLast = false;
    return this.root.position;
  }

  // ================================================================== looks
  /** neutral, smile, happy, grin, surprised, sad, angry, sleepy, pain, fear, think, wink, cool, dead (+ aliases); hold seconds (0 = until changed) */
  setExpression(name: string, hold = 0) { this.rig.setExpression(name, hold); }
  /** skyborn wings (HEROKIT part clips): 'folded' | 'open' | 'flap' | 'glide' */
  setWings(mode: string) { this.raceKit?.play(mode, { loop: mode !== 'open' && mode !== 'folded' }); }
  /** 0 dry .. 1 soaked (darker, glossier) */
  setWet(v: number) { this.rig.uniforms.uWet.value = Math.max(0, Math.min(1, v)); }
  /** a hit flash: the whole body tints `color` and fades over `dur` seconds */
  flash(color: THREE.ColorRepresentation = 0xffffff, dur = 0.12, strength = 0.75) {
    const c = _col.set(color);
    this.rig.uniforms.uFlash.value.set(c.r, c.g, c.b, strength);
    this.flashT = dur; this.flashDur = Math.max(0.01, dur);
  }
  /** a steady emissive glow (skills, buffs); intensity 0 turns it off */
  glow(color: THREE.ColorRepresentation = 0xffd890, intensity = 0.5) {
    const m = this.rig.material;
    m.emissive.set(color);
    m.emissiveIntensity = intensity;
  }
  /** parent an object to a bone (bone frame, metres at the rig's unscaled size) */
  attach(obj: THREE.Object3D, bone: string = 'chest') { return attachPart(this, bone, obj); }
  /** put an object in a hand (null clears); grip 'auto' sizes it like Limbo's items */
  hold(obj: THREE.Object3D | null, hand: 'L' | 'R' = 'R', grip: 'perp' | 'along' | 'auto' | 'raw' = 'auto') {
    this.rig.hold(hand, obj, grip);
    if (hand === 'R') this.inp.holding = !!obj; else this.inp.heldL = !!obj;
  }
  /** world position of a bone */
  bonePos(name: string, out = new THREE.Vector3()) {
    const b = this.bones[name] ?? this.rig.bones.chest;
    b.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(b.matrixWorld);
  }
  /** world position of the crown of the head (labels, speech bubbles) */
  headTop(out = new THREE.Vector3()) {
    const hb = this.rig.bones.head;
    hb.updateWorldMatrix(true, false);
    const d = this.rig.dims;
    return out.set(0, 0.215 * d.headS * d.s, 0).applyMatrix4(hb.matrixWorld);
  }
  /** painted faces animate (blinks, talking): switch off for far crowds */
  set faceAnim(v: boolean) { this.rig.faceAnim = v; }

  // ================================================================== per frame
  update(dt: number, o: UpdateOpts = {}) {
    if (this.disposed) return;
    const R = this.root;
    R.updateWorldMatrix(true, false);
    const me = R.matrixWorld.elements;
    R.matrixWorld.decompose(_v3, _q, _s);
    const ws = _s.x * this.spec.scale;
    const px = me[12], py = me[13], pz = me[14];
    // ground velocity
    if (o.velocity) this.vel.copy(o.velocity);
    else if (this.hasLast && dt > 0) {
      const k = 1 - Math.exp(-12 * dt);
      _v.set((px - this.lastPos.x) / dt, (py - this.lastPos.y) / dt, (pz - this.lastPos.z) / dt);
      if (_v.lengthSq() > 400) _v.set(0, 0, 0); // a teleport
      this.vel.lerp(_v, k);
    }
    this.lastPos.set(px, py, pz); this.hasLast = true;
    const groundSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.groundFn = o.ground ?? null;
    // ---------------- the playing anim: time, events, chains, end
    const P = this.cur;
    let action = '', actionT = 0, actionDur = 1, full: AnimInput['full'] = '', stance: AnimInput['stance'] = o.inWater ? 'swim' : 'stand';
    let panic = 0, tired = 0;
    if (P && !P.done) {
      const st = P.steps[P.si];
      P.t += dt * P.speed;
      const dur = Math.max(0.01, st.dur);
      let u = P.t / dur;
      if (st.ev) for (const [eu, e] of st.ev) if (P.lastU < eu && u >= eu) this.fire(e, P);
      P.lastU = u;
      if (u >= 1) {
        if (P.si < P.steps.length - 1) { P.si++; P.t -= dur; P.lastU = -1; P.act = P.steps[P.si].act; u = P.t / Math.max(0.01, P.steps[P.si].dur); }
        else if (P.loop) { P.t %= dur; P.si = 0; P.act = P.steps[0].act; P.lastU = -1; u = P.t / dur; }
        else if (P.hold) { P.t = dur; u = 1; }
        else { P.done = true; this.fire('end', P); if (this.cur === P) this.cur = null; }
      }
      if (!P.done) {
        const s2 = P.steps[P.si];
        action = P.act; actionT = P.t; actionDur = s2.dur;
        full = P.def.full ?? '';
        if (P.def.stance) stance = P.def.stance;
        panic = P.def.panic ?? 0; tired = P.def.tired ?? 0;
      }
    }
    // ---------------- knockdown: lie, then get up
    const K = this.knock;
    if (K) {
      K.t += dt;
      const Rg = this.rig.ragdoll;
      if (!K.landed && (K.t > 0.7 || Rg?.settled)) { K.landed = true; this.fire('land', this.cur); }
      if (K.t > K.recoverAt) this.recover();
    }
    // ---------------- idle personality when nothing plays and the body is not moving
    let speed = groundSpeed / ws;
    if (speed < 0.05 && this.locoSpeed > 0 && !action) speed = this.locoSpeed;
    if (!action && !full && stance === 'stand' && speed < 0.3 && !K) {
      this.idleT += dt;
      const pi = PERSONALITY_IDLE[this.personality];
      if (pi) { action = pi.act; actionT = this.idleT; actionDur = 4; panic = pi.panic ?? 0; tired = pi.tired ?? 0; }
    } else this.idleT = 0;
    // a harpoon or an anchor is carried (upright / shouldered) rather than held out, standing or walking
    if (!action && !full && stance === 'stand' && !K && this.inp.holding && (this.weaponClass === 'heavy' || this.weaponClass === 'spear')) {
      this.carryT += dt; action = 'sc_carry'; actionT = this.carryT; actionDur = 4;
    } else this.carryT = 0;
    // ---------------- Limbo animator input (rig units: world / scale)
    const I = this.inp;
    I.speed = speed; I.stance = stance; I.full = full; I.action = action as AnimInput['action']; I.actionT = actionT; I.actionDur = actionDur;
    I.panic = panic; I.tired = tired; I.lod = this.animLod;
    I.body = this.rig.bodyExtents();
    I.wx = px / ws; I.wy = py / ws; I.wz = pz / ws;
    _e.setFromQuaternion(_q, 'YXZ'); I.wyaw = _e.y;
    I.ground = this.groundFn ? this.groundRig : undefined;
    if (o.lookAt) { I.lookX = o.lookAt.x / ws; I.lookY = o.lookAt.y / ws; I.lookZ = o.lookAt.z / ws; I.lookW = 1; } else I.lookW = 0;
    const talk = !!o.talking || !!(P && !P.done && P.def.talk);
    if (talk !== this.rig.talking) this.rig.talking = talk;
    this.rig.animate(dt, I);
    this.raceKit?.update(dt);
    // ---------------- HD head / hands near the camera, the painted Limbo head (LOD1) beyond
    const hd = this.hd;
    if (hd) {
      const on = this.hdMode === 'on' || (this.hdMode === 'auto' && this.camDist < this.hdNear * (this.rig.hdActive ? 1.2 : 1));
      if (on !== this.rig.hdActive) { this.rig.hdActive = on; hd.mesh.visible = on; }
      if (on) hd.update(dt);
    }
    // ---------------- footsteps
    const n = this.rig.anim.steps;
    if (n !== this.steps) { this.steps = n; if (!action || speed > 0.3) this.fire('step', this.cur); }
    // ---------------- flash fade
    if (this.flashT > 0) {
      this.flashT -= dt;
      const f = this.rig.uniforms.uFlash.value;
      f.w = this.flashT > 0 ? f.w * Math.min(1, this.flashT / this.flashDur) : 0;
    }
  }
  /** the floor callback in rig units (bound once: no per-frame closures) */
  private groundRig = (x: number, z: number) => {
    const ws = this.spec.scale * this.root.getWorldScale(_s).x;
    return this.groundFn ? this.groundFn(x * ws, z * ws) / ws : 0;
  };

  dispose() {
    this.disposed = true;
    this.hd?.dispose();
    this.hd = null;
    this.raceKit?.dispose();
    this.raceKit = null;
    this.rig.hold('R', null); this.rig.hold('L', null);
    this.rig.dispose();
    this.root.removeFromParent();
  }
}
const warned = new Set<string>();
const _col = new THREE.Color();

/**
 * Hang an object on a character's bone (any name in `char.bones`: hips spine chest neck head lids, uarmL farmL handL
 * fing1L fing2L thumbL (and R), thighL shinL footL (and R), secondary hair coat pack badge bust). The object's
 * transform is in the bone's frame at the rig's unscaled size (metres; +Y up, +Z the character's front, +X its left).
 * Returns the object; remove it with obj.removeFromParent().
 */
export function attachPart(char: Character, boneName: string, obj: THREE.Object3D): THREE.Object3D {
  const b = char.bones[boneName];
  if (!b) { console.warn('[chars] no bone', boneName); char.root.add(obj); return obj; }
  b.add(obj);
  return obj;
}

/** joint names of the Limbo rig (the animated skeleton) */
export const JOINT_NAMES: readonly JointName[] = ['hips', 'spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];

/** Build a character from a look. */
export function buildCharacter(look: CharLook, opts: CharOpts = {}) { return new Character(look, opts); }
