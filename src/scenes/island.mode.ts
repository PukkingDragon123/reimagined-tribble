// Mode 'island': the islands on foot. modes.go('island', { id: 'port_brindle', at?: '<site>' }).
// Dev: #dev=island&id=port_brindle  (+ at=<site> t=<hour> w=<weather> gold= bounty= crew=pim,mags)
// The captain walks (WASD / left stick, click to walk), the crew and Dumpling follow, townsfolk live their routines,
// E / pad X talks, shops, reads the board, pins a page at the shrine; trouble becomes a battle on the same ground.
// Back aboard at the dock: modes.go('sail'). Systems live in src/land (README.md there).
import * as THREE from 'three';
import '../land/land.css';
import type { Mode } from '../core/modes';
import { modes } from '../core/modes';
import { engine } from '../core/engine';
import { audio } from '../core/audio';
import { input } from '../core/input';
import { G, toast } from '../core/state';
import { save } from '../core/save';
import { fx } from '../gfx/fx';
import { pauseMenu, dialogue, uiBlocked, transition, h, ui } from '../ui';
import { SEA } from '../data/sea';
import { ISLAND } from '../data/islands';
import type { IslandDef } from '../data/islands';
import { LANDS, LAND_DEFAULT, NPCS, type LandDef } from '../data/town';
import { CREW_POOL } from '../data/crew';
import { portrait } from '../chars/portrait';
import type { Battle } from '../combat';
import { LandWorld } from '../land/world';
import { LandCamera } from '../land/camera';
import { buildSites, yawTo, type Sites } from '../land/sites';
import { Interactions, type Interactable } from '../land/interact';
import { Party } from '../land/party';
import { Town, npcLook, type NpcActor } from '../land/npcs';
import { LandHud } from '../land/hud';
import { talkTo } from '../land/talk';
import { streetFight } from '../land/fight';
import { setupContent } from '../land/content';
import { groundCover } from '../land/cover';
import { advanceHours, arriveAt, tickDay, saveLand } from '../land/state';
import type { LandCtx, FightOutcome } from '../land/ctx';
import type { Actor } from '../land/actor';
import { fmtH, sleepMs } from '../land/bits';

export const MODE_ID = 'island';
export interface IslandParams { id?: string; island?: string; at?: string; t?: string | number; w?: string; /** dev: '0' skips the ground cover */ cover?: string }

const _f = new THREE.Vector3(), _g = new THREE.Vector3(), _m = new THREE.Vector3();
const PORTRAIT_CACHE = new Map<string, HTMLCanvasElement | null>();

class IslandMode implements Mode, LandCtx {
  scene = new THREE.Scene();
  camera: THREE.Camera = new THREE.PerspectiveCamera();
  id = ''; def!: IslandDef; land: LandDef = LAND_DEFAULT;
  world!: LandWorld; cam!: LandCamera; sites!: Sites; interact!: Interactions; party!: Party; town!: Town; hud!: LandHud;
  busy = 0;
  private gen = 0; private ready = false; private battle: Battle | null = null;
  private contentTick: ((dt: number) => void) | null = null;
  private two: { a: Actor; b: Actor | THREE.Vector3 } | null = null;
  private fromSea: { x: number; z: number; heading: number; id: string } | null = null;
  private music = ''; private night = -1; private syncT = 0; private leaving = false;
  private oldPortraits: typeof dialogue.portraits = null;

  constructor() { engine.onResize((w, hh) => { if (this.cam) this.cam.aspect(w, hh); }); }

