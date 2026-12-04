// SailMode ('sail'): the Cradle Shoals under sail. Wires the sea modules together: the world (sky, ocean, weather,
// islands), the ships (physics, AI, deck crews), gunnery, the director (encounters, boarding, ports, fleet), the
// camera, HUD, chart, wildlife, flotsam, music and ambience.
//
// KBM: A / D rudder · W / S set / take in sail · mouse look (click to lock) · wheel zoom · hold LMB aim, release fire
//      (the broadside facing the camera) · hold RMB spyglass (Z toggles) · E interact (hold: grapple; anchor; mark)
//      · F fleet orders · M chart · Esc pause.
// Pad: LS x rudder · D-pad up / down (or flick LS up / down) sails · RS look · D-pad left / right zoom · hold RT aim,
//      release fire · RS click spyglass · X interact · LT fleet wheel · View chart · Start pause.
import * as THREE from 'three';
import type { Mode } from '../core/modes';
import { modes } from '../core/modes';
import { engine } from '../core/engine';
import { input } from '../core/input';
import { audio } from '../core/audio';
import { G, addBounty } from '../core/state';
import { clamp, wrapPi } from '../core/util';
import { fx } from '../gfx/fx';
import { ENV } from '../gfx/sky';
import { ISLAND, ISLANDS } from '../data/islands';
import { ITEMS } from '../data/items';
import { BANTER } from '../data/story';
import { SEA, DECK_BARKS, type SeaEncounterId } from '../data/sea';
import { pauseMenu, uiBlocked, radial, dialogue, h, ui, toast } from '../ui';
import { Vessel, designFor, type Side } from './vessel';
import { SeaWorld } from './world';
import { Gunnery } from './cannons';
import { SeaCam } from './camera';
import { think, type Ai } from './ai';
import { SeaHud, type HudState, type TapeMark, type SpyInfo } from './hud';
import { SeaChart, type ChartShip } from './chart';
import { DeckCrew } from './deck';
import { Wildlife } from './wildlife';
import { Flotsam } from './loot';
import { Director } from './director';

/** modes.go('sail', params). Dev keys (strings from the #dev hash) are optional. */
export interface SailParams {
  /** combat hand-back: the vessel id grappled + the encounter, and the result */
  board?: string; enc?: string; battle?: { outcome: string; encounter?: string; gold?: number; bounty?: number; xp?: number };
  /** dev: hour (fixed unless flow=1), weather, spawn an encounter (near=1: close; struck=1: colours struck) */
  t?: string; w?: string; flow?: string; near?: string; struck?: string;
  /** dev: fleet size, open chart, spyglass, camera preset (quarter side bow high low) / yaw / pitch / dist */
  fleet?: string; map?: string; spy?: string; cam?: string; yaw?: string; pitch?: string; dist?: string;
  /** dev: hold the aim (port | star | 1), auto-fire that side, hull damage 0..1, sail notch, speed m/s, heading deg */
  aim?: string; fire?: string; dmg?: string; sail?: string; speed?: string; heading?: string;
  /** dev: undiscover the islands (fresh=1), drop anchor at once (anchor=1), hide the HUD (hud=0), build only these islands (isl=a,b: memory-light tests) */
  fresh?: string; anchor?: string; hud?: string; isl?: string;
  [k: string]: unknown;
}

const _v = new THREE.Vector3(), _f = new THREE.Vector3();
const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const TAU = Math.PI * 2;
const ENC_IDS: SeaEncounterId[] = ['patrol', 'hesper', 'rook', 'merchant', 'pirate'];

export class SailMode implements Mode {
  scene = new THREE.Scene();
  readonly cam = new SeaCam();
  camera: THREE.Camera = this.cam.camera;
  readonly world = new SeaWorld(this.scene);
  gun!: Gunnery;
  hud!: SeaHud;
  readonly chart = new SeaChart();
  wildlife!: Wildlife;
  flotsam!: Flotsam;
  director: Director = new Director(this);
  player!: Vessel;
  ships: Vessel[] = [];
  readonly ai = new Map<Vessel, Ai>();
  readonly decks = new Map<Vessel, DeckCrew>();
  /** sail setting index into SEA.notches */
  notch = 2;

  private ready = false;
  private gen = 0;
  private building: Promise<void> | null = null;
  private runRef: unknown = null;
  private skyCube: THREE.Texture | null = null;
  private skyCubeU: unknown = null;
  private t = 0;
  // controls
  private flick = 0;
  private swallow = false;
  private aiming = false; private aimK = 0; private aimSide: Side = 1; private aimYaw = 0; private aimElev = 0.05;
  private spyTarget: Vessel | null = null;
  private devAim: Side | 0 = 0; private devFire = 0;
  // feedback / audio / bookkeeping
  private music = ''; private musicWant = ''; private musicT = 0;
  private ambT = 0; private slowT = 0; private locT = 0;
  private barkT = 30; private barkCd = 0; private hitBarkCd = 0; private pending: { who: string; text: string; t: number } | null = null;
  private wasIrons = false; private prevPitch = 0; private lastHour = -1;
  private bannerEl: HTMLElement | null = null; private bannerT = 0;
  private readonly wakeList: Vessel[] = [];
  private readonly hs: HudState = {
    bearing: 0, knots: 0, sail: 1, notch: 2, windRel: 0, windMs: 0, noGo: 0.7, drive: 0, luff: 0, hull: 100, maxHull: 100, sailsDmg: 0,
    reload: { port: 0, star: 0, max: 4 }, balls: { port: 3, star: 3 }, armed: 0, grounded: false, irons: false, anchored: false, struck: false, marks: [], morale: 60,
  };
  private readonly markPool: TapeMark[] = [];
  private readonly spyInfo: SpyInfo = { name: '', title: '', faction: '', hp: 1, dist: 0, hostile: false, tagged: false };
  private readonly aiCtx = { dt: 0, wind: new THREE.Vector2(), ocean: null as unknown as SeaWorld['ocean'], gun: null as unknown as Gunnery, player: null as unknown as Vessel, ships: [] as Vessel[] };
  private readonly deckS = { night: 0, storm: 0 };
  private readonly byCam = (a: Vessel, b: Vessel) => a.pos.distanceToSquared(this.camera.position) - b.pos.distanceToSquared(this.camera.position);
  private onDown = (e: MouseEvent) => {
    if (e.button !== 0 || !this.ready || document.pointerLockElement || uiBlocked()) return;
    this.swallow = true;
    try { const r = engine.canvas.requestPointerLock() as unknown as Promise<void> | undefined; r?.catch?.(() => undefined); } catch { /* no lock: aim with the free mouse */ }
  };

