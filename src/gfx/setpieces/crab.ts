// CRAB (Clawhold): the brawling arena inside the carapace of a dead giant crab. The shell: a ribbed, tuberculate
// dome (lobes, radial ribs, growth lines, tubercles) of real thickness, its crown broken away in a jagged crack and its
// front stove in to make the gate; sun-bleached chitin over red (photo pitted stone tinted, bleached patches
// revealed), barnacles and crust round the foot, spines along the flanks (some snapped). Inside: a packed-sand floor,
// a roped fighting pit, four tiers of lashed timber stands with a rail, banner poles flying Clawhold's rust-and-bone
// colours, fire pits. The gate is two giant claws leaning together over the breach.
// Also the crab's parts as pieces: crab_claw (upright monument / gatepost, o.lying) and crab_leg (jointed leg debris).
// Local space: ground y = 0, the gate faces +Z.
//   setpiece('crab_shell_arena')   setpiece('crab_claw', { open: 0.4 })   setpiece('crab_leg', { seed: 3 })
import * as THREE from 'three';
import type { Build } from './core';
import { surface, lathe, chamferBox, loft, ring, sdfMesh, sd, smin, mat, noise3, fbm3, smooth01, type SDF, type Mask } from './geo';
import { spMat } from './mats';
import { ropeGeo } from './parts';
import { banner, fortMats, clothCol } from './fort';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function crabMats() {
  const shell = (tint: string, gain: number) => spMat({
    set: 'pitted', tri: true, m: 3.4, tint, gain, normal: 1.35, rough: 0.9, macro: 0.4, macroScale: 0.05,
    under: { set: 'bone', m: 3.0, reveal: 0.3, sharp: 0.22, scale: 0.09, tint: '#f1e9da', through: 0.15 },
    moss: { amt: 0.32, up: 0.72, cavity: 0.85, tint: '#7c8452', scale: 0.4 },
    crust: { amt: 1, y0: -5, y1: 2.2, patch: 0.9, m: 1.3 }, wet: { y: 0.25, h: 0.8, amt: 0.7 }, salt: 0.35, stain: 0.55, streakScale: 0.55,
  });
  return {
    shell: shell('#e0907a', 1.0), shellIn: shell('#c88472', 0.92),
    barnacle: spMat({ set: 'crust', tri: true, m: 0.7, tint: '#e6dccb', gain: 1.1, macro: 0.2 }),
    floor: spMat({ set: 'sand', tri: true, m: 2.8, tint: '#d8c09a', gain: 1.25, macro: 0.45, macroScale: 0.12, moss: { amt: 0.12, up: 0.9, tint: '#8a8456', scale: 0.3, cavity: 0 } }),
    wood: spMat({ set: 'beam', m: 1.2, tint: '#a0927e', macro: 0.3, stain: 0.3, moss: { amt: 0.15, up: 0.85, tint: '#8a915e' } }),
    plank: spMat({ set: 'planks', m: 1.8, tint: '#c2b49c', macro: 0.3, macroScale: 0.4 }),
    rope: spMat({ set: 'rope', m: 0.32, tint: '#cdb98f' }),
  };
}
type CrabMats = ReturnType<typeof crabMats>;

