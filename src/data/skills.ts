// Skills (= combat cards) and the three layers of skill trees (personal, division, fleet doctrine).
import type { SkillDef, Division, Doctrine } from './types';

const S = (s: SkillDef) => s;
export const SKILLS: Record<string, SkillDef> = {
  // ---- Captain (3 starters + unlockables) ----
  cutlass_flurry: S({ id: 'cutlass_flurry', name: 'Cutlass Flurry', type: 'sword', owner: 'captain', energy: 20, cooldown: 6, target: 'enemy', range: 5, power: 34, anim: 'flurry', vfx: 'slash_arcs', desc: 'Dash in and cut three times. The third cut knocks back.', flavor: '"Three cuts. Make the last one rude." — Grandpa Wake' }),
  flintlock_snap: S({ id: 'flintlock_snap', name: 'Flintlock Snap', type: 'gun', owner: 'captain', energy: 15, cooldown: 5, target: 'enemy', range: 14, power: 22, anim: 'shoot', vfx: 'muzzle_smoke', desc: 'A quick shot that staggers the target for 1s.', flavor: 'One bullet. Very loud opinion.' }),
  rally_cry: S({ id: 'rally_cry', name: 'Rally Cry', type: 'support', owner: 'captain', energy: 30, cooldown: 18, target: 'self', range: 0, power: 25, radius: 9, anim: 'cheer', vfx: 'rally_ring', desc: 'Crew in range: +25% damage and speed for 8s, heal 10% HP, cure fear.', flavor: 'Shouted badly. Works anyway.' }),
  powder_keg: S({ id: 'powder_keg', name: 'Powder Keg Toss', type: 'fire', owner: 'captain', energy: 35, cooldown: 14, target: 'area', range: 11, power: 55, radius: 3.5, anim: 'throw', vfx: 'explosion', desc: 'Throw a lit keg. Explodes, sets the ground on fire.', tags: ['fire'] }),
  anchor_drop: S({ id: 'anchor_drop', name: 'Anchor Drop', type: 'ship', owner: 'captain', energy: 40, cooldown: 20, target: 'area', range: 10, power: 80, radius: 2.5, anim: 'point', vfx: 'anchor_fall', desc: 'Your ship drops its anchor on a point. Crushes, breaks decks.', tags: ['ship'] }),
  riptide_step: S({ id: 'riptide_step', name: 'Riptide Step', type: 'water', owner: 'captain', energy: 25, cooldown: 9, target: 'line', range: 8, power: 28, anim: 'dash', vfx: 'water_trail', desc: 'Dash through enemies on a wave. Soaks and knocks them aside.', tags: ['water'] }),
  boarding_hook: S({ id: 'boarding_hook', name: 'Boarding Hook', type: 'ship', owner: 'captain', energy: 20, cooldown: 10, target: 'enemy', range: 12, power: 15, anim: 'throw', vfx: 'rope_line', desc: 'Hook an enemy and yank them to you. Pulls them overboard if a rail is between you.' }),
  crowns_due: S({ id: 'crowns_due', name: "Crown's Due", type: 'sword', owner: 'captain', energy: 60, cooldown: 30, target: 'enemy', range: 6, power: 160, anim: 'heavy', vfx: 'crown_slash', desc: 'A single overhead cut that executes enemies under 25% HP.', flavor: 'The sea collects. Eventually.' }),
  // ---- Crew signatures ----
  hot_pan_volley: S({ id: 'hot_pan_volley', name: 'Hot Pan Volley', type: 'fire', owner: 'crew', energy: 25, cooldown: 10, target: 'area', range: 10, power: 18, radius: 2.5, anim: 'throw', vfx: 'pans_burn', desc: 'Lob three sizzling pans. Each burns for 3s.' }),
  mast_sweep: S({ id: 'mast_sweep', name: 'Mast Sweep', type: 'ship', owner: 'crew', energy: 35, cooldown: 12, target: 'cone', range: 6, power: 45, anim: 'sweep', vfx: 'wood_wave', desc: 'Swing a broken mast in a huge arc. Massive knockback; can send enemies overboard.' }),
  tideshot: S({ id: 'tideshot', name: 'Tideshot', type: 'water', owner: 'crew', energy: 25, cooldown: 9, target: 'line', range: 16, power: 40, anim: 'shoot', vfx: 'water_lance', desc: 'A harpoon of pressurised seawater. Pierces a line, pulls the last target in.' }),
  tusk_rush: S({ id: 'tusk_rush', name: 'Tusk Rush', type: 'fist', owner: 'crew', energy: 25, cooldown: 9, target: 'line', range: 9, power: 38, anim: 'charge', vfx: 'dust_charge', desc: 'Charge in a line, trampling and staggering everything in the way.' }),
  updraft: S({ id: 'updraft', name: 'Updraft', type: 'sword', owner: 'crew', energy: 30, cooldown: 11, target: 'area', range: 10, power: 42, radius: 3, anim: 'leap', vfx: 'feather_dive', desc: 'Leap into the sky and dive onto a point. Knives rain around the landing.' }),
  patch_protocol: S({ id: 'patch_protocol', name: 'Patch Protocol', type: 'support', owner: 'crew', energy: 30, cooldown: 12, target: 'ally', range: 10, power: 60, anim: 'repair', vfx: 'heal_gears', desc: 'Heal an ally for 60 and remove burn, bleed and fear. Repairs Cogborn fully.' }),
  pickpocket_flurry: S({ id: 'pickpocket_flurry', name: 'Pickpocket Flurry', type: 'fist', owner: 'crew', energy: 20, cooldown: 8, target: 'enemy', range: 4, power: 20, anim: 'flurry', vfx: 'coin_burst', desc: 'Five fast swipes. Each steals gold and dazes the target.' }),
  long_shot: S({ id: 'long_shot', name: 'Long Shot', type: 'gun', owner: 'crew', energy: 30, cooldown: 12, target: 'enemy', range: 26, power: 75, anim: 'aim', vfx: 'tracer', desc: 'Aim for 1s, then one perfect shot. Crits on staggered targets.' }),
  // ---- Companions ----
  big_belch: S({ id: 'big_belch', name: 'Big Belch', type: 'fire', owner: 'companion', energy: 30, cooldown: 12, target: 'area', range: 14, power: 30, radius: 4, anim: 'belch', vfx: 'fireball_split', desc: 'Dumpling hiccups one huge fireball. Near the target it splits into five.', flavor: 'Looks harmless. Is not harmless.' }),
  snip_scout: S({ id: 'snip_scout', name: 'Snip!', type: 'animal', owner: 'companion', energy: 15, cooldown: 6, target: 'enemy', range: 8, power: 18, anim: 'bite', vfx: 'claw_marks', desc: 'The Crabbit pinches an ankle. Slows the target 40%.' }),
  bellows_blast: S({ id: 'bellows_blast', name: 'Bellows Blast', type: 'animal', owner: 'companion', energy: 25, cooldown: 10, target: 'cone', range: 7, power: 20, anim: 'roar', vfx: 'wind_cone', desc: 'A Bellowhog snort that blows enemies (and fire) away.' }),
  lantern_flash: S({ id: 'lantern_flash', name: 'Lantern Flash', type: 'animal', owner: 'companion', energy: 20, cooldown: 14, target: 'area', range: 10, power: 0, radius: 5, anim: 'glow', vfx: 'flash', desc: 'The Lanternray flares. Enemies in range are blinded for 3s.' }),
  barnacle_bash: S({ id: 'barnacle_bash', name: 'Barnacle Bash', type: 'animal', owner: 'companion', energy: 25, cooldown: 10, target: 'enemy', range: 5, power: 45, anim: 'charge', vfx: 'shell_burst', desc: 'The Barnacow headbutts. Heavy damage, armour break.' }),
  gull_dive: S({ id: 'gull_dive', name: 'Gull Dive', type: 'animal', owner: 'companion', energy: 20, cooldown: 8, target: 'enemy', range: 14, power: 30, anim: 'dive', vfx: 'feathers', desc: 'A Gulliath dive-bombs and steals whatever the target is holding.' }),
};

