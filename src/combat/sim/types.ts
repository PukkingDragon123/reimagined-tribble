// Sim data types. Pure (THREE math only): the headless test runs this in node.
import * as THREE from 'three';
import type { CharLook, RaceId } from '../../data/types';

export type Team = 0 | 1;                         // 0 = the player's side, 1 = foes
export type UnitKind = 'captain' | 'crew' | 'companion' | 'foe' | 'boss' | 'beast';
export type WeaponClass = 'blade' | 'knives' | 'blunt' | 'heavy' | 'spear' | 'pistol' | 'long' | 'fists' | 'beast';
export type AiRole = 'frontline' | 'ranged' | 'support' | 'healer' | 'thief' | 'skirmisher' | 'brute' | 'beast' | 'coward' | 'boss' | 'companion' | 'player';
/** unit state machine */
export type UState = 'free' | 'act' | 'dodge' | 'block' | 'stagger' | 'air' | 'down' | 'getup' | 'swim' | 'climb' | 'rope'
  | 'carried' | 'ko' | 'dead' | 'lost' | 'fled' | 'stun';
export type OrderKind = 'none' | 'attack' | 'follow' | 'defend' | 'distract' | 'move' | 'protect' | 'retreat';
export const ORDER_KINDS: OrderKind[] = ['attack', 'follow', 'defend', 'distract', 'move', 'protect', 'retreat'];
export type StatusId = 'burn' | 'bleed' | 'stun' | 'slow' | 'fear' | 'blind' | 'soak' | 'armorBreak' | 'rally' | 'daze' | 'guard' | 'taunt' | 'enrage';
export const STATUS_IDS: StatusId[] = ['burn', 'bleed', 'stun', 'slow', 'fear', 'blind', 'soak', 'armorBreak', 'rally', 'daze', 'guard', 'taunt', 'enrage'];

export interface Order { kind: OrderKind; target: Unit | null; point: THREE.Vector3 | null; t: number }

/** one step of an action timeline (an attack, a skill, a throw) */
export interface ActEvent { at: number; fn: (u: Unit) => void; done?: boolean }
export interface Act {
  id: string;                 // 'attack' | 'heavy' | skill id | 'throw' | 'pickup' | ...
  anim: string; speed: number; // what the view plays
  t: number; dur: number;
  evs: ActEvent[];
  /** movement multiplier while acting (0 = rooted) */
  move: number;
  /** turn to face this while acting (null = keep) */
  face: Unit | THREE.Vector3 | null;
  /** can be interrupted by light hits */
  light: boolean;
  /** player may queue the next combo step after this fraction */
  chainAt: number;
  onEnd?: (u: Unit, interrupted: boolean) => void;
  /** root motion: velocity applied while t in [a, b] */
  lunge?: { a: number; b: number; v: THREE.Vector3 };
  /** skill telegraph id to clear on end */
  tel?: number;
  card?: boolean;
}

export interface Intent {
  move: THREE.Vector3;        // desired horizontal direction * 0..1 (player: camera relative, already world)
  attack: boolean;            // swing now (held = keep chaining)
  target: Unit | null;        // attack-move target
  point: THREE.Vector3 | null;// move-to point (LMB on ground)
  dodge: boolean; block: boolean; interact: boolean; sprint: boolean;
  aim: THREE.Vector3;         // cursor ground point
}

