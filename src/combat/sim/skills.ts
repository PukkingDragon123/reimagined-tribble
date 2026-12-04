// Skills: every card in data/skills.ts (captain, crew signatures, companions) and the foes' telegraphed specials
// (FOE_SKILLS). Each is an action timeline on the performer: anticipation (anim, telegraph) -> effect -> recovery.
import * as THREE from 'three';
import { SKILLS } from '../../data/skills';
import { FOE_SKILLS, type FoeSkillDef } from '../../data/encounters';
import type { Sim } from './sim';
import { Unit, type StatusId } from './types';
import { WEAPONS, type Swing } from './units';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = V(), _b = V();
const fwd = (a: number, out = V()) => out.set(Math.sin(a), 0, Math.cos(a));
const dirTo = (from: THREE.Vector3, to: THREE.Vector3) => { const d = V(to.x - from.x, 0, to.z - from.z); if (d.lengthSq() < 1e-6) d.set(0, 0, 1); return d.normalize(); };
const yaw = (from: THREE.Vector3, to: THREE.Vector3) => Math.atan2(to.x - from.x, to.z - from.z);
const flat = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

/** what a card needs as a target */
export function skillTarget(id: string): 'enemy' | 'area' | 'self' | 'ally' | 'line' | 'cone' { return SKILLS[id]?.target ?? 'enemy'; }

/** can `u` cast `id` right now (ignoring energy)? */
export function canAct(u: Unit): boolean {
  return u.alive && !u.out && (u.state === 'free' || u.state === 'block' || (u.state === 'act' && !!u.act && u.act.light));
}

/** distance check (+ approach slack) */
export function inRange(u: Unit, id: string, target: Unit | null, point: THREE.Vector3 | null): boolean {
  const S = SKILLS[id]; if (!S) return false;
  if (S.target === 'self') return true;
  const p = target ? target.pos : point; if (!p) return false;
  if (target && target.region !== u.region && u.region >= 0 && target.region >= 0 && (S.target === 'enemy' && S.range < 7)) return false;
  return flat(u.pos, p) <= S.range + (target ? target.radius : 0) + 0.3;
}

// ================================================================================================ cards
/** perform a card now (energy / cooldown are the caller's business: see cards.ts). Returns false if it cannot start. */
export function castSkill(sim: Sim, u: Unit, id: string, target: Unit | null, point: THREE.Vector3 | null): boolean {
  const S = SKILLS[id]; if (!S || !canAct(u)) return false;
  if (u.carrying) sim.dropCarry(u);
  const tp = (target ? target.pos.clone() : point ? point.clone() : u.pos.clone().addScaledVector(fwd(u.facing), Math.min(4, S.range)));
  if (S.target !== 'self') u.facing = yaw(u.pos, tp);
  sim.emit({ type: 'skill', u, id, target, point: tp });
  const f = SK[id]; if (!f) return false;
  f(sim, u, target, tp, S.power, S.radius ?? 2.5, S.range);
  if (u.act) u.act.card = true;
  return true;
}

type SkillFn = (sim: Sim, u: Unit, t: Unit | null, p: THREE.Vector3, power: number, radius: number, range: number) => void;

/** chained melee hits on the beat of the animation */
function chain(sim: Sim, u: Unit, id: string, anim: string, dur: number, hits: { at: number; sw: Partial<Swing>; o?: Record<string, unknown> }[], target: Unit | null, dash = 0) {
  const base = WEAPONS[u.wclass].combo[0];
  const evs = hits.map((h) => ({ at: h.at, fn: () => {
    if (target && target.alive) u.facing = yaw(u.pos, target.pos);
    sim.emit({ type: 'swing', u, heavy: !!h.sw.heavy });
    sim.meleeHit(u, { ...base, multi: 3, ...h.sw } as Swing, { skill: id, ...(h.o ?? {}) });
  } }));
  let lunge;
  if (target && dash > 0) { const d = Math.max(0, flat(u.pos, target.pos) - u.radius - target.radius - 1.0); const step = Math.min(dash, d); if (step > 0.1) lunge = { a: 0, b: hits[0].at, v: fwd(u.facing).multiplyScalar(step / Math.max(0.08, hits[0].at)) }; }
  sim.startAct(u, { id, anim, dur, move: 0, face: target, light: false, evs, lunge });
}

