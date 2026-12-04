// The battle simulation: fixed 60 Hz steps, deterministic for a seed, no rendering. The view (src/combat/view) drains
// `sim.events` every frame and plays animations / fx / sounds for them.
import * as THREE from 'three';
import { Rng } from '../../core/util';
import type { CrewMember, AnimalInstance, ShipDesign } from '../../data/types';
import { ENCOUNTERS, FOES, type EncounterDef, type FoeSpec, type Side } from '../../data/encounters';
import { Arena, type GroundProvider } from './arena';
import { Unit, Prop, type Act, type FireCell, type Link, type Order, type Outcome, type Proj, type ProjKind, type PropKind, type SimEvent, type StatusId, type Team, type Telegraph } from './types';
import { WEAPONS, crewUnit, companionUnit, foeUnit, type Swing } from './units';
import { aiThink, aiStep, playerStep } from './ai';
import { tickSkills } from './skills';

export const DT = 1 / 60;
export const GRAV = 12.5;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = V(), _b = V(), _c = V(), _d = V();
const fwd = (a: number, out: THREE.Vector3) => out.set(Math.sin(a), 0, Math.cos(a));
const angDiff = (a: number, b: number) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

export interface Party { captain: CrewMember | null; crew: CrewMember[]; companions: AnimalInstance[] }
export interface SimOpts {
  def: EncounterDef | string;
  seed?: number;
  party?: Party | null;
  designs?: { ally?: ShipDesign; enemy?: ShipDesign; ship?: ShipDesign };
  ground?: GroundProvider | null;
  center?: THREE.Vector3;
  /** every unit is AI driven (tests, attract mode) */
  autoplay?: boolean;
}
export interface HitOpts {
  dmg?: number; mul?: number; knock?: number; lift?: number; dir?: THREE.Vector3; heavy?: boolean; blockable?: boolean;
  kind?: string; status?: StatusId; statusDur?: number; skill?: string; crit?: boolean; noCrit?: boolean; execute?: number;
  stagger?: number; noReact?: boolean; pos?: THREE.Vector3; friendly?: boolean; unparryable?: boolean;
}
export type HitResult = 'hit' | 'blocked' | 'parried' | 'dodged' | 'immune' | 'miss';

export class Sim {
  def: EncounterDef; rng: Rng; arena: Arena;
  t = 0; acc = 0; frame = 0; paused = false; aiOff = false;
  units: Unit[] = []; props: Prop[] = []; projs: Proj[] = []; tels: Telegraph[] = []; fires = new Map<number, FireCell>();
  events: SimEvent[] = [];
  captain: Unit | null = null; companion: Unit | null = null;
  outcome: Outcome | null = null; endT = 0;
  loot = { gold: 0, bounty: 0, xp: 0 };
  lastHitT = 0; waveIdx = 0; waveSpawnT = -1;
  rain = 0; wind = V(1, 0, 0);
  autoplay: boolean;
  /** forced captain energy regen multiplier (director tutorials) */
  energyRate = 1;
  private propId = 1; private projId = 1; private telId = 1;
  private wet = new Map<number, number>();
  private tmp: Unit[] = [];

  constructor(o: SimOpts) {
    this.def = typeof o.def === 'string' ? ENCOUNTERS[o.def] : o.def;
    if (!this.def) throw new Error('unknown encounter ' + o.def);
    this.rng = new Rng(o.seed ?? 1234);
    this.autoplay = !!o.autoplay;
    this.arena = new Arena(this.def.arena, o.designs ?? {}, o.ground ?? null, o.center);
    this.rain = this.def.weather === 'storm' ? 1 : this.def.weather === 'rain' ? 0.6 : 0;
    const rnd = () => this.rng.next();
    // ---- the player's side
    const P = o.party;
    if (P) {
      const allies: Unit[] = [];
      if (P.captain) { const c = crewUnit(P.captain, 0); this.captain = c; allies.push(c); if (this.autoplay) { c.ctl = 'ai'; c.role = 'frontline'; } }
      if (this.def.allies !== 'captain') {
        for (const m of P.crew) if (!m.dead && m.hp > 0) allies.push(crewUnit(m, 0));
        for (const a of P.companions) if (a.hp > 0 && a.role === 'companion') { const u = companionUnit(a, 0); allies.push(u); if (!this.companion) this.companion = u; }
      }
      const spots = this.arena.spawnSpots('ally', allies.length, rnd);
      allies.forEach((u, i) => this.addUnit(u, spots[i].pos, spots[i].region));
    }
    // ---- foes
    this.spawnGroup(this.def.foes, false);
    // ---- props
    for (const ps of this.def.props ?? []) {
      const n = ps.at?.length ?? ps.n ?? 1;
      const spots = ps.at ? ps.at.map(([x, z]) => { const c = this.sideCenter(ps.side); const p = V(c.x + x, 0, c.z + z); const r = this.arena.regionAt(p.x, p.z); p.y = this.arena.heightAt(r, p.x, p.z); return { pos: p, region: r }; }) : this.arena.spawnSpots(ps.side, n, rnd).map((s) => { s.pos.x += (rnd() - 0.5) * 0.4; return s; });
      for (const s of spots) if (s.region >= 0) this.addProp(ps.kind, s.pos, s.region);
    }
    this.units.forEach((u, i) => { u.think = (i * 0.083) % 0.25; });
  }

  // ================================================================== setup helpers
  sideCenter(side: Side): THREE.Vector3 {
    const A = this.arena;
    if (A.ships.length === 2) { const s = side === 'ally' ? A.ships[0] : A.ships[1]; return V(s.x, s.deckY, s.z); }
    if (A.ships.length === 1) { const s = A.ships[0]; return V(s.x, s.deckY, s.z + (side === 'ally' ? -s.l / 4 : side === 'enemy' ? s.l / 4 : 0)); }
    const R = A.regions[0]; return V(R.cx, 0, R.cz + (side === 'ally' ? -R.r * 0.4 : side === 'enemy' ? R.r * 0.4 : 0));
  }

  addUnit(u: Unit, pos: THREE.Vector3, region: number) {
    u.pos.copy(pos); u.region = region; u.home.copy(pos);
    u.pos.y = this.arena.heightAt(region, pos.x, pos.z);
    // face the other side
    const c = this.sideCenter(u.team === 0 ? 'enemy' : 'ally'); u.facing = Math.atan2(c.x - pos.x, c.z - pos.z);
    if (this.arena.def.kind === 'ships') u.facing = u.team === 0 ? -Math.PI / 2 : Math.PI / 2;
    this.units.push(u);
    this.emit({ type: 'spawn', u });
    return u;
  }

  spawnGroup(specs: FoeSpec[], wave: boolean): Unit[] {
    const out: Unit[] = []; const rnd = () => this.rng.next();
    for (const sp of specs) {
      const n = sp.n ?? 1; const side = sp.side ?? 'enemy';
      const spots = sp.at && n === 1 ? [{ pos: (() => { const c = this.sideCenter(side); return V(c.x + sp.at![0], 0, c.z + sp.at![1]); })(), region: -2 }] : this.arena.spawnSpots(side, n, rnd);
      for (let i = 0; i < n; i++) {
        const u = foeUnit(sp.foe, side === 'ally' ? 0 : 1, sp.level ?? 1, sp.name && n === 1 ? sp.name : undefined);
        const s = spots[i]; let region = s.region; if (region === -2) region = this.arena.regionAt(s.pos.x, s.pos.z);
        if (wave && this.arena.ships.length) {
          // reinforcements climb over the far rail from the sea
          const ship = this.arena.ships[this.arena.ships.length - 1]; const side = -1; const lz = Math.max(ship.zLo + 1, Math.min(ship.zHi - 1, s.pos.z - ship.z));
          const from = V(ship.x + side * (this.arena.outerAt(ship, lz) + 0.4), this.arena.seaLevel, ship.z + lz);
          this.addUnit(u, from, -1);
          u.state = 'climb'; u.climb = { region: ship.region, to: this.arena.climbLanding(ship.region, from, V()), t: 0, dur: 1.2 + rnd() * 0.8 };
          this.emit({ type: 'climb', u, dur: u.climb.dur });
        } else if (wave && !this.arena.ships.length) {
          const R = this.arena.regions[0]; const a = rnd() * Math.PI * 2; const p = V(R.cx + Math.sin(a) * R.r * 0.85, 0, R.cz + Math.abs(Math.cos(a)) * R.r * 0.85);
          this.addUnit(u, p, 0);
        } else this.addUnit(u, s.pos, region < 0 ? 0 : region);
        out.push(u);
      }
    }
    return out;
  }

  addProp(kind: PropKind, pos: THREE.Vector3, region: number): Prop {
    const p = new Prop(this.propId++, kind);
    const spec = { barrel: [0.36, 0.92, 20], powder_keg: [0.3, 0.62, 10], crate: [0.42, 0.8, 25], bucket: [0.2, 0.34, 6] }[kind];
    p.r = spec[0]; p.h = spec[1]; p.hp = p.maxHp = spec[2]; p.region = region; p.pos.copy(pos); p.pos.y = this.arena.heightAt(region, pos.x, pos.z); p.rot = this.rng.next() * 6.28;
    this.props.push(p); return p;
  }

