// Sea content + tuning for the 'sail' mode (src/sea): hull handling, gunnery, encounter rules, NPC ships, ports,
// wildlife and loot. Pure data: no THREE, no DOM. World: metres, x = east, z = south (north = -z on the chart).
import type { ShipDesign, PlacedPart } from './types';
import { HULLS } from './shipparts';

export type HullId = ShipDesign['hull'];

// ------------------------------------------------------------------------------------------------ handling
/** Per-hull feel, layered on HULLS[hull].speed / turn (shipparts.ts). Rates are 1/s, angles rad. */
export interface Handling {
  /** half-angle of the no-go zone off the true wind: pointing closer than this the sails luff */
  noGo: number;
  /** surge response while the sails drive / while coasting (1/s): weight */
  accel: number; drag: number;
  /** yaw response (1/s) and top yaw rate (rad/s per unit HULLS.turn) */
  yawK: number; yawMax: number;
  /** keel grip on sideways motion (1/s) and leeway (sideways drift as a fraction of speed on a beam wind) */
  keel: number; leeway: number;
  /** heel per unit sail pressure (rad) and per (yaw rate x speed) when turning */
  heel: number; turnHeel: number;
  /** keel depth (m): shallower water grounds her */
  draft: number;
  /** relative mass (collisions, ramming) */
  mass: number;
  /** speed bled per second per rad/s of yaw (hard turns cost way) */
  turnBleed: number;
  /** rudder travel time (s, centre to hard over) */
  helm: number;
}
export const HANDLING: Record<HullId, Handling> = {
  dinghy: { noGo: 0.64, accel: 0.34, drag: 0.2, yawK: 2.6, yawMax: 0.36, keel: 2.4, leeway: 0.05, heel: 0.2, turnHeel: 0.03, draft: 0.5, mass: 0.6, turnBleed: 0.24, helm: 0.35 },
  sloop: { noGo: 0.68, accel: 0.24, drag: 0.13, yawK: 1.9, yawMax: 0.32, keel: 2.0, leeway: 0.06, heel: 0.17, turnHeel: 0.026, draft: 0.85, mass: 1, turnBleed: 0.2, helm: 0.45 },
  cutter: { noGo: 0.7, accel: 0.21, drag: 0.12, yawK: 1.7, yawMax: 0.3, keel: 2.0, leeway: 0.06, heel: 0.15, turnHeel: 0.022, draft: 1.0, mass: 1.3, turnBleed: 0.19, helm: 0.5 },
  brig: { noGo: 0.9, accel: 0.15, drag: 0.085, yawK: 1.2, yawMax: 0.27, keel: 1.7, leeway: 0.08, heel: 0.1, turnHeel: 0.016, draft: 1.4, mass: 2.4, turnBleed: 0.17, helm: 0.65 },
  galleon: { noGo: 1.0, accel: 0.11, drag: 0.065, yawK: 0.9, yawMax: 0.25, keel: 1.5, leeway: 0.09, heel: 0.07, turnHeel: 0.012, draft: 2.0, mass: 4.5, turnBleed: 0.15, helm: 0.8 },
};

