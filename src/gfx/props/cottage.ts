// Handcrafted island cottages, learning from the owner's Lerfolese village (src/models/village.js: rubble plinths, tile
// roofs, planked doors with ledges and iron straps, planked shutters on hinges, stone sills, chimneys with tile caps,
// outside stairs, verandas, benches and pots) and re-dressed as our own pirate-tropical port: lime-washed plaster in
// sun-faded pastels with painted weathering (rising damp, salt bloom, eave grime, rain streaks under sills and spouts,
// spalled and patched plaster), pan-and-cover terracotta courses or layered palm thatch with a sagging ridge,
// salt-bleached clapboard, rope, nets, oars, pots of plants. Every house grows from its seed: gable to the eave or to
// the street, jettied timber upper floor, side annex, veranda, balcony, outside stair, chimney stack or breast, clutter.
// Origin = floor centre at ground level, door faces +z. Far builds: plain block + corrugated roof.
import * as THREE from 'three';
import { prim, mat4, type Kit, type Surf } from './kit';
import { type KitSet, type PropInfo, V, h1 } from './core';
import { putModel } from './glb';
import type { TexKey } from '../tex';
import type { ModelName } from '../models';
import type { FloraKind } from './flora';
import { lanternBody } from './items';
import { hangSign, awning, tileRoof } from './town';

export interface CottageOpts {
  w?: number; d?: number; h?: number; floors?: number; seed?: number; far?: boolean; lit?: boolean;
  /** 'gable' = tile (legacy) */
  roof?: 'tile' | 'gable' | 'thatch' | 'flat';
  style?: 'lime' | 'stone' | 'timber' | 'mixed';
  /** ridge axis: 'x' eaves to the street, 'z' gable to the street */
  ridge?: 'x' | 'z';
  wall?: string; trim?: string; door?: string; plinth?: number; walls?: TexKey;
  sign?: TexKey; awning?: TexKey; chimney?: boolean; balcony?: boolean;
  /** side annex (-1 left, 1 right, 0 none), front veranda, outside stair (flat roofs) */
  annex?: -1 | 0 | 1; porch?: boolean; stair?: boolean;
  /** party walls: -1 left, 1 right, 2 both (no windows, annex or clutter there) */
  against?: -1 | 1 | 2;
  /** 0..1 hand-placed clutter; 0 poor (boarded, patched, thatch) .. 1 tidy */
  clutter?: number; wealth?: number; doorX?: number;
}

const TAU = Math.PI * 2, HP = Math.PI / 2;
const c01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const n1 = (x: number, s: number) => { const i = Math.floor(x), f = x - i, t = f * f * (3 - 2 * f); return h1(s, i) * (1 - t) + h1(s, i + 1) * t; };
const n2 = (x: number, y: number, s: number) => { const j = Math.floor(y), f = y - j, t = f * f * (3 - 2 * f); return n1(x, s + j * 57.3) * (1 - t) + n1(x, s + (j + 1) * 57.3) * t; };
function rngOf(seed: number) { let s = Math.floor(Math.abs(seed) * 7919 + 104729) % 2147483647 || 1; return () => { s = (s * 48271) % 2147483647; return s / 2147483647; }; }
const V2 = (x: number, y: number) => new THREE.Vector2(x, y);
const col = (hex: string, f: number) => new THREE.Color(hex).multiplyScalar(f);

// sun-faded lime washes, shutter paints, terracotta, thatch, bleached timber, painted clapboard
const LIME = ['#f0e8d8', '#f3dfbd', '#eed0b8', '#f2e6cc', '#d4e2e6', '#efe2ae', '#e9d4cc', '#f6f0e4', '#eacda4', '#f0d8c0'];
const PAINT = ['#2f7f84', '#7e2f28', '#5f8a5c', '#c08a32', '#2f4a6a', '#3f7fa6', '#8a8a74', '#2b6650', '#a2482e', '#6a4c8a'];
const TERRA = ['#d0744a', '#c4683f', '#d98c5c', '#bc6a46', '#cf7f58'];
const THATCH = ['#e2cf9c', '#d6c090', '#cbbb8e', '#ddc996'];
const TIMBER = ['#d9d3c6', '#cbc2b1', '#c4b8a4', '#d8ccb8'];
const PASTEL = ['#9cc8cc', '#bcd4a4', '#ecc888', '#e0a898', '#a8bcdc', '#f0e4cc'];
const STONE_T = ['#d6cebf', '#cbc2b2', '#e0d8c8', '#c6bcac'];
const IRON: Surf = { t: 'ironDark' };
const BEAM = (c = '#8a7a64', jit = 0.08): Surf => ({ t: 'beam', c, jit });
const PLANTS: FloraKind[] = ['calathea_a', 'calathea_b', 'calathea_c', 'calathea_d', 'anthurium_a', 'anthurium_b', 'anthurium_c', 'anthurium_d', 'anthurium_e', 'fern_a', 'fern_b'];

// ---------------------------------------------------------------- weathering
interface Weather { seed: number; damp: number; salt: number; grime: number; streaks: { x: number; y: number; w: number }[] }
/** per-vertex wall paint (local grid coords -0.5..0.5): mottling, rising damp + salt fringe, eave grime, rain streaks */
function wallShade(L: number, H: number, wx: Weather, y0: number) {
  return (lx: number, ly: number): [number, number, number] => {
    const x = lx * L, yl = (ly + 0.5) * H, y = yl + y0, top = H - yl;
    const m = n2(x * 0.55 + 7, y * 0.55, wx.seed) - 0.5, m2 = n2(x * 2.1, y * 1.7, wx.seed + 5) - 0.5;
    let r = 1.22 + m * 0.12 + m2 * 0.04, g = r, b = 1.2 + m * 0.1 + m2 * 0.04; // lift: the plaster photo is mid-grey
    const tide = 0.3 + wx.damp * (0.35 + 0.55 * n1(x * 0.9 + 3, wx.seed + 11));
    const kd = c01((tide + 0.1 - y) / 0.35) * Math.min(1, wx.damp * 1.4); r *= 1 - 0.3 * kd; g *= 1 - 0.25 * kd; b *= 1 - 0.36 * kd;
    const ks = Math.max(0, 1 - Math.abs(y - tide - 0.2) / 0.18) * wx.salt; r *= 1 + 0.08 * ks; g *= 1 + 0.09 * ks; b *= 1 + 0.11 * ks;
    const kg = c01(1 - top / 0.8) ** 2 * wx.grime; r *= 1 - 0.24 * kg; g *= 1 - 0.24 * kg; b *= 1 - 0.2 * kg;
    for (const s of wx.streaks) {
      const dx = Math.abs(x - s.x) / s.w; if (dx >= 1 || yl > s.y) continue;
      const k = (1 - dx * dx) * c01(1 - (s.y - yl) / 1.5) * 0.22 * (0.6 + 0.8 * n1(x * 9, wx.seed + 2)); r *= 1 - k; g *= 1 - k * 0.96; b *= 1 - k * 0.88;
    }
    return [r, g, b];
  };
}
function blob(r: () => number, rx: number, ry: number, n = 10) { const pts: THREE.Vector2[] = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, k = 0.62 + r() * 0.48; pts.push(V2(Math.cos(a) * rx * k, Math.sin(a) * ry * k)); } return new THREE.Shape(pts); }

