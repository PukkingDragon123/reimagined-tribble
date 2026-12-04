// Materials at full resolution. Real CC0 photo textures (albedo + GL normal + roughness + AO) are lit by one key light
// from the upper left through their own normal maps, graded and written as seamless tiles (WebP); 9-slice frames and
// plates are bevel profiles lit together with the material's normal map, so grain, scratches and pores catch the same
// light as the moulding (PNG, baked at 2x their CSS border). Paper edges are anti-aliased alpha masks.
import { loadMaps, toCanvas, downTo, out, canvas, fbm, vnoise, hash2, clamp, smooth, loadImg, resize } from './img.js';

const nrm = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
export const LIGHT = nrm(-0.5, 0.62, 0.6);
const H = nrm(LIGHT[0], LIGHT[1], LIGHT[2] + 1);
const SOFT = nrm(-0.42, 0.58, 0.7); // the studio softbox the metals reflect

/** shade one texel (linear rgb into o) */
export function shadeTexel(o, alb, n, rough, ao, metal, P) {
  const nx = n[0], ny = n[1], nz = n[2]; const amb = P.amb ?? 0.5;
  const ndl = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
  const dif = amb + (1 - amb) * ndl / LIGHT[2];
  const r = alb[0], g = alb[1], b = alb[2];
  if (metal) {
    const rx = 2 * nz * nx, ry = 2 * nz * ny, rz = 2 * nz * nz - 1;
    const env = (R0, R1, R2) => 0.42 + 0.38 * R1 + 1.25 * Math.pow(Math.max(0, R0 * SOFT[0] + R1 * SOFT[1] + R2 * SOFT[2]), 7);
    const e0 = env(0, 0, 1); let e = env(rx, ry, rz); e = e + (e0 - e) * Math.min(1, rough * 1.15);
    const k = (P.env ?? 1.15) / e0; const kd = 0.2 * dif;
    o[0] = (r * e * k + r * kd) * ao; o[1] = (g * e * k + g * kd) * ao; o[2] = (b * e * k + b * kd) * ao;
  } else {
    const shin = P.shin ?? 22; const ndh = Math.max(0, nx * H[0] + ny * H[1] + nz * H[2]);
    const sp = Math.max(0, Math.pow(ndh, shin) - Math.pow(H[2], shin)) * (P.spec ?? 0.25) * (1 - rough * 0.8);
    o[0] = r * dif * ao + sp; o[1] = g * dif * ao + sp; o[2] = b * dif * ao + sp;
  }
  return o;
}
export function grade(o, G) {
  if (!G) return o;
  let r = o[0] * (G.exp ?? 1), g = o[1] * (G.exp ?? 1), b = o[2] * (G.exp ?? 1);
  if (G.tint) { r *= G.tint[0]; g *= G.tint[1]; b *= G.tint[2]; }
  if (G.sat != null) { const l = 0.2126 * r + 0.7152 * g + 0.0722 * b; r = l + (r - l) * G.sat; g = l + (g - l) * G.sat; b = l + (b - l) * G.sat; }
  if (G.con != null) { const m = 0.18; r = m * Math.pow(Math.max(r, 1e-5) / m, G.con); g = m * Math.pow(Math.max(g, 1e-5) / m, G.con); b = m * Math.pow(Math.max(b, 1e-5) / m, G.con); }
  o[0] = Math.max(0, r); o[1] = Math.max(0, g); o[2] = Math.max(0, b); return o;
}

