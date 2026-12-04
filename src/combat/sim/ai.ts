// Crew / foe / companion brains (think at ~5 Hz, steer every tick) and the player-captain intent driver.
import * as THREE from 'three';
import { FOE_SKILLS } from '../../data/encounters';
import type { Sim } from './sim';
import { Unit, Prop } from './types';
import { WEAPONS } from './units';
import { foeSkill } from './skills';
import { firePending } from '../cards';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _w = V(), _g = V(), _t = V(), _f = V();
const flat = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

interface Brain { goal: THREE.Vector3; goalRegion: number; mode: 'idle' | 'move' | 'engage' | 'flee' | 'hold' | 'kite'; holdR: number; tellT: number; healCd: number; prevD: number; stuck: number; side: number; jitter: number }
const brains = new WeakMap<Unit, Brain>();
function brain(u: Unit): Brain {
  let b = brains.get(u);
  if (!b) { b = { goal: u.pos.clone(), goalRegion: u.region, mode: 'idle', holdR: 0, tellT: 0, healCd: 3, prevD: 0, stuck: 0, side: (u.id % 2) * 2 - 1, jitter: 0 }; brains.set(u, b); }
  return b;
}

// ================================================================================================ think (5 Hz)
export function aiThink(sim: Sim, u: Unit) {
  const B = brain(u);
  if (!u.alive) return;
  if (sim.outcome) { B.mode = 'idle'; u.target = null; if (u.team === 1 && sim.outcome === 'win' && !u.boss) u.fleeing = true; else return; }
  if (u.pending) { B.mode = 'move'; return; }
  const cap = sim.captain;
  // ---- morale break / fear
  const breaks = u.minHp <= 0 && !u.boss && (u.morale < 15 || u.status.fear > 0);
  if (breaks && !u.fleeing) { u.fleeing = true; sim.emit({ type: 'morale_break', u }); const fl = u.barks.flee; if (fl?.length) sim.bark(u, sim.rng.pick(fl), 'flee'); }
  if (u.fleeing && u.team === 0 && u.morale > 40 && u.status.fear <= 0) u.fleeing = false;
  if (u.fleeing) { B.mode = 'flee'; planFlee(sim, u, B); return; }
  if (u.team === 0) u.morale = Math.min(100, u.morale + 0.4);
  // ---- swimming: climb back
  if (u.state === 'swim') { B.mode = 'move'; B.goalRegion = sim.arena.climbSpot(u.pos, u.team === 0 && sim.arena.ships.length ? sim.arena.ships[0].region : -1, B.goal); return; }
  // ---- orders (crew + companions)
  const o = u.order; let focus: Unit | null = null; let anchor: THREE.Vector3 | null = null; let leash = 0;
  if (u.team === 0 && o.kind !== 'none') {
    switch (o.kind) {
      case 'attack': case 'distract': if (o.target && o.target.alive) focus = o.target; else u.order = { kind: 'none', target: null, point: null, t: sim.t }; break;
      case 'move': case 'defend': anchor = o.point ?? u.home; leash = o.kind === 'defend' ? 3.5 : 2.2; break;
      case 'protect': { const p = o.target && o.target.alive ? o.target : cap; if (p) { anchor = p.pos; leash = 3.2; focus = attackerOf(sim, p); } break; }
      case 'follow': if (cap && cap.alive) { anchor = cap.pos; leash = 5.5; } break;
      case 'retreat': B.mode = 'move'; retreatPoint(sim, u, B.goal); B.goalRegion = sim.arena.regionAt(B.goal.x, B.goal.z); u.target = null; return;
    }
  }
  if (u.role === 'companion' && o.kind === 'none' && cap && cap.alive) { anchor = cap.pos; leash = 6; }
  // ---- taunt
  if (u.status.taunt > 0 && u.aggro && u.aggro.alive) focus = u.aggro;
  // ---- healer: patch someone up
  if (u.role === 'healer' && B.healCd <= 0) {
    let w: Unit | null = null; for (const a of sim.units) if (a.alive && a.team === u.team && a.hpFrac < 0.55 && flat(a.pos, u.pos) < 12 && (!w || a.hpFrac < w.hpFrac)) w = a;
    if (w) { u.target = w; B.mode = 'move'; B.goal.copy(w.pos); B.goalRegion = w.region; return; }
  }
  // ---- choose a target
  let t: Unit | null = focus;
  if (!t) {
    let best = Infinity;
    for (const e of sim.units) {
      if (!e.alive || e.team === u.team || e.out || e.state === 'carried') continue;
      if (anchor && flat(e.pos, anchor) > leash + 4) continue;
      let s = flat(e.pos, u.pos);
      if (e.region !== u.region && !(e.region < 0 && u.region < 0)) s += e.region < 0 ? 40 : 6;
      if (e === u.target) s -= 2.5;
      if (e === u.lastHitBy && u.hitT < 4) s -= 3;
      s += e.hpFrac * 2;
      if (u.team === 1 && e === cap) s -= u.boss ? 4 : 1.5;
      if ((u.role === 'thief' || u.role === 'skirmisher') && (e.role === 'ranged' || e.role === 'healer')) s -= 5;
      if (u.status.enrage > 0) s = flat(e.pos, u.pos);
      // spread out: avoid dog-piling one target
      let n = 0; for (const a of sim.units) if (a !== u && a.alive && a.team === u.team && a.target === e) n++;
      s += Math.max(0, n - 2) * 2.5;
      if (s < best) { best = s; t = e; }
    }
  }
  u.target = t;
  if (t && u.barks.aggro?.length && u.team === 1 && sim.rng.chance(0.03)) sim.bark(u, sim.rng.pick(u.barks.aggro), 'aggro');
  if (!t) {
    B.mode = anchor ? 'hold' : 'idle';
    if (anchor) { B.goal.copy(anchor); B.goalRegion = sim.arena.regionAt(anchor.x, anchor.z); B.holdR = leash * 0.5; }
    return;
  }
  // ---- engage plan
  const R = WEAPONS[u.wclass].ranged;
  const d = flat(t.pos, u.pos);
  if (R && (u.role === 'ranged' || u.foeRole === 'gunner' || u.foeRole === 'rifleman') && (u.cds.__shot ?? 0) <= 0.6) {
    const ideal = Math.min(R.range * 0.7, 9);
    if (d < 3.2) { B.mode = 'kite'; _f.set(u.pos.x - t.pos.x, 0, u.pos.z - t.pos.z).normalize(); B.goal.copy(u.pos).addScaledVector(_f, 3); B.goalRegion = u.region; }
    else if (d > R.range * 0.92 || t.region !== u.region && !sameShipSides(sim, u, t)) { B.mode = 'engage'; B.goal.copy(t.pos); B.goalRegion = t.region; }
    else { B.mode = 'hold'; B.goal.copy(u.pos); B.goalRegion = u.region; B.holdR = 0.5; void ideal; }
    return;
  }
  B.mode = 'engage';
  // a slot around the target so attackers surround instead of stacking
  const reach = WEAPONS[u.wclass].reach + u.radius + t.radius - 0.25;
  const a0 = Math.atan2(u.pos.x - t.pos.x, u.pos.z - t.pos.z) + B.side * 0.25;
  B.goal.set(t.pos.x + Math.sin(a0) * reach * 0.85, t.pos.y, t.pos.z + Math.cos(a0) * reach * 0.85); B.goalRegion = t.region;
}

