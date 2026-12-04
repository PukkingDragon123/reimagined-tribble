// Townsfolk: named NPCs (data/town.ts NPCS: keepers, officials, toughs, kids, buskers) living their routines by the
// hour, an anonymous crowd drifting between the square, the pier and the tavern, and today's tavern recruits.
// Paths come from the island nav grid (one A* per frame at most, queued); barks are rationed so the town murmurs
// instead of shouting.
import * as THREE from 'three';
import { G } from '../core/state';
import { NPCS_ON, CROWDS, TOWN_BARKS, type NpcDef, type RoutineStep } from '../data/town';
import { CREW_POOL } from '../data/crew';
import { PRESETS, randomTownsfolk } from '../chars/presets';
import type { CharLook } from '../data/types';
import { Actor } from './actor';
import { isKO, recruitsToday } from './state';
import type { LandCtx } from './ctx';

const _v = new THREE.Vector3();
const inHours = (h: number, a: number, b: number) => (a <= b ? h >= a && h < b : h >= a || h < b);
const pick = <T>(a: T[] | undefined, r = Math.random()) => (a && a.length ? a[Math.floor(r * a.length) % a.length] : undefined);

export function npcLook(def: NpcDef): CharLook {
  const L = def.look as { seed?: number; race?: string; patch?: Partial<CharLook>; preset?: string; crew?: string };
  if (L.preset) return JSON.parse(JSON.stringify(PRESETS[L.preset]?.look ?? randomTownsfolk(1)));
  if (L.crew) return JSON.parse(JSON.stringify(CREW_POOL.find((c) => c.id === L.crew)?.look ?? randomTownsfolk(2)));
  const base = randomTownsfolk(L.seed ?? 1, L.race as never);
  const p = L.patch ?? {};
  return { ...base, ...p, extra: { ...(base.extra ?? {}), ...(p.extra ?? {}) } } as CharLook;
}

export class NpcActor {
  actor: Actor; key = ''; site = ''; mode: 'idle' | 'travel' | 'off' = 'idle';
  barkCd = 8 + Math.random() * 20; wanderT = 4 + Math.random() * 8; step: RoutineStep | null = null;
  pending = false;
  /** queued route (one path per frame): destination, arrival callback, inside spot (ghosted last step) and its facing */
  /** where this step put them (wandering stays near it) */
  home = new THREE.Vector3();
  dest: THREE.Vector3 | null = null; arrive: (() => void) | null = null; inside = false; insideFace = 0;
  constructor(public id: string, public def: NpcDef | null, public idx: number, look: CharLook, o: { personality?: string; crowd?: boolean; recruit?: string } = {}) {
    this.actor = new Actor({ look, personality: o.personality ?? def?.personality ?? '', detail: def?.id === 'wake' ? 2 : 1, name: def?.name, weapon: look.weapon === 'none' ? null : undefined });
    this.actor.speed = def?.role === 'kid' ? 2.3 : 1.25 + (idx % 5) * 0.08;
    this.crowd = !!o.crowd; this.recruit = o.recruit ?? '';
    if (def?.role === 'keeper' || def?.role === 'barkeep' || def?.role === 'official') this.actor.char?.sheathe?.(true);
  }
  crowd: boolean; recruit: string;
  get name() { return this.def?.name ?? (this.recruit ? CREW_POOL.find((c) => c.id === this.recruit)?.name ?? '' : ''); }
  get here() { return this.mode !== 'off' && this.actor.visible; }
}

export class Town {
  npcs: NpcActor[] = [];
  private q: NpcActor[] = [];
  private barkG = 2; private ambT = 5; private hourSeen = -1;
  constructor(private ctx: LandCtx) {}

  spawn() {
    const ctx = this.ctx; const island = ctx.id;
    NPCS_ON(island).forEach((def, i) => { if (isKO(def.id)) return; this.add(new NpcActor(def.id, def, i, npcLook(def))); });
    const C = CROWDS[island];
    if (C) for (let i = 0; i < C.count; i++) this.add(new NpcActor('crowd' + i, null, i + 20, randomTownsfolk(C.seed + i * 13, C.races ? C.races[i % C.races.length] : undefined), { crowd: true, personality: ['', 'lazy', 'nervous', 'hyper', 'cocky', 'proud'][i % 6] }));
    this.spawnRecruits();
    for (const n of this.npcs) this.think(n, true);
  }
  spawnRecruits() {
    const ctx = this.ctx; if (!ctx.sites.has('tavern')) return;
    for (const n of this.npcs.filter((x) => x.recruit)) this.drop(n);
    recruitsToday(ctx.id).forEach((id, i) => {
      const t = CREW_POOL.find((c) => c.id === id); if (!t) return;
      const n = new NpcActor('recruit:' + id, null, 60 + i, JSON.parse(JSON.stringify(t.look)), { recruit: id, personality: '' });
      this.add(n); this.think(n, true);
    });
  }
  private add(n: NpcActor) {
    this.npcs.push(n); this.ctx.scene.add(n.actor.root);
    const ctx = this.ctx;
    if (n.crowd) { ctx.interact.add({ id: 'npc:' + n.id, at: () => n.actor.pos, r: 1.9, h: n.actor.height + 0.3, label: 'Chat', when: () => n.here && !n.actor.barking, run: () => this.chat(n) }); return; }
    ctx.interact.add({ id: 'npc:' + n.id, at: () => n.actor.pos, r: 2.5, h: n.actor.height + 0.35, label: () => 'Talk: ' + n.name, when: () => n.here, run: () => ctx.talk(n) });
  }
  drop(n: NpcActor) { this.ctx.interact.remove('npc:' + n.id); n.actor.dispose(); this.npcs.splice(this.npcs.indexOf(n), 1); }
  byId(id: string) { return this.npcs.find((n) => n.id === id) ?? null; }

