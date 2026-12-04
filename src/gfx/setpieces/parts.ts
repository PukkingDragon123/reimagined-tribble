// SETPIECES shared parts: masonry (voussoir arches, quoined jambs, sills), plank doors with iron straps, ropes that
// sag (catenary), rope coils, railings, plank decks. Every part is real geometry (bevelled blocks, extruded profiles,
// swept tubes) written into a Build in the piece's local space through a matrix.
import * as THREE from 'three';
import type { Build } from './core';
import { chamferBox, extrude, tube, lathe, mat, spline, uvXform, type Mask } from './geo';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
type MaskArg = Mask | ((p: THREE.Vector3, n: THREE.Vector3) => Mask);

/** annular sector outline (angles a0..a1, radii r0..r1) around (0, cy) */
function sector(a0: number, a1: number, r0: number, r1: number, cy: number, n = 6) {
  const s = new THREE.Shape();
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); const p = [Math.cos(a) * r0, cy + Math.sin(a) * r0]; if (i) s.lineTo(p[0], p[1]); else s.moveTo(p[0], p[1]); }
  for (let i = n; i >= 0; i--) { const a = a0 + (a1 - a0) * (i / n); s.lineTo(Math.cos(a) * r1, cy + Math.sin(a) * r1); }
  s.closePath(); return s;
}

export interface OpeningOpts {
  /** clear width / height of the opening (height to the top of the arch) */ w: number; h: number;
  /** round arch (semicircle) on top, else flat lintel */ arch?: boolean;
  /** stone frame width, how far it stands proud (front, +z) and its depth into the wall */
  frame?: number; proud?: number; depth?: number;
  /** voussoir count (arch) */ n?: number;
  sill?: boolean; threshold?: boolean; mask?: MaskArg;
}
/** Dressed-stone surround (quoined jambs + voussoir arch with keystone, or lintel + sill) in local opening space:
 *  x across, y up from the opening's bottom, front face at z = proud, reveal running back to z = proud - depth. */
export function stoneSurround(b: Build, stone: THREE.Material, o: OpeningOpts, m: THREE.Matrix4) {
  const f = o.frame ?? 0.3, pr = o.proud ?? 0.08, dp = o.depth ?? 0.6, hw = o.w / 2; const R = b.rand; const gap = 0.012;
  const springY = o.arch ? o.h - hw : o.h;
  const zc = pr - dp / 2;
  const blk = (w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rz = 0) =>
    b.add(stone, chamferBox(w, h, d, Math.min(0.025, w * 0.12, h * 0.12)), m.clone().multiply(mat(x, y, z, ry, 0, rz)), o.mask);
  // jambs: alternating long / short stones (quoins)
  for (const side of [-1, 1]) {
    let y = o.threshold ? 0.1 : 0; let k = side > 0 ? 1 : 0;
    while (y < springY - 0.12) {
      const h = Math.min(springY - y, R.r(0.34, 0.5)); const long = k++ % 2 === 0; const w = long ? f * 1.35 : f;
      blk(w - gap, h - gap, dp + (long ? 0.04 : 0), side * (hw + w / 2), y + h / 2, zc + R.r(-0.01, 0.01), R.r(-0.02, 0.02));
      y += h;
    }
  }
  if (o.arch) { // voussoirs
    const n = o.n ?? 9; const r0 = hw, r1 = hw + f * 1.15;
    for (let i = 0; i < n; i++) {
      const a0 = Math.PI - (i / n) * Math.PI, a1 = Math.PI - ((i + 1) / n) * Math.PI; const key = i === (n >> 1);
      const g = extrude(sector(a1 + 0.006, a0 - 0.006, r0, key ? r1 + 0.1 : r1, 0, 4), dp - 0.03 + (key ? 0.06 : 0), 0.018, { curveSegments: 4, bevelSegments: 1 });
      uvXform(g, {}); b.add(stone, g, m.clone().multiply(mat(0, springY, zc + (key ? 0.03 : 0))), o.mask);
    }
  } else { // lintel (with a slight camber) and sill
    blk(o.w + f * 2.4, f * 0.9, dp + 0.04, 0, o.h + f * 0.45, zc + 0.02);
  }
  if (o.sill) blk(o.w + f * 0.9, 0.09, dp + 0.14, 0, -0.045, zc + 0.07);
  if (o.threshold) blk(o.w + 0.1, 0.1, dp, 0, 0.05, zc);
  return springY;
}

/** The outline of an opening (for doors/windows/glass): rectangle with optional round arch on top. */
export function openingShape(w: number, h: number, arch: boolean, inset = 0, segs = 12) {
  const hw = w / 2 - inset; const s = new THREE.Shape(); s.moveTo(-hw, inset); s.lineTo(hw, inset);
  if (arch) { const sy = h - w / 2; s.lineTo(hw, sy); for (let i = 1; i <= segs; i++) { const a = (i / segs) * Math.PI; s.lineTo(Math.cos(a) * hw, sy + Math.sin(a) * hw); } }
  else { s.lineTo(hw, h - inset); s.lineTo(-hw, h - inset); }
  s.closePath(); return s;
}