  // ================================================================== loop
  step(dt: number) {
    if (this.paused) return;
    this.acc = Math.min(this.acc + dt, DT * 6);
    while (this.acc >= DT) { this.acc -= DT; this.tick(DT); }
  }

  tick(h: number) {
    this.t += h; this.frame++;
    // telegraphs
    for (let i = this.tels.length - 1; i >= 0; i--) {
      const T = this.tels[i]; T.t += h; if (T.follow) { T.pos.x = T.follow.pos.x; T.pos.z = T.follow.pos.z; T.pos.y = T.follow.pos.y; }
      if (T.t > T.dur + 0.1) { this.tels.splice(i, 1); this.emit({ type: 'telegraph_end', tel: T, fired: true }); }
    }
    // units: timers, statuses, think
    const cap = this.captain;
    if (cap && cap.alive) cap.energy = Math.min(cap.maxEnergy, cap.energy + h * 1.6 * this.energyRate);
    for (const u of this.units) this.tickUnit(u, h);
    tickSkills(this, h);
    for (const u of this.units) {
      if (!u.alive) { u.want.set(0, 0, 0); continue; }
      if (u.ctl !== 'ai') { playerStep(this, u, h); continue; }
      if (this.aiOff) { u.want.set(0, 0, 0); continue; }
      u.think -= h; if (u.think <= 0) { u.think = 0.2 + this.rng.next() * 0.06; aiThink(this, u); }
      aiStep(this, u, h);
    }
    for (const u of this.units) this.physics(u, h);
    this.separate();
    this.tickProps(h);
    this.tickProjs(h);
    this.tickFire(h);
    this.tickWaves();
    this.checkEnd();
  }

  // ================================================================== per-unit timers / statuses
  private tickUnit(u: Unit, h: number) {
    u.st += h; u.hitT += h; u.dodgeT += h; u.blockT += h;
    if (u.iframes > 0) u.iframes -= h;
    if (u.comboT > 0) { u.comboT -= h; if (u.comboT <= 0) u.combo = 0; }
    for (const k in u.cds) if (u.cds[k] > 0) u.cds[k] = Math.max(0, u.cds[k] - h);
    if (u.out) { u.outT += h; return; }
    const S = u.status;
    for (const k in S) if (S[k as StatusId] > 0) S[k as StatusId] = Math.max(0, S[k as StatusId] - h);
    if (!u.alive) { u.downT += h; if (u.region < 0 && !this.airborne(u)) { u.waterT += h; if (u.waterT > 3 && !u.out) this.remove(u, 'lost'); } return; }
    // burn / bleed ticks (twice a second)
    if ((S.burn > 0 || S.bleed > 0) && Math.floor(u.st * 2) !== Math.floor((u.st - h) * 2)) {
      if (S.burn > 0) { if (S.soak > 0 || u.region < 0) S.burn = 0; else this.hit(null, u, { dmg: 3 + u.maxHp * 0.008, kind: 'fire', blockable: false, noReact: true, noCrit: true }); }
      if (S.bleed > 0 && u.alive) this.hit(null, u, { dmg: 2 + u.maxHp * 0.006, kind: 'bleed', blockable: false, noReact: true, noCrit: true });
    }
    if (!u.alive) return;
    if (this.rain > 0.3 && S.burn > 0) S.burn = Math.max(0, S.burn - h * 2);
    // stamina
    if (u.state === 'swim') {
      u.waterT += h; S.soak = 8; S.burn = 0;
      u.stamina = Math.max(0, u.stamina - h * (3 / Math.max(0.25, u.swim)));
      if (u.stamina <= 0) this.hit(null, u, { dmg: u.maxHp * 0.05 * h * 6, kind: 'drown', blockable: false, noReact: true, noCrit: true });
      if (u.alive && u.waterT > 40) this.remove(u, 'lost');
    } else if (u.state !== 'block' && u.state !== 'dodge') {
      u.staminaT += h; if (u.staminaT > 0.6) u.stamina = Math.min(u.maxStamina, u.stamina + h * 26);
    }
    // stun lock
    if (S.stun > 0 && u.state !== 'air' && u.state !== 'stun' && u.state !== 'swim' && u.state !== 'climb' && u.state !== 'carried' && u.state !== 'rope') { this.interrupt(u); this.setState(u, 'stun'); }
    else if (u.state === 'stun' && S.stun <= 0) this.setState(u, 'free');
    // state timers
    switch (u.state) {
      case 'act': this.tickAct(u, h); break;
      case 'dodge': if (u.st >= 0.42) this.setState(u, 'free'); break;
      case 'stagger': if (u.st >= u.downT) this.setState(u, 'free'); break;
      case 'down': if (u.st >= u.downT) { this.setState(u, 'getup'); this.emit({ type: 'getup', u }); } break;
      case 'getup': if (u.st >= 1.1) this.setState(u, 'free'); break;
      case 'climb': {
        const c = u.climb!; c.t += h;
        if (c.t >= c.dur) { u.region = c.region; u.pos.copy(c.to); u.vel.set(0, 0, 0); u.climb = null; u.waterT = 0; this.setState(u, 'free'); this.emit({ type: 'climbed', u }); }
        break;
      }
      case 'rope': this.tickRope(u, h); break;
    }
    // morale drift
    if (u.hpFrac < 0.3) u.morale = Math.max(0, u.morale - h * 1.5);
  }

  setState(u: Unit, s: Unit['state']) { u.state = s; u.st = 0; }

  // ================================================================== actions
  startAct(u: Unit, a: Partial<Act> & { id: string; anim: string; dur: number }): Act {
    if (u.act) this.interrupt(u, true);
    const act: Act = { speed: 1, t: 0, evs: [], move: 0, face: null, light: true, chainAt: 0.6, ...a } as Act;
    u.act = act; this.setState(u, 'act');
    this.emit({ type: 'act', u, anim: act.anim, speed: act.speed, id: act.id });
    return act;
  }
  private tickAct(u: Unit, h: number) {
    const a = u.act; if (!a) { this.setState(u, 'free'); return; }
    a.t += h;
    for (const e of a.evs) if (!e.done && a.t >= e.at) { e.done = true; e.fn(u); if (u.act !== a) return; }
    if (a.t >= a.dur) { u.act = null; this.setState(u, 'free'); a.onEnd?.(u, false); }
  }
  /** cancel the current action (hit, dodge, death) */
  interrupt(u: Unit, quiet = false) {
    const a = u.act; if (!a) return;
    u.act = null; if (u.state === 'act') this.setState(u, 'free');
    if (a.tel) this.endTel(a.tel, false);
    a.onEnd?.(u, true);
    if (!quiet) this.emit({ type: 'act', u, anim: '', speed: 1, id: 'cancel' });
  }

  atkSpeed(u: Unit) { const S = u.status; return (1 + (u.agi - 5) * 0.03) * (S.rally > 0 ? 1.25 : 1) * (S.daze > 0 ? 0.7 : 1) * (S.enrage > 0 ? 1.2 : 1) * (u.stamina < 8 && u.ctl === 'player' ? 0.85 : 1); }
  moveSpeed(u: Unit) { const S = u.status; let s = u.speed * (S.rally > 0 ? 1.2 : 1) * (S.slow > 0 ? 0.6 : 1) * (S.enrage > 0 ? 1.15 : 1) * (u.carrying ? 0.78 : 1); if (u.state === 'swim') s *= 0.42 * Math.max(0.3, u.swim); if (u.state === 'block') s *= 0.35; return s; }

  /** a basic melee swing (combo step chosen from the chain) */
  swing(u: Unit, target: Unit | null, heavyOnly = false): boolean {
    if (!u.alive || u.carrying) return false;
    if (u.state !== 'free' && u.state !== 'block' && !(u.state === 'act' && u.act && (u.act.id === 'attack') && u.act.t >= u.act.dur * u.act.chainAt)) return false;
    const P = WEAPONS[u.wclass]; const n = P.combo.length;
    let idx = u.comboT > 0 ? u.combo % n : 0; if (heavyOnly) idx = n - 1;
    const s: Swing = P.combo[idx]; const spd = this.atkSpeed(u);
    if (target) u.facing = Math.atan2(target.pos.x - u.pos.x, target.pos.z - u.pos.z);
    const hitAt = s.hit / spd, dur = s.dur / spd;
    let lunge: Act['lunge'];
    const dist = target ? Math.hypot(target.pos.x - u.pos.x, target.pos.z - u.pos.z) - u.radius - target.radius : 0;
    const step = target ? Math.max(0, Math.min(s.lunge + 0.6, dist - s.reach * 0.55)) : s.lunge * 0.5;
    if (step > 0.05) lunge = { a: 0, b: hitAt, v: fwd(u.facing, V()).multiplyScalar(step / Math.max(0.06, hitAt)) };
    this.startAct(u, {
      id: s.heavy ? 'heavy' : 'attack', anim: s.anim, speed: spd, dur, move: 0.1, face: target, light: !s.heavy, chainAt: s.heavy ? 0.85 : 0.5, lunge,
      evs: [{ at: Math.max(0, hitAt - 0.07), fn: () => this.emit({ type: 'swing', u, heavy: s.heavy }) }, { at: hitAt, fn: () => this.meleeHit(u, s) }],
    });
    u.combo = idx + 1; u.comboT = dur + 0.5;
    u.stamina = Math.max(0, u.stamina - s.stamina); u.staminaT = 0;
    return true;
  }

