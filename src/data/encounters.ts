// Battle content: enemy archetypes (FOES), their telegraphed specials (FOE_SKILLS) and the encounters the game starts
// (ENCOUNTERS). The real-time battle system lives in src/combat (startBattle(ENCOUNTERS.boarding_pirates, ...)).
// Pure data: no THREE, no DOM (the headless sim test imports this file).
import type { CharLook } from './types';

// ------------------------------------------------------------------------------------------------ arenas
export type ShipRef = 'player' | 'starter' | 'marine' | 'magpie' | 'dinghy' | 'sloop' | 'cutter' | 'brig' | 'galleon';
export type ArenaDef =
  /** two hulls side by side (ally to port of the enemy), planks + rope swings across the gap */
  | { kind: 'ships'; ally: ShipRef; enemy: ShipRef; gap?: number; planks?: number; ropes?: number; stagger?: number }
  /** one deck; foes come over the side */
  | { kind: 'deck'; ship: ShipRef }
  /** a clearing on an island (gfx/island): anchor = IslandModel.anchors key, radius = fighting area */
  | { kind: 'island'; island: string; anchor: string; radius: number; offset?: [number, number] }
  /** a flat sand ring (Clawhold's crab-shell colosseum); walls all round */
  | { kind: 'ring'; radius: number; crowd?: boolean };

/** where a unit / prop starts: side of the arena + optional explicit offset (metres, arena space) */
export type Side = 'ally' | 'enemy' | 'center';
export interface PropSpec { kind: 'barrel' | 'powder_keg' | 'crate' | 'bucket'; side: Side; n?: number; at?: [number, number][] }
export interface FoeSpec { foe: string; n?: number; side?: Side; at?: [number, number]; level?: number; name?: string }

export interface Rewards { gold: number; bounty: number; xp: number; items?: { id: string; qty: number }[] }
export interface EncounterDef {
  id: string; name: string; blurb?: string;
  arena: ArenaDef;
  /** the player's side: 'party' (G: captain, crew, companions) or 'captain' (alone, prologue) */
  allies?: 'party' | 'captain';
  foes: FoeSpec[];
  /** reinforcements: `after` = seconds from start, or 'cleared' (when the previous group is down) */
  waves?: { after: number | 'cleared'; foes: FoeSpec[]; bark?: string }[];
  props?: PropSpec[];
  music?: string; ambience?: string[];
  weather?: 'clear' | 'breezy' | 'rain' | 'storm' | 'fog'; time?: number;
  canRetreat?: boolean;
  /** 'eliminate' (default), 'boss' (the boss falls), 'survive:<sec>', 'script' (only director.end()) */
  win?: string;
  /** 'captain' (default: the captain falls) or 'party' (everyone down) */
  lose?: 'captain' | 'party' | 'never';
  rewards: Rewards;
  /** prologue-style: the director drives it; the sim never auto-ends it */
  scripted?: boolean;
  /** crowd reacts (arena) */
  crowd?: boolean;
}

// ------------------------------------------------------------------------------------------------ foes
export type FoeRole = 'brawler' | 'gunner' | 'rifleman' | 'brute' | 'captain' | 'officer' | 'beast' | 'skirmisher' | 'boss' | 'coward';
export interface FoeDef {
  id: string; name: string; title?: string;
  /** body: a chars preset id, a generator ('pirate:<seed>' | 'marine:<seed>' | 'towns:<seed>'), or a creature id */
  body: { preset?: string; gen?: 'pirate' | 'marine' | 'towns'; seed?: number; creature?: string; look?: CharLook; weapon?: string | null; personality?: string; scale?: number };
  race?: 'human' | 'gillfolk' | 'beastkin' | 'giant' | 'skyborn' | 'cogborn';
  role: FoeRole;
  hp: number;
  /** basic attack damage (per hit) */
  dmg: number;
  /** m/s; default from race / role */
  speed?: number;
  /** 0..0.8 damage reduction */
  armor?: number;
  /** 0..1 (giants ~0.9) */
  knockResist?: number;
  /** specials from FOE_SKILLS */
  skills?: string[];
  /** 0..100 starting morale (default 70); cowards break and jump overboard */
  morale?: number;
  bounty: number; gold: number; xp: number;
  boss?: boolean;
  /** cannot drop below this many HP (scripted fights) */
  minHp?: number;
  barks?: { aggro?: string[]; hurt?: string[]; flee?: string[]; win?: string[]; down?: string[] };
}