// ------------------------------------------------------------------------------------------------ the carapace
interface Shell { A: number; B: number; H: number; t: number; seed: number }
const Rell = (A: number, B: number, th: number) => 1 / Math.sqrt((Math.sin(th) / A) ** 2 + (Math.cos(th) / B) ** 2);
/** elevation (rad) of the broken crown edge at azimuth th (0 = front/+Z): jagged crack, high back, the gate breach */
function crackPhi(S: Shell, th: number) {
  const f = Math.abs(wrapPi(th));
  let c = 0.54 + (fbm3(Math.cos(th) * 1.3, Math.sin(th) * 1.3, S.seed, 3) - 0.5) * 0.34 + (noise3(th * 7, 1, S.seed) - 0.5) * 0.1;
  c += Math.abs(Math.sin(th * 19 + noise3(th * 3, 2, S.seed) * 5)) * 0.035 + 0.13 * smooth01(1.1, 2.7, f);
  const breach = smooth01(0.2, 0.5, f + (noise3(th * 11, 3, S.seed) - 0.5) * 0.08);
  return Math.max(0, c * breach) * (Math.PI / 2);
}
/** shell surface point (outer or inner skin) at azimuth th, elevation phi; detail = sculpted relief */
function shellPoint(S: Shell, th: number, phi: number, inner: boolean, out: THREE.Vector3, skirt = false) {
  const A = S.A - (inner ? S.t : 0), B = S.B - (inner ? S.t : 0), H = S.H - (inner ? S.t : 0);
  const R = Rell(A, B, th); const c = Math.pow(Math.max(0, Math.cos(phi)), 0.72); const y = H * Math.pow(Math.max(0, Math.sin(phi)), 1.05);
  const dx = Math.sin(th), dz = Math.cos(th);
  out.set(dx * R * c, y, dz * R * c);
  const n = V(out.x / (A * A), y / (H * H), out.z / (B * B)).normalize();
  let d: number;
  if (!inner) {
    const lobes = 0.32 * Math.cos(th * 7 + 0.4) * (0.35 + 0.65 * Math.sin(phi + 0.2));
    const ribs = 0.3 * Math.pow(Math.abs(Math.cos(th * 9 + (noise3(phi * 2, th, S.seed) - 0.5) * 1.4)), 10) * (1 - 0.6 * phi);
    const growth = 0.045 * Math.sin(phi * 46 + noise3(th * 4, phi * 3, S.seed) * 3);
    const tub = 0.32 * smooth01(0.6, 0.84, noise3(out.x * 0.42, y * 0.42, out.z * 0.42, S.seed + 2)) + 0.12 * smooth01(0.62, 0.86, noise3(out.x * 1.3, y * 1.3, out.z * 1.3, S.seed + 5));
    const swell = 0.55 * (fbm3(out.x * 0.06, y * 0.06, out.z * 0.06, 3, S.seed) - 0.5);
    d = lobes + ribs + growth + tub + swell;
  } else d = 0.18 * (fbm3(out.x * 0.15, y * 0.15, out.z * 0.15, 2, S.seed + 9) - 0.5) + 0.04 * Math.sin(phi * 30);
  // chipped near the broken edge
  const e = crackPhi(S, th) - phi; if (e < 0.08) d -= (0.08 - e) * 2.2 * noise3(th * 30, phi * 30, S.seed + 4);
  out.addScaledVector(n, d);
  if (skirt) out.y = -0.8;
  return out;
}
function shellGeos(S: Shell, nu: number, nv: number) {
  const thU = (u: number) => u * Math.PI * 2;
  const skip = (u0: number, _v0: number, u1: number) => crackPhi(S, thU(u0)) < 0.025 || crackPhi(S, thU(u1)) < 0.025;
  const skin = (inner: boolean) => surface(nu, nv + 1, (u, v, out) => {
    const j = Math.round(v * (nv + 1)); const th = thU(u); const pc = crackPhi(S, th);
    if (j === 0) shellPoint(S, th, 0, inner, out, true); else shellPoint(S, th, pc * ((j - 1) / nv), inner, out);
  }, { wrapU: true, flip: inner, skip });
  const rim = surface(nu, 2, (u, v, out) => {
    const th = thU(u); const pc = crackPhi(S, th);
    const o = shellPoint(S, th, pc, false, V()), i = shellPoint(S, th, pc, true, V());
    if (v < 0.25) out.copy(o); else if (v > 0.75) out.copy(i);
    else out.copy(o).lerp(i, 0.5 + (noise3(th * 13, 5, S.seed) - 0.5) * 0.4).add(V(0, 0.1 + noise3(th * 21, 7, S.seed) * 0.28, 0));
  }, { wrapU: true, skip });
  return { outer: skin(false), inner: skin(true), rim };
}
/** outward normal of the outer skin (finite differences) */
function shellNormal(S: Shell, th: number, phi: number) {
  const p = shellPoint(S, th, phi, false, V()); const a = shellPoint(S, th + 0.004, phi, false, V()).sub(p); const b = shellPoint(S, th, phi + 0.004, false, V()).sub(p);
  return { p, n: a.cross(b).normalize() };
}
const along = (p: THREE.Vector3, n: THREE.Vector3, s = 1, spin = 0) => {
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), n.clone().normalize());
  if (spin) q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), spin));
  return new THREE.Matrix4().compose(p, q, V(s, s, s));
};
const spineGeo = (lod1: boolean) => lathe([[0.001, -0.3], [0.34, -0.3], [0.3, 0.05], [0.22, 0.5], [0.13, 1.05], [0.06, 1.55], [0.001, 1.85]], lod1 ? 5 : 8);
const brokenSpineGeo = (lod1: boolean) => lathe([[0.001, -0.3], [0.34, -0.3], [0.3, 0.05], [0.24, 0.42], [0.2, 0.6], [0.001, 0.66]], lod1 ? 5 : 8);
const barnacleGeo = (r: number, h: number) => lathe([[0.001, -0.06], [r, -0.06], [r * 0.95, h * 0.12], [r * 0.7, h * 0.62], [r * 0.46, h], [r * 0.3, h * 0.9], [r * 0.24, h * 0.55], [0.001, h * 0.5]], 7);