  /** resolve a swing's arc */
  meleeHit(u: Unit, s: Swing, o: HitOpts = {}) {
    const f = fwd(u.facing, _a); const cands = this.tmp; cands.length = 0;
    for (const e of this.units) {
      if (e === u || !e.alive || e.team === u.team || e.state === 'carried' || e.region !== u.region && !(u.region < 0 && e.region < 0) && !this.nearRegions(u, e)) continue;
      const dx = e.pos.x - u.pos.x, dz = e.pos.z - u.pos.z; const d = Math.hypot(dx, dz);
      if (d - e.radius - u.radius > s.reach || Math.abs(e.pos.y - u.pos.y) > 1.7) continue;
      if (d > 0.3 && (dx * f.x + dz * f.z) / d < Math.cos(s.arc / 2)) continue;
      cands.push(e);
    }
    cands.sort((a, b) => a.pos.distanceToSquared(u.pos) - b.pos.distanceToSquared(u.pos));
    let n = 0;
    for (const e of cands) {
      if (n >= s.multi) break;
      if (u.status.blind > 0 && this.rng.chance(0.4)) { this.emit({ type: 'dodged', u: e, src: u, perfect: false }); n++; continue; }
      const dir = V(e.pos.x - u.pos.x, 0, e.pos.z - u.pos.z).normalize();
      this.hit(u, e, { mul: s.mul, knock: s.knock, lift: s.lift, heavy: s.heavy, dir, kind: u.wclass, ...o });
      n++;
    }
    // props in the arc
    for (const p of this.props) {
      if (!p.alive || p.carriedBy || p.flying) continue;
      const dx = p.pos.x - u.pos.x, dz = p.pos.z - u.pos.z; const d = Math.hypot(dx, dz);
      if (d - p.r - u.radius > s.reach || (d > 0.2 && (dx * f.x + dz * f.z) / d < Math.cos(s.arc / 2))) continue;
      this.damageProp(p, u.dmg * s.mul * (s.heavy ? 1.5 : 1), u, _b.set(dx, 0, dz).normalize());
    }
    return n;
  }
  private nearRegions(a: Unit, b: Unit) { // across a plank end, deck <-> plank
    const A = this.arena.regions[a.region], B = this.arena.regions[b.region];
    return !!A && !!B && (A.kind === 'plank' || B.kind === 'plank');
  }

  /** ranged basic attack at a unit (or point) */
  shoot(u: Unit, target: Unit | null, point?: THREE.Vector3, o: { mul?: number; aimed?: boolean; kind?: ProjKind; skill?: string; knock?: number; status?: StatusId; statusDur?: number; pierce?: boolean } = {}): boolean {
    const R = WEAPONS[u.wclass].ranged; if (!R || !u.alive) return false;
    if (u.state !== 'free' && u.state !== 'block') return false;
    const spd = this.atkSpeed(u);
    const aimP = V(); if (target) aimP.copy(target.pos).setY(target.pos.y + target.height * 0.55); else if (point) aimP.copy(point); else return false;
    u.facing = Math.atan2(aimP.x - u.pos.x, aimP.z - u.pos.z);
    this.startAct(u, {
      id: 'shoot', anim: R.anim, speed: spd, dur: R.dur / spd, move: 0, face: target ?? aimP, light: true,
      evs: [{ at: R.release / spd, fn: () => {
        const from = V(u.pos.x, u.pos.y + u.height * 0.72, u.pos.z).addScaledVector(fwd(u.facing, _c), 0.55);
        if (target && target.alive) aimP.set(target.pos.x, target.pos.y + target.height * 0.55, target.pos.z);
        const spread = R.spread * (o.aimed ? 0.3 : 1) * (u.status.blind > 0 ? 5 : 1) * (target && target.state === 'dodge' ? 3 : 1);
        const dir = V().subVectors(aimP, from).normalize(); dir.x += (this.rng.next() - 0.5) * spread * 2; dir.y += (this.rng.next() - 0.5) * spread; dir.z += (this.rng.next() - 0.5) * spread * 2; dir.normalize();
        const kind: ProjKind = o.kind ?? (u.wclass === 'spear' ? 'knife' : 'bullet');
        const p = this.projectile(kind, u, from, from.clone().addScaledVector(dir, R.range * 1.4), { speed: R.speed, dmg: u.dmg * (o.mul ?? (u.foeId ? 1 : R.mul)), knock: o.knock ?? (u.wclass === 'long' ? 5 : 3.5), lift: 0, radius: 0.18, pierce: !!o.pierce, skill: o.skill, status: o.status, statusDur: o.statusDur });
        this.emit({ type: 'shot', u, from, to: p.to, proj: p, kind: u.wclass });
      } }],
    });
    u.cds.__shot = R.reload;
    return true;
  }

  dodge(u: Unit, dir: THREE.Vector3): boolean {
    if (!u.alive || u.state === 'air' || u.state === 'down' || u.state === 'getup' || u.state === 'stun' || u.state === 'swim' || u.state === 'climb' || u.state === 'rope' || u.state === 'carried' || u.state === 'dodge') return false;
    if (u.state === 'act' && u.act && !u.act.light && u.act.id !== 'heavy') return false;
    if (u.stamina < 8) return false;
    if (u.carrying) this.dropCarry(u);
    this.interrupt(u, true);
    const d = _a.copy(dir).setY(0); if (d.lengthSq() < 1e-4) fwd(u.facing, d); d.normalize();
    u.facing = Math.atan2(d.x, d.z);
    u.vel.set(d.x * 8.2, 0, d.z * 8.2);
    u.iframes = 0.3; u.dodgeT = 0; u.stamina -= 22; u.staminaT = 0;
    this.setState(u, 'dodge');
    this.emit({ type: 'act', u, anim: 'dodge', speed: 1, id: 'dodge' });
    return true;
  }
  setBlock(u: Unit, on: boolean) {
    if (on) {
      if (u.state !== 'free' || !u.alive || u.carrying || u.stamina < 5) return;
      this.setState(u, 'block'); u.blockT = 0; this.emit({ type: 'act', u, anim: 'block', speed: 1, id: 'block' });
    } else if (u.state === 'block') { this.setState(u, 'free'); this.emit({ type: 'act', u, anim: '', speed: 1, id: 'unblock' }); }
  }

  // ================================================================== damage
  hit(src: Unit | null, dst: Unit, o: HitOpts): HitResult {
    if (!dst.alive || dst.out) return 'immune';
    if (src && src.team === dst.team && !o.friendly) return 'immune';
    const dir = o.dir ?? (src ? V(dst.pos.x - src.pos.x, 0, dst.pos.z - src.pos.z).normalize() : V(0, 0, 0));
    const pos = o.pos ?? V(dst.pos.x, dst.pos.y + dst.height * 0.6, dst.pos.z);
    const isDot = o.kind === 'fire' && o.noReact || o.kind === 'bleed' || o.kind === 'drown';
    // dodge i-frames
    if (!isDot && dst.iframes > 0 && dst.state === 'dodge') {
      const perfect = dst.dodgeT < 0.2;
      this.emit({ type: 'dodged', u: dst, src, perfect });
      if (perfect && dst.team === 0) { this.gainEnergy(dst, 8); }
      return 'dodged';
    }
    // block / parry
    const blockable = o.blockable !== false && !isDot;
    let dmgMul = 1;
    if (blockable && dst.state === 'block' && src) {
      const f = fwd(dst.facing, _b); const front = -(dir.x * f.x + dir.z * f.z);
      if (front > 0.25) {
        if (dst.blockT < 0.2 && !o.unparryable) {
          this.emit({ type: 'parry', u: dst, src });
          this.stagger(src, V(-dir.x, 0, -dir.z), 2.5, 1.0); this.gainEnergy(dst, 10);
          dst.blockT = 1;
          return 'parried';
        }
        dmgMul = o.heavy ? 0.35 : 0.2;
        const cost = (o.dmg ?? (src.dmg * (o.mul ?? 1))) * (o.heavy ? 1.8 : 1.1) + 6;
        dst.stamina -= cost; dst.staminaT = 0;
        if (dst.stamina <= 0) {
          dst.stamina = 0; this.setState(dst, 'free'); this.emit({ type: 'guard_break', u: dst });
          this.stagger(dst, dir, 3.5, 1.25); dmgMul = 0.6;
        } else {
          dst.vel.x += dir.x * 2.2; dst.vel.z += dir.z * 2.2;
          const d = this.applyDamage(src, dst, o, dmgMul, false);
          this.emit({ type: 'hit', src, dst, dmg: d, crit: false, blocked: true, kind: o.kind ?? 'melee', knock: 0, dir, pos, heavy: !!o.heavy, skill: o.skill });
          return 'blocked';
        }
      }
    }
    // damage
    let crit = false;
    if (o.crit) crit = true;
    else if (!o.noCrit && !isDot && src) crit = this.rng.chance(0.05 + Math.max(0, src.agi - 5) * 0.01 + (dst.state === 'stagger' || dst.state === 'stun' || dst.state === 'down' ? 0.2 : 0));
    if (o.execute && dst.hpFrac <= o.execute && !dst.boss && dst.minHp <= 0) { crit = true; dmgMul *= 99; }
    const d = this.applyDamage(src, dst, o, dmgMul * (crit ? 1.6 : 1), crit);
    if (!isDot) this.lastHitT = this.t;
    if (o.status && dst.alive) this.addStatus(dst, o.status, o.statusDur ?? 3);
    // knockback / reaction
    let knock = 0;
    if (!o.noReact) {
      const kr = 1 - dst.knockResist; const m = Math.pow(Math.max(0.6, dst.mass), 0.35);
      const force = ((o.knock ?? 0) * kr) / m; const lift = ((o.lift ?? 0) * (1 - dst.knockResist * 0.6)) / m;
      knock = force;
      if (!dst.alive) this.launch(dst, dir, Math.max(force, 3.5), Math.max(lift, 2.2), true);
      else if (force >= 6.5 || lift >= 2.4) this.launch(dst, dir, force, lift, force >= 8.5 || lift >= 3.6);
      else if (force >= 3.2 || o.stagger) this.stagger(dst, dir, force, o.stagger ?? 0.32 + force * 0.05);
      else if (dst.poise < (o.heavy ? 45 : 12) && dst.state !== 'air') {
        if (dst.state === 'act' && dst.act && !dst.act.light && !o.heavy) { /* armoured action: no flinch */ }
        else if (dst.state === 'free' || dst.state === 'act' || dst.state === 'block') { this.interrupt(dst, true); this.setState(dst, 'stagger'); dst.downT = 0.24; dst.vel.x += dir.x * force; dst.vel.z += dir.z * force; this.emit({ type: 'flinch', u: dst, dir }); }
      }
    }
    if (!isDot || d >= 1) this.emit({ type: 'hit', src, dst, dmg: d, crit, blocked: false, kind: o.kind ?? 'melee', knock, dir, pos, heavy: !!o.heavy, skill: o.skill });
    return 'hit';
  }

