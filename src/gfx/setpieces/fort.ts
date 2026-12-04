// FORT (Bluecoat Watch): the Azure Admiralty's sea fort - "white walls, blue flags". Built on the CC0 Poly Haven
// "modular_fort_01" cut-stone pieces (thick bastion wall with crenellated parapet and casemate arches, round tower,
// gate) re-materialed in the house look: flaking limewash over the masonry (joints and worn patches show through),
// salt bloom and water streaks, moss in the joints, barnacles + wet below the tide line when it stands in the sea.
// Dressed with Admiralty banners (deep blue, swallowtailed, white bars, on iron rods), an ensign on the tower that
// waves per instance, cannons run out in the crenels with shot and powder, CC0 castle doors in the gate and tower,
// a timber stair to the tower's raised door, lanterns on iron brackets.
// Local space: walls run along X, the outer face (parapet, sea side) faces +Z, ground y = 0.
//   setpiece('fort_wall', { n: 2, v: 0 | 1 })   setpiece('fort_tower')   setpiece('fort_gate', { open: 0.3 })
import * as THREE from 'three';
import type { Build, SetpieceInfo, SetpieceOpts } from './core';
import { chamferBox, tube, lathe, mat, noise3 } from './geo';
import { spMat } from './mats';
import { glbNode, type GlbNode } from './glb';
import { ropeGeo } from './parts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const FORT_FILE = 'fort', DOOR_FILE = 'door';
const STEP = 14;   // source module grid (m)
type Maps = GlbNode['parts'][number]['maps'];

// ------------------------------------------------------------------------------------------------ materials
function stoneMat(maps: Maps, trim: boolean) {
  return spMat({
    maps, uvScale: 1, macro: 0.2, macroScale: 0.08, normal: 1.1,
    band: { y0: -80, y1: 80, color: '#efe9dc', amt: 0.95, cover: trim ? -0.04 : 0.08, gain: 1.16 },
    salt: 0.15, stain: 0.85, streakScale: 0.75,
    moss: { amt: 0.42, up: 0.72, cavity: 0.9, tint: '#858a58', scale: 0.5 },
    crust: { amt: 1, y0: -5, y1: 0.7, patch: 1.2, m: 1.2 }, wet: { y: 0.3, h: 1.0, amt: 0.8 },
  });
}
const doorMat = (maps: Maps) => spMat({ maps, uvScale: 1, macro: 0.12, salt: 0.15, stain: 0.35, streakScale: 2 });
const LINEN = new THREE.Color().setRGB(146 / 255, 171 / 255, 206 / 255, THREE.SRGBColorSpace);   // mean albedo of the linen set
/** vertex colour that turns the (pale blue) linen photo into the given cloth colour */
export const clothCol = (hex: string) => { const c = new THREE.Color(hex); return c.setRGB(c.r / LINEN.r, c.g / LINEN.g, c.b / LINEN.b); };
const BLUE = clothCol('#223f73'), WHITE = clothCol('#ece6d6');
let clothMat: THREE.MeshStandardMaterial | null = null;
function cloth() {
  if (!clothMat) { clothMat = spMat({ set: 'linen', m: 0.7, side: 'double', normal: 0.9, macro: 0.12, macroScale: 0.6, rough: 1.0, name: 'fort-cloth' }); clothMat.vertexColors = true; }
  return clothMat;
}
export function fortMats() {
  return {
    wood: spMat({ set: 'beam', m: 1.2, tint: '#a59a88', macro: 0.25, stain: 0.25, moss: { amt: 0.18, up: 0.85, tint: '#8a915e' } }),
    tread: spMat({ set: 'planks', m: 1.6, tint: '#c4b7a1', macro: 0.25, moss: { amt: 0.12, up: 0.9, cavity: 0.5, tint: '#8a915e' } }),
    pole: spMat({ set: 'paintwood', m: 1.2, tint: '#f4f1ea', gain: 2.6, macro: 0.15 }),
    iron: spMat({ set: 'iron', m: 0.6, tint: '#3a3633', metal: 0.55 }),
    shot: spMat({ set: 'iron', tri: true, m: 0.5, tint: '#2c2a28', metal: 0.6, rough: 0.8 }),
    brass: spMat({ set: 'brass', m: 0.5, tint: '#c9a45a', metal: 0.85 }),
    rope: spMat({ set: 'rope', m: 0.32, tint: '#cdb98f' }),
  };
}
export type FortMats = ReturnType<typeof fortMats>;