// ------------------------------------------------------------------------------------------------ claw (SDF)
/** a crab chela grown along +Y from the wrist (origin): bulky palm, fixed finger (+Z) and dactyl (-Z) with teeth,
 *  laterally compressed; open = dactyl gape 0..1 */
function clawField(open: number, seed: number): SDF {
  const caps: SDF[] = [];
  const chain = (pts: number[][], r: number[]) => { for (let i = 0; i < pts.length - 1; i++) caps.push(sd.capsule(pts[i][0], pts[i][1], pts[i][2], pts[i + 1][0], pts[i + 1][1], pts[i + 1][2], r[i], r[i + 1])); };
  // fixed finger (pollex) and its teeth
  const fixed = [[0, 3.2, 0.55], [0, 4.5, 0.8], [0, 5.7, 0.6], [0, 6.6, 0.12]];
  chain(fixed, [0.66, 0.5, 0.32, 0.06]);
  // dactyl hinged at the palm's top back, gape rotates it about X
  const hy = 3.3, hz = -0.55, ga = -0.12 - open * 0.45;
  const rot = (p: number[]) => { const y = p[1] - hy, z = p[2] - hz; return [p[0], hy + y * Math.cos(ga) - z * Math.sin(ga), hz + y * Math.sin(ga) + z * Math.cos(ga)]; };
  const dact = [[0, 3.3, -0.55], [0, 4.6, -0.9], [0, 5.8, -0.75], [0, 6.75, -0.18]].map(rot);
  chain(dact, [0.64, 0.47, 0.3, 0.06]);
  const teeth: SDF[] = [];
  for (let i = 0; i < 7; i++) {
    const t = 0.15 + i * 0.11; const a = fixed[1], b = fixed[2];
    const p = [0, a[1] + (b[1] - a[1]) * t * 1.4, a[2] + (b[2] - a[2]) * t - 0.42 + t * 0.12]; teeth.push(sd.sphere(p[0], p[1], p[2], 0.15 - i * 0.008));
    const d = rot([0, 4.2 + i * 0.3, -0.35 - i * 0.02 + 0.05]); teeth.push(sd.sphere(d[0], d[1], d[2], 0.13 - i * 0.008));
  }
  const palm = sd.ellipsoid(0, 1.75, -0.05, 1.0, 2.05, 1.32);
  const palm2 = sd.capsule(0, 0.3, 0, 0, 3.1, 0, 0.98, 1.05);
  const wrist = sd.ellipsoid(0, -0.55, -0.1, 0.72, 0.85, 0.78);
  const arm = sd.capsule(0, -0.9, 0, 0, -3.4, -0.7, 0.66, 0.56);
  return (x0, y, z) => {
    const x = x0 / 0.74;
    let d = smin(palm(x, y, z), palm2(x, y, z), 0.5);
    d = smin(d, wrist(x, y, z), 0.35); d = smin(d, arm(x, y, z), 0.3);
    for (const c of caps) d = smin(d, c(x, y, z), 0.28);
    for (const t of teeth) d = smin(d, t(x, y, z), 0.06);
    // tubercles + granular relief, a keel ridge along the palm top
    d -= 0.07 * smooth01(0.55, 0.85, noise3(x * 2.4, y * 2.4, z * 2.4, seed)) + 0.03 * (noise3(x * 6, y * 6, z * 6, seed + 1) - 0.5);
    d -= 0.06 * Math.max(0, 1 - Math.abs(z - 1.0) * 3) * smooth01(0.3, 1.0, y) * smooth01(3.6, 2.6, y);
    return d * 0.74;
  };
}
function addClaw(b: Build, mt: THREE.Material, m: THREE.Matrix4, open: number, seed: number, mask: Mask = [1, 0.7, 1, 0.15]) {
  const cell = b.lod1 ? 0.3 : 0.15;
  const g = sdfMesh(clawField(open, seed), V(-1.3, -3.6, -2.4), V(1.3, 7.2, 1.9), cell, { smooth: 2 });
  b.add(mt, g, m, mask);
}

