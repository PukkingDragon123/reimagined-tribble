// Shops on foot: who runs them, when they open, what is on the shelf, and the services they sell.
// Prices come from data/economy.ts (island supply / demand x drift x saturation); stock refills each morning.
import type { CharLook } from './types';

export type ShopKind = 'goods' | 'shipwright' | 'animals' | 'tailor' | 'tavern';
export interface StockLine { item: string; qty: number }
/** a non-item purchase (hull repair, a ship part, a dye, galley stores, a round for the house) */
export interface ServiceDef {
  id: string; label: string; desc: string; icon: string;
  /** 'repair:<fraction>' 'sails' 'part:<partId>' 'supply:<food>:<water>' 'material:<kind>:<qty>' 'look:<json patch>' 'round' 'animal:<def>' 'heal' */
  effect: string;
  price: number;
}
export interface ShopDef {
  id: string; name: string; keeper: string; kind: ShopKind;
  /** panel skin + title icon */
  skin: 'wood' | 'oak' | 'parch' | 'leather' | 'dark'; icon: string;
  /** open hours (24 h, wraps) */
  open: [number, number];
  /** sign / stall flavour (props) */
  sign: string; service: string;
  stock: StockLine[];
  /** buys these item kinds from you ('*' = anything with a value) */
  buys: string[];
  services?: ServiceDef[];
  /** price markup (black market 1.3, tavern 1.2) */
  markup?: number;
  /** blurb under the title */
  blurb: string;
}

