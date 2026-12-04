// WRECK: what is left of a ship on the shoals - the lower mast standing out of the sand at a list, snapped off in
// long splinters, iron mast hoops, the top (platform) hanging on, the main yard fallen askew in its sling with a torn
// sail draped from it to the sand (rips, ragged leech, folds on the ground), slack and parted shrouds with deadeyes,
// the hull's ribs breaking the sand round its foot, barnacles and weed up to the tide line, salvage lying about.
// Local space: ground y = 0, the mast leans toward -X, the sail hangs toward +Z.
//   setpiece('wreck_mast', { seed: 2, h: 11 })
import * as THREE from 'three';
import type { Build } from './core';
import { lathe, tube, loft, ring, chamferBox, surface, torusRing, capFan, mat, noise3, smooth01 } from './geo';
import { spMat } from './mats';
import { ropeGeo, ropeCoilGeo } from './parts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function wreckMats() {
  return {
    spar: spMat({ set: 'beam', m: 1.4, tint: '#c2b6a2', gain: 1.45, macro: 0.35, salt: 0.35, stain: 0.45, streakScale: 1.4, moss: { amt: 0.25, up: 0.7, tint: '#7d8653' }, crust: { amt: 1, y0: -4, y1: 1.3, patch: 1.1, m: 1.0 }, wet: { y: 0.3, h: 0.9, amt: 0.7 } }),
    rib: spMat({ set: 'beam', m: 1.2, tint: '#c4b6a2', gain: 1.5, macro: 0.35, salt: 0.3, stain: 0.5, moss: { amt: 0.35, up: 0.6, cavity: 0.8, tint: '#7d8653' }, crust: { amt: 1, y0: -4, y1: 1.1, patch: 1.0, m: 1.0 }, wet: { y: 0.3, h: 0.8, amt: 0.8 } }),
    plank: spMat({ set: 'planks', m: 1.6, tint: '#c8bba6', gain: 1.15, macro: 0.3, salt: 0.3, crust: { amt: 1, y0: -4, y1: 1.1, patch: 1.0 }, moss: { amt: 0.3, up: 0.6, tint: '#7d8653' } }),
    iron: spMat({ set: 'iron', m: 0.6, tint: '#5a4436', metal: 0.4, rough: 1.0 }),
    sail: spMat({ set: 'canvas', m: 1.1, tint: '#e2d6bd', gain: 1.1, side: 'double', macro: 0.45, macroScale: 0.5, stain: 0.6, streakScale: 2.0, moss: { amt: 0.15, up: 0.85, tint: '#8a8a5e', scale: 0.8 } }),
    rope: spMat({ set: 'rope', m: 0.32, tint: '#b9a888' }),
    wood: spMat({ set: 'beam', m: 0.8, tint: '#6e6256' }),
  };
}