function sameShipSides(sim: Sim, a: Unit, b: Unit) { return sim.arena.ships.length > 1 && a.region >= 0 && b.region >= 0; }

function attackerOf(sim: Sim, p: Unit): Unit | null {
  let best: Unit | null = null, bd = 5;
  for (const e of sim.units) if (e.alive && e.team !== p.team && (e.target === p || flat(e.pos, p.pos) < bd)) { const d = flat(e.pos, p.pos); if (e.target === p) return e; if (d < bd) { bd = d; best = e; } }
  return best;
}

function retreatPoint(sim: Sim, u: Unit, out: THREE.Vector3) {
  const A = sim.arena;
  if (A.ships.length) { const s = A.ships[0]; return out.set(s.x + (u.id % 3 - 1) * 0.8, s.deckY, s.z + s.zLo + 1 + (u.id % 2) * 0.9); }
  const R = A.regions[0]; return out.set(R.cx + (u.id % 3 - 1) * 1.2, 0, R.cz - R.r * 0.8);
}

function planFlee(sim: Sim, u: Unit, B: Brain) {
  const A = sim.arena;
  if (u.state === 'swim') { _f.set(u.pos.x - A.center.x, 0, u.pos.z - A.center.z).normalize(); B.goal.copy(u.pos).addScaledVector(_f, 6); B.goalRegion = -1; return; }
  const s = A.shipOf(u.region);
  if (s && u.team === 1) {
    // the far rail, away from the fight: then over the side
    const side = A.ships.length > 1 ? (s === A.ships[1] ? -1 : 1) : (u.pos.x - s.x >= 0 ? 1 : -1);
    const lz = Math.max(s.zLo + 1, Math.min(s.zHi - 1, u.pos.z - s.z));
    B.goal.set(s.x + side * (A.halfAt(s, lz) + 0.5), s.deckY, s.z + lz); B.goalRegion = s.region; return;
  }
  if (u.team === 0) { retreatPoint(sim, u, B.goal); B.goalRegion = sim.arena.regionAt(B.goal.x, B.goal.z); return; }
  const R = A.regions[0]; _f.set(u.pos.x - R.cx, 0, u.pos.z - R.cz); if (_f.lengthSq() < 0.01) _f.set(0, 0, 1); _f.normalize();
  B.goal.set(R.cx + _f.x * (R.r + 2), 0, R.cz + _f.z * (R.r + 2)); B.goalRegion = 0;
}

