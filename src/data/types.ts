// Shared content + run-state types. Everything in G (run state) must stay JSON-serializable.

export type RaceId = 'human' | 'gillfolk' | 'beastkin' | 'giant' | 'skyborn' | 'cogborn';
export type SkillType = 'sword' | 'gun' | 'fist' | 'animal' | 'ship' | 'fire' | 'water' | 'support';
export type ShipJob = 'captain' | 'cook' | 'shipwright' | 'gunner' | 'lookout' | 'doctor' | 'quartermaster' | 'navigator' | 'boatswain' | 'beastkeeper';
export type CombatRole = 'leader' | 'tank' | 'bruiser' | 'ranged' | 'skirmisher' | 'healer' | 'support' | 'rogue';
export type Division = 'boarding' | 'gunners' | 'animals' | 'medical' | 'scouts' | 'shipwrights' | 'intelligence';
export type Doctrine = 'stealth' | 'cannon' | 'merchant' | 'animal' | 'rescue' | 'hunter';

/** Visual description of a character body. chars/ builds a model from this. All scalars ~1 = average human. */
export interface CharLook {
  race: RaceId;
  height: number;      // 0.6 tiny .. 1 human .. 2.6 giant
  build: number;       // girth 0.6 thin .. 1 .. 1.8 round/huge
  head: number;        // head scale
  arms: number;        // arm length scale
  legs: number;        // leg length scale
  shoulders?: number;  // shoulder width scale
  belly?: number;      // 0..1 belly bulge
  skin: string;        // hex
  hair?: string;       // style id ('none','spiky','long','bun','mohawk','braids','wild','slick','topknot','afro','pony')
  hairColor?: string;
  beard?: string;      // style id
  eyes?: string;       // 'round','sharp','sleepy','visor','beady','glow'
  outfit: string;      // outfit id ('captainCoat','cookApron','vest','robe','armor','rags','uniform','harness','plates')
  colors: [string, string, string]; // primary, secondary, accent
  hat?: string;        // 'tricorn','bandana','chef','bicorne','none','strawWide','cap','hood','helmet'
  extra?: { tusks?: boolean; snout?: 'boar' | 'raccoon' | 'crow' | 'cat' | 'none'; ears?: string; tail?: string; fins?: boolean; gills?: boolean; wings?: string; antenna?: boolean; screenFace?: boolean; scars?: number; eyepatch?: boolean; peg?: boolean; [k: string]: any };
  weapon?: string;     // 'cutlass','flintlock','harpoon','pan','knives','wrench','fists','musket','anchor','cane'
}

export interface Injury { id: string; name: string; part: 'arm' | 'leg' | 'head' | 'torso'; severity: 1 | 2 | 3; daysLeft: number; permanent?: boolean; effect: string }

export interface CrewMember {
  id: string; name: string; title: string; race: RaceId; look: CharLook;
  job: ShipJob; role: CombatRole; personality: string; dream: string; fear: string; bio: string;
  voice?: string;            // sound id prefix for barks
  ability: string;           // signature skill id
  skills: string[];          // unlocked skill ids (cards come from these)
  tree: string;              // personal skill tree id (data/skills.ts)
  skillPoints: number; level: number; xp: number;
  hp: number; maxHp: number; stamina: number; energy: number;
  stats: { str: number; agi: number; grit: number; wit: number };
  loyalty: number; morale: number;        // 0..100
  injuries: Injury[];
  relationships: Record<string, number>;  // crewId -> -100..100
  traits: string[];
  division?: Division;
  isCaptain?: boolean; dead?: boolean; deathNote?: string;
  station?: string;          // ship part instance id they work at
}

export interface SkillDef {
  id: string; name: string; type: SkillType; owner: 'captain' | 'crew' | 'companion' | 'any';
  energy: number; cooldown: number; desc: string; flavor?: string;
  target: 'enemy' | 'area' | 'self' | 'ally' | 'line' | 'cone';
  range: number; power: number; radius?: number;
  anim: string;               // character anim id used by combat + card art pose
  vfx: string;                // vfx id
  tags?: string[];
}
/** Player-customized technique (combination of skills, renamed). */
export interface Technique { id: string; name: string; base: string[]; mods: { effect?: string; movement?: string; cost?: number; anim?: string }; }