export class Unit {
  id: number; key: string; name: string; title = '';
  team: Team; kind: UnitKind; crewId = ''; foeId = ''; boss = false;
  look: CharLook | null = null; creature: string | null = null; weapon: string | null = null; wclass: WeaponClass = 'fists';
  race: RaceId = 'human'; personality = ''; scale = 1; role: AiRole = 'frontline'; foeRole = '';
  pos = new THREE.Vector3(); vel = new THREE.Vector3(); want = new THREE.Vector3(); facing = 0; turn = 14;
  radius = 0.42; height = 1.8; mass = 1;
  region = -1;                // arena region index (-1 = water)
  hp = 100; maxHp = 100; stamina = 100; maxStamina = 100; energy = 0; maxEnergy = 100; morale = 70; minHp = 0;
  str = 5; agi = 5; grit = 5; wit = 5;
  dmg = 12; speed = 4.2; armor = 0; knockResist = 0; swim = 0.7; poise = 0; flying = false;
  state: UState = 'free'; st = 0; act: Act | null = null; queued: string | null = null;
  alive = true; out = false;  // alive: hp > 0 and in play. out: removed from the fight (dead, lost, fled)
  status: Record<StatusId, number> = { burn: 0, bleed: 0, stun: 0, slow: 0, fear: 0, blind: 0, soak: 0, armorBreak: 0, rally: 0, daze: 0, guard: 0, taunt: 0, enrage: 0 };
  cds: Record<string, number> = {};
  skills: string[] = [];      // foe specials / crew signature
  order: Order = { kind: 'none', target: null, point: null, t: 0 };
  target: Unit | null = null; aggro: Unit | null = null; aggroT = 0;
  ctl: 'ai' | 'player' | 'script' = 'ai';
  intent: Intent = { move: new THREE.Vector3(), attack: false, target: null, point: null, dodge: false, block: false, interact: false, sprint: false, aim: new THREE.Vector3() };
  iframes = 0; dodgeT = 0; blockT = 0; staminaT = 0; combo = 0; comboT = 0; hitT = 0; lastHitBy: Unit | null = null;
  air = { lift: 0, big: false, from: 0 };  // airborne bookkeeping
  carrying: Prop | Unit | null = null; carriedBy: Unit | null = null; thrownBy: Unit | null = null;
  /** a card / skill waiting for the performer to get in range */
  pending: { id: string; target: Unit | null; point: THREE.Vector3 | null; until: number } | null = null;
  rope: { link: Link; t: number; dur: number; from: THREE.Vector3; to: THREE.Vector3; dir: 1 | -1 } | null = null;
  climb: { region: number; to: THREE.Vector3; t: number; dur: number } | null = null;
  waterT = 0; downT = 0; outT = 0;
  // ai bookkeeping
  think = 0; slot = 0; stuckT = 0; lastDist = 0; atkT = 0; skillT = 0; barkT = 0; fleeing = false; path: Link | null = null; pathDir: 1 | -1 = 1;
  home = new THREE.Vector3(); spawnT = 0;
  // score
  dealt = 0; taken = 0; kills = 0; gold = 0;
  barks: { aggro?: string[]; hurt?: string[]; flee?: string[]; win?: string[]; down?: string[] } = {};
  /** presentation link (view/bodies.ts); the sim never reads it */
  view: unknown = null;
  /** the view reports the root after a ragdoll recovery */
  constructor(id: number, team: Team, kind: UnitKind, name: string) { this.id = id; this.team = team; this.kind = kind; this.name = name; this.key = kind + id; }
  get acting() { return this.state === 'act'; }
  get busy() { return this.state !== 'free' && this.state !== 'block'; }
  get able() { return this.alive && (this.state === 'free' || this.state === 'block' || this.state === 'act'); }
  get onDeck() { return this.region >= 0; }
  get hpFrac() { return this.maxHp > 0 ? this.hp / this.maxHp : 0; }
}

// ------------------------------------------------------------------------------------------------ world things
export type PropKind = 'barrel' | 'powder_keg' | 'crate' | 'bucket';
export class Prop {
  id: number; kind: PropKind; pos = new THREE.Vector3(); vel = new THREE.Vector3(); rot = 0; spin = 0;
  r = 0.4; h = 0.9; hp = 20; maxHp = 20; region = 0; alive = true; flying = false; fuse = 0; lit = false;
  carriedBy: Unit | null = null; thrower: Unit | null = null; land = new THREE.Vector3(); flightT = 0; flightDur = 0; from = new THREE.Vector3();
  view: unknown = null;
  constructor(id: number, kind: PropKind) { this.id = id; this.kind = kind; }
}

export type LinkKind = 'plank' | 'rope';
export interface Link {
  id: number; kind: LinkKind;
  a: THREE.Vector3; b: THREE.Vector3;  // deck points (rest frame) at both ends
  ra: number; rb: number;              // regions
  top?: THREE.Vector3;                 // rope: the pivot high above
  busy: number;                        // rope in use until this sim time
}

export interface Telegraph {
  id: number; shape: 'circle' | 'cone' | 'line' | 'ring';
  pos: THREE.Vector3; dir: number;     // facing angle (atan2(x, z))
  r: number; len: number; w: number; angle: number;
  t: number; dur: number; team: Team; owner: Unit | null; follow: Unit | null; kind: 'danger' | 'aim' | 'ally';
}

