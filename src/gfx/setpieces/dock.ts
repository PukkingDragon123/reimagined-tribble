// DOCK: a rustic timber jetty built from the CC0 Poly Haven "modular_wooden_pier" sections (weathered planks, braced
// legs, rope lashings), extended into the sea bed with barnacled pilings, re-materialed with salt, wet and barnacle
// crust at the real waterline (world y = 0); timber bollards with rope turns, a ladder down to the water, a lamp post
// at the head, rope coils, nets and cargo. Local space: shore end at z = 0, the jetty runs out along +Z, deck at o.y.
//   setpiece('dock', { len: 15, y: 1.4 })        setpiece('dock_section', { v: 0..2, end: true })
//   dockAlong(path, { y: 1.4 })  -> Group of sections following a coastline polyline (userData: walk, points)
import * as THREE from 'three';
import type { Build } from './core';
import { lathe, chamferBox, tube, torusRing, mat, noise3 } from './geo';
import { spMat } from './mats';
import { glbNode, type GlbNode } from './glb';
import { ropeCoilGeo, ropeGeo } from './parts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const DOCK_FILE = 'pier';
const SRC_DECK = 2.65;     // deck top in the source file
const MOD = 3.0;           // module length (m)
const SECTIONS = ['pier_a', 'pier_b', 'pier_c'];

function glbMat(maps: GlbNode['parts'][number]['maps']) {
  return spMat({
    maps, uvScale: 1, macro: 0.15, macroScale: 0.2, salt: 0.25, stain: 0.3, streakScale: 1.6,
    crust: { amt: 1, y0: -4, y1: 0.45, patch: 1.4, m: 1.1 }, wet: { y: 0.25, h: 0.9, amt: 0.85 },
    moss: { amt: 0.25, up: 0.85, cavity: 0.4, tint: '#8f9465', scale: 1.1 },
  });
}
export function dockMats() {
  return {
    pile: spMat({ set: 'beam', m: 1.3, tint: '#b8b0a2', macro: 0.25, crust: { amt: 1, y0: -5, y1: 0.5, patch: 1.3, m: 1.0 }, wet: { y: 0.3, h: 1.0, amt: 0.9 }, salt: 0.2 }),
    timber: spMat({ set: 'beam', m: 1.2, tint: '#a89f90', macro: 0.25, salt: 0.15, stain: 0.3, moss: { amt: 0.2, up: 0.8, tint: '#8f9465' }, crust: { amt: 1, y0: -5, y1: 0.45, patch: 1.3 }, wet: { y: 0.3, h: 0.9, amt: 0.8 } }),
    rope: spMat({ set: 'rope', m: 0.32, tint: '#cdb98f' }),
    iron: spMat({ set: 'iron', m: 0.6, tint: '#3e3a37', metal: 0.5 }),
    net: spMat({ set: 'net', m: 1.0, alpha: true, side: 'double', tint: '#b7a888' }),
  };
}

/** a node's parts into the Build (through matrix m) with the waterline overlays; returns the node */
function addNode(b: Build, name: string, m: THREE.Matrix4): GlbNode | null {
  const node = glbNode(DOCK_FILE, name, b.lod1); if (!node) return null;
  for (const p of node.parts) b.add(glbMat(p.maps), p.geo, m, [1, 0.6, 1, 0], { ao: false });
  return node;
}
/** leg feet of a section (vertex clusters at its lowest level), in source space */
const feetCache = new Map<string, THREE.Vector3[]>();
function feet(name: string): THREE.Vector3[] {
  let f = feetCache.get(name); if (f) return f;
  const node = glbNode(DOCK_FILE, name); f = [];
  if (node) {
    const y0 = node.box.min.y; const pts: THREE.Vector3[] = []; const v = new THREE.Vector3();
    for (const p of node.parts) { const P = p.geo.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); if (v.y < y0 + 0.5) pts.push(v.clone()); } }
    const cl: { c: THREE.Vector3; n: number; y: number }[] = [];
    for (const p of pts) { const c = cl.find((k) => Math.hypot(k.c.x / k.n - p.x, k.c.z / k.n - p.z) < 0.35); if (c) { c.c.add(p); c.n++; c.y = Math.min(c.y, p.y); } else cl.push({ c: p.clone(), n: 1, y: p.y }); }
    for (const c of cl) if (c.n >= 4) f.push(new THREE.Vector3(c.c.x / c.n, c.y, c.c.z / c.n));
  }
  feetCache.set(name, f); return f;
}
/** matrix placing source node `name` as module k (centre at z = (k + 0.5) * MOD), deck at y */
function modMat(name: string, k: number, y: number) {
  const node = glbNode(DOCK_FILE, name)!; const c = node.box.getCenter(V());
  return new THREE.Matrix4().makeTranslation(0, y - SRC_DECK, (k + 0.5) * MOD).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeTranslation(-c.x, 0, -c.z));
}

