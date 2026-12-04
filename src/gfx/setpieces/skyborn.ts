// SKYBORN (Mossjaw Ruins): the winged people's old stone. stone_head: a colossal weathered bust (CC0 Poly Haven
// "marble_bust_01" sculpt, re-cut in grey limestone at 14x) half sunk and tilted in the earth, a pair of carved stone
// wings rising behind its shoulders (layered primaries, secondaries and coverts, one wing snapped), moss in every
// up-facing fold, roots climbing over the shoulders. skyborn_temple: a round feather shrine on a stepped plinth -
// fluted columns with feather capitals, an entablature with a frieze of carved feathers, a cracked dome with an oculus,
// a great carved feather on the altar, fallen drums, roots and moss.
// Local space: ground y = 0, the face / the shrine's steps toward +Z.
//   setpiece('stone_head', { tilt: 0.12 })   setpiece('skyborn_temple')
import * as THREE from 'three';
import type { Build } from './core';
import { lathe, extrude, tube, mat, noise3, fbm3 } from './geo';
import { spMat } from './mats';
import { glbNode } from './glb';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const BUST_FILE = 'bust';

export function skyMats() {
  const stone = (tint: string, gain = 1) => spMat({
    set: 'statue', tri: true, m: 2.6, tint, gain, normal: 1.2, macro: 0.35, macroScale: 0.12,
    under: { set: 'pitted', m: 2.2, reveal: 0.16, sharp: 0.2, scale: 0.35, tint: '#cbbfa8', through: 0.2 },
    moss: { amt: 0.6, up: 0.5, cavity: 0.9, tint: '#939a5e', scale: 0.55 }, stain: 0.7, salt: 0.1, streakScale: 0.9,
  });
  return {
    stone: stone('#d8d2c4', 1.08), dark: stone('#b9b2a4', 1.0),
    block: spMat({ set: 'sandblock', m: 2.4, tint: '#e2d8c4', gain: 1.15, macro: 0.3, moss: { amt: 0.45, up: 0.6, cavity: 0.8, tint: '#939a5e', scale: 0.6 }, stain: 0.6 }),
    floor: spMat({ set: 'slabs', m: 2.2, tint: '#d8cfbd', gain: 1.45, macro: 0.3, moss: { amt: 0.5, up: 0.7, cavity: 0.9, tint: '#939a5e', scale: 0.5 } }),
    root: spMat({ set: 'beam', tri: true, m: 1.0, tint: '#9a8a74', gain: 1.1, macro: 0.3, moss: { amt: 0.4, up: 0.5, tint: '#939a5e' } }),
  };
}
type SkyMats = ReturnType<typeof skyMats>;