/** Point-of-sail drive (0..1) for an angle off the true wind (0 = head to wind, PI = dead downwind). */
export function sailDrive(offWind: number, noGo: number): number {
  const a = Math.abs(offWind);
  if (a < noGo) return 0.06 * (a / noGo);                                   // in irons: sails luff, she only coasts
  const s = (x: number, e0: number, e1: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const close = 0.22 + 0.58 * s(a, noGo, noGo + 0.42);                       // close-hauled -> close reach
  const reach = 0.8 + 0.2 * s(a, noGo + 0.3, 1.75);                          // beam / broad reach: best
  const run = 1 - 0.14 * s(a, 2.2, Math.PI);                                 // dead run: a little slower
  return Math.min(close < 0.8 ? close : reach, run);
}

// ------------------------------------------------------------------------------------------------ tuning
export const SEA = {
  /** displayed knots = m/s x this */
  knots: 1.944,
  /** sail settings (fraction of canvas set): furled, battle sails, full */
  notches: [0, 0.5, 1] as const,
  notchNames: ['Sails furled', 'Battle sails', 'Full sail'] as const,
  /** wind factor on top speed: clamp(base + windMs * per, min, max) */
  wind: { base: 0.3, per: 1 / 11, min: 0.35, max: 1.3 },
  /** in-game hours per real second while sailing (a day = 16 real minutes) */
  hoursPerSec: 1 / 40,
  /** the Admiralty notices you: first patrol at this bounty, then again after `cooldown` seconds if bounty keeps rising */
  patrol: { bounty: 300, cooldown: 300, giveUp: 520, giveUpTime: 25 },
  /** Lt. Hesper Vane in her own cutter: needs the first stop done (flag hesperMet) and this bounty */
  hesper: { bounty: 1500 },
  /** Rook Marrowby turns up once the Gilded Gull has heard of you */
  rook: { bounty: 800, day: 3, discovered: 5 },
  /** merchants on the trade lanes, respawn delay (s) after one is taken or sunk */
  merchants: { n: 2, respawn: 160 },
  /** pirate raiders: chance per in-game hour while far from home (m) */
  pirates: { chancePerHour: 0.12, minDist: 260, cooldown: 420 },
  gun: {
    /** muzzle speed (m/s), elevation limits (rad), reload (s), shot spread (rad), ripple gap (s) */
    speed: 64, minElev: 0.015, maxElev: 0.26, reload: 4.2, spread: 0.014, ripple: 0.11,
    /** hull damage per ball, sail damage (0..1) per ball through the canvas */
    damage: 26, sailDamage: 0.045,
    /** player broadside: at least this many balls a side (each gun part fires `perGun`) */
    minBalls: 3, perGun: 2, maxBalls: 10,
    /** AI: reload multiplier, aim error (rad at 100 m), damage multiplier */
    aiReload: 1.55, aiError: 0.03, aiDamage: 0.55,
    /** fire arc half-width off the beam (rad) and range (m) */
    arc: 0.62, range: 190,
  },
  /** grapple: hull-to-hull gap (m), max relative speed (m/s), max own speed, hold time (s), or any enemy below hpFrac */
  board: { gap: 16, relSpeed: 4.5, speed: 6.5, hold: 1.1, hpFrac: 0.35 },
  /** grounding: damage per m/s of impact above minSpeed, cooldown (s) */
  ground: { damage: 6, minSpeed: 1.2, cooldown: 0.8 },
  /** ramming: damage per m/s closing speed (scaled by the other ship's mass) */
  ram: { damage: 5, minSpeed: 1.5 },
  /** carpenters patch the hull (hp/s) when no hostile is within `calm` m */
  repair: { rate: 0.6, calm: 260 },
  /** float cargo scooped within this many m of the hull */
  scoop: 4.5,
  /** island discovered within this range (m beyond its radius); spyglass reach */
  discover: 200, spyReach: 720,
  /** hostile within this range (m): battle music; this range: hails */
  hostileRange: 300,
  /** the Wall of Weather: storm from `soft`, pushed back from `hard` (m from the centre) */
  wall: { soft: 840, hard: 930 },
  /** LOD switch distances (m) */
  lod: { ship: 260, island: 180, crew: 140 },
  /** anchoring: within this range of an island's moorings (m, from the island radius) and below this speed */
  anchor: { range: 95, speed: 4.5 },
  /** fog of war grid (cells across the world) and reveal radius (m) */
  fog: { cells: 72, reveal: 190 },
  /** cargo marked contraband (lost when Bluecoats inspect) */
  contraband: ['grog', 'silk', 'spice', 'pearls'],
};

// ------------------------------------------------------------------------------------------------ NPC ships
let uidN = 0;
const P = (part: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): PlacedPart => ({ uid: 'sea_' + part + '_' + ++uidN, part, x, y, rot, hp: 100 });
function design(id: string, name: string, hull: HullId, parts: PlacedPart[], look: Partial<ShipDesign>): ShipDesign {
  return {
    id, name, hull, grid: { ...HULLS[hull].grid }, parts, sailColor: '#efe6d2', hullColor: '#8a6a4a', trimColor: '#5a3e26', flag: 'flag_crown', figurehead: 'none',
    hp: HULLS[hull].maxHp, maxHp: HULLS[hull].maxHp, damage: { sails: 0, railings: [], floors: [], fire: [], flooded: [], missing: [] }, ...look,
  };
}
/** Merchant / raider hulls (the Admiralty brig, Rook's galleon and the cutter come from gfx SHIP_PRESETS). */
export const SEA_DESIGNS: Record<string, () => ShipDesign> = {
  merchant_sloop: () => design('merchant_sloop', 'The Plump Pelican', 'sloop', [P('helm', 2, 9), P('mast', 1, 4), P('swivel', 0, 7), P('swivel', 3, 7), P('storage', 1, 6), P('barrels', 2, 1), P('lanterns', 3, 9)],
    { sailColor: '#ece0c4', hullColor: '#9a7650', trimColor: '#7a3a22', flag: 'flag_crown', figurehead: 'none' }),
  merchant_brig: () => design('merchant_brig', 'The Dutiful Herring', 'brig', [P('helm', 2, 12), P('mast', 2, 4), P('mast', 2, 9), P('cannon', 0, 6), P('cannon', 4, 6), P('storage', 1, 2), P('storage', 3, 7),
    P('barrels', 1, 11), P('kitchen', 3, 11), P('lanterns', 2, 13)], { sailColor: '#e4d6b8', hullColor: '#7c5a3c', trimColor: '#2f4a5a', flag: 'flag_crown', figurehead: 'none' }),
  raider_brig: () => design('raider_brig', 'The Gnashing Kettle', 'brig', [P('helm', 2, 12), P('mast', 2, 4), P('mast', 2, 9), P('cannon', 0, 3), P('cannon', 4, 3), P('cannon', 0, 7), P('cannon', 4, 7),
    P('swivel', 0, 12), P('swivel', 4, 12), P('kitchen', 2, 6), P('barrels', 1, 11), P('lanterns', 3, 13)],
    { sailColor: '#b8a688', hullColor: '#3b3330', trimColor: '#8a2a20', flag: 'flag_crossed_ladles', figurehead: 'bust' }),
};
export const MERCHANT_NAMES = ['The Plump Pelican', 'The Dutiful Herring', 'Mother Margery', 'The Polite Albatross', 'Brindle Biscuitworks No. 3', 'The Sensible Shoe', 'Widow Pennywhistle', 'The Lucky Ledger'];

export type SeaRole = 'merchant' | 'patrol' | 'hesper' | 'rival' | 'pirate' | 'fleet';
export type Faction = 'player' | 'admiralty' | 'rival' | 'merchant' | 'pirate';
export interface SeaShipDef {
  id: string; role: SeaRole; faction: Faction;
  /** SHIP_PRESETS id ('marine' | 'magpie' | 'cutter' ...) or a SEA_DESIGNS id */
  design: string;
  /** shown name (overrides the design's) */
  name?: string;
  /** speaker / chars preset at the helm */
  captain?: 'hesper' | 'rook' | 'pirate' | 'merchant' | 'marine';
  /** encounter id (data/encounters.ts) fought when boarding her */
  board: string;
  /** cargo she carries: [itemId, min, max] rolled per stack; gold purse [min, max] */
  cargo: [string, number, number][]; gold: [number, number];
  /** fights (broadsides) or runs */
  fights: boolean;
  /** strikes her colours (stops, boardable) below this hp fraction; flees below fleeAt */
  surrenderAt: number; fleeAt?: number;
  /** cannot sink: hp floor fraction (story ships) */
  minHp?: number;
  /** AI: preferred broadside range (m), aim error multiplier, reload multiplier */
  range: number; aim: number; reload: number;
  /** deck crew looks */
  deck: 'marine' | 'pirate' | 'merchant';
  /** joins G.fleet when taken */
  stealable: boolean;
  /** the codex / chart label */
  title: string;
}
export const SEA_SHIPS: Record<string, SeaShipDef> = {
  patrol: { id: 'patrol', role: 'patrol', faction: 'admiralty', design: 'marine', captain: 'hesper', board: 'marine_patrol', cargo: [['coffee', 1, 2]], gold: [60, 120],
    fights: true, surrenderAt: 0.2, range: 70, aim: 1, reload: 1, deck: 'marine', stealable: true, title: 'Admiralty brig' },
  hesper: { id: 'hesper', role: 'hesper', faction: 'admiralty', design: 'cutter', name: 'HMS Due Diligence', captain: 'hesper', board: 'hesper_duel', cargo: [['coffee', 1, 3]], gold: [120, 200],
    fights: true, surrenderAt: 0.25, minHp: 0.18, range: 62, aim: 0.7, reload: 0.85, deck: 'marine', stealable: true, title: 'Lt. Hesper Vane\'s cutter' },
  rook: { id: 'rook', role: 'rival', faction: 'rival', design: 'magpie', captain: 'rook', board: 'rook_boss', cargo: [['pearls', 2, 4], ['silk', 2, 3]], gold: [200, 320],
    fights: true, surrenderAt: 0.3, minHp: 0.22, range: 58, aim: 0.85, reload: 0.9, deck: 'pirate', stealable: true, title: 'Capt. Rook Marrowby, the Gilded Gull' },
  merchant_sloop: { id: 'merchant_sloop', role: 'merchant', faction: 'merchant', design: 'merchant_sloop', captain: 'merchant', board: 'boarding_pirates', cargo: [['spice', 1, 3], ['grog', 1, 3], ['coffee', 0, 2]], gold: [40, 90],
    fights: false, surrenderAt: 0.55, fleeAt: 1, range: 60, aim: 1.6, reload: 1.4, deck: 'merchant', stealable: true, title: 'Merchant sloop' },
  merchant_brig: { id: 'merchant_brig', role: 'merchant', faction: 'merchant', design: 'merchant_brig', captain: 'merchant', board: 'boarding_pirates', cargo: [['silk', 1, 3], ['spice', 2, 4], ['pearls', 0, 2], ['coffee', 1, 2]], gold: [80, 160],
    fights: true, surrenderAt: 0.4, fleeAt: 1, range: 75, aim: 1.4, reload: 1.3, deck: 'merchant', stealable: true, title: 'Merchant brig' },
  pirate: { id: 'pirate', role: 'pirate', faction: 'pirate', design: 'raider_brig', captain: 'pirate', board: 'boarding_pirates', cargo: [['grog', 2, 4], ['spice', 0, 2]], gold: [90, 170],
    fights: true, surrenderAt: 0.18, range: 55, aim: 1.1, reload: 1.05, deck: 'pirate', stealable: true, title: 'Raider: Cap\'n Mabbet Gristlejaw' },
};

// ------------------------------------------------------------------------------------------------ encounters
export type SeaEncounterId = 'patrol' | 'hesper' | 'rook' | 'merchant' | 'pirate';
export interface SeaEncounterDef {
  id: SeaEncounterId;
  /** SEA_SHIPS ids (one picked) */
  ships: string[];
  /** spawn this far from the player (m), out of sight in the haze */
  spawn: [number, number];
  /** story script (data/story.ts export name) played when she closes to `hailRange` m */
  hail?: 'HESPER_STOP' | 'ROOK_INTRO';
  hailRange?: number;
  /** script after winning the boarding fight */
  defeat?: 'ROOK_DEFEAT';
  /** opens fire without a hail */
  hostile: boolean;
  /** the chart / toast line when she is sighted */
  sighted: string;
  music?: string;
  /** one-shot story beat (flag set when resolved) */
  once?: string;
}
export const SEA_ENCOUNTERS: Record<SeaEncounterId, SeaEncounterDef> = {
  patrol: { id: 'patrol', ships: ['patrol'], spawn: [380, 460], hail: 'HESPER_STOP', hailRange: 105, hostile: false, sighted: 'Bluecoat brig on the horizon. She is coming for you.', music: 'battle' },
  hesper: { id: 'hesper', ships: ['hesper'], spawn: [380, 460], hostile: true, sighted: 'HMS Due Diligence. Lt. Hesper Vane has come in person.', music: 'boss', once: 'hesperDuelDone' },
  rook: { id: 'rook', ships: ['rook'], spawn: [400, 480], hail: 'ROOK_INTRO', hailRange: 150, defeat: 'ROOK_DEFEAT', hostile: false, sighted: 'Black sails, gold trim. The Magpie\'s Due.', music: 'boss', once: 'rookDefeated' },
  merchant: { id: 'merchant', ships: ['merchant_sloop', 'merchant_brig'], spawn: [260, 520], hostile: false, sighted: 'A fat merchant on the trade lane.' },
  pirate: { id: 'pirate', ships: ['pirate'], spawn: [360, 440], hostile: true, sighted: 'Crossed ladles on a black flag. Raiders!', music: 'battle' },
};
/** trade lanes merchants sail (island ids, looped) */
export const TRADE_LANES: string[][] = [
  ['mercy_rock', 'port_brindle', 'clawhold', 'port_brindle'],
  ['port_brindle', 'bluecoat_watch', 'mossjaw', 'wreck_reef', 'mercy_rock'],
  ['furrowback', 'gull_spit', 'mercy_rock', 'port_brindle'],
];

// ------------------------------------------------------------------------------------------------ ports
export interface PortDef {
  /** shipwright: G per hull point */
  repair?: number;
  /** free patch-up to this hull fraction */
  patch?: number;
  /** buys cargo at item value x this */
  sell?: number;
  /** the crew rest ashore: morale + hours */
  rest?: number;
  /** the beat ashore when no island mode is installed: [speaker, line, mood?][] */
  ashore: [string, string, string?][];
}
export const PORTS: Record<string, PortDef> = {
  mercy_rock: { patch: 0.6, rest: 3, ashore: [
    ['narrator', 'The crew row ashore under the lighthouse. Gulls inspect the dinghy for snacks.'],
    ['wake', 'Ah, sprout. Back already? I kept your hammock warm. Well. A crab kept it warm. I supervised.'],
    ['wake', 'Hull\'s patched with driftwood and opinions. She\'ll float. Mostly. Pickled egg?', 'happy'],
  ] },
  port_brindle: { repair: 0.5, sell: 1.0, rest: 4, ashore: [
    ['narrator', 'Port Brindle: a town built inside the ribs of a sea-giant. The harbourmaster charges docking fees per rib.'],
    ['merchant', 'Cargo? I buy cargo. I buy anything. I bought a cloud once. Still waiting on delivery.'],
    ['cap', 'Shipwright\'s open. Let\'s get her seams caulked before something else falls off.'],
  ] },
  clawhold: { sell: 0.8, rest: 2, ashore: [
    ['narrator', 'Clawhold. The crowd roars somewhere inside the great crab shell. The crab does not.'],
    ['crowd', 'FIGHT! FIGHT! ...oh, it\'s just a delivery. BOOOO.'],
  ] },
  mossjaw: { rest: 3, ashore: [
    ['narrator', 'Mossjaw Ruins. Stone faces stare at the sky, waiting for someone who left a long time ago.'],
    ['dumpling', 'Mrrp.', 'happy'],
    ['narrator', 'Dumpling eats a small amount of ancient temple. It does not seem to mind.'],
  ] },
  furrowback: { rest: 3, ashore: [
    ['narrator', 'Furrowback Key breathes. Slowly. The whole jungle rises and falls with it.'],
    ['cap', 'Nobody wake the island. Nobody. That means you, Dumpling.'],
    ['dumpling', 'Hic.', 'sleepy'],
  ] },
  bluecoat_watch: { ashore: [
    ['narrator', 'The Bluecoat fort looks down its long brass nose at you. A clerk stamps something. Ominously.'],
  ] },
  gull_spit: { rest: 1, ashore: [
    ['narrator', 'A spit of sand, three palms and one extremely territorial gull.'],
  ] },
  wreck_reef: { rest: 1, ashore: [
    ['narrator', 'The reef wears an old brig like a hat. Nothing aboard but barnacles and somebody\'s very old sandwich.'],
  ] },
};

// ------------------------------------------------------------------------------------------------ crew barks (deck, non-blocking)
export const DECK_BARKS = {
  fire: ['Give \'em the iron!', 'FIRE!', 'Run out the guns!', 'Broadside!'],
  hit: ['We\'re hit!', 'Patch that!', 'Splinters! Duck!', 'Ow. The boat said ow.'],
  kill: ['She\'s going down!', 'Ha! Sink, you teapot!', 'Huzzah!'],
  irons: ['We\'re in irons!', 'Sails are luffing, Cap\'n!', 'No wind this way!'],
  ground: ['Rocks!', 'That\'s the bottom!', 'Scraping!'],
  storm: ['Hold on to something!', 'This sea wants us!', 'Batten everything!'],
  land: ['Land ho!', 'Island off the bow!'],
  loot: ['Treasure!', 'Fish it out!', 'Mine! I mean, ours!'],
  calm: ['Fair wind today.', 'Smell that? Salt and freedom.', 'Anyone seen my other boot?', 'Grandpa says the sea remembers.'],
};

// ------------------------------------------------------------------------------------------------ wildlife
export const SEA_WILDLIFE = {
  /** glowing rays skim the water at dusk and through the night */
  lanternray: { n: [5, 8] as [number, number], from: 17.6, to: 5.5, range: [50, 120] as [number, number] },
  /** big gulls wheel round cliffy islands within `near` m and buzz the masts */
  gulliath: { n: [2, 3] as [number, number], near: 300, islands: ['mercy_rock', 'mossjaw', 'clawhold', 'furrowback', 'bluecoat_watch'] },
  /** barnacows graze the shallows: water this deep (m) near islands */
  barnacow: { n: [2, 3] as [number, number], depth: [2.5, 8] as [number, number], near: 320 },
};

// ------------------------------------------------------------------------------------------------ fleet
export type FleetOrder = 'follow' | 'attack' | 'hold' | 'scout';
export const FLEET_ORDERS: { id: FleetOrder; label: string; icon: string; sub: string; task: 'escort' | 'attack' | 'idle' | 'explore' }[] = [
  { id: 'follow', label: 'Follow', icon: 'flag', sub: 'Sail in formation astern', task: 'escort' },
  { id: 'attack', label: 'Attack', icon: 'cannon', sub: 'Engage the marked ship', task: 'attack' },
  { id: 'hold', label: 'Hold', icon: 'anchor', sub: 'Heave to and wait here', task: 'idle' },
  { id: 'scout', label: 'Scout', icon: 'spyglass', sub: 'Range ahead and chart the sea', task: 'explore' },
];