export interface AnimalDef {
  id: string; name: string; species: string; desc: string; habitat: string; feature: string; personality: string;
  sound: string; roles: ('companion' | 'scout' | 'transport' | 'work' | 'weapon' | 'food')[];
  hp: number; temper: number; ability: string; diet: string[]; value: number;
}
export interface AnimalInstance { uid: string; def: string; name: string; level: number; hp: number; maxHp: number; loyalty: number; tamed: boolean; role: string; injuries: Injury[] }

export type ItemKind = 'food' | 'weapon' | 'armor' | 'trinket' | 'material' | 'cargo' | 'treasure' | 'bait' | 'medicine' | 'toy' | 'candy' | 'key';
export interface ItemDef { id: string; name: string; kind: ItemKind; value: number; desc: string; icon: string; stack?: number; effect?: Record<string, number> }
export interface ItemStack { id: string; qty: number }

export interface PlacedPart { uid: string; part: string; x: number; y: number; rot: 0 | 1 | 2 | 3; hp: number; deck?: 0 | 1 }
export interface ShipDesign {
  id: string; name: string; hull: 'dinghy' | 'sloop' | 'brig' | 'galleon' | 'cutter';
  grid: { w: number; l: number };          // deck grid cells (1 cell = 1m)
  parts: PlacedPart[];
  sailColor: string; hullColor: string; trimColor: string; flag: string; figurehead: string;
  hp: number; maxHp: number;
  damage: { sails: number; railings: number[]; floors: number[]; fire: number[]; flooded: number[]; missing: string[] }; // indices/uids
  origin?: 'start' | 'stolen' | 'bought'; formerOwner?: string;
}
export type FleetTask = 'escort' | 'trade' | 'explore' | 'attack' | 'defend' | 'rescue' | 'raid' | 'hunt' | 'gather' | 'patrol' | 'idle';
export interface FleetShip { design: ShipDesign; captainId?: string; task: FleetTask; target?: string; crewCount: number; report?: string; eta?: number }

export interface SeaRegion { id: string; name: string; owner: 'none' | 'player' | 'admiralty' | 'rival'; influence: number; income: number }

export interface Flags { [k: string]: number | string | boolean }

export interface RunState {
  v: number; seed: number; rngState: number;
  day: number; hour: number; weather: 'clear' | 'breezy' | 'rain' | 'storm' | 'fog';
  captain: CrewMember;
  crew: CrewMember[];            // excludes captain
  companions: AnimalInstance[];  // includes Dumpling
  gold: number; bounty: number; renown: number; power: number;
  food: number; water: number; materials: { wood: number; iron: number; cloth: number; powder: number };
  cargo: ItemStack[]; inventory: ItemStack[];
  ship: ShipDesign; fleet: FleetShip[];
  regions: SeaRegion[];
  techniques: Technique[];
  divisions: Record<Division, string[]>;   // unlocked division nodes
  doctrines: Record<Doctrine, string[]>;   // unlocked doctrine nodes
  location: { kind: 'sea' | 'island'; id: string; x: number; z: number; heading: number };
  discovered: string[];         // island ids / secrets
  events: string[];             // completed event ids
  deals: { id: string; with: string; terms: string; dueDay?: number }[];
  relations: Record<string, number>; // factions/npcs -> -100..100
  flags: Flags;
  stats: { battles: number; shipsStolen: number; deaths: number; treasure: number; rewinds: number };
}

export interface SavePoster {
  id: string; created: number; label: string; locationName: string;
  captainName: string; crewNames: string[]; shipName: string; bounty: number; power: number; day: number; gold: number;
  thumb?: string;               // dataURL (render of captain/ship)
  tear: 0 | 1 | 2;              // 0 clean, 1 torn (repairable once), 2 repaired-but-scarred (any further tear = destroyed)
  repaired: boolean;
  snapshot: RunState;
}

export interface MetaState { unlocks: string[]; codex: string[]; endings: string[]; bestBounty: number; runs: number; rewinds: number }

export interface DialogueLine { who: string; text: string; mood?: string; anim?: string; sfx?: string; wait?: number; choices?: { text: string; to?: string; set?: Flags; effect?: string }[] }
export interface Script { id: string; lines: DialogueLine[] }