// ================================================================================================ step (60 Hz)
export function aiStep(sim: Sim, u: Unit, h: number) {
  u.want.set(0, 0, 0);
  if (!u.alive) return;
  const B = brain(u); B.healCd -= h;
  const st = u.state;
  if (st !== 'free' && st !== 'block' && st !== 'act' && st !== 'swim') return;
  if (st === 'block') sim.setBlock(u, false);
  // queued card: walk into range, then cast
  if (u.pending) {
    if (firePending(sim, u)) return;
    const P = u.pending; if (!P) return;
    const goal = P.target ? P.target.pos : P.point!; steer(sim, u, B, goal, P.target ? P.target.region : sim.arena.regionAt(goal.x, goal.z), 1);
    return;
  }
  if (st === 'act') return;
  // swimming
  if (st === 'swim') {
    if (u.fleeing) { steer(sim, u, B, B.goal, -1, 0.9); if (u.waterT > 3.5) sim.remove(u, 'fled'); return; }
    steer(sim, u, B, B.goal, -1, 1);
    if (flat(u.pos, B.goal) < 1.3) sim.tryClimb(u);
    return;
  }
  if (B.mode === 'flee') {
    steer(sim, u, B, B.goal, B.goalRegion, 1.1);
    const s = sim.arena.shipOf(u.region);
    if (u.team === 1 && s && flat(u.pos, B.goal) < 1.2) { // over the side
      const side = Math.sign(B.goal.x - s.x) || 1;
      sim.launch(u, V(side, 0, 0), 3.5, 5.6, false); sim.bark(u, u.barks.flee?.[0] ?? 'Abandon ship!', 'flee');
    } else if (u.team === 1 && !s && flat(u.pos, B.goal) < 3.2) sim.remove(u, 'fled');
    return;
  }
  const t = u.target;
  // healer patch (small, not the card)
  if (u.role === 'healer' && t && t.team === u.team && B.healCd <= 0) {
    if (flat(t.pos, u.pos) < 3) {
      B.healCd = 7;
      sim.startAct(u, { id: 'patch', anim: 'repair', dur: 0.9, move: 0, face: t, light: true, evs: [{ at: 0.6, fn: () => { sim.heal(t, 14 + u.wit * 2, u); } }] });
      return;
    }
    steer(sim, u, B, t.pos, t.region, 1); return;
  }
  if (!t || t.team === u.team) {
    if (B.mode === 'hold' || B.mode === 'idle') { if (flat(u.pos, B.goal) > Math.max(0.6, B.holdR)) steer(sim, u, B, B.goal, B.goalRegion, 0.75); }
    else if (B.mode === 'move') steer(sim, u, B, B.goal, B.goalRegion, 1);
    return;
  }
  const d = flat(t.pos, u.pos);
  // foe specials
  if (u.skills.length && sim.t - u.skillT > 1.2) {
    for (const id of u.skills) {
      const S = FOE_SKILLS[id]; if (!S || (u.cds[id] ?? 0) > 0) continue;
      const use = S.useRange ?? S.range;
      if (id === 'rally_foes') { if (sim.alive(u.team) >= 3 && sim.rng.chance(0.02)) { foeSkill(sim, u, id, null); return; } continue; }
      if (d <= use + t.radius && (t.region === u.region || S.shape === 'shot' || S.range > 6) && sim.rng.chance(0.08 + (u.boss ? 0.06 : 0))) { if (foeSkill(sim, u, id, t)) return; }
    }
  }
  // ranged
  const R = WEAPONS[u.wclass].ranged;
  if (R && (u.role === 'ranged' || u.foeRole === 'gunner' || u.foeRole === 'rifleman' || (d > 4 && u.ctl === 'ai' && u.team === 1 && sim.rng.chance(0.01)))) {
    if ((u.cds.__shot ?? 0) <= 0 && d > 2.6 && d < R.range && sim.t >= u.atkT) {
      if (R.aim > 0.5 && u.team === 1) { // rifles: a readable aim line first
        const tel = sim.telegraph('line', u.pos, Math.atan2(t.pos.x - u.pos.x, t.pos.z - u.pos.z), { len: R.range, w: 0.2, dur: R.aim, team: u.team, owner: u, follow: u, kind: 'aim' });
        sim.startAct(u, { id: 'aim', anim: 'aim', dur: R.aim, move: 0, face: t, light: true, tel: tel.id, evs: [{ at: R.aim - 0.01, fn: () => { sim.endTel(tel, true); sim.interrupt(u, true); sim.shoot(u, t.alive ? t : null, t.pos.clone()); } }] });
      } else sim.shoot(u, t);
      u.atkT = sim.t + R.reload * 0.3;
      return;
    }
    if (B.mode === 'kite' || B.mode === 'engage' && d > R.range * 0.9) { steer(sim, u, B, B.goal, B.goalRegion, 1); return; }
    if (d > 2.4) { faceTo(u, t.pos, h); return; }
  }
  // melee
  const P = WEAPONS[u.wclass]; const reach = P.combo[0].reach + u.radius + t.radius;
  if (d <= reach + 0.15 && (t.region === u.region || sim.arena.regions[u.region]?.kind === 'plank' || sim.arena.regions[t.region]?.kind === 'plank' || (t.region < 0 && u.region < 0))) {
    faceTo(u, t.pos, h);
    if (sim.t >= u.atkT) {
      const ang = Math.abs(angDiff(Math.atan2(t.pos.x - u.pos.x, t.pos.z - u.pos.z), u.facing));
      if (ang < 0.6) {
        if (u.team === 1 && u.combo === 0 && u.comboT <= 0) {
          // the tell: a short wind-up glint before a foe's chain
          const tellD = u.boss ? 0.28 : u.wclass === 'heavy' ? 0.42 : 0.34;
          sim.startAct(u, { id: 'tell', anim: 'windup', dur: tellD, move: 0, face: t, light: true, evs: [{ at: tellD - 0.01, fn: () => { sim.interrupt(u, true); sim.swing(u, t); } }] });
          u.atkT = sim.t + tellD + 0.05;
        } else {
          sim.swing(u, t);
          const last = u.combo >= P.combo.length;
          u.atkT = sim.t + (u.act ? u.act.dur : 0.4) + (last ? (u.team === 1 ? 0.7 + sim.rng.next() * 0.6 : 0.25 + sim.rng.next() * 0.25) : 0.02);
          if (last) u.combo = 0, u.comboT = 0;
          // foes take a breath between chains (one or two hits, then reset)
          if (u.team === 1 && u.combo >= (u.boss ? 3 : 2)) { u.combo = 0; u.comboT = 0; u.atkT += 0.5 + sim.rng.next() * 0.5; }
        }
      }
    }
    // blockers raise the guard against a winding foe
    if (u.role === 'frontline' && u.armor > 0.1 && t.state === 'act' && t.act && (t.act.id === 'tell' || !t.act.light) && u.stamina > 30 && u.state === 'free' && sim.rng.chance(0.08)) sim.setBlock(u, true);
    return;
  }
  steer(sim, u, B, B.goal, B.goalRegion, 1);
}

