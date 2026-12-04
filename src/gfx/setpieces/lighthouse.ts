// LIGHTHOUSE (Mercy Rock): a tapered rubble-stone tower under worn whitewash with one faded oxblood band, on a rubble
// plinth with capstones, flagstones and steps; quoined door surround with a voussoir arch and a peeling plank door;
// small recessed windows; a corbelled stone gallery with an iron railing; a whitewashed watch room; a ten-sided iron
// lantern (glass panes, astragals) round a brass-framed Fresnel lens; a standing-seam verdigris copper dome with a
// ventilator ball, lightning rod and weather vane. Night: lamp glow, lit windows, a sweeping double beam.
// Local space: base at y = 0, door faces +Z. Default height 17 m (o.h scales the shaft).
import * as THREE from 'three';
import type { Build, SetpieceInfo, SetpieceOpts } from './core';
import { lathe, surface, chamferBox, extrude, tube, torusRing, quad, mat, noise3, fbm3, smooth01, type Mask } from './geo';
import { spMat, glassMat, lampMat } from './mats';
import { stoneSurround, plankDoor, openingShape, ropeCoilGeo } from './parts';
import { WORLD } from '../props/worldmat';

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function lighthouseMats(bandY0 = 7.0, bandY1 = 9.1) {
  return {
    plaster: spMat({
      set: 'limewash', tri: true, m: 2.4, tint: '#fbf8f2', gain: 1.08, macro: 0.2, normal: 1.0,
      under: { set: 'rubble', m: 1.9, reveal: 0.16, sharp: 0.1, scale: 0.5, through: 0.28, tint: '#d8cfc0' },
      band: { y0: +bandY0.toFixed(2), y1: +bandY1.toFixed(2), color: '#8c3a2a', amt: 0.82 },
      moss: { amt: 0.45, up: 0.72, cavity: 0.7, tint: '#8e976a', scale: 0.5 }, salt: 0.3, stain: 0.6, streakScale: 0.9,
    }),
    rubble: spMat({ set: 'rubble', tri: true, m: 1.9, macro: 0.3, moss: { amt: 0.75, up: 0.35, cavity: 0.9, tint: '#86915e' }, stain: 0.35, salt: 0.2 }),
    dressed: spMat({ set: 'statue', tri: true, m: 1.6, tint: '#e0dace', macro: 0.25, moss: { amt: 0.5, up: 0.55, cavity: 0.8, tint: '#8e976a' }, stain: 0.3 }),
    flags: spMat({ set: 'slabs', tri: true, m: 2.4, tint: '#c9c2b4', macro: 0.3, moss: { amt: 0.55, up: 0.5, cavity: 1.0, tint: '#87925f' } }),
    flagsHigh: spMat({ set: 'slabs', tri: true, m: 2.0, tint: '#d6d0c4', macro: 0.3, moss: { amt: 0.18, up: 0.7, cavity: 1.0, tint: '#9a9a6a', scale: 1.2 }, stain: 0.3 }),
    iron: spMat({ set: 'iron', m: 0.8, tint: '#4b4846', rough: 1.0, metal: 0.6 }),
    ironTri: spMat({ set: 'iron', tri: true, m: 0.9, tint: '#4b4846', rough: 1.0, metal: 0.6, stain: 0.4 }),
    brass: spMat({ set: 'brass', m: 0.7, tint: '#d9b26a', rough: 0.85 }),
    copper: spMat({ set: 'verdigris', tri: true, m: 1.1, tint: '#7fb7a2', rough: 1.0, metal: 0.35, stain: 0.6, streakScale: 1.4 }),
    door: spMat({ set: 'paintwood', m: 1.1, tint: '#b8c4c8', macro: 0.2 }),
    sash: spMat({ set: 'paintwood', m: 0.6, tint: '#e8e4dc', macro: 0.1 }),
    glass: glassMat('#d3e6e2', 0.2),
    lens: glassMat('#eaf6ff', 0.34),
    lamp: lampMat('#ffd690', 0.02, 14),
    room: lampMat('#ffb15c', 0.0, 1.6),
  };
}

