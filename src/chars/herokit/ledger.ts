// The Ledger King on the Ledgerstone (main-menu set piece): hand-authored lowpix models (art/lowpix/herokit/
// ledgerstone*.json, ledger_king.json; kitbashed from the monolith_* and withered_commander examples) baked to lit
// PBR GLBs, with triplanar Poly Haven photo detail on the stone (rock_face), roots (bark_brown_01) for close-ups.
//
//   const set = await buildLedgerSet();  scene.add(set.root);
//   set.play('rewind');                  // idle | write | gaze_down | rewind | tear_page (one-shots return to idle)
//   per frame: set.update(dt);
import * as THREE from 'three';
import { loadLowpix, instanceLowpix, type LowpixInstance, type LitOpts } from '../../gfx/lowpix';
import { addDetail } from './detail';

export const LEDGER_URLS = {
  stone: 'models/herokit/ledgerstone.glb',
  roots: 'models/herokit/ledgerstone_roots.glb',
  dressing: 'models/herokit/ledgerstone_dressing.glb',
  king: 'models/herokit/ledger_king.glb',
};
/** King clips: idle (pages flutter, slow breath), write, gaze_down, rewind (arms rise, pages lift), tear_page */
export const KING_CLIPS = ['idle', 'write', 'gaze_down', 'rewind', 'tear_page'];
const LOOPING = new Set(['idle', 'write']);
/** eye point in the King's head frame (lowpix units): just in front of the two flames, inside the hood */
const EYE_LOCAL = new THREE.Vector3(0, 2.2, 6.2);
const HOLDING = new Set(['gaze_down']);

export interface LedgerSet {
  root: THREE.Group;
  stone: LowpixInstance | null;
  roots: LowpixInstance | null;
  /** ivy curtains + the King's candles */
  dressing: LowpixInstance | null;
  king: LowpixInstance | null;
  /** world-space seat point (where the King sits) at build time */
  seat: THREE.Vector3;
  /** pale candle light inside the King's hood (follows the head) */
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
const KING_OPTS: LitOpts = { filter: 'smooth' };

async function tryLoad(url: string, o: LitOpts) {
  try { return instanceLowpix(await loadLowpix(url, o)); } catch (e) { console.warn('[herokit] missing', url, e); return null; }
}

export async function loadLedgerKing(): Promise<LowpixInstance | null> { return tryLoad(LEDGER_URLS.king, KING_OPTS); }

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
  const eyeLight = new THREE.PointLight(0xe6e2d6, 0, 5, 2);
  if (king) {
    king.root.scale.setScalar(1 / 16);
    king.root.position.copy(seat);
    root.add(king.root);
    king.play('idle', { fade: 0 });
    const head = king.part('head');
    if (head) { eyeLight.position.copy(EYE_LOCAL); head.add(eyeLight); eyeLight.intensity = 0.7; }
    king.mixer.addEventListener('finished', (e) => {
      const name = (e as unknown as { action: THREE.AnimationAction }).action.getClip().name;
      if (!LOOPING.has(name) && !HOLDING.has(name)) king.play('idle', { fade: 0.6 });
    });
  }
  for (const i of [dressing, roots]) if (i?.actions.has('idle')) i.play('idle', { fade: 0 });
  const _v = new THREE.Vector3();
  let t = 0;
  return {
    root, stone, roots, dressing, king, seat, eyeLight,
    update(dt) {
      t += dt;
      king?.mixer.update(dt); dressing?.mixer.update(dt); roots?.mixer.update(dt);
      // candle flicker
      if (king) eyeLight.intensity = 0.7 + Math.sin(t * 11.3) * 0.07 + Math.sin(t * 23.7 + 1.3) * 0.04;
    },
    play(clip, po = {}) {
      if (!king) return;
      king.play(clip, { loop: LOOPING.has(clip), fade: po.fade ?? 0.5, speed: po.speed, clamp: !LOOPING.has(clip) });
    },
    eyes(out = _v) { const h = king?.part('head'); if (h) h.localToWorld(out.copy(EYE_LOCAL)); else out.copy(seat).y += 5; return out; },
    dispose() { for (const i of [stone, roots, dressing, king]) i?.dispose(); root.removeFromParent(); },
  };
}
