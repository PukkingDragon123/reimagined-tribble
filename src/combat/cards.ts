// CardHandHost: the captain's hand of skill cards (captain skills, crew signatures, companion). Pure: the 3D hand
// (src/cards) and the HUD draw on top of it. See README.md (top) for the contract.
import * as THREE from 'three';
import { SKILLS } from '../data/skills';
import type { Sim } from './sim/sim';
import { Unit } from './sim/types';
import { castSkill, canAct, inRange } from './sim/skills';

export type CardTarget = Unit | THREE.Vector3 | null;
export interface CardHandHost {
  readonly energy: number;
  readonly maxEnergy: number;
  readonly hand: string[];
  cooldown(id: string): number;
  cooldownMax(id: string): number;
  cost(id: string): number;
  canPlay(id: string): boolean;
  why(id: string): '' | 'energy' | 'cooldown' | 'unit' | 'locked';
  play(id: string, target?: CardTarget): boolean;
  unitFor(id: string): Unit | null;
  aim(id: string): CardTarget | null;
  onChange(fn: () => void): () => void;
}

/** what the cursor is over right now (the view fills it every frame) */
export interface Cursor { unit: Unit | null; point: THREE.Vector3 | null }

const V = () => new THREE.Vector3();

export function payCard(sim: Sim, u: Unit, id: string) {
  const S = SKILLS[id]; const cap = sim.captain;
  if (cap) cap.energy = Math.max(0, cap.energy - S.energy);
  u.cds[id] = S.cooldown;
  sim.emit({ type: 'energy', amount: -S.energy });
}

/** a queued card whose performer had to walk into range: fire it when possible. Returns true when handled (cast or dropped). */
export function firePending(sim: Sim, u: Unit): boolean {
  const P = u.pending; if (!P) return false;
  const S = SKILLS[P.id];
  if (!S || sim.t > P.until || !u.alive || (P.target && !P.target.alive && S.target !== 'ally')) { u.pending = null; return true; }
  const cap = sim.captain; if (cap && cap.energy < S.energy) { u.pending = null; return true; }
  if (!inRange(u, P.id, P.target, P.point) || !canAct(u)) return false;
  const pt = P.target ? P.target.pos.clone() : P.point;
  if (castSkill(sim, u, P.id, P.target, pt)) payCard(sim, u, P.id);
  u.pending = null;
  return true;
}

export class CardHand implements CardHandHost {
  hand: string[] = [];
  private who = new Map<string, Unit>();
  private subs = new Set<() => void>();
  private sig = ''; private acc = 0;
  /** filled by the view: what the pointer is over */
  cursor: Cursor = { unit: null, point: null };

  constructor(private sim: Sim, captainSkills: string[]) {
    const cap = sim.captain;
    if (cap) for (const id of captainSkills) if (SKILLS[id] && SKILLS[id].owner !== 'crew' && SKILLS[id].owner !== 'companion' && !this.who.has(id)) { this.hand.push(id); this.who.set(id, cap); }
    for (const u of sim.units) {
      if (u.team !== 0 || u === cap) continue;
      for (const id of u.skills) if (SKILLS[id] && !this.who.has(id)) { this.hand.push(id); this.who.set(id, u); }
    }
  }

  get energy() { return this.sim.captain?.energy ?? 0; }
  get maxEnergy() { return this.sim.captain?.maxEnergy ?? 100; }
  unitFor(id: string) { return this.who.get(id) ?? null; }
  cooldown(id: string) { const u = this.who.get(id); return u ? u.cds[id] ?? 0 : 0; }
  cooldownMax(id: string) { return SKILLS[id]?.cooldown ?? 1; }
  cost(id: string) { return SKILLS[id]?.energy ?? 0; }
  why(id: string): '' | 'energy' | 'cooldown' | 'unit' | 'locked' {
    const u = this.who.get(id); if (!u || !SKILLS[id]) return 'locked';
    if (!u.alive || u.out || u.state === 'swim' || u.state === 'climb' || u.state === 'rope' || u.state === 'carried') return 'unit';
    if (this.cooldown(id) > 0) return 'cooldown';
    if (this.energy < this.cost(id)) return 'energy';
    if (this.sim.outcome || this.sim.paused) return 'locked';
    return '';
  }
  canPlay(id: string) { return this.why(id) === ''; }

