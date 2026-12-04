// Materials as pixel art. Real CC0 photo textures (albedo + normal + roughness + AO) are lit by one key light from the
// upper left at full resolution, graded, box-downsampled to art resolution, hue-shifted and palette-quantised (Oklab
// k-means): the tiles keep the photo's grain, knots, pores and wear, but read as hand-placed pixel clusters.
// Frames, plates and hardware are height fields lit per art pixel through the same material maps, so bevels come out
// as clean stepped ramps. Everything is shown in-game at 2 CSS px per art pixel with image-rendering: pixelated.
import { loadMaps, out, canvas, vnoise, hash2, clamp, smooth, l2s } from './img.js';
import { quantise, boxDown, sharpen, hueShift, palette, mapTo, indexedCanvas } from './quant.js';
import { glyphMask } from './glyph.js';

const nrm = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
export const LIGHT = nrm(-0.5, 0.62, 0.6);
const H = nrm(LIGHT[0], LIGHT[1], LIGHT[2] + 1);
const SOFT = nrm(-0.42, 0.58, 0.7); // the studio softbox the metals reflect

/** shade one texel into `o` (linear rgb) */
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
/** exposure, tint, saturation, contrast (linear, in place on o) */
export function grade(o, G) {
  if (!G) return o;
  let r = o[0] * (G.exp ?? 1), g = o[1] * (G.exp ?? 1), b = o[2] * (G.exp ?? 1);
  if (G.tint) { r *= G.tint[0]; g *= G.tint[1]; b *= G.tint[2]; }
  if (G.sat != null) { const l = 0.2126 * r + 0.7152 * g + 0.0722 * b; r = l + (r - l) * G.sat; g = l + (g - l) * G.sat; b = l + (b - l) * G.sat; }
  if (G.con != null) { const m = 0.18; r = m * Math.pow(Math.max(r, 1e-5) / m, G.con); g = m * Math.pow(Math.max(g, 1e-5) / m, G.con); b = m * Math.pow(Math.max(b, 1e-5) / m, G.con); }
  o[0] = Math.max(0, r); o[1] = Math.max(0, g); o[2] = Math.max(0, b); return o;
}

// ---------------------------------------------------------------- material table
// src: cache dir · art: tile size in art px (the whole 1k photo) · K: palette size · ns: normal strength · amb: ambient
// share · spec/shin: dielectric sheen · metal: reflect the studio · G: grade
export const MATS = {
  walnut: { src: 'ph/wood_table_worn', art: 128, K: 16, ns: 1.2, spec: 0.22, G: { exp: 0.62, sat: 0.92, tint: [1, 0.93, 0.86], con: 1.08 } },
  oak: { src: 'ph/wood_cabinet_worn_long', art: 128, K: 16, ns: 1.2, spec: 0.2, G: { exp: 0.78, sat: 0.86, con: 1.05 } },
  teak: { src: 'ph/wood_floor_deck', art: 128, K: 16, ns: 1.1, spec: 0.2, G: { exp: 0.72, sat: 0.72, tint: [1, 0.9, 0.82], con: 1.05 } },
  drift: { src: 'ph/weathered_planks', art: 128, K: 16, ns: 1.2, spec: 0.12, G: { exp: 1.05, sat: 0.7 } },
  deck: { src: 'ph/dark_wooden_planks', art: 128, K: 16, ns: 1.2, spec: 0.12, G: { exp: 1.0, sat: 0.9, tint: [1, 0.95, 0.88] } },
  frame: { src: 'ph/dark_wood', art: 128, K: 16, ns: 1.0, spec: 0.3, G: { exp: 0.62, sat: 0.85, con: 1.1 } },
  veneer: { src: 'ph/smoked_walnut_veneer', art: 128, K: 16, ns: 1.0, spec: 0.3, G: { exp: 0.62, sat: 0.9, tint: [0.95, 0.82, 0.68], con: 1.15 } },
  brass: { src: 'acg/Metal048B', art: 64, K: 12, ns: 1.0, metal: 1, env: 1.05, G: { exp: 0.82, sat: 0.78, tint: [1.0, 0.82, 0.52], con: 1.05 } },
  gold: { src: 'acg/Metal048C', art: 64, K: 12, ns: 1.0, metal: 1, env: 1.15, G: { exp: 0.9, sat: 0.95, tint: [1.0, 0.86, 0.5] } },
  bronze: { src: 'acg/Metal047B', art: 64, K: 12, ns: 1.0, metal: 1, env: 1.0, G: { exp: 0.95, sat: 0.8 } },
  iron: { src: 'acg/Metal054A', art: 64, K: 12, ns: 1.2, metal: 1, env: 0.9, G: { exp: 0.36, sat: 0.4, tint: [0.95, 0.97, 1.0], con: 1.1 } },
  rust: { src: 'acg/Metal056C', art: 64, K: 12, ns: 1.2, spec: 0.1, G: { exp: 0.55, sat: 0.75 } },
  leather: { src: 'ph/fabric_leather_02', art: 64, K: 12, ns: 1.3, spec: 0.35, shin: 16, G: { exp: 0.7, sat: 0.9, con: 1.05 } },
  'leather-dark': { src: 'acg/Leather014', art: 64, K: 12, ns: 1.4, spec: 0.3, shin: 16, G: { exp: 0.9, sat: 0.95, con: 1.05 } },
  'leather-black': { src: 'acg/Leather026', art: 64, K: 12, ns: 1.5, spec: 0.35, shin: 18, G: { exp: 1.5, sat: 0.8, tint: [1, 0.95, 0.9] } },
  'leather-red': { src: 'ph/brown_leather', art: 64, K: 12, ns: 1.3, spec: 0.3, shin: 16, G: { exp: 0.9, sat: 1.25, tint: [1.15, 0.55, 0.45], con: 1.05 } },
  quilt: { src: 'acg/Leather034C', art: 64, K: 12, ns: 1.3, spec: 0.3, G: { exp: 1.25, sat: 0.9 } },
  parch: { src: 'acg/Paper006', art: 256, K: 16, ns: 1.3, spec: 0.06, amb: 0.62, G: { exp: 0.86, sat: 0.82, tint: [1, 0.95, 0.84] } },
  poster: { src: 'acg/Paper003', art: 128, K: 16, ns: 1.6, spec: 0.05, amb: 0.58, G: { exp: 0.84, sat: 1, tint: [0.98, 0.86, 0.64] } },
  paper: { src: 'acg/Paper001', art: 64, K: 12, ns: 1.2, spec: 0.04, amb: 0.6, G: { exp: 0.9, tint: [1, 0.97, 0.9] } },
  blueprint: { src: 'acg/Paper001', art: 64, K: 10, ns: 1.4, spec: 0.04, amb: 0.6, G: { exp: 0.42, sat: 1, tint: [0.42, 0.72, 1.35], con: 1.05 } },
  canvas: { src: 'ph/rough_linen', art: 64, K: 10, ns: 1.4, spec: 0.05, G: { exp: 0.95, sat: 0.12, tint: [1.0, 0.94, 0.82] } },
  rope: { src: 'ph/rough_linen', art: 64, K: 10, ns: 1.6, spec: 0.05, G: { exp: 0.62, sat: 0.6, tint: [1.0, 0.78, 0.5] } },
  velvet: { src: 'ph/velour_velvet', art: 64, K: 10, ns: 1.0, spec: 0.05, G: { exp: 0.55, sat: 0.95, tint: [0.9, 0.8, 0.82] } },
  stone: { src: 'ph/slate_floor', art: 128, K: 14, ns: 1.2, spec: 0.25, G: { exp: 0.8, sat: 0.6 } },
  wax: { src: 'ph/brown_leather', art: 64, K: 10, ns: 0.4, spec: 0.6, shin: 30, G: { exp: 0.75, sat: 1.4, tint: [1.4, 0.35, 0.28], con: 1.1 } },
};

