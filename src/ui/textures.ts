// Procedural UI surfaces, painted once at boot into canvases and exposed as CSS custom properties
// (url(data:...)) on :root. Tiles are art-pixel sized and shown at 2x (`image-rendering: pixelated`).
//   tiles  : --tex-oak --tex-walnut --tex-teak --tex-drift --tex-deck --tex-brass --tex-leather --tex-leather-black
//            --tex-parch --tex-poster --tex-blueprint --tex-stone --tex-glass --tex-canvas --tex-strap
//   frames : --frame-wood --frame-brass --frame-leather --frame-paper --frame-gold --frame-iron --frame-rope --frame-burnt
//            (9-slice sources for border-image; slice/width constants in FRAME)
//   masks  : --mask-torn --mask-burnt --mask-deckle (9-slice alpha masks for -webkit-mask-box-image)
//   sprites: --spr-bracket --spr-screw --spr-nail --spr-buckle --spr-seal --spr-rivet ; cursors: --cursor --cursor-hot
// paperSheet(w, h, opts) paints a unique sheet (fibres, stains, folds, torn / burnt edges) for hero pieces.
import { Pix, R, pack, mix, h2, vnoise, fbm, worley, band, sdBox, sdCircle, type Ramp } from './pixel';

const TILE = 128;
const DARK = pack('#0a0507');

// ---------------------------------------------------------------- wood planks (tileable)
export function planks(Rw: Ramp, seed: number, W = TILE, H = TILE): Pix {
  const p = new Pix(W, H); p.wrap = true;
  const hs = [16, 20, 24, 18, 22, 26];
  const rows: { y: number; h: number; o: number; seams: number[]; knots: { x: number; y: number; r: number }[] }[] = [];
  for (let y = 0, i = 0; y < H; i++) {
    let h = hs[Math.floor(h2(i, 3, seed) * hs.length)]; if (y + h > H - 14) h = H - y;
    const s0 = Math.floor(h2(i, 7, seed) * W);
    const seams = [s0, (s0 + 48 + Math.floor(h2(i, 8, seed) * 32)) % W];
    const knots = h2(i, 9, seed) > 0.45 ? [{ x: Math.floor(h2(i, 10, seed) * W), y: 3 + Math.floor(h2(i, 11, seed) * (h - 6)), r: 2.5 + h2(i, 12, seed) * 2.5 }] : [];
    rows.push({ y, h, o: (h2(i, 5, seed) - 0.5) * 1.1, seams, knots }); y += h;
  }
  const n = Rw.length;
  rows.forEach((row, i) => {
    for (let ly = 0; ly < row.h; ly++) for (let x = 0; x < W; x++) {
      const y = row.y + ly;
      // which board (between seams) for a per-board tone
      const [a, b] = row.seams; const inB = a < b ? x >= a && x < b : x >= a || x < b;
      const board = inB ? 1 : 0;
      const bo = (h2(i * 2 + board, 13, seed) - 0.5) * 0.8;
      let kd = 9;
      for (const k of row.knots) { const dx = Math.min(Math.abs(x - k.x), W - Math.abs(x - k.x)); kd = Math.min(kd, Math.hypot(dx / k.r, (ly - k.y) / (k.r * 0.45))); }
      const warp = vnoise(x, ly * 4 + i * 40, 32, seed + 3, W / 32) * 4 + 2.2 / (0.4 + kd * kd);
      const g = vnoise(x, (ly + i * 17) * 6, 16, seed + i, W / 16);
      const stripe = Math.sin((ly + warp) * (6.283 / (3.2 + h2(i, 14, seed) * 1.6)));
      let t = 3.1 + row.o + bo + (g - 0.5) * 1.0 + stripe * 0.42;
      if (kd < 1) t -= 1.6 * (1 - kd) - (Math.sin(kd * 9) > 0.6 ? 0.8 : 0);
      if (ly === 0) t = 0; else if (ly === 1) t = Math.max(t + 1.4, n - 2); else if (ly === row.h - 1) t = Math.min(t - 1.4, 1.6);
      const sx = row.seams.map((s) => ((x - s) % W + W) % W);
      if (ly > 0) for (const d of sx) { if (d === 0) t = 0; else if (d === 1) t = Math.max(t + 1.2, n - 2); else if (d === W - 1) t = Math.min(t, 1.4); }
      p.set(x, y, Rw[band(t, x, y, 0, n - 1)]);
    }
    // nails beside each seam
    for (const s of row.seams) for (const nx of [s + 3, s - 4]) for (const ny of [row.y + 3, row.y + row.h - 4]) {
      if (row.h < 14) continue;
      p.set(nx, ny, R.iron[1]); p.set(nx + 1, ny, R.iron[2]); p.set(nx, ny + 1, R.iron[2]); p.set(nx + 1, ny + 1, R.iron[0]); p.set(nx, ny, R.iron[4]);
    }
    // scuffs: light streaks along the grain
    for (let k = 0; k < 3; k++) {
      const x0 = Math.floor(h2(i, 20 + k, seed) * W), y0 = row.y + 3 + Math.floor(h2(i, 30 + k, seed) * Math.max(1, row.h - 6)), L = 4 + Math.floor(h2(i, 40 + k, seed) * 10);
      for (let j = 0; j < L; j++) p.tone(x0 + j, y0, 1.12);
    }
  });
  return p;
}