  // ------------------------------------------------------------------------------------------------ lifecycle
  async enter(p: SailParams = {}) {
    const gen = ++this.gen;
    this.ready = false;
    fx.ground = null;
    input.padCursor = false;
    if (!this.building) this.building = this.build(typeof p.isl === 'string' && p.isl ? p.isl.split(',') : undefined);
    await this.building;
    if (gen !== this.gen) return;
    if (this.skyCube) { ENV.skyCube = this.skyCube as THREE.CubeTexture; ENV.uSkyCube.value = this.skyCubeU as THREE.CubeTexture; }
    const resume = !!p.battle && !!this.player && this.ships.includes(this.player) && this.runRef === G;
    this.hud = new SeaHud();
    if (p.hud === '0') this.hud.show(false);
    if (!resume) this.reset(p);
    this.world.syncFromRun(p as Record<string, string>);
    engine.canvas.addEventListener('mousedown', this.onDown);
    this.music = ''; this.musicWant = ''; this.ambT = 0;
    this.cam.snap(this.player);
    this.world.streamNow(this.player.pos);
    // a frame of the world before the reveal (islands LOD, sky capture)
    this.world.preUpdate(0, this.camera, this.player.pos);
    this.cam.update(0.016, this.player, this.world.ocean);
    this.world.postUpdate(0.016, this.camera, this.player.pos);
    this.ready = true;
    if (resume) this.director.onBattle(p);
    else this.devStart(p);
  }

  exit() {
    this.gen++;
    this.ready = false;
    engine.canvas.removeEventListener('mousedown', this.onDown);
    this.releasePointer();
    this.chart.close();
    this.endAim(false);
    this.hud?.destroy();
    this.bannerEl?.remove(); this.bannerEl = null;
    for (const d of this.decks.values()) d.clearBarks();
    this.director.port?.destroy(); this.director.port = null;
    if (radial.isOpen) radial.close();
    engine.letterbox(false);
    if (this.player && G === this.runRef) this.persist();
  }

  private async build(only?: string[]) {
    await this.world.build(undefined, only);
    this.gun = new Gunnery(this.scene, this.world.ocean);
    this.wildlife = new Wildlife(this.scene, this.world.ocean);
    this.flotsam = new Flotsam(this.scene, this.world.ocean);
    this.chart.setFields(this.world.islands.map((s) => ({ id: s.def.id, field: s.field?.field })));
    this.skyCube = ENV.skyCube; this.skyCubeU = ENV.uSkyCube.value;
    this.gun.onPlayerHit = (t) => this.onPlayerHit(t);
    this.flotsam.onScoop = () => { this.crew()?.bark(pick(DECK_BARKS.loot)); };
    this.aiCtx.ocean = this.world.ocean; this.aiCtx.gun = this.gun;
  }

  /** a fresh start at G.location: the player's ship, the run's fleet, merchants on the lanes */
  private reset(p: SailParams) {
    for (const v of this.ships.slice()) this.removeVessel(v);
    this.director.dispose();
    this.director = new Director(this);
    this.gun.clear(); this.flotsam.clear(); this.wildlife.clear();
    this.runRef = G;
    if (p.fresh === '1') G.discovered = ['mercy_rock'];
    if (p.fleet) for (let i = G.fleet.length; i < Math.min(4, +p.fleet); i++) {
      const d = designFor(i % 2 ? 'cutter' : 'sloop'); d.name = ['The Second Helping', 'The Crumb', 'Sauce Boat', 'The Leftover'][i]; d.sailColor = '#e8dcc0';
      G.fleet.push({ design: d, task: 'escort', crewCount: 3 });
    }
    G.ship.damage ??= { sails: 0, railings: [], floors: [], fire: [], flooded: [], missing: [] };
    const v = new Vessel(G.ship, { player: true, faction: 'player', name: G.ship.name });
    this.addVessel(v, null, new DeckCrew(v, 'player'));
    this.player = v;
    this.place(v);
    if (p.heading) v.heading = (+p.heading * Math.PI) / 180;
    this.notch = p.sail != null ? clamp(+p.sail, 0, 2) : 2;
    v.sailSet = v.sail = v.sailOut.value = SEA.notches[this.notch];
    v.u = p.speed != null ? +p.speed : v.spec.speed * 0.55 * v.sail;
    if (p.dmg) { const k = clamp(+p.dmg, 0, 0.95); v.hp = v.maxHp * (1 - k); v.design.hp = Math.round(v.hp); v.design.damage.sails = k * 0.5; for (let i = 0; i < Math.round(k * 8); i++) v.design.damage.railings.push(i * 3); v.refreshDamage(); if (k > 0.6) v.ignite(); }
    this.chart.load();
    this.chart.reveal(v.pos.x, v.pos.z, SEA.fog.reveal);
    this.cam.fit(v);
    this.camPreset(p);
    this.director.start();
    this.lastHour = Math.floor(this.world.hour);
  }