const cache = new Map();
const memo = async (k, f) => { if (!cache.has(k)) cache.set(k, await f()); return cache.get(k); };
const rawMaps = (src) => memo('raw:' + src, () => loadMaps(src, 1024));

/** the material lit at 1k and graded (linear rgb) */
async function litFull(name) {
  return memo('lit:' + name, async () => {
    const P = MATS[name]; const M = await rawMaps(P.src); const N = M.size * M.size; const rgb = new Float32Array(N * 3); const o = [0, 0, 0]; const ns = P.ns ?? 1;
    for (let i = 0; i < N; i++) {
      const n = nrm(M.nor[i * 3] * ns, M.nor[i * 3 + 1] * ns, M.nor[i * 3 + 2]);
      shadeTexel(o, [M.alb[i * 3], M.alb[i * 3 + 1], M.alb[i * 3 + 2]], n, M.rough[i], 0.35 + 0.65 * M.ao[i], !!P.metal, P); grade(o, P.G);
      rgb[i * 3] = o[0]; rgb[i * 3 + 1] = o[1]; rgb[i * 3 + 2] = o[2];
    }
    return rgb;
  });
}
/** the maps at art resolution (normals renormalised) for lighting new shapes per art pixel */
export async function artMaps(name, s = MATS[name].art) {
  return memo(`art:${name}@${s}`, async () => {
    const M = await rawMaps(MATS[name].src); const f = M.size / s;
    const alb = boxDown(M.alb, M.size, M.size, f, 3), nor = boxDown(M.nor, M.size, M.size, f, 3);
    const rough = boxDown(M.rough, M.size, M.size, f, 1), ao = boxDown(M.ao, M.size, M.size, f, 1);
    for (let i = 0; i < s * s; i++) { const n = nrm(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]); nor[i * 3] = n[0]; nor[i * 3 + 1] = n[1]; nor[i * 3 + 2] = n[2]; }
    return { s, alb, nor, rough, ao };
  });
}

