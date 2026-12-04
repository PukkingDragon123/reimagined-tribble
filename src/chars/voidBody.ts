// SALTCROWN / CHARS - the Ledger King's body: one smooth lofted human silhouette, skinned to the HumanRig skeleton.
// The rig's own low-poly body is built from chamfered box segments, which read as a robot once nothing but the
// silhouette is drawn; a void needs a clean, continuous outline. So: elliptical rings lofted up each chain in the
// rest pose (limbs hang straight down, +z forward, +x = the left side) - trunk, neck and an egg skull as one surface,
// arms with a deltoid, a bony elbow and a tapering forearm, a narrow palm and four long fingers, legs with a knee and
// a calf, lofted feet. Each ring is skinned to its bone(s) and blended across the joints. Gaunt and long-fingered.
import * as THREE from 'three';
import type { HumanRig } from './limbo/humanRig';
import type { BoneName } from './limbo/humanModel';

type V3 = [number, number, number];
type W = [BoneName, number][];
interface Ring { c: V3; u: V3; v: V3; ru: number; rv: number; w: W }
export interface VoidBody {
  geometry: THREE.BufferGeometry;
  /** the face (bind space): eye height, half spacing, eye width, the front of the face at eye height */
  eye: { y: number; x: number; w: number; z: number };
}

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

class Builder {
  pos: number[] = []; idx: number[] = []; si: number[] = []; sw: number[] = [];
  constructor(private bi: (b: BoneName) => number) {}
  private vert(p: V3, w: W) {
    this.pos.push(p[0], p[1], p[2]);
    const ws = w.slice(0, 4), t = ws.reduce((a, x) => a + x[1], 0) || 1;
    for (let k = 0; k < 4; k++) { this.si.push(ws[k] ? this.bi(ws[k][0]) : 0); this.sw.push(ws[k] ? ws[k][1] / t : 0); }
    return this.pos.length / 3 - 1;
  }
  /** loft closed rings of n points; caps close the ends with a pole pushed `capOut` along the loft */
  loft(R: Ring[], n: number, capBot = 0.4, capTop = 0.4) {
    const base = this.pos.length / 3;
    for (const r of R) for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, cu = Math.cos(a) * r.ru, cv = Math.sin(a) * r.rv;
      this.vert([r.c[0] + r.u[0] * cu + r.v[0] * cv, r.c[1] + r.u[1] * cu + r.v[1] * cv, r.c[2] + r.u[2] * cu + r.v[2] * cv], r.w);
    }
    // outward winding when the loft runs along v x u; flipped otherwise (limbs loft downward, feet forward)
    const r0 = R[0], rl = R[R.length - 1], u = r0.u, v = r0.v;
    const vu: V3 = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]];
    const flip = (rl.c[0] - r0.c[0]) * vu[0] + (rl.c[1] - r0.c[1]) * vu[1] + (rl.c[2] - r0.c[2]) * vu[2] < 0;
    const tri = (a: number, b: number, c: number) => { if (flip) this.idx.push(a, c, b); else this.idx.push(a, b, c); };
    for (let j = 0; j < R.length - 1; j++) for (let i = 0; i < n; i++) {
      const a = base + j * n + i, b = base + j * n + (i + 1) % n, c = a + n, d = b + n;
      tri(a, c, b); tri(b, c, d);
    }
    const pole = (r: Ring, r2: Ring, out: number, ring0: number, top: boolean) => {
      const ax: V3 = [r.c[0] - r2.c[0], r.c[1] - r2.c[1], r.c[2] - r2.c[2]], l = Math.hypot(...ax) || 1;
      const rr = Math.min(r.ru, r.rv) * out;
      const p = this.vert([r.c[0] + ax[0] / l * rr, r.c[1] + ax[1] / l * rr, r.c[2] + ax[2] / l * rr], r.w);
      for (let i = 0; i < n; i++) { const a = ring0 + i, b = ring0 + (i + 1) % n; if (top) tri(a, p, b); else tri(a, b, p); }
    };
    if (capBot >= 0) pole(R[0], R[1], capBot, base, false);
    if (capTop >= 0) pole(R[R.length - 1], R[R.length - 2], capTop, base + (R.length - 1) * n, true);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

/** bind-space bounding box of the vertices rigidly on a bone (the rig's own body: sizes follow the proportions) */
function boneBox(geo: THREE.BufferGeometry, bi: number) {
  const P = geo.getAttribute('position'), SI = geo.getAttribute('skinIndex'), SW = geo.getAttribute('skinWeight');
  const b = new THREE.Box3();
  for (let i = 0; i < P.count; i++) if (SI.getX(i) === bi && SW.getX(i) > 0.8) b.expandByPoint(new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)));
  return b;
}