  /** dev params that act after the first frame */
  private devStart(p: SailParams) {
    if (p.enc && ENC_IDS.includes(p.enc as SeaEncounterId)) {
      const v = this.director.spawnEncounter(p.enc as SeaEncounterId, true);
      if (v && p.near === '1') { // alongside, a cable off the beam
        const s = Math.sin(this.player.heading), c = Math.cos(this.player.heading);
        v.pos.set(this.player.pos.x + c * 34 + s * 6, 0, this.player.pos.z - s * 34 + c * 6); v.heading = this.player.heading + 0.25; v.u = 3;
      }
      if (v && p.struck === '1' && v.def) { v.hp = v.maxHp * v.def.surrenderAt * 0.9; v.design.hp = Math.round(v.hp); v.struck = true; v.design.damage.sails = 0.4; v.refreshDamage(); v.u = 1; this.player.u = 2; this.setNotch(0); }
    }
    if (p.anchor === '1') { const s = this.director.anchorable() ?? this.world.nearest(this.player.pos.x, this.player.pos.z).island; if (s) { this.player.u = 0; this.director.dropAnchor(s); } }
    if (p.map === '1') { void this.chart.open(this.chartShips()); this.hud.quiet(true); }
    if (p.spy === '1') this.cam.spyToggle = true;
    this.devAim = p.aim === 'star' ? -1 : p.aim ? 1 : 0;
    this.devFire = p.fire ? 2 : 0;
    if (p.fire === 'star') this.devAim = -1; else if (p.fire) this.devAim ||= 1;
  }

  private camPreset(p: SailParams) {
    const c = this.cam;
    const preset: Record<string, [number, number, number]> = { quarter: [Math.PI - 0.55, 0.2, 1], side: [Math.PI / 2 + 0.2, 0.14, 0.95], bow: [0.55, 0.16, 1], high: [Math.PI - 0.4, 0.75, 2.1], low: [Math.PI - 0.8, 0.02, 0.8], stern: [Math.PI, 0.28, 1.1] };
    const pr = preset[(p.cam as string) || 'quarter'] ?? preset.quarter;
    c.yaw = p.yaw != null ? +p.yaw : pr[0]; c.pitch = p.pitch != null ? +p.pitch : pr[1]; c.dist *= p.dist != null ? +p.dist : pr[2];
    c.snap(this.player);
  }

  /** put her at G.location in water deep enough to float (walking out from the nearest island if not) */
  private place(v: Vessel) {
    const L = G.location;
    let x = L?.x ?? 95, z = L?.z ?? 0, hd = L?.heading ?? 0;
    if (!L || L.kind === 'island' || !Number.isFinite(x) || !Number.isFinite(z)) {
      const d = ISLAND[L?.id] ?? ISLANDS[0]; x = d.x + d.radius + 50; z = d.z; hd = 0;
    }
    const oc = this.world.ocean, need = v.draft + 3.5;
    if (oc.depthAt(x, z) < need) {
      const { island } = this.world.nearest(x, z);
      const cx = island?.def.x ?? 0, cz = island?.def.z ?? 0;
      let a = Math.atan2(x - cx, z - cz), r = Math.max(10, Math.hypot(x - cx, z - cz));
      search: for (let k = 0; k < 80; k++, r += 6) for (const da of [0, 0.35, -0.35, 0.7, -0.7, 1.2, -1.2]) {
        const xx = cx + Math.sin(a + da) * r, zz = cz + Math.cos(a + da) * r;
        if (oc.depthAt(xx, zz) >= need) { x = xx; z = zz; a += da; break search; }
      }
      hd = a + Math.PI / 2; // along the coast, not onto it
    }
    v.pos.set(x, 0, z); v.heading = wrapPi(hd);
    v.vel.set(0, 0, 0); v.u = v.v = v.r = 0;
  }

  // ------------------------------------------------------------------------------------------------ ships
  addVessel(v: Vessel, ai: Ai | null, deck: DeckCrew | null) {
    this.scene.add(v.root);
    this.ships.push(v);
    if (ai) this.ai.set(v, ai);
    if (deck) this.decks.set(v, deck);
    v.onSunk = (s) => this.director.onSunk(s);
    v.onHit = (s, dmg, kind) => this.onVesselHit(s, dmg, kind);
  }

  removeVessel(v: Vessel) {
    const i = this.ships.indexOf(v); if (i >= 0) this.ships.splice(i, 1);
    this.ai.delete(v);
    this.decks.get(v)?.dispose(); this.decks.delete(v);
    v.dispose();
    if (this.director.marked === v) this.director.marked = null;
    for (const o of this.ships) { o.hostileTo.delete(v); if (o.lastHitBy === v) o.lastHitBy = null; const a = this.ai.get(o); if (a?.target === v) a.target = null; }
  }

  crew() { return this.player ? this.decks.get(this.player) ?? null : null; }
  crewCheer() { const d = this.crew(); if (d) d.cheer = 2.4; this.morale(3); }
  morale(delta: number) { if (!G) return; for (const c of [G.captain, ...G.crew]) if (!c.dead) c.morale = clamp((c.morale ?? 60) + delta, 0, 100); }

