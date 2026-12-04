// The sea director: who is out there and what happens. Bounty-driven Bluecoat patrols (Lt. Hesper Vane's hail:
// inspect / bribe / run / fight), Hesper's own cutter later, Rook Marrowby's Magpie's Due (hail, duel at sea,
// boarding, the Magpie as a prize), merchants on the trade lanes (chase, cripple, plunder), raiders who board you.
// Grapple + boarding hand-off to the combat mode and the return (plunder, prize ship to G.fleet, scuttle, cut loose),
// anchoring at islands (save pages, ashore, shipwright, market), discovery, fleet orders, defeat.
import * as THREE from 'three';
import { modes } from '../core/modes';
import { engine } from '../core/engine';
import { audio } from '../core/audio';
import { save } from '../core/save';
import { G, addGold, addBounty, invAdd, flag } from '../core/state';
import { clamp, wrapPi } from '../core/util';
import { ISLAND, ISLANDS } from '../data/islands';
import { ITEMS } from '../data/items';
import { ENCOUNTERS } from '../data/encounters';
import { HESPER_STOP, ROOK_INTRO, ROOK_DEFEAT } from '../data/story';
import { SEA, SEA_SHIPS, SEA_ENCOUNTERS, MERCHANT_NAMES, TRADE_LANES, PORTS, DECK_BARKS, FLEET_ORDERS, type SeaEncounterId, type FleetOrder } from '../data/sea';
import type { DialogueLine } from '../data/types';
import { dialogue, radial, panel, button, poster, toast, h, ui, type Panel } from '../ui';
import { Vessel, designFor } from './vessel';
import { newAi, type AiMode } from './ai';
import { DeckCrew } from './deck';
import type { SeaIsland } from './world';
import type { SailMode } from './sail';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const rint = (a: number, b: number) => Math.floor(a + Math.random() * (b - a + 1));
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const ROPE = new THREE.MeshStandardMaterial({ color: '#8a6e4a', roughness: 0.95, metalness: 0 });

interface Boarding { t: Vessel; hold: number; ropes: THREE.Mesh[]; time: number; enc: string; launched: boolean }

export class Director {
  /** active story / encounter ships by encounter id */
  active = new Map<SeaEncounterId, Vessel>();
  boarding: Boarding | null = null;
  anchoredAt: SeaIsland | null = null;
  port: Panel | null = null;
  busy = false;
  private t = 0; private tick = 0; private settle = 25;
  private merchantCd = 20; private lastHour = -1;
  private giveUp = 0;
  private sinkT = -1;
  /** the spyglass-marked target for fleet orders */
  marked: Vessel | null = null;

  constructor(readonly m: SailMode) {}

  // ------------------------------------------------------------------------------------------------ spawning
  /** a sea spot at `dist` m from the player, deep, inside the world, clear of islands */
  private spot(dist: number, bias = 0): THREE.Vector3 | null {
    const p = this.m.player;
    for (let k = 0; k < 24; k++) {
      const a = p.heading + Math.PI + bias + (Math.random() - 0.5) * (k < 8 ? 2.2 : Math.PI * 2);
      const x = p.pos.x + Math.sin(a) * dist, z = p.pos.z + Math.cos(a) * dist;
      if (Math.hypot(x, z) > SEA.wall.soft - 40) continue;
      if (this.m.world.ocean.depthAt(x, z) < 14) continue;
      if (ISLANDS.some((d) => Math.hypot(d.x - x, d.z - z) < d.radius + 70)) continue;
      return new THREE.Vector3(x, 0, z);
    }
    return null;
  }

  spawnShip(defId: string, at: THREE.Vector3, heading: number, mode: AiMode): Vessel {
    const def = SEA_SHIPS[defId];
    const design = designFor(def.design);
    if (def.name) design.name = def.name;
    if (def.role === 'merchant') design.name = pick(MERCHANT_NAMES);
    const v = new Vessel(design, { def, name: design.name });
    v.pos.copy(at); v.heading = heading; v.u = v.spec.speed * 0.45;
    v.speedMul = def.role === 'merchant' ? 0.8 : def.role === 'rival' ? 1.0 : def.role === 'hesper' ? 0.92 : 0.94;
    this.m.addVessel(v, newAi(mode, { target: this.m.player }), new DeckCrew(v, def.deck, def.captain));
    return v;
  }