function faceTo(u: Unit, p: THREE.Vector3, h: number) { const d = angDiff(Math.atan2(p.x - u.pos.x, p.z - u.pos.z), u.facing); const m = 14 * h; u.facing += Math.max(-m, Math.min(m, d)); }
function angDiff(a: number, b: number) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }

/** move toward a goal through planks / ropes, with stuck recovery */
function steer(sim: Sim, u: Unit, B: Brain, goal: THREE.Vector3, goalRegion: number, speed: number) {
  const A = sim.arena;
  const wp = A.route(u, goalRegion, goal, _w);
  // rope swing when standing at a rope's end
  const L = u.path;
  if (L && L.kind === 'rope' && u.region >= 0 && u.region !== goalRegion) {
    const end = u.pathDir === 1 ? L.a : L.b;
    if (flat(u.pos, end) < 0.8 && L.busy <= sim.t && u.state === 'free') { sim.startRope(u, L); return; }
  }
  _g.set(wp.x - u.pos.x, 0, wp.z - u.pos.z); const d = _g.length();
  if (d < 0.25) return;
  _g.multiplyScalar(1 / d);
  // stuck: not getting closer for a while -> sidestep
  B.stuck = d > B.prevD - 0.02 ? B.stuck + 0.0167 : Math.max(0, B.stuck - 0.05); B.prevD = d;
  if (B.stuck > 1.6) { B.jitter = 0.9; B.stuck = 0; B.side = -B.side; }
  if (B.jitter > 0) { B.jitter -= 0.0167; _t.set(_g.z * B.side, 0, -_g.x * B.side); _g.multiplyScalar(0.35).addScaledVector(_t, 0.94).normalize(); }
  // gentle avoidance of near allies in front
  for (const o of sim.units) {
    if (o === u || !o.alive || o.region !== u.region) continue;
    const ox = o.pos.x - u.pos.x, oz = o.pos.z - u.pos.z; const od = Math.hypot(ox, oz); const m = u.radius + o.radius + 0.35;
    if (od < m && od > 1e-3 && (ox * _g.x + oz * _g.z) > 0) { const s = (m - od) / m; _g.x -= (ox / od) * s * 0.8; _g.z -= (oz / od) * s * 0.8; }
  }
  _g.setY(0); if (_g.lengthSq() > 1e-4) _g.normalize();
  const slow = d < 1 ? Math.max(0.35, d) : 1;
  u.want.copy(_g).multiplyScalar(speed * slow);
}