// ---------------------------------------------------------------- metal, leather, cloth
export function brass(seed = 3, S = 64, Rm: Ramp = R.brass): Pix {
  const p = new Pix(S, S); p.wrap = true;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = fbm(x, y, 16, 3, seed, S); const sheen = Math.sin(((x + y) / S) * 6.283);
    p.set(x, y, Rm[band(3.5 + (n - 0.5) * 1.4 + sheen * 0.55, x, y, 2, 5)]);
  }
  for (let i = 0; i < 30; i++) { // scratches
    const x0 = h2(i, 1, seed) * S, y0 = h2(i, 2, seed) * S, a = -0.7 + (h2(i, 3, seed) - 0.5) * 0.9, L = 4 + h2(i, 4, seed) * 12, deep = h2(i, 5, seed) > 0.7;
    for (let j = 0; j < L; j++) { const x = Math.round(x0 + Math.cos(a) * j), y = Math.round(y0 + Math.sin(a) * j); if (h2(i, j, seed + 9) < 0.8) { p.tone(x, y, deep ? 0.72 : 1.18); if (deep) p.tone(x, y + 1, 1.15); } }
  }
  for (let i = 0; i < 16; i++) { const x = Math.floor(h2(i, 11, seed) * S), y = Math.floor(h2(i, 12, seed) * S); p.set(x, y, Rm[1]); p.set(x + 1, y + 1, Rm[5]); }
  for (let i = 0; i < 5; i++) { // verdigris
    const x = Math.floor(h2(i, 21, seed) * S), y = Math.floor(h2(i, 22, seed) * S);
    for (let k = 0; k < 4; k++) if (h2(i, k, seed + 4) > 0.3) p.set(x + (k & 1), y + (k >> 1), k === 0 ? '#3a7a64' : '#2a5a4a');
  }
  return p;
}
export function leather(seed = 5, S = 64, Rl: Ramp = R.leather, base = 3.3): Pix {
  const p = new Pix(S, S); p.wrap = true; const n = Rl.length;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const [d1, d2] = worley(x, y, 4, seed, S / 4); const e = d2 - d1;
    const b = fbm(x, y, 32, 3, seed + 1, S);
    let t = base + (b - 0.5) * 1.6 + (d1 < 0.3 ? 0.45 : 0) - (e < 0.1 ? 0.9 : 0);
    p.set(x, y, Rl[band(t, x, y, 1, n - 2)]);
  }
  for (let i = 0; i < 3; i++) { // creases
    let x = h2(i, 1, seed) * S, y = h2(i, 2, seed) * S; const a = (h2(i, 3, seed) - 0.5) * 2;
    for (let j = 0; j < 20; j++) { x += Math.cos(a + Math.sin(j * 0.4) * 0.6); y += Math.sin(a + Math.sin(j * 0.4) * 0.6); p.tone(Math.round(x), Math.round(y), 0.7); p.tone(Math.round(x), Math.round(y) + 1, 1.18); }
  }
  return p;
}
/** woven sailcloth / canvas */
export function canvasCloth(seed = 8, S = 64, Rc: Ramp = R.cream): Pix {
  const p = new Pix(S, S); p.wrap = true;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const weave = ((x >> 1) + (y >> 1)) & 1 ? 0.25 : -0.25; const n = fbm(x, y, 32, 3, seed, S);
    p.set(x, y, Rc[band(3.6 + weave + (n - 0.5) * 1.2 + ((x & 1) && (y & 1) ? -0.4 : 0), x, y, 2, 5)]);
  }
  return p;
}
/** a vertical leather strap tile (16 x 32): stitched both sides */
export function strap(seed = 6): Pix {
  const W = 16, H = 32; const base = leather(seed, 32, R.leather, 3.0); const p = new Pix(W, H); p.wrap = true;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = base.get(x, y);
    if (x === 0 || x === W - 1) c = DARK; else if (x === 1) c = R.leather[5]; else if (x === W - 2) c = R.leather[1];
    else if ((x === 3 || x === W - 4) && y % 4 < 2) c = pack(y % 4 === 0 ? '#f0dcb4' : '#c8a878');
    else if ((x === 3 || x === W - 4) && y % 4 === 3) c = R.leather[0];
    p.set(x, y, c);
  }
  return p;
}