  setNotch(n: number) {
    n = clamp(Math.round(n), 0, 2);
    if (n === this.notch) return;
    const up = n > this.notch;
    this.notch = n;
    this.player.sailSet = SEA.notches[n];
    if (this.player.anchored && n > 0 && this.director.anchoredAt) this.director.weighAnchor();
    audio.sfx(up ? 'sail_flap' : 'cloth', { vol: 0.75, pos: this.player.pos });
    audio.sfx('rope_creak', { vol: 0.55, delay: 0.18, pos: this.player.pos });
    if (this.barkCd <= 0) { this.barkCd = 6; this.crew()?.bark(up ? (n === 2 ? 'All canvas! Let her run!' : 'Battle sails, aye!') : n === 0 ? 'Furl everything!' : 'Taking in sail!', 'rig'); }
  }

  /** shipwright / beach patch */
  repairPlayer(frac: number) { this.player.repair(frac); }

  /** after a defeat: the ship dragged off the beach at `id` with hpFrac of her hull */
  respawnPlayer(id: string, hpFrac: number) {
    const d = ISLAND[id] ?? ISLANDS[0];
    this.removeVessel(this.player);
    G.ship.hp = Math.max(1, Math.round(G.ship.maxHp * hpFrac));
    G.ship.damage = { sails: 0, railings: [], floors: [], fire: [], flooded: [], missing: [] };
    G.location = { kind: 'sea', id: d.id, x: d.x + d.radius + 45, z: d.z, heading: 0 };
    const v = new Vessel(G.ship, { player: true, faction: 'player', name: G.ship.name });
    this.addVessel(v, null, new DeckCrew(v, 'player'));
    this.player = v;
    this.place(v);
    this.notch = 0; v.sailSet = v.sail = 0;
    this.gun.clear();
    this.cam.fit(v); this.cam.snap(v);
    this.persist();
    this.banner('The Ledger King', d.name, 'Every debt is paid. Every page can be torn.', false);
  }

  persist() {
    if (!G || !this.player) return;
    const p = this.player, { island } = this.world.nearest(p.pos.x, p.pos.z);
    if (p.alive) G.location = { kind: 'sea', id: island?.def.id ?? 'mercy_rock', x: Math.round(p.pos.x * 10) / 10, z: Math.round(p.pos.z * 10) / 10, heading: Math.round(p.heading * 1000) / 1000 };
    p.design.hp = Math.round(p.hp);
    for (const v of this.ships) if (v.faction === 'player' && !v.isPlayer) v.design.hp = Math.round(v.hp);
    this.chart.save();
  }

  releasePointer() { if (document.pointerLockElement) document.exitPointerLock(); }
  private mouseLook() { return document.pointerLockElement === engine.canvas || input.mouse.down[1]; }

  /** big centred slip: discoveries, sightings, prizes */
  banner(kicker: string, title: string, sub: string, bad: boolean) {
    this.bannerEl?.remove();
    const el = h('div', 'sea-banner' + (bad ? ' bad' : ''), ui.layer('hud'));
    h('div', 'sb-k', el, kicker); h('div', 'sb-t', el, title); if (sub) h('div', 'sb-s', el, sub);
    requestAnimationFrame(() => el.classList.add('on'));
    this.bannerEl = el; this.bannerT = 5;
  }

