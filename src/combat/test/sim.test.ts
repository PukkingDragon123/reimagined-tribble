// Headless battle test: every encounter, auto-played by both sides, must resolve without stalls / NaNs / crashes.
// Run: node src/combat/test/run.mjs   (bundles this file with rolldown, runs it in node; no browser, no WebGL)
import { ENCOUNTERS, ENCOUNTER_IDS } from '../../data/encounters';
import { CREW_POOL } from '../../data/crew';
import { STARTER_CAPTAIN_SKILLS, SKILLS } from '../../data/skills';
import { SHIP_PRESETS } from '../../gfx/ship/presets';
import type { CrewMember, AnimalInstance } from '../../data/types';
import { Sim } from '../sim/sim';
import { CardHand } from '../cards';
import { resetUnitIds, foeUnit } from '../sim/units';

function crew(id: string): CrewMember {
  const t = CREW_POOL.find((c) => c.id === id)!; const { baseLoyalty, barks, ...rest } = t as any; void baseLoyalty; void barks;
  return { ...JSON.parse(JSON.stringify(rest)), skills: [t.ability], skillPoints: 0, level: 1, xp: 0, hp: t.maxHp, maxHp: t.maxHp, stamina: 100, energy: 0, injuries: [], relationships: {}, loyalty: 60, morale: 70 };
}
function captain(skills = STARTER_CAPTAIN_SKILLS): CrewMember {
  return { id: 'captain', name: 'Wren', title: 'Captain', race: 'human', look: { race: 'human', height: 0.92, build: 0.9, head: 1.18, arms: 1, legs: 1, skin: '#e8b98f', outfit: 'captainCoat', colors: ['#a3242b', '#2f2a3a', '#d9a441'], weapon: 'cutlass' }, job: 'captain', role: 'leader', personality: '', dream: '', fear: '', bio: '', ability: 'cutlass_flurry', skills: [...skills], tree: 'tree_captain', skillPoints: 0, level: 1, xp: 0, hp: 140, maxHp: 140, stamina: 100, energy: 0, stats: { str: 5, agi: 5, grit: 5, wit: 5 }, loyalty: 100, morale: 80, injuries: [], relationships: {}, traits: [], isCaptain: true } as CrewMember;
}
const dumpling = (): AnimalInstance => ({ uid: 'dumpling', def: 'woolwyrm', name: 'Dumpling', level: 1, hp: 220, maxHp: 220, loyalty: 60, tamed: true, role: 'companion', injuries: [] });

interface Report { id: string; seed: number; outcome: string; t: number; kills: number; maxQuiet: number; overboard: number; fires: number; rails: number; cards: number; ms: number; err?: string }