export const STARTER_CAPTAIN_SKILLS = ['cutlass_flurry', 'flintlock_snap', 'rally_cry'];

// ---------- Personal training trees ----------
export type TrainKind = 'fighting' | 'shooting' | 'climbing' | 'blocking' | 'cooking' | 'repairing' | 'animals' | 'equipment';
export interface TreeNode {
  id: string; name: string; desc: string; cost: number; req: string[];
  grants?: string;                 // skill id
  stat?: Partial<Record<'str' | 'agi' | 'grit' | 'wit' | 'maxHp' | 'energy' | 'stamina', number>>;
  train: TrainKind;                // which practice animation the training scene plays
  prop: string;                    // prop that appears / reacts on unlock (dummy, target, crate, pot, plank, cage, cannon, rope)
  at: [number, number];            // layout: angle (deg around the character), ring (1..3)
}
export interface Tree { id: string; growth: 'roots' | 'ropes' | 'gears' | 'coral' | 'feathers' | 'bones' | 'blades' | 'shipparts'; nodes: TreeNode[] }
const N = (n: TreeNode) => n;

export const TREES: Record<string, Tree> = {
  tree_captain: { id: 'tree_captain', growth: 'ropes', nodes: [
    N({ id: 'c_footwork', name: 'Deck Footwork', desc: 'Dodge costs 20% less stamina.', cost: 1, req: [], train: 'fighting', prop: 'dummy', at: [200, 1], stat: { agi: 1 } }),
    N({ id: 'c_grip', name: 'Iron Grip', desc: '+1 Strength. Block holds longer.', cost: 1, req: [], train: 'blocking', prop: 'dummy', at: [340, 1], stat: { str: 1, stamina: 10 } }),
    N({ id: 'c_keg', name: 'Powder Keg Toss', desc: 'Learn a fire card: throw a lit keg.', cost: 2, req: ['c_grip'], grants: 'powder_keg', train: 'equipment', prop: 'barrel', at: [320, 2] }),
    N({ id: 'c_riptide', name: 'Riptide Step', desc: 'Learn a water card: dash on a wave.', cost: 2, req: ['c_footwork'], grants: 'riptide_step', train: 'climbing', prop: 'rope', at: [220, 2] }),
    N({ id: 'c_hook', name: 'Boarding Hook', desc: 'Learn a ship card: hook and yank.', cost: 2, req: ['c_footwork', 'c_grip'], grants: 'boarding_hook', train: 'equipment', prop: 'hook', at: [270, 2] }),
    N({ id: 'c_lungs', name: 'Captain\'s Lungs', desc: '+20 max energy. Rally Cry reaches further.', cost: 2, req: ['c_hook'], stat: { energy: 20 }, train: 'fighting', prop: 'bell', at: [270, 3] }),
    N({ id: 'c_anchor', name: 'Anchor Drop', desc: 'Learn a ship card: call your anchor down.', cost: 3, req: ['c_keg'], grants: 'anchor_drop', train: 'equipment', prop: 'anchor', at: [330, 3] }),
    N({ id: 'c_crown', name: "Crown's Due", desc: 'Learn the finisher Grandpa refused to teach you.', cost: 4, req: ['c_riptide', 'c_lungs'], grants: 'crowns_due', train: 'fighting', prop: 'target', at: [210, 3] }),
  ] },
  tree_pim: { id: 'tree_pim', growth: 'roots', nodes: [
    N({ id: 'pim_1', name: 'Hot Hands', desc: 'Burn lasts 2s longer.', cost: 1, req: [], train: 'cooking', prop: 'pot', at: [240, 1] }),
    N({ id: 'pim_2', name: 'Field Rations', desc: 'Meals restore +20% more morale.', cost: 1, req: [], train: 'cooking', prop: 'pot', at: [300, 1] }),
    N({ id: 'pim_3', name: 'Grease Fire', desc: 'Pans leave burning grease puddles.', cost: 2, req: ['pim_1'], train: 'cooking', prop: 'pan', at: [230, 2] }),
    N({ id: 'pim_4', name: 'Comfort Food', desc: 'Out of battle, injured crew heal a day faster.', cost: 2, req: ['pim_2'], train: 'cooking', prop: 'table', at: [310, 2], stat: { wit: 1 } }),
    N({ id: 'pim_5', name: 'Five-Course Barrage', desc: 'Hot Pan Volley throws five pans.', cost: 3, req: ['pim_3', 'pim_4'], train: 'fighting', prop: 'target', at: [270, 3] }),
  ] },
  tree_gorrumble: { id: 'tree_gorrumble', growth: 'shipparts', nodes: [
    N({ id: 'gor_1', name: 'Plank Patch', desc: 'Repairs the hull 30% faster.', cost: 1, req: [], train: 'repairing', prop: 'plank', at: [230, 1] }),
    N({ id: 'gor_2', name: 'Living Wall', desc: '+60 max HP. Allies behind him take less damage.', cost: 1, req: [], train: 'blocking', prop: 'dummy', at: [310, 1], stat: { maxHp: 60 } }),
    N({ id: 'gor_3', name: 'Ally Toss', desc: 'Can throw a crewmate onto an enemy ship.', cost: 2, req: ['gor_2'], train: 'equipment', prop: 'barrel', at: [300, 2] }),
    N({ id: 'gor_4', name: 'Shipwright\'s Eye', desc: 'Stolen ships repair for half the cost.', cost: 2, req: ['gor_1'], train: 'repairing', prop: 'plank', at: [240, 2] }),
    N({ id: 'gor_5', name: 'Keel Breaker', desc: 'Mast Sweep breaks enemy railings and floors.', cost: 3, req: ['gor_3', 'gor_4'], train: 'fighting', prop: 'target', at: [270, 3] }),
  ] },
  tree_shellby: { id: 'tree_shellby', growth: 'coral', nodes: [
    N({ id: 'she_1', name: 'Steady Hands', desc: '+15% ranged damage.', cost: 1, req: [], train: 'shooting', prop: 'target', at: [240, 1], stat: { agi: 1 } }),
    N({ id: 'she_2', name: 'Lifeguard', desc: 'Dives to rescue crew who fall overboard.', cost: 1, req: [], train: 'climbing', prop: 'rope', at: [300, 1] }),
    N({ id: 'she_3', name: 'Riptide Round', desc: 'Tideshot soaks targets (cogborn short-circuit).', cost: 2, req: ['she_1'], train: 'shooting', prop: 'target', at: [230, 2] }),
    N({ id: 'she_4', name: 'Gunnery Chief', desc: 'Ship cannons reload 20% faster while she is aboard.', cost: 2, req: ['she_2'], train: 'equipment', prop: 'cannon', at: [310, 2] }),
    N({ id: 'she_5', name: 'Whalebreaker', desc: 'Tideshot pierces everything and drags them all.', cost: 3, req: ['she_3', 'she_4'], train: 'shooting', prop: 'target', at: [270, 3] }),
  ] },
  tree_bristlebarr: { id: 'tree_bristlebarr', growth: 'bones', nodes: [
    N({ id: 'bri_1', name: 'Thick Hide', desc: '+40 max HP.', cost: 1, req: [], train: 'blocking', prop: 'dummy', at: [240, 1], stat: { maxHp: 40 } }),
    N({ id: 'bri_2', name: 'Bodyguard', desc: 'Protect command: takes 50% of the captain\'s damage.', cost: 1, req: [], train: 'blocking', prop: 'dummy', at: [300, 1] }),
    N({ id: 'bri_3', name: 'Overboard!', desc: 'Tusk Rush can carry enemies through railings.', cost: 2, req: ['bri_1'], train: 'fighting', prop: 'barrel', at: [230, 2] }),
    N({ id: 'bri_4', name: 'Brave Face', desc: 'No longer panics in storms (mostly).', cost: 2, req: ['bri_2'], train: 'fighting', prop: 'bell', at: [310, 2], stat: { grit: 2 } }),
    N({ id: 'bri_5', name: 'Knightly Charge', desc: 'Tusk Rush knocks down giants.', cost: 3, req: ['bri_3', 'bri_4'], train: 'fighting', prop: 'target', at: [270, 3] }),
  ] },
  tree_kestrel: { id: 'tree_kestrel', growth: 'feathers', nodes: [
    N({ id: 'kes_1', name: 'Masthead', desc: 'Reveals islands and ships from further away.', cost: 1, req: [], train: 'climbing', prop: 'rope', at: [240, 1] }),
    N({ id: 'kes_2', name: 'Knife Fan', desc: 'Throws two knives per attack.', cost: 1, req: [], train: 'shooting', prop: 'target', at: [300, 1], stat: { agi: 1 } }),
    N({ id: 'kes_3', name: 'Featherfall', desc: 'Updraft can cross between ships.', cost: 2, req: ['kes_1'], train: 'climbing', prop: 'rope', at: [230, 2] }),
    N({ id: 'kes_4', name: 'Open Sky', desc: 'Immune to fear and cages.', cost: 2, req: ['kes_2'], train: 'fighting', prop: 'cage', at: [310, 2], stat: { grit: 1 } }),
    N({ id: 'kes_5', name: 'Storm Diver', desc: 'Updraft hits twice and leaves a wind vortex.', cost: 3, req: ['kes_3', 'kes_4'], train: 'fighting', prop: 'target', at: [270, 3] }),
  ] },
  tree_tinny: { id: 'tree_tinny', growth: 'gears', nodes: [
    N({ id: 'tin_1', name: 'Triage Routine', desc: 'Heals target the lowest-HP ally automatically.', cost: 1, req: [], train: 'repairing', prop: 'table', at: [240, 1] }),
    N({ id: 'tin_2', name: 'Rust Proofing', desc: 'Takes no damage from rain; half from seawater.', cost: 1, req: [], train: 'repairing', prop: 'plank', at: [300, 1], stat: { grit: 1 } }),
    N({ id: 'tin_3', name: 'Field Surgery', desc: 'Injuries heal twice as fast.', cost: 2, req: ['tin_1'], train: 'repairing', prop: 'table', at: [230, 2], stat: { wit: 1 } }),
    N({ id: 'tin_4', name: 'Shock Paddles', desc: 'Patch Protocol stuns nearby enemies.', cost: 2, req: ['tin_2'], train: 'equipment', prop: 'target', at: [310, 2] }),
    N({ id: 'tin_5', name: 'Not Today', desc: 'Once per battle, revives a downed crew member.', cost: 3, req: ['tin_3', 'tin_4'], train: 'repairing', prop: 'bell', at: [270, 3] }),
  ] },
  tree_mags: { id: 'tree_mags', growth: 'ropes', nodes: [
    N({ id: 'mag_1', name: 'Light Fingers', desc: '+50% gold from Pickpocket Flurry.', cost: 1, req: [], train: 'fighting', prop: 'dummy', at: [240, 1] }),
    N({ id: 'mag_2', name: 'Haggler', desc: 'Shops sell 10% cheaper, buy 10% higher.', cost: 1, req: [], train: 'equipment', prop: 'table', at: [300, 1], stat: { wit: 1 } }),
    N({ id: 'mag_3', name: 'Smoke Pocket', desc: 'Dodges leave a smoke cloud that breaks targeting.', cost: 2, req: ['mag_1'], train: 'fighting', prop: 'barrel', at: [230, 2] }),
    N({ id: 'mag_4', name: 'Fence', desc: 'Black markets accept stolen cargo at full price.', cost: 2, req: ['mag_2'], train: 'equipment', prop: 'crate', at: [310, 2] }),
    N({ id: 'mag_5', name: 'Grand Larceny', desc: 'Can steal an enemy\'s card mid-battle.', cost: 3, req: ['mag_3', 'mag_4'], train: 'fighting', prop: 'target', at: [270, 3] }),
  ] },
  tree_noor: { id: 'tree_noor', growth: 'blades', nodes: [
    N({ id: 'noo_1', name: 'Star Reckoning', desc: 'Ship sails 10% faster at night.', cost: 1, req: [], train: 'equipment', prop: 'table', at: [240, 1] }),
    N({ id: 'noo_2', name: 'Patient Eye', desc: 'Long Shot aims 40% faster.', cost: 1, req: [], train: 'shooting', prop: 'target', at: [300, 1], stat: { agi: 1 } }),
    N({ id: 'noo_3', name: 'Cartographer', desc: 'Reveals secret islets on the map.', cost: 2, req: ['noo_1'], train: 'equipment', prop: 'table', at: [230, 2], stat: { wit: 1 } }),
    N({ id: 'noo_4', name: 'Kneecapper', desc: 'Shots slow targets by 30%.', cost: 2, req: ['noo_2'], train: 'shooting', prop: 'target', at: [310, 2] }),
    N({ id: 'noo_5', name: 'Horizon Shot', desc: 'Long Shot ricochets to a second target.', cost: 3, req: ['noo_3', 'noo_4'], train: 'shooting', prop: 'target', at: [270, 3] }),
  ] },
};

