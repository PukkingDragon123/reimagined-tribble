// Hand-sized and furniture props: barrels, kegs, crates, chests, lights, cannon, anchor, rope, nets, sacks, buckets,
// tables, stools, dummies, targets, boards, signposts, wells, fences, banners and flags.
// Builders write into a KitSet in prop-local space (metres, base on y=0, front faces +z).
import * as THREE from 'three';
import { mat4, type Kit, type Surf } from './kit';
import { type PropBuilder, type KitSet, V, TAU, h1 } from './core';
import type { TexKey } from '../tex';

// ---------------------------------------------------------------- shared bits
/** barrel body (staves + hoops + lid) into kit k; r = belly radius, h = height */
export function barrelBody(k: Kit, r: number, h: number, wood: Surf, hoop: Surf, o: { lid?: Surf; band?: Surf; seg?: number } = {}) {
  const seg = o.seg ?? 12, e = r * 0.84;
  k.lathe([[0.001, 0.02], [e, 0], [r * 0.96, h * 0.22], [r, h * 0.5], [r * 0.96, h * 0.78], [e, h], [e - 0.025, h], [0.001, h - 0.03]], seg, { rot: true, ...wood });
  for (const y of [0.1, 0.3, 0.7, 0.9]) {
    const rr = y < 0.2 || y > 0.8 ? r * 0.9 : r * 0.985; const hh = h * 0.05;
    k.lathe([[rr + 0.012, -hh / 2], [rr + 0.018, 0], [rr + 0.012, hh / 2]], seg, (o.band && (y === 0.3 || y === 0.7)) ? o.band : hoop, 0, h * y, 0);
  }
  k.cyl(e - 0.02, e - 0.02, 0.02, seg, o.lid ?? { ...wood, rot: false }, 0, h - 0.025, 0);
}
/** iron-bound plank box: w x h x d standing on y=0 with framed edges */
export function crateBody(k: Kit, w: number, h: number, d: number, wood: Surf, frame: Surf, brace = true) {
  k.boxB(w - 0.04, h - 0.04, d - 0.04, wood, 0, 0.02, 0);
  const t = 0.07;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.boxB(t, h, t, frame, sx * (w / 2 - t / 2), 0, sz * (d / 2 - t / 2));
  for (const y of [t / 2, h - t / 2]) { for (const sz of [-1, 1]) k.box(w, t, t, frame, 0, y, sz * (d / 2 - t / 2)); for (const sx of [-1, 1]) k.box(t, t, d - 2 * t, frame, sx * (w / 2 - t / 2), y, 0); }
  if (brace) for (const sz of [-1, 1]) k.beam(V(-w / 2 + t, t, sz * (d / 2 + 0.005)), V(w / 2 - t, h - t, sz * (d / 2 + 0.005)), t * 0.9, 0.03, frame);
}
/** a hanging/standing lantern (frame + glowing panes), base at y=0 */
export function lanternBody(k: Kit, s = 1, lit = true) {
  const w = 0.2 * s, h = 0.3 * s, iron: Surf = { t: 'ironDark' };
  k.boxB(w + 0.04 * s, 0.03 * s, w + 0.04 * s, iron, 0, 0, 0);
  k.boxB(w * 0.92, h * 0.86, w * 0.92, { t: 'canvas', c: '#ffd890', e: lit ? 1.4 : 0 }, 0, 0.03 * s, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.boxB(0.025 * s, h * 0.9, 0.025 * s, iron, sx * w / 2, 0.02 * s, sz * w / 2);
  k.cone(w * 0.8, 0.12 * s, 4, iron, 0, h + 0.05 * s, 0, 0, Math.PI / 4, 0);
  k.boxB(w + 0.04 * s, 0.025 * s, w + 0.04 * s, iron, 0, h * 0.92, 0);
  k.tube([V(0, h + 0.1 * s, 0), V(0, h + 0.17 * s, 0.03 * s), V(0, h + 0.2 * s, 0), V(0, h + 0.17 * s, -0.03 * s), V(0, h + 0.1 * s, 0)], 0.008 * s, iron, 3);
}
/** crossed flame cards (always glowing) into the cutout kit */
export function flameCards(c: Kit, x: number, y: number, z: number, s = 1) {
  for (const a of [0, Math.PI / 2]) c.plane(0.32 * s, 0.42 * s, { t: 'flame', e: -2.2 }, x, y + 0.2 * s, z, 0, a, 0);
}
const WOOD: Surf = { t: 'wood' }, DARK: Surf = { t: 'woodDark' }, IRON: Surf = { t: 'ironDark' };
const pick = <T,>(arr: T[], seed: number, i = 0) => arr[Math.floor(h1(seed, i) * arr.length) % arr.length];

// ---------------------------------------------------------------- builders
// ---------------------------------------------------------------- laundry garments
const FOLDG = new Map<string, THREE.BufferGeometry>();
/** grid in -0.5..0.5 (x, y) with vertical drape folds (z, metres) that deepen toward the free hem */
function foldGrid(nx: number, ny: number, folds: number, amp: number, ph = 0): THREE.BufferGeometry {
  const key = `${nx}|${ny}|${folds}|${amp}|${ph}`; let g = FOLDG.get(key); if (g) return g;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const u = i / nx, v = j / ny, hang = 0.25 + 0.75 * (1 - v);
    pos.push(u - 0.5 + Math.sin(v * 7 + ph) * 0.012 * (1 - v), v - 0.5, Math.sin(u * Math.PI * folds + ph) * amp * hang); uv.push(u, v);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  FOLDG.set(key, g); return g;
}
/** one garment hanging from (x, y) on the line (top edge at y), facing +z; k = the cloth layer (wind sway) */
function garment(k: Kit, kind: string, w: number, surf: Surf, x: number, y: number, z: number, rz: number, seed: number) {
  const ph = h1(seed, 3) * 6;
  k.at(x, y, z, 0, () => {
    if (kind === 'shirt') {
      const bh = w * 1.05;
      k.add(foldGrid(4, 5, 3, 0.03, ph), { ...surf, uv: 'keep', sway: (_x, yy) => (0.5 - yy) * 1.1 }, mat4(0, -bh / 2, 0, 0, 0, 0, w * 0.78, bh, 1));
      for (const sd of [-1, 1]) k.add(foldGrid(2, 3, 1, 0.02, ph + sd), { ...surf, uv: 'keep', sway: (_x, yy) => (0.5 - yy) * 1.2 + 0.2 }, mat4(sd * w * 0.44, -w * 0.32, 0.01, 0, 0, sd * 0.42, w * 0.26, w * 0.55, 1));
      k.add(foldGrid(3, 1, 1, 0.006, ph), { ...surf, c: new THREE.Color(surf.c as string).multiplyScalar(0.85), uv: 'keep', sway: 0 }, mat4(0, -0.03, 0.012, 0.2, 0, 0, w * 0.3, 0.07, 1)); // collar
    } else if (kind === 'trousers') {
      const lh = w * 1.6;
      k.add(foldGrid(3, 1, 1, 0.006, ph), { ...surf, uv: 'keep', sway: 0 }, mat4(0, -0.05, 0, 0, 0, 0, w, 0.1, 1)); // waistband
      for (const sd of [-1, 1]) k.add(foldGrid(2, 5, 2, 0.022, ph + sd * 2), { ...surf, uv: 'keep', sway: (_x, yy) => (0.5 - yy) * 1.2 }, mat4(sd * w * 0.24, -0.1 - lh / 2, 0, 0, 0, -sd * 0.05, w * 0.47, lh, 1));
    } else if (kind === 'sheet') {
      const fh = w * (0.75 + h1(seed, 5) * 0.35), bh = fh * (0.45 + h1(seed, 6) * 0.3);
      k.add(foldGrid(6, 6, 4, 0.045, ph), { ...surf, uv: 'keep', sway: (_x, yy) => (0.5 - yy) * 1.0 }, mat4(0, -fh / 2, 0.012, 0, 0, 0, w, fh, 1));
      k.add(foldGrid(6, 3, 3, 0.03, ph + 1), { ...surf, c: new THREE.Color(surf.c as string).multiplyScalar(0.8), uv: 'keep', sway: (_x, yy) => (0.5 - yy) * 0.8 }, mat4(0, -bh / 2, -0.012, 0, Math.PI, 0, w * 0.99, bh, 1)); // the fold over the back
    } else {
      const rh = w * (1.1 + h1(seed, 7) * 0.8);
      k.add(foldGrid(2, 4, 1, 0.02, ph), { ...surf, uv: 'keep', sway: (_x, yy) => (0.5 - yy) * 1.3 }, mat4(0, -rh / 2, 0, 0, 0, (h1(seed, 8) - 0.5) * 0.3, w, rh, 1));
    }
  }, 0, rz);
}

export const ITEMS: Record<string, PropBuilder> = {
  barrel(ks, o, info) {
    const s = o.scale ?? 1, seed = o.seed ?? 1; const tint = o.color ?? pick(['#ffffff', '#e8d2b8', '#d8c0a0', '#f4e4cc'], seed);
    ks.ink.at(0, 0, 0, h1(seed, 3) * TAU, () => barrelBody(ks.ink, 0.32 * s, 0.95 * s, { t: 'wood', c: tint, jit: 0.04 }, IRON));
    info.colliders.push({ type: 'circle', r: 0.34 * s, h: 0.95 * s }); info.breakable = true; info.throwable = true; info.hp = 20; info.size = [0.7 * s, 0.7 * s]; info.h = 0.95 * s;
  },
  powder_keg(ks, o, info) {
    const s = o.scale ?? 1, seed = o.seed ?? 1;
    ks.ink.at(0, 0, 0, h1(seed, 3) * TAU, () => {
      barrelBody(ks.ink, 0.27 * s, 0.74 * s, { t: 'woodDark', c: '#d8c8b8' }, IRON, { band: { t: 'paintWhite', c: '#c6302a' } });
      ks.ink.lathe([[0.27 * s + 0.004, 0.3 * s], [0.272 * s + 0.006, 0.37 * s], [0.27 * s + 0.004, 0.44 * s]], 12, { t: 'paintWhite', c: '#d23a2c' });
      ks.ink.tube([V(0.05 * s, 0.73 * s, 0), V(0.07 * s, 0.82 * s, 0.02 * s), V(0.12 * s, 0.86 * s, 0.05 * s)], 0.012 * s, { t: 'rope', c: '#806040' }, 3);
    });
    info.colliders.push({ type: 'circle', r: 0.29 * s, h: 0.74 * s }); info.breakable = true; info.throwable = true; info.explosive = true; info.hp = 10; info.size = [0.6 * s, 0.6 * s]; info.h = 0.74 * s;
  },
  crate(ks, o, info) {
    const s = o.scale ?? 1, seed = o.seed ?? 1; const sz = (o.v ?? Math.floor(h1(seed, 1) * 3)) % 3; const w = [0.62, 0.8, 1.0][sz] * s, h = [0.55, 0.75, 0.9][sz] * s;
    const tint = o.color ?? pick(['#ffffff', '#f0d8b8', '#e0c8a8', '#d8d0c0'], seed);
    ks.ink.at(0, 0, 0, (h1(seed, 4) - 0.5) * 0.3, () => {
      crateBody(ks.ink, w, h, w, { t: 'wood', c: tint }, { t: 'woodDark', c: tint }, sz > 0);
      if (o.fruit) ks.ink.box(w - 0.14, 0.02, w - 0.14, { t: 'fruit', uv: 'world' }, 0, h - 0.04, 0);
      if (sz === 2 && !o.fruit) ks.ink.plane(0.4 * s, 0.4 * s, { t: 'xmark', c: '#3a2a20' }, 0, h / 2, w / 2 + 0.006);
    });
    info.colliders.push({ type: 'box', w: w + 0.04, d: w + 0.04, h }); info.breakable = true; info.throwable = sz < 2; info.hp = 25; info.size = [w, w]; info.h = h;
  },
  chest(ks, o, info) {
    const s = o.scale ?? 1, w = 0.9 * s, d = 0.55 * s, h = 0.45 * s, gold = o.gold !== false;
    const band: Surf = gold ? { t: 'gilt' } : IRON; const k = ks.ink;
    k.boxB(w, h, d, { t: 'woodDark', c: o.color ?? '#f0e0d0' }, 0, 0, 0);
    // barrel lid: half cylinder along x
    const open = (o.open as number) ?? 0;
    k.at(0, h, -d / 2, 0, () => {
      k.cyl(d / 2, d / 2, w, 10, { t: 'woodDark', rot: true, c: o.color ?? '#f0e0d0' }, 0, 0, d / 2, 0, 0, Math.PI / 2);
      for (const x of [-w / 2 + 0.06, -w / 6, w / 6, w / 2 - 0.06].map((q) => q * 1)) k.cyl(d / 2 + 0.012, d / 2 + 0.012, 0.05 * s, 10, band, x, 0, d / 2, 0, 0, Math.PI / 2);
    }, -open);
    for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) { k.boxB(0.05 * s, h, d + 0.024, band, x, 0, 0); }
    k.boxB(w + 0.024, 0.05 * s, d + 0.024, band, 0, h - 0.06 * s, 0);
    k.boxB(0.14 * s, 0.17 * s, 0.03, band, 0, h - 0.17 * s, d / 2 + 0.01); k.boxB(0.05 * s, 0.06 * s, 0.03, IRON, 0, h - 0.13 * s, d / 2 + 0.03);
    if (open > 0.2) for (let i = 0; i < 18; i++) k.cyl(0.04 * s, 0.04 * s, 0.012, 8, { t: 'gold' }, (h1(i, 1) - 0.5) * w * 0.8, h - 0.02 + h1(i, 2) * 0.12 * s, (h1(i, 3) - 0.5) * d * 0.7, h1(i, 4) * 0.8, 0, h1(i, 5) * 0.8);
    info.colliders.push({ type: 'box', w: w + 0.04, d: d + 0.04, h: h + d / 2 }); info.breakable = true; info.hp = 40; info.size = [w, d]; info.h = h + d / 2;
    info.points.loot = V(0, h + 0.3, 0);
  },
  lantern(ks, o, info) {
    const s = o.scale ?? 1, lit = o.lit !== false;
    if (o.post) { // lantern post: wooden post with an arm, lantern hanging
      const ph = 2.4 * s; ks.ink.boxB(0.14 * s, ph, 0.14 * s, WOOD, 0, 0, 0); ks.ink.boxB(0.3 * s, 0.12 * s, 0.3 * s, DARK, 0, 0, 0);
      ks.ink.box(0.08 * s, 0.08 * s, 0.6 * s, DARK, 0, ph - 0.1 * s, 0.26 * s); ks.ink.beam(V(0, ph - 0.5 * s, 0.05 * s), V(0, ph - 0.14 * s, 0.4 * s), 0.05 * s, 0.05 * s, DARK);
      ks.ink.at(0, ph - 0.66 * s, 0.5 * s, 0, () => lanternBody(ks.ink, s, lit));
      ks.ink.rod(V(0, ph - 0.14 * s, 0.5 * s), V(0, ph - 0.26 * s, 0.5 * s), 0.01 * s, 3, IRON);
      info.lights.push({ x: 0, y: ph - 0.5 * s, z: 0.5 * s, color: 0xffb060, intensity: 6, dist: 9, night: true });
      info.colliders.push({ type: 'circle', r: 0.16 * s, h: ph }); info.size = [0.4, 0.8]; info.h = ph;
    } else {
      lanternBody(ks.ink, s, lit);
      info.lights.push({ x: 0, y: 0.18 * s, z: 0, color: 0xffb060, intensity: 4, dist: 7, night: true });
      info.throwable = true; info.breakable = true; info.hp = 5; info.colliders.push({ type: 'circle', r: 0.14 * s, h: 0.4 * s }); info.size = [0.3, 0.3]; info.h = 0.4 * s;
    }
  },
  torch(ks, o, info) {
    const s = o.scale ?? 1, h = (o.h ?? 1.7) * s; const k = ks.ink;
    if (o.wall) { k.box(0.06 * s, 0.4 * s, 0.06 * s, WOOD, 0, 0.2 * s, 0.12 * s, -0.5); k.boxB(0.16 * s, 0.06 * s, 0.06 * s, IRON, 0, 0.1 * s, 0.02); }
    else { k.cyl(0.035 * s, 0.05 * s, h, 6, { t: 'wood' }, 0, h / 2, 0); for (const a of [0, 2.1, 4.2]) k.beam(V(0, 0.4 * s, 0), V(Math.cos(a) * 0.25 * s, 0, Math.sin(a) * 0.25 * s), 0.04 * s, 0.04 * s, DARK); }
    const top = o.wall ? V(0, 0.42 * s, 0.24 * s) : V(0, h, 0);
    k.cyl(0.07 * s, 0.05 * s, 0.14 * s, 6, { t: 'burlap', c: '#806048' }, top.x, top.y - 0.02 * s, top.z);
    k.cyl(0.075 * s, 0.075 * s, 0.03 * s, 6, IRON, top.x, top.y - 0.06 * s, top.z);
    flameCards(ks.cutout, top.x, top.y, top.z, s * 1.25);
    info.fx.push({ kind: 'fire', x: top.x, y: top.y + 0.15 * s, z: top.z });
    info.lights.push({ x: top.x, y: top.y + 0.3 * s, z: top.z, color: 0xff9040, intensity: 6, dist: 10 });
    if (!o.wall) info.colliders.push({ type: 'circle', r: 0.12 * s, h }); info.size = [0.3, 0.3]; info.h = h + 0.4 * s;
  },
  cannon(ks, o, info) {
    const s = o.scale ?? 1; const k = ks.ink; const L = 1.9 * s; const carriage: Surf = { t: 'wood', c: o.color ?? '#e8c8a8' };
    // carriage cheeks: stepped side profile (z = forward)
    const sh = new THREE.Shape([new THREE.Vector2(-0.55, 0), new THREE.Vector2(0.6, 0), new THREE.Vector2(0.6, 0.34), new THREE.Vector2(0.25, 0.34), new THREE.Vector2(0.25, 0.42), new THREE.Vector2(-0.1, 0.42), new THREE.Vector2(-0.1, 0.5), new THREE.Vector2(-0.55, 0.5)].map((p) => p.multiplyScalar(s)));
    for (const sx of [-1, 1]) k.extrude(sh, 0.09 * s, carriage, sx * 0.24 * s, 0.1 * s, 0, 0, Math.PI / 2, 0);
    k.box(0.4 * s, 0.1 * s, 1.0 * s, carriage, 0, 0.16 * s, 0.02 * s);
    for (const z of [-0.4, 0.45]) { k.cyl(0.04 * s, 0.04 * s, 0.7 * s, 6, IRON, 0, 0.17 * s, z * s, 0, 0, Math.PI / 2); for (const sx of [-1, 1]) { k.cyl(0.17 * s, 0.17 * s, 0.07 * s, 10, { t: 'woodDark', uv: 'box' }, sx * 0.36 * s, 0.17 * s, z * s, 0, 0, Math.PI / 2); k.cyl(0.05 * s, 0.05 * s, 0.09 * s, 6, IRON, sx * 0.36 * s, 0.17 * s, z * s, 0, 0, Math.PI / 2); } }
    // barrel: lathe along +z, slight elevation
    k.at(0, 0.62 * s, 0.3 * s, 0, () => {
      k.lathe([[0.001, -0.62], [0.12, -0.66], [0.2, -0.6], [0.21, -0.45], [0.19, -0.42], [0.18, 0.2], [0.16, 0.22], [0.155, 0.95], [0.18, 1.0], [0.19, 1.08], [0.15, 1.1], [0.09, 1.1], [0.09, 1.04]].map(([a, b]) => [a * s, b * s]), 12, { t: 'iron' }, 0, 0, 0, Math.PI / 2 - 0.06, 0, 0);
      k.sphere(0.07 * s, 6, 4, IRON, 0, 0.04 * s, -0.72 * s);
      for (const z of [-0.42, 0.22, 0.98]) k.lathe([[0.2 * s, -0.02 * s], [0.215 * s, 0], [0.2 * s, 0.02 * s]], 12, { t: 'ironDark' }, 0, Math.sin(0.06) * z * s, z * s, Math.PI / 2 - 0.06, 0, 0);
      k.cyl(0.05 * s, 0.05 * s, 0.6 * s, 6, IRON, 0, 0, 0.05 * s, 0, 0, Math.PI / 2);
    });
    if (o.balls !== false) for (let i = 0; i < 3; i++) k.sphere(0.09 * s, 7, 5, { t: 'ironDark' }, 0.5 * s + (i % 2) * 0.17 * s, 0.09 * s + (i === 2 ? 0.14 * s : 0), -0.45 * s + (i === 2 ? 0.085 * s : i * 0.17 * s));
    info.colliders.push({ type: 'box', w: 0.9 * s, d: L, h: 0.8 * s }); info.size = [0.9 * s, L]; info.h = 0.85 * s; info.points.muzzle = V(0, 0.68 * s, 1.0 * s); info.hp = 120;
  },
  anchor(ks, o, info) {
    const s = o.scale ?? 1, k = ks.ink; const lean = (o.lean as number) ?? 0;
    k.at(0, 0, 0, 0, () => {
      k.box(0.12 * s, 1.6 * s, 0.1 * s, IRON, 0, 0.95 * s, 0);
      const arc: THREE.Vector3[] = []; for (let i = 0; i <= 10; i++) { const a = Math.PI * (0.1 + 0.8 * (i / 10)); arc.push(V(-Math.cos(a) * 0.62 * s, 0.75 * s - Math.sin(a) * 0.6 * s, 0)); }
      k.tube(arc, 0.065 * s, IRON, 6);
      for (const sx of [-1, 1]) { const fl = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.2 * s, -0.08 * s), new THREE.Vector2(0.06 * s, 0.3 * s)]); k.extrude(fl, 0.05 * s, IRON, sx * 0.6 * s, 0.68 * s, 0, 0, sx < 0 ? 0 : Math.PI, sx < 0 ? 0.3 : 0.3); }
      k.box(1.0 * s, 0.12 * s, 0.12 * s, { t: 'woodDark' }, 0, 1.6 * s, 0, 0, Math.PI / 2, 0);
      const ring: THREE.Vector3[] = []; for (let i = 0; i <= 12; i++) { const a = (i / 12) * TAU; ring.push(V(0, 1.86 * s + Math.cos(a) * 0.11 * s, Math.sin(a) * 0.11 * s)); }
      k.tube(ring, 0.022 * s, IRON, 4, true);
      k.sphere(0.09 * s, 6, 4, IRON, 0, 0.16 * s, 0);
    }, lean);
    info.colliders.push({ type: 'box', w: 1.3 * s, d: 0.5 * s, h: 2 * s }); info.size = [1.3 * s, 0.6 * s]; info.h = 2 * s;
  },
  rope_coil(ks, o, info) {
    const s = o.scale ?? 1, pts: THREE.Vector3[] = []; const turns = 4.5;
    for (let i = 0; i <= turns * 14; i++) { const a = (i / 14) * TAU; const layer = Math.floor(i / 28); const r = (0.3 - (i / (turns * 14)) * 0.12) * s; pts.push(V(Math.cos(a) * r, (0.04 + layer * 0.06 + (i % 28) * 0.0015) * s, Math.sin(a) * r)); }
    ks.solid.tube(pts, 0.035 * s, { t: 'rope', c: o.color ?? '#ffffff' }, 5);
    ks.solid.tube([pts[pts.length - 1], V(0.1 * s, 0.1 * s, 0.25 * s), V(0.3 * s, 0.035 * s, 0.45 * s), V(0.55 * s, 0.035 * s, 0.5 * s)], 0.035 * s, { t: 'rope' }, 5);
    info.size = [0.7 * s, 0.7 * s]; info.h = 0.25 * s; info.throwable = true;
  },
  net(ks, o, info) { // fishing net drying between two posts, cork floats along the top
    const s = o.scale ?? 1, w = (o.w ?? 2.6) * s, h = 1.9 * s;
    for (const sx of [-1, 1]) { ks.solid.cyl(0.06 * s, 0.07 * s, h + 0.2 * s, 6, { t: 'drift', rot: true }, sx * w / 2, (h + 0.2 * s) / 2, 0); }
    ks.solid.tube([V(-w / 2, h, 0), V(0, h - 0.15 * s, 0.02), V(w / 2, h, 0)], 0.015 * s, { t: 'rope' }, 3);
    ks.cutout.sheet(w * 0.96, h * 0.8, 8, 4, { t: 'net', su: w / 0.35, sv: (h * 0.8) / 0.35, sway: (x, y) => (0.5 - y) * 0.6 * (1 - Math.abs(x) * 1.6) }, 0, h * 0.54, 0.01);
    for (let i = 0; i < 7; i++) { const x = -w / 2 + (i + 0.5) * (w / 7); ks.solid.cyl(0.05 * s, 0.05 * s, 0.09 * s, 6, { t: 'wood', c: '#f0b070' }, x, h - 0.1 * s - Math.sin((i + 0.5) / 7 * Math.PI) * 0.14 * s, 0.02, 0, 0, Math.PI / 2); }
    info.colliders.push({ type: 'box', w: w + 0.2, d: 0.3, h }); info.size = [w, 0.4]; info.h = h;
  },
  sack(ks, o, info) {
    const s = o.scale ?? 1, n = (o.v ?? 1) as number; const k = ks.solid;
    const one = (x: number, z: number, y: number, ry: number, tip: number) => k.at(x, y, z, ry, () => {
      k.lathe([[0.001, 0], [0.2, 0.01], [0.27, 0.12], [0.27, 0.3], [0.21, 0.46], [0.1, 0.53], [0.07, 0.56], [0.11, 0.62], [0.06, 0.66], [0.001, 0.65]].map(([a, b]) => [a * s, b * s]), 8, { t: 'burlap', c: o.color ?? '#ffffff', jit: 0.06 });
      k.lathe([[0.085 * s, 0.54 * s], [0.095 * s, 0.56 * s], [0.085 * s, 0.58 * s]], 8, { t: 'rope' });
    }, 0, tip);
    one(0, 0, 0, 0, 0); if (n > 1) one(0.42 * s, 0.1 * s, 0, 1, 0.15); if (n > 2) one(0.2 * s, 0.08 * s, 0.32 * s, 2, 1.35);
    info.colliders.push({ type: 'circle', r: 0.3 * s * (n > 1 ? 1.5 : 1), h: 0.6 * s }); info.throwable = n === 1; info.breakable = true; info.hp = 8; info.size = [0.6 * s, 0.6 * s]; info.h = 0.66 * s;
  },
  bucket(ks, o, info) {
    const s = o.scale ?? 1, k = ks.ink;
    k.lathe([[0.001, 0.02], [0.13, 0], [0.16, 0.32], [0.145, 0.32], [0.12, 0.04], [0.001, 0.04]].map(([a, b]) => [a * s, b * s]), 10, { t: 'wood', rot: true });
    for (const y of [0.06, 0.26]) k.lathe([[0.137 * s + 0.01 + y * 0.09 * s, y * s - 0.015 * s], [0.14 * s + 0.016 + y * 0.09 * s, y * s], [0.137 * s + 0.01 + y * 0.09 * s, y * s + 0.015 * s]], 10, IRON);
    if (o.water !== false) k.cyl(0.145 * s, 0.145 * s, 0.01, 10, { t: 'water' }, 0, 0.26 * s, 0);
    k.tube([V(-0.16 * s, 0.3 * s, 0), V(-0.1 * s, 0.45 * s, 0), V(0.1 * s, 0.45 * s, 0), V(0.16 * s, 0.3 * s, 0)], 0.008 * s, IRON, 3);
    info.throwable = true; info.breakable = true; info.hp = 5; info.colliders.push({ type: 'circle', r: 0.17 * s, h: 0.34 * s }); info.size = [0.35, 0.35]; info.h = 0.34 * s;
  },
  table(ks, o, info) {
    const s = o.scale ?? 1, w = (o.w ?? 1.6) * s, d = (o.d ?? 0.85) * s, h = 0.78 * s, k = ks.ink; const tint = o.color ?? '#ffffff';
    k.boxB(w, 0.07 * s, d, { t: 'wood', c: tint }, 0, h - 0.07 * s, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.boxB(0.08 * s, h - 0.07 * s, 0.08 * s, { t: 'woodDark', c: tint }, sx * (w / 2 - 0.12 * s), 0, sz * (d / 2 - 0.1 * s));
    for (const sz of [-1, 1]) k.box(w - 0.24 * s, 0.06 * s, 0.04 * s, { t: 'woodDark', c: tint }, 0, 0.18 * s, sz * (d / 2 - 0.1 * s));
    k.box(0.04 * s, 0.06 * s, d - 0.2 * s, { t: 'woodDark' }, 0, 0.18 * s, 0);
    if (o.items !== false) { // mugs and a candle stub
      const seed = o.seed ?? 1;
      for (let i = 0; i < 3; i++) { const x = (h1(seed, i) - 0.5) * (w - 0.4 * s), z = (h1(seed, i + 9) - 0.5) * (d - 0.3 * s); k.cyl(0.045 * s, 0.04 * s, 0.11 * s, 7, { t: i === 2 ? 'brass' : 'wood', rot: true }, x, h + 0.055 * s, z); }
      k.cyl(0.03 * s, 0.03 * s, 0.1 * s, 6, { t: 'canvas', c: '#fff4e0', e: 0.8 }, w * 0.3, h + 0.05 * s, -d * 0.2);
    }
    info.colliders.push({ type: 'box', w, d, h }); info.breakable = true; info.hp = 30; info.size = [w, d]; info.h = h;
    info.points.top = V(0, h, 0);
  },
  stool(ks, o, info) {
    const s = o.scale ?? 1, k = ks.solid;
    k.cyl(0.19 * s, 0.19 * s, 0.05 * s, 10, { t: 'wood' }, 0, 0.46 * s, 0);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.3; k.rod(V(Math.cos(a) * 0.12 * s, 0.44 * s, Math.sin(a) * 0.12 * s), V(Math.cos(a) * 0.2 * s, 0, Math.sin(a) * 0.2 * s), 0.025 * s, 5, DARK); }
    info.throwable = true; info.breakable = true; info.hp = 8; info.colliders.push({ type: 'circle', r: 0.2 * s, h: 0.48 * s }); info.size = [0.4, 0.4]; info.h = 0.48 * s;
  },
  bench(ks, o, info) {
    const s = o.scale ?? 1, w = (o.w ?? 1.6) * s, k = ks.solid;
    k.boxB(w, 0.06 * s, 0.34 * s, WOOD, 0, 0.42 * s, 0);
    for (const sx of [-1, 1]) { k.boxB(0.07 * s, 0.42 * s, 0.3 * s, DARK, sx * (w / 2 - 0.15 * s), 0, 0); }
    info.colliders.push({ type: 'box', w, d: 0.36 * s, h: 0.48 * s }); info.size = [w, 0.4]; info.h = 0.48 * s; info.points.seat = V(0, 0.48 * s, 0);
  },
  training_dummy(ks, o, info) {
    const s = o.scale ?? 1, k = ks.ink;
    k.boxB(0.12 * s, 1.75 * s, 0.12 * s, WOOD, 0, 0, 0);
    for (const a of [0, Math.PI / 2]) k.box(0.8 * s, 0.08 * s, 0.1 * s, DARK, 0, 0.05 * s, 0, 0, a, 0);
    k.lathe([[0.08, 0.55], [0.24, 0.6], [0.27, 0.85], [0.25, 1.2], [0.2, 1.38], [0.07, 1.42]].map(([a, b]) => [a * s, b * s]), 8, { t: 'straw' });
    k.box(1.1 * s, 0.09 * s, 0.09 * s, DARK, 0, 1.28 * s, 0);
    for (const sx of [-1, 1]) k.cyl(0.08 * s, 0.07 * s, 0.32 * s, 6, { t: 'straw' }, sx * 0.55 * s, 1.18 * s, 0);
    k.sphere(0.19 * s, 8, 6, { t: 'burlap' }, 0, 1.62 * s, 0, 1.05);
    k.plane(0.22 * s, 0.22 * s, { t: 'target' }, 0, 1.02 * s, 0.265 * s);
    for (const y of [0.75, 1.15]) k.lathe([[0.265 * s, y * s - 0.02 * s], [0.275 * s, y * s], [0.265 * s, y * s + 0.02 * s]], 8, { t: 'rope' });
    k.box(0.1 * s, 0.025 * s, 0.02, { t: 'ironDark', c: '#201810' }, -0.06 * s, 1.66 * s, 0.18 * s);
    info.colliders.push({ type: 'circle', r: 0.3 * s, h: 1.8 * s }); info.breakable = true; info.hp = 60; info.size = [1.1 * s, 0.6]; info.h = 1.8 * s;
  },
  target(ks, o, info) {
    const s = o.scale ?? 1, k = ks.ink;
    k.at(0, 0.95 * s, 0, 0, () => { k.cyl(0.55 * s, 0.55 * s, 0.16 * s, 14, { t: 'straw' }, 0, 0, 0, Math.PI / 2, 0, 0); k.plane(1.02 * s, 1.02 * s, { t: 'target' }, 0, 0, 0.082 * s); }, -0.25);
    for (const [x, z] of [[-0.45, 0.25], [0.45, 0.25], [0, -0.5]]) k.rod(V(0, 1.3 * s, -0.1 * s), V(x * s, 0, z * s), 0.03 * s, 5, DARK);
    info.colliders.push({ type: 'circle', r: 0.5 * s, h: 1.5 * s }); info.breakable = true; info.hp = 30; info.size = [1.1 * s, 0.8 * s]; info.h = 1.5 * s; info.points.bull = V(0, 0.95 * s, 0.1 * s);
  },
  bounty_board(ks, o, info) {
    const s = o.scale ?? 1, w = 2.2 * s, k = ks.ink;
    for (const sx of [-1, 1]) k.boxB(0.14 * s, 2.5 * s, 0.14 * s, DARK, sx * w / 2, 0, 0);
    k.boxB(w, 1.3 * s, 0.08 * s, { t: 'wood', c: '#d8b890' }, 0, 0.8 * s, 0);
    k.box(w + 0.5 * s, 0.06 * s, 0.6 * s, { t: 'roof' }, 0, 2.52 * s, 0.05 * s, 0.35);
    k.box(w + 0.2 * s, 0.1 * s, 0.12 * s, DARK, 0, 2.3 * s, 0);
    const seed = o.seed ?? 3;
    for (let i = 0; i < 5; i++) { const x = -w / 2 + 0.3 * s + i * (w - 0.6 * s) / 4 + (h1(seed, i) - 0.5) * 0.1, y = 1.45 * s + (h1(seed, i + 5) - 0.5) * 0.25 * s; k.plane(0.36 * s, 0.48 * s, { t: 'wanted' }, x, y, 0.05 * s, 0, 0, (h1(seed, i + 2) - 0.5) * 0.15); k.box(0.02, 0.02, 0.02, IRON, x, y + 0.2 * s, 0.06 * s); }
    for (let i = 0; i < 3; i++) k.plane(0.25 * s, 0.2 * s, { t: 'paper' }, -0.6 * s + i * 0.55 * s, 1.0 * s + (i % 2) * 0.05, 0.05 * s, 0, 0, (h1(seed, 20 + i) - 0.5) * 0.3);
    info.colliders.push({ type: 'box', w: w + 0.3, d: 0.35, h: 2.6 * s }); info.size = [w, 0.5]; info.h = 2.6 * s; info.points.read = V(0, 0, 1.0);
  },
  signpost(ks, o, info) {
    const s = o.scale ?? 1, k = ks.ink; k.boxB(0.12 * s, 2.3 * s, 0.12 * s, DARK, 0, 0, 0);
    const n = (o.v ?? 3) as number;
    for (let i = 0; i < n; i++) {
      const sh = new THREE.Shape([new THREE.Vector2(0, -0.11), new THREE.Vector2(0.85, -0.11), new THREE.Vector2(1.0, 0), new THREE.Vector2(0.85, 0.11), new THREE.Vector2(0, 0.11)].map((p) => p.multiplyScalar(s)));
      const a = (o.dirs as number[] | undefined)?.[i] ?? (i * 2.1 + 0.4); const col = ['#f0e0c0', '#e8c890', '#d8b080'][i % 3];
      k.extrude(sh, 0.04 * s, { t: 'wood', c: col }, 0, 2.05 * s - i * 0.3 * s, 0, 0, a, 0);
    }
    k.cone(0.1 * s, 0.12 * s, 4, DARK, 0, 2.36 * s, 0, 0, Math.PI / 4, 0);
    info.colliders.push({ type: 'circle', r: 0.12 * s, h: 2.3 * s }); info.size = [0.4, 0.4]; info.h = 2.4 * s;
  },
  well(ks, o, info) {
    const s = o.scale ?? 1, k = ks.ink, R = 0.85 * s;
    k.cyl(R, R, 0.8 * s, 14, { t: 'stone' }, 0, 0.4 * s, 0, 0, 0, 0, true);
    k.cyl(R - 0.18 * s, R - 0.18 * s, 0.8 * s, 14, { t: 'stoneDark' }, 0, 0.4 * s, 0, 0, 0, 0, true);
    k.lathe([[R - 0.2 * s, 0.78 * s], [R + 0.06 * s, 0.8 * s], [R + 0.06 * s, 0.92 * s], [R - 0.2 * s, 0.92 * s]], 14, { t: 'stone', c: '#e0d8c8' });
    k.cyl(R - 0.2 * s, R - 0.2 * s, 0.02, 14, { t: 'water' }, 0, 0.3 * s, 0);
    for (const sx of [-1, 1]) k.boxB(0.14 * s, 2.0 * s, 0.14 * s, DARK, sx * (R - 0.05 * s), 0.8 * s, 0);
    k.cyl(0.08 * s, 0.08 * s, 2 * R, 8, WOOD, 0, 2.2 * s, 0, 0, 0, Math.PI / 2);
    k.box(0.06 * s, 0.3 * s, 0.05 * s, IRON, R + 0.05 * s, 2.1 * s, 0);
    for (const sz of [-1, 1]) k.box(2 * R + 0.5 * s, 0.07 * s, 0.85 * s, { t: o.thatch ? 'thatch' : 'roof' }, 0, 2.95 * s - 0.0, sz * 0.33 * s, sz * 0.75);
    k.box(2 * R + 0.5 * s, 0.1 * s, 0.1 * s, DARK, 0, 3.22 * s, 0);
    for (const sx of [-1, 1]) k.beam(V(sx * (R - 0.05 * s), 2.75 * s, 0), V(sx * (R - 0.05 * s), 3.2 * s, 0), 0.1 * s, 0.1 * s, DARK);
    k.tube([V(0.1 * s, 2.15 * s, 0), V(0.1 * s, 1.4 * s, 0)], 0.012 * s, { t: 'rope' }, 3);
    k.at(0.1 * s, 1.05 * s, 0, 0.3, () => { k.lathe([[0.001, 0.02], [0.12, 0], [0.15, 0.3], [0.13, 0.3], [0.11, 0.04], [0.001, 0.04]].map(([a, b]) => [a * s, b * s]), 8, { t: 'wood', rot: true }); });
    info.colliders.push({ type: 'circle', r: R + 0.08, h: 0.92 * s }); info.size = [2 * R + 0.5, 2 * R]; info.h = 3.3 * s; info.points.use = V(0, 0, R + 0.6);
  },
  fence(ks, o, info) {
    const s = o.scale ?? 1, L = (o.len ?? 3) as number, k = ks.solid; const n = Math.max(1, Math.round(L / 1.5)); const seed = o.seed ?? 1;
    const kind = (o.v ?? 0) as number; // 0 rail, 1 picket, 2 driftwood
    const post: Surf = { t: kind === 2 ? 'drift' : 'woodDark' }, rail: Surf = { t: kind === 2 ? 'drift' : 'wood', c: o.color ?? '#ffffff' };
    for (let i = 0; i <= n; i++) { const x = -L / 2 + (i / n) * L; k.boxB(0.11 * s, 1.05 * s + h1(seed, i) * 0.1, 0.11 * s, post, x, -0.1, 0, (h1(seed, i + 3) - 0.5) * 0.3); }
    if (kind === 1) { for (const y of [0.3, 0.75]) k.box(L, 0.07 * s, 0.04 * s, rail, 0, y * s, -0.06 * s); const m = Math.round(L / 0.16); for (let i = 0; i < m; i++) { const x = -L / 2 + (i + 0.5) * (L / m); k.boxB(0.1 * s, 0.9 * s + (i % 2) * 0.05, 0.03 * s, rail, x, 0.05, -0.1 * s); } }
    else for (const y of [0.45, 0.85]) k.box(L + 0.1, 0.09 * s, 0.06 * s, rail, 0, y * s + (h1(seed, y * 10) - 0.5) * 0.05, 0.07 * s, 0, 0, (h1(seed, y * 7) - 0.5) * 0.04);
    info.colliders.push({ type: 'box', w: L, d: 0.2, h: 1.0 * s }); info.size = [L, 0.3]; info.h = 1.1 * s;
  },
  banner(ks, o, info) { // pole + crossbar + hanging cloth banner (sways)
    const s = o.scale ?? 1, h = (o.h ?? 4.5) * s, k = ks.ink; const tex = (o.flag ?? 'banner_crab') as TexKey;
    k.cyl(0.05 * s, 0.06 * s, h, 6, { t: 'woodDark' }, 0, h / 2, 0); k.sphere(0.08 * s, 6, 4, { t: 'gold' }, 0, h + 0.05 * s, 0);
    k.cyl(0.03 * s, 0.03 * s, 1.0 * s, 5, { t: 'woodDark' }, 0, h - 0.2 * s, 0.03 * s, 0, 0, Math.PI / 2);
    ks.cloth.sheet(0.9 * s, 1.8 * s, 2, 6, { t: tex, sway: (_x, y) => (0.5 - y) * 0.9 }, 0, h - 1.12 * s, 0.05 * s);
    info.colliders.push({ type: 'circle', r: 0.1, h }); info.size = [1, 0.4]; info.h = h;
  },
  flag(ks, o, info) { // flagpole with a waving flag (texture = flag_<id> or any tile)
    const s = o.scale ?? 1, h = (o.h ?? 6) * s, k = ks.ink; const f = (o.flag ?? 'flag_admiralty') as TexKey;
    k.cyl(0.05 * s, 0.08 * s, h, 7, { t: o.white ? 'paintWhite' : 'woodDark' }, 0, h / 2, 0); k.sphere(0.09 * s, 6, 4, { t: 'gold' }, 0, h + 0.06 * s, 0);
    if (!o.noBase) k.boxB(0.5 * s, 0.3 * s, 0.5 * s, { t: 'stone' }, 0, 0, 0);
    ks.cloth.sheet(1.6 * s, 1.0 * s, 8, 4, { t: f, sway: (x) => (x + 0.5) * 1.1 }, 0.82 * s, h - 0.55 * s, 0);
    ks.solid.tube([V(0.04 * s, h - 0.05 * s, 0), V(0.04 * s, h - 1.05 * s, 0)], 0.008, { t: 'rope' }, 3);
    info.colliders.push({ type: 'circle', r: 0.25 * s, h }); info.size = [0.6, 0.6]; info.h = h;
  },
  brazier(ks, o, info) {
    const s = o.scale ?? 1, k = ks.ink;
    k.lathe([[0.001, 0.75], [0.3, 0.78], [0.42, 0.98], [0.38, 1.0], [0.26, 0.84], [0.001, 0.82]].map(([a, b]) => [a * s, b * s]), 10, { t: 'iron' });
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; k.rod(V(Math.cos(a) * 0.25 * s, 0.82 * s, Math.sin(a) * 0.25 * s), V(Math.cos(a) * 0.38 * s, 0, Math.sin(a) * 0.38 * s), 0.03 * s, 4, IRON); }
    k.sphere(0.28 * s, 6, 3, { t: 'charred', e: -0.8 }, 0, 0.88 * s, 0, 0.4);
    flameCards(ks.cutout, 0, 0.88 * s, 0, 1.4 * s);
    info.fx.push({ kind: 'fire', x: 0, y: 1.1 * s, z: 0 }); info.lights.push({ x: 0, y: 1.4 * s, z: 0, color: 0xff8030, intensity: 10, dist: 14 });
    info.colliders.push({ type: 'circle', r: 0.42 * s, h: 1.0 * s }); info.size = [0.9, 0.9]; info.h = 1.5 * s;
  },
  campfire(ks, o, info) {
    const s = o.scale ?? 1, k = ks.solid;
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; k.rock(0.16 * s, 0.11 * s, 0.13 * s, { t: 'stone' }, i + 3, Math.cos(a) * 0.55 * s, 0.05, Math.sin(a) * 0.55 * s, a, 0); }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4; k.rod(V(Math.cos(a) * 0.4 * s, 0.03, Math.sin(a) * 0.4 * s), V(0, 0.32 * s, 0), 0.05 * s, 5, { t: 'charred' }); }
    k.cyl(0.3 * s, 0.35 * s, 0.04, 8, { t: 'charred', e: -0.6 }, 0, 0.02, 0);
    flameCards(ks.cutout, 0, 0.08, 0, 1.6 * s);
    info.fx.push({ kind: 'fire', x: 0, y: 0.3 * s, z: 0 }); info.lights.push({ x: 0, y: 0.8 * s, z: 0, color: 0xff8030, intensity: 12, dist: 16 });
    info.colliders.push({ type: 'circle', r: 0.6 * s, h: 0.4 }); info.size = [1.4, 1.4]; info.h = 0.8;
  },
  crate_stack(ks, o, info) { // a cargo pile: crates, barrels and sacks (static dressing)
    const seed = o.seed ?? 1, s = o.scale ?? 1;
    const sub = (name: string, x: number, y: number, z: number, ry: number, oo: Record<string, unknown> = {}) => ks.at(x * s, y * s, z * s, ry, () => ITEMS[name](ks, { seed: seed * 7 + x * 13 + z, scale: s, ...oo }, { ...info, colliders: [] }));
    sub('crate', -0.5, 0, 0, 0.1, { v: 2 }); sub('crate', 0.5, 0, 0.1, -0.15, { v: 1 }); sub('crate', -0.45, 0.9, 0.05, 0.4, { v: 0 });
    sub('barrel', 1.25, 0, -0.2, 0); sub('sack', 0.4, 0, 0.75, 0.5, { v: 2 });
    if (h1(seed, 2) > 0.4) sub('barrel', 1.0, 0, 0.55, 1);
    info.colliders.push({ type: 'box', w: 2.6 * s, d: 1.4 * s, h: 1.5 * s, x: 0.3 * s }); info.size = [2.8 * s, 1.6 * s]; info.h = 1.5 * s;
  },
  rowboat(ks, o, info) { // beached / moored rowboat
    const s = o.scale ?? 1, k = ks.ink, L = 3.2 * s, B = 1.1 * s, col = o.color ?? '#5a8ab0';
    const prof: number[][] = []; for (let i = 0; i <= 8; i++) { const t = i / 8; prof.push([t, Math.sin(t * Math.PI) ** 0.6]); }
    // hull: lofted ribbon per side
    for (const sd of [-1, 1]) {
      const top: THREE.Vector3[] = [], bot: THREE.Vector3[] = [];
      for (const [t, w] of prof) { const z = (t - 0.5) * L; top.push(V(sd * w * B / 2, 0.55 * s + Math.abs(t - 0.5) * 0.25 * s, z)); bot.push(V(sd * w * B * 0.3, 0.05 * s, z)); }
      for (let i = 0; i < 8; i++) {
        if (sd > 0) { k.quad(top[i], top[i + 1], bot[i + 1], bot[i], { t: 'hull', c: col }); k.quad(bot[i], bot[i + 1], top[i + 1], top[i], { t: 'hullWood' }); }
        else { k.quad(bot[i], bot[i + 1], top[i + 1], top[i], { t: 'hull', c: col }); k.quad(top[i], top[i + 1], bot[i + 1], bot[i], { t: 'hullWood' }); }
      }
      for (let i = 0; i < 8; i++) k.beam(top[i], top[i + 1], 0.06 * s, 0.05 * s, { t: 'woodDark' });
    }
    k.box(B * 0.32, 0.04, L * 0.9, { t: 'deck' }, 0, 0.07 * s, 0);
    for (const z of [-0.5, 0.35]) k.box(B * 0.9, 0.05 * s, 0.26 * s, WOOD, 0, 0.38 * s, z * s);
    for (const sd of [-1, 1]) k.rod(V(sd * 0.45 * s, 0.55 * s, -0.1 * s), V(sd * 0.1 * s, 0.32 * s, 1.2 * s), 0.025 * s, 4, WOOD);
    info.colliders.push({ type: 'box', w: B, d: L, h: 0.7 * s }); info.size = [B, L]; info.h = 0.7 * s;
  },
  laundry(ks, o, info) { // line between two posts (or `len` along +x from 0) with flapping clothes
    // rise: the far end is that much higher (lines strung between ribs / balconies); sag: dip at the middle
    const s = o.scale ?? 1, L = (o.len ?? 4) as number, h = (o.h ?? 2.2) as number, sag = (o.sag as number) ?? Math.min(0.6, L * 0.06), rise = (o.rise as number) ?? 0; const seed = o.seed ?? 1; const posts = o.posts !== false;
    if (posts) for (const x of [0, L]) ks.solid.cyl(0.05, 0.06, h + 0.1 + (x ? rise : 0), 6, { t: 'drift' }, x, (h + 0.1 + (x ? rise : 0)) / 2 - 0.05, 0);
    const line = (t: number) => V(t * L, h + rise * t - Math.sin(t * Math.PI) * sag, 0);
    const nSeg = Math.max(4, Math.round(L / 1.5)); ks.solid.tube(Array.from({ length: nSeg + 1 }, (_, i) => line(i / nSeg)), L > 8 ? 0.016 : 0.01, { t: 'rope' }, 3);
    // real garments, not cut-out icons: folded cloth panels (shirt body + sleeves + collar, trouser legs on a waistband,
    // sheets thrown over the line, rags, sailor stripes), sun-faded colours, every piece pegged and hanging on its own
    const FADED = ['#e9e1cf', '#ddd2bb', '#c9b89a', '#8fa3b0', '#6f86a0', '#b86a55', '#c9a25c', '#8e9e78', '#b5a3b8', '#d8c8a8', '#a7552f', '#5c6e8a'];
    let t = 0.06, n = 0;
    while (t < 0.93) {
      const q = h1(seed, n * 17.3 + 1), kind = q < 0.36 ? 'shirt' : q < 0.6 ? 'trousers' : q < 0.8 ? 'sheet' : 'rag';
      const w = kind === 'sheet' ? 1.0 + h1(seed, n * 3.1) * 0.5 : kind === 'rag' ? 0.32 + h1(seed, n * 5.7) * 0.15 : kind === 'shirt' ? 0.62 : 0.5;
      if (t + w / L > 0.95) break;
      const p = line(t + (w / 2) / L); const c = FADED[Math.floor(h1(seed, n * 7.7) * FADED.length)];
      const striped = kind !== 'trousers' && h1(seed, n * 9.1) < 0.22;
      const surf: Surf = { t: (striped ? (h1(seed, n * 2.3) < 0.5 ? 'awningBlue' : 'awningRed') : kind === 'sheet' ? 'canvas' : 'cloth') as TexKey, c: striped ? '#efe6d6' : c, su: striped ? 0.6 : 1.4, sv: striped ? 0.6 : 1.4 };
      garment(ks.cloth, kind, w * s, surf, p.x, p.y + 0.01, 0, (h1(seed, n * 31) - 0.5) * 0.18, seed + n);
      for (const px of kind === 'sheet' ? [-0.42, 0.42] : kind === 'rag' ? [0] : [-0.24, 0.24]) ks.solid.box(0.022 * s, 0.07 * s, 0.03 * s, { t: 'wood', c: '#c9b490' }, p.x + px * w * s, p.y - 0.015, 0); // pegs
      t += (w + 0.1 + h1(seed, n * 4.4) * 0.25) / L; n++;
    }
    info.size = [L, 0.4]; info.h = h; if (posts) info.colliders.push({ type: 'circle', r: 0.1, x: 0 }, { type: 'circle', r: 0.1, x: L });
  },
};
export type ItemName = keyof typeof ITEMS;
export function buildItem(name: string, ks: KitSet, o: Parameters<PropBuilder>[1], info: Parameters<PropBuilder>[2]) { ITEMS[name](ks, o, info); }