/** a tile: lit at 1k, downsampled to art px, hue-shifted, sharpened, quantised. Returns { canvas, rgb, idx, pal, s } */
export async function bakeTile(name) {
  return memo('tile:' + name, async () => {
    const P = MATS[name]; const full = await litFull(name); const s = P.art;
    let rgb = boxDown(full, 1024, 1024, 1024 / s, 3); hueShift(rgb, 1); rgb = sharpen(rgb, s, s, P.sharp ?? 0.45, true);
    if (name === 'blueprint') blueprintGrid(rgb, s);
    const q = quantise(rgb, s, s, P.K, { seed: 11, dither: P.dither ?? 0 });
    return { ...q, rgb, s };
  });
}
function blueprintGrid(rgb, s) { // the drafting grid, printed into the paper before it is quantised
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const major = x % 32 === 0 || y % 32 === 0, minor = (x % 8 === 0 && y % 2 === 0) || (y % 8 === 0 && x % 2 === 0);
    if (!major && !minor) continue; const k = major ? 1.9 : 1.35; const i = (y * s + x) * 3;
    rgb[i] = rgb[i] * k + 0.02; rgb[i + 1] = rgb[i + 1] * k + 0.04; rgb[i + 2] = rgb[i + 2] * k + 0.06;
  }
}

// ---------------------------------------------------------------- height-field shapes lit per art pixel
// sdf of a rounded box (negative inside) + outward gradient
function sdBox(x, y, w, h, r) {
  const px = x - w / 2, py = y - h / 2; const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0); const outside = Math.hypot(ox, oy); const inside = Math.min(Math.max(qx, qy), 0);
  let gx, gy;
  if (outside > 0) { gx = (ox / outside) * Math.sign(px); gy = (oy / outside) * Math.sign(py); }
  else if (qx > qy) { gx = Math.sign(px); gy = 0; } else { gx = 0; gy = Math.sign(py); }
  return [outside + inside - r, gx, gy];
}
/** bevel profiles over t = 0 (outer edge) .. 1 (inner edge) */
export const PROFILES = {
  moulding(t) { // outer round, flat, cove, bead, step down to the panel
    if (t < 0.25) { const u = 1 - t / 0.25; return Math.sqrt(Math.max(0, 1 - u * u)); }
    if (t < 0.5) return 1;
    if (t < 0.65) return 1 - 0.45 * smooth(0.5, 0.65, t);
    if (t < 0.88) return 0.55 + 0.25 * Math.sin(Math.PI * (t - 0.65) / 0.23);
    return 0.55 * (1 - smooth(0.88, 1.0, t));
  },
  trim(t) { return Math.pow(Math.sin(Math.PI * clamp(t)), 0.7); },
  pillow(t) { return smooth(0, 0.35, t) * (0.8 + 0.2 * smooth(1, 0.6, t)); },
  chamfer(t) { return Math.min(1, t / 0.4); },
  round(t) { const u = 1 - Math.min(1, t / 0.6); return Math.sqrt(Math.max(0, 1 - u * u)); },
  band(t) { return smooth(0, 0.25, t) * smooth(1, 0.75, t); },
};
const per = (u, P) => ((u % P) + P) % P;

/**
 * 9-slice piece at art resolution. B: border (art px), P: middle period (a divisor of the material's art size keeps the
 * grain seamless), R: corner radius, profile + depth (px): the bevel, fill: plate (centre kept), mitre: wood grain turns
 * at the corners, extras(x, y, side, along, d, W, H) -> { h, nx, ny, col, mat } decorations (rivets, stitches, beads).
 * Returns { rgb, a, w, h } (linear) for quantising.
 */
