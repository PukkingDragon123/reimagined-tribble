// What the UI art is made from. Every source is CC0 (Poly Haven, ambientCG, Xelu's prompts) except the game-icons.net
// silhouettes (CC BY 3.0: the authors are credited in CREDITS.md; the author is the first path segment).

/** Poly Haven texture ids (1k albedo + GL normal + roughness + AO) */
export const PH_TEXTURES = [
  'dark_wooden_planks', 'wood_cabinet_worn_long', 'old_wooden_floor_02', 'weathered_planks', 'wood_floor_deck', 'wood_table_worn',
  'european_walnut_veneer_04', 'smoked_walnut_veneer', 'teak_veneer', 'dark_wood',
  'brown_leather', 'fabric_leather_01', 'fabric_leather_02', 'leather_red_02', 'leather_red_03',
  'rough_linen', 'velour_velvet', 'metal_plate', 'metal_plate_02', 'rusty_metal_02', 'green_metal_rust', 'slate_floor',
];

/** ambientCG material ids (1K-JPG) */
export const ACG = ['Paper006', 'Paper003', 'Paper002', 'Paper001', 'Metal048B', 'Metal048C', 'Metal034', 'Metal056C', 'Metal054A', 'Leather014', 'Leather034C', 'Leather026', 'Leather007', 'Metal047B'];

/** Poly Haven model ids (1k glTF) rendered into item icons and UI hardware */
export const PH_MODELS = [
  'treasure_chest', 'wine_barrel_01', 'barrel_03', 'Barrel_02', 'cannon_01', 'seadogs_compass', 'oil_tin', 'small_oil_can_01',
  'Lantern_01', 'wicker_basket_01', 'wooden_bucket_02', 'jug_01', 'wooden_handle_saber', 'antique_estoc', 'lambis_shell',
  'brass_pot_01', 'wooden_bowl_01', 'carved_wooden_plate', 'food_apple_01', 'food_pomegranate_01', 'lemon', 'croissant',
  'hamburger_buns', 'marble_bust_01', 'can_rusted', 'kite_shield', 'dutch_ship_medium', 'fancy_picture_frame_01', 'ornate_mirror_01',
  'decorative_book_set_01', 'vintage_pocket_watch', 'wooden_crate_01', 'rubber_duck_toy',
];

/** UI glyph name -> game-icons.net source (author/icon) */
export const GLYPHS = {
  heart: 'zeromancer/heart-plus', stamina: 'lorc/run', energy: 'lorc/lightning-helix', xp: 'lorc/laurel-crown', renown: 'lorc/laurel-crown',
  settings: 'lorc/cog', gear: 'lorc/cog', close: 'lorc/cross-mark', check: 'delapouite/check-mark', back: 'lorc/return-arrow',
  arrow: 'delapouite/plain-arrow',
  sword: 'lorc/broadsword', sabres: 'lorc/crossed-sabres', gun: 'john-colburn/pistol-gun', pistols: 'lorc/crossed-pistols', fist: 'lorc/fist',
  fire: 'lorc/fireball', water: 'lorc/drop', wind: 'lorc/whirlwind', shield: 'sbed/shield',
  anchor: 'lorc/anchor', compass: 'lorc/compass', map: 'lorc/treasure-map', scroll: 'lorc/scroll-unfurled', quill: 'lorc/quill-ink',
  feather: 'lorc/feather', codex: 'lorc/open-book', skull: 'lorc/skull-crossed-bones', helm: 'delapouite/ship-wheel', crown: 'lorc/crown',
  crew: 'delapouite/three-friends', captain: 'delapouite/pirate-captain', dice: 'delapouite/rolling-dices', paw: 'lorc/paw-print',
  talk: 'delapouite/chat-bubble', chest: 'lorc/locked-chest', lock: 'lorc/padlock', key: 'lorc/key', flag: 'delapouite/pirate-flag',
  eye: 'lorc/eyeball', day: 'delapouite/sunrise', sun: 'lorc/sun', night: 'lorc/moon', hourglass: 'lorc/hourglass', sail: 'delapouite/sail',
  ship: 'delapouite/ship-bow', cannon: 'lorc/cannon', bleed: 'lorc/bleeding-wound', stun: 'skoll/knockout', injury: 'lorc/broken-bone',
  bone: 'lorc/crossed-bones', coral: 'delapouite/coral', bell: 'lorc/ringing-bell', save: 'delapouite/scroll-quill', morale: 'delapouite/heart-wings',
  power: 'delapouite/biceps', bounty: 'delapouite/wanted-reward', gold: 'delapouite/two-coins', trade: 'lorc/trade', audio: 'delapouite/speaker',
  music: 'delapouite/musical-notes', gamepad: 'delapouite/gamepad', keyboard: 'delapouite/keyboard', spyglass: 'lorc/spyglass',
  poison: 'lorc/poison-bottle', burn: 'lorc/fire-silhouette', crab: 'lorc/crab', vest: 'delapouite/chest-armor', coat: 'delapouite/pirate-coat',
  hat: 'delapouite/pirate-hat', star: 'lorc/star-swirl', waves: 'lorc/waves', cargo: 'delapouite/cargo-crate', wanted: 'delapouite/wanted-reward',
};
