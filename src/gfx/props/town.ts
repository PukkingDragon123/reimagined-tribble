// Buildings and harbour structures: Caribbean-port cottages (plaster, coloured shutters, corrugated terracotta - a port
// of the owner's Lerfolese village cottage), shacks, market stalls, docks, stairs, the lighthouse, tents, warehouse,
// slipway, guard booth, forge... Origin = floor centre at ground level, front faces +z.
import * as THREE from 'three';
import type { Kit, Surf } from './kit';
import { type PropBuilder, type KitSet, type PropInfo, V, TAU, h1 } from './core';
import { lanternBody, crateBody, barrelBody, flameCards, ITEMS } from './items';
import { bushBlob } from './nature';
import type { TexKey } from '../tex';
import { atlas } from '../tex';
import { buildCottage, type CottageOpts } from './cottage';

export const WALL_COLS = ['#f6d2a8', '#f4e2a8', '#cfe4e8', '#f0c0b4', '#f4f0e4', '#c4e4c4', '#e8d0f0', '#fff0d8'];
export const TRIM_COLS = ['#2f8f8f', '#2f6fb0', '#3f9a4f', '#b0402f', '#e0a83a', '#4a5ab0', '#8a3a7a'];
const DARK: Surf = { t: 'woodDark' }, IRON: Surf = { t: 'ironDark' };
const col = (arr: string[], seed: number, i: number) => arr[Math.floor(h1(seed, i) * arr.length) % arr.length];

// ---------------------------------------------------------------- building parts
/** corrugated barrel-tile roof plane: eave corner `a`, unit `along` (eave dir), unit `up` (up-slope), sizes (m) */
export function tileRoof(k: Kit, a: THREE.Vector3, along: THREE.Vector3, up: THREE.Vector3, width: number, len: number, s: Surf = { t: 'roof' }) {
  let n = new THREE.Vector3().crossVectors(along, up).normalize(); const flip = n.y < 0; if (flip) n.negate();
  const cols = Math.max(1, Math.round(width / 0.25)), cw = width / cols, N = cols * 4; const prof = [0, 0.045, 0.06, 0.045];
  const dprof = [0.18, 0.1, 0, -0.1];
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = []; const tl = atlas().tiles[s.t];
  for (let r = 0; r < 2; r++) for (let i = 0; i <= N; i++) {
    const x = (i / N) * width, y = r * len, hh = prof[i % 4], sl = dprof[i % 4] * (i === N ? 1 : 1);
    const p = a.clone().addScaledVector(along, x).addScaledVector(up, y).addScaledVector(n, hh);
    const nn = n.clone().addScaledVector(along, -sl * 2.2).normalize();
    pos.push(p.x, p.y, p.z); nrm.push(nn.x, nn.y, nn.z); uv.push(x / tl.mw, y / tl.mh);
  }
  for (let i = 0; i < N; i++) { const b = i, c = i + 1, d = N + 1 + i, e = N + 2 + i; if (!flip) idx.push(b, c, e, b, e, d); else idx.push(b, e, c, b, d, e); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  k.add(g, { uv: 'keep', su: 1, sv: 1, ...s });
  // dark underlay (so light never leaks through the humps)
  const mid = a.clone().addScaledVector(along, width / 2).addScaledVector(up, len / 2).addScaledVector(n, -0.03);
  const m = new THREE.Matrix4().makeBasis(along, n, up.clone().negate()).setPosition(mid);
  k.add(new THREE.BoxGeometry(1, 1, 1), { t: 'woodDark', c: '#806050' }, m.multiply(new THREE.Matrix4().makeScale(width, 0.05, len)));
}
/** gable roof over a w x d footprint whose wall tops are at y=top; ridge along x. Returns the ridge height. */
export function gableRoof(k: Kit, w: number, d: number, top: number, o: { pitch?: number; over?: number; wall?: Surf; roof?: Surf; ridge?: Surf } = {}) {
  const p = o.pitch ?? 0.5, over = o.over ?? 0.35, half = d / 2 + over; const ye = top - Math.tan(p) * over; const rise = Math.tan(p) * half; const sl = half / Math.cos(p);
  for (const s of [-1, 1]) tileRoof(k, V(-w / 2 - over, ye, s * half), V(1, 0, 0), V(0, Math.sin(p), -s * Math.cos(p)), w + over * 2, sl + 0.02, o.roof);
  if (o.wall) { const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, Math.tan(p) * (d / 2))]); k.extrude(tri, w - 0.02, o.wall, 0, top - 0.01, 0, 0, Math.PI / 2, 0); }
  k.cyl(0.1, 0.1, w + over * 2 + 0.1, 6, o.ridge ?? { t: 'roof', c: '#e0b0a0' }, 0, ye + rise + 0.07, 0, 0, 0, Math.PI / 2);
  for (const s of [-1, 1]) { k.box(w + over * 2, 0.12, 0.05, DARK, 0, ye - 0.04, s * (half + 0.01)); for (const sx of [-1, 1]) k.beam(V(sx * (w / 2 + over + 0.02), ye - 0.02, s * (half + 0.02)), V(sx * (w / 2 + over + 0.02), ye + rise + 0.02, 0), 0.06, 0.16, DARK); }
  for (let i = 0; i <= Math.floor(w / 0.6); i++) for (const s of [-1, 1]) k.box(0.09, 0.09, over + 0.1, DARK, -w / 2 + 0.15 + i * 0.6, top - 0.12, s * (d / 2 + over / 2));
  return ye + rise;
}
/** window with frame, sill and open shutters, in a wall facing local +z at (x,y,z) yaw ry (y = window centre) */
export function windowSet(k: Kit, x: number, y: number, z: number, ry: number, o: { w?: number; h?: number; shut?: string; trim?: string; lit?: boolean; open?: number; box?: boolean; seed?: number } = {}) {
  const w = o.w ?? 0.7, h = o.h ?? 0.9, open = o.open ?? 0.85; const trim: Surf = { t: 'paintWhite', c: o.trim ?? '#f4efe4' }; const sh: Surf = { t: 'shutter', c: o.shut ?? '#2f8f8f' };
  k.at(x, y, z, ry, () => {
    k.plane(w, h, { t: 'window', e: o.lit ? 1.2 : 0 }, 0, 0, 0.012);
    for (const sx of [-1, 1]) k.box(0.07, h + 0.12, 0.07, trim, sx * (w / 2 + 0.03), 0, 0.03);
    k.box(w + 0.14, 0.07, 0.07, trim, 0, h / 2 + 0.03, 0.03);
    k.box(w + 0.3, 0.07, 0.2, { t: 'stone', c: '#f0e8dc' }, 0, -h / 2 - 0.05, 0.07);
    void sh; void open;
    if (o.box) { k.boxB(w + 0.1, 0.18, 0.22, { t: 'wood', c: '#c89070' }, 0, -h / 2 - 0.02, 0.2); }
  });
}
/** opened shutters as separate hinged boards (cheap: flat against the wall when open=1) */
function shutters(k: Kit, x: number, y: number, z: number, ry: number, w: number, h: number, c: string, open: number) {
  k.at(x, y, z, ry, () => { for (const sx of [-1, 1]) k.at(sx * (w / 2 + 0.07), 0, 0.04, sx * (Math.PI / 2) * (1 - open) * -1, () => k.box(w / 2, h, 0.035, { t: 'shutter', c }, sx * w / 4, 0, 0.02)); });
}
export function door(k: Kit, x: number, z: number, ry: number, o: { w?: number; h?: number; c?: string; y?: number; stone?: string } = {}) {
  const w = o.w ?? 0.95, h = o.h ?? 1.95, y = o.y ?? 0;
  k.at(x, y, z, ry, () => {
    k.box(w + 0.32, 0.16, 0.12, { t: 'stone', c: o.stone ?? '#ece4d4' }, 0, h + 0.08, 0.04);
    for (const sx of [-1, 1]) k.box(0.14, h, 0.1, { t: 'stone', c: o.stone ?? '#ece4d4' }, sx * (w / 2 + 0.07), h / 2, 0.03);
    k.box(w, h, 0.04, { t: 'door', c: o.c ?? '#3a8fb0' }, 0, h / 2, 0.02);
    k.box(0.05, 0.05, 0.05, IRON, w * 0.32, h * 0.5, 0.06);
    k.boxB(w + 0.5, 0.12, 0.5, { t: 'stone' }, 0, -0.06, 0.26);
  });
}
/** iron bracket + double-sided hanging shop sign (tex = sign_<service>) */
export function hangSign(k: Kit, x: number, y: number, z: number, ry: number, tex: TexKey, s = 1) {
  k.at(x, y, z, ry, () => {
    k.box(0.05, 0.05, 1.0 * s, IRON, 0, 0, 0.5 * s); k.beam(V(0, -0.45 * s, 0.02), V(0, -0.02, 0.6 * s), 0.035, 0.035, IRON);
    k.at(0, -0.06, 0.62 * s, 0, () => {
      for (const zz of [-0.25, 0.25]) k.tube([V(0, 0, zz * s), V(0, -0.14 * s, zz * s)], 0.01, IRON, 3);
      k.box(0.05, 0.62 * s, 0.76 * s, DARK, 0, -0.46 * s, 0);
      for (const sx of [-1, 1]) k.plane(0.72 * s, 0.6 * s, { t: tex }, sx * 0.027, -0.46 * s, 0, 0, sx * Math.PI / 2, 0);
    });
  });
}
/** striped canvas awning sloping out from a wall (front +z), in the cloth kit (flutters) */
export function awning(c: Kit, frame: Kit, x: number, y: number, z: number, ry: number, w: number, depth: number, tex: TexKey, drop = 0.5) {
  c.with(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z), () => {
    const pts = [V(0, 0, 0), V(0, -drop * 0.5, depth * 0.5), V(0, -drop, depth)];
    c.strip(pts, [w, w, w], { t: tex }, { side: V(1, 0, 0), sway0: 0, sway1: 0.25 });
    c.plane(w, 0.22, { t: tex, sway: 0.35 }, 0, -drop - 0.11, depth + 0.005);
  });
  frame.at(x, y, z, ry, () => { for (const sx of [-1, 1]) frame.beam(V(sx * w / 2, -0.02, 0), V(sx * w / 2, -drop - 0.02, depth), 0.04, 0.04, IRON); });
}