  private chartShips(): ChartShip[] {
    const out: ChartShip[] = [];
    for (const v of this.ships) {
      if (!v.alive) continue;
      const kind: ChartShip['kind'] = v.isPlayer ? 'player' : v.faction === 'player' ? 'fleet' : v.data.hostile ? 'hostile' : 'neutral';
      if (kind !== 'player' && kind !== 'fleet' && v.pos.distanceTo(this.player.pos) > 520) continue;
      out.push({ x: v.pos.x, z: v.pos.z, heading: v.heading, kind, name: v.name });
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------------ per frame
  update(dt: number, realDt: number) {
    if (!this.ready) return;
    if (pauseMenu.poll()) { this.endAim(false); return; }
    const w = this.world, p = this.player;
    this.t += dt;
    if (this.swallow && !input.mouse.down[0]) this.swallow = false;
    // ---- UI that owns the input
    let blocked = uiBlocked() || radial.isOpen || dialogue.isOpen || modes.busy || this.director.busy;
    if (this.chart.isOpen) { if (this.chart.update(realDt, this.chartShips())) { this.hud.quiet(!!this.director.anchoredAt); blocked = true; } }
    else if (!blocked && input.pressed('map')) { this.endAim(false); this.releasePointer(); void this.chart.open(this.chartShips()); this.hud.quiet(true); blocked = true; }
    blocked ||= this.chart.isOpen;
    // ---- the helm, the guns, the glass
    if (!blocked && p.alive && !this.director.boarding) this.controls(dt, realDt);
    else { p.helmIn *= Math.exp(-dt * 4); this.cam.spyOn = false; this.endAim(false); this.hud.prompt(null); }
    this.cam.input(dt, realDt, !blocked && this.mouseLook());
    // ---- weather + clock, then the ships
    w.preUpdate(dt, this.camera, p.pos);
    const ctx = this.aiCtx;
    ctx.dt = dt; ctx.wind.copy(w.wind); ctx.player = p; ctx.ships = this.ships;
    for (const v of this.ships) {
      const ai = this.ai.get(v);
      if (ai && !v.isPlayer && dt > 0) think(v, ai, ctx);
      v.step(dt, w.ocean, ctx.wind);
      w.wallForce(v.pos, _f);
      if (_f.x || _f.z) { v.pos.addScaledVector(_f, dt); if (v.vel.dot(_f) < 0) v.u *= Math.exp(-dt * 0.9); }
    }
    const n = this.ships.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) Vessel.collide(this.ships[i], this.ships[j]);
    this.gun.update(dt, this.ships);
    this.director.update(dt);
    this.devTick(dt);
    // ---- the water: wakes (8 nearest hulls), bow spray
    this.wakes(dt);
    // ---- camera, sky, sea, islands
    this.cam.update(dt, p, w.ocean);
    w.postUpdate(dt, this.camera, p.pos);
    // ---- ships, crews, beasts, flotsam, fx
    const night = w.night, cp = this.camera.position;
    this.deckS.night = night; this.deckS.storm = ENV.uStorm.value as number;
    for (const v of this.ships) {
      v.updateVisual(dt, cp, night);
      const d = this.decks.get(v);
      if (!d || v.sunk) continue;
      const near = v.isPlayer || (v.lod === 'near' && v.pos.distanceToSquared(cp) < SEA.lod.crew * SEA.lod.crew);
      if (near && !d.built) d.build();
      if (d.built) { d.visible(near); if (near) d.update(dt, this.camera, this.deckS); }
    }
    this.wildlife.update(dt, w.hour, p, night);
    this.flotsam.update(dt, p);
    fx.update(dt, this.camera);
    // ---- HUD, sound, the log
    this.hudUpdate(realDt, blocked);
    this.audioUpdate(dt);
    this.bookkeeping(dt, realDt);
  }

  private controls(dt: number, realDt: number) {
    const p = this.player, mv = input.axis2('move');
    // rudder: right = starboard (heading decreases)
    p.helmIn = clamp(-mv.x, -1, 1);
    // sails: W / S step the canvas; pad: D-pad up / down or a flick of the left stick
    let step = input.key('KeyW') || input.key('ArrowUp') ? 1 : input.key('KeyS') || input.key('ArrowDown') ? -1 : 0;
    if (input.device === 'pad') {
      if (input.pressed('card2')) step = 1; else if (input.pressed('card4')) step = -1;
      const y = -mv.y;
      if (!this.flick && Math.abs(y) > 0.82 && Math.abs(y) > Math.abs(mv.x) * 1.5) { this.flick = Math.sign(y); step = this.flick; }
      else if (Math.abs(y) < 0.3) this.flick = 0;
    }
    if (step) this.setNotch(this.notch + step);
    // spyglass: hold RMB, or Z / RS click to toggle
    this.cam.spyOn = input.mouse.down[2] && !input.mouse.overUI;
    if (input.pressed('tactical')) { this.cam.spyToggle = !this.cam.spyToggle; audio.sfx('leather', { vol: 0.5 }); }
    // guns: hold LMB / RT to aim the broadside facing the camera, release to fire
    const want = ((input.mouse.down[0] && !this.swallow && !input.mouse.overUI) || input.trigger(7) > 0.4 || !!this.devAim) && this.cam.spy < 0.3;
    if (want) this.aim(dt);
    else if (this.aiming) this.endAim(true);
    // fleet orders
    if (input.pressed('wheel')) { this.endAim(false); void this.director.fleetWheel(); }
    this.interact(dt);
    void realDt;
  }

  /** aim: the side facing the camera, yaw clamped to the gun arc, elevation from the camera pitch + a soft lock */
  private aim(dt: number) {
    const p = this.player;
    this.aiming = true; this.cam.aiming = true;
    this.aimK = Math.min(1, this.aimK + dt * 5);
    const look = this.cam.lookYaw;
    const side: Side = this.devAim || (wrapPi(look - p.heading) >= 0 ? 1 : -1);
    if (side !== this.aimSide) { this.aimSide = side; audio.sfx('wood_creak', { vol: 0.3, rate: 1.4 }); }
    const beam = Gunnery.beamYaw(p, side);
    let yaw = beam + clamp(wrapPi(look - beam), -SEA.gun.arc, SEA.gun.arc);
    let elev = SEA.gun.maxElev + (SEA.gun.minElev - SEA.gun.maxElev) * clamp((this.cam.pitch + 0.02) / 0.75, 0, 1);
    // soft lock: a ship near the aim line pulls the arc onto her (with lead)
    let best: Vessel | null = null, bd = 0.22;
    for (const v of this.ships) {
      if (v === p || !v.alive || v.faction === 'player') continue;
      const dx = v.pos.x - p.pos.x, dz = v.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > SEA.gun.range * 1.05 || d < 10) continue;
      const off = Math.abs(wrapPi(Math.atan2(dx, dz) - yaw)) - Math.atan2(v.length * 0.5, d);
      if (off < bd && Math.abs(wrapPi(Math.atan2(dx, dz) - beam)) < SEA.gun.arc + 0.05) { bd = off; best = v; }
    }
    if (best) {
      const dx = best.pos.x - p.pos.x, dz = best.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      const tf = Gunnery.timeFor(d, Gunnery.elevFor(d));
      const ax = best.pos.x + (best.vel.x - p.vel.x) * tf, az = best.pos.z + (best.vel.z - p.vel.z) * tf;
      const ty = Math.atan2(ax - p.pos.x, az - p.pos.z), te = Gunnery.elevFor(Math.hypot(ax - p.pos.x, az - p.pos.z));
      const k = 0.75;
      yaw = beam + clamp(wrapPi(yaw + wrapPi(ty - yaw) * k - beam), -SEA.gun.arc, SEA.gun.arc);
      elev = elev + (te - elev) * k;
    }
    this.aimYaw = yaw; this.aimElev = elev;
    this.gun.preview(p, side, yaw, elev, this.aimK, this.gun.canFire(p, side));
  }

