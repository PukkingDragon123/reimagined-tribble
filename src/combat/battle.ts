// Battle: one fight, start to finish. Builds the stage (sea / ships / island / ring), the pure sim, bodies, decals,
// camera, presenter, player controls, HUD, card hand and director; runs the frame loop; ends with an outro, the
// haul and the onEnd callback.
//   const b = await startBattle('boarding_pirates', { onEnd: (r) => modes.go('sail', { battle: r }) });
//   b.cards (CardHandHost) · b.director (cutscenes) · b.sim (state) · b.dispose()
import * as THREE from 'three';
import { engine } from '../core/engine';
import { audio } from '../core/audio';
import { input } from '../core/input';
import { G, bus, addGold, addBounty } from '../core/state';
import { pauseMenu, clearWorldLabels } from '../ui';
import { fx } from '../gfx/fx';
import { preloadCreatures } from '../chars/creatures';
import { SHIP_PRESETS } from '../gfx/ship/presets';
import { ENCOUNTERS, type EncounterDef } from '../data/encounters';
import type { ShipDesign } from '../data/types';
import { Sim, type Party } from './sim/sim';
import type { Outcome, Unit, SimEvent } from './sim/types';
import { resetUnitIds } from './sim/units';
import { CardHand } from './cards';
import { Stage } from './view/stage';
import { Decals } from './view/decals';
import { BattleCamera } from './view/camera';
import { Presenter } from './view/presenter';
import { PlayerControl } from './view/player';
import { BattleHud } from './view/hud';
import { Director } from './director';
import { SCRIPTS, type BattleScript } from './scripts';

export interface BattleResult {
  outcome: Outcome; encounter: string;
  /** what was won (foes' purses + the encounter reward on a win) */
  gold: number; bounty: number; xp: number;
  /** battle seconds */
  time: number;
  /** crew ids knocked out / lost at sea / still standing (hp after the fight) */
  ko: string[]; lost: string[]; hp: Record<string, number>;
  kills: number;
}
export interface BattleOpts {
  onEnd?: (r: BattleResult) => void;
  /** default: the run (G.captain, G.crew, G.companions) */
  party?: Party;
  seed?: number;
  /** the captain fights on AI too (demos, soak tests) */
  autoplay?: boolean;
  /** ship designs (default: 'player' = G.ship, else SHIP_PRESETS[name]) */
  designs?: { ally?: ShipDesign; enemy?: ShipDesign; ship?: ShipDesign };
  /** hook engine.onUpdate and run itself (default true); false = the owner calls battle.update(dt, realDt) */
  drive?: boolean;
  /** engine.view(battle.scene, battle.camera) on start (default true) */
  view?: boolean;
  hud?: boolean; music?: boolean;
  /** cutscene / tutorial script (default SCRIPTS[def.id]; null = none) */
  script?: BattleScript | null;
  /** victory / defeat board that waits for Continue (default true) */
  banner?: boolean;
  /** add gold / bounty to the run and write crew HP back (default true when a run exists) */
  applyRewards?: boolean;
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _t = V(), _c = V();
// engine.onResize has no unsubscribe: hook it once and keep the live battle cameras in a set
const CAMS = new Set<BattleCamera>(); let resizeHooked = false;
function trackResize(cam: BattleCamera, on: boolean) {
  if (on) CAMS.add(cam); else CAMS.delete(cam);
  if (on && !resizeHooked) { resizeHooked = true; engine.onResize((w, h) => { for (const c of CAMS) c.aspect(w, h); }); }
}

function designFor(name: string | undefined, fb: ShipDesign): ShipDesign {
  if (!name || name === 'player') return G?.ship ?? SHIP_PRESETS.starter;
  return (SHIP_PRESETS as Record<string, ShipDesign>)[name] ?? fb;
}
function partyFromRun(): Party | undefined {
  if (!G) return undefined;
  return { captain: G.captain ?? null, crew: G.crew ?? [], companions: G.companions ?? [] };
}

export class Battle {
  def: EncounterDef; o: BattleOpts;
  stage = new Stage(); sim!: Sim; cam = new BattleCamera();
  decals!: Decals; presenter!: Presenter; player!: PlayerControl; hud: BattleHud | null = null; director!: Director;
  /** the captain's hand of skill cards (CardHandHost contract: README.md) */
  cards!: CardHand;
  outcome: Outcome | null = null; result: BattleResult | null = null; disposed = false;
  private offUpdate: (() => void) | null = null; private ending = false; private kills = 0;
  /** the 3D card hand (src/cards) once mounted */
  hand: { update(dt: number): void; dispose(): void; readonly blocksPointer: boolean; readonly busy?: boolean; visible?: boolean } | null = null;
  /** slide the card hand away (cutscenes, the end board) or back */
  showHand(on: boolean) { if (this.hand && 'visible' in this.hand) this.hand.visible = on; }
  /** a card is armed / animating: Esc and pad B belong to the hand */
  get cardsBusy() { return !!this.hand?.busy; }
  private offHand: (() => void) | null = null;
  /** pauseMenu.poll() unless the card hand owns Esc this frame; true while paused */
  pausePoll() { return this.cardsBusy ? pauseMenu.isOpen : pauseMenu.poll(); }
  private focus = V(); private started = false;

