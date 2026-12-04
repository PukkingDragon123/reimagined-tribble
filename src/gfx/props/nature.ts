// Plants, rocks and shore dressing. Foliage = alpha cards in the cutout kit (wind sway weights per vertex: 0 at the
// root, 1 at the tips) around solid leaf-mass bodies, so silhouettes stay crunchy and the wind moves everything.
import * as THREE from 'three';
import type { Kit, Surf } from './kit';
import { type PropBuilder, type KitSet, V, TAU, h1 } from './core';
import type { TexKey } from '../tex';

/** an arching frond / leaf ribbon from `root` toward yaw `a`, length L, elevation e, droop */
export function frond(c: Kit, root: THREE.Vector3, a: number, L: number, e: number, droop: number, w: number, t: TexKey, col?: string, segs = 6, sway1 = 1) {
  const d = V(Math.cos(a), 0, Math.sin(a)); const pts: THREE.Vector3[] = []; const ws: number[] = [];
  for (let i = 0; i <= segs; i++) { const u = i / segs; pts.push(root.clone().addScaledVector(d, L * u * Math.cos(e)).add(V(0, L * u * Math.sin(e) - droop * L * u * u, 0))); ws.push(w * (0.75 + Math.sin(u * Math.PI) * 0.25)); }
  c.strip(pts, ws, { t, c: col }, { sway0: 0.04, sway1, fold: 0.22 });
}
/** curved palm trunk from base along lean direction (local +x); returns the crown point */
export function palmTrunk(k: Kit, H: number, lean: number, r0: number, r1: number, col = '#ffffff', segs = 8) {
  let prev = V(0, 0, 0); let pr = r0;
  for (let i = 1; i <= segs; i++) {
    const t = i / segs; const p = V(lean * H * t * t, H * t, 0); const r = r0 + (r1 - r0) * t;
    k.rod(prev.clone().add(V(0, i === 1 ? -0.3 : -0.02, 0)), p, r, 7, { t: 'palmBark', c: col }, pr);
    prev = p; pr = r;
  }
  k.lathe([[0.001, -0.5], [r0 * 1.7, -0.3], [r0 * 1.35, 0.05], [r0 * 1.02, 0.35]], 7, { t: 'palmBark', c: col });
  return prev;
}
/** bushy blob: solid leaf-mass lumps + outward leaf cards */
export function bushBlob(ks: KitSet, x: number, y: number, z: number, r: number, seed: number, col: string, cards = 9, flowers?: string) {
  const k = ks.solid, c = ks.cutout;
  const lumps = 3 + Math.floor(h1(seed, 1) * 2);
  for (let i = 0; i < lumps; i++) {
    const a = h1(seed, i + 2) * TAU, d = r * 0.45 * h1(seed, i + 7);
    const rr = r * (0.55 + h1(seed, i + 11) * 0.3);
    k.rock(rr, rr * 0.8, rr, { t: 'leafMass', c: col }, seed * 13 + i, x + Math.cos(a) * d, y + rr * 0.55 + h1(seed, i + 3) * r * 0.25, z + Math.sin(a) * d, a, 1, -0.2);
  }
  for (let i = 0; i < cards; i++) {
    const a = (i / cards) * TAU + h1(seed, i + 20) * 0.6; const up = 0.15 + h1(seed, i + 30) * 0.7; const s = r * (0.9 + h1(seed, i + 40) * 0.5);
    const px = x + Math.cos(a) * r * 0.7 * Math.cos(up), py = y + r * 0.45 + Math.sin(up) * r * 0.75, pz = z + Math.sin(a) * r * 0.7 * Math.cos(up);
    c.plane(s, s, { t: 'bushLeaves', c: col, sway: (_x, yy) => 0.12 + (yy + 0.5) * 0.25 }, px, py, pz, -up * 0.6, -a + Math.PI / 2, 0);
  }
  if (flowers) for (let i = 0; i < 5; i++) { const a = h1(seed, i + 60) * TAU; c.plane(r * 0.7, r * 0.7, { t: 'flowerTuft', c: flowers, sway: 0.2 }, x + Math.cos(a) * r * 0.75, y + r * (0.7 + h1(seed, i + 61) * 0.4), z + Math.sin(a) * r * 0.75, -0.3, -a + Math.PI / 2, 0); }
}
const ROCK_TINT: Record<string, string> = { warm: '#f0dcc0', grey: '#c4c8d4', dark: '#8a8c98', moss: '#d8e0c0', red: '#e8b090', pale: '#f4f0e8' };

