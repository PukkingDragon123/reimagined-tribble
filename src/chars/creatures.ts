// Creatures (placeholder until the creature builder lands below this line).
import * as THREE from 'three';
export const CREATURE_IDS: string[] = [];
export interface Creature { root: THREE.Group; height: number; radius: number; play(a: string, o?: unknown): Creature; update(dt: number, o?: unknown): void; dispose(): void }
export function buildCreature(id: string): Creature { throw new Error('creature ' + id); }