// ------------------------------------------------------------------------------------------------ GLB frames
const _rc = new THREE.Raycaster(); const _ds = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const rayMeshes = new WeakMap<GlbNode, THREE.Mesh[]>();
const castMemo = new WeakMap<GlbNode, Map<string, number>>();   // the kit never changes: every ray is cast once
/** a source node placed in piece space (centred on its module, base on y = 0) + ray queries against it */
class Frame {
  M: THREE.Matrix4; Mi: THREE.Matrix4; meshes: THREE.Mesh[];
  constructor(readonly node: GlbNode, readonly x: number, z: number, ry: number, c: THREE.Vector3 = node.box.getCenter(V())) {
    this.M = mat(x, 0, z, ry).multiply(new THREE.Matrix4().makeTranslation(-c.x, -node.box.min.y, -c.z));
    this.Mi = this.M.clone().invert();
    let ms = rayMeshes.get(node);
    if (!ms) { ms = node.parts.map((p) => new THREE.Mesh(p.geo, _ds)); for (const m of ms) m.updateMatrixWorld(true); rayMeshes.set(node, ms); }
    this.meshes = ms;
  }
  /** distance from piece-space point p along direction d to the stone (Infinity if it misses) */
  cast(p: THREE.Vector3, d: THREE.Vector3, far = 200) {
    const o = p.clone().applyMatrix4(this.Mi), dd = d.clone().transformDirection(this.Mi);
    let memo = castMemo.get(this.node); if (!memo) castMemo.set(this.node, (memo = new Map()));
    const key = [o.x, o.y, o.z, dd.x, dd.y, dd.z, far].map((v) => v.toFixed(3)).join(',');
    let r = memo.get(key);
    if (r === undefined) { _rc.set(o, dd); _rc.far = far; const h = _rc.intersectObjects(this.meshes, false); r = h.length ? h[0].distance : Infinity; memo.set(key, r); }
    return r;
  }
  /** highest stone surface under (x, z) (-Infinity: none) */
  top(x: number, z: number, from = 40) { const d = this.cast(V(x, from, z), V(0, -1, 0), from + 5); return d === Infinity ? -Infinity : from - d; }
}
/** the node's meshes into the Build through the frame (LOD1 uses the decimated twin) */
function addStone(b: Build, file: string, name: string, F: Frame) {
  const node = glbNode(file, name, b.lod1) ?? F.node;
  for (const p of node.parts) b.add(stoneMat(p.maps, /trim/.test(p.mat)), p.geo, F.M, [1, 0.8, 1, 0], { ao: false });
}
/** runs of samples where pred holds: [from, to] in sample coordinates */
function runs(s: number[], y: number[], pred: (y: number) => boolean) {
  const out: [number, number][] = []; let a = -1;
  for (let i = 0; i <= s.length; i++) {
    const on = i < s.length && pred(y[i]);
    if (on && a < 0) a = i; else if (!on && a >= 0) { out.push([s[a], s[i - 1]]); a = -1; }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ cloth
/** rows of a cloth grid with duplicated rows at the white bars' edges (crisp sewn seams, one mesh, vertex colours) */
function clothRows(nv: number, bars: [number, number][], FIELD = BLUE, BAR = WHITE) {
  const cuts = bars.flat();
  const vs = new Set<number>(); for (let j = 0; j <= nv; j++) { const v = j / nv; if (!cuts.some((c) => Math.abs(c - v) < 0.45 / nv)) vs.add(v); }
  const inBar = (v: number) => bars.some(([a, b]) => v > a && v < b);
  const rows: { v: number; c: THREE.Color }[] = [];
  for (const v of [...vs, ...cuts].sort((a, b) => a - b)) {
    if (cuts.includes(v)) { rows.push({ v, c: inBar(v - 1e-4) ? BAR : FIELD }, { v, c: inBar(v + 1e-4) ? BAR : FIELD }); }
    else rows.push({ v, c: inBar(v) ? BAR : FIELD });
  }
  return rows;
}
type ClothFn = (u: number, v: number, out: THREE.Vector3, t: number) => void;
function clothGeo(nu: number, rows: { v: number; c: THREE.Color }[], w: number, h: number, f: ClothFn, t = 0) {
  const W = nu + 1, n = W * rows.length;
  const P = new Float32Array(n * 3), UV = new Float32Array(n * 2), C = new Float32Array(n * 3); const p = V();
  rows.forEach((r, j) => {
    for (let i = 0; i < W; i++) {
      const k = j * W + i; f(i / nu, r.v, p, t); P.set([p.x, p.y, p.z], k * 3); UV.set([(i / nu) * w, r.v * h], k * 2); C.set([r.c.r, r.c.g, r.c.b], k * 3);
    }
  });
  const idx: number[] = [];
  for (let j = 0; j < rows.length - 1; j++) {
    if (rows[j + 1].v - rows[j].v < 1e-6) continue;   // seam duplicates
    for (let i = 0; i < nu; i++) { const a = j * W + i, b2 = a + 1, c = a + W, d = c + 1; idx.push(a, c, b2, b2, c, d); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.setIndex(idx); g.computeVertexNormals();
  g.userData.cloth = { nu, rows, w, h, f };
  return g;
}
/** banner colours (vertex colours over the linen photo set): field, bars, bar rows (v ranges, 0 = top) */
export interface BannerCols { field: THREE.Color; bar: THREE.Color; bars?: [number, number][] }
/** hanging swallowtail banner: top edge on y = 0 (the rod), u across x, folds toward +z */
function bannerGeo(w: number, h: number, seed: number, lod1: boolean, col?: BannerCols) {
  const tail = h * 0.16; const ph = seed * 1.7;
  const f: ClothFn = (u, v, out) => {
    const hv = h - tail * (1 - Math.abs(2 * u - 1));
    const amp = 0.012 + 0.05 * v; const fold = Math.sin(u * Math.PI * 2 * 2.5 + ph) * amp + Math.sin(u * Math.PI * 2 * 5.2 + ph * 2) * amp * 0.35;
    out.set((u - 0.5) * w * (1 - 0.03 * v), -v * hv, fold + Math.sin(u * Math.PI) * 0.05 * v + (noise3(u * 3, v * 2, seed, 4) - 0.5) * 0.03 * v);
  };
  return clothGeo(lod1 ? 8 : 16, clothRows(lod1 ? 8 : 16, col?.bars ?? [[0.1, 0.17], [0.21, 0.24], [0.78, 0.82]], col?.field, col?.bar), w, h, f);
}
/** the ensign: hoist along the pole (u = 0 at the pole, out along +x), waving with t */
function flagFn(w: number, h: number): ClothFn {
  return (u, v, out, t) => {
    const k = u * u * 0.8 + u * 0.2;
    const wave = Math.sin(u * 7.5 - t * 5.2 + v * 0.8) * 0.22 * k + Math.sin(u * 13 - t * 8.1 + v * 2.1) * 0.06 * k;
    out.set(u * w * (1 - 0.05 * k), -v * h - k * 0.18 + Math.sin(u * 5 - t * 3.3) * 0.04 * k, wave);
  };
}
function flagGeo(w: number, h: number, lod1: boolean) {
  return clothGeo(lod1 ? 10 : 22, clothRows(lod1 ? 6 : 12, [[0.38, 0.62]]), w, h, flagFn(w, h), 0);
}

// ------------------------------------------------------------------------------------------------ dressing helpers
/** banner on an iron rod with brass finials, hung by two ropes from wall eyes; m = rod centre, banner toward +z */
export function banner(b: Build, M: FortMats, m: THREE.Matrix4, w = 1.6, h = 4.2, seed = 1, col?: BannerCols) {
  const g = bannerGeo(w, h, seed, b.lod1, col);
  const mesh = new THREE.Mesh(g, cloth()); mesh.name = 'fort-banner'; mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.applyMatrix4(m.clone().multiply(mat(0, -0.03, 0.02))); b.extras.push(mesh);
  const hw = w / 2 + 0.14;
  b.add(M.iron, tube([V(-hw, 0, 0), V(hw, 0, 0)], 0.026, b.lod1 ? 5 : 8), m, [1, 0, 0, 0], { ao: false });
  for (const s of [-1, 1]) {
    b.add(M.brass, lathe([[0, -0.07], [0.035, -0.05], [0.045, 0], [0.03, 0.04], [0.012, 0.06], [0.02, 0.1], [0, 0.12]], b.lod1 ? 6 : 10), m.clone().multiply(mat(s * (hw + 0.02), 0, 0, 0, 0, -s * Math.PI / 2)), [1, 0, 0, 0], { ao: false });
    const eye = V(s * (w / 2 - 0.1), 0.55, -0.1);
    b.add(M.rope, ropeGeo(V(s * (w / 2 + 0.05), 0, 0), eye, 0.02, 0.012, 6, 4), m, [1, 0, 0, 0], { ao: false });
    b.add(M.iron, tube([V(0, 0, -0.06), V(0, 0, 0.02), V(0, -0.04, 0.05)], 0.014, 5), m.clone().multiply(mat(eye.x, eye.y, eye.z - 0.04)), [1, 0, 0, 0], { ao: false });
  }
}
/** lantern on a wall bracket (m: bracket root on the wall, +z out of the wall) */
function wallLantern(b: Build, M: FortMats, m: THREE.Matrix4) {
  b.add(M.iron, tube([V(0, 0.1, 0), V(0, 0.1, 0.38), V(0, 0.04, 0.46)], 0.016, 6), m, [1, 0, 0, 0], { ao: false });
  b.add(M.iron, tube([V(0, -0.25, 0), V(0, -0.05, 0.22), V(0, 0.1, 0.36)], 0.012, 5), m, [1, 0, 0, 0], { ao: false });
  b.add(M.iron, chamferBox(0.16, 0.42, 0.04, 0.01), m.clone().multiply(mat(0, 0, -0.01)), [1, 0, 0, 0], { ao: false });
  b.model('lantern', m.clone().multiply(mat(0, -0.52, 0.46, 0, 0, 0, 1.75)));
  const p = V(0, -0.3, 0.48).applyMatrix4(m);
  b.info.lights.push({ x: p.x, y: p.y, z: p.z, color: 0xffb46a, intensity: 6, dist: 12, night: true });
  return p;
}
/** cannon run out toward +z of m (carriage on y = 0 of m), with a pyramid of shot and a powder keg beside it */
function gun(b: Build, M: FortMats, m: THREE.Matrix4, extra = true) {
  b.model('cannon', m.clone().multiply(mat(0, 0, 0, 0, 0, 0, 1.35)));
  if (!extra || b.lod1) return;
  const r = 0.085; const ball = lathe(Array.from({ length: 9 }, (_, i) => { const a = -Math.PI / 2 + (i / 8) * Math.PI; return [Math.max(0.0005, Math.cos(a) * r), Math.sin(a) * r]; }), 10);
  const base = m.clone().multiply(mat(1.2, 0, -0.75, 0.3));
  for (let l = 0; l < 3; l++) { const k = 3 - l; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) b.add(M.shot, ball, base.clone().multiply(mat((i - (k - 1) / 2) * 2 * r, r + l * r * Math.SQRT2, (j - (k - 1) / 2) * 2 * r)), [1, 0, 0, 0], { ao: false }); }
  b.model('barrel', m.clone().multiply(mat(-1.2, 0, -1.1, 0.7, 0, 0, 0.85)));
}

// ------------------------------------------------------------------------------------------------ wall
const wallInfo = new Map<string, { merlon: number; emb: number[]; zEdge: number; zW: number; walkY: number; holes: number[]; banners: number[]; zBan: number[] }>();
export function fortWall(b: Build) {
  const o = b.o; const M = fortMats(); const I = b.info;
  const name = o.v === 1 ? 'fort_wall_thin' : 'fort_wall_thick';
  const full = glbNode(FORT_FILE, name), walkN = glbNode(FORT_FILE, 'fort_walkway'), stairN = glbNode(FORT_FILE, 'fort_stairs');
  if (!full || !walkN) return;
  const n = Math.max(1, Math.round((o.n as number) ?? 1));
  const thick = full.box.max.x - full.box.min.x, H = full.box.max.y;
  const c = V((full.box.min.x + full.box.max.x) / 2, 0, full.box.min.z + STEP / 2);
  const L = n * STEP; const hz = thick / 2; const X = (k: number) => (k - (n - 1) / 2) * STEP;
  const F0 = new Frame(full, X(0), 0, -Math.PI / 2, c);
  const wc = V((walkN.box.min.x + walkN.box.max.x) / 2, 0, walkN.box.min.z + STEP / 2); const ww = walkN.box.max.x - walkN.box.min.x;
  // measure the module once (ray casts): the embrasures between the merlon blocks, the inner face at walk height,
  // the walk on the kit's walkway block (laid against the inner face, arcade toward the courtyard), the outer openings
  let W = wallInfo.get(name);
  if (!W) {
    const F = new Frame(full, 0, 0, -Math.PI / 2, c);
    const xs: number[] = [], ys: number[] = [];
    for (let x = -STEP / 2 + 0.15; x <= STEP / 2 - 0.15; x += 0.1) { xs.push(x); ys.push(F.top(x, hz * 0.2)); }
    const merlon = Math.max(...ys);
    const emb = runs(xs, ys, (y) => y < merlon - 0.4 && y > 4).filter(([a, z]) => z - a > 0.5 && z - a < 2.6).map(([a, z]) => (a + z) / 2);
    const xM = xs[ys.indexOf(merlon)];
    let lo = -hz, hi = hz; for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (F.top(xM, m) > 6.95) hi = m; else lo = m; }
    const zEdge = hi;   // inner face reaches walk height (bisection: the face rises monotonically outward)
    const zW = zEdge + 0.04 - ww / 2;
    const walkY = new Frame(walkN, 0, zW, Math.PI / 2, wc).top(0, zW);
    const face: number[] = [], fx: number[] = [];
    for (let x = -STEP / 2 + 0.3; x <= STEP / 2 - 0.3; x += 0.18) { fx.push(x); face.push(F.cast(V(x, 3.6, hz + 4), V(0, 0, -1), 12)); }
    const dFace = Math.min(...face);
    const holes = runs(fx, face, (d) => d > dFace + 0.4).map(([a, z]) => (a + z) / 2);
    const banners = holes.length >= 2 ? holes.slice(1).map((h, i) => (h + holes[i]) / 2) : [-STEP / 4, STEP / 4];
    const zBan = banners.map((x) => { const d = F.cast(V(x, 5.0, hz + 4), V(0, 0, -1), 12); return hz + 4 - (isFinite(d) ? d : 4) + 0.13; });
    W = { merlon, emb, zEdge, zW, walkY, holes, banners, zBan };
    wallInfo.set(name, W);
  }
  const { emb, zEdge, zW, walkY, banners: gaps, zBan } = W;
  const frames: Frame[] = [];
  for (let k = 0; k < n; k++) {
    const F = k === 0 ? F0 : new Frame(full, X(k), 0, -Math.PI / 2, c); frames.push(F); addStone(b, FORT_FILE, name, F);
    addStone(b, FORT_FILE, 'fort_walkway', new Frame(walkN, X(k), zW, Math.PI / 2, wc));
  }
  const zIn = zW - ww / 2, zKerb = zIn + 0.1;
  // stairs up to the walk on the courtyard side (o.stairs)
  if (o.stairs && stairN) {
    const sc = V((stairN.box.min.x + stairN.box.max.x) / 2, 0, stairN.box.min.z + STEP / 2); const sw = stairN.box.max.x - stairN.box.min.x;
    addStone(b, FORT_FILE, 'fort_stairs', new Frame(stairN, X(0), zIn - sw / 2 + 0.02, Math.PI / 2, sc));
    I.walk.push({ x: X(0), z: zIn - sw / 2, w: STEP, d: sw, rot: Math.PI / 2, y0: 0, y1: walkY });
    b.point('stairs', X(0) - STEP / 2 + 1, 0, zIn - sw / 2);
  }
  frames.forEach((F, k) => {
    const ox = F.x;
    if (o.guns !== false) emb.forEach((x, i) => { if (i % 2 === k % 2) gun(b, M, mat(ox + x, walkY, zEdge - 0.75), i % 4 === k % 4); });
    gaps.forEach((x, i) => { if ((i + k) % 2 === 1 && gaps.length > 2) return; banner(b, M, mat(ox + x, 6.7, zBan[i]), 1.55, 4.0, k * 3 + i + 1); });
  });
  // gameplay data
  I.size = [L, hz - zIn + 0.4]; I.h = H;
  I.colliders.push({ type: 'box', x: 0, z: (hz + zIn) / 2, w: L, d: hz - zIn, h: H });
  I.walk.push({ x: 0, z: (zKerb + zEdge) / 2, w: L, d: zEdge - zKerb, y0: walkY });
  b.point('walk_l', -L / 2, walkY, (zKerb + zEdge) / 2).point('walk_r', L / 2, walkY, (zKerb + zEdge) / 2);
  b.point('spawn', 0, 0, zIn - 2.5).point('outside', 0, 0, hz + 3);
  emb.forEach((x, i) => b.point('crenel_' + i, X(0) + x, walkY, zEdge));
  if (o.debug) console.warn('[fort_wall]', JSON.stringify(W));
}

// ------------------------------------------------------------------------------------------------ tower
export function fortTower(b: Build) {
  const o = b.o; const M = fortMats(); const I = b.info; const L1 = b.lod1;
  const full = glbNode(FORT_FILE, 'fort_tower_round'); if (!full) return;
  const F = new Frame(full, 0, 0, 0); addStone(b, FORT_FILE, 'fort_tower_round', F);
  const H = full.box.max.y - full.box.min.y; const R0 = (full.box.max.x - full.box.min.x) / 2;
  // radius of the parapet top + crenels round the circle, roof level, wall face at the door
  let Rt = R0; for (let r = R0; r > 2; r -= 0.05) if (F.top(r, 0) > H - 1.6) { Rt = r; break; }
  const angs: number[] = [], ys: number[] = [];
  for (let a = 0; a < Math.PI * 2; a += 0.02) { angs.push(a); ys.push(F.top(Math.sin(a) * (Rt - 0.3), Math.cos(a) * (Rt - 0.3))); }
  const merlon = Math.max(...ys);
  const cren = runs(angs, ys, (y) => y < merlon - 0.35 && y > 4).map(([a, z]) => (a + z) / 2);
  const roofS: number[] = []; for (let a = 0; a < 6.28; a += 0.4) roofS.push(F.top(Math.sin(a) * Rt * 0.55, Math.cos(a) * Rt * 0.55));
  roofS.sort((p, q) => p - q); const roofY = roofS[Math.floor(roofS.length / 2)];
  let Ri = Rt - 1.2; for (let r = Rt; r > 2; r -= 0.05) if (F.top(Math.sin(0.3) * r, Math.cos(0.3) * r) < roofY + 0.2) { Ri = r; break; }
  // ensign on a white pole stepped on the stair turret (waves per instance, see fortLive)
  const poleH = 8.5; const py = Math.max(roofY, F.top(0, 0));
  b.add(M.wood, chamferBox(1.0, 0.3, 1.0, 0.04), mat(0, py + 0.15, 0, 0.3), [1, 0, 0, 0]);
  b.add(M.iron, chamferBox(0.42, 0.7, 0.42, 0.03), mat(0, py + 0.6, 0, 0.3), [1, 0, 0, 0]);
  b.add(M.pole, lathe([[0.001, -0.1], [0.13, -0.1], [0.12, 1.0], [0.095, poleH * 0.6], [0.06, poleH], [0.001, poleH + 0.01]], L1 ? 8 : 14), mat(0, py, 0), [1, 0, 0, 0]);
  b.add(M.brass, lathe([[0.001, -0.02], [0.08, 0.02], [0.12, 0.12], [0.1, 0.22], [0.05, 0.27], [0.001, 0.28]], L1 ? 8 : 14), mat(0, py + poleH, 0), [1, 0, 0, 0], { ao: false });
  b.add(M.rope, ropeGeo(V(0.09, py + poleH - 0.2, 0), V(0.16, py + 1.2, 0.05), 0.15, 0.011, 10, 4), null, [1, 0, 0, 0], { ao: false });
  b.add(M.iron, chamferBox(0.04, 0.24, 0.06, 0.01), mat(0.14, py + 1.2, 0.05), [1, 0, 0, 0], { ao: false });
  const fw = 4.4, fh = 2.9; const flag = new THREE.Mesh(flagGeo(fw, fh, L1), cloth()); flag.name = 'fort-flag'; flag.castShadow = true;
  flag.position.set(0.1, py + poleH - 0.3, 0); flag.rotation.y = -0.5; flag.userData.flag = { w: fw, h: fh }; b.extras.push(flag);
  b.point('flag', 0, py + poleH, 0);
  // guns in four crenels (nearest to the diagonals), muzzles out
  const want = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];
  for (const w of want) {
    if (!cren.length) break;
    const a = cren.reduce((p, q) => (Math.abs(Math.atan2(Math.sin(q - w), Math.cos(q - w))) < Math.abs(Math.atan2(Math.sin(p - w), Math.cos(p - w))) ? q : p));
    const r = Ri - 1.05; gun(b, M, mat(Math.sin(a) * r, roofY, Math.cos(a) * r, a), !L1);
  }
  // raised door on the +z face above the battered base, reached by a timber stair with a landing
  const sill = 2.7; const zW = 20 - F.cast(V(0, sill + 1.4, 20), V(0, 0, -1), 30);
  const door = glbNode(DOOR_FILE, 'door_frame', L1);
  const dm = mat(0, sill, zW + 0.02);
  for (const nm of ['door_frame', 'door_left', 'door_right']) { const nd = glbNode(DOOR_FILE, nm, L1); if (nd) for (const p of nd.parts) b.add(doorMat(p.maps), p.geo, dm, [1, 0.3, 0, 0], { ao: false }); }
  void door;
  const zB = 20 - F.cast(V(0, 0.2, 20), V(0, 0, -1), 30);   // foot of the batter
  const land = { z0: zB - 0.1, z1: Math.max(zB + 0.1, zW + 1.5) };
  const lw = 2.6; const posts: number[][] = [[-lw / 2, land.z1], [lw / 2, land.z1], [-lw / 2, (land.z0 + land.z1) / 2], [lw / 2, (land.z0 + land.z1) / 2]];
  for (const [x, z] of posts) b.add(M.wood, chamferBox(0.16, sill, 0.16, 0.02), mat(x, sill / 2 - 0.05, z), [1, 0.6, 0, 0]);
  const ld = land.z1 - zW + 0.05;
  const nPl = Math.max(4, Math.round(ld / 0.24));
  for (let i = 0; i < nPl; i++) b.add(M.tread, chamferBox(lw + 0.1, 0.06, ld / nPl - 0.012, 0.008), mat(0, sill - 0.03, zW + 0.03 + (i + 0.5) * (ld / nPl), 0, 0, (noise3(i, 2, 3) - 0.5) * 0.01), [1, 1, 0, 0]);
  for (const s of [-1, 1]) b.add(M.wood, chamferBox(0.12, 0.22, ld, 0.015), mat(s * (lw / 2 - 0.06), sill - 0.17, zW + ld / 2), [1, 0.6, 0, 0]);
  // stair down along +x from the landing's +x side
  const nSt = Math.round(sill / 0.21); const run = nSt * 0.27; const sx0 = lw / 2; const sz = land.z1 - 0.55;
  for (let k = 0; k < nSt; k++) b.add(M.tread, chamferBox(0.28, 0.06, 1.0, 0.008), mat(sx0 + 0.14 + k * 0.27, sill - (k + 1) * (sill / (nSt + 1)) - 0.01, sz), [1, 1, 0, 0]);
  const sl = Math.hypot(run + 0.2, sill); const ang = Math.atan2(sill, run + 0.2);
  for (const s of [-1, 1]) b.add(M.wood, chamferBox(sl, 0.24, 0.07, 0.012), mat(sx0 + (run + 0.2) / 2, sill / 2 - 0.06, sz + s * 0.52, 0, 0, -ang), [1, 0.6, 0, 0]);
  // rails
  const railY = 1.0;
  b.add(M.wood, chamferBox(0.08, 0.08, ld + 0.1, 0.012), mat(-lw / 2, sill + railY, zW + ld / 2), [1, 0.6, 0, 0]);
  b.add(M.wood, chamferBox(lw, 0.08, 0.08, 0.012), mat(0, sill + railY, land.z1), [1, 0.6, 0, 0]);
  for (const [x, z] of [[-lw / 2, land.z1], [lw / 2, land.z1], [-lw / 2, zW + 0.3]]) b.add(M.wood, chamferBox(0.1, railY + 0.05, 0.1, 0.015), mat(x, sill + railY / 2, z), [1, 0.6, 0, 0]);
  b.add(M.wood, chamferBox(sl, 0.07, 0.07, 0.012), mat(sx0 + (run + 0.2) / 2, sill / 2 + railY - 0.05, sz + 0.52, 0, 0, -ang), [1, 0.6, 0, 0]);
  b.add(M.wood, chamferBox(0.09, railY, 0.09, 0.012), mat(sx0 + run + 0.1, railY / 2 + 0.05, sz + 0.52), [1, 0.6, 0, 0]);
  // lanterns either side of the door, a banner above it
  const zL = 20 - F.cast(V(1.6, sill + 2.2, 20), V(0, 0, -1), 30);
  if (!L1) for (const s of [-1, 1]) wallLantern(b, M, mat(s * 1.6, sill + 2.25, zL - 0.02, s * 0.2));
  const zBn = 20 - F.cast(V(0, roofY - 1.0, 20), V(0, 0, -1), 30);
  banner(b, M, mat(0, roofY - 0.55, zBn + 0.12), 1.7, 4.4, 7);
  if (!L1) { b.model('barrel', mat(-2.1, 0, zB + 0.9, 0.4)); b.model('crate', mat(-3.0, 0, zB + 0.6, 1.2)); b.model('barrel', mat(2.4 + run, 0, sz - 0.9, 2.2)); }
  // gameplay data
  I.size = [R0 * 2 + 1, R0 * 2 + 3.5]; I.h = py + poleH + 0.3;
  I.colliders.push({ type: 'circle', x: 0, z: 0, r: R0 - 0.2, h: H });
  I.walk.push({ x: 0, z: 0, w: Ri * 1.7, d: Ri * 1.7, y0: roofY }, { x: 0, z: (zW + land.z1) / 2, w: lw, d: ld, y0: sill },
    { x: sx0 + run / 2 + 0.1, z: sz, w: run + 0.2, d: 1.0, rot: -Math.PI / 2, y0: 0, y1: sill });
  b.point('door', 0, sill, zW + 0.6).point('stairs', sx0 + run + 0.4, 0, sz).point('spawn', sx0 + run + 1.6, 0, sz + 1.2).point('roof', 0, roofY, Ri * 0.5);
  cren.forEach((a, i) => b.point('crenel_' + i, Math.sin(a) * (Ri - 0.4), roofY, Math.cos(a) * (Ri - 0.4)));
  if (o.debug) console.warn('[fort_tower]', JSON.stringify({ H, R0, Rt, Ri, roofY, merlon, cren: cren.length, zW, zB }));
}

// ------------------------------------------------------------------------------------------------ gate
export function fortGate(b: Build) {
  const o = b.o; const M = fortMats(); const I = b.info; const L1 = b.lod1;
  const full = glbNode(FORT_FILE, 'fort_gate'); if (!full) return;
  const thick = full.box.max.x - full.box.min.x, H = full.box.max.y - full.box.min.y, len = full.box.max.z - full.box.min.z;
  const F = new Frame(full, 0, 0, -Math.PI / 2); addStone(b, FORT_FILE, 'fort_gate', F);
  const hz = thick / 2;
  // the passage: jambs either side of x = 0 at shoulder height, the soffit, the floor
  const jl = F.cast(V(0, 1.5, 0), V(-1, 0, 0), 10), jr = F.cast(V(0, 1.5, 0), V(1, 0, 0), 10);
  const cx = (jr - jl) / 2; const pw = jl + jr;
  const floor = Math.max(0, F.top(cx, 0, 2));
  const soffit = 1.5 + F.cast(V(cx, 1.5, hz - 0.2), V(0, 1, 0), 10);
  // CC0 castle doors scaled into the outer end of the passage, leaves ajar (o.open 0..1)
  const s = Math.min((pw - 0.08) / 2.0, (soffit - floor) / 2.95);
  const sy = (soffit - floor - 0.02) / 2.95;
  const dz = hz - 0.45; const dm = mat(cx, floor, dz, 0, 0, 0, (pw - 0.06) / 2.01, sy, s);
  const open = Math.max(0, Math.min(1, (o.open as number) ?? 0.35)) * 1.45;
  const fr = glbNode(DOOR_FILE, 'door_frame', L1); if (fr) for (const p of fr.parts) b.add(doorMat(p.maps), p.geo, dm, [1, 0.3, 0, 0], { ao: false });
  for (const [nm, hx, sg] of [['door_left', -0.99, 1], ['door_right', 0.9, -1]] as [string, number, number][]) {
    const nd = glbNode(DOOR_FILE, nm, L1); if (!nd) continue;
    const lm = dm.clone().multiply(new THREE.Matrix4().makeTranslation(hx, 0, 0)).multiply(new THREE.Matrix4().makeRotationY(-sg * open)).multiply(new THREE.Matrix4().makeTranslation(-hx, 0, 0));
    for (const p of nd.parts) b.add(doorMat(p.maps), p.geo, lm, [1, 0.3, 0, 0], { ao: false });
  }
  // walk on top (the parapet walk behind the merlons)
  const prof: number[] = []; for (let z = -hz + 0.15; z <= hz - 0.15; z += 0.1) prof.push(F.top(cx + pw / 2 + 0.8, z));
  const walkY = Math.min(...prof.filter((y) => y > soffit + 0.5));
  // banners either side of the gate, lanterns on the jambs
  const xb = pw / 2 + (len / 2 - pw / 2) * 0.58;
  for (const sg of [-1, 1]) {
    const x = cx + sg * xb; const zf = hz + 4 - F.cast(V(x, 4.5, hz + 4), V(0, 0, -1), 12);
    banner(b, M, mat(x, soffit + 0.75, (isFinite(zf) ? zf : hz) + 0.13), 1.1, 4.3, sg + 4);
    const xl = cx + sg * (pw / 2 + 0.32); const zl = hz + 4 - F.cast(V(xl, 3.0, hz + 4), V(0, 0, -1), 12);
    if (!L1) wallLantern(b, M, mat(xl, 3.0, (isFinite(zl) ? zl : hz) - 0.02));
  }
  if (!L1) { b.model('crate', mat(cx - pw / 2 - 1.4, 0, hz + 1.2, 0.3)); b.model('barrel', mat(cx + pw / 2 + 1.3, 0, hz + 0.9, 1.1)); b.model('barrel', mat(cx + pw / 2 + 1.9, 0, hz + 1.5, 2.3)); }
  // gameplay data
  I.size = [len, thick + 1]; I.h = H;
  const side = (len - pw) / 2;
  for (const sg of [-1, 1]) I.colliders.push({ type: 'box', x: cx + sg * (pw / 2 + side / 2), z: 0, w: side, d: thick, h: H });
  I.walk.push({ x: cx, z: 0, w: pw, d: thick, y0: floor }, { x: 0, z: 0, w: len, d: Math.max(0.8, thick - 1.2), y0: walkY });
  b.point('gate', cx, floor, 0).point('outside', cx, 0, hz + 3).point('inside', cx, 0, -hz - 3).point('spawn', cx, 0, hz + 5).point('walk', 0, walkY, 0);
  if (o.debug) console.warn('[fort_gate]', JSON.stringify({ thick, H, len, jl, jr, pw, cx, floor, soffit, s, sy, walkY }));
}

// ------------------------------------------------------------------------------------------------ live
const shown = (o: THREE.Object3D | null) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
/** per instance: the ensign gets its own geometry and waves (only while visible) */
export function fortLive(g: THREE.Group, _info: SetpieceInfo, o: SetpieceOpts) {
  const flags: THREE.Mesh[] = []; g.traverse((c) => { if (c.name === 'fort-flag') flags.push(c as THREE.Mesh); });
  let t = (o.seed ?? 1) * 1.37; let acc = 0;
  for (const f of flags) {
    const src = f.geometry; f.geometry = src.clone(); f.geometry.userData = src.userData;
    f.userData.tick = (dt: number) => {
      t += dt; acc += dt;
      if (acc < 1 / 30 || !shown(f)) return; acc = 0;
      const cd = f.geometry.userData.cloth as { nu: number; rows: { v: number }[]; f: ClothFn };
      const P = f.geometry.attributes.position as THREE.BufferAttribute; const p = V(); const W = cd.nu + 1;
      cd.rows.forEach((r, j) => { for (let i = 0; i < W; i++) { cd.f(i / cd.nu, r.v, p, t); P.setXYZ(j * W + i, p.x, p.y, p.z); } });
      P.needsUpdate = true; f.geometry.computeVertexNormals();
    };
  }
}
