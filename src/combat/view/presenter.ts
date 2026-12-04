// Sim events -> what you see and hear: animations, hit flashes, hitstop / shake / slow-mo, particles, sounds, damage
// numbers, barks, telegraph decals, projectiles, props, fire. Every blow: anticipation (tell / telegraph), impact
// (flash, sparks, hitstop, sound), reaction (flinch / reel / ragdoll, number, bark).
import * as THREE from 'three';
import { engine } from '../../core/engine';
import { audio } from '../../core/audio';
import { input } from '../../core/input';
import { fx, type FxEmitter } from '../../gfx/fx';
import { prop } from '../../gfx/props';
import { loadWeapon } from '../../chars/weapons';
import { PixelTags, PixelBars, type TagStyle } from './marks';
import { SKILLS } from '../../data/skills';
import { FOE_SKILLS } from '../../data/encounters';
import type { Sim } from '../sim/sim';
import type { SimEvent, Unit, Prop, Proj, FireCell } from '../sim/types';
import type { Stage } from './stage';
import { Body } from './bodies';
import type { Decals } from './decals';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _v = V(), _w = V(), _d = V();
const HIT_SFX: Record<string, string> = { blade: 'sword_hit', knives: 'blade_cut', blunt: 'thud', heavy: 'impact_heavy', spear: 'blade_cut', pistol: 'thud', long: 'thud', fists: 'punch', beast: 'punch', bullet: 'impact_heavy', fire: 'sizzle', water: 'splash_small', melee: 'punch' };
const SWING_SFX: Record<string, string> = { blade: 'sword_swing', knives: 'whoosh', blunt: 'whoosh', heavy: 'whoosh', spear: 'whoosh', pistol: 'whoosh', long: 'whoosh', fists: 'whoosh', beast: 'growl' };
const MELEE = new Set(['blade', 'knives', 'spear', 'fists', 'blunt', 'heavy', 'beast', 'pistol', 'long', 'melee']);
const CUTS = new Set(['blade', 'knives', 'spear']);

/** a standalone gameplay prop (no ink layer), shadows on */
function mkProp(kind: string, seed: number, scale = 1): THREE.Object3D | null {
  try {
    const o = prop(kind, { seed, ink: false } as never); o.scale.multiplyScalar(scale);
    o.traverse((m) => { const mm = m as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true; } });
    return o;
  } catch (e) { console.warn('[combat] prop', kind, e); return null; }
}

interface Flyer { obj: THREE.Object3D; proj: Proj; spin: number; emitter?: FxEmitter; rope?: THREE.Line }
interface Streak { line: THREE.Line; arr: Float32Array; proj: Proj | null; len: number }

