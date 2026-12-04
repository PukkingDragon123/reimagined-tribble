// SEA-GIANT BONES (Port Brindle, a town inside a sea-giant's ribcage): a huge curved rib (lofted flattened section
// along an arching spline, twisted, tapered, broken tip), a vertebra and a half-buried skull (sculpted signed-distance
// fields, polygonised with surface nets), all in bleached porous bone with barnacle crust and wet staining at the
// waterline, moss and salt in the hollows; timber platforms lashed to the bone and sagging rope bridges between them.
// rib: base at the origin, arches over toward +X (mirror with scale.x = -1 or ry = PI for the other side).
import * as THREE from 'three';
import type { Build } from './core';
import { loft, ring, chamferBox, tube, torusRing, sdfMesh, sd, union, subtract, smin, smax, mat, noise3, fbm3, ridge3, smooth01, type SDF, type Mask } from './geo';
import { spMat } from './mats';
import { ropeGeo } from './parts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function boneMats() {
  return {
    bone: spMat({
      set: 'bone', tri: true, m: 2.6, tint: '#efe8d8', gain: 1.08, macro: 0.4, macroScale: 0.08, normal: 1.25,
      under: { set: 'statue', m: 2.2, reveal: 0.12, sharp: 0.3, scale: 0.18, through: 0.25, tint: '#d8cdb9' },
      moss: { amt: 0.55, up: 0.55, cavity: 1.2, tint: '#8a9160', scale: 0.35 },
      crust: { amt: 1, y0: -6, y1: 1.1, patch: 0.6, m: 1.6 }, wet: { y: 0.4, h: 1.3, amt: 0.9 },
      salt: 0.35, stain: 0.6, streakScale: 0.45,
    }),
    timber: spMat({ set: 'beam', m: 1.3, tint: '#b9ae9c', gain: 1.1, macro: 0.3, moss: { amt: 0.2, up: 0.8, tint: '#8a915e' }, stain: 0.3 }),
    plank: spMat({ set: 'planks', m: 2.0, tint: '#cdbfa8', macro: 0.25 }),
    rope: spMat({ set: 'rope', m: 0.32, tint: '#cdb98f' }),
  };
}
/** bone vertex mask: crevices keep moss, the base gets crust */
const boneMask = (p: THREE.Vector3): Mask => [1, 0.6 + 0.4 * noise3(p.x * 0.3, p.y * 0.3, p.z * 0.3, 3), 1, smooth01(0.45, 0.8, noise3(p.x * 0.15, p.y * 0.15, p.z * 0.15, 8))];