// ---------------------------------------------------------------- roofs (slope space: x along the eave, z down-slope from the ridge, y out of the roof)
let HB: THREE.BufferGeometry | null = null;
/** unit half-barrel tile: length 1 along x, radius 1, hump up */
function halfBarrel() {
  if (HB) return HB; const seg = 5, pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI; const y = Math.sin(a), z = Math.cos(a); for (const x of [-0.5, 0.5]) { pos.push(x, y, z); nrm.push(0, y, z); } }
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  HB = new THREE.BufferGeometry(); HB.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); HB.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); HB.setIndex(idx); return HB;
}
const PROF = [[0, 0], [0.3, 0.04], [0.5, 0.12], [0.7, 0.04]];
const TV: [number, number, number][] = [[1, 1, 1], [1.08, 1.03, 0.97], [0.9, 0.86, 0.84], [1.13, 1.05, 0.95], [0.84, 0.8, 0.78], [1.08, 1.14, 1.2], [1, 0.93, 0.88], [0.96, 0.97, 1]];
type Sag = (x: number, z: number) => number;
/** pan-and-cover courses: each course steps out at its butt (tile ends), per-tile wander + colour, lichen with age */
function tileSlopeGeo(W: number, L: number, seed: number, age: number, sag: Sag) {
  const n = Math.max(2, Math.round(W / 0.4)), pw = W / n, Cc = 0.5, nc = Math.max(1, Math.ceil(L / Cc)), T = 0.032, NP = n * 4 + 1;
  const pos: number[] = [], cl: number[] = [], idx: number[] = [];
  const tcol = (c: number, id: number) => { const v = TV[Math.floor(h1(seed + c * 31.7, id * 1.37 + 0.5) * TV.length) % TV.length]; return h1(seed + c * 3.3, id * 2.1 + 9) < age * 0.22 ? [v[0] * 0.74, v[1] * 1.02, v[2] * 1.05] : v; };
  for (let c = 0; c < nc; c++) {
    const zb = L - c * Cc, zt = Math.max(-0.03, zb - Cc - 0.07), b0 = pos.length / 3;
    for (let ring = 0; ring < 4; ring++) {
      const z = ring < 3 ? zb : zt;
      for (let i = 0; i < NP; i++) {
        const last = i === NP - 1, pi = last ? n - 1 : Math.floor(i / 4), q = last ? 0 : i % 4;
        let x = last ? W / 2 : -W / 2 + (pi + PROF[q][0]) * pw, y = PROF[q][1];
        if (q) { x += (h1(seed + c * 13.1, pi) - 0.5) * (ring === 3 ? 0.012 : 0.03); y += (h1(seed + c * 7.7, pi + 50) - 0.5) * 0.022; }
        if (ring === 1 || ring === 2) y += T;
        pos.push(x, y - sag(x, z), z);
        const tc = tcol(c, q ? pi * 2 : (last ? n : pi) * 2 + 1); const sh = ring < 2 ? 0.8 : ring === 3 ? 0.9 : 1; cl.push(tc[0] * sh, tc[1] * sh, tc[2] * sh);
      }
    }
    for (let i = 0; i < NP - 1; i++) { const a = b0 + i; idx.push(a, a + 1, a + NP + 1, a, a + NP + 1, a + NP); const f = a + 2 * NP; idx.push(f, f + 1, f + NP + 1, f, f + NP + 1, f + NP); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** layered palm thatch: thick courses with ragged butts, lumpy, darker fibre ends */
function thatchSlopeGeo(W: number, L: number, seed: number, sag: Sag) {
  const Cc = 0.5, nc = Math.max(1, Math.ceil(L / Cc)), T = 0.14, nx = Math.max(3, Math.round(W / 0.3)), NP = nx + 1;
  const pos: number[] = [], cl: number[] = [], idx: number[] = [];
  for (let c = 0; c < nc; c++) {
    const zb0 = L - c * Cc, b0 = pos.length / 3; const cv = 1 + (h1(seed, c * 3.1) - 0.5) * 0.12;
    for (let ring = 0; ring < 4; ring++) for (let i = 0; i < NP; i++) {
      const x = -W / 2 + (i / nx) * W; const rag = (h1(seed + c * 5.1, i * 1.9) - 0.5) * 0.16 + (c === 0 ? (h1(seed, i * 3.3) - 0.5) * 0.1 : 0);
      const z = ring < 3 ? Math.min(L + 0.06, zb0 + rag) : Math.max(-0.05, zb0 - Cc - 0.12); const lump = (n2(x * 1.4, c * 0.9, seed) - 0.5) * 0.08;
      const y = lump + (ring === 1 || ring === 2 ? T : 0); pos.push(x, y - sag(x, z), z);
      const sh = (ring < 2 ? 0.66 : ring === 3 ? 0.84 : 1) * cv * (1 + (h1(seed + c, i) - 0.5) * 0.1); cl.push(sh, sh, sh * 0.97);
    }
    for (let i = 0; i < NP - 1; i++) { const a = b0 + i; idx.push(a, a + 1, a + NP + 1, a, a + NP + 1, a + NP); const f = a + 2 * NP; idx.push(f, f + 1, f + NP + 1, f, f + NP + 1, f + NP); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** soffit boards under the slope (seen from the street), sagging with it, facing down */
function soffitGeo(W: number, L: number, sag: Sag) {
  const nx = 6, nz = Math.max(2, Math.ceil(L / 0.6)); const pos: number[] = [], idx: number[] = [], nrm: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = -W / 2 + (i / nx) * W, z = -0.03 + (j / nz) * (L + 0.03); pos.push(x, -0.02 - sag(x, z), z); nrm.push(0, -1, 0); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(idx); return g;
}
type RoofKind = 'tile' | 'thatch';
/** one slope in slope space (call inside k.with(slope matrix)): covering, soffit, verge boards, fascia, rafter tails */
function slope(k: Kit, kind: RoofKind, W: number, L: number, seed: number, tint: string, age: number, sag: Sag, o: { rafters?: number; verge?: boolean } = {}) {
  k.add(kind === 'tile' ? tileSlopeGeo(W, L, seed, age, sag) : thatchSlopeGeo(W, L, seed, sag), { t: kind === 'tile' ? 'plaster' : 'thatch', c: tint, uv: 'box' });
  k.add(soffitGeo(W, L, sag), { t: 'wood', c: '#9a8a76', uv: 'box' });
  if (o.verge !== false) for (const sx of [-1, 1]) {
    if (kind === 'tile') k.box(0.05, 0.17, L + 0.02, BEAM('#8f8270'), sx * (W / 2 + 0.02), -0.02, L / 2);
    else k.box(0.14, 0.24, L + 0.05, { t: 'thatch', c: tint }, sx * (W / 2 - 0.03), 0.04, L / 2);
  }
  k.box(W, 0.15, 0.045, BEAM('#8f8270'), 0, -0.08, L - 0.02);
  if (o.rafters) for (let x = -W / 2 + 0.3; x < W / 2 - 0.1; x += 0.58) k.box(0.075, 0.11, o.rafters, BEAM('#7a6c5a'), x, -0.09, L - o.rafters / 2 - 0.04);
}
interface RoofSpec { W: number; D: number; top: number; kind: RoofKind; pitch: number; over: number; overG: number; sagR: number; bow: number; seed: number; tint: string; age: number; gable: Surf | null }
/** gable roof over a W x D footprint (ridge along local x) whose wall tops are at `top` */
function gableRoof(k: Kit, R: RoofSpec) {
  const { W, D, top, pitch: p } = R; const L = (D / 2 + R.over) / Math.cos(p) + 0.03, WT = W + 2 * R.overG;
  const ridgeY = top + Math.tan(p) * (D / 2) + (R.kind === 'thatch' ? 0.2 : 0.1);
  const sag: Sag = (x, z) => { const s = Math.sin(Math.PI * c01(x / WT + 0.5)); return R.sagR * s * (1 - z / L) + R.bow * s * Math.sin(Math.PI * c01(z / L)) + (n1(x * 1.3 + z * 0.4, R.seed) - 0.5) * 0.03; };
  for (const side of [1, -1]) k.with(mat4(0, ridgeY, 0, p, side > 0 ? 0 : Math.PI, 0), () => slope(k, R.kind, WT, L, R.seed + (side > 0 ? 0 : 17), R.tint, R.age, sag, { rafters: R.over / Math.cos(p) + 0.12 }));
  if (R.gable) { const sh = new THREE.Shape([V2(-D / 2, 0), V2(D / 2, 0), V2(D / 2, 0.08), V2(0, ridgeY - top - 0.05), V2(-D / 2, 0.08)]); for (const sx of [-1, 1]) k.extrude(sh, 0.02, R.gable, sx * W / 2 - 0.01, top - 0.002, 0, 0, HP, 0); }
  for (const sz of [-1, 1]) k.box(W + 0.1, 0.14, 0.14, BEAM('#7d6e5c'), 0, top + 0.05, sz * (D / 2 - 0.06));
  const yr = (x: number) => ridgeY - sag(x, 0) * Math.cos(p);
  if (R.kind === 'tile') for (let x = -WT / 2 + 0.2; x < WT / 2; x += 0.4) {
    const y = yr(x); k.box(0.4, 0.07, 0.24, { t: 'plaster', c: '#ded6c6', jit: 0.05 }, x, y + 0.02, 0);
    k.add(halfBarrel(), { t: 'plaster', c: R.tint, jit: 0.1 }, mat4(x, y + 0.05, 0, (h1(R.seed, x * 7.3) - 0.5) * 0.06, (h1(R.seed, x * 3.1) - 0.5) * 0.05, 0, 0.46, 0.15, 0.17));
  } else {
    const pts: THREE.Vector3[] = []; for (let i = 0; i <= 6; i++) { const x = -WT / 2 + (i / 6) * WT; pts.push(V(x, yr(x) + 0.05, 0)); }
    k.tube(pts, 0.2, { t: 'thatch', c: R.tint }, 7);
    for (let x = -WT / 2 + 0.35; x < WT / 2 - 0.2; x += 0.62) { const y = yr(x) + 0.05; const ring: THREE.Vector3[] = []; for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; ring.push(V(x, y + Math.sin(a) * 0.205, Math.cos(a) * 0.205)); } k.tube(ring, 0.014, { t: 'rope' }, 3, true); }
  }
  return { ridgeY, yr, sag, L, WT };
}
/** single-pitch (lean-to) roof: its high edge at the origin, falling along +z; width W, horizontal depth Dh */
function leanTo(k: Kit, kind: RoofKind, W: number, Dh: number, pitch: number, seed: number, tint: string, age: number) {
  const L = Dh / Math.cos(pitch); const sag: Sag = (x, z) => 0.04 * Math.sin(Math.PI * c01(x / W + 0.5)) * Math.sin(Math.PI * c01(z / L));
  k.with(mat4(0, 0, 0, pitch, 0, 0), () => slope(k, kind, W, L, seed, tint, age, sag));
  k.box(W, 0.12, 0.1, { t: 'plaster', c: '#e2dacb' }, 0, 0.02, 0.02); // mortar flashing against the wall
}
function chimney(k: Kit, info: PropInfo, x: number, z: number, y0: number, y1: number, lime: string, tint: string, seed: number) {
  const H = y1 - y0; k.add(prim.box(), { t: 'plaster', c: lime, shade: (_x, ly) => 1 - 0.55 * c01(ly + 0.1) ** 2 }, mat4(x, y0 + H / 2, z, 0, (h1(seed, 3) - 0.5) * 0.06, 0, 0.56, H, 0.5));
  k.box(0.7, 0.07, 0.64, { t: 'stone', c: '#d8d0c4' }, x, y1 + 0.035, z);
  for (const s of [-1, 1]) k.box(0.34, 0.03, 0.6, { t: 'plaster', c: tint, jit: 0.08 }, x + s * 0.12, y1 + 0.2, z, 0, 0, -s * 0.7);
  for (const s of [-1, 1]) k.box(0.08, 0.13, 0.08, { t: 'plaster', c: tint }, x + s * 0.2, y1 + 0.12, z);
  info.fx.push({ kind: 'smoke', ...V(x, y1 + 0.4, z).applyMatrix4(k.top) });
}

// ---------------------------------------------------------------- doors, windows
function plankDoor(k: Kit, w: number, h: number, floor: number, o: { paint: string | null; open: number; stone: boolean; stoneC: string; r: () => number }) {
  const r = o.r; const leaf: Surf = o.paint ? { t: 'paintWhite', c: o.paint, jit: 0.08, rot: true } : { t: 'wood', c: '#c0b09a', jit: 0.1, rot: true };
  k.box(w + 0.02, h + 0.02, 0.03, { t: 'woodDark', c: '#2e241c' }, 0, h / 2, -0.04);
  if (o.stone) {
    let y = 0, i = 0; while (y < h - 0.05) { const big = i++ % 2 === 0, hh = Math.min(0.3 + r() * 0.12, h - y); for (const sx of [-1, 1]) k.box(big ? 0.3 : 0.2, hh - 0.015, 0.09, { t: 'stone', c: o.stoneC, jit: 0.07 }, sx * (w / 2 + (big ? 0.15 : 0.1)), y + hh / 2, 0.035); y += hh; }
    k.box(w + 0.62, 0.26, 0.12, { t: 'stone', c: o.stoneC, jit: 0.05 }, 0, h + 0.13, 0.04);
  } else {
    for (const sx of [-1, 1]) k.box(0.13, h + 0.05, 0.1, BEAM('#8c7c66'), sx * (w / 2 + 0.065), h / 2, 0.04);
    k.box(w + 0.5, 0.17, 0.13, BEAM('#7c6c58'), (r() - 0.5) * 0.08, h + 0.085, 0.05, 0, 0, (r() - 0.5) * 0.04);
  }
  k.at(-w / 2 + 0.01, 0, 0, o.open, () => {
    const nb = w > 0.92 ? 5 : 4, bw = (w - 0.02) / nb;
    for (let i = 0; i < nb; i++) { const bh = h - 0.03 - r() * 0.03; k.box(bw - 0.008, bh, 0.04, leaf, bw * (i + 0.5), bh / 2 + 0.01, 0); }
    for (const yy of [0.2, 0.8]) k.box(w - 0.12, 0.11, 0.03, leaf, w / 2, h * yy, 0.034);
    k.beam(V(0.1, h * 0.2 + 0.06, 0.034), V(w - 0.12, h * 0.8 - 0.06, 0.034), 0.028, 0.1, leaf);
    for (const yy of [0.2, 0.8]) { k.box(w * 0.66, 0.04, 0.012, IRON, w * 0.33, h * yy, 0.056); k.box(0.06, 0.06, 0.012, IRON, w * 0.66, h * yy, 0.056, 0, 0, Math.PI / 4); }
    const ring: THREE.Vector3[] = []; for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; ring.push(V(w - 0.15 + Math.cos(a) * 0.05, h * 0.47 + Math.sin(a) * 0.05, 0.065)); } k.tube(ring, 0.008, IRON, 3, true);
    k.box(0.07, 0.13, 0.012, IRON, w - 0.15, h * 0.52 + 0.06, 0.052);
  });
  // worn stone steps up to the floor
  const n = Math.max(1, Math.round(floor / 0.18)); for (let i = 0; i < n; i++) k.boxB(w + 0.45 + i * 0.1, floor * (1 - i / n), 0.33, { t: 'stone', c: o.stoneC, jit: 0.06 }, (r() - 0.5) * 0.04, -floor, 0.165 + i * 0.33, (r() - 0.5) * 0.05);
}
type Shut = 'open' | 'one' | 'closed' | 'askew' | 'boarded' | 'none';
function windowAt(k: Kit, ks: KitSet, info: PropInfo, w: number, h: number, o: { paint: string; lit: boolean; shut: Shut; stoneSill: boolean; stoneC: string; flower: boolean; r: () => number }) {
  const r = o.r; const sh: Surf = { t: 'paintWhite', c: o.paint, jit: 0.09, rot: true };
  k.plane(w, h, { t: o.lit ? 'window' : 'windowDark', e: o.lit ? 1.2 : 0 }, 0, 0, 0.012);
  const fr: Surf = { t: 'paintWhite', c: r() < 0.5 ? '#ece6da' : o.paint, jit: 0.05 };
  for (const sx of [-1, 1]) k.box(0.075, h + 0.15, 0.09, fr, sx * (w / 2 + 0.03), 0, 0.03);
  k.box(w + 0.2, 0.075, 0.09, fr, 0, h / 2 + 0.035, 0.03);
  k.box(0.035, h, 0.04, fr, 0, 0, 0.02); k.box(w, 0.035, 0.04, fr, 0, 0, 0.02);
  k.box(w + 0.34, 0.13, 0.1, BEAM('#857560'), (r() - 0.5) * 0.04, h / 2 + 0.14, 0.045, 0, 0, (r() - 0.5) * 0.03);
  if (o.stoneSill) k.box(w + 0.26, 0.075, 0.2, { t: 'stone', c: o.stoneC, jit: 0.06 }, 0, -h / 2 - 0.05, 0.08, 0, 0, (r() - 0.5) * 0.03);
  else k.box(w + 0.22, 0.06, 0.16, BEAM('#9a8a72'), 0, -h / 2 - 0.045, 0.07);
  const leafAt = (sx: number, ang: number, roll = 0) => k.at(sx * (w / 2 + 0.06), 0, 0.075, sx * ang, () => {
    const lw = w / 2 + 0.03; for (let i = 0; i < 3; i++) k.box(lw / 3 - 0.006, h + 0.04 - r() * 0.03, 0.03, sh, -sx * (lw / 3) * (i + 0.5), 0, 0);
    for (const yy of [-0.3, 0.3]) { k.box(lw - 0.06, 0.08, 0.022, sh, -sx * lw / 2, h * yy, -0.026); k.box(0.2, 0.03, 0.01, IRON, -sx * 0.09, h * yy, 0.02); }
  }, 0, roll);
  const open = () => (r() < 0.6 ? Math.PI - 0.05 - r() * 0.08 : 1.5 + r() * 1.2);
  if (o.shut === 'open') { leafAt(1, open()); leafAt(-1, open()); }
  else if (o.shut === 'one') { const s = r() < 0.5 ? 1 : -1; leafAt(s, open()); leafAt(-s, 0.04); }
  else if (o.shut === 'closed') { leafAt(1, 0.03); leafAt(-1, 0.05); }
  else if (o.shut === 'askew') { leafAt(1, open()); leafAt(-1, 2.2 + r() * 0.5, 0.22); }
  else if (o.shut === 'boarded') for (let i = 0; i < 3; i++) k.box(w + 0.28, 0.12, 0.025, BEAM(TIMBER[i % 4], 0.1), 0, (i - 1) * h * 0.32, 0.09, 0, 0, (r() - 0.5) * 0.35);
  if (o.flower) {
    lp(ks, info, 'planter', 0, -h / 2 - 0.01, 0.27, 0, [w / 0.91, 0.75, 0.75]);
    for (const fx of [-0.25, 0.25]) { cardPlant(ks, k.top.clone().multiply(mat4(fx * w, -h / 2 + 0.28, 0.27, 0, r() * TAU, 0, 0.5 + r() * 0.15)), r() * 99); }
  }
}


// ---------------------------------------------------------------- low-poly clutter (kit-built: a cottage carries dozens of these)
/** stands in for the GLB clutter (barrel 3k, crate 2k, planter 2k tris): the same props at 60-250 tris, same signature as
 *  putModel (local to ks.solid's current transform) */
function lp(ks: KitSet, info: PropInfo, name: string, x = 0, y = 0, z = 0, ry = 0, s: number | [number, number, number] = 1, tint?: string, tilt?: THREE.Euler) {
  const k = ks.solid; const [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s;
  const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry).multiply(new THREE.Quaternion().setFromEuler(tilt ?? new THREE.Euler())), V(sx, sy, sz));
  const sd = Math.abs(x * 13.1 + z * 7.7 + ry * 3.3);
  const c = (hex: string) => tint ?? hex;
  k.with(m, () => {
    switch (name) {
      case 'barrel': {
        k.lathe([[0.001, 0.02], [0.26, 0.02], [0.31, 0.2], [0.33, 0.43], [0.31, 0.66], [0.26, 0.84], [0.001, 0.84]], 9, { t: 'wood', c: c('#b08a62'), jit: 0.08 });
        for (const yy of [0.12, 0.7]) k.lathe([[0.305, yy], [0.325, yy + 0.01], [0.325, yy + 0.07], [0.305, yy + 0.08]], 9, IRON);
        break;
      }
      case 'crate': case 'crate_small': {
        const [w, h, d] = name === 'crate' ? [1.1, 0.46, 0.52] : [0.8, 0.35, 0.4];
        k.boxB(w, h, d, { t: 'wood', c: c('#b89a70'), jit: 0.1 }, 0, 0, 0);
        for (const zz of [-1, 1]) { k.box(w + 0.02, 0.07, 0.03, { t: 'beam', c: '#8a6e50' }, 0, h * 0.5, zz * (d / 2 + 0.01)); k.box(0.07, h, 0.03, { t: 'beam', c: '#8a6e50' }, 0, h / 2, zz * (d / 2 + 0.01), 0, 0, Math.atan2(h, w) * (h1(sd, zz) < 0.5 ? 1 : -1)); }
        break;
      }
      case 'pot': k.lathe([[0.001, 0], [0.15, 0], [0.24, 0.14], [0.26, 0.28], [0.2, 0.42], [0.15, 0.47], [0.18, 0.5], [0.14, 0.5], [0.12, 0.38]], 9, { t: 'roof', c: c(TERRA[Math.floor(h1(sd, 1) * TERRA.length)]), jit: 0.06 }); break;
      case 'vase': k.lathe([[0.001, 0], [0.07, 0], [0.12, 0.1], [0.13, 0.22], [0.08, 0.34], [0.055, 0.4], [0.075, 0.44], [0.05, 0.44]], 8, { t: 'roof', c: c(h1(sd, 2) < 0.5 ? '#c9b49a' : '#d08860'), jit: 0.06 }); break;
      case 'bucket': case 'bucket_b':
        k.lathe([[0.001, 0.01], [0.15, 0.01], [0.18, 0.36], [0.16, 0.36], [0.135, 0.04]], 8, { t: 'wood', c: c('#a88a66') });
        k.lathe([[0.17, 0.25], [0.18, 0.25], [0.183, 0.29], [0.173, 0.29]], 8, IRON); break;
      case 'basket': case 'basket_b': k.lathe([[0.001, 0], [0.13, 0], [0.18, 0.12], [0.2, 0.2], [0.18, 0.2], [0.16, 0.1]], 8, { t: 'straw', c: c('#d8c08a') }); break;
      case 'ladder':
        for (const sx2 of [-0.22, 0.22]) k.box(0.06, 1.34, 0.05, { t: 'beam', c: '#a89070' }, sx2, 0.67, 0, 0, 0, sx2 * 0.03);
        for (let i = 0; i < 5; i++) k.cyl(0.022, 0.022, 0.46, 5, { t: 'beam', c: '#b8a080' }, 0, 0.18 + i * 0.26, 0, 0, 0, HP);
        break;
      case 'planter': {
        k.boxB(0.9, 0.3, 0.34, { t: 'wood', c: c('#9a7a58'), jit: 0.1 }, 0, 0, 0);
        k.box(0.92, 0.04, 0.36, { t: 'beam', c: '#7a5e44' }, 0, 0.3, 0); k.box(0.86, 0.02, 0.3, { t: 'dirt', c: '#6a5040' }, 0, 0.27, 0);
        break;
      }
      default: putModel(ks, info, name as ModelName, 0, 0, 0, 0, 1, tint);
    }
  });
}
const CARD_T: TexKey[] = ['flowerTuft', 'fern', 'flowerTuft', 'jungleLeaf'];
/** a potted / window-box plant as three crossed pixel cards (8 tris per card pair; sways) at the absolute matrix M */
function cardPlant(ks: KitSet, M: THREE.Matrix4, sd: number) {
  const ct = ks.cutout; const rel = ct.top.clone().invert().multiply(M); const t = CARD_T[Math.floor(h1(sd, 4) * CARD_T.length)];
  const tint = t === 'flowerTuft' ? ['#ffffff', '#ffd8e0', '#fff0c0'][Math.floor(h1(sd, 5) * 3)] : '#e8f0d8';
  ct.with(rel, () => { for (let i = 0; i < 3; i++) ct.plane(0.55, 0.5, { t, c: tint, sway: (_x, y) => (y + 0.5) * 0.35 }, 0, 0.22, 0, 0, (i / 3) * Math.PI + h1(sd, i) * 0.3, 0); });
}

// ---------------------------------------------------------------- the cottage
interface Blk { x: number; z: number; w: number; d: number; y0: number; h: number; mat: 'lime' | 'stone' | 'timber'; tint: string }
const faceOf = (b: Blk, f: number) => f === 0 ? { x: b.x, z: b.z + b.d / 2, yaw: 0, L: b.w } : f === 1 ? { x: b.x + b.w / 2, z: b.z, yaw: HP, L: b.d } : f === 2 ? { x: b.x, z: b.z - b.d / 2, yaw: Math.PI, L: b.w } : { x: b.x - b.w / 2, z: b.z, yaw: -HP, L: b.d };
/** house-space point from wall-local (u along the wall, y up, n out of the wall) */
const onFace = (F: ReturnType<typeof faceOf>, u: number, y: number, n: number) => V(F.x + Math.cos(F.yaw) * u + Math.sin(F.yaw) * n, y, F.z - Math.sin(F.yaw) * u + Math.cos(F.yaw) * n);

export function buildCottage(ks: KitSet, o: CottageOpts, info: PropInfo) {
  const seed = o.seed ?? 1, r = rngOf(seed); const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length) % a.length];
  const k = ks.solid;
  const floors = o.floors ?? (r() < 0.4 ? 2 : 1);
  const w = o.w ?? 3.8 + r() * 2.0, d = o.d ?? 3.4 + r() * 1.3, fh = o.h ?? 2.55 + r() * 0.35, base = o.plinth ?? 0.28 + r() * 0.3;
  const wealth = o.wealth ?? 0.25 + r() * 0.7, clut = o.clutter ?? 0.75;
  const roofK: 'tile' | 'thatch' | 'flat' = o.roof === 'gable' ? 'tile' : o.roof ?? (r() < 0.16 ? 'flat' : r() < 0.22 + (1 - wealth) * 0.3 ? 'thatch' : 'tile');
  const style = o.style ?? (floors > 1 && r() < 0.45 ? 'mixed' : r() < 0.1 ? 'timber' : r() < 0.12 ? 'stone' : 'lime');
  const lime = o.wall ?? pick(LIME), paint = o.trim ?? pick(PAINT), doorC = o.door ?? (r() < 0.3 ? null : r() < 0.7 ? paint : pick(PAINT));
  const terra = pick(TERRA), thatch = pick(THATCH), timber = r() < 0.5 ? pick(TIMBER) : pick(PASTEL), stoneC = pick(STONE_T);
  const openL = !(o.against === -1 || o.against === 2), openR = !(o.against === 1 || o.against === 2);
  const sideOpen = (f: number) => (f === 1 ? openR : f === 3 ? openL : true);
  const age = 0.3 + (1 - wealth) * 0.7;
  const wallMat = (m: Blk['mat']) => m;
  if (o.far) return farCottage(ks, info, { w, d, H: fh * floors, base, lime, roof: roofK, terra, thatch, paint });

  // ---- blocks: ground floor, optional jettied timber upper, the roof sits on the top one
  const gmat: Blk['mat'] = style === 'mixed' ? 'lime' : style === 'timber' ? 'timber' : style === 'stone' ? 'stone' : 'lime';
  const ground: Blk = { x: 0, z: 0, w, d, y0: base, h: style === 'mixed' ? fh : fh * floors, mat: gmat, tint: gmat === 'timber' ? timber : lime };
  const jetty = style === 'mixed' ? 0.3 + r() * 0.18 : 0;
  const upper: Blk | null = style === 'mixed' ? { x: 0, z: jetty / 2, w: w + 0.08, d: d + jetty, y0: base + fh, h: fh * (floors - 1), mat: 'timber', tint: timber } : null;
  const blocks = upper ? [ground, upper] : [ground]; const rb = upper ?? ground; const top = base + fh * floors;
  const ridgeZ = roofK !== 'flat' && (o.ridge === 'z' || (o.ridge == null && w < d + 0.8 && r() < 0.55));

  // ---- openings (computed first: their sills streak the walls)
  const doorU = o.doorX ?? (r() - 0.5) * Math.max(0, w - 2.2) * 0.85;
  const balcony = floors > 1 && (o.balcony ?? r() < 0.45) && !o.porch;
  const porch = !balcony && (o.porch ?? (r() < 0.3 && floors === 1));
  type Op = { b: Blk; f: number; u: number; y: number; w: number; h: number; door?: boolean };
  const ops: Op[] = [{ b: ground, f: 0, u: doorU, y: 0, w: 0.95, h: 2.0, door: true }];
  for (const b of blocks) for (let fl = 0; fl < Math.round(b.h / fh); fl++) {
    const lvl = (b === upper ? 1 : 0) + fl; const ww = lvl ? 0.66 + r() * 0.16 : 0.72 + r() * 0.18, hh = lvl ? 0.86 + r() * 0.14 : 0.95 + r() * 0.2; const yc = fl * fh + (lvl ? 1.42 : 1.45);
    const F = faceOf(b, 0); const slots: number[] = []; for (let u = -F.L / 2 + 0.75; u <= F.L / 2 - 0.7; u += 1.2 + r() * 0.25) slots.push(u);
    for (const u of slots) {
      if (lvl === 0 && Math.abs(u - doorU) < 1.0) continue;
      if (lvl === 1 && balcony && Math.abs(u - doorU) < 0.7) continue;
      if (r() < 0.82 + wealth * 0.1) ops.push({ b, f: 0, u, y: yc, w: ww, h: hh });
    }
    if (lvl === 1 && balcony) ops.push({ b, f: 0, u: doorU, y: fl * fh, w: 0.85, h: 1.95, door: true });
    for (const f of [1, 2, 3]) if (sideOpen(f) && r() < (f === 2 ? 0.55 : 0.7)) { const L = faceOf(b, f).L; ops.push({ b, f, u: (r() - 0.5) * Math.max(0, L - 1.6), y: yc, w: ww * 0.9, h: hh * 0.9 }); }
  }

  // ---- plinth: rubble core, lime-washed cap, big corner stones
  k.boxB(w + 0.16, base + 0.35, d + 0.16, { t: 'stone', c: col(stoneC, 0.86) }, 0, -0.35, 0);
  k.box(w + 0.2, 0.05, d + 0.2, { t: 'plaster', c: col(lime, 0.92) }, 0, base - 0.02, 0);
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) k.rock(0.3 + r() * 0.12, 0.2 + base * 0.4, 0.26, { t: 'stone', c: col(stoneC, 0.8 + r() * 0.15) }, seed + sx * 3 + sz, sx * (w / 2 + 0.06), base * 0.35, sz * (d / 2 + 0.06), r() * TAU, 0, -0.5);
  for (let i = 0; i < 3 + Math.floor(r() * 3); i++) k.rock(0.16 + r() * 0.1, 0.1 + r() * 0.06, 0.1, { t: 'stone', c: col(stoneC, 0.78 + r() * 0.2) }, seed + 20 + i, (r() - 0.5) * w * 0.9, base * (0.25 + r() * 0.4), d / 2 + 0.08, r() * TAU, 0, -0.5);

  // ---- walls (+ weathering)
  for (const b of blocks) for (let f = 0; f < 4; f++) {
    const F = faceOf(b, f); const streaks = ops.filter((q) => q.b === b && q.f === f && !q.door).map((q) => ({ x: q.u, y: q.y - q.h / 2 - 0.05, w: q.w * 0.45 }));
    const wx: Weather = { seed: seed + f * 7, damp: b === ground ? 0.5 + age * 0.5 : 0.1, salt: 0.6, grime: 0.6 + age * 0.4, streaks };
    k.at(F.x, b.y0, F.z, F.yaw, () => {
      if (wallMat(b.mat) !== 'timber') {
        const nx = Math.max(2, Math.ceil(F.L / 0.45)), ny = Math.max(2, Math.ceil(b.h / 0.5));
        k.add(prim.grid(nx, ny), { t: b.mat === 'stone' ? 'stone' : o.walls ?? 'plaster', c: b.mat === 'stone' ? stoneC : b.tint, uv: 'box', shade: wallShade(F.L, b.h, wx, b.y0) }, mat4(0, b.h / 2, 0, 0, 0, 0, F.L, b.h, 1));
      } else {
        const nb = Math.ceil(b.h / 0.21), bh = b.h / nb; const painted = PASTEL.includes(b.tint);
        for (let i = 0; i < nb; i++) k.box(F.L + 0.04, bh + 0.035, 0.025, { t: painted ? 'paintWhite' : 'beam', c: col(b.tint, (b === ground && i < 3 ? 0.82 + i * 0.05 : 1) * (0.94 + h1(seed + f, i) * 0.1)) }, 0, i * bh + bh / 2, 0.014, -0.07, 0, 0);
        for (const s of [-1, 1]) k.box(0.1, b.h, 0.06, BEAM('#857762'), s * (F.L / 2 - 0.02), b.h / 2, 0.03);
      }
    });
  }
  // a timber girt / string course between storeys; the jetty's joist ends and brackets
  if (upper) {
    k.box(w + 0.1, 0.16, d + jetty + 0.06, BEAM('#7a6a56'), 0, upper.y0 - 0.06, jetty / 2);
    for (let x = -w / 2 + 0.2; x <= w / 2 - 0.1; x += 0.5) k.box(0.1, 0.12, jetty + 0.12, BEAM('#6e5e4c'), x, upper.y0 - 0.2, d / 2 + jetty / 2);
    for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) k.beam(V(x, upper.y0 - 0.85, d / 2), V(x, upper.y0 - 0.24, d / 2 + jetty - 0.05), 0.09, 0.09, BEAM('#6e5e4c'));
  } else if (floors > 1) k.box(w + 0.12, 0.12, d + 0.12, { t: 'plaster', c: col(lime, 1.04) }, 0, base + fh, 0);
  // quoins on lime corners, spalled + patched plaster
  if (ground.mat === 'lime' && r() < 0.5) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    if ((sx < 0 && !openL) || (sx > 0 && !openR)) continue;
    for (let y = base + 0.1; y < base + ground.h - 0.3; y += 0.28) { const big = Math.round((y - base) / 0.28) % 2 === 0, c2 = col(stoneC, 0.92 + r() * 0.12);
      k.box(big ? 0.42 : 0.26, 0.25, 0.05, { t: 'stone', c: c2 }, sx * (w / 2 - (big ? 0.21 : 0.13)), y + 0.125, sz * (d / 2 + 0.025)); k.box(0.05, 0.25, big ? 0.26 : 0.42, { t: 'stone', c: c2 }, sx * (w / 2 + 0.025), y + 0.125, sz * (d / 2 - (big ? 0.13 : 0.21))); }
  }
  if (ground.mat === 'lime') for (let i = 0; i < Math.round((1 - wealth) * 3 + r() * 1.5); i++) {
    const f = [0, 0, 1, 3][Math.floor(r() * 4)]; if (!sideOpen(f)) continue; const F = faceOf(ground, f); const u = (r() - 0.5) * (F.L - 1.0), y = base + 0.25 + r() * 1.3;
    if (f === 0 && Math.abs(u - doorU) < 0.9) continue; const sx = 0.25 + r() * 0.3, sy = 0.18 + r() * 0.25;
    k.at(F.x, y, F.z, F.yaw, () => { k.at(u, 0, 0, 0, () => { k.extrude(blob(r, sx * 1.15, sy * 1.15), 0.006, { t: 'plaster', c: col(lime, 0.8) }, 0, 0, 0.002); k.extrude(blob(r, sx, sy), 0.01, { t: 'stone', c: col(stoneC, 0.8) }, 0, 0, 0.004); }); });
  }
  if (ground.mat === 'lime' && r() < 0.6) { const F = faceOf(ground, 0); const u = (r() - 0.5) * (w - 1.2); if (Math.abs(u - doorU) > 0.9) k.at(F.x, base + 0.5 + r() * 1.2, F.z, 0, () => k.extrude(blob(r, 0.35 + r() * 0.3, 0.25 + r() * 0.25), 0.006, { t: 'plaster', c: col(lime, 1.06) }, u, 0, 0.003)); }

  // ---- openings
  const shutOf = (): Shut => { const q = r(); if (q < (1 - wealth) * 0.18) return 'boarded'; if (q < 0.5) return 'open'; if (q < 0.7) return 'one'; if (q < 0.8) return 'askew'; if (q < 0.9) return 'closed'; return 'none'; };
  for (const q of ops) {
    const F = faceOf(q.b, q.f);
    k.at(F.x, q.b.y0, F.z, F.yaw, () => k.at(q.u, q.y, 0, 0, () => {
      if (q.door) plankDoor(k, q.w, q.h, q.y === 0 && q.b === ground ? base : 0.0001, { paint: doorC, open: r() < 0.35 ? 0.2 + r() * 0.6 : 0, stone: q.b.mat !== 'timber' && r() < 0.6, stoneC, r });
      else windowAt(k, ks, info, q.w, q.h, { paint, lit: !!o.lit && r() < 0.6, shut: shutOf(), stoneSill: q.b.mat !== 'timber', stoneC, flower: q.f === 0 && r() < 0.25 + wealth * 0.25, r });
    }));
  }
  info.points.door = V(doorU, 0, d / 2 + 0.33 * Math.max(1, Math.round(base / 0.18)) + 0.5);

  // ---- roof
  let roofTop = top + 0.6; const chim = o.chimney ?? r() < 0.55;
  if (roofK === 'flat') {
    k.boxB(rb.w + 0.12, 0.16, rb.d + 0.12, { t: 'plaster', c: col(lime, 0.97) }, rb.x, top - 0.02, rb.z);
    k.box(rb.w - 0.2, 0.02, rb.d - 0.2, { t: 'pavers', c: '#d8c8b0' }, rb.x, top + 0.15, rb.z);
    const ph = 0.42 + r() * 0.2; const segs: [number, number, number, number][] = [[0, rb.d / 2, rb.w + 0.12, 0.16], [0, -rb.d / 2, rb.w + 0.12, 0.16], [rb.w / 2, 0, 0.16, rb.d], [-rb.w / 2, 0, 0.16, rb.d]];
    for (const [px, pz, pw, pd] of segs) { k.boxB(pw, ph, pd, { t: 'plaster', c: lime, shade: (_x, ly) => 1 - 0.12 * c01(ly + 0.5) }, rb.x + px, top + 0.12, rb.z + pz); k.boxB(pw + 0.08, 0.06, pd + 0.08, { t: 'plaster', c: '#efe9dd' }, rb.x + px, top + 0.12 + ph, rb.z + pz); }
    const sx = r() < 0.5 ? -1 : 1; k.box(0.12, 0.1, 0.6, { t: 'woodDark' }, rb.x + sx * (rb.w / 2 - 0.5), top + 0.18, rb.z + rb.d / 2 + 0.28);
    for (let i = 0; i < 2 + Math.floor(r() * 3); i++) { const px = rb.x + (r() - 0.5) * (rb.w - 1), pz = rb.z + (r() - 0.5) * (rb.d - 1); const pm: ModelName = r() < 0.5 ? 'pot' : 'vase'; lp(ks, info, pm, px, top + 0.16, pz, r() * TAU, pm === 'pot' ? 0.7 : 1.4); if (pm === 'pot') cardPlant(ks, k.top.clone().multiply(mat4(px, top + 0.16 + 0.22, pz, 0, r() * TAU, 0, 0.9)), r() * 99); }
    if (chim) chimney(k, info, rb.x + (r() < 0.5 ? -1 : 1) * (rb.w / 2 - 0.45), rb.z - rb.d / 2 + 0.45, top, top + 1.2, lime, terra, seed);
    info.walk.push({ x: rb.x, z: rb.z, w: rb.w - 0.4, d: rb.d - 0.4, y0: top + 0.16 }); info.points.roof = V(rb.x, top + 0.16, rb.z); roofTop = top + 0.8;
  } else {
    const kind: RoofKind = roofK; const pitch = kind === 'thatch' ? 0.68 + r() * 0.12 : 0.44 + r() * 0.12;
    const gable: Surf = rb.mat === 'timber' ? { t: 'wood', c: rb.tint, rot: true } : { t: 'plaster', c: col(rb.tint, 0.97) };
    k.at(rb.x, 0, rb.z, ridgeZ ? HP : 0, () => {
      const W = ridgeZ ? rb.d : rb.w, D = ridgeZ ? rb.w : rb.d;
      const R = gableRoof(k, { W, D, top, kind, pitch, over: kind === 'thatch' ? 0.5 : 0.32, overG: kind === 'thatch' ? 0.35 : 0.2, sagR: 0.04 + age * 0.1, bow: 0.02 + age * 0.05, seed, tint: kind === 'tile' ? terra : thatch, age, gable });
      roofTop = R.ridgeY + 0.3;
      // attic vent in each gable
      for (const sx of [-1, 1]) k.at(sx * (W / 2 + 0.01), top + (R.ridgeY - top) * 0.42, 0, sx * HP, () => { k.box(0.42, 0.36, 0.03, { t: 'woodDark', c: '#3a2e24' }, 0, 0, 0); for (let i = 0; i < 3; i++) k.box(0.44, 0.05, 0.04, BEAM('#8a7a64'), 0, -0.12 + i * 0.12, 0.02); k.box(0.52, 0.05, 0.05, BEAM('#7a6a56'), 0, 0.2, 0.02); });
      if (chim) { const cx = (r() < 0.5 ? -1 : 1) * (W / 2 - 0.55 - r() * 0.4); chimney(k, info, cx, (r() - 0.5) * 0.3, top - 0.3, R.ridgeY + 0.55 + r() * 0.3, lime, terra, seed); }
    });
  }

  // ---- balcony on the upper floor front
  if (balcony) {
    const fz = upper ? d / 2 + jetty : d / 2, yb = base + fh + 0.02, bw = Math.min(w - 0.5, 1.7 + r() * 1.3), bu = THREE.MathUtils.clamp(doorU, -w / 2 + bw / 2 + 0.1, w / 2 - bw / 2 - 0.1), bd = 0.85;
    const railS: Surf = { t: 'paintWhite', c: r() < 0.5 ? paint : '#ece4d4', jit: 0.06 };
    k.box(bw, 0.07, bd, { t: 'deck', c: '#c8bba8' }, bu, yb - 0.035, fz + bd / 2);
    for (const s of [-1, 1]) { const x = bu + s * (bw / 2 - 0.12); k.box(0.09, 0.12, bd, BEAM('#7d6e5c'), x, yb - 0.13, fz + bd / 2); k.beam(V(x, yb - 0.85, fz + 0.02), V(x, yb - 0.15, fz + bd - 0.12), 0.08, 0.08, BEAM('#7d6e5c')); }
    k.box(bw + 0.04, 0.07, 0.08, railS, bu, yb + 0.95, fz + bd - 0.04); for (const s of [-1, 1]) { k.box(0.07, 0.07, bd, railS, bu + s * bw / 2, yb + 0.95, fz + bd / 2); k.box(0.08, 1.0, 0.08, railS, bu + s * bw / 2, yb + 0.5, fz + bd - 0.04); }
    const n = Math.round(bw / 0.14); for (let i = 1; i < n; i++) k.box(0.035, 0.88, 0.035, railS, bu - bw / 2 + (i / n) * bw, yb + 0.46, fz + bd - 0.04);
    if (r() < 0.7) { const pm: ModelName = 'pot'; const px = bu + (r() < 0.5 ? -1 : 1) * (bw / 2 - 0.3); lp(ks, info, pm, px, yb, fz + 0.35, r() * TAU, 0.55); cardPlant(ks, k.top.clone().multiply(mat4(px, yb + 0.18, fz + 0.35, 0, r() * TAU, 0, 0.75)), r() * 99); }
    info.walk.push({ x: bu, z: fz + bd / 2, w: bw, d: bd, y0: yb }); info.points.balcony = V(bu, yb, fz + bd / 2);
  }
  // ---- veranda: posts, a lean-to, a plank deck at floor level, bench and pots
  if (porch) {
    const pw = Math.min(w - 0.3, 2.4 + r() * 1.6), pu = THREE.MathUtils.clamp(doorU, -w / 2 + pw / 2, w / 2 - pw / 2), pd = 1.5 + r() * 0.4, yA = base + fh - 0.22, p2 = 0.3;
    k.at(pu, yA, d / 2 + 0.02, 0, () => leanTo(k, r() < 0.5 ? 'thatch' : 'tile', pw + 0.3, pd + 0.25, p2, seed + 5, r() < 0.5 ? thatch : terra, age));
    const yb = yA - Math.tan(p2) * (pd - 0.05) - 0.1;
    k.box(pw + 0.1, 0.16, 0.14, BEAM('#7d6e5c'), pu, yb - 0.08, d / 2 + pd - 0.05);
    for (const s of [-1, 1]) { const x = pu + s * (pw / 2 - 0.12); k.cyl(0.075, 0.085, yb - 0.16, 6, { t: 'beam', c: '#8a7a64' }, x, (yb - 0.16) / 2, d / 2 + pd - 0.05, (r() - 0.5) * 0.04, 0, (r() - 0.5) * 0.04); info.colliders.push({ type: 'circle', r: 0.12, x, z: d / 2 + pd - 0.05, h: yb }); }
    if (base > 0.15) { k.boxB(pw, 0.06, pd - 0.1, { t: 'deck', c: '#c8b8a2' }, pu, base - 0.06, d / 2 + (pd - 0.1) / 2); k.boxB(pw, base - 0.06, 0.1, BEAM('#6e5e4c'), pu, 0, d / 2 + pd - 0.15); info.walk.push({ x: pu, z: d / 2 + pd / 2, w: pw, d: pd - 0.1, y0: base }); }
    putModel(ks, info, 'bench', pu + (doorU > pu ? -1 : 1) * (pw / 2 - 0.75), base, d / 2 + 0.35, 0, 0.95); info.points.bench = V(pu, base, d / 2 + 0.7);
    if (o.lit !== undefined) { k.at(pu, yb - 0.2, d / 2 + pd * 0.5, 0, () => { k.box(0.02, 0.2, 0.02, IRON, 0, 0.1, 0); lanternBody(k, 0.75, !!o.lit); }); info.lights.push({ x: pu, y: yb - 0.4, z: d / 2 + pd * 0.5, color: 0xffb060, intensity: 4, dist: 8, night: true }); }
    info.points.porch = V(pu, base, d / 2 + pd * 0.6);
  }
  // ---- side annex with a lean-to roof
  const annexSide = o.annex ?? (r() < 0.35 ? (r() < 0.5 ? -1 : 1) : 0);
  const stairSide = roofK === 'flat' && (o.stair ?? r() < 0.65) ? (annexSide === 1 || !openR ? -1 : 1) : 0;
  if (annexSide && (annexSide < 0 ? openL : openR) && stairSide !== annexSide) {
    const s = annexSide, wa = 1.5 + r() * 1.0, da = d * (0.55 + r() * 0.35), ha = fh * 0.72, za = -d / 2 + da / 2, xa = s * (w / 2 + wa / 2);
    const A: Blk = { x: xa, z: za, w: wa, d: da, y0: base * 0.5, h: ha, mat: r() < 0.5 ? 'timber' : 'lime', tint: r() < 0.5 ? timber : lime };
    k.boxB(wa + 0.1, A.y0 + 0.3, da + 0.1, { t: 'stone', c: col(stoneC, 0.85) }, xa, -0.3, za);
    for (const f of [0, 1, 2, 3]) { if ((s > 0 && f === 3) || (s < 0 && f === 1)) continue; const F = faceOf(A, f);
      k.at(F.x, A.y0, F.z, F.yaw, () => { if (A.mat === 'lime') k.add(prim.grid(Math.ceil(F.L / 0.3), Math.ceil(ha / 0.35)), { t: 'plaster', c: A.tint, uv: 'box', shade: wallShade(F.L, ha, { seed: seed + 40 + f, damp: 0.7, salt: 0.5, grime: 0.7, streaks: [] }, A.y0) }, mat4(0, ha / 2, 0, 0, 0, 0, F.L, ha, 1));
        else { const nb = Math.ceil(ha / 0.21), bh = ha / nb; for (let i = 0; i < nb; i++) k.box(F.L + 0.04, bh + 0.035, 0.025, { t: 'beam', c: col(A.tint, 0.94 + h1(seed + f, i) * 0.1) }, 0, i * bh + bh / 2, 0.014, -0.07, 0, 0); } }); }
    const pa = 0.32, rise = Math.tan(pa) * (wa + 0.3);
    // gable triangles front/back under the lean-to, then the lean-to falling away from the house
    const tri = new THREE.Shape([V2(0, 0), V2(wa, 0), V2(0, rise)]);
    for (const sz of [-1, 1]) k.extrude(tri, 0.02, A.mat === 'lime' ? { t: 'plaster', c: A.tint } : { t: 'wood', c: A.tint, rot: true }, s * w / 2, A.y0 + ha, za + sz * da / 2 - 0.01, 0, s > 0 ? 0 : Math.PI, 0);
    k.at(s * w / 2, A.y0 + ha + rise + 0.05, za, s > 0 ? HP : -HP, () => leanTo(k, r() < 0.5 ? 'tile' : 'thatch', da + 0.4, wa + 0.35, pa, seed + 9, r() < 0.5 ? terra : thatch, age));
    const F = faceOf(A, 0); k.at(F.x, A.y0, F.z, 0, () => { if (r() < 0.5) plankDoor(k, 0.85, 1.75, A.y0, { paint: r() < 0.5 ? null : paint, open: 0, stone: false, stoneC, r }); else k.at(0, 1.2, 0, 0, () => windowAt(k, ks, info, 0.55, 0.6, { paint, lit: false, shut: 'closed', stoneSill: false, stoneC, flower: false, r })); });
    info.colliders.push({ type: 'box', w: wa + 0.2, d: da + 0.2, x: xa, z: za, h: A.y0 + ha + rise });
  }
  // ---- outside stair to a flat roof, along a side wall: masonry under the flight, a low parapet
  if (stairSide) {
    const s = stairSide, rise = top + 0.16, n = Math.ceil(rise / 0.2), sr = rise / n, run = 0.27, R = n * run, sw = 0.85, zTop = -d / 2 + 0.3, zBot = zTop + R, x = s * (w / 2 + sw / 2);
    for (let i = 0; i < n; i++) k.box(sw, 0.06, run + 0.03, { t: 'stone', c: col(stoneC, 0.95), jit: 0.06 }, x, (i + 1) * sr - 0.03, zBot - (i + 0.5) * run);
    const sh = new THREE.Shape([V2(0, 0), V2(R, 0), V2(R, rise - 0.06), V2(0, 0)]);
    k.extrude(sh, sw - 0.04, { t: 'plaster', c: col(lime, 0.95) }, x - (sw - 0.04) / 2, 0, zBot, 0, HP, 0);
    const par = new THREE.Shape([V2(0, 0), V2(R, rise - 0.06), V2(R, rise + 0.7), V2(0, 0.7)]);
    k.extrude(par, 0.14, { t: 'plaster', c: lime }, s * (w / 2 + sw) - 0.07, 0, zBot, 0, HP, 0);
    info.walk.push({ x, z: (zTop + zBot) / 2, w: sw, d: R, y0: rise, y1: 0 }); info.points.stair = V(x, 0, zBot + 0.4);
  }

  // ---- hand-placed clutter along the front (and open sides)
  const front = faceOf(ground, 0); const taken: number[] = [doorU];
  const free = (u: number, wd: number) => taken.every((t) => Math.abs(t - u) > wd) && Math.abs(u) < w / 2 - wd * 0.5;
  const items = ['pots', 'pots', 'barrel', 'crates', 'oars', 'wood', 'jar', 'net', 'bucket', 'ladder'];
  const n = Math.round((1 + r() * 3) * clut);
  for (let i = 0; i < n; i++) {
    const u = (r() - 0.5) * (w - 0.6); if (!free(u, 0.75)) continue; taken.push(u); const it = pick(items);
    k.at(front.x, 0, front.z, 0, () => k.at(u, 0, 0, 0, () => clutterItem(k, ks, info, it, r, paint)));
  }
  for (const f of [1, 3]) if (sideOpen(f) && !(stairSide === (f === 1 ? 1 : -1)) && !(annexSide === (f === 1 ? 1 : -1)) && r() < clut) {
    const F = faceOf(ground, f); k.at(F.x, 0, F.z, F.yaw, () => k.at((r() - 0.5) * (d - 1.2), 0, 0, 0, () => clutterItem(k, ks, info, pick(['barrel', 'wood', 'crates', 'ladder', 'net']), r, paint)));
  }
  // ---- lantern, sign, awning
  if (o.lit !== undefined && !porch) { const lx = doorU + (doorU > 0 ? -0.8 : 0.8); k.at(lx, base + 1.95, d / 2, 0, () => { k.box(0.05, 0.05, 0.25, IRON, 0, 0.42, 0.06); lanternBody(k, 0.8, !!o.lit); }); info.lights.push({ x: lx, y: base + 2.1, z: d / 2 + 0.3, color: 0xffb060, intensity: 4, dist: 8, night: true }); }
  if (o.sign) { hangSign(k, doorU + (doorU > 0 ? -0.95 : 0.95), base + 2.65, d / 2 + (porch ? 1.6 : 0), 0, o.sign); info.points.sign = V(doorU, base + 2.2, d / 2 + 0.6); }
  if (o.awning && !porch) awning(ks.cloth, k, doorU, base + 2.3, d / 2 + 0.02, 0, Math.min(w - 0.4, 2.6), 1.2, o.awning, 0.45);
  info.colliders.push({ type: 'box', w: w + 0.2, d: d + 0.2 + jetty, z: jetty / 2, h: roofTop }); info.size = [w + 0.6, d + 0.6]; info.h = roofTop;
}