/** throw something in an arc to a point */
function lob(sim: Sim, u: Unit, kind: 'pan' | 'keg' | 'thrown', to: THREE.Vector3, o: { dmg: number; r: number; knock: number; lift?: number; status?: StatusId; statusDur?: number; fire?: number; explode?: boolean; skill: string; arc?: number }) {
  const from = V(u.pos.x, u.pos.y + u.height * 0.85, u.pos.z).addScaledVector(fwd(u.facing), 0.4);
  const d = flat(from, to); const region = sim.arena.regionAt(to.x, to.z); const land = to.clone(); land.y = sim.arena.heightAt(region, to.x, to.z);
  sim.projectile(kind, u, from, land, { dur: 0.4 + d / 16, arc: o.arc ?? 1.2 + d * 0.18, dmg: o.dmg, knock: o.knock, skill: o.skill, onLand: (p) => {
    if (o.explode) { sim.explode(p.pos, o.r, o.dmg, o.knock, u, kind === 'keg' ? 'keg' : 'blast', { fire: o.fire, lift: o.lift }); return; }
    for (const e of sim.inCircle(p.pos.x, p.pos.z, o.r, u.team === 0 ? 1 : 0, [])) sim.hit(u, e, { dmg: o.dmg, knock: o.knock, lift: o.lift ?? 1, dir: dirTo(p.pos, e.pos), kind: kind === 'pan' ? 'fire' : 'blunt', status: o.status, statusDur: o.statusDur, skill: o.skill });
    if (o.fire) sim.ignite(p.pos.x, p.pos.z, region, 0.7);
    sim.emit({ type: 'skill_fire', u, id: o.skill, pos: p.pos.clone() });
  } });
}

/** move along a line hitting everything in the way once */
function rush(sim: Sim, u: Unit, id: string, anim: string, to: THREE.Vector3, o: { speed: number; width: number; dmg: number; knock: number; lift?: number; stagger?: number; status?: StatusId; statusDur?: number; side?: boolean; iframes?: boolean; water?: boolean; windup?: number }) {
  const from = u.pos.clone(); const len = Math.max(1.5, flat(from, to)); const dir = dirTo(from, to); const dur = len / o.speed; const w0 = o.windup ?? 0.12;
  const hit = new Set<number>();
  sim.startAct(u, { id, anim, dur: w0 + dur + 0.25, move: 0, face: to, light: false,
    lunge: { a: w0, b: w0 + dur, v: dir.clone().multiplyScalar(o.speed) },
    evs: Array.from({ length: Math.ceil(dur / 0.05) + 1 }, (_, i) => ({ at: w0 + i * 0.05, fn: () => {
      if (o.iframes) u.iframes = Math.max(u.iframes, 0.12);
      if (o.water) sim.extinguish(u.pos.x, u.pos.z, 1.2);
      for (const e of sim.inCircle(u.pos.x, u.pos.z, o.width, u.team === 0 ? 1 : 0, [])) {
        if (hit.has(e.id)) continue; hit.add(e.id);
        let kd = dir.clone();
        if (o.side) { const s = Math.sign((e.pos.x - u.pos.x) * dir.z - (e.pos.z - u.pos.z) * dir.x) || 1; kd = V(dir.z * s, 0, -dir.x * s).multiplyScalar(0.8).addScaledVector(dir, 0.6).normalize(); }
        sim.hit(u, e, { dmg: o.dmg, knock: o.knock, lift: o.lift ?? 1, dir: kd, kind: o.water ? 'water' : 'blunt', heavy: true, stagger: o.stagger, status: o.status, statusDur: o.statusDur, skill: id });
      }
    } })) });
}

