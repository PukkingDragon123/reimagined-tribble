import type { ItemDef } from './types';
const I = (id: string, name: string, kind: ItemDef['kind'], value: number, desc: string, icon: string, effect?: Record<string, number>): ItemDef => ({ id, name, kind, value, desc, icon, effect });
export const ITEMS: Record<string, ItemDef> = Object.fromEntries([
  // food (food: ship days per unit, morale)
  I('hardtack', 'Hardtack', 'food', 4, 'Ship biscuit. Can be used as a doorstop or a weapon.', 'biscuit', { food: 1 }),
  I('salted_fish', 'Salted Fish', 'food', 8, 'Very salty. Very fish.', 'fish', { food: 2, morale: 1 }),
  I('jerky', 'Beast Jerky', 'food', 10, 'Chewy. Beastkin crew love it.', 'jerky', { food: 2, morale: 2 }),
  I('pickled_eggs', 'Pickled Eggs', 'food', 12, 'Grandpa Wake\'s favourite. Smells like a dare.', 'egg', { food: 1, morale: 4 }),
  I('island_fruit', 'Sunfruit', 'food', 9, 'Sweet, juicy, prevents scurvy and sadness.', 'fruit', { food: 1, morale: 3, heal: 10 }),
  I('feast', 'Brindle Feast', 'food', 60, 'A restaurant platter for the whole crew.', 'feast', { food: 6, morale: 15 }),
  I('rock_candy', 'Rock Candy', 'candy', 6, 'Crunchy sea-salt candy. +morale for small crew.', 'candy', { morale: 5 }),
  I('taffy', 'Brine Taffy', 'candy', 9, 'Stretches forever. So does the conversation it starts.', 'taffy', { morale: 7 }),
  // bait / animal food
  I('sweet_berries', 'Sweet Berries', 'bait', 5, 'Most beasts will forgive you for these.', 'berries'),
  I('fish_bait', 'Fish Guts', 'bait', 3, 'Bait. Do not ask Pim to cook it.', 'bait'),
  I('lamp_oil', 'Lamp Oil', 'bait', 10, 'Lanternrays drink it. Cogborn crew sip it.', 'oil'),
  I('seaweed', 'Seaweed Bale', 'bait', 4, 'Barnacow candy.', 'seaweed'),
  // medicine
  I('bandage', 'Bandages', 'medicine', 12, 'Heals 40 HP out of battle; shortens an injury.', 'bandage', { heal: 40 }),
  I('tonic', 'Saltwater Tonic', 'medicine', 30, 'Tastes awful. Heals 100 and cures fear.', 'tonic', { heal: 100 }),
  // weapons / armour
  I('rusty_cutlass', 'Rusty Cutlass', 'weapon', 20, '+2 damage. Tetanus included.', 'cutlass', { dmg: 2 }),
  I('fine_cutlass', 'Brindle Steel Cutlass', 'weapon', 180, '+8 damage, faster swings.', 'cutlass2', { dmg: 8, spd: 0.1 }),
  I('flintlock', 'Twin Flintlocks', 'weapon', 160, 'Flintlock Snap fires twice.', 'pistol', { dmg: 4 }),
  I('brass_knuckles', 'Brass Knuckles', 'weapon', 90, '+6 fist damage.', 'knuckles', { dmg: 6 }),
  I('leather_vest', 'Leather Vest', 'armor', 70, '+20 max HP.', 'vest', { hp: 20 }),
  I('bluecoat_jacket', 'Stolen Bluecoat Jacket', 'armor', 140, '+35 max HP. Marines hesitate.', 'jacket', { hp: 35 }),
  // trinkets / toys
  I('lucky_coin', 'Lucky Two-Tailed Coin', 'trinket', 50, '+5% crit. Both sides lose.', 'coin'),
  I('windup_crab', 'Wind-up Crab', 'toy', 25, 'A toy. Raises morale when given to crew.', 'toycrab', { morale: 10 }),
  I('spin_top', 'Painted Spinning Top', 'toy', 18, 'Gorrumble likes watching it.', 'top', { morale: 8 }),
  // materials
  I('wood', 'Timber', 'material', 6, 'Repairs hull and builds parts.', 'wood'),
  I('iron', 'Iron Bar', 'material', 14, 'Cannons, nails, anchors.', 'iron'),
  I('cloth', 'Sailcloth', 'material', 9, 'Sails, hammocks, bandages.', 'cloth'),
  I('powder', 'Black Powder', 'material', 16, 'Cannons. Kegs. Regret.', 'powder'),
  // trade cargo
  I('spice', 'Cradle Spice', 'cargo', 40, 'Trade good. Cheap at Furrowback, dear at Brindle.', 'spice'),
  I('silk', 'Skyborn Silk', 'cargo', 85, 'Trade good. Light as wind.', 'silk'),
  I('grog', 'Barrel of Grog', 'cargo', 30, 'Trade good. Not for the crew. (It is for the crew.)', 'grog'),
  I('pearls', 'Gillfolk Pearls', 'cargo', 120, 'Trade good. Gillfolk currency.', 'pearl'),
  I('coffee', 'Black Bean Coffee', 'cargo', 50, 'Trade good. Tinny runs on it, somehow.', 'coffee'),
  // treasure / keys
  I('gold_idol', 'Gold Idol of Mossjaw', 'treasure', 400, 'A skyborn idol with a smug face.', 'idol'),
  I('feather_crown', 'Feather Crown', 'treasure', 900, 'A crown of brass feathers. Kestrel goes quiet when she sees it.', 'crown'),
  I('wake_compass', 'Greywake\'s Compass', 'key', 0, 'Points to whatever you want most. Currently: lunch.', 'compass'),
  I('ledger_ink', 'Ledger Ink', 'key', 150, 'Black ink that moves on its own. Repairs one torn save poster.', 'ink'),
].map((x) => [x.id, x]));