export interface HouseOpts { w?: number; d?: number; h?: number; floors?: number; roof?: 'gable' | 'flat'; wall?: string; trim?: string; door?: string; lit?: boolean; sign?: TexKey; awning?: TexKey; chimney?: boolean; balcony?: boolean; seed?: number; far?: boolean; plinth?: number; walls?: TexKey }
/** the port cottage: rubble plinth, plaster walls, stone quoins, door, shuttered windows, tile roof (or flat + parapet) */
export function buildHouse(ks: KitSet, o: HouseOpts, info: PropInfo) {
  const seed = o.seed ?? 1; const r = (i: number) => h1(seed, i);
  const floors = o.floors ?? (r(1) < 0.35 ? 2 : 1); const w = o.w ?? 3.6 + r(2) * 1.6, d = o.d ?? 3.2 + r(3) * 1.0; const fh = o.h ?? 2.7 + r(4) * 0.3; const H = fh * floors;
  const roof = o.roof ?? (r(5) < 0.7 ? 'gable' : 'flat'); const wallC = o.wall ?? col(WALL_COLS, seed, 6), trim = o.trim ?? col(TRIM_COLS, seed, 7), doorC = o.door ?? trim;
  const k = ks.ink, base = o.plinth ?? 0.35; const wall: Surf = { t: o.walls ?? 'plaster', c: wallC };
  k.boxB(w + 0.24, base + 0.3, d + 0.24, { t: 'stone', c: '#d8d0c4' }, 0, -0.3, 0);
  k.boxB(w, H, d, wall, 0, base, 0);
  // corner quoins
  if (!o.far) for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let y = base + 0.15; y < base + H - 0.2; y += 0.5) { const big = Math.round((y - base) / 0.5) % 2 === 0; k.box(big ? 0.4 : 0.26, 0.24, 0.06, { t: 'stone', c: '#efe6d6' }, sx * (w / 2 - (big ? 0.2 : 0.13)), y + 0.12, sz * (d / 2 + 0.03)); k.box(0.06, 0.24, big ? 0.26 : 0.4, { t: 'stone', c: '#efe6d6' }, sx * (w / 2 + 0.03), y + 0.12, sz * (d / 2 - (big ? 0.13 : 0.2))); }
  // floor band between storeys
  for (let f = 1; f < floors; f++) k.box(w + 0.1, 0.12, d + 0.1, { t: 'paintWhite', c: '#f4efe4' }, 0, base + f * fh, 0);
  const dx = (r(8) - 0.5) * w * 0.3;
  door(k, dx, d / 2, 0, { c: doorC, y: base });
  info.points.door = V(dx, 0, d / 2 + 0.8);
  if (!o.far) {
    // windows: front (beside the door), sides, back; upper floors get a row
    const wy = (f: number) => base + f * fh + fh * 0.55;
    const front: number[] = []; for (let x = -w / 2 + 0.75; x <= w / 2 - 0.6; x += 1.3) if (Math.abs(x - dx) > 0.95) front.push(x);
    for (let f = 0; f < floors; f++) {
      const xs = f === 0 ? front : [-w / 2 + 0.8, ...(w > 4 ? [0] : []), w / 2 - 0.8].map((x) => f && Math.abs(x - dx) < 0.3 ? x : x);
      for (const x of xs) { windowSet(k, x, wy(f), d / 2, 0, { shut: trim, lit: o.lit && r(20 + x * 3 + f) < 0.7 }); shutters(k, x, wy(f), d / 2, 0, 0.7, 0.9, trim, 1); }
      for (const s of [-1, 1]) { const z = (r(30 + f + s) - 0.5) * d * 0.3; windowSet(k, s * w / 2, wy(f), z, s * Math.PI / 2, { shut: trim, w: 0.6, h: 0.8, lit: o.lit && r(40 + f + s) < 0.5 }); shutters(k, s * w / 2, wy(f), z, s * Math.PI / 2, 0.6, 0.8, trim, 1); }
      windowSet(k, (r(50 + f) - 0.5) * w * 0.5, wy(f), -d / 2, Math.PI, { shut: trim, w: 0.6, h: 0.8, lit: o.lit && r(55 + f) < 0.4 });
    }
    if (floors > 1 && (o.balcony ?? r(60) < 0.6)) { // wooden balcony on the upper floor front
      const by = base + fh; k.boxB(w * 0.6, 0.1, 0.9, { t: 'deck' }, dx * 0.3, by, d / 2 + 0.45);
      for (const sx of [-1, 1]) k.beam(V(dx * 0.3 + sx * w * 0.28, by - 0.6, d / 2), V(dx * 0.3 + sx * w * 0.28, by, d / 2 + 0.85), 0.08, 0.08, DARK);
      k.box(w * 0.6, 0.06, 0.06, { t: 'wood', c: trim }, dx * 0.3, by + 0.95, d / 2 + 0.88);
      const n = Math.round(w * 0.6 / 0.14); for (let i = 0; i <= n; i++) k.boxB(0.04, 0.9, 0.04, { t: 'wood', c: trim }, dx * 0.3 - w * 0.3 + (i / n) * w * 0.6, by + 0.08, d / 2 + 0.88);
      info.walk.push({ x: dx * 0.3, z: d / 2 + 0.45, w: w * 0.6, d: 0.9, y0: by + 0.1 });
    }
  }
  const top = base + H;
  if (roof === 'gable') {
    const ridge = gableRoof(k, w, d, top, { wall, pitch: 0.48 + r(9) * 0.1 });
    if (o.chimney ?? r(10) < 0.6) { const cx = w * 0.3 * (r(11) < 0.5 ? -1 : 1); k.boxB(0.5, ridge - top + 0.7, 0.5, { t: 'stone' }, cx, top, -d * 0.15); k.boxB(0.66, 0.1, 0.66, { t: 'stone', c: '#e0d8c8' }, cx, ridge + 0.68 - 0.0, -d * 0.15); info.fx.push({ kind: 'smoke', x: cx, y: ridge + 0.9, z: -d * 0.15 }); }
    info.h = ridge + 0.2;
  } else {
    k.boxB(w + 0.14, 0.14, d + 0.14, wall, 0, top, 0);
    for (const [px, pz, pw, pd] of [[0, d / 2, w + 0.14, 0.16], [0, -d / 2, w + 0.14, 0.16], [w / 2, 0, 0.16, d], [-w / 2, 0, 0.16, d]]) k.boxB(pw, 0.45, pd, wall, px, top + 0.1, pz);
    k.box(0.12, 0.08, 0.45, { t: 'stone' }, w / 2 + 0.16, top - 0.05, d * 0.2, 0, Math.PI / 2, 0);
    if (!o.far) for (let i = 0; i < 2; i++) { const px = (r(70 + i) - 0.5) * w * 0.6, pz = (r(72 + i) - 0.5) * d * 0.5; k.cyl(0.2, 0.15, 0.3, 8, { t: 'roof', c: '#e08860' }, px, top + 0.29, pz); bushBlob(ks, px, top + 0.4, pz, 0.35, seed + i, '#c8e0a0', 5, i ? '#ff7a9a' : undefined); }
    info.h = top + 0.6;
  }
  if (o.sign) { hangSign(k, dx + (dx > 0 ? -0.9 : 0.9), base + 2.6, d / 2, 0, o.sign); info.points.sign = V(dx, base + 2.2, d / 2 + 0.6); }
  if (o.awning) awning(ks.cloth, k, dx, base + 2.25, d / 2 + 0.02, 0, Math.min(w - 0.4, 2.6), 1.2, o.awning, 0.45);
  if (o.lit !== undefined && !o.far) { k.at(dx + 0.75, base + 1.85, d / 2 + 0.16, 0, () => { k.box(0.05, 0.05, 0.25, IRON, 0, 0.42, -0.06); lanternBody(k, 0.8, !!o.lit); }); info.lights.push({ x: dx + 0.75, y: base + 2.0, z: d / 2 + 0.3, color: 0xffb060, intensity: 4, dist: 8, night: true }); }
  info.colliders.push({ type: 'box', w: w + 0.3, d: d + 0.3, h: info.h }); info.size = [w + 0.4, d + 0.4];
}