// ---------------------------------------------------------------- papers
export function parchment(seed = 11, S = TILE, Rp: Ramp = R.parch, base = 4.7, rough = 1.0, rings = 2): Pix {
  const p = new Pix(S, S); p.wrap = true; const n = Rp.length;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const a = fbm(x, y, 64, 3, seed, S), b = vnoise(x, y, 8, seed + 5, S / 8);
    p.set(x, y, Rp[band(base + (a - 0.5) * 1.9 * rough + (b - 0.5) * 0.5 * rough, x, y, 2, n - 1)]);
  }
  for (let i = 0; i < (S * S) / 300; i++) { // fibres
    const x = Math.floor(h2(i, 1, seed) * S), y = Math.floor(h2(i, 2, seed) * S), L = 3 + Math.floor(h2(i, 3, seed) * 6), up = h2(i, 4, seed) > 0.45, dy = h2(i, 5, seed) > 0.75 ? 1 : 0;
    for (let k = 0; k < L; k++) p.tone(x + k, y + (k > L / 2 ? dy : 0), up ? 1.07 : 0.93);
  }
  for (let i = 0; i < 4; i++) { // foxing
    const cx = h2(i, 7, seed) * S, cy = h2(i, 8, seed) * S, r = 1.2 + h2(i, 9, seed) * 2.2;
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) { const d = Math.hypot(x, y * 1.1); if (d <= r) p.tone(Math.round(cx + x), Math.round(cy + y), 0.9); else if (d <= r + 1 && ((x + y) & 1)) p.tone(Math.round(cx + x), Math.round(cy + y), 0.94); }
  }
  for (let i = 0; i < rings; i++) { // tide ring (tea stain)
    const cx = h2(i, 15, seed) * S, cy = h2(i, 16, seed) * S, r = 8 + h2(i, 17, seed) * 12, a0 = h2(i, 18, seed) * 6.28;
    for (let a = 0; a < 4.2; a += 0.02) { const rr = r + Math.sin(a * 5) * 0.8; p.tone(Math.round(cx + Math.cos(a + a0) * rr), Math.round(cy + Math.sin(a + a0) * rr), 0.9); }
  }
  return p;
}
export function posterPaper(seed = 17): Pix {
  const p = parchment(seed, TILE, R.poster, 4.4, 1.5);
  for (let i = 0; i < 260; i++) { const x = Math.floor(h2(i, 1, seed + 3) * TILE), y = Math.floor(h2(i, 2, seed + 3) * TILE); p.tone(x, y, h2(i, 3, seed) > 0.5 ? 0.78 : 1.08); }
  for (let i = 0; i < 3; i++) { // blotches
    const cx = h2(i, 5, seed) * TILE, cy = h2(i, 6, seed) * TILE, r = 5 + h2(i, 7, seed) * 9;
    for (let y = -16; y <= 16; y++) for (let x = -16; x <= 16; x++) { const d = Math.hypot(x, y) / r + (vnoise(x + cx, y + cy, 4, seed + i) - 0.5) * 0.6; if (d < 1) p.tone(Math.round(cx + x), Math.round(cy + y), 0.93 - (d < 0.5 ? 0.03 : 0)); }
  }
  return p;
}
export function blueprint(seed = 21, S = 64): Pix {
  const p = new Pix(S, S); p.wrap = true;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = fbm(x, y, 32, 3, seed, S); let t = 3.0 + (n - 0.5) * 0.9;
    if (x % 32 === 0 || y % 32 === 0) t = 5.2; else if ((x % 8 === 0 && y % 2 === 0) || (y % 8 === 0 && x % 2 === 0)) t = 4.3;
    p.set(x, y, R.blue[band(t, x, y, 2, 6)]);
  }
  for (let i = 0; i < 40; i++) p.tone(Math.floor(h2(i, 1, seed) * S), Math.floor(h2(i, 2, seed) * S), 1.15);
  return p;
}
export function stone(seed = 31, S = TILE): Pix {
  const p = new Pix(S, S); p.wrap = true;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = fbm(x, y, 32, 4, seed, S), m = vnoise(x, y, 8, seed + 2, S / 8);
    p.set(x, y, R.stone[band(3.0 + (n - 0.5) * 2.8 + (m - 0.5) * 0.6, x, y, 1, 6)]);
  }
  for (let i = 0; i < 7; i++) { // cracks
    let x = h2(i, 1, seed) * S, y = h2(i, 2, seed) * S, a = h2(i, 3, seed) * 6.28; const L = 18 + h2(i, 4, seed) * 26;
    for (let j = 0; j < L; j++) {
      a += (h2(i, j, seed + 5) - 0.5) * 0.9; x += Math.cos(a); y += Math.sin(a);
      const X = Math.round(x), Y = Math.round(y); p.set(X, Y, R.stone[0]); p.set(X + 1, Y + 1, R.stone[5]);
      if (j > L - 5 && i % 2 === 0) p.set(X, Y, '#3a2a5a');
    }
  }
  for (let i = 0; i < 6; i++) { // faint carved tally marks
    const x = Math.floor(h2(i, 9, seed) * S), y = Math.floor(h2(i, 10, seed) * S);
    for (let k = 0; k < 3; k++) { p.set(x + k * 2, y, R.stone[1]); p.set(x + k * 2, y + 1, R.stone[1]); p.set(x + k * 2, y + 2, R.stone[5]); }
  }
  return p;
}
/** transparent wet-glass overlay: droplets with a light rim and a dark refracted edge, a few run trails */
export function wetGlass(seed = 41, S = TILE): Pix {
  const p = new Pix(S, S); p.wrap = true;
  const W1 = pack('#ffffff'), D1 = pack('#0a1a2a');
  for (let i = 0; i < 70; i++) {
    const cx = h2(i, 1, seed) * S, cy = h2(i, 2, seed) * S, r = 0.8 + h2(i, 3, seed) ** 2 * 3.6;
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) {
      const d = Math.hypot(x, y * 0.9); if (d > r + 0.5) continue;
      const X = Math.round(cx + x), Y = Math.round(cy + y);
      if (d > r - 0.7) p.blend(X, Y, x + y < 0 ? W1 : D1, x + y < 0 ? 0.42 : 0.3); else p.blend(X, Y, W1, 0.06);
    }
    if (r > 0.7 * 4 && h2(i, 4, seed) > 0.25) p.blend(Math.round(cx - r * 0.4), Math.round(cy - r * 0.4), W1, 0.85);
    if (r > 2.8) for (let k = 1; k < 8 + h2(i, 5, seed) * 16; k++) p.blend(Math.round(cx + Math.sin(k * 0.3) * 0.6), Math.round(cy + r + k), W1, 0.08);
  }
  return p;
}