// ---------------------------------------------------------------- material table
// src: cache dir · out: tile px written · ns: normal strength · amb: ambient share · spec/shin: sheen · metal · G: grade
export const MATS = {
  walnut: { src: 'ph/wood_table_worn', out: 1024, ns: 1.2, spec: 0.22, G: { exp: 0.62, sat: 0.92, tint: [1, 0.93, 0.86], con: 1.08 } },
  oak: { src: 'ph/wood_cabinet_worn_long', out: 1024, ns: 1.2, spec: 0.2, G: { exp: 0.78, sat: 0.86, con: 1.05 } },
  teak: { src: 'ph/wood_floor_deck', out: 1024, ns: 1.1, spec: 0.2, G: { exp: 0.72, sat: 0.72, tint: [1, 0.9, 0.82], con: 1.05 } },
  drift: { src: 'ph/weathered_planks', out: 1024, ns: 1.2, spec: 0.12, G: { exp: 1.05, sat: 0.7 } },
  deck: { src: 'ph/dark_wooden_planks', out: 1024, ns: 1.2, spec: 0.12, G: { exp: 1.0, sat: 0.9, tint: [1, 0.95, 0.88] } },
  frame: { src: 'ph/dark_wood', out: 1024, ns: 1.0, spec: 0.3, G: { exp: 0.62, sat: 0.85, con: 1.1 } },
  veneer: { src: 'ph/smoked_walnut_veneer', out: 1024, ns: 1.0, spec: 0.3, G: { exp: 0.62, sat: 0.9, tint: [0.95, 0.82, 0.68], con: 1.15 } },
  brass: { src: 'acg/Metal048B', out: 1024, ns: 1.2, metal: 1, env: 1.0, G: { exp: 0.56, sat: 1.0, tint: [1.0, 0.78, 0.44], con: 1.2 } },
  gold: { src: 'acg/Metal048C', out: 1024, ns: 1.1, metal: 1, env: 1.1, G: { exp: 0.7, sat: 1.05, tint: [1.0, 0.8, 0.4], con: 1.15 } },
  iron: { src: 'acg/Metal054A', out: 1024, ns: 1.2, metal: 1, env: 0.9, G: { exp: 0.36, sat: 0.4, tint: [0.95, 0.97, 1.0], con: 1.1 } },
  rust: { src: 'acg/Metal056C', out: 1024, ns: 1.2, spec: 0.1, G: { exp: 0.55, sat: 0.75 } },
  leather: { src: 'ph/fabric_leather_02', out: 1024, ns: 1.3, spec: 0.35, shin: 16, G: { exp: 0.7, sat: 0.9, con: 1.05 } },
  'leather-dark': { src: 'acg/Leather014', out: 1024, ns: 1.4, spec: 0.3, shin: 16, G: { exp: 0.9, sat: 0.95, con: 1.05 } },
  'leather-black': { src: 'acg/Leather026', out: 1024, ns: 1.5, spec: 0.35, shin: 18, G: { exp: 1.5, sat: 0.8, tint: [1, 0.95, 0.9] } },
  'leather-red': { src: 'ph/brown_leather', out: 1024, ns: 1.3, spec: 0.3, shin: 16, G: { exp: 0.9, sat: 1.25, tint: [1.15, 0.55, 0.45], con: 1.05 } },
  parch: { src: 'acg/Paper003', out: 1024, ns: 1.1, spec: 0.05, amb: 0.66, G: { exp: 0.84, sat: 1.0, tint: [1.0, 0.83, 0.57], con: 1.06 } },
  poster: { src: 'acg/Paper002', out: 1024, ns: 1.5, spec: 0.05, amb: 0.6, G: { exp: 1.1, sat: 1.1, tint: [1.08, 0.86, 0.56], con: 1.04 } },
  blueprint: { src: 'acg/Paper001', out: 1024, ns: 1.4, spec: 0.04, amb: 0.6, G: { exp: 0.42, sat: 1, tint: [0.42, 0.72, 1.35], con: 1.05 } },
  canvas: { src: 'ph/rough_linen', out: 1024, ns: 1.4, spec: 0.05, G: { exp: 0.95, sat: 0.12, tint: [1.0, 0.94, 0.82] } },
  rope: { src: 'ph/rough_linen', out: 1024, ns: 1.6, spec: 0.05, G: { exp: 0.62, sat: 0.6, tint: [1.0, 0.78, 0.5] } },
  velvet: { src: 'ph/velour_velvet', out: 1024, ns: 1.0, spec: 0.05, G: { exp: 0.55, sat: 0.95, tint: [0.9, 0.8, 0.82] } },
  stone: { src: 'ph/slate_floor', out: 1024, ns: 1.2, spec: 0.25, G: { exp: 0.8, sat: 0.6 } },
};