// ------------------------------------------------------------------------------------------------ leg (loft)
/** a jointed walking leg lying along +X from the body socket (origin): merus, carpus, propodus, pointed dactyl */
function addLeg(b: Build, M: CrabMats, m: THREE.Matrix4, seed: number, len = 11) {
  const L1 = b.lod1; const s = len / 11;
  const k = (x: number, y: number, z: number) => V(x * s, y * s, z * s);
  const segs: { a: THREE.Vector3; b: THREE.Vector3; r0: number; r1: number }[] = [
    { a: k(0, 0.75, 0), b: k(4.4, 1.15, 0.3), r0: 0.62, r1: 0.55 },          // merus
    { a: k(4.4, 1.15, 0.3), b: k(5.9, 0.95, 0.9), r0: 0.5, r1: 0.44 },       // carpus
    { a: k(5.9, 0.95, 0.9), b: k(8.6, 0.55, 1.5), r0: 0.42, r1: 0.33 },      // propodus
    { a: k(8.6, 0.55, 1.5), b: k(11, 0.12, 2.6), r0: 0.3, r1: 0.02 },        // dactyl
  ];
  const sec = ring(L1 ? 8 : 14, 0.78, 1.0, 2.4);
  segs.forEach((g, i) => {
    const mid = g.a.clone().lerp(g.b, 0.5).add(V(0, 0.18 * s * (i === 3 ? 0.3 : 1), 0));
    const geo = loft([g.a, mid, g.b], sec, {
      seg: L1 ? 6 : 14, up: V(0, 1, 0), capStart: true, capEnd: i < 3,
      scale: (t) => { const r = (g.r0 + (g.r1 - g.r0) * t) * s * (1 + 0.12 * Math.sin(t * Math.PI)); return [r, r * 1.05]; },
      disp: (t, u, p) => 0.04 * s * Math.cos(u * Math.PI * 2 * 3) + 0.05 * s * smooth01(0.6, 0.85, noise3(p.x * 2, p.y * 2, p.z * 2, seed + i)),
    });
    b.add(M.shell, geo, m, [1, 0.5, 1, 0.2]);
    // joint knuckle
    if (i < 3) b.add(M.shell, lathe([[0.001, -0.62], [0.42, -0.5], [0.6, 0], [0.42, 0.5], [0.001, 0.62]].map(([r, y]) => [r * g.r1 * s * 1.9, y * g.r1 * s * 1.6]), L1 ? 7 : 12), m.clone().multiply(new THREE.Matrix4().makeTranslation(g.b.x, g.b.y, g.b.z)).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)), [1, 0.5, 1, 0.2]);
    // spines along the top edge
    if (!L1 && i < 3) for (let t = 0.2; t < 0.9; t += 0.18) {
      const p = g.a.clone().lerp(g.b, t).add(V(0, (g.r0 + (g.r1 - g.r0) * t) * s * 0.95 + 0.18 * s * Math.sin(t * Math.PI), 0));
      b.add(M.shell, spineGeo(true), m.clone().multiply(along(p, V(0.35, 1, 0.1), 0.32 * s)), [1, 0.5, 1, 0.2]);
    }
  });
}