  aim(id: string): CardTarget | null {
    const S = SKILLS[id]; const u = this.who.get(id); if (!S || !u) return null;
    const sim = this.sim; const cap = sim.captain; const C = this.cursor; const foe: 0 | 1 = u.team === 0 ? 1 : 0;
    switch (S.target) {
      case 'self': return u;
      case 'ally': {
        if (C.unit && C.unit.team === u.team && C.unit.alive) return C.unit;
        let best: Unit | null = null; for (const a of sim.units) if (a.alive && a.team === u.team && (!best || a.hpFrac < best.hpFrac)) best = a;
        return best ?? u;
      }
      case 'enemy': {
        const ct = cap?.intent.target; if (u === cap && ct && ct.alive && ct.team !== u.team) return ct;
        if (C.unit && C.unit.alive && C.unit.team !== u.team) return C.unit;
        return sim.nearestEnemy(u, S.range * 1.6) ?? sim.nearestEnemy(u);
      }
      default: {
        if (C.unit && C.unit.alive && C.unit.team !== u.team) return C.unit.pos.clone();
        if (C.point && C.point.distanceTo(u.pos) < S.range * 1.25 && this.anyNear(C.point, (S.radius ?? 2.5) + 1.5, foe)) return C.point.clone();
        const p = V(); const n = sim.bestCluster(u, S.range * 1.4, S.radius ?? 2.5, foe, p);
        if (n > 0) return p;
        return C.point ? C.point.clone() : null;
      }
    }
  }
  private anyNear(p: THREE.Vector3, r: number, team: 0 | 1) { for (const e of this.sim.units) if (e.alive && e.team === team && e.pos.distanceTo(p) < r) return true; return false; }

  play(id: string, target?: CardTarget): boolean {
    if (!this.canPlay(id)) return false;
    const u = this.who.get(id)!; const S = SKILLS[id];
    let t = target === undefined ? this.aim(id) : target;
    if (S.target === 'self') t = u;
    const tu = t instanceof Unit ? t : null; const tp = t instanceof THREE.Vector3 ? t.clone() : tu ? tu.pos.clone() : null;
    if (S.target !== 'self' && !tu && !tp) return false;
    const unitT = S.target === 'enemy' || S.target === 'ally' ? tu : null;
    const pointT = unitT ? null : tp;
    if ((S.target === 'enemy' && !unitT)) return false;
    if (inRange(u, id, unitT, pointT ?? (unitT ? unitT.pos : null)) && canAct(u)) {
      if (!castSkill(this.sim, u, id, unitT, pointT ?? (unitT ? unitT.pos.clone() : u.pos.clone()))) return false;
      payCard(this.sim, u, id);
    } else {
      u.pending = { id, target: unitT, point: pointT, until: this.sim.t + 5 };
      if (u.ctl === 'player') { u.intent.target = null; u.intent.point = null; }
    }
    this.ping();
    return true;
  }

  onChange(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  private ping() { this.sig = ''; }
  /** call every frame (throttled to ~10 Hz) */
  tick(dt: number) {
    this.acc += dt; if (this.acc < 0.1) return; this.acc = 0;
    let s = Math.round(this.energy) + '|';
    for (const id of this.hand) s += Math.ceil(this.cooldown(id) * 10) + this.why(id)[0] + ',';
    if (s !== this.sig) { this.sig = s; for (const f of this.subs) { try { f(); } catch (e) { console.error(e); } } }
  }
}