/** Plank door (vertical planks, two ledges, iron strap hinges, ring pull) in opening space (front face at z = 0). */
export function plankDoor(b: Build, wood: THREE.Material, iron: THREE.Material, o: { w: number; h: number; arch?: boolean; planks?: number; t?: number; hinge?: -1 | 1 }, m: THREE.Matrix4) {
  const n = o.planks ?? Math.max(3, Math.round(o.w / 0.17)); const t = o.t ?? 0.07; const hw = o.w / 2; const R = b.rand;
  const sy = o.arch ? o.h - hw : o.h;
  const topAt = (x: number) => (o.arch ? sy + Math.sqrt(Math.max(0, hw * hw - x * x)) : o.h);
  for (let i = 0; i < n; i++) {
    const x0 = -hw + (o.w / n) * i + 0.004, x1 = -hw + (o.w / n) * (i + 1) - 0.004;
    const s = new THREE.Shape(); s.moveTo(x0, 0); s.lineTo(x1, 0);
    const steps = o.arch ? 5 : 1; for (let k = 0; k <= steps; k++) { const x = x1 + (x0 - x1) * (k / steps); s.lineTo(x, topAt(x) - 0.004); }
    s.closePath();
    const g = extrude(s, t, 0.006, { bevelSegments: 1 }); uvXform(g, { swap: true, ou: R.r(0, 3), ov: R.r(0, 3) });
    b.add(wood, g, m.clone().multiply(mat(0, 0, -t / 2 + R.r(-0.006, 0.006))), [1, 0.3, 0, 0]);
  }
  // ledges behind are hidden; iron straps in front
  for (const y of [0.32, sy - 0.32]) {
    const s = new THREE.Shape(); const side = o.hinge ?? -1; const L = o.w * 0.82;
    s.moveTo(0, -0.035); s.lineTo(L - 0.06, -0.03); s.quadraticCurveTo(L, -0.06, L + 0.03, 0); s.quadraticCurveTo(L, 0.06, L - 0.06, 0.03); s.lineTo(0, 0.035); s.closePath();
    const g = extrude(s, 0.012, 0.004, { curveSegments: 4, bevelSegments: 1 });
    b.add(iron, g, m.clone().multiply(mat(side * hw, y, 0.012, side > 0 ? Math.PI : 0)), [1, 0, 0, 0], { ao: false });
    // hinge knuckle
    b.add(iron, tube([V(0, -0.06, 0), V(0, 0.06, 0)], 0.022, 6), m.clone().multiply(mat(side * (hw - 0.02), y, 0.02)), [1, 0, 0, 0], { ao: false });
  }
  // ring pull + escutcheon
  const hx = -(o.hinge ?? -1) * (hw - 0.17);
  b.add(iron, lathe([[0, 0], [0.05, 0], [0.05, 0.012], [0.02, 0.02], [0, 0.03]], 8), m.clone().multiply(mat(hx, sy * 0.52, 0.0, 0, Math.PI / 2)), [1, 0, 0, 0], { ao: false });
  const ringPts: THREE.Vector3[] = []; for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI * 2; ringPts.push(V(Math.sin(a) * 0.055, -0.055 - Math.cos(a) * 0.055, 0.035)); }
  b.add(iron, tube(ringPts, 0.008, 5), m.clone().multiply(mat(hx, sy * 0.52, 0)), [1, 0, 0, 0], { ao: false });
}

/** A rope hanging between a and b with sag (m) - catenary-ish (parabola) swept tube. */
export function ropeGeo(a: THREE.Vector3, c: THREE.Vector3, sag: number, r = 0.025, seg = 12, radial = 5) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= seg; i++) { const t = i / seg; const p = a.clone().lerp(c, t); p.y -= sag * 4 * t * (1 - t); pts.push(p); }
  return tube(pts, r, radial);
}
/** Coil of rope lying on a surface (centre at origin, y up) */
export function ropeCoilGeo(r = 0.32, turns = 4, rr = 0.028, lod1 = false) {
  const pts: THREE.Vector3[] = []; const n = Math.round(turns * (lod1 ? 10 : 18));
  for (let i = 0; i <= n; i++) {
    const t = i / n; const a = t * turns * Math.PI * 2; const rad = r * (0.55 + 0.45 * ((i / n) * turns % 1 < 0.5 ? t : t)) ; const k = Math.floor(t * turns);
    const rk = r - k * rr * 1.9 + Math.sin(a * 3.1) * 0.006;
    pts.push(V(Math.sin(a) * Math.max(rr * 2, rk), rr + (k % 2) * rr * 1.4 + Math.sin(a * 2) * 0.004, Math.cos(a) * Math.max(rr * 2, rk))); void rad;
  }
  // tail running off
  const last = pts[pts.length - 1]; pts.push(last.clone().add(V(0.25, -0.0, 0.1)), last.clone().add(V(0.55, -rr * 0.6, 0.12)));
  return tube(pts, rr, lod1 ? 4 : 6);
}

/** A curved path's points (spline through control points) */
export function path(pts: THREE.Vector3[], n: number) { return spline(pts, n); }