// ------------------------------------------------------------------------------------------------ arena
export function crabArena(b: Build) {
  const o = b.o; const M = crabMats(); const FM = fortMats(); const I = b.info; const L1 = b.lod1; const R = b.rand;
  const S: Shell = { A: 21, B: 16.5, H: 12.5, t: 0.9, seed: (o.seed as number) ?? 1 };
  const G = shellGeos(S, L1 ? 64 : 132, L1 ? 10 : 22);
  b.add(M.shell, G.outer, null, [1, 1, 1, 0]); b.add(M.shellIn, G.inner, null, [1, 0.6, 0.6, 0]); b.add(M.shell, G.rim, null, [1, 1, 0.5, 0.6]);
  // spines on the flanks (a few snapped), barnacle clusters round the foot
  for (let i = 0; i < 26; i++) {
    const th = (i / 26) * Math.PI * 2 + R.r(-0.05, 0.05); if (Math.abs(wrapPi(th)) < 0.55) continue;
    for (const ph of [0.3, 0.55]) {
      if (ph > crackPhi(S, th) - 0.08) continue;
      const { p, n } = shellNormal(S, th, ph + R.r(-0.03, 0.03)); n.y += 0.45;
      const broken = R.r(0, 1) < 0.3;
      b.add(M.shell, broken ? brokenSpineGeo(L1) : spineGeo(L1), along(p, n, (ph < 0.4 ? 1.15 : 0.85) * R.r(0.85, 1.2), R.r(0, 6)), [1, 0.6, 0.6, 0.35]);
    }
  }
  if (!L1) {
    const bg = [barnacleGeo(0.16, 0.2), barnacleGeo(0.24, 0.26), barnacleGeo(0.11, 0.15)];
    for (let c = 0; c < 24; c++) {
      const th = R.r(0, Math.PI * 2); if (crackPhi(S, th) < 0.2) continue; const ph0 = R.r(0.0, 0.1);
      for (let k = 0; k < 7; k++) {
        const { p, n } = shellNormal(S, th + R.r(-0.035, 0.035), Math.max(0.005, ph0 + R.r(-0.03, 0.05)));
        b.add(M.barnacle, bg[k % 3], along(p.addScaledVector(n, -0.03), n.add(V(R.r(-0.3, 0.3), R.r(-0.2, 0.3), R.r(-0.3, 0.3))), R.r(0.7, 1.4)), [1, 0, 0, 0], { ao: false });
      }
    }
  }
  // shell fragments broken off the crown, lying outside
  for (const [th, ph, x, z, ry, rz] of [[2.2, 0.9, -24, 4, 0.6, 0.35], [3.9, 0.95, 18, -15, 2.2, -0.4], [1.2, 0.85, -19, 15, -0.4, 0.5]] as number[][]) {
    if (L1 && th > 3) continue;
    const frag = surface(L1 ? 5 : 10, L1 ? 4 : 8, (u, v, out) => shellPoint(S, th + (u - 0.5) * 0.32, ph + (v - 0.5) * 0.28, false, out).sub(shellPoint(S, th, ph, false, V())));
    const fin = surface(L1 ? 5 : 10, L1 ? 4 : 8, (u, v, out) => shellPoint(S, th + (u - 0.5) * 0.32, ph + (v - 0.5) * 0.28, true, out).sub(shellPoint(S, th, ph, false, V())), { flip: true });
    const fm = mat(x, 0.6, z, ry, 0, rz);
    b.add(M.shell, frag, fm, [1, 1, 1, 0.3]); b.add(M.shellIn, fin, fm, [1, 0.6, 0.6, 0.3]);
  }
  // ---------------------------------------------------------------- the floor, the pit, the stands
  const Ai = S.A - S.t, Bi = S.B - S.t; const Rin = (th: number) => Rell(Ai, Bi, th);
  b.add(M.floor, lathe([[0.001, 0.04], [0.92, 0.035], [1.0, 0.0], [1.03, -0.3]], L1 ? 24 : 64), mat(0, 0, 0, 0, 0, 0, Ai, 1, Bi), [1, 1, 0, 0]);
  const pitF = 0.46; const nPost = L1 ? 16 : 26; const pit: THREE.Vector3[] = [];
  for (let i = 0; i < nPost; i++) { const th = (i / nPost) * Math.PI * 2; pit.push(V(Math.sin(th) * Rin(th) * pitF, 0, Math.cos(th) * Rin(th) * pitF)); }
  const postG = lathe([[0.001, -0.3], [0.085, -0.3], [0.08, 1.05], [0.065, 1.15], [0.001, 1.18]], L1 ? 5 : 8);
  pit.forEach((p, i) => {
    b.add(M.wood, postG, mat(p.x, 0, p.z, i, (noise3(i, 1, 2) - 0.5) * 0.06, (noise3(i, 2, 2) - 0.5) * 0.06), [1, 0.5, 0, 0]);
    const q = pit[(i + 1) % nPost]; if (i === 0 || i === nPost - 1) return;   // the gap toward the gate
    for (const y of [0.55, 1.02]) b.add(M.rope, ropeGeo(V(p.x, y, p.z), V(q.x, y, q.z), 0.08, 0.025, L1 ? 4 : 8, 5), null, [1, 0, 0, 0], { ao: false });
  });
  const tiers = 4; const th0 = 0.9, th1 = Math.PI * 2 - 0.9; const seats: THREE.Vector3[] = [];
  for (let k = 0; k < tiers; k++) {
    const d = 1.15 + 0.92 * (tiers - 1 - k); const y = 0.5 + 0.5 * k; const yPrev = k ? 0.5 + 0.5 * (k - 1) : 0;
    const P = (th: number, dd = 0) => { const r = Rin(th) - d - dd; return V(Math.sin(th) * r, 0, Math.cos(th) * r); };
    let arc = 0; for (let i = 0; i < 40; i++) arc += P(th0 + ((th1 - th0) * i) / 40).distanceTo(P(th0 + ((th1 - th0) * (i + 1)) / 40));
    const nSeg = Math.max(4, Math.round(arc / (L1 ? 4.4 : 2.2)));
    for (let s = 0; s < nSeg; s++) {
      const ta = th0 + ((th1 - th0) * s) / nSeg, tb = th0 + ((th1 - th0) * (s + 1)) / nSeg;
      const pa = P(ta), pb = P(tb); const len = pa.distanceTo(pb); const mid = pa.clone().lerp(pb, 0.5);
      const ry = Math.atan2(-(pb.z - pa.z), pb.x - pa.x); const nIn = mid.clone().setY(0).normalize().negate();
      for (const off of L1 ? [0] : [-0.13, 0.13]) b.add(M.plank, chamferBox(len + 0.05, 0.06, L1 ? 0.48 : 0.23, 0.01), mat(mid.x + nIn.x * off, y, mid.z + nIn.z * off, ry, 0, (noise3(s, k, 3) - 0.5) * 0.02), [1, 0.9, 0, 0]);
      b.add(M.plank, chamferBox(len, y - yPrev - 0.02, 0.04, 0.008), mat(mid.x + nIn.x * 0.27, (y + yPrev) / 2 - 0.02, mid.z + nIn.z * 0.27, ry), [1, 0.6, 0, 0]);
      const pp = P(ta, -0.12);
      b.add(M.wood, chamferBox(0.15, y + 0.02, 0.15, 0.015), mat(pp.x, y / 2, pp.z, ry), [1, 0.6, 0, 0]);
      if (k === tiers - 1) {
        const bk = P(ta, -0.42);
        b.add(M.wood, chamferBox(0.12, 1.1, 0.12, 0.015), mat(bk.x, y + 0.55, bk.z, ry), [1, 0.6, 0, 0]);
        if (s < nSeg) { const bn = P(tb, -0.42); b.add(M.rope, ropeGeo(V(bk.x, y + 1.0, bk.z), V(bn.x, y + 1.0, bn.z), 0.07, 0.024, L1 ? 4 : 8, 5), null, [1, 0, 0, 0], { ao: false }); }
      }
      if (s % 3 === 1) seats.push(mid.clone().setY(y + 0.03));
    }
  }
  // banner poles behind the top tier, Clawhold's rust-and-bone and black-and-bone
  const red = { field: clothCol('#7a2a1b'), bar: clothCol('#e6d9bd'), bars: [[0.08, 0.13], [0.6, 0.72]] as [number, number][] };
  const blk = { field: clothCol('#24201d'), bar: clothCol('#e6d9bd'), bars: [[0.1, 0.16], [0.2, 0.23], [0.8, 0.84]] as [number, number][] };
  [-1.75, -1.05, -0.35, 0.35, 1.05, 1.75].forEach((dth, i) => {
    const th = Math.PI + dth; const r = Rin(th) - 0.55; const p = V(Math.sin(th) * r, 0, Math.cos(th) * r); const yT = 9.0;
    const face = Math.atan2(-p.x, -p.z);
    b.add(M.wood, lathe([[0.001, -0.4], [0.12, -0.4], [0.11, 3], [0.08, yT - 0.5], [0.06, yT + 0.3], [0.001, yT + 0.35]], L1 ? 6 : 9), mat(p.x, 0, p.z), [1, 0.6, 0, 0]);
    banner(b, FM, mat(p.x, yT - 0.2, p.z, face).multiply(mat(0, 0, 0.14)), 1.3, 3.9, i + 11, i % 2 ? blk : red);
  });
  // fire pits at the pit's mouth
  for (const s of [-1, 1]) {
    const th = s * 0.42; const r = Rin(th) * 0.56; const p = V(Math.sin(th) * r, 0, Math.cos(th) * r);
    b.model('fire_pit', mat(p.x, 0, p.z, s, 0, 0, 1.3));
    I.lights.push({ x: p.x, y: 1.2, z: p.z, color: 0xff9a4a, intensity: 10, dist: 18, night: true }); I.fx.push({ kind: 'fire', x: p.x, y: 0.4, z: p.z });
  }
  if (!L1) { for (const [x, z, ry, nm] of [[-6, 9.5, 0.4, 'barrel'], [-6.8, 9.0, 1.4, 'crate'], [7.0, 9.8, 2.0, 'barrel'], [6.3, 10.4, 0.2, 'barrel']] as [number, number, number, 'barrel' | 'crate'][]) b.model(nm, mat(x, 0, z, ry)); }
  // ---------------------------------------------------------------- the gate: two claws leaning together over the breach
  const zG = S.B + 0.6;
  for (const s of [-1, 1]) {
    const m = mat(s * 4.7, -0.4, zG, 0, 0, s * 0.68).multiply(mat(0, 0, 0, Math.PI / 2 * s));
    addClaw(b, M.shell, m, 0.25 + 0.1 * s, S.seed + s);
  }
  if (!L1) { const legM = mat(-15, 0.3, 19, 0.5, 0, -0.08); addLeg(b, M, legM, S.seed + 7, 10); addLeg(b, M, mat(20, 0.25, 9, 2.5, 0.05, -0.06), S.seed + 8, 9); }
  // ---------------------------------------------------------------- gameplay data
  I.size = [2 * S.A + 6, 2 * S.B + 8]; I.h = S.H;
  for (let i = 0; i < 20; i++) {
    const th = ((i + 0.5) / 20) * Math.PI * 2; if (crackPhi(S, th) < 0.1) continue;
    const r = Rell(S.A - S.t / 2, S.B - S.t / 2, th); const seg = (2 * Math.PI * Math.max(S.A, S.B)) / 20;
    I.colliders.push({ type: 'box', x: Math.sin(th) * r, z: Math.cos(th) * r, w: seg * 1.05, d: S.t + 0.6, h: S.H * 0.7, rot: th });
  }
  for (const s of [-1, 1]) I.colliders.push({ type: 'circle', x: s * 4.2, z: zG, r: 1.3, h: 6 });
  I.walk.push({ x: 0, z: 0, w: Ai * 2 * 0.9, d: Bi * 2 * 0.9, y0: 0.04 });
  b.point('center', 0, 0.04, 0).point('gate', 0, 0, zG).point('spawn', 0, 0, zG + 5).point('pit', 0, 0.04, 0);
  for (const s of [-1, 1]) b.point(s < 0 ? 'corner_a' : 'corner_b', s * Rin(Math.PI / 2) * pitF * 0.7, 0.04, 0);
  seats.forEach((p, i) => { if (i % 4 === 0) b.point('seat_' + i / 4, p.x, p.y, p.z); });
  b.point('champion', 0, 0.04, -Rin(Math.PI) * pitF * 0.6);
}