export class Presenter {
  bodies = new Map<number, Body>();
  private propObjs = new Map<number, THREE.Object3D>();
  private flyers: Flyer[] = [];
  private streaks: Streak[] = [];
  private fires = new Map<number, { fire: FxEmitter; smoke: FxEmitter; scorch: THREE.Mesh }>();
  private scorches: { m: THREE.Mesh; t: number }[] = [];
  private burning = new Map<number, FxEmitter>();
  /** in-world pixel text over heads (barks, skill call-outs, the hovered foe's name) and HP bars: no DOM in the arena */
  readonly tags: PixelTags; readonly bars: PixelBars;
  private _anc = new THREE.Vector3();
  private streakMat = new THREE.LineBasicMaterial({ color: 0xffd890, transparent: true, opacity: 0.95, toneMapped: false });
  private knifeMat = new THREE.LineBasicMaterial({ color: 0xdfe6ee, transparent: true, opacity: 0.85, toneMapped: false });
  private ropeMat = new THREE.LineBasicMaterial({ color: 0x8a7350 });
  private scorchMat = new THREE.MeshStandardMaterial({ color: 0x0d0907, roughness: 1, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  private scorchG = new THREE.CircleGeometry(0.62, 18).rotateX(-Math.PI / 2);
  private panMesh: THREE.Object3D | null = null;
  /** HUD hooks */
  onCallout: (text: string, u: Unit | null, kind: 'card' | 'foe' | 'wave' | 'info') => void = () => {};
  onEnergy: () => void = () => {};
  t = 0;

  constructor(private sim: Sim, private stage: Stage, private decals: Decals) {
    this.tags = new PixelTags(stage.scene); this.bars = new PixelBars(stage.scene);
    loadWeapon('pan').then((m) => { this.panMesh = m; }).catch(() => {});
  }

  body(u: Unit) { let b = this.bodies.get(u.id); if (!b) { b = new Body(u, this.stage); u.view = b; this.bodies.set(u.id, b); } return b; }
  private near(p: THREE.Vector3) { const c = engine.camera; if (!c) return 1; return Math.max(0, 1 - c.position.distanceTo(p) / 60); }
  private sfx(id: string, p: THREE.Vector3 | null, vol = 1, rate = 1) { audio.sfx(id, { vol, rate, pos: p ?? undefined }); }
  private vis(u: Unit, out = V()) { return this.stage.toVisual(u.region, u.pos, out); }
  private chest(u: Unit, out = V()) { this.vis(u, out); out.y += u.height * 0.6; return out; }
  private mine(u: Unit | null) { return !!u && u === this.sim.captain; }

  // ================================================================== events
  drain() {
    const E = this.sim.events;
    for (let i = 0; i < E.length; i++) { try { this.on(E[i]); } catch (e) { console.error('[combat] presenter', E[i].type, e); } }
    E.length = 0;
  }

  private on(e: SimEvent) {
    switch (e.type) {
      case 'spawn': this.body(e.u); break;
      case 'act': {
        const b = this.body(e.u);
        if (e.id === 'cancel' || e.id === 'unblock') { if (b.lastAnim && b.lastAnim !== 'dodge') b.stop(); break; }
        if (e.id === 'flintlock_snap') { b.flintlock(); break; }
        if (e.id === 'dodge') {
          b.play('dodge', { dir: V(Math.sin(e.u.facing), 0, Math.cos(e.u.facing)) });
          const p = this.vis(e.u); this.sfx('whoosh', p, 0.55, 1.25); fx.play('dust', p, { scale: 0.55, ramp: this.sim.arena.ground ? 'sand' : 'wood' });
          break;
        }
        if (e.id === 'tell') { b.play('windup', { speed: 1.6 }); b.flash(0xfff0c0, 0.2, 0.4); break; }
        if (e.anim) b.play(e.anim, { speed: e.speed, loop: e.anim === 'repair' || e.anim === 'climb' || e.anim === 'panic' });
        if (e.id.endsWith('_strike')) { const S = FOE_SKILLS[e.id.slice(0, -7)]; if (S?.sfx) this.sfx(S.sfx, this.vis(e.u), 0.9); }
        break;
      }
      case 'swing': this.sfx(SWING_SFX[e.u.wclass] ?? 'whoosh', this.vis(e.u), e.heavy ? 0.85 : 0.5, e.heavy ? 0.85 : 1.02 + Math.random() * 0.12); break;
      case 'hit': this.onHit(e); break;
      case 'dodged': {
        const p = this.chest(e.u); fx.damageNumber(p, 'miss', 'miss');
        if (e.perfect && this.mine(e.u)) { engine.slowmo(0.3, 0.45); this.sfx('whoosh', p, 1, 0.7); this.onCallout('Perfect dodge', e.u, 'info'); input.rumble(0.2, 0.5, 80); }
        break;
      }
      case 'parry': {
        const p = this.chest(e.u); fx.play('sparks', p, { scale: 1.6, count: 2 }); fx.flashLight(p, 0xffe0a0, 6, 0.15);
        this.sfx('sword_clash', p, 1, 1.15); engine.hitstop(0.1); engine.shake(0.22, 6);
        if (this.mine(e.u)) { engine.slowmo(0.35, 0.35); this.onCallout('Parry!', e.u, 'info'); input.rumble(0.6, 0.6, 140); }
        break;
      }
      case 'guard_break': { const p = this.chest(e.u); fx.play('sparks', p, { scale: 1.2 }); this.sfx('wood_break', p, 0.9); this.body(e.u).play('stagger'); fx.damageNumber(p, 'GUARD BROKEN', 'crit'); break; }
      case 'flinch': this.body(e.u).play('hit', { dir: e.dir }); break;
      case 'stagger': this.body(e.u).play('stagger', { dir: e.dir }); break;
      case 'launch': {
        const b = this.body(e.u); const p = this.vis(e.u);
        if (e.big) { b.ragdoll(e.vel); fx.play('dust', p, { scale: 0.7 }); } else b.play('stagger', { dir: _w.set(e.vel.x, 0, e.vel.z) });
        if (e.u.alive) this.sfx('grunt', p, 0.7, (e.u.height > 2.4 ? 0.75 : 0.95) + Math.random() * 0.2);
        break;
      }
      case 'land': {
        const p = this.vis(e.u); const b = this.body(e.u);
        if (e.surface !== 'water' && e.speed > 3) {
          fx.play('dust', p, { scale: Math.min(1.4, 0.4 + e.speed * 0.08), ramp: this.sim.arena.ground ? 'sand' : 'wood' });
          this.sfx('thud', p, Math.min(1, e.speed * 0.1)); if (e.speed > 7) engine.shake(0.08 * this.near(p), 8);
        }
        // a hard landing that the sim calls "down" without a ragdoll yet: fall now
        if (e.u.state === 'down' && b.ch && !b.ragdolled) b.ragdoll(_w.set(e.u.vel.x, 0.5, e.u.vel.z));
        break;
      }
      case 'getup': {
        const b = this.body(e.u); const w = b.recover();
        if (w && e.u.alive) this.adopt(e.u, b, w); else if (!b.ch) b.play('getup');
        break;
      }
      case 'overboard': {
        const p = this.vis(e.u); this.sfx('shout', p, 0.8, e.u.team === 0 ? 1.1 : 0.9);
        if (e.u.team === 1 && e.u.alive && Math.random() < 0.5) this.bark(e.u, 'Waaagh!');
        break;
      }
      case 'rail_break': this.stage.breakRail(e.region, e.rail); fx.throwDebris('plank', e.pos, 5, { speed: 5, up: 3 }); fx.play('wood_chips', e.pos, { scale: 1.2 }); this.sfx('wood_break', e.pos, 1); engine.shake(0.15 * this.near(e.pos), 6); break;
      case 'splash': {
        const p = _d.copy(e.pos); if (this.stage.ocean) p.y = this.stage.ocean.heightAt(p.x, p.z);
        fx.play(e.size > 1.3 ? 'splash_big' : 'splash_small', p, { scale: Math.min(2, e.size) }); this.stage.ocean?.splash(p, Math.min(2.2, e.size * 0.85)); // a body, not a cannonball (ocean: ~1.5 m)
        this.sfx(e.size > 1.3 ? 'splash_big' : 'splash_small', p, 1);
        if (e.u) { const b = this.body(e.u); if (b.ragdolled && e.u.alive) { b.recover(); b.stop(); } }
        break;
      }
      case 'swim': { const b = this.body(e.u); if (b.ragdolled) { b.recover(); } b.stop(); this.sfx('swim', this.vis(e.u), 0.5); break; }
      case 'climb': { const b = this.body(e.u); b.resetClimb(); if (b.ragdolled) b.recover(); b.play('climb', { loop: true }); this.sfx('rope_creak', this.vis(e.u), 0.5); break; }
      case 'climbed': { const b = this.body(e.u); b.stop(); fx.play('splash_small', this.vis(e.u), { scale: 0.4 }); this.sfx('step_wood', this.vis(e.u), 0.8); break; }
      case 'lost': break;
      case 'fled': break;
      case 'ko': case 'death': this.onDown(e.u, e.type === 'death', e.src); break;
      case 'heal': { const p = this.chest(e.u); fx.play('heal_motes', p, { scale: 0.9, duration: 1.2 }); fx.damageNumber(p, '+' + Math.round(e.amount), 'heal'); this.sfx('heal', p, 0.6); this.body(e.u).flash(0x9cff9c, 0.3, 0.45); break; }
      case 'status': this.onStatus(e.u, e.id); break;
      case 'bark': this.bark(e.u, e.text); break;
      case 'shot': this.onShot(e.u, e.from, e.to, e.kind); break;
      case 'proj': this.onProj(e.p); break;
      case 'proj_end': this.onProjEnd(e.p, e.pos, e.hitUnit); break;
      case 'explode': this.onExplode(e.pos, e.radius, e.kind); break;
      case 'prop_hit': { const o = this.propObjs.get(e.prop.id); if (o) o.userData.kick = 0.25; fx.play('wood_chips', _v.copy(e.pos).setY(e.pos.y + 0.5), { scale: 0.6 }); this.sfx('wood_hit', e.pos, 0.8); break; }
      case 'prop_break': this.onPropBreak(e.prop, e.pos); break;
      case 'prop_pick': this.body(e.u).play('carry', { loop: true }); this.sfx('grunt', e.prop.pos, 0.5, 1.1); break;
      case 'prop_throw': this.sfx('whoosh', e.prop.pos, 0.8, 0.8); break;
      case 'prop_land': this.sfx('thud', e.prop.pos, 0.8); break;
      case 'keg_lit': {
        this.sfx('fire_ignite', e.prop.pos, 0.8);
        const o = this.propObjs.get(e.prop.id); if (o && !o.userData.fuse) o.userData.fuse = fx.emitter('sparks', o, { offset: V(0, 0.75, 0), rate: 2, scale: 0.35 });
        break;
      }
      case 'water': fx.play('spray', _v.copy(e.pos).setY(e.pos.y + 0.4), { scale: e.radius * 0.6 }); fx.play('splash_small', e.pos, { scale: e.radius * 0.5 }); this.sfx('splash_small', e.pos, 0.8); break;
      case 'fire': this.onFire(e.cell, e.on); break;
      case 'telegraph': this.decals.telegraph(e.tel); if (e.tel.kind !== 'ally' && e.tel.owner) this.body(e.tel.owner).flash(0xff4020, 0.35, 0.35); break;
      case 'telegraph_end': this.decals.end(e.tel); break;
      case 'skill': this.onSkill(e.u, e.id); break;
      case 'skill_fire': this.onSkillFire(e.u, e.id, e.pos); break;
      case 'steal': { const p = this.chest(e.from); fx.play('coins', p, { count: 6 }); if (e.gold) fx.damageNumber(p, '+' + e.gold + ' G', 'gold'); this.sfx('coin', p, 0.8); break; }
      case 'pickup_body': {
        this.body(e.u).play('carry', { loop: true }); const b = this.body(e.body); if (b.ragdolled) b.recover(); b.play('panic', { loop: true });
        this.sfx('grunt', this.vis(e.u), 0.8); if (e.body.alive) this.bark(e.body, 'Put me DOWN!');
        break;
      }
      case 'rope': this.body(e.u).play('climb', { loop: true }); this.sfx('rope_creak', this.vis(e.u), 0.8); this.sfx('whoosh', this.vis(e.u), 0.7, 0.8); if (e.u.team === 0 && e.u !== this.sim.captain) this.bark(e.u, 'Yaaargh!'); break;
      case 'order': break;
      case 'morale_break': this.body(e.u).expression('fear', 3); break;
      case 'wave': this.onCallout(e.bark ?? 'Reinforcements!', e.units[0] ?? null, 'wave'); this.sfx('bell', null, 0.8); for (const u of e.units) this.body(u); break;
      case 'energy': this.onEnergy(); break;
      case 'enrage': this.body(e.u).flash(0xff3010, 0.5, 0.5); break;
      case 'end': break;
    }
  }

  private onHit(e: Extract<SimEvent, { type: 'hit' }>) {
    const b = this.body(e.dst); const p = this.stage.toVisual(e.dst.region, e.pos, V());
    const dmg = Math.max(0, Math.round(e.dmg));
    const dot = (e.kind === 'fire' && !e.src) || e.kind === 'bleed' || e.kind === 'drown';
    const mine = this.mine(e.src) || this.mine(e.dst);
    if (dot) { if (dmg > 0) fx.damageNumber(p, dmg, 'dmg'); b.flash(e.kind === 'fire' ? 0xff7a30 : 0xc02020, 0.1, 0.4); return; }
    if (e.blocked) {
      fx.play('sparks', p, { scale: 0.9, dir: e.dir }); this.sfx('sword_clash', p, 0.85, 0.95 + Math.random() * 0.15); fx.damageNumber(p, dmg, 'block');
      if (mine) { engine.hitstop(0.035); engine.shake(0.07, 9); }
      return;
    }
    b.flash(e.crit ? 0xffd070 : 0xffffff, e.heavy ? 0.16 : 0.1, e.heavy ? 0.95 : 0.8);
    if (e.dst.alive && b.ch && Math.random() < 0.6) b.expression('pain', 0.7);
    if (MELEE.has(e.kind)) {
      if (CUTS.has(e.kind)) fx.play('slash_arc', p, { dir: e.dir, scale: e.heavy ? 1.2 : 0.8, flip: Math.random() < 0.5 });
      fx.play('impact', p, { scale: e.heavy ? 1.15 : 0.65, dir: e.dir });
      if (e.heavy) fx.play('shockwave', _v.copy(p).setY(p.y - e.dst.height * 0.5), { scale: 0.45 });
    } else if (e.kind === 'bullet') { fx.play('impact', p, { scale: 0.55, dir: e.dir }); fx.play('sparks', p, { scale: 0.45, dir: e.dir }); }
    else if (e.kind === 'water') fx.play('spray', p, { dir: e.dir, scale: 0.8 });
    else if (e.kind === 'fire') fx.play('embers', p, { scale: 0.7, duration: 0.6 });
    if (e.kind !== 'explosion') this.sfx(HIT_SFX[e.kind] ?? 'punch', p, e.heavy ? 1 : 0.8, 0.9 + Math.random() * 0.2);
    if (e.dst.alive && Math.random() < 0.35) this.sfx('hurt', p, 0.45, e.dst.height > 2.4 ? 0.7 : e.dst.height < 1.3 ? 1.35 : 1);
    fx.damageNumber(p, dmg, e.crit ? 'crit' : 'dmg');
    // juice where the player is involved (crew-on-crew hits stay light so 30 units don't stutter the clock)
    if (mine) {
      const big = e.crit || e.heavy || !e.dst.alive;
      engine.hitstop(big ? 0.08 : 0.045); engine.shake(big ? 0.28 : 0.11, big ? 5 : 9);
      if (this.mine(e.src)) input.rumble(big ? 0.5 : 0.25, big ? 0.6 : 0.3, big ? 110 : 60);
      if (this.mine(e.dst)) { engine.flash(0x8a0c0c, 0.16, 6); input.rumble(0.6, 0.3, 120); }
    } else if (e.heavy && this.near(p) > 0.5) engine.shake(0.06, 8);
    if (e.dst.alive && e.dst.barks.hurt?.length && dmg > e.dst.maxHp * 0.12 && Math.random() < 0.3) this.sim.bark(e.dst, e.dst.barks.hurt[Math.floor(Math.random() * e.dst.barks.hurt.length)], 'hurt');
  }

  private onDown(u: Unit, death: boolean, src: Unit | null) {
    const b = this.body(u); const p = this.chest(u);
    if (b.ch) { if (!b.ragdolled) b.ragdoll(_w.set(-Math.sin(u.facing) * 2.5, 1.2, -Math.cos(u.facing) * 2.5)); }
    else b.play('ko');
    b.expression('dead', 0);
    this.sfx('ko', p, 0.9); fx.play('dust', this.vis(u), { scale: 0.8 });
    if (death && u.team === 1) {
      fx.play('coins', p, { count: u.boss ? 14 : 3 });
      if (u.boss) { engine.slowmo(0.2, 1.4); engine.flash(0xffe6b0, 0.35, 2); }
      else if (this.mine(src)) engine.slowmo(0.45, 0.22);
    }
    if (!death && u === this.sim.captain) { engine.slowmo(0.25, 1.6); engine.flash(0x400000, 0.45, 1.5); }
    const em = this.burning.get(u.id); if (em) { em.stop(); this.burning.delete(u.id); }
  }

  private onStatus(u: Unit, id: string) {
    const b = this.body(u);
    if (id === 'burn' && !this.burning.has(u.id)) this.burning.set(u.id, fx.emitter('fire', b.root, { offset: V(0, (u.height * 0.45) / Math.max(0.01, u.scale), 0), rate: 0.45, scale: 0.35 }));
    if (id === 'stun') { b.expression('surprised', 2); fx.play('sparks', this.chest(u), { scale: 0.5 }); }
    if (id === 'blind') b.expression('pain', 2.5);
    if (id === 'rally') b.flash(0xffcf60, 0.5, 0.5);
    if (id === 'soak') { const em = this.burning.get(u.id); if (em) { em.stop(); this.burning.delete(u.id); } }
  }

  bark(u: Unit, text: string) { this.say(u, text, 'bark'); }
  /** pixel text over a unit's head: 'bark' (speech) or 'card' / 'foe' (skill call-out) */
  say(u: Unit, text: string, style: TagStyle) {
    if (!text) return; this.body(u);
    this.tags.say(() => this.anchor(u, 0.55), text, style, style === 'bark' ? u : null);
  }
  /** a point over the head (body head bone) for in-world labels; null once the body is gone */
  anchor(u: Unit, up: number): THREE.Vector3 | null {
    const b = this.bodies.get(u.id); if (!b || u.out) return null;
    return this._anc.set(b.head.x, b.head.y + up, b.head.z);
  }

  private onShot(u: Unit, from: THREE.Vector3, to: THREE.Vector3, kind: string) {
    const f = this.stage.toVisual(u.region, from, V());
    const dir = V().subVectors(to, from).normalize();
    if (kind === 'water') { fx.play('water_lance', f, { to: to.clone(), dir }); this.sfx('splash_big', f, 0.7, 1.3); return; }
    if (kind === 'spear') { this.sfx('whoosh', f, 0.7, 0.8); return; }
    fx.play('muzzle_flash', f, { dir, scale: kind === 'long' ? 1.1 : 0.8 }); fx.play('muzzle_smoke', f, { dir, scale: kind === 'long' ? 1.2 : 0.8 });
    fx.flashLight(f, 0xffc070, 4, 0.08, 10);
    this.sfx(kind === 'long' ? 'musket_shot' : 'gun_shot', f, 1, 0.95 + Math.random() * 0.1);
    if (this.mine(u)) { engine.shake(0.12, 10); input.rumble(0.4, 0.3, 70); }
  }

  private streak(p: Proj, knife: boolean) {
    let s = this.streaks.find((x) => !x.proj);
    if (!s) {
      const arr = new Float32Array(6); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const line = new THREE.Line(g, this.streakMat); line.frustumCulled = false; line.renderOrder = 4; line.userData.noStyle = line.userData.noInk = true; this.stage.scene.add(line);
      s = { line, arr, proj: null, len: 2 }; this.streaks.push(s);
    }
    s.proj = p; s.len = knife ? 0.7 : 2.4; s.line.material = knife ? this.knifeMat : this.streakMat; s.line.visible = false;
  }

  private onProj(p: Proj) {
    let obj: THREE.Object3D | null = null; let spin = 0; let emitter: FxEmitter | undefined; let rope: THREE.Line | undefined;
    switch (p.kind) {
      case 'belch': {
        fx.fireballSplit(p.from, p.to, (q) => this.sim.impact(p, q), { speed: 18, spread: 2.6 });
        this.sfx('fireball', p.from, 1); this.sfx('burp', p.from, 1, 0.8);
        return;
      }
      case 'bullet': this.streak(p, false); return;
      case 'knife': this.streak(p, true); this.sfx('whoosh', p.from, 0.35, 1.5); return;
      case 'water': return;
      case 'pan': if (this.panMesh) { obj = this.panMesh.clone(); obj.scale.setScalar(1.1); spin = 14; emitter = fx.emitter('embers', obj, { rate: 0.6 }); } break;
      case 'keg': obj = mkProp('powder_keg', p.id, 0.9); spin = 6; if (obj) emitter = fx.emitter('sparks', obj, { offset: V(0, 0.6, 0), rate: 2, scale: 0.35 }); break;
      case 'anchor': obj = mkProp('anchor', 1, 2.2); this.sfx('anchor_chain', p.to, 1); break;
      case 'hook': {
        obj = mkProp('anchor', 2, 0.42); spin = 10; this.sfx('rope_twang', p.from, 0.9);
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
        rope = new THREE.Line(g, this.ropeMat); rope.frustumCulled = false; this.stage.scene.add(rope);
        break;
      }
      default: return;
    }
    if (obj) { obj.position.copy(p.from); this.stage.scene.add(obj); this.flyers.push({ obj, proj: p, spin, emitter, rope }); }
  }
  private onProjEnd(p: Proj, pos: THREE.Vector3, hit: Unit | null) {
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i]; if (f.proj !== p) continue;
      f.emitter?.stop(); f.obj.removeFromParent(); if (f.rope) { f.rope.geometry.dispose(); f.rope.removeFromParent(); }
      this.flyers.splice(i, 1);
    }
    for (const s of this.streaks) if (s.proj === p) { s.proj = null; s.line.visible = false; }
    if (p.kind === 'pan') { fx.play('embers', pos, { scale: 0.8, duration: 0.5 }); fx.play('fire', pos, { scale: 0.5, duration: 0.8 }); this.sfx('sizzle', pos, 0.8); this.sfx('thud', pos, 0.6, 1.3); }
    if ((p.kind === 'bullet' || p.kind === 'knife') && !hit) {
      const r = this.sim.arena.regionAt(pos.x, pos.z);
      if (r < 0 && this.stage.ocean) { const q = _d.copy(pos); q.y = this.stage.ocean.heightAt(q.x, q.z); fx.play('splash_small', q, { scale: 0.3 }); }
      else fx.play('wood_chips', pos, { scale: 0.35 });
    }
  }