export async function bevel(o) {
  const P = MATS[o.mat]; const A = await artMaps(o.mat); const S = A.s;
  const B = o.B, Pm = o.P, W = 2 * B + Pm, Hh = 2 * B + (o.Pv ?? Pm), R = o.R ?? 0, depth = o.depth ?? B * 0.4;
  const prof = PROFILES[o.profile || 'moulding']; const ns = (P.ns ?? 1) * (o.ns ?? 1.6);
  const rgb = new Float32Array(W * Hh * 3), a = new Float32Array(W * Hh); const col = [0, 0, 0];
  const tex = (u, v) => per(Math.floor(v), S) * S + per(Math.floor(u), S);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    let cov = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const d = -sdBox(x + (i + 0.5) / 4, y + (j + 0.5) / 4, W, Hh, R)[0]; if (d > 0 && (o.fill || d < B)) cov++; }
    if (cov < 8) continue;
    const [sd, gx, gy] = sdBox(x + 0.5, y + 0.5, W, Hh, R); const d = -sd;
    const t = clamp(d / B); const e = 0.04; const inBorder = d < B;
    const hgt = inBorder ? prof(t) : prof(1);
    const slope = inBorder ? (prof(Math.min(1, t + e)) - prof(Math.max(0, t - e))) / (2 * e) * (depth / B) : 0;
    const dl = x + 0.5, dr = W - x - 0.5, dt = y + 0.5, db = Hh - y - 0.5; const m = Math.min(dl, dr, dt, db);
    const side = m === dt ? 0 : m === db ? 2 : m === dl ? 3 : 1; // 0 top 1 right 2 bottom 3 left
    const along = side === 0 || side === 2 ? x - B : y - B;
    let ti, swap = false;
    if (o.mitre && inBorder) { if (side === 0 || side === 2) ti = tex(along, d + side * 37); else { ti = tex(along + 71, d + side * 29); swap = true; } }
    else ti = tex(x - B, y - B);
    let mx = slope * gx, my = -slope * gy, bump = 0, ov = null, omat = null;
    if (o.extras) { const ex = o.extras(x + 0.5, y + 0.5, side, along, d, W, Hh); if (ex) { bump = ex.h || 0; mx += ex.nx || 0; my += ex.ny || 0; ov = ex.col || null; omat = ex.mat || null; } }
    let dnx = A.nor[ti * 3] * ns, dny = A.nor[ti * 3 + 1] * ns; if (swap) { const t2 = dnx; dnx = dny; dny = t2; }
    const n = nrm(mx + dnx, my + dny, A.nor[ti * 3 + 2]);
    let ao = (0.6 + 0.4 * A.ao[ti]) * (0.7 + 0.3 * Math.min(1, Math.max(0, hgt + bump)));
    if (o.mitre && inBorder) { const k = Math.abs(Math.min(dl, dr) - Math.min(dt, db)); if (k < 0.75 && Math.min(dl, dr) < B && Math.min(dt, db) < B) ao *= 0.55; }
    if (!o.fill && d > B - 1) ao *= 0.5; // the contact shadow where the panel sits
    if (d < 1) ao *= 0.62; // the outer edge falls away
    const alb = ov || [A.alb[ti * 3], A.alb[ti * 3 + 1], A.alb[ti * 3 + 2]];
    const PP = omat ? MATS[omat] : ov ? { spec: 0.35, shin: 30, amb: 0.45 } : P;
    shadeTexel(col, alb, n, ov ? 0.45 : A.rough[ti], ao, !!PP.metal && !ov, PP); grade(col, ov ? null : PP.G);
    if (o.edgeWear && P.metal && inBorder) { const w = Math.pow(Math.max(0, (1 - n[2]) * 1.6 - n[0] * 0.2 + n[1] * 0.2), 2) * o.edgeWear; col[0] += w * 0.5; col[1] += w * 0.42; col[2] += w * 0.28; }
    const k = y * W + x; rgb[k * 3] = col[0]; rgb[k * 3 + 1] = col[1]; rgb[k * 3 + 2] = col[2]; a[k] = 1;
  }
  return { rgb, a, w: W, h: Hh };
}
// stitching along a leather band at distance `at` from the outer edge: thread dashes + needle holes
export function stitches(at, len = 4, gap = 2) {
  return (x, y, side, along, d) => {
    for (const s of at) {
      if (Math.abs(d - s) > 0.75) continue;
      if (per(Math.floor(along), len + gap) < len) return { h: 0.4, col: [0.5, 0.4, 0.26] };
      return { h: -0.5, col: [0.03, 0.02, 0.015] };
    }
    return null;
  };
}
// dome rivets at the corners, plus every `every` px along the sides at distance `at` from the edge
export function rivets(B, r = 2.2, every = 0, at = B / 2) {
  return (x, y, side, along, d, W, H) => {
    let dx = 1e9, dy = 1e9;
    for (const [px, py] of [[B / 2, B / 2], [W - B / 2, B / 2], [B / 2, H - B / 2], [W - B / 2, H - B / 2]]) if (Math.hypot(x - px, y - py) < Math.hypot(dx, dy)) { dx = x - px; dy = y - py; }
    if (every && d < B) { const u = per(along + every / 2, every) - every / 2; const v = d - at; const horiz = side === 0 || side === 2; const ex = horiz ? u : (side === 1 ? -v : v), ey = horiz ? (side === 0 ? v : -v) : u; if (Math.hypot(ex, ey) < Math.hypot(dx, dy)) { dx = ex; dy = ey; } }
    const q = Math.hypot(dx, dy); if (q > r) return null;
    const z = Math.sqrt(1 - (q / r) ** 2); const k = 1.6 / Math.max(z, 0.3);
    return { h: 0.8 * z, nx: (dx / r) * k, ny: (-dy / r) * k };
  };
}
// a raised bead course (gold frames)
export function beads(at, period = 4) {
  return (x, y, side, along, d) => {
    if (Math.abs(d - at) > 1.2) return null; const u = per(along, period) - period / 2; const v = d - at; if (Math.hypot(u, v) > 1.4) return null;
    const horiz = side === 0 || side === 2;
    return { h: 0.6, nx: (horiz ? u : (side === 3 ? v : -v)) * 0.9, ny: -(horiz ? (side === 0 ? v : -v) : u) * 0.9 };
  };
}
export function finish(img, K, seed = 5) { return quantise(img.rgb, img.w, img.h, K, { alpha: img.a, seed }).canvas; }

// ---------------------------------------------------------------- sprites: small lit height fields
/**
 * fn(x, y) at sub-pixel positions -> null (empty) or { h (px), mat?, col?, ao? }. Normals from the height field.
 * Coverage is 4x4 supersampled; returns { rgb, a, w, h }.
 */