// ---------------------------------------------------------------- 9-slice frames
export const FRAME = { wood: 10, brass: 5, leather: 8, paper: 6, gold: 8, iron: 6, rope: 7, burnt: 12 };
/** paint an S x S 9-slice source; fn(d = distance from outer edge, u = coordinate along that edge, lit = top/left side) */
function frame9(b: number, mid: number, fn: (d: number, u: number, lit: boolean, x: number, y: number) => number | null): Pix {
  const S = b * 2 + mid; const p = new Pix(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dl = x, dr = S - 1 - x, dt = y, db = S - 1 - y; const d = Math.min(dl, dr, dt, db);
    if (d >= b) continue;
    let lit: boolean, u: number;
    if (d === dt && !(d === dr && dr < dt) && !(d === dl && dl < dt)) { lit = true; u = x; }
    else if (d === dl) { lit = true; u = y; }
    else if (d === db) { lit = false; u = x; }
    else { lit = false; u = y; }
    const c = fn(d, u - b, lit, x, y); if (c != null) p.set(x, y, c);
  }
  return p;
}
const per = (u: number, P: number) => ((u % P) + P) % P;
function frames() {
  const W = R.walnut, B = R.brass;
  const wood = frame9(FRAME.wood, 24, (d, u, lit) => {
    const g = vnoise(per(u, 24), d * 3, 6, 7, 4);
    if (d === 0) return DARK;
    if (d === 1) return lit ? W[6] : W[2];
    if (d === 2) return lit ? W[5] : W[2];
    if (d <= 6) return W[Math.max(1, Math.min(5, Math.round((lit ? 4 : 3) + (g - 0.5) * 2.2 - (d === 6 ? 0.6 : 0))))];
    if (d === 7) return W[0];
    if (d === 8) return lit ? W[1] : W[4];
    return DARK;
  });
  const brassF = frame9(FRAME.brass, 8, (d, _u, lit) => (d === 0 ? DARK : d === 1 ? (lit ? B[6] : B[3]) : d === 2 ? (lit ? B[5] : B[2]) : d === 3 ? B[4] : B[1]));
  const lea = leather(9, 64);
  const leatherF = frame9(FRAME.leather, 20, (d, u, lit, x, y) => {
    if (d === 0) return DARK;
    if (d === 1) return lit ? R.leather[5] : R.leather[2];
    if (d === 3) { const k = per(u, 5); if (k < 3) return pack(k === 0 ? '#f6e4c0' : lit ? '#e0c8a0' : '#c4a47c'); if (k === 3) return R.leather[0]; }
    if (d === 4) { const k = per(u, 5); if (k < 3) return R.leather[1]; }
    if (d === FRAME.leather - 1) return R.leather[1];
    return lea.get(x, y);
  });
  const paperF = frame9(FRAME.paper, 20, (d, u, lit) => {
    if (d === 0) return R.parch[1];
    if (d === 1) return lit ? R.parch[4] : R.parch[3];
    if (d === 3) { const k = per(u, 5); if (k < 3) return pack(k === 0 ? '#b8322c' : '#8a1e1c'); if (k === 3) return R.parch[1]; }
    if (d === 4) { const k = per(u, 5); if (k < 3) return R.parch[3]; }
    return null;
  });
  const G = R.gold;
  const goldF = frame9(FRAME.gold, 18, (d, u, lit) => {
    if (d === 0) return DARK;
    if (d === 1) return lit ? G[6] : G[3];
    if (d === 2) return lit ? G[5] : G[2];
    if (d === 3) return G[1];
    if (d === 4) { const k = per(u, 3); return k === 1 ? G[6] : k === 0 ? G[4] : G[2]; }
    if (d === 5) return G[1];
    if (d === 6) return lit ? G[2] : G[4];
    return DARK;
  });
  const I = R.iron;
  const ironF = frame9(FRAME.iron, 24, (d, u, lit) => {
    const k = per(u, 12);
    if (d >= 1 && d <= 4 && k >= 5 && k <= 7) { // bolt head
      const bx = k - 6, by = d - 2.5; const r = Math.hypot(bx, by);
      if (r < 1.7) return bx + by < -0.5 ? I[6] : bx + by > 0.8 ? I[1] : I[4];
    }
    if (d === 0) return DARK;
    if (d === 1) return lit ? I[5] : I[2];
    if (d <= 4) return I[lit ? 3 : 2];
    return d === 5 ? I[1] : DARK;
  });
  const Ro = R.rope;
  const ropeF = frame9(FRAME.rope, 24, (d, u) => {
    if (d === 0 || d === 6) return DARK;
    const twist = per(u + d, 6); const prof = [0, 3, 4, 4, 3, 2][d] ?? 2;
    return Ro[Math.max(1, Math.min(5, prof + (twist < 2 ? 1 : twist > 3 ? -1 : 0) - (twist === 5 ? 1 : 0)))];
  });
  return { wood, brass: brassF, leather: leatherF, paper: paperF, gold: goldF, iron: ironF, rope: ropeF };
}

