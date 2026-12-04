// Public types of the 3D combat cards (src/cards). The host contract is combat's CardHandHost (src/combat/README.md):
// it is restated structurally here so battle.cards fits without importing combat.
import type * as THREE from 'three';
import type { CharLook, SkillType } from '../data/types';

export type { SkillType };

/** What a card needs from the unit that performs it (combat's Unit fits). */
export interface CardUnit {
  pos: THREE.Vector3;
  height?: number;
  name?: string;
  kind?: string;
  crewId?: string;
  look?: CharLook | null;
  creature?: string | null;
  alive?: boolean;
}
/** unit for 'enemy' / 'ally' cards, ground point for 'area' / 'line' / 'cone' */
export type CardTarget = CardUnit | THREE.Vector3 | null;
export type CardWhy = '' | 'energy' | 'cooldown' | 'unit' | 'locked';

/** The combat card host (= combat's CardHandHost; battle.cards). */
export interface CardHost {
  readonly energy: number;
  readonly maxEnergy: number;
  /** card (SkillDef) ids in slot order */
  readonly hand: string[];
  /** seconds left (0 = ready) */
  cooldown(id: string): number;
  cooldownMax(id: string): number;
  cost(id: string): number;
  canPlay(id: string): boolean;
  why(id: string): CardWhy;
  /** false if it could not be played */
  play(id: string, target?: CardTarget): boolean;
  unitFor(id: string): CardUnit | null;
  /** what play() would target right now */
  aim(id: string): CardTarget | null;
  /** energy / cooldown / hand changed; returns unsubscribe */
  onChange(fn: () => void): () => void;
}

export interface HandOpts {
  /** world camera the play transition reads the performer through (default engine.camera) */
  camera?: THREE.Camera;
  /** DOM parent of the key glyph tags (default the hud layer) */
  parent?: HTMLElement;
  /** card width in CSS px (default 13% of the screen height, 112..190) */
  size?: number;
  /** key / pad tags on the cards (default true) */
  glyphs?: boolean;
  /** card sounds (default true) */
  sound?: boolean;
  /** dwell on a card (pad: hold focus) and it turns over to show the rules inked on its back (default true) */
  tips?: boolean;
  /** shift of the hand's centre in CSS px (+ right), e.g. to clear a HUD panel at the bottom left */
  offsetX?: number | (() => number);
  /** CSS selector of HUD elements the hand slides right to clear when they overlap its band (default '.cb-cap', combat's
   *  captain plate; '' = off) */
  avoid?: string;
  /** live 3D art in the windows (default true) */
  live?: boolean;
  /** a card was played (after host.play() said yes) */
  onPlay?: (id: string, target: CardTarget) => void;
  /** speed of the play transition (dev slow motion: 0.1) */
  transitionScale?: number;
}

export interface CardHand {
  /** once a frame (the hand animates on engine.realDt: UI time ignores hitstop / slow motion) */
  update(dt: number): void;
  /** replace the hand (slot order); defaults to host.hand on create */
  setCards(ids: string[]): void;
  dispose(): void;
  /** the pointer is over a card: do not issue world clicks this frame */
  readonly blocksPointer: boolean;
  /** a card is armed (targeting) or a transition runs: Esc / B belong to the hand */
  readonly busy: boolean;
  /** the armed card id */
  readonly armed: string | null;
  /** hide / show (slides off-screen) */
  visible: boolean;
  /** act as if slot i's key was pressed */
  press(slot: number): void;
  /** disarm */
  cancel(): void;
}

export interface CardMeshOpts {
  /** live diorama art (default true) */
  live?: boolean;
  /** card width in world units (default 1: card space is 1 x 1.4) */
  size?: number;
  /** build the readable back (rules text, flavour; default true) */
  back?: boolean;
}

export interface DeckViewOpts {
  /** card ids (default every skill) */
  ids?: string[];
  /** DOM parent (default #ui) */
  parent?: HTMLElement;
  title?: string;
  onClose?: () => void;
}
export interface DeckView {
  update(dt: number): void;
  close(): void;
  dispose(): void;
  readonly open: boolean;
}
