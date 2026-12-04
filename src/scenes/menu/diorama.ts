// Codex dioramas: one lit, themed set per codex category (harbour dusk, below decks, jungle clearing, beach, admiralty
// hall, merchant's table, the ink void with the Ledgerstone looming), a turned-stone plinth (drum or column, brass
// compass-rose inlay) and a turntable pivot for the subject. Locked subjects are dipped in ink (glossy black).
// Poly Haven PBR sets for floors / plinths, shared Poly Haven world models for the hand-placed clutter.
//
//   const d = new Diorama(scene);  await d.apply('creatures');  d.pivot.add(subject);  d.setPlinth('drum', 0.9);
//   per frame: d.update(dt, t, camera);   inkify(obj) / uninkify(obj);   d.dispose();
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { engine } from '../../core/engine';
import { Rng } from '../../core/util';
import { ENV } from '../../gfx/sky';
import { model, loadModel, type ModelName } from '../../gfx/models';
import { buildLedgerSet, type LedgerSet } from '../../chars/herokit/ledger';
import type { CodexCat } from '../../data/codex';
import { forestTex, barkMaterial, trunkGeometry } from './forest';
import { MistSheets, Fireflies, Shafts } from './atmos';

type V3 = [number, number, number];
/** [model, x, z, rotY, height?, { y, rx, rz, tint }] */
type Prop = [ModelName, number, number, number, number?, { y?: number; rx?: number; rz?: number; tint?: string }?];
interface Light { c: string; i: number; az: number; el: number }
export interface Theme {
  /** background = fog colour */
  bg: string; fog: number;
  floor: { set: string; tile: number; tint?: string; r?: number };
  plinth: { set: string; tile: number; tint?: string; kind: 'drum' | 'column' };
  key: Light & { shadow?: boolean }; rim: Light;
  hemi: [string, string, number];
  env: number;
  lamps?: { c: string; i: number; d: number; p: V3; flick?: number }[];
  props: Prop[];
  /** big trunks far behind (jungle) */
  trunks?: [number, number, number, number][];
  mist: number; mistCol?: string;
  motes?: 'fireflies' | null;
  shafts?: { c: string; k: number; beams: number[][] };
  /** a glossy sea beyond the floor */
  sea?: string;
  /** the Ledgerstone looms behind */
  ledger?: boolean;
  grade: { exposure: number; sat: number; contrast: number; tint: V3; vignette: number; bloom: number; lift?: V3 };
  amb: [string, number][];
}