// ---------------------------------------------------------------- edges: torn / burnt / deckle (mask + overlay)
/** depth (px) the edge eats into the sheet at position u along the edge */
function edgeDepth(kind: 'torn' | 'burnt' | 'deckle', u: number, P: number, seed: number) {
  if (kind === 'torn') { const a = vnoise(per(u, P), 0, 5, seed, P / 5), b = vnoise(per(u, P), 0, 2, seed + 3, P / 2); return 0.5 + a * 3.6 + (b > 0.62 ? 1.6 : 0); }
  if (kind === 'burnt') { const a = vnoise(per(u, P), 0, 10, seed, P / 10), b = vnoise(per(u, P), 0, 4, seed + 3, P / 4); return 0.8 + a * 4.2 + b * 1.6; }
  return 0.4 + vnoise(per(u, P), 0, 2, seed, P / 2) * 1.4;
}
function edgeMask(kind: 'torn' | 'burnt' | 'deckle', b = 12, mid = 40, seed = 5): Pix {
  return frame9Full(b, mid, (d, u, _lit, x, y, S) => {
    const e = cornerAware(kind, d, u, x, y, S, b, mid, seed);
    return e < 0 ? 0 : pack('#ffffff');
  });
}
function burntOverlay(b = 12, mid = 40, seed = 5): Pix {
  return frame9Full(b, mid, (d, u, _lit, x, y, S) => {
    const e = cornerAware('burnt', d, u, x, y, S, b, mid, seed);
    if (e < 0) return 0;
    if (e < 1.2) return pack('#140806');
    if (e < 2.4) return pack('#2e1408');
    if (e < 3.6) return (pack('#4a2410') & 0xffffff) | (0xd0 << 24);
    if (e < 6.5) return (pack('#5a3414') & 0xffffff) | (Math.round(150 - (e - 3.6) * 40) << 24);
    return 0;
  });
}
function tornOverlay(b = 12, mid = 40, seed = 5): Pix {
  return frame9Full(b, mid, (d, u, _lit, x, y, S) => {
    const e = cornerAware('torn', d, u, x, y, S, b, mid, seed);
    if (e < 0) return 0;
    if (e < 1) return (pack('#fff6dc') & 0xffffff) | (0xb0 << 24); // exposed fibres
    if (e < 2) return (pack('#6a4a28') & 0xffffff) | (0x40 << 24);
    return 0;
  });
}
/** signed distance inside the eaten edge (negative = removed) with rounded, eaten corners */
function cornerAware(kind: 'torn' | 'burnt' | 'deckle', d: number, u: number, x: number, y: number, S: number, b: number, mid: number, seed: number) {
  const P = mid; const side = y < b && d === y ? 0 : x >= S - b && d === S - 1 - x ? 1 : y >= S - b && d === S - 1 - y ? 2 : 3;
  const e = edgeDepth(kind, u + side * 7, P, seed + side);
  let v = d - e;
  // corners: distance to the corner point eats a rounded chunk
  const cx = Math.min(x, S - 1 - x), cy = Math.min(y, S - 1 - y);
  if (cx < b && cy < b) { const r = kind === 'burnt' ? 6.5 : kind === 'torn' ? 4.5 : 2; const cd = Math.hypot(b - cx, b - cy); v = Math.min(v, (Math.hypot(cx, cy) - r) * 0.9 + (cd > 0 ? 0 : 0)); }
  return v;
}
function frame9Full(b: number, mid: number, fn: (d: number, u: number, lit: boolean, x: number, y: number, S: number) => number): Pix {
  const S = b * 2 + mid; const p = new Pix(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dl = x, dr = S - 1 - x, dt = y, db = S - 1 - y; const d = Math.min(dl, dr, dt, db);
    if (d >= b) { p.set(x, y, fn(99, 0, true, x, y, S) || 0); continue; }
    const u = d === dt || d === db ? x - b : y - b;
    p.set(x, y, fn(d, u, d === dt || d === dl, x, y, S));
  }
  return p;
}