/** one hand-placed bit of life against a wall (wall-local: x along the wall, z out of it, y up from the ground) */
function clutterItem(k: Kit, ks: KitSet, info: PropInfo, it: string, r: () => number, paint: string) {
  const plant = (x: number, y: number, z: number, s: number) => cardPlant(ks, k.top.clone().multiply(mat4(x, y, z, 0, r() * TAU, 0, s)), r() * 99);
  switch (it) {
    case 'pots': { const nn = 1 + Math.floor(r() * 3); for (let i = 0; i < nn; i++) { const x = (i - (nn - 1) / 2) * 0.42 + (r() - 0.5) * 0.1, z = 0.32 + r() * 0.15; const big = r() < 0.5; lp(ks, info, big ? 'pot' : 'vase', x, 0, z, r() * TAU, big ? 0.6 + r() * 0.25 : 1.0 + r() * 0.5); if (big) plant(x, 0.2, z, 0.8 + r() * 0.4); } break; }
    case 'barrel': lp(ks, info, 'barrel', 0, 0, 0.45, r() * TAU, 0.85 + r() * 0.15); if (r() < 0.5) lp(ks, info, r() < 0.5 ? 'bucket' : 'basket', (r() - 0.5) * 0.2, 0.74, 0.45, r() * TAU, 0.8); break;
    case 'crates': lp(ks, info, 'crate', 0, 0, 0.62, HP + (r() - 0.5) * 0.3, 0.95); if (r() < 0.6) lp(ks, info, 'crate_small', (r() - 0.5) * 0.2, 0.44, 0.6, (r() - 0.5) * 0.6, 0.9); break;
    case 'jar': lp(ks, info, 'vase', 0, 0, 0.35, r() * TAU, 1.7 + r() * 0.4); break;
    case 'bucket': lp(ks, info, 'bucket', 0, 0, 0.35, r() * TAU, 0.9); lp(ks, info, 'basket_b', 0.38, 0, 0.32, r() * TAU, 1); break;
    case 'ladder': k.at(0, 0, 0.62, 0, () => lp(ks, info, 'ladder', 0, 0, 0, 0, [1, 1.6, 1], undefined, new THREE.Euler(-0.32, 0, 0))); break;
    case 'oars': for (let i = 0; i < 2; i++) { const x = i * 0.22 - 0.1; k.rod(V(x, 0.02, 0.62 + i * 0.05), V(x + 0.05, 2.1, 0.06), 0.022, 5, { t: 'beam', c: '#cfc2ac' }); k.box(0.16, 0.55, 0.02, { t: 'paintWhite', c: paint }, x, 0.3, 0.6 + i * 0.05, -0.27, 0, 0); } break;
    case 'wood': for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) k.cyl(0.07, 0.07, 0.5, 6, { t: 'bark', c: '#c8b498', jit: 0.12 }, (i - (3 - row) / 2) * 0.15, 0.07 + row * 0.125, 0.3, HP, 0, 0); break;
    case 'net': {
      const g = new THREE.PlaneGeometry(1, 1, 6, 4); const P = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i); P.setXYZ(i, x * 1.6, 1.75 + y * 1.0 - 0.14 * Math.cos(Math.PI * x) * (y + 0.5) - (y < 0 ? Math.abs(x) * 0.25 * (-y) : 0), 0.05 + 0.08 * (0.5 - y) * (1 - Math.abs(x) * 1.5)); }
      g.computeVertexNormals(); ks.cutout.with(k.top, () => ks.cutout.add(g, { t: 'net', uv: 'keep', su: 4, sv: 2.5 }));
      for (let i = 0; i < 5; i++) k.cyl(0.05, 0.05, 0.08, 6, { t: 'wood', c: '#d8a860' }, -0.7 + i * 0.35, 2.24 - 0.14 * Math.cos(Math.PI * (-0.44 + i * 0.22)), 0.06, HP, 0, 0);
      for (const sx of [-0.8, 0.8]) k.box(0.05, 0.05, 0.12, IRON, sx, 2.27, 0.05); break;
    }
  }
}

