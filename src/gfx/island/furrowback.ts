// Furrowback Key: a jungle island on the back of something enormous and asleep. A long humped island whose spine is a
// ridge of moss-grown dorsal plates (rock fins in a line, tallest over the "shoulders"); parallel furrows run down its
// flanks like ribs under a blanket. Open meadows on the flanks (the animals graze there), fruit groves, tide pools on
// the rocky west tail, dens under the plates, a beast-tamer's camp by the jetty (the taming service), and a clear
// arena-meadow round the spawn (12 m radius, nothing in it) for the first meeting with the locals.
import type { IslandBuilder } from './builder';
import { gullFlock } from './life';

export function furrowback(B: IslandBuilder) {
  const T = B.coast([[-74, 2], [-68, -14], [-52, -26], [-30, -36], [-4, -42], [22, -40], [44, -32], [62, -20], [74, -4], [72, 12], [60, 26], [40, 34], [22, 36], [14, 30], [4, 34], [-12, 38], [-34, 34], [-54, 26], [-68, 16]]);
  B.profile({ beach: 6, beachH: 1.2, height: 4, rise: 16, noise: 1.0, seed: 37, relief: 0.8, dunes: 0.5 });
  // the back: a long hump along x, two shoulders, the furrows (low ridges) running down the flanks
  const spine = (x: number) => -4 + Math.sin(x * 0.04) * 3;
  T.raise(-22, spine(-22), 26, 9.5); T.raise(18, spine(18), 30, 12); T.raise(50, spine(50), 16, 5.5);
  for (let x = -48; x <= 56; x += 9) for (const sd of [-1, 1]) T.raise(x + sd * 2, spine(x) + sd * 15, 6.5, 1.4);
  T.dig(-60, 6, 7, 1.6, 5, 0.3); T.dig(-52, -12, 5, 1.4, 3, 1.1); T.dig(-64, -4, 3.5, 1.2);     // tide pools on the west tail
  T.flat(10, 18, 26, 18, null, { fall: 6 });                                 // the spawn meadow (levelled, open)
  T.flat(30, 27, 9, 6, 1.5, { fall: 3 });                                    // the landing
  T.flat(-12, 20, 12, 9, null, { fall: 4, layer: 'path', amt: 0.5 });        // the tamer's camp
  T.path([[30, 31], [22, 24], [12, 20], [0, 21], [-10, 20]], 2.4, { layer: 'path' });
  T.path([[12, 20], [16, 8], [20, -4], [26, -18], [34, -26]], 1.6, { layer: 'dirt' });
  T.path([[-10, 20], [-26, 14], [-42, 8], [-56, 4]], 1.6, { layer: 'dirt' });
  B.grass = { pal: 'tropic', h: [0.32, 0.66] };
  B.shape({ sand: 'sand', grass: 'meadow', dirt: 'jungle', path: 'dirt', rock: 'rockMoss', sat: 0.92, dry: 0.25, tints: { rock: '#aeb8a0', sand: '#f6ead0' } });
  B.cliffRocks({ minSlope: 0.75, spacing: 3.2, s: [0.9, 2.0], tint: '#b0b8a0' });

  // ---- jetty + the tamer's camp (taming service): tent, cages, troughs, hay, a fenced pen, the camp fire
  const dock = B.piece('dock', 30, 29, -0.12, { base: 0, y: 1.3, len: 12, seed: 6, far: true });
  if (dock) { B.anchors.dock = dock.points.end; B.anchors.moor = dock.points.moor; } else B.anchor('dock', 30, 33, 1.3);
  B.anchor('spawn', 10, 18);
  const tent = B.place('tent', -14, 16.5, 0.25, { w: 3.6, d: 4.2, color: '#9a6a3a', seed: 8 });
  const stall = B.place('market_stall', -8.2, 23.4, -0.25, { w: 2.6, service: 'taming', sign: 'sign_taming', awning: 'awningGreen', seed: 12 });
  if (stall) { B.shop('taming', stall.points.shop); B.anchors.tamer = stall.points.shop.clone(); } else if (tent) B.shop('taming', { x: -14, z: 19 });
  B.place('cage', -18.6, 21.4, 0.3, { scale: 1.2 }); B.place('cage', -17.2, 23.6, -0.2, { scale: 0.9 });
  B.place('trough', -5.2, 15.2, 0.4); B.place('hay_bale', -6.4, 17.8, 0.2); B.place('hay_bale', -5.6, 18.6, 1.4);
  B.place('fence', -2.6, 13.2, 0.4, { len: 7, v: 1 }); B.place('fence', -6.4, 10.4, 0.4 + Math.PI / 2, { len: 5, v: 1 });
  B.place('campfire', -10.2, 18.6, 0); B.place('log', -12.2, 20.6, 0.3); B.place('log', -8.6, 16.6, -0.6);
  B.place('crate', -16.8, 13.8, 0.2, { v: 1 }); B.place('sack', -15.6, 13.2, 0.8); B.place('barrel', -18.2, 15.2, 0);
  B.place('rope_coil', 25.6, 27.2, 0); B.place('rowboat', 40, 36, 2.2, { color: '#6a5a3a', dy: -0.12 });
  B.anchor('camp', -11, 19);
  // ---- the dorsal plates along the spine (moss-grown fins), dens tucked under the biggest
  const plates: [number, number, number][] = [[-46, 3.6, 0], [-36, 5, 1], [-26, 6.8, 2], [-17, 7.4, 3], [-7, 6, 4], [4, 7.6, 5], [14, 9.2, 6], [24, 9.8, 7], [34, 8, 8], [44, 6, 9], [54, 4.6, 10]];
  for (const [x, h, i] of plates) {
    const z = spine(x) + (i % 2 ? 0.8 : -0.8);
    B.place('sea_stack', x, z, 1.57 + (i % 3) * 0.15, { h: h * 1.45, y: B.heightAt(x, z) - 1.2, seed: 20 + i, v: i, tint: 'moss', far: true });
  }
  const dens: [number, number, number][] = [[-26, -3, 0], [24, 5, 1], [44, -12, 2]];
  dens.forEach(([x, z, i]) => { B.place('outcrop', x, z, i * 2.1, { scale: 0.55, v: i, seed: 30 + i, tint: 'dark', far: true }); B.anchor('den' + i, x + 3, z + 3); });
  // ---- meadows (open, flower drifts), fruit groves, the jungle belt on the north flank
  B.anchor('meadowN', 20, -18); B.anchor('meadowW', -32, 16); B.anchor('tidepools', -58, 2); B.anchor('grove', 46, 14);
  const clear = (x: number, z: number) => Math.hypot(x - 10, z - 18) > 12.5;
  const camp = (x: number, z: number) => Math.hypot(x + 11, z - 19) > 9;
  for (const [x, z, n] of [[46, 14, 6], [-30, -20, 5], [-44, 18, 4], [56, -6, 4]] as const) for (let i = 0; i < n; i++) {
    const a = i * 2.4 + x, d = i ? 4 + i * 0.8 : 0; const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (!clear(px, pz) || !camp(px, pz)) continue;
    B.place('tree', px, pz, a, { h: 6 + (i % 3) * 0.8, v: i % 2, far: true, seed: Math.round(x * 7 + i) });
  }
  B.sprinkle('palm', 12, { x0: -70, x1: 72, z0: 18, z1: 38 }, { layer: 'sand', min: 0.4, spacing: 5, far: true, minH: 0.3, filter: (x, z) => clear(x, z) && camp(x, z) });
  B.sprinkle('palm', 8, { x0: -70, x1: 72, z0: -42, z1: -24 }, { layer: 'sand', min: 0.4, spacing: 5, far: true, minH: 0.3 });
  B.sprinkle('tree', 26, { x0: -60, x1: 66, z0: -36, z1: -10 }, { layer: 'grass', min: 0.5, spacing: 6, h: 8, far: true, filter: (x, z) => clear(x, z) });
  B.sprinkle('bush', 50, { x0: -66, x1: 70, z0: -38, z1: 34 }, { layer: 'grass', min: 0.45, spacing: 3.6, far: true, filter: (x, z) => clear(x, z) && camp(x, z) });
  B.scatter('fern', 260, { layer: 'grass', min: 0.5, s: [0.7, 1.3], filter: (x, z) => clear(x, z) && z < 10, opts: { variants: 4 } });
  B.scatter('flowers', 180, { layer: 'grass', min: 0.55, filter: (x, z) => Math.hypot(x - 10, z - 18) > 6 });
  for (const [x, z] of [[20, -18], [-32, 16], [36, 2], [-4, -24], [52, 20]] as const) B.flowerPatch(x, z, 2.6, 26);
  B.scatter('grass', 700, { layer: 'grass', min: 0.6 });
  // tide pools: reeds and weed at the rims, rock rubble, shells
  B.reedBed([[-66, 2], [-62, 10], [-55, 10]], 1.4, 2.6);
  B.scatter('rock', 50, { area: { x: -58, z: 0, r: 16 }, min: 0.2, s: [0.25, 0.7], opts: { variants: 6, tint: 'dark' } });
  B.scatter('rock', 40, { layer: 'grass', min: 0.3, s: [0.18, 0.4], filter: clear, opts: { variants: 6, tint: 'grey' } });
  B.scatter('shell', 50, { layer: 'sand', min: 0.8, maxH: 1.3, minH: 0.2, s: [0.6, 1.2] });
  B.place('driftwood', -40, 34, 0.4, { seed: 3 }); B.place('driftwood', 62, 22, -0.6, { seed: 6 }); B.place('driftwood', -64, -12, 1.2, { seed: 9 });
  for (const [x, z, s, v] of [[-72, -10, 0.6, 0], [70, -16, 0.7, 2], [-20, -44, 0.6, 3]] as const) B.place('outcrop', x, z, v * 1.6, { scale: s, v, seed: v + 5, tint: 'dark', far: true });
  B.place('reef', -78, 14, 0.4, { scale: 0.5, seed: 8, far: true }); B.place('reef', 10, -50, 1.9, { scale: 0.45, seed: 9, far: true });
  gullFlock(B, { x: 10, z: 0, y: 24, r: 30, n: 7, seed: 9 });
}