const PIRATE_BARKS = {
  aggro: ['Yarr! Fresh meat!', 'Cut \'em down!', 'That boat\'s ours now!', 'Over the rail, lads!', 'Mind the paint!'],
  hurt: ['Ow! My good arm!', 'Oi!', 'That\'s coming out of your share!'],
  flee: ['Every man for himself!', 'I can swim! Probably!', 'Not paid enough for this!'],
  down: ['Tell my mum... I lied about the job...', 'Ugh.'],
};
const MARINE_BARKS = {
  aggro: ['Hold the line!', 'By order of the Admiralty!', 'Present arms!', 'Pirate scum, stand fast!'],
  hurt: ['Steady!', 'I\'m hit!', 'That will go in the report!'],
  flee: ['Fall back! Fall back!', 'Regroup at the mast!'],
  down: ['For the... Admiralty...'],
};

export const FOES: Record<string, FoeDef> = {
  // ---- pirates
  pirate_brawler: { id: 'pirate_brawler', name: 'Deck Brawler', body: { gen: 'pirate', seed: 3, weapon: 'cutlass' }, role: 'brawler', hp: 85, dmg: 9, bounty: 40, gold: 14, xp: 10, morale: 55, barks: PIRATE_BARKS },
  pirate_cook: { id: 'pirate_cook', name: 'Galley Thug', body: { gen: 'pirate', seed: 8, weapon: 'pan' }, role: 'brawler', hp: 95, dmg: 10, bounty: 40, gold: 12, xp: 10, morale: 50, barks: PIRATE_BARKS },
  pirate_knives: { id: 'pirate_knives', name: 'Bilge Rat', body: { gen: 'pirate', seed: 21, weapon: 'knives' }, role: 'skirmisher', hp: 70, dmg: 6, speed: 4.6, bounty: 45, gold: 20, xp: 12, morale: 45, barks: PIRATE_BARKS },
  pirate_gunner: { id: 'pirate_gunner', name: 'Pistoleer', body: { gen: 'pirate', seed: 12, weapon: 'flintlock' }, role: 'gunner', hp: 70, dmg: 15, bounty: 50, gold: 18, xp: 12, morale: 50, barks: PIRATE_BARKS },
  pirate_brute: {
    id: 'pirate_brute', name: 'Hullbreaker', race: 'giant', body: { gen: 'pirate', seed: 33, weapon: 'anchor', look: undefined }, role: 'brute', hp: 260, dmg: 22, knockResist: 0.85,
    skills: ['slam'], bounty: 120, gold: 40, xp: 30, morale: 80, barks: { aggro: ['SMASH the little ones!', 'Hrrraaagh!'], hurt: ['Tickles.'], down: ['...oof. Nap time.'] },
  },
  pirate_captain: {
    id: 'pirate_captain', name: 'Cap\'n Mabbet Gristlejaw', title: 'Terror of the Shoals (self-titled)', body: { gen: 'pirate', seed: 47, weapon: 'cutlass', personality: 'cocky' }, role: 'captain',
    hp: 240, dmg: 14, armor: 0.1, skills: ['cleave', 'rally_foes'], bounty: 300, gold: 120, xp: 60, morale: 90, boss: true,
    barks: { aggro: ['Nobody boards the Gristlejaw! Except me!', 'Gut \'em, you lazy barnacles!'], hurt: ['My beautiful face!'], flee: ['Tactical swim!'], down: ['I... yield... to nobody... ugh.'] },
  },
  // ---- the Azure Admiralty
  marine_rifleman: { id: 'marine_rifleman', name: 'Bluecoat Rifleman', body: { gen: 'marine', seed: 1, weapon: 'musket' }, role: 'rifleman', hp: 75, dmg: 22, skills: ['volley'], bounty: 60, gold: 10, xp: 14, morale: 70, barks: MARINE_BARKS },
  marine_cutlass: { id: 'marine_cutlass', name: 'Bluecoat Marine', body: { gen: 'marine', seed: 2, weapon: 'cutlass' }, role: 'brawler', hp: 100, dmg: 10, armor: 0.1, bounty: 55, gold: 8, xp: 12, morale: 75, barks: MARINE_BARKS },
  marine_sergeant: {
    id: 'marine_sergeant', name: 'Sergeant Pellow', title: 'Azure Admiralty', body: { gen: 'marine', seed: 5, weapon: 'cutlass', personality: 'guard' }, role: 'officer', hp: 180, dmg: 13, armor: 0.15,
    skills: ['cleave', 'rally_foes'], bounty: 150, gold: 30, xp: 30, morale: 90, barks: MARINE_BARKS,
  },
  hesper_vane: {
    id: 'hesper_vane', name: 'Lt. Hesper Vane', title: 'Azure Admiralty', body: { preset: 'vane' }, role: 'boss', hp: 420, dmg: 15, armor: 0.2, speed: 4.4,
    skills: ['lunge', 'volley', 'rally_foes'], bounty: 800, gold: 150, xp: 120, boss: true, morale: 100,
    barks: { aggro: ['You are under arrest. Resisting is noted.', 'Form up on me!'], hurt: ['Irregular.', 'Hm. Adequate.'], down: ['This... will be in my report.'] },
  },
  // ---- rival
  rook: {
    id: 'rook', name: 'Capt. Rook Marrowby', title: 'the Gilded Gull', body: { preset: 'rook' }, race: 'beastkin', role: 'boss', hp: 480, dmg: 14, armor: 0.1, speed: 4.8,
    skills: ['lunge', 'feather_knives', 'cleave'], bounty: 1200, gold: 400, xp: 150, boss: true, morale: 100,
    barks: { aggro: ['Shiny! Mine! All of it!', 'Do try to bleed somewhere I won\'t see.'], hurt: ['My FEATHERS!', 'Not the coat!'], down: ['You... absolute... barnacle.'] },
  },
  // ---- the prologue: Grandpa Wake (cannot be beaten; the director runs the fight)
  grandpa_wake: {
    id: 'grandpa_wake', name: 'Grandpa Wake', title: 'the Last Saltcrown', body: { preset: 'grandpa', weapon: null, personality: 'serious' }, role: 'boss', hp: 5000, dmg: 6, armor: 0.5, speed: 3.6,
    knockResist: 1, skills: ['wake_flurry', 'tidefist', 'wake_shove'], bounty: 0, gold: 0, xp: 50, boss: true, minHp: 1, morale: 100,
    barks: { aggro: ['Come on then, sprout.', 'Hup!'], hurt: ['Ooh!', 'Heh.', 'Again!'] },
  },
  // ---- arena (Clawhold)
  twinfin: { id: 'twinfin', name: 'Twinfin Sal', title: 'the Undertow', body: { preset: 'twinfin' }, race: 'gillfolk', role: 'skirmisher', hp: 160, dmg: 8, speed: 4.8, skills: ['lunge'], bounty: 150, gold: 60, xp: 40, morale: 90, barks: { aggro: ['Fresh fish!', 'Slippery, aren\'t I?'], down: ['Gah... dried out...'] } },
  snoutbros: { id: 'snoutbros', name: 'Gristle Snout', title: 'the elder brother', body: { preset: 'snoutbros' }, race: 'beastkin', role: 'brawler', hp: 210, dmg: 12, skills: ['charge'], bounty: 150, gold: 60, xp: 40, morale: 90, barks: { aggro: ['SNOUT BROTHERS!', 'Smells like winning!'], down: ['Tell my brother... he owes me...'] } },
  rustbucket: { id: 'rustbucket', name: 'Rustbucket', title: 'the Boiler', body: { preset: 'rustbucket' }, race: 'cogborn', role: 'brute', hp: 300, dmg: 16, armor: 0.25, skills: ['slam'], bounty: 200, gold: 80, xp: 50, morale: 100, barks: { aggro: ['PRESSURE: RISING.', 'COMMENCING: VIOLENCE.'], down: ['STEAM... LOW...'] } },
  talon: { id: 'talon', name: 'Madame Talon', title: 'the Plummet', body: { preset: 'talon' }, race: 'skyborn', role: 'skirmisher', hp: 170, dmg: 12, speed: 4.6, skills: ['lunge', 'feather_knives'], bounty: 200, gold: 80, xp: 50, morale: 100, barks: { aggro: ['Look up, darlings.'], down: ['Grounded... how vulgar.'] } },
  brakka: {
    id: 'brakka', name: 'Brakka the Wall', title: 'Clawhold champion', body: { preset: 'brakka' }, race: 'giant', role: 'boss', hp: 900, dmg: 26, armor: 0.2, knockResist: 1,
    skills: ['slam', 'cleave', 'charge'], bounty: 1000, gold: 300, xp: 160, boss: true, morale: 100,
    barks: { aggro: ['BRAKKA IS THE WALL!', 'You will make a lovely doormat.'], hurt: ['Hmph.'], down: ['The wall... has... a door...'] },
  },
  // ---- wildlife (creatures)
  crabbit: { id: 'crabbit', name: 'Crabbit', body: { creature: 'crabbit' }, role: 'beast', hp: 60, dmg: 7, speed: 5.2, skills: ['snip'], bounty: 0, gold: 0, xp: 8, morale: 40 },
  bellowhog: { id: 'bellowhog', name: 'Bellowhog', body: { creature: 'bellowhog' }, role: 'brute', hp: 200, dmg: 15, speed: 3.6, knockResist: 0.6, skills: ['bellow', 'charge'], bounty: 0, gold: 0, xp: 25, morale: 70 },
  barnacow: { id: 'barnacow', name: 'Barnacow', body: { creature: 'barnacow' }, role: 'brute', hp: 260, dmg: 18, speed: 3.2, armor: 0.3, knockResist: 0.8, skills: ['headbutt'], bounty: 0, gold: 0, xp: 30, morale: 80 },
  gulliath: { id: 'gulliath', name: 'Gulliath', body: { creature: 'gulliath' }, role: 'skirmisher', hp: 110, dmg: 10, speed: 5.5, skills: ['dive_steal'], bounty: 0, gold: 0, xp: 18, morale: 50 },
  snapjaw: { id: 'snapjaw', name: 'Snapjaw Eel', body: { creature: 'snapjaw' }, role: 'beast', hp: 55, dmg: 12, speed: 4.2, skills: ['lunge'], bounty: 0, gold: 0, xp: 10, morale: 60 },
  lanternray: { id: 'lanternray', name: 'Lanternray', body: { creature: 'lanternray' }, role: 'skirmisher', hp: 70, dmg: 6, speed: 4.4, skills: ['flash_blind'], bounty: 0, gold: 0, xp: 12, morale: 30 },
  puffgrouse: { id: 'puffgrouse', name: 'Puffgrouse', body: { creature: 'puffgrouse' }, role: 'coward', hp: 20, dmg: 2, speed: 5, bounty: 0, gold: 0, xp: 2, morale: 5 },
  wild_woolwyrm: { id: 'wild_woolwyrm', name: 'Dumpling', title: 'a hungry Woolwyrm', body: { creature: 'woolwyrm' }, role: 'beast', hp: 220, dmg: 8, speed: 2.4, skills: [], bounty: 0, gold: 0, xp: 0, minHp: 1, morale: 100 },
};

