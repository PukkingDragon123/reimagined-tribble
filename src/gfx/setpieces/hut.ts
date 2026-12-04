// HUT: a fisher's hut on stilts. Round tapered stilts with X-bracing, joists and a plank floor, board-and-batten
// walls of weathered timber with corner posts, a plank door, a shuttered window, a deep palm/reed-thatch gable roof
// (layered courses with ragged eaves, a bound ridge roll, exposed rafter tails), a front porch with a rail and steps,
// a lantern, drying nets, floats and fishing gear. Local space: ground at y = 0, door/porch face +Z.
import * as THREE from 'three';
import type { Build } from './core';
import { surface, chamferBox, extrude, tube, lathe, mat, noise3, fbm3, capFan, type Mask } from './geo';
import { spMat } from './mats';
import { plankDoor, ropeCoilGeo, ropeGeo } from './parts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function hutMats() {
  return {
    post: spMat({ set: 'beam', m: 1.4, tint: '#9a9184', macro: 0.3, moss: { amt: 0.35, up: 0.6, cavity: 0.8, tint: '#7f8a58' }, crust: { amt: 1, y0: -4, y1: 0.4 }, wet: { y: 0.2, h: 0.8, amt: 0.8 }, stain: 0.3 }),
    board: spMat({ set: 'beam', m: 1.3, tint: '#d8cdb8', gain: 1.25, macro: 0.4, macroScale: 0.6, stain: 0.45, salt: 0.2, streakScale: 2.0, moss: { amt: 0.2, up: 0.7, tint: '#8a915e' } }),
    floor: spMat({ set: 'planks', m: 2.0, tint: '#c9bba5', macro: 0.25, moss: { amt: 0.15, up: 0.9, cavity: 0.6, tint: '#8a915e' } }),
    thatch: spMat({ set: 'thatch', m: 1.5, tint: '#d9c79f', macro: 0.35, macroScale: 0.6, normal: 1.3, moss: { amt: 0.28, up: 0.6, cavity: 0.7, tint: '#7d8653', scale: 0.7 } }),
    door: spMat({ set: 'paintwood', m: 1.0, tint: '#9fb3a6', macro: 0.2 }),
    iron: spMat({ set: 'iron', m: 0.6, tint: '#3e3a37', metal: 0.5 }),
    rope: spMat({ set: 'rope', m: 0.32, tint: '#cdb98f' }),
    net: spMat({ set: 'net', m: 0.9, alpha: true, side: 'double', tint: '#a89a7c' }),
    float: spMat({ set: 'paintwood', m: 0.4, tint: '#e0a070', macro: 0 }),
  };
}

