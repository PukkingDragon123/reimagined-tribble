// Named looks (story NPCs, rivals, marines, pirates, arena fighters) and seeded generators for townsfolk.
import type { CharLook, RaceId } from '../data/types';

export interface Preset { name: string; look: CharLook; personality?: string; title?: string }
const L = (l: Partial<CharLook> & Pick<CharLook, 'race' | 'skin' | 'outfit' | 'colors'>): CharLook => ({ height: 1, build: 1, head: 1, arms: 1, legs: 1, ...l });

export const GRANDPA_WAKE: CharLook = L({
  race: 'human', height: 1.02, build: 1.18, head: 1.0, arms: 1.18, legs: 0.82, shoulders: 1.45, belly: 0.25, skin: '#dcae88',
  hair: 'none', beard: 'long', hairColor: '#e9e6df', eyes: 'sleepy', outfit: 'captainCoat', colors: ['#7a2c2c', '#3b3442', '#c9a45a'],
  hat: 'none', weapon: 'cane',
  extra: { age: 'old', scars: 2, forearm: 2.1, muscle: 1.35, tattered: true, coatLen: 1.25, personality: 'serious', beardColor: '#f2efe8', eyeColor: '#7aa0b8', waistcoat: '#4a3b2c', lining: '#2f4a6a' },
});
/** the Ledger King's body: a gaunt, tall human shape. Rendered as a void (src/chars/voidKing.ts): only its silhouette,
 * fraying ink and two pale eyes show, so the clothes are plain and tight (no robe, coat or crown) */
export const LEDGER_KING: CharLook = L({
  race: 'human', height: 1.26, build: 0.72, head: 0.96, arms: 1.14, legs: 1.08, shoulders: 1.08, skin: '#141418',
  hair: 'none', hairColor: '#141418', eyes: 'sharp', outfit: 'rags', colors: ['#141418', '#141418', '#141418'], hat: 'none', weapon: 'none',
  extra: { personality: 'serious', fem: 0 },
});
export const ROOK_MARROWBY: CharLook = L({
  race: 'beastkin', height: 1.12, build: 0.82, head: 1.08, arms: 1.05, legs: 1.08, shoulders: 1.05, skin: '#2a2c3c', hair: 'none',
  eyes: 'sharp', outfit: 'captainCoat', colors: ['#1d2a4c', '#efe2b8', '#e3b23c'], hat: 'tricorn', weapon: 'cutlass',
  extra: { snout: 'crow', ears: 'tuft', tail: 'fan', gilded: true, epaulettes: true, gildedBeak: true, plume: true, hatColor: '#15151f', hatTrim: '#f2c64a', personality: 'proud', eyeColor: '#f0c040', feather: '#2a2c3c', featherTip: '#4a4f78', lining: '#7a1f2a', waistcoat: '#e3b23c' },
});
export const HESPER_VANE: CharLook = L({
  race: 'human', height: 1.06, build: 0.84, head: 1.02, arms: 1.0, legs: 1.12, shoulders: 1.0, skin: '#f2d4bd', hair: 'bun', hairColor: '#d8d2c6',
  eyes: 'sharp', outfit: 'uniform', colors: ['#2a4c9a', '#f3f0e6', '#d9a441'], hat: 'bicorne', weapon: 'cutlass',
  extra: { officer: true, personality: 'guard', eyeColor: '#3d6fa8', hatColor: '#1c2236', hatTrim: '#e9c25a', boots: '#22202a' },
});

const PAL: Record<string, string[]> = {
  human: ['#f1c9a5', '#e0ac85', '#c68a62', '#8d5a3b', '#5e3a24', '#f6dcc4'],
  gillfolk: ['#5fb3b3', '#4d8fac', '#7ec8a9', '#3e6f8f', '#9fd6c8', '#c7a7d8'],
  beastkin: ['#8a6a50', '#5a4636', '#b08b63', '#3a3a42', '#d8c3a5', '#6e5a4a'],
  giant: ['#b9906b', '#9a7a62', '#c8a486', '#7d6a5a', '#a89078'],
  skyborn: ['#efdcc7', '#e8cbb0', '#d9b89a', '#f6e8da'],
  cogborn: ['#b5893b', '#8f8f96', '#a0603a', '#c8b070', '#6f7f8a'],
};
const CLOTH = ['#a3242b', '#2e4a5c', '#3d5a4a', '#6b4a2e', '#7a3f8a', '#c8792e', '#2f2a3a', '#8c8f96', '#d9c49a', '#4a6a9a', '#9a2f4a', '#e3c35a', '#f4efe4', '#3a5a2a'];
const HAIRC = ['#2b1d16', '#3a2a20', '#7a4b2a', '#d98c3f', '#e9d8a6', '#1d1612', '#8a8a8a', '#b0352a', '#f2efe8'];

function rng(seed: number) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const pick = <T>(r: () => number, a: T[]) => a[Math.floor(r() * a.length) % a.length];

