// Ambient island life: gull flocks wheeling over cliffs and harbours. Three instanced meshes per flock (bodies, left
// wings, right wings: 3 draw calls), wings hinged at the shoulder and flapped in bursts between long glides, banked
// into the turn. Modelled gull: lofted body with a white belly / grey mantle, yellow bill; tapered two-panel wings,
// grey above with black primaries. Updated from the island's tick (userData.tick), no per-frame allocations.
import * as THREE from 'three';
import type { IslandBuilder } from './builder';

const TAU = Math.PI * 2;
let GEO: { body: THREE.BufferGeometry; wingL: THREE.BufferGeometry; wingR: THREE.BufferGeometry } | null = null;
let MAT: THREE.MeshStandardMaterial | null = null;

function gullGeos() {
  if (GEO) return GEO;
  // body: rings along z (tail -> bill), elliptic sections; vertex colour: white below, pale grey mantle
  const rings: [number, number, number, number][] = [[-0.34, 0.004, 0.012, 0.0], [-0.26, 0.03, 0.022, 0.0], [-0.14, 0.055, 0.05, 0.0], [0.0, 0.065, 0.068, 0.0], [0.11, 0.055, 0.06, 0.01], [0.17, 0.038, 0.045, 0.035], [0.215, 0.042, 0.045, 0.05], [0.26, 0.03, 0.032, 0.05], [0.285, 0.012, 0.012, 0.045]];
  const seg = 7; const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const white = [0.92, 0.92, 0.9], grey = [0.62, 0.65, 0.7], bill = [0.86, 0.68, 0.18];
  rings.forEach(([z, rx, ry, dy]) => {
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * TAU; const x = Math.sin(a) * rx, y = Math.cos(a) * ry + dy;
      pos.push(x, y, z); const top = Math.cos(a) > 0.35 && z < 0.16; const c = top ? grey : white; col.push(c[0], c[1], c[2]);
    }
  });
  for (let r = 0; r < rings.length - 1; r++) for (let s = 0; s < seg; s++) { const a = r * seg + s, b = r * seg + ((s + 1) % seg), c = a + seg, d = b + seg; idx.push(a, c, b, b, c, d); }
  // bill: a small cone from the face
  const b0 = pos.length / 3; pos.push(0, 0.047, 0.28, 0.009, 0.04, 0.285, -0.009, 0.04, 0.285, 0, 0.033, 0.285, 0, 0.038, 0.35);
  for (let i = 0; i < 5; i++) col.push(bill[0], bill[1], bill[2]);
  idx.push(b0, b0 + 1, b0 + 4, b0 + 1, b0 + 3, b0 + 4, b0 + 3, b0 + 2, b0 + 4, b0 + 2, b0, b0 + 4);
  const body = new THREE.BufferGeometry(); body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); body.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); body.setIndex(idx); body.computeVertexNormals();
  // wing (right, +x): leading edge from the shoulder out and slightly back, trailing edge swept; 2 panels, tip black
  const wing = (side: 1 | -1) => {
    const lead: [number, number, number][] = [[0.0, 0.0, 0.06], [0.22, 0.03, 0.07], [0.42, 0.02, 0.02], [0.6, -0.01, -0.08]];
    const trail: [number, number, number][] = [[0.0, 0.0, -0.1], [0.22, 0.02, -0.12], [0.42, 0.01, -0.1], [0.6, -0.01, -0.1]];
    const P: number[] = [], C: number[] = [], I: number[] = [];
    const tip = [0.12, 0.12, 0.13], top = [0.66, 0.69, 0.74];
    for (let i = 0; i < lead.length; i++) {
      for (const p of [lead[i], trail[i]]) { P.push(p[0] * side, p[1], p[2]); const c = i >= 2 && (i === 3 || p === trail[i]) ? tip : top; C.push(c[0], c[1], c[2]); }
    }
    for (let i = 0; i < lead.length - 1; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; if (side > 0) I.push(a, b, c, c, b, d); else I.push(a, c, b, c, d, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
  };
  GEO = { body, wingL: wing(-1), wingR: wing(1) };
  return GEO;
}
function gullMat() {
  if (!MAT) MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide });
  return MAT;
}

/** A flock of n gulls wheeling round (x, z) at about height y (island space). Adds itself to the island's extras. */
export function gullFlock(B: IslandBuilder, o: { x: number; z: number; y?: number; r?: number; n?: number; seed?: number }) {
  if (B.dry || B.far) return null;
  const n = o.n ?? 7, R = o.r ?? 26, Y = o.y ?? 22; let seed = (o.seed ?? 1) * 9301 + 49297;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const G = gullGeos(), M = gullMat();
  const g = new THREE.Group(); g.name = 'gulls';
  const body = new THREE.InstancedMesh(G.body, M, n), wl = new THREE.InstancedMesh(G.wingL, M, n), wr = new THREE.InstancedMesh(G.wingR, M, n);
  for (const m of [body, wl, wr]) { m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(m); }
  const birds = Array.from({ length: n }, () => ({ r: R * (0.45 + rnd() * 0.7), y: Y + (rnd() - 0.5) * 10, w: (0.16 + rnd() * 0.14) * (rnd() < 0.7 ? 1 : -1), ph: rnd() * TAU, fl: rnd() * TAU, s: 0.85 + rnd() * 0.35, ox: (rnd() - 0.5) * R * 0.5, oz: (rnd() - 0.5) * R * 0.5 }));
  const m = new THREE.Matrix4(), mw = new THREE.Matrix4(), hinge = new THREE.Matrix4(), rot = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p = new THREE.Vector3(), sc = new THREE.Vector3();
  let t = 0;
  const tick = (dt: number) => {
    t += dt;
    for (let i = 0; i < n; i++) {
      const b = birds[i]; const a = b.ph + b.w * t; const dir = Math.sign(b.w);
      p.set(o.x + b.ox + Math.cos(a) * b.r, b.y + Math.sin(t * 0.37 + b.ph) * 1.6, o.z + b.oz + Math.sin(a) * b.r);
      const vx = -Math.sin(a) * dir, vz = Math.cos(a) * dir;
      // flap in bursts (climbing), glide between; bank into the turn
      const burst = Math.max(0, Math.sin(t * 0.45 + b.fl)); const flap = burst > 0.35 ? Math.sin(t * 11 + b.fl * 3) * 0.75 : 0.12 + Math.sin(t * 1.3 + b.fl) * 0.05;
      e.set(-Math.cos(t * 0.37 + b.ph) * 0.12, Math.atan2(vx, vz), -dir * 0.38); q.setFromEuler(e); sc.setScalar(b.s);
      m.compose(p, q, sc); body.setMatrixAt(i, m);
      for (const side of [-1, 1]) {
        hinge.makeTranslation(side * 0.045, 0.035, 0.01); rot.makeRotationZ(side * flap);
        mw.multiplyMatrices(m, hinge).multiply(rot); (side < 0 ? wl : wr).setMatrixAt(i, mw);
      }
    }
    body.instanceMatrix.needsUpdate = true; wl.instanceMatrix.needsUpdate = true; wr.instanceMatrix.needsUpdate = true;
  };
  tick(0.016); g.userData.tick = tick;
  B.extras.add(g);
  return g;
}
