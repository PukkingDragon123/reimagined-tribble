// Fixed, handcrafted world layout for the Cradle Shoals (sea units; ship cruises ~12 u/s).
export type IslandKind = 'tutorial' | 'town' | 'arena' | 'ruins' | 'wild' | 'fort' | 'secret';
export interface IslandDef {
  id: string; name: string; kind: IslandKind; x: number; z: number; radius: number;
  blurb: string; saveZone?: string; services?: string[]; danger: number; music: string; biome: 'meadow' | 'town' | 'rock' | 'jungle' | 'ruins' | 'sand';
}
export const ISLANDS: IslandDef[] = [
  { id: 'mercy_rock', name: 'Mercy Rock', kind: 'tutorial', x: 0, z: 0, radius: 55, biome: 'meadow', danger: 0, music: 'sea_calm', saveZone: 'Lighthouse Shrine', blurb: 'A green thumb of rock with a lighthouse, a shack, and an old man who used to own the sea.' },
  { id: 'port_brindle', name: 'Port Brindle', kind: 'town', x: 430, z: -250, radius: 95, biome: 'town', danger: 1, music: 'port_town', saveZone: 'Harbour Shrine', services: ['food', 'restaurant', 'candy', 'toys', 'weapons', 'doctor', 'shipwright', 'animals', 'tavern', 'black_market', 'training', 'bounty', 'warehouse', 'checkpoint'], blurb: 'A rowdy port built inside the ribcage of a sea-giant who died laughing. The ribs hold up the laundry lines.' },
  { id: 'clawhold', name: 'Clawhold', kind: 'arena', x: 590, z: -90, radius: 48, biome: 'rock', danger: 2, music: 'arena', services: ['arena'], blurb: 'A colosseum inside the shell of a crab the size of a mountain. The crab is mostly dead.' },
  { id: 'mossjaw', name: 'Mossjaw Ruins', kind: 'ruins', x: -400, z: -410, radius: 70, biome: 'ruins', danger: 3, music: 'ruins', saveZone: 'Feather Shrine', blurb: 'Skyborn temples sinking into moss. The stone faces all look up, as if waiting for something to come back.' },
  { id: 'furrowback', name: 'Furrowback Key', kind: 'wild', x: -280, z: 360, radius: 80, biome: 'jungle', danger: 2, music: 'sea_adventure', services: ['taming'], blurb: 'A jungle island on the back of something enormous and asleep. The animals here have never seen people. They are about to.' },
  { id: 'bluecoat_watch', name: 'Bluecoat Watch', kind: 'fort', x: 260, z: -520, radius: 40, biome: 'rock', danger: 4, music: 'battle', services: ['checkpoint'], blurb: 'The Azure Admiralty\'s fort. White walls, blue flags, cannons that have never once missed lunch.' },
  { id: 'gull_spit', name: 'Gull Spit', kind: 'secret', x: 160, z: 300, radius: 22, biome: 'sand', danger: 1, music: 'sea_calm', blurb: 'A sandbar that appears at low tide. Something is buried under the X. There is always an X.' },
  { id: 'wreck_reef', name: 'Wreckers\' Reef', kind: 'secret', x: -120, z: -230, radius: 30, biome: 'rock', danger: 2, music: 'sea_adventure', blurb: 'Three ships died here. Their cargo didn\'t.' },
];
export const ISLAND = Object.fromEntries(ISLANDS.map((i) => [i.id, i]));
export const WORLD_RADIUS = 900; // the Wall of Weather begins beyond this
