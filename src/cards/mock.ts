// MOCK HOST (dev): a CardHost over a tiny deck fight for the card lab: the captain, Dumpling, a crewmate per crew card,
// three Bluecoats. Energy refills, cooldowns tick, play() makes the performer act with the game's own anims and FX and
// the target react. Combat's real host is battle.cards (src/combat); this one only exists so cards can be judged alone.
//   const m = new MockHost(scene, ['cutlass_flurry', 'flintlock_snap', 'big_belch', 'tideshot'], camera); m.update(dt)
import * as THREE from 'three';
import { input } from '../core/input';
import { SKILLS } from '../data/skills';
import { CAPTAIN_LOOK, CREW_POOL } from '../data/crew';
import { ANIMALS } from '../data/animals';
import type { CharLook } from '../data/types';
import { buildCharacter, type Character } from '../chars/character';
import { buildCreature, Creature } from '../chars/creatures';
import { marineGrunt } from '../chars/presets';
import { FxSystem } from '../gfx/fx';
import type { CardHost, CardTarget, CardUnit, CardWhy } from './types';

type Actor = Character | Creature;
interface MUnit extends CardUnit { actor: Actor; foe: boolean; face: number }

export class MockHost implements CardHost {
  energy: number; maxEnergy = 100;
  hand: string[];
  /** energy per second */
  regen = 7;
  readonly fx = new FxSystem();
  readonly units: MUnit[] = [];
  private cds: Record<string, number> = {};
  private subs = new Set<() => void>();
  private camera: THREE.Camera;
  private timers: { at: number; f: () => void }[] = [];
  private t = 0; private ch = 0;
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); private ray = new THREE.Raycaster(); private ndc = new THREE.Vector2();

  constructor(scene: THREE.Scene, hand: string[], camera: THREE.Camera, energy = 100) {
    this.hand = hand.slice(0, 4); this.camera = camera; this.energy = energy;
    this.fx.attach(scene); this.fx.ground = () => 0;
    const add = (actor: Actor, x: number, z: number, foe: boolean, extra: Partial<MUnit> = {}) => {
      actor.root.position.set(x, 0, z); scene.add(actor.root);
      const u: MUnit = { actor, foe, pos: actor.root.position, height: (actor as Character).height || (actor as Creature).height || 1.6, alive: true, face: foe ? Math.PI : 0, ...extra };
      this.units.push(u); return u;
    };
    add(buildCharacter(CAPTAIN_LOOK, { shadows: true, detail: 1, seed: 3 }), 0, 2.2, false, { kind: 'captain', name: 'Captain' });
    const pal = (id: string) => CREW_POOL.find((c) => c.ability === id);
    let cx = 2.6;
    for (const id of this.hand) {
      const d = SKILLS[id]; if (!d) continue;
      if (d.owner === 'companion') { const a = Object.values(ANIMALS).find((x) => x.ability === id); if (a && !this.units.some((u) => u.creature === a.id)) add(buildCreature(a.id, { shadows: true }), -2.8, 2.8, false, { kind: 'companion', creature: a.id, name: a.name }); }
      if (d.owner === 'crew') { const c = pal(id); if (c && !this.units.some((u) => u.crewId === c.id)) { add(buildCharacter(c.look as CharLook, { shadows: true, detail: 1, seed: 9 }), cx, 2.9, false, { kind: 'crew', crewId: c.id, name: c.name }); cx += 1.6; } }
    }
    [[-2.2, -3.2], [0.6, -4.0], [3.0, -2.8]].forEach(([x, z], i) => { let l = marineGrunt(20 + i); for (let k = 0; k < 30 && l.race !== 'human'; k++) l = marineGrunt(40 + i * 13 + k); add(buildCharacter(l, { shadows: true, detail: 1, seed: 30 + i, personality: 'guard' }), x, z, true, { kind: 'foe', name: 'Bluecoat' }); });
    for (const u of this.units) u.actor.root.rotation.y = u.foe ? Math.PI : 0;
  }

  // ---------------------------------------------------------------------------------------------- host
  cooldown(id: string) { return Math.max(0, this.cds[id] ?? 0); }
  cooldownMax(id: string) { return SKILLS[id]?.cooldown ?? 1; }
  cost(id: string) { return SKILLS[id]?.energy ?? 0; }
  why(id: string): CardWhy {
    if (!this.hand.includes(id)) return 'locked';
    if (this.cooldown(id) > 0) return 'cooldown';
    if (this.energy < this.cost(id)) return 'energy';
    if (!this.unitFor(id)) return 'unit';
    return '';
  }
  canPlay(id: string) { return this.why(id) === ''; }
  unitFor(id: string): CardUnit | null {
    const d = SKILLS[id]; if (!d) return null;
    if (d.owner === 'captain') return this.units.find((u) => u.kind === 'captain') ?? null;
    if (d.owner === 'companion') { const a = Object.values(ANIMALS).find((x) => x.ability === id); return this.units.find((u) => u.creature === a?.id) ?? null; }
    const c = CREW_POOL.find((x) => x.ability === id); return this.units.find((u) => u.crewId === c?.id) ?? null;
  }
  aim(id: string): CardTarget | null {
    const d = SKILLS[id]; if (!d || d.target === 'self') return null;
    const g = this.cursorGround();
    if (d.target === 'ally') { let best: MUnit | null = null, bd = Infinity; for (const u of this.units) if (!u.foe && u.kind !== 'captain') { const dd = g ? u.pos.distanceTo(g) : 0; if (dd < bd) { bd = dd; best = u; } } return best; }
    if (d.target === 'area' && g) { const me = this.unitFor(id); if (me && g.distanceTo(me.pos) > d.range) g.sub(me.pos).setLength(d.range).add(me.pos); return g; }
    let best: MUnit | null = null, bd = Infinity;
    for (const u of this.units) if (u.foe && u.alive) { const dd = g ? u.pos.distanceTo(g) : u.pos.length(); if (dd < bd) { bd = dd; best = u; } }
    return best;
  }
  play(id: string, target?: CardTarget): boolean {
    if (!this.canPlay(id)) return false;
    const d = SKILLS[id], me = this.unitFor(id) as MUnit;
    this.energy -= this.cost(id); this.cds[id] = d.cooldown; this.changed();
    const tgt = target ?? this.aim(id);
    const tp = !tgt ? me.pos.clone().add(new THREE.Vector3(0, 0, -2)) : (tgt as THREE.Vector3).isVector3 ? (tgt as THREE.Vector3).clone() : (tgt as MUnit).pos.clone();
    const foe = tgt && !(tgt as THREE.Vector3).isVector3 ? (tgt as MUnit) : null;
    // face it, act
    const A = me.actor; if (d.target !== 'self') A.root.rotation.y = Math.atan2(tp.x - me.pos.x, tp.z - me.pos.z);
    if (A instanceof Creature) { if (id === 'big_belch') { A.play('belch_charge'); this.after(0.9, () => A.play('belch')); } else A.play(id); }
    else A.play(d.anim === 'aim' ? 'shoot' : d.anim);
    const hitAt = A instanceof Creature ? (id === 'big_belch' ? 1.0 : 0.45) : d.anim === 'cheer' ? 0.5 : 0.4;
    this.after(hitAt, () => this.effect(d.vfx, me, tp, foe));
    return true;
  }
  onChange(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }

  // ---------------------------------------------------------------------------------------------- world
  update(dt: number) {
    this.t += dt;
    const e0 = this.energy; this.energy = Math.min(this.maxEnergy, this.energy + this.regen * dt);
    for (const k in this.cds) this.cds[k] = Math.max(0, this.cds[k] - dt);
    this.ch += dt; if (this.ch > 0.1 && (e0 !== this.energy)) { this.ch = 0; this.changed(); }
    for (const tm of this.timers) if (tm.at >= 0 && this.t >= tm.at) { tm.at = -1; tm.f(); }
    this.timers = this.timers.filter((x) => x.at >= 0);
    const cap = this.units[0];
    for (const u of this.units) {
      const look = u.foe ? _v.copy(cap.pos).setY(1.4) : _v.set(u.pos.x * 0.3, 1.3, -3);
      if (u.actor instanceof Creature) u.actor.update(dt); else (u.actor as Character).update(dt, { lookAt: look });
    }
    this.fx.update(dt, this.camera);
  }
  /** set cooldown fraction (dev states) */
  setCooldown(id: string, frac: number) { this.cds[id] = frac * this.cooldownMax(id); this.changed(); }
  dispose() { for (const u of this.units) { u.actor.root.removeFromParent(); (u.actor as { dispose?: () => void }).dispose?.(); } this.fx.clear(); }

  private after(s: number, f: () => void) { this.timers.push({ at: this.t + s, f }); }
  private changed() { for (const f of this.subs) f(); }
  private cursorGround(): THREE.Vector3 | null {
    this.ndc.set(input.mouse.ndcX, input.mouse.ndcY); this.ray.setFromCamera(this.ndc, this.camera as THREE.PerspectiveCamera);
    const p = new THREE.Vector3(); return this.ray.ray.intersectPlane(this.ground, p);
  }
  private effect(vfx: string, me: MUnit, tp: THREE.Vector3, foe: MUnit | null) {
    const fx = this.fx, from = me.pos.clone().setY((me.height ?? 1.6) * 0.62), at = tp.clone().setY(foe ? (foe.height ?? 1.7) * 0.6 : 0.1);
    const dir = at.clone().sub(from).setY(0).normalize();
    const react = (k: string) => { if (foe) { (foe.actor as Character).play(k); (foe.actor as Character).flash?.(); } };
    switch (vfx) {
      case 'slash_arcs': fx.play('slash_arc', at, { dir }); fx.play('sparks', at, { scale: 0.6 }); react('stagger'); break;
      case 'muzzle_smoke': case 'tracer': fx.play('muzzle_flash', from, { dir }); fx.play('muzzle_smoke', from, { dir }); fx.play('impact', at, { scale: 0.6 }); react('knockdown'); break;
      case 'fireball_split': fx.fireballSplit(from, tp.clone().setY(0), (p) => fx.play('explosion', p, { scale: 0.45, debris: false }), { scale: 0.7, speed: 9, spread: 2 }); this.after(1.0, () => react('knockdown')); break;
      case 'water_lance': fx.play('water_lance', from, { to: at, onHit: (p) => { fx.play('splash_small', p, { scale: 0.8 }); react('stagger'); } }); break;
      case 'rally_ring': fx.play('rally_ring', me.pos.clone().setY(0.05), { scale: 0.8 }); fx.play('heal_motes', me.pos.clone().setY(1), { scale: 0.8, duration: 1.4 }); break;
      case 'explosion': fx.fireball(from, tp.clone().setY(0), (p) => { fx.play('explosion', p, { scale: 0.6, debris: false }); react('knockdown'); }, { scale: 0.5, speed: 10 }); break;
      case 'dust_charge': fx.play('dust', me.pos.clone(), { scale: 0.8 }); fx.play('impact', at, { scale: 0.7 }); react('knockdown'); break;
      default: fx.play('impact', at, { scale: 0.6 }); fx.play('sparks', at, { scale: 0.5 }); react('hit');
    }
  }
}
const _v = new THREE.Vector3();