  spawnEncounter(id: SeaEncounterId, close = false) {
    const E = SEA_ENCOUNTERS[id];
    const at = this.spot(close ? 190 : E.spawn[0] + Math.random() * (E.spawn[1] - E.spawn[0]), close ? -Math.PI / 2 : 0);
    if (!at) return null;
    const p = this.m.player;
    const toward = Math.atan2(p.pos.x - at.x, p.pos.z - at.z);
    const shipId = pick(E.ships);
    const mode: AiMode = id === 'merchant' ? 'lane' : E.hostile ? 'hunt' : 'intercept';
    const v = this.spawnShip(shipId, at, toward, mode);
    const ai = this.m.ai.get(v)!;
    if (id === 'merchant') { ai.lane = pick(TRADE_LANES); ai.laneI = Math.floor(Math.random() * ai.lane.length); v.heading = toward + Math.PI / 2; }
    else { ai.guns = E.hostile; v.data.hostile = E.hostile; this.active.set(id, v); }
    v.data.enc = id;
    if (id !== 'merchant') {
      this.m.banner(id === 'rook' ? 'The Gilded Gull' : id === 'patrol' ? 'Azure Admiralty' : id === 'hesper' ? 'Lt. Hesper Vane' : 'Raiders', v.name, E.sighted, E.hostile);
      audio.sfx('bell', { vol: 0.7 });
      this.m.crew()?.bark(id === 'pirate' ? 'Black flag off the stern!' : 'Sail ho!', 'rig');
    }
    return v;
  }

  /** startup: merchants on the lanes, the run's fleet in formation */
  start() {
    for (let i = 0; i < SEA.merchants.n; i++) this.spawnMerchant(true);
    this.syncFleet();
  }
  private spawnMerchant(initial = false) {
    const lane = pick(TRADE_LANES);
    const i0 = Math.floor(Math.random() * lane.length), a = ISLAND[lane[i0]], b = ISLAND[lane[(i0 + 1) % lane.length]];
    if (!a || !b) return;
    const t = 0.3 + Math.random() * 0.4;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    if (!initial && Math.hypot(x - this.m.player.pos.x, z - this.m.player.pos.z) < 260) return;
    if (this.m.world.ocean.depthAt(x, z) < 12) return;
    const v = this.spawnShip(Math.random() < 0.55 ? 'merchant_sloop' : 'merchant_brig', new THREE.Vector3(x, 0, z), Math.atan2(b.x - a.x, b.z - a.z), 'lane');
    const ai = this.m.ai.get(v)!; ai.lane = lane; ai.laneI = (i0 + 1) % lane.length; ai.guns = false;
    v.data.enc = 'merchant';
  }

  /** fleet ships from G.fleet that are not at sea yet */
  syncFleet() {
    if (!G) return;
    G.fleet.forEach((f, i) => {
      if (this.m.ships.some((v) => v.design === f.design)) return;
      const p = this.m.player;
      const sh = Math.sin(p.heading), ch = Math.cos(p.heading), side = i % 2 ? 1 : -1, rank = Math.floor(i / 2) + 1;
      const at = new THREE.Vector3(p.pos.x - sh * (20 + rank * 18) + ch * side * (10 + rank * 7), 0, p.pos.z - ch * (20 + rank * 18) - sh * side * (10 + rank * 7));
      const v = new Vessel(f.design, { faction: 'player', name: f.design.name });
      v.pos.copy(at); v.heading = p.heading; v.u = p.u;
      const mode: AiMode = f.task === 'idle' ? 'hold' : f.task === 'explore' ? 'scout' : 'escort';
      this.m.addVessel(v, newAi(mode, { slot: i }), new DeckCrew(v, 'pirate'));
      v.data.fleet = i;
    });
  }