const T = 'models/tex/', TR = 'models/terrain/';
export const THEMES: Record<CodexCat, Theme> = {
  // a harbour wall at sundown: cobbles, cargo, a warm lantern against the blue hour
  races: {
    bg: '#2a3546', fog: 0.045,
    floor: { set: T + 'cobblestone_floor_01', tile: 2.2, tint: '#b8aa98' },
    plinth: { set: T + 'white_sandstone_blocks_02', tile: 1.6, tint: '#d8cbb4', kind: 'drum' },
    key: { c: '#ffc78a', i: 2.6, az: 128, el: 22, shadow: true }, rim: { c: '#7fa2d8', i: 2.2, az: -70, el: 24 },
    hemi: ['#6f86a8', '#3a2c20', 0.55], env: 0.35,
    lamps: [{ c: '#ffb066', i: 5, d: 7, p: [-2.25, 1.05, -1.6], flick: 0.08 }],
    props: [
      ['barrel', -2.4, -1.9, 0.4], ['crate', -3.3, -0.9, 0.5], ['crate_small', -3.25, -0.95, 0.2, undefined, { y: 0.464 }],
      ['lantern_wood', -2.25, -1.6, 0.3, 0.42, { y: 0.87 }], ['lifebuoy', -1.75, -2.55, -0.2, 0.7, { rx: -0.32 }],
      ['anchor', 2.6, -2.8, -0.5, 1.3, { rz: 1.35, y: 0.08 }], ['barrel', 3.4, -1.6, 2.1, 0.8], ['bucket', 2.2, -1.2, 0.8, 0.42],
      ['crate', 1.2, -6.5, 1.2], ['barrel', 0.2, -7.2, 0.3], ['barrel', -1.0, -6.9, 0.9],
    ],
    mist: 0.5, grade: { exposure: 1.3, sat: 1.0, contrast: 1.08, tint: [1.02, 0.99, 0.98], vignette: 0.45, bloom: 0.45, lift: [0, 0.006, 0.016] },
    amb: [['waves_shore', 0.32], ['market', 0.1]],
  },
  // below decks by lantern light: worn deck planks, a moon-blue porthole rim
  crew: {
    bg: '#120d0a', fog: 0.09,
    floor: { set: T + 'wood_floor_deck', tile: 2.0, tint: '#a08a74' },
    plinth: { set: T + 'dark_wood', tile: 1.2, tint: '#b49a80', kind: 'drum' },
    key: { c: '#ffb46a', i: 1.4, az: 140, el: 40, shadow: true }, rim: { c: '#6c8cc8', i: 2.4, az: -60, el: 18 },
    hemi: ['#3a2c22', '#140c08', 0.4], env: 0.2,
    lamps: [{ c: '#ffa850', i: 9, d: 8, p: [1.9, 1.95, -0.9], flick: 0.12 }, { c: '#ff9a40', i: 3, d: 6, p: [-2.6, 1.2, -2.6], flick: 0.1 }],
    props: [
      ['barrel', 2.1, -1.4, 0.2], ['lantern', 1.9, -0.9, 0.4, 0.32, { y: 1.62 }], ['barrel', 2.9, -2.2, 1.0],
      ['barrel', -2.3, -1.6, 0.5, 0.85, { rz: Math.PI / 2, y: 0.38 }], ['crate', -3.1, -2.6, -0.4], ['bucket', -1.6, -0.9, 0.3, 0.4],
      ['stool', 1.3, 0.9, 0.6, 0.44], ['crate_small', -2.6, -2.7, 0.3, undefined, { y: 0.464 }], ['lantern_wood', -2.6, -2.6, 0.2, 0.4, { y: 0.81 }],
      ['crate', 0.3, -4.6, 0.2], ['crate', -0.9, -4.8, -0.3], ['crate_small', 0.0, -4.5, 0.6, undefined, { y: 0.464 }],
    ],
    mist: 0.25, mistCol: '#2a2018',
    grade: { exposure: 1.32, sat: 0.95, contrast: 1.12, tint: [1.04, 0.98, 0.94], vignette: 0.6, bloom: 0.6, lift: [0.006, 0.003, 0] },
    amb: [['ship_creak', 0.38], ['ocean', 0.16]],
  },
  // a jungle clearing under giant trunks: leaf litter, ferns, fireflies, a green-gold shaft
  creatures: {
    bg: '#1a2620', fog: 0.06,
    floor: { set: TR + 'forest_leaves_02', tile: 2.6, tint: '#a8a890' },
    plinth: { set: TR + 'mossy_rock', tile: 1.4, tint: '#b8c0a8', kind: 'drum' },
    key: { c: '#ffe2a8', i: 2.4, az: 110, el: 58, shadow: true }, rim: { c: '#8ab8a0', i: 1.6, az: -80, el: 20 },
    hemi: ['#6a8a70', '#2a2416', 0.6], env: 0.3,
    props: [
      ['fern_b', -1.6, -0.6, 0.4, 0.6], ['fern_c', 1.5, -0.5, 1.9, 0.55], ['fern_a', -2.3, 0.4, 2.6, 0.45], ['fern_d', 1.9, 0.6, 0.9, 0.4],
      ['bush_b', -3.2, -2.6, 0.3, 1.5], ['bush_c', 3.0, -2.9, 1.1, 1.3], ['rock_c', 2.4, -1.8, 0.6, 0.6], ['rock_e', -2.6, -1.4, 2.2, 0.5],
      ['roots', -1.2, -3.4, 0.3, 0.9], ['stump', 1.4, -3.8, 1.2, 0.5], ['pachira_d', -4.2, -4.5, 0.2, 2.2], ['bush_a', 4.4, -5.2, 0.8, 2.0],
      ['shrub_a', -0.8, -2.2, 0.3], ['shrub_b', 0.9, -2.4, 1.3], ['calathea_a', -1.1, 0.9, 0.5, 0.42], ['calathea_b', 1.2, 1.1, 2.2, 0.3],
    ],
    trunks: [[-5.5, -9, 1.3, 1], [6.2, -11, 1.6, 2], [-1.6, -15, 1.9, 3], [11, -7.5, 1.4, 4], [-11, -6.5, 1.5, 5]],
    mist: 0.7, mistCol: '#2c3a30', motes: 'fireflies',
    shafts: { c: '#d8f0a8', k: 0.1, beams: [[1.2, 9, -3, 2.2, 13, 0.2, 0.32], [-2.4, 9, -5, 1.4, 12, -0.3, 0.26]] },
    grade: { exposure: 1.28, sat: 1.04, contrast: 1.1, tint: [0.98, 1.02, 0.97], vignette: 0.52, bloom: 0.5, lift: [0, 0.008, 0.004] },
    amb: [['forest', 0.34], ['birds', 0.28]],
  },
  // a sandbar at golden hour: wet sand, driftwood, the sea beyond
  islands: {
    bg: '#8fb3c2', fog: 0.028,
    floor: { set: TR + 'coast_sand_01', tile: 3.2, tint: '#dccdb6', r: 9 },
    plinth: { set: T + 'coral_fort_wall_01', tile: 1.0, tint: '#e8dccb', kind: 'column' },
    key: { c: '#ffd9a8', i: 3.4, az: 140, el: 30, shadow: true }, rim: { c: '#9fd0ea', i: 1.8, az: -60, el: 30 },
    hemi: ['#a8d0e8', '#8a7458', 0.9], env: 0.6,
    props: [
      ['driftwood_b', -2.6, -1.4, 0.5, 0.75], ['driftwood', 2.4, -0.6, -0.7, 0.24], ['sand_rocks', 2.9, -2.8, 0.3, 0.42],
      ['coast_rocks', -3.6, -3.4, 1.1, 1.1], ['rock_red', 3.8, -4.6, 2.0, 0.7], ['bucket_b', -1.5, -0.7, 0.4, 0.3],
      ['lifebuoy', 1.6, -2.1, 0.6, 0.62, { rx: -Math.PI / 2 + 0.06, y: 0.07 }], ['coast_rocks', 5.5, -7.5, 0.4, 1.6],
    ],
    mist: 0.25, mistCol: '#c8dce4', sea: '#2d6e7c',
    grade: { exposure: 1.18, sat: 1.06, contrast: 1.06, tint: [1.03, 1.0, 0.97], vignette: 0.38, bloom: 0.4, lift: [0, 0.004, 0.012] },
    amb: [['waves_shore', 0.45], ['wind', 0.16]],
  },
  // the Admiralty's map hall: slate floor, cold window light, a polished gun, candles
  factions: {
    bg: '#161c26', fog: 0.07,
    floor: { set: T + 'monastery_stone_floor', tile: 2.4, tint: '#9aa0a8' },
    plinth: { set: T + 'castle_wall_slates', tile: 1.2, tint: '#b0b4bc', kind: 'drum' },
    key: { c: '#cfe0ff', i: 2.6, az: 60, el: 48, shadow: true }, rim: { c: '#ffbc7a', i: 1.6, az: -130, el: 18 },
    hemi: ['#5a6a88', '#201a16', 0.45], env: 0.35,
    lamps: [{ c: '#ffb468', i: 5, d: 7, p: [-2.6, 1.15, -2.2], flick: 0.06 }],
    props: [
      ['cannon', 2.7, -2.2, -0.6, 0.72], ['crate', -3.4, -1.2, 0.3], ['chest', 3.6, -0.6, -1.1, 0.5],
      ['candleholders', -2.6, -2.2, 0.4, 0.9], ['table', -0.4, -4.4, 0.05, 0.62], ['books', -0.9, -4.4, 0.2, 0.2, { y: 0.62 }],
      ['compass', 0.1, -4.3, 0.7, 0.07, { y: 0.62 }], ['bottles', 0.5, -4.5, -0.2, 0.3, { y: 0.62 }], ['cannon', -3.6, -5.2, 0.8, 0.72],
    ],
    mist: 0.4, mistCol: '#2a3444',
    shafts: { c: '#bcd0ff', k: 0.09, beams: [[3.2, 8, -4, 1.8, 12, 0.6, -0.42]] },
    grade: { exposure: 1.26, sat: 0.92, contrast: 1.12, tint: [0.98, 1.0, 1.04], vignette: 0.52, bloom: 0.45, lift: [0, 0.004, 0.014] },
    amb: [['wind', 0.18], ['fire', 0.08]],
  },
  // a merchant's back room: dark boards, a candle, wares on the shelves of the dark
  items: {
    bg: '#17110c', fog: 0.08,
    floor: { set: T + 'old_planks_02', tile: 2.2, tint: '#9c8a74' },
    plinth: { set: T + 'dark_wood', tile: 0.9, tint: '#c4a888', kind: 'column' },
    key: { c: '#ffc890', i: 2.0, az: 120, el: 46, shadow: true }, rim: { c: '#8aa6d0', i: 1.5, az: -70, el: 22 },
    hemi: ['#3c3024', '#120c08', 0.4], env: 0.4,
    lamps: [{ c: '#ffae5a', i: 4, d: 5, p: [-1.45, 1.25, -1.2], flick: 0.1 }],
    props: [
      ['table_round', -1.6, -1.5, 0.3, 0.95], ['candlestick', -1.45, -1.2, 0, 0.24, { y: 0.95 }], ['books', -1.9, -1.7, 0.6, 0.2, { y: 0.95 }],
      ['goblets', -1.3, -1.8, 1.0, 0.22, { y: 0.95 }], ['barrel', 2.2, -2.0, 0.6], ['crate', 2.9, -0.9, 1.2], ['basket_b', 2.1, -1.0, 0.4, 0.26, { y: 0.0 }],
      ['vase', 1.7, -3.2, 0.2, 0.5], ['bucket_b', -2.8, -0.4, 0.5, 0.32], ['crate', 0.6, -5.2, 0.4], ['brass_pot', 0.4, -5.1, 0.7, 0.28, { y: 0.464 }],
    ],
    mist: 0.25, mistCol: '#2a2018',
    grade: { exposure: 1.34, sat: 0.96, contrast: 1.12, tint: [1.04, 0.99, 0.94], vignette: 0.58, bloom: 0.6, lift: [0.006, 0.003, 0] },
    amb: [['tavern', 0.1], ['fire', 0.14]],
  },
  // the ink void: wet black stone, ink mist, and far behind, the Ledgerstone with its King
  legends: {
    bg: '#06080d', fog: 0.034,
    floor: { set: T + 'cobblestone_floor_01', tile: 2.6, tint: '#3a3c44' },
    plinth: { set: T + 'castle_wall_slates', tile: 1.1, tint: '#6a6e78', kind: 'drum' },
    key: { c: '#aebee6', i: 1.6, az: 80, el: 62, shadow: true }, rim: { c: '#7d93c8', i: 2.4, az: -90, el: 14 },
    hemi: ['#1c2436', '#050403', 0.35], env: 0.12,
    props: [['roots', -2.4, -2.6, 0.4, 1.0], ['roots', 2.8, -3.2, 2.6, 0.8], ['rock_d', -3.4, -4.4, 0.8, 1.2], ['rock_b', 3.6, -5.2, 2.0, 1.0]],
    mist: 1.0, mistCol: '#10141c', ledger: true,
    shafts: { c: '#a9b9e6', k: 0.12, beams: [[0.4, 12, -2, 2.6, 15, 0, 0.05]] },
    grade: { exposure: 1.26, sat: 0.84, contrast: 1.14, tint: [1.0, 0.98, 1.03], vignette: 0.62, bloom: 0.55, lift: [0, 0.002, 0.01] },
    amb: [['night', 0.22], ['rain', 0.12]],
  },
};