// ---------------------------------------------------------------------------------------------- parts
const bollardGeo = (() => {
  const prof: number[][] = [[0.17, 0], [0.17, 0.08], [0.15, 0.12], [0.135, 0.3], [0.12, 0.34], [0.128, 0.4], [0.165, 0.46], [0.17, 0.52], [0.15, 0.56], [0.06, 0.585], [0.0, 0.59]];
  return lathe(prof, 14, { disp: (a, y) => (noise3(Math.sin(a) * 3, y * 6, Math.cos(a) * 3, 2) - 0.5) * 0.012 });
})();
function bollard(b: Build, M: ReturnType<typeof dockMats>, x: number, y: number, z: number, ry = 0, rope = true) {
  b.add(M.timber, bollardGeo, mat(x, y, z, ry), [1, 0.5, 1, 0]);
  if (rope && !b.lod1) for (let i = 0; i < 3; i++) b.add(M.rope, torusRing(0.13 + i * 0.004, 0.022, 0.24 + i * 0.045, 18, 5), mat(x, y, z, ry + i), [1, 0, 0, 0], { ao: false });
}
function ladder(b: Build, M: ReturnType<typeof dockMats>, x: number, yTop: number, z: number, ry: number, yBot = -2.2) {
  const m = mat(x, 0, z, ry); const h = yTop - yBot;
  for (const s of [-0.24, 0.24]) b.add(M.timber, chamferBox(0.07, h + 0.5, 0.09, 0.012), m.clone().multiply(mat(s, yBot + (h + 0.5) / 2, 0, 0, 0.04)), [1, 0.4, 1, 0]);
  for (let y = yBot + 0.25; y < yTop + 0.1; y += 0.3) b.add(M.timber, chamferBox(0.5, 0.05, 0.06, 0.01), m.clone().multiply(mat(0, y, 0.015 * (y - yBot) * 0.04)), [1, 0.4, 1, 0]);
}
function lampPost(b: Build, M: ReturnType<typeof dockMats>, x: number, y: number, z: number, ry: number) {
  const m = mat(x, y, z, ry);
  b.add(M.timber, chamferBox(0.16, 2.7, 0.16, 0.02), m.clone().multiply(mat(0, 1.35, 0)), [1, 0.5, 1, 0]);
  b.add(M.timber, chamferBox(0.1, 0.1, 0.75, 0.015), m.clone().multiply(mat(0, 2.55, 0.33)), [1, 0.5, 1, 0]);
  b.add(M.timber, chamferBox(0.07, 0.07, 0.62, 0.01), m.clone().multiply(mat(0, 2.3, 0.22, 0, Math.PI / 4)), [1, 0.5, 1, 0]);
  b.add(M.iron, tube([V(0, 2.5, 0.62), V(0, 2.32, 0.62)], 0.008, 4), m, [1, 0, 0, 0], { ao: false });
  b.model('lantern_wood', m.clone().multiply(mat(0, 1.8, 0.62)));
  const p = V(0, 2.0, 0.62).applyMatrix4(m);
  b.info.lights.push({ x: p.x, y: p.y, z: p.z, color: 0xffb46a, intensity: 6, dist: 12, night: true });
}

/** One dock module (0..2 = the three section looks) or the pier head (end) at module index k. */
function module(b: Build, M: ReturnType<typeof dockMats>, name: string, k: number, y: number) {
  const m = modMat(name, k, y); if (!addNode(b, name, m)) return;
  // pilings: carry each leg down into the sea bed
  if (!b.lod1) for (const f of feet(name)) {
    const p = f.clone().applyMatrix4(m); if (p.y > -0.2) continue;
    const r = 0.1 + noise3(p.x, 0, p.z, 4) * 0.025;
    b.add(M.pile, tube([V(p.x, p.y + 0.35, p.z), V(p.x + 0.01, -3.2, p.z + 0.01), V(p.x + 0.02, -6, p.z)], (t) => r * (1 + t * 0.15), 7), null, [1, 0, 1, 0]);
  }
}