const SK: Record<string, SkillFn> = {
  // -------------------------------------------------------------------------------- captain
  cutlass_flurry(sim, u, t, p, pw) {
    const T = u.wclass === 'knives' || u.wclass === 'fists' ? [0.084, 0.284, 0.484, 0.684, 0.98] : [0.151, 0.549, 1.025];
    const dur = u.wclass === 'knives' || u.wclass === 'fists' ? 1.36 : 1.397;
    const hits = T.map((at, i) => ({ at, sw: i === T.length - 1 ? { reach: 1.8, arc: 2.2, heavy: true, knock: 10, lift: 3.4, mul: 0 } : { reach: 1.7, arc: 2.0, knock: 2.2, mul: 0 }, o: { dmg: pw * (i === T.length - 1 ? 1.3 : 0.8) } }));
    chain(sim, u, 'cutlass_flurry', 'flurry', dur, hits, t, 4.5);
  },
  flintlock_snap(sim, u, t, p, pw) {
    sim.startAct(u, { id: 'flintlock_snap', anim: 'shoot', dur: 0.75, move: 0, face: t ?? p, light: false, evs: [{ at: 0.11, fn: () => {
      const from = V(u.pos.x, u.pos.y + u.height * 0.72, u.pos.z).addScaledVector(fwd(u.facing), 0.5);
      const aim = t && t.alive ? V(t.pos.x, t.pos.y + t.height * 0.55, t.pos.z) : p.clone().setY(p.y + 1);
      const to = from.clone().addScaledVector(V().subVectors(aim, from).normalize(), 20);
      const pr = sim.projectile('bullet', u, from, to, { speed: 80, dmg: pw, knock: 3, radius: 0.22, skill: 'flintlock_snap' });
      pr.status = 'daze'; pr.statusDur = 1.5;
      sim.emit({ type: 'shot', u, from, to, proj: pr, kind: 'pistol' });
    } }] });
  },
  rally_cry(sim, u, t, p, pw, radius) {
    sim.startAct(u, { id: 'rally_cry', anim: 'rally', speed: 1.6, dur: 1.1, move: 0.3, light: false, evs: [{ at: 0.35, fn: () => {
      for (const a of sim.inCircle(u.pos.x, u.pos.z, radius, u.team, [])) {
        sim.addStatus(a, 'rally', 8); a.status.fear = 0; a.morale = Math.min(100, a.morale + 30); sim.heal(a, a.maxHp * 0.1, u);
      }
      sim.emit({ type: 'skill_fire', u, id: 'rally_cry', pos: u.pos.clone() });
    } }] });
  },
  powder_keg(sim, u, t, p, pw, radius, range) {
    const to = clampTo(u.pos, p, range);
    const tel = sim.telegraph('circle', to, 0, { r: radius, dur: 0.95, team: u.team, owner: u, kind: 'ally' });
    sim.startAct(u, { id: 'powder_keg', anim: 'throw', dur: 0.62, move: 0, face: to, light: false, evs: [{ at: 0.31, fn: () => lob(sim, u, 'keg', to, { dmg: pw, r: radius, knock: 10, lift: 4.5, explode: true, fire: 5, skill: 'powder_keg' }) }], onEnd: () => {} });
    void tel;
  },
  anchor_drop(sim, u, t, p, pw, radius, range) {
    const to = clampTo(u.pos, p, range); const region = sim.arena.regionAt(to.x, to.z); to.y = sim.arena.heightAt(region, to.x, to.z);
    sim.telegraph('circle', to, 0, { r: radius, dur: 1.15, team: u.team, owner: u, kind: 'danger' });
    sim.startAct(u, { id: 'anchor_drop', anim: 'point', speed: 1.8, dur: 0.85, move: 0, face: to, light: false });
    sim.projectile('anchor', u, to.clone().setY(to.y + 16), to, { dur: 1.15, dmg: pw, skill: 'anchor_drop', onLand: () => {
      sim.explode(to, radius, pw, 9, u, 'anchor', { lift: 5.5, friendly: false });
      for (const e of sim.inCircle(to.x, to.z, radius, u.team === 0 ? 1 : 0, [])) sim.addStatus(e, 'stun', 1.2);
      const s = sim.arena.shipOf(region); if (s) s.holes.push({ x: to.x - s.x, z: to.z - s.z, r: 0.75 });
      sim.emit({ type: 'skill_fire', u, id: 'anchor_drop', pos: to.clone() });
    } });
  },
  riptide_step(sim, u, t, p, pw, radius, range) {
    const to = clampTo(u.pos, p, range);
    rush(sim, u, 'riptide_step', 'dash', to, { speed: 22, width: 1.3, dmg: pw, knock: 7, lift: 1.6, status: 'soak', statusDur: 6, side: true, iframes: true, water: true, windup: 0.1 });
    sim.emit({ type: 'skill_fire', u, id: 'riptide_step', pos: to.clone() });
  },
  boarding_hook(sim, u, t, p, pw, radius, range) {
    sim.startAct(u, { id: 'boarding_hook', anim: 'throw', dur: 0.62, move: 0, face: t ?? p, light: false, evs: [{ at: 0.3, fn: () => {
      const from = V(u.pos.x, u.pos.y + u.height * 0.8, u.pos.z);
      const aim = t && t.alive ? V(t.pos.x, t.pos.y + t.height * 0.5, t.pos.z) : p.clone().setY(p.y + 1);
      const to = from.clone().addScaledVector(V().subVectors(aim, from).normalize(), range + 1);
      sim.projectile('hook', u, from, to, { speed: 34, dmg: pw, skill: 'boarding_hook', radius: 0.35, onLand: (pr) => {
        const e = sim.units.find((x) => x.alive && x.team !== u.team && x.pos.distanceTo(pr.pos) < 0.6) ?? (t && t.alive && t.pos.distanceTo(pr.pos) < 1.5 ? t : null);
        if (!e) return;
        sim.hit(u, e, { dmg: pw, noReact: true, kind: 'blunt', skill: 'boarding_hook', blockable: false });
        if (!e.alive && e.state !== 'dead') return;
        // yank: across a rail (another ship) it ends in the sea between the hulls
        let dest: THREE.Vector3;
        if (e.region !== u.region && sim.arena.ships.length > 1 && e.region >= 0 && u.region >= 0) dest = V((e.pos.x + u.pos.x) / 2, 0, (e.pos.z + u.pos.z) / 2);
        else dest = u.pos.clone().addScaledVector(dirTo(u.pos, e.pos), 1.3);
        const T = 0.55; const v = V((dest.x - e.pos.x) / T, 0, (dest.z - e.pos.z) / T);
        const sp = v.length(); sim.launch(e, v.clone().normalize(), sp, 5.2 + (e.region !== u.region ? 1.5 : 0), true);
        sim.emit({ type: 'skill_fire', u, id: 'boarding_hook', pos: e.pos.clone() });
      } });
    } }] });
  },
  crowns_due(sim, u, t, p, pw) {
    chain(sim, u, 'crowns_due', 'attack_heavy', 1.15, [{ at: 0.62, sw: { reach: 1.9, arc: 1.6, heavy: true, knock: 9, lift: 3.5, mul: 0, multi: 1 }, o: { dmg: pw, execute: 0.25, blockable: false, unparryable: true } }], t, 4);
    if (u.act) { u.act.speed = 0.62; const a = u.act; a.evs.unshift({ at: 0.42, fn: () => sim.emit({ type: 'skill_fire', u, id: 'crowns_due', pos: u.pos.clone() }) }); }
  },
  // -------------------------------------------------------------------------------- crew signatures
  hot_pan_volley(sim, u, t, p, pw, radius, range) {
    const c = clampTo(u.pos, p, range);
    const pts = [0, 1, 2].map((i) => { const a = (i / 3) * Math.PI * 2 + sim.rng.next(); const r = i === 0 ? 0 : radius * 0.6; return V(c.x + Math.sin(a) * r, c.y, c.z + Math.cos(a) * r); });
    sim.startAct(u, { id: 'hot_pan_volley', anim: 'throw', speed: 1.4, dur: 0.95, move: 0, face: c, light: false,
      evs: pts.map((q, i) => ({ at: 0.22 + i * 0.2, fn: () => lob(sim, u, 'pan', q, { dmg: pw, r: 1.3, knock: 3, status: 'burn', statusDur: 3, skill: 'hot_pan_volley', arc: 2.2 }) })) });
  },
  mast_sweep(sim, u, t, p, pw, radius, range) {
    const dir = yaw(u.pos, p);
    sim.telegraph('cone', u.pos, dir, { r: range, angle: 2.6, dur: 0.5, team: u.team, owner: u, follow: u, kind: 'ally' });
    sim.startAct(u, { id: 'mast_sweep', anim: 'sweep', dur: 0.95, move: 0, face: p, light: false, evs: [{ at: 0.494, fn: () => {
      sim.emit({ type: 'swing', u, heavy: true });
      for (const e of sim.inCircle(u.pos.x, u.pos.z, range, u.team === 0 ? 1 : 0, [])) {
        const a = Math.abs(angDiff(yaw(u.pos, e.pos), u.facing)); if (a > 1.3) continue;
        sim.hit(u, e, { dmg: pw, knock: 13, lift: 4.2, dir: dirTo(u.pos, e.pos), kind: 'heavy', heavy: true, skill: 'mast_sweep', blockable: false });
      }
      for (const pr of sim.props) if (pr.alive && !pr.carriedBy && flat(pr.pos, u.pos) < range && Math.abs(angDiff(yaw(u.pos, pr.pos), u.facing)) < 1.3) sim.damageProp(pr, 60, u, dirTo(u.pos, pr.pos));
      sim.emit({ type: 'skill_fire', u, id: 'mast_sweep', pos: u.pos.clone() });
    } }] });
  },
  tideshot(sim, u, t, p, pw, radius, range) {
    sim.startAct(u, { id: 'tideshot', anim: 'shoot', dur: 0.6, move: 0, face: t ?? p, light: false, evs: [{ at: 0.24, fn: () => {
      const from = V(u.pos.x, u.pos.y + u.height * 0.7, u.pos.z);
      const aim = t && t.alive ? V(t.pos.x, t.pos.y + t.height * 0.5, t.pos.z) : p.clone().setY(p.y + 1);
      const to = from.clone().addScaledVector(V().subVectors(aim, from).normalize(), range);
      const pr = sim.projectile('water', u, from, to, { speed: 42, dmg: pw, knock: 2, pierce: true, radius: 0.5, status: 'soak', statusDur: 6, skill: 'tideshot', onLand: (q) => {
        // pull the last one hit
        let last: Unit | null = null; for (const id of q.hit) { const e = sim.units.find((x) => x.id === id); if (e && e.alive) last = e; }
        if (last) { const d = Math.max(0, flat(last.pos, u.pos) - 1.6); const T = 0.45; sim.launch(last, dirTo(last.pos, u.pos), d / T, 2.8, false); }
      } });
      const steps = Math.ceil(range / 1.5); for (let i = 1; i <= steps; i++) { const q = from.clone().lerp(to, i / steps); sim.extinguish(q.x, q.z, 0.9); }
      sim.emit({ type: 'shot', u, from, to, proj: pr, kind: 'water' });
    } }] });
  },
  tusk_rush(sim, u, t, p, pw, radius, range) {
    const to = clampTo(u.pos, p, range);
    sim.telegraph('line', u.pos, yaw(u.pos, to), { len: flat(u.pos, to), w: 1.6, dur: 0.3, team: u.team, owner: u, kind: 'ally' });
    rush(sim, u, 'tusk_rush', 'charge', to, { speed: 15, width: 1.25, dmg: pw, knock: 6.5, lift: 1.8, stagger: 1.2, side: true, windup: 0.3 });
  },
  updraft(sim, u, t, p, pw, radius, range) {
    const to = clampTo(u.pos, p, range); const from = u.pos.clone();
    sim.startAct(u, { id: 'updraft', anim: 'leap', dur: 0.95, move: 0, face: to, light: false, evs: [
      { at: 0.27, fn: () => { u.iframes = 0.6; u.vel.set(0, 0, 0); } },
      { at: 0.72, fn: () => {
        const region = sim.arena.regionAt(to.x, to.z); if (region >= 0 || !sim.arena.hasSea) { u.region = region >= 0 ? region : u.region; u.pos.set(to.x, sim.arena.heightAt(u.region, to.x, to.z), to.z); }
        for (const e of sim.inCircle(u.pos.x, u.pos.z, radius, u.team === 0 ? 1 : 0, [])) sim.hit(u, e, { dmg: pw, knock: 6, lift: 2.5, dir: dirTo(u.pos, e.pos), kind: 'knives', heavy: true, skill: 'updraft' });
        for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28 + sim.rng.next(); const r = radius * (0.4 + sim.rng.next() * 0.6); const q = V(to.x + Math.sin(a) * r, 0, to.z + Math.cos(a) * r); q.y = sim.arena.heightAt(sim.arena.regionAt(q.x, q.z), q.x, q.z);
          sim.projectile('knife', u, q.clone().setY(q.y + 7), q, { dur: 0.25 + i * 0.05, dmg: pw * 0.2, skill: 'updraft', onLand: (pr) => { for (const e of sim.inCircle(pr.pos.x, pr.pos.z, 0.9, u.team === 0 ? 1 : 0, [])) sim.hit(u, e, { dmg: pw * 0.2, kind: 'knives', noReact: false, knock: 1.5, skill: 'updraft' }); } }); }
        sim.emit({ type: 'skill_fire', u, id: 'updraft', pos: u.pos.clone() });
      } },
    ], lunge: { a: 0.27, b: 0.72, v: V((to.x - from.x) / 0.45, 0, (to.z - from.z) / 0.45) } });
  },
  patch_protocol(sim, u, t, p, pw) {
    const ally = t && t.team === u.team && t.alive ? t : u;
    sim.startAct(u, { id: 'patch_protocol', anim: 'repair', dur: 1.0, move: 0, face: ally === u ? null : ally, light: false, evs: [{ at: 0.6, fn: () => {
      if (!ally.alive) return;
      sim.heal(ally, ally.race === 'cogborn' ? ally.maxHp : pw, u);
      ally.status.burn = 0; ally.status.bleed = 0; ally.status.fear = 0;
      sim.emit({ type: 'skill_fire', u, id: 'patch_protocol', pos: ally.pos.clone() });
    } }] });
  },
  pickpocket_flurry(sim, u, t, p, pw) {
    const T = [0.084, 0.284, 0.484, 0.684, 0.98];
    chain(sim, u, 'pickpocket_flurry', 'flurry', 1.36, T.map((at) => ({ at, sw: { reach: 1.4, arc: 1.6, knock: 1.2, mul: 0, multi: 1 }, o: { dmg: pw, status: 'daze' as StatusId, statusDur: 2 } })), t, 3);
    if (u.act) for (const e of u.act.evs) { const f0 = e.fn; e.fn = (uu) => { f0(uu); const tg = t && t.alive && flat(t.pos, u.pos) < 2.6 ? t : null; if (tg) { const g = 2 + sim.rng.int(0, 4); sim.loot.gold += g; sim.emit({ type: 'steal', u, from: tg, gold: g }); } }; }
  },
  long_shot(sim, u, t, p, pw, radius, range) {
    const tel = sim.telegraph('line', u.pos, yaw(u.pos, t ? t.pos : p), { len: range, w: 0.25, dur: 1.0, team: u.team, owner: u, follow: u, kind: 'aim' });
    sim.startAct(u, { id: 'long_shot', anim: 'aim', dur: 1.75, move: 0, face: t ?? p, light: false, tel: tel.id, evs: [
      { at: 1.0, fn: () => {
        sim.endTel(tel, true); sim.emit({ type: 'act', u, anim: 'shoot', speed: 1, id: 'long_shot_fire' });
        const from = V(u.pos.x, u.pos.y + u.height * 0.72, u.pos.z).addScaledVector(fwd(u.facing), 0.6);
        const aim = t && t.alive ? V(t.pos.x, t.pos.y + t.height * 0.55, t.pos.z) : p.clone().setY(p.y + 1);
        const to = from.clone().addScaledVector(V().subVectors(aim, from).normalize(), range + 2);
        const pr = sim.projectile('bullet', u, from, to, { speed: 120, dmg: pw, knock: 6, radius: 0.25, skill: 'long_shot' });
        sim.emit({ type: 'shot', u, from, to, proj: pr, kind: 'long' });
      } },
    ] });
  },
  // -------------------------------------------------------------------------------- companions
  big_belch(sim, u, t, p, pw, radius, range) {
    const to = clampTo(u.pos, p, range); to.y = sim.arena.heightAt(sim.arena.regionAt(to.x, to.z), to.x, to.z);
    const tel = sim.telegraph('circle', to, 0, { r: radius, dur: 1.9, team: u.team, owner: u, kind: 'ally' });
    sim.startAct(u, { id: 'big_belch', anim: 'belch_charge', dur: 1.55, move: 0, face: to, light: false, evs: [
      { at: 0.9, fn: () => sim.emit({ type: 'act', u, anim: 'belch', speed: 1, id: 'big_belch_release' }) },
      { at: 1.0, fn: () => {
        const from = V(u.pos.x, u.pos.y + u.height * 0.75, u.pos.z).addScaledVector(fwd(u.facing), u.radius + 0.3);
        sim.projectile('belch', u, from, to, { speed: 18, dmg: pw, skill: 'big_belch', external: 5, onLand: (q) => {
          for (const e of sim.inCircle(q.pos.x, q.pos.z, 1.7, u.team === 0 ? 1 : 0, [])) sim.hit(u, e, { dmg: pw, knock: 5, lift: 2.4, dir: dirTo(q.pos, e.pos), kind: 'fire', status: 'burn', statusDur: 3, skill: 'big_belch', blockable: false });
          for (const pr of sim.props) if (pr.alive && !pr.carriedBy && flat(pr.pos, q.pos) < 1.4) sim.damageProp(pr, 30, u, dirTo(q.pos, pr.pos));
          if (sim.rng.chance(0.6)) sim.ignite(q.pos.x, q.pos.z, sim.arena.regionAt(q.pos.x, q.pos.z), 0.8);
          sim.emit({ type: 'skill_fire', u, id: 'big_belch', pos: q.pos.clone() });
        } });
        sim.endTel(tel, true);
      } },
    ] });
  },
  snip_scout(sim, u, t, p, pw) { chain(sim, u, 'snip_scout', 'special', 0.7, [{ at: 0.35, sw: { reach: 1.4, arc: 1.4, mul: 0, knock: 1, multi: 1 }, o: { dmg: pw, status: 'slow', statusDur: 4 } }], t, 6); },
  bellows_blast(sim, u, t, p, pw, radius, range) {
    sim.startAct(u, { id: 'bellows_blast', anim: 'special', dur: 1.0, move: 0, face: p, light: false, evs: [{ at: 0.55, fn: () => {
      for (const e of sim.inCircle(u.pos.x, u.pos.z, range, u.team === 0 ? 1 : 0, [])) if (Math.abs(angDiff(yaw(u.pos, e.pos), u.facing)) < 0.6) sim.hit(u, e, { dmg: pw, knock: 12, lift: 2.4, dir: dirTo(u.pos, e.pos), kind: 'wind', heavy: true, skill: 'bellows_blast' });
      for (let i = 1; i <= 4; i++) { const q = u.pos.clone().addScaledVector(fwd(u.facing), (range * i) / 4); sim.extinguish(q.x, q.z, 1 + i * 0.3); }
      sim.emit({ type: 'skill_fire', u, id: 'bellows_blast', pos: u.pos.clone() });
    } }] });
  },
  lantern_flash(sim, u, t, p, pw, radius) {
    sim.startAct(u, { id: 'lantern_flash', anim: 'special', dur: 0.9, move: 0, light: false, evs: [{ at: 0.45, fn: () => {
      for (const e of sim.inCircle(u.pos.x, u.pos.z, radius, u.team === 0 ? 1 : 0, [])) sim.addStatus(e, 'blind', 3);
      sim.emit({ type: 'skill_fire', u, id: 'lantern_flash', pos: u.pos.clone() });
    } }] });
  },
  barnacle_bash(sim, u, t, p, pw) { chain(sim, u, 'barnacle_bash', 'special', 0.9, [{ at: 0.45, sw: { reach: 1.6, arc: 1.4, mul: 0, knock: 9, lift: 3, heavy: true, multi: 2 }, o: { dmg: pw, status: 'armorBreak', statusDur: 6 } }], t, 5); },
  gull_dive(sim, u, t, p, pw, radius, range) {
    const to = clampTo(u.pos, t ? t.pos : p, range);
    rush(sim, u, 'gull_dive', 'special', to, { speed: 18, width: 1.1, dmg: pw, knock: 3, lift: 1.2, iframes: true, windup: 0.2 });
    if (t) { const a = u.act; if (a) { const f0 = a.onEnd; a.onEnd = (uu, i) => { f0?.(uu, i); if (!i && t.carrying) sim.dropCarry(t); const g = 3 + sim.rng.int(0, 6); sim.loot.gold += g; sim.emit({ type: 'steal', u, from: t, gold: g }); }; } }
  },
};