// ------------------------------------------------------------------------------------------------ feathers & wings
/** a carved feather: blade outline (asymmetric vane, rounded tip) pointing down -Y from its root, curled back (-Z) */
function featherGeo(L: number, w: number, t: number, curl = 0.1, lod1 = false) {
  const s = new THREE.Shape();
  s.moveTo(0, 0.04 * L);
  s.bezierCurveTo(w * 0.55, 0.02 * L, w * 0.64, -0.3 * L, w * 0.52, -0.58 * L);
  s.bezierCurveTo(w * 0.42, -0.82 * L, w * 0.16, -0.97 * L, 0, -L);
  s.bezierCurveTo(-w * 0.22, -0.95 * L, -w * 0.44, -0.78 * L, -w * 0.47, -0.52 * L);
  s.bezierCurveTo(-w * 0.5, -0.24 * L, -w * 0.38, 0.02 * L, 0, 0.04 * L);
  const g = extrude(s, t, Math.min(0.035, t * 0.3), { curveSegments: lod1 ? 3 : 6, bevelSegments: 1 });
  const P = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) {
    const y = P.getY(i), x = P.getX(i); const k = -y / L;
    // curl back along the length, a shallow rachis ridge down the middle of the front face
    P.setZ(i, P.getZ(i) - curl * k * k * L + (P.getZ(i) > 0 ? 0.035 * Math.max(0, 1 - Math.abs(x) / (w * 0.12)) * (1 - k) : 0));
  }
  g.computeVertexNormals();
  return g;
}
interface WingOpts { span?: number; side?: 1 | -1; broken?: number; seed?: number }
/** a raised stone wing in the wing's local plane: root at the origin, leading edge out along +x*side and up, front +Z */
function wing(b: Build, mt: THREE.Material, m: THREE.Matrix4, o: WingOpts = {}) {
  const sp = (o.span ?? 6) / 6, side = o.side ?? 1, L1 = b.lod1, seed = o.seed ?? 1;
  const edge = [V(0, 0, 0), V(1.4, 2.0, 0.1), V(3.2, 3.5, 0.05), V(4.8, 4.3, -0.05), V(6.1, 4.6, -0.15)].map((p) => V(p.x * side * sp, p.y * sp, p.z * sp));
  const curve = new THREE.CatmullRomCurve3(edge); const cut = o.broken ?? 1;
  const at = (t: number) => curve.getPointAt(Math.min(1, t));
  const arm = curve.getSpacedPoints(L1 ? 10 : 22).filter((_, i, a) => i / (a.length - 1) <= cut + 0.02);
  b.add(mt, tube(arm, (t) => (0.42 - 0.3 * t * cut) * sp, L1 ? 6 : 10, { capEnd: true, capStart: true }), m, [1, 1, 0, 0.2]);
  const fe = (t: number, ang: number, len: number, wd: number, z: number, th: number, curl: number) => {
    if (t > cut) return;
    const p = at(t); const a = side > 0 ? ang : Math.PI - ang;
    const fm = m.clone().multiply(mat(p.x, p.y, p.z + z * sp)).multiply(new THREE.Matrix4().makeRotationZ(a + Math.PI / 2)).multiply(new THREE.Matrix4().makeRotationY((noise3(t * 9, z, seed) - 0.5) * 0.12));
    b.add(mt, featherGeo(len * sp, wd * sp, th * sp, curl, L1), fm, [1, 0.8, 0, 0.25]);
  };
  const toR = Math.PI / 180;
  // primaries (hand): sweep from down-out to out along the tip
  for (let i = 0; i < (L1 ? 6 : 9); i++) { const k = i / ((L1 ? 6 : 9) - 1); fe(0.6 + 0.4 * k, (-105 + 78 * k) * toR, 2.7 + 1.0 * k, 0.62, -0.05 - 0.03 * i, 0.2, 0.12); }
  // secondaries (forearm): hanging down
  for (let i = 0; i < (L1 ? 5 : 8); i++) { const k = i / ((L1 ? 5 : 8) - 1); fe(0.2 + 0.4 * k, (-98 - 8 * k) * toR, 2.3 + 0.35 * k, 0.6, -0.02 - 0.02 * i, 0.2, 0.08); }
  // coverts: two rows of short feathers over the flight feathers' roots
  if (!L1) for (let r = 0; r < 2; r++) for (let i = 0; i < 11; i++) { const k = i / 10; fe(0.08 + 0.8 * k + r * 0.03, (-100 + 40 * k * k) * toR, (r ? 1.05 : 1.65) + 0.25 * Math.sin(k * 3), r ? 0.36 : 0.42, 0.14 + 0.1 * r, 0.16, 0.05); }
  else for (let i = 0; i < 6; i++) { const k = i / 5; fe(0.1 + 0.8 * k, (-100 + 40 * k * k) * toR, 1.2, 0.5, 0.16, 0.16, 0.05); }
}

// ------------------------------------------------------------------------------------------------ roots
/** roots creeping over a surface: path points pushed out of the solid by ray casts toward an axis */
function roots(b: Build, M: SkyMats, hits: THREE.Mesh[], from: THREE.Vector3[], seed: number, r0 = 0.14) {
  const rc = new THREE.Raycaster();
  for (let k = 0; k < from.length; k++) {
    const pts: THREE.Vector3[] = []; const p0 = from[k];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10; const a = Math.atan2(p0.x, p0.z) + (noise3(t * 2, k, seed) - 0.5) * 0.9;
      const y = p0.y + t * (2.6 + noise3(k, 1, seed) * 2);
      const o = V(Math.sin(a) * 30, y, Math.cos(a) * 30); rc.set(o, V(-Math.sin(a), 0, -Math.cos(a))); rc.far = 40;
      const h = rc.intersectObjects(hits, false)[0];
      if (!h) break; pts.push(h.point.clone().add(V(Math.sin(a), 0.05, Math.cos(a)).multiplyScalar(r0 * 0.35)));
    }
    if (pts.length < 3) continue;
    b.add(M.root, tube(pts, (t) => r0 * (1 - 0.75 * t), b.lod1 ? 4 : 6, { seg: b.lod1 ? 8 : 18 }), null, [1, 1, 0, 0]);
  }
}

