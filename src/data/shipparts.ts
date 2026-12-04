// Ship hulls + placeable parts for blueprint mode. Grid cell = 1m. x across beam (0..w-1), y along length (0 = bow).
export interface HullDef { id: string; name: string; grid: { w: number; l: number }; masts: number; maxHp: number; speed: number; turn: number; crew: number; cost: number; desc: string }
export const HULLS: Record<string, HullDef> = {
  dinghy: { id: 'dinghy', name: 'Dinghy', grid: { w: 3, l: 7 }, masts: 1, maxHp: 120, speed: 10, turn: 1.3, crew: 4, cost: 0, desc: 'A rowboat that got ideas.' },
  sloop: { id: 'sloop', name: 'Sloop', grid: { w: 4, l: 10 }, masts: 1, maxHp: 220, speed: 12, turn: 1.1, crew: 6, cost: 900, desc: 'Fast, nimble, cramped. Giants hate it.' },
  cutter: { id: 'cutter', name: 'Admiralty Cutter', grid: { w: 4, l: 12 }, masts: 1, maxHp: 260, speed: 14, turn: 1.0, crew: 8, cost: 1400, desc: 'Built to chase pirates. Now it is one.' },
  brig: { id: 'brig', name: 'Brig', grid: { w: 5, l: 14 }, masts: 2, maxHp: 420, speed: 11, turn: 0.8, crew: 12, cost: 2600, desc: 'Two masts, a proper gun deck, room for a giant to sit down.' },
  galleon: { id: 'galleon', name: 'Galleon', grid: { w: 7, l: 20 }, masts: 3, maxHp: 800, speed: 9, turn: 0.55, crew: 24, cost: 7000, desc: 'A floating town with cannons.' },
};
export type PartCat = 'core' | 'weapon' | 'living' | 'utility' | 'defense' | 'deco';
export interface PartDef {
  id: string; name: string; cat: PartCat; size: [number, number]; cost: number; desc: string;
  edge?: boolean;            // must touch the side rail (guns, ramps)
  unique?: boolean; required?: boolean;
  effects: Partial<Record<'guns' | 'gunRange' | 'cargo' | 'crewCap' | 'giantBeds' | 'food' | 'morale' | 'xp' | 'pens' | 'repair' | 'heal' | 'hp' | 'board' | 'swing' | 'speed', number>>;
  job?: string;              // crew job that works here (cook, gunner, shipwright, doctor, beastkeeper, lookout)
}
const P = (p: PartDef) => p;
export const PARTS: Record<string, PartDef> = Object.fromEntries([
  P({ id: 'helm', name: 'Helm', cat: 'core', size: [1, 1], cost: 0, required: true, unique: true, desc: 'The wheel. Someone has to hold it.', effects: {}, job: 'navigator' }),
  P({ id: 'mast', name: 'Mast', cat: 'core', size: [1, 1], cost: 200, required: true, desc: 'Sails and rigging. More masts, more speed.', effects: { speed: 1 }, job: 'lookout' }),
  P({ id: 'cannon', name: 'Cannon', cat: 'weapon', size: [1, 2], cost: 150, edge: true, desc: 'A twelve-pounder. Fires broadside.', effects: { guns: 1 }, job: 'gunner' }),
  P({ id: 'long_nine', name: 'Long Nine', cat: 'weapon', size: [2, 2], cost: 420, edge: true, desc: 'Big gun, big range, big space.', effects: { guns: 2, gunRange: 0.3 }, job: 'gunner' }),
  P({ id: 'swivel', name: 'Swivel Gun', cat: 'weapon', size: [1, 1], cost: 90, edge: true, desc: 'Rail-mounted. Shreds boarders.', effects: { guns: 0.5 }, job: 'gunner' }),
  P({ id: 'crane', name: 'Cargo Crane', cat: 'utility', size: [1, 1], cost: 260, desc: 'Lifts cargo. In battle: swing the hook to sweep enemies off the deck.', effects: { cargo: 4, swing: 1 }, job: 'boatswain' }),
  P({ id: 'raised_deck', name: 'Raised Deck', cat: 'defense', size: [2, 3], cost: 300, desc: 'High ground. Gunners and shooters on it get +30% range.', effects: { gunRange: 0.3 } }),
  P({ id: 'kitchen', name: 'Galley', cat: 'living', size: [2, 2], cost: 180, desc: 'Food lasts longer, meals raise morale.', effects: { food: 0.2, morale: 5 }, job: 'cook' }),
  P({ id: 'big_kitchen', name: 'Grand Galley', cat: 'living', size: [3, 2], cost: 480, desc: 'A real kitchen. Pim weeps with joy.', effects: { food: 0.45, morale: 12 }, job: 'cook' }),
  P({ id: 'hammocks', name: 'Hammocks', cat: 'living', size: [2, 2], cost: 120, desc: 'Sleeps four.', effects: { crewCap: 4 } }),
  P({ id: 'giant_bunk', name: 'Giant\'s Bunk', cat: 'living', size: [3, 3], cost: 340, desc: 'Sleeps one giant comfortably (or six people uncomfortably).', effects: { crewCap: 1, giantBeds: 1, morale: 3 } }),
  P({ id: 'pen', name: 'Animal Pen', cat: 'living', size: [2, 3], cost: 220, desc: 'Room for two companions.', effects: { pens: 2 }, job: 'beastkeeper' }),
  P({ id: 'training', name: 'Training Yard', cat: 'utility', size: [2, 2], cost: 260, desc: 'Dummies and targets. Crew gain XP while sailing.', effects: { xp: 0.25 } }),
  P({ id: 'storage', name: 'Cargo Hold', cat: 'utility', size: [1, 2], cost: 80, desc: 'Crates and barrels. +6 cargo.', effects: { cargo: 6 } }),
  P({ id: 'workshop', name: 'Workshop', cat: 'utility', size: [2, 2], cost: 300, desc: 'Repairs the hull while sailing.', effects: { repair: 2 }, job: 'shipwright' }),
  P({ id: 'sick_bay', name: 'Sick Bay', cat: 'living', size: [2, 2], cost: 280, desc: 'Injuries heal faster.', effects: { heal: 1 }, job: 'doctor' }),
  P({ id: 'armor', name: 'Iron Plating', cat: 'defense', size: [1, 1], cost: 110, edge: true, desc: 'Bolted plates. +40 hull HP.', effects: { hp: 40 } }),
  P({ id: 'ramp', name: 'Boarding Ramp', cat: 'utility', size: [1, 2], cost: 160, edge: true, desc: 'Drop it on enemy decks: faster, safer boarding.', effects: { board: 1 } }),
  P({ id: 'barrels', name: 'Powder Barrels', cat: 'deco', size: [1, 1], cost: 30, desc: 'Throwable in battle. Also explosive in battle. Careful.', effects: {} }),
  P({ id: 'lanterns', name: 'Lantern Post', cat: 'deco', size: [1, 1], cost: 25, desc: 'Warm light. +1 morale at night.', effects: { morale: 1 } }),
].map((p) => [p.id, p]));
export const FIGUREHEADS = ['none', 'gull', 'mermaid', 'ram', 'woolwyrm', 'skull', 'crown'];
export const FLAGS = ['jolly', 'biscuit', 'crossed_ladles', 'eye', 'crown', 'wyrm'];