export function wreckMast(b: Build) {
  const o = b.o; const M = wreckMats(); const I = b.info; const L1 = b.lod1; const R = b.rand; const seed = (o.seed as number) ?? 1;
  const H = (o.h as number) ?? 10.5;
  // ---------------------------------------------------------------- the mast: listing, splintered top
  const lean = new THREE.Matrix4().makeRotationZ(0.2).premultiply(new THREE.Matrix4().makeRotationY(0.25));
  const axis = V(0, 1, 0).applyMatrix4(lean);
  const at = (y: number) => axis.clone().multiplyScalar(y);
  const prof: number[][] = []; const nP = L1 ? 8 : 18;
  for (let j = 0; j <= nP; j++) { const y = -1.5 + ((H + 1.5) * j) / nP; prof.push([0.34 - 0.1 * (y / H), y]); }
  const mast = lathe(prof, L1 ? 8 : 14, { disp: (a, y) => (noise3(Math.sin(a) * 2, y * 0.8, Math.cos(a) * 2, seed) - 0.5) * 0.03 });
  // splinters: the top ring torn upward by angle, a broken face below
  const P = mast.attributes.position as THREE.BufferAttribute; const W = (L1 ? 8 : 14) + 1; const top = nP * W;
  const ringPts: THREE.Vector3[] = [];
  for (let i = 0; i < W; i++) {
    const a = (i / (W - 1)) * Math.PI * 2; const sp = Math.pow(noise3(Math.sin(a) * 1.6, 3, Math.cos(a) * 1.6, seed + 5), 2.2) * 1.4;
    P.setY(top + i, P.getY(top + i) + sp); P.setX(top + i, P.getX(top + i) * (1 - sp * 0.35)); P.setZ(top + i, P.getZ(top + i) * (1 - sp * 0.35));
    if (i < W - 1) ringPts.push(V(P.getX((nP - 1) * W + i) * 0.98, H - (H + 1.5) / nP + 0.1 + (noise3(a * 3, 1, seed) - 0.5) * 0.2, P.getZ((nP - 1) * W + i) * 0.98));
  }
  P.needsUpdate = true; mast.computeVertexNormals();
  b.add(M.spar, mast, lean, [1, 0.6, 1, 0]);
  b.add(M.spar, capFan(ringPts, 1, V(0, 1, 0)), lean, [1, 0.6, 1, 0]);
  for (const y of [1.2, 2.6, 4.0, 5.4, 6.6]) if (y < H - 1.5) b.add(M.iron, torusRing(0.355 - 0.1 * (y / H), 0.035, 0, L1 ? 8 : 16, 4), lean.clone().multiply(mat(0, y)), [1, 0, 1, 0]);
  // the top: a plank platform on cheeks, half its boards gone, hanging on at a slant
  const yT = H - 2.4;
  const topM = lean.clone().multiply(mat(0, yT, 0, 0.3, 0.12, -0.18));
  for (const s of [-1, 1]) b.add(M.spar, chamferBox(0.18, 0.5, 1.9, 0.03), topM.clone().multiply(mat(s * 0.42, -0.25, 0)), [1, 0.6, 0, 0]);
  for (let i = 0; i < (L1 ? 4 : 7); i++) { if (i === 2 || i === 5) continue; b.add(M.plank, chamferBox(1.9 - (i % 3) * 0.3, 0.06, 0.25, 0.012), topM.clone().multiply(mat((i % 2) * 0.1, 0.03, -0.8 + i * 0.27, (noise3(i, 3, seed) - 0.5) * 0.1)), [1, 0.8, 0, 0]); }
  // ---------------------------------------------------------------- the yard, fallen askew in its sling
  const yA = at(H - 3.4).add(V(0, 0, 0.42)); const yB = V(5.4, 2.6, 1.6); const yardC = yA.clone().lerp(yB, 0.5);
  const yd = yB.clone().sub(yA); const yLen = yd.length() + 1.2; yd.normalize();
  const yardPts = [yA.clone().addScaledVector(yd, -1.2), yardC, yB];
  b.add(M.spar, tube(spline3(yardPts), (t) => 0.13 + 0.07 * Math.sin(t * Math.PI), L1 ? 6 : 10, { capStart: true, capEnd: true }), null, [1, 0.6, 1, 0]);
  b.add(M.rope, ropeGeo(at(H - 3.0), yA.clone().addScaledVector(yd, 0.3), 0.05, 0.04, 6, 5), null, [1, 0, 0, 0], { ao: false });
  b.add(M.rope, ropeGeo(at(H - 3.0).add(V(0, 0, 0.1)), yA.clone().addScaledVector(yd, -0.4), 0.05, 0.04, 6, 5), null, [1, 0, 0, 0], { ao: false });
  // ---------------------------------------------------------------- the torn sail
  const nu = L1 ? 12 : 26, nv = L1 ? 12 : 26;
  const sailPt = (u: number, v: number, out: THREE.Vector3) => {
    const p = yA.clone().addScaledVector(yd, -0.8 + u * (yLen - 0.6));
    const drop = p.y + 2.2;   // hangs to the sand and piles there
    let y = p.y - v * drop;
    const fold = Math.sin(u * Math.PI * 5.5 + v * 1.6 + Math.sin(v * 3) * 0.8) * (0.06 + 0.32 * v) + Math.sin(u * Math.PI * 13 + v * 4) * 0.05 * v;
    let z = p.z + 0.22 + fold + 0.95 * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * 1.2)) * 0.8;
    let x = p.x + fold * 0.3 + Math.sin(v * 5 + u * 7) * 0.12 * v;
    if (y < 0.05) { const over = 0.05 - y; y = 0.05 + Math.abs(Math.sin(over * 2.6 + u * 11)) * 0.16 * Math.min(1, over * 1.5); z += over * 0.9; x += over * 0.25; }
    out.set(x, y, z);
  };
  const tear = (u: number, v: number) => {
    const edge = 0.82 + (noise3(u * 7, 2, seed) - 0.5) * 0.35 + 0.15 * smooth01(0.6, 1, u);
    if (v > edge) return true;
    const h = noise3(u * 4.5, v * 3.2, seed + 3); return h > 0.74 && v > 0.12;
  };
  const sail = surface(nu, nv, sailPt, { skip: (u0, v0, u1, v1) => tear((u0 + u1) / 2, (v0 + v1) / 2) });
  b.add(M.sail, sail, null, [1, 0.6, 0, 0], { ao: false });
  // robands lashing the head to the yard
  if (!L1) for (let i = 1; i < 9; i++) { const p = yA.clone().addScaledVector(yd, -0.8 + (i / 9) * (yLen - 0.6)); b.add(M.rope, torusRing(0.17, 0.018, 0, 8, 4), new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), yd), V(1, 1, 1)), [1, 0, 0, 0], { ao: false }); }
  // ---------------------------------------------------------------- shrouds: two still set up, the rest parted and trailing
  const hounds = at(H - 2.7);
  const feet = [V(-2.4, 0, -2.2), V(-2.9, 0, 1.6), V(2.6, 0, -2.8)];
  feet.forEach((f, i) => {
    if (i < 2) {
      const dy = f.clone().lerp(hounds, 0.18);
      b.add(M.rope, ropeGeo(hounds.clone().add(V(0, 0, i ? 0.25 : -0.25)), dy, 0.25, 0.03, L1 ? 6 : 12, 5), null, [1, 0, 0, 0], { ao: false });
      b.add(M.wood, lathe([[0.001, -0.06], [0.11, -0.05], [0.13, 0], [0.11, 0.05], [0.001, 0.06]], 8), new THREE.Matrix4().compose(dy, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), hounds.clone().sub(dy).normalize()), V(1, 1, 1)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), [1, 0, 0, 0]);
      b.add(M.rope, ropeGeo(dy, f.clone().add(V(0, 0.05, 0)), 0.02, 0.022, 4, 4), null, [1, 0, 0, 0], { ao: false });
      b.add(M.wood, chamferBox(0.5, 0.25, 0.25, 0.03), mat(f.x, 0.05, f.z, R.r(0, 3)), [1, 0.5, 1, 0]);
    } else {
      const mid = hounds.clone().lerp(f, 0.55).setY(0.04); const pts = [hounds.clone(), hounds.clone().lerp(mid, 0.5).add(V(0, -1.5, 0)), mid, mid.clone().add(V(1.2, 0, 0.8)), mid.clone().add(V(1.0, 0, 1.9))];
      b.add(M.rope, tube(spline3(pts), 0.03, 5, { seg: L1 ? 10 : 24 }), null, [1, 0, 0, 0], { ao: false });
    }
  });
  // ---------------------------------------------------------------- the hull: ribs breaking the sand, a keelson, salvage
  const ribSec = ring(L1 ? 4 : 8, 0.17, 0.23, 5);
  for (let k = 0; k < 6; k++) {
    const z = -3.6 + k * 1.15; const tall = 1.4 + Math.sin(k * 1.7 + seed) * 0.6 - k * 0.08;
    for (const s of [-1, 1]) {
      if ((k + (s > 0 ? 1 : 0)) % 3 === 2) continue;
      const pts: THREE.Vector3[] = []; for (let i = 0; i <= 6; i++) { const t = i / 6; const a = t * 1.25; pts.push(V(s * (2.7 * Math.sin(a) + 0.3), -0.6 + (tall + 0.6) * Math.sin(t * Math.PI / 2) - 0.2 * t * t, z + 0.1 * Math.sin(t * 3))); }
      const g = loft(pts, ribSec, { seg: L1 ? 5 : 10, capEnd: true, up: V(0, 0, 1), scale: (t) => 1 - 0.3 * t, disp: (t, u, p) => (noise3(p.x * 3, p.y * 3, p.z * 3, seed) - 0.5) * 0.04 });
      b.add(M.rib, g, null, [1, 0.8, 1, 0]);
    }
  }
  b.add(M.rib, chamferBox(0.36, 0.34, 7.6, 0.05), mat(0.2, 0.02, -0.6, 0.02, 0.02, 0.05), [1, 0.8, 1, 0]);
  // a few strakes of hull planking still nailed to the port frames
  for (let k = 0; k < 5; k++) for (const t of [0.3, 0.46, 0.62, 0.78]) {
    if (noise3(k * 1.7, t * 9, seed + 2) < 0.4) continue;
    const z = -3.6 + k * 1.15 + 0.575; const tall = 1.4 + Math.sin(k * 1.7 + seed) * 0.6 - k * 0.08; const a = t * 1.25;
    const x = -(2.7 * Math.sin(a) + 0.3) - 0.2, y = -0.6 + (tall + 0.6) * Math.sin(t * Math.PI / 2) - 0.2 * t * t;
    if (y < -0.1) continue;
    b.add(M.plank, chamferBox(0.07, 0.3, 1.2 + (noise3(k, t, seed) - 0.5) * 0.3, 0.015), mat(x, y, z, 0, (noise3(k, t * 3, seed) - 0.5) * 0.12, -a * 0.9), [1, 0.8, 1, 0]);
  }
  if (!L1) {
    b.add(M.rope, ropeCoilGeo(0.38, 4, 0.03), mat(1.6, 0.02, 3.3, 1.1), [1, 0, 0, 0], { ao: false });
    b.model('barrel', mat(-1.9, -0.18, 2.6, 0.6, 1.25, 0.2));
    b.model('crate', mat(3.4, -0.05, -1.4, 0.9, 0, 0.12));
    b.model('anchor', mat(-3.6, 0.1, -0.6, 1.4, 0.2, Math.PI / 2 - 0.25, 1.4));
  }
  // ---------------------------------------------------------------- gameplay data
  I.size = [12, 10]; I.h = H + 0.8;
  I.colliders.push({ type: 'circle', x: 0, z: 0, r: 0.5, h: H }, { type: 'box', x: yardC.x, z: yardC.z, w: yLen, d: 0.5, h: 3, rot: -Math.atan2(yd.z, yd.x) });
  b.point('top', ...at(H).toArray() as [number, number, number]).point('yard', yB.x, yB.y + 0.3, yB.z).point('sail', yardC.x, 1.0, yardC.z + 2.6).point('spawn', 2, 0, 6).point('loot', 1.6, 0, 3.3);
}

function spline3(pts: THREE.Vector3[]) { return new THREE.CatmullRomCurve3(pts, false, 'centripetal').getSpacedPoints(Math.max(8, pts.length * 6)); }
