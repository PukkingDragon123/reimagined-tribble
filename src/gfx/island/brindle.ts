// Port Brindle: a rowdy port built inside the ribcage of a sea-giant who died laughing; the ribs hold up the laundry
// lines. The giant lies on its back with its head to the north: six pairs of 24 m ribs arch over the main street
// (a cobbled nave from the quay to the skull hill), timber lookouts lashed to the ribs and joined by rope bridges,
// laundry strung from rib to rib across the street. The half-buried skull glares down the street from its hill (the
// black market hides under its jaw); the tail's vertebrae run out into the sea as the harbour's breakwater. Quay +
// three piers at the bay head (south), warehouses and the Harbour Shrine on the east arm, the shipwright's slip and
// the animal pens to the west, the training yard to the north-east.
import * as THREE from 'three';
import type { IslandBuilder, IslandPiece } from './builder';
import type { TexKey } from '../tex';
import { buildShip } from '../ship';

const TOWN = 3.0;                     // town floor (m above the sea): the nave, the square, the quay
const RIB_X = 19;                     // rib bases either side of the street
const RIB_Z = [30, 18, 6, -6, -18, -30];

export function portBrindle(B: IslandBuilder) {
  const T = B.coast([
    [-92, 6], [-88, -30], [-72, -58], [-44, -82], [-8, -90], [30, -86], [62, -66], [84, -38], [93, -2], [88, 30],
    [74, 56], [58, 74], [44, 84], [33, 72], [27, 59], [15, 51], [0, 49], [-15, 51], [-27, 59], [-33, 72],
    [-46, 84], [-64, 74], [-80, 52], [-90, 30],
  ]);
  B.profile({ beach: 6, beachH: 1.2, height: 4.5, rise: 16, noise: 1.0, seed: 41, relief: 0.55, dunes: 0.35 });
  T.plateau(0, -68, 34, 16, 10, { edge: 14 });                               // the skull hill
  T.plateau(-58, -38, 22, 20, 8.5, { edge: 12, clip: 2.5 });                 // west heights (sea cliffs to the north-west)
  T.plateau(58, -34, 20, 18, 8, { edge: 12, clip: 2.5 });                    // east heights
  T.plateau(-24, -80, 18, 8, 7.5, { edge: 8, clip: 2.5 }); T.plateau(26, -80, 18, 8, 7.5, { edge: 8, clip: 2.5 });
  T.raise(-62, 18, 18, 1.6); T.raise(62, 12, 16, 2.0);
  // the town floor: one level under the ribs (the rope bridges need level platforms), the quay apron at the bay head
  T.flat(0, 5, 52, 82, TOWN, { fall: 9 });
  T.flat(0, 45.5, 44, 5, TOWN, { fall: 3 });
  T.flat(37, 38, 22, 18, TOWN + 0.2, { fall: 6 });                           // warehouse yard (east)
  T.flat(-37, 44, 18, 14, TOWN - 0.4, { fall: 6 });                          // shipwright's yard (west)
  T.flat(-46, 8, 24, 22, null, { fall: 6 });                                 // animal pens
  T.flat(44, -2, 22, 18, null, { fall: 6, layer: 'path', amt: 0.55 });       // training yard (trodden)
  T.flat(-9, -48, 10, 7, null, { fall: 3 });                                 // black market ledge under the skull's jaw
  T.flat(58, 60, 9, 8, null, { fall: 4 });                                   // Harbour Shrine knoll
  // streets: the cobbled nave (main street) and square, lanes out to the quarters; dirt trails beyond the town
  T.path([[1, 47], [0, 30], [0, 0], [0, -26], [0, -36]], 12, { flatten: 0.4 });
  T.flat(2, 2, 22, 15, TOWN, { fall: 2, layer: 'path', amt: 1 });           // the market square
  T.path([[-7, 40], [-22, 42], [-34, 44]], 4.5, { flatten: 0.6 });           // to the shipwright
  T.path([[7, 40], [22, 40], [34, 40]], 5, { flatten: 0.6 });                // to the warehouses
  T.path([[-7, 9], [-24, 10], [-38, 8]], 3.5, { flatten: 0.6 });             // to the pens
  T.path([[7, -14], [24, -10], [38, -4]], 3.5, { flatten: 0.6 });            // to the training yard
  T.path([[0, -36], [-5, -41], [-6, -45], [-2, -49], [2, -52]], 3.2, { layer: 'dirt' }); // up the skull hill
  T.path([[34, 40], [46, 48], [54, 56], [58, 60]], 2.6, { layer: 'dirt' });  // shrine walk
  T.path([[-38, 8], [-56, 0], [-62, -24]], 2.2, { layer: 'dirt' });
  T.path([[44, -2], [54, -18], [58, -32]], 2.2, { layer: 'dirt' });
  B.shape({ sand: 'sand', grass: 'meadow', dirt: 'dirt', path: 'cobble', rock: 'rock', sat: 0.84, dry: 0.45, tints: { rock: '#c8c2b6', path: '#e4dccc' } });
  B.seaCliffs({ minTop: 4.5 });
  const notTown = (x: number, z: number) => !(Math.abs(x) < 30 && z > -40 && z < 50);
  B.cliffRocks({ minSlope: 0.75, spacing: 3.2, s: [1.0, 2.2], tint: '#d0c8bc', area: { x0: -95, x1: 95, z0: -95, z1: -38 } });
  B.cliffRocks({ minSlope: 0.85, spacing: 3.6, s: [0.9, 1.8], tint: '#d0c8bc', area: { x0: -95, x1: -30, z0: -38, z1: 95 } });
  B.cliffRocks({ minSlope: 0.85, spacing: 3.6, s: [0.9, 1.8], tint: '#d0c8bc', area: { x0: 30, x1: 95, z0: -38, z1: 95 } });

  // ================================================================ the harbour: quay wharf, three piers
  B.wharf([[-27, 57], [-17, 51.2], [0, 49.6], [17, 51.2], [27, 57]], { y: TOWN, far: true });
  const main = B.piece('dock', 2, 50.5, 0, { base: 0, y: TOWN, len: 24, far: true });
  const westPier = B.piece('dock', -15, 52, -0.06, { base: 0, y: TOWN, len: 15, seed: 2, far: true });
  B.piece('dock', 17, 52, 0.08, { base: 0, y: TOWN, len: 12, seed: 3, far: true });
  if (main) { B.anchors.dock = main.points.end; B.anchors.moor = main.points.moor; B.anchors.spawn = main.points.spawn; }
  else B.anchor('spawn', 2, 52, TOWN);
  if (westPier) B.anchors.moorWest = westPier.points.moor;
  B.place('crane', 24, 47.5, 2.6, { far: true }); B.place('crane', -22, 47.5, -2.4);
  B.place('crate_stack', 12.5, 46.5, 0.1); B.place('crate_stack', -11.5, 46.8, -0.2); B.place('barrel', 10, 47, 0); B.place('barrel', 9.2, 46.3, 0); B.place('powder_keg', -9, 47, 0.4);
  B.place('rope_coil', 14.5, 47.5, 0); B.place('net', -18, 45.5, 0.3); B.place('anchor', -4.5, 46.5, 0.4, { lean: 0.3 });
  B.place('rowboat', -8, 58, 1.2, { color: '#6a5a48', dy: -0.1 }); B.place('rowboat', 10, 62, -0.5, { color: '#3f6f8a', dy: -0.1 });
  // the checkpoint at the foot of the main pier (Admiralty booth + barrier), the harbour notices
  const gb = B.place('guard_booth', 8.5, 45.2, Math.PI, {});
  B.shop('checkpoint', gb?.points.guard ?? new THREE.Vector3(8.5, TOWN, 44));
  B.place('flag', 11.2, 44.6, 0, { flag: 'flag_admiralty', h: 6.5, white: true, far: true });
  B.place('signpost', -5.5, 44.5, 0.3, { dirs: [-0.4, 1.6, 3.0] });

  // ================================================================ the ribcage
  const ribA = { h: 24, span: 14.6 }, ribB = { h: 24, span: 14.6, platform: false }, ribC = { h: 22.5, span: 13.9, seed: 2, platform: false }, ribD = { h: 13, span: 7.5, seed: 3, platform: false };
  const L: (IslandPiece | null)[] = [], R: (IslandPiece | null)[] = [];
  const leftKinds = [ribA, ribA, ribA, ribA, ribC, ribB], rightKinds = [ribD, ribA, ribA, ribA, ribA, ribC];
  RIB_Z.forEach((z, i) => {
    L.push(B.piece('giant_rib', -RIB_X, z, 0, { ...leftKinds[i], base: TOWN, dy: -0.2, far: true }));
    R.push(B.piece('giant_rib', RIB_X, z, Math.PI, { ...rightKinds[i], base: TOWN, dy: -0.2, far: true }));
  });
  // rope bridges between the lashed lookouts (same deck height on a side): left 30-18-6--6, right 18-6--6--18
  const bridge = (a: IslandPiece | null, b: IslandPiece | null) => {
    if (!a || !b) return; const pa = a.points.platform, pb = b.points.platform; if (!pa || !pb) return;
    const ca = B.local(a, 0.49, 0.37), cb = B.local(b, 0.49, 0.37); const dir = Math.sign(cb.z - ca.z);
    const z0 = ca.z + dir * 3.0, z1 = cb.z - dir * 3.0; const len = Math.abs(z1 - z0);
    B.piece('rope_bridge', ca.x, Math.min(z0, z1), 0, { base: pa.y, len: Math.round(len * 10) / 10, sag: 0.5, w: 1.2, noCollide: true });
  };
  bridge(L[0], L[1]); bridge(L[1], L[2]); bridge(L[2], L[3]);
  bridge(R[1], R[2]); bridge(R[2], R[3]); bridge(R[3], R[4]);
  if (L[2]?.points.platform) B.anchors.ribwalk = L[2].points.platform;
  if (L[2]?.points.ladder) B.anchors.ribLadder = L[2].points.ladder;
  // laundry: long lines across the nave from rib to rib, shorter runs along each side, and street-level lines
  const line = (a: THREE.Vector3, b: THREE.Vector3, sag: number, seed: number) => {
    const dx = b.x - a.x, dz = b.z - a.z; const len = Math.hypot(dx, dz); if (len < 2) return;
    B.place('laundry', a.x, a.z, Math.atan2(-dz, dx), { y: a.y, h: 0, len, rise: b.y - a.y, sag, posts: false, seed, noCollide: true });
  };
  for (const i of [1, 2, 3, 4]) { const a = L[i]?.points.rope_0, b = R[i]?.points.rope_0; if (a && b) line(a, b, 2.6 + i * 0.3, 11 + i); }
  for (const i of [1, 3]) { const a = L[i]?.points.rope_1, b = R[i]?.points.rope_1; if (a && b) line(a, b, 1.6, 31 + i); }
  for (let i = 0; i < 5; i++) { const a = L[i]?.points.rope_0, b = L[i + 1]?.points.rope_0; if (a && b && i % 2 === 0) line(a, b, 1.2, 50 + i); const c = R[i]?.points.rope_0, d = R[i + 1]?.points.rope_0; if (c && d && i % 2 === 1) line(c, d, 1.2, 60 + i); }

  // ================================================================ the street: two rows of houses facing the nave
  // Packed terraces (party walls where neighbours touch, an alley now and then), ragged setbacks, mixed heights, each
  // cottage seeded on its own (roof / wall style / annex / porch / clutter vary) — no two alike.
  type H = { floors?: number; sign?: TexKey; wall?: string; trim?: string; extra?: Record<string, unknown> };
  let rs = 0x5eed; const rr = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
  const doors: Record<string, THREE.Vector3> = {};
  const FACADE = 5.4;
  const row = (side: -1 | 1, z0: number, z1: number, special: Record<number, H>, seed0: number) => {
    let z = z0, i = 0, touchPrev = false;
    while (z - 3.6 > z1) {
      const sp = special[i] ?? {};
      const w = Math.min(z - z1, sp.sign ? 6 : 4.2 + rr() * 2.3), d = 5 + rr() * 1.6, set = rr() * 0.8;
      const alley = rr() < 0.28, last = z - w - 3.6 <= z1, touchNext = !alley && !last;
      // west row faces +x (local +x = world -z), east row faces -x (local +x = world +z)
      const lft = side < 0 ? touchPrev : touchNext, rgt = side < 0 ? touchNext : touchPrev;
      const against = lft && rgt ? 2 : lft ? -1 : rgt ? 1 : undefined;
      const floors = sp.floors ?? (rr() < 0.55 ? 2 : 1);
      const x = side * (FACADE + set + d / 2), zc = z - w / 2;
      const p = B.place('house', x, zc, side < 0 ? Math.PI / 2 : -Math.PI / 2, {
        w, d, floors, color: sp.wall, trim: sp.trim, sign: sp.sign, against, lit: true, seed: seed0 + i * 13,
        annex: 0, stair: false, far: true, ...(sp.extra ?? {}),
      });
      if (p && sp.sign) doors[sp.sign] = p.points.door;
      z -= w + (alley ? 1.3 + rr() * 0.8 : 0); touchPrev = touchNext; i++;
    }
  };
  row(-1, 41, 14.2, { 2: { sign: 'sign_doctor', floors: 2, wall: '#e8efe4', trim: '#2f7f84', extra: { balcony: true, roof: 'tile' } } }, 300);
  row(1, 41, 14.2, { 2: { sign: 'sign_restaurant', floors: 2, extra: { awning: 'awningGreen', balcony: true, roof: 'tile' } } }, 350);
  row(-1, -9.4, -35.6, {}, 400);
  row(1, -9.4, -35.6, { 0: { sign: 'sign_weapons', floors: 1, wall: '#d8cdb8', trim: '#7e2f28', extra: { awning: 'awningRed', roof: 'tile', style: 'stone' } } }, 450);
  // the back lanes: poorer cottages tucked in against the rib bases (thatch, lean-tos, nets and pots), between the bones
  for (const [x, z, i] of [[-16.2, 24.2, 0], [-16.4, 36.6, 1], [16.3, 24, 2], [16.1, 36.2, 3], [-16.2, -24.4, 4], [16.4, -23.8, 5], [-16, -35.4, 6], [16.2, -35.8, 7]] as const) {
    const side = x < 0 ? -1 : 1;
    B.place('house', x, z, side < 0 ? Math.PI / 2 + (i % 2 ? 0.08 : -0.06) : -Math.PI / 2 + (i % 2 ? -0.07 : 0.05), {
      w: 3.6 + (i % 3) * 0.5, d: 3.2 + (i % 2) * 0.4, floors: 1, roof: i % 3 === 1 ? 'tile' : 'thatch', style: i % 4 === 2 ? 'timber' : 'lime',
      wealth: 0.1 + (i % 3) * 0.08, clutter: 1, annex: i % 2 ? 1 : -1, seed: 700 + i * 17, lit: i % 2 === 0, far: true,
    });
  }
  if (doors.sign_doctor) B.shop('doctor', doors.sign_doctor);
  if (doors.sign_restaurant) B.shop('restaurant', doors.sign_restaurant);
  if (doors.sign_weapons) B.shop('weapons', doors.sign_weapons);
  // the tavern: the biggest house on the square, balcony and lanterns, its yard behind
  const tav = B.place('house', -12.4, 2.2, Math.PI / 2, { w: 11, d: 9, floors: 2, h: 3.1, color: '#e6d2ae', trim: '#5a3a24', sign: 'sign_tavern', awning: 'awningRed', balcony: true, chimney: true, lit: true, seed: 77, far: true });
  if (tav) { B.shop('tavern', tav.points.door); B.anchors.tavern = tav.points.door.clone(); }
  B.place('bench', -6.4, 6.8, Math.PI / 2); B.place('table', -5.9, -2.6, 0.3, { v: 1 }); B.place('stool', -5.2, -3.4, 0.2); B.place('stool', -6.6, -1.9, 1.1); B.place('barrel', -7.2, 7.8, 0);
  // the weapons shop's forge in its back yard, the doctor's herb pots
  B.place('forge', 15.2, -12.2, -Math.PI / 2); B.place('weapon_rack', 11.4, -8.6, -Math.PI / 2);
  // street furniture: lanterns on posts (alternate sides), barrels, crates and benches by the doors
  for (let z = 40, i = 0; z > -36; z -= 11, i++) if (z > 13 || z < -9) B.place('lantern', i % 2 ? 4.7 : -4.7, z, 0, { post: true, lit: true });
  for (const [x, z, r] of [[-4.8, 35, 0], [4.8, 28, 1], [-4.8, 20.5, 2], [4.8, -16, 3], [-4.8, -23, 4], [4.8, -29.5, 5]] as const) B.place(r % 2 ? 'crate' : 'barrel', x, z, r, { v: r % 2 });
  B.place('bench', 4.8, 34.5, -Math.PI / 2); B.place('bench', -4.8, -16, Math.PI / 2);
  // street life in the middle of the lane: an outdoor table under the bunting, a net mended on trestles, stacked
  // crates waiting for a cart, sacks, a fish trough, a dropped bucket
  B.place('table', -2.6, 31.6, 0.4, { v: 1 }); B.place('stool', -1.7, 30.8, 0.9); B.place('stool', -3.4, 32.5, 0.2);
  B.place('crate_stack', 3.2, 22.2, 0.3, { seed: 4 }); B.place('sack', 2.4, 23.6, 1.1); B.place('sack', 4.0, 21.0, 0.2);
  B.place('net', -2.4, 18.5, 0.3); B.place('bucket', 1.2, 36.4, 0.6); B.place('trough', 3.6, -12.8, Math.PI / 2);
  B.place('barrel', -3.0, -19.6, 0); B.place('barrel', -2.3, -20.4, 1); B.place('crate', 2.6, -27.4, 0.5, { v: 0 });
  B.place('table', 2.4, -31.8, -0.3, { v: 0 }); B.place('stool', 1.4, -31.2, 0.4);
  B.place('bunting', -5.6, 14.5, 0, { len: 11.2, y: TOWN + 4.6 }); B.place('bunting', -5.6, -8.2, 0, { len: 11.2, y: TOWN + 4.4, seed: 2 });
  line(new THREE.Vector3(-5.9, TOWN + 5.2, 28), new THREE.Vector3(5.9, TOWN + 5.0, 27.4), 0.6, 71);
  line(new THREE.Vector3(-5.9, TOWN + 5.0, -22.8), new THREE.Vector3(5.9, TOWN + 5.3, -23.4), 0.6, 72);

  // ================================================================ the market square (east side of the nave)
  const stall = (svc: string, x: number, z: number, sign: TexKey | undefined, awning: TexKey) => { const p = B.place('market_stall', x, z, -Math.PI / 2, { w: 3, service: svc, sign, awning, seed: x * 7 + z }); if (p && sign) B.shop(svc, p.points.shop); };
  stall('food', 11.6, 7.6, 'sign_food', 'awningGold'); stall('candy', 11.6, 3.4, 'sign_candy', 'awningRed'); stall('toys', 11.6, -0.8, 'sign_toys', 'awningBlue');
  stall('fish', 11.6, -5.0, undefined, 'awningGreen');
  B.place('umbrella', 6.2, 5.6, 0, { seed: 3 }); B.place('umbrella', 5.4, -3.2, 0, { seed: 5 });
  B.place('crate', 14.6, 6.2, 0.4, { v: 1 }); B.place('crate', 14.8, 1.4, 1.2, { v: 0 }); B.place('barrel', 14.6, -3.2, 0); B.place('sack', 9.2, 9.4, 0.3);
  const well = B.place('well', 1.2, 1.5, 0.3, {});
  const bb = B.place('bounty_board', -5.2, 11.0, Math.PI / 2 + 0.25, {});
  if (bb) B.shop('bounty', bb.points.read);
  B.anchor('market', 4.5, 2); B.anchor('square', 1.2, 4.5); void well;

  // ================================================================ the north end: plaza, skull hill, black market
  B.place('lantern', -3.8, -38.5, 0, { post: true, lit: true }); B.place('lantern', 4.2, -38.2, 0, { post: true, lit: true });
  B.anchor('plaza', 0, -35.5);
  const skull = B.piece('giant_skull', 0, -61, 0, { scale: 1.6, dy: -0.6, far: true });
  if (skull) { B.anchors.skull = skull.points.mouth; B.anchors.skullEye = skull.points.eye_l; }
  const tent = B.place('tent', -9.5, -48, 0.5, { w: 5.4, d: 4.2, color: '#3a2f45', seed: 13 });
  if (tent) B.shop('black_market', tent.points.door);
  B.place('lantern', -6.2, -45.6, 0, { post: true, lit: true }); B.place('crate', -12.8, -46.8, 0.5, { v: 0 }); B.place('chest', -11.8, -50.4, 0.9); B.place('powder_keg', -6.8, -50.8, 0.2);
  B.place('brazier', -4.6, -48.6, 0); B.place('rope_coil', -13.6, -49.6, 0);

  // ================================================================ east quarter: warehouses, harbour shrine, training yard
  const wh = B.place('warehouse', 35.5, 34.5, 0, { w: 11, d: 8, far: true });
  if (wh) B.shop('warehouse', wh.points.door);
  B.place('warehouse', 47, 22, -Math.PI / 2, { w: 9, d: 7, far: true, seed: 5 });
  B.place('crate_stack', 29.5, 42.5, 0.3); B.place('crate_stack', 41.8, 42.8, -0.2); B.place('barrel', 32, 43.6, 0); B.place('barrel', 33, 44.2, 0); B.place('sack', 39.6, 41.2, 1.2); B.place('sack', 40.2, 40.4, 0.4);
  B.place('hay_bale', 43.8, 31.5, 0.2); B.place('lantern', 30.5, 39.5, 0, { post: true, lit: true });
  const shrine = B.place('shrine', 58, 60, 2.4, { v: 0, far: true });
  if (shrine) B.anchors.shrine = shrine.points.use;
  B.place('flag', 61.5, 57, 0, { flag: 'flag_crossed_ladles', h: 5.5 });
  // training yard: a ring of dummies and targets, a rack, the instructor's hall
  for (const [x, z, r] of [[39, -4, 0.3], [43.5, 2.5, -0.5], [48, -6.5, 1.0]] as const) B.place('training_dummy', x, z, r);
  B.place('target', 52.5, 1.5, -1.3); B.place('target', 51.8, -3.6, -1.6); B.place('weapon_rack', 37.5, 3.5, 0.6);
  B.place('fence', 44, 7.6, 0, { len: 16, v: 1 }); B.place('fence', 44, -11.6, 0, { len: 16, v: 1 });
  const hall = B.place('house', 56.5, -6, -Math.PI / 2, { w: 8, d: 6, floors: 1, color: '#e2d4bc', trim: '#6a4a30', sign: 'sign_training', lit: true, seed: 91, far: true });
  if (hall) B.shop('training', hall.points.door);
  B.anchor('training', 44, -2);

  // ================================================================ west quarter: the shipwright's slip, animal pens
  B.place('slipway', -31, 50, 2.35, { len: 14 });
  if (!B.far && !B.dry) {   // a sloop hauled out on the slip for her bottom to be scraped
    const ship = buildShip('starter', { detail: 'near' }); ship.setDamage(0.35); ship.group.getObjectByName('sails')?.removeFromParent();
    const sp = new THREE.Vector3(-26.5, 1.25, 53.2); ship.group.position.copy(sp); ship.group.rotation.set(-0.06, 2.35, 0.03, 'YXZ'); ship.group.scale.setScalar(0.9);
    ship.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    ship.group.userData.dispose = () => ship.dispose(); B.extras.add(ship.group);
    B.colliders.push({ type: 'box', w: ship.beam * 0.9, d: ship.length * 0.85, h: 4, x: sp.x, z: sp.z, y: 0, rot: 2.35, prop: 'hull' });
  }
  const yard = B.place('house', -38.5, 39, Math.PI / 2 - 0.15, { w: 7, d: 6, floors: 1, color: '#d8c6a8', trim: '#4f6b3f', sign: 'sign_shipwright', lit: true, seed: 61, far: true });
  if (yard) B.shop('shipwright', yard.points.door);
  B.place('log', -35, 49, 0.2); B.place('log', -36.4, 50.6, 0.25); B.place('crate', -40, 46.5, 0.6); B.place('barrel', -33.5, 41, 0); B.place('rope_coil', -31.5, 43.5, 0);
  B.anchor('shipyard', -32, 45);
  // pens: a fenced paddock with a trough and hay, cages for the smaller beasts, the keeper's house
  const P = { x: -48, z: 8, w: 16, d: 13 };
  B.place('fence', P.x, P.z - P.d / 2, 0, { len: P.w, v: 2 }); B.place('fence', P.x, P.z + P.d / 2, 0, { len: P.w, v: 2 });
  B.place('fence', P.x - P.w / 2, P.z, Math.PI / 2, { len: P.d, v: 2 }); B.place('fence', P.x + P.w / 2, P.z - 3.5, Math.PI / 2, { len: P.d - 7, v: 2 });
  B.place('trough', P.x - 3, P.z - 2, 0.2); B.place('hay_bale', P.x + 3, P.z + 3, 0.6); B.place('hay_bale', P.x + 4.2, P.z + 3.4, 1.4); B.place('hay_bale', P.x - 5, P.z + 4, 0.3);
  B.place('cage', -36.8, 15.2, 0.3); B.place('cage', -35.4, 16.6, -0.2, { scale: 0.8 });
  const keeper = B.place('house', -38.4, 3.2, Math.PI / 2 + 0.1, { w: 6, d: 5, floors: 1, color: '#e4d6bc', trim: '#7a6a3a', sign: 'sign_animals', lit: true, seed: 47, far: true });
  if (keeper) B.shop('animals', keeper.points.door);
  B.anchor('pens', P.x, P.z);
  B.place('turnip_patch', -44, 26, 0.1, { w: 6, d: 4 }); B.place('turnip_patch', -52, 25, 0.25, { w: 5, d: 4 });

  // ================================================================ the tail: vertebrae marching out to sea (breakwater)
  const tail: [number, number, number, number][] = [[52, 81, 1.25, -0.4], [42, 92, 1.1, -0.9], [31, 100, 0.95, -1.3], [20, 105, 0.8, -1.7]];
  tail.forEach(([x, z, s, b], i) => B.piece('giant_vertebra', x, z, -0.75 + i * 0.12, { scale: s, base: b, far: true }));
  B.anchor('tail', 52, 76);

  // ================================================================ rocks, shore, vegetation
  for (const [x, z, s, v] of [[-84, -44, 0.9, 0], [70, -60, 0.8, 2], [88, 14, 0.7, 3], [-88, 22, 0.7, 1], [-58, 80, 0.6, 2], [76, 52, 0.6, 0]] as const) B.place('outcrop', x, z, v * 1.3, { scale: s, v, seed: v, tint: 'grey', far: true });
  for (const [x, z, h, sd] of [[-74, -74, 7, 1], [82, -50, 6, 2], [-98, -6, 5, 3], [96, 28, 4.5, 4]] as const) B.place('sea_stack', x, z, sd, { h, y: -2.2, far: true, seed: sd, v: sd, tint: 'grey' });
  B.place('reef', -66, 88, 0.4, { scale: 0.5, seed: 3, far: true }); B.place('reef', 80, 66, 2.0, { scale: 0.45, seed: 4, far: true });
  B.sprinkle('palm', 12, { x0: -92, x1: -34, z0: 20, z1: 90 }, { layer: 'sand', min: 0.4, spacing: 5, far: true, minH: 0.3 });
  B.sprinkle('palm', 12, { x0: 34, x1: 92, z0: 20, z1: 90 }, { layer: 'sand', min: 0.4, spacing: 5, far: true, minH: 0.3 });
  B.sprinkle('palm', 5, { x0: -26, x1: 26, z0: 42, z1: 60 }, { layer: 'sand', min: 0.5, spacing: 6, far: true, minH: 0.4, filter: (x, z) => Math.abs(x - 2) > 3 && Math.abs(x + 15) > 3 && Math.abs(x - 17) > 3 && z > 52 });
  const copses: [number, number, number][] = [[-64, -18, 3], [-40, -60, 3], [44, -58, 3], [70, -14, 2], [-72, 36, 2], [66, 36, 2], [-20, -70, 2], [22, -68, 2], [-52, -6, 1], [30, 14, 1], [-28, 20, 1], [72, 4, 1]];
  copses.forEach(([cx, cz, n], ci) => { for (let i = 0; i < n; i++) { const a = ci * 2.1 + i * 2.4, d = i ? 4.5 + i : 0; const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (T.weight('path', x, z) > 0.2 || B.blocked(x, z, 1.5) || B.ground(x, z) < 1) continue;
    B.place('tree', x, z, a, { h: 6.5 + ((ci * 7 + i * 3) % 5) * 0.8, v: (ci + i) % 2, far: true, seed: ci * 31 + i });
    B.place('bush', x + Math.cos(a + 1.3) * 2.6, z + Math.sin(a + 1.3) * 2.6, a, { r: 1 + (i % 2) * 0.3, seed: ci * 13 + i, far: true }); } });
  // a few trees in the town (the square, the yards behind the rows)
  for (const [x, z, h] of [[-16, 24, 7], [16, 31, 6.5], [-16, -24, 7.5], [16, -27, 6.5], [-30, 20, 8], [30, -20, 7.5]] as const) if (!B.blocked(x, z, 1.2)) B.place('tree', x, z, x * z, { h, v: (x > 0 ? 1 : 0), far: true, seed: Math.round(x * 3 + z) });
  B.sprinkle('bush', 30, { x0: -90, x1: 90, z0: -90, z1: 70 }, { layer: 'grass', min: 0.6, spacing: 5, far: true, filter: notTown });
  B.sprinkle('bush', 10, { x0: -26, x1: 26, z0: -36, z1: 44 }, { layer: 'grass', min: 0.5, spacing: 4, filter: (x) => Math.abs(x) > 13.5 });
  B.scatter('grass', 9000, { layer: 'grass', min: 0.6, filter: notTown, tints: ['#ffffff', '#e6e8cc', '#d4d8b4', '#ece4c4', '#c8c8a8'], opts: { variants: 2 } });
  B.scatter('grass', 900, { layer: 'grass', min: 0.6, filter: (x, z) => !notTown(x, z) && Math.abs(x) > 12, tints: ['#e6e0c0', '#d4d0b0'], opts: { variants: 2 } });
  B.scatter('flowers', 160, { layer: 'grass', min: 0.7, filter: notTown, opts: { variants: 6 } });
  B.scatter('flowers', 40, { layer: 'grass', min: 0.6, area: { x0: -20, x1: 20, z0: -36, z1: 44 }, filter: (x) => Math.abs(x) > 13.5, opts: { variants: 6 } });
  B.scatter('fern', 220, { layer: 'grass', min: 0.6, s: [0.7, 1.3], filter: notTown, opts: { variants: 4 } });
  B.scatter('shell', 50, { layer: 'sand', min: 0.8, maxH: 1.4, minH: 0.2, s: [0.6, 1.2], filter: notTown });
  B.scatter('rock', 40, { layer: 'grass', min: 0.3, s: [0.18, 0.36], filter: notTown, opts: { variants: 6, tint: 'grey' } });
}