  get scene() { return this.stage.scene; }
  get camera() { return this.cam.cam; }

  constructor(def: EncounterDef | string, o: BattleOpts = {}) {
    const d = typeof def === 'string' ? ENCOUNTERS[def] : def; if (!d) throw new Error('unknown encounter ' + def);
    this.def = d; this.o = o;
    const A = d.arena as { kind: string; ally?: string; enemy?: string; ship?: string };
    const designs = o.designs ?? { ally: designFor(A.ally, SHIP_PRESETS.starter), enemy: designFor(A.enemy ?? 'brig', SHIP_PRESETS.brig), ship: designFor(A.ship, SHIP_PRESETS.sloop) };
    this.stage.prepare(d);
    resetUnitIds();
    const party = o.party ?? partyFromRun();
    this.sim = new Sim({ def: d, seed: o.seed ?? ((Math.random() * 1e9) | 0), party, designs, autoplay: !!o.autoplay, ground: this.stage.ground, center: this.stage.center });
    if (!party) console.warn('[combat] no party: foes only');
    this.stage.build(this.sim);
    this.decals = new Decals(this.stage);
    this.presenter = new Presenter(this.sim, this.stage, this.decals);
    this.cards = new CardHand(this.sim, party?.captain?.skills ?? []);
    this.player = new PlayerControl(this.sim, this.cam, this.stage, this.decals, this.presenter, this.cards);
    this.player.onRetreat = () => this.retreat();
    this.director = new Director(this);
    // bodies for everyone already spawned
    for (const e of this.sim.events) if (e.type === 'spawn') this.presenter.body(e.u);
    this.sim.events.length = 0;
    fx.ground = this.stage.groundAt;
    this.cam.aspect(innerWidth, innerHeight);
  }

  /** load what the fight needs, frame the camera, start the music and (if any) the script */
  async start(): Promise<this> {
    const sim = this.sim;
    const creatures = [...new Set(sim.units.map((u) => u.creature).filter(Boolean) as string[])];
    try { await Promise.race([Promise.all([preloadCreatures(creatures as never), ...[...this.presenter.bodies.values()].map((b) => b.ready)]), new Promise((r) => setTimeout(r, 9000))]); } catch (e) { console.warn('[combat] preload', e); }
    if (this.disposed) return this;
    if (this.o.hud !== false) { this.hud = new BattleHud(sim, this.cards, this.cam, this.presenter, this.player); this.mountCards(); }
    this.cam.snap(this.camTarget(_t));
    if (this.o.view !== false) engine.view(this.stage.scene, this.cam.cam);
    if (this.o.music !== false) {
      audio.music(this.def.music ?? (sim.units.some((u) => u.boss && u.team === 1) ? 'boss' : 'battle'));
      for (const a of this.def.ambience ?? []) audio.ambience(a, a === 'crowd' ? 0.8 : 0.6);
    }
    if (this.o.drive !== false) this.offUpdate = engine.onUpdate((dt, realDt) => this.update(dt, realDt));
    trackResize(this.cam, true);
    this.started = true;
    bus.emit('battle:start', this);
    // an encounter's opening bark
    const lead = sim.units.find((u) => u.team === 1 && (u.boss || u.kind === 'boss')) ?? sim.units.find((u) => u.team === 1);
    if (lead?.barks.aggro?.length) setTimeout(() => !this.disposed && this.presenter.bark(lead, lead.barks.aggro![0]), 900);
    const script = this.o.script === null ? null : this.o.script ?? SCRIPTS[this.def.id];
    if (script) this.runScript(script);
    return this;
  }