const mapCache = new Map();
async function maps(name, size = 1024) {
  const k = name + '@' + size; let m = mapCache.get(k);
  if (!m) { m = await loadMaps(MATS[name].src, size); mapCache.set(k, m); }
  return m;
}
/** a lit, graded, seamless tile (canvas) */
export async function bakeTile(name, extra) {
  const P = MATS[name]; const M = await maps(name, 1024); const S = M.size; const N = S * S;
  const rgba = new Float32Array(N * 4); const o = [0, 0, 0]; const ns = P.ns ?? 1;
  for (let i = 0; i < N; i++) {
    const n = nrm(M.nor[i * 3] * ns, M.nor[i * 3 + 1] * ns, M.nor[i * 3 + 2]);
    shadeTexel(o, [M.alb[i * 3], M.alb[i * 3 + 1], M.alb[i * 3 + 2]], n, M.rough[i], 0.35 + 0.65 * M.ao[i], !!P.metal, P); grade(o, P.G);
    rgba[i * 4] = o[0]; rgba[i * 4 + 1] = o[1]; rgba[i * 4 + 2] = o[2]; rgba[i * 4 + 3] = 1;
  }
  if (extra) extra(rgba, S);
  return downTo(toCanvas(S, S, rgba), P.out, P.out);
}
function blueprintGrid(rgba, S) { // the drafting grid, printed into the paper before the tile is written
  const step = S / 8, minor = S / 32;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const mx = Math.min(x % step, step - (x % step)), my = Math.min(y % step, step - (y % step)), nx = Math.min(x % minor, minor - (x % minor)), ny = Math.min(y % minor, minor - (y % minor));
    const k = Math.max(clamp(1.6 - Math.min(mx, my)) * 0.9, clamp(1.1 - Math.min(nx, ny)) * 0.35); if (k <= 0) continue;
    const i = y * S * 4 + x * 4; rgba[i] += (0.62 - rgba[i]) * k * 0.6; rgba[i + 1] += (0.78 - rgba[i + 1]) * k * 0.6; rgba[i + 2] += (0.95 - rgba[i + 2]) * k * 0.6;
  }
}

// ---------------------------------------------------------------- bevel bakes (frames, plates)
function sdBox(x, y, w, h, r) {
  const px = x - w / 2, py = y - h / 2; const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0); const outside = Math.hypot(ox, oy); const inside = Math.min(Math.max(qx, qy), 0);
  let gx, gy;
  if (outside > 0) { gx = (ox / outside) * Math.sign(px); gy = (oy / outside) * Math.sign(py); }
  else if (qx > qy) { gx = Math.sign(px); gy = 0; } else { gx = 0; gy = Math.sign(py); }
  return [outside + inside - r, gx, gy];
}
/** height profiles over t = 0 (outer edge) .. 1 (inner edge / face) */
export const PROFILES = {
  moulding(t) {
    if (t < 0.28) { const u = 1 - t / 0.28; return Math.sqrt(Math.max(0, 1 - u * u)); }
    if (t < 0.48) return 1;
    if (t < 0.66) return 1 - 0.38 * smooth(0.48, 0.66, t);
    if (t < 0.9) return 0.62 + 0.22 * Math.sin(Math.PI * (t - 0.66) / 0.24);
    return 0.62 * (1 - smooth(0.9, 1.0, t));
  },
  trim(t) { return Math.pow(Math.sin(Math.PI * clamp(t)), 0.7); },
  pillow(t) { return smooth(0, 0.32, t) * (0.75 + 0.25 * smooth(1, 0.6, t)); },
  chamfer(t) { return Math.min(1, t / 0.4); },
  round(t) { const u = 1 - Math.min(1, t / 0.55); return Math.sqrt(Math.max(0, 1 - u * u)); },
  band(t) { return smooth(0, 0.18, t) * smooth(1, 0.82, t); },
};
/**
 * Bake a 9-slice piece. B border (px), P middle period (px), R corner radius, s texture px per output px,
 * fill: keep the centre (plates), mitre: wood grain turns at the corners, depth: bevel height in px,
 * extras(x, y, side, u, d, W, H) may return a height bump and colour override (rivets, stitches).
 */