  /** what should this NPC be doing now: a routine step + where */
  private stepFor(n: NpcActor, h: number): RoutineStep {
    if (n.def) return n.def.routine.find((s) => inHours(h, s.from, s.to)) ?? n.def.routine[0];
    if (n.recruit) return inHours(h, 8, 24) || h < 1 ? { from: 0, to: 24, at: 'tavern', anim: 'sit_idle' } : { from: 1, to: 8, at: 'offstage' };
    const C = CROWDS[this.ctx.id];
    if (inHours(h, 7, 19)) { const k = Math.floor(h / 1.5) + n.idx; return { from: 7, to: 19, at: C.day[k % C.day.length], wander: 4 }; }
    if (inHours(h, 19, 1)) { const k = Math.floor(h) + n.idx; return { from: 19, to: 1, at: C.night[k % C.night.length], wander: 2.5, anim: 'sit_idle' }; }
    return { from: 1, to: 7, at: n.idx % 3 ? 'offstage' : 'homes' };
  }
  /** (re)plan: on a routine change walk there (or appear there at spawn) */
  private think(n: NpcActor, snap = false) {
    const ctx = this.ctx; const st = this.stepFor(n, G.hour);
    const key = st.at + ':' + st.from;
    if (!snap && key === n.key) return;
    if (!snap && n.actor.engaged) return; // mid-conversation: re-think next quarter hour
    n.key = key; n.step = st;
    let site = st.at; if (!ctx.sites.has(site)) site = ctx.sites.has('plaza') ? 'plaza' : 'spawn';
    n.site = site;
    const s = ctx.sites.get(site)!;
    const spotI = n.def?.fixed || n.def?.role === 'keeper' || n.def?.role === 'barkeep' ? 0 : n.idx;
    const spot = s.spots.length ? s.spots[spotI % s.spots.length] : null;
    const dest = spot ? spot.p.clone() : ctx.sites.pointIn(site, n.idx * 3 + 1, new THREE.Vector3())!;
    // seats are shared: crowd members without a seat stand near the site instead
    const seated = !!spot?.anim && !this.npcs.some((o) => o !== n && o.mode !== 'off' && o.site === site && o.actor.state === spot.anim && o.actor.pos.distanceToSquared(spot.p) < 0.2);
    const useDest = spot && (seated || !spot.anim) ? dest : ctx.sites.pointIn(site, n.idx * 5 + 2, new THREE.Vector3())!;
    n.home.copy(useDest);
    const arrive = () => {
      n.mode = site === 'offstage' ? 'off' : 'idle';
      if (n.mode === 'off') { n.actor.setVisible(false); return; }
      const anim = st.anim ?? spot?.anim ?? '';
      n.actor.setState(spot && useDest === dest ? (spot.anim ?? st.anim ?? '') : anim === 'sit_idle' ? '' : anim);
      if (spot && useDest === dest) n.actor.face(spot.face);
      else if (st.face && ctx.sites.has(st.face)) n.actor.face(ctx.sites.get(st.face)!.pos);
      else n.actor.face(s.pos);
    };
    if (snap) {
      const p = useDest; n.actor.place(p, spot?.face ?? Math.random() * 6.28); n.actor.pos.y = ctx.world.standY(p.x, p.z);
      n.actor.setVisible(site !== 'offstage'); arrive(); return;
    }
    if (n.mode === 'off') { // come out of a house door
      const door = ctx.sites.get('offstage')?.spots[n.idx % Math.max(1, ctx.sites.get('offstage')!.spots.length)]?.p ?? ctx.sites.get('offstage')!.pos;
      n.actor.place(door, 0); n.actor.pos.y = ctx.world.standY(door.x, door.z); n.actor.setVisible(true);
    }
    n.actor.setState(''); n.mode = 'travel';
    this.route(n, useDest, arrive, !!(spot?.inside && useDest === dest), spot?.face ?? 0);
  }
  private route(n: NpcActor, dest: THREE.Vector3, arrive: () => void, inside = false, face = 0) {
    n.pending = true; n.dest = dest.clone(); n.arrive = arrive; n.inside = inside; n.insideFace = face;
    if (!this.q.includes(n)) this.q.push(n);
  }
  /** a free, walkable point near an inside spot (behind the counter first): where the last, ghosted step starts */
  private approach(p: THREE.Vector3, face: number, out: THREE.Vector3) {
    const w = this.ctx.world;
    for (const r of [1.1, 1.6, 2.2, 3]) for (let k = 0; k < 12; k++) {
      const a = face + Math.PI + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 6);
      const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
      if (w.walkable(x, z) && w.free(x, z, 0.4)) return out.set(x, w.heightAt(x, z), z);
    }
    return null;
  }
  private chat(n: NpcActor) {
    const h = G.hour; const night = !inHours(h, 7, 20);
    const pool = G.bounty >= 300 && Math.random() < 0.4 ? TOWN_BARKS.bounty : G.weather === 'rain' && Math.random() < 0.4 ? TOWN_BARKS.rain : night ? TOWN_BARKS.night : TOWN_BARKS.day;
    n.actor.face(this.ctx.party.captain.pos); n.actor.play(Math.random() < 0.5 ? 'wave' : 'talk', { loop: false });
    n.actor.say(pick(pool)!, 4);
    n.barkCd = 20;
  }

  update(dt: number) {
    const ctx = this.ctx; const cap = ctx.party.captain; const camPos = ctx.cam.cam.position;
    const hr = Math.floor(G.hour * 4);
    if (hr !== this.hourSeen) { this.hourSeen = hr; for (const n of this.npcs) this.think(n); }
    // one path per frame
    const n0 = this.q.shift();
    if (n0 && n0.dest) {
      const d = n0.dest, arr = n0.arrive; const nav = ctx.world.island.navGrid;
      const via = n0.inside ? this.approach(d, n0.insideFace, _v) : null;
      const goal = via ?? d;
      const path = nav ? nav.path(n0.actor.pos, goal) : [];
      if (!path.length) path.push(goal.clone()); path[path.length - 1] = goal.clone();
      if (via) path.push(d.clone());
      n0.pending = false; n0.actor.walk(path, arr, n0.inside);
    }
    const walkers = this.npcs.map((n) => n.actor).concat(ctx.party.all());
    const busy = ctx.busy > 0;
    for (const n of this.npcs) {
      const a = n.actor; if (n.mode === 'off') continue;
      a.camDist = a.pos.distanceTo(camPos);
      // wander around the site a little
      if (a.engaged) { a.drive(dt, ctx.world, 0, 0); continue; } // in a conversation: stand and talk
      if (n.mode === 'idle' && n.step?.wander && !a.moving && !n.pending && !a.talking) {
        n.wanderT -= dt;
        if (n.wanderT <= 0) { n.wanderT = 6 + Math.random() * 10; const s = ctx.sites.get(n.site); if (s) { const wr = Math.min(n.step.wander, 2.5); _v.set(n.home.x + (Math.random() - 0.5) * 2 * wr, 0, n.home.z + (Math.random() - 0.5) * 2 * wr); if (ctx.world.walkable(_v.x, _v.z) && ctx.world.free(_v.x, _v.z, a.radius)) { a.setState(''); a.walk([_v.clone()], () => { a.setState(n.step?.anim && n.step.anim !== 'sit_idle' ? n.step.anim : ''); }); } } }
      }
      a.update(dt, ctx.world, a.camDist < 30 ? walkers : undefined);
      // notice the captain
      const d = a.pos.distanceTo(cap.pos);
      a.lookAt = d < 5 && !a.moving ? cap.pos : null;
      n.barkCd -= dt;
      if (!busy && d < 6.5 && n.barkCd <= 0 && this.barkG <= 0 && !a.moving) {
        const near = n.def?.barks.near; const dum = ctx.party.followers.some((f) => f.kind === 'companion' && f.actor.pos.distanceTo(a.pos) < 4);
        const line = dum && n.crowd ? pick(TOWN_BARKS.dumpling) : near ? pick(near) : n.crowd && G.renown >= 10 ? pick(TOWN_BARKS.famous) : undefined;
        if (line) { a.say(line, 3.8); n.barkCd = 30 + Math.random() * 30; this.barkG = 3.5; }
        else n.barkCd = 12;
      }
    }
    this.barkG -= dt;
    // ambient murmur: someone within earshot says something every so often
    this.ambT -= dt;
    if (this.ambT <= 0 && !busy) {
      this.ambT = 6 + Math.random() * 7;
      const night = !inHours(G.hour, 7, 20); const rain = G.weather === 'rain' || G.weather === 'storm';
      const cands = this.npcs.filter((n) => n.here && n.barkCd <= 4 && n.actor.pos.distanceTo(cap.pos) < 18 && n.actor.pos.distanceTo(cap.pos) > 3 && !n.actor.barking);
      const n = pick(cands);
      if (n) {
        const own = n.def ? (rain && n.def.barks.rain) || (night ? n.def.barks.night : n.def.barks.day) : null;
        const line = pick(own || (rain ? TOWN_BARKS.rain : night ? TOWN_BARKS.night : TOWN_BARKS.day));
        if (line) { n.actor.say(line, 4.2); n.barkCd = 25; }
      }
    }
  }
  dropLabels() { for (const n of this.npcs) n.actor.dropLabels(); }
  dispose() { for (const n of this.npcs) { this.ctx.interact.remove('npc:' + n.id); n.actor.dispose(); } this.npcs.length = 0; this.q.length = 0; }
}