// ---------------------------------------------------------------------------------------------- rib
/** spline of the rib's centre line (h = height of the apex) */
function ribPath(h: number, span: number) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; const a = t * Math.PI * 0.56; pts.push(V(span * (1 - Math.cos(a)) * 1.05, h * Math.sin(a) / Math.sin(Math.PI * 0.56), Math.sin(t * Math.PI) * 0.8)); }
  pts[0].y = -3.5; return pts;
}
export function giantRib(b: Build) {
  const o = b.o; const M = boneMats(); const L1 = b.lod1;
  const h = (o.h as number) ?? 24, span = (o.span as number) ?? 13;
  const path = ribPath(h, span);
  const sec = ring(L1 ? 12 : 28, 1, 1, 2.4);
  const g = loft(path, sec, {
    seg: L1 ? 28 : 90, up: V(0, 0, 1),
    scale: (t) => { const k = 1 - t * 0.5; const flare = 1 + Math.pow(Math.max(0, 0.14 - t) / 0.14, 2) * 0.5; const knob = 1 + 0.06 * Math.sin(t * 23) * (1 - t); return [2.3 * k * flare * knob, 1.25 * k * flare]; },
    twist: (t) => t * 0.5,
    disp: (t, s, p) => fbm3(p.x * 0.3, p.y * 0.3, p.z * 0.3, 3, 2) * 0.22 + (ridge3(p.x * 0.9, p.y * 0.35, p.z * 0.9, 4) - 0.6) * 0.12 + Math.cos(s * Math.PI * 4) * 0.06 - Math.pow(smooth01(0.95, 1, t), 2) * (0.15 + noise3(s * 9, 0, 0, 5) * 0.3),
    capEnd: true,
  });
  b.add(M.bone, g, null, boneMask);
  const I = b.info; const top = path[path.length - 1];
  I.size = [span * 1.15 + 3, 4]; I.h = top.y + 1.2;
  I.colliders.push({ type: 'circle', r: 2.6, x: 0, z: 0, h: 8 });
  // rope attach points along the inner curve, every ~quarter
  [0.25, 0.45, 0.65].forEach((t, i) => { const k = Math.round(t * (path.length - 1)); I.points['rope_' + i] = path[k].clone(); });
  I.points.base = V(0, 0, 0); I.points.apex = top.clone();
  if (o.platform !== false) ribPlatform(b, M, path, (o.platformY as number) ?? 6.5);
}
/** timber platform lashed round the rib at height y, with a ladder up from the ground */
function ribPlatform(b: Build, M: ReturnType<typeof boneMats>, path: THREE.Vector3[], y: number) {
  const L1 = b.lod1; const R = b.rand;
  // where the centre line crosses y
  let c = path[0]; for (let i = 1; i < path.length; i++) if (path[i].y >= y) { const a = path[i - 1], d = path[i]; c = a.clone().lerp(d, (y - a.y) / (d.y - a.y)); break; }
  const half = 3.0; const deckY = y;
  // bearers lashed to the bone (two pairs), deck planks around the bone
  for (const dz of [-1.0, 1.0]) b.add(M.timber, chamferBox(half * 2 + 0.4, 0.2, 0.18, 0.02), mat(c.x, deckY - 0.22, c.z + dz, R.r(-0.02, 0.02)), [1, 0.5, 0, 0]);
  for (const dx of [-half + 0.2, half - 0.2]) b.add(M.timber, chamferBox(0.16, 0.14, half * 2 + 0.2, 0.02), mat(c.x + dx, deckY - 0.08, c.z), [1, 0.5, 0, 0]);
  const pw = 0.24;
  for (let x = -half; x < half - 0.05; x += pw + 0.01) {
    const xc = x + pw / 2; const gap = Math.abs(xc) < 1.45 ? 2.45 : 0; // leave room for the bone
    for (const side of [-1, 1]) {
      const za = side > 0 ? gap : -half, zb = side > 0 ? half : -gap;
      b.add(M.plank, chamferBox(pw, 0.05, zb - za, 0.008), mat(c.x + xc, deckY + R.r(-0.006, 0.006), c.z + (za + zb) / 2, R.r(-0.01, 0.01)), [1, 1, 0, 0]);
    }
  }
  if (!L1) { // lashings: rope wraps round the bone above and below the deck
    for (const dy of [-0.35, 0.25, 0.5]) b.add(M.rope, torusRing(1.0, 0.04, 0, 24, 5), mat(c.x, deckY + dy, c.z, 0, 0, 0.3, 1.25, 1, 2.2), [1, 0, 0, 0], { ao: false });
    // rail posts + rope rail
    const posts = [V(-half, 0, -half), V(half, 0, -half), V(half, 0, half), V(-half, 0, half)];
    for (const p of posts) b.add(M.timber, chamferBox(0.1, 1.1, 0.1, 0.015), mat(c.x + p.x, deckY + 0.55, c.z + p.z), [1, 0.5, 0, 0]);
    for (let i = 0; i < 4; i++) { const a = posts[i], d = posts[(i + 1) % 4]; if (i === 3) continue; b.add(M.rope, ropeGeo(V(c.x + a.x, deckY + 1.0, c.z + a.z), V(c.x + d.x, deckY + 1.0, c.z + d.z), 0.12, 0.022, 10, 5), null, [1, 0, 0, 0], { ao: false }); }
  }
  // ladder up the open (-X, +Z) side
  const lx = c.x - half - 0.15, lz = c.z + half - 0.6;
  for (const s of [-0.22, 0.22]) b.add(M.timber, chamferBox(0.08, deckY + 1.0, 0.08, 0.012), mat(lx, (deckY + 1.0) / 2 - 0.1, lz + s), [1, 0.5, 0, 0]);
  for (let yy = 0.3; yy < deckY + 0.2; yy += 0.32) b.add(M.timber, chamferBox(0.06, 0.05, 0.5, 0.008), mat(lx, yy, lz), [1, 0.5, 0, 0]);
  b.info.points.platform = V(c.x + 1.0, deckY, c.z + 1.0); b.info.points.ladder = V(lx - 0.5, 0, lz);
  b.info.walk.push({ x: c.x, z: c.z, w: half * 2, d: half * 2, y0: deckY });
}

