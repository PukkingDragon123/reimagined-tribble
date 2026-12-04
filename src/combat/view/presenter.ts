// Sim events -> what you see and hear: animations, hit flashes, hitstop / shake / slow-mo, particles, sounds, damage
// numbers, barks, telegraph decals, projectiles, props, fire. Every blow: anticipation, impact, reaction.
import * as THREE from 'three';
import { engine } from '../../core/engine';
import { audio } from '../../core/audio';
import { input } from '../../core/input';
import { fx, type FxEmitter } from '../../gfx/fx';
import { prop } from '../../gfx/props';
import { loadWeapon } from '../../chars/weapons';
import { worldLabel, type WorldLabel } from '../../ui/worldlabel';
import { SKILLS } from '../../data/skills';
import { FOE_SKILLS } from '../../data/encounters';
import type { Sim } from '../sim/sim';
import type { SimEvent, Unit, Prop, Proj, FireCell } from '../sim/types';
import type { Stage } from './stage';
import { Body } from './bodies';
import type { Decals } from './decals';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _v = V(), _w = V();
const HIT_SFX: Record<string, string> = { blade: 'sword_hit', knives: 'blade_cut', blunt: 'thud', heavy: 'impact_heavy', spear: 'blade_cut', pistol: 'thud', long: 'thud', fists: 'punch', beast: 'punch', bullet: 'impact_heavy', explosion: 'explosion', fire: 'sizzle', water: 'splash_small', wind: 'whoosh', melee: 'punch' };
const SWING_SFX: Record<string, string> = { blade: 'sword_swing', knives: 'whoosh', blunt: 'whoosh', heavy: 'whoosh', spear: 'whoosh', pistol: 'whoosh', long: 'whoosh', fists: 'whoosh', beast: 'growl' };

interface Flyer { obj: THREE.Object3D; proj: Proj; spin: number; emitter?: FxEmitter }
interface Tracer { line: THREE.Line; t: number; dur: number }