  private applyDamage(src: Unit | null, dst: Unit, o: HitOpts, mul: number, crit: boolean): number {
    let base = o.dmg ?? (src ? src.dmg * (o.mul ?? 1) : 10);
    if (src && o.dmg == null) base *= 1 + (src.str - 5) * 0.02;
    if (src) base *= (src.status.rally > 0 ? 1.25 : 1) * (src.status.enrage > 0 ? 1.3 : 1) * (src.status.fear > 0 ? 0.8 : 1);
    const S = dst.status;
    const mit = (1 - dst.armor) * (1 - Math.min(0.3, Math.max(0, dst.grit - 5) * 0.015)) * (S.armorBreak > 0 ? 1.3 : 1) * (S.guard > 0 ? 0.8 : 1) * (o.kind === 'fire' && S.soak > 0 ? 0.5 : 1);
    let d = Math.max(1, base * mul * mit);
    if (dst.minHp > 0) d = Math.min(d, Math.max(0, dst.hp - dst.minHp));
    d = Math.round(d);
    dst.hp -= d; dst.taken += d; dst.hitT = 0; if (src) { src.dealt += d; dst.lastHitBy = src; if (src.team !== dst.team && dst.ctl === 'ai' && (!dst.target || this.rng.chance(0.35))) dst.target = src; }
    dst.morale = Math.max(0, dst.morale - (d / dst.maxHp) * 18);
    if (src && src === this.captain && src.team !== dst.team) this.gainEnergy(src, crit ? 3 : 1.5);
    if (dst.hp <= 0) { dst.hp = 0; this.down(dst, src); }
    return d;
  }

  gainEnergy(u: Unit, n: number) { const c = u.team === 0 ? this.captain : null; if (!c) return; c.energy = Math.min(c.maxEnergy, c.energy + n); }

  heal(u: Unit, amount: number, src: Unit | null) {
    if (!u.alive) return 0;
    const a = Math.min(u.maxHp - u.hp, Math.round(amount)); if (a <= 0) return 0;
    u.hp += a; this.emit({ type: 'heal', u, amount: a, src }); return a;
  }

  addStatus(u: Unit, id: StatusId, dur: number) {
    if (!u.alive) return;
    if (id === 'burn' && (u.status.soak > 0 || u.region < 0)) return;
    if (id === 'soak') u.status.burn = 0;
    if ((id === 'stun' || id === 'fear') && u.boss) dur *= 0.4;
    if (id === 'fear' && u.minHp > 0) return;
    const had = u.status[id] > 0; u.status[id] = Math.max(u.status[id], dur);
    if (!had) this.emit({ type: 'status', u, id, dur });
  }

  /** knocked into the air (ragdoll for big ones) */
  launch(u: Unit, dir: THREE.Vector3, force: number, lift: number, big: boolean) {
    if (u.state === 'carried') return;
    if (u.carrying) this.dropCarry(u);
    this.interrupt(u, true);
    u.vel.set(dir.x * force, Math.max(lift, 2.0), dir.z * force);
    u.pos.y += 0.05;
    u.air.big = big || !u.alive; u.air.lift = lift; u.air.from = u.pos.y;
    if (u.alive) this.setState(u, 'air');
    this.emit({ type: 'launch', u, vel: u.vel.clone(), big: u.air.big });
  }
  stagger(u: Unit, dir: THREE.Vector3, force: number, dur: number) {
    if (!u.alive || u.state === 'air' || u.state === 'carried' || u.state === 'swim' || u.state === 'climb' || u.state === 'rope') return;
    if (u.carrying) this.dropCarry(u);
    this.interrupt(u, true);
    u.vel.x = dir.x * force; u.vel.z = dir.z * force;
    this.setState(u, 'stagger'); u.downT = dur;
    this.emit({ type: 'stagger', u, dir: dir.clone(), dur });
  }

  /** hp reached 0 */
  private down(u: Unit, src: Unit | null) {
    u.alive = false; this.interrupt(u, true);
    if (u.carrying) this.dropCarry(u);
    if (u.carriedBy) { const c = u.carriedBy; c.carrying = null; u.carriedBy = null; }
    u.downT = 0;
    if (src) { src.kills++; src.morale = Math.min(100, src.morale + 8); }
    for (const a of this.units) if (a !== u && a.alive && a.team === u.team) a.morale = Math.max(0, a.morale - (u.boss ? 30 : u === this.captain ? 25 : 8));
    if (u.team === 1) {
      const f = FOES[u.foeId]; if (f) { this.loot.gold += f.gold; this.loot.bounty += f.bounty; this.loot.xp += f.xp; }
      this.state(u, 'dead'); this.emit({ type: 'death', u, src });
      if (src && src.team === 0) this.gainEnergy(src, 5);
    } else { this.state(u, 'ko'); this.emit({ type: 'ko', u, src }); }
    const b = u.barks.down; if (b?.length) this.bark(u, this.rng.pick(b), 'down');
  }
  private state(u: Unit, s: Unit['state']) { this.setState(u, s); }

  /** leaves the battle (overboard and gone, fled) */
  remove(u: Unit, why: 'lost' | 'fled') {
    if (u.out) return;
    if (u.alive) { u.alive = false; if (u.team === 1 && why === 'lost') { const f = FOES[u.foeId]; if (f) { this.loot.gold += Math.round(f.gold * 0.5); this.loot.bounty += f.bounty; this.loot.xp += f.xp; } } }
    u.out = true; u.outT = 0; this.interrupt(u, true); this.setState(u, why);
    this.emit(why === 'lost' ? { type: 'lost', u } : { type: 'fled', u });
  }

  bark(u: Unit, text: string, kind: string) { if (this.t - u.barkT < 4) return; u.barkT = this.t; this.emit({ type: 'bark', u, text, kind }); }

  // ================================================================== physics
  airborne(u: Unit) { return u.pos.y > this.arena.heightAt(u.region, u.pos.x, u.pos.z) + 0.03 || u.vel.y > 0.01; }