// ------------------------------------------------------------------------------------------------ parts as pieces
export function crabClaw(b: Build) {
  const o = b.o; const M = crabMats(); const I = b.info; const seed = (o.seed as number) ?? 1;
  const lying = !!o.lying; const s = (o.scale as number) ?? 1;
  const m = lying ? mat(0, 1.0 * s, 0, 0, 0, Math.PI / 2 - 0.12, s) : mat(0, 0, 0, 0, -0.08, 0.06, s);
  addClaw(b, M.shell, m, (o.open as number) ?? 0.35, seed);
  I.size = lying ? [11 * s, 3.8 * s] : [3 * s, 4.4 * s]; I.h = lying ? 2.6 * s : 6.9 * s;
  I.colliders.push(lying ? { type: 'box', x: -1.5 * s, z: 0, w: 9 * s, d: 2.6 * s, h: 2.4 * s } : { type: 'circle', x: 0, z: 0, r: 1.3 * s, h: 7 * s });
  b.point('tip', ...(lying ? [-6.6 * s, 1.0 * s, 0] : [0, 6.7 * s, 0]) as [number, number, number]);
}
export function crabLeg(b: Build) {
  const o = b.o; const M = crabMats(); const I = b.info; const len = (o.len as number) ?? 11;
  addLeg(b, M, mat(-len / 2, 0, -0.8, 0, 0, -0.05), (o.seed as number) ?? 1, len);
  I.size = [len + 1, 4]; I.h = 2.2 * (len / 11);
  I.colliders.push({ type: 'box', x: 0, z: 0.2, w: len, d: 1.6, h: 1.8 });
  b.point('socket', -len / 2, 0.8, -0.8).point('tip', len / 2, 0.1, 1.8);
}