  // ------------------------------------------------------------------------------------------------ lifecycle
  async enter(p: IslandParams = {}) {
    const gen = ++this.gen; this.ready = false; this.leaving = false; this.busy = 0; this.two = null;
    const id = String(p.id ?? p.island ?? G?.location?.id ?? 'mercy_rock');
    const isl = ISLAND[id] ? id : 'mercy_rock';
    if (p.t != null && p.t !== '') G.hour = +p.t % 24;
    if (p.w) G.weather = p.w as typeof G.weather;
    const L = G.location;
    this.fromSea = L && L.kind === 'sea' && Number.isFinite(L.x) ? { x: L.x, z: L.z, heading: L.heading, id: L.id } : null;
    G.location = { kind: 'island', id: isl, x: L?.x ?? NaN, z: L?.z ?? NaN, heading: L?.heading ?? 0 };
    if (!G.discovered.includes(isl)) G.discovered.push(isl);
    tickDay();
    this.id = isl; this.def = ISLAND[isl]; this.land = LANDS[isl] ?? LAND_DEFAULT;
    // ---- the world
    this.world = new LandWorld(isl); this.scene = this.world.scene;
    this.cam = new LandCamera(); this.camera = this.cam.cam; this.cam.aspect(innerWidth, innerHeight);
    this.sites = buildSites(this.world, isl);
    this.interact = new Interactions(this.scene);
    this.party = new Party(this); this.town = new Town(this);
    this.hud = new LandHud(isl, () => this.areaName());
    // ---- people
    const at = (p.at && this.sites.get(String(p.at))) || this.sites.get('spawn')!;
    const inland = this.sites.get('plaza') ?? this.sites.get('porch') ?? null;
    const yaw0 = inland ? yawTo(at.pos, inland.pos) : at.face;
    const sp = this.world.freeSpot(at.pos.x, at.pos.z, 0.5, 4);
    this.party.spawn(sp, yaw0);
    this.town.spawn();
    this.contentTick = setupContent(this);
    // ---- camera
    this.cam.setYaw(this.land.yaw ?? yaw0 + Math.PI);
    this.cam.snap(_f.copy(this.party.captain.pos).setY(this.party.captain.pos.y + 1.1));
    engine.view(this.scene, this.camera);
    if (import.meta.env.DEV) (globalThis as { __land?: unknown }).__land = this; // dev console / screenshot probes
    this.hookPortraits();
    // let the set pieces, ground cover and the first rigs land before the reveal (bounded)
    await Promise.race([this.world.island.ready, sleepMs(5000)]);
    if (gen !== this.gen) return;
    if (String(p.cover) !== '0') try { const avoid = [...this.sites.map.values()].flatMap((s) => [s.pos, ...s.spots.map((sp) => sp.p)]); const cover = await groundCover(this.world, isl, avoid); if (gen !== this.gen) return; this.world.extras.add(cover); } catch (e) { console.warn('[land] cover', e); }
    await Promise.race([Promise.all(this.party.all().map((a) => a.ready)), sleepMs(6000)]);
    if (gen !== this.gen) return;
    this.world.sky.setTime(G.hour); this.world.sky.timeSpeed = SEA.hoursPerSec;
    this.world.update(0.016, this.camera, this.party.captain.pos);
    this.night = -1; this.syncAudio(true);
    this.ready = true;
    // ---- arrival
    this.hud.title(this.def.name, this.land.areas?.[this.siteNear(this.party.captain.pos, 30) ?? ''] ?? this.def.blurb.split('.')[0] + '.');
    const n = arriveAt(isl);
    if (n) audio.sfx('stinger_reward', { vol: 0.7, delay: 1.2 });
    saveLand(); save.suspend();
  }

  exit() {
    this.gen++; this.ready = false;
    if (this.battle) { this.battle.dispose(); this.battle = null; }
    if (dialogue.isOpen) dialogue.abort();
    engine.letterbox(false);
    saveLand();
    if (this.oldPortraits !== undefined) dialogue.portraits = this.oldPortraits;
    this.town?.dispose(); this.party?.dispose(); this.interact?.dispose(); this.hud?.dispose(); this.cam?.dispose();
    this.world?.dispose();
    ui.clear('panel');
  }