// ---------------------------------------------------------------- sprites
function bracket(): Pix { // a cast brass corner bracket (top-left orientation), 22 x 22
  const p = new Pix(22, 22);
  const sdf = (x: number, y: number) => { const tip = (u: number) => Math.max(0, u - 13) * 0.55; const a = sdBox(x, y, 11, 4.5, 10, 3.5 - tip(x), 1); const b = sdBox(x, y, 4.5, 11, 3.5 - tip(y), 10, 1); const c = sdCircle(x, y, 7.5, 7.5, 5.4); return Math.min(a, b, c); };
  p.shape(0, 0, 22, 22, sdf, R.brass, { outline: DARK, face: (x, y) => { const r = Math.hypot(x + 0.5 - 7.5, y + 0.5 - 7.5); if (Math.abs(r - 3.4) < 0.55) return 2; return x + y < 12 ? 5 : 4; } });
  screwAt(p, 7, 7, R.brass);
  return p;
}
function screwAt(p: Pix, cx: number, cy: number, M: Ramp) {
  p.set(cx - 1, cy - 1, M[6]); p.set(cx, cy - 1, M[5]); p.set(cx + 1, cy - 1, M[4]); p.set(cx - 1, cy, M[5]); p.set(cx, cy, M[3]); p.set(cx + 1, cy, M[2]); p.set(cx - 1, cy + 1, M[4]); p.set(cx, cy + 1, M[2]); p.set(cx + 1, cy + 1, M[1]);
}
function screw(M: Ramp = R.brass): Pix { // 7 x 7 slotted screw head
  const p = new Pix(7, 7);
  p.shape(0, 0, 7, 7, (x, y) => sdCircle(x, y, 3.5, 3.5, 3.0), M, { outline: DARK });
  p.set(1, 5, M[1]); p.set(2, 4, M[1]); p.set(3, 3, M[0]); p.set(4, 2, M[1]); p.set(5, 1, M[1]); p.set(2, 5, M[5]); p.set(4, 3, M[5]);
  return p;
}
function nail(): Pix { const p = new Pix(5, 5); p.shape(0, 0, 5, 5, (x, y) => sdCircle(x, y, 2.5, 2.5, 2.1), R.iron, { outline: DARK }); p.set(1, 1, R.iron[6]); return p; }
function rivet(): Pix { const p = new Pix(4, 4); p.shape(0, 0, 4, 4, (x, y) => sdCircle(x, y, 2, 2, 1.7), R.brass, { outline: null }); p.set(1, 1, R.brass[6]); return p; }
function buckle(): Pix { // 14 x 12 brass strap buckle
  const p = new Pix(14, 12);
  p.shape(0, 0, 14, 12, (x, y) => Math.max(sdBox(x, y, 7, 6, 6.2, 5.2, 1.5), -sdBox(x, y, 7, 6, 3.6, 2.6, 0.5)), R.brass, { outline: DARK });
  for (let x = 4; x <= 9; x++) p.set(x, 6, x === 4 ? R.iron[5] : R.iron[3]);
  return p;
}
function waxSeal(): Pix { // 24 x 24 red wax seal stamped with a crown
  const p = new Pix(24, 24);
  p.shape(0, 0, 24, 24, (x, y) => sdCircle(x, y, 12, 12, 10.2 + Math.sin(Math.atan2(y - 12, x - 12) * 7) * 0.9), R.blood, { outline: DARK, face: (x, y) => (Math.hypot(x - 12, y - 12) > 7 ? 4 : x + y < 22 ? 3 : 2), bevel: 1.8 });
  const crown = ['k...k...k', 'kk.kkk.kk', 'kkkkkkkkk', '.kkkkkkk.', '.kkkkkkk.'];
  crown.forEach((r, y) => [...r].forEach((c, x) => { if (c === 'k') { p.set(7 + x, 9 + y, R.blood[1]); p.set(8 + x, 10 + y, R.blood[5]); } }));
  crown.forEach((r, y) => [...r].forEach((c, x) => { if (c === 'k') p.set(7 + x, 9 + y, R.blood[1]); }));
  return p;
}
function medal(): Pix { // 24 x 24 brass medallion with a dark leather well (holds a 16 px icon)
  const p = new Pix(24, 24);
  p.shape(0, 0, 24, 24, (x, y) => sdCircle(x, y, 12, 12, 11.2), R.brass, { outline: DARK, bevel: 2.2, face: (x, y) => (Math.hypot(x + 0.5 - 12, y + 0.5 - 12) < 8.6 ? null : x + y < 22 ? 5 : 3) });
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
    const r = Math.hypot(x + 0.5 - 12, y + 0.5 - 12);
    if (r < 8.6) p.set(x, y, r > 7.8 ? DARK : (x + y < 20 ? R.leatherBlack[2] : R.leatherBlack[1]));
    else if (r < 9.4 && x + y > 24) p.set(x, y, R.brass[6]);
  }
  for (const [x, y] of [[11, 1], [11, 21], [1, 11], [21, 11]]) { p.set(x, y, R.brass[6]); p.set(x + 1, y + 1, R.brass[1]); }
  return p;
}
function cursor(hot = false): HTMLCanvasElement { // a brass-tipped pointer, 16x16 art -> 32x32
  const rows = [
    'kk..............',
    'kGk.............',
    'kGGk............',
    'kGgGk...........',
    'kGggGk..........',
    'kGgggGk.........',
    'kGggggGk........',
    'kGgggggGk.......',
    'kGggggggGk......',
    'kGgggggggGk.....',
    'kGggggGkkkkk....',
    'kGggkGgk........',
    'kGgk.kGgk.......',
    'kGk..kGgk.......',
    'kk....kGgk......',
    '.......kk.......',
  ];
  const pal: Record<string, number> = hot
    ? { k: pack('#140a06'), G: pack('#fff6c8'), g: pack('#f2c040') }
    : { k: pack('#140a06'), G: pack('#f6dc8a'), g: pack('#c08a2c') };
  const p = new Pix(16, 16);
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (pal[c]) p.set(x, y, pal[c]); }));
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if ((rows[y][x] === 'g') && x + y > 12 && (x + y) % 2) p.set(x, y, hot ? pack('#d8a028') : pack('#9a6a1c'));
  p.shadow(1, 1, 0.45);
  return p.scaled(2);
}

