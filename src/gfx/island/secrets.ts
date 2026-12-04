// The two secret islets, built from scanned GLB props only (no kit set pieces).
// Gull Spit: a low crescent sandbar with an X of driftwood over a half-buried chest. Wreckers' Reef: a jagged rock
// islet with a brig heeled over on the reef and her cargo strewn up the beach.
import * as THREE from 'three';
import type { IslandBuilder } from './builder';
import { buildShip } from '../ship';

export function gullSpit(B: IslandBuilder) {
  // a kidney of sand with a shallow bight on the south side (kept convex enough for the ocean's shoreline ellipse)
  const T = B.coast([[-19, -3], [-15, -10], [-6, -14], [6, -14], [15, -9], [19, 0], [16, 8], [8, 12], [1, 10], [-6, 7], [-13, 6], [-18, 2]]);
  B.profile({ beach: 8, beachH: 0.9, height: 1.8, rise: 8, noise: 0.6, seed: 3 });
  T.raise(9, -7, 6, 0.6); T.raise(-9, -6, 5, 0.4);
  B.shape({ sand: 'sand', grass: 'sand', path: 'sand', rock: 'rock', tints: { rock: '#d8d0c4' } });
  // the X, the chest under it, the spade that someone left
  const X = { x: 8.5, z: -6.5 };
  B.place('log', X.x, X.z, Math.PI / 4, { scale: 0.75, dy: -0.05 }); B.place('log', X.x, X.z, -Math.PI / 4, { scale: 0.75, dy: 0.04 });
  B.place('chest', X.x + 0.4, X.z + 1.6, 0.5, { dy: -0.32, static: true });
  B.place('spade', X.x - 1.4, X.z + 1.3, 0.8, { dy: -0.2 });
  B.anchor('dig', X.x, X.z);
  // landing beach on the north-east arm, flotsam on the tideline
  B.anchor('spawn', 13, 6); B.anchors.dock = new THREE.Vector3(17, 0, 11);
  B.place('driftwood', 3, -12, 0.4, { seed: 1, scale: 0.8 }); B.place('driftwood', -13, -6, 2.1, { seed: 3 }); B.place('driftwood', 15, -3, -0.9, { seed: 2, scale: 0.7 }); B.place('driftwood', -4, 6, 1.4, { seed: 4, scale: 0.6 });
  B.place('barrel', -6, -9, 0.3, { dy: -0.12, static: true }); B.place('crate', 12.5, 7.5, 0.9, { v: 0, dy: -0.06 }); B.place('lifebuoy', -10, 3, 1.2, { dy: -0.3 });
  // the gulls' rock at the east tip, wave-cut shelves in the shallows
  B.place('sea_stack', 24, -3, 4, { h: 4.5, y: -1.6, far: true, seed: 4, v: 2, tint: 'sand' });
  B.place('outcrop', 20, -9, 1.2, { scale: 0.45, v: 1, seed: 1, tint: 'sand', far: true });
  B.place('reef', -22, -10, 0.6, { scale: 0.45, seed: 2, far: true }); B.place('reef', 2, -20, 2.4, { scale: 0.4, seed: 5, far: true });
  B.place('pebbles', -2, -10, 0.2, { scale: 0.7, seed: 1 }); B.place('pebbles', 16, 4, 1.9, { scale: 0.6, seed: 2 });
  B.scatter('shell', 60, { layer: 'sand', min: 0.6, maxH: 1.0, minH: 0.15, s: [0.6, 1.3] });
  B.scatter('rock', 24, { layer: 'sand', min: 0.4, s: [0.12, 0.28], opts: { variants: 6, tint: 'sand' } });
}