export async function sprite(w, h, fn, matName, o = {}) {
  const A = await artMaps(matName); const P = MATS[matName]; const rgb = new Float32Array(w * h * 3), a = new Float32Array(w * h); const col = [0, 0, 0];
  const hAt = (x, y) => { const v = fn(x, y); return v ? v.h : null; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let cov = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (fn(x + (i + 0.5) / 4, y + (j + 0.5) / 4)) cov++;
    if (cov < 8) continue;
    const cx = x + 0.5, cy = y + 0.5; const v = fn(cx, cy) || fn(cx + 0.25, cy + 0.25) || fn(cx - 0.25, cy - 0.25) || { h: 0 };
    const e = 0.5; const edgeH = v.h - 0.8;
    const hx0 = hAt(cx - e, cy) ?? edgeH, hx1 = hAt(cx + e, cy) ?? edgeH, hy0 = hAt(cx, cy - e) ?? edgeH, hy1 = hAt(cx, cy + e) ?? edgeH;
    const k = o.k ?? 1; const MP = v.mat ? MATS[v.mat] : P; const MA = v.mat ? await artMaps(v.mat) : A;
    const ti = per(y + (o.oy ?? 0), MA.s) * MA.s + per(x + (o.ox ?? 0), MA.s); const ns = (MP.ns ?? 1) * 0.8;
    const n = nrm(-(hx1 - hx0) * k + MA.nor[ti * 3] * ns, (hy1 - hy0) * k + MA.nor[ti * 3 + 1] * ns, 1);
    const alb = v.col || [MA.alb[ti * 3], MA.alb[ti * 3 + 1], MA.alb[ti * 3 + 2]];
    shadeTexel(col, alb, n, v.col ? 0.4 : MA.rough[ti], (v.ao ?? 1) * (0.75 + 0.25 * MA.ao[ti]), !!MP.metal && !v.col, v.col ? { spec: 0.4, shin: 30, amb: 0.45 } : MP);
    if (!v.col) grade(col, MP.G);
    const q = y * w + x; rgb[q * 3] = col[0]; rgb[q * 3 + 1] = col[1]; rgb[q * 3 + 2] = col[2]; a[q] = 1;
  }
  return { rgb, a, w, h };
}
const dome = (q, r, hgt = 1) => (q > r ? null : hgt * Math.sqrt(1 - (q / r) ** 2));
const capsule = (x, y, ax, ay, bx, by) => { const px = x - ax, py = y - ay, vx = bx - ax, vy = by - ay; const t = clamp((px * vx + py * vy) / (vx * vx + vy * vy)); return Math.hypot(px - vx * t, py - vy * t); };

