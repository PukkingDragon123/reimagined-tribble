import type { RaceId } from './types';

export interface RaceDef {
  id: RaceId; name: string; plural: string; blurb: string;
  body: string; culture: string; architecture: string; movement: string; equipment: string;
  ability: { name: string; desc: string }; weakness: { name: string; desc: string };
  mods: { hp: number; speed: number; food: number; knockbackResist: number; swim: number };
  palette: string[]; // skin tones / plating
}

export const RACES: Record<RaceId, RaceDef> = {
  human: {
    id: 'human', name: 'Human', plural: 'Humans',
    blurb: 'Short-lived, stubborn, everywhere. The Wide Brine is full of humans who were told to stay home.',
    body: 'Every shape there is. Average height, average reach, above-average nerve.',
    culture: 'Port towns, guild charters, tavern songs, grudges kept in writing.',
    architecture: 'Timber frames, plaster, red clay roofs stacked up hillsides; bell towers and drying laundry.',
    movement: 'Quick feet, rolls, clumsy swimmers.',
    equipment: 'Cutlasses, flintlocks, boarding axes, whatever was cheapest.',
    ability: { name: 'Second Wind', desc: 'Once per battle, survives a lethal hit with 1 HP and a shout.' },
    weakness: { name: 'Ordinary', desc: 'No natural armour, wings, gills or plating. Gets tired.' },
    mods: { hp: 1, speed: 1, food: 1, knockbackResist: 0, swim: 0.7 },
    palette: ['#f1c9a5', '#e0ac85', '#c68a62', '#8d5a3b', '#5e3a24', '#f6dcc4'],
  },
  gillfolk: {
    id: 'gillfolk', name: 'Gillfolk', plural: 'Gillfolk',
    blurb: 'Fish-folk of the reef cities. They sing to the tide and the tide, mostly, listens.',
    body: 'Long limbs, webbed hands, fin crests, gill slits along the neck. Skin that shimmers when wet.',
    culture: 'Song-law, tide calendars, debts settled in pearls. Dry-landers are pitied, politely.',
    architecture: 'Coral and shell domes, tide pools as streets, lantern-fish chandeliers.',
    movement: 'Fluid and slippery; dodges slide. In water they are the fastest thing alive.',
    equipment: 'Harpoons, tridents, coral blades, pressure-guns that shoot water.',
    ability: { name: 'Tidesense', desc: 'Swims at full speed, rescues allies who fall overboard, water skills +25%.' },
    weakness: { name: 'Drying Out', desc: 'Loses stamina regen on hot dry land. Fire hurts 20% more.' },
    mods: { hp: 1, speed: 1.05, food: 1, knockbackResist: 0, swim: 1.6 },
    palette: ['#5fb3b3', '#4d8fac', '#7ec8a9', '#3e6f8f', '#9fd6c8', '#c7a7d8'],
  },
  beastkin: {
    id: 'beastkin', name: 'Beastkin', plural: 'Beastkin',
    blurb: 'Boar, raccoon, crow, cat, and a hundred lineages more. Loud, loyal, and always hungry.',
    body: 'Animal heads and hands on sturdy frames; tusks, snouts, tails, claws. Every family looks different.',
    culture: 'Clan feasts, honour duels, oral histories sung around fires, very strong opinions about smells.',
    architecture: 'Burrow-halls, stilt villages, hide tents painted with clan marks.',
    movement: 'Explosive sprints, drops to all fours to charge.',
    equipment: 'Claws, clubs, bolas, heavy shields.',
    ability: { name: 'Feral Blood', desc: 'Below 30% HP: +30% damage and attack speed. Excellent scouts.' },
    weakness: { name: 'Big Appetite', desc: 'Eats 50% more. Panics in thunderstorms unless loyal.' },
    mods: { hp: 1.1, speed: 1.1, food: 1.5, knockbackResist: 0.1, swim: 0.8 },
    palette: ['#8a6a50', '#5a4636', '#b08b63', '#3a3a42', '#d8c3a5', '#6e5a4a'],
  },
  giant: {
    id: 'giant', name: 'Giant', plural: 'Giants',
    blurb: 'Three men tall and gentle until they are not. A giant on deck changes how a ship floats.',
    body: 'Enormous, heavy-shouldered, tiny heads or huge ones, hands like rowboats.',
    culture: 'Slow councils, long memories, carved stone ledgers. Patience is a virtue; so is a big lunch.',
    architecture: 'Megalithic stone, doors you could sail through, tables at roof height.',
    movement: 'Slow, heavy steps that shake the deck. Cannot be knocked down easily.',
    equipment: 'Anchors, uprooted masts, chains, boulders.',
    ability: { name: 'Mountain', desc: 'Huge HP, immune to knockback, sweeping attacks; can throw allies and barrels.' },
    weakness: { name: 'Too Big', desc: 'Slow. Needs large rooms or loses morale. Eats triple.' },
    mods: { hp: 2.4, speed: 0.75, food: 3, knockbackResist: 0.9, swim: 0.5 },
    palette: ['#c9a27e', '#a77d5a', '#8f9aa6', '#d9b48f', '#7a5c44', '#b7a08a'],
  },
  skyborn: {
    id: 'skyborn', name: 'Skyborn', plural: 'Skyborn',
    blurb: 'Winged folk of the high aeries. They remember when the islands floated. Nobody believes them.',
    body: 'Tall, light-boned, feathered wings, narrow faces, very still eyes.',
    culture: 'Wind-reading, feather tattoos, poems that must be shouted from cliffs.',
    architecture: 'Cliff aeries of white stone, wind chimes, rope bridges, open arches.',
    movement: 'Hop-glides; leaps over gaps and railings; dives from above.',
    equipment: 'Throwing knives, glaives, longbows, wind-fans.',
    ability: { name: 'Glide', desc: 'Leaps gaps, never falls overboard, scouts from the masthead (+map reveal).' },
    weakness: { name: 'Hollow Bones', desc: 'Low HP. Soaked wings in rain = grounded.' },
    mods: { hp: 0.8, speed: 1.15, food: 0.8, knockbackResist: -0.2, swim: 0.4 },
    palette: ['#f3e3d3', '#e6cbb0', '#cfd6e6', '#b89a7a', '#f7efe6', '#8e7a9c'],
  },
  cogborn: {
    id: 'cogborn', name: 'Cogborn', plural: 'Cogborn',
    blurb: 'Clockwork people built by someone, for something. They are still arguing about what.',
    body: 'Brass shells, boxy or barrel-shaped, screen faces or lens eyes, steam vents, rivets.',
    culture: 'Maintenance rituals, serial-number names, an obsession with doing jokes correctly.',
    architecture: 'Copper towers, gear-driven bridges, steam organs that play at noon.',
    movement: 'Stiff, precise, whirring joints; some roll on treads.',
    equipment: 'Built-in tools, rivet guns, saw-arms, magnet hooks.',
    ability: { name: 'Built Different', desc: 'No food (oil instead), immune to bleed and poison, repaired instead of healed.' },
    weakness: { name: 'Rust', desc: 'Falling in the sea deals heavy damage; rain slows; lightning stuns.' },
    mods: { hp: 1.2, speed: 0.95, food: 0, knockbackResist: 0.3, swim: 0 },
    palette: ['#b5893b', '#8c6b3a', '#a7b0b5', '#6f7a80', '#c9a55c', '#7b4f2c'],
  },
};