// ------------------------------------------------------------------------------------------------ foe specials
/** A telegraphed special. shape: 'circle' around the caster (or at the target with `at: 'target'`), 'cone' ahead,
 *  'line' charge / lance, 'shot' aimed musket line. windup = telegraph seconds (the red ground marking fills). */
export interface FoeSkillDef {
  id: string; name: string;
  shape: 'circle' | 'cone' | 'line' | 'shot' | 'self';
  at?: 'self' | 'target';
  windup: number; recover: number; cooldown: number;
  range: number; radius?: number; angle?: number; width?: number;
  /** damage multiplier of the foe's dmg */
  power: number;
  /** knockback m/s (horizontal) + lift */
  knock?: number; lift?: number;
  /** status applied: 'slow' | 'blind' | 'stun' | 'burn' | 'soak' | 'armor_break' | 'steal' */
  status?: string; statusDur?: number;
  /** caster anims: windup + strike */
  anim: string; strikeAnim?: string;
  sfx?: string; vfx?: string;
  /** the caster moves along the line (charges) */
  dash?: boolean;
  /** hits several times (flurries) */
  hits?: number;
  /** blockable (fast flurries are); unblockable slams must be dodged */
  blockable?: boolean;
  /** use when the target is within this distance */
  useRange?: number;
}
export const FOE_SKILLS: Record<string, FoeSkillDef> = {
  slam: { id: 'slam', name: 'Deck Slam', shape: 'circle', at: 'self', windup: 1.0, recover: 0.9, cooldown: 9, range: 0, radius: 3.2, power: 1.6, knock: 8, lift: 4.5, anim: 'windup', strikeAnim: 'attack_heavy', sfx: 'impact_heavy', vfx: 'shockwave', useRange: 3 },
  cleave: { id: 'cleave', name: 'Cleave', shape: 'cone', windup: 0.75, recover: 0.6, cooldown: 7, range: 3.2, angle: 1.9, power: 1.5, knock: 6, lift: 2.5, anim: 'windup', strikeAnim: 'attack_heavy', sfx: 'sword_swing', vfx: 'slash_arc', useRange: 3 },
  charge: { id: 'charge', name: 'Charge', shape: 'line', windup: 0.8, recover: 0.7, cooldown: 9, range: 9, width: 1.6, power: 1.3, knock: 9, lift: 4, anim: 'windup', strikeAnim: 'charge', sfx: 'stomp', vfx: 'dust', dash: true, useRange: 8 },
  volley: { id: 'volley', name: 'Aimed Shot', shape: 'shot', windup: 1.0, recover: 0.9, cooldown: 5, range: 18, width: 0.6, power: 1.0, knock: 3, lift: 1, anim: 'aim', strikeAnim: 'shoot', sfx: 'musket_shot', vfx: 'muzzle_smoke', blockable: true, useRange: 16 },
  rally_foes: { id: 'rally_foes', name: 'Rally', shape: 'self', windup: 0.6, recover: 0.8, cooldown: 16, range: 0, radius: 8, power: 0, anim: 'rally', sfx: 'shout', vfx: 'rally_ring' },
  lunge: { id: 'lunge', name: 'Lunge', shape: 'line', windup: 0.55, recover: 0.5, cooldown: 6, range: 6, width: 1.2, power: 1.4, knock: 4, lift: 1.5, anim: 'windup', strikeAnim: 'dash', sfx: 'whoosh', vfx: 'slash_arc', dash: true, useRange: 6 },
  feather_knives: { id: 'feather_knives', name: 'Feather Knives', shape: 'cone', windup: 0.6, recover: 0.5, cooldown: 8, range: 8, angle: 0.8, power: 1.2, knock: 2, anim: 'aim', strikeAnim: 'throw', sfx: 'whoosh', vfx: 'feathers', blockable: true, useRange: 8 },
  // Grandpa Wake
  wake_flurry: { id: 'wake_flurry', name: 'Old Man\'s Flurry', shape: 'cone', windup: 0.5, recover: 0.7, cooldown: 6, range: 2.4, angle: 1.4, power: 1.0, knock: 2.5, anim: 'windup', strikeAnim: 'flurry', sfx: 'punch', vfx: 'impact', hits: 4, blockable: true, useRange: 2.4 },
  tidefist: { id: 'tidefist', name: 'Tidefist', shape: 'cone', windup: 1.25, recover: 1.0, cooldown: 10, range: 4.5, angle: 1.3, power: 3, knock: 11, lift: 5, anim: 'tidefist_charge', strikeAnim: 'attack_heavy', sfx: 'impact_heavy', vfx: 'water_lance', useRange: 4 },
  wake_shove: { id: 'wake_shove', name: 'Shove', shape: 'circle', at: 'self', windup: 0.7, recover: 0.6, cooldown: 8, range: 0, radius: 2.6, power: 0.8, knock: 7, lift: 3, anim: 'windup', strikeAnim: 'attack_heavy', sfx: 'thud', vfx: 'shockwave', useRange: 2.2 },
  // wildlife
  snip: { id: 'snip', name: 'Snip!', shape: 'cone', windup: 0.35, recover: 0.4, cooldown: 5, range: 1.6, angle: 1.2, power: 1.2, status: 'slow', statusDur: 3, anim: 'windup', strikeAnim: 'special', sfx: 'blade_cut', vfx: 'impact', blockable: true, useRange: 1.6 },
  bellow: { id: 'bellow', name: 'Bellows Blast', shape: 'cone', windup: 0.9, recover: 0.8, cooldown: 9, range: 6, angle: 1.0, power: 0.8, knock: 9, lift: 2.5, anim: 'windup', strikeAnim: 'special', sfx: 'roar', vfx: 'dust', useRange: 5 },
  headbutt: { id: 'headbutt', name: 'Barnacle Bash', shape: 'line', windup: 0.9, recover: 0.8, cooldown: 8, range: 7, width: 1.8, power: 1.5, knock: 10, lift: 4, status: 'armor_break', statusDur: 5, anim: 'windup', strikeAnim: 'special', sfx: 'impact_heavy', vfx: 'dust', dash: true, useRange: 6 },
  dive_steal: { id: 'dive_steal', name: 'Dive & Steal', shape: 'line', windup: 0.7, recover: 0.6, cooldown: 8, range: 9, width: 1.4, power: 1.1, knock: 3, status: 'steal', anim: 'windup', strikeAnim: 'special', sfx: 'gull', vfx: 'feathers', dash: true, useRange: 9 },
  flash_blind: { id: 'flash_blind', name: 'Lantern Flash', shape: 'circle', at: 'self', windup: 0.9, recover: 0.6, cooldown: 12, range: 0, radius: 5, power: 0.2, status: 'blind', statusDur: 3, anim: 'windup', strikeAnim: 'special', sfx: 'magic', vfx: 'flash', useRange: 4 },
};

