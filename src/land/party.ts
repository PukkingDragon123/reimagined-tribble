// The landing party: the captain (WASD / left stick, Shift / LS sprint, LMB click-to-walk) and everyone aboard
// following on the captain's breadcrumb trail (crew in order, Dumpling waddling at the back), idling, chatting.
import * as THREE from 'three';
import { G } from '../core/state';
import { input } from '../core/input';
import { audio } from '../core/audio';
import { uiBlocked } from '../ui';
import { PARTY_BARKS } from '../data/town';
import { CREW_POOL } from '../data/crew';
import { Actor } from './actor';
import type { LandCtx } from './ctx';

const _m = new THREE.Vector3(), _g = new THREE.Vector3(), _t = new THREE.Vector3();
const WALK = 4.1, SPRINT = 6.6;

export interface Follower { actor: Actor; id: string; kind: 'crew' | 'companion'; slot: number; idleT: number; emote: number }

export class Party {
  captain!: Actor;
  followers: Follower[] = [];
  /** captain breadcrumbs, newest first, ~0.4 m apart */
  private trail: THREE.Vector3[] = [];
  private stillT = 0; private barkT = 12; private clickGoal: THREE.Vector3 | null = null; onClickArrive: (() => void) | null = null;
  constructor(private ctx: LandCtx) {}