// ---------- Crew division trees ----------
export interface SmallNode { id: string; name: string; desc: string; cost: number; req: string[] }
export const DIVISIONS: Record<Division, { name: string; desc: string; nodes: SmallNode[] }> = {
  boarding: { name: 'Boarding Party', desc: 'Ropes, hooks and very bad manners.', nodes: [
    { id: 'b1', name: 'Grapnels', desc: 'Boarding starts with ropes already across.', cost: 1, req: [] },
    { id: 'b2', name: 'First Over', desc: 'Boarders deal +20% damage for 10s after crossing.', cost: 2, req: ['b1'] },
    { id: 'b3', name: 'Cut the Rigging', desc: 'Boarders can drop enemy sails (enemy ship cannot flee).', cost: 3, req: ['b2'] } ] },
  gunners: { name: 'Gun Deck', desc: 'Powder, patience, and earplugs.', nodes: [
    { id: 'g1', name: 'Hot Shot', desc: 'Cannonballs can start fires.', cost: 1, req: [] },
    { id: 'g2', name: 'Chain Shot', desc: 'Unlocks chain shot: shreds sails.', cost: 2, req: ['g1'] },
    { id: 'g3', name: 'Broadside Drill', desc: 'All cannons fire in one volley.', cost: 3, req: ['g2'] } ] },
  animals: { name: 'Menagerie', desc: 'The ship smells. The ship is stronger.', nodes: [
    { id: 'a1', name: 'Gentle Hands', desc: 'Taming meter fills 25% faster.', cost: 1, req: [] },
    { id: 'a2', name: 'Pack Tactics', desc: 'Companions attack the captain\'s target.', cost: 2, req: ['a1'] },
    { id: 'a3', name: 'Beast Riders', desc: 'Crew can ride large companions in battle.', cost: 3, req: ['a2'] } ] },
  medical: { name: 'Sick Bay', desc: 'Stitches, splints and lies about how bad it looks.', nodes: [
    { id: 'm1', name: 'Clean Bandages', desc: 'Injuries heal 1 day faster.', cost: 1, req: [] },
    { id: 'm2', name: 'Stretcher Team', desc: 'Downed crew are dragged to safety automatically.', cost: 2, req: ['m1'] },
    { id: 'm3', name: 'Last Rites Refused', desc: 'Permanent death chance halved.', cost: 3, req: ['m2'] } ] },
  scouts: { name: 'Lookouts', desc: 'See them before they see you.', nodes: [
    { id: 's1', name: 'Spyglass', desc: 'See enemy ship strength on the map.', cost: 1, req: [] },
    { id: 's2', name: 'Weather Eye', desc: 'Storms are forecast a day ahead.', cost: 2, req: ['s1'] },
    { id: 's3', name: 'Ghost Sails', desc: 'Marine patrols notice you 40% later.', cost: 3, req: ['s2'] } ] },
  shipwrights: { name: 'Shipwrights', desc: 'Every hole is just a door you didn\'t plan.', nodes: [
    { id: 'w1', name: 'Quick Patch', desc: 'Repairs during battle are twice as fast.', cost: 1, req: [] },
    { id: 'w2', name: 'Salvage Rights', desc: 'Wrecks give +50% materials.', cost: 2, req: ['w1'] },
    { id: 'w3', name: 'Refit Yard', desc: 'Stolen ships keep one of their special parts.', cost: 3, req: ['w2'] } ] },
  intelligence: { name: 'Whisper Network', desc: 'Rumours, bribes and a lot of eavesdropping.', nodes: [
    { id: 'i1', name: 'Tavern Ears', desc: 'Taverns reveal one rumour per visit.', cost: 1, req: [] },
    { id: 'i2', name: 'Forged Papers', desc: 'Pass one marine checkpoint per week.', cost: 2, req: ['i1'] },
    { id: 'i3', name: 'Ledger Thief', desc: 'See the rival\'s next move on the map.', cost: 3, req: ['i2'] } ] },
};