// ------------------------------------------------------------------------------------------------ stone head
export function stoneHead(b: Build) {
  const o = b.o; const M = skyMats(); const I = b.info; const L1 = b.lod1; const seed = (o.seed as number) ?? 1;
  const node = glbNode(BUST_FILE, 'bust', L1); const full = glbNode(BUST_FILE, 'bust'); if (!node || !full) return;
  const S = (o.scale as number) ?? 18; const k14 = S / 14; const sink = 1.4 * k14; const tilt = (o.tilt as number) ?? 0.1;
  const c = full.box.getCenter(V());
  const bm = mat(0, -sink, 0, 0.08, -tilt * 0.4, tilt).multiply(new THREE.Matrix4().makeScale(S, S, S)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -full.box.min.y, -c.z));
  for (const p of node.parts) b.add(M.stone, p.geo, bm, [1, 1, 0, 0.3]);
  const H = (full.box.max.y - full.box.min.y) * S - sink; const D = (full.box.max.z - full.box.min.z) * S;
  // wings rising from behind the shoulders (the left one snapped), a stub of the mantle under them
  const wy = H * 0.36, wz = -D * 0.34;
  for (const s of [-1, 1] as const) {
    const wm = mat(s * 0.9 * k14, wy, wz, s * -0.62, -0.12, s * 0.22);
    wing(b, s < 0 ? M.dark : M.stone, wm, { span: 5.4 * k14, side: s, broken: s < 0 ? 0.68 : 1, seed: seed + s });
  }
  // the snapped wing tip lying in the grass, rubble
  if (!L1) {
    const tm = mat(-7.5, 0.3, 3.0, 0.9, -Math.PI / 2 + 0.12, 0.2);
    for (let i = 0; i < 4; i++) b.add(M.dark, featherGeo(3.2 - i * 0.2, 0.62, 0.2, 0.1), tm.clone().multiply(mat(i * 0.42, 0, -i * 0.05, 0, 0, -0.12 * i)), [1, 1, 0, 0.3]);
    for (const [x, z, s2, r] of [[-4.5, 3.5, 0.9, 0.3], [5.2, 2.4, 0.7, 1.3], [-3.2, -3.4, 1.1, 2.2]]) b.model('rock_c', mat(x, -0.1, z, r, 0, 0, s2), '#c8c2b4');
  }
  // roots crawling up the base
  const hit = node.parts.map((p) => { const mm = new THREE.Mesh(p.geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); mm.matrixAutoUpdate = false; mm.matrix.copy(bm); mm.matrixWorld.copy(bm); return mm; });
  roots(b, M, hit, [V(2.6, -0.2, -0.8), V(-2.4, -0.2, -1.6), V(-2.6, -0.2, 0.9)].slice(0, L1 ? 1 : 3), seed, 0.17 * k14);
  I.size = [13 * k14, 9 * k14]; I.h = Math.max(H, wy + 4.2 * k14);
  I.colliders.push({ type: 'circle', x: 0, z: 0, r: 2.6 * k14, h: H });
  b.point('face', 0, H * 0.62, D * 0.5 + 0.5).point('top', 0, H, 0).point('spawn', 0, 0, D * 0.5 + 5);
  for (const s of [-1, 1]) b.point(s < 0 ? 'wing_l' : 'wing_r', s * 4.0 * k14, wy + 3.6 * k14, wz - 2 * k14);
}