  private endAim(fire: boolean) {
    if (!this.aiming) return;
    this.aiming = false; this.cam.aiming = false; this.aimK = 0;
    this.gun.preview(null, 0, 0, 0, 0, false);
    if (!fire || !this.player?.alive) return;
    const p = this.player, s = this.aimSide;
    if (this.gun.fire(p, s, this.aimYaw, this.aimElev)) {
      const d = this.crew(); if (d) d.firing = 0.9;
      if (this.barkCd <= 0 && Math.random() < 0.6) { this.barkCd = 5; d?.bark(pick(DECK_BARKS.fire), 'gun'); }
    } else audio.sfx('ui_error', { vol: 0.35 });
  }

  /** E / X: spyglass mark > grapple (hold) > anchor > weigh anchor */
  private interact(dt: number) {
    const p = this.player, D = this.director;
    if (this.cam.spy > 0.8 && this.spyTarget) {
      const t = this.spyTarget;
      this.hud.prompt({ action: 'interact', text: D.marked === t ? 'Clear the mark' : 'Mark her for the fleet' });
      if (input.pressed('interact')) { D.marked = D.marked === t ? null : t; audio.sfx('stamp', { vol: 0.6 }); if (D.marked) toast(`Marked: ${t.name}`, 'info', { icon: 'eye' }); }
      return;
    }
    const b = D.boardable();
    if (b) {
      const k = D.holdBoard(b, input.down('interact'), dt);
      this.hud.prompt({ action: 'interact', text: b.struck ? `Grapple the ${b.name}: she has struck` : `Hold to grapple the ${b.name}`, hold: k });
      return;
    }
    if (D.anchoredAt && !D.port) {
      this.hud.prompt({ action: 'interact', text: 'Weigh anchor' });
      if (input.pressed('interact')) D.weighAnchor();
      return;
    }
    const s = D.anchorable();
    if (s) {
      this.hud.prompt({ action: 'interact', text: `Drop anchor at ${s.def.name}` });
      if (input.pressed('interact')) { this.endAim(false); D.dropAnchor(s); }
      return;
    }
    if (p.grounded > 0.5 && p.speed < 1) { this.hud.prompt({ action: 'interact', text: 'Aground: put the helm over and set sail to work her off' }); return; }
    this.hud.prompt(null);
  }

  private devTick(dt: number) {
    if (!this.devFire) return;
    this.devFire -= dt;
    if (this.devFire <= 0) {
      this.devFire = 4.6;
      const was = this.devAim; this.aiming = true; this.aimSide = (was || 1) as Side;
      this.endAim(true); this.aiming = false;
    }
  }

  private onPlayerHit(t: Vessel) {
    const d = this.crew();
    if (d && Math.random() < 0.5) d.cheer = Math.max(d.cheer, 1.2);
    if (!t.data.bountied && t.def && !t.data.hostile) {
      t.data.bountied = true;
      const b = t.def.faction === 'admiralty' ? 80 : t.def.faction === 'merchant' ? 30 : 0;
      if (b) { addBounty(b); toast(t.def.faction === 'admiralty' ? 'You fired on the Admiralty!' : 'Piracy on the trade lane!', 'bounty', { sub: `Bounty +${b} G` }); }
    }
  }

  private onVesselHit(v: Vessel, dmg: number, kind: string) {
    if (!v.isPlayer) return;
    const d = this.crew(); if (d) d.hurt = 1;
    if (this.hitBarkCd <= 0) { this.hitBarkCd = 5; d?.bark(pick(kind === 'ground' ? DECK_BARKS.ground : DECK_BARKS.hit)); }
    if (kind === 'ball' && dmg > 8) this.morale(-1);
    if (kind === 'ground') { engine.shake(0.4, 4); input.rumble(0.7, 0.3, 300); audio.sfx('wood_break', { vol: 0.7, pos: v.pos, rate: 0.8 }); }
    if (kind === 'ram') { engine.shake(0.5, 4); input.rumble(0.9, 0.5, 260); }
  }

  // ------------------------------------------------------------------------------------------------ water
  private wakes(dt: number) {
    const oc = this.world.ocean, list = this.wakeList;
    list.length = 0;
    for (const v of this.ships) if (!v.sunk) list.push(v);
    list.sort(this.byCam);
    const m = Math.min(8, list.length);
    for (let i = 0; i < m; i++) {
      const v = list[i];
      _v.set(v.pos.x, oc.level, v.pos.z);
      v.forward(_f);
      oc.addWake(_v, _f, v.beam, clamp(v.speed / 9, 0, 1) * (v.sinking > 0 ? 0.3 : 1), v.length * 0.95);
      // bow spray, heavier as she drives into the swell
      if (v.speed > 3.2 && i < 4 && Math.random() < dt * (v.speed - 2.8) * 0.55) {
        _v.set(v.pos.x + _f.x * v.length * 0.47, 0, v.pos.z + _f.z * v.length * 0.47); _v.y = oc.heightAt(_v.x, _v.z) + 0.3;
        fx.play('spray', _v, { dir: _f, scale: 0.45 + v.speed / 16, vel: v.vel, quiet: true });
      }
    }
    // the player's bow slamming into a crest
    const p = this.player, pr = dt > 0 ? (this.prevPitch - p.pitch) / dt : 0;
    this.prevPitch = p.pitch;
    if (pr > 0.16 && p.speed > 3.5 && Math.random() < 0.5) {
      p.forward(_f); _v.set(p.pos.x + _f.x * p.length * 0.45, 0, p.pos.z + _f.z * p.length * 0.45); _v.y = oc.heightAt(_v.x, _v.z) + 0.4;
      fx.play('splash_small', _v, { scale: 0.5 + p.speed / 20, quiet: true });
      audio.sfx('splash_small', { vol: 0.35, pos: _v, rate: 0.8 + Math.random() * 0.3 });
    }
  }