// ------------------------------------------------------------------------------------------------ materials
function pbr(set: string, tile: number, o: { tint?: string; rough?: number; nrm?: number } = {}) {
  const rep = 1 / tile;
  const arm = forestTex(set + '_arm.jpg', false, rep, rep);
  return new THREE.MeshStandardMaterial({
    map: forestTex(set + '_diff.jpg', true, rep, rep), normalMap: forestTex(set + '_nor.jpg', false, rep, rep), normalScale: new THREE.Vector2(o.nrm ?? 1, o.nrm ?? 1),
    roughnessMap: arm, aoMap: arm, roughness: o.rough ?? 1, metalness: 0, color: new THREE.Color(o.tint ?? '#ffffff'),
  });
}

/** turned profile [r, y] -> lathe with arc-length v (metres) and circumference u (metres), so tiles stay square */
function lathe(profile: [number, number][], segs = 56) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, segs);
  const arc = [0]; for (let j = 1; j < pts.length; j++) arc.push(arc[j - 1] + pts[j].distanceTo(pts[j - 1]));
  const uv = g.attributes.uv as THREE.BufferAttribute; const P = pts.length, R = Math.max(...profile.map((p) => p[0]));
  for (let i = 0; i <= segs; i++) for (let j = 0; j < P; j++) uv.setXY(i * P + j, (i / segs) * Math.PI * 2 * R, arc[j]);
  return g;
}
const DRUM: [number, number][] = [[1.08, 0], [1.08, 0.03], [1.05, 0.045], [1.03, 0.06], [1.0, 0.075], [0.985, 0.09], [0.975, 0.24], [0.99, 0.252],
  [1.02, 0.265], [1.035, 0.28], [1.035, 0.298], [1.02, 0.31], [0.99, 0.318]];