  spawn(at: THREE.Vector3, yaw: number) {
    this.captain?.dispose();
    this.captain = new Actor({ look: G.captain.look, personality: 'proud', detail: 2, name: G.captain.name, weapon: G.captain.look.weapon });
    this.captain.char?.sheathe?.(true);
    this.ctx.scene.add(this.captain.root);
    this.captain.place(at, yaw); this.captain.pos.y = this.ctx.world.standY(at.x, at.z);
    this.captain.stepCb = (a) => this.step(a, 0.32);
    this.trail.length = 0; for (let i = 0; i < 40; i++) this.trail.push(at.clone().add(_t.set(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(i * 0.4)));
    this.sync(true);
  }
  /** match followers to the run (hired / lost crew, companions); from = where a newcomer starts (id -> point) */
  sync(snap = false, from?: Record<string, THREE.Vector3>) {
    const want: { id: string; kind: 'crew' | 'companion' }[] = [
      ...G.crew.filter((c) => !c.dead).map((c) => ({ id: c.id, kind: 'crew' as const })),
      ...G.companions.filter((a) => a.tamed && a.role === 'companion' && a.hp > 0).map((a) => ({ id: a.uid, kind: 'companion' as const })),
    ];
    for (const f of [...this.followers]) if (!want.some((w) => w.id === f.id)) { f.actor.dispose(); this.followers.splice(this.followers.indexOf(f), 1); }
    for (const w of want) {
      if (this.followers.some((f) => f.id === w.id)) continue;
      let a: Actor;
      if (w.kind === 'crew') { const c = G.crew.find((x) => x.id === w.id)!; const pers = CREW_PERS[c.id] ?? ''; a = new Actor({ look: c.look, personality: pers, detail: 1, name: c.name, weapon: c.look.weapon }); a.char?.sheathe?.(true); }
      else { const an = G.companions.find((x) => x.uid === w.id)!; a = new Actor({ creature: an.def, name: an.name }); }
      a.stepCb = (x) => this.step(x, 0.12);
      this.ctx.scene.add(a.root);
      const slot = this.followers.length;
      const p = this.trailAt(1.6 + slot * 1.35, _t); const q = from?.[w.id]?.clone() ?? (snap ? this.ctx.world.freeSpot(p.x, p.z, a.radius, 3) : p.clone());
      a.place(q, this.captain.facing); a.pos.y = this.ctx.world.standY(a.pos.x, a.pos.z);
      this.followers.push({ actor: a, id: w.id, kind: w.kind, slot, idleT: 0, emote: 4 + Math.random() * 6 });
    }
    // companions waddle at the back
    this.followers.sort((a, b) => (a.kind === b.kind ? a.slot - b.slot : a.kind === 'crew' ? -1 : 1)).forEach((f, i) => (f.slot = i));
  }
  rebuildCaptain() { const p = this.captain.pos.clone(), y = this.captain.facing; this.captain.dispose(); this.captain = null as unknown as Actor; this.spawnCaptainOnly(p, y); }
  private spawnCaptainOnly(p: THREE.Vector3, yaw: number) {
    this.captain = new Actor({ look: G.captain.look, personality: 'proud', detail: 2, name: G.captain.name, weapon: G.captain.look.weapon });
    this.captain.char?.sheathe?.(true); this.ctx.scene.add(this.captain.root); this.captain.place(p, yaw); this.captain.stepCb = (a) => this.step(a, 0.32);
  }
  all(): Actor[] { return [this.captain, ...this.followers.map((f) => f.actor)]; }
  /** move everyone to a spot (after a rest / fight), followers fanned out behind */
  teleport(p: THREE.Vector3, yaw: number) {
    this.captain.place(p, yaw); this.captain.pos.y = this.ctx.world.standY(p.x, p.z);
    this.trail.length = 0; for (let i = 0; i < 40; i++) this.trail.push(p.clone().add(_t.set(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(i * 0.4)));
    for (const f of this.followers) { const q = this.trailAt(1.6 + f.slot * 1.35, _t); const s = this.ctx.world.freeSpot(q.x, q.z, f.actor.radius, 3); f.actor.place(s, yaw); f.actor.pos.y = this.ctx.world.standY(s.x, s.z); }
  }
  private trailAt(dist: number, out: THREE.Vector3) {
    let acc = 0; const T = this.trail;
    for (let i = 1; i < T.length; i++) { const d = T[i - 1].distanceTo(T[i]); if (acc + d >= dist) return out.lerpVectors(T[i - 1], T[i], (dist - acc) / Math.max(1e-4, d)); acc += d; }
    return out.copy(T[T.length - 1] ?? this.captain.pos);
  }
  /** click-to-walk target (KBM): path along the nav grid */
  walkTo(p: THREE.Vector3, onArrive: (() => void) | null = null) {
    const nav = this.ctx.world.island.navGrid; const path = nav ? nav.path(this.captain.pos, p) : [p.clone()];
    if (!path.length) path.push(p.clone());
    path[path.length - 1] = p.clone();
    this.captain.speed = WALK; this.captain.walk(path, () => { this.clickGoal = null; const f = this.onClickArrive; this.onClickArrive = null; f?.(); });
    this.clickGoal = p.clone(); this.onClickArrive = onArrive;
  }

  update(dt: number, live: boolean) {
    const ctx = this.ctx, cap = this.captain, world = ctx.world;
    // ---- captain
    let mx = 0, mz = 0; let sprint = false;
    if (live && !uiBlocked()) {
      const a = input.axis2('move');
      if (Math.abs(a.x) + Math.abs(a.y) > 0.08) { ctx.cam.moveDir(a.x, a.y, _m); sprint = input.down('sprint'); const k = (sprint ? SPRINT : WALK) * Math.min(1, Math.hypot(a.x, a.y) * 1.15); mx = _m.x * k; mz = _m.z * k; if (cap.moving) { cap.stopWalk(); this.clickGoal = null; this.onClickArrive = null; } }
    } else if (!live && cap.moving && ctx.busy) { cap.stopWalk(); this.clickGoal = null; }
    if (cap.moving) cap.update(dt, world); else cap.drive(dt, world, mx, mz, undefined, sprint ? 9 : 10);
    // breadcrumbs
    if (cap.pos.distanceTo(this.trail[0]) > 0.4) { const last = this.trail.pop()!; last.copy(cap.pos); this.trail.unshift(last); }
    const capSp = Math.hypot(cap.vel.x, cap.vel.z);
    this.stillT = capSp > 0.3 ? 0 : this.stillT + dt;
    // ---- followers
    const all = this.all();
    for (const f of this.followers) {
      const a = f.actor; const want = this.trailAt(1.7 + f.slot * 1.35, _g);
      // when the captain stands still, fan out into a loose half-ring behind them instead of a conga line
      if (this.stillT > 1.2) { const side = (f.slot % 2 ? 1 : -1) * (0.9 + Math.floor(f.slot / 2) * 0.9); const back = 1.5 + Math.floor(f.slot / 2) * 0.7; want.set(cap.pos.x - Math.sin(cap.facing) * back + Math.cos(cap.facing) * side, 0, cap.pos.z - Math.cos(cap.facing) * back - Math.sin(cap.facing) * side); }
      const dx = want.x - a.pos.x, dz = want.z - a.pos.z; const d = Math.hypot(dx, dz);
      if (d > 26) { const s = world.freeSpot(want.x, want.z, a.radius, 3); a.place(s, cap.facing); a.pos.y = world.standY(s.x, s.z); continue; }
      let sp = d < 0.5 ? 0 : Math.min(SPRINT * 1.05, (d - 0.3) * 2.2 + (capSp > 0.5 ? capSp * 0.6 : 0));
      if (a.beast) sp = Math.min(sp, 5.2);
      const vx = d > 1e-3 ? (dx / d) * sp : 0, vz = d > 1e-3 ? (dz / d) * sp : 0;
      a.drive(dt, world, vx, vz, all, 6);
      if (sp < 0.2) { f.idleT += dt; a.lookAt = f.idleT > 2.5 && f.idleT < 6 ? cap.pos : null; if (f.idleT > 1.2 && a.faceT != null && Math.abs(cap.facing - a.facing) > 0.6 && f.idleT < 2) a.face(cap.facing); }
      else { f.idleT = 0; a.lookAt = null; }
      // idle business: an emote now and then while the captain dawdles
      if (this.stillT > 3 && sp < 0.2) { f.emote -= dt; if (f.emote <= 0) { f.emote = 7 + Math.random() * 9; this.idleEmote(f); } }
    }
    // ---- chatter
    this.barkT -= dt;
    if (this.barkT <= 0 && live && this.followers.length) {
      this.barkT = 18 + Math.random() * 22;
      const f = this.followers[Math.floor(Math.random() * this.followers.length)];
      const key = f.kind === 'companion' ? 'dumpling' : f.id; const own = PARTY_BARKS[key] ?? []; const tpl = CREW_POOL.find((t) => t.id === f.id);
      const pool = [...own, ...(tpl?.barks.idle ?? []), ...(f.kind === 'crew' ? PARTY_BARKS.any : [])];
      if (pool.length) f.actor.say(pool[Math.floor(Math.random() * pool.length)], 3.8);
    }
  }
  private idleEmote(f: Follower) {
    const a = f.actor;
    if (a.beast) { const pick = ['happy', 'eat', 'idle'][Math.floor(Math.random() * 3)]; a.play(pick, { loop: false }); return; }
    const pick = ['shrug', 'wave', 'laugh', 'point', 'flex', 'calm'][Math.floor(Math.random() * 6)];
    a.play(pick, { loop: false });
  }
  /** footsteps by surface: wood on docks and decks, sand near the water, grass inland */
  private stepT = 0;
  private step(a: Actor, vol: number) {
    const now = performance.now(); if (a === this.captain) { if (now - this.stepT < 180) return; this.stepT = now; } else if (Math.random() < 0.6) return;
    const w = this.ctx.world; const onDeck = w.onWalk(a.pos.x, a.pos.z); const y = a.pos.y;
    const id = onDeck ? 'step_wood' : y < 1.9 ? 'step_sand' : 'step_grass';
    audio.sfx(id, { vol: vol * (a === this.captain ? 1 : 0.6), rate: 0.92 + Math.random() * 0.16, pos: a.pos });
  }
  dispose() { this.captain?.dispose(); for (const f of this.followers) f.actor.dispose(); this.followers.length = 0; }
}
/** crew idle styles on land */
const CREW_PERS: Record<string, string> = { pim: 'nervous', gorrumble: 'lazy', shellby: 'cocky', bristlebarr: 'proud', kestrel: 'aloof', tinny: 'robot', mags: 'sly', noor: 'serious' };