// ---------- Fleet doctrine trees ----------
export const DOCTRINES: Record<Doctrine, { name: string; desc: string; nodes: SmallNode[] }> = {
  stealth: { name: 'Stealth Fleet', desc: 'Black sails, no lanterns, no witnesses.', nodes: [
    { id: 'st1', name: 'Dark Running', desc: 'Fleet ships are hidden at night.', cost: 1, req: [] },
    { id: 'st2', name: 'False Colours', desc: 'Fly a merchant flag: patrols ignore fleet ships.', cost: 2, req: ['st1'] } ] },
  cannon: { name: 'Cannon Fleet', desc: 'Diplomacy, but louder.', nodes: [
    { id: 'ca1', name: 'Gun Line', desc: 'Escort ships join your sea battles with a volley.', cost: 1, req: [] },
    { id: 'ca2', name: 'Siege Doctrine', desc: 'Raids on marine bases succeed more often.', cost: 2, req: ['ca1'] } ] },
  merchant: { name: 'Merchant Fleet', desc: 'Pirates have bills too.', nodes: [
    { id: 'me1', name: 'Trade Winds', desc: 'Trade routes pay 25% more.', cost: 1, req: [] },
    { id: 'me2', name: 'Port Shares', desc: 'Owned ports pay protection fees daily.', cost: 2, req: ['me1'] } ] },
  animal: { name: 'Beast Fleet', desc: 'Ships pulled by things with teeth.', nodes: [
    { id: 'an1', name: 'Tow Beasts', desc: 'Large tamed animals tow ships: +15% speed.', cost: 1, req: [] },
    { id: 'an2', name: 'Kraken Bait', desc: 'Sea beasts attack your enemies instead of you.', cost: 2, req: ['an1'] } ] },
  rescue: { name: 'Rescue Fleet', desc: 'Nobody gets left in the water.', nodes: [
    { id: 're1', name: 'Life Lines', desc: 'Crew overboard are recovered after battle.', cost: 1, req: [] },
    { id: 're2', name: 'Safe Harbour', desc: 'Rescued sailors may join your crew.', cost: 2, req: ['re1'] } ] },
  hunter: { name: 'Marine Hunters', desc: 'Bluecoats make excellent target practice.', nodes: [
    { id: 'hu1', name: 'Blue Blood', desc: '+30% bounty from defeating marines.', cost: 1, req: [] },
    { id: 'hu2', name: 'Fort Breakers', desc: 'Fleet can raid Bluecoat Watch.', cost: 2, req: ['hu1'] } ] },
};
