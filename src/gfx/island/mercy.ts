// Mercy Rock: the tutorial island. A green thumb of rock: sheltered cove + pier (south), Grandpa Wake's shack and
// turnip garden on the lower terrace, a tutorial clearing (dummies, target, a powder keg) to the east, a switchback
// up the cliff meadow to the lighthouse and the Lighthouse Shrine on the northern knoll above the sea cliffs.
import type { IslandBuilder } from './builder';

export function mercyRock(B: IslandBuilder) {
  const T = B.coast([[-52, 2], [-50, -18], [-40, -38], [-16, -51], [8, -51], [31, -42], [47, -23], [54, 0], [48, 20], [35, 33], [22, 39], [13, 33], [6, 28], [-5, 28], [-13, 34], [-26, 40], [-41, 30], [-50, 17]]);
  B.profile({ beach: 6, beachH: 1.3, height: 4.3, rise: 13, noise: 1.1, seed: 11, relief: 0.7, dunes: 0.65 });
  T.plateau(-4, -30, 40, 21, 11, { edge: 10, clip: 2.5 });                 // the cliff meadow (sheer to the north sea)
  T.plateau(-5, -39, 16, 9, 13, { edge: 5, clip: 2.5 });                   // lighthouse knoll
  T.plateau(25, 0, 11, 9, 5.2, { edge: 4.5 });                             // the clearing's rise (a rocky bank)
  T.plateau(41, -13, 7, 5, 6.2, { edge: 3, clip: 2, rot: 0.5 });           // a basalt shelf over the east shore
  T.plateau(-41, -22, 6, 4, 7, { edge: 3, clip: 2, rot: -0.4 });           // and its twin on the west
  T.raise(-36, -8, 14, 2.5); T.raise(36, -20, 12, 3);
  T.flat(-14, 9, 10, 9, 4.0, { fall: 4 });                                  // shack terrace
  T.flat(-25.5, 4, 7, 6, 4.1, { fall: 3 });                                 // garden
  T.flat(25, 0, 13, 11, 5.2, { fall: 4, layer: 'path', amt: 0.6 });        // tutorial clearing (trodden)
  T.flat(-5, -33, 8, 7, 13, { fall: 4 });                                    // shrine yard
  T.path([[0, 27], [-1, 21], [-6, 15], [-11, 13]], 2.4);
  T.path([[-1, 21], [6, 14], [13, 7], [19, 3]], 2.2);
  T.path([[6, 14], [9, 4], [5, -6], [-1, -12], [-7, -19], [-6, -26], [-5, -30]], 2.2);
  T.path([[-11, 13], [-19, 9], [-23, 6]], 1.6);
  B.shape({ sand: 'sand', grass: 'meadow', dirt: 'jungle', path: 'dirt', rock: 'rock', sat: 0.86, dry: 0.3, tints: { rock: '#c4c0b8', path: '#d2c9bc' } });
  B.seaCliffs({ minTop: 4.5 });                                                     // the north face + shelves: scanned sea cliffs
  B.cliffRocks({ minSlope: 0.7, spacing: 3.0, s: [1.0, 2.4], tint: '#d0ccc4' });   // banks and shelves are scanned rock

  // ---- cove + pier (set piece: CC0 pier modules on barnacled piles, deck 1.3 m over the sea; it brings its own cargo)
  const dock = B.piece('dock', 0, 22, 0, { base: 0, y: 1.3, len: 21, far: true });
  if (dock) { B.anchors.dock = dock.points.end; B.anchors.moor = dock.points.moor; B.anchors.spawn = dock.points.spawn; }
  else B.anchor('spawn', 0, 23.5, 1.3);
  B.place('anchor', 3.2, 21, 0.5, { lean: 0.35, dy: -0.15 });
  B.place('rowboat', 10, 28.5, 2.4, { color: '#4a8a6a', dy: -0.12 });
  B.place('driftwood', -9, 30, 0.7); B.place('driftwood', 16, 31, -0.4);
  // ---- Grandpa's shack + garden
  const hut = B.piece('hut', -14, 8.5, 0.12, { far: true });   // set piece: fisher's hut on stilts, porch + steps to the south
  if (hut) { B.anchors.shack = hut.points.door; B.anchors.porch = hut.points.porch; B.anchors.grandpa = B.local(hut, 0.9, 2.55, 1.25); B.anchors.shackSteps = hut.points.spawn; }
  B.place('laundry', -21.5, 14.5, 0.35, { len: 5.5 });
  B.place('net', -5.5, 5, -0.55);
  B.place('barrel', -7.5, 10.5, 0, {}); B.place('bucket', -8.2, 12, 0);
  B.place('turnip_patch', -25.5, 4, 0.08, { w: 5, d: 4 });
  B.place('fence', -25.5, 1.3, 0.08, { len: 6.2, v: 2 }); B.place('fence', -28.8, 4.2, Math.PI / 2 + 0.08, { len: 5.6, v: 2 }); B.place('fence', -25.6, 6.9, 0.08, { len: 6.2, v: 2 });
  B.place('training_dummy', -27.8, 5.2, 0.4, { static: true, scale: 0.85 });   // the scarecrow
  B.anchor('garden', -22, 4.5);
  for (const [x, z, n] of [[-19, 12.5, 10], [-8.5, 4.6, 8], [-21.5, 0.5, 8], [-29.6, 7.8, 7]] as const) B.flowerPatch(x, z, 1.2, n);
  B.place('well', -19.5, -1.5, 0.4);
  B.place('stool', -10.5, 14.2, 0); B.place('stool', -11.3, 15, 0.6);
  // ---- tutorial clearing
  B.place('training_dummy', 22, -3, -0.4); B.place('training_dummy', 27.5, -1, 0.3); B.place('target', 30, -5.5, -0.7);
  B.place('powder_keg', 19.5, 3.5, 0, { anchor: 'powderKeg' });
  B.place('crate', 30.5, 3.8, 0.2); B.place('barrel', 31.6, 2.2, 0); B.place('crate', 29.6, 5.2, -0.4, { v: 0 });
  B.place('campfire', 23.5, 5.5, 0); B.place('log', 21, 8, 0.35); B.place('log', 26.5, 8.6, -0.5);
  B.place('weapon_rack', 18.5, -4.5, 0.9);
  B.anchor('clearing', 24.5, 0);
  B.place('signpost', 5.5, 15.5, 0.2, { dirs: [0.9, 2.6, -1.3] });
  // ---- the light + the shrine
  const lh = B.piece('lighthouse', -5, -41.5, 0.3, { h: 15, far: true });   // set piece: rubble tower, gallery, beam at night
  if (lh) { B.anchors.lighthouse = lh.points.door; B.anchors.gallery = lh.points.gallery; }
  const sh = B.place('shrine', -5, -32.5, 0, { v: 0, far: true });
  if (sh) B.anchors.shrine = sh.points.use;
  B.place('bench', -11.5, -31, 0.9); B.place('flag', 1.5, -36.5, 0, { flag: 'flag_biscuit', h: 5 });
  B.anchor('meadow', 12, -24);
  // the keeper's clutter round the tower foot (oil, rope, a spare lens crate, a mended net) and a garden gone wild:
  // hibiscus / bougainvillea hedges hugging the knoll, ferns in the rock cracks, drifts of flowers on the yard
  B.place('crate', 0.6, -40.2, 0.4, { v: 1 }); B.place('barrel', 1.4, -41.6, 0); B.place('barrel', 0.9, -42.6, 0.7);
  B.place('rope_coil', -10.4, -39.4, 0.3); B.place('net', -11.8, -42.8, 1.2); B.place('lantern', -1.2, -37.6, 0.4, {}); B.place('bucket', -9.4, -37.6, 0.2);
  for (let i = 0; i < 14; i++) { const a = 0.5 + (i / 14) * Math.PI * 2, r = 8.6 + (i % 3) * 1.4; const x = -5 + Math.cos(a) * r * 1.4, z = -40 + Math.sin(a) * r * 0.75; if (Math.abs(x + 5) < 4 && z > -36) continue; B.place('bush', x, z, a, { r: 0.8 + (i % 3) * 0.25, seed: 900 + i, far: i % 2 === 0 }); }
  for (const [x, z, n] of [[-12, -35, 18], [2, -33.5, 16], [-9, -45, 12], [5, -44, 12], [-16, -40, 14], [-1, -29, 10]] as const) B.flowerPatch(x, z, 1.8, n);
  B.scatter('fern', 60, { area: { x: -5, z: -40, r: 15 }, min: 0.2, s: [0.8, 1.4], pad: 0.4, opts: { variants: 4 } });
  // ---- shoreline rocks / sea stacks
  const stacks: [number, number, number, number][] = [[-30, -48, 2.2, 1], [14, -56, 1.6, 2], [41, -36, 1.8, 3], [-52, -14, 1.4, 4], [57, 8, 1.2, 5], [-44, 34, 1.1, 6], [30, 44, 0.9, 7]];
  for (const [x, z, s, seed] of stacks) B.place('sea_stack', x, z, seed, { h: 6 + s * 3.5, y: -2.2, far: true, seed, v: seed, tint: 'grey' });
  for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2 + B.r() * 0.3; const r = 48 + B.r() * 6; const x = Math.cos(a) * r * 1.02, z = Math.sin(a) * r * 0.9; if (z > 24 && Math.abs(x) < 14) continue; const sc = 0.8 + B.r() * 1.2; B.place('rock', x, z, B.r() * 6, { v: Math.floor(B.r() * 6), scale: sc, tint: 'grey', dy: -0.3, seed: i, far: sc > 1.4 }); }
  // scanned outcrops at the foot of the north cliffs, wave-cut shelves in the shallows, pebble patches on the beaches
  for (const [x, z, s, v] of [[-38, -40, 0.9, 0], [24, -47, 0.8, 2], [47, -14, 0.7, 3], [-50, -2, 0.7, 1]] as const) B.place('outcrop', x, z, v * 1.3, { scale: s, v, seed: v, tint: 'grey', far: true });
  B.place('reef', -24, -58, 0.4, { scale: 0.55, seed: 1, far: true }); B.place('reef', 48, -40, 2.2, { scale: 0.5, seed: 2, far: true });
  B.place('pebbles', -12, 36, 0.3, { scale: 0.8, seed: 1 }); B.place('pebbles', 33, 26, 1.7, { scale: 0.7, seed: 2 }); B.place('pebbles', -40, 22, 2.6, { scale: 0.6, seed: 3 });
  // ---- vegetation
  B.sprinkle('palm', 6, { x: 0, z: 29, r: 17 }, { layer: 'sand', min: 0.5, spacing: 4.5, far: true, minH: 0.3 });
  B.sprinkle('palm', 6, { x0: 25, x1: 50, z0: 5, z1: 35 }, { layer: 'sand', min: 0.4, spacing: 5, far: true, minH: 0.3 });
  B.sprinkle('palm', 3, { x0: -50, x1: -30, z0: 10, z1: 36 }, { layer: 'sand', min: 0.4, spacing: 5, far: true, minH: 0.3 });
  // copses of broadleaf trees on the flanks (undergrowth clumps at their feet), bush belts along the dunes and banks
  const copses: [number, number, number][] = [[-24, 15, 3], [14, -30, 2], [-36, -6, 3], [38, -24, 3], [-19, -21, 2], [21, -15, 1], [-31, 24, 2], [33, 18, 2], [-44, 8, 2], [8, -44, 1], [44, 4, 1]];
  copses.forEach(([cx, cz, n], ci) => { for (let i = 0; i < n; i++) { const a = ci * 2.1 + i * 2.4, d = i ? 4.5 + i : 0; const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (B.T.weight('path', x, z) > 0.2 || B.blocked(x, z, 1.5)) continue;
    B.place('tree', x, z, a, { h: 6.5 + ((ci * 7 + i * 3) % 5) * 0.7, v: (ci + i) % 2, far: true, seed: ci * 31 + i });
    B.place('bush', x + Math.cos(a + 1.3) * 2.6, z + Math.sin(a + 1.3) * 2.6, a, { r: 1 + (i % 2) * 0.3, seed: ci * 13 + i, far: true }); } });
  B.sprinkle('bush', 26, { x0: -48, x1: 48, z0: -45, z1: 24 }, { layer: 'grass', min: 0.6, spacing: 4.5, far: true });
  B.sprinkle('bush', 10, { x0: -40, x1: 40, z0: -45, z1: -20 }, { layer: 'grass', min: 0.6, spacing: 4.5, far: true });
  B.sprinkle('bush', 12, { x0: -50, x1: 50, z0: 4, z1: 36 }, { layer: 'sand', min: 0.15, minH: 1.0, spacing: 5, far: true });   // where the dunes meet the meadow
  B.scatter('grass', 5200, { layer: 'grass', min: 0.6, tints: ['#ffffff', '#e6e8cc', '#d4d8b4', '#ece4c4', '#c8c8a8'], opts: { variants: 2 } });
  B.scatter('flowers', 150, { layer: 'grass', min: 0.7, area: { x0: -40, x1: 40, z0: -46, z1: -10 }, opts: { variants: 6 } });
  B.scatter('flowers', 40, { layer: 'grass', min: 0.7, opts: { variants: 6 } });
  B.scatter('fern', 160, { layer: 'grass', min: 0.6, s: [0.7, 1.3], opts: { variants: 4 } });
  B.scatter('shell', 40, { layer: 'sand', min: 0.8, maxH: 1.4, minH: 0.2, s: [0.6, 1.2] });
  B.scatter('rock', 34, { layer: 'grass', min: 0.3, s: [0.18, 0.36], opts: { variants: 6, tint: 'grey' } });
}
