// Registry of the handcrafted island layouts (one function per island id) + a generic fallback.
import type { IslandBuilder } from './builder';
import { Coast } from './terrain';
import { mercyRock } from './mercy';
import { gullSpit, wreckReef } from './secrets';
import { portBrindle } from './brindle';
import { clawhold } from './clawhold';
import { mossjaw } from './mossjaw';
import { furrowback } from './furrowback';
import { bluecoatWatch } from './bluecoat';

export const LAYOUTS: Record<string, (B: IslandBuilder) => void> = {
  mercy_rock: mercyRock,
  gull_spit: gullSpit,
  wreck_reef: wreckReef,
  port_brindle: portBrindle,
  clawhold,
  mossjaw,
  furrowback,
  bluecoat_watch: bluecoatWatch,
};

/** fallback for ids without a handcrafted layout: a wobbly palm islet with a pier */
export function genericIsland(B: IslandBuilder) {
  const R = B.def.radius;
  B.coast(Coast.ellipse(R * 0.95, R * 0.8, B.r() * 3, 20, 0.18, 3));
  B.profile({ beach: Math.min(8, R * 0.2), beachH: 1.2, height: Math.max(2.5, R * 0.06), rise: R * 0.35, noise: 1, seed: 5 });
  B.T.raise(R * 0.1, -R * 0.1, R * 0.45, R * 0.08);
  B.shape({ sand: 'sand', grass: B.def.biome === 'jungle' ? 'jungle' : 'grass', path: 'path', rock: 'rock' });
  const dock = B.piece('dock', 0, R * 0.8 - 6, 0, { base: 0, y: 1.3, len: 15, far: true });
  if (dock) { B.anchors.dock = dock.points.end; B.anchors.moor = dock.points.moor; }
  B.anchor('spawn', 0, R * 0.8 - 7);
  B.sprinkle('palm', Math.round(R / 3), { x: 0, z: 0, r: R }, { layer: 'sand', min: 0.4, spacing: 5, far: true });
  B.sprinkle('rock', Math.round(R / 4), { x: 0, z: 0, r: R }, { spacing: 4, far: true });
  B.scatter('grass', R * 30, { layer: 'grass', min: 0.6 });
}