export function lighthouse(b: Build) {
  const o = b.o; const R = b.rand; const L1 = b.lod1;
  const H = Math.max(12, (o.h as number) || 17);
  // ---------------------------------------------------------------- key dimensions
  const yB = 0.95;                 // plinth top
  const yG = H - 5.15;             // gallery floor
  const yS = yG - 0.3;             // shaft top (under the gallery slab)
  const r0 = 2.45, r1 = 1.7;       // shaft radius bottom / top
  const rAt = (y: number) => { const t = Math.max(0, Math.min(1, (y - yB) / (yS - yB))); return r1 + (r0 - r1) * (1 - t) + 0.16 * Math.pow(1 - t, 9); };
  const Rp = 3.7;                  // plinth radius
  const Rg = 2.5;                  // gallery radius
  const yW = yG + 1.08;            // watch room top
  const RL = 1.36;                 // lantern radius (to the corners)
  const yL0 = yW + 0.1, yL1 = yL0 + 1.85; // lantern glazing
  const yC = yL1 + 0.16;           // dome eave
  const yLamp = yL0 + 0.95;
  const bandY0 = H * 0.41, bandY1 = H * 0.535;
  const M = lighthouseMats(bandY0, bandY1);
  const NS = b.n(64, 24), NV = b.n(Math.round((yS - yB) / 0.25), 10);

  // ---------------------------------------------------------------- openings (door + windows on the shaft)
  const DOOR = { a: 0, y: yB, w: 1.04, h: 2.1, frame: 0.3 };
  const WINS = [
    { a: 0.0, y: yB + 3.35, w: 0.44, h: 0.78 },
    { a: 2.35, y: yB + 5.6, w: 0.44, h: 0.78 },
    { a: -2.2, y: (bandY0 + bandY1) / 2 - 0.25, w: 0.44, h: 0.78 },
    { a: 0.75, y: yS - 2.4, w: 0.44, h: 0.78 },
  ];
  const angD = (a: number, c: number) => { let d = a - c; d -= Math.round(d / TAU) * TAU; return d; };
  const angOf = (u: number) => (u - 0.5) * TAU; // u = 0.5 faces +Z (door), the seam is at the back
  const uOf = (a: number) => { let u = a / TAU + 0.5; u -= Math.floor(u); return u; };
  // exact rectangular holes (the shaft grid gets sample lines on their edges); the stone frames cover the reveals
  const spring = DOOR.h - DOOR.w / 2; const yMid = yB + 1.2;
  const rects: { a: number; da: number; y0: number; y1: number }[] = [];
  const addRect = (a: number, hw: number, y0: number, y1: number, rm: number) => rects.push({ a, da: hw / rm, y0, y1 });
  addRect(DOOR.a, DOOR.w / 2 + 0.15, yB - 0.01, yB + spring, rAt(yMid));
  addRect(DOOR.a, DOOR.w / 2 + 0.08, yB - 0.01, yB + spring + 0.42, rAt(yMid));
  addRect(DOOR.a, DOOR.w / 2 - 0.1, yB - 0.01, yB + spring + 0.7, rAt(yMid));
  for (const w of WINS) addRect(w.a, w.w / 2 + 0.075, w.y - 0.045, w.y + w.h + 0.06, rAt(w.y + w.h / 2));
  const samples = (n: number, extra: number[]) => {
    const gap = 0.45 / n; const base: number[] = []; for (let i = 0; i <= n; i++) base.push(i / n);
    const keep = base.filter((x) => x === 0 || x === 1 || extra.every((e) => Math.abs(x - e) > gap));
    return [...new Set(keep.concat(extra).map((x) => +x.toFixed(6)))].sort((a, c) => a - c);
  };
  const toV = (y: number) => (y - yB) / (yS - yB);
  const us = L1 ? samples(NS, []) : samples(NS, rects.flatMap((r) => [uOf(r.a - r.da), uOf(r.a + r.da)]));
  const vs = L1 ? samples(NV, []) : samples(NV, rects.flatMap((r) => [toV(r.y0), toV(r.y1)]).filter((v) => v > 0 && v < 1));
  const nu = us.length - 1, nv = vs.length - 1;
  const rectDist = (a: number, y: number) => { let d = 9; for (const r of rects) { const dx = Math.max(0, (Math.abs(angD(a, r.a)) - r.da) * rAt(y)); const dy = Math.max(0, r.y0 - y, y - r.y1); d = Math.min(d, Math.hypot(dx, dy)); } return d; };
  const inRect = (a: number, y: number) => rects.some((r) => Math.abs(angD(a, r.a)) < r.da && y > r.y0 && y < r.y1);

  // ---------------------------------------------------------------- shaft
  const shaftMask = (p: THREE.Vector3): Mask => {
    const a = Math.atan2(p.x, p.z); const nearDoor = Math.max(0, 1 - Math.abs(angD(a, 0)) * 2.2) * smooth01(yB + 3.4, yB + 0.4, p.y);
    return [1, 0.35 + 0.65 * smooth01(yB + 2.2, yB, p.y), 0, Math.min(1, 0.5 * smooth01(yB + 2.4, yB, p.y) + nearDoor * 0.45)];
  };
  const shaft = surface(nu, nv, (u, v, out) => {
    const a = angOf(us[Math.round(u * nu)]); const y = yB + vs[Math.round(v * nv)] * (yS - yB); let r = rAt(y);
    const sx = Math.sin(a), cz = Math.cos(a);
    // rubble stones felt through the plaster + a hand-built wobble (eased out round the openings so frames sit flush)
    const k = L1 ? 1 : smooth01(0.04, 0.45, rectDist(a, y));
    r += ((noise3(sx * r * 2.3, y * 2.6, cz * r * 2.3, 3) - 0.5) * 0.028 + fbm3(sx * 0.6, y * 0.18, cz * 0.6, 2, 5) * 0.03) * k;
    out.set(sx * r, y, cz * r);
  }, { wrapU: true, skip: L1 ? undefined : (u0, v0, u1, v1) => {
    const uc = (us[Math.round(u0 * nu)] + us[Math.round(u1 * nu)]) / 2, vc = (vs[Math.round(v0 * nv)] + vs[Math.round(v1 * nv)]) / 2;
    return inRect(angOf(uc), yB + vc * (yS - yB));
  } });
  b.add(M.plaster, shaft, null, shaftMask);

  // base moulding (torus + cavetto) and string course under the corbels, broken at the door
  const molding = (y: number, prof: number[][], gapA: number) => {
    const p = prof.map(([dr, dy]) => [rAt(y + dy) + dr, y + dy]);
    return lathe(p, b.n(64, 24), { phi0: gapA, phi: TAU - gapA * 2 });
  };
  const gapDoor = (DOOR.w / 2 + DOOR.frame * 1.35 - 0.02) / rAt(yB);
  b.add(M.dressed, molding(yB, [[-0.05, -0.02], [0.14, -0.02], [0.17, 0.06], [0.14, 0.16], [0.05, 0.22], [0.04, 0.3], [-0.04, 0.32]], gapDoor), null, [1, 0.8, 0, 0]);
  b.add(M.dressed, molding(yS - 1.25, [[-0.04, 0], [0.09, 0.0], [0.11, 0.05], [0.11, 0.13], [0.07, 0.17], [-0.04, 0.18]], 0), null, [1, 0.5, 0, 0]);

  // ---------------------------------------------------------------- plinth: rubble drum, capstones, flagstones, steps
  const NP = b.n(56, 20);
  const plinth = lathe([[Rp + 0.08, -0.7], [Rp + 0.03, 0.0], [Rp - 0.04, 0.45], [Rp - 0.08, 0.7]], NP, {
    disp: (a, y) => (noise3(Math.sin(a) * 3, y * 3, Math.cos(a) * 3, 9) - 0.5) * 0.06,
  });
  b.add(M.rubble, plinth, null, (p) => [1, 1, 0, 0]);
  // capstones: a ring of dressed blocks, each a little out of true
  const nCap = b.n(26, 14); const capR = Rp - 0.28;
  for (let i = 0; i < nCap; i++) {
    const a = (i / nCap) * TAU; if (Math.abs(angD(a, 0)) < 0.2) continue; // step gap
    const w = (TAU * capR) / nCap - 0.02;
    b.add(M.dressed, chamferBox(w, 0.24, 0.66, 0.03), mat(Math.sin(a) * capR, 0.82 + R.r(-0.012, 0.012), Math.cos(a) * capR, a + R.r(-0.03, 0.03), R.r(-0.02, 0.02), R.r(-0.02, 0.02)), [1, 1, 0, 0]);
  }
  // flagstone floor (one disc, the slab texture draws the joints)
  b.add(M.flags, lathe([[capR - 0.2, yB - 0.03], [0.2, yB - 0.03]], b.n(48, 16)), null, [1, 1, 0, 0]);
  // steps up to the door (+Z), with rubble cheek walls
  const stepW = 1.7, nSt = 3, rise = (yB - 0.0) / nSt, run = 0.4;
  for (let k = 0; k < nSt; k++) {
    const top = rise * (k + 1); const z0 = Rp - 0.35 + (nSt - 1 - k) * run; const d = run + 0.35;
    b.add(M.dressed, chamferBox(stepW - k * 0.02, top + 0.25, d, 0.035), mat(R.r(-0.01, 0.01), (top - 0.25) / 2, z0 + d / 2, R.r(-0.015, 0.015)), [1, 1, 0, 0]);
  }
  for (const s of [-1, 1]) {
    const len = nSt * run + 0.3; const hgt = yB + 0.12;
    b.add(M.rubble, chamferBox(0.42, hgt + 0.2, len, 0.05), mat(s * (stepW / 2 + 0.21), hgt / 2 - 0.1, Rp - 0.35 + len / 2 - 0.05), [1, 1, 0, 0]);
    b.add(M.dressed, chamferBox(0.48, 0.14, len + 0.04, 0.025), mat(s * (stepW / 2 + 0.21), hgt + 0.0, Rp - 0.35 + len / 2 - 0.05, 0, -0.012 * s), [1, 1, 0, 0]);
  }

  // ---------------------------------------------------------------- door
  const zWall = (y: number) => rAt(y);
  const tilt = Math.atan2(rAt(yB + 0.4) - rAt(yB + DOOR.h + 0.4), DOOR.h);
  const zD = zWall(yB + 1.2) - 0.02;
  const mDoor = mat(0, yB, zD, 0, -tilt);
  if (!L1) {
    stoneSurround(b, M.dressed, { w: DOOR.w, h: DOOR.h, arch: true, frame: DOOR.frame, proud: 0.12, depth: 0.78, n: 9, threshold: true, mask: [1, 0.6, 0, 0] }, mDoor);
    plankDoor(b, M.door, M.iron, { w: DOOR.w + 0.04, h: DOOR.h + 0.02, arch: true, hinge: -1 }, mDoor.clone().multiply(mat(0, 0.1, -0.5)));
  } else {
    b.add(M.dressed, extrude(openingShape(DOOR.w + 0.7, DOOR.h + 0.38, true), 0.3, 0.03), mDoor.clone().multiply(mat(0, -0.02, 0.0)), [1, 0.5, 0, 0]);
    b.add(M.door, extrude(openingShape(DOOR.w, DOOR.h, true), 0.1, 0), mDoor.clone().multiply(mat(0, 0, 0.13)), [0.7, 0, 0, 0]);
  }
  // wall lantern on an iron bracket beside the door + a lifebuoy
  {
    const side = 1; const by = yB + 2.35; const bx = side * (DOOR.w / 2 + 0.72); const bz = zWall(by) - 0.02;
    const a = Math.atan2(bx, bz); const m = mat(Math.sin(a) * zWall(by), by, Math.cos(a) * zWall(by), a);
    b.add(M.iron, tube([V(0, 0, -0.05), V(0, 0, 0.3), V(0, -0.04, 0.42), V(0, -0.12, 0.44)], 0.014, 5), m, [1, 0, 0, 0], { ao: false });
    b.add(M.iron, tube([V(0, -0.35, -0.02), V(0, -0.12, 0.24), V(0, -0.0, 0.3)], 0.01, 5), m, [1, 0, 0, 0], { ao: false });
    b.add(M.iron, chamferBox(0.12, 0.3, 0.03, 0.008), m.clone().multiply(mat(0, -0.08, 0.0)), [1, 0, 0, 0], { ao: false });
    b.model('lantern', m.clone().multiply(mat(0, -0.66, 0.44, 0, 0, 0, 1.75)));
    b.info.lights.push({ x: Math.sin(a) * (zWall(by) + 0.5), y: by - 0.45, z: Math.cos(a) * (zWall(by) + 0.5), color: 0xffb060, intensity: 5, dist: 9, night: true });
    const la = -0.62; const ly = yB + 1.75; const lm = mat(Math.sin(la) * (zWall(ly) + 0.02), ly, Math.cos(la) * (zWall(ly) + 0.02), la, -tilt);
    b.add(M.iron, tube([V(0, 0.72, -0.06), V(0, 0.72, 0.08)], 0.012, 5), lm, [1, 0, 0, 0], { ao: false });
    b.model('lifebuoy', lm.clone().multiply(mat(0, 0.0, 0.07, 0, 0.05)));
  }

  // ---------------------------------------------------------------- windows (recessed, sash bars, glow at night)
  for (const w of WINS) {
    const rr = rAt(w.y + w.h / 2); const ta = Math.atan2(rAt(w.y) - rAt(w.y + w.h), w.h);
    const m = mat(Math.sin(w.a) * rr, w.y, Math.cos(w.a) * rr, w.a, -ta);
    if (!L1) {
      stoneSurround(b, M.dressed, { w: w.w, h: w.h, arch: false, frame: 0.15, proud: 0.05, depth: 0.5, sill: true, mask: [1, 0.4, 0, 0] }, m);
      // deep reveal backing (dark room) + glazing with sash bars
      b.add(M.room, quad(V(-w.w / 2 - 0.15, -0.12, -0.34), V(w.w / 2 + 0.15, -0.12, -0.34), V(w.w / 2 + 0.15, w.h + 0.15, -0.34), V(-w.w / 2 - 0.15, w.h + 0.15, -0.34)), m, [1, 0, 0, 0], { ao: false, shadow: false });
      b.add(M.glass, quad(V(-w.w / 2, 0, -0.22), V(w.w / 2, 0, -0.22), V(w.w / 2, w.h, -0.22), V(-w.w / 2, w.h, -0.22)), m, [1, 0, 0, 0], { ao: false, shadow: false });
      b.add(M.sash, chamferBox(0.035, w.h, 0.04, 0.006), m.clone().multiply(mat(0, w.h / 2, -0.21)), [1, 0, 0, 0], { ao: false });
      b.add(M.sash, chamferBox(w.w, 0.035, 0.04, 0.006), m.clone().multiply(mat(0, w.h * 0.55, -0.21)), [1, 0, 0, 0], { ao: false });
      for (const s of [-1, 1]) b.add(M.sash, chamferBox(0.05, w.h, 0.05, 0.006), m.clone().multiply(mat(s * (w.w / 2 - 0.025), w.h / 2, -0.21)), [1, 0, 0, 0], { ao: false });
    } else {
      b.add(M.dressed, chamferBox(w.w + 0.3, w.h + 0.3, 0.12, 0.02), m.clone().multiply(mat(0, w.h / 2, 0.0)), [1, 0.4, 0, 0]);
      b.add(M.room, quad(V(-w.w / 2, 0, 0.065), V(w.w / 2, 0, 0.065), V(w.w / 2, w.h, 0.065), V(-w.w / 2, w.h, 0.065)), m, [1, 0, 0, 0], { ao: false, shadow: false });
    }
  }

  // ---------------------------------------------------------------- corbels + gallery slab
  const nCorb = b.n(18, 10); const corbH = 0.8, corbOut = 0.66, yCorb = yG - 0.3 - corbH;
  const cs = new THREE.Shape();
  cs.moveTo(-0.15, 0); cs.lineTo(0.12, 0); cs.bezierCurveTo(0.12, 0.28, 0.36, 0.3, corbOut * 0.8, 0.52); cs.bezierCurveTo(corbOut, 0.62, corbOut, 0.66, corbOut, corbH - 0.12);
  cs.lineTo(corbOut, corbH); cs.lineTo(-0.15, corbH); cs.closePath();
  const corbel = extrude(cs, 0.26, 0.018, { curveSegments: L1 ? 4 : 8, bevelSegments: 1 });
  for (let i = 0; i < nCorb; i++) {
    const a = ((i + 0.5) / nCorb) * TAU; const r = rAt(yCorb + 0.4);
    const Rv = V(Math.sin(a), 0, Math.cos(a)), T = V(Math.cos(a), 0, -Math.sin(a));
    const m = new THREE.Matrix4().makeBasis(Rv, V(0, 1, 0), T.clone().negate()).setPosition(Rv.x * r, yCorb, Rv.z * r);
    b.add(M.dressed, corbel, m, [1, 0.6, 0, 0]);
  }
  // slab: chamfered edge, drip groove underneath
  b.add(M.dressed, lathe([[r1 - 0.25, yG - 0.3], [Rg - 0.12, yG - 0.3], [Rg - 0.1, yG - 0.26], [Rg - 0.02, yG - 0.25], [Rg, yG - 0.18], [Rg, yG - 0.06], [Rg - 0.05, yG - 0.01], [Rg - 0.1, yG]], b.n(64, 24)), null, [1, 0.5, 0, 0]);
  b.add(M.flagsHigh, lathe([[Rg - 0.1, yG], [1.3, yG]], b.n(64, 24), {}), mat(0, 0, 0, 0.13), [1, 1, 0, 0]);
  // a few stone spouts under the gallery edge
  if (!L1) for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4; b.add(M.dressed, chamferBox(0.14, 0.12, 0.5, 0.02), mat(Math.sin(a) * (Rg + 0.12), yG - 0.2, Math.cos(a) * (Rg + 0.12), a), [1, 0.4, 0, 0]); }

  // ---------------------------------------------------------------- railing
  const nPost = b.n(28, 14); const rr = Rg - 0.11; const hR = 1.02;
  for (let i = 0; i < nPost; i++) {
    const a = (i / nPost) * TAU + 0.05;
    b.add(M.iron, chamferBox(0.034, hR, 0.034, 0.006), mat(Math.sin(a) * rr, yG + hR / 2, Math.cos(a) * rr, a), [1, 0, 0, 0], { ao: false });
    if (!L1 && i % 2 === 0) b.add(M.iron, lathe([[0.0, 0], [0.03, 0.0], [0.034, 0.03], [0.012, 0.05], [0.026, 0.08], [0.0, 0.11]], 6), mat(Math.sin(a) * rr, yG + hR - 0.02, Math.cos(a) * rr), [1, 0, 0, 0], { ao: false });
    if (!L1 && i % 2 === 1) b.add(M.iron, chamferBox(0.05, 0.03, 0.08, 0.006), mat(Math.sin(a) * (rr + 0.01), yG + 0.015, Math.cos(a) * (rr + 0.01), a), [1, 0, 0, 0], { ao: false });
  }
  b.add(M.iron, torusRing(rr, 0.026, yG + hR, b.n(96, 32), L1 ? 4 : 6), null, [1, 0, 0, 0], { ao: false });
  b.add(M.iron, torusRing(rr, 0.014, yG + hR * 0.52, b.n(96, 32), 4), null, [1, 0, 0, 0], { ao: false });
  b.add(M.iron, torusRing(rr, 0.014, yG + 0.12, b.n(96, 32), 4), null, [1, 0, 0, 0], { ao: false });

  // ---------------------------------------------------------------- watch room + iron door
  b.add(M.plaster, lathe([[1.5, yG - 0.02], [1.5, yW - 0.16], [1.53, yW - 0.12]], b.n(48, 20)), null, [1, 0.6, 0, 0]);
  b.add(M.dressed, lathe([[1.48, yW - 0.14], [1.62, yW - 0.12], [1.66, yW - 0.06], [1.66, yW], [1.5, yW + 0.02]], b.n(48, 20)), null, [1, 0.6, 0, 0]);
  {
    const s = openingShape(0.62, 0.86, true); const g = extrude(s, 0.05, 0.012, { bevelSegments: 1 });
    b.add(M.ironTri, g, mat(0, yG + 0.02, 1.5 + 0.0), [1, 0, 0, 0]);
    for (const y of [0.2, 0.62]) b.add(M.iron, chamferBox(0.5, 0.04, 0.02, 0.006), mat(-0.05, yG + 0.02 + y, 1.54), [1, 0, 0, 0], { ao: false });
  }

  // ---------------------------------------------------------------- lantern (10 sides)
  const NL = 10; const corner = (k: number, r = RL) => { const a = (k / NL) * TAU; return V(Math.sin(a) * r, 0, Math.cos(a) * r); };
  // parapet (solid iron below the glazing) and sills
  b.add(M.ironTri, lathe([[RL + 0.02, yW], [RL + 0.02, yL0 + 0.36], [RL + 0.08, yL0 + 0.4], [RL + 0.08, yL0 + 0.44], [RL - 0.02, yL0 + 0.46]], NL, { phi0: 0 }), null, [1, 0, 0, 0]);
  const yGl0 = yL0 + 0.46;
  for (let k = 0; k < NL; k++) {
    const a0 = corner(k), a1 = corner(k + 1); const mid = a0.clone().add(a1).multiplyScalar(0.5); const n = mid.clone().normalize();
    const p0 = a0.clone().addScaledVector(n, -0.03), p1 = a1.clone().addScaledVector(n, -0.03);
    b.add(M.glass, quad(V(p0.x, yGl0, p0.z), V(p1.x, yGl0, p1.z), V(p1.x, yL1, p1.z), V(p0.x, yL1, p0.z)), null, [1, 0, 0, 0], { ao: false, shadow: false });
    // astragal (corner post) and two glazing bars
    const ac = (k / NL) * TAU;
    b.add(M.ironTri, chamferBox(0.075, yL1 - yGl0 + 0.02, 0.1, 0.01), mat(a0.x, (yGl0 + yL1) / 2, a0.z, ac), [1, 0, 0, 0], { ao: false });
    const side = a1.clone().sub(a0); const len = side.length(); const ang = Math.atan2(side.x, side.z);
    for (const t of L1 ? [] : [0.36, 0.7]) b.add(M.iron, chamferBox(0.03, 0.03, len, 0.006), mat(mid.x * 0.985, yGl0 + (yL1 - yGl0) * t, mid.z * 0.985, ang), [1, 0, 0, 0], { ao: false });
  }
  // cornice ring
  b.add(M.ironTri, lathe([[RL - 0.04, yL1 - 0.02], [RL + 0.1, yL1], [RL + 0.14, yL1 + 0.08], [RL + 0.2, yL1 + 0.12], [RL + 0.2, yC], [RL + 0.08, yC + 0.02]], NL), null, [1, 0, 0, 0]);

  // ---------------------------------------------------------------- lens + lamp
  b.add(M.brass, lathe([[0.0, yL0 - 0.02], [0.42, yL0 - 0.02], [0.42, yL0 + 0.06], [0.16, yL0 + 0.12], [0.12, yL0 + 0.36], [0.3, yL0 + 0.42], [0.3, yL0 + 0.48], [0.0, yL0 + 0.5]], b.n(20, 10)), null, [1, 0, 0, 0], { ao: false });
  {
    const lens: number[][] = []; const y0 = yL0 + 0.48, h = 1.0; const steps = L1 ? 8 : 26;
    for (let i = 0; i <= steps; i++) { const t = i / steps; const ry = 0.42 * Math.sin(Math.PI * (0.12 + 0.76 * t)); const saw = L1 ? 0 : ((i % 2) * 0.028); lens.push([ry + saw, y0 + t * h]); }
    b.add(M.lens, lathe(lens, b.n(28, 12)), null, [1, 0, 0, 0], { ao: false, shadow: false });
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; b.add(M.brass, chamferBox(0.022, h, 0.022, 0.004), mat(Math.sin(a) * 0.43, y0 + h / 2, Math.cos(a) * 0.43, a), [1, 0, 0, 0], { ao: false }); }
    b.add(M.brass, torusRing(0.42, 0.02, y0 + h * 0.5, b.n(28, 12), 4), null, [1, 0, 0, 0], { ao: false });
    b.add(M.brass, lathe([[0, y0 + h], [0.3, y0 + h], [0.22, y0 + h + 0.1], [0.06, y0 + h + 0.14], [0.0, y0 + h + 0.15]], b.n(20, 10)), null, [1, 0, 0, 0], { ao: false });
    b.add(M.lamp, lathe([[0, yLamp - 0.16], [0.09, yLamp - 0.1], [0.12, yLamp], [0.09, yLamp + 0.1], [0, yLamp + 0.16]], 10), null, [1, 0, 0, 0], { ao: false, shadow: false });
  }

  // ---------------------------------------------------------------- dome, ventilator, rod, vane
  const domeR = RL + 0.18, domeH = 1.15;
  const dome: number[][] = [[domeR + 0.06, yC - 0.02], [domeR + 0.06, yC + 0.04]];
  for (let i = 0; i <= 10; i++) { const t = i / 10; const a = t * Math.PI / 2; dome.push([Math.max(0.12, domeR * Math.pow(Math.cos(a), 0.85)), yC + 0.06 + domeH * Math.sin(a)]); }
  b.add(M.copper, lathe(dome, b.n(60, 20), { disp: (a, y) => { const k = ((a / TAU) * NL) % 1; return Math.exp(-Math.pow((k - 0.5) * 14, 2)) * 0.0 + (Math.abs(k - 0.5) > 0.47 ? 0.018 : 0) * smooth01(yC, yC + 0.2, y); } }), null, [1, 0, 0, 0]);
  if (!L1) for (let k = 0; k < NL; k++) { // standing seams
    const a = ((k + 0.5) / NL) * TAU; const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8; const an = t * Math.PI / 2 * 0.94; const r = domeR * Math.pow(Math.cos(an), 0.85) + 0.012; pts.push(V(Math.sin(a) * r, yC + 0.06 + domeH * Math.sin(an), Math.cos(a) * r)); }
    b.add(M.copper, tube(pts, 0.016, 4), null, [1, 0, 0, 0], { ao: false });
  }
  const yTop = yC + 0.06 + domeH;
  b.add(M.copper, lathe([[0.16, yTop - 0.06], [0.1, yTop + 0.02], [0.08, yTop + 0.08], [0.15, yTop + 0.11], [0.2, yTop + 0.16], [0.235, yTop + 0.23], [0.24, yTop + 0.3], [0.225, yTop + 0.38], [0.19, yTop + 0.44], [0.1, yTop + 0.5], [0.05, yTop + 0.52], [0, yTop + 0.53]], b.n(24, 10)), null, [1, 0, 0, 0], { ao: false });
  const yRod = yTop + 0.5;
  b.add(M.iron, tube([V(0, yRod, 0), V(0, yRod + 1.45, 0)], 0.014, 5), null, [1, 0, 0, 0], { ao: false });
  b.add(M.brass, lathe([[0, yRod + 1.42], [0.03, yRod + 1.45], [0.0, yRod + 1.62]], 6), null, [1, 0, 0, 0], { ao: false });
  // cardinal arms (fixed)
  for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU; b.add(M.iron, tube([V(0, yRod + 0.55, 0), V(Math.sin(a) * 0.42, yRod + 0.55, Math.cos(a) * 0.42)], 0.008, 4), null, [1, 0, 0, 0], { ao: false }); }
  { // vane: a copper arrow with a forked tail on a sleeve (cut from sheet: extruded outline)
    const s = new THREE.Shape(); s.moveTo(0.62, 0); s.lineTo(0.42, 0.09); s.lineTo(0.44, 0.025); s.lineTo(-0.3, 0.025); s.lineTo(-0.38, 0.16); s.lineTo(-0.6, 0.16);
    s.lineTo(-0.5, 0.0); s.lineTo(-0.6, -0.16); s.lineTo(-0.38, -0.16); s.lineTo(-0.3, -0.025); s.lineTo(0.44, -0.025); s.lineTo(0.42, -0.09); s.closePath();
    b.add(M.copper, extrude(s, 0.012, 0.003, { bevelSegments: 1 }), mat(0, yRod + 0.95, 0, 0.7), [1, 0, 0, 0], { ao: false });
    b.add(M.brass, lathe([[0.022, yRod + 0.86], [0.03, yRod + 0.88], [0.03, yRod + 1.02], [0.022, yRod + 1.04]], 8), null, [1, 0, 0, 0], { ao: false });
  }
  b.info.points.vane = V(0, yRod + 0.95, 0);
  const vaneTop = yRod + 1.62;

  // ---------------------------------------------------------------- dressing on the plinth
  if (!L1) {
    b.model('barrel', mat(-2.35, yB, 1.95, 0.4));
    b.model('barrel', mat(-2.95, yB, 1.2, 1.3, 0, 0, 0.95));
    b.model('crate', mat(-2.75, yB, 0.1, 1.2));
    b.model('bucket', mat(2.65, yB, 1.45, 0.3));
    b.add(spMat({ set: 'rope', m: 0.35, tint: '#c8b48c' }), ropeCoilGeo(0.3, 3.5, 0.025), mat(2.2, yB, 2.15), [1, 0, 0, 0], { ao: false });
  }

  // ---------------------------------------------------------------- gameplay data
  const I = b.info;
  I.size = [Rp * 2 + 0.2, Rp + Rp + nSt * run + 0.2]; I.h = vaneTop;
  I.colliders.push({ type: 'circle', r: Rp + 0.05, h: H }, { type: 'box', w: stepW + 0.9, d: nSt * run + 0.3, x: 0, z: Rp + (nSt * run) / 2 - 0.2, h: yB });
  I.walk.push({ x: 0, z: 0, w: (Rp - 0.1) * 1.6, d: (Rp - 0.1) * 1.6, y0: yB }, { x: 0, z: Rp + (nSt * run) / 2 - 0.2, w: stepW, d: nSt * run + 0.1, rot: Math.PI, y0: 0, y1: yB });
  I.points.door = V(0, yB, zD + 0.75); I.points.stairs = V(0, 0, Rp + nSt * run + 0.3); I.points.spawn = V(0, 0, Rp + nSt * run + 2.2);
  I.points.lamp = V(0, yLamp, 0); I.points.gallery = V(0, yG, Rg - 0.45); I.points.top = V(0, vaneTop, 0);
  I.lights.push({ x: 0, y: yLamp, z: 0, color: 0xffdca0, intensity: 60, dist: 80, night: true });
  b.info.fx.push({ kind: 'sparkle', x: 0, y: yLamp, z: 0 });
  (b as Build & { beam?: { y: number; r: number } }).beam = { y: yLamp, r: RL };
}