// ---------------------------------------------------------------- unique sheets for hero pieces
export interface SheetOpts { tone?: 'parch' | 'poster' | 'log' | 'blueprint'; edge?: 'torn' | 'burnt' | 'deckle' | 'clean'; seed?: number; folds?: 0 | 1 | 2; stains?: number; holes?: boolean; vignette?: number }
/** Paint a unique w x h (art px) sheet: tone, fibres, stains, folds, eaten edges. Returns a canvas. */
export function paperSheet(w: number, h: number, o: SheetOpts = {}): HTMLCanvasElement {
  const seed = o.seed ?? 1; const tone = o.tone ?? 'parch';
  const Rp = tone === 'poster' ? R.poster : tone === 'blueprint' ? R.blue : R.parch;
  const base = tone === 'poster' ? 4.3 : tone === 'log' ? 4.9 : tone === 'blueprint' ? 3 : 4.6; const n = Rp.length;
  const p = new Pix(w, h); const vig = o.vignette ?? 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = fbm(x, y, 48, 3, seed), b = vnoise(x, y, 7, seed + 5);
    const e = Math.min(x, y, w - 1 - x, h - 1 - y); const v = Math.max(0, 1 - e / 26) ** 2;
    let t = base + (a - 0.5) * 2.0 + (b - 0.5) * 0.5 - v * 1.8 * vig + (1 - y / h) * 0.35;
    if (tone === 'blueprint') { if (x % 32 === 16 || y % 32 === 16) t = 5.2; else if ((x % 8 === 0 && !(y & 1)) || (y % 8 === 0 && !(x & 1))) t = 4.2; }
    p.set(x, y, Rp[band(t, x, y, 1, n - 1)]);
  }
  for (let i = 0; i < (w * h) / 260; i++) { const x = Math.floor(h2(i, 1, seed) * w), y = Math.floor(h2(i, 2, seed) * h), L = 3 + Math.floor(h2(i, 3, seed) * 6), up = h2(i, 4, seed) > 0.45; for (let k = 0; k < L; k++) p.tone(x + k, y, up ? 1.07 : 0.92); }
  const stains = o.stains ?? 2;
  for (let i = 0; i < stains; i++) {
    const cx = h2(i, 7, seed) * w, cy = h2(i, 8, seed) * h, r = 6 + h2(i, 9, seed) * Math.min(w, h) * 0.12;
    for (let y = -r - 2; y <= r + 2; y++) for (let x = -r - 2; x <= r + 2; x++) {
      const d = Math.hypot(x, y) / r + (vnoise(x + cx, y + cy, 5, seed + i) - 0.5) * 0.5;
      if (d < 1) p.tone(Math.round(cx + x), Math.round(cy + y), d > 0.86 ? 0.86 : 0.95);
    }
  }
  if (o.folds) { // fold creases: a dark line with a light line beside it
    const fx = [Math.round(w / 2)], fy = o.folds > 1 ? [Math.round(h / 3), Math.round((2 * h) / 3)] : [Math.round(h / 2)];
    for (const X of fx) for (let y = 0; y < h; y++) { p.tone(X, y, 0.86); p.tone(X + 1, y, 1.08); }
    for (const Y of fy) for (let x = 0; x < w; x++) { p.tone(x, Y, 0.88); p.tone(x, Y + 1, 1.07); }
  }
  if (o.holes) for (const [x, y] of [[Math.round(w / 2), 5]]) { p.set(x - 1, y, '#2a1608'); p.set(x, y, '#140a06'); p.set(x, y + 1, '#2a1608'); p.set(x - 1, y + 1, '#6a4a28'); }
  // eaten edges
  const edge = o.edge ?? 'deckle';
  if (edge !== 'clean') {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dl = x, dr = w - 1 - x, dt = y, db = h - 1 - y; const d = Math.min(dl, dr, dt, db);
      if (d > 14) continue;
      const side = d === dt ? 0 : d === dr ? 1 : d === db ? 2 : 3; const u = side === 0 || side === 2 ? x : y;
      const e = edgeDepth(edge, u + side * 97, 100000, seed + side);
      const cx = Math.min(x, w - 1 - x), cy = Math.min(y, h - 1 - y);
      let v = d - e; if (cx < 10 && cy < 10) v = Math.min(v, Math.hypot(cx, cy) - (edge === 'burnt' ? 7 : edge === 'torn' ? 4 : 2));
      if (v < 0) { p.clear(x, y); continue; }
      if (edge === 'burnt') { if (v < 1.2) p.set(x, y, '#140806'); else if (v < 2.4) p.set(x, y, '#2e1408'); else if (v < 3.6) p.set(x, y, mix(p.get(x, y), pack('#3a1a08'), 0.75)); else if (v < 7) p.set(x, y, mix(p.get(x, y), pack('#5a3414'), (7 - v) / 3.4 * 0.55)); }
      else if (edge === 'torn') { if (v < 1) p.set(x, y, mix(p.get(x, y), pack('#fff6dc'), 0.55)); else if (v < 2) p.tone(x, y, 0.88); }
      else if (v < 1) p.tone(x, y, 0.85);
    }
  }
  return p.done();
}

