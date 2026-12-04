// Monumental pieces: sea-giant bones (Port Brindle), the crab-shell colosseum (Clawhold), skyborn ruins and statues
// (Mossjaw), the Ledger King's save shrine, and the Admiralty fort kit (Bluecoat Watch).
import * as THREE from 'three';
import type { Surf } from './kit';
import { type PropBuilder, V, TAU, h1 } from './core';
import { flameCards, ITEMS } from './items';
import type { TexKey } from '../tex';

const BONE: Surf = { t: 'bone', rot: true }, IRON: Surf = { t: 'ironDark' };
const SKY = (moss: boolean | undefined, c?: string): Surf => ({ t: moss ? 'skystoneMoss' : 'skystone', c });

export const RUINS: Record<string, PropBuilder> = {
  giant_rib(ks, o, info) { // one rib arching over local x from (-span/2) to (+span/2); `broken` snaps the far half
    const span = (o.w ?? 46) as number, H = (o.h ?? 30) as number, r = (o.r as number) ?? 1.3, seed = o.seed ?? 1; const broken = !!o.broken;
    const pts: THREE.Vector3[] = []; const n = 12; const lean = (o.lean as number) ?? 0;
    for (let i = 0; i <= n; i++) { const t = i / n; if (broken && t > 0.72) break; const a = t * Math.PI; pts.push(V(-Math.cos(a) * span / 2, -1.5 + Math.pow(Math.sin(a), 0.75) * (H + 1.5), Math.sin(a) * lean + (h1(seed, i) - 0.5) * 0.3)); }
    ks.ink.sweep(pts, (t) => r * (1.15 - 0.35 * Math.sin(t * Math.PI) + (t < 0.08 ? 0.3 : 0)), { ...BONE, c: o.color ?? '#fff8ec' }, { radial: 7, squash: 0.55, up: V(0, 0, 1), cap: broken });
    if (broken) { const e = pts[pts.length - 1]; ks.ink.rock(r * 0.9, r * 0.7, r * 0.8, { t: 'bone', c: '#e8dcc0' }, seed, e.x, e.y, e.z, 0, 0); }
    // barnacles + moss crust near the feet
    for (let i = 0; i < 10; i++) { const t = h1(seed, i + 30) * 0.18 * (i % 2 ? 1 : -1) + (i % 2 ? 0 : 1); const a = Math.max(0, Math.min(1, t)) * Math.PI; ks.solid.sphere(0.25 + h1(seed, i) * 0.25, 5, 4, { t: 'bone', c: '#c8c0b0' }, -Math.cos(a) * span / 2 + (h1(seed, i + 9) - 0.5), -1.5 + Math.pow(Math.sin(a), 0.75) * (H + 1.5) * 0.98 + 0.4, (h1(seed, i + 19) - 0.5) * r); }
    info.colliders.push({ type: 'circle', r: r * 1.4, x: -span / 2 }, ...(broken ? [] : [{ type: 'circle' as const, r: r * 1.4, x: span / 2 }]));
    info.points.apex = V(0, H, lean); info.size = [span, r * 3]; info.h = H + r;
  },
  vertebra(ks, o, info) { // giant vertebra: disc body + fin-like spine + side wings, half buried
    const s = o.scale ?? 1, seed = o.seed ?? 1, k = ks.ink; const c = o.color ?? '#f4ecd8';
    k.cyl(2.2 * s, 2.4 * s, 2.6 * s, 10, { t: 'bone', c }, 0, 0.6 * s, 0, 0, 0, Math.PI / 2);
    k.lathe([[2.25 * s, -0.1], [2.5 * s, 0], [2.25 * s, 0.1]], 10, { t: 'bone', c: '#d8cbb0' }, 1.3 * s, 0.6 * s, 0, 0, 0, Math.PI / 2);
    const fin = new THREE.Shape([new THREE.Vector2(-1.1, 0), new THREE.Vector2(1.0, 0), new THREE.Vector2(0.4, 4.2 + h1(seed, 1) * 1.5), new THREE.Vector2(-0.2, 4.6 + h1(seed, 2) * 1.5)].map((p) => p.multiplyScalar(s)));
    k.extrude(fin, 0.6 * s, { ...BONE, c }, 0, 2.4 * s, 0, 0, Math.PI / 2 + 0.15, 0, 0.12);
    for (const sz of [-1, 1]) k.sweep([V(0, 1.2 * s, sz * 1.8 * s), V(0, 1.7 * s, sz * 3.4 * s), V(0, 1.4 * s, sz * 4.6 * s)], [0.5 * s, 0.35 * s, 0.2 * s], { ...BONE, c }, { radial: 5, squash: 0.6, cap: true });
    info.colliders.push({ type: 'box', w: 2.8 * s, d: 5 * s, h: 5 * s }); info.size = [3 * s, 9 * s]; info.h = 6.5 * s;
  },
  giant_skull(ks, o, info) { // the sea-giant's skull: cranium, sockets, cheekbones, jaw with teeth; mouth opens toward +z
    const s = o.scale ?? 1, k = ks.ink, c = o.color ?? '#f6eedc'; const B: Surf = { t: 'bone', c };
    k.sphere(7 * s, 12, 9, B, 0, 6 * s, -2 * s, 0.8);
    k.sphere(5.5 * s, 10, 8, B, 0, 4.5 * s, 3.5 * s, 0.6, 0.2);
    for (const sx of [-1, 1]) { k.sphere(2.2 * s, 8, 6, { t: 'hole' }, sx * 3.0 * s, 6.5 * s, 3.4 * s, 0.85); k.sweep([V(sx * 5.5 * s, 3.5 * s, -1 * s), V(sx * 6.4 * s, 3.8 * s, 2.5 * s), V(sx * 4.6 * s, 3.4 * s, 6 * s)], [1.4 * s, 1.1 * s, 0.8 * s], { ...BONE, c }, { radial: 6, cap: true }); }
    k.sphere(1.1 * s, 6, 5, { t: 'hole' }, 0, 4.4 * s, 7.6 * s, 0.7);
    // lower jaw resting on the ground, open
    k.sweep([V(-5 * s, 0.6 * s, 0), V(-4.4 * s, 0.5 * s, 6 * s), V(0, 0.4 * s, 9.5 * s), V(4.4 * s, 0.5 * s, 6 * s), V(5 * s, 0.6 * s, 0)], [1.3 * s, 1.1 * s, 1.0 * s, 1.1 * s, 1.3 * s], { ...BONE, c }, { radial: 6, squash: 0.7 });
    for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2.2; const x = Math.sin(a) * 4.6 * s, z = 3.5 * s + Math.cos(a) * 5.6 * s; k.cone(0.45 * s, 1.6 * s, 5, { t: 'bone', c: '#fffaf0' }, x, 1.6 * s, z); k.cone(0.4 * s, 1.3 * s, 5, { t: 'bone', c: '#fffaf0' }, x * 0.95, 2.9 * s, z * 0.98, Math.PI); }
    info.colliders.push({ type: 'circle', r: 6.5 * s, z: -1.5 * s }); info.points.mouth = V(0, 0.3 * s, 6.5 * s); info.size = [14 * s, 18 * s]; info.h = 12 * s;
  },
  crab_shell_arena(ks, o, info) { // a colosseum ring inside a broken giant crab carapace; entrance gap toward +z
    const R = (o.r as number) ?? 16, H = (o.h ?? 10) as number, seed = o.seed ?? 1, k = ks.ink; const gap = 0.42; const N = 40; const floor = (o.floor as number) ?? 0;
    const crab: Surf = { t: 'crab', c: o.color ?? '#ffffff' };
    const outer = (a: number, y: number) => R + 3.2 + Math.sin((y / H) * Math.PI) * 2.4 - (y / H) * 2.0 + Math.sin(a * 5) * 0.3;
    const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
    const rows = 6; let cols = 0;
    for (let i = 0; i <= N; i++) {
      const a = gap / 2 + (i / N) * (TAU - gap); const top = H * (0.72 + 0.28 * h1(seed, i)) * Math.min(1, Math.min(i, N - i) / 3 + 0.35);
      for (let j = 0; j <= rows; j++) { const y = (j / rows) * top - 1; const rr = outer(a, y); const ca = Math.sin(a), cz = Math.cos(a);
        pos.push(ca * rr, y + floor, cz * rr); const dr = (outer(a, y + 0.1) - rr) / 0.1; const nx = ca, nz = cz, ny = -dr; const l = Math.hypot(nx, ny, nz); nrm.push(nx / l, ny / l, nz / l); uv.push(a * R / 2, y / 2); }
      cols++;
    }
    for (let i = 0; i < cols - 1; i++) for (let j = 0; j < rows; j++) { const a = i * (rows + 1) + j, b = a + rows + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    k.add(g, { uv: 'keep', su: 1, sv: 1, ...crab });
    // inner skin + rim + spikes
    for (let i = 0; i < N; i++) {
      const a0 = gap / 2 + (i / N) * (TAU - gap), a1 = gap / 2 + ((i + 1) / N) * (TAU - gap); const top = H * (0.72 + 0.28 * h1(seed, i)) * Math.min(1, Math.min(i, N - i) / 3 + 0.35) - 1;
      const p0 = V(Math.sin(a0) * (R + 0.6), floor - 1, Math.cos(a0) * (R + 0.6)), p1 = V(Math.sin(a1) * (R + 0.6), floor - 1, Math.cos(a1) * (R + 0.6));
      k.quad(p1, p0, p0.clone().setY(floor + top), p1.clone().setY(floor + top), { t: 'crab', c: '#c08070' });
      const am = (a0 + a1) / 2; const ro = outer(am, top) - 0.2;
      k.quad(V(Math.sin(a0) * (R + 0.6), floor + top, Math.cos(a0) * (R + 0.6)), V(Math.sin(a0) * ro, floor + top, Math.cos(a0) * ro), V(Math.sin(a1) * ro, floor + top, Math.cos(a1) * ro), V(Math.sin(a1) * (R + 0.6), floor + top, Math.cos(a1) * (R + 0.6)), { t: 'crab', c: '#e8b090' });
      if (i % 3 === 1) k.cone(0.55, 2.2 + h1(seed, i + 50) * 1.6, 5, { t: 'crab', c: '#ffd0a0' }, Math.sin(am) * (R + 2.2), floor + top + 0.9, Math.cos(am) * (R + 2.2), (h1(seed, i) - 0.5) * 0.5, 0, (h1(seed, i + 2) - 0.5) * 0.5);
      if (i % 2 === 0) for (let b = 0; b < 2; b++) { const y = floor + 1 + h1(seed, i * 3 + b) * top * 0.6; const rr = outer(am, y - floor) + 0.1; k.sphere(0.35, 5, 4, { t: 'bone', c: '#d8d0c0' }, Math.sin(am + b * 0.05) * rr, y, Math.cos(am + b * 0.05) * rr, 0.6); }
    }
    // seating tiers (stone + plank benches), stepping up from the arena floor ring to the shell
    const tiers = 5, Rf = R - tiers * 1.15;
    for (let t = 0; t < tiers; t++) {
      const r0 = Rf + t * 1.15, y = floor + (t + 1) * 0.62;
      for (let i = 0; i < N; i++) {
        const a0 = gap / 2 + 0.05 + (i / N) * (TAU - gap - 0.1), a1 = gap / 2 + 0.05 + ((i + 1) / N) * (TAU - gap - 0.1);
        const q = (a: number, r: number, yy: number) => V(Math.sin(a) * r, yy, Math.cos(a) * r);
        k.quad(q(a0, r0, y), q(a0, r0 + 1.15, y), q(a1, r0 + 1.15, y), q(a1, r0, y), { t: t % 2 ? 'stone' : 'pavers', c: '#e8dcc8' });
        k.quad(q(a0, r0, y - 0.62), q(a0, r0, y), q(a1, r0, y), q(a1, r0, y - 0.62), { t: 'stone', c: '#c8bca8' });
        if (t % 2 === 1) k.quad(q(a0, r0 + 0.2, y + 0.42), q(a0, r0 + 0.75, y + 0.42), q(a1, r0 + 0.75, y + 0.42), q(a1, r0 + 0.2, y + 0.42), { t: 'deck' });
      }
    }
    // banners on poles + torches round the rim
    for (let i = 0; i < 8; i++) { const a = gap / 2 + ((i + 0.5) / 8) * (TAU - gap); const rr = R + 0.2; ks.at(Math.sin(a) * rr, floor + 0.62 * tiers, Math.cos(a) * rr, a + Math.PI, () => ITEMS.banner(ks, { h: 6, flag: 'banner_crab' }, { ...info, colliders: [] })); }
    for (let i = 0; i < 6; i++) { const a = gap / 2 + 0.2 + (i / 5) * (TAU - gap - 0.4); ks.at(Math.sin(a) * (Rf - 0.3), floor + 0.62, Math.cos(a) * (Rf - 0.3), a, () => ITEMS.torch(ks, { h: 1.6 }, { ...info, colliders: [] })); }
    // colliders: ring of circles along the wall (leaves the entrance open)
    for (let i = 0; i <= 24; i++) { const a = gap / 2 + 0.06 + (i / 24) * (TAU - gap - 0.12); info.colliders.push({ type: 'circle', r: 2.2, x: Math.sin(a) * (R + 1.5), z: Math.cos(a) * (R + 1.5), h: H }); }
    info.points.center = V(0, floor, 0); info.points.gate = V(0, floor, R + 3); info.points.floorR = V(Rf, 0, 0);
    info.size = [2 * (R + 6), 2 * (R + 6)]; info.h = H + 3;
  },
  crab_leg(ks, o, info) { // a giant jointed crab leg rising from the ground and arching outward (local +x)
    const s = o.scale ?? 1, k = ks.ink, seed = o.seed ?? 1; const c = o.color ?? '#ffffff';
    const p0 = V(0, -1, 0), p1 = V(2 * s, 7 * s, 0.4), p2 = V(7 * s, 9.5 * s, -0.3), p3 = V(10 * s, 1.0 * s, 0);
    k.sweep([p0, p0.clone().lerp(p1, 0.5).add(V(0, 0, 0.2)), p1], [1.3 * s, 1.1 * s, 0.95 * s], { t: 'crab', c, rot: true }, { radial: 7 });
    k.sweep([p1, p1.clone().lerp(p2, 0.5).add(V(0, 0.6 * s, 0)), p2], [0.95 * s, 0.85 * s, 0.75 * s], { t: 'crab', c, rot: true }, { radial: 7 });
    k.sweep([p2, p2.clone().lerp(p3, 0.5).add(V(0.5 * s, 0, 0)), p3.clone().add(V(0.4, -0.4, 0))], [0.75 * s, 0.5 * s, 0.12 * s], { t: 'crab', c, rot: true }, { radial: 6 });
    for (const p of [p1, p2]) k.sphere(1.15 * s, 7, 5, { t: 'crab', c: '#f0b080' }, p.x, p.y, p.z);
    for (let i = 0; i < 6; i++) { const t = h1(seed, i); const p = p1.clone().lerp(p2, t); k.cone(0.2 * s, 0.7 * s, 4, { t: 'crab', c: '#ffe0b0' }, p.x, p.y + 0.8 * s, p.z); }
    info.colliders.push({ type: 'circle', r: 1.4 * s }, { type: 'circle', r: 0.8 * s, x: 10 * s }); info.size = [11 * s, 3 * s]; info.h = 10 * s;
  },
  crab_claw(ks, o, info) { // giant pincer standing on its wrist: two curved jaws (a gate arch)
    const s = o.scale ?? 1, k = ks.ink, c = o.color ?? '#ffffff';
    k.sphere(3.0 * s, 9, 7, { t: 'crab', c }, 0, 2.2 * s, 0, 1.2);
    k.sweep([V(-1.6 * s, 4 * s, 0), V(-3.2 * s, 9 * s, 0), V(-1.4 * s, 13 * s, 0), V(1.2 * s, 13.5 * s, 0)], [2.0 * s, 1.6 * s, 0.9 * s, 0.25 * s], { t: 'crab', c, rot: true }, { radial: 8, squash: 0.7, up: V(0, 0, 1) });
    k.sweep([V(1.6 * s, 4 * s, 0), V(3.4 * s, 8 * s, 0), V(2.6 * s, 11 * s, 0), V(1.6 * s, 12.2 * s, 0)], [1.5 * s, 1.1 * s, 0.6 * s, 0.2 * s], { t: 'crab', c, rot: true }, { radial: 8, squash: 0.7, up: V(0, 0, 1) });
    for (let i = 0; i < 7; i++) { const t = i / 7; k.cone(0.28 * s, 0.9 * s, 4, { t: 'bone', c: '#fff0d0' }, -2.6 * s + t * 3.5 * s, 9 * s + Math.sin(t * 3) * 3.5 * s, 0, 0, 0, -Math.PI / 2 - 0.4); }
    info.colliders.push({ type: 'circle', r: 3.0 * s }); info.size = [8 * s, 6 * s]; info.h = 14 * s;
  },
  ruin_pillar(ks, o, info) {
    const s = o.scale ?? 1, seed = o.seed ?? 1, k = ks.ink; const v = (o.v ?? Math.floor(h1(seed, 1) * 3)) as number; const moss = o.moss !== false; const H = (o.h ?? 6) as number * s;
    const tilt = v === 2 ? 0 : (h1(seed, 2) - 0.5) * 0.2;
    k.at(0, 0, 0, h1(seed, 9) * TAU, () => {
      k.boxB(1.5 * s, 0.5 * s, 1.5 * s, SKY(moss), 0, -0.2, 0); k.boxB(1.25 * s, 0.3 * s, 1.25 * s, SKY(false), 0, 0.3 * s, 0);
      if (v === 2) { // toppled: drums lying in a row
        for (let i = 0; i < 4; i++) k.cyl(0.5 * s, 0.5 * s, 1.1 * s, 10, SKY(moss), 1.4 * s + i * 1.15 * s, 0.45 * s, (h1(seed, i) - 0.5) * 0.3, (h1(seed, i + 4) - 0.5) * 0.2, (h1(seed, i + 8) - 0.5) * 0.3, Math.PI / 2);
        k.cyl(0.5 * s, 0.5 * s, 0.9 * s, 10, SKY(moss), 0, 1.05 * s, 0);
      } else {
        const hh = v === 1 ? H * (0.35 + h1(seed, 3) * 0.3) : H; const drums = Math.max(1, Math.round(hh / 1.2));
        for (let i = 0; i < drums; i++) k.cyl(0.48 * s, 0.5 * s, hh / drums - 0.02, 10, SKY(moss && i < 2), 0, 0.6 * s + (i + 0.5) * (hh / drums), 0, 0, (h1(seed, i + 20) - 0.5) * 0.3);
        if (v === 0) { k.boxB(1.3 * s, 0.35 * s, 1.3 * s, SKY(false), 0, 0.6 * s + hh, 0); k.lathe([[0.5 * s, 0], [0.7 * s, 0.25 * s], [0.62 * s, 0.32 * s]], 10, SKY(false), 0, 0.6 * s + hh - 0.3 * s, 0); }
        else k.rock(0.55 * s, 0.3 * s, 0.55 * s, SKY(false), seed, 0, 0.6 * s + hh, 0, 0, 0, -1);
      }
    }, tilt, (h1(seed, 5) - 0.5) * 0.2);
    if (moss) for (let i = 0; i < 3; i++) ks.cutout.plane(0.6 * s, 1.6 * s, { t: 'vine', sway: (_x, y) => (0.5 - y) * 0.4 }, Math.cos(i * 2.1) * 0.52 * s, 1.6 * s + i * 0.5, Math.sin(i * 2.1) * 0.52 * s, 0, -i * 2.1 + Math.PI / 2, 0);
    info.colliders.push({ type: 'circle', r: 0.8 * s, h: H }); info.size = [1.6 * s, 1.6 * s]; info.h = v === 0 ? H + 1 : H * 0.6;
  },
  ruin_arch(ks, o, info) {
    const s = o.scale ?? 1, w = (o.w ?? 5) as number * s, H = (o.h ?? 5) as number * s, k = ks.ink, moss = o.moss !== false; const broken = !!o.broken;
    for (const sx of [-1, 1]) { k.boxB(1.2 * s, H, 1.2 * s, SKY(moss), sx * (w / 2 + 0.6 * s), 0, 0); k.boxB(1.4 * s, 0.4 * s, 1.4 * s, SKY(false), sx * (w / 2 + 0.6 * s), H, 0); }
    const n = 11; for (let i = 0; i < n; i++) { if (broken && i > n * 0.6) break; const a0 = Math.PI - (i / n) * Math.PI, a1 = Math.PI - ((i + 1) / n) * Math.PI; const am = (a0 + a1) / 2; k.box(0.9 * s, ((w / 2 + 0.5) * Math.PI) / n - 0.05, 1.1 * s, SKY(moss && i % 3 === 0), Math.cos(am) * (w / 2 + 0.45 * s), H + 0.4 * s + Math.sin(am) * (w / 2 + 0.45 * s), 0, 0, 0, am); }
    if (!broken) k.box(1.0 * s, 1.0 * s, 1.2 * s, SKY(false, '#f4f8ff'), 0, H + 0.4 * s + w / 2 + 0.6 * s, 0, 0, Math.PI / 4, 0);
    info.colliders.push({ type: 'box', w: 1.3 * s, d: 1.3 * s, x: -(w / 2 + 0.6 * s) }, { type: 'box', w: 1.3 * s, d: 1.3 * s, x: w / 2 + 0.6 * s }); info.size = [w + 2.6 * s, 1.4 * s]; info.h = H + w / 2 + 1.2 * s;
  },
  ruin_wall(ks, o, info) {
    const L = (o.len ?? 6) as number, H = (o.h ?? 3) as number, seed = o.seed ?? 1, k = ks.solid; const moss = o.moss !== false;
    const n = Math.max(2, Math.round(L / 1.0));
    for (let i = 0; i < n; i++) { const x = -L / 2 + (i + 0.5) * (L / n); const hh = H * (0.4 + h1(seed, i) * 0.6); const rows = Math.max(1, Math.round(hh / 0.7)); for (let j = 0; j < rows; j++) k.box(L / n - 0.04, 0.68, 0.9, SKY(moss && (j === rows - 1 || h1(seed, i * 7 + j) < 0.3)), x + (j % 2 ? 0.08 : -0.08), 0.34 + j * 0.7 - 0.2, (h1(seed, i + j * 3) - 0.5) * 0.08, 0, (h1(seed, i * 3 + j) - 0.5) * 0.05, 0); }
    info.colliders.push({ type: 'box', w: L, d: 1.0, h: H }); info.size = [L, 1]; info.h = H;
  },
  skyborn_statue(ks, o, info) { // a winged skyborn figure gazing up at the sky, wings raised, on a plinth
    const s = (o.scale ?? 1) * ((o.h as number) ?? 5) / 5, seed = o.seed ?? 1, k = ks.ink; const moss = o.moss !== false; const v = (o.v ?? 0) as number;
    const st: Surf = { t: moss ? 'skystoneMoss' : 'skystone', c: o.color ?? '#f0f4ff' };
    k.boxB(2.2 * s, 1.0 * s, 2.2 * s, st, 0, -0.1, 0); k.boxB(2.5 * s, 0.25 * s, 2.5 * s, SKY(false), 0, 0.85 * s, 0);
    const y0 = 1.1 * s;
    k.lathe([[0.001, 0], [0.75, 0], [0.62, 0.9], [0.5, 1.8], [0.55, 2.2], [0.35, 2.6], [0.001, 2.65]].map(([a, b]) => [a * s, b * s]), 10, st, 0, y0, 0);
    k.at(0, y0 + 2.95 * s, 0.05 * s, 0, () => { k.sphere(0.36 * s, 8, 6, st, 0, 0, 0, 1.1); k.box(0.12 * s, 0.25 * s, 0.14 * s, st, 0, 0.0, 0.34 * s, -0.4); k.sphere(0.38 * s, 8, 4, { t: 'skystone', c: '#d8dde8' }, 0, 0.14 * s, -0.1 * s, 0.7); }, -0.75);
    if (v !== 1) for (const sx of [-1, 1]) k.sweep([V(sx * 0.45 * s, y0 + 2.3 * s, 0.1 * s), V(sx * 0.75 * s, y0 + 3.0 * s, 0.35 * s), V(sx * 0.5 * s, y0 + 3.8 * s, 0.45 * s)], [0.16 * s, 0.13 * s, 0.1 * s], st, { radial: 5, cap: true });
    const wingBroken = v === 2;
    for (const sx of [-1, 1]) {
      if (wingBroken && sx > 0) continue;
      const wing = new THREE.Shape(); wing.moveTo(0, 0); wing.bezierCurveTo(1.0, 0.8, 1.8, 2.6, 2.0, 4.6); wing.lineTo(1.5, 3.9); wing.lineTo(1.5, 4.5); wing.lineTo(1.0, 3.5); wing.lineTo(0.9, 4.0); wing.bezierCurveTo(0.5, 2.6, 0.2, 1.4, -0.2, 0.6); wing.lineTo(0, 0);
      const pts = wing.getPoints(6).map((p) => p.multiplyScalar(s)); const sh = new THREE.Shape(pts);
      k.extrude(sh, 0.22 * s, { t: 'featherStone', c: o.color ?? '#f0f4ff' }, sx * 0.35 * s, y0 + 1.8 * s, -0.35 * s, 0.15, sx > 0 ? -0.5 : Math.PI + 0.5, 0, 0.05);
    }
    info.colliders.push({ type: 'box', w: 2.3 * s, d: 2.3 * s, h: 5 * s }); info.size = [4 * s, 2.6 * s]; info.h = 6.5 * s; info.points.face = V(0, y0 + 3 * s, 0.6 * s);
    void seed;
  },
  stone_head(ks, o, info) { // a colossal skyborn face sunk in the ground, gazing up; open jaw = vault entrance toward +z
    const s = o.scale ?? 1, k = ks.ink; const st: Surf = { t: 'skystoneMoss', c: o.color ?? '#f0f4ff' };
    k.at(0, 0, 0, 0, () => {
      k.sphere(6 * s, 12, 9, st, 0, 4 * s, 0, 1.05);
      k.box(1.6 * s, 3.5 * s, 2.2 * s, st, 0, 5.5 * s, 5.4 * s, -0.25);                      // nose
      k.box(9 * s, 1.0 * s, 2.4 * s, st, 0, 7.6 * s, 4.4 * s, -0.5);                       // brow
      for (const sx of [-1, 1]) { k.sphere(1.1 * s, 7, 5, { t: 'skystone', c: '#c8d0e0' }, sx * 2.4 * s, 6.6 * s, 5.0 * s, 0.6); k.box(2.2 * s, 0.25 * s, 0.6 * s, st, sx * 2.4 * s, 7.15 * s, 5.4 * s, -0.3); }
      k.plane(4.2 * s, 2.6 * s, { t: 'hole' }, 0, 2.0 * s, 6.0 * s, -0.15);              // the open mouth
      k.box(5.4 * s, 0.9 * s, 2.2 * s, st, 0, 3.4 * s, 5.6 * s, -0.3); k.box(5 * s, 1.2 * s, 3.0 * s, st, 0, 0.5 * s, 5.8 * s, 0.2);  // lips / jaw
      for (const sx of [-1, 1]) { k.sweep([V(sx * 5.6 * s, 6 * s, 0), V(sx * 8.5 * s, 9 * s, -1 * s), V(sx * 10.5 * s, 13 * s, -2.5 * s)], [1.2 * s, 0.9 * s, 0.4 * s], { t: 'featherStone' }, { radial: 6, cap: true }); }
    }, -0.5);
    for (let i = 0; i < 6; i++) ks.cutout.plane(1.0 * s, 3 * s, { t: 'vine', sway: (_x, y) => (0.5 - y) * 0.4 }, (i - 2.5) * 1.6 * s, 6 * s, 3.2 * s + Math.abs(i - 2.5) * -0.4, -0.5, 0, 0);
    info.colliders.push({ type: 'circle', r: 6 * s, z: -1 * s }); info.points.vault = V(0, 0, 7.5 * s); info.size = [14 * s, 14 * s]; info.h = 12 * s;
  },
  vault_door(ks, o, info) { const s = o.scale ?? 1, k = ks.ink; k.boxB(4.4 * s, 4.6 * s, 1.2 * s, SKY(true), 0, -0.2, -0.4); k.cyl(1.7 * s, 1.7 * s, 0.5 * s, 16, { t: 'skystone', c: '#d8e0f0' }, 0, 1.9 * s, 0.4 * s, Math.PI / 2); k.cyl(0.6 * s, 0.6 * s, 0.6 * s, 10, { t: 'gilt' }, 0, 1.9 * s, 0.45 * s, Math.PI / 2); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; k.box(0.18 * s, 0.9 * s, 0.1, { t: 'gilt' }, Math.cos(a) * 1.15 * s, 1.9 * s + Math.sin(a) * 1.15 * s, 0.68 * s, 0, 0, a + Math.PI / 2); } info.colliders.push({ type: 'box', w: 4.4 * s, d: 1.6 * s }); info.size = [4.6 * s, 2 * s]; info.h = 4.6 * s; info.points.door = V(0, 0, 1.4 * s); },
  temple_steps(ks, o, info) { // stepped platform (ziggurat) with a stair on +z; top at y = h
    const w = (o.w ?? 12) as number, d = (o.d ?? 12) as number, H = (o.h ?? 3) as number, n = Math.max(2, Math.round(H / 0.75)); const k = ks.solid; const moss = o.moss !== false;
    for (let i = 0; i < n; i++) { const sh = i * 0.9; k.boxB(w - sh * 2, H / n + 0.02, d - sh * 2, SKY(moss && i % 2 === 0), 0, (i * H) / n - 0.02, 0); }
    const sw = (o.stairW as number) ?? 3; const run = H * 1.6; const steps = Math.round(H / 0.22);
    for (let i = 0; i < steps; i++) k.boxB(sw, (i + 1) * (H / steps), run / steps + 0.02, SKY(false, '#e8ecf4'), 0, 0, d / 2 - (n - 1) * 0.9 + run - (i + 0.5) * (run / steps));
    for (const sx of [-1, 1]) k.beam(V(sx * (sw / 2 + 0.3), 0.3, d / 2 - (n - 1) * 0.9 + run), V(sx * (sw / 2 + 0.3), H + 0.3, d / 2 - (n - 1) * 0.9), 0.6, 0.6, SKY(true));
    const top = { w: w - (n - 1) * 1.8, d: d - (n - 1) * 1.8 };
    info.walk.push({ x: 0, z: 0, w: top.w, d: top.d, y0: H }); info.walk.push({ x: 0, z: d / 2 - (n - 1) * 0.9 + run / 2, w: sw, d: run, y0: H, y1: 0, rot: 0 });
    info.colliders.push({ type: 'box', w, d, h: H }); info.points.top = V(0, H, 0); info.size = [w, d + run]; info.h = H;
  },
  shrine(ks, o, info) { // the Ledger King's save shrine: black-and-gold frame, a lectern with a glowing open ledger, floating pages
    const k = ks.ink, seed = o.seed ?? 7; const style = (o.v ?? 0) as number; // 0 stone, 1 skyborn, 2 driftwood
    const base: Surf = style === 1 ? SKY(true) : style === 2 ? { t: 'drift' } : { t: 'stone' };
    k.cyl(1.9, 2.1, 0.35, 8, base, 0, 0.1, 0); k.cyl(1.5, 1.6, 0.25, 8, { t: 'pavers' }, 0, 0.38, 0);
    // twin posts + lintel in black lacquer and gold (a gate frame round the lectern)
    for (const sx of [-1, 1]) { k.boxB(0.28, 3.2, 0.28, { t: 'ironDark', c: '#403848' }, sx * 1.25, 0.45, -0.4); k.boxB(0.4, 0.2, 0.4, { t: 'gold' }, sx * 1.25, 3.6, -0.4); k.boxB(0.36, 0.14, 0.36, { t: 'gold' }, sx * 1.25, 0.45, -0.4); }
    k.box(3.3, 0.24, 0.36, { t: 'ironDark', c: '#403848' }, 0, 3.55, -0.4); k.box(3.7, 0.12, 0.44, { t: 'gold' }, 0, 3.73, -0.4, 0, 0, 0);
    k.box(1.0, 0.7, 0.06, { t: 'ledger', e: -0.25 }, 0, 3.0, -0.35);
    // lectern + open ledger (glows always) + quill
    k.boxB(0.5, 1.0, 0.4, { t: 'woodDark', c: '#605060' }, 0, 0.5, 0.2); k.box(0.9, 0.08, 0.6, { t: 'woodDark' }, 0, 1.55, 0.25, -0.35);
    k.box(0.92, 0.04, 0.62, { t: 'ledger', e: -0.55 }, 0, 1.61, 0.26, -0.35);
    k.rod(V(0.32, 1.66, 0.3), V(0.5, 2.0, 0.1), 0.012, 3, { t: 'paper', c: '#202020' });
    // candles
    for (let i = 0; i < 5; i++) { const a = -0.9 + i * 0.45; k.cyl(0.05, 0.05, 0.25 + h1(seed, i) * 0.2, 6, { t: 'canvas', c: '#f8f0e0' }, Math.sin(a) * 1.05, 0.6 + 0.12, Math.cos(a) * 1.05 + 0.2); ks.cutout.plane(0.1, 0.15, { t: 'flame', e: -2 }, Math.sin(a) * 1.05, 0.9 + h1(seed, i) * 0.2, Math.cos(a) * 1.05 + 0.2, 0, a, 0); }
    // pages drifting round the frame (cutout, sway)
    for (let i = 0; i < 9; i++) { const a = h1(seed, i + 10) * TAU, r = 1.0 + h1(seed, i + 20) * 0.8; ks.cutout.plane(0.34, 0.26, { t: 'ledger', e: -0.3, sway: 0.9 }, Math.cos(a) * r, 1.8 + h1(seed, i + 30) * 2.0, Math.sin(a) * r - 0.2, (h1(seed, i + 40) - 0.5) * 1.2, a, (h1(seed, i + 50) - 0.5) * 0.8); }
    info.lights.push({ x: 0, y: 2.2, z: 0.4, color: 0xffe6b0, intensity: 8, dist: 10 });
    const slot = new THREE.Object3D(); slot.name = 'shrine-particles'; slot.position.set(0, 2.2, -0.1); slot.userData.fx = 'ledger'; info.extras.push(slot);
    info.fx.push({ kind: 'ledger', x: 0, y: 2.2, z: -0.1 });
    info.colliders.push({ type: 'circle', r: 1.9, h: 3.8 }); info.points.use = V(0, 0, 2.4); info.points.particles = V(0, 2.2, -0.1); info.size = [4.4, 4.4]; info.h = 3.9;
  },
  // ---------------------------------------------------------------- Admiralty fort kit (white walls, blue trim)
  fort_wall(ks, o, info) { // wall run along local x, length len, height h, walkway on top (walk surface), crenellations
    const L = (o.len ?? 10) as number, H = (o.h ?? 6) as number, t = 2.4, k = ks.ink; const wall: Surf = { t: 'fortWall', c: '#ffffff' };
    k.boxB(L, H, t, wall, 0, -0.5, 0); k.box(L + 0.1, 0.4, t + 0.5, { t: 'stone', c: '#e8e8f0' }, 0, -0.3, 0);
    k.box(L, 0.22, t + 0.2, { t: 'paintBlue' }, 0, H - 0.5 + 0.11, 0);
    const n = Math.floor(L / 1.6); for (let i = 0; i < n; i++) k.boxB(0.9, 0.9, 0.5, wall, -L / 2 + (i + 0.5) * (L / n), H - 0.39, t / 2 - 0.25);
    k.boxB(L, 0.5, 0.35, wall, 0, H - 0.39, -t / 2 + 0.17);
    info.walk.push({ x: 0, z: -0.1, w: L, d: t - 0.9, y0: H - 0.4 });
    info.colliders.push({ type: 'box', w: L, d: t, h: H }); info.size = [L, t]; info.h = H + 0.6;
  },
  fort_tower(ks, o, info) { // round tower with a blue conical roof and a flag
    const R = (o.r as number) ?? 3, H = (o.h ?? 10) as number, k = ks.ink;
    k.cyl(R, R + 0.4, H, 14, { t: 'fortWall', c: '#ffffff' }, 0, H / 2 - 0.5, 0); k.cyl(R + 0.3, R + 0.3, 0.3, 14, { t: 'paintBlue' }, 0, H - 0.4, 0);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; k.boxB(0.8, 0.8, 0.6, { t: 'fortWall', c: '#ffffff' }, Math.cos(a) * (R + 0.05), H - 0.25, Math.sin(a) * (R + 0.05), -a); }
    k.cone(R + 0.6, 4, 14, { t: 'roof', c: '#7090e0' }, 0, H + 2.4, 0);
    for (let i = 0; i < 3; i++) { const a = i * 2.1; k.at(Math.cos(a) * (R + 0.05), H * 0.55 + i, Math.sin(a) * (R + 0.05), -a + Math.PI / 2, () => k.plane(0.35, 0.9, { t: 'windowDark' }, 0, 0, 0.03)); }
    ks.at(0, H + 4.2, 0, 0, () => ITEMS.flag(ks, { flag: 'flag_admiralty', h: 3, noBase: true, white: true }, { ...info, colliders: [] }));
    info.colliders.push({ type: 'circle', r: R + 0.4, h: H }); info.size = [2 * R + 1, 2 * R + 1]; info.h = H + 7;
  },
  fort_gate(ks, o, info) { // gatehouse: arched opening with heavy blue doors and the Admiralty crest
    const W = 7, H = 8, k = ks.ink; const wall: Surf = { t: 'fortWall', c: '#ffffff' };
    for (const sx of [-1, 1]) k.boxB(2.6, H, 3, wall, sx * (W / 2 - 1.3 + 1.3), -0.5, 0);
    k.boxB(W + 2.6, 2.6, 3, wall, 0, H - 3.0, 0);
    for (let i = 0; i < 9; i++) { const a = Math.PI - (i / 8) * Math.PI; k.box(0.7, 0.8, 3.1, { t: 'stone', c: '#f0f0f4' }, Math.cos(a) * 2.0, 3.6 + Math.sin(a) * 2.0, 0, 0, 0, a); }
    k.boxB(W + 2.8, 0.3, 3.3, { t: 'paintBlue' }, 0, H - 0.4, 0);
    for (const sx of [-1, 1]) k.box(1.9, 3.6, 0.2, { t: 'door', c: '#3050a0' }, sx * 1.0, 1.75, 1.0, 0, sx * -0.9, 0);
    k.plane(2.0, 1.25, { t: 'flag_admiralty' }, 0, 6.5, 1.52);
    for (const sx of [-1, 1]) ks.at(sx * (W / 2 + 0.3), H - 0.1, 1.2, 0, () => ITEMS.flag(ks, { flag: 'flag_admiralty', h: 3.5, noBase: true, white: true }, { ...info, colliders: [] }));
    for (const sx of [-1, 1]) info.colliders.push({ type: 'box', w: 3.4, d: 3, x: sx * (W / 2 + 0.3), h: H });
    info.walk.push({ x: 0, z: 0, w: W + 2.6, d: 3, y0: H - 0.4 }); info.points.gate = V(0, 0, 3); info.size = [W + 4, 3.4]; info.h = H + 4;
  },
  wreck_mast(ks, o, info) { // a snapped mast with a scrap of sail and rigging, stuck in the sand
    const s = o.scale ?? 1, H = (o.h ?? 7) as number * s, k = ks.ink;
    k.at(0, 0, 0, 0, () => { k.cyl(0.18 * s, 0.24 * s, H, 8, { t: 'wood', rot: true }, 0, H / 2 - 0.5, 0); k.rock(0.3 * s, 0.4 * s, 0.3 * s, { t: 'wood', c: '#e0c8a8' }, 3, 0, H - 0.4, 0, 0, 0); k.cyl(0.08 * s, 0.08 * s, 3 * s, 6, { t: 'wood' }, 0.3 * s, H * 0.7, 0, 0.3, 0, Math.PI / 2 - 0.2); }, 0.25, 0.1);
    ks.cloth.sheet(1.6 * s, 1.4 * s, 4, 4, { t: 'sail', c: '#d8ccb0', sway: (x) => (x + 0.5) }, 0.9 * s, H * 0.62, 0.2 * s, 0, 0.3, -0.3);
    k.tube([V(0, H * 0.8, 0), V(2 * s, H * 0.3, 1 * s), V(3.5 * s, 0, 1.5 * s)], 0.02, { t: 'rope' }, 3);
    info.colliders.push({ type: 'circle', r: 0.4 * s }); info.size = [1, 1]; info.h = H;
  },
};
