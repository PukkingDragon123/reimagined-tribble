// What the land subsystems see of the island mode (implemented by src/scenes/island.mode.ts).
import type * as THREE from 'three';
import type { IslandDef } from '../data/islands';
import type { LandDef } from '../data/town';
import type { LandWorld } from './world';
import type { LandCamera } from './camera';
import type { Sites } from './sites';
import type { Interactions } from './interact';
import type { Party } from './party';
import type { Town, NpcActor } from './npcs';
import type { LandHud } from './hud';
import type { Actor } from './actor';

export type FightOutcome = 'win' | 'lose' | 'retreat';
export interface LandCtx {
  id: string; def: IslandDef; land: LandDef;
  world: LandWorld; cam: LandCamera; sites: Sites; interact: Interactions;
  party: Party; town: Town; hud: LandHud;
  scene: THREE.Scene;
  /** input + party frozen while > 0 (dialogue, shop, cutscene) */
  busy: number;
  hold(on: boolean): void;
  /** a two-shot on the captain and someone (null = back to gameplay) */
  frame(a: Actor | null, b?: Actor | THREE.Vector3): void;
  talk(npc: NpcActor): Promise<void>;
  /** street fight on the spot against a gang (TOWN_FOES / FOES leader id) */
  fight(leader: string, o?: { npc?: NpcActor; banner?: string }): Promise<FightOutcome | null>;
  /** sleep / wait until the hour (fade, clock spins) */
  rest(toHour: number, label?: string): Promise<void>;
  /** back to the ship */
  leave(): Promise<void>;
  /** a place name for the HUD plate / posters */
  areaName(): string;
}