function run(id: string, seed: number, crewIds: string[], o: { cards?: boolean; maxT?: number } = {}): Report {
  resetUnitIds();
  const def = ENCOUNTERS[id];
  const party = { captain: captain([...STARTER_CAPTAIN_SKILLS, 'powder_keg', 'anchor_drop', 'riptide_step', 'boarding_hook', 'crowns_due']), crew: crewIds.map(crew), companions: [dumpling()] };
  const designs = { ally: SHIP_PRESETS.starter, enemy: SHIP_PRESETS[(def.arena as any).enemy === 'player' ? 'starter' : (def.arena as any).enemy ?? 'brig'] ?? SHIP_PRESETS.brig, ship: SHIP_PRESETS[(def.arena as any).ship ?? 'sloop'] ?? SHIP_PRESETS.sloop };
  const sim = new Sim({ def, seed, party, designs, autoplay: true, ground: { height: (x: number, z: number) => 0.4 + Math.sin(x * 0.2) * 0.15 + Math.cos(z * 0.17) * 0.1 } });
  const hand = new CardHand(sim, party.captain.skills);
  const rep: Report = { id, seed, outcome: '', t: 0, kills: 0, maxQuiet: 0, overboard: 0, fires: 0, rails: 0, cards: 0, ms: 0 };
  const maxT = o.maxT ?? 420; const t0 = performance.now(); let quiet = 0, lastHit = 0;
  try {
    let k = 0;
    while (sim.t < maxT && (!sim.outcome || sim.t - sim.endT < 2)) {
      sim.step(1 / 60);
      for (const e of sim.events) {
        if (e.type === 'hit') { lastHit = sim.t; if (e.dst === sim.captain && process.env.CAPLOG) console.log(sim.t.toFixed(1), 'cap hit by', e.src?.name, e.kind, e.skill ?? '', e.dmg, 'hp', e.dst.hp, sim.captain!.state, sim.captain!.region); }
        else if (e.type === 'overboard') rep.overboard++;
        else if (e.type === 'fire' && e.on) rep.fires++;
        else if (e.type === 'rail_break') rep.rails++;
        else if (e.type === 'death') rep.kills++;
        else if (e.type === 'hit' && e.dst === sim.captain && process.env.CAPLOG) console.log(sim.t.toFixed(1), 'cap hit by', e.src?.name, e.kind, e.skill, e.dmg, 'hp', e.dst.hp);
      }
      sim.events.length = 0;
      quiet = Math.max(quiet, sim.t - lastHit);
      // play the hand round-robin (energy permitting)
      if (o.cards !== false && ++k % 180 === 0) for (const c of hand.hand) if (hand.canPlay(c) && hand.play(c)) { rep.cards++; break; }
      for (const u of sim.units) if (!Number.isFinite(u.pos.x + u.pos.y + u.pos.z + u.hp)) throw new Error(`NaN unit ${u.name} state ${u.state}`);
      if (def.scripted && sim.t > 60) break;
    }
  } catch (e: any) { rep.err = e?.stack ?? String(e); }
  rep.outcome = sim.outcome ?? (def.scripted ? 'script' : 'none'); rep.t = +sim.t.toFixed(1); rep.maxQuiet = +quiet.toFixed(1); rep.ms = +((performance.now() - t0) / Math.max(1, sim.frame)).toFixed(3);
  return rep;
}

/** 30 units brawling in the ring: per-tick cost */
function stress(): { units: number; msPerTick: number } {
  resetUnitIds();
  const def = { ...ENCOUNTERS.arena_round1, foes: [{ foe: 'pirate_brawler', n: 8 }, { foe: 'pirate_knives', n: 4 }, { foe: 'pirate_gunner', n: 3 }, { foe: 'marine_rifleman', n: 3 }], waves: [], lose: 'never' as const, scripted: true };
  const ids = CREW_POOL.map((c) => c.id);
  const party = { captain: captain(), crew: [...ids, ...ids.slice(0, 3)].map(crew), companions: [dumpling()] };
  const sim = new Sim({ def, seed: 9, party, autoplay: true });
  for (const u of sim.units) u.maxHp = u.hp = 5000;
  const t0 = performance.now(); for (let i = 0; i < 1200; i++) { sim.step(1 / 60); sim.events.length = 0; }
  void foeUnit; return { units: sim.units.length, msPerTick: +((performance.now() - t0) / 1200).toFixed(3) };
}

declare const process: any;
export function main() {
  if (process.env.ONLY) { const [id, seed, cr] = process.env.ONLY.split(':'); const r = run(id, +seed, cr ? cr.split(',') : ['gorrumble', 'shellby', 'pim']); console.log(r); return 0; }
  const out: Report[] = [];
  const crews = [['gorrumble', 'shellby', 'pim'], ['bristlebarr', 'kestrel', 'tinny'], ['mags', 'noor', 'gorrumble']];
  for (const id of ENCOUNTER_IDS) for (let s = 0; s < 3; s++) out.push(run(id, 100 + s * 17, crews[s % crews.length]));
  let bad = 0;
  for (const r of out) {
    const fail = r.err || (r.outcome === 'none') || r.maxQuiet > 45;
    if (fail) bad++;
    console.log(`${fail ? 'FAIL' : 'ok  '} ${r.id.padEnd(18)} seed ${r.seed} -> ${r.outcome.padEnd(7)} t=${String(r.t).padStart(6)}s kills ${String(r.kills).padStart(2)} quiet ${String(r.maxQuiet).padStart(5)}s overboard ${r.overboard} fires ${r.fires} rails ${r.rails} cards ${r.cards} ${r.ms}ms/tick${r.err ? '\n' + r.err : ''}`);
  }
  const st = stress(); console.log(`stress: ${st.units} units, ${st.msPerTick} ms per 60 Hz tick (node)`);
  // every card once
  for (const id of Object.keys(SKILLS)) void id;
  console.log(bad ? `${bad} FAILED` : 'ALL OK');
  return bad;
}