// ---------------------------------------------------------------------------------------------- pieces
export function dock(b: Build) {
  const o = b.o; const M = dockMats(); const R = b.rand;
  const y = (o.y as number) ?? 1.4; const n = Math.max(2, Math.round(((o.len as number) ?? 15) / MOD));
  for (let k = 0; k < n; k++) module(b, M, k === n - 1 ? 'pier_b' : SECTIONS[(k + (o.seed ?? 1)) % 3], k, y);
  const L = n * MOD; const hw = 1.12;
  // head: bollards at the corners, a ladder on the mooring side (+X), the lamp post
  bollard(b, M, hw - 0.1, y, L - 0.45, 0.3); bollard(b, M, -hw + 0.1, y, L - 0.45, 1.1);
  for (let k = 1; k < n - 1; k += 2) bollard(b, M, hw - 0.1, y, k * MOD + 1.5, k);
  ladder(b, M, hw + 0.09, y, L - 2.2, Math.PI / 2);
  lampPost(b, M, -hw + 0.1, y, L - 0.95, -Math.PI / 2);
  if (!b.lod1) {
    // ropes from the bollards trailing off the side (moorings) and coils on deck
    b.add(M.rope, ropeGeo(V(hw - 0.1, y + 0.3, L - 0.45), V(hw + 1.4, -0.1, L + 0.6), 0.35, 0.022, 14, 5), null, [1, 0, 1, 0], { ao: false });
    b.add(M.rope, ropeCoilGeo(0.3, 3.3, 0.024), mat(0.35, y + 0.01, L - 1.2, 0.6), [1, 0, 0, 0], { ao: false });
    b.add(M.rope, ropeCoilGeo(0.26, 2.6, 0.022), mat(-0.5, y + 0.01, 3.6, 2.2), [1, 0, 0, 0], { ao: false });
    // cargo
    b.model('barrel', mat(-0.62, y, L - 2.7, R.r(0, 6)));
    b.model('barrel', mat(-0.7, y, L - 3.5, R.r(0, 6), 0, 0, 0.95));
    b.model('crate', mat(0.55, y, 5.2, 0.12));
    b.model('crate_small', mat(0.58, y + 0.464, 5.15, -0.2));
    b.model('bucket', mat(-0.6, y, 6.5, 1.0));
    b.model('basket_b', mat(0.6, y, L - 3.1, 0.4));
    b.model('lifebuoy', mat(hw + 0.0, y + 0.0, L - 4.6, Math.PI / 2, -0.15));
    // a fishing net hung over the rail to dry
    const net = new THREE.PlaneGeometry(1.4, 1.1, 8, 6); const P = net.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < P.count; i++) { const u = P.getX(i), v = P.getY(i); P.setZ(i, Math.sin(u * 3.1) * 0.06 + (v < 0 ? -v * v * 0.25 : 0)); }
    net.computeVertexNormals();
    b.add(M.net, net, mat(-hw - 0.02, y - 0.25, 7.6, -Math.PI / 2, 0.08), [1, 0, 0, 0], { ao: false, shadow: true });
  }
  const I = b.info; I.size = [2.6, L]; I.h = y + 2.8;
  I.walk.push({ x: 0, z: L / 2, w: 2.3, d: L, y0: y });
  I.points.start = V(0, y, 0.4); I.points.end = V(0, y, L - 0.6); I.points.moor = V(hw + 1.6, 0, L - 2.2); I.points.ladder = V(hw + 0.1, y, L - 2.2);
  I.points.spawn = V(0, y, 1.5); I.points.rope_0 = V(hw - 0.1, y + 0.35, L - 0.45); I.points.rope_1 = V(-hw + 0.1, y + 0.35, L - 0.45);
  for (let k = 1, i = 2; k < n - 1; k += 2, i++) I.points['rope_' + i] = V(hw - 0.1, y + 0.35, k * MOD + 1.5);
  I.points.lamp = V(-hw - 0.52, y + 2.0, L - 0.95);
}

/** a single module for coastline layouts: v = look (0..2), end = pier head */
export function dockSection(b: Build) {
  const o = b.o; const M = dockMats(); const y = (o.y as number) ?? 1.4;
  module(b, M, o.end ? 'pier_b' : SECTIONS[((o.v as number) ?? 0) % 3], 0, y);
  if (o.end) { bollard(b, M, 1.02, y, MOD - 0.45, 0.3); bollard(b, M, -1.02, y, MOD - 0.45, 1.1); }
  const I = b.info; I.size = [2.6, MOD]; I.h = y + 1.2; I.walk.push({ x: 0, z: MOD / 2, w: 2.3, d: MOD, y0: y });
  I.points.start = V(0, y, 0); I.points.end = V(0, y, MOD); if (o.end) { I.points.rope_0 = V(1.02, y + 0.35, MOD - 0.45); I.points.rope_1 = V(-1.02, y + 0.35, MOD - 0.45); }
}
export const DOCK_MODULE = MOD;