// ---------------------------------------------------------------- builders
export const TOWN: Record<string, PropBuilder> = {
  house(ks, o, info) { buildCottage(ks, { ...(o as CottageOpts), seed: o.seed, lit: o.lit as boolean | undefined, sign: o.sign as TexKey | undefined, wall: (o.color as string) ?? (o.wall as string | undefined), trim: o.trim, far: o.far }, info); },
  hut(ks, o, info) { // driftwood shack on a stone footing with a patched lean-to roof and a porch (Grandpa's)
    const seed = o.seed ?? 1, w = (o.w ?? 4.2) as number, d = (o.d ?? 3.4) as number, h = 2.5; const k = ks.ink;
    k.boxB(w + 0.2, 0.45, d + 0.2, { t: 'stone' }, 0, -0.2, 0);
    k.boxB(w, h, d, { t: 'drift', c: '#f0e8dc' }, 0, 0.25, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.boxB(0.16, h + 0.15, 0.16, { t: 'beam' }, sx * w / 2, 0.2, sz * d / 2);
    k.box(w + 0.1, 0.14, 0.16, { t: 'beam' }, 0, h + 0.2, d / 2); k.box(w + 0.1, 0.14, 0.16, { t: 'beam' }, 0, h + 0.2, -d / 2);
    // lean-to roof (high at the back) with thatch + plank patches
    const p = 0.28, L = d + 1.4; const yb = h + 0.25 + Math.tan(p) * (d / 2 + 0.7);
    k.box(w + 0.9, 0.14, L, { t: 'thatch' }, 0, yb - Math.tan(p) * (L / 2) + 0.06, 0.0, p, 0, 0);
    for (let i = 0; i < 3; i++) k.box(0.9 + h1(seed, i) * 0.6, 0.05, 0.7, { t: 'drift', c: '#c0b0a0' }, (h1(seed, i + 3) - 0.5) * w, yb - Math.tan(p) * (L / 2) + 0.17 + (h1(seed, i + 6) - 0.5) * 0.2, (h1(seed, i + 6) - 0.5) * d, p, h1(seed, i) * 0.4, 0);
    door(k, -w * 0.18, d / 2, 0, { c: '#7a5a3a', y: 0.25, stone: '#b0a08c' });
    windowSet(k, w * 0.25, 1.6, d / 2, 0, { shut: '#5a7a6a', lit: !!o.lit, trim: '#c8b8a0' }); shutters(k, w * 0.25, 1.6, d / 2, 0, 0.7, 0.9, '#5a7a6a', 0.8);
    windowSet(k, w / 2, 1.6, 0, Math.PI / 2, { shut: '#5a7a6a', w: 0.55, h: 0.7, lit: !!o.lit, trim: '#c8b8a0' });
    // stone chimney, crooked
    k.at(-w / 2 + 0.5, 0, -d / 2 + 0.5, 0, () => { k.boxB(0.7, h + 1.6, 0.7, { t: 'stone' }, 0, 0, 0); k.boxB(0.5, 0.5, 0.5, { t: 'stone' }, 0.05, h + 1.55, 0.02, 0.15); }, 0, 0.04);
    info.fx.push({ kind: 'smoke', x: -w / 2 + 0.55, y: h + 2.3, z: -d / 2 + 0.5 });
    // porch: deck on stubby posts, roof on poles, rail
    const pz = d / 2 + 1.1; k.boxB(w + 0.6, 0.12, 2.0, { t: 'deck' }, 0, 0.25, pz);
    for (const sx of [-1, 1]) { k.boxB(0.12, 2.3, 0.12, { t: 'drift' }, sx * (w / 2 + 0.15), 0.3, pz + 0.85); }
    k.box(w + 0.8, 0.08, 2.2, { t: 'drift', c: '#d8d0c0' }, 0, 2.62, pz - 0.05, 0.16);
    k.box(1.6, 0.06, 0.06, { t: 'drift' }, w / 2 - 0.7, 1.05, pz + 0.95);
    info.walk.push({ x: 0, z: pz, w: w + 0.6, d: 2.0, y0: 0.37 });
    // fishing junk: painted wooden net floats hung on lanyards, rod, net on the wall, egg jar
    const floatP = [[0.001, -0.15], [0.07, -0.13], [0.115, -0.06], [0.125, 0.02], [0.105, 0.09], [0.06, 0.135], [0.03, 0.15], [0.03, 0.19], [0.001, 0.19]];
    for (let i = 0; i < 3; i++) { const fx = w / 2 + 0.15, fy = 1.2 + i * 0.34, fz = -0.8 - i * 0.24; // clear of the side window
      k.lathe(floatP, 10, { t: 'paintWhite', c: i % 2 ? '#c8452f' : '#ece6d8' }, fx, fy, fz, 0, 0, (i - 1) * 0.12);
      k.rod(V(fx, fy + 0.18, fz), V(w / 2 + 0.03, fy + 0.4, fz), 0.008, 3, { t: 'rope' }); }
    ks.cutout.plane(1.4, 1.2, { t: 'net', su: 4, sv: 3.4 }, -w * 0.05, 1.55, -d / 2 - 0.03, 0, Math.PI, 0);
    k.rod(V(w / 2 + 0.2, 0.3, d / 2 + 0.2), V(w / 2 - 0.2, 2.6, d / 2 + 1.0), 0.02, 4, { t: 'bark' });
    k.lathe([[0.001, 0], [0.12, 0], [0.13, 0.22], [0.09, 0.27], [0.1, 0.32], [0.001, 0.32]], 8, { t: 'paintWhite', c: '#d8f0d0' }, w * 0.3, 0.37, pz + 0.4);
    ITEMS.stool(ks, { seed }, { ...info, colliders: [] });
    info.colliders.push({ type: 'box', w: w + 0.3, d: d + 0.3, h: h + 1 }); info.points.door = V(-w * 0.18, 0, d / 2 + 1.6); info.points.porch = V(w * 0.3, 0.37, pz); info.size = [w + 0.8, d + 2.4]; info.h = yb + 0.3;
    if (o.lit !== undefined) { k.at(w * 0.05, 2.1, pz + 0.9, 0, () => lanternBody(k, 0.8, !!o.lit)); info.lights.push({ x: w * 0.05, y: 2.2, z: pz + 0.9, color: 0xffb060, intensity: 5, dist: 9, night: true }); }
  },
  market_stall(ks, o, info) {
    const seed = o.seed ?? 1, w = (o.w ?? 2.6) as number, d = 1.6; const k = ks.ink; const tex = (o.awning as TexKey) ?? (['awningRed', 'awningBlue', 'awningGreen', 'awningGold'] as TexKey[])[Math.floor(h1(seed, 1) * 4)];
    for (const sx of [-1, 1]) { k.boxB(0.1, 2.4, 0.1, DARK, sx * w / 2, 0, d / 2); k.boxB(0.1, 2.75, 0.1, DARK, sx * w / 2, 0, -d / 2); }
    k.box(w + 0.1, 0.08, 0.08, DARK, 0, 2.75, -d / 2); k.box(w + 0.1, 0.08, 0.08, DARK, 0, 2.4, d / 2);
    ks.cloth.strip([V(0, 2.82, -d / 2 - 0.05), V(0, 2.62, 0), V(0, 2.42, d / 2 + 0.35)], [w + 0.35, w + 0.35, w + 0.35], { t: tex }, { side: V(1, 0, 0), sway0: 0, sway1: 0.2 });
    ks.cloth.plane(w + 0.35, 0.25, { t: tex, sway: 0.3 }, 0, 2.3, d / 2 + 0.36);
    // counter
    crateBody(k, w - 0.1, 0.95, 0.7, { t: 'wood', c: '#f0d8b8' }, DARK, false); // (counter body at origin, then shift)
    const goods = (o.service as string) ?? 'food';
    const top = 0.95;
    if (goods === 'food' || goods === 'restaurant') { for (let i = 0; i < 3; i++) { const x = -w / 2 + 0.45 + i * (w - 0.9) / 2; k.at(x, top, 0, (h1(seed, i) - 0.5) * 0.2, () => { crateBody(k, 0.55, 0.22, 0.42, { t: 'wood' }, DARK, false); k.box(0.48, 0.02, 0.36, { t: 'fruit', uv: 'world' }, 0, 0.21, 0); }); } }
    else if (goods === 'candy') { const cs = ['#ff8ab0', '#8ad0ff', '#ffe070', '#a0f0a0', '#f0a0ff']; for (let i = 0; i < 6; i++) { const x = -w / 2 + 0.35 + i * (w - 0.7) / 5; k.cyl(0.11, 0.11, 0.3, 8, { t: 'paintWhite', c: '#e8f4f8' }, x, top + 0.15, 0); k.cyl(0.09, 0.09, 0.2, 8, { t: 'cloth', c: cs[i % 5], e: -0.15 }, x, top + 0.12, 0); k.cyl(0.07, 0.07, 0.05, 8, { t: 'wood', c: '#c87050' }, x, top + 0.32, 0); } }
    else if (goods === 'toys') { const cs = ['#e04030', '#3070d0', '#f0c030', '#40a050']; for (let i = 0; i < 8; i++) { const x = -w / 2 + 0.3 + (i % 4) * (w - 0.6) / 3, z = i < 4 ? -0.12 : 0.15; if (i % 2) k.cone(0.09, 0.18, 6, { t: 'paintWhite', c: cs[i % 4] }, x, top + 0.09, z, Math.PI); else k.box(0.16, 0.16, 0.16, { t: 'paintWhite', c: cs[i % 4] }, x, top + 0.08, z, 0, h1(seed, i)); } k.rod(V(w / 2 - 0.3, top, -0.2), V(w / 2 - 0.3, top + 0.7, -0.2), 0.02, 4, DARK); ks.cloth.sheet(0.4, 0.3, 3, 2, { t: 'cloth', c: '#e04030', sway: (x) => x + 0.5 }, w / 2 - 0.08, top + 0.55, -0.2); }
    else { for (let i = 0; i < 3; i++) k.at(-w / 2 + 0.5 + i * (w - 1) / 2, top, 0, h1(seed, i), () => barrelBody(k, 0.2, 0.45, { t: 'wood' }, IRON)); }
    for (let i = 0; i < 2; i++) ITEMS.sack(ks, { seed: seed + i }, { ...info, colliders: [] });
    if (o.sign) hangSign(k, 0, 2.35, d / 2 + 0.05, Math.PI / 2, o.sign as TexKey, 0.7);
    info.colliders.push({ type: 'box', w: w + 0.2, d: d + 0.2, h: 2.8 }); info.points.shop = V(0, 0, d / 2 + 0.9); info.size = [w + 0.4, d + 0.8]; info.h = 2.9;
  },
  dock(ks, o, info) { // pier from the origin out along +z: deck at y (default 1.1), pilings down into the sea
    const L = (o.len ?? 14) as number, w = (o.w ?? 3) as number, y = (o.y as number) ?? 1.1, k = ks.solid, seed = o.seed ?? 1;
    const n = Math.ceil(L / 0.3);
    for (let i = 0; i < n; i++) { const z = (i + 0.5) * (L / n); const miss = h1(seed, i) < 0.02 && i > 2 && i < n - 2; if (miss) continue; k.box(w + (h1(seed, i + 99) - 0.5) * 0.12, 0.08, L / n - 0.025, { t: h1(seed, i + 50) < 0.18 ? 'wood' : 'drift', c: h1(seed, i + 50) < 0.18 ? '#c8b8a4' : h1(seed, i + 31) < 0.3 ? '#e4dcd0' : '#ffffff' }, (h1(seed, i + 7) - 0.5) * 0.06, y - 0.04, z, 0, (h1(seed, i + 3) - 0.5) * 0.02, 0); }
    for (const sx of [-1, 1]) k.box(0.16, 0.22, L, { t: 'beam' }, sx * (w / 2 - 0.1), y - 0.19, L / 2);
    for (let z = 0.3; z <= L; z += 2.4) {
      for (const sx of [-1, 1]) { k.cyl(0.14, 0.16, y + 5, 7, { t: 'drift', uv: 'cyl', rot: true }, sx * (w / 2 + 0.05), (y + 5) / 2 - 5 + 0.25, z); k.cyl(0.165, 0.165, 0.6, 7, { t: 'rockMoss', c: '#90a080' }, sx * (w / 2 + 0.05), -0.2, z); }
      k.box(w + 0.3, 0.16, 0.14, { t: 'beam' }, 0, y - 0.32, z);
      k.beam(V(-w / 2, y - 0.4, z), V(w / 2, -1.2, z + 0.02), 0.1, 0.1, { t: 'beam' });
    }
    // bollards + rope + a ladder at the end
    for (const [sx, z] of [[-1, L - 0.6], [1, L - 0.6], [1, L * 0.5]]) { k.cyl(0.13, 0.15, 0.45, 8, IRON, sx * (w / 2 - 0.22), y + 0.22, z); k.cyl(0.18, 0.18, 0.06, 8, IRON, sx * (w / 2 - 0.22), y + 0.45, z); }
    for (let i = 0; i < 5; i++) k.box(0.5, 0.05, 0.06, { t: 'wood' }, w / 2 + 0.1, y - 0.3 - i * 0.35, L - 1.4, 0, Math.PI / 2, 0);
    for (const dz of [-0.25, 0.25]) k.box(0.06, 2, 0.06, { t: 'wood' }, w / 2 + 0.1, y - 1.0, L - 1.4 + dz);
    info.walk.push({ x: 0, z: L / 2, w, d: L, y0: y });
    info.points.end = V(0, y, L - 1); info.points.moor = V(w / 2 + 2.6, 0, L - 3); info.points.shore = V(0, y, 1);
    info.size = [w, L]; info.h = y + 0.5;
  },
  stairs(ks, o, info) { // steps rising along +z from y=0 to y=rise
    const rise = (o.h ?? 2) as number, w = (o.w ?? 1.6) as number; const n = Math.max(2, Math.round(rise / 0.2)); const run = (o.len as number) ?? n * 0.32; const stone = o.v === 1;
    const k = ks.solid; const s: Surf = { t: stone ? 'stone' : 'deck', c: o.color };
    for (let i = 0; i < n; i++) { const y0 = (i / n) * rise, z = (i + 0.5) * (run / n); if (stone) k.boxB(w, y0 + rise / n + 0.2, run / n + 0.04, s, 0, -0.2, z); else { k.boxB(w, 0.06, run / n * 0.9, s, 0, y0 + rise / n - 0.06, z); } }
    if (!stone) { for (const sx of [-1, 1]) { k.beam(V(sx * (w / 2 + 0.04), -0.1, 0), V(sx * (w / 2 + 0.04), rise, run), 0.08, 0.25, { t: 'beam' }); k.beam(V(sx * (w / 2 + 0.05), 0.9, 0.1), V(sx * (w / 2 + 0.05), rise + 0.9, run), 0.06, 0.06, DARK); k.boxB(0.08, 1.0, 0.08, DARK, sx * (w / 2 + 0.05), 0, 0.1); k.boxB(0.08, 1.0, 0.08, DARK, sx * (w / 2 + 0.05), rise - 0.1, run); } }
    info.walk.push({ x: 0, z: run / 2, w, d: run, y0: 0, y1: rise });
    info.size = [w, run]; info.h = rise;
  },
  platform(ks, o, info) { // wooden deck on posts (terraces, lookouts, docksides): top at y = h
    const w = (o.w ?? 4) as number, d = (o.d ?? 3) as number, h = (o.h ?? 1.2) as number, k = ks.solid;
    k.boxB(w, 0.1, d, { t: 'deck' }, 0, h - 0.1, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.boxB(0.16, h + 1.5, 0.16, { t: 'beam' }, sx * (w / 2 - 0.1), -1.5, sz * (d / 2 - 0.1));
    if (o.rail) { for (const [x, z, ww, dd] of [[0, -d / 2, w, 0.06], [-w / 2, 0, 0.06, d], [w / 2, 0, 0.06, d]]) k.box(ww, 0.06, dd, DARK, x, h + 0.9, z); for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.boxB(0.08, 1.0, 0.08, DARK, sx * (w / 2 - 0.1), h, sz * (d / 2 - 0.1)); }
    info.walk.push({ x: 0, z: 0, w, d, y0: h }); info.size = [w, d]; info.h = h + 1;
  },
  lighthouse(ks, o, info) {
    const H = (o.h ?? 15) as number, k = ks.ink, lit = o.lit !== false; const r0 = 2.2, r1 = 1.4;
    k.cyl(r0 + 0.5, r0 + 0.7, 1.2, 10, { t: 'stone' }, 0, 0.4, 0);
    const bands = 6; for (let i = 0; i < bands; i++) { const y0 = 1 + (i / bands) * H, y1 = 1 + ((i + 1) / bands) * H; const ra = r0 + (r1 - r0) * (i / bands), rb = r0 + (r1 - r0) * ((i + 1) / bands); k.cyl(rb, ra, y1 - y0, 10, { t: 'paintWhite', c: i % 2 ? '#d84a3a' : '#f8f4ec' }, 0, (y0 + y1) / 2, 0); }
    const top = H + 1;
    k.cyl(r1 + 0.7, r1 + 0.5, 0.25, 10, { t: 'stone', c: '#e8e0d4' }, 0, top + 0.12, 0);
    for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; k.boxB(0.05, 0.9, 0.05, IRON, Math.cos(a) * (r1 + 0.62), top + 0.25, Math.sin(a) * (r1 + 0.62)); }
    k.lathe([[r1 + 0.6, top + 1.1], [r1 + 0.66, top + 1.15], [r1 + 0.6, top + 1.2]], 20, IRON);
    // lantern room: glass + brass frame + copper dome + vane
    k.cyl(r1 * 0.72, r1 * 0.72, 1.9, 8, { t: 'window', e: lit ? 2.2 : 0, uv: 'cyl', d: 20 }, 0, top + 1.2, 0);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + TAU / 16; k.boxB(0.07, 1.9, 0.07, { t: 'brass' }, Math.cos(a) * r1 * 0.72, top + 0.25, Math.sin(a) * r1 * 0.72); }
    k.lathe([[r1 * 0.95, 0], [r1 * 0.8, 0.45], [r1 * 0.45, 0.9], [0.2, 1.15], [0.001, 1.2]], 8, { t: 'copper', c: '#a0d0b0' }, 0, top + 2.15, 0);
    k.rod(V(0, top + 3.2, 0), V(0, top + 4.2, 0), 0.03, 4, IRON); k.box(0.7, 0.03, 0.18, IRON, 0.15, top + 3.9, 0);
    // door + little windows spiralling up
    door(k, 0, r0 + 0.25, 0, { c: '#2f6fb0', y: 1 }); for (let i = 0; i < 4; i++) { const a = 0.6 + i * 1.7, y = 4 + i * 2.8, rr = r0 + (r1 - r0) * ((y - 1) / H); k.at(Math.sin(a) * (rr + 0.02), y, Math.cos(a) * (rr + 0.02), a, () => { k.plane(0.4, 0.6, { t: 'window', e: lit ? 1 : 0 }, 0, 0, 0.02); k.box(0.55, 0.08, 0.15, { t: 'stone' }, 0, -0.34, 0.05); }); }
    info.lights.push({ x: 0, y: top + 1.2, z: 0, color: 0xffe0a0, intensity: 30, dist: 60, night: true });
    info.points.lamp = V(0, top + 1.2, 0); info.points.door = V(0, 0, r0 + 1.4); info.points.gallery = V(0, top + 0.25, r1 + 0.3);
    // rotating beam (dynamic): two additive cones, spun by the island updater
    const beam = new THREE.Group(); beam.name = 'lighthouse-beam'; beam.position.set(0, top + 1.2, 0); beam.userData.dynamic = true;
    const bm = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true });
    const cg = new THREE.ConeGeometry(4, 40, 12, 1, true); cg.translate(0, -20, 0); cg.rotateZ(Math.PI / 2);
    for (const s of [0, Math.PI]) { const m = new THREE.Mesh(cg, bm); m.rotation.y = s; m.userData.noInk = true; beam.add(m); }
    beam.userData.tick = (dt: number, night: number) => { beam.rotation.y += dt * 0.6; bm.opacity = 0.16 * night; beam.visible = night > 0.05; };
    info.extras.push(beam);
    info.colliders.push({ type: 'circle', r: r0 + 0.7, h: top + 3 }); info.size = [r0 * 2 + 1.4, r0 * 2 + 1.4]; info.h = top + 4.3;
  },
  tent(ks, o, info) { // canvas tent (camps, black market): ridge pole, guy ropes
    const seed = o.seed ?? 1, w = (o.w ?? 2.6) as number, d = (o.d ?? 3.2) as number, h = 2.2; const tex = (o.tex as TexKey) ?? 'canvas'; const c = o.color;
    for (const sx of [-1, 1]) ks.cloth.quad(V(0, h, -d / 2), V(0, h, d / 2), V(sx * (w / 2 + 0.1), 0.05, d / 2), V(sx * (w / 2 + 0.1), 0.05, -d / 2), { t: tex, c, sway: 0.15 });
    ks.cloth.quad(V(-w / 2 - 0.1, 0.05, -d / 2), V(w / 2 + 0.1, 0.05, -d / 2), V(0, h, -d / 2), V(0, h, -d / 2), { t: tex, c });
    for (const sx of [-1, 1]) ks.cloth.quad(V(0, 0.05, d / 2), V(sx * (w / 2 + 0.1), 0.05, d / 2), V(0, h, d / 2), V(0, h, d / 2), { t: tex, c: c ?? '#d8c8a8', sway: 0.3 });
    for (const sz of [-1, 1]) ks.solid.cyl(0.04, 0.04, h + 0.2, 5, DARK, 0, (h + 0.2) / 2, sz * d / 2);
    ks.solid.cyl(0.03, 0.03, d + 0.3, 5, DARK, 0, h + 0.02, 0, Math.PI / 2, 0, 0);
    for (const sz of [-1, 1]) ks.solid.tube([V(0, h + 0.15, sz * d / 2), V(0, 0, sz * (d / 2 + 1.2))], 0.012, { t: 'rope' }, 3);
    void seed;
    info.colliders.push({ type: 'box', w: w + 0.2, d: d + 0.2, h }); info.points.door = V(0, 0, d / 2 + 0.6); info.size = [w + 0.4, d + 2.4]; info.h = h + 0.2;
  },
  warehouse(ks, o, info) { // big plank barn with loading doors, a hoist beam and a pulley
    const w = (o.w ?? 9) as number, d = (o.d ?? 7) as number, h = 5; const k = ks.ink;
    k.boxB(w + 0.3, 0.4, d + 0.3, { t: 'stone' }, 0, -0.2, 0);
    k.boxB(w, h, d, { t: 'wood', c: o.color ?? '#e0c8a8', rot: true }, 0, 0.2, 0);
    for (let x = -w / 2; x <= w / 2 + 0.01; x += w / 4) for (const sz of [-1, 1]) k.boxB(0.22, h, 0.22, { t: 'beam' }, x, 0.2, sz * d / 2);
    for (const sz of [-1, 1]) k.box(w + 0.2, 0.2, 0.24, { t: 'beam' }, 0, h * 0.5, sz * d / 2);
    const ridge = gableRoof(k, w, d, h + 0.2, { pitch: 0.55, wall: { t: 'wood', c: '#e0c8a8', rot: true }, roof: { t: 'roof', c: '#d8b8a8' } });
    k.box(2.8, 3.2, 0.1, { t: 'door', c: '#a06040' }, 0, 1.8, d / 2 + 0.04); k.box(3.2, 0.2, 0.2, { t: 'beam' }, 0, 3.5, d / 2 + 0.1);
    k.box(1.6, 1.4, 0.08, { t: 'door', c: '#a06040' }, 0, h - 0.4, d / 2 + 0.04);
    k.box(0.22, 0.22, 2.0, { t: 'beam' }, 0, h + 0.6, d / 2 + 0.8); k.cyl(0.15, 0.15, 0.08, 8, IRON, 0, h + 0.35, d / 2 + 1.6, 0, 0, Math.PI / 2);
    k.tube([V(0, h + 0.35, d / 2 + 1.6), V(0, 1.4, d / 2 + 1.6)], 0.02, { t: 'rope' }, 3);
    k.at(0, 0.9, d / 2 + 1.6, 0.3, () => crateBody(k, 0.7, 0.55, 0.7, { t: 'wood' }, DARK));
    if (o.sign) hangSign(k, 1.9, 3.3, d / 2, 0, o.sign as TexKey);
    info.colliders.push({ type: 'box', w: w + 0.4, d: d + 0.4, h: ridge }); info.points.door = V(0, 0, d / 2 + 1.2); info.size = [w + 0.6, d + 2]; info.h = ridge;
  },
  slipway(ks, o, info) { // shipwright's slip: a half-built hull skeleton on a timber ramp with scaffolding
    const L = (o.len ?? 12) as number, k = ks.ink;
    for (let z = 0; z <= L; z += 1.5) k.box(4.6, 0.25, 0.3, { t: 'beam' }, 0, 0.1 - z * 0.06, z);
    for (const sx of [-1, 1]) k.box(0.3, 0.3, L + 1, { t: 'beam' }, sx * 1.6, 0.2 - L * 0.03, L / 2, Math.atan(0.06), 0, 0);
    k.box(0.3, 0.4, L - 1, { t: 'woodDark' }, 0, 1.0 - L * 0.03, L / 2, Math.atan(0.06), 0, 0);
    for (let i = 1; i < 8; i++) {
      const z = (i / 8) * (L - 1) + 0.5, yb = 1.2 - z * 0.06, wd = Math.sin((i / 8) * Math.PI) * 2.4 + 0.4; const pts: THREE.Vector3[] = [];
      for (let j = 0; j <= 8; j++) { const a = (j / 8) * Math.PI; pts.push(V(-Math.cos(a) * wd, yb + (1 - Math.sin(a)) * 2.6 * 0 + Math.sin(a) * -0.2 + (j === 0 || j === 8 ? 3.2 : 3.2 - Math.sin(a) * 3.2), z)); }
      k.tube(pts, 0.1, { t: 'wood' }, 4);
    }
    for (const sx of [-1, 1]) for (let z = 1; z < L; z += 3.5) { k.boxB(0.14, 4.5, 0.14, DARK, sx * 3.2, 0, z); k.box(0.12, 0.08, 3.5, DARK, sx * 3.2, 3.2, z + 1.75); k.boxB(1.0, 0.06, 3.4, { t: 'deck' }, sx * 2.8, 3.2, z + 1.7); }
    info.colliders.push({ type: 'box', w: 7, d: L, h: 4.5, z: L / 2 }); info.size = [7, L]; info.h = 4.6;
  },
  guard_booth(ks, o, info) { // Admiralty checkpoint: white booth, blue trim, barrier pole, flag
    const k = ks.ink;
    k.boxB(1.8, 2.3, 1.8, { t: 'paintWhite' }, 0, 0, 0);
    k.boxB(2.1, 0.2, 2.1, { t: 'paintBlue' }, 0, 2.3, 0); k.cone(1.6, 0.8, 4, { t: 'paintBlue' }, 0, 2.9, 0, 0, Math.PI / 4, 0);
    k.plane(1.0, 0.7, { t: 'window', e: o.lit ? 1 : 0 }, 0, 1.5, 0.91); k.box(1.2, 0.08, 0.2, { t: 'paintBlue' }, 0, 1.12, 0.95);
    k.boxB(0.3, 1.0, 0.3, { t: 'paintBlue' }, 1.4, 0, 0.6); k.box(4.2, 0.12, 0.12, { t: 'paintWhite', c: '#ffffff' }, 3.4, 1.0, 0.6);
    for (let i = 0; i < 5; i++) k.box(0.4, 0.13, 0.13, { t: 'paintWhite', c: '#d84040' }, 2.0 + i * 0.8, 1.0, 0.6);
    ITEMS.flag(ks, { flag: 'flag_admiralty', h: 4.5, white: true }, { ...info, colliders: [] });
    hangSign(k, -0.95, 2.1, 0.5, -Math.PI / 2, 'sign_checkpoint', 0.8);
    info.colliders.push({ type: 'box', w: 2, d: 2, h: 3.2 }); info.points.guard = V(0.6, 0, 1.4); info.size = [6, 2.4]; info.h = 4.5;
  },
  forge(ks, o, info) { // smithy hearth with a chimney hood, anvil and quench barrel (weapons shop yard)
    const k = ks.ink;
    k.boxB(1.8, 0.9, 1.2, { t: 'stoneDark' }, 0, 0, 0); k.boxB(1.4, 0.1, 0.8, { t: 'charred', e: -1.2 }, 0, 0.9, 0);
    k.cone(1.2, 1.4, 4, { t: 'stoneDark' }, 0, 2.6, 0, 0, Math.PI / 4, 0); k.boxB(0.6, 2.2, 0.6, { t: 'stoneDark' }, 0, 3.0, 0);
    for (const sx of [-1, 1]) k.boxB(0.2, 1.6, 0.2, { t: 'stoneDark' }, sx * 0.8, 0.9, -0.5);
    flameCards(ks.cutout, 0, 0.95, 0, 0.9);
    k.at(1.6, 0, 0.4, 0.3, () => { k.boxB(0.3, 0.55, 0.3, { t: 'woodDark' }, 0, 0, 0); k.boxB(0.6, 0.2, 0.22, { t: 'iron' }, 0, 0.55, 0); k.cone(0.11, 0.3, 4, { t: 'iron' }, 0.42, 0.66, 0, 0, 0, -Math.PI / 2); });
    k.at(-1.5, 0, 0.5, 0, () => barrelBody(k, 0.32, 0.7, { t: 'wood' }, IRON, { lid: { t: 'water' } }));
    info.fx.push({ kind: 'fire', x: 0, y: 1.1, z: 0 }, { kind: 'smoke', x: 0, y: 5.3, z: 0 }); info.lights.push({ x: 0, y: 1.5, z: 0.8, color: 0xff7030, intensity: 10, dist: 10 });
    info.colliders.push({ type: 'box', w: 2.0, d: 1.4, h: 5 }, { type: 'circle', r: 0.4, x: 1.6, z: 0.4 }, { type: 'circle', r: 0.35, x: -1.5, z: 0.5 }); info.size = [4, 2]; info.h = 5.2;
  },
  weapon_rack(ks, o, info) {
    const k = ks.ink; const w = 1.8;
    for (const sx of [-1, 1]) k.boxB(0.1, 1.5, 0.1, DARK, sx * w / 2, 0, 0); k.box(w + 0.1, 0.08, 0.1, DARK, 0, 1.4, 0); k.box(w + 0.1, 0.08, 0.3, DARK, 0, 0.15, 0.05);
    for (let i = 0; i < 5; i++) { const x = -w / 2 + 0.25 + i * 0.33; if (i % 2) { k.box(0.05, 1.2, 0.02, { t: 'iron', c: '#e0e8f0' }, x, 0.8, 0.08, 0.08); k.box(0.22, 0.04, 0.05, { t: 'brass' }, x, 0.35, 0.08); } else { k.cyl(0.025, 0.025, 1.5, 5, { t: 'wood' }, x, 0.8, 0.06, 0.06); k.cone(0.06, 0.25, 4, { t: 'iron', c: '#e0e8f0' }, x + 0.05, 1.65, 0.06); } }
    info.colliders.push({ type: 'box', w: w + 0.2, d: 0.4, h: 1.5 }); info.size = [w + 0.2, 0.5]; info.h = 1.8;
  },
  hay_bale(ks, o, info) { ks.solid.boxB(1.0, 0.5, 0.6, { t: 'straw' }, 0, 0, 0); for (const x of [-0.25, 0.25]) ks.solid.box(0.04, 0.52, 0.62, { t: 'rope' }, x, 0.25, 0); info.colliders.push({ type: 'box', w: 1, d: 0.6, h: 0.5 }); info.throwable = true; info.size = [1, 0.6]; info.h = 0.5; },
  trough(ks, o, info) { const k = ks.solid; k.boxB(1.8, 0.45, 0.6, { t: 'wood' }, 0, 0, 0); k.box(1.6, 0.02, 0.45, { t: 'water' }, 0, 0.38, 0); info.colliders.push({ type: 'box', w: 1.8, d: 0.6, h: 0.45 }); info.size = [1.8, 0.6]; info.h = 0.45; },
  cage(ks, o, info) { const k = ks.ink, s = (o.scale ?? 1); k.boxB(1.2 * s, 0.1, 1.0 * s, DARK, 0, 0, 0); k.boxB(1.25 * s, 0.08, 1.05 * s, DARK, 0, 1.0 * s, 0); for (let i = 0; i <= 6; i++) for (const sz of [-1, 1]) k.boxB(0.03, 1.0 * s, 0.03, IRON, -0.6 * s + i * 0.2 * s, 0.05, sz * 0.5 * s); for (let i = 0; i <= 5; i++) for (const sx of [-1, 1]) k.boxB(0.03, 1.0 * s, 0.03, IRON, sx * 0.6 * s, 0.05, -0.5 * s + i * 0.2 * s); k.tube([V(0, 1.08 * s, 0), V(0, 1.3 * s, 0.1), V(0, 1.08 * s, 0.2)], 0.02, IRON, 3); info.colliders.push({ type: 'box', w: 1.25 * s, d: 1.05 * s, h: 1.1 * s }); info.size = [1.3, 1.1]; info.h = 1.3; info.breakable = true; info.hp = 30; },
  umbrella(ks, o, info) { const seed = o.seed ?? 1; ks.solid.cyl(0.03, 0.03, 2.3, 5, DARK, 0, 1.15, 0); const tex = (['awningRed', 'awningBlue', 'awningGreen', 'awningGold'] as TexKey[])[Math.floor(h1(seed, 1) * 4)]; ks.cloth.lathe([[1.35, 0], [0.7, 0.3], [0.001, 0.48]], 8, { t: tex, sway: 0.08 }, 0, 1.95, 0); ks.solid.sphere(0.05, 5, 4, { t: 'gold' }, 0, 2.45, 0); info.colliders.push({ type: 'circle', r: 0.1, h: 2.4 }); info.size = [2.6, 2.6]; info.h = 2.4; },
  bunting(ks, o, info) { // string of little triangular flags from local origin to (len, 0, 0)
    const L = (o.len ?? 8) as number, sag = (o.sag as number) ?? L * 0.08, seed = o.seed ?? 1; const cs = ['#e04030', '#f0c030', '#3070d0', '#f4f0e8', '#40a050'];
    const P = (t: number) => V(t * L, -Math.sin(t * Math.PI) * sag, 0);
    ks.solid.tube([0, 0.25, 0.5, 0.75, 1].map(P), 0.012, { t: 'rope' }, 3);
    const n = Math.floor(L / 0.45); for (let i = 1; i < n; i++) { const t = i / n; const p = P(t); ks.cloth.quad(V(p.x - 0.16, p.y, 0), V(p.x + 0.16, p.y, 0), V(p.x, p.y - 0.34, 0.001), V(p.x, p.y - 0.34, 0), { t: 'cloth', c: cs[(i + seed) % cs.length], sway: 0.5, su: 1, sv: 1 }); }
    info.size = [L, 0.3]; info.h = 0.4;
  },
  crane(ks, o, info) { // dockside crane: post, jib, pulley and hook
    const k = ks.ink; k.boxB(0.5, 0.3, 0.5, { t: 'stone' }, 0, 0, 0); k.boxB(0.3, 5, 0.3, { t: 'beam' }, 0, 0.3, 0);
    k.beam(V(0, 4.8, 0), V(0, 5.2, 4.5), 0.2, 0.22, { t: 'beam' }); k.beam(V(0, 2.8, 0), V(0, 5.0, 3.2), 0.12, 0.12, { t: 'beam' });
    k.cyl(0.25, 0.25, 0.4, 8, { t: 'wood' }, 0, 1.5, 0.35, 0, 0, Math.PI / 2); k.tube([V(0, 5.1, 4.4), V(0, 2.2, 4.4)], 0.02, { t: 'rope' }, 3);
    k.tube([V(0, 2.2, 4.4), V(0.05, 1.9, 4.4), V(0.18, 1.95, 4.4), V(0.2, 2.1, 4.4)], 0.035, IRON, 4);
    info.colliders.push({ type: 'circle', r: 0.4, h: 5 }); info.size = [1, 5]; info.h = 5.3;
  },
};
