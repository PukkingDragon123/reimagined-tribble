// The Ledger King on the Ledgerstone (main-menu set piece). The stone, roots and dressing are HEROKIT's hand-authored
// lowpix models (art/lowpix/herokit/ledgerstone*.json) baked to GLBs, with triplanar Poly Haven detail on the stone
// (rock_face) and roots (bark_brown_01). The King is CHARS' void entity (src/chars/voidKing.ts, style correction #5):
// a human-shaped hole in the world seated on the throne, fraying like ink in water, two flat pale eyes.
//
//   const set = await buildLedgerSet();  scene.add(set.root);
//   set.play('rewind');                  // idle | write | gaze_down | rewind | tear_page (one-shots return to idle)
//   per frame: set.update(dt);
import * as THREE from 'three';
import { loadLowpix, instanceLowpix, type LowpixInstance, type LitOpts } from '../../gfx/lowpix';
import { addDetail } from './detail';
import { buildVoidKing, type VoidKing } from '../voidKing';

export const LEDGER_URLS = {
  stone: 'models/herokit/ledgerstone.glb',
  roots: 'models/herokit/ledgerstone_roots.glb',
  dressing: 'models/herokit/ledgerstone_dressing.glb',
};
/** King clips (seated): idle (slow breath, finger tap), write (pale glints at the fingertips), gaze_down (leans over
 * the edge, holds), rewind (rises, raises a hand, sits again), tear_page (rips the air apart in a burst of ink) */
export const KING_CLIPS = ['idle', 'write', 'gaze_down', 'rewind', 'tear_page'];

export interface LedgerSet {
  root: THREE.Group;
  stone: LowpixInstance | null;
  roots: LowpixInstance | null;
  /** ivy curtains + the King's candles */
  dressing: LowpixInstance | null;
  /** the void King (src/chars/voidKing.ts) */
  king: VoidKing | null;
  /** world-space seat point (where the King sits) at build time */
  seat: THREE.Vector3;
  /** a faint pale light at the King's eyes (follows the head) */
  eyeLight: THREE.PointLight;
  update(dt: number): void;
  /** play a King clip; one-shots (rewind, tear_page) fall back to idle, gaze_down holds until the next play */
  play(clip: string, o?: { fade?: number; speed?: number }): void;
  /** world position of the King's eyes */
  eyes(out?: THREE.Vector3): THREE.Vector3;
  dispose(): void;
}

const STONE_OPTS: LitOpts = {
  filter: 'smooth',
  tweak: (m) => {
    if (m.alphaTest > 0 && m.side === THREE.DoubleSide) return; // flame cards
    addDetail(m, { set: 'models/tex/rock_face', tile: 1 / (16 * 2.2), bump: 1.1, albedo: 0.55, rough: 0.25, fade: 90 });
  },
};
const ROOT_OPTS: LitOpts = {
  filter: 'smooth',
  tweak: (m) => { addDetail(m, { set: 'models/tex/bark_brown_01', tile: 1 / (16 * 1.4), bump: 1.0, albedo: 0.5, rough: 0.2, fade: 70 }); },
};

async function tryLoad(url: string, o: LitOpts) {
  try { return instanceLowpix(await loadLowpix(url, o)); } catch (e) { console.warn('[herokit] missing', url, e); return null; }
}

/** the void King alone (null if it failed to build) */
export async function loadLedgerKing(): Promise<VoidKing | null> {
  try { return await buildVoidKing(); } catch (e) { console.warn('[ledger] void king', e); return null; }
}

export async function buildLedgerSet(o: { detail?: boolean } = {}): Promise<LedgerSet> {
  const det = o.detail !== false;
  const [stone, roots, dressing, king] = await Promise.all([
    tryLoad(LEDGER_URLS.stone, det ? STONE_OPTS : { filter: 'smooth' }),
    tryLoad(LEDGER_URLS.roots, det ? ROOT_OPTS : { filter: 'smooth' }),
    tryLoad(LEDGER_URLS.dressing, { filter: 'pixel', shadows: true }),
    loadLedgerKing(),
  ]);
  const root = new THREE.Group(); root.name = 'ledgerSet';
  // lowpix units: 16 = 1 m
  const art = new THREE.Group(); art.name = 'ledgerstone'; art.scale.setScalar(1 / 16);
  root.add(art);
  for (const i of [stone, roots, dressing]) if (i) art.add(i.root);
  root.updateMatrixWorld(true);
  const seat = new THREE.Vector3(0, 17.6, -2.5);
  const anchor = stone?.part('seat_anchor');
  if (anchor) anchor.getWorldPosition(seat);
  const eyeLight = new THREE.PointLight(0xdfe8f0, 0, 3, 2);
  if (king) {
    // the King faces the stone's front (+Z); his seated hips on the seat
    king.root.position.copy(seat);
    root.add(king.root);
    king.seat(seat.y);
    eyeLight.position.set(0, 0, 0.12);
    king.head.add(eyeLight);
    eyeLight.intensity = 0.25;
  }
  for (const i of [dressing, roots]) if (i?.actions.has('idle')) i.play('idle', { fade: 0 });
  const _v = new THREE.Vector3();
  let t = 0;
  return {
    root, stone, roots, dressing, king, seat, eyeLight,
    update(dt) {
      t += dt;
      king?.update(dt); dressing?.mixer.update(dt); roots?.mixer.update(dt);
      if (king) eyeLight.intensity = 0.25 + Math.sin(t * 0.7) * 0.04;
    },
    play(clip, po = {}) { king?.play(clip, { speed: po.speed }); },
    eyes(out = _v) { if (king) king.eyes(out); else out.copy(seat).y += 1.5; return out; },
    dispose() { for (const i of [stone, roots, dressing, king]) i?.dispose(); root.removeFromParent(); },
  };
}