export async function bakeBevel(o) {
  const P = MATS[o.mat]; const M = await maps(o.mat, 1024); const S = M.size;
  const B = o.B, Pm = o.P, W = 2 * B + Pm, Hh = 2 * B + (o.Pv ?? Pm), R = o.R ?? 0, s = o.s ?? 1, depth = o.depth ?? B * 0.6;
  const prof = PROFILES[o.profile || 'moulding']; const ns = (P.ns ?? 1) * (o.ns ?? 1);
  const rgba = new Float32Array(W * Hh * 4); const col = [0, 0, 0];
  const sample = (u, v) => { const x = ((Math.floor(u) % S) + S) % S, y = ((Math.floor(v) % S) + S) % S; return y * S + x; };
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const [sd, gx, gy] = sdBox(x + 0.5, y + 0.5, W, Hh, R); const d = -sd;
    const aOut = clamp(d + 0.5); if (aOut <= 0) continue;
    const aIn = o.fill ? 1 : clamp(0.5 - (d - B)); if (aIn <= 0) continue;
    const t = clamp(d / B); const e = 0.02;
    const hgt = prof(t); const dh = (prof(Math.min(1, t + e)) - prof(Math.max(0, t - e))) / (2 * e) * (depth / B);
    const dl = x + 0.5, dr = W - x - 0.5, dt = y + 0.5, db = Hh - y - 0.5; const m = Math.min(dl, dr, dt, db);
    const side = m === dt ? 0 : m === db ? 2 : m === dl ? 3 : 1;
    const along = side === 0 || side === 2 ? x - B : y - B;
    let ti, swap = false;
    if (o.mitre && d < B) { if (side === 0 || side === 2) ti = sample(along * s, (d + side * 97) * s); else { ti = sample(along * s + 211, (d + side * 61) * s + 377); swap = true; } }
    else ti = sample((x - B) * s, (y - B) * s);
    let mx = 0, my = 0; if (d < B) { mx = dh * gx; my = -dh * gy; }
    let bump = 0, ov = null;
    if (o.extras) { const ex = o.extras(x + 0.5, y + 0.5, side, along, d, W, Hh); if (ex) { bump = ex.h || 0; mx += ex.nx || 0; my += ex.ny || 0; ov = ex.col || null; } }
    let dnx = M.nor[ti * 3] * ns, dny = M.nor[ti * 3 + 1] * ns; if (swap) { const t2 = dnx; dnx = dny; dny = t2; }
    const n = nrm(mx + dnx, my + dny, M.nor[ti * 3 + 2]);
    let ao = (0.55 + 0.45 * M.ao[ti]) * (0.72 + 0.28 * Math.min(1, Math.max(0, hgt + bump)));
    if (o.mitre && d < B) { const a = Math.abs(Math.min(dl, dr) - Math.min(dt, db)); if (a < 1.2 && Math.min(dl, dr) < B + 1 && Math.min(dt, db) < B + 1) ao *= 0.45 + 0.4 * a; }
    if (!o.fill && d > B - 2.5) ao *= 0.55;
    const alb = ov || [M.alb[ti * 3], M.alb[ti * 3 + 1], M.alb[ti * 3 + 2]];
    shadeTexel(col, alb, n, ov ? 0.4 : M.rough[ti], ao, !!P.metal && !ov, ov ? { spec: 0.35, shin: 30, amb: 0.45 } : P);
    grade(col, ov ? null : P.G);
    if (o.edgeWear && P.metal && d < B) { const w = Math.pow(Math.max(0, n[0] * -0.2 + n[1] * 0.2 + (1 - n[2]) * 1.4), 2) * o.edgeWear; col[0] += w * 0.5; col[1] += w * 0.42; col[2] += w * 0.28; }
    if (o.lit) { col[0] *= o.lit; col[1] *= o.lit; col[2] *= o.lit; }
    const i = (y * W + x) * 4; rgba[i] = col[0]; rgba[i + 1] = col[1]; rgba[i + 2] = col[2]; rgba[i + 3] = aOut * aIn;
  }
  return toCanvas(W, Hh, rgba);
}
export function stitches(at, len = 9, gap = 5, w = 2.2) {
  return (x, y, side, along, d) => {
    for (const a of at) {
      const off = d - a; if (Math.abs(off) > w + 1.2) continue;
      const u = ((along % (len + gap)) + (len + gap)) % (len + gap);
      if (u < len) { const c = 1 - (off / w) ** 2; if (c > 0) { const k = 0.7 + 0.3 * c; return { h: 0.5 * c, nx: 0, ny: (side === 0 ? 1 : side === 2 ? -1 : 0) * -off * 0.5, col: [0.52 * k, 0.42 * k, 0.27 * k] }; } }
      else if (Math.abs(off) < w * 0.7 && (u < len + 1.6 || u > len + gap - 1.6)) return { h: -0.6, col: [0.02, 0.015, 0.01] };
    }
    return null;
  };
}
export function rivets(B, r = 6, every = 0, at = B / 2) {
  return (x, y, side, along, d, W, Hh) => {
    let dx = 1e9, dy = 1e9;
    for (const [px, py] of [[B / 2, B / 2], [W - B / 2, B / 2], [B / 2, Hh - B / 2], [W - B / 2, Hh - B / 2]]) if (Math.hypot(x - px, y - py) < Math.hypot(dx, dy)) { dx = x - px; dy = y - py; }
    if (every && d < B) { const u = ((along + every / 2) % every + every) % every - every / 2; const v = d - at; const hz = side === 0 || side === 2; const ex = hz ? u : (side === 1 ? -v : v), ey = hz ? (side === 0 ? v : -v) : u; if (Math.hypot(ex, ey) < Math.hypot(dx, dy)) { dx = ex; dy = ey; } }
    const q = Math.hypot(dx, dy); if (q > r) return null;
    const z = Math.sqrt(1 - (q / r) ** 2); const k = 2.2 / Math.max(z, 0.25);
    return { h: 0.8 * z, nx: (dx / r) * k * 0.6, ny: (-dy / r) * k * 0.6 };
  };
}
export function beads(at, period = 8, r = 2.6) {
  return (x, y, side, along, d) => {
    const u = ((along % period) + period) % period - period / 2, v = d - at; const q = Math.hypot(u, v); if (q > r) return null;
    const hz = side === 0 || side === 2; const z = Math.sqrt(1 - (q / r) ** 2); const k = 1.6 / Math.max(z, 0.3);
    return { h: 0.6 * z, nx: (hz ? u : (side === 3 ? v : -v)) / r * k, ny: -(hz ? (side === 0 ? v : -v) : u) / r * k };
  };
}