  private physics(u: Unit, h: number) {
    if (u.out && u.state !== 'lost') return;
    if (u.state === 'carried') { const c = u.carriedBy; if (c) { u.pos.set(c.pos.x, c.pos.y + c.height * 0.95, c.pos.z); u.region = c.region; u.facing = c.facing + Math.PI / 2; } return; }
    if (u.state === 'climb' || u.state === 'rope') return;
    const A = this.arena;
    const ground = A.heightAt(u.region, u.pos.x, u.pos.z);
    const inAir = u.pos.y > ground + 0.03 || u.vel.y > 0.01;
    if (inAir) {
      u.vel.y -= GRAV * h;
      const damp = Math.pow(0.993, h * 60); u.vel.x *= damp; u.vel.z *= damp;
      u.pos.addScaledVector(u.vel, h);
      const res = A.constrain(u, true); if (res) this.edge(u, res);
      const g2 = A.heightAt(u.region, u.pos.x, u.pos.z);
      if (u.pos.y <= g2) this.landed(u, g2);
      return;
    }
    u.pos.y = ground;
    // ground movement
    const controllable = u.alive && (u.state === 'free' || u.state === 'act' || u.state === 'block' || u.state === 'swim');
    if (controllable) {
      const sp = this.moveSpeed(u);
      let wx = u.want.x * sp, wz = u.want.z * sp;
      if (u.state === 'act' && u.act) {
        const a = u.act; wx *= a.move; wz *= a.move;
        if (a.lunge && a.t >= a.lunge.a && a.t <= a.lunge.b) { wx = a.lunge.v.x; wz = a.lunge.v.z; }
      }
      const acc = (u.state === 'swim' ? 8 : 34) * h; const dx = wx - u.vel.x, dz = wz - u.vel.z; const dl = Math.hypot(dx, dz);
      if (dl > acc) { u.vel.x += (dx / dl) * acc; u.vel.z += (dz / dl) * acc; } else { u.vel.x = wx; u.vel.z = wz; }
      u.vel.y = 0;
      // facing
      let face: number | null = null;
      const a = u.act;
      if (a && a.face) { const p = a.face instanceof Unit ? a.face.pos : a.face; if (p) face = Math.atan2(p.x - u.pos.x, p.z - u.pos.z); }
      else if (u.state === 'block' && u.ctl === 'player') face = Math.atan2(u.intent.aim.x - u.pos.x, u.intent.aim.z - u.pos.z);
      else if (wx * wx + wz * wz > 0.2) face = Math.atan2(wx, wz);
      if (face !== null) { const d = angDiff(face, u.facing); const m = (a ? 22 : u.turn) * h; u.facing += Math.max(-m, Math.min(m, d)); }
    } else if (u.state === 'dodge') {
      const k = Math.max(0, 1 - u.st / 0.42); const sp = 8.2 * (0.35 + 0.65 * k); const f = fwd(u.facing, _a); u.vel.set(f.x * sp, 0, f.z * sp);
    } else {
      // sliding (stagger, down, dead): friction
      const fr = (u.state === 'down' || !u.alive ? 16 : 13) * h; const sp = Math.hypot(u.vel.x, u.vel.z);
      if (sp > fr) { u.vel.x -= (u.vel.x / sp) * fr; u.vel.z -= (u.vel.z / sp) * fr; } else { u.vel.x = 0; u.vel.z = 0; }
      u.vel.y = 0;
    }
    u.pos.x += u.vel.x * h; u.pos.z += u.vel.z * h;
    const res = A.constrain(u, false); if (res) this.edge(u, res);
    if (u.region >= 0 || A.hasSea) {
      const g = A.heightAt(u.region, u.pos.x, u.pos.z);
      if (u.region < 0 && !inAir && u.pos.y > g + 0.03) { /* just went over: falls next tick */ }
      else u.pos.y = Math.max(u.pos.y, g) > g + 0.3 ? u.pos.y : g;
    }
    // swimmers climb / wade out
    if (u.region < 0 && u.alive && u.state !== 'swim' && !this.airborne(u)) this.enterWater(u);
    if (u.state === 'swim' && A.ground) { const r = A.regionAt(u.pos.x, u.pos.z); if (r >= 0) { u.region = r; this.setState(u, 'free'); u.waterT = 0; this.emit({ type: 'climbed', u }); } }
  }

  private edge(u: Unit, res: string) {
    if (res === 'over' || res === 'rail') {
      const s = this.arena.ships.find((x) => Math.abs(u.pos.z - x.z) < x.l && Math.abs(u.pos.x - x.x) < x.w + 1.5) ?? null;
      let ri = -1;
      if (s) { ri = this.arena.railIndex(s, u.pos.z - s.z, u.pos.x - s.x > 0 ? 1 : -1); if (res === 'rail') this.emit({ type: 'rail_break', region: s.region, rail: ri, pos: u.pos.clone() }); }
      this.emit({ type: 'overboard', u, rail: ri, region: s?.region ?? -1 });
      if (u.alive && u.vel.y < 1.5) { u.vel.y = 2.2; }
      if (u.alive && u.state !== 'air') { this.interrupt(u, true); this.setState(u, 'air'); u.air.big = true; }
      if (u.carrying) this.dropCarry(u);
    } else if (res === 'wall' && Math.hypot(u.vel.x, u.vel.z) > 3) {
      this.emit({ type: 'land', u, surface: 'deck', speed: 4 });
    }
  }

  private landed(u: Unit, g: number) {
    const speed = -u.vel.y; u.pos.y = g; u.vel.y = 0;
    const water = u.region < 0;
    this.emit({ type: 'land', u, surface: water ? 'water' : this.arena.ground ? 'ground' : 'deck', speed });
    if (water) {
      this.emit({ type: 'splash', pos: u.pos.clone(), size: Math.min(3, 0.6 + speed * 0.15 + u.mass * 0.3), u });
      u.vel.multiplyScalar(0.25);
      if (u.alive) this.enterWater(u); else { u.waterT = 0; }
      return;
    }
    u.vel.x *= 0.55; u.vel.z *= 0.55;
    if (u.thrownBy) this.thrownLanding(u);
    if (!u.alive) return;
    if (u.state === 'air') {
      if (u.air.big || speed > 7) { this.setState(u, 'down'); u.downT = u.boss ? 0.5 : 0.85 + this.rng.next() * 0.35; }
      else { this.setState(u, 'stagger'); u.downT = 0.25; }
    }
  }

  private enterWater(u: Unit) {
    this.interrupt(u, true);
    this.setState(u, 'swim'); u.waterT = 0; u.status.burn = 0; this.addStatus(u, 'soak', 10);
    this.emit({ type: 'swim', u });
    if (u.team === 1 && !u.boss && u.ctl === 'ai' && (u.morale < 45 || this.rng.chance(0.3)) && u.minHp <= 0) { u.fleeing = true; }
  }

  /** start climbing out of the sea (AI or player bumping the hull) */
  tryClimb(u: Unit): boolean {
    if (u.state !== 'swim') return false;
    const spot = _d; const region = this.arena.climbSpot(u.pos, -1, spot);
    if (region < 0 || this.arena.ground) return false;
    if (Math.hypot(spot.x - u.pos.x, spot.z - u.pos.z) > 1.2) return false;
    u.climb = { region, to: this.arena.climbLanding(region, u.pos, V()), t: 0, dur: 1.25 / Math.max(0.6, 0.6 + u.agi * 0.06) + (u.race === 'cogborn' ? 0.8 : 0) };
    this.setState(u, 'climb'); u.vel.set(0, 0, 0);
    this.emit({ type: 'climb', u, dur: u.climb.dur });
    return true;
  }

  private separate() {
    const U = this.units; const n = U.length;
    for (let i = 0; i < n; i++) {
      const a = U[i]; if (a.out || !a.alive && a.state !== 'ko' || a.state === 'carried' || a.state === 'climb' || a.state === 'rope' || !a.alive) continue;
      for (let j = i + 1; j < n; j++) {
        const b = U[j]; if (b.out || !b.alive || b.state === 'carried' || b.state === 'climb' || b.state === 'rope') continue;
        if (a.region !== b.region && !(a.region < 0 && b.region < 0)) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z; const m = (a.radius + b.radius) * 0.92; const d2 = dx * dx + dz * dz;
        if (d2 >= m * m || Math.abs(a.pos.y - b.pos.y) > 1.2) continue;
        const d = Math.sqrt(d2) || 1e-3; const push = m - d; const wa = b.mass / (a.mass + b.mass), wb = 1 - wa;
        const nx = d2 > 1e-6 ? dx / d : 1, nz = d2 > 1e-6 ? dz / d : 0;
        a.pos.x -= nx * push * wa; a.pos.z -= nz * push * wa; b.pos.x += nx * push * wb; b.pos.z += nz * push * wb;
      }
    }
    // units vs props on the floor
    for (const p of this.props) {
      if (!p.alive || p.carriedBy || p.flying) continue;
      for (const u of U) {
        if (u.out || u.region !== p.region || u.state === 'carried' || u.state === 'rope' || u.state === 'climb') continue;
        const dx = u.pos.x - p.pos.x, dz = u.pos.z - p.pos.z; const m = p.r + u.radius * 0.8; const d2 = dx * dx + dz * dz;
        if (d2 >= m * m || u.pos.y > p.pos.y + p.h) continue;
        const d = Math.sqrt(d2) || 1e-3; const push = m - d;
        // a flying body smashes props
        if (Math.hypot(u.vel.x, u.vel.z) > 6.5) { this.damageProp(p, 30, u.lastHitBy, _a.set(u.vel.x, 0, u.vel.z).normalize()); continue; }
        u.pos.x += (dx / d) * push * 0.8; u.pos.z += (dz / d) * push * 0.8; p.pos.x -= (dx / d) * push * 0.2; p.pos.z -= (dz / d) * push * 0.2;
      }
    }
  }