  // ------------------------------------------------------------------------------------------------ per frame
  update(dt: number) {
    this.t += dt; this.settle -= dt;
    const m = this.m, p = m.player;
    if (this.sinkT >= 0) { this.sinkT += dt; if (this.sinkT > 4.5) { this.sinkT = -1; this.defeated(); } return; }
    if (!p.alive && p.sinking > 0 && this.sinkT < 0) { this.sinkT = 0; engine.slowmo(0.35, 2.5); audio.sfx('stinger_defeat', { vol: 0.9 }); m.crew()?.bark('Abandon ship!'); return; }
    this.boardStep(dt);
    // ---- hails
    for (const [id, v] of this.active) {
      const E = SEA_ENCOUNTERS[id], ai = m.ai.get(v);
      if (!v.alive || !ai) { if (v.sunk || !m.ships.includes(v)) this.active.delete(id); continue; }
      const d = v.pos.distanceTo(p.pos);
      if (E.hail && !v.data.hailed && ai.mode === 'intercept' && d < (E.hailRange ?? 110) && !this.busy && !this.port) this.hail(v, id);
      if (v.data.fleeing) {
        if (d > SEA.patrol.giveUp) { this.giveUp += dt; if (this.giveUp > SEA.patrol.giveUpTime) { ai.mode = 'leave'; v.data.fleeing = false; v.data.hostile = false; toast('The Bluecoats lose you in the swell.', 'good'); flag('patrolCd', SEA.patrol.cooldown); } }
        else this.giveUp = 0;
      }
      if (ai.mode === 'leave' && d > 650) { m.removeVessel(v); this.active.delete(id); }
    }
    // ---- slow checks (twice a second)
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.5;
      this.slow(0.5);
    }
  }

  private slow(dt: number) {
    const m = this.m, p = m.player;
    if (!G) return;
    // cooldowns live in the run (persist through saves)
    for (const k of ['patrolCd', 'rookCd', 'pirateCd', 'hesperCd']) if (+(G.flags[k] ?? 0) > 0) G.flags[k] = Math.max(0, +(G.flags[k] as number) - dt);
    // ---- discovery
    for (const s of m.world.islands) {
      if (G.discovered.includes(s.def.id)) continue;
      const d = Math.hypot(s.def.x - p.pos.x, s.def.z - p.pos.z) - s.def.radius;
      let seen = d < SEA.discover;
      if (!seen && m.cam.spy > 0.8 && d < SEA.spyReach) {
        const b = Math.atan2(s.def.x - p.pos.x, s.def.z - p.pos.z);
        seen = Math.abs(wrapPi(b - m.cam.spyYaw)) < Math.atan2(s.def.radius, d + s.def.radius) + 0.05;
      }
      if (seen) this.discover(s.def.id);
    }
    // ---- encounters (not while settling in, anchored, boarding or in a dialogue)
    if (this.settle > 0 || this.anchoredAt || this.boarding || this.busy) return;
    const hostile = m.ships.some((v) => v.alive && v.data.hostile && !v.struck && v.pos.distanceTo(p.pos) < 500);
    const home = Math.hypot(p.pos.x, p.pos.z);
    if (!hostile) {
      // the Admiralty: a patrol once the bounty passes the threshold, again only after it has grown by 250
      const lastB = +(G.flags.patrolBounty ?? 0);
      if (G.bounty >= SEA.patrol.bounty && !this.active.has('patrol') && !+(G.flags.patrolCd ?? 0) && G.bounty >= lastB + (lastB ? 250 : 0)) {
        if (this.spawnEncounter('patrol')) { G.flags.patrolBounty = G.bounty; G.flags.patrolCd = SEA.patrol.cooldown; return; }
      }
      if (G.bounty >= SEA.hesper.bounty && G.flags.hesperMet && !G.flags.hesperDuelDone && !this.active.has('hesper') && !+(G.flags.hesperCd ?? 0)) { this.spawnEncounter('hesper'); G.flags.hesperCd = 600; return; }
      const rookReady = G.bounty >= SEA.rook.bounty || G.day >= SEA.rook.day || G.discovered.length >= SEA.rook.discovered;
      if (rookReady && !G.flags.rookDefeated && !this.active.has('rook') && !+(G.flags.rookCd ?? 0)) { this.spawnEncounter('rook'); G.flags.rookCd = 500; return; }
    }
    // raiders: a roll per in-game hour far from home
    const hr = Math.floor(m.world.hour);
    if (hr !== this.lastHour) {
      if (this.lastHour >= 0 && !hostile && home > SEA.pirates.minDist && !+(G.flags.pirateCd ?? 0) && Math.random() < SEA.pirates.chancePerHour) { this.spawnEncounter('pirate'); G.flags.pirateCd = SEA.pirates.cooldown; }
      this.lastHour = hr;
    }
    // merchants keep the lanes busy
    this.merchantCd -= dt;
    const merch = m.ships.filter((v) => v.def?.role === 'merchant' && v.alive).length;
    if (merch < SEA.merchants.n && this.merchantCd <= 0) { this.merchantCd = SEA.merchants.respawn; this.spawnMerchant(); }
  }

  discover(id: string) {
    if (!G || G.discovered.includes(id)) return;
    G.discovered.push(id);
    const d = ISLAND[id];
    this.m.chart.reveal(d.x, d.z, d.radius + 60);
    this.m.banner('Discovered', d.name, d.blurb.split('.')[0] + '.', false);
    audio.sfx('stinger_discovery', { vol: 0.9 });
    this.m.crew()?.bark(pick(DECK_BARKS.land), 'rig');
  }

  // ------------------------------------------------------------------------------------------------ hails
  private async hail(v: Vessel, id: SeaEncounterId) {
    const m = this.m, ai = m.ai.get(v)!;
    v.data.hailed = true; this.busy = true;
    ai.mode = 'wait';
    m.releasePointer();
    // frame both ships
    _v.copy(v.pos).add(m.player.pos).multiplyScalar(0.5);
    const side = Math.atan2(v.pos.x - m.player.pos.x, v.pos.z - m.player.pos.z) + Math.PI / 2;
    _w.set(_v.x + Math.sin(side) * 70, 18, _v.z + Math.cos(side) * 70);
    m.cam.cinematic(_v.setY(6), _w, 60);
    engine.letterbox(true);
    const script = id === 'patrol' ? HESPER_STOP : ROOK_INTRO;
    const res = await dialogue.play(script.lines);
    engine.letterbox(false); m.cam.endCinematic();
    this.busy = false;
    if (!v.alive) return;
    if (id === 'rook') { ai.mode = 'hunt'; ai.guns = true; v.data.hostile = true; m.crew()?.bark('He\'s running out his guns!'); return; }
    // the Admiralty's terms
    flag('hesperMet', true);
    const line = script.lines.find((l) => l.choices?.length);
    const choice = line && res.last >= 0 ? line.choices[res.last] : null;
    const eff = choice?.effect ?? (res.last === 0 ? 'inspect' : 'flee');
    if (eff === 'inspect' || (res.last === 0 && !choice?.effect)) {
      let lost = 0;
      for (const c of G.cargo.slice()) if (SEA.contraband.includes(c.id)) { lost += c.qty; G.cargo.splice(G.cargo.indexOf(c), 1); }
      toast(lost ? `The Bluecoats confiscate ${lost} crate${lost > 1 ? 's' : ''} of contraband.` : 'The Bluecoats find nothing but crumbs and a very old egg.', lost ? 'bad' : 'info');
      ai.mode = 'leave'; flag('patrolCd', SEA.patrol.cooldown);
    } else if (eff === 'bribe100') {
      if (G.gold >= 100) { addGold(-100); toast('Hesper pockets the gold. "This never happened."', 'gold'); ai.mode = 'leave'; flag('patrolCd', SEA.patrol.cooldown * 1.5); audio.sfx('coins_big', { vol: 0.7 }); }
      else { toast('You do not have 100 G. Hesper is not amused.', 'bad'); this.goHostile(v); }
    } else if (eff === 'fight') { this.goHostile(v); addBounty(50); }
    else { this.goHostile(v); v.data.fleeing = true; this.giveUp = 0; toast('Run for it! Lose them past 500 m.', 'info'); }
  }
  private goHostile(v: Vessel) {
    const ai = this.m.ai.get(v); if (!ai) return;
    ai.mode = 'hunt'; ai.guns = true; v.data.hostile = true; ai.target = this.m.player;
    this.m.crew()?.bark('Here they come!');
  }

  // ------------------------------------------------------------------------------------------------ boarding
  /** a ship alongside we could grapple (close, slow, not ours) */
  boardable(): Vessel | null {
    const p = this.m.player;
    if (!p.alive || this.boarding || p.speed > SEA.board.speed) return null;
    let best: Vessel | null = null, bd = 1e9;
    for (const v of this.m.ships) {
      if (v === p || v.faction === 'player' || !v.alive) continue;
      const c = v.pos.distanceTo(p.pos);
      const gap = c - (v.beam + p.beam) * 0.5 - Math.min(v.length, p.length) * 0.22;
      if (gap > SEA.board.gap) continue;
      _v.subVectors(v.vel, p.vel);
      if (_v.length() > SEA.board.relSpeed) continue;
      if (gap < bd) { bd = gap; best = v; }
    }
    return best;
  }

  /** hold-to-grapple (called by the mode while interact is held) */
  holdBoard(v: Vessel, held: boolean, dt: number) {
    if (this.boarding) return 0;
    if (!held) { v.data.hold = 0; return 0; }
    const k = ((v.data.hold as number) ?? 0) + dt / SEA.board.hold;
    v.data.hold = k;
    if (k >= 1) { v.data.hold = 0; this.grapple(v); }
    return Math.min(1, k);
  }

  private grapple(t: Vessel) {
    const enc = t.def?.board ?? 'boarding_pirates';
    this.boarding = { t, hold: 0, ropes: [], time: 0, enc, launched: false };
    audio.sfx('rope_twang', { vol: 0.9 }); audio.sfx('shout', { vol: 0.8, delay: 0.2 });
    this.m.crew()?.bark('Grapples away!');
    t.data.hostile = true; t.hostileTo.add(this.m.player);
    const ai = this.m.ai.get(t); if (ai) ai.mode = 'wait';
    if (t.def?.role === 'merchant' && !t.def.fights) addBounty(40);
  }

  private boardStep(dt: number) {
    const B = this.boarding; if (!B) return;
    const p = this.m.player, t = B.t;
    B.time += dt;
    // haul the hulls together
    const dx = t.pos.x - p.pos.x, dz = t.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1;
    const want = (t.beam + p.beam) * 0.5 + 1.2;
    if (d > want) { const k = Math.min(1, dt * 1.2) * (d - want) * 0.5; p.pos.x += (dx / d) * k * 0.4; p.pos.z += (dz / d) * k * 0.4; t.pos.x -= (dx / d) * k * 0.6; t.pos.z -= (dz / d) * k * 0.6; }
    p.sailSet = 0; t.sailSet = 0; p.u *= Math.exp(-dt); t.u *= Math.exp(-dt);
    this.drawRopes(B);
    if (B.time > 2.2 && !B.launched) {
      B.launched = true;
      const merchantSurrender = t.def?.role === 'merchant' && !t.def.fights;
      if (merchantSurrender) { this.cutRopes(); this.boarding = null; void this.claim(t, 'surrender'); return; }
      this.m.persist();
      if (modes.has('combat') && ENCOUNTERS[B.enc]) {
        modes.go('combat', { enc: B.enc, ret: 'sail', retParams: { board: String(t.id), enc: B.enc } }, { transition: 'ink' });
      } else { // no battle system installed: the crew settles it with a brawl off-screen
        const win = Math.random() < 0.8;
        const R = ENCOUNTERS[B.enc]?.rewards;
        if (win && R) { addGold(R.gold); addBounty(R.bounty); }
        this.onBattle({ board: String(t.id), battle: { outcome: win ? 'win' : 'retreat', encounter: B.enc, gold: R?.gold ?? 0, bounty: R?.bounty ?? 0, xp: R?.xp ?? 0 } });
      }
    }
  }

  private drawRopes(B: Boarding) {
    const p = this.m.player, t = B.t;
    const n = 3;
    for (let i = 0; i < n; i++) {
      const f = (i - 1) * 0.28;
      p.root.updateMatrixWorld(); t.root.updateMatrixWorld();
      const side = Math.sign((t.pos.x - p.pos.x) * Math.cos(p.heading) - (t.pos.z - p.pos.z) * Math.sin(p.heading)) || 1;
      const a = p.root.localToWorld(_v.set(side * p.beam * 0.46, p.deckY + 1, p.length * f));
      const tside = Math.sign((p.pos.x - t.pos.x) * Math.cos(t.heading) - (p.pos.z - t.pos.z) * Math.sin(t.heading)) || 1;
      const b = t.root.localToWorld(_w.set(tside * t.beam * 0.46, t.deckY + 1, t.length * f * 0.8));
      const k = Math.min(1, B.time / 0.6);
      const end = a.clone().lerp(b, k);
      const mid = a.clone().lerp(end, 0.5); mid.y += 1.5 * (1 - k) - a.distanceTo(end) * 0.06;
      const curve = new THREE.QuadraticBezierCurve3(a.clone(), mid, end);
      const geo = new THREE.TubeGeometry(curve, 14, 0.035, 5, false);
      let mesh = B.ropes[i];
      if (!mesh) { mesh = new THREE.Mesh(geo, ROPE); mesh.castShadow = true; this.m.scene.add(mesh); B.ropes[i] = mesh; }
      else { mesh.geometry.dispose(); mesh.geometry = geo; }
    }
  }
  private cutRopes() {
    const B = this.boarding; if (!B) return;
    for (const r of B.ropes) { r.geometry.dispose(); r.removeFromParent(); }
    B.ropes = [];
  }

  /** back from the combat mode (or the off-screen brawl) */
  onBattle(params: { board?: string; enc?: string; battle?: { outcome: string; encounter?: string; gold?: number; bounty?: number; xp?: number } }) {
    const r = params.battle; if (!r) return;
    const t = this.m.ships.find((v) => String(v.id) === String(params.board)) ?? null;
    this.cutRopes(); this.boarding = null;
    if (r.outcome === 'win') { if (t) void this.claim(t, 'battle'); else toast('Victory! The enemy crew swim for it.', 'good'); }
    else if (r.outcome === 'retreat') {
      if (t) { this.goHostile(t); const dx = t.pos.x - this.m.player.pos.x, dz = t.pos.z - this.m.player.pos.z, d = Math.hypot(dx, dz) || 1; this.m.player.vel.set(-dx / d * 3, 0, -dz / d * 3); this.m.player.v = 0; }
      toast('You cut the grapples and fall back!', 'bad');
    } else void this.defeated();
  }

  /** the ship is ours to dispose of */
  private async claim(t: Vessel, how: 'battle' | 'surrender') {
    const def = t.def;
    const cargo: { id: string; qty: number }[] = [];
    for (const [id, a, b] of def?.cargo ?? []) { const q = rint(a, b); if (q > 0 && ITEMS[id]) cargo.push({ id, qty: q }); }
    const gold = def ? rint(def.gold[0], def.gold[1]) : 50;
    for (const c of cargo) invAdd(c.id, c.qty, 'cargo');
    addGold(gold);
    audio.sfx('coins_big', { vol: 0.8 });
    toast(`Plundered the ${t.name}`, 'gold', { icon: 'chest', sub: [`+${gold} G`, ...cargo.map((c) => `${c.qty} ${ITEMS[c.id].name}`)].join('  ·  ') });
    this.m.crew()?.bark(pick(DECK_BARKS.loot));
    if (how === 'surrender') addBounty(60);
    if (def?.id === 'rook') {
      this.busy = true; this.m.releasePointer();
      await dialogue.play(ROOK_DEFEAT.lines);
      this.busy = false;
      flag('rookDefeated', true); this.active.delete('rook');
      this.takePrize(t);
      return;
    }
    if (def?.id === 'hesper') { flag('hesperDuelDone', true); this.active.delete('hesper'); }
    if (def?.id === 'patrol') { this.active.delete('patrol'); flag('patrolCd', SEA.patrol.cooldown); }
    const scrap = Math.round(t.maxHp * 0.35);
    this.busy = true; this.m.releasePointer();
    const lines: DialogueLine[] = [{ who: 'narrator', text: how === 'surrender' ? `The crew of the ${t.name} throw down their belaying pins and their dignity.` : `The ${t.name} is yours, Captain. Her crew sit on the deck looking sheepish.`,
      choices: [{ text: 'Take her as a prize. She sails with us now.' }, { text: `Strip her and scuttle her. (+${scrap} G)` }, { text: 'Cut her loose. Let them limp home.' }] }];
    const res = await dialogue.play(lines);
    this.busy = false;
    if (res.last === 1) { addGold(scrap); t.data.scuttled = true; t.startSinking(); toast(`Scuttled. +${scrap} G in fittings and brass.`, 'gold'); }
    else if (res.last === 2) { const ai = this.m.ai.get(t); if (ai) ai.mode = 'leave'; t.data.hostile = false; t.struck = false; t.hostileTo.clear(); toast('Cut loose. Somewhere a Bluecoat clerk sighs with relief.', 'info'); }
    else this.takePrize(t);
  }

  /** ship stealing: she joins G.fleet and keeps station */
  takePrize(t: Vessel) {
    if (!G) return;
    const d = t.design;
    d.origin = 'stolen'; d.formerOwner = t.def?.title ?? d.formerOwner;
    t.hp = Math.max(t.hp, t.maxHp * 0.45); d.hp = Math.round(t.hp);
    t.struck = false; t.faction = 'player'; t.def = null; t.hostileTo.clear(); t.data.hostile = false; t.lastHitBy = null;
    G.fleet.push({ design: d, task: 'escort', crewCount: 3 });
    G.stats.shipsStolen = (G.stats.shipsStolen ?? 0) + 1;
    t.data.fleet = G.fleet.length - 1;
    const ai = this.m.ai.get(t); if (ai) { ai.mode = 'escort'; ai.slot = G.fleet.length - 1; ai.target = null; ai.guns = true; }
    this.m.decks.get(t)?.dispose();
    this.m.decks.set(t, new DeckCrew(t, 'pirate'));
    this.m.banner('A prize!', t.name, 'She sails under your flag now. Give your fleet orders with the command wheel.', false);
    audio.sfx('stinger_reward', { vol: 0.9 });
  }

  /** a ship sank: flotsam, bounty, the story */
  onSunk(v: Vessel) {
    const m = this.m;
    if (v.isPlayer) return;
    if (!v.data.scuttled && v.def) {
      const cargo: { id: string; qty: number }[] = [];
      for (const [id, a, b] of v.def.cargo) { const q = rint(Math.max(1, a), Math.max(1, b)); if (ITEMS[id]) cargo.push({ id, qty: q }); }
      m.flotsam.spawn(v.pos, cargo, rint(v.def.gold[0], v.def.gold[1]) >> 1);
    }
    if (v.lastHitBy?.isPlayer || v.lastHitBy?.faction === 'player') {
      const b = v.def?.faction === 'admiralty' ? 220 : v.def?.faction === 'merchant' ? 90 : 120;
      addBounty(b);
      toast(`${v.name} is sunk.`, 'bounty', { sub: `Bounty +${b} G` });
      m.crew()?.bark(pick(DECK_BARKS.kill)); m.crewCheer();
      audio.sfx('stinger_victory', { vol: 0.7 });
    }
    for (const [id, s] of this.active) if (s === v) { this.active.delete(id); if (id === 'patrol') flag('patrolCd', SEA.patrol.cooldown); }
    if (v.data.fleet != null && G) { const i = G.fleet.findIndex((f) => f.design === v.design); if (i >= 0) { G.fleet.splice(i, 1); toast(`${v.name} is lost.`, 'bad'); } }
    if (this.marked === v) this.marked = null;
    setTimeout(() => m.removeVessel(v), 200);
  }

  // ------------------------------------------------------------------------------------------------ ports
  /** an island we could drop anchor at */
  anchorable(): SeaIsland | null {
    const p = this.m.player;
    if (this.anchoredAt || this.boarding || p.speed > SEA.anchor.speed || !p.alive) return null;
    const hostile = this.m.ships.some((v) => v.alive && v.data.hostile && !v.struck && v.pos.distanceTo(p.pos) < 220);
    if (hostile) return null;
    const { island, dist } = this.m.world.nearest(p.pos.x, p.pos.z);
    return island && dist < SEA.anchor.range ? island : null;
  }

  dropAnchor(s: SeaIsland) {
    const m = this.m;
    this.anchoredAt = s;
    m.player.anchored = true; m.player.sailSet = 0; m.notch = 0;
    audio.sfx('anchor_chain', { vol: 1 });
    m.crew()?.bark('Let go the anchor!');
    const d = s.def;
    _v.set(d.x, 8, d.z);
    const a = Math.atan2(m.player.pos.x - d.x, m.player.pos.z - d.z) + 0.5;
    _w.set(d.x + Math.sin(a) * (d.radius * 2.6 + 40), 26 + d.radius * 0.2, d.z + Math.cos(a) * (d.radius * 2.6 + 40));
    m.cam.cinematic(_v, _w, 1e6);
    m.hud.quiet(true);
    m.releasePointer();
    setTimeout(() => { if (this.anchoredAt === s) this.openPort(s); }, 1300);
  }

  private openPort(s: SeaIsland) {
    const d = s.def, P = PORTS[d.id] ?? { ashore: [] };
    this.port?.destroy();
    const pn = (this.port = panel({ title: d.name, icon: 'anchor', skin: 'parch', width: 600, x: Math.max(40, ui.width - 600 - 90), y: 150, close: () => this.weighAnchor(), veil: false, cls: 'sea-port' }));
    const body = pn.body;
    h('div', 'sp-blurb', body, d.blurb);
    const row = h('div', 'sp-row', body);
    const refresh = () => { this.port?.destroy(); this.port = null; if (this.anchoredAt === s) this.openPort(s); };
    row.append(button('Go ashore', () => void this.ashore(s).then(refresh), { style: 'wood', icon: 'map' }));
    if (d.saveZone) row.append(button(`Pin a page: ${d.saveZone}`, () => this.pinPage(s, body), { style: 'brass', icon: 'save' }));
    const hurt = this.m.player.maxHp - this.m.player.hp;
    if (P.repair && hurt > 1) {
      const cost = Math.ceil(hurt * P.repair);
      row.append(button(`Shipwright: repair (${cost} G)`, () => { if (G.gold < cost) { toast('Not enough gold. The shipwright laughs at your purse.', 'bad'); return; } addGold(-cost); this.m.repairPlayer(1); audio.sfx('wood_creak', { vol: 0.8 }); toast('Seams caulked, rails mended, canvas patched.', 'good'); refresh(); }, { style: 'wood', icon: 'helm' }));
    }
    const cargoVal = G.cargo.reduce((a, c) => a + (ITEMS[c.id]?.kind === 'cargo' ? ITEMS[c.id].value * c.qty : 0), 0);
    if (P.sell && cargoVal > 0) {
      const price = Math.round(cargoVal * P.sell);
      row.append(button(`Sell cargo (+${price} G)`, () => { G.cargo = G.cargo.filter((c) => ITEMS[c.id]?.kind !== 'cargo'); addGold(price); audio.sfx('coins_big', { vol: 0.9 }); toast(`Sold the hold for ${price} G.`, 'gold'); refresh(); }, { style: 'brass', icon: 'cargo' }));
    }
    row.append(button('Weigh anchor', () => this.weighAnchor(), { style: 'red', icon: 'anchor' }));
    void pn.open();
  }

  private pinPage(s: SeaIsland, body: HTMLElement) {
    const d = s.def;
    let thumb: string | undefined;
    try { const c = engine.snapshot(this.m.scene, this.m.camera, 320, 180, false); thumb = c.toDataURL('image/jpeg', 0.72); } catch { thumb = undefined; }
    save.makePoster(d.saveZone!, d.name, thumb);
    audio.sfx('poster_pin', { vol: 0.9 }); audio.sfx('stamp', { vol: 0.8, delay: 0.35 });
    const holder = h('div', 'sp-poster', body);
    try {
      const pst = poster({ name: G.captain.name, reward: G.bounty, portrait: thumb ?? null, title: 'WANTED', label: `${d.saveZone} · Day ${G.day}`, size: 'sm', stamp: 'PAGE PINNED' });
      holder.append(pst.el);
    } catch { /* poster art optional */ }
    toast(`The Ledger King notes your page: ${d.saveZone}.`, 'codex', { icon: 'save' });
  }

  /** ashore: the island mode if it exists; else a short beat on the beach (rest, patch, banter) */
  private async ashore(s: SeaIsland) {
    const d = s.def;
    if (modes.has('island')) { this.m.persist(); this.port?.destroy(); this.port = null; modes.go('island', { id: d.id }, { transition: 'fade' }); return; }
    const P = PORTS[d.id];
    this.port?.close(true);
    this.busy = true;
    await dialogue.play((P?.ashore ?? [['narrator', 'The crew stretch their legs on the beach.']]).map(([who, text, mood]) => ({ who, text, mood })));
    this.busy = false;
    // the stay does them good
    if (P?.rest) {
      this.m.world.sky.setTime(this.m.world.hour + P.rest);
      for (const c of [G.captain, ...G.crew]) { c.morale = clamp((c.morale ?? 60) + 8, 0, 100); c.hp = Math.min(c.maxHp, c.hp + Math.round(c.maxHp * 0.3)); }
      toast(`${P.rest} hours ashore. The crew are rested.`, 'good', { icon: 'morale' });
    }
    if (P?.patch && this.m.player.hp < this.m.player.maxHp * P.patch) { this.m.repairPlayer(P.patch); toast('Hull patched with driftwood and optimism.', 'good'); }
  }

  weighAnchor() {
    const m = this.m;
    this.port?.close(); this.port = null;
    this.anchoredAt = null;
    m.player.anchored = false;
    m.cam.endCinematic(); m.hud.quiet(false);
    audio.sfx('anchor_chain', { vol: 0.8, rate: 1.15 });
    m.crew()?.bark('Anchor\'s aweigh!');
    if (m.notch === 0) m.setNotch(1);
  }

  // ------------------------------------------------------------------------------------------------ fleet
  async fleetWheel() {
    if (!G) return;
    const n = this.m.ships.filter((v) => v.faction === 'player' && !v.isPlayer && v.alive).length;
    const items = FLEET_ORDERS.map((o) => ({ id: o.id, label: o.label, icon: o.icon, sub: n ? o.sub : 'No ships under your flag yet', disabled: !n }));
    this.m.releasePointer();
    const id = await radial.open(items, { title: 'Fleet orders', hold: 'wheel' });
    if (id) this.order(id as FleetOrder);
  }

  order(o: FleetOrder) {
    const m = this.m, p = m.player;
    const target = this.marked?.alive ? this.marked : m.ships.filter((v) => v.alive && v.faction !== 'player' && (v.data.hostile || v === this.marked)).sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos))[0] ?? null;
    let i = 0;
    for (const v of m.ships) {
      if (v.isPlayer || v.faction !== 'player' || !v.alive) continue;
      const ai = m.ai.get(v); if (!ai) continue;
      const def = FLEET_ORDERS.find((x) => x.id === o)!;
      if (o === 'attack') { if (!target) { toast('No target. Mark one with the spyglass.', 'info'); return; } ai.mode = 'hunt'; ai.target = target; target.data.hostile = true; }
      else if (o === 'hold') ai.mode = 'hold';
      else if (o === 'scout') { ai.mode = 'scout'; ai.t = 0; const a = m.cam.lookYaw + (i - 0.5) * 0.4; ai.wp.set(p.pos.x + Math.sin(a) * 320, 0, p.pos.z + Math.cos(a) * 320); }
      else { ai.mode = 'escort'; v.anchored = false; }
      const f = G.fleet.find((x) => x.design === v.design); if (f) f.task = def.task;
      i++;
    }
    audio.sfx('bell', { vol: 0.5, rate: 1.2 });
    toast(o === 'attack' ? `Fleet: engage the ${target?.name}!` : o === 'hold' ? 'Fleet: heave to and hold.' : o === 'scout' ? 'Fleet: range ahead and chart the sea.' : 'Fleet: form up astern.', 'info', { icon: 'flag' });
  }

  // ------------------------------------------------------------------------------------------------ defeat
  async defeated() {
    const m = this.m;
    m.persist();
    if (modes.has('rewind')) { modes.go('rewind', { from: 'sail' }, { transition: 'ink' }); return; }
    this.busy = true; m.releasePointer();
    await dialogue.play([
      { who: 'ledger', text: 'Every debt is paid. Every page can be torn.' },
      { who: 'narrator', text: 'You wake on the beach at Mercy Rock with sand in your boots, a quarter of your purse gone, and the ship dragged ashore by somebody very old and very strong.' },
      { who: 'wake', text: 'Up you get, sprout. The sea had you for breakfast and spat you out. Bad taste, probably.' },
    ]);
    this.busy = false;
    if (G) { addGold(-Math.floor(G.gold * 0.25)); G.stats.deaths = (G.stats.deaths ?? 0) + 1; }
    for (const v of m.ships.slice()) if (!v.isPlayer && v.faction !== 'player' && v.data.hostile) m.removeVessel(v);
    this.active.clear(); this.boarding = null;
    m.respawnPlayer('mercy_rock', 0.5);
  }

  dispose() { this.cutRopes(); this.boarding = null; this.port?.destroy(); this.port = null; }
}