  private onExplode(pos: THREE.Vector3, r: number, kind: string) {
    const region = this.sim.arena.regionAt(pos.x, pos.z); const p = this.stage.toVisual(region, pos, V());
    if (kind === 'fizzle') { fx.play('smoke', p, { scale: 0.6, ramp: 'steam' }); this.sfx('sizzle', p, 0.9); return; }
    if (kind === 'anchor') {
      fx.play('shockwave', p, { scale: r * 0.6 }); fx.play('dust', p, { scale: 2 }); fx.play('wood_chips', p, { scale: 2.2 }); fx.throwDebris('plank', p, 8, { speed: 7, up: 6 });
      this.sfx('impact_heavy', p, 1); this.sfx('wood_break', p, 1); engine.shake(0.6 * Math.max(0.4, this.near(p)), 3.5); engine.hitstop(0.1);
      const a = mkProp('anchor', 1, 2.2);
      if (a) { a.position.copy(p); a.position.y -= 0.35; a.rotation.set(0.25, Math.random() * 6, 0.12); this.stage.scene.add(a); setTimeout(() => a.removeFromParent(), 6000); }
      return;
    }
    fx.play('explosion', p, { scale: (r / 3.6) * (kind === 'keg' ? 1 : 0.6), quiet: kind !== 'keg' && kind !== 'blast' });
    this.sfx(r > 3 ? 'explosion_big' : 'explosion', p, 1);
    engine.shake((kind === 'keg' ? 0.55 : 0.3) * Math.max(0.3, this.near(p)), 3.5); engine.hitstop(kind === 'keg' ? 0.07 : 0.03);
    input.rumble(0.8, 0.8, 220);
  }