  // ================================================================== ropes
  startRope(u: Unit, L: Link): boolean {
    if (L.kind !== 'rope' || !u.alive || L.busy > this.t) return false;
    const fromA = u.region === L.ra; if (!fromA && u.region !== L.rb) return false;
    this.interrupt(u, true); if (u.carrying) this.dropCarry(u);
    L.busy = this.t + 1.3;
    u.rope = { link: L, t: 0, dur: 1.15, from: u.pos.clone(), to: (fromA ? L.b : L.a).clone(), dir: fromA ? 1 : -1 };
    this.setState(u, 'rope'); u.vel.set(0, 0, 0);
    u.facing = Math.atan2(u.rope.to.x - u.pos.x, u.rope.to.z - u.pos.z);
    this.emit({ type: 'rope', u, link: L });
    return true;
  }
  private tickRope(u: Unit, h: number) {
    const R = u.rope!; R.t += h; const k = Math.min(1, R.t / R.dur);
    const top = R.link.top!; const e = k * k * (3 - 2 * k);
    // pendulum: horizontal lerp, height sags along the arc below the pivot
    u.pos.x = R.from.x + (R.to.x - R.from.x) * e; u.pos.z = R.from.z + (R.to.z - R.from.z) * e;
    const base = R.from.y + (R.to.y - R.from.y) * e; u.pos.y = base + Math.sin(k * Math.PI) * 0.9 - Math.sin(k * Math.PI) * Math.max(0, base - (top.y - 7.5)) * 0;
    if (k >= 1) {
      u.region = R.dir === 1 ? R.link.rb : R.link.ra; u.pos.copy(R.to); u.rope = null; this.setState(u, 'free');
      this.emit({ type: 'land', u, surface: 'deck', speed: 3 });
      // boot to the face of whoever stands at the landing spot
      for (const e2 of this.units) if (e2.alive && e2.team !== u.team && e2.pos.distanceTo(u.pos) < 1.4) this.hit(u, e2, { mul: 0.8, knock: 7.5, lift: 2.2, dir: V(e2.pos.x - u.pos.x, 0, e2.pos.z - u.pos.z).normalize(), kind: 'blunt', heavy: true });
    }
  }

  // ================================================================== carrying + throwing
  pickUp(u: Unit, what: Prop | Unit): boolean {
    if (!u.alive || u.carrying || u.state !== 'free') return false;
    if (what instanceof Prop) { if (!what.alive || what.carriedBy || what.flying) return false; }
    else if (what.alive && what.state !== 'stun' && what.state !== 'down' || what.mass > 1.4 || what.boss || what.out) return false;
    this.startAct(u, { id: 'pickup', anim: 'pick_up', dur: 0.62, move: 0, face: what.pos, evs: [{ at: 0.34, fn: () => {
      if (what instanceof Prop) { if (!what.alive || what.carriedBy) return; what.carriedBy = u; u.carrying = what; this.emit({ type: 'prop_pick', prop: what, u }); }
      else { if (what.out) return; this.interrupt(what, true); what.carriedBy = u; u.carrying = what; this.setState(what, 'carried'); this.emit({ type: 'pickup_body', u, body: what }); }
    } }] });
    return true;
  }
  dropCarry(u: Unit) {
    const c = u.carrying; if (!c) return; u.carrying = null;
    if (c instanceof Prop) { c.carriedBy = null; c.pos.set(u.pos.x + Math.sin(u.facing) * 0.6, u.pos.y, u.pos.z + Math.cos(u.facing) * 0.6); c.region = u.region; if (u.region < 0) c.alive = false; }
    else { c.carriedBy = null; c.vel.set(0, 1, 0); c.pos.y = u.pos.y + 0.6; this.setState(c, c.alive ? 'air' : c.team === 1 ? 'dead' : 'ko'); c.air.big = true; }
  }
  throwCarry(u: Unit, point: THREE.Vector3): boolean {
    const c = u.carrying; if (!c || !u.alive || (u.state !== 'free' && u.state !== 'block')) return false;
    const to = point.clone(); const dx = to.x - u.pos.x, dz = to.z - u.pos.z; const d = Math.hypot(dx, dz); const maxD = 9.5;
    if (d > maxD) { to.x = u.pos.x + (dx / d) * maxD; to.z = u.pos.z + (dz / d) * maxD; }
    u.facing = Math.atan2(dx, dz);
    this.startAct(u, { id: 'throw', anim: 'throw', dur: 0.62, move: 0, face: to, evs: [{ at: 0.31, fn: () => {
      if (u.carrying !== c) return; u.carrying = null;
      const from = V(u.pos.x, u.pos.y + u.height * 0.9, u.pos.z);
      const r = this.arena.regionAt(to.x, to.z); to.y = this.arena.heightAt(r, to.x, to.z);
      if (c instanceof Prop) {
        c.carriedBy = null; c.flying = true; c.thrower = u; c.from.copy(from); c.land.copy(to); c.flightT = 0; c.flightDur = 0.35 + Math.min(d, maxD) / 15;
        if (c.kind === 'powder_keg') { c.lit = true; c.fuse = 99; }
        this.emit({ type: 'prop_throw', prop: c, u });
      } else {
        c.carriedBy = null; const T = 0.45 + Math.min(d, maxD) / 18; const b = c;
        b.vel.set((to.x - from.x) / T, (to.y - from.y) / T + (GRAV * T) / 2, (to.z - from.z) / T); b.pos.copy(from);
        this.setState(b, b.alive ? 'air' : b.team === 1 ? 'dead' : 'ko'); b.air.big = true; b.thrownBy = u;
        this.emit({ type: 'launch', u: b, vel: b.vel.clone(), big: true });
      }
    } }] });
    return true;
  }
  private thrownLanding(b: Unit) {
    const src = b.thrownBy; b.thrownBy = null;
    for (const e of this.units) if (e !== b && e.alive && e.team !== (src?.team ?? 0) && e.pos.distanceTo(b.pos) < 1.4) this.hit(src, e, { dmg: 18, knock: 7.5, lift: 2.6, dir: V(e.pos.x - b.pos.x, 0, e.pos.z - b.pos.z).normalize(), kind: 'blunt', heavy: true });
    if (b.alive) this.hit(src, b, { dmg: 20, kind: 'blunt', noReact: true, blockable: false, friendly: true });
  }

  // ================================================================== props
  damageProp(p: Prop, dmg: number, by: Unit | null, dir?: THREE.Vector3) {
    if (!p.alive) return;
    p.hp -= dmg; this.emit({ type: 'prop_hit', prop: p, pos: p.pos.clone() });
    if (dir) { p.vel.x += dir.x * 1.5; p.vel.z += dir.z * 1.5; }
    if (p.kind === 'powder_keg' && !p.lit && p.hp > 0) { p.lit = true; p.fuse = 1.1; this.emit({ type: 'keg_lit', prop: p }); }
    if (p.hp <= 0) this.breakProp(p, by);
  }
  breakProp(p: Prop, by: Unit | null) {
    if (!p.alive) return;
    p.alive = false; if (p.carriedBy) { p.carriedBy.carrying = null; p.carriedBy = null; }
    this.emit({ type: 'prop_break', prop: p, pos: p.pos.clone(), by });
    if (p.kind === 'powder_keg') this.explode(p.pos.clone().setY(p.pos.y + 0.3), 3.6, 48, 10.5, by ?? p.thrower, 'keg');
    else if (p.kind === 'barrel' || p.kind === 'bucket') this.splashWater(p.pos, p.kind === 'bucket' ? 2.4 : 2.0, by);
    else if (p.kind === 'crate' && this.rng.chance(0.45)) { const g = 4 + this.rng.int(0, 10); this.loot.gold += g; this.emit({ type: 'steal', u: by ?? this.units[0], from: by ?? this.units[0], gold: g }); }
  }
  /** water: puts out fire and soaks */
  splashWater(pos: THREE.Vector3, r: number, by: Unit | null) {
    this.extinguish(pos.x, pos.z, r);
    for (const u of this.units) if (u.alive && Math.hypot(u.pos.x - pos.x, u.pos.z - pos.z) < r) this.addStatus(u, 'soak', 6);
    this.emit({ type: 'water', pos: pos.clone(), radius: r });
  }
  private tickProps(h: number) {
    for (const p of this.props) {
      if (!p.alive) continue;
      if (p.carriedBy) { const c = p.carriedBy; p.pos.set(c.pos.x, c.pos.y + c.height * 0.95, c.pos.z); p.region = c.region; continue; }
      if (p.flying) {
        p.flightT += h; const k = Math.min(1, p.flightT / p.flightDur);
        p.pos.lerpVectors(p.from, p.land, k); p.pos.y += Math.sin(k * Math.PI) * (1.2 + p.flightDur * 2.2) - (k * k) * 0; p.rot += h * 9;
        if (k >= 1) this.propLand(p);
        continue;
      }
      if (p.lit) { p.fuse -= h; if (p.fuse <= 0) { this.breakProp(p, p.thrower); continue; } }
      // nudges slide a little; off the deck edge = into the sea
      const sp = Math.hypot(p.vel.x, p.vel.z);
      if (sp > 0.01) { p.pos.x += p.vel.x * h; p.pos.z += p.vel.z * h; const fr = 6 * h; if (sp > fr) { p.vel.x -= (p.vel.x / sp) * fr; p.vel.z -= (p.vel.z / sp) * fr; } else p.vel.set(0, 0, 0); }
      const s = this.arena.shipOf(p.region);
      if (s) { const lz = Math.max(s.zLo, Math.min(s.zHi, p.pos.z - s.z)); const hw = this.arena.halfAt(s, lz) - p.r; const lx = p.pos.x - s.x; if (Math.abs(lx) > hw) p.pos.x = s.x + Math.sign(lx) * hw; p.pos.z = s.z + lz; }
      // kegs near fire light up
      if (p.kind === 'powder_keg' && !p.lit && this.fires.size) for (const f of this.fires.values()) if (f.region === p.region && Math.hypot(f.x - p.pos.x, f.z - p.pos.z) < 1.1) { p.lit = true; p.fuse = 1.6; this.emit({ type: 'keg_lit', prop: p }); break; }
    }
  }
  private propLand(p: Prop) {
    p.flying = false; p.pos.copy(p.land); p.region = this.arena.regionAt(p.pos.x, p.pos.z); p.vel.set(0, 0, 0);
    this.emit({ type: 'prop_land', prop: p });
    const src = p.thrower;
    if (p.region < 0) { p.alive = false; this.emit({ type: 'splash', pos: p.pos.clone(), size: 1 }); if (p.kind === 'powder_keg') this.emit({ type: 'explode', pos: p.pos.clone(), radius: 1, src, kind: 'fizzle' }); return; }
    for (const e of this.units) if (e.alive && (!src || e.team !== src.team) && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 1.25 + e.radius) this.hit(src, e, { dmg: 16 + (src ? src.str * 1.2 : 0), knock: 7, lift: 2.4, dir: V(e.pos.x - p.pos.x, 0, e.pos.z - p.pos.z).normalize(), kind: 'blunt', heavy: true });
    if (p.kind === 'powder_keg') { p.fuse = 0.05; return; }
    this.breakProp(p, src);
  }