/** A random islander of a race (or a random race). Deterministic per seed. */
export function randomTownsfolk(seed: number, race?: RaceId): CharLook {
  const r = rng(seed + 11);
  const rc: RaceId = race ?? pick(r, ['human', 'human', 'human', 'gillfolk', 'beastkin', 'beastkin', 'giant', 'skyborn', 'cogborn'] as RaceId[]);
  const c: [string, string, string] = [pick(r, CLOTH), pick(r, CLOTH), pick(r, CLOTH)];
  const base = L({ race: rc, skin: pick(r, PAL[rc]), outfit: pick(r, ['vest', 'rags', 'cookApron', 'robe', 'vest']), colors: c });
  base.height = 0.8 + r() * 0.45; base.build = 0.75 + r() * 0.75; base.head = 0.9 + r() * 0.35; base.legs = 0.8 + r() * 0.35; base.belly = r() < 0.35 ? r() * 0.8 : 0;
  base.hair = pick(r, ['spiky', 'long', 'bun', 'wild', 'slick', 'pony', 'braids', 'afro', 'none', 'topknot']);
  base.hairColor = pick(r, HAIRC);
  base.eyes = pick(r, ['round', 'round', 'sharp', 'sleepy']);
  base.hat = pick(r, ['none', 'none', 'bandana', 'strawWide', 'cap', 'none', 'hood']);
  base.weapon = 'none';
  base.beard = rc === 'human' || rc === 'giant' ? pick(r, ['none', 'none', 'stubble', 'full', 'moustache', 'goatee', 'mutton']) : undefined;
  const x: Record<string, unknown> = {};
  if (r() < 0.2) x.age = 'old';
  if (rc === 'gillfolk') { x.fins = true; x.gills = true; base.hair = r() < 0.6 ? 'none' : base.hair; }
  if (rc === 'beastkin') {
    const kind = pick(r, ['boar', 'raccoon', 'cat', 'crow']);
    x.snout = kind; x.ears = kind === 'boar' ? 'boar' : kind === 'raccoon' ? 'round' : kind === 'crow' ? 'tuft' : 'pointed';
    x.tail = kind === 'boar' ? 'curl' : kind === 'raccoon' ? 'ringed' : kind === 'crow' ? 'fan' : 'long'; x.tusks = kind === 'boar';
    if (kind === 'crow') { base.hair = 'none'; base.skin = pick(r, ['#2a2c3c', '#3a3a42', '#5a4a3a']); }
    if (kind === 'raccoon') base.skin = pick(r, ['#6f6a6e', '#7a7470', '#5a5658']);
  }
  if (rc === 'giant') { base.height = 1.9 + r() * 0.7; base.head = 0.7 + r() * 0.15; base.shoulders = 1.2 + r() * 0.4; base.outfit = pick(r, ['harness', 'rags', 'vest']); }
  if (rc === 'skyborn') { x.wings = 'feather'; base.height = 1.05 + r() * 0.25; base.build = 0.65 + r() * 0.25; base.legs = 1.1 + r() * 0.15; }
  if (rc === 'cogborn') { x.antenna = r() < 0.7; x.screenFace = true; base.eyes = 'visor'; base.hair = undefined; base.outfit = 'plates'; base.legs = 0.6 + r() * 0.3; base.colors[0] = pick(r, ['#c8a050', '#8f8f96', '#a0603a']); }
  if (r() < 0.12) x.eyepatch = true;
  if (r() < 0.2) x.scars = 1;
  if (rc === 'human' && r() < 0.08) x.peg = true;
  base.extra = x;
  return base;
}

/** Azure Admiralty marine ("Bluecoat") */
export function marineGrunt(seed: number): CharLook {
  const r = rng(seed + 101);
  const rc = pick(r, ['human', 'human', 'human', 'gillfolk', 'giant', 'beastkin'] as RaceId[]);
  const l = randomTownsfolk(seed + 5, rc);
  l.outfit = 'uniform'; l.colors = ['#2a4c9a', '#f3f0e6', pick(r, ['#d9a441', '#c23b2e', '#f3f0e6'])];
  l.hat = pick(r, ['cap', 'helmet', 'cap']); l.weapon = pick(r, ['musket', 'cutlass', 'musket', 'flintlock']);
  l.beard = rc === 'human' ? pick(r, ['none', 'none', 'moustache', 'stubble']) : undefined;
  l.extra = { ...(l.extra || {}), personality: 'guard', hatColor: '#1c2236', boots: '#22202a', eyepatch: false, peg: false };
  l.build = Math.max(0.85, l.build); if (rc === 'human') l.height = 0.95 + r() * 0.15;
  return l;
}
/** a rival pirate */
export function pirateLook(seed: number): CharLook {
  const r = rng(seed + 303);
  const l = randomTownsfolk(seed + 17);
  l.outfit = pick(r, ['vest', 'rags', 'captainCoat', 'vest', 'harness']);
  l.hat = pick(r, ['bandana', 'tricorn', 'none', 'bandana', 'strawWide']);
  l.weapon = pick(r, ['cutlass', 'flintlock', 'knives', 'cutlass', 'harpoon', 'pan', 'anchor']);
  if (l.race === 'cogborn') l.weapon = pick(r, ['wrench', 'flintlock']);
  l.colors = [pick(r, ['#a3242b', '#2f2a3a', '#6b2b2b', '#3a3f55', '#5a2a4a']), pick(r, ['#2f2a3a', '#d9c49a', '#3c5a3a', '#6b4a2e']), pick(r, ['#d9a441', '#e07a3a', '#c23b2e', '#e3c35a'])];
  l.extra = { ...(l.extra || {}), personality: pick(r, ['cocky', 'feral', 'sly', 'lazy', '']), eyepatch: r() < 0.25, scars: r() < 0.5 ? 1 : 0 };
  return l;
}