export type ProjKind = 'bullet' | 'thrown' | 'pan' | 'keg' | 'belch' | 'water' | 'knife' | 'hook' | 'anchor' | 'body';
export interface Proj {
  id: number; kind: ProjKind; owner: Unit | null; team: Team;
  pos: THREE.Vector3; vel: THREE.Vector3; from: THREE.Vector3; to: THREE.Vector3;
  t: number; dur: number; dmg: number; knock: number; lift: number; radius: number;
  pierce: boolean; hit: Set<number>; alive: boolean; arc: number; status?: StatusId; statusDur?: number;
  prop?: Prop | null; body?: Unit | null; skill?: string;
  /** presenter-driven impacts (Big Belch split): waits for impact() calls, then falls back on its own */
  external?: { pending: number; points: THREE.Vector3[]; deadline: number };
  onLand?: (p: Proj) => void;
}

export interface FireCell { key: number; x: number; z: number; y: number; region: number; int: number; life: number; age: number; spreadT: number }

// ------------------------------------------------------------------------------------------------ events (sim -> presenter)
export type SimEvent =
  | { type: 'act'; u: Unit; anim: string; speed: number; id: string }
  | { type: 'swing'; u: Unit; heavy: boolean }
  | { type: 'hit'; src: Unit | null; dst: Unit; dmg: number; crit: boolean; blocked: boolean; kind: string; knock: number; dir: THREE.Vector3; pos: THREE.Vector3; heavy: boolean; skill?: string }
  | { type: 'dodged'; u: Unit; src: Unit | null; perfect: boolean }
  | { type: 'parry'; u: Unit; src: Unit }
  | { type: 'guard_break'; u: Unit }
  | { type: 'flinch'; u: Unit; dir: THREE.Vector3 }
  | { type: 'stagger'; u: Unit; dir: THREE.Vector3; dur: number }
  | { type: 'launch'; u: Unit; vel: THREE.Vector3; big: boolean }
  | { type: 'land'; u: Unit; surface: 'deck' | 'ground' | 'water'; speed: number }
  | { type: 'getup'; u: Unit }
  | { type: 'overboard'; u: Unit; rail: number; region: number }
  | { type: 'rail_break'; region: number; rail: number; pos: THREE.Vector3 }
  | { type: 'splash'; pos: THREE.Vector3; size: number; u?: Unit }
  | { type: 'climb'; u: Unit; dur: number }
  | { type: 'climbed'; u: Unit }
  | { type: 'swim'; u: Unit }
  | { type: 'lost'; u: Unit }
  | { type: 'fled'; u: Unit }
  | { type: 'ko'; u: Unit; src: Unit | null }
  | { type: 'death'; u: Unit; src: Unit | null }
  | { type: 'heal'; u: Unit; amount: number; src: Unit | null }
  | { type: 'status'; u: Unit; id: StatusId; dur: number }
  | { type: 'bark'; u: Unit; text: string; kind: string }
  | { type: 'shot'; u: Unit; from: THREE.Vector3; to: THREE.Vector3; proj: Proj | null; kind: string }
  | { type: 'proj'; p: Proj }
  | { type: 'proj_end'; p: Proj; pos: THREE.Vector3; hitUnit: Unit | null }
  | { type: 'explode'; pos: THREE.Vector3; radius: number; src: Unit | null; kind: string }
  | { type: 'prop_hit'; prop: Prop; pos: THREE.Vector3 }
  | { type: 'prop_break'; prop: Prop; pos: THREE.Vector3; by: Unit | null }
  | { type: 'prop_pick'; prop: Prop; u: Unit }
  | { type: 'prop_throw'; prop: Prop; u: Unit }
  | { type: 'prop_land'; prop: Prop }
  | { type: 'keg_lit'; prop: Prop }
  | { type: 'water'; pos: THREE.Vector3; radius: number }
  | { type: 'fire'; cell: FireCell; on: boolean }
  | { type: 'telegraph'; tel: Telegraph }
  | { type: 'telegraph_end'; tel: Telegraph; fired: boolean }
  | { type: 'skill'; u: Unit; id: string; target: Unit | null; point: THREE.Vector3 | null }
  | { type: 'skill_fire'; u: Unit; id: string; pos: THREE.Vector3 }
  | { type: 'steal'; u: Unit; from: Unit; gold: number }
  | { type: 'pickup_body'; u: Unit; body: Unit }
  | { type: 'rope'; u: Unit; link: Link }
  | { type: 'order'; u: Unit; order: Order }
  | { type: 'morale_break'; u: Unit }
  | { type: 'wave'; index: number; bark?: string; units: Unit[] }
  | { type: 'spawn'; u: Unit }
  | { type: 'energy'; amount: number }
  | { type: 'enrage'; u: Unit }
  | { type: 'end'; outcome: Outcome };

export type Outcome = 'win' | 'lose' | 'retreat';