  // ------------------------------------------------------------------------------------------------ LandCtx
  hold(on: boolean) { this.busy = Math.max(0, this.busy + (on ? 1 : -1)); if (this.busy) this.interact.hide(); }
  frame(a: Actor | null, b?: Actor | THREE.Vector3) {
    if (this.two) { this.two.a.engaged = false; if (!(this.two.b instanceof THREE.Vector3)) this.two.b.engaged = false; }
    if (!a) { this.two = null; this.cam.frameOff(false); engine.letterbox(false); return; }
    this.two = { a, b: b ?? this.party.captain };
    a.engaged = true; if (!(b instanceof THREE.Vector3)) (b ?? this.party.captain).engaged = true;
    const bp = b instanceof THREE.Vector3 ? b : (b ?? this.party.captain).pos;
    const dx = a.pos.x - bp.x, dz = a.pos.z - bp.z; const base = Math.atan2(dx, dz); const sep = Math.hypot(dx, dz);
    // mostly side-on, a little over the captain's shoulder; pick the side nearer the current view
    const o1 = base + Math.PI / 2 + 0.55, o2 = base - Math.PI / 2 - 0.55;
    const d1 = Math.abs(Math.atan2(Math.sin(o1 - this.cam.yaw), Math.cos(o1 - this.cam.yaw))), d2 = Math.abs(Math.atan2(Math.sin(o2 - this.cam.yaw), Math.cos(o2 - this.cam.yaw)));
    this.cam.frameOn(d1 < d2 ? o1 : o2, 0.34, 5.6 + sep * 0.7 + Math.max(0, a.height - 2) * 1.5);
    engine.letterbox(true);
  }
  talk(npc: NpcActor) { return talkTo(this, npc); }
  fight(leader: string, o: { npc?: NpcActor; banner?: string } = {}): Promise<FightOutcome | null> {
    return streetFight(this, { setBattle: (b) => { this.battle = b; }, restore: () => this.restoreAfterBattle() }, leader, o);
  }
  async rest(toHour: number, label = 'You rest a while') {
    this.hold(true); this.hud.show(false);
    await transition('cover', 'fade');
    const d = ((toHour - G.hour) % 24 + 24) % 24 || 24;
    const card = h('div', 'land-rest', ui.layer('transition'));
    h('div', 'lr-l', card, label); const clk = h('div', 'lr-c', card, fmtH(G.hour));
    const steps = 24; for (let i = 1; i <= steps; i++) { await sleepMs(55); clk.textContent = fmtH((G.hour + (d * i) / steps) % 24); }
    advanceHours(d); this.world.sky.setTime(G.hour); this.syncAudio(true);
    for (const m of [G.captain, ...G.crew]) if (!m.dead) { m.hp = Math.min(m.maxHp, m.hp + Math.round(m.maxHp * 0.5)); m.morale = Math.min(100, m.morale + 3); }
    this.town.spawnRecruits();
    await sleepMs(500); card.remove();
    await transition('reveal', 'fade');
    toast(`${G.hour < 12 ? 'Morning' : 'Evening'}, day ${G.day}. Rested.`, 'good');
    this.hud.show(true); this.hold(false);
  }
  async leave() {
    if (this.leaving) return; this.leaving = true;
    saveLand();
    if (this.fromSea) G.location = { kind: 'sea', id: this.fromSea.id, x: this.fromSea.x, z: this.fromSea.z, heading: this.fromSea.heading };
    else G.location = { kind: 'island', id: this.id, x: NaN, z: NaN, heading: 0 };
    audio.sfx('rope_creak', { vol: 0.6 }); audio.sfx('step_wood', { vol: 0.5, delay: 0.2 });
    if (modes.has('sail')) await modes.go('sail', {}, { transition: 'fade' });
    else { toast('The sea is not ready yet.', 'info'); this.leaving = false; }
  }
  areaName() { const s = this.siteNear(this.party?.captain?.pos ?? _f.set(0, 0, 0), 14); return (s && this.land.areas?.[s]) || this.def?.name || ''; }
  private siteNear(p: THREE.Vector3, r: number): string | null {
    let best: string | null = null, bd = r;
    for (const [id, s] of this.sites.map) { if (!this.land.areas?.[id]) continue; const d = Math.hypot(s.pos.x - p.x, s.pos.z - p.z) - s.r; if (d < bd) { bd = d; best = id; } }
    return best;
  }

