// New run creation + dev runs for deep-links.
import type { RunState, CrewMember, ShipDesign, AnimalInstance } from '../data/types';
import { CREW_POOL, CAPTAIN_LOOK, type CrewTemplate } from '../data/crew';
import { STARTER_CAPTAIN_SKILLS } from '../data/skills';
import { HULLS } from '../data/shipparts';
import { ISLANDS } from '../data/islands';
import { RACES } from '../data/races';
import { setRun, G } from '../core/state';
import { Rng } from '../core/util';

let uidN = 0;
export const uid = (p = 'u') => p + (Date.now() % 1e7).toString(36) + (uidN++).toString(36);

export function crewFromTemplate(t: CrewTemplate): CrewMember {
  const hpMul = RACES[t.race].mods.hp;
  const { baseLoyalty, barks, ...rest } = t;
  const maxHp = Math.round(t.maxHp * (hpMul > 1.5 ? 1 : 1));
  return { ...JSON.parse(JSON.stringify(rest)), skills: [t.ability], skillPoints: 1, level: 1, xp: 0, hp: maxHp, maxHp, stamina: 100, energy: 0, injuries: [], relationships: {}, loyalty: baseLoyalty, morale: 70 };
}
export function makeCaptain(name: string): CrewMember {
  return {
    id: 'captain', name, title: 'Captain (Allegedly)', race: 'human', look: JSON.parse(JSON.stringify(CAPTAIN_LOOK)), job: 'captain', role: 'leader',
    personality: 'Reckless. Hopeful. Probably hungry.', dream: 'To wear the Saltcrown.', fear: 'Ending up ordinary.', bio: 'Left home with a borrowed coat and an unpaid tab.',
    ability: 'cutlass_flurry', skills: [...STARTER_CAPTAIN_SKILLS], tree: 'tree_captain', skillPoints: 1, level: 1, xp: 0,
    hp: 140, maxHp: 140, stamina: 100, energy: 0, stats: { str: 5, agi: 5, grit: 5, wit: 5 }, loyalty: 100, morale: 80,
    injuries: [], relationships: {}, traits: ['captain'], isCaptain: true,
  };
}
export function starterShip(): ShipDesign {
  const h = HULLS.sloop;
  const p = (part: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0) => ({ uid: uid('pt'), part, x, y, rot, hp: 100 });
  return {
    id: 'soggy_biscuit', name: 'The Soggy Biscuit', hull: 'sloop', grid: { ...h.grid },
    parts: [p('helm', 1, 9), p('mast', 2, 4), p('cannon', 0, 2, 3), p('cannon', 3, 2, 1), p('kitchen', 0, 6), p('hammocks', 2, 6), p('storage', 3, 8), p('barrels', 0, 8)],
    sailColor: '#efe3c8', hullColor: '#7a5233', trimColor: '#c9a24a', flag: 'biscuit', figurehead: 'gull',
    hp: h.maxHp, maxHp: h.maxHp, damage: { sails: 0.15, railings: [3], floors: [], fire: [], flooded: [], missing: [] }, origin: 'start',
  };
}
export function dumpling(): AnimalInstance { return { uid: 'dumpling', def: 'woolwyrm', name: 'Dumpling', level: 1, hp: 220, maxHp: 220, loyalty: 60, tamed: true, role: 'companion', injuries: [] }; }

export function newGame(captainName = 'Wren', seed = (Math.random() * 2 ** 31) | 0): RunState {
  const rng = new Rng(seed);
  const picks = rng.shuffle(CREW_POOL.slice()).slice(0, 3);
  const s: RunState = {
    v: 1, seed, rngState: seed, day: 1, hour: 9, weather: 'clear',
    captain: makeCaptain(captainName), crew: picks.map(crewFromTemplate), companions: [],
    gold: 120, bounty: 0, renown: 0, power: 0, food: 30, water: 30, materials: { wood: 10, iron: 2, cloth: 4, powder: 6 },
    cargo: [], inventory: [{ id: 'hardtack', qty: 6 }, { id: 'pickled_eggs', qty: 2 }, { id: 'bandage', qty: 2 }],
    ship: starterShip(), fleet: [],
    regions: [{ id: 'cradle', name: 'The Cradle Shoals', owner: 'none', influence: 0, income: 0 }, { id: 'brindle_waters', name: 'Brindle Waters', owner: 'admiralty', influence: 0, income: 0 }],
    techniques: [], divisions: { boarding: [], gunners: [], animals: [], medical: [], scouts: [], shipwrights: [], intelligence: [] },
    doctrines: { stealth: [], cannon: [], merchant: [], animal: [], rescue: [], hunter: [] },
    location: { kind: 'island', id: 'mercy_rock', x: 0, z: 40, heading: 0 }, discovered: ['mercy_rock', 'port_brindle'], events: [], deals: [],
    relations: { admiralty: 0, rook: -10, brindle: 10, wake: 20 }, flags: {}, stats: { battles: 0, shipsStolen: 0, deaths: 0, treasure: 0, rewinds: 0 },
  };
  for (const c of s.crew) for (const o of s.crew) if (c !== o) c.relationships[o.id] = rng.int(-10, 25);
  return s;
}

/** Deep-link dev run: #dev=sail&crew=pim,gorrumble,shellby&gold=500&dumpling=1 */
export function devRun(p: Record<string, string>) {
  const s = newGame(p.name || 'Wren', +(p.seed || 7));
  if (p.crew) s.crew = p.crew.split(',').map((id) => CREW_POOL.find((c) => c.id === id)).filter(Boolean).map((t) => crewFromTemplate(t!));
  if (p.dumpling !== '0') s.companions.push(dumpling());
  s.flags.tutorialDone = p.mode === 'prologue' ? false : true;
  if (p.gold) s.gold = +p.gold;
  if (p.bounty) s.bounty = +p.bounty;
  if (p.at) { const isl = ISLANDS.find((i) => i.id === p.at); if (isl) s.location = { kind: 'sea', id: isl.id, x: isl.x + isl.radius + 40, z: isl.z, heading: 0 }; }
  s.discovered = ISLANDS.map((i) => i.id);
  setRun(s);
  return G;
}