// ---------------------------------------------------------------- install
export const TEX: Record<string, string> = {};
let installed = false;
const css = (u: string) => `url("${u}")`;
export function installTextures() {
  if (installed) return; installed = true;
  const t0 = performance.now();
  const root = document.documentElement.style;
  const put = (name: string, p: Pix | HTMLCanvasElement) => { const u = (p instanceof Pix ? p.done() : p).toDataURL(); TEX[name] = u; root.setProperty('--' + name, css(u)); };
  put('tex-oak', planks(R.oak, 3)); put('tex-walnut', planks(R.walnut, 5)); put('tex-teak', planks(R.teak, 7));
  put('tex-drift', planks(R.drift, 9)); put('tex-deck', planks(R.deck, 11));
  put('tex-brass', brass(3)); put('tex-iron', brass(4, 64, R.iron)); put('tex-leather', leather(5)); put('tex-leather-black', leather(6, 64, R.leatherBlack, 2.6));
  put('tex-parch', parchment(11, 256, R.parch, 4.7, 0.8, 0)); // big tile, no rings: repeats stay invisible on wide pages put('tex-poster', posterPaper(17)); put('tex-blueprint', blueprint(21));
  put('tex-stone', stone(31)); put('tex-glass', wetGlass(41)); put('tex-canvas', canvasCloth(8)); put('tex-strap', strap(6));
  const F = frames(); for (const [k, v] of Object.entries(F)) put('frame-' + k, v);
  put('frame-burnt', burntOverlay()); put('frame-torn', tornOverlay());
  put('mask-torn', edgeMask('torn')); put('mask-burnt', edgeMask('burnt')); put('mask-deckle', edgeMask('deckle'));
  put('spr-bracket', bracket()); put('spr-screw', screw()); put('spr-screw-iron', screw(R.iron)); put('spr-nail', nail()); put('spr-rivet', rivet());
  put('spr-buckle', buckle()); put('spr-seal', waxSeal()); put('spr-medal', medal());
  const c0 = cursor(false).toDataURL(), c1 = cursor(true).toDataURL();
  TEX.cursor = c0; TEX['cursor-hot'] = c1;
  root.setProperty('--cursor', `url("${c0}") 2 2, default`); root.setProperty('--cursor-hot', `url("${c1}") 2 2, pointer`);
  (window as any).__uiTexMs = Math.round(performance.now() - t0);
}