  // ------------------------------------------------------------------------------------------------ frame
  update(dt: number, realDt: number) {
    if (!this.ready) return;
    if (this.battle) { if (this.battle.pausePoll()) return; this.battle.update(dt, realDt); return; }
    if (pauseMenu.poll()) return;
    const live = this.busy === 0 && !dialogue.isOpen && !uiBlocked() && !this.leaving;
    // the clock (the sky runs at the same rate; resynced every few seconds and after skips)
    advanceHours(dt * SEA.hoursPerSec);
    this.syncT -= realDt; if (this.syncT <= 0) { this.syncT = 4; const sk = this.world.sky as unknown as { time: number }; if (Math.abs(((sk.time - G.hour + 36) % 24) - 12) < 11.9) this.world.sky.setTime(G.hour); this.syncAudio(false); }
    const cap = this.party.captain;
    // click to walk (KBM): a click on someone walks over and talks
    if (live && input.device === 'kbm' && input.mouse.pressed[0] && !input.mouse.overUI) this.clickWalk();
    this.party.update(dt, live);
    this.town.update(dt);
    this.contentTick?.(dt);
    // interactions
    this.interact.update(cap.pos, cap.facing, live);
    if (live) void this.interact.poll();
    // camera: the captain, or the two-shot
    if (this.two) { const b = this.two.b instanceof THREE.Vector3 ? this.two.b : this.two.b.pos; _f.lerpVectors(this.two.a.pos, b, 0.5); _f.y = Math.max(this.two.a.pos.y, b.y) + 1.25; }
    else _f.set(cap.pos.x, cap.pos.y + 1.1, cap.pos.z);
    this.cam.active = live;
    this.cam.tick(realDt, _f, live);
    this.world.update(dt, this.camera, cap.pos);
    fx.update(dt, this.camera);
    audio.listener(this.cam.focus, this.camera);
    this.hud.update(realDt);
  }
  private clickWalk() {
    const p = this.cam.ground(input.mouse.ndcX, input.mouse.ndcY, (x, z) => this.world.heightAt(x, z), this.party.captain.pos.y, _g);
    if (!p) return;
    // a person or a thing near the click: walk to it and use it
    let best: Interactable | null = null, bd = 1.6;
    for (const it of this.interact.list) { if (it.when && !it.when()) continue; const q = typeof it.at === 'function' ? it.at() : it.at; const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = it; } }
    if (best) {
      const q = typeof best.at === 'function' ? best.at() : best.at; const cap = this.party.captain;
      _m.set(q.x - cap.pos.x, 0, q.z - cap.pos.z); const L = _m.length();
      if (L < best.r * 0.8) { void this.interact.fire(best); return; }
      _m.multiplyScalar(Math.max(0, L - best.r * 0.6) / Math.max(1e-3, L)).add(cap.pos);
      const it = best; this.party.walkTo(_m.clone(), () => { if (this.busy === 0 && !dialogue.isOpen) void this.interact.fire(it); });
    } else if (this.world.walkable(p.x, p.z)) this.party.walkTo(p.clone());
  }

  // ------------------------------------------------------------------------------------------------ helpers
  /** music + ambience by time of day */
  private syncAudio(force: boolean) {
    const night = G.hour >= 19.5 || G.hour < 6 ? 1 : 0;
    if (!force && night === this.night) return;
    this.night = night;
    const m = night ? this.land.music.night : this.land.music.day; if (m !== this.music || force) { this.music = m; audio.music(m); }
    audio.stopAmbience();
    for (const [a, v] of night ? this.land.ambience.night : this.land.ambience.day) if (v > 0) audio.ambience(a, v);
  }
  /** after a street fight: the town's view, sky env, ground, labels and music come back */
  private restoreAfterBattle() {
    engine.view(this.scene, this.camera); engine.letterbox(false);
    this.world.reassert();
    this.interact.dropLabels(); this.town.dropLabels(); for (const a of this.party.all()) a.dropLabels();
    this.cam.snap(_f.set(this.party.captain.pos.x, this.party.captain.pos.y + 1.1, this.party.captain.pos.z));
    this.music = ''; this.syncAudio(true);
  }
  /** dialogue cameos: townsfolk and recruits get their portrait renders */
  private hookPortraits() {
    this.oldPortraits = dialogue.portraits;
    const prev = this.oldPortraits;
    dialogue.portraits = (who, mood) => {
      const npc = NPCS[who]; const rec = !npc ? CREW_POOL.find((c) => c.id === who && !G.crew.some((m) => m.id === who)) : null;
      if (npc || rec) {
        const key = who + ':' + (mood ?? '');
        if (!PORTRAIT_CACHE.has(key)) { try { PORTRAIT_CACHE.set(key, portrait(npc ? npcLook(npc) : rec!.look, { pose: 'bust', size: 256, bg: null, expression: mood ?? 'neutral' })); } catch { PORTRAIT_CACHE.set(key, null); } }
        const c = PORTRAIT_CACHE.get(key); if (c) return c;
      }
      return prev?.(who, mood) ?? null;
    };
  }
}

export default () => new IslandMode();