/** blend weights across a joint at height j (band half-width bw): below -> lo bone, above -> hi bone */
function across(y: number, j: number, bw: number, lo: BoneName, hi: BoneName): W {
  const t = THREE.MathUtils.smoothstep(y, j - bw, j + bw);
  return t <= 0.001 ? [[lo, 1]] : t >= 0.999 ? [[hi, 1]] : [[lo, 1 - t], [hi, t]];
}

export function buildVoidBody(rig: HumanRig): VoidBody {
  const geo0 = rig.mesh.geometry, r = rig.dims.rest, s = rig.dims.s;
  const bi = (b: BoneName) => rig.boneIdx(b);
  const B = new Builder(bi);
  const box = (b: BoneName) => boneBox(geo0, bi(b));
  const hipsB = box('hips'), chestB = box('chest'), neckB = box('neck'), headB = box('head');
  const uarmB = box('uarmL'), handB = box('handL'), thighB = box('thighL'), footB = box('footL');
  const half = (b: THREE.Box3, a: 'x' | 'z') => (b.max[a] - b.min[a]) / 2;

  // ------------------------------------------------ trunk + neck + skull: one loft
  const crotch = hipsB.min.y, hipY = r.thighL[1], spJ = r.spine[1], chJ = r.chest[1], shY = r.uarmL[1];
  const chin = headB.min.y, crown = headB.max.y, hu = crown - chin;
  const neckTop = chin - 0.03 * hu, neckBase = Math.min(neckB.min.y + 0.02 * s, shY + 0.03 * s);
  const pelR = half(hipsB, 'x'), pelZ = half(hipsB, 'z'), pelC = (hipsB.min.z + hipsB.max.z) / 2;
  const chR = half(chestB, 'x'), chZ = half(chestB, 'z'), chC = (chestB.min.z + chestB.max.z) / 2;
  const nkR = half(neckB, 'x') * 0.98, nkC = (neckB.min.z + neckB.max.z) / 2;
  const hw = half(headB, 'x') * 0.88, zF = headB.max.z - 0.06 * hu, zB = headB.min.z;
  const T: Ring[] = [];
  const tr = (y: number, rx: number, rz: number, cz: number, w: W) => T.push({ c: [0, y, cz], u: X, v: Z, ru: rx, rv: rz, w });
  const tw = (y: number) => y < spJ ? across(y, spJ, 0.05 * s, 'hips', 'spine') : across(y, chJ, 0.05 * s, 'spine', 'chest');
  tr(crotch, pelR * 0.5, pelZ * 0.62, pelC, [['hips', 1]]);
  tr(lerp(crotch, hipY, 0.6), pelR * 0.9, pelZ * 0.9, pelC, [['hips', 1]]);
  tr(hipY + 0.02 * s, pelR * 0.98, pelZ * 0.96, pelC, [['hips', 1]]);
  tr(lerp(hipY, spJ, 0.75), pelR * 0.86, pelZ * 0.88, pelC, tw(lerp(hipY, spJ, 0.75)));
  const wY = lerp(spJ, chJ, 0.3);
  tr(wY, chR * 0.64, chZ * 0.7, lerp(pelC, chC, 0.5) - 0.006 * s, tw(wY));
  tr(lerp(spJ, chJ, 0.85), chR * 0.8, chZ * 0.86, chC, tw(lerp(spJ, chJ, 0.85)));
  tr(lerp(chJ, shY, 0.4), chR * 0.92, chZ * 0.98, chC + 0.006 * s, [['chest', 1]]);
  tr(lerp(chJ, shY, 0.85), chR * 0.98, chZ * 0.88, chC, [['chest', 1]]);
  // sloping shoulders: the trapezius runs from the neck down to the deltoid
  tr(shY + 0.004 * s, chR * 0.86, chZ * 0.74, chC - 0.004 * s, [['chest', 1]]);
  tr(lerp(shY, neckBase, 0.5), chR * 0.56, chZ * 0.6, chC - 0.008 * s, [['chest', 0.85], ['neck', 0.15]]);
  tr(neckBase, nkR * 1.12, nkR * 1.1, nkC, [['chest', 0.4], ['neck', 0.6]]);
  tr(lerp(neckBase, neckTop, 0.5), nkR * 0.9, nkR * 0.95, nkC, [['neck', 1]]);
  tr(neckTop, nkR * 0.95, nkR, nkC, [['neck', 0.5], ['head', 0.5]]);
  // the skull: an egg, its front (face) and back profiled apart; widths in head units from the chin
  const H: [number, number, number, number][] = [
    // t (head units above the chin), half-width (x hw), front (neck front -> face), back (neck back -> back of skull)
    [0.02, 0.6, 0.97, 0.04], [0.12, 0.8, 0.99, 0.26], [0.26, 0.92, 1.0, 0.64], [0.42, 0.98, 1.0, 0.88], [0.55, 1.0, 0.99, 0.98],
    [0.7, 1.0, 0.95, 1.0], [0.82, 0.95, 0.86, 0.98], [0.91, 0.82, 0.72, 0.9], [0.97, 0.6, 0.5, 0.72],
  ];
  const zNF = nkC + nkR, zNB = nkC - nkR;
  const prof = (t: number) => {
    let i = 0; while (i < H.length - 2 && H[i + 1][0] < t) i++;
    const a = H[i], b = H[i + 1], k = THREE.MathUtils.clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
    return { front: zNF + (zF - zNF) * lerp(a[2], b[2], k), back: zNB + (zB - zNB) * lerp(a[3], b[3], k) };
  };
  for (const h of H) {
    const front = zNF + (zF - zNF) * h[2], back = zNB + (zB - zNB) * h[3];
    tr(chin + h[0] * hu, Math.max(hw * h[1], h[0] < 0.2 ? nkR * 1.02 : 0), (front - back) / 2, (front + back) / 2, [['head', 1]]);
  }
  B.loft(T, 18, 0.3, 0.55);

  // ------------------------------------------------ arms (left, mirrored)
  const elY = r.farmL[1], wrY = r.handL[1], knY = r.fing1L[1], f2Y = r.fing2L[1];
  const aR = Math.min(half(uarmB, 'x'), half(uarmB, 'z')) * 0.92;
  const palmX = half(handB, 'x') * 0.85, palmZ = half(handB, 'z') * 0.95, palmC = (handB.min.z + handB.max.z) / 2;
  for (const sd of [1, -1] as const) {
    const S = sd > 0 ? 'L' : 'R';
    const bn = (b: string) => (b + S) as BoneName;
    const ax = r.uarmL[0] * sd, az = r.uarmL[2];
    const A: Ring[] = [];
    const ar = (y: number, rr: number, dz: number, w: W, sx = 1) => A.push({ c: [ax, y, az + dz], u: X, v: Z, ru: rr * sx, rv: rr, w });
    ar(shY + 0.02 * s, aR * 0.6, 0, [['chest', 0.5], [bn('uarm'), 0.5]]);
    ar(shY + 0.008 * s, aR * 1.0, 0, [[bn('uarm'), 0.75], ['chest', 0.25]], 1.08);
    ar(shY - 0.04 * s, aR * 1.02, 0.003 * s, [[bn('uarm'), 1]], 1.04);
    ar(lerp(shY, elY, 0.55), aR * 0.78, 0.002 * s, [[bn('uarm'), 1]]);
    ar(elY + 0.025 * s, aR * 0.64, -0.002 * s, across(elY + 0.025 * s, elY, 0.03 * s, bn('farm'), bn('uarm')));
    ar(elY - 0.005 * s, aR * 0.66, -0.006 * s, across(elY - 0.005 * s, elY, 0.03 * s, bn('farm'), bn('uarm')));
    ar(elY - 0.05 * s, aR * 0.7, 0, [[bn('farm'), 1]]);
    ar(lerp(elY, wrY, 0.6), aR * 0.52, 0.002 * s, [[bn('farm'), 1]]);
    ar(wrY + 0.012 * s, aR * 0.4, 0.003 * s, [[bn('farm'), 0.75], [bn('hand'), 0.25]], 0.8);
    B.loft(A, 12, 0.3, 0.4);
    // the palm: narrow, thin across x
    const pc = palmC, px = sd * (handB.min.x + handB.max.x) / 2;
    const Pm: Ring[] = [
      { c: [px, wrY + 0.01 * s, pc - 0.004 * s], u: X, v: Z, ru: palmX * 0.7, rv: palmZ * 0.6, w: [[bn('hand'), 0.8], [bn('farm'), 0.2]] },
      { c: [px, lerp(wrY, knY, 0.4), pc], u: X, v: Z, ru: palmX, rv: palmZ * 0.9, w: [[bn('hand'), 1]] },
      { c: [px, knY + 0.004 * s, pc], u: X, v: Z, ru: palmX * 0.9, rv: palmZ, w: [[bn('hand'), 1]] },
    ];
    B.loft(Pm, 10, 0.3, 0.3);
    // four long fingers (index at the front, by the thumb), drawn out a third longer than a man's
    const segL = knY - f2Y;
    const F: [number, number][] = [[0.7, 0.98], [0.23, 1.08], [-0.23, 1.0], [-0.68, 0.82]];
    for (const [fz, fl] of F) {
      const z = pc + palmZ * fz, rr = palmZ * 0.2;
      const Fr: Ring[] = [
        { c: [px, knY + 0.004 * s, z], u: X, v: Z, ru: palmX * 0.62, rv: rr, w: [[bn('fing1'), 0.6], [bn('hand'), 0.4]] },
        { c: [px, f2Y, z], u: X, v: Z, ru: palmX * 0.48, rv: rr * 0.86, w: [[bn('fing1'), 0.5], [bn('fing2'), 0.5]] },
        { c: [px - sd * 0.002 * s, knY - segL * 2.4 * fl, z + 0.003 * s], u: X, v: Z, ru: palmX * 0.3, rv: rr * 0.6, w: [[bn('fing2'), 1]] },
      ];
      B.loft(Fr, 6, -1, 0.8);
    }
    // the thumb: from the heel of the palm, down and forward
    const tz = pc + palmZ * 0.95;
    const Th: Ring[] = [
      { c: [px - sd * 0.003 * s, wrY - 0.006 * s, tz - 0.006 * s], u: X, v: Z, ru: palmX * 0.6, rv: palmZ * 0.28, w: [[bn('thumb'), 0.5], [bn('hand'), 0.5]] },
      { c: [px - sd * 0.005 * s, wrY - 0.032 * s, tz + 0.006 * s], u: X, v: Z, ru: palmX * 0.5, rv: palmZ * 0.22, w: [[bn('thumb'), 1]] },
      { c: [px - sd * 0.006 * s, wrY - 0.06 * s, tz + 0.012 * s], u: X, v: Z, ru: palmX * 0.32, rv: palmZ * 0.14, w: [[bn('thumb'), 1]] },
    ];
    B.loft(Th, 6, 0.3, 0.8);
  }

  // ------------------------------------------------ legs (left, mirrored)
  const knee = r.shinL[1], ank = r.footL[1];
  const lR = Math.min(half(thighB, 'x'), half(thighB, 'z')) * 0.95;
  const fL = footB.max.z - footB.min.z, fX = half(footB, 'x') * 0.85;
  for (const sd of [1, -1] as const) {
    const S = sd > 0 ? 'L' : 'R';
    const bn = (b: string) => (b + S) as BoneName;
    const lx = r.thighL[0] * sd, lz = r.thighL[2];
    const L: Ring[] = [];
    const lr = (y: number, rr: number, dz: number, w: W, sx = 1) => L.push({ c: [lx, y, lz + dz], u: X, v: Z, ru: rr * sx, rv: rr, w });
    lr(hipY + 0.06 * s, lR * 0.7, 0, [['hips', 0.6], [bn('thigh'), 0.4]]);
    lr(hipY, lR * 0.98, 0, [[bn('thigh'), 0.8], ['hips', 0.2]]);
    lr(lerp(hipY, knee, 0.35), lR * 0.86, 0.004 * s, [[bn('thigh'), 1]]);
    lr(knee + 0.06 * s, lR * 0.62, 0.002 * s, across(knee + 0.06 * s, knee, 0.04 * s, bn('shin'), bn('thigh')));
    lr(knee, lR * 0.6, 0.006 * s, across(knee, knee, 0.04 * s, bn('shin'), bn('thigh')));
    lr(knee - 0.07 * s, lR * 0.64, -0.008 * s, across(knee - 0.07 * s, knee, 0.04 * s, bn('shin'), bn('thigh')));
    lr(lerp(knee, ank, 0.55), lR * 0.46, -0.004 * s, [[bn('shin'), 1]]);
    lr(ank + 0.03 * s, lR * 0.34, 0, [[bn('shin'), 0.7], [bn('foot'), 0.3]]);
    lr(ank - 0.01 * s, lR * 0.36, 0.002 * s, [[bn('foot'), 1]]);
    B.loft(L, 12, -1, 0.5);
    // the foot, lofted heel to toe (rings across x / y)
    const fz0 = footB.min.z, fy = footB.min.y, fx = sd * (footB.min.x + footB.max.x) / 2;
    const Fo: Ring[] = [];
    const fo = (t: number, rx: number, ry: number) => Fo.push({ c: [fx, fy + ry, fz0 + fL * t], u: X, v: Y, ru: rx, rv: ry, w: [[bn('foot'), 1]] });
    fo(0.04, fX * 0.6, (ank - fy) * 0.55);
    fo(0.2, fX * 0.85, (ank - fy) * 0.72);
    fo(0.5, fX * 0.95, (ank - fy) * 0.5);
    fo(0.8, fX * 1.0, (ank - fy) * 0.3);
    fo(0.96, fX * 0.7, (ank - fy) * 0.2);
    B.loft(Fo, 10, 0.5, 0.6);
  }

  const geometry = B.geometry();
  // the face, for the eyes
  const ty = 0.5;
  return { geometry, eye: { y: chin + ty * hu, x: hw * 0.4, w: hw * 0.46, z: prof(ty).front } };
}
