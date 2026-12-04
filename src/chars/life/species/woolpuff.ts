// Ported from OddWorld (automatic-disco src/life/species/woolpuff.ts), the owner's own project: the creature engine, kept as written.
// WOOLPUFF (Floccus auritus): a shin-high ball of fleece from the screes, all ears: two broad round ear-fans that catch
// the footfall of hunters a field away. It browses lichen and freezes into a stone-coloured lump when the ears turn.
import type { SpeciesFn } from './index';
import { rs, sh, fur, hide } from './util';

export const woolpuff: SpeciesFn = (d, rig) => {
  const W = rig.dims.W, base = rs(d.colors.base), belly = rs(d.colors.belly), eye = rs(d.colors.eye);
  return {
    trunk: { chest: [0.5, 0.66, 0.66], barrel: [0.58, 0.64, 0.66], waist: [0.5, 0.58, 0.5], hips: [0.54, 0.64, 0.52], prof: ['shoulder', 'barrel', 'barrel', 'hips'], neck: { r0: 1.0, r1: 0.8 }, tail: { r0: 0.4, taper: 0.6 } },
    head: { skull: 'canid', len: 0.9, wid: 1.05, muzzle: 0.6, pitch: 0.1, eyes: { r: 0.17, pupil: 'round', iris: eye, fwd: 0.35, lid: 0.04 }, ears: { len: 1.5, wid: 1.25, up: 0.9, out: 0.8, back: 0.25, cup: 0.7, shape: [0.5, 0.86, 1.0, 1.0, 0.9, 0.68, 0.3] }, nose: 'leather', tongue: 'plain' },
    legs: { fore: { kind: 'paw', r: 1.0 }, hind: { kind: 'paw', r: 1.0 } },
    coat: {
      base, belly, bellyArc: 0.7,
      surf: { body: { fur: { len: 0.08 * W, width: 0.085 * W, down: 0.8, tooth: 1.0, clump: 0.3 }, scales: { size: 0.1 * W * 0.7, kind: 'pebble', ink: 1.6 } }, limb: fur(W, 0.8), face: fur(W, 0.6), muzzle: hide(W, 0.3), ear: fur(W, 0.35) },
      face: { muzzle: sh(base, -1), nose: ['ink', 2] }, claw: ['basalt', 2],
    },
    parts: [
      { k: 'shag', t0: -0.3, t1: 1.1, len: 0.3, density: 0.9, fringe: 1.0, flank: 0.85 },
    ],
  };
};