// ---------------------------------------------------------------------------------------------- vertebra
export function giantVertebra(b: Build) {
  const o = b.o; const M = boneMats(); const s = ((o.scale as number) ?? 1);
  const body: SDF = (x, y, z) => { // a drum with concave end faces and a waist
    const r = Math.hypot(x, y - 2.2) ; const waist = 2.1 - 0.25 * Math.cos((z / 1.7) * Math.PI * 0.5);
    const d = Math.max(r - waist * (1 + 0.04 * Math.cos(z * 2)), Math.abs(z) - 1.7 + 0.18 * Math.exp(-r * r * 0.5));
    return d;
  };
  const archOut = sd.torus(0, 0, 0, 1.6, 0.65); // neural arch (ring round the canal), lying in the xy plane
  const arch: SDF = (x, y, z) => Math.max(archOut(x, z, y - 4.9) /* rotated */, -(y - 3.4));
  // spinous process: a tall blade raked back (broad fore-and-aft, thin across), flaring at its tip
  const spineA = sd.capsule(0, 5.4, -0.2, 0, 10.2, -2.9, 1.05, 0.62);
  const blade: SDF = (x, y, z) => Math.max(spineA(x, y, z), Math.abs(x) - 0.3 - 0.06 * Math.max(0, y - 8));
  // transverse processes: flat wings (squashed vertically), sweeping out, up and back, wider at their tips
  const transC = (sx: number) => sd.capsule(sx * 1.3, 5.0, 0.2, sx * 5.4, 5.0, -0.7, 0.75, 0.6);
  const trans = (sx: number): SDF => { const c = transC(sx); return (x, y, z) => { const lift = (Math.abs(x) - 1.3) * 0.22; return c(x, 5.0 + (y - 5.0 - lift) * 2.3, z) / 2.3; }; };
  const artic = (sx: number) => sd.capsule(sx * 1.0, 5.9, 0.9, sx * 1.1, 6.4, 1.9, 0.42, 0.3);
  const canal = sd.capsule(0, 4.9, -3, 0, 4.9, 3, 1.05, 1.05);
  let f: SDF = union(0.55, body, arch, blade, trans(1), trans(-1), artic(1), artic(-1));
  f = subtract(0.25, f, canal);
  const field: SDF = (x, y, z) => { x /= s; y /= s; z /= s; return (f(x, y, z) + fbm3(x * 0.6, y * 0.6, z * 0.6, 3, 7) * 0.12 + (ridge3(x * 1.7, y * 1.7, z * 1.7, 9) - 0.7) * 0.05) * s; };
  const cell = (b.lod1 ? 0.34 : 0.16) * s;
  const g = sdfMesh(field, V(-6.2 * s, -0.8 * s, -3.6 * s), V(6.2 * s, 11.4 * s, 3.4 * s), cell, { smooth: 2 });
  b.add(M.bone, g, mat(0, -1.5 * s, 0, 0, -0.08, 0.04), boneMask);
  const I = b.info; I.size = [11 * s, 6 * s]; I.h = 10.5 * s;
  I.colliders.push({ type: 'circle', r: 2.4 * s, h: 4.4 * s }, { type: 'box', w: 10 * s, d: 1.4 * s, h: 6 * s });
  I.points.top = V(0, 9.1 * s, -2.5 * s); I.points.canal = V(0, 3.4 * s, 2.6 * s);
}

// ---------------------------------------------------------------------------------------------- skull
export function giantSkull(b: Build) {
  const o = b.o; const M = boneMats(); const s = ((o.scale as number) ?? 1);
  // sea-giant skull (humanoid, heavy brow, long jaw), facing +Z, sunk into the ground to the cheekbones
  const cranium = sd.ellipsoid(0, 6.4, -1.2, 5.3, 5.0, 6.0);
  const brow = sd.capsule(-3.4, 6.6, 3.2, 3.4, 6.6, 3.2, 1.05, 1.05);
  const face = sd.ellipsoid(0, 3.8, 2.4, 4.0, 3.6, 3.6);
  const cheek = (sx: number) => sd.capsule(sx * 3.4, 4.0, 2.6, sx * 4.9, 4.2, -0.4, 0.85, 0.65);
  const maxilla = sd.ellipsoid(0, 1.6, 3.6, 3.0, 1.9, 2.4);
  const jaw = sd.ellipsoid(0, -0.4, 3.0, 3.3, 1.5, 3.0);
  const ramus = (sx: number) => sd.capsule(sx * 3.6, -0.2, 1.2, sx * 4.2, 3.4, -0.6, 0.9, 0.7);
  let f: SDF = union(1.1, cranium, face, maxilla);
  f = ((a: SDF, c: SDF) => (x: number, y: number, z: number) => smin(a(x, y, z), c(x, y, z), 0.6))(f, brow);
  f = union(0.7, f, cheek(1), cheek(-1), jaw, ramus(1), ramus(-1));
  const orbit = (sx: number) => sd.ellipsoid(sx * 1.9, 5.0, 4.4, 1.35, 1.2, 2.2);
  const nose: SDF = (x, y, z) => Math.max(sd.ellipsoid(0, 3.4, 5.6, 0.8, 1.3, 1.8)(x, y, z), -(y - 2.2));
  f = subtract(0.35, f, orbit(1), orbit(-1), nose);
  // a hollow inside (seen through the sockets) and a break in the crown (weathered hole)
  const hollow = sd.ellipsoid(0, 6.8, -1.4, 3.9, 3.6, 4.6);
  const breach = sd.sphere(2.6, 10.4, -3.4, 1.9);
  f = ((a: SDF) => (x: number, y: number, z: number) => smax(a(x, y, z), -Math.min(hollow(x, y, z), breach(x, y, z) - (noise3(x, y, z, 6) - 0.5) * 0.9), 0.3))(f);
  // teeth: a row of worn pegs along the upper jaw
  const teeth: SDF[] = [];
  for (let i = 0; i < 12; i++) { const a = ((i + 0.5) / 12 - 0.5) * 2.4; const tx = Math.sin(a) * 2.6, tz = 3.6 + Math.cos(a) * 2.2; teeth.push(sd.capsule(tx, 1.1, tz, tx * 1.03, -0.1 - (i % 3) * 0.15, tz * 1.03, 0.42, 0.3)); }
  const toothRow: SDF = (x, y, z) => { let d = 1e9; for (const t of teeth) d = Math.min(d, t(x, y, z)); return d; };
  const all: SDF = (x, y, z) => smin(f(x, y, z), toothRow(x, y, z), 0.15);
  const field: SDF = (x, y, z) => { x /= s; y /= s; z /= s; return (all(x, y, z) + fbm3(x * 0.45, y * 0.45, z * 0.45, 3, 3) * 0.2 + (ridge3(x * 1.2, y * 1.2, z * 1.2, 4) - 0.7) * 0.08) * s; };
  const cell = (b.lod1 ? 0.44 : 0.22) * s;
  const g = sdfMesh(field, V(-6.6 * s, -1.0 * s, -8 * s), V(6.6 * s, 11.6 * s, 6.6 * s), cell, { smooth: 2 });
  b.add(M.bone, g, mat(0, -0.5 * s, 0, 0, -0.1, 0.06), boneMask);
  const I = b.info; I.size = [12.5 * s, 14 * s]; I.h = 10.5 * s;
  I.colliders.push({ type: 'circle', r: 5.6 * s, z: -1 * s, h: 10 * s });
  I.points.mouth = V(0, 0.4 * s, 6.2 * s); I.points.eye_l = V(1.9 * s, 3.4 * s, 4.8 * s); I.points.eye_r = V(-1.9 * s, 3.4 * s, 4.8 * s); I.points.crown = V(2.4 * s, 8.6 * s, -3.6 * s);
}