  /** the 3D card hand (src/cards) when it is installed; else the HUD's slots stay */
  private mountCards() {
    const mods = import.meta.glob('../cards/index.ts') as Record<string, () => Promise<Record<string, unknown>>>;
    const load = mods['../cards/index.ts']; if (!load || !this.hud) return;
    this.hud.showCards = false; // no flash of the fallback slots while the hand's chunk loads
    const fallback = () => { if (!this.disposed && this.hud && !this.hand) this.hud.showCards = true; };
    load().then((m) => {
      const make = (m.createHand ?? m.cardHand ?? m.hand) as ((host: unknown, o: unknown) => NonNullable<Battle['hand']>) | undefined;
      if (!make || this.disposed || !this.hud) { fallback(); return; }
      try {
        const hand = make(this.cards, { camera: this.cam.cam }); this.hand = hand;
        this.hud.showCards = false;
        this.player.pointerBlocked = () => hand.blocksPointer; this.player.cardsBusy = () => !!hand.busy;
        this.offHand = engine.onUpdate((_dt, realDt) => hand.update(realDt));
      } catch (e) { console.warn('[combat] card hand', e); this.hand = null; fallback(); }
    }).catch(fallback);
  }

  private async runScript(s: BattleScript) {
    this.director.running = true;
    try { const r = await s(this.director, this); if (r && !this.sim.outcome) this.sim.end(r); }
    catch (e) { console.error('[combat] script', e); if (!this.sim.outcome) this.sim.end('win'); }
    finally { this.director.running = false; }
  }

  // ================================================================== frame
  update(dt: number, realDt: number) {
    if (this.disposed || !this.started) return;
    if (this.pausePoll()) return;
    const sim = this.sim;
    this.player.update(dt, realDt);
    sim.step(dt);
    const E = sim.events;
    for (let i = 0; i < E.length; i++) { const e = E[i]; this.director.dispatch(e); this.onEvent(e); }
    this.presenter.drain();
    this.presenter.update(dt);
    this.cam.update(realDt, this.camTarget(_t));
    this.stage.update(dt, this.cam.cam, this.cam.focus);
    this.decals.update(dt, this.cam.yaw);
    fx.update(dt, this.cam.cam);
    audio.listener(this.cam.focus, this.cam.cam);
    this.cards.tick(realDt);
    this.hud?.update(dt, realDt);
    this.director.update(realDt);
    if (sim.outcome && !this.ending) this.finish(sim.outcome);
  }

  private onEvent(e: SimEvent) {
    switch (e.type) {
      case 'death': this.kills++; bus.emit('battle:death', e.u); break;
      case 'ko': bus.emit('battle:ko', e.u); break;
      case 'wave': bus.emit('battle:wave', e.index); break;
      case 'skill': if (e.u.team === 0) bus.emit('battle:card', e.id, e.u); break;
    }
  }

  /** camera aim: the captain, pulled toward the brawl around them, a little toward the cursor */
  private camTarget(out: THREE.Vector3) {
    const sim = this.sim; const cap = sim.captain; const st = this.stage;
    if (cap && (cap.alive || !sim.outcome)) {
      const b = this.presenter.bodies.get(cap.id); out.copy(b && !b.ragdolled ? b.root.position : st.toVisual(cap.region, cap.pos, out));
      let n = 0; _c.set(0, 0, 0);
      for (const u of sim.units) if (u.alive && u.team === 1 && Math.hypot(u.pos.x - cap.pos.x, u.pos.z - cap.pos.z) < 11) { _c.x += u.pos.x; _c.z += u.pos.z; n++; }
      if (n) { _c.divideScalar(n); out.x += (_c.x - out.x) * 0.28; out.z += (_c.z - out.z) * 0.28; }
      if (this.player.hasGround && !this.cam.tactical) { out.x += (this.player.ground.x - out.x) * 0.12; out.z += (this.player.ground.z - out.z) * 0.12; }
    } else {
      let n = 0; out.set(0, 0, 0);
      for (const u of sim.units) if (u.alive) { out.add(u.pos); n++; }
      if (n) out.divideScalar(n); else out.copy(sim.arena.center);
    }
    // compose for the HUD: the brawl sits a little above screen centre, clear of the card hand along the bottom
    if (!this.cam.tactical) { const k = 1.1 * (this.cam.dist / 15.5); out.x += Math.sin(this.cam.yaw) * k; out.z += Math.cos(this.cam.yaw) * k; }
    if (this.cam.tactical) out.lerp(_c.copy(sim.arena.center).setY(out.y), 0.5);
    out.y = Math.max(out.y, sim.arena.seaLevel) + 0.9;
    this.focus.copy(out);
    return out;
  }