  private onPropBreak(pr: Prop, pos: THREE.Vector3) {
    const o = this.propObjs.get(pr.id); const p = this.stage.toVisual(pr.region, pos, V()); p.y += 0.4;
    if (o) { (o.userData.fuse as FxEmitter | undefined)?.stop(); o.removeFromParent(); this.propObjs.delete(pr.id); }
    fx.throwDebris(pr.kind === 'crate' ? 'plank' : 'chip', p, pr.kind === 'bucket' ? 3 : 7, { speed: 4.5, up: 3.5 });
    fx.play('wood_chips', p, { scale: 1 }); this.sfx('wood_break', p, 1);
  }

  private onFire(c: FireCell, on: boolean) {
    const f = this.fires.get(c.key);
    if (on && !f) {
      const p = this.stage.toVisual(c.region, _v.set(c.x, c.y, c.z), V());
      const scorch = new THREE.Mesh(this.scorchG, this.scorchMat); scorch.position.set(p.x, p.y + 0.03, p.z); scorch.rotation.y = Math.random() * 6; scorch.scale.setScalar(0.8 + Math.random() * 0.5); scorch.renderOrder = 1; scorch.userData.noInk = true; this.stage.scene.add(scorch);
      this.fires.set(c.key, { fire: fx.emitter('fire', p.clone(), { rate: 0.7, scale: 0.7 }), smoke: fx.emitter('smoke', p.clone().setY(p.y + 0.8), { rate: 0.25, scale: 0.6 }), scorch });
      if (Math.random() < 0.3) this.sfx('fire_ignite', p, 0.5);
    } else if (!on && f) {
      f.fire.stop(); f.smoke.stop(); this.fires.delete(c.key);
      const p = f.scorch.position; fx.play('smoke', p, { scale: 0.5, ramp: 'steam' }); if (Math.random() < 0.4) this.sfx('sizzle', p, 0.4);
      this.scorches.push({ m: f.scorch, t: 25 });
    }
  }