const COLUMN: [number, number][] = [[0.52, 0], [0.52, 0.045], [0.49, 0.06], [0.46, 0.085], [0.44, 0.11], [0.37, 0.125], [0.33, 0.16], [0.31, 0.2],
  [0.285, 0.84], [0.3, 0.87], [0.34, 0.895], [0.4, 0.92], [0.43, 0.945], [0.43, 0.975], [0.415, 0.992], [0.4, 1.0]];
const TOP_Y = { drum: 0.318, column: 1.0 }, TOP_R = { drum: 0.99, column: 0.4 };

/** brass compass-rose inlay (alpha) for the plinth top */
function roseTexture(): THREE.CanvasTexture {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!;
  g.translate(S / 2, S / 2); g.strokeStyle = g.fillStyle = '#fff';
  const ring = (r: number, w: number) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); };
  ring(500, 10); ring(476, 4); ring(300, 6); ring(286, 2);
  for (let i = 0; i < 128; i++) { const a = (i / 128) * Math.PI * 2, l = i % 8 === 0 ? 36 : i % 2 === 0 ? 20 : 12; g.lineWidth = i % 8 === 0 ? 5 : 3; g.beginPath(); g.moveTo(Math.cos(a) * 474, Math.sin(a) * 474); g.lineTo(Math.cos(a) * (474 - l), Math.sin(a) * (474 - l)); g.stroke(); }
  const star = (n: number, r0: number, r1: number, rot: number, fill: boolean) => {
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2, b = a + Math.PI / n, b2 = a - Math.PI / n;
      g.beginPath(); g.moveTo(Math.cos(a) * r1, Math.sin(a) * r1); g.lineTo(Math.cos(b) * r0, Math.sin(b) * r0); g.lineTo(0, 0); g.closePath();
      if (fill) g.fill(); else { g.lineWidth = 4; g.stroke(); }
      g.beginPath(); g.moveTo(Math.cos(a) * r1, Math.sin(a) * r1); g.lineTo(Math.cos(b2) * r0, Math.sin(b2) * r0); g.lineTo(0, 0); g.closePath(); g.lineWidth = 4; g.stroke();
    }
  };
  star(8, 70, 250, Math.PI / 8, false); star(4, 90, 440, -Math.PI / 2, true);
  ring(46, 8);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t;
}
/** a ragged ink puddle (alpha) */
function puddleTexture(): THREE.CanvasTexture {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!;
  const R = new Rng(17); g.fillStyle = '#fff';
  g.beginPath(); for (let i = 0; i <= 64; i++) { const a = (i / 64) * Math.PI * 2, r = 96 + Math.sin(a * 5 + 1) * 8 + Math.sin(a * 11) * 5 + R.range(-3, 3); g.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r); } g.fill();
  for (let i = 0; i < 9; i++) { const a = R.range(0, Math.PI * 2), r = R.range(100, 122); g.beginPath(); g.arc(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, R.range(3, 9), 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; return t;
}

// ------------------------------------------------------------------------------------------------ ink silhouettes
const INK = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.72, metalness: 0, envMapIntensity: 0.6, name: 'codexInk' }); // matte ink
const inkCut = new Map<THREE.Material, THREE.MeshStandardMaterial>();
function inkFor(m: THREE.Material): THREE.Material {
  const s = m as THREE.MeshStandardMaterial;
  if (!(s.alphaTest > 0) && !s.transparent) return INK;
  let k = inkCut.get(m);
  if (!k) { k = INK.clone(); k.map = s.map ?? null; k.alphaMap = s.alphaMap ?? null; k.alphaTest = s.alphaTest || 0.5; k.side = s.side; k.color.setRGB(0.02, 0.022, 0.03); inkCut.set(m, k); }
  return k;
}
/** dip a subject in ink (glossy black silhouette); uninkify() restores it */
export function inkify(root: THREE.Object3D) {
  root.traverse((o) => {
    const me = o as THREE.Mesh; if (!me.isMesh || me.userData.preInk) return;
    me.userData.preInk = me.material;
    me.material = Array.isArray(me.material) ? me.material.map(inkFor) : inkFor(me.material);
  });
}
export function uninkify(root: THREE.Object3D) {
  root.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh && me.userData.preInk) { me.material = me.userData.preInk; delete me.userData.preInk; } });
}