export const ARENA_FIGHTERS: Record<string, Preset> = {
  brakka: { name: 'Brakka the Wall', title: 'Clawhold champion', personality: 'feral', look: L({ race: 'giant', height: 2.6, build: 1.7, head: 0.66, arms: 1.3, legs: 0.8, shoulders: 1.6, skin: '#9a7a62', hair: 'mohawk', hairColor: '#b0352a', beard: 'full', eyes: 'beady', outfit: 'armor', colors: ['#5a5f6a', '#3a2a22', '#c8a050'], weapon: 'anchor', extra: { scars: 2 } }) },
  twinfin: { name: 'Twinfin Sal', title: 'the Undertow', personality: 'sly', look: L({ race: 'gillfolk', height: 1.18, build: 0.8, head: 0.95, arms: 1.3, legs: 1.2, skin: '#3e6f8f', hair: 'none', eyes: 'sharp', outfit: 'harness', colors: ['#2a2a3a', '#7ec8a9', '#e07a3a'], weapon: 'knives', extra: { fins: true, gills: true } }) },
  rustbucket: { name: 'Rustbucket', title: 'the Boiler', personality: 'robot', look: L({ race: 'cogborn', height: 1.5, build: 1.7, head: 0.85, arms: 1.35, legs: 0.65, shoulders: 1.5, skin: '#a0603a', eyes: 'visor', outfit: 'plates', colors: ['#7a4a2a', '#3a3a42', '#e07a3a'], weapon: 'wrench', extra: { antenna: false, screenFace: true, glowColor: '#ff8a4a' } }) },
  talon: { name: 'Madame Talon', title: 'the Plummet', personality: 'aloof', look: L({ race: 'skyborn', height: 1.3, build: 0.7, head: 0.92, arms: 1.1, legs: 1.25, skin: '#f6e8da', hair: 'long', hairColor: '#3a2a4a', eyes: 'sharp', outfit: 'robe', colors: ['#3a2a4a', '#e8e1d0', '#c23b2e'], hat: 'none', weapon: 'harpoon', extra: { wings: 'feather', feather: '#4a3a5a', featherTip: '#c23b2e' } }) },
  snoutbros: { name: 'Gristle Snout', title: 'the elder brother', personality: 'feral', look: L({ race: 'beastkin', height: 1.05, build: 1.7, head: 1.2, arms: 1.0, legs: 0.7, belly: 0.8, skin: '#b08b63', hair: 'mohawk', hairColor: '#3a2a20', eyes: 'beady', outfit: 'harness', colors: ['#6b4a2e', '#6b2b2b', '#c8a050'], weapon: 'pan', extra: { snout: 'boar', ears: 'boar', tail: 'curl', tusks: true } }) },
};

export const PRESETS: Record<string, Preset> = {
  grandpa: { name: 'Grandpa Wake', title: 'the Last Saltcrown', personality: 'serious', look: GRANDPA_WAKE },
  ledgerKing: { name: 'The Ledger King', title: 'the Ledgerstone', personality: 'serious', look: LEDGER_KING },
  rook: { name: 'Capt. Rook Marrowby', title: 'the Gilded Gull', personality: 'proud', look: ROOK_MARROWBY },
  vane: { name: 'Lt. Hesper Vane', title: 'Azure Admiralty', personality: 'guard', look: HESPER_VANE },
  marine1: { name: 'Bluecoat', personality: 'guard', look: marineGrunt(1) },
  marine2: { name: 'Bluecoat', personality: 'guard', look: marineGrunt(2) },
  marine3: { name: 'Bluecoat', personality: 'guard', look: marineGrunt(5) },
  pirate1: { name: 'Pirate', look: pirateLook(3) },
  pirate2: { name: 'Pirate', look: pirateLook(8) },
  ...ARENA_FIGHTERS,
};

/** one of each race (for the races line-up) */
export function raceLineup(seed = 1): { name: string; look: CharLook }[] {
  const races: RaceId[] = ['human', 'gillfolk', 'beastkin', 'beastkin', 'giant', 'skyborn', 'cogborn'];
  return races.map((rc, i) => ({ name: rc, look: randomTownsfolk(seed * 13 + i * 7, rc) }));
}
