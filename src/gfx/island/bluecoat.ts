// Bluecoat Watch: the Azure Admiralty's fort. A basalt crag ringed by surf; on its levelled top a limewashed curtain
// wall (set pieces fort_wall / fort_gate / fort_tower) round a parade ground: barracks and the commandant's house
// (cottages, stone and lime, Admiralty blue trim), the flagstaff, a powder store, cannon on the walls and at the
// battery by the gate. A switchback road climbs from the jetty, past the checkpoint booth (checkpoint service), to
// the gate. White walls, blue flags, cannons that have never once missed lunch.
import type { IslandBuilder } from './builder';
import { gullFlock } from './life';

const TOP = 7.5;   // the parade ground

export function bluecoatWatch(B: IslandBuilder) {
  const T = B.coast([[-38, -6], [-34, -24], [-20, -36], [0, -40], [20, -36], [35, -22], [40, -2], [36, 16], [24, 28], [14, 34], [6, 30], [-4, 34], [-16, 32], [-30, 22]]);
  B.profile({ beach: 3, beachH: 1.0, height: 4, rise: 7, noise: 1.3, seed: 47, relief: 0.9, dunes: 0.1 });
  T.plateau(0, -8, 24, 23, TOP, { edge: 6, clip: 2.5 });                       // the crag top
  T.flat(0, -8, 38, 36, TOP, { fall: 2 });                                      // parade ground inside the walls
  T.flat(0, 15, 14, 6, TOP - 0.2, { fall: 3, layer: 'path', amt: 0.8 });       // outside the gate
  T.flat(10, 29, 9, 6, 1.4, { fall: 3 });                                        // the landing
  T.path([[10, 31], [14, 26], [20, 22], [12, 19], [2, 17]], 3.0, { layer: 'path' });   // the switchback road up
  B.grass = { pal: 'dune', h: [0.2, 0.42] };
  B.shape({ sand: 'sand', grass: 'meadow', dirt: 'dirt', path: 'pavers', rock: 'rock', sat: 0.8, dry: 0.6, tints: { rock: '#9c968e', path: '#e4dccc', sand: '#ece2cc' } });
  B.seaCliffs({ minTop: 3.5, tint: '#a8a29a' });
  B.cliffRocks({ minSlope: 0.7, spacing: 2.8, s: [1.0, 2.2], tint: '#a8a29a' });

  // ---- the curtain wall: gate south, walls round a 35 x 28 m ward, towers on the north corners
  const S = 10.2, N = -18.6, W = -17.7, E = 17.7;
  const gate = B.piece('fort_gate', 0, S, 0, { base: TOP, open: 0.6, far: true });
  if (gate) { B.anchors.gate = gate.points.gate; B.anchors.gateOutside = gate.points.outside; B.anchors.gateInside = gate.points.inside; B.anchors.gateWalk = gate.points.walk; }
  for (const sd of [-1, 1]) B.piece('fort_wall', sd * 10.7, S, 0, { base: TOP, n: 1, guns: true, seed: 3 + sd, far: true });
  const nw = B.piece('fort_wall', 0, N, Math.PI, { base: TOP, n: 2, guns: true, stairs: true, seed: 7, far: true });
  if (nw) { B.anchors.wallWalk = nw.points.walk_l; }
  B.piece('fort_wall', W, (S + N) / 2, -Math.PI / 2, { base: TOP, n: 2, v: 1, guns: true, seed: 8, far: true });
  B.piece('fort_wall', E, (S + N) / 2, Math.PI / 2, { base: TOP, n: 2, v: 1, guns: true, seed: 9, far: true });
  const tw = B.piece('fort_tower', E - 1, N + 1, Math.PI * 0.75, { base: TOP, seed: 2, far: true });
  if (tw) { B.anchors.tower = tw.points.door; B.anchors.towerRoof = tw.points.roof; }
  B.piece('fort_tower', W + 1, N + 1, -Math.PI * 0.75, { base: TOP, seed: 5, far: true });
  // ---- inside the ward: barracks (two floors), the commandant's house, the powder store, the flagstaff, drill yard
  const BLUE = '#2f4a6a';
  B.place('house', -10.5, -11, Math.PI / 2, { w: 11, d: 5.6, floors: 2, color: '#f2efe8', trim: BLUE, style: 'stone', roof: 'tile', ridge: 'x', against: 1, clutter: 0.4, wealth: 0.9, seed: 801, lit: true, far: true });
  B.place('house', 10.2, -12.5, -Math.PI / 2, { w: 7, d: 6, floors: 2, color: '#f4f0e6', trim: BLUE, roof: 'tile', balcony: true, chimney: true, clutter: 0.3, wealth: 1, seed: 802, lit: true, far: true });
  B.place('house', 11.2, 1.8, -Math.PI / 2, { w: 4.2, d: 4, floors: 1, color: '#e8e4dc', trim: BLUE, style: 'stone', roof: 'flat', clutter: 0.2, wealth: 0.8, seed: 803, far: true });
  B.anchor('barracks', -6.6, -11); B.anchor('commandant', 6.4, -12.5); B.anchor('powder', 8.6, 1.8);
  B.place('flag', 0, -6, 0, { flag: 'flag_admiralty', h: 9 }); B.anchor('parade', 0, -2);
  B.place('training_dummy', -7, 0.5, 0.3, { static: true }); B.place('training_dummy', -4.6, 1.6, -0.2, { static: true }); B.place('target', -9.6, 4.2, 0.6);
  B.place('weapon_rack', -12.6, -1.6, Math.PI / 2); B.place('cannon', 4.4, 3.4, 0.2); B.place('powder_keg', 9, 4.6, 0, { static: true });
  B.place('crate_stack', 13.6, 5.4, 0.2, { seed: 2 }); B.place('barrel', 13.8, -4.6, 0); B.place('barrel', 14.4, -5.4, 0.5); B.place('crate', -13.8, 5.6, 0.4, { v: 1 });
  B.place('bench', -6, -6.4, 0); B.place('table', 4.2, -6.2, 0.2, { v: 0 }); B.place('stool', 5.2, -5.6, 0.6);
  B.place('well', -2.4, -14.2, 0.2);
  // ---- outside: the battery by the gate, the road, the checkpoint at the jetty
  for (const [x, z, r] of [[-9, 15.6, 0.2], [-13, 14.2, 0.5], [9.6, 15.4, -0.2]] as const) B.place('cannon', x, z, r);
  B.place('crate_stack', -5.6, 16.6, 0.3, { seed: 5 }); B.place('lantern', -3.8, 15.2, 0, { post: true, lit: true }); B.place('lantern', 3.8, 15.2, 0, { post: true, lit: true });
  const dock = B.piece('dock', 10, 29.5, 0.05, { base: 0, y: 1.3, len: 12, seed: 3, far: true });
  if (dock) { B.anchors.dock = dock.points.end; B.anchors.moor = dock.points.moor; B.anchors.spawn = dock.points.spawn; } else B.anchor('spawn', 10, 32, 1.3);
  const booth = B.place('guard_booth', 14.6, 25.6, -0.6, { sign: 'sign_checkpoint' });
  B.shop('checkpoint', booth?.points.guard ?? { x: 13, z: 26 }); B.anchor('checkpoint', 13, 26);
  B.place('flag', 6.4, 27.4, 0, { flag: 'flag_admiralty', h: 5 });
  B.place('barrel', 6.2, 25.4, 0); B.place('crate', 7.2, 24.8, 0.4, { v: 0 });
  // ---- rocks, surf, wind-cut scrub (sparse, tidy: the Admiralty cuts the grass)
  for (const [x, z, h, sd] of [[-44, -16, 6, 1], [30, -42, 7, 2], [46, 8, 5, 3], [-34, 30, 4, 4]] as const) B.place('sea_stack', x, z, sd, { h, y: -2.2, far: true, seed: sd, v: sd, tint: 'dark' });
  B.place('reef', -20, 40, 0.4, { scale: 0.4, seed: 2, far: true }); B.place('reef', 42, -26, 1.9, { scale: 0.4, seed: 3, far: true });
  const ward = (x: number, z: number) => !(x > W - 2 && x < E + 2 && z > N - 2 && z < S + 2);
  B.sprinkle('bush', 14, { x0: -36, x1: 38, z0: -38, z1: 30 }, { layer: 'grass', min: 0.5, spacing: 4, far: true, filter: ward });
  B.sprinkle('palm', 5, { x0: -30, x1: 34, z0: 18, z1: 34 }, { layer: 'sand', min: 0.4, spacing: 5, far: true, minH: 0.3 });
  B.scatter('flowers', 30, { layer: 'grass', min: 0.6, filter: ward });
  B.scatter('rock', 40, { layer: 'grass', min: 0.2, s: [0.2, 0.5], filter: ward, opts: { variants: 6, tint: 'dark' } });
  B.scatter('shell', 20, { layer: 'sand', min: 0.8, maxH: 1.3, minH: 0.2, s: [0.6, 1.2] });
  gullFlock(B, { x: 0, z: -6, y: 22, r: 20, n: 6, seed: 4 });
}