// ---------------------------------------------------------------------------------------------- rope bridge
/** sagging plank rope bridge along +Z (o.len span, o.sag dip at the middle, o.w width); ends at y = 0 */
export function ropeBridge(b: Build) {
  const o = b.o; const M = boneMats(); const L = (o.len as number) ?? 12, sag = (o.sag as number) ?? L * 0.06, w = (o.w as number) ?? 1.2;
  const yAt = (z: number) => -sag * 4 * (z / L) * (1 - z / L);
  const n = Math.max(4, Math.round(L / 0.3));
  for (let i = 0; i < n; i++) {
    const z = (i + 0.5) * (L / n); const z2 = z + 0.01; const slope = Math.atan2(yAt(z2) - yAt(z), 0.01);
    b.add(M.plank, chamferBox(w + b.rand.r(-0.06, 0.06), 0.045, L / n - 0.06, 0.008), mat(b.rand.r(-0.02, 0.02), yAt(z) - 0.02, z, b.rand.r(-0.04, 0.04), -slope), [1, 1, 0, 0]);
  }
  for (const sx of [-1, 1]) {
    b.add(M.rope, ropeGeo(V(sx * (w / 2 - 0.08), 0.0, 0), V(sx * (w / 2 - 0.08), 0.0, L), sag, 0.028, b.lod1 ? 12 : 28, 5), mat(0, -0.06, 0), [1, 0, 0, 0], { ao: false });
    b.add(M.rope, ropeGeo(V(sx * (w / 2 + 0.05), 1.05, 0), V(sx * (w / 2 + 0.05), 1.05, L), sag * 0.7, 0.03, b.lod1 ? 12 : 28, 5), null, [1, 0, 0, 0], { ao: false });
    if (!b.lod1) for (let z = 0.6; z < L - 0.3; z += 0.9) b.add(M.rope, tube([V(sx * (w / 2 + 0.05), 1.05 - sag * 0.7 * 4 * (z / L) * (1 - z / L), z), V(sx * (w / 2 - 0.06), yAt(z) - 0.02, z)], 0.012, 4), null, [1, 0, 0, 0], { ao: false });
  }
  const I = b.info; I.size = [w + 0.3, L]; I.h = 1.2; I.points.start = V(0, 0, 0); I.points.end = V(0, 0, L);
  for (let k = 0; k < 4; k++) { const z0 = (k / 4) * L, z1 = ((k + 1) / 4) * L; I.walk.push({ x: 0, z: (z0 + z1) / 2, w, d: z1 - z0, y0: yAt(z0), y1: yAt(z1) }); }
}