  /** a blast: damage + knock everyone (friendly fire too), break props and rails, light fires */
  explode(pos: THREE.Vector3, r: number, dmg: number, knock: number, src: Unit | null, kind: string, o: { fire?: number; friendly?: boolean; lift?: number } = {}) {
    this.emit({ type: 'explode', pos: pos.clone(), radius: r, src, kind });
    for (const u of this.units) {
      if (!u.alive || u.state === 'carried') continue;
      const d = Math.hypot(u.pos.x - pos.x, u.pos.z - pos.z); if (d > r + u.radius || Math.abs(u.pos.y - pos.y) > 2.5) continue;
      const f = 1 - Math.min(1, d / (r + u.radius)) * 0.55; const dir = V(u.pos.x - pos.x, 0, u.pos.z - pos.z); if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0); dir.normalize();
      const ally = src && u.team === src.team;
      this.hit(src, u, { dmg: dmg * f * (ally ? 0.5 : 1), knock: knock * f, lift: (o.lift ?? 4.5) * f, dir, kind: 'explosion', heavy: true, blockable: false, friendly: o.friendly !== false });
    }
    for (const p of this.props) if (p.alive && !p.carriedBy && p.pos.distanceTo(pos) < r + p.r) { const dir = V(p.pos.x - pos.x, 0, p.pos.z - pos.z).normalize(); if (p.kind === 'powder_keg') { if (!p.lit) { p.lit = true; p.fuse = 0.12 + this.rng.next() * 0.12; } } else this.damageProp(p, 40, src, dir); }
    // rails
    for (const s of this.arena.ships) for (const rl of s.rails) if (rl && !rl.broken) {
      const rx = s.x + rl.side * (this.arena.halfAt(s, rl.z) + 0.1), rz = s.z + rl.z;
      if (Math.hypot(rx - pos.x, rz - pos.z) < r * 0.75) { rl.broken = true; this.emit({ type: 'rail_break', region: s.region, rail: rl.i, pos: V(rx, s.deckY + 0.4, rz) }); }
    }
    const nf = o.fire ?? (kind === 'keg' ? 5 : 0);
    const reg = this.arena.regionAt(pos.x, pos.z);
    for (let i = 0; i < nf; i++) { const a = this.rng.next() * 6.28, d = this.rng.next() * r * 0.65; this.ignite(pos.x + Math.sin(a) * d, pos.z + Math.cos(a) * d, reg, 1); }
  }

  // ================================================================== fire
  private fireKey(x: number, z: number) { return (Math.floor(x) + 512) * 1024 + (Math.floor(z) + 512); }
  ignite(x: number, z: number, region = this.arena.regionAt(x, z), int = 0.6): FireCell | null {
    if (region < 0) return null;
    const R = this.arena.regions[region]; if (R.kind === 'plank' && this.rng.chance(0.5)) return null;
    const k = this.fireKey(x, z); if (this.fires.has(k)) { const f = this.fires.get(k)!; f.life = Math.max(f.life, 7); return f; }
    if ((this.wet.get(k) ?? 0) > this.t || this.fires.size >= 46) return null;
    if (this.arena.regionAt(Math.floor(x) + 0.5, Math.floor(z) + 0.5) !== region && R.kind === 'deck') return null;
    const cx = Math.floor(x) + 0.5, cz = Math.floor(z) + 0.5;
    const fuel = R.kind === 'deck' || R.kind === 'plank' ? 1 : R.kind === 'ground' ? 0.55 : 0.3;
    const cell: FireCell = { key: k, x: cx, z: cz, y: this.arena.heightAt(region, cx, cz), region, int: Math.min(1, int), life: (8 + this.rng.next() * 6) * fuel, age: 0, spreadT: 0.8 + this.rng.next() };
    this.fires.set(k, cell); this.emit({ type: 'fire', cell, on: true });
    return cell;
  }
  extinguish(x: number, z: number, r: number) {
    for (const [k, f] of this.fires) if (Math.hypot(f.x - x, f.z - z) < r + 0.5) { this.fires.delete(k); this.emit({ type: 'fire', cell: f, on: false }); }
    for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++) for (let j = Math.floor(z - r); j <= Math.floor(z + r); j++) this.wet.set(this.fireKey(i + 0.5, j + 0.5), this.t + 9);
  }
  private tickFire(h: number) {
    if (!this.fires.size) return;
    const spread: FireCell[] = [];
    for (const [k, f] of this.fires) {
      f.age += h; f.life -= h * (1 + this.rain * 2.5);
      f.int = Math.min(1, f.age / 0.6) * Math.min(1, f.life / 1.5);
      if (f.life <= 0) { this.fires.delete(k); this.emit({ type: 'fire', cell: f, on: false }); continue; }
      f.spreadT -= h; if (f.spreadT <= 0 && f.int > 0.6) { f.spreadT = 0.9 + this.rng.next() * 0.8; spread.push(f); }
    }
    for (const f of spread) {
      if (this.rng.chance(0.4 * (1 - this.rain * 0.8))) {
        const wx = this.wind.x, wz = this.wind.z; const a = this.rng.next() * 6.28; let dx = Math.round(Math.sin(a) + wx * 0.5), dz = Math.round(Math.cos(a) + wz * 0.5);
        if (!dx && !dz) dx = 1;
        this.ignite(f.x + dx, f.z + dz, f.region, 0.3);
      }
    }
    // burning feet (every 0.25 s)
    if (this.frame % 15 === 0) for (const u of this.units) {
      if (!u.alive || u.region < 0 || this.airborne(u)) continue;
      const f = this.fires.get(this.fireKey(u.pos.x, u.pos.z)); if (f && f.int > 0.4 && f.region === u.region) this.addStatus(u, 'burn', 2.5);
    }
  }

  // ================================================================== projectiles
  projectile(kind: ProjKind, owner: Unit | null, from: THREE.Vector3, to: THREE.Vector3, o: { speed?: number; dur?: number; dmg?: number; knock?: number; lift?: number; radius?: number; pierce?: boolean; arc?: number; status?: StatusId; statusDur?: number; skill?: string; onLand?: (p: Proj) => void; external?: number } = {}): Proj {
    const d = from.distanceTo(to); const dur = o.dur ?? d / (o.speed ?? 30);
    const p: Proj = {
      id: this.projId++, kind, owner, team: owner?.team ?? 1, pos: from.clone(), vel: V().subVectors(to, from).divideScalar(Math.max(0.01, dur)), from: from.clone(), to: to.clone(),
      t: 0, dur, dmg: o.dmg ?? 10, knock: o.knock ?? 3, lift: o.lift ?? 0, radius: o.radius ?? 0.3, pierce: !!o.pierce, hit: new Set(), alive: true, arc: o.arc ?? 0,
      status: o.status, statusDur: o.statusDur, skill: o.skill, onLand: o.onLand,
    };
    if (o.external) p.external = { pending: o.external, points: [], deadline: this.t + dur + 1.2 };
    this.projs.push(p); this.emit({ type: 'proj', p });
    return p;
  }
  /** the presenter reports where an external projectile's piece landed (Big Belch split) */
  impact(p: Proj, point: THREE.Vector3) { if (p.external && p.external.pending > 0) { p.external.points.push(point.clone()); p.external.pending--; } }

  private tickProjs(h: number) {
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const p = this.projs[i];
      if (!p.alive) { this.projs.splice(i, 1); continue; }
      p.t += h;
      if (p.external) {
        const E = p.external;
        while (E.points.length) { const q = E.points.shift()!; p.onLand?.({ ...p, pos: q } as Proj); }
        if (E.pending <= 0 && p.t >= p.dur) { p.alive = false; this.projs.splice(i, 1); continue; }
        if (this.t >= E.deadline) { // no presenter (headless) or it lost track: land the rest here
          while (E.pending > 0) { E.pending--; const a = this.rng.next() * 6.28, r = 0.6 + this.rng.next() * 2.4; p.onLand?.({ ...p, pos: V(p.to.x + Math.sin(a) * r, p.to.y, p.to.z + Math.cos(a) * r) } as Proj); }
          p.alive = false; this.projs.splice(i, 1);
        }
        continue;
      }
      const k = Math.min(1, p.t / p.dur);
      const prev = _c.copy(p.pos);
      p.pos.lerpVectors(p.from, p.to, k); if (p.arc) p.pos.y += Math.sin(k * Math.PI) * p.arc;
      // sweep test vs units (bullets, knives, water lances)
      if (p.kind === 'bullet' || p.kind === 'knife' || p.kind === 'water' || p.kind === 'hook') {
        for (const u of this.units) {
          if (!u.alive || u.team === p.team || p.hit.has(u.id) || u.state === 'carried') continue;
          const cy = u.pos.y + u.height * 0.5;
          const dist = segPointDist(prev, p.pos, _d.set(u.pos.x, cy, u.pos.z));
          if (dist > u.radius + p.radius || Math.abs(_d.y - cy) > u.height * 0.6 + 0.3) continue;
          p.hit.add(u.id);
          if (p.onLand && p.kind === 'hook') { p.alive = false; p.pos.copy(u.pos); p.onLand({ ...p, pos: u.pos.clone() } as Proj); this.emit({ type: 'proj_end', p, pos: p.pos.clone(), hitUnit: u }); break; }
          const r = this.hit(p.owner, u, { dmg: p.dmg, knock: p.knock, lift: p.lift, dir: V(p.vel.x, 0, p.vel.z).normalize(), kind: p.kind === 'water' ? 'water' : p.kind === 'knife' ? 'knives' : 'bullet', skill: p.skill, status: p.status, statusDur: p.statusDur, stagger: p.skill === 'flintlock_snap' ? 1.0 : undefined, crit: p.skill === 'long_shot' && (u.state === 'stagger' || u.state === 'stun') });
          if (r === 'dodged') continue;
          if (!p.pierce) { p.alive = false; this.emit({ type: 'proj_end', p, pos: p.pos.clone(), hitUnit: u }); break; }
        }
        if (p.alive) for (const pr of this.props) if (pr.alive && !pr.carriedBy && segPointDist(prev, p.pos, _d.set(pr.pos.x, pr.pos.y + pr.h * 0.5, pr.pos.z)) < pr.r + 0.1) { this.damageProp(pr, p.dmg, p.owner, V(p.vel.x, 0, p.vel.z).normalize()); if (!p.pierce) { p.alive = false; this.emit({ type: 'proj_end', p, pos: p.pos.clone(), hitUnit: null }); } break; }
        if (!p.alive) { this.projs.splice(i, 1); continue; }
      }
      if (k >= 1) {
        p.alive = false; this.projs.splice(i, 1);
        p.onLand?.(p);
        this.emit({ type: 'proj_end', p, pos: p.pos.clone(), hitUnit: null });
      }
    }
  }

  // ================================================================== telegraphs
  telegraph(shape: Telegraph['shape'], pos: THREE.Vector3, dir: number, o: { r?: number; len?: number; w?: number; angle?: number; dur: number; team: Team; owner?: Unit | null; follow?: Unit | null; kind?: Telegraph['kind'] }): Telegraph {
    const T: Telegraph = { id: this.telId++, shape, pos: pos.clone(), dir, r: o.r ?? 2, len: o.len ?? 6, w: o.w ?? 1.2, angle: o.angle ?? Math.PI / 2, t: 0, dur: o.dur, team: o.team, owner: o.owner ?? null, follow: o.follow ?? null, kind: o.kind ?? 'danger' };
    this.tels.push(T); this.emit({ type: 'telegraph', tel: T });
    return T;
  }
  endTel(T: Telegraph | number, fired: boolean) {
    const i = typeof T === 'number' ? this.tels.findIndex((x) => x.id === T) : this.tels.indexOf(T);
    if (i < 0) return; const t = this.tels[i]; this.tels.splice(i, 1); this.emit({ type: 'telegraph_end', tel: t, fired });
  }

  // ================================================================== orders / queries
  command(u: Unit, kind: Order['kind'], target: Unit | null = null, point: THREE.Vector3 | null = null) {
    if (u.team !== 0 || u === this.captain && u.ctl === 'player') return;
    u.order = { kind, target, point: point ? point.clone() : null, t: this.t };
    if (kind === 'distract' && target) { target.aggro = u; target.aggroT = this.t + 7; target.status.taunt = 7; u.status.guard = 7; }
    if (kind === 'defend') u.status.guard = Math.max(u.status.guard, 3);
    u.think = 0;
    this.emit({ type: 'order', u, order: u.order });
  }

  /** units in a circle (shared temp array: copy if you keep it) */
  inCircle(x: number, z: number, r: number, team: Team | -1, out: Unit[] = []): Unit[] {
    out.length = 0;
    for (const u of this.units) if (u.alive && (team < 0 || u.team === team) && u.state !== 'carried' && Math.hypot(u.pos.x - x, u.pos.z - z) < r + u.radius) out.push(u);
    return out;
  }
  nearestEnemy(u: Unit, maxD = 999, pred?: (e: Unit) => boolean): Unit | null {
    let best: Unit | null = null, bd = maxD;
    for (const e of this.units) { if (!e.alive || e.team === u.team || e.state === 'carried' || e.out) continue; if (pred && !pred(e)) continue; const d = e.pos.distanceTo(u.pos); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  alive(team: Team) { let n = 0; for (const u of this.units) if (u.alive && u.team === team && !u.fleeing) n++; return n; }
  /** densest enemy cluster center within range of u (area cards) */
  bestCluster(u: Unit, range: number, radius: number, team: Team, out: THREE.Vector3): number {
    let best = 0; out.copy(u.pos);
    for (const c of this.units) {
      if (!c.alive || c.team !== team || c.pos.distanceTo(u.pos) > range + radius * 0.5) continue;
      let n = 0; for (const e of this.units) if (e.alive && e.team === team && e.pos.distanceTo(c.pos) < radius) n++;
      if (n > best) { best = n; out.copy(c.pos); }
    }
    return best;
  }

  // ================================================================== waves / end
  private tickWaves() {
    const W = this.def.waves; if (!W || this.waveIdx >= W.length || this.outcome) return;
    const w = W[this.waveIdx];
    const ready = w.after === 'cleared' ? this.alive(1) === 0 : this.t >= w.after;
    if (!ready) { this.waveSpawnT = -1; return; }
    if (this.waveSpawnT < 0) { this.waveSpawnT = this.t + (w.after === 'cleared' ? 1.6 : 0); return; }
    if (this.t < this.waveSpawnT) return;
    this.waveIdx++; this.waveSpawnT = -1;
    const units = this.spawnGroup(w.foes, true);
    this.emit({ type: 'wave', index: this.waveIdx, bark: w.bark, units });
  }
  get pendingWaves() { return (this.def.waves?.length ?? 0) - this.waveIdx; }

  private checkEnd() {
    if (this.outcome || this.def.scripted) return;
    const lose = this.def.lose ?? 'captain';
    if (lose === 'captain' && this.captain && !this.captain.alive) return this.end('lose');
    if (lose !== 'never' && this.alive(0) === 0 && this.units.some((u) => u.team === 0)) return this.end('lose');
    const win = this.def.win ?? 'eliminate';
    if (win.startsWith('survive:')) { if (this.t >= +win.slice(8)) return this.end('win'); return; }
    if (win === 'boss') { const bosses = this.units.filter((u) => u.team === 1 && u.boss); if (bosses.length && bosses.every((b) => !b.alive)) { for (const u of this.units) if (u.team === 1 && u.alive) { u.fleeing = true; u.status.fear = 30; } return this.end('win'); } }
    if (win === 'script') return;
    if (this.alive(1) === 0 && this.pendingWaves === 0) this.end('win');
    // stall watchdog: nobody has landed a blow for a long time
    if (this.t - this.lastHitT > 22 && this.t > 25) { this.lastHitT = this.t; for (const u of this.units) if (u.alive && u.team === 1) { u.status.enrage = 12; u.fleeing = false; u.target = null; this.emit({ type: 'enrage', u }); } }
    if (this.t > 300) for (const u of this.units) if (u.alive && u.team === 1 && !u.boss) { u.fleeing = true; u.status.fear = 30; }
  }

  end(o: Outcome) {
    if (this.outcome) return;
    this.outcome = o; this.endT = this.t;
    for (const u of this.units) if (u.alive) { if (u.team === 1 && o === 'win') { u.status.fear = 99; } if (u.ctl === 'ai') { u.target = null; } }
    this.emit({ type: 'end', outcome: o });
  }

  emit(e: SimEvent) { this.events.push(e); if (this.events.length > 4000) this.events.splice(0, 2000); }
}

function segPointDist(a: THREE.Vector3, b: THREE.Vector3, p: THREE.Vector3) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z; const l2 = abx * abx + aby * aby + abz * abz || 1e-6;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / l2));
  const x = a.x + abx * t - p.x, y = a.y + aby * t - p.y, z = a.z + abz * t - p.z; return Math.sqrt(x * x + y * y + z * z);
}