export class Presenter {
  bodies = new Map<number, Body>();
  private propObjs = new Map<number, THREE.Object3D>();
  private flyers: Flyer[] = [];
  private fires = new Map<number, { fire: FxEmitter; smoke: FxEmitter; scorch: THREE.Mesh }>();
  private burning = new Map<number, FxEmitter>();
  private labels: { l: WorldLabel; t: number }[] = [];
  private tracers: Tracer[] = [];
  private tracerMat = new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9, toneMapped: false });
  private scorchMat = new THREE.MeshBasicMaterial({ color: 0x120c08, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  private scorchG = new THREE.CircleGeometry(0.62, 16).rotateX(-Math.PI / 2);
  private panMesh: THREE.Object3D | null = null;
  /** HUD hooks */
  onCallout: (text: string, u: Unit, kind: 'card' | 'foe' | 'wave' | 'info') => void = () => {};
  onEnergy: () => void = () => {};
  t = 0;

  constructor(private sim: Sim, private stage: Stage, private decals: Decals) {
    loadWeapon('pan').then((m) => { this.panMesh = m; }).catch(() => {});
  }

  body(u: Unit) { let b = this.bodies.get(u.id); if (!b) { b = new Body(u, this.stage); u.view = b; this.bodies.set(u.id, b); } return b; }
  private near(p: THREE.Vector3) { const c = engine.camera as THREE.Camera | undefined; if (!c) return 1; return Math.max(0, 1 - c.position.distanceTo(p) / 60); }
  private sfx(id: string, p: THREE.Vector3 | null, vol = 1, rate = 1) { audio.sfx(id, { vol, rate, pos: p ?? undefined }); }
  private vis(u: Unit, out = V()) { return this.stage.toVisual(u.region, u.pos, out); }
  private chest(u: Unit, out = V()) { this.vis(u, out); out.y += u.height * 0.6; return out; }
  private mine(u: Unit | null) { return !!u && (u === this.sim.captain); }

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
        if (e.id === 'dodge') { b.play('dodge', { dir: _v.set(Math.sin(e.u.facing), 0, Math.cos(e.u.facing)).clone() }); this.sfx('whoosh', this.vis(e.u), 0.6, 1.2); fx.play('dust', this.vis(e.u), { scale: 0.6, ramp: 'wood' as never }); break; }
        if (e.id === 'tell') { b.play('windup', { speed: 1.6 }); b.flash(0xfff2c0, 0.22, 0.45); break; }
        if (e.anim) b.play(e.anim, { speed: e.speed, loop: e.anim === 'repair' || e.anim === 'climb' });
        if (e.id.endsWith('_strike')) { const S = FOE_SKILLS[e.id.slice(0, -7)]; if (S?.sfx) this.sfx(S.sfx, this.vis(e.u), 0.9); }
        break;
      }
      case 'swing': this.sfx(SWING_SFX[e.u.wclass] ?? 'whoosh', this.vis(e.u), e.heavy ? 0.9 : 0.55, e.heavy ? 0.85 : 1.05 + Math.random() * 0.1); break;
      case 'hit': this.onHit(e); break;
      case 'dodged': {
        const p = this.chest(e.u); fx.damageNumber(p, 'miss', 'miss');
        if (e.perfect && e.u.team === 0 && this.mine(e.u)) { engine.slowmo(0.3, 0.4); this.sfx('whoosh', p, 1, 0.7); this.onCallout('Perfect dodge', e.u, 'info'); }
        break;
      }
      case 'parry': {
        const p = this.chest(e.u); fx.play('sparks', p, { scale: 1.6, count: 2 }); fx.flashLight(p, 0xffe0a0, 6, 0.15);
        this.sfx('sword_clash', p, 1, 1.15); engine.hitstop(0.12); engine.shake(0.25, 6);
        if (this.mine(e.u)) { engine.slowmo(0.35, 0.35); this.onCallout('Parry!', e.u, 'info'); input.rumble(0.6, 0.6, 140); }
        break;
      }
      case 'guard_break': { const p = this.chest(e.u); fx.play('sparks', p, { scale: 1.2 }); this.sfx('wood_break', p, 0.9); this.body(e.u).play('stagger'); fx.damageNumber(p, 'GUARD BREAK', 'crit'); break; }
      case 'flinch': this.body(e.u).play('hit', { dir: e.dir.clone() }); break;
      case 'stagger': this.body(e.u).play('stagger', { dir: e.dir.clone() }); break;
      case 'launch': {
        const b = this.body(e.u); const p = this.vis(e.u);
        if (e.big) { b.ragdoll(e.vel); fx.play('dust', p, { scale: 0.7 }); } else b.play('stagger', { dir: _w.set(e.vel.x, 0, e.vel.z).normalize().clone() });
        this.sfx('grunt', p, 0.7, 0.9 + Math.random() * 0.25);
        break;
      }
      case 'land': {
        const p = this.vis(e.u);
        if (e.surface !== 'water' && e.speed > 3) { fx.play('dust', p, { scale: Math.min(1.4, 0.4 + e.speed * 0.08), ramp: (this.sim.arena.ground ? 'sand' : 'wood') as never }); this.sfx('thud', p, Math.min(1, e.speed * 0.1)); if (e.speed > 7) engine.shake(0.08 * this.near(p), 8); }
        break;
      }
      case 'getup': {
        const b = this.body(e.u); const w = b.recover();
        if (w && e.u.alive) this.adopt(e.u, w); else if (!b.ch) b.play('getup');
        break;
      }
      case 'overboard': {
        const p = this.vis(e.u); this.sfx('shout', p, 0.8, e.u.team === 0 ? 1.1 : 0.9);
        if (e.u.team === 1) this.onCallout('Overboard!', e.u, 'info');
        break;
      }
      case 'rail_break': this.stage.breakRail(e.region, e.rail); fx.throwDebris('plank', e.pos, 5, { speed: 5, up: 3 }); fx.play('wood_chips', e.pos, { scale: 1.2 }); this.sfx('wood_break', e.pos, 1); engine.shake(0.15 * this.near(e.pos), 6); break;
      case 'splash': {
        const p = e.pos.clone(); if (this.stage.ocean) p.y = this.stage.ocean.heightAt(p.x, p.z);
        fx.play(e.size > 1.3 ? 'splash_big' : 'splash_small', p, { scale: e.size }); this.stage.ocean?.splash(p, e.size * 1.6);
        this.sfx(e.size > 1.3 ? 'splash_big' : 'splash_small', p, 1);
        if (e.u) { const b = this.body(e.u); if (b.ragdolled && e.u.alive) b.recover(); }
        break;
      }
      case 'swim': { const b = this.body(e.u); if (b.ragdolled) b.recover(); this.sfx('swim', this.vis(e.u), 0.5); break; }
      case 'climb': { const b = this.body(e.u); b.resetClimb(); if (b.ragdolled) b.recover(); b.play('climb', { loop: true }); this.sfx('rope_creak', this.vis(e.u), 0.6); break; }
      case 'climbed': { const b = this.body(e.u); b.stop(); fx.play('splash_small', this.vis(e.u), { scale: 0.5 }); this.sfx('step_wood', this.vis(e.u), 0.8); break; }
      case 'lost': case 'fled': if (e.u.team === 1 && e.type === 'fled') this.bark(e.u, e.u.barks.flee?.[0] ?? 'Not paid enough for this!'); break;
      case 'ko': case 'death': this.onDown(e.u, e.type === 'death'); break;
      case 'heal': { const p = this.chest(e.u); fx.play('heal_motes', p, { scale: 0.9, duration: 1.2 }); fx.damageNumber(p, '+' + e.amount, 'heal'); this.sfx('heal', p, 0.6); this.body(e.u).flash(0x9cff9c, 0.3, 0.45); break; }
      case 'status': this.onStatus(e.u, e.id); break;
      case 'bark': this.bark(e.u, e.text); break;
      case 'shot': this.onShot(e.u, e.from, e.to, e.proj, e.kind); break;
      case 'proj': this.onProj(e.p); break;
      case 'proj_end': this.onProjEnd(e.p, e.pos, e.hitUnit); break;
      case 'explode': this.onExplode(e.pos, e.radius, e.kind); break;
      case 'prop_hit': { const o = this.propObjs.get(e.prop.id); if (o) o.userData.kick = 0.25; fx.play('wood_chips', _v.copy(e.pos).setY(e.pos.y + 0.5), { scale: 0.6 }); this.sfx('wood_hit', e.pos, 0.8); break; }
      case 'prop_break': this.onPropBreak(e.prop, e.pos); break;
      case 'prop_pick': case 'prop_throw': case 'prop_land': this.sfx(e.type === 'prop_land' ? 'thud' : 'whoosh', e.prop.pos, 0.7); if (e.type === 'prop_pick') this.body(e.u).play('pick_up'); break;
      case 'keg_lit': this.sfx('fire_ignite', e.prop.pos, 0.8); { const o = this.propObjs.get(e.prop.id); if (o && !o.userData.fuse) o.userData.fuse = fx.emitter('sparks', o, { offset: V(0, 0.75, 0), rate: 2 }); } break;
      case 'water': fx.play('spray', _v.copy(e.pos).setY(e.pos.y + 0.4), { scale: e.radius * 0.6 }); fx.play('splash_small', e.pos, { scale: e.radius * 0.5 }); this.sfx('splash_small', e.pos, 0.8); break;
      case 'fire': this.onFire(e.cell, e.on); break;
      case 'telegraph': this.decals.telegraph(e.tel); if (e.tel.kind === 'danger' && e.tel.owner) this.body(e.tel.owner).flash(0xff4020, 0.35, 0.35); break;
      case 'telegraph_end': this.decals.end(e.tel); break;
      case 'skill': this.onSkill(e.u, e.id); break;
      case 'skill_fire': this.onSkillFire(e.u, e.id, e.pos); break;
      case 'steal': { const p = this.chest(e.from); fx.play('coins', p, { count: 6 }); if (e.gold) fx.damageNumber(p, '+' + e.gold + ' G', 'gold'); this.sfx('coin', p, 0.8); break; }
      case 'pickup_body': this.body(e.u).play('pick_up'); { const b = this.body(e.body); if (b.ragdolled) b.recover(); b.play('panic', { loop: true }); } this.sfx('grunt', this.vis(e.u), 0.8); break;
      case 'rope': this.body(e.u).play('climb', { loop: true }); this.sfx('rope_creak', this.vis(e.u), 0.8); this.sfx('whoosh', this.vis(e.u), 0.7, 0.8); if (e.u.team === 0) this.bark(e.u, e.u === this.sim.captain ? '' : 'Yaaargh!'); break;
      case 'order': this.sfx('ui_tick', null, 0.5); break;
      case 'morale_break': this.body(e.u).expression('fear', 3); break;
      case 'wave': this.onCallout(e.bark ?? 'Reinforcements!', e.units[0] ?? this.sim.units[0], 'wave'); this.sfx('bell', null, 0.8); for (const u of e.units) this.body(u); break;
      case 'energy': this.onEnergy(); break;
      case 'enrage': this.body(e.u).flash(0xff3010, 0.5, 0.5); break;
      case 'end': break;
    }
  }

  private onHit(e: Extract<SimEvent, { type: 'hit' }>) {
    const b = this.body(e.dst); const p = e.pos.clone(); this.stage.toVisual(e.dst.region, p, p);
    const isDot = e.kind === 'fire' && !e.src || e.kind === 'bleed' || e.kind === 'drown';
    const mine = this.mine(e.src) || this.mine(e.dst);
    if (isDot) { if (e.dmg > 0) fx.damageNumber(p, e.dmg, 'dmg'); b.flash(e.kind === 'fire' ? 0xff7a30 : 0xc02020, 0.1, 0.4); return; }
    if (e.blocked) {
      fx.play('sparks', p, { scale: 0.9, dir: e.dir }); this.sfx('sword_clash', p, 0.9, 0.95 + Math.random() * 0.15); fx.damageNumber(p, e.dmg, 'block');
      if (mine) { engine.hitstop(0.04); engine.shake(0.08, 8); }
      return;
    }
    b.flash(e.crit ? 0xffd070 : 0xffffff, e.heavy ? 0.16 : 0.1, e.heavy ? 0.95 : 0.8);
    if (e.dst.alive && e.dst.ctl === 'ai' && b.ch && Math.random() < 0.5) b.expression('pain', 0.6);
    const melee = e.kind === 'blade' || e.kind === 'knives' || e.kind === 'spear' || e.kind === 'fists' || e.kind === 'blunt' || e.kind === 'heavy' || e.kind === 'beast' || e.kind === 'pistol' || e.kind === 'long' || e.kind === 'melee';
    if (melee) {
      if (e.kind === 'blade' || e.kind === 'knives' || e.kind === 'spear') fx.play('slash_arc', p, { dir: e.dir, scale: e.heavy ? 1.25 : 0.85, flip: Math.random() < 0.5 });
      fx.play('impact', p, { scale: e.heavy ? 1.2 : 0.7, dir: e.dir });
      if (e.heavy) fx.play('shockwave', _v.copy(p).setY(p.y - e.dst.height * 0.5), { scale: 0.5 });
    } else if (e.kind === 'bullet') { fx.play('impact', p, { scale: 0.6, dir: e.dir }); fx.play('sparks', p, { scale: 0.5, dir: e.dir }); }
    else if (e.kind === 'water') fx.play('spray', p, { dir: e.dir, scale: 0.8 });
    else if (e.kind === 'fire') fx.play('embers', p, { scale: 0.7, duration: 0.6 });
    const sfx = HIT_SFX[e.kind] ?? 'punch'; if (e.kind !== 'explosion') this.sfx(sfx, p, e.heavy ? 1 : 0.8, 0.9 + Math.random() * 0.2);
    if (e.dst.alive && Math.random() < 0.35) this.sfx('hurt', p, 0.5, e.dst.height > 2.4 ? 0.7 : e.dst.height < 1.3 ? 1.35 : 1);
    fx.damageNumber(p, e.dmg, e.crit ? 'crit' : 'dmg');
    // juice where the player is involved
    if (mine) {
      const big = e.crit || e.heavy || !e.dst.alive;
      engine.hitstop(big ? 0.085 : 0.045); engine.shake(big ? 0.3 : 0.12, big ? 5 : 9);
      if (this.mine(e.src)) input.rumble(big ? 0.5 : 0.25, big ? 0.6 : 0.3, big ? 110 : 60);
      if (this.mine(e.dst)) { engine.flash(0x8a0c0c, 0.18, 6); input.rumble(0.6, 0.3, 120); }
    } else if (e.heavy && this.near(p) > 0.5) engine.shake(0.08, 8);
    if (e.dst.alive && e.dst.barks.hurt?.length && e.dmg > e.dst.maxHp * 0.12 && Math.random() < 0.3) this.sim.bark(e.dst, e.dst.barks.hurt[Math.floor(Math.random() * e.dst.barks.hurt.length)], 'hurt');
  }

  private onDown(u: Unit, death: boolean) {
    const b = this.body(u); const p = this.chest(u);
    if (!b.ragdolled) { if (b.ch) { b.play('ko'); b.ragdolled = true; } else b.play('ko'); }
    b.expression('dead', 0);
    this.sfx('ko', p, 0.9); fx.play('dust', this.vis(u), { scale: 0.8 });
    if (death && u.team === 1) {
      const g = (this.sim.loot.gold > 0) ? 1 : 0; if (g) fx.play('coins', p, { count: 4 });
      if (u.boss) { engine.slowmo(0.2, 1.4); engine.flash(0xffe6b0, 0.35, 2); this.sfx('stinger_victory', null, 0.8); }
      else if (this.mine(u.lastHitBy)) engine.slowmo(0.45, 0.22);
    }
    if (!death && u === this.sim.captain) { engine.slowmo(0.25, 1.6); engine.flash(0x400000, 0.45, 1.5); }
    const em = this.burning.get(u.id); if (em) { em.stop(); this.burning.delete(u.id); }
  }

  private onStatus(u: Unit, id: string) {
    const b = this.body(u);
    if (id === 'burn' && !this.burning.has(u.id)) this.burning.set(u.id, fx.emitter('fire', b.root, { offset: V(0, u.height * 0.5, 0), rate: 0.5, scale: 0.4 }));
    if (id === 'stun') { b.expression('surprised', 2); fx.play('sparks', this.chest(u), { scale: 0.5 }); }
    if (id === 'blind') b.expression('pain', 2.5);
    if (id === 'rally') { b.flash(0xffcf60, 0.5, 0.5); }
    if (id === 'soak') { const em = this.burning.get(u.id); if (em) { em.stop(); this.burning.delete(u.id); } }
  }

  private bark(u: Unit, text: string) {
    if (!text) return; const b = this.body(u);
    const l = worldLabel(b.root, text, { kind: 'tag', offset: [0, u.height + 0.55, 0] } as never);
    this.labels.push({ l, t: 2.4 + text.length * 0.03 });
    while (this.labels.length > 5) { const o = this.labels.shift()!; o.l.remove(); }
  }

  private onShot(u: Unit, from: THREE.Vector3, to: THREE.Vector3, proj: Proj | null, kind: string) {
    const f = from.clone(); this.stage.toVisual(u.region, f, f);
    const dir = V().subVectors(to, from).normalize();
    if (kind === 'water') { fx.play('water_lance', f, { to: to.clone(), dir }); this.sfx('splash_big', f, 0.7, 1.3); return; }
    fx.play('muzzle_flash', f, { dir, scale: kind === 'long' ? 1.1 : 0.8 }); fx.play('muzzle_smoke', f, { dir, scale: kind === 'long' ? 1.2 : 0.8 });
    fx.flashLight(f, 0xffc070, 4, 0.08, 10);
    this.sfx(kind === 'long' ? 'musket_shot' : 'gun_shot', f, 1, 0.95 + Math.random() * 0.1);
    if (this.mine(u)) engine.shake(0.12, 10);
    void proj;
  }
  private tracer(a: THREE.Vector3, b: THREE.Vector3, dur = 0.07) {
    const g = new THREE.BufferGeometry().setFromPoints([a.clone(), b.clone()]);
    const line = new THREE.Line(g, this.tracerMat); line.frustumCulled = false; this.stage.scene.add(line);
    this.tracers.push({ line, t: 0, dur });
  }

  private onProj(p: Proj) {
    const sc = this.stage.scene;
    let obj: THREE.Object3D | null = null; let spin = 0; let emitter: FxEmitter | undefined;
    switch (p.kind) {
      case 'belch': {
        fx.fireballSplit(p.from, p.to, (q) => this.sim.impact(p, q), { speed: 18, spread: 2.6 });
        this.sfx('fireball', p.from, 1); this.sfx('burp', p.from, 1, 0.8);
        return;
      }
      case 'pan': if (this.panMesh) { obj = this.panMesh.clone(); obj.scale.setScalar(1.1); spin = 14; emitter = fx.emitter('embers', obj, { rate: 0.6 }); } break;
      case 'keg': try { obj = prop('powder_keg', { seed: p.id } as never); obj.scale.setScalar(0.8); spin = 6; emitter = fx.emitter('sparks', obj, { offset: V(0, 0.6, 0), rate: 2 }); } catch { /* */ } break;
      case 'anchor': try { obj = prop('anchor', { seed: 1 } as never); obj.scale.setScalar(2.2); } catch { /* */ } this.sfx('anchor_chain', p.to, 1); break;
      case 'hook': try { obj = prop('anchor', { seed: 2 } as never); obj.scale.setScalar(0.45); spin = 10; } catch { /* */ } this.sfx('rope_twang', p.from, 0.9); break;
      case 'knife': this.tracer(p.from, p.to, Math.min(0.25, p.dur)); this.sfx('whoosh', p.from, 0.4, 1.4); return;
      case 'bullet': this.tracer(p.from, p.to.clone().lerp(p.from, 0.0), 0.06); return;
      default: return;
    }
    if (obj) { obj.traverse((m) => { (m as THREE.Mesh).castShadow = true; }); sc.add(obj); this.flyers.push({ obj, proj: p, spin, emitter }); }
  }
  private onProjEnd(p: Proj, pos: THREE.Vector3, hit: Unit | null) {
    for (let i = this.flyers.length - 1; i >= 0; i--) { const f = this.flyers[i]; if (f.proj !== p) continue; f.emitter?.stop(); f.obj.removeFromParent(); this.flyers.splice(i, 1); }
    if (p.kind === 'pan') { fx.play('embers', pos, { scale: 0.8, duration: 0.5 }); fx.play('fire', pos, { scale: 0.5, duration: 0.8 }); this.sfx('sizzle', pos, 0.8); this.sfx('thud', pos, 0.6, 1.3); }
    if (p.kind === 'bullet' && !hit) { fx.play('wood_chips', pos, { scale: 0.4 }); }
    if (p.kind === 'knife') fx.play('wood_chips', pos, { scale: 0.35 });
  }

  private onExplode(pos: THREE.Vector3, r: number, kind: string) {
    const p = pos.clone(); const region = this.sim.arena.regionAt(p.x, p.z); this.stage.toVisual(region, p, p);
    if (kind === 'fizzle') { fx.play('smoke', p, { scale: 0.6, ramp: 'steam' as never }); this.sfx('sizzle', p, 0.9); return; }
    if (kind === 'anchor') {
      fx.play('shockwave', p, { scale: r * 0.6 }); fx.play('dust', p, { scale: 2 }); fx.play('wood_chips', p, { scale: 2.2 }); fx.throwDebris('plank', p, 8, { speed: 7, up: 6 });
      this.sfx('impact_heavy', p, 1); this.sfx('wood_break', p, 1); engine.shake(0.6 * Math.max(0.4, this.near(p)), 3.5); engine.hitstop(0.1);
      try { const a = prop('anchor', { seed: 1 } as never); a.scale.setScalar(2.2); a.position.copy(p); a.rotation.set(0.25, Math.random() * 6, 0.12); a.traverse((m) => { (m as THREE.Mesh).castShadow = true; }); this.stage.scene.add(a); setTimeout(() => a.removeFromParent(), 6000); } catch { /* */ }
      return;
    }
    fx.play('explosion', p, { scale: r / 3.6 * (kind === 'keg' ? 1 : 0.6), quiet: kind !== 'keg' && kind !== 'blast' });
    this.sfx(r > 3 ? 'explosion_big' : 'explosion', p, 1);
    engine.shake((kind === 'keg' ? 0.55 : 0.3) * Math.max(0.3, this.near(p)), 3.5); engine.hitstop(kind === 'keg' ? 0.08 : 0.03);
    input.rumble(0.8, 0.8, 220);
  }

  private onPropBreak(pr: Prop, pos: THREE.Vector3) {
    const o = this.propObjs.get(pr.id); const p = pos.clone(); this.stage.toVisual(pr.region, p, p); p.y += 0.4;
    if (o) { (o.userData.fuse as FxEmitter | undefined)?.stop(); o.removeFromParent(); this.propObjs.delete(pr.id); }
    fx.throwDebris(pr.kind === 'crate' ? 'plank' : 'chip', p, pr.kind === 'bucket' ? 3 : 7, { speed: 4.5, up: 3.5 });
    fx.play('wood_chips', p, { scale: 1 }); this.sfx('wood_break', p, 1);
    if (pr.kind === 'barrel') { fx.play('splash_small', p, { scale: 1 }); }
  }

  private onFire(c: FireCell, on: boolean) {
    const f = this.fires.get(c.key);
    if (on && !f) {
      const p = V(c.x, c.y, c.z); this.stage.toVisual(c.region, p, p);
      const scorch = new THREE.Mesh(this.scorchG, this.scorchMat); scorch.position.set(p.x, p.y + 0.03, p.z); scorch.rotation.y = Math.random() * 6; scorch.renderOrder = 1; this.stage.scene.add(scorch);
      this.fires.set(c.key, { fire: fx.emitter('fire', p.clone(), { rate: 0.7, scale: 0.7 }), smoke: fx.emitter('smoke', p.clone().setY(p.y + 0.8), { rate: 0.25, scale: 0.6 }), scorch });
      if (Math.random() < 0.3) this.sfx('fire_ignite', p, 0.5);
    } else if (!on && f) {
      f.fire.stop(); f.smoke.stop(); this.fires.delete(c.key);
      const p = f.scorch.position; fx.play('smoke', p, { scale: 0.5, ramp: 'steam' as never }); if (Math.random() < 0.4) this.sfx('sizzle', p, 0.4);
      setTimeout(() => f.scorch.removeFromParent(), 25000);
    }
  }

  private onSkill(u: Unit, id: string) {
    const S = SKILLS[id]; const F = FOE_SKILLS[id];
    if (S && u.team === 0) { this.onCallout(S.name, u, 'card'); this.sfx('card_play', null, 0.7); if (u.kind !== 'companion') this.body(u).expression('angry', 1.2); }
    else if (F && F.name) { this.onCallout(F.name, u, 'foe'); this.body(u).expression('angry', 1.5); }
    if (id === 'big_belch') { this.sfx('beast', this.vis(u), 0.9, 1.1); this.body(u).cr?.glow?.(1); setTimeout(() => this.body(u).cr?.glow?.(0), 1400); }
    if (id === 'tidefist') { engine.grading({ desat: 0.35 }); setTimeout(() => engine.grading({ desat: 0 }), 1400); this.sfx('wind_gust', this.vis(u), 0.8, 0.7); }
  }
  private onSkillFire(u: Unit, id: string, pos: THREE.Vector3) {
    const p = pos.clone(); const region = this.sim.arena.regionAt(p.x, p.z); this.stage.toVisual(region >= 0 ? region : u.region, p, p);
    switch (id) {
      case 'rally_cry': case 'rally_foes': fx.play('rally_ring', p, { scale: id === 'rally_cry' ? 2.2 : 1.8 }); this.sfx('buff', p, 0.9); this.sfx('shout', p, 0.8); break;
      case 'riptide_step': fx.play('splash_big', p, { scale: 1.1 }); fx.play('spray', p, { scale: 1.4 }); this.sfx('splash_big', p, 1); break;
      case 'mast_sweep': fx.play('wood_chips', p.setY(p.y + 1), { scale: 1.6 }); fx.play('dust', p, { scale: 1.6 }); engine.shake(0.3, 5); break;
      case 'updraft': fx.play('feathers', p, { scale: 1.2 }); fx.play('dust', p, { scale: 1.3 }); this.sfx('stomp', p, 1); engine.shake(0.25 * this.near(p), 6); break;
      case 'patch_protocol': fx.play('heal_motes', p.setY(p.y + 1), { scale: 1.3, duration: 1.5 }); this.sfx('heal', p, 0.9); break;
      case 'big_belch': fx.play('explosion', p, { scale: 0.42, quiet: true, debris: false }); fx.play('fire', p, { scale: 0.6, duration: 1.2 }); this.sfx('explosion', p, 0.7, 1.2); engine.shake(0.12 * this.near(p), 8); break;
      case 'lantern_flash': case 'flash_blind': fx.play('flash', p.setY(p.y + 1), { scale: 2 }); engine.flash(0xfff4d0, 0.5, 4); this.sfx('magic', p, 1); break;
      case 'bellows_blast': case 'bellow': fx.play('spray', p.setY(p.y + 0.8), { scale: 2, dir: V(Math.sin(u.facing), 0, Math.cos(u.facing)) }); fx.play('dust', p, { scale: 1.4 }); break;
      case 'crowns_due': engine.slowmo(0.2, 0.4); engine.flash(0xffe2a0, 0.3, 4); this.sfx('gong', null, 0.6); break;
      case 'slam': case 'wake_shove': fx.play('shockwave', p, { scale: 1.2 }); fx.play('dust', p, { scale: 1.8 }); engine.shake(0.35 * this.near(p), 4); break;
      case 'tidefist': {
        const d = V(Math.sin(u.facing), 0, Math.cos(u.facing)); fx.play('water_lance', p.setY(p.y + 1.1), { dir: d, length: 5 }); fx.play('splash_big', p.addScaledVector(d, 3), { scale: 1.6 });
        engine.shake(0.6, 3); engine.hitstop(0.12); this.sfx('splash_big', p, 1, 0.7); this.sfx('impact_heavy', p, 1, 0.8); break;
      }
      case 'cleave': case 'charge': case 'lunge': case 'headbutt': fx.play('dust', p, { scale: 1.1 }); break;
    }
  }

  /** a ragdoll got up somewhere else: the sim adopts that spot (rest frame), if it is valid ground */
  private adopt(u: Unit, world: THREE.Vector3) {
    const A = this.sim.arena; const r = A.regionAt(world.x, world.z);
    if (r !== u.region || r < 0) return;
    const v = this.stage.shipView(r); const rest = world.clone(); if (v) rest.applyMatrix4(v.inv);
    if (Math.hypot(rest.x - u.pos.x, rest.z - u.pos.z) > 3) return;
    u.pos.x = rest.x; u.pos.z = rest.z; A.constrain(u, false);
  }

  // ================================================================== per frame
  update(dt: number) {
    this.t += dt;
    const cap = this.sim.captain;
    for (const b of this.bodies.values()) {
      const u = b.u; let look: THREE.Vector3 | null = null;
      if (u.target && u.target.alive) look = this.chest(u.target, V());
      else if (u.act?.face) { const f = u.act.face as Unit & THREE.Vector3; look = (f as Unit).pos ? this.chest(f as Unit, V()) : (f as THREE.Vector3).clone(); }
      else if (cap && u !== cap && u.team === 0) look = this.chest(cap, V());
      b.update(dt, look);
    }
    // props follow the sim
    for (const pr of this.sim.props) {
      let o = this.propObjs.get(pr.id);
      if (!pr.alive) { if (o) { (o.userData.fuse as FxEmitter | undefined)?.stop(); o.removeFromParent(); this.propObjs.delete(pr.id); } continue; }
      if (!o) {
        try { o = prop(pr.kind === 'powder_keg' ? 'powder_keg' : pr.kind, { seed: pr.id } as never); } catch { continue; }
        o.traverse((m) => { const mm = m as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true; } });
        o.rotation.y = pr.rot; this.stage.scene.add(o); this.propObjs.set(pr.id, o);
      }
      if (pr.carriedBy) { const b = this.bodies.get(pr.carriedBy.id); if (b) { o.position.copy(b.head).y += 0.1; o.rotation.set(0, pr.carriedBy.facing, 0); } continue; }
      this.stage.toVisual(pr.flying ? this.sim.arena.regionAt(pr.pos.x, pr.pos.z) : pr.region, pr.pos, o.position);
      if (pr.flying) { o.rotation.x += dt * 9; } else { o.rotation.x = 0; o.rotation.y = pr.rot; }
      const k = (o.userData.kick as number) ?? 0; if (k > 0) { o.userData.kick = k - dt; o.rotation.z = Math.sin(this.t * 60) * k * 0.4; } else o.rotation.z = 0;
    }
    // flying things
    for (const f of this.flyers) {
      const p = f.proj; const k = Math.min(1, p.t / p.dur);
      f.obj.position.lerpVectors(p.from, p.to, k); if (p.arc) f.obj.position.y += Math.sin(k * Math.PI) * p.arc;
      if (p.kind === 'anchor') f.obj.rotation.set(0.25, 0.4, 0.12); else { f.obj.rotation.x += dt * f.spin; f.obj.rotation.z += dt * f.spin * 0.3; }
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) { const T = this.tracers[i]; T.t += dt; (T.line.material as THREE.LineBasicMaterial).opacity = 0.9; if (T.t > T.dur) { T.line.geometry.dispose(); T.line.removeFromParent(); this.tracers.splice(i, 1); } }
    for (let i = this.labels.length - 1; i >= 0; i--) { const L = this.labels[i]; L.t -= dt; if (L.t <= 0) { L.l.remove(); this.labels.splice(i, 1); } }
    // burning bodies stop when the status ends
    for (const [id, em] of this.burning) { const u = this.sim.units.find((x) => x.id === id); if (!u || u.status.burn <= 0 || !u.alive) { em.stop(); this.burning.delete(id); } }
  }

  dispose() {
    for (const b of this.bodies.values()) b.dispose(); this.bodies.clear();
    for (const o of this.propObjs.values()) o.removeFromParent();
    for (const f of this.fires.values()) { f.fire.stop(); f.smoke.stop(); f.scorch.removeFromParent(); }
    for (const e of this.burning.values()) e.stop();
    for (const L of this.labels) L.l.remove();
    for (const f of this.flyers) { f.emitter?.stop(); f.obj.removeFromParent(); }
    fx.clear();
  }
}