export function wreckReef(B: IslandBuilder) {
  const T = B.coast([[-28, 2], [-24, -14], [-12, -25], [4, -27], [18, -20], [27, -6], [26, 9], [17, 20], [4, 25], [-9, 22], [-20, 15]]);
  B.profile({ beach: 5, beachH: 1.0, height: 3.5, rise: 9, noise: 1.3, seed: 21 });
  T.plateau(-6, -8, 14, 10, 6.5, { edge: 6, clip: 1.5 });   // the wreckers' lookout ridge
  T.raise(12, -10, 7, 2.5); T.raise(-16, 6, 6, 1.5);
  T.flat(4, 15, 10, 6, 1.2, { fall: 4 });                     // the cargo beach (south)
  T.path([[4, 17], [0, 9], [-4, 1], [-6, -4]], 1.3);
  B.shape({ sand: 'sand', grass: 'rockMoss', path: 'path', rock: 'rock', tints: { rock: '#c8c4bc' } });
  // the wreck: a brig driven onto the north reef, heeled 22 degrees, flooded to the gunwale, sails gone
  const wreck = buildShip('brig', { detail: B.far ? 'far' : 'near' }); wreck.setDamage(1);
  wreck.group.getObjectByName('sails')?.removeFromParent();
  wreck.group.position.set(6, -1.05, -31); wreck.group.rotation.set(0.08, 2.6, 0.38, 'YXZ');
  wreck.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  wreck.group.userData.dispose = () => wreck.dispose();
  if (!B.dry) { B.extras.add(wreck.group); B.colliders.push({ type: 'box', w: wreck.beam * 0.9, d: wreck.length * 0.85, h: 4, x: 6, z: -31, rot: 2.6, prop: 'wreck' }); }
  B.anchor('wreck', 4, -24);
  // the second ship to die here: her snapped mast, fallen yard and torn sail on the west beach (set piece), ribs in the sand
  const wm = B.piece('wreck_mast', -15.5, 11.5, -0.75, { dy: -0.25, far: true });
  if (wm) { B.anchors.mast = wm.points.spawn; B.anchors.salvage = wm.points.loot; }
  // her cargo, washed up the south beach
  B.anchor('spawn', 3, 19); B.anchors.dock = new THREE.Vector3(4, 0, 27);
  B.place('cannon', -2.5, 13.5, 2.2, { dy: -0.12 }); B.place('cannonball_pile', -1, 12, 0.4);
  B.place('barrel', 7, 13, 0); B.place('barrel', 8, 14, 1.4); B.place('barrel', 10.5, 16.5, 0.6, { dy: -0.2, static: true });
  B.place('crate', 5.5, 11.5, 0.4, { v: 1 }); B.place('crate', 12, 13, 1.1, { v: 0 }); B.place('chest', 0.5, 15.5, -0.3, { anchor: 'loot' });
  B.place('anchor', 15, 15, 1.1, { lean: 0.5, dy: -0.25 });
  B.place('driftwood', -8, 15, 0.5, { seed: 3 }); B.place('driftwood', 14, 18, -1.2, { seed: 1, scale: 0.8 });
  B.place('campfire', 2, 8, 0); B.place('log', 0, 6.6, 0.3); // the wreckers' fire
  // the reef: scanned outcrops, shelves, stacks
  for (const [x, z, s, v] of [[-22, -15, 0.8, 0], [20, -17, 0.7, 2], [25, 4, 0.6, 3], [-25, 6, 0.6, 1], [-10, -24, 0.7, 2]] as const) B.place('outcrop', x, z, v * 1.7, { scale: s, v, seed: v + 3, tint: 'dark', far: true });
  for (const [x, z, r] of [[-6, -34, 0.5], [16, -32, 2.0], [-18, -26, 1.1], [26, -18, 2.8], [30, 14, 0.4]] as const) B.place('reef', x, z, r, { scale: 0.55, seed: Math.round(r * 10), far: true });
  for (const [x, z, h, s] of [[-30, -12, 7, 1], [31, -10, 5, 2], [-26, 20, 4.5, 3]] as const) B.place('sea_stack', x, z, s, { h, y: -2, far: true, seed: s, v: s, tint: 'dark' });
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2 + B.r() * 0.3; const r = 25 + B.r() * 4; const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.95; if (z > 18 && Math.abs(x - 4) < 9) continue; B.place('rock', x, z, B.r() * 6, { v: Math.floor(B.r() * 6), scale: 0.7 + B.r() * 1.1, tint: 'dark', dy: -0.3, seed: i }); }
  B.place('pebbles', 8, 20, 0.5, { scale: 0.8, seed: 4 });
  for (const [x, z, h, sd] of [[-9, -12, 4.5, 11], [-3, -14, 3.2, 12], [6, -15, 3.8, 13]] as const) B.place('sea_stack', x, z, sd, { h, dy: -0.9, far: true, seed: sd, v: sd, tint: 'dark' }); // weathered tors on the ridge
  for (const [x, z, s, v] of [[-15, 1, 0.55, 2], [9, -4, 0.5, 3], [-2, -16, 0.6, 0]] as const) B.place('outcrop', x, z, v * 2.1, { scale: s, v, seed: v + 7, tint: 'dark', far: true });
  B.scatter('rock', 60, { layer: 'grass', min: 0.2, s: [0.15, 0.4], opts: { variants: 6, tint: 'dark' } });
  B.scatter('shell', 30, { layer: 'sand', min: 0.8, maxH: 1.4, minH: 0.2, s: [0.6, 1.2] });
}