  // ------------------------------------------------------------------------------------------------ HUD
  private hudUpdate(realDt: number, blocked: boolean) {
    const p = this.player, s = this.hs, w = this.world.wind;
    s.bearing = ((Math.PI - p.heading) % TAU + TAU) % TAU;
    s.knots = p.speed * SEA.knots;
    s.sail = p.sail; s.notch = this.notch;
    s.windRel = wrapPi(p.heading - Math.atan2(-w.x, -w.y));
    s.windMs = w.length(); s.noGo = p.hull.noGo; s.drive = p.drive; s.luff = p.luff;
    s.hull = p.hp; s.maxHull = p.maxHp; s.sailsDmg = p.design.damage?.sails ?? 0;
    s.reload.port = Math.max(0, p.reload[1]); s.reload.star = Math.max(0, p.reload[-1]); s.reload.max = p.reloadMax;
    s.balls.port = p.balls[1]; s.balls.star = p.balls[-1];
    s.armed = this.aiming ? this.aimSide : (wrapPi(this.cam.lookYaw - p.heading) >= 0 ? 1 : -1);
    s.grounded = p.grounded > 0.3; s.anchored = p.anchored; s.struck = !p.alive;
    s.irons = !p.anchored && p.offWind < p.hull.noGo && p.sail > 0.3 && p.speed < 2.6;
    s.morale = this.hud.morale();
    // compass tape marks (pooled)
    let k = 0;
    const marks = s.marks; marks.length = 0;
    const mark = (key: string, x: number, z: number, dist: number, kind: TapeMark['kind'], label: string) => {
      const m = this.markPool[k] ?? (this.markPool[k] = { key: '', bearing: 0, dist: 0, kind: 'island', label: '' });
      m.key = key; m.bearing = Math.atan2(x - p.pos.x, -(z - p.pos.z)); m.dist = dist; m.kind = kind; m.label = label; k++;
      marks.push(m);
    };
    for (const d of ISLANDS) {
      if (!G.discovered.includes(d.id)) continue;
      const dist = Math.hypot(d.x - p.pos.x, d.z - p.pos.z) - d.radius;
      if (dist < 1400) mark(d.id, d.x, d.z, Math.max(0, dist), 'island', d.name);
    }
    for (const v of this.ships) {
      if (v.isPlayer || !v.alive) continue;
      const dist = v.pos.distanceTo(p.pos);
      if (v.faction === 'player') mark('v' + v.id, v.pos.x, v.pos.z, dist, 'fleet', v.name);
      else if (dist < 640) mark('v' + v.id, v.pos.x, v.pos.z, dist, v.data.hostile && !v.struck ? 'hostile' : 'ship', v.name);
    }
    const wp = this.chart.waypoint;
    if (wp) { const dist = Math.hypot(wp.x - p.pos.x, wp.z - p.pos.z); if (dist < 25) { this.chart.waypoint = null; audio.sfx('bell', { vol: 0.5 }); toast('Course reached.', 'info', { icon: 'flag' }); } else mark('wp', wp.x, wp.z, dist, 'waypoint', 'Course'); }
    const loot = this.flotsam.nearest(p.pos);
    if (loot) mark('loot', loot.x, loot.z, loot.distanceTo(p.pos), 'loot', 'Flotsam');
    this.hud.update(realDt, s);
    // spyglass: the ship under the crosshair
    this.spyTarget = null;
    if (this.cam.spy > 0.05) {
      let best: Vessel | null = null, bd = 1;
      for (const v of this.ships) {
        if (v.isPlayer || !v.alive) continue;
        const dx = v.pos.x - p.pos.x, dz = v.pos.z - p.pos.z, d = Math.hypot(dx, dz);
        if (d > SEA.spyReach) continue;
        const off = Math.abs(wrapPi(Math.atan2(dx, dz) - this.cam.spyYaw)) / (Math.atan2(v.length * 0.6 + 4, d) + 0.01);
        if (off < bd) { bd = off; best = v; }
      }
      this.spyTarget = best;
      let info: SpyInfo | null = null;
      if (best) {
        const i = this.spyInfo;
        i.name = best.name; i.title = best.def?.title ?? (best.faction === 'player' ? 'Your fleet' : 'Unknown colours');
        i.faction = best.faction; i.hp = best.hpFrac; i.dist = best.pos.distanceTo(p.pos);
        i.hostile = !!best.data.hostile && !best.struck; i.tagged = this.director.marked === best;
        i.cargo = best.def?.role === 'merchant' ? 'Hold: ' + best.def.cargo.map((c) => ITEMS[c[0]]?.name).filter(Boolean).slice(0, 2).join(', ') : best.struck ? 'Colours struck' : undefined;
        info = i;
      }
      this.hud.spy(this.cam.spy, info);
    } else this.hud.spy(0, null);
    // banner life
    if (this.bannerEl) { this.bannerT -= realDt; if (this.bannerT <= 0) { const el = this.bannerEl; el.classList.remove('on'); this.bannerEl = null; setTimeout(() => el.remove(), 700); } }
    void blocked;
  }