function clampTo(from: THREE.Vector3, p: THREE.Vector3, range: number) { const d = flat(from, p); if (d <= range) return p.clone(); return V(from.x + ((p.x - from.x) / d) * range, p.y, from.z + ((p.z - from.z) / d) * range); }
function angDiff(a: number, b: number) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }

// ================================================================================================ foe specials
/** start a foe special on `target` (generic: shape + telegraph from FOE_SKILLS data) */
export function foeSkill(sim: Sim, u: Unit, id: string, target: Unit | null): boolean {
  const S: FoeSkillDef = FOE_SKILLS[id]; if (!S || !canAct(u) || (u.cds[id] ?? 0) > 0) return false;
  if (u.carrying) sim.dropCarry(u);
  u.cds[id] = S.cooldown; u.skillT = sim.t;
  const tp = target ? target.pos.clone() : u.pos.clone().addScaledVector(fwd(u.facing), 3);
  if (S.shape !== 'self' && !(S.shape === 'circle' && S.at === 'self')) u.facing = yaw(u.pos, tp);
  const dir = u.facing; const team = u.team;
  const dmg = (u.dmg * S.power);
  const status = (S.status === 'armor_break' ? 'armorBreak' : S.status) as StatusId | 'steal' | undefined;
  // telegraph
  let tel: number | undefined;
  const W = S.windup;
  if (S.shape === 'circle') tel = sim.telegraph('circle', S.at === 'target' ? tp : u.pos, 0, { r: S.radius ?? 2.5, dur: W, team, owner: u, follow: S.at === 'target' ? null : u }).id;
  else if (S.shape === 'cone') tel = sim.telegraph('cone', u.pos, dir, { r: S.range, angle: S.angle ?? 1.2, dur: W, team, owner: u, follow: u }).id;
  else if (S.shape === 'line') tel = sim.telegraph('line', u.pos, dir, { len: S.range, w: S.width ?? 1.4, dur: W, team, owner: u }).id;
  else if (S.shape === 'shot') tel = sim.telegraph('line', u.pos, dir, { len: S.range, w: 0.22, dur: W, team, owner: u, follow: u, kind: 'aim' }).id;
  else if (S.shape === 'self' && S.radius) tel = sim.telegraph('ring', u.pos, 0, { r: S.radius, dur: W, team, owner: u, follow: u, kind: 'ally' }).id;
  sim.emit({ type: 'skill', u, id, target, point: tp });
  const hits = S.hits ?? 1;
  const strikeDur = S.strikeAnim === 'flurry' ? 1.2 : S.dash ? Math.max(0.35, S.range / 16) : 0.45;
  const apply = (k: number) => {
    const enemies = sim.inCircle(u.pos.x, u.pos.z, Math.max(S.range, S.radius ?? 0) + 2, team === 0 ? 1 : 0, []);
    const blockable = !!S.blockable;
    const hitOne = (e: Unit, kd: THREE.Vector3) => {
      const st = status === 'steal' ? undefined : status;
      sim.hit(u, e, { dmg: dmg / (hits > 1 ? Math.max(1, hits * 0.6) : 1), knock: k === hits - 1 ? S.knock ?? 3 : 1.6, lift: k === hits - 1 ? S.lift ?? 0 : 0, dir: kd, kind: id === 'tidefist' ? 'water' : 'heavy', heavy: k === hits - 1 && (S.knock ?? 0) >= 6, blockable, status: st, statusDur: S.statusDur, skill: id });
      if (status === 'steal') { if (e.carrying) sim.dropCarry(e); sim.emit({ type: 'steal', u, from: e, gold: 0 }); }
    };
    if (S.shape === 'circle') { const c = S.at === 'target' ? tp : u.pos; for (const e of enemies) if (flat(e.pos, c) < (S.radius ?? 2.5) + e.radius) hitOne(e, dirTo(c, e.pos)); }
    else if (S.shape === 'cone') { for (const e of enemies) if (flat(e.pos, u.pos) < S.range + e.radius && Math.abs(angDiff(yaw(u.pos, e.pos), dir)) < (S.angle ?? 1.2) / 2 + 0.1) hitOne(e, dirTo(u.pos, e.pos)); }
    else if (S.shape === 'shot') {
      const from = V(u.pos.x, u.pos.y + u.height * 0.72, u.pos.z); const aim = target && target.alive ? V(target.pos.x, target.pos.y + target.height * 0.55, target.pos.z) : tp.clone().setY(tp.y + 1);
      const to = from.clone().addScaledVector(V().subVectors(aim, from).normalize(), S.range + 2);
      const pr = sim.projectile('bullet', u, from, to, { speed: 85, dmg, knock: S.knock ?? 3, radius: 0.25, skill: id }); sim.emit({ type: 'shot', u, from, to, proj: pr, kind: 'long' });
    } else if (S.shape === 'self') {
      if (id === 'rally_foes') for (const a of sim.inCircle(u.pos.x, u.pos.z, S.radius ?? 8, team, [])) { sim.addStatus(a, 'rally', 8); a.morale = Math.min(100, a.morale + 25); }
    }
    sim.emit({ type: 'skill_fire', u, id, pos: (S.shape === 'circle' && S.at === 'target' ? tp : u.pos).clone() });
  };
  const evs: { at: number; fn: (u: Unit) => void }[] = [];
  evs.push({ at: W, fn: () => { if (tel) sim.endTel(tel, true); sim.emit({ type: 'act', u, anim: S.strikeAnim ?? 'attack_heavy', speed: 1, id: id + '_strike' }); } });
  if (S.shape === 'line' && S.dash) {
    // charge along the telegraphed line, hitting once each
    const hitSet = new Set<number>(); const sp = S.range / strikeDur;
    for (let i = 0; i <= Math.ceil(strikeDur / 0.05); i++) evs.push({ at: W + i * 0.05, fn: () => {
      for (const e of sim.inCircle(u.pos.x, u.pos.z, (S.width ?? 1.4) * 0.75, team === 0 ? 1 : 0, [])) { if (hitSet.has(e.id)) continue; hitSet.add(e.id); const s = Math.sign((e.pos.x - u.pos.x) * Math.cos(dir) - (e.pos.z - u.pos.z) * Math.sin(dir)) || 1; const kd = fwd(dir).multiplyScalar(0.7).add(V(Math.cos(dir) * s * 0.5, 0, -Math.sin(dir) * s * 0.5)).normalize();
        sim.hit(u, e, { dmg, knock: S.knock ?? 6, lift: S.lift ?? 2, dir: kd, kind: 'heavy', heavy: true, blockable: !!S.blockable, status: status === 'steal' ? undefined : status, statusDur: S.statusDur, skill: id });
        if (status === 'steal') { if (e.carrying) sim.dropCarry(e); const g = 3 + sim.rng.int(0, 5); sim.emit({ type: 'steal', u, from: e, gold: g }); }
      }
    } });
    sim.startAct(u, { id, anim: S.anim, dur: W + strikeDur + S.recover, move: 0, face: null, light: false, tel, evs, lunge: { a: W, b: W + strikeDur, v: fwd(dir).multiplyScalar(sp) } });
  } else {
    const per = hits > 1 ? strikeDur / hits : 0;
    for (let k = 0; k < hits; k++) evs.push({ at: W + (hits > 1 ? 0.12 + per * k : 0.18), fn: () => apply(k) });
    sim.startAct(u, { id, anim: S.anim, dur: W + (hits > 1 ? strikeDur : 0.3) + S.recover, move: 0, face: S.shape === 'shot' ? target : null, light: false, tel, evs });
  }
  return true;
}

/** per-tick extras (none yet: every skill lives on its action timeline / projectiles) */
export function tickSkills(_sim: Sim, _h: number) { /* reserved */ }
void _a; void _b;