function screwFn(cx, cy, r, slotAngle = 0.7) {
  return (x, y) => {
    const q = Math.hypot(x - cx, y - cy); const hh = dome(q, r, 1.4); if (hh == null) return null;
    const u = (x - cx) * Math.cos(slotAngle) + (y - cy) * Math.sin(slotAngle), v = -(x - cx) * Math.sin(slotAngle) + (y - cy) * Math.cos(slotAngle);
    return Math.abs(v) < 0.45 && Math.abs(u) < r * 0.8 ? { h: hh - 0.9, ao: 0.5 } : { h: hh };
  };
}
export const SPRITES = {
  async screw() { return finish(await sprite(7, 7, screwFn(3.5, 3.5, 3.4), 'brass'), 8); },
  async 'screw-iron'() { return finish(await sprite(7, 7, screwFn(3.5, 3.5, 3.4, 2.3), 'iron'), 8); },
  async nail() { return finish(await sprite(5, 5, (x, y) => { const hh = dome(Math.hypot(x - 2.5, y - 2.5), 2.4, 1.2); return hh == null ? null : { h: hh }; }, 'iron'), 6); },
  async rivet() { return finish(await sprite(4, 4, (x, y) => { const hh = dome(Math.hypot(x - 2, y - 2), 1.95, 1.2); return hh == null ? null : { h: hh }; }, 'brass'), 5); },
  async bracket() { // a cast corner bracket (top-left orientation) with a screw
    const scr = screwFn(7.5, 7.5, 2.6, 0.4);
    return finish(await sprite(22, 22, (x, y) => {
      if (Math.hypot(x - 7.5, y - 7.5) < 2.6) { const s = scr(x, y); return { h: 2.2 + s.h, ao: s.ao }; }
      const arm1 = capsule(x, y, 4.5, 4.5, 19, 4.5) - (3.8 - Math.max(0, x - 13) * 0.35), arm2 = capsule(x, y, 4.5, 4.5, 4.5, 19) - (3.8 - Math.max(0, y - 13) * 0.35);
      const d = Math.min(arm1, arm2, Math.hypot(x - 7.5, y - 7.5) - 5.2); if (d > 0) return null;
      const ring = Math.abs(Math.hypot(x - 7.5, y - 7.5) - 3.6) < 0.5 ? -0.5 : 0;
      return { h: Math.min(2.2, -d * 1.1) + ring };
    }, 'brass'), 10);
  },
  async buckle() { // a strap buckle: a rounded frame with a prong
    return finish(await sprite(14, 12, (x, y) => {
      const ring = Math.max(sdBox(x, y, 14, 12, 3)[0], -sdBox(x - 3, y - 3, 8, 6, 1.5)[0]);
      if (capsule(x, y, 2, 6, 9, 6) < 0.9) return { h: 2.2, mat: 'iron' };
      if (ring > 0) return null; return { h: Math.min(1.6, -ring * 1.2) };
    }, 'brass'), 10);
  },
  async seal() { // red wax, pressed with a crown
    const M = await glyphMask('crown', 14);
    return finish(await sprite(24, 24, (x, y) => {
      const ang = Math.atan2(y - 12, x - 12); const r = 10.6 + Math.sin(ang * 7 + 1.3) * 0.7 + Math.sin(ang * 3) * 0.4; const q = Math.hypot(x - 12, y - 12); if (q > r) return null;
      let hh = Math.min(2.4, (r - q) * 0.9); if (q < 8.2) hh = 1.3 + (q > 7.4 ? 0.6 : 0);
      const gx = Math.floor(x - 5), gy = Math.floor(y - 5); if (gx >= 0 && gy >= 0 && gx < 14 && gy < 14 && M[gy * 14 + gx]) hh -= 0.9;
      return { h: hh };
    }, 'wax'), 9);
  },
  async medal() { // a brass medallion with a dark leather well (holds a 16 px icon)
    return finish(await sprite(24, 24, (x, y) => {
      const q = Math.hypot(x - 12, y - 12); if (q > 11.6) return null;
      if (q < 8.4) return { h: 0.2, mat: 'leather-black', ao: q > 7.6 ? 0.45 : 1 };
      const notch = [[12, 1.4], [12, 22.6], [1.4, 12], [22.6, 12]].some(([px, py]) => Math.hypot(x - px, y - py) < 1.1) ? 0.6 : 0;
      return { h: 1.5 * Math.sin(Math.PI * (q - 8.4) / 3.2) + notch };
    }, 'brass'), 12);
  },
  async knob() { // a turned scroll-roller finial (15 x 24)
    return finish(await sprite(15, 24, (x, y) => {
      const u = Math.abs(x - 7.5); const prof = [3.6, 5.2, 6.6, 7.1, 6.4, 4.6, 3.4, 4.2, 5.6, 6.2, 5.4, 3.6]; const k = clamp(y / 24) * (prof.length - 1);
      const i = Math.floor(k), f = k - i; const r = prof[i] * (1 - f) + prof[Math.min(prof.length - 1, i + 1)] * f; if (u > r) return null;
      return { h: Math.sqrt(Math.max(0, 1 - (u / r) ** 2)) * r * 0.5 };
    }, 'veneer', { k: 1.2 }), 10);
  },
  async cursor() { return cursorSprite(false); },
  async 'cursor-hot'() { return cursorSprite(true); },
};
async function cursorSprite(hot) {
  const poly = [[1, 1], [1, 14.2], [4.4, 11], [7.2, 15.6], [9.4, 14.4], [6.8, 10.2], [11.4, 10]];
  const inside = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const edge = (x, y) => { let m = 1e9; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) m = Math.min(m, capsule(x, y, poly[j][0], poly[j][1], poly[i][0], poly[i][1])); return m; };
  const img = await sprite(16, 16, (x, y) => (inside(x, y) ? { h: Math.min(1.4, edge(x, y) * 1.1) } : null), hot ? 'gold' : 'brass');
  if (hot) for (let i = 0; i < img.rgb.length; i++) img.rgb[i] *= 1.25;
  const c = finish(img, 7);
  // a 1 px dark rim + shadow so the pointer reads on any background, then 2x for the OS cursor
  const g = c.getContext('2d'); const d = g.getImageData(0, 0, 16, 16); const s = new Uint8ClampedArray(d.data);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const i = (y * 16 + x) * 4; if (s[i + 3]) continue;
    const near = [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => { const X = x + dx, Y = y + dy; return X >= 0 && Y >= 0 && X < 16 && Y < 16 && s[(Y * 16 + X) * 4 + 3]; });
    const sh = x > 0 && y > 0 && s[((y - 1) * 16 + x - 1) * 4 + 3];
    if (near) { d.data[i] = 20; d.data[i + 1] = 10; d.data[i + 2] = 6; d.data[i + 3] = 255; } else if (sh) { d.data[i + 3] = 110; }
  }
  g.putImageData(d, 0, 0);
  const c2 = canvas(32, 32); const g2 = c2.getContext('2d'); g2.imageSmoothingEnabled = false; g2.drawImage(c, 0, 0, 32, 32); return c2;
}