  // ------------------------------------------------------------------------------------------------ sound
  private audioUpdate(dt: number) {
    const p = this.player, cam = this.camera;
    audio.listener(cam.position, cam);
    // music by state: boss / battle / storm / night / adventure / calm
    let hostile = false, boss = false;
    for (const v of this.ships) {
      if (v.isPlayer || !v.alive || v.struck || v.faction === 'player') continue;
      const d = v.pos.distanceTo(p.pos);
      const story = v.def?.id === 'rook' || v.def?.id === 'hesper';
      if (story && d < 420) boss = true;
      if ((v.data.hostile || v.hostileTo.has(p)) && d < SEA.hostileRange) hostile = true;
    }
    const storm = ENV.uStorm.value as number, night = this.world.night;
    const want = !p.alive ? 'battle' : boss ? 'boss' : hostile ? 'battle' : storm > 0.55 ? 'sea_adventure' : night > 0.7 ? 'night' : p.speed > 6.5 ? 'sea_adventure' : 'sea_calm';
    if (want !== this.musicWant) { this.musicWant = want; this.musicT = 0; } else this.musicT += dt;
    const hold = want === 'battle' || want === 'boss' ? 0.6 : this.music === 'battle' || this.music === 'boss' ? 7 : 5;
    if (want !== this.music && (this.musicT > hold || !this.music) && !this.director.busy) { this.music = want; audio.music(want); }
    // ambience beds at 4 Hz
    this.ambT -= dt;
    if (this.ambT > 0) return;
    this.ambT = 0.25;
    const wind = this.world.wind.length(), rain = ENV.uRain.value as number;
    const { dist } = this.world.nearest(p.pos.x, p.pos.z);
    audio.ambience('ocean', 0.5 + storm * 0.3);
    audio.ambience('wind', clamp(wind / 16, 0.1, 0.7) + storm * 0.25);
    audio.ambience('ship_creak', clamp(0.22 + Math.abs(p.heel) * 1.4 + Math.abs(p.r) * 0.6 + storm * 0.25, 0, 0.85) * clamp(1.4 - cam.position.distanceTo(p.pos) / 90, 0.2, 1));
    audio.ambience('storm', storm * 0.8);
    audio.ambience('rain', rain * 0.7);
    audio.ambience('waves_shore', clamp(1 - dist / 160, 0, 1) * 0.55);
  }

  // ------------------------------------------------------------------------------------------------ the log
  private bookkeeping(dt: number, realDt: number) {
    const p = this.player, w = this.world;
    this.barkCd -= dt; this.hitBarkCd -= dt;
    // two lines of banter, the second after a beat
    if (this.pending) { this.pending.t -= dt; if (this.pending.t <= 0) { this.crew()?.barkBy(this.pending.who, this.pending.text); this.pending = null; } }
    this.slowT -= dt;
    if (this.slowT > 0) return;
    this.slowT = 0.5;
    const sdt = 0.5;
    // fleet roster
    const rows: { name: string; order: string; hp: number }[] = [];
    for (const v of this.ships) if (v.faction === 'player' && !v.isPlayer && v.alive) { const a = this.ai.get(v); rows.push({ name: v.name, order: a ? ORDER_NAME[a.mode] ?? a.mode : '', hp: v.hpFrac }); }
    this.hud.fleet(rows);
    // chart: route + fog
    this.chart.track(p.pos.x, p.pos.z);
    this.chart.reveal(p.pos.x, p.pos.z, SEA.fog.reveal);
    for (const v of this.ships) if (v.faction === 'player' && !v.isPlayer && v.alive) this.chart.reveal(v.pos.x, v.pos.z, SEA.fog.reveal * 0.8);
    // carpenters patch her up when nobody is shooting (to 70%)
    const calm = !this.ships.some((v) => v.alive && !v.struck && v.faction !== 'player' && v.data.hostile && v.pos.distanceTo(p.pos) < SEA.repair.calm);
    if (calm && p.alive && p.hp < p.maxHp * 0.7) { p.hp = Math.min(p.maxHp * 0.7, p.hp + SEA.repair.rate * sdt); p.design.hp = Math.round(p.hp); }
    if (calm && p.design.damage.sails > 0) p.design.damage.sails = Math.max(0, p.design.damage.sails - 0.004 * sdt);
    // irons
    const irons = this.hs.irons;
    if (irons && !this.wasIrons && this.barkCd <= 0) { this.barkCd = 6; this.crew()?.bark(pick(DECK_BARKS.irons), 'rig'); }
    this.wasIrons = irons;
    // crew chatter: calm lines and banter pairs
    this.barkT -= sdt;
    if (this.barkT <= 0 && calm) {
      this.barkT = 40 + Math.random() * 50;
      const storm = ENV.uStorm.value as number;
      const d = this.crew();
      if (storm > 0.6) d?.bark(pick(DECK_BARKS.storm));
      else {
        const ids = new Set(G.crew.filter((c) => !c.dead).map((c) => c.id));
        const pairs = BANTER.filter(([a, , b]) => (ids.has(a) || a === 'cap') && (ids.has(b) || b === 'cap'));
        const bt = pairs.length && Math.random() < 0.6 ? pick(pairs) : null;
        if (bt && d) { const sa = bt[0] === 'cap' ? G.captain.id : bt[0]; if (d.barkBy(sa, bt[1])) this.pending = { who: bt[2] === 'cap' ? G.captain.id : bt[2], text: bt[3], t: 3.2 }; }
        else d?.bark(pick(DECK_BARKS.calm));
      }
    }
    // ship's bell at dawn and dusk
    const hr = Math.floor(w.hour);
    if (hr !== this.lastHour) { if (hr === 6 || hr === 18 || hr === 0) audio.sfx('bell', { vol: 0.7, pos: p.pos }); this.lastHour = hr; }
    // where we are (for saves and the next visit)
    this.locT -= sdt;
    if (this.locT <= 0) { this.locT = 2; this.persist(); }
    void realDt;
  }
}

const ORDER_NAME: Partial<Record<Ai['mode'], string>> = { escort: 'Following', hunt: 'Attacking', intercept: 'Closing', hold: 'Holding', scout: 'Scouting', wait: 'Waiting', drift: 'Adrift' };