// ---------------------------------------------------------------- paper edges (alpha masks for mask-box-image)
export function bakeEdgeMask(kind, B = 48, P = 192, seed = 5) {
  const W = 2 * B + P; const c = canvas(W, W); const g = c.getContext('2d'); const im = g.createImageData(W, W); const D = im.data;
  const depth = kind === 'torn' ? B * 0.55 : kind === 'burnt' ? B * 0.7 : B * 0.32;
  const edge = (u, sd) => {
    const a = fbm(u / 22, sd * 7.3, seed, 4, P / 22);
    if (kind === 'torn') return depth * (0.25 + 0.55 * a + 0.35 * Math.max(0, vnoise(u / 9, sd * 3.1, seed + 3, P / 9) - 0.55));
    if (kind === 'burnt') return depth * (0.15 + 0.85 * fbm(u / 40, sd * 5.7, seed + 11, 4, P / 40));
    return depth * (0.35 + 0.65 * fbm(u / 7, sd * 2.9, seed + 5, 3, P / 7));
  };
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const dl = x + 0.5, dr = W - x - 0.5, dt = y + 0.5, db = W - y - 0.5;
    let v = Math.min(dt - edge(x - B, 0), db - edge(x - B, 2), dl - edge(y - B, 3), dr - edge(y - B, 1));
    const cx = Math.min(dl, dr), cy = Math.min(dt, db); if (cx < B && cy < B) v = Math.min(v, Math.hypot(cx, cy) - depth * (kind === 'deckle' ? 0.8 : 1.4));
    const soft = kind === 'deckle' ? 2.2 : kind === 'burnt' ? 1.6 : 1.1;
    let a = clamp(v / soft + 0.5);
    if (kind === 'torn') { const fib = hash2(x, y, seed) > 0.55 && v > -3 && v < 1 ? 0.5 : 0; a = Math.max(a, fib * clamp(1 + v / 3)); }
    const i = (y * W + x) * 4; D[i] = D[i + 1] = D[i + 2] = 255; D[i + 3] = Math.round(a * 255);
  }
  g.putImageData(im, 0, 0); return c;
}
/** the char (burnt) or the pale fibre lip (torn) that rides on top of the masked edge (border-image over the paper) */
export function bakeEdgeOverlay(kind, B = 48, P = 192, seed = 5) {
  const W = 2 * B + P; const c = canvas(W, W); const g = c.getContext('2d'); const im = g.createImageData(W, W); const D = im.data;
  const depth = kind === 'torn' ? B * 0.55 : B * 0.7;
  const edge = (u, sd) => (kind === 'torn' ? depth * (0.25 + 0.55 * fbm(u / 22, sd * 7.3, seed, 4, P / 22) + 0.35 * Math.max(0, vnoise(u / 9, sd * 3.1, seed + 3, P / 9) - 0.55)) : depth * (0.15 + 0.85 * fbm(u / 40, sd * 5.7, seed + 11, 4, P / 40)));
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const dl = x + 0.5, dr = W - x - 0.5, dt = y + 0.5, db = W - y - 0.5;
    let v = Math.min(dt - edge(x - B, 0), db - edge(x - B, 2), dl - edge(y - B, 3), dr - edge(y - B, 1));
    const cx = Math.min(dl, dr), cy = Math.min(dt, db); if (cx < B && cy < B) v = Math.min(v, Math.hypot(cx, cy) - depth * 1.4);
    if (v < -1) continue; const i = (y * W + x) * 4;
    if (kind === 'torn') { const k = clamp(1 - v / 3.5); if (k <= 0) continue; D[i] = 255; D[i + 1] = 247; D[i + 2] = 226; D[i + 3] = Math.round(170 * k * (0.6 + 0.4 * hash2(x, y, 4))); continue; }
    const k = clamp(1 - v / 16); if (k <= 0) continue; const n = fbm(x / 6, y / 6, seed + 50, 3);
    const ch = clamp(1 - v / 5);
    D[i] = 40 * ch + 110 * (1 - ch); D[i + 1] = 22 * ch + 62 * (1 - ch); D[i + 2] = 10 * ch + 26 * (1 - ch); D[i + 3] = Math.round(255 * Math.min(1, k * (0.6 + 0.4 * n) * 0.9 + ch * 0.5));
  }
  g.putImageData(im, 0, 0); return c;
}