// ---------------------------------------------------------------- frames (9-slice sources; CSS shows them at 2x)
export const FRAMES = {
  wood: { mat: 'frame', B: 10, P: 128, R: 1.5, profile: 'moulding', depth: 4, mitre: true, K: 16 },
  brass: { mat: 'brass', B: 5, P: 64, R: 1.5, profile: 'trim', depth: 2.4, edgeWear: 0.5, K: 10 },
  gold: { mat: 'gold', B: 8, P: 64, R: 1.5, profile: 'trim', depth: 3, edgeWear: 0.5, K: 12, extras: beads(4, 4) },
  iron: { mat: 'iron', B: 6, P: 64, R: 1, profile: 'band', depth: 2, K: 10, extras: rivets(6, 1.7, 16, 3) },
  leather: { mat: 'leather-dark', B: 8, P: 64, R: 2, profile: 'pillow', depth: 2.5, K: 12, extras: stitches([3], 4, 2) },
  rope: { mat: 'rope', B: 7, P: 64, R: 3, profile: 'round', depth: 3, K: 10, extras: (x, y, side, along, d) => { const tw = per(along + d * 1.4, 6); const horiz = side === 0 || side === 2; return { h: 0, nx: (tw < 3 ? 0.7 : -0.7) * (horiz ? 1 : 0.3), ny: (tw < 3 ? 0.5 : -0.5) * (horiz ? 0.3 : 1) }; } },
  paper: { mat: 'parch', B: 6, P: 64, R: 0, profile: 'band', depth: 0.6, K: 10, extras: (x, y, side, along, d) => (Math.abs(d - 3) < 0.75 && per(along, 6) < 4 ? { h: 0.2, col: [0.42, 0.07, 0.05] } : null) },
};
// plates: buttons, title plaques, tabs (centre filled); each also gets -hot (lit) and -down (sunk) states
export const PLATES = {
  'plate-brass': { mat: 'brass', B: 6, P: 64, Pv: 16, R: 2, profile: 'round', depth: 3, fill: true, edgeWear: 0.6, K: 12 },
  'plate-gold': { mat: 'gold', B: 6, P: 64, Pv: 16, R: 2, profile: 'round', depth: 3, fill: true, edgeWear: 0.6, K: 12 },
  'plate-iron': { mat: 'iron', B: 6, P: 64, Pv: 16, R: 1.5, profile: 'chamfer', depth: 3, fill: true, K: 10, extras: rivets(6, 1.6) },
  'plate-wood': { mat: 'veneer', B: 6, P: 128, Pv: 16, R: 2, profile: 'round', depth: 3, fill: true, K: 14 },
  'plate-red': { mat: 'leather-red', B: 6, P: 64, Pv: 16, R: 2, profile: 'pillow', depth: 2.5, fill: true, K: 12, extras: stitches([2.5], 3, 2) },
  'plate-leather': { mat: 'leather', B: 6, P: 64, Pv: 16, R: 2, profile: 'pillow', depth: 2.5, fill: true, K: 12, extras: stitches([2.5], 3, 2) },
  'plate-black': { mat: 'leather-black', B: 6, P: 64, Pv: 16, R: 2, profile: 'pillow', depth: 2.5, fill: true, K: 12, extras: stitches([2.5], 3, 2) },
  'plate-stone': { mat: 'stone', B: 6, P: 64, Pv: 16, R: 1.5, profile: 'chamfer', depth: 3, fill: true, K: 12 },
};

// ---------------------------------------------------------------- paper edges (binary alpha masks + overlays)
function edgeDepth(kind, u, P, seed) {
  if (kind === 'torn') { const a = vnoise(u / 5, 0.5, seed, P / 5), b = vnoise(u / 2, 3.5, seed + 3, P / 2); return 0.5 + a * 3.6 + (b > 0.62 ? 1.6 : 0); }
  if (kind === 'burnt') { const a = vnoise(u / 10, 0.5, seed, P / 10), b = vnoise(u / 4, 3.5, seed + 3, P / 4); return 0.8 + a * 4.2 + b * 1.6; }
  return 0.4 + vnoise(u / 2, 0.5, seed, P / 2) * 1.4;
}
function cornerAware(kind, d, u, x, y, S, b, mid, seed) {
  const side = y < b && d === y ? 0 : x >= S - b && d === S - 1 - x ? 1 : y >= S - b && d === S - 1 - y ? 2 : 3;
  let v = d - edgeDepth(kind, u + side * 7, mid, seed + side);
  const cx = Math.min(x, S - 1 - x), cy = Math.min(y, S - 1 - y);
  if (cx < b && cy < b) { const r = kind === 'burnt' ? 6.5 : kind === 'torn' ? 4.5 : 2; v = Math.min(v, (Math.hypot(cx, cy) - r) * 0.9); }
  return v;
}
function frame9Full(b, mid, fn) {
  const S = b * 2 + mid; const c = canvas(S, S); const g = c.getContext('2d'); const im = g.createImageData(S, S); const D = im.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dl = x, dr = S - 1 - x, dt = y, db = S - 1 - y; const d = Math.min(dl, dr, dt, db);
    const u = d === dt || d === db ? x - b : y - b;
    const v = d >= b ? fn(99, 0, x, y, S) : fn(d, u, x, y, S); if (!v) continue;
    const i = (y * S + x) * 4; D[i] = v[0]; D[i + 1] = v[1]; D[i + 2] = v[2]; D[i + 3] = v[3] ?? 255;
  }
  g.putImageData(im, 0, 0); return c;
}
export function edgeMask(kind, b = 12, mid = 40, seed = 5) { return frame9Full(b, mid, (d, u, x, y, S) => (d === 99 || cornerAware(kind, d, u, x, y, S, b, mid, seed) >= 0 ? [255, 255, 255, 255] : null)); }
export function burntOverlay(b = 12, mid = 40, seed = 5) {
  return frame9Full(b, mid, (d, u, x, y, S) => {
    if (d === 99) return null; const e = cornerAware('burnt', d, u, x, y, S, b, mid, seed); if (e < 0) return null;
    if (e < 1.2) return [20, 8, 6, 255]; if (e < 2.4) return hash2(x, y, 9) > 0.8 ? [70, 30, 12, 255] : [46, 20, 8, 255];
    if (e < 3.6) return [74, 36, 16, 208]; if (e < 6.5) return [90, 52, 20, Math.round(150 - (e - 3.6) * 40)]; return null;
  });
}
export function tornOverlay(b = 12, mid = 40, seed = 5) {
  return frame9Full(b, mid, (d, u, x, y, S) => {
    if (d === 99) return null; const e = cornerAware('torn', d, u, x, y, S, b, mid, seed); if (e < 0) return null;
    if (e < 1) return [255, 246, 220, 176]; if (e < 2) return [106, 74, 40, 64]; return null;
  });
}