  // ================================================================== ending
  /** hold R: escape if the encounter allows it, else rally the crew to the captain */
  retreat() {
    const sim = this.sim; if (sim.outcome) return;
    if (this.def.canRetreat !== false && !this.director.running) { this.presenter.onCallout('Retreat!', null, 'wave'); sim.end('retreat'); return; }
    for (const u of this.player.roster()) sim.command(u, 'follow', sim.captain, null);
    this.presenter.onCallout('No way out: regroup!', null, 'info');
  }

  private async finish(outcome: Outcome) {
    this.ending = true; this.outcome = outcome;
    const sim = this.sim; const loot = sim.loot; const R = this.def.rewards;
    const win = outcome === 'win';
    const res: BattleResult = {
      outcome, encounter: this.def.id,
      gold: Math.round(loot.gold + (win ? R?.gold ?? 0 : 0)), bounty: Math.round(loot.bounty + (win ? R?.bounty ?? 0 : 0)), xp: Math.round(loot.xp + (win ? R?.xp ?? 0 : 0)),
      time: +sim.t.toFixed(1), ko: [], lost: [], hp: {}, kills: this.kills,
    };
    for (const u of sim.units) if (u.team === 0 && u.crewId) {
      if (u.state === 'lost') res.lost.push(u.crewId); else if (!u.alive) res.ko.push(u.crewId);
      res.hp[u.crewId] = Math.max(u.alive ? 1 : 0, Math.round(u.hp));
    }
    this.result = res;
    // outro: slow the last moment, let it breathe
    this.player.enabled = false; input.padCursor = false;
    engine.slowmo(outcome === 'lose' ? 0.2 : 0.35, 1.3);
    audio.sfx(win ? 'stinger_victory' : outcome === 'lose' ? 'stinger_defeat' : 'whoosh', { vol: 0.9 });
    if (win) { for (const u of sim.units) if (u.alive && u.team === 0 && u.kind !== 'companion') setTimeout(() => !this.disposed && this.presenter.body(u).play('cheer'), 600 + Math.random() * 500); }
    await new Promise((r) => setTimeout(r, 1700));
    if (this.disposed) return;
    if (this.o.applyRewards !== false && G) this.apply(res);
    const A = this.def.arena.kind;
    const sub = !win ? '' : A === 'ring' ? 'The crowd roars your name. Mostly spelled right.' : A === 'island' ? 'The island goes quiet. Somewhere, a crab sulks.' : 'The deck is yours.';
    this.showHand(false);
    if (this.hud && this.o.banner !== false) await this.hud.banner(outcome, { gold: res.gold, bounty: res.bounty, xp: res.xp }, sub);
    bus.emit('battle:end', res);
    try { this.o.onEnd?.(res); } catch (e) { console.error('[combat] onEnd', e); }
  }

  /** write the fight back into the run */
  private apply(r: BattleResult) {
    if (r.outcome === 'win') { if (r.gold) addGold(r.gold); if (r.bounty) addBounty(r.bounty); }
    G.stats.battles = (G.stats.battles ?? 0) + 1;
    const all = [G.captain, ...G.crew];
    for (const m of all) {
      if (!m) continue; const hp = r.hp[m.id]; if (hp == null) continue;
      m.hp = Math.max(1, Math.min(m.maxHp, hp));
      if (r.outcome === 'win' && r.xp) m.xp = (m.xp ?? 0) + Math.round(r.xp / Math.max(1, all.length));
    }
    for (const a of G.companions) { const u = this.sim.units.find((x) => x.kind === 'companion' && x.name === a.name); if (u) a.hp = Math.max(1, Math.round(u.hp)); }
  }

  dispose() {
    if (this.disposed) return; this.disposed = true;
    this.offUpdate?.(); this.offUpdate = null; trackResize(this.cam, false);
    this.offHand?.(); this.offHand = null; try { this.hand?.dispose(); } catch (e) { console.warn('[combat] card hand dispose', e); } this.hand = null;
    input.padCursor = false;
    this.hud?.dispose(); this.presenter.dispose(); this.decals.dispose(); this.stage.dispose();
    clearWorldLabels(); fx.ground = null; engine.letterbox(false); engine.grading({ desat: 0 });
  }
}

/** Build a battle and start it. Resolves once it is loaded and running. */
export async function startBattle(def: EncounterDef | string, o: BattleOpts = {}): Promise<Battle> {
  const b = new Battle(def, o);
  await b.start();
  return b;
}

export type { Unit };