  private onSkill(u: Unit, id: string) {
    const S = SKILLS[id]; const F = FOE_SKILLS[id];
    if (S && u.team === 0) { this.onCallout(S.name, u, 'card'); this.sfx('card_play', null, 0.7); if (u.kind !== 'companion') this.body(u).expression('angry', 1.2); }
    else if (F && F.name) { this.onCallout(F.name, u, 'foe'); this.body(u).expression('angry', 1.5); }
    if (id === 'big_belch') { this.sfx('beast', this.vis(u), 0.9, 1.1); const cr = this.body(u).cr; if (cr) { cr.glow(1); setTimeout(() => cr.glow(0), 1500); } }
    if (id === 'tidefist') { engine.grading({ desat: 0.35 }); setTimeout(() => engine.grading({ desat: 0 }), 1400); this.sfx('wind_gust', this.vis(u), 0.8, 0.7); }
  }
  private onSkillFire(u: Unit, id: string, pos: THREE.Vector3) {
    const region = this.sim.arena.regionAt(pos.x, pos.z); const p = this.stage.toVisual(region >= 0 ? region : u.region, pos, V());
    const fwdV = _w.set(Math.sin(u.facing), 0, Math.cos(u.facing));
    switch (id) {
      case 'rally_cry': case 'rally_foes': fx.play('rally_ring', p, { scale: id === 'rally_cry' ? 2.2 : 1.8 }); this.sfx('buff', p, 0.9); this.sfx('shout', p, 0.8); break;
      case 'riptide_step': fx.play('splash_big', p, { scale: 1.1 }); fx.play('spray', p, { scale: 1.4 }); this.sfx('splash_big', p, 1); break;
      case 'mast_sweep': fx.play('wood_chips', p.setY(p.y + 1), { scale: 1.6 }); fx.play('dust', p, { scale: 1.6 }); engine.shake(0.3, 5); break;
      case 'updraft': fx.play('feathers', p, { scale: 1.2 }); fx.play('dust', p, { scale: 1.3 }); this.sfx('stomp', p, 1); engine.shake(0.25 * this.near(p), 6); break;
      case 'patch_protocol': fx.play('heal_motes', p.setY(p.y + 1), { scale: 1.3, duration: 1.5 }); this.sfx('heal', p, 0.9); break;
      case 'big_belch': fx.play('fire', p, { scale: 0.6, duration: 1.2 }); this.sfx('explosion', p, 0.7, 1.2); engine.shake(0.12 * this.near(p), 8); break;
      case 'lantern_flash': case 'flash_blind': fx.play('flash', p.setY(p.y + 1), { scale: 2 }); engine.flash(0xfff4d0, 0.45, 4); this.sfx('magic', p, 1); break;
      case 'bellows_blast': case 'bellow': fx.play('spray', p.setY(p.y + 0.8), { scale: 2, dir: fwdV }); fx.play('dust', p, { scale: 1.4 }); this.sfx('wind_gust', p, 0.8, 1.1); break;
      case 'crowns_due': engine.slowmo(0.2, 0.4); engine.flash(0xffe2a0, 0.3, 4); this.sfx('gong', null, 0.6); break;
      case 'boarding_hook': fx.play('dust', p, { scale: 0.8 }); this.sfx('rope_snap', p, 0.9); break;
      case 'anchor_drop': break; // the 'explode' event (kind anchor) does the work
      case 'slam': case 'wake_shove': fx.play('shockwave', p, { scale: 1.2 }); fx.play('dust', p, { scale: 1.8 }); engine.shake(0.35 * this.near(p), 4); this.sfx('impact_heavy', p, 1, 0.8); break;
      case 'tidefist': {
        fx.play('water_lance', _v.copy(p).setY(p.y + 1.1), { dir: fwdV, length: 5 }); fx.play('splash_big', _v.copy(p).addScaledVector(fwdV, 3), { scale: 1.6 });
        engine.shake(0.6, 3); engine.hitstop(0.12); this.sfx('splash_big', p, 1, 0.7); this.sfx('impact_heavy', p, 1, 0.8); break;
      }
      case 'cleave': case 'charge': case 'lunge': case 'headbutt': case 'snip': fx.play('dust', p, { scale: 1.1 }); break;
      default: if (FOE_SKILLS[id]?.shape === 'circle') { fx.play('dust', p, { scale: 1.4 }); fx.play('shockwave', p, { scale: 0.8 }); }
    }
  }