// ================================================================================================ the player's captain
/** the view fills u.intent; this turns it into actions (dodge / dodge-cancel, block, interact, attack-move, cards) */
export function playerStep(sim: Sim, u: Unit, h: number) {
  u.want.set(0, 0, 0);
  const I = u.intent;
  if (!u.alive) { I.dodge = I.interact = false; return; }
  const st = u.state;
  // dodge (buffered from the view: consumed when possible)
  if (I.dodge) { const dir = I.move.lengthSq() > 0.01 ? I.move : fwd(u.facing, _f); if (sim.dodge(u, dir)) { I.dodge = false; u.pending = null; } else if (st !== 'act') I.dodge = false; }
  if (st === 'swim') {
    u.want.copy(I.move);
    if (I.move.lengthSq() > 0.01 || I.interact) { const r = sim.arena.climbSpot(u.pos, -1, _g); if (r >= 0 && (flat(u.pos, _g) < 1.25)) sim.tryClimb(u); }
    I.interact = false; return;
  }
  if (st !== 'free' && st !== 'block' && st !== 'act') { I.interact = false; return; }
  // block
  if (I.block && st === 'free') sim.setBlock(u, true);
  else if (!I.block && st === 'block') sim.setBlock(u, false);
  // manual movement cancels attack-move / pending
  if (I.move.lengthSq() > 0.01) { u.want.copy(I.move); if (I.move.lengthSq() > 1) u.want.normalize(); I.target = null; I.point = null; u.pending = null; }
  // queued card
  if (u.pending) { if (!firePending(sim, u)) { const P = u.pending; if (P) { const g = P.target ? P.target.pos : P.point!; steerPlayer(sim, u, g, P.target ? P.target.region : sim.arena.regionAt(g.x, g.z)); } } I.interact = false; return; }
  // interact: throw what we carry, pick up / grab, rope
  if (I.interact) {
    I.interact = false;
    if (u.carrying) { sim.throwCarry(u, I.aim); return; }
    const near = interactable(sim, u);
    if (near instanceof Prop || near instanceof Unit) { sim.pickUp(u, near); return; }
    if (near) { sim.startRope(u, near); return; }
  }
  if (st === 'block') return;
  // carrying: attack throws
  if (u.carrying) { if (I.attack) sim.throwCarry(u, I.aim); return; }
  // attack-move on a clicked target
  const t = I.target && I.target.alive && I.target.team !== u.team ? I.target : null; if (I.target && !t) I.target = null;
  const reachOf = (e: Unit) => WEAPONS[u.wclass].combo[0].reach + u.radius + e.radius + 0.1;
  if (t) {
    const d = flat(t.pos, u.pos);
    if (d <= reachOf(t) && (t.region === u.region || sim.arena.regions[t.region]?.kind === 'plank' || sim.arena.regions[u.region]?.kind === 'plank')) sim.swing(u, t);
    else if (st === 'free') steerPlayer(sim, u, t.pos, t.region);
    return;
  }
  if (I.point) { if (flat(I.point, u.pos) < 0.35) I.point = null; else if (st === 'free') steerPlayer(sim, u, I.point, sim.arena.regionAt(I.point.x, I.point.z)); }
  if (I.attack) {
    // swing at whatever is in front (soft auto-aim)
    const e = sim.nearestEnemy(u, 3.2, (x) => Math.abs(angDiff(Math.atan2(x.pos.x - u.pos.x, x.pos.z - u.pos.z), u.facing)) < 1.2 || flat(x.pos, u.pos) < 1.6);
    sim.swing(u, e);
  }
  void h;
}
function steerPlayer(sim: Sim, u: Unit, goal: THREE.Vector3, region: number) {
  const L = u.path; const wp = sim.arena.route(u, region, goal, _w);
  if (L && L.kind === 'rope' && u.region >= 0 && u.region !== region) { const end = u.pathDir === 1 ? L.a : L.b; if (flat(u.pos, end) < 0.8 && L.busy <= sim.t) { sim.startRope(u, L); return; } }
  _g.set(wp.x - u.pos.x, 0, wp.z - u.pos.z); const d = _g.length(); if (d < 0.2) return;
  u.want.copy(_g.multiplyScalar(1 / d));
}
function fwd(a: number, out: THREE.Vector3) { return out.set(Math.sin(a), 0, Math.cos(a)); }

/** what E / X would act on: a prop to lift, a dazed body to grab, a rope to swing on */
export function interactable(sim: Sim, u: Unit): Prop | Unit | import('./types').Link | null {
  let best: Prop | Unit | null = null, bd = 1.7;
  for (const p of sim.props) { if (!p.alive || p.carriedBy || p.flying || p.region !== u.region) continue; const d = flat(p.pos, u.pos) - p.r; if (d < bd) { bd = d; best = p; } }
  for (const e of sim.units) { if (e.team === u.team || e.out || e.boss || e.mass > 1.4 || !(e.state === 'stun' || e.state === 'down' || !e.alive && e.state === 'dead') || e.region !== u.region) continue; const d = flat(e.pos, u.pos) - e.radius; if (d < bd) { bd = d; best = e; } }
  if (best) return best;
  for (const L of sim.arena.links) { if (L.kind !== 'rope') continue; const end = L.ra === u.region ? L.a : L.rb === u.region ? L.b : null; if (end && flat(end, u.pos) < 1.6) return L; }
  return null;
}