// ------------------------------------------------------------------------------------------------ feather shrine
export function skybornTemple(b: Build) {
  const o = b.o; const M = skyMats(); const I = b.info; const L1 = b.lod1; const seed = (o.seed as number) ?? 1;
  const nCol = 6, Rc = 2.9, colH = 3.9; const seg = L1 ? 20 : 40;
  // stepped round plinth
  const steps = [[4.5, 0.32], [4.0, 0.64], [3.55, 0.96]];
  for (const [r, y] of steps) b.add(M.block, lathe([[r + 0.02, -0.4], [r + 0.03, y - 0.05], [r - 0.03, y], [0.001, y]], seg, { disp: (a) => (noise3(Math.sin(a) * 3, Math.cos(a) * 3, seed) - 0.5) * 0.06 }), null, [1, 0.9, 0, 0]);
  const y0 = 0.96;
  b.add(M.floor, lathe([[3.5, y0 + 0.005], [0.001, y0 + 0.005]], seg), null, [1, 1, 0, 0]);
  // fluted columns with feather capitals (one fallen, its drums on the steps)
  const fluteDisp = (a: number) => -0.035 * Math.pow(Math.abs(Math.sin(a * 6)), 0.6);
  const shaft = lathe([[0.34, 0], [0.33, colH * 0.35], [0.31, colH * 0.75], [0.29, colH]], L1 ? 12 : 24, { disp: fluteDisp });
  const base = lathe([[0.001, 0], [0.48, 0], [0.48, 0.12], [0.44, 0.16], [0.42, 0.24], [0.36, 0.3], [0.34, 0.34]], L1 ? 12 : 24);
  const cap = lathe([[0.29, 0], [0.33, 0.08], [0.31, 0.14], [0.4, 0.3], [0.5, 0.38], [0.52, 0.46], [0.001, 0.47]], L1 ? 12 : 24);
  const capFeather = featherGeo(0.55, 0.22, 0.06, 0.25, true);
  for (let i = 0; i < nCol; i++) {
    const a = (i / nCol) * Math.PI * 2 + Math.PI / nCol; const x = Math.sin(a) * Rc, z = Math.cos(a) * Rc;
    const fallen = i === 4;
    if (fallen) {
      b.add(M.stone, base, mat(x, y0, z), [1, 1, 0, 0.3]);
      for (let d = 0; d < 3; d++) b.add(M.stone, lathe([[0.32, 0], [0.31, 1.2]], L1 ? 12 : 24, { disp: fluteDisp }), mat(x + 1.1 + d * 1.3, 0.34 + (d === 0 ? 0.6 : 0), z + 1.8 + d * 0.7, 0.4 + d * 0.3, 0, Math.PI / 2 - 0.1 * d), [1, 1, 0, 0.3]);
      continue;
    }
    b.add(M.stone, base, mat(x, y0, z), [1, 1, 0, 0.3]);
    b.add(M.stone, shaft, mat(x, y0 + 0.34, z), [1, 1, 0, 0.3]);
    b.add(M.stone, cap, mat(x, y0 + 0.34 + colH, z), [1, 1, 0, 0.3]);
    if (!L1) for (let k = 0; k < 8; k++) { const ak = (k / 8) * Math.PI * 2; b.add(M.stone, capFeather, mat(x + Math.sin(ak) * 0.36, y0 + 0.34 + colH + 0.42, z + Math.cos(ak) * 0.36, ak, 0.35), [1, 1, 0, 0.3]); }
  }
  // entablature ring with a frieze of hanging feathers, broken over the fallen column
  const yE = y0 + 0.34 + colH + 0.47; const gap = { a: (4 / nCol) * Math.PI * 2 + Math.PI / nCol, w: 0.62 };
  const ringOk = (u0: number, _v0: number, u1: number) => { const a0 = u0 * Math.PI * 2, a1 = u1 * Math.PI * 2; return Math.abs(Math.atan2(Math.sin((a0 + a1) / 2 - gap.a), Math.cos((a0 + a1) / 2 - gap.a))) < gap.w; };
  b.add(M.block, lathe([[2.4, yE], [3.42, yE], [3.42, yE + 0.18], [3.5, yE + 0.24], [3.5, yE + 0.7], [3.6, yE + 0.8], [3.6, yE + 0.92], [2.4, yE + 0.92], [2.4, yE]], seg, { skip: ringOk }), null, [1, 1, 0, 0.2]);
  if (!L1) for (let k = 0; k < 36; k++) {
    const a = (k / 36) * Math.PI * 2; if (Math.abs(Math.atan2(Math.sin(a - gap.a), Math.cos(a - gap.a))) < gap.w + 0.05) continue;
    b.add(M.stone, featherGeo(0.42, 0.2, 0.05, 0.05, true), mat(Math.sin(a) * 3.53, yE + 0.66, Math.cos(a) * 3.53, a), [1, 1, 0, 0.3]);
  }
  // dome with an oculus (cracked open over the break)
  const domeP: number[][] = []; const nD = L1 ? 6 : 12;
  for (let j = 0; j <= nD; j++) { const ph = (j / nD) * 1.25; domeP.push([3.45 * Math.cos(ph), yE + 0.92 + 2.6 * Math.sin(ph)]); }
  for (let j = nD; j >= 0; j--) { const ph = (j / nD) * 1.25; domeP.push([3.15 * Math.cos(ph), yE + 0.92 + 2.35 * Math.sin(ph)]); }
  b.add(M.stone, lathe(domeP, seg, { skip: (u0, v0, u1) => ringOk(u0, v0, u1) && v0 < 0.9, disp: (a, y) => (fbm3(Math.sin(a) * 2, y, Math.cos(a) * 2, 2, seed) - 0.5) * 0.12 }), null, [1, 1, 0, 0.35]);
  // altar and the great feather
  b.add(M.block, lathe([[0.001, y0], [0.85, y0], [0.85, y0 + 0.12], [0.7, y0 + 0.2], [0.62, y0 + 0.95], [0.78, y0 + 1.05], [0.78, y0 + 1.15], [0.001, y0 + 1.15]], L1 ? 12 : 24), null, [1, 1, 0, 0.3]);
  b.add(M.stone, featherGeo(2.7, 0.72, 0.3, 0.28, L1), mat(0, y0 + 1.1, 0, 0.15, 0, Math.PI), [1, 1, 0, 0.3]);
  // roots over the dome and down a column, vines on the steps
  const hits: THREE.Mesh[] = [];
  const domeHit = new THREE.Mesh(lathe(domeP.slice(0, nD + 1), 24), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); domeHit.updateMatrixWorld(); hits.push(domeHit);
  const rc = new THREE.Raycaster();
  const domeTop = yE + 0.92 + 2.6 * Math.sin(1.25), lip = 3.45 * Math.cos(1.25);
  for (let k = 0; k < (L1 ? 2 : 5); k++) {
    // roots spill out of the oculus, over its lip and down the dome (clear of the broken side)
    const a0 = gap.a + Math.PI + [0, 1.9, -1.9, 0.95, -0.95][k];
    const pts: THREE.Vector3[] = [V(Math.sin(a0) * lip * 0.7, domeTop - 0.45, Math.cos(a0) * lip * 0.7), V(Math.sin(a0) * lip * 1.02, domeTop + 0.1, Math.cos(a0) * lip * 1.02)];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12; const a = a0 + (noise3(t * 2, k, seed) - 0.5) * 0.8; const y = domeTop - 0.1 - t * 2.9;
      rc.set(V(Math.sin(a) * 12, y, Math.cos(a) * 12), V(-Math.sin(a), 0, -Math.cos(a))); rc.far = 20;
      const h = rc.intersectObjects(hits, false)[0];
      if (h) pts.push(h.point.add(V(Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.04)));
      else pts.push(V(Math.sin(a) * (3.62 + t * 0.3), Math.max(y, yE + 0.4 - t * 2), Math.cos(a) * (3.62 + t * 0.3)));
    }
    b.add(M.root, tube(pts, (t) => 0.17 * (1 - 0.6 * t), L1 ? 4 : 6, { seg: L1 ? 8 : 20 }), null, [1, 1, 0, 0]);
  }
  if (!L1) for (const [x, z, s2, r] of [[5.2, 2.8, 0.8, 0.4], [-5.0, -1.8, 1.0, 2.0], [-3.8, 4.4, 0.6, 1.1]]) b.model('rock_b', mat(x, -0.1, z, r, 0, 0, s2), '#c8c2b4');
  // gameplay data
  I.size = [9.6, 11]; I.h = yE + 0.92 + 2.6;
  for (let i = 0; i < nCol; i++) { if (i === 4) continue; const a = (i / nCol) * Math.PI * 2 + Math.PI / nCol; I.colliders.push({ type: 'circle', x: Math.sin(a) * Rc, z: Math.cos(a) * Rc, r: 0.45, h: colH + 1.5 }); }
  I.colliders.push({ type: 'circle', x: 0, z: 0, r: 0.9, h: 4 });
  I.walk.push({ x: 0, z: 0, w: 7.0, d: 7.0, y0 }, { x: 0, z: 4.1, w: 3.0, d: 1.4, y0: 0, y1: y0, rot: Math.PI });
  b.point('altar', 0, y0 + 1.15, 0.9).point('steps', 0, 0, 4.8).point('spawn', 0, 0, 7).point('oculus', 0, yE + 3.5, 0);
}