// ------------------------------------------------------------------------------------------------ the diorama
const _c = new THREE.Color();
const dirFrom = (az: number, el: number, d: number, out: THREE.Vector3) => {
  const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
  return out.set(Math.cos(a) * Math.cos(e) * d, Math.sin(e) * d, Math.sin(a) * Math.cos(e) * d);
};

export class Diorama {
  /** themed set: floor, clutter, lights, mist (swapped per category) */
  readonly set = new THREE.Group();
  /** plinth + subject */
  readonly stage = new THREE.Group();
  /** the subject's turntable (sits on the plinth top) */
  readonly pivot = new THREE.Group();
  theme: CodexCat | null = null;
  plinthKind: 'drum' | 'column' = 'drum';
  /** height of the plinth top above the floor (after setPlinth) */
  topY = TOP_Y.drum;
  ledger: LedgerSet | null = null;
  private ledgerP: Promise<LedgerSet | null> | null = null;
  private scene: THREE.Scene;
  private key = new THREE.DirectionalLight(0xffffff, 2);
  private rim = new THREE.DirectionalLight(0xffffff, 1);
  private hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 0.5);
  /** a fixed pool (light counts never change, so switching sets never recompiles shaders) */
  private lamps: { l: THREE.PointLight; i: number; f: number; s: number }[] = [];
  private owned: (THREE.BufferGeometry | THREE.Material)[] = [];
  private mist: MistSheets | null = null; private flies: Fireflies | null = null; private shafts: Shafts | null = null;
  private floorMesh: THREE.Mesh | null = null; private seaMesh: THREE.Mesh | null = null;
  private plinthMesh: THREE.Mesh; private topMesh: THREE.Mesh; private roseMesh: THREE.Mesh; private puddle: THREE.Mesh;
  private geos: Record<'drum' | 'column', THREE.BufferGeometry>;
  private plinthMats = new Map<string, THREE.MeshStandardMaterial>();
  private envTex: THREE.Texture;
  private crown: THREE.SpotLight;
  private t = 0; private puddleK = 0; private puddleGoal = 0;
  fogCol = new THREE.Color(); keyCol = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const pm = new THREE.PMREMGenerator(engine.renderer);
    this.envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    scene.environment = this.envTex;
    scene.add(this.set, this.stage);
    const k = this.key; k.castShadow = true; k.shadow.mapSize.set(2048, 2048); k.shadow.bias = -0.0004; k.shadow.normalBias = 0.025;
    const sc = k.shadow.camera; sc.left = -4.5; sc.right = 4.5; sc.top = 4.5; sc.bottom = -4.5; sc.near = 0.5; sc.far = 40;
    scene.add(k, k.target, this.rim, this.rim.target, this.hemi);
    this.crown = new THREE.SpotLight(0xa9b9e6, 0, 60, 0.22, 0.8, 1.2); scene.add(this.crown, this.crown.target);
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xffffff, 0, 6, 2); scene.add(l); this.lamps.push({ l, i: 0, f: 0, s: i * 3.7 }); }
    // plinth: turned stone + brass rose inlay + ink puddle
    this.geos = { drum: lathe(DRUM), column: lathe(COLUMN) };
    this.plinthMesh = new THREE.Mesh(this.geos.drum, INK); this.plinthMesh.castShadow = true; this.plinthMesh.receiveShadow = true;
    const topGeo = new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2);
    this.topMesh = new THREE.Mesh(topGeo, INK); this.topMesh.receiveShadow = true;
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08440, metalness: 0.4, roughness: 0.66, envMapIntensity: 0.3, alphaMap: roseTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.roseMesh = new THREE.Mesh(topGeo, brass); this.roseMesh.receiveShadow = true; this.roseMesh.renderOrder = 2;
    const ink = new THREE.MeshStandardMaterial({ color: 0x030405, roughness: 0.5, metalness: 0, alphaMap: puddleTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.puddle = new THREE.Mesh(topGeo, ink); this.puddle.renderOrder = 3; this.puddle.visible = false;
    this.stage.add(this.plinthMesh, this.topMesh, this.roseMesh, this.puddle, this.pivot);
    this.setPlinth('drum', 1);
  }

  /** plinth shape + scale (radius of the top, metres); moves the pivot onto the top */
  setPlinth(kind: 'drum' | 'column' | 'none', r: number) {
    const none = kind === 'none';
    for (const m of [this.plinthMesh, this.topMesh, this.roseMesh]) m.visible = !none;
    if (none) { this.topY = 0; this.pivot.position.set(0, 0, 0); this.puddle.position.y = 0.005; this.puddle.scale.setScalar(r); return; }
    this.plinthKind = kind;
    const s = r / TOP_R[kind], hS = kind === 'drum' ? Math.min(1.6, Math.max(0.8, s)) : 1;
    this.plinthMesh.geometry = this.geos[kind];
    this.plinthMesh.scale.set(s, hS, s);
    this.topY = TOP_Y[kind] * hS;
    this.topMesh.scale.setScalar(TOP_R[kind] * s); this.topMesh.position.y = this.topY;
    this.roseMesh.scale.setScalar(TOP_R[kind] * s * 0.94); this.roseMesh.position.y = this.topY + 0.001;
    this.puddle.scale.setScalar(TOP_R[kind] * s * 0.9); this.puddle.position.y = this.topY + 0.002;
    this.pivot.position.set(0, this.topY, 0);
    const th = this.theme ? THEMES[this.theme] : null;
    if (th) { const m = this.plinthMat(th); this.plinthMesh.material = m; this.topMesh.material = m; }
  }

  private plinthMat(th: Theme) {
    const key = th.plinth.set + th.plinth.tint;
    let m = this.plinthMats.get(key);
    if (!m) { m = pbr(th.plinth.set, th.plinth.tile, { tint: th.plinth.tint }); this.plinthMats.set(key, m); }
    return m;
  }

  /** ink pooled on the plinth top (0..1, eased) */
  set ink(k: number) { this.puddleGoal = k; }

  /** swap the themed set; resolves once its models are in (or after `cap` seconds) */
  async apply(id: CodexCat, cap = 4): Promise<void> {
    if (this.theme === id) return;
    this.clearSet();
    this.theme = id;
    const th = THEMES[id], S = this.scene;
    S.background = new THREE.Color(th.bg);
    this.fogCol.set(th.bg);
    S.fog = new THREE.FogExp2(this.fogCol.getHex(), th.fog);
    S.environmentIntensity = th.env;
    // lights
    const k = this.key; k.color.set(th.key.c); k.intensity = th.key.i; dirFrom(th.key.az, th.key.el, 14, k.position); k.target.position.set(0, 0.8, 0);
    this.keyCol.set(th.key.c);
    const r = this.rim; r.color.set(th.rim.c); r.intensity = th.rim.i; dirFrom(th.rim.az, th.rim.el, 14, r.position); r.position.z -= 6; r.target.position.set(0, 1, 0);
    this.hemi.color.set(th.hemi[0]); this.hemi.groundColor.set(th.hemi[1]); this.hemi.intensity = th.hemi[2];
    this.lamps.forEach((P, i) => {
      const L = th.lamps?.[i];
      P.i = L?.i ?? 0; P.f = L?.flick ?? 0; P.l.intensity = P.i;
      if (L) { P.l.color.set(L.c); P.l.distance = L.d; P.l.position.set(...L.p); }
    });
    // floor (+ sea)
    const fr = th.floor.r ?? 30;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(fr, 72).rotateX(-Math.PI / 2), pbr(th.floor.set, th.floor.tile / (fr * 2), { tint: th.floor.tint }));
    floor.receiveShadow = true; this.set.add(floor); this.floorMesh = floor; this.own(floor);
    if (th.sea) {
      const sea = new THREE.Mesh(new THREE.CircleGeometry(160, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: th.sea, roughness: 0.55, metalness: 0 }));
      sea.position.y = -0.04; sea.receiveShadow = true; this.set.add(sea); this.seaMesh = sea; this.own(sea);
      // a soft wet band where the sand meets the water
      const wet = new THREE.Mesh(new THREE.RingGeometry(fr - 1.6, fr + 0.02, 72).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8a7a64, roughness: 0.6, transparent: true, opacity: 0.55, depthWrite: false }));
      wet.position.y = 0.004; this.set.add(wet); this.own(wet);
    }
    // plinth material
    this.setPlinth(this.plinthKind = th.plinth.kind, this.plinthKind === 'drum' ? 1 : 0.4);
    // clutter (hand placed)
    const loads: Promise<unknown>[] = [];
    for (const [name, x, z, ry, hh, o] of th.props) {
      loads.push(loadModel(name).catch(() => null));
      const m = model(name, { h: hh, shadows: true, tint: o?.tint });
      m.position.set(x, o?.y ?? 0, z); m.rotation.set(o?.rx ?? 0, ry, o?.rz ?? 0, 'YXZ');
      this.set.add(m);
    }
    for (const [x, z, rr, seed] of th.trunks ?? []) {
      const tr = new THREE.Mesh(trunkGeometry({ x: 0, z: 0, r: rr, h: 26, seed: 40 + seed, lobes: 5, roots: 4, lean: 0.03, leanDir: seed, branches: 2 }), barkMaterial());
      tr.position.set(x, -0.1, z); tr.castShadow = false; tr.receiveShadow = true; this.set.add(tr); this.owned.push(tr.geometry); // bark material is shared
    }
    // air
    const R = new Rng(id.length * 7 + 3);
    const cards: number[][] = [];
    const n = Math.round(6 + th.mist * 8);
    for (let i = 0; i < n; i++) cards.push([R.range(-7, 7), -0.3, R.range(-12, -2.6), R.range(7, 13), R.range(1.4, 2.8), R.range(-0.25, 0.25), 0.16 + th.mist * 0.2]);
    this.mist = new MistSheets(cards, 11 + id.length); this.set.add(this.mist.group);
    if (th.motes === 'fireflies') { this.flies = new Fireflies(70, new THREE.Vector3(0, 0.6, -3), new THREE.Vector3(9, 2.6, 7), 9); this.set.add(this.flies.mesh); }
    if (th.shafts) { this.shafts = new Shafts(th.shafts.beams, new THREE.Color(th.shafts.c)); this.shafts.strength = th.shafts.k; this.set.add(this.shafts.group); }
    // the Ledgerstone
    if (th.ledger) loads.push(this.loadLedger().then((s) => { if (s && this.theme === 'legends') s.root.visible = true; }));
    this.crown.intensity = th.ledger ? 220 : 0;
    // ENV (mist sheets / shared shaders read the sky's colours)
    ENV.uFogCol.value.copy(_c.set(th.mistCol ?? th.bg)); ENV.uKeyCol.value.copy(this.keyCol).multiplyScalar(0.6); ENV.uLightning.value = 0;
    await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, cap * 1000))]);
  }

  private loadLedger(): Promise<LedgerSet | null> {
    if (!this.ledgerP) this.ledgerP = buildLedgerSet({ detail: true }).then((s) => {
      // far behind the plinth, the King's seat just above the horizon line
      s.root.position.set(0.5, -15.6, -24); s.root.visible = this.theme === 'legends';
      s.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = false; o.receiveShadow = true; } });
      this.scene.add(s.root); this.ledger = s;
      s.root.updateMatrixWorld(true);
      const seat = s.seat.clone().applyMatrix4(s.root.matrixWorld);
      this.crown.position.set(seat.x + 2, seat.y + 16, seat.z + 6); this.crown.target.position.copy(seat);
      s.play('write', { fade: 0 });
      return s;
    }).catch((e) => { console.warn('[codex] ledger set', e); return null; });
    return this.ledgerP;
  }
  /** resolves when the Ledgerstone set has loaded (starts loading it if needed) */
  whenLedger(): Promise<LedgerSet | null> { return this.loadLedger(); }
  /** the King's seat in world space (legends theme) */
  seat(out: THREE.Vector3): THREE.Vector3 | null {
    if (!this.ledger) return null;
    return out.copy(this.ledger.seat).applyMatrix4(this.ledger.root.matrixWorld);
  }

  private own(m: THREE.Mesh) { this.owned.push(m.geometry, m.material as THREE.Material); }

  private clearSet() {
    for (const P of this.lamps) { P.i = 0; P.l.intensity = 0; }
    this.mist?.dispose(); this.mist = null; this.flies?.dispose(); this.flies = null; this.shafts?.dispose(); this.shafts = null;
    // shared model geometry / materials stay cached; floors, sea, trunks are ours
    for (const r of this.owned) r.dispose();
    this.owned = [];
    this.floorMesh = this.seaMesh = null;
    this.set.clear();
    if (this.ledger) this.ledger.root.visible = false;
  }

  update(dt: number, camera: THREE.Camera) {
    this.t += dt; const t = this.t;
    for (const L of this.lamps) if (L.i > 0) L.l.intensity = L.i * (1 + (Math.sin(t * 9.7 + L.s) * 0.6 + Math.sin(t * 23.3 + L.s * 2) * 0.4) * L.f);
    this.mist?.update(t, camera, 1); this.flies?.update(t); this.shafts?.update(t);
    if (this.ledger?.root.visible) this.ledger.update(dt);
    // ink pooling on the plinth
    this.puddleK += (this.puddleGoal - this.puddleK) * Math.min(1, dt * 7);
    this.puddle.visible = this.puddleK > 0.01;
    if (this.puddle.visible) { const s = this.puddle.scale.x; this.puddle.scale.set(s, 1, s); (this.puddle.material as THREE.MeshStandardMaterial).opacity = Math.min(1, this.puddleK * 1.2); }
  }

  dispose() {
    this.clearSet();
    this.ledger?.dispose(); this.ledger = null; this.ledgerP = null;
    for (const g of Object.values(this.geos)) g.dispose();
    this.topMesh.geometry.dispose();
    for (const m of this.plinthMats.values()) m.dispose();
    for (const P of this.lamps) { P.l.removeFromParent(); P.l.dispose(); }
    for (const l of [this.key, this.rim, this.hemi, this.crown]) { l.removeFromParent(); l.dispose(); }
    this.envTex.dispose();
    this.stage.removeFromParent();
  }
}