  /** a ragdoll got up somewhere else: the sim adopts that spot (rest frame) if it is plausible ground */
  private adopt(u: Unit, b: Body, world: THREE.Vector3) {
    const A = this.sim.arena; if (u.region < 0 || A.regions[u.region]?.kind === 'plank') return;
    const rest = _d.copy(world); const v = this.stage.shipView(u.region); if (v) rest.applyMatrix4(v.inv);
    if (Math.hypot(rest.x - u.pos.x, rest.z - u.pos.z) > 2.5 || A.regionAt(rest.x, rest.z) !== u.region) { b.root.position.copy(this.vis(u, _w)); return; }
    u.pos.x = rest.x; u.pos.z = rest.z; A.constrain(u, false);
    u.pos.y = A.heightAt(u.region, u.pos.x, u.pos.z);
    u.facing = b.root.rotation.y;
  }

  // ================================================================== per frame
  update(dt: number) {
    this.t += dt;
    const cap = this.sim.captain;
    for (const b of this.bodies.values()) {
      const u = b.u; let look: THREE.Vector3 | null = null;
      if (u.alive) {
        const f = u.act?.face as (Unit | THREE.Vector3 | null | undefined);
        if (u.target && u.target.alive) look = this.chest(u.target, b.look);
        else if (f && (f as Unit).pos) look = this.chest(f as Unit, b.look);
        else if (f) look = b.look.copy(f as THREE.Vector3);
        else if (cap && cap.alive && u !== cap && u.team === 0) look = this.chest(cap, b.look);
      }
      b.update(dt, look);
    }
    // props follow the sim
    for (const pr of this.sim.props) {
      let o = this.propObjs.get(pr.id);
      if (!pr.alive) { if (o) { (o.userData.fuse as FxEmitter | undefined)?.stop(); o.removeFromParent(); this.propObjs.delete(pr.id); } continue; }
      if (!o) {
        const n = mkProp(pr.kind, pr.id); if (!n) continue; o = n;
        o.rotation.y = pr.rot; this.stage.scene.add(o); this.propObjs.set(pr.id, o);
      }
      if (pr.carriedBy) { const b = this.bodies.get(pr.carriedBy.id); if (b) { o.position.copy(b.head); o.position.y += 0.05; o.rotation.set(0, pr.carriedBy.facing, 0); } continue; }
      this.stage.toVisual(pr.flying ? this.sim.arena.regionAt(pr.pos.x, pr.pos.z) : pr.region, pr.pos, o.position);
      if (pr.flying) o.rotation.x += dt * 9; else { o.rotation.x = 0; o.rotation.y = pr.rot; }
      const k = (o.userData.kick as number) ?? 0; if (k > 0) { o.userData.kick = k - dt; o.rotation.z = Math.sin(this.t * 60) * k * 0.4; } else o.rotation.z = 0;
    }
    // flying things
    for (const f of this.flyers) {
      const p = f.proj; const k = Math.min(1, p.t / p.dur);
      f.obj.position.lerpVectors(p.from, p.to, k); if (p.arc) f.obj.position.y += Math.sin(k * Math.PI) * p.arc;
      if (p.kind === 'anchor') f.obj.rotation.set(0.2, 0.4, 0.1); else { f.obj.rotation.x += dt * f.spin; f.obj.rotation.z += dt * f.spin * 0.3; }
      if (f.rope && p.owner) {
        const arr = (f.rope.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
        const ob = this.bodies.get(p.owner.id); const h = ob ? ob.head : this.vis(p.owner, _v);
        arr[0] = h.x; arr[1] = h.y - 0.45; arr[2] = h.z; arr[3] = f.obj.position.x; arr[4] = f.obj.position.y; arr[5] = f.obj.position.z;
        f.rope.geometry.attributes.position.needsUpdate = true;
      }
    }
    for (const s of this.streaks) {
      const p = s.proj; if (!p) continue;
      if (!p.alive) { s.proj = null; s.line.visible = false; continue; }
      const head = p.pos; const d = _v.subVectors(p.to, p.from); const L = d.length(); if (L < 1e-3) continue; d.divideScalar(L);
      const back = Math.min(s.len, head.distanceTo(p.from));
      s.arr[0] = head.x; s.arr[1] = head.y; s.arr[2] = head.z; s.arr[3] = head.x - d.x * back; s.arr[4] = head.y - d.y * back; s.arr[5] = head.z - d.z * back;
      (s.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true; s.line.visible = true;
    }
    this.tags.update(dt);
    for (let i = this.scorches.length - 1; i >= 0; i--) { const S = this.scorches[i]; S.t -= dt; if (S.t <= 0) { S.m.removeFromParent(); this.scorches.splice(i, 1); } }
    // burning bodies stop when the status ends
    for (const [id, em] of this.burning) { const u = this.bodies.get(id)?.u; if (!u || u.status.burn <= 0 || !u.alive) { em.stop(); this.burning.delete(id); } }
  }

  dispose() {
    for (const b of this.bodies.values()) b.dispose(); this.bodies.clear();
    for (const o of this.propObjs.values()) o.removeFromParent(); this.propObjs.clear();
    for (const f of this.fires.values()) { f.fire.stop(); f.smoke.stop(); f.scorch.removeFromParent(); } this.fires.clear();
    for (const e of this.burning.values()) e.stop(); this.burning.clear();
    this.tags.dispose(); this.bars.dispose();
    for (const f of this.flyers) { f.emitter?.stop(); f.obj.removeFromParent(); f.rope?.removeFromParent(); } this.flyers.length = 0;
    for (const s of this.streaks) { s.line.geometry.dispose(); s.line.removeFromParent(); } this.streaks.length = 0;
    this.scorchG.dispose(); this.scorchMat.dispose(); this.streakMat.dispose(); this.knifeMat.dispose(); this.ropeMat.dispose();
    fx.clear();
  }
}
