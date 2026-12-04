// Mossjaw Ruins: Skyborn temples sinking into moss. A jungle-choked hill; on its crown the temple terrace (set piece
// skyborn_temple, the Feather Shrine in front of it) and a paved plaza ringed by broken walls and winged statues. A
// processional way climbs from the south-east cove (jetty) through a colonnade of snapped pillars. West: a lagoon
// (reeds, lily pads) where one colossal head lies half drowned; two more heads on the north ridge and the east knoll,
// all gazing up at the sky. Every stone face looks up, as if waiting for something to come back.
import type { IslandBuilder } from './builder';
import { gullFlock } from './life';

const TOP = 10.0;   // the temple terrace

export function mossjaw(B: IslandBuilder) {
  const T = B.coast([[-60, -6], [-57, -30], [-42, -50], [-15, -61], [12, -59], [37, -48], [55, -27], [62, -3], [58, 20], [47, 37], [33, 47], [25, 41], [15, 47], [0, 57], [-20, 55], [-39, 45], [-53, 29], [-61, 11]]);
  B.profile({ beach: 5, beachH: 1.2, height: 5.5, rise: 15, noise: 1.4, seed: 23, relief: 1.0, dunes: 0.3 });
  T.plateau(0, -20, 24, 17, TOP, { edge: 9, clip: 2 });                         // the temple terrace
  T.plateau(16, -44, 13, 7, 8.5, { edge: 6, clip: 2.5, rot: 0.2 });           // north ridge (a head looks up from it)
  T.plateau(40, -10, 9, 8, 6.5, { edge: 5, clip: 2 });                         // east knoll
  T.raise(-14, -42, 14, 3); T.raise(36, 24, 12, 2.2); T.raise(-46, -24, 12, 2.5);
  T.dig(-31, 12, 13, 2.6, 9, 0.4);                                              // the lagoon (below sea level: the sea fills it)
  T.flat(0, -11, 19, 9, TOP, { fall: 3, layer: 'path', amt: 0.85 });          // the plaza (old paving)
  T.flat(0, -27, 15, 12, TOP, { fall: 3 });                                     // temple yard
  T.flat(24, 38, 9, 6, 1.4, { fall: 3 });                                       // the landing
  // the processional way: cove -> colonnade -> plaza (paving); trails to the lagoon, the ridge and the knoll (dirt)
  T.path([[25, 39], [21, 30], [14, 21], [8, 12], [3, 3], [0, -6]], 3.0, { layer: 'path' });
  T.path([[8, 12], [-6, 14], [-15, 18], [-20, 22]], 1.8, { layer: 'dirt' });
  T.path([[-8, -12], [-16, -22], [-14, -34], [2, -40], [12, -42]], 1.8, { layer: 'dirt' });
  T.path([[9, -11], [22, -12], [34, -10]], 1.8, { layer: 'dirt' });
  B.grass = { pal: 'lush', h: [0.3, 0.62] };
  B.shape({ sand: 'sand', grass: 'meadow', dirt: 'jungle', path: 'pavers', rock: 'rockMoss', sat: 0.9, dry: 0.15, tints: { rock: '#b8c4a8', path: '#d8d4c4', sand: '#f4ead2' } });
  B.cliffRocks({ minSlope: 0.7, spacing: 3.0, s: [1.0, 2.2], tint: '#b8c0a8' });

  // ---- landing: jetty in the cove, a broken arch over the start of the way
  const dock = B.piece('dock', 24, 41, 0.08, { base: 0, y: 1.3, len: 14, seed: 9, far: true });
  if (dock) { B.anchors.dock = dock.points.end; B.anchors.moor = dock.points.moor; B.anchors.spawn = dock.points.spawn; } else B.anchor('spawn', 24, 44, 1.3);
  B.place('ruin_arch', 21.5, 31, 0.45, { w: 4.4, h: 4.2, broken: true, seed: 3 });
  B.place('rowboat', 33, 52, 2.6, { color: '#5a6a4a', dy: -0.12 });
  B.place('crate', 27.6, 37.2, 0.3, { v: 1 }); B.place('rope_coil', 21.6, 38.6, 0);
  // ---- the colonnade: pairs of fluted drums up the way, most snapped, two toppled across the grass
  const way: [number, number][] = [[18.5, 26], [13.5, 19], [9.5, 13], [6, 7], [3.2, 1]];
  way.forEach(([x, z], i) => { for (const sd of [-1, 1]) { const nx = sd * 3.3, v = (i * 2 + (sd > 0 ? 1 : 0)) % 5 === 3 ? 2 : (i + sd) % 3 === 0 ? 0 : 1; B.place('ruin_pillar', x + nx, z + nx * 0.55, 0, { v, h: 6.5, seed: 40 + i * 2 + (sd > 0 ? 1 : 0), scale: 0.85 }); } });
  B.anchor('way', 9, 13);
  // ---- the plaza: broken enclosure, winged statues gazing up, the Feather Shrine before the temple steps
  B.place('ruin_wall', -10.5, -10, Math.PI / 2, { len: 9, h: 2.6, seed: 5 }); B.place('ruin_wall', 10.8, -8, Math.PI / 2 + 0.06, { len: 6, h: 2.0, seed: 6 });
  B.place('ruin_wall', -6, -4.6, 0.05, { len: 5, h: 1.6, seed: 7 });
  B.place('skyborn_statue', -7.5, -16.5, 0.35, { h: 5.5, v: 0, seed: 1 }); B.place('skyborn_statue', 7.5, -16.5, -0.35, { h: 5.5, v: 2, seed: 2 });
  B.place('skyborn_statue', 9.6, -3.4, -0.9, { h: 4.2, v: 1, seed: 3 });
  const sh = B.place('shrine', 0, -14.6, 0, { v: 1, far: true });
  if (sh) B.anchors.shrine = sh.points.use;
  B.anchor('plaza', 0, -9);
  for (const [x, z] of [[-3.4, -7.4], [3.6, -7.2]] as const) B.place('brazier', x, z, 0, {});
  B.place('ruin_pillar', -8.8, -1.6, 0, { v: 2, seed: 61 });
  // ---- the temple (set piece) on its yard, steps toward the plaza
  const tm = B.piece('skyborn_temple', 0, -27, 0, { base: TOP, seed: 4, far: true });
  if (tm) { B.anchors.temple = tm.points.steps; B.anchors.altar = tm.points.altar; B.anchors.oculus = tm.points.oculus; }
  // ---- the heads: half-drowned in the lagoon, on the north ridge, on the east knoll (all looking up)
  const h1 = B.piece('stone_head', -33, 15, 0.9, { scale: 1.15, tilt: 0.35, dy: -3.2, seed: 1, far: true });
  const h2 = B.piece('stone_head', 16, -45, Math.PI - 0.15, { scale: 0.9, tilt: 0.55, dy: -1.6, seed: 2, far: true });
  const h3 = B.piece('stone_head', 41, -10, -Math.PI / 2 + 0.3, { scale: 0.75, tilt: 0.45, dy: -1.2, seed: 3, far: true });
  if (h1) B.anchors.headLagoon = h1.points.face; if (h2) B.anchors.headRidge = h2.points.top; if (h3) { B.anchors.headKnoll = h3.points.face; B.anchors.vault = h3.points.spawn; }
  B.anchor('lagoon', -22, 18); B.anchor('ridge', 6, -40); B.anchor('knoll', 33, -10);
  // the lagoon: reeds round the rim, lily pads, a toppled pillar as a stepping stone
  B.reedBed([[-41, 2], [-44, 10], [-42, 20], [-36, 25], [-27, 25], [-20, 20]], 2.2, 3.2);
  B.reedBed([[-22, 3], [-28, 0], [-36, 0]], 1.6, 3);
  B.lilies(-29, 11, 6, 55); B.lilies(-38, 16, 3, 18);
  B.place('ruin_pillar', -21, 13, 0.6, { v: 2, seed: 71, dy: -0.5 });
  // ruins in the jungle: wall stubs, a fallen arch, pillar stumps
  B.place('ruin_wall', -24, -26, 0.7, { len: 7, h: 2.4, seed: 9 }); B.place('ruin_wall', 26, -26, -0.5, { len: 5, h: 1.8, seed: 10 });
  B.place('ruin_arch', -36, -14, 1.2, { w: 4, h: 3.6, broken: true, seed: 11 });
  for (const [x, z, s] of [[-18, 30, 12], [30, 10, 13], [-44, -34, 14], [34, -32, 15], [-8, 40, 16]] as const) B.place('ruin_pillar', x, z, 0, { v: 1, seed: s, scale: 0.8 });
  // ---- shore
  for (const [x, z, h, sd] of [[-64, -20, 6, 1], [48, -46, 7, 2], [64, 12, 4.5, 3], [-30, -62, 5, 4]] as const) B.place('sea_stack', x, z, sd, { h, y: -2.2, far: true, seed: sd, v: sd, tint: 'grey' });
  B.place('reef', -10, 62, 0.4, { scale: 0.5, seed: 4, far: true }); B.place('reef', 56, 32, 1.9, { scale: 0.45, seed: 5, far: true });
  B.place('driftwood', 8, 52, 0.4, { seed: 3 }); B.place('driftwood', -30, 50, -0.6, { seed: 6 }); B.place('driftwood', 52, 26, 1.2, { seed: 8, scale: 0.8 });
  B.place('pebbles', 0, 54, 0.3, { scale: 0.7, seed: 4 }); B.place('pebbles', -48, 34, 2.1, { scale: 0.6, seed: 5 });

  // ---- jungle: tall canopy trees in belts, undergrowth, ferns everywhere, flower drifts in the light gaps
  const inPlaza = (x: number, z: number) => Math.abs(x) < 12 && z > -34 && z < -3;
  const nearWay = (x: number, z: number) => way.some(([wx, wz]) => Math.hypot(x - wx, z - wz) < 6);
  B.sprinkle('palm', 10, { x0: -50, x1: 55, z0: 25, z1: 58 }, { layer: 'sand', min: 0.4, spacing: 5, far: true, minH: 0.3 });
  B.sprinkle('palm', 6, { x0: 40, x1: 62, z0: -30, z1: 25 }, { layer: 'sand', min: 0.4, spacing: 5, far: true, minH: 0.3 });
  B.sprinkle('tree', 34, { x0: -58, x1: 58, z0: -56, z1: 34 }, { layer: 'grass', min: 0.5, spacing: 6.5, h: 8, far: true, filter: (x, z) => !inPlaza(x, z) && !nearWay(x, z) });
  B.sprinkle('tree', 10, { x0: -50, x1: -10, z0: -50, z1: 0 }, { layer: 'grass', min: 0.4, spacing: 6, h: 9, far: true, filter: (x, z) => !inPlaza(x, z) });
  B.sprinkle('bush', 60, { x0: -58, x1: 58, z0: -56, z1: 40 }, { layer: 'grass', min: 0.45, spacing: 3.2, far: true, filter: (x, z) => !inPlaza(x, z) });
  B.sprinkle('bush', 14, { x0: -16, x1: 16, z0: -36, z1: -2 }, { layer: 'grass', min: 0.3, spacing: 3, far: true, filter: (x, z) => !inPlaza(x, z) || Math.abs(x) > 10 });
  B.scatter('fern', 520, { layer: 'grass', min: 0.45, s: [0.8, 1.5], opts: { variants: 4 } });
  B.scatter('flowers', 110, { layer: 'grass', min: 0.6 });
  for (const [x, z] of [[-12, -4], [12, 4], [-5, 22], [26, -2], [-26, -6], [4, -44], [30, 18]] as const) B.flowerPatch(x, z, 2.2, 22);
  B.scatter('grass', 600, { layer: 'grass', min: 0.6 });
  B.scatter('rock', 60, { layer: 'grass', min: 0.3, s: [0.2, 0.5], opts: { variants: 6, tint: 'grey' } });
  B.scatter('shell', 30, { layer: 'sand', min: 0.8, maxH: 1.3, minH: 0.2, s: [0.6, 1.2] });
  gullFlock(B, { x: 0, z: -20, y: 30, r: 26, n: 6, seed: 5 });
}