export function hut(b: Build) {
  const o = b.o; const M = hutMats(); const R = b.rand; const L1 = b.lod1;
  const W = (o.w as number) ?? 4.0, D = (o.d as number) ?? 3.4;   // walls (x, z)
  const yF = (o.h as number) ?? 1.25;                               // floor level
  const wallH = 2.35, porch = 1.7, hw = W / 2, hd = D / 2;
  const pitch = 0.72, over = 0.6, overGable = 0.55;
  const yE = yF + wallH;                                            // eave (wall top)
  const run = hd + over; const ridgeY = yE + Math.tan(pitch) * hd + 0.12;
  const postMask: Mask = [1, 0.8, 1, 0];

  // ---------------------------------------------------------------- stilts, bracing, joists, floor
  const stilt = (x: number, z: number, top: number) => {
    const r = 0.11 + R.r(0, 0.02); const lean = V(R.r(-0.04, 0.04), 0, R.r(-0.04, 0.04));
    b.add(M.post, tube([V(x + lean.x, -0.6, z + lean.z), V(x + lean.x * 0.5, top * 0.5, z + lean.z * 0.5), V(x, top, z)], (t) => r * (1.12 - t * 0.2), L1 ? 5 : 8), null, postMask);
  };
  const xs = [-hw + 0.12, 0, hw - 0.12], zs = [-hd + 0.12, hd - 0.12, hd + porch - 0.15];
  for (const x of xs) for (const z of zs) stilt(x, z, yF - 0.12);
  if (!L1) for (const z of zs.slice(0, 2)) for (const s of [-1, 1]) { // X braces between stilts (front/back rows)
    const x0 = s < 0 ? xs[0] : xs[1], x1 = s < 0 ? xs[1] : xs[2];
    b.add(M.post, chamferBox(0.06, Math.hypot(x1 - x0, yF - 0.5) + 0.1, 0.08, 0.01), mat((x0 + x1) / 2, (yF - 0.15) / 2 + 0.1, z + 0.12, 0, 0, Math.atan2(x1 - x0, yF - 0.5) * s), postMask);
  }
  // joists along z, bearers along x
  for (const z of zs) b.add(M.post, chamferBox(W + 0.2, 0.16, 0.14, 0.015), mat(0, yF - 0.2, z), postMask);
  for (const x of [-hw + 0.25, -hw / 3, hw / 3, hw - 0.25]) b.add(M.post, chamferBox(0.1, 0.12, D + porch + 0.1, 0.012), mat(x, yF - 0.07, (porch - 0.02) / 2), postMask);
  // floor planks (running along x), little gaps and length jitter
  const pw = 0.19; const z0 = -hd - 0.02, z1 = hd + porch;
  for (let z = z0; z < z1 - 0.05; z += pw + 0.008) {
    const len = W + 0.1 + R.r(-0.05, 0.05);
    const g = chamferBox(len, 0.04, pw, 0.006);
    b.add(M.floor, g, mat(R.r(-0.03, 0.03), yF - 0.01 + R.r(-0.004, 0.004), z + pw / 2, R.r(-0.006, 0.006)), [1, 1, 0, 0]);
  }

  // ---------------------------------------------------------------- walls: boards + battens, corner posts, plates
  const door = { w: 0.9, h: 1.95, x: -0.55 };
  const win = { w: 0.75, h: 0.62, y: 1.0 };          // on the east wall (+X), centred
  const boardW = 0.24;
  const wallRun = (len: number, place: (s: number, w: number, top: number, bot: number) => void, top: (s: number) => number, holes: { s0: number; s1: number; y0: number; y1: number }[] = []) => {
    for (let s = -len / 2; s < len / 2 - 0.02; s += boardW) {
      const w = Math.min(boardW, len / 2 - s) - 0.012; const c = s + w / 2;
      const hole = holes.find((h) => c > h.s0 && c < h.s1);
      if (hole) { if (hole.y0 > 0.05) place(c, w, hole.y0, 0); if (hole.y1 < top(c) - 0.05) place(c, w, top(c), hole.y1); continue; }
      place(c, w, top(c), 0);
    }
  };
  const boardGeo = (w: number, h: number) => { const g = chamferBox(w, h, 0.035, 0.008); return g; };
  // front (+Z) and back (-Z): long walls (along x)
  for (const side of [1, -1]) {
    const zW = side * hd; const holes = side > 0 ? [{ s0: door.x - door.w / 2 - 0.02, s1: door.x + door.w / 2 + 0.02, y0: 0, y1: door.h }] : [];
    wallRun(W, (c, w, top, bot) => b.add(M.board, boardGeo(w, top - bot), mat(c, yF + (top + bot) / 2, zW, R.r(-0.01, 0.01), 0, R.r(-0.006, 0.006)), [1, 0.5, 0, 0]), () => wallH, holes);
    if (!L1) for (let s = -hw + boardW; s < hw - 0.05; s += boardW) { // battens over the joints
      if (side > 0 && s > door.x - door.w / 2 - 0.05 && s < door.x + door.w / 2 + 0.05) continue;
      b.add(M.board, chamferBox(0.06, wallH - 0.05, 0.025, 0.006), mat(s - 0.006, yF + wallH / 2, zW + side * 0.03), [1, 0.5, 0, 0]);
    }
  }
  // side walls (±X) with the gable above the eave
  for (const side of [1, -1]) {
    const xW = side * hw; const holes = side > 0 ? [{ s0: -win.w / 2 - 0.02, s1: win.w / 2 + 0.02, y0: win.y, y1: win.y + win.h }] : [];
    const top = (s: number) => wallH + Math.max(0, hd - Math.abs(s)) * Math.tan(pitch) - 0.02;
    wallRun(D, (c, w, tp, bot) => {
      if (bot === 0 && tp > wallH + 0.02) { // gable board: cut to the roof line
        const t0 = top(c - w / 2), t1 = top(c + w / 2); const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, t1); sh.lineTo(-w / 2, t0); sh.closePath();
        const g = extrude(sh, 0.035, 0.006, { bevelSegments: 1 }); b.add(M.board, g, mat(xW, yF, c, -Math.PI / 2), [1, 0.5, 0, 0]);
      } else b.add(M.board, boardGeo(w, tp - bot), mat(xW, yF + (tp + bot) / 2, c, Math.PI / 2 + R.r(-0.01, 0.01)), [1, 0.5, 0, 0]);
    }, top, holes);
  }
  // corner posts, sill and top plates, door frame, window frame + shutters
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(M.post, chamferBox(0.13, wallH + 0.05, 0.13, 0.02), mat(sx * hw, yF + wallH / 2, sz * hd), [1, 0.7, 0, 0]);
  for (const sz of [-1, 1]) b.add(M.post, chamferBox(W + 0.3, 0.12, 0.14, 0.015), mat(0, yE + 0.02, sz * hd), [1, 0.7, 0, 0]);
  for (const sx of [-1, 1]) b.add(M.post, chamferBox(0.14, 0.12, D + 0.3, 0.015), mat(sx * hw, yE + 0.02, 0), [1, 0.7, 0, 0]);
  const fd = mat(door.x, yF, hd + 0.02);
  for (const s of [-1, 1]) b.add(M.post, chamferBox(0.09, door.h + 0.08, 0.1, 0.012), fd.clone().multiply(mat(s * (door.w / 2 + 0.045), (door.h + 0.08) / 2, 0)), [1, 0.5, 0, 0]);
  b.add(M.post, chamferBox(door.w + 0.32, 0.1, 0.11, 0.012), fd.clone().multiply(mat(0, door.h + 0.05, 0)), [1, 0.5, 0, 0]);
  plankDoor(b, M.door, M.iron, { w: door.w, h: door.h, planks: 5, hinge: -1 }, mat(door.x, yF, hd - 0.04, 0));
  const fw = mat(hw + 0.02, yF + win.y, 0, Math.PI / 2);
  b.add(M.post, chamferBox(win.w + 0.24, 0.07, 0.12, 0.01), fw.clone().multiply(mat(0, -0.035, 0.02)), [1, 0.5, 0, 0]);
  b.add(M.post, chamferBox(win.w + 0.2, 0.08, 0.1, 0.01), fw.clone().multiply(mat(0, win.h + 0.04, 0)), [1, 0.5, 0, 0]);
  for (const s of [-1, 1]) {
    b.add(M.post, chamferBox(0.07, win.h, 0.1, 0.01), fw.clone().multiply(mat(s * (win.w / 2 + 0.035), win.h / 2, 0)), [1, 0.5, 0, 0]);
    // shutter swung open against the wall
    const sh = fw.clone().multiply(mat(s * (win.w / 2 + 0.07), 0, 0.06, s * 1.25));
    for (let k = 0; k < 3; k++) b.add(M.door, chamferBox(win.w / 6 - 0.006, win.h, 0.025, 0.005), sh.clone().multiply(mat(s * (win.w / 12 + k * win.w / 6), win.h / 2, 0)), [1, 0.3, 0, 0]);
    b.add(M.door, chamferBox(win.w / 2, 0.06, 0.02, 0.005), sh.clone().multiply(mat(s * win.w / 4, win.h * 0.75, 0.02)), [1, 0.3, 0, 0]);
  }
  // dark interior behind the openings
  const dark = spMat({ set: 'beam', m: 1.3, tint: '#2a2622', macro: 0 });
  b.add(dark, chamferBox(W - 0.1, 0.02, D - 0.1, 0.005), mat(0, yF + wallH - 0.05, 0), [0.5, 0, 0, 0], { ao: false });
  b.add(dark, chamferBox(W - 0.1, wallH, 0.02, 0.005), mat(0, yF + wallH / 2, -hd + 0.06), [0.5, 0, 0, 0], { ao: false });
  b.add(dark, chamferBox(0.02, wallH, D - 0.1, 0.005), mat(-hw + 0.06, yF + wallH / 2, 0), [0.5, 0, 0, 0], { ao: false });

  // ---------------------------------------------------------------- roof: rafters, layered thatch, ridge roll
  const rafterL = run / Math.cos(pitch) + 0.15;
  for (let x = -hw - overGable + 0.25; x <= hw + overGable - 0.2; x += 0.62) for (const s of [-1, 1]) {
    b.add(M.post, chamferBox(0.08, 0.1, rafterL, 0.012), mat(x, (ridgeY - 0.2 + yE - Math.tan(pitch) * over) / 2 - 0.02, s * (run - 0.05) / 2, 0, s * pitch), [1, 0.6, 0, 0]);
  }
  const thick = 0.28; const len = W + overGable * 2;
  for (const s of [-1, 1]) {
    const courses = L1 ? 1 : 3;
    for (let c = 0; c < courses; c++) { // overlapping courses (closed slabs: top, ragged eave, underside, verges)
      const v0 = c / courses, v1 = Math.min(1, (c + 1) / courses + 0.2);
      const lift = (courses - 1 - c) * 0.07; const nu = L1 ? 8 : 26, nv = L1 ? 8 : 20;
      const pt = (u: number, w: number, out: THREE.Vector3) => {
        // w: 0..0.5 top (ridge -> eave), 0.5..0.6 eave face, 0.6..0.95 underside (eave -> ridge), 0.95..1 back face
        const x = -len / 2 + u * len; let t: number, n: number;
        const lump = fbm3(x * 1.2, c * 3 + s, 0.5, 2, 11) * 0.05;
        if (w <= 0.5) { t = w / 0.5; n = thick + lift + lump * Math.min(1, t * 4) + (noise3(x * 3.5, t * 8, s * 3 + c, 5) - 0.5) * 0.035; }
        else if (w <= 0.6) { t = 1; n = thick + lift - (w - 0.5) / 0.1 * thick; }
        else if (w <= 0.95) { t = 1 - (w - 0.6) / 0.35; n = lift * 0.6; }
        else { t = 0; n = lift * 0.6 + (w - 0.95) / 0.05 * (thick + lift * 0.4); }
        const T = v0 + (v1 - v0) * t; let d = T * (run + 0.1) / Math.cos(pitch);
        if (t > 0.97) d += (noise3(x * 5.5, c * 1.7, s, 7) - 0.5) * 0.16 + (noise3(x * 17, c, s, 8) - 0.5) * 0.06; // ragged eave
        const ex = (u < 0.001 || u > 0.999) ? (noise3(T * 7, c, s, 9) - 0.5) * 0.1 : 0;
        return out.set(x + (u < 0.5 ? -ex : ex), ridgeY - Math.sin(pitch) * d + Math.cos(pitch) * n, s * (Math.cos(pitch) * d + Math.sin(pitch) * n));
      };
      const g = surface(nu, nv, (u, w, out) => { pt(u, w, out); }, { wrapV: true, flip: s > 0 });
      const ends: THREE.BufferGeometry[] = [];
      for (const u of [0, 1]) { const ring: THREE.Vector3[] = []; for (let k = 0; k < nv; k++) ring.push(pt(u, k / nv, V())); ends.push(capFan(ring, 1, V(u ? 1 : -1, 0, 0))); }
      b.add(M.thatch, g, null, [1, 1, 0, 0]); for (const e of ends) b.add(M.thatch, e, null, [0.9, 0.5, 0, 0]);
    }
  }
  // ridge roll (bound bundle) with lashings
  b.add(M.thatch, tube([V(-len / 2 - 0.05, ridgeY + thick * 0.9, 0), V(len / 2 + 0.05, ridgeY + thick * 0.9, 0)], 0.2, L1 ? 6 : 10, { seg: L1 ? 4 : 16, disp: (t, sp) => (noise3(t * 20, sp * 6, 1, 3) - 0.5) * 0.05, capStart: true, capEnd: true }), null, [1, 1, 0, 0]);
  if (!L1) for (let x = -len / 2 + 0.3; x < len / 2; x += 0.7) {
    const pts: THREE.Vector3[] = []; for (let i = 0; i <= 12; i++) { const a = Math.PI * (0.15 + 0.7 * (i / 12)); pts.push(V(x, ridgeY + thick * 0.9 + Math.sin(a) * 0.22 - 0.06, Math.cos(a) * 0.3)); }
    b.add(M.rope, tube(pts, 0.018, 5), null, [1, 0, 0, 0], { ao: false });
  }

  // ---------------------------------------------------------------- porch rail, steps, lantern, gear
  const zP = hd + porch - 0.08;
  for (const x of [-hw + 0.06, -hw / 2 + 0.3, hw / 2 - 0.1, hw - 0.06]) b.add(M.post, chamferBox(0.09, 1.0, 0.09, 0.012), mat(x, yF + 0.5, zP), [1, 0.7, 0, 0]);
  b.add(M.post, chamferBox(W * 0.56, 0.08, 0.1, 0.012), mat(-hw / 2 + 0.07, yF + 0.98, zP, 0, 0, 0.004), [1, 0.7, 0, 0]);
  b.add(M.post, chamferBox(0.08, 0.08, porch, 0.012), mat(-hw + 0.06, yF + 0.98, hd + porch / 2), [1, 0.7, 0, 0]);
  b.add(M.post, chamferBox(0.08, 0.08, porch, 0.012), mat(hw - 0.06, yF + 0.98, hd + porch / 2), [1, 0.7, 0, 0]);
  b.add(M.post, chamferBox(0.06, 0.06, W * 0.56, 0.01), mat(-hw / 2 + 0.07, yF + 0.5, zP, Math.PI / 2, 0, Math.PI / 2), [1, 0.7, 0, 0]);
  // steps down from the porch (+X end of the front edge)
  const nSt = Math.max(2, Math.round(yF / 0.24)); const stx = hw / 2 + 0.55;
  for (let k = 0; k < nSt; k++) { const y = yF - (k + 1) * (yF / (nSt + 0)); b.add(M.floor, chamferBox(0.95, 0.05, 0.26, 0.008), mat(stx, y + 0.02, zP + 0.25 + k * 0.24), [1, 1, 0, 0]); }
  for (const s of [-1, 1]) b.add(M.post, chamferBox(0.06, 0.2, Math.hypot(nSt * 0.24 + 0.2, yF) + 0.1, 0.01), mat(stx + s * 0.5, yF / 2 - 0.05, zP + 0.25 + (nSt * 0.24) / 2 - 0.1, 0, Math.atan2(yF, nSt * 0.24 + 0.2)), [1, 0.7, 0, 0]);
  // lantern on a bracket by the door
  const lm = mat(door.x + door.w / 2 + 0.35, yF + 1.95, hd + 0.06);
  b.add(M.iron, tube([V(0, 0, 0), V(0, 0, 0.32), V(0, -0.06, 0.36)], 0.012, 5), lm, [1, 0, 0, 0], { ao: false });
  b.model('lantern', lm.clone().multiply(mat(0, -0.52, 0.36, 0, 0, 0, 1.5)));
  { const p = V(0, -0.3, 0.42).applyMatrix4(lm); b.info.lights.push({ x: p.x, y: p.y, z: p.z, color: 0xffb46a, intensity: 4, dist: 9, night: true }); b.info.points.lamp = p; }
  if (!L1) {
    // fishing net hung from the eave on the west wall, cork floats on a line, gear on the porch
    const net = new THREE.PlaneGeometry(1.6, 1.5, 10, 8); const P = net.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < P.count; i++) { const u = P.getX(i), v = P.getY(i); P.setZ(i, Math.sin(u * 4.1) * 0.05 + Math.max(0, -v) * 0.08 + (noise3(u * 3, v * 3, 0, 2) - 0.5) * 0.05); P.setY(i, v - Math.cos(u * 2.0) * 0.12 * (v + 0.75)); }
    net.computeVertexNormals();
    b.add(M.net, net, mat(-hw - 0.08, yF + 1.55, -0.25, -Math.PI / 2), [1, 0, 0, 0], { ao: false });
    const floatLine = ropeGeo(V(-hw - 0.1, yF + 2.25, -1.1), V(-hw - 0.1, yF + 2.25, 0.65), 0.18, 0.01, 10, 4);
    b.add(M.rope, floatLine, null, [1, 0, 0, 0], { ao: false });
    for (let i = 0; i < 5; i++) { const t = (i + 0.5) / 5; const z = -1.1 + 1.75 * t; const y = yF + 2.25 - 0.18 * 4 * t * (1 - t) - 0.09; b.add(M.float, lathe([[0, -0.07], [0.06, -0.05], [0.075, 0], [0.06, 0.05], [0, 0.07]], 8), mat(-hw - 0.11, y, z, 0, 0, Math.PI / 2), [1, 0, 0, 0], { ao: false }); }
    b.add(M.rope, ropeCoilGeo(0.26, 3, 0.022), mat(hw - 0.55, yF + 0.01, hd + 0.5, 0.8), [1, 0, 0, 0], { ao: false });
    b.model('bucket', mat(-hw + 0.45, yF, hd + 0.4, 0.4));
    b.model('basket_b', mat(-hw + 0.95, yF, hd + 1.1, 1.0));
    b.model('barrel', mat(hw + 0.55, 0, -0.6, 0.8));
    b.model('crate', mat(hw + 0.7, 0, 0.6, 1.4));
  }
  // ---------------------------------------------------------------- gameplay data
  const I = b.info;
  I.size = [W + 2 * overGable + 0.6, D + porch + 1.6]; I.h = ridgeY + thick + 0.25;
  I.colliders.push({ type: 'box', w: W + 0.2, d: D + 0.2, x: 0, z: 0, h: I.h });
  I.walk.push({ x: 0, z: hd + porch / 2, w: W, d: porch, y0: yF }, { x: stx, z: zP + 0.25 + (nSt * 0.24) / 2, w: 0.95, d: nSt * 0.24 + 0.2, rot: Math.PI, y0: 0, y1: yF });
  I.points.door = V(door.x, yF, hd + 0.6); I.points.porch = V(0, yF, hd + porch / 2); I.points.steps = V(stx, 0, zP + 0.4 + nSt * 0.24);
  I.points.spawn = V(stx, 0, zP + 1.6 + nSt * 0.24); I.points.window = V(hw + 0.6, yF + win.y + 0.3, 0);
}