export const NATURE: Record<string, PropBuilder> = {
  palm(ks, o, info) {
    const seed = o.seed ?? 1, s = o.scale ?? 1; const H = (o.h ?? 5.5 + h1(seed, 1) * 3.5) * s; const lean = ((o.lean as number) ?? 0.12 + h1(seed, 2) * 0.28);
    const yaw = (o.yaw as number) ?? h1(seed, 3) * TAU;
    ks.at(0, 0, 0, yaw, () => {
      const top = palmTrunk(ks.solid, H, lean, 0.2 * s, 0.13 * s, o.color ?? '#ffffff');
      ks.solid.sphere(0.24 * s, 7, 5, { t: 'palmBark', c: '#a08a60' }, top.x, top.y - 0.05, top.z);
      const n = 8 + Math.floor(h1(seed, 4) * 3);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + h1(seed, i + 10) * 0.5; const L = (2.6 + h1(seed, i + 20) * 1.2) * s; const e = 0.25 + h1(seed, i + 30) * 0.55;
        frond(ks.cutout, top.clone().add(V(0, 0.1, 0)), a, L, e, 0.75 + h1(seed, i + 40) * 0.35, 1.25 * s, 'palmFrond', o.leaf as string | undefined ?? ['#ffffff', '#e8f4c0', '#d0e8a0'][i % 3], 7);
      }
      // a few dead brown fronds hanging under the crown
      for (let i = 0; i < 2; i++) frond(ks.cutout, top.clone(), h1(seed, i + 50) * TAU, 1.8 * s, -0.6, 0.4, 0.9 * s, 'palmFrond', '#a07840', 4, 0.5);
      if (o.coconuts !== false) for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4; ks.solid.sphere(0.13 * s, 6, 5, { t: 'bark', c: i % 2 ? '#8a9a40' : '#7a5a30' }, top.x + Math.cos(a) * 0.2 * s, top.y - 0.25 * s, top.z + Math.sin(a) * 0.2 * s); }
      info.points.top = top.clone().applyAxisAngle(V(0, 1, 0), yaw);
    });
    info.colliders.push({ type: 'circle', r: 0.28 * s, h: H }); info.size = [1, 1]; info.h = H + 1;
  },
  bush(ks, o, info) {
    const seed = o.seed ?? 1, s = o.scale ?? 1; const r = (o.r as number ?? 0.7 + h1(seed, 1) * 0.5) * s;
    const col = o.color ?? ['#ffffff', '#d8ecb0', '#c0d8a0', '#e8f0c8'][Math.floor(h1(seed, 2) * 4)];
    const fl = o.flowers === true ? ['#ff9ab8', '#ffd070', '#ffffff', '#ff7050'][Math.floor(h1(seed, 3) * 4)] : (o.flowers as string | undefined);
    bushBlob(ks, 0, 0, 0, r, seed, col, Math.round(7 + r * 4), fl);
    info.colliders.push({ type: 'circle', r: r * 0.8, h: r * 1.4 }); info.size = [r * 2, r * 2]; info.h = r * 1.6;
  },
  fern(ks, o, info) {
    const seed = o.seed ?? 1, s = o.scale ?? 1; const n = 6 + Math.floor(h1(seed, 1) * 3);
    for (let i = 0; i < n; i++) frond(ks.cutout, V(0, 0.05, 0), (i / n) * TAU + h1(seed, i) * 0.5, (0.8 + h1(seed, i + 9) * 0.5) * s, 0.7 + h1(seed, i + 3) * 0.4, 0.9, 0.5 * s, 'palmFrond', o.color ?? '#7ab050', 4, 0.6);
    info.size = [1.4 * s, 1.4 * s]; info.h = 0.7 * s;
  },
  flowers(ks, o, info) {
    const seed = o.seed ?? 1, s = o.scale ?? 1;
    for (let i = 0; i < 3; i++) ks.cutout.plane(0.6 * s, 0.6 * s, { t: 'flowerTuft', c: o.color, sway: (_x, y) => (y + 0.5) * 0.4 }, (h1(seed, i) - 0.5) * 0.3, 0.28 * s, (h1(seed, i + 5) - 0.5) * 0.3, 0, (i / 3) * Math.PI + h1(seed, 9), 0);
    info.size = [0.6, 0.6]; info.h = 0.5 * s;
  },
  grass(ks, o, info) {
    const seed = o.seed ?? 1, s = o.scale ?? 1; const t = (o.tex as TexKey) ?? 'grassTuft';
    for (let i = 0; i < 3; i++) ks.cutout.plane(0.7 * s, 0.6 * s, { t, c: o.color, sway: (_x, y) => (y + 0.5) * 0.55 }, 0, 0.27 * s, 0, 0, (i / 3) * Math.PI + h1(seed, i), 0);
    info.size = [0.6, 0.6]; info.h = 0.55 * s;
  },
  rock(ks, o, info) {
    const seed = o.seed ?? 1, s = o.scale ?? 1; const v = (o.v ?? Math.floor(h1(seed, 1) * 4)) as number; const tint = ROCK_TINT[(o.tint as string) ?? 'warm'] ?? o.tint as string;
    const surf: Surf = { t: (o.moss ? 'rockMoss' : 'rock') as TexKey, c: o.color ?? tint }; const k = o.ink ? ks.ink : ks.solid;
    let r = 1;
    if (v === 0) { r = 0.6; k.rock(0.6 * s, 0.45 * s, 0.5 * s, surf, seed, 0, 0.15 * s, 0, h1(seed, 2) * TAU, 1); }                  // boulder
    else if (v === 1) { r = 1.1; k.rock(1.1 * s, 0.4 * s, 0.8 * s, surf, seed, 0, 0.1 * s, 0, h1(seed, 2) * TAU, 1, -0.5); }          // flat slab
    else if (v === 2) { r = 0.8; k.rock(0.7 * s, 1.5 * s, 0.6 * s, surf, seed, 0, 0.9 * s, 0, h1(seed, 2) * TAU, 1); k.rock(0.45 * s, 0.4 * s, 0.4 * s, surf, seed + 1, 0.7 * s, 0.15 * s, 0.3 * s, 1, 1); } // standing stone
    else { r = 1.3; for (let i = 0; i < 4; i++) { const a = h1(seed, i + 5) * TAU, d = i ? 0.8 * s : 0; const rr = (i ? 0.45 : 0.75) * s; k.rock(rr, rr * 0.8, rr * 0.9, surf, seed + i, Math.cos(a) * d, rr * 0.45, Math.sin(a) * d, a, 1); } } // cluster
    info.colliders.push({ type: 'circle', r: r * s * 0.85, h: r * s }); info.size = [r * 2 * s, r * 2 * s]; info.h = r * s;
  },
  cliff(ks, o, info) { // a tall faceted rock buttress (dressing for cliff faces / headlands)
    const seed = o.seed ?? 1, s = o.scale ?? 1, h = (o.h ?? 8) * s; const surf: Surf = { t: (o.moss ? 'rockMoss' : 'rock') as TexKey, c: o.color ?? ROCK_TINT[(o.tint as string) ?? 'grey'] };
    const n = 3 + Math.floor(h1(seed, 1) * 3);
    for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 1.6 * s + (h1(seed, i) - 0.5) * 0.8, hh = h * (0.6 + h1(seed, i + 9) * 0.5); ks.solid.rock(1.1 * s, hh / 2, 1.0 * s, surf, seed + i * 7, x, hh / 2 - 0.4, (h1(seed, i + 3) - 0.5) * 1.2, h1(seed, i + 4) * TAU, 1, -1); }
    info.colliders.push({ type: 'box', w: n * 1.6 * s + 1, d: 2.2 * s, h }); info.size = [n * 1.6 * s + 1, 2.4 * s]; info.h = h;
  },
  tree(ks, o, info) { // broadleaf jungle tree: buttress roots, crooked trunk, layered canopy
    const seed = o.seed ?? 1, s = o.scale ?? 1, H = (o.h ?? 7 + h1(seed, 1) * 4) * s; const col = o.color ?? '#ffffff';
    const k = ks.solid; const lean = V((h1(seed, 2) - 0.5) * 1.2, 0, (h1(seed, 3) - 0.5) * 1.2).multiplyScalar(s);
    const top = V(lean.x, H, lean.z), mid = V(lean.x * 0.3 + 0.2, H * 0.5, lean.z * 0.3);
    k.rod(V(0, -0.3, 0), mid, 0.42 * s, 8, { t: 'bark', c: col }, 0.62 * s); k.rod(mid, top, 0.3 * s, 8, { t: 'bark', c: col }, 0.42 * s);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + h1(seed, i); k.beam(V(Math.cos(a) * 1.1 * s, -0.1, Math.sin(a) * 1.1 * s), V(Math.cos(a) * 0.2 * s, 1.2 * s, Math.sin(a) * 0.2 * s), 0.12 * s, 0.45 * s, { t: 'bark', c: col }, 0); }
    const crowns = 3 + Math.floor(h1(seed, 4) * 2);
    for (let i = 0; i < crowns; i++) {
      const a = (i / crowns) * TAU + h1(seed, i + 7), d = i ? 2.4 * s : 0; const cp = top.clone().add(V(Math.cos(a) * d, (i ? -0.6 : 0.6) * s, Math.sin(a) * d));
      if (i) k.rod(top.clone().add(V(0, -1.2 * s, 0)), cp, 0.1 * s, 5, { t: 'bark', c: col }, 0.16 * s);
      bushBlob(ks, cp.x, cp.y - 1.4 * s, cp.z, (2.2 + h1(seed, i + 12) * 0.8) * s, seed * 7 + i, (o.leaf as string) ?? ['#ffffff', '#d0e4a8', '#b8d090'][i % 3], 10);
    }
    if (o.vines !== false) for (let i = 0; i < 3; i++) { const a = h1(seed, i + 70) * TAU; ks.cutout.plane(0.5 * s, 2.2 * s, { t: 'vine', sway: (_x, y) => (0.5 - y) * 0.5 }, top.x + Math.cos(a) * 1.4 * s, H - 1.8 * s, top.z + Math.sin(a) * 1.4 * s, 0, a, 0); }
    info.colliders.push({ type: 'circle', r: 0.5 * s, h: H }); info.size = [4 * s, 4 * s]; info.h = H + 2 * s;
  },
  driftwood(ks, o, info) {
    const seed = o.seed ?? 1, s = o.scale ?? 1, L = (o.len as number ?? 2 + h1(seed, 1) * 1.5) * s;
    ks.solid.rod(V(-L / 2, 0.12 * s, 0), V(L / 2, 0.08 * s, (h1(seed, 2) - 0.5) * 0.6), 0.14 * s, 6, { t: 'drift', uv: 'cyl', rot: true }, 0.1 * s);
    ks.solid.rod(V(L * 0.1, 0.12 * s, 0), V(L * 0.35, 0.3 * s, 0.6 * s), 0.05 * s, 5, { t: 'drift', rot: true }, 0.07 * s);
    info.colliders.push({ type: 'box', w: L, d: 0.4 * s, h: 0.3 }); info.size = [L, 0.6]; info.h = 0.3;
  },
  log(ks, o, info) {
    const s = o.scale ?? 1, L = (o.len as number ?? 2.4) * s;
    ks.solid.cyl(0.28 * s, 0.3 * s, L, 8, { t: 'bark', uv: 'cyl' }, 0, 0.28 * s, 0, 0, 0, Math.PI / 2);
    for (const sx of [-1, 1]) ks.solid.cyl(0.25 * s, 0.25 * s, 0.02, 8, { t: 'wood', c: '#e8c8a0' }, sx * L / 2, 0.28 * s, 0, 0, 0, Math.PI / 2);
    info.colliders.push({ type: 'box', w: L, d: 0.6 * s, h: 0.56 * s }); info.size = [L, 0.6]; info.h = 0.56 * s; info.points.seat = V(0, 0.56 * s, 0);
  },
  shell(ks, o, info) {
    const s = o.scale ?? 1;
    ks.solid.lathe([[0.001, 0], [0.12, 0.02], [0.1, 0.08], [0.06, 0.14], [0.001, 0.2]].map(([a, b]) => [a * s, b * s]), 6, { t: 'bone', c: o.color ?? '#ffd0c0' }, 0, 0.05 * s, 0, 1.2, 0, 0.3);
    info.size = [0.3, 0.3]; info.h = 0.15;
  },
  coral(ks, o, info) {
    const seed = o.seed ?? 1, s = o.scale ?? 1; const col = o.color ?? ['#ff9080', '#f0a0d0', '#ffd080', '#a0e0d0'][Math.floor(h1(seed, 1) * 4)];
    const grow = (p: THREE.Vector3, d: THREE.Vector3, L: number, r: number, depth: number, i: number): void => {
      const q = p.clone().addScaledVector(d, L); ks.solid.rod(p, q, r, 5, { t: 'coral', c: col }, r * 1.2); ks.solid.sphere(r * 1.15, 5, 4, { t: 'coral', c: col }, q.x, q.y, q.z);
      if (depth > 0) for (let j = 0; j < 2; j++) { const nd = d.clone().add(V((h1(seed, i * 3 + j) - 0.5) * 1.4, 0.3, (h1(seed, i * 5 + j) - 0.5) * 1.4)).normalize(); grow(q, nd, L * 0.75, r * 0.7, depth - 1, i * 2 + j + 1); }
    };
    for (let i = 0; i < 3; i++) grow(V((h1(seed, i + 9) - 0.5) * 0.4, 0, (h1(seed, i + 19) - 0.5) * 0.4), V((h1(seed, i + 29) - 0.5) * 0.6, 1, (h1(seed, i + 39) - 0.5) * 0.6).normalize(), 0.45 * s, 0.07 * s, 2, i + 1);
    info.colliders.push({ type: 'circle', r: 0.5 * s, h: 1 }); info.size = [1, 1]; info.h = 1.2 * s;
  },
  seaweed(ks, o, info) {
    const seed = o.seed ?? 1, s = o.scale ?? 1;
    for (let i = 0; i < 3; i++) ks.cutout.plane(0.45 * s, 0.9 * s, { t: 'seaweed', sway: (_x, y) => (y + 0.5) * 0.8 }, (h1(seed, i) - 0.5) * 0.4, 0.42 * s, (h1(seed, i + 3) - 0.5) * 0.4, 0, h1(seed, i + 6) * Math.PI, 0);
    info.size = [0.6, 0.6]; info.h = 0.9 * s;
  },
  turnip_patch(ks, o, info) { // tilled bed with rows of turnip tops (Grandpa's garden)
    const seed = o.seed ?? 1, w = (o.w ?? 4) as number, d = (o.d ?? 3) as number;
    ks.solid.boxB(w, 0.16, d, { t: 'tilled', uv: 'world' }, 0, -0.08, 0);
    for (const sx of [-1, 1]) ks.solid.box(0.12, 0.2, d + 0.12, { t: 'woodDark' }, sx * (w / 2 + 0.06), 0.02, 0);
    for (const sz of [-1, 1]) ks.solid.box(w, 0.2, 0.12, { t: 'woodDark' }, 0, 0.02, sz * (d / 2 + 0.06));
    const rows = Math.max(2, Math.round(d / 0.5));
    for (let r = 0; r < rows; r++) for (let x = -w / 2 + 0.3; x < w / 2 - 0.2; x += 0.45) {
      if (h1(seed, r * 31 + x * 7) < 0.12) continue; const z = -d / 2 + (r + 0.5) * (d / rows);
      for (const a of [0, Math.PI / 2]) ks.cutout.plane(0.42, 0.42, { t: 'turnipTop', sway: (_x, y) => (y + 0.5) * 0.25 }, x + (h1(seed, r + x) - 0.5) * 0.08, 0.2, z, 0, a + h1(seed, r * 3 + x), 0);
    }
    info.colliders.push({ type: 'box', w: w + 0.2, d: d + 0.2, h: 0.2 }); info.size = [w, d]; info.h = 0.4;
  },
};