// ---------------------------------------------------------------- jobs
export const MAT_JOBS = {};
const webp = (p, c) => out(p, c, 'image/webp', 0.88);
const png = (p, c) => out(p, c, 'image/png');
/** age: low-frequency blotches and a few foxing spots, seamless (periodic noise) */
const mottle = (k, seed) => (rgba, S) => {
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S; const a = fbm(u * 4, v * 4, seed, 4, 4), b = fbm(u * 16, v * 16, seed + 5, 3, 16), f = fbm(u * 40, v * 40, seed + 9, 2, 40);
    const m = 1 - k * (Math.max(0, a - 0.42) * 0.9 + Math.max(0, b - 0.6) * 0.5) - (f > 0.8 ? (f - 0.8) * 1.4 * k : 0);
    const i = (y * S + x) * 4; rgba[i] *= m; rgba[i + 1] *= m * (0.985 + 0.015 * m); rgba[i + 2] *= m * (0.96 + 0.04 * m);
  }
};
const EXTRA = { blueprint: blueprintGrid, parch: mottle(0.55, 11), poster: mottle(0.75, 17) };
for (const k of Object.keys(MATS)) MAT_JOBS['mat:' + k] = async () => [webp(`public/ui/tex/${k}.webp`, await bakeTile(k, EXTRA[k] || null))];
MAT_JOBS['mat:strap'] = async () => [png('public/ui/tex/strap.png', await bakeBevel({ mat: 'leather', B: 30, P: 2, Pv: 128, R: 6, s: 2, profile: 'pillow', depth: 6, fill: true, extras: stitches([9], 9, 5, 1.8) }))];
MAT_JOBS['mat:glass'] = async () => { // rain on glass: droplets where the slate's roughness pools, a lit cap and a dark refracting rim
  const M = await maps('stone', 1024); const s = M.size; const c = canvas(s, s); const g = c.getContext('2d'); const im = g.createImageData(s, s); const D = im.data;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const r = M.rough[y * s + x]; if (r > 0.4) continue; const up = M.rough[((y + s - 2) % s) * s + x], dn = M.rough[((y + 2) % s) * s + x]; const i = (y * s + x) * 4;
    if (up > 0.4) { D[i] = 236; D[i + 1] = 248; D[i + 2] = 255; D[i + 3] = 150; } else if (dn > 0.4) { D[i] = 10; D[i + 1] = 24; D[i + 2] = 34; D[i + 3] = 90; } else { D[i] = 160; D[i + 1] = 196; D[i + 2] = 214; D[i + 3] = 34; }
  }
  g.putImageData(im, 0, 0); return [png('public/ui/tex/glass.png', c)];
};
// 9-slice frames, baked at 2x their CSS border (CSS: border-image: url() <2B> / <B>px round)
const FR = (name, o) => { MAT_JOBS['frame:' + name] = async () => [png(`public/ui/frame/${name}.png`, await bakeBevel(o))]; };
FR('wood', { mat: 'frame', B: 40, P: 256, s: 2, R: 6, profile: 'moulding', depth: 20, mitre: true });
FR('brass', { mat: 'brass', B: 20, P: 128, s: 2, R: 6, profile: 'trim', depth: 9, edgeWear: 0.35 });
FR('gold', { mat: 'gold', B: 32, P: 128, s: 2, R: 6, profile: 'trim', depth: 12, edgeWear: 0.4, extras: beads(16, 8, 2.8) });
FR('iron', { mat: 'iron', B: 24, P: 128, s: 2, R: 4, profile: 'band', depth: 8, extras: rivets(24, 5.5, 64, 12) });
FR('leather', { mat: 'leather-dark', B: 32, P: 128, s: 2, R: 10, profile: 'pillow', depth: 10, extras: stitches([12], 9, 5) });
FR('rope', { mat: 'rope', B: 28, P: 128, s: 2, R: 12, profile: 'round', depth: 14, extras: (x, y, side, along, d) => { const tw = ((along + d * 1.3) % 16 + 16) % 16; const hz = side === 0 || side === 2; const k = Math.sin((tw / 16) * Math.PI * 2) * 1.4; return { h: 0, nx: hz ? k : 0.4 * k, ny: hz ? 0.4 * k : k }; } });
FR('paper', { mat: 'parch', B: 24, P: 128, s: 1, R: 0, profile: 'band', depth: 2, extras: (x, y, side, along, d) => (Math.abs(d - 12) < 2 && ((along % 12) + 12) % 12 < 8 ? { h: 0.2, col: [0.42, 0.07, 0.05] } : null) });
// plates (centre filled): buttons, plaques, tabs; -hot (lit) and -down (sunk: the face recedes, the light flips)
const PL = (name, o) => { MAT_JOBS['frame:' + name] = async () => [png(`public/ui/frame/${name}.png`, await bakeBevel(o)), png(`public/ui/frame/${name}-hot.png`, await bakeBevel({ ...o, lit: 1.22 })), png(`public/ui/frame/${name}-down.png`, await bakeBevel({ ...o, depth: -o.depth * 0.7, lit: 0.9 }))]; };
PL('plate-brass', { mat: 'brass', B: 24, P: 256, Pv: 32, s: 2, R: 10, profile: 'round', depth: 14, fill: true, edgeWear: 0.5 });
PL('plate-gold', { mat: 'gold', B: 24, P: 256, Pv: 32, s: 2, R: 10, profile: 'round', depth: 14, fill: true, edgeWear: 0.5 });
PL('plate-iron', { mat: 'iron', B: 24, P: 256, Pv: 32, s: 2, R: 8, profile: 'chamfer', depth: 12, fill: true, extras: rivets(24, 5.5) });
PL('plate-wood', { mat: 'veneer', B: 24, P: 256, Pv: 32, s: 2, R: 10, profile: 'round', depth: 12, fill: true });
PL('plate-red', { mat: 'leather-red', B: 24, P: 256, Pv: 32, s: 2, R: 10, profile: 'pillow', depth: 10, fill: true, extras: stitches([8], 7, 4, 1.8) });
PL('plate-leather', { mat: 'leather', B: 24, P: 256, Pv: 32, s: 2, R: 10, profile: 'pillow', depth: 10, fill: true, extras: stitches([8], 7, 4, 1.8) });
PL('plate-black', { mat: 'leather-black', B: 24, P: 256, Pv: 32, s: 2, R: 10, profile: 'pillow', depth: 10, fill: true, extras: stitches([8], 7, 4, 1.8) });
for (const k of ['torn', 'burnt', 'deckle']) MAT_JOBS['mask:' + k] = async () => [png(`public/ui/mask/${k}.png`, bakeEdgeMask(k))];
MAT_JOBS['mask:overlays'] = async () => [png('public/ui/frame/burnt.png', bakeEdgeOverlay('burnt')), png('public/ui/frame/torn.png', bakeEdgeOverlay('torn'))];

// PBR map sets for the 3D models built in code (glyph reliefs, coins, chain, needle...): full source resolution (1K) JPEG
export const PBR = { brass: 'acg/Metal048B', gold: 'acg/Metal048C', iron: 'acg/Metal054A', rust: 'acg/Metal056C', wood: 'ph/wood_table_worn', darkwood: 'ph/dark_wood', leather: 'ph/fabric_leather_02', leatherred: 'ph/brown_leather', canvas: 'ph/rough_linen', velvet: 'ph/velour_velvet', paper: 'acg/Paper003' };
for (const [k, src] of Object.entries(PBR)) MAT_JOBS['pbr:' + k] = async () => {
  const outs = [];
  for (const m of ['diff', 'nor', 'rough']) { try { const im = await loadImg(`/tools/ui-assets/.cache/${src}/${m}.jpg`); outs.push(out(`public/ui/pbr/${k}/${m}.jpg`, resize(im, im.naturalWidth || 1024, im.naturalHeight || 1024), 'image/jpeg', 0.88)); } catch { /* optional map */ } }
  return outs;
};