/** far LOD: block walls, a door and two windows as dark panels, a corrugated tile or a thatch roof */
function farCottage(ks: KitSet, info: PropInfo, o: { w: number; d: number; H: number; base: number; lime: string; roof: 'tile' | 'thatch' | 'flat'; terra: string; thatch: string; paint: string }) {
  const k = ks.solid, { w, d, H, base } = o; const top = base + H;
  k.boxB(w + 0.16, base + 0.3, d + 0.16, { t: 'stone' }, 0, -0.3, 0); k.boxB(w, H, d, { t: 'plaster', c: o.lime }, 0, base, 0);
  k.box(0.95, 2.0, 0.03, { t: 'woodDark' }, 0, base + 1.0, d / 2 + 0.01); for (const x of [-w / 4 - 0.3, w / 4 + 0.3]) k.box(0.7, 0.9, 0.03, { t: 'paintWhite', c: o.paint }, x, base + 1.45, d / 2 + 0.01);
  if (o.roof === 'flat') { k.boxB(w + 0.12, 0.55, d + 0.12, { t: 'plaster', c: o.lime }, 0, top, 0); info.h = top + 0.6; }
  else {
    const p = o.roof === 'thatch' ? 0.7 : 0.5, over = 0.35, half = d / 2 + over, ye = top - Math.tan(p) * over, sl = half / Math.cos(p);
    for (const s of [-1, 1]) { if (o.roof === 'tile') tileRoof(k, V(-w / 2 - over, ye, s * half), V(1, 0, 0), V(0, Math.sin(p), -s * Math.cos(p)), w + over * 2, sl + 0.02, { t: 'plaster', c: o.terra }); else k.with(mat4(0, ye + Math.tan(p) * half, 0, p, s > 0 ? 0 : Math.PI, 0), () => k.box(w + over * 2, 0.25, sl, { t: 'thatch', c: o.thatch }, 0, 0, sl / 2)); }
    const tri = new THREE.Shape([V2(-d / 2, 0), V2(d / 2, 0), V2(0, Math.tan(p) * d / 2)]); k.extrude(tri, w - 0.02, { t: 'plaster', c: o.lime }, -w / 2 + 0.01, top - 0.01, 0, 0, HP, 0);
    info.h = top + Math.tan(p) * half;
  }
  info.points.door = V(0, 0, d / 2 + 0.8); info.colliders.push({ type: 'box', w: w + 0.3, d: d + 0.3, h: info.h }); info.size = [w + 0.4, d + 0.4];
}