// ---------------------------------------------------------------- night beam (per instance)
const beamGeo = (() => {
  // a cone along +X from the lamp, soft-edged in the shader by uv.y (radial) and faded by uv.x (along)
  const g = new THREE.CylinderGeometry(7.5, 0.25, 70, 24, 1, true); g.rotateZ(-Math.PI / 2); g.translate(35, 0, 0);
  return g;
})();
let beamMat: THREE.ShaderMaterial | null = null;
function getBeamMat() {
  if (beamMat) return beamMat;
  beamMat = new THREE.ShaderMaterial({
    uniforms: { uLamps: WORLD.lamps, uCol: { value: new THREE.Color('#ffe2b0') } },
    vertexShader: /* glsl */`varying float vAlong; varying vec3 vN; varying vec3 vV;
      void main() { vAlong = clamp(position.x / 70.0, 0.0, 1.0); vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`uniform float uLamps; uniform vec3 uCol; varying float vAlong; varying vec3 vN; varying vec3 vV;
      void main() { float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); float fall = pow(1.0 - vAlong, 2.2) * smoothstep(0.0, 0.04, vAlong);
        float a = edge * fall * smoothstep(0.25, 0.85, uLamps) * 0.32; gl_FragColor = vec4(uCol * a, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  return beamMat;
}
export function lighthouseLive(g: THREE.Group, info: SetpieceInfo, o: SetpieceOpts) {
  if (o.lit === false) return;
  const lamp = info.points.lamp; if (!lamp) return;
  const pivot = new THREE.Group(); pivot.name = 'lighthouse-beam'; pivot.position.copy(lamp); pivot.userData.dynamic = true;
  for (const s of [0, Math.PI]) { const m = new THREE.Mesh(beamGeo, getBeamMat()); m.rotation.y = s; m.frustumCulled = false; m.renderOrder = 5; pivot.add(m); }
  pivot.visible = false;
  pivot.userData.tick = (dt: number) => { pivot.rotation.y += dt * 0.55; pivot.visible = WORLD.lamps.value > 0.2; };
  g.add(pivot);
}
