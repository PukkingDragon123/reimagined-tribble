// Clawhold: a colosseum inside the shell of a crab the size of a mountain (the crab is mostly dead). A sheer basalt
// crag; on its summit terrace the cracked carapace ring (set piece crab_shell_arena, gate of crossed claws to the
// south), the crab's walking legs sprawled down the slopes, a severed claw on the west beach. A landing cove with a
// jetty on the south side, a switchback up to the gate between two claw monuments, fighters' tents and the ticket
// booth by the gate, gulls riding the updraft over the cliffs.
import * as THREE from 'three';
import type { IslandBuilder } from './builder';
import { gullFlock } from './life';

const TOP = 9.0;   // the arena terrace

export function clawhold(B: IslandBuilder) {
  const T = B.coast([[-46, -4], [-41, -27], [-24, -43], [0, -48], [25, -43], [42, -25], [47, 1], [41, 23], [27, 36], [13, 43], [5, 37], [-5, 37], [-13, 43], [-29, 35], [-42, 19]]);
  B.profile({ beach: 3.5, beachH: 1.0, height: 6, rise: 9, noise: 1.5, seed: 61, relief: 0.9, dunes: 0.2 });
  T.plateau(0, -5, 29, 25, TOP, { edge: 8, clip: 2.5 });                     // the summit terrace, sheer to the sea
  T.plateau(-30, 10, 9, 7, 5.5, { edge: 5, clip: 2 }); T.plateau(31, 8, 8, 7, 6, { edge: 5, clip: 2 });   // shoulders
  T.flat(0, -6, 50, 42, TOP, { fall: 3 });                                    // the arena floor
  T.flat(0, 19.5, 22, 7, TOP, { fall: 3, layer: 'path', amt: 0.8 });         // the gate forecourt
  T.flat(0, 36, 12, 5, 1.4, { fall: 3 });                                     // the landing
  T.path([[0, 37], [0, 31], [-6, 28], [5, 25], [0, 20]], 3, { layer: 'dirt' });
  T.path([[0, 20], [-16, 24], [-24, 21]], 2.2, { layer: 'dirt' }); T.path([[0, 20], [15, 24], [24, 20]], 2.2, { layer: 'dirt' });
  B.grass = { pal: 'dry', h: [0.22, 0.46] };
  B.shape({ sand: 'sand', grass: 'grass', dirt: 'dirt', path: 'path', rock: 'rock', sat: 0.74, dry: 0.75, tints: { rock: '#b8b2aa', grass: '#d8d8b8', sand: '#e8dcc8' } });
  B.seaCliffs({ minTop: 3.5, tint: '#b8b0a8' });
  B.cliffRocks({ minSlope: 0.65, spacing: 2.8, s: [1.0, 2.4], tint: '#b4aca4' });

  // ---- the arena (set piece) and its gate
  const ar = B.piece('crab_shell_arena', 0, -6, 0, { base: TOP, far: true });
  if (ar) {
    B.anchors.arena = ar.points.center; B.anchors.arenaGate = ar.points.gate; B.anchors.arenaSpawn = ar.points.spawn; B.anchors.pit = ar.points.pit;
    B.anchors.champion = ar.points.champion; B.anchors.cornerA = ar.points.corner_a; B.anchors.cornerB = ar.points.corner_b; B.anchors.stands = ar.points.seat_0;
    B.anchors.shops.arena = ar.points.gate;
  }
  // the ticket booth, fighters' tents, banners and braziers in the forecourt
  const booth = B.place('market_stall', -7.8, 21.6, 0.35, { w: 2.6, service: 'arena', sign: 'sign_arena', awning: 'awningRed', seed: 5 });
  if (booth) B.anchors.tickets = booth.points.shop;
  B.place('tent', 9.5, 21.2, -0.4, { w: 3.2, d: 3.6, color: '#8a3b2e', seed: 3 }); B.place('tent', 14.5, 17.6, -0.9, { w: 2.8, d: 3.2, color: '#c8b48a', seed: 4 });
  for (const sx of [-1, 1]) { B.place('banner', sx * 5.2, 23.5, 0, { flag: 'banner_crab', h: 5 }); B.place('brazier', sx * 3.4, 22.4, 0, {}); }
  B.place('weapon_rack', 12.2, 23.6, -0.6); B.place('barrel', -11.4, 19.4, 0); B.place('barrel', -10.6, 18.6, 0); B.place('crate', 6.6, 18.2, 0.3, { v: 1 });
  B.place('bounty_board', -13.5, 21.5, 0.55, {});
  B.anchor('forecourt', 0, 21);
  // ---- the crab: legs sprawled down the slopes from under the shell, the severed claw on the west beach
  const legs: [number, number, number][] = [[2.55, 11, 0.6], [2.95, 12, 0.3], [-2.65, 12, -0.5], [-0.2, 11, -0.4], [0.25, 10, 0.2], [-0.6, 12, -0.1], [3.4, 11, 0.4]];
  legs.forEach(([th, len, dy], i) => {
    const r = 24.5 + len / 2 - 2; const x = Math.cos(th) * r * 1.02, z = -6 + Math.sin(th) * r * 0.86;
    B.piece('crab_leg', x, z, -th, { len, dy: -0.9 + dy, seed: i + 1, far: true });
  });
  B.piece('crab_claw', -34, 21, 2.2, { lying: true, open: 0.5, scale: 1.45, dy: -0.8, far: true });
  // claw monuments flanking the landing, a jetty in the cove
  B.piece('crab_claw', -4.4, 35, 0.25, { open: 0.7, scale: 0.75 }); B.piece('crab_claw', 4.4, 35, -0.25, { open: 0.7, scale: 0.75, seed: 2 });
  const dock = B.piece('dock', 0, 37.5, 0, { base: 0, y: 1.3, len: 12, seed: 4, far: true });
  if (dock) { B.anchors.dock = dock.points.end; B.anchors.moor = dock.points.moor; B.anchors.spawn = dock.points.spawn; } else B.anchor('spawn', 0, 39, 1.3);
  B.place('torch', -2.4, 35.2, 0, {}); B.place('torch', 2.4, 35.2, 0, {});
  B.place('rowboat', 9, 41, 2.2, { color: '#7a3a2a', dy: -0.1 });
  // ---- shore, stacks, sparse wind-bent growth
  for (const [x, z, h, sd] of [[-50, -14, 7, 1], [44, -34, 8, 2], [52, 14, 5.5, 3], [-22, -52, 6, 4], [30, 44, 4.5, 5]] as const) B.place('sea_stack', x, z, sd, { h, y: -2.2, far: true, seed: sd, v: sd, tint: 'dark' });
  for (const [x, z, s, v] of [[-40, -30, 0.8, 0], [38, -32, 0.7, 2], [-44, 8, 0.6, 3], [44, 12, 0.6, 1]] as const) B.place('outcrop', x, z, v * 1.6, { scale: s, v, seed: v + 2, tint: 'dark', far: true });
  B.place('reef', -10, 50, 0.4, { scale: 0.45, seed: 6, far: true }); B.place('reef', 40, 30, 1.9, { scale: 0.4, seed: 7, far: true });
  B.place('driftwood', -14, 39, 0.6, { seed: 2 }); B.place('driftwood', 15, 39, -0.8, { seed: 5, scale: 0.8 });
  B.sprinkle('bush', 16, { x0: -45, x1: 45, z0: -40, z1: 36 }, { layer: 'grass', min: 0.5, spacing: 5, far: true, filter: (x, z) => Math.hypot(x / 25, (z + 6) / 21) > 1.12 });
  B.sprinkle('tree', 4, { x0: -40, x1: 40, z0: 0, z1: 34 }, { layer: 'grass', min: 0.6, spacing: 9, h: 5.5, far: true, filter: (x, z) => Math.hypot(x / 25, (z + 6) / 21) > 1.15 && Math.abs(x) > 8 });
  B.scatter('grass', 2600, { layer: 'grass', min: 0.6, filter: (x, z) => Math.hypot(x / 24, (z + 6) / 20) > 1.05, tints: ['#e8e4c8', '#d8d4b0', '#c8c0a0', '#e0d8b8'], opts: { variants: 2 } });
  B.scatter('rock', 70, { layer: 'grass', min: 0.2, s: [0.18, 0.45], filter: (x, z) => Math.hypot(x / 24, (z + 6) / 20) > 1.05, opts: { variants: 6, tint: 'dark' } });
  B.scatter('flowers', 40, { layer: 'grass', min: 0.6, filter: (x, z) => Math.hypot(x / 24, (z + 6) / 20) > 1.1 });
  B.scatter('shell', 30, { layer: 'sand', min: 0.8, maxH: 1.3, minH: 0.2, s: [0.6, 1.2] });
  // ---- gulls riding the updraft over the cliffs and the arena
  gullFlock(B, { x: -10, z: -20, y: 26, r: 30, n: 8, seed: 3 }); gullFlock(B, { x: 20, z: 18, y: 18, r: 18, n: 5, seed: 7 });
  void THREE;
}