const S = (item: string, qty: number): StockLine => ({ item, qty });
export const SHOPS: Record<string, ShopDef> = {
  provisions: {
    id: 'provisions', name: 'Pocket Provisions', keeper: 'dimsy', kind: 'goods', skin: 'oak', icon: 'food', open: [6, 20], sign: 'sign_food', service: 'food',
    blurb: 'Hardtack, fish, fruit, pickles. Everything a crew eats, and a few things it shouldn\'t.',
    stock: [S('hardtack', 24), S('salted_fish', 14), S('island_fruit', 10), S('pickled_eggs', 8), S('jerky', 8), S('feast', 2), S('rock_candy', 10), S('taffy', 6)],
    buys: ['food', 'candy', 'bait'],
    services: [
      { id: 'stores_s', label: 'Stock the galley (10 days)', desc: 'Ten days of food and water, barrelled and delivered to the pier.', icon: 'food', effect: 'supply:10:10', price: 55 },
      { id: 'stores_l', label: 'Stock the galley (25 days)', desc: 'Enough to cross the Shoals twice and still have leftovers.', icon: 'feast', effect: 'supply:25:25', price: 120 },
    ],
  },
  weapons: {
    id: 'weapons', name: 'Ironwhistle Arms', keeper: 'brask', kind: 'goods', skin: 'dark', icon: 'sword', open: [7, 19], sign: 'sign_weapons', service: 'weapons',
    blurb: 'Steel, shot and stitched leather. No refunds. If it breaks, you swung it wrong.',
    stock: [S('rusty_cutlass', 3), S('fine_cutlass', 1), S('flintlock', 1), S('brass_knuckles', 2), S('leather_vest', 2), S('powder', 8)],
    buys: ['weapon', 'armor', 'material'],
  },
  shipwright: {
    id: 'shipwright', name: 'Keelhook\'s Slip', keeper: 'haddie', kind: 'shipwright', skin: 'oak', icon: 'ship', open: [6, 20], sign: 'sign_shipwright', service: 'shipwright',
    blurb: 'Hull patched, sails sewn, parts fitted. Bring the receipt to the blueprint table aboard.',
    stock: [S('wood', 20), S('iron', 10), S('cloth', 12)],
    buys: ['material'],
    services: [
      { id: 'patch', label: 'Patch the hull (+25%)', desc: 'Caulk, tar and a few honest planks.', icon: 'wood', effect: 'repair:0.25', price: 0 },
      { id: 'refit', label: 'Full refit', desc: 'Every seam caulked, every plank sound. She\'ll float like she means it.', icon: 'ship', effect: 'repair:1', price: 0 },
      { id: 'sails', label: 'Mend the sails', desc: 'New canvas where the old canvas gave up.', icon: 'cloth', effect: 'sails', price: 45 },
      { id: 'p_hammocks', label: 'Hammocks (sleeps 4)', desc: 'Part crate for the blueprint table: +4 crew bunks.', icon: 'cloth', effect: 'part:hammocks', price: 120 },
      { id: 'p_giant', label: 'Giant\'s Bunk', desc: 'Part crate: one giant sleeps comfortably. Or six people badly.', icon: 'wood', effect: 'part:giant_bunk', price: 340 },
      { id: 'p_cannon', label: 'Cannon (12-pounder)', desc: 'Part crate: a broadside gun for the rail.', icon: 'cannon', effect: 'part:cannon', price: 150 },
      { id: 'p_storage', label: 'Cargo Hold', desc: 'Part crate: crates and barrels, +6 cargo.', icon: 'chest', effect: 'part:storage', price: 80 },
      { id: 'p_kitchen', label: 'Galley', desc: 'Part crate: food lasts longer, meals raise morale.', icon: 'feast', effect: 'part:kitchen', price: 180 },
      { id: 'p_armor', label: 'Iron Plating', desc: 'Part crate: bolted plates, +40 hull.', icon: 'iron', effect: 'part:armor', price: 110 },
    ],
  },
  animals: {
    id: 'animals', name: 'Old Moss\'s Menagerie', keeper: 'moss', kind: 'animals', skin: 'wood', icon: 'paw', open: [7, 18], sign: 'sign_animals', service: 'animals',
    blurb: 'Bait, feed and the occasional beast in need of a deck to ruin.',
    stock: [S('sweet_berries', 12), S('fish_bait', 20), S('seaweed', 8), S('lamp_oil', 6)],
    buys: ['bait'],
    services: [
      { id: 'a_crabbit', label: 'Crabbit (companion)', desc: 'Hops sideways, snips ropes and ankles. Hoards buttons. Comes with a name: Buttons.', icon: 'crab', effect: 'animal:crabbit:Buttons', price: 180 },
      { id: 'a_puff', label: 'Puffgrouse (companion)', desc: 'Inflates when startled. Mostly decorative. Mostly.', icon: 'feather', effect: 'animal:puffgrouse:Puff', price: 90 },
    ],
  },
  tailor: {
    id: 'tailor', name: 'Sabledrop & Thread', keeper: 'lucette', kind: 'tailor', skin: 'leather', icon: 'coat', open: [9, 19], sign: 'sign_toys', service: 'toys',
    blurb: 'Coats re-dyed, hats re-thought, captains re-made. Bring your dignity; leave it here.',
    stock: [S('windup_crab', 2), S('spin_top', 3)],
    buys: ['toy', 'trinket'],
    services: [
      { id: 'd_crimson', label: 'Crimson coat', desc: 'The classic. Says "pirate" from three islands away.', icon: 'coat', effect: 'look:{"colors":["#a3242b","#2f2a3a","#d9a441"]}', price: 60 },
      { id: 'd_midnight', label: 'Midnight coat', desc: 'Black on black with gold. For captains who brood.', icon: 'coat', effect: 'look:{"colors":["#1d1a24","#3b3442","#e3c35a"]}', price: 90 },
      { id: 'd_brine', label: 'Brine-green coat', desc: 'Sea-green with brass. Gillfolk approve.', icon: 'coat', effect: 'look:{"colors":["#2f5a4a","#d9c49a","#c8a050"]}', price: 75 },
      { id: 'd_admiral', label: 'Not-an-admiral blue', desc: 'Blue and white. Bluecoats hate it. That is the point.', icon: 'coat', effect: 'look:{"colors":["#24406a","#f4efe4","#e3c35a"]}', price: 110 },
      { id: 'h_tricorn', label: 'Tricorn', desc: 'Three corners. One captain.', icon: 'hat', effect: 'look:{"hat":"tricorn"}', price: 40 },
      { id: 'h_bicorne', label: 'Bicorne', desc: 'Two corners. More confidence.', icon: 'hat', effect: 'look:{"hat":"bicorne"}', price: 70 },
      { id: 'h_bandana', label: 'Bandana', desc: 'For captains who do their own fighting.', icon: 'hat', effect: 'look:{"hat":"bandana"}', price: 20 },
      { id: 'h_straw', label: 'Wide straw hat', desc: 'Shade, style, and a place to keep a sandwich.', icon: 'hat', effect: 'look:{"hat":"strawWide"}', price: 25 },
    ],
  },
  curios: {
    id: 'curios', name: 'Pike\'s Curiosities', keeper: 'pike', kind: 'goods', skin: 'parch', icon: 'compass', open: [8, 22], sign: 'sign_candy', service: 'candy',
    blurb: 'Genuine! Authentic! Probably not cursed! (Returns accepted if not cursed.)',
    stock: [S('lucky_coin', 1), S('ledger_ink', 1), S('windup_crab', 1), S('tonic', 3), S('bandage', 6)],
    buys: ['treasure', 'trinket', 'toy'],
    services: [{ id: 'map_spit', label: 'Map: Gull Spit', desc: 'A map of a sandbar with an X on it. There is always an X.', icon: 'map', effect: 'flag:map_gull_spit', price: 60 }],
  },
  black: {
    id: 'black', name: 'The Underbelly', keeper: 'jack', kind: 'goods', skin: 'dark', icon: 'skull', open: [21, 5], sign: 'sign_black', service: 'black_market', markup: 1.3,
    blurb: 'No names. No questions. No receipts. Prices in whispers.',
    stock: [S('bluecoat_jacket', 1), S('flintlock', 1), S('powder', 12), S('pearls', 3), S('silk', 2)],
    buys: ['*'],
  },
  tavern: {
    id: 'tavern', name: 'The Laughing Rib', keeper: 'gullet', kind: 'tavern', skin: 'wood', icon: 'bell', open: [0, 24], sign: 'sign_tavern', service: 'tavern', markup: 1.2,
    blurb: 'Grog, stew and gossip. The stew has been going since the giant died.',
    stock: [S('grog', 4), S('feast', 3), S('salted_fish', 6)],
    buys: ['cargo', 'food'],
    services: [
      { id: 'round', label: 'A round for the house', desc: 'Everyone drinks, everyone talks. +morale, +renown in town.', icon: 'grog', effect: 'round', price: 30 },
      { id: 'stew', label: 'Bowls of stew for the crew', desc: 'Hot, thick, slightly alive. Heals the crew.', icon: 'food', effect: 'heal', price: 18 },
    ],
  },
};
/** shops on an island (by keeper's island) */
export const SHOP_IDS_ON: Record<string, string[]> = {
  port_brindle: ['provisions', 'weapons', 'shipwright', 'animals', 'tailor', 'curios', 'black', 'tavern'],
};
/** recruit hire cost: level x race weight */
export const HIRE_BASE = 80;
export const HIRE_RACE: Record<string, number> = { human: 1, gillfolk: 1.1, beastkin: 1.05, giant: 1.5, skyborn: 1.3, cogborn: 1.4 };
export const isOpen = (s: ShopDef, hour: number) => { const [a, b] = s.open; return a <= b ? hour >= a && hour < b : hour >= a || hour < b; };
export type LookPatch = Partial<CharLook>;