// ------------------------------------------------------------------------------------------------ encounters
export const ENCOUNTERS: Record<string, EncounterDef> = {
  prologue_wake: {
    id: 'prologue_wake', name: 'One Honest Hit', blurb: 'Grandpa Wake, Mercy Rock. Land one hit before sunset.',
    arena: { kind: 'island', island: 'mercy_rock', anchor: 'garden', radius: 11 },
    allies: 'captain', foes: [{ foe: 'grandpa_wake', side: 'enemy', at: [0, 4] }],
    props: [{ kind: 'powder_keg', side: 'center', at: [[-4.5, 1.5]] }, { kind: 'barrel', side: 'center', at: [[4.8, -2.4], [5.6, -1.6]] }, { kind: 'crate', side: 'center', at: [[-5.2, -3.6]] }],
    music: 'training', ambience: ['birds', 'waves_shore'], weather: 'clear', time: 16.5,
    canRetreat: true, win: 'script', lose: 'never', scripted: true, rewards: { gold: 0, bounty: 0, xp: 40 },
  },
  boarding_pirates: {
    id: 'boarding_pirates', name: 'Boarding Action', blurb: 'A pirate sloop grapples alongside. They want the ship. They can have the sea.',
    arena: { kind: 'ships', ally: 'player', enemy: 'brig', gap: 2.4, planks: 2, ropes: 2 },
    foes: [
      { foe: 'pirate_brawler', n: 2, side: 'enemy' }, { foe: 'pirate_cook', side: 'enemy' }, { foe: 'pirate_knives', side: 'enemy' },
      { foe: 'pirate_gunner', side: 'enemy' }, { foe: 'pirate_captain', side: 'enemy' },
    ],
    waves: [{ after: 'cleared', foes: [{ foe: 'pirate_brute', side: 'enemy' }, { foe: 'pirate_brawler', side: 'enemy' }], bark: 'Hullbreaker! Get up here!' }],
    props: [{ kind: 'barrel', side: 'ally', n: 2 }, { kind: 'powder_keg', side: 'enemy', n: 2 }, { kind: 'crate', side: 'enemy', n: 2 }, { kind: 'barrel', side: 'enemy', n: 1 }],
    music: 'battle', ambience: ['ocean', 'wind', 'ship_creak'], weather: 'breezy', time: 15,
    canRetreat: true, rewards: { gold: 220, bounty: 400, xp: 80 },
  },
  marine_patrol: {
    id: 'marine_patrol', name: 'Bluecoat Patrol', blurb: 'An Admiralty brig runs you down. The marines have muskets and paperwork.',
    arena: { kind: 'ships', ally: 'player', enemy: 'marine', gap: 2.6, planks: 1, ropes: 2 },
    foes: [{ foe: 'marine_rifleman', n: 2, side: 'enemy' }, { foe: 'marine_cutlass', n: 3, side: 'enemy' }, { foe: 'marine_sergeant', side: 'enemy' }],
    props: [{ kind: 'powder_keg', side: 'enemy', n: 1 }, { kind: 'crate', side: 'enemy', n: 2 }, { kind: 'barrel', side: 'ally', n: 1 }],
    music: 'battle', ambience: ['ocean', 'rain', 'ship_creak'], weather: 'rain', time: 11,
    canRetreat: true, rewards: { gold: 120, bounty: 650, xp: 90 },
  },
  island_wildlife: {
    id: 'island_wildlife', name: 'Furrowback Welcome', blurb: 'The locals have never seen people. They have opinions.',
    arena: { kind: 'island', island: 'furrowback', anchor: 'spawn', radius: 12 },
    foes: [{ foe: 'bellowhog', side: 'enemy' }, { foe: 'crabbit', n: 3, side: 'enemy' }, { foe: 'gulliath', side: 'enemy' }],
    props: [{ kind: 'crate', side: 'center', n: 2 }, { kind: 'barrel', side: 'center', n: 1 }],
    music: 'sea_adventure', ambience: ['forest', 'birds', 'waves_shore'], weather: 'clear', time: 13,
    canRetreat: true, rewards: { gold: 40, bounty: 0, xp: 60, items: [{ id: 'sweet_berries', qty: 3 }] },
  },
  arena_round1: {
    id: 'arena_round1', name: 'Clawhold: Round One', blurb: 'The Undertow and the elder Snout. The crowd wants blood. Or at least a good fall.',
    arena: { kind: 'ring', radius: 10, crowd: true },
    foes: [{ foe: 'twinfin', side: 'enemy' }, { foe: 'snoutbros', side: 'enemy' }],
    props: [{ kind: 'barrel', side: 'center', n: 2 }, { kind: 'powder_keg', side: 'center', at: [[0, 0]] }],
    music: 'arena', ambience: ['crowd'], weather: 'clear', time: 14, crowd: true,
    canRetreat: false, lose: 'party', rewards: { gold: 250, bounty: 300, xp: 90 },
  },
  arena_round2: {
    id: 'arena_round2', name: 'Clawhold: The Wall', blurb: 'Brakka the Wall has never taken a step back. Rustbucket has never taken a bath.',
    arena: { kind: 'ring', radius: 10, crowd: true },
    foes: [{ foe: 'brakka', side: 'enemy' }, { foe: 'rustbucket', side: 'enemy' }],
    props: [{ kind: 'powder_keg', side: 'center', n: 2 }, { kind: 'crate', side: 'center', n: 2 }],
    music: 'boss', ambience: ['crowd'], weather: 'clear', time: 17.5, crowd: true, win: 'boss',
    canRetreat: false, lose: 'party', rewards: { gold: 600, bounty: 900, xp: 160 },
  },
  rook_boss: {
    id: 'rook_boss', name: 'The Gilded Gull', blurb: 'The Magpie\'s Due, Rook Marrowby and every shiny thing he ever stole.',
    arena: { kind: 'ships', ally: 'player', enemy: 'magpie', gap: 2.4, planks: 2, ropes: 2 },
    foes: [{ foe: 'rook', side: 'enemy' }, { foe: 'pirate_brawler', n: 2, side: 'enemy' }, { foe: 'pirate_gunner', n: 2, side: 'enemy' }],
    waves: [{ after: 30, foes: [{ foe: 'pirate_knives', n: 2, side: 'enemy' }], bark: 'Magpies! To me!' }],
    props: [{ kind: 'powder_keg', side: 'enemy', n: 3 }, { kind: 'crate', side: 'enemy', n: 2 }, { kind: 'barrel', side: 'ally', n: 1 }],
    music: 'boss', ambience: ['ocean', 'storm', 'ship_creak'], weather: 'storm', time: 18.5, win: 'boss',
    canRetreat: true, rewards: { gold: 800, bounty: 1800, xp: 220 },
  },
  hesper_duel: {
    id: 'hesper_duel', name: 'Heave To!', blurb: 'Lt. Hesper Vane will inspect this vessel. With a sabre.',
    arena: { kind: 'ships', ally: 'player', enemy: 'cutter', gap: 2.4, planks: 1, ropes: 1 },
    foes: [{ foe: 'hesper_vane', side: 'enemy' }, { foe: 'marine_rifleman', n: 2, side: 'enemy' }, { foe: 'marine_cutlass', n: 2, side: 'enemy' }],
    props: [{ kind: 'powder_keg', side: 'enemy', n: 1 }, { kind: 'crate', side: 'ally', n: 1 }],
    music: 'boss', ambience: ['ocean', 'wind'], weather: 'fog', time: 8, win: 'boss',
    canRetreat: true, rewards: { gold: 300, bounty: 1200, xp: 180 },
  },
};
export const ENCOUNTER_IDS = Object.keys(ENCOUNTERS);