// ---------------------------------------------------------------- jobs
const png = (path, c) => out(path, c, 'image/png');
export const MAT_JOBS = {};
const TILES = ['walnut', 'oak', 'teak', 'drift', 'deck', 'frame', 'veneer', 'brass', 'gold', 'iron', 'rust', 'leather', 'leather-dark', 'leather-black', 'leather-red', 'quilt', 'parch', 'poster', 'paper', 'blueprint', 'canvas', 'velvet', 'stone'];
for (const k of TILES) MAT_JOBS['mat:' + k] = async () => [png(`public/ui/tex/${k}.png`, (await bakeTile(k)).canvas)];
MAT_JOBS['mat:strap'] = async () => { // a 16 x 32 leather strap tile with stitched edges (runs vertically)
  const img = await sprite(16, 32, (x, y) => {
    if (x < 0.5 || x > 15.5) return null; const e = Math.min(x, 16 - x);
    return Math.abs(e - 2.5) < 0.6 && per(Math.floor(y), 6) < 4 ? { h: 1.4, col: [0.5, 0.4, 0.26] } : { h: Math.min(1.2, e * 0.6) };
  }, 'leather', { k: 1.4 });
  return [png('public/ui/tex/strap.png', finish(img, 10))];
};
MAT_JOBS['mat:glass'] = async () => { // rain on glass: droplets where the slate's roughness map pools
  const M = await artMaps('stone'); const s = M.s; const c = canvas(s, s); const g = c.getContext('2d'); const im = g.createImageData(s, s); const D = im.data;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const r = M.rough[y * s + x], rn = M.rough[((y + 1) % s) * s + x]; const i = (y * s + x) * 4;
    if (r < 0.42 && hash2(x, y, 3) > 0.35) { const top = rn >= 0.42; D[i] = top ? 210 : 120; D[i + 1] = top ? 236 : 160; D[i + 2] = top ? 255 : 190; D[i + 3] = top ? 110 : 60; }
  }
  g.putImageData(im, 0, 0); return [png('public/ui/tex/glass.png', c)];
};
for (const [k, o] of Object.entries(FRAMES)) MAT_JOBS['frame:' + k] = async () => [png(`public/ui/frame/${k}.png`, finish(await bevel(o), o.K))];
for (const [k, o] of Object.entries(PLATES)) MAT_JOBS['frame:' + k] = async () => {
  const up = await bevel(o); const sunk = await bevel({ ...o, depth: -(o.depth * 0.6) }); // pressed: the face sinks, the light flips
  const pal = palette(up.rgb, up.a, o.K, 5); const map = (img) => indexedCanvas(img.w, img.h, mapTo(img.rgb, img.w, img.h, pal), pal, img.a);
  const hot = { ...up, rgb: up.rgb.map((v) => v * 1.2) };
  const palHot = palette(hot.rgb, hot.a, o.K, 5);
  return [png(`public/ui/frame/${k}.png`, map(up)), png(`public/ui/frame/${k}-hot.png`, indexedCanvas(hot.w, hot.h, mapTo(hot.rgb, hot.w, hot.h, palHot), palHot, hot.a)), png(`public/ui/frame/${k}-down.png`, map(sunk))];
};
for (const k of ['torn', 'burnt', 'deckle']) MAT_JOBS['mask:' + k] = async () => [png(`public/ui/mask/${k}.png`, edgeMask(k))];
MAT_JOBS['mask:overlays'] = async () => [png('public/ui/frame/burnt.png', burntOverlay()), png('public/ui/frame/torn.png', tornOverlay())];
for (const k of Object.keys(SPRITES)) MAT_JOBS['spr:' + k] = async () => [png(`public/ui/spr/${k}.png`, await SPRITES[k]())];

// paper data for paperSheet(): palette + 4-bit indices, embedded in the bundle so sheets paint synchronously
MAT_JOBS['mat:paperdata'] = async () => {
  const tiles = {};
  for (const k of ['parch', 'poster', 'blueprint']) {
    const t = await bakeTile(k); const n = t.s * t.s; const bytes = new Uint8Array(Math.ceil(n / 2));
    for (let i = 0; i < n; i++) bytes[i >> 1] |= (t.idx[i] & 15) << ((i & 1) * 4);
    let bin = ''; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    tiles[k] = { s: t.s, pal: t.pal.map((p) => (l2s(p[0]) << 16) | (l2s(p[1]) << 8) | l2s(p[2])), idx: btoa(bin) };
  }
  const ts = '// GENERATED by tools/ui-assets/bake.mjs (mat:paperdata): pixel-art paper tiles baked from ambientCG Paper006 / Paper003 /\n' +
    '// Paper001 (CC0), as a palette (sRGB 0xRRGGBB, dark -> light) + 4-bit indices (base64), so paperSheet() paints synchronously.\n' +
    'export interface PaperTile { s: number; pal: number[]; idx: string }\n' +
    `export const PAPER: Record<'parch' | 'poster' | 'blueprint', PaperTile> = ${JSON.stringify(tiles)};\n`;
  return [{ path: 'src/ui/gen/paper.ts', text: ts }];
};
