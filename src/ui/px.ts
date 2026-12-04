// PIXEL ART (the OddWorld UI kit's px.ts and model3d pixel pass, ported for SALTCROWN). Every UI surface, frame, icon,
// prompt and live object is pixel art: whole pixels at ART resolution shown at an integer scale (1 art px = 2 CSS px)
// with nearest filtering, colours from hue-shifted ramps (shadows cool, lights warm), light from the upper left, a lit
// lip on top-left edges, a shaded lip bottom-right, a 1 px dark sel-out outline (tinted by the object, never black ink).
//   RAMPS, PALETTE, snap(c), hex(c), mixHex(a, b, t), lum(c), hash(a, b, c), bayer(x, y)
//   new Px(w, h)  .set .get .rect .hl .vl .line .disc .blit .shade .outline .canvas .url      an RGBA pixel buffer
//   bevel(p, x, y, w, h, ramp, o) rivet(p, x, y, r, ramp) screw(p, x, y, seed) stitch(p, x0, y0, x1, y1, col)
//   shadeSprite(p, o)                 light a flat sprite as a bevelled relief (warm lights, cool shadows, sel-out)
//   pxText(p, s, x, y, col, font) pxTextW(s, font)        tiny bitmap fonts (F35 3x5, F57 5x7) for legends
//   pixelPass(rgba, w, h, out, o)     a 3D render at art resolution -> pixel art (snap + dither, rim / shade, outline, shadow)
//   rampMap(d, w, h, ramp, o)         a photo -> a material in pixels (luminance onto a ramp, clustered dither)
//   crisp(w, h, scale) upscale(src, k)  canvases for whole pixels
const R = (...c: string[]) => c.map((s) => parseInt(s.slice(1), 16));

/** hand-picked hue-shifted ramps, dark -> light (OddWorld's master palette v2 + the Wide Brine's materials) */
export const RAMPS = {
  // made things of the sea
  walnut: R('#160e0c', '#24150f', '#341e13', '#472918', '#5c351e', '#734426', '#8c5631', '#a86c40'),
  oak: R('#22150f', '#352114', '#4b2f1a', '#623f22', '#7b512b', '#956637', '#b07e47', '#c99a5e'),
  teak: R('#261810', '#3a2516', '#51351d', '#6a4725', '#845b2f', '#9e713b', '#b78a4d', '#cda565'),
  drift: R('#1e1c1c', '#2d2a28', '#3f3a36', '#544d46', '#6b6258', '#83796b', '#9d927f', '#b8ad97'),
  deck: R('#120e0d', '#1c1613', '#28201a', '#352a21', '#43352a', '#544334', '#66533f', '#7a6650'),
  darkwood: R('#140c0a', '#20130e', '#2e1b12', '#3d2417', '#4f2f1c', '#633c23', '#7a4b2b', '#93603a'),
  veneer: R('#1d0f0c', '#2d1711', '#402015', '#552b1a', '#6d3820', '#874728', '#a05a34', '#b8723f'),
  brass: R('#22180b', '#3a290e', '#574012', '#795916', '#9c741e', '#bd922d', '#d8b048', '#ecd07a', '#f7e8b0'),
  gold: R('#2e220c', '#4f3a12', '#76581b', '#9c7a27', '#c19e3b', '#dcc066', '#f0dea0', '#fbf3cf'),
  iron: R('#121316', '#1c1e22', '#282b30', '#363a40', '#464a50', '#585c61', '#6e7173', '#878985', '#a3a39c'),
  rust: R('#2f1a13', '#4e2817', '#773717', '#9f4621', '#c36530', '#de8f4e', '#efb67b'),
  leather: R('#1b100c', '#2a1811', '#3c2216', '#502e1b', '#653b21', '#7c4b2a', '#955e36', '#ab7244'),
  leatherDark: R('#140c0a', '#20130f', '#2e1b14', '#3d2419', '#4e2f1f', '#603b26', '#74492e'),
  leatherBlack: R('#0d0b0b', '#151212', '#1e1919', '#282121', '#332a29', '#3f3432', '#4c3f3b', '#5b4c46'),
  leatherRed: R('#1f0a0b', '#350f10', '#4f1614', '#6b1f19', '#8a2b20', '#a83d2b', '#c2573b', '#d4744f'),
  parch: R('#6b5234', '#836844', '#9a7e55', '#ae9265', '#c0a575', '#cfb787', '#dcc89b', '#e8d9b2'),
  poster: R('#5e4424', '#775a33', '#8f7043', '#a68653', '#ba9a62', '#cbad73', '#d9bf88', '#e5d1a2'),
  blueprint: R('#0a1626', '#0e1e33', '#132841', '#19324f', '#1f3d5e', '#28496c', '#33567b', '#40668c'),
  canvas: R('#3a362f', '#4a463e', '#615c51', '#787264', '#8f8877', '#a59d8a', '#b9b19c', '#cbc4ae'),
  rope: R('#22170d', '#2f2113', '#45311b', '#5e4426', '#785731', '#926d3f', '#ab8550', '#c29f68'),
  velvet: R('#1a0709', '#2b0b0f', '#3f1015', '#55161c', '#6d1e23', '#86292b', '#9f3a35'),
  wax: R('#2a0708', '#45100f', '#661816', '#8a231d', '#ad3328', '#c9503a', '#df7856'),
  // nature (OddWorld master v2)
  moss: R('#1a2720', '#283c22', '#3e552b', '#597033', '#7f8b3f', '#aea94f', '#d4c272'),
  teal: R('#16262e', '#1e3c40', '#2b5550', '#407162', '#5f9075', '#8aae92'),
  violet: R('#201b2d', '#362145', '#50305d', '#664575', '#86628a', '#a98aa0'),
  plum: R('#2b1826', '#451f33', '#642a3f', '#833b4e', '#a2555c', '#c37c76'),
  coral: R('#2f181c', '#501f1f', '#752b2b', '#9b4238', '#bf6346', '#da876a'),
  ochre: R('#312715', '#503e1a', '#745820', '#99702a', '#bc913a', '#d8ac5b', '#e9cb89'),
  straw: R('#42391c', '#635b2a', '#877b3c', '#a99c51', '#c5b36e', '#decd93'),
  soil: R('#1f1813', '#30251a', '#453624', '#604b31', '#7c6141', '#997c56', '#b89d74'),
  clay: R('#291912', '#422a1b', '#613b22', '#7f4b2c', '#9d643b', '#b98453'),
  sand: R('#413925', '#645435', '#887448', '#a9945f', '#c6ad7b', '#ddc799', '#ede0bc'),
  stone: R('#1a1b20', '#292a2f', '#3c3d3f', '#525150', '#6c6862', '#898278', '#a9a194', '#c4bcae'),
  slate: R('#171b25', '#212d38', '#2d404c', '#3f5362', '#566f79', '#759090', '#9bb0aa'),
  sea: R('#0b1622', '#0f2232', '#143044', '#1b4058', '#25536c', '#336a82', '#4b8599', '#6fa3b0', '#a3c6c6'),
  water: R('#0f2028', '#14323b', '#1d494f', '#2a625e', '#427d74', '#639e8b', '#92bca6'),
  sky: R('#26394a', '#395165', '#536e7d', '#729097', '#97b0ab', '#bfcbb8', '#e2e4d4'),
  fur: R('#231912', '#3a2a18', '#563d20', '#72502d', '#916b3f', '#b18e59', '#cba97d'),
  flesh: R('#301416', '#501b1d', '#74252a', '#973537', '#b75248', '#d37867', '#e9a58a'),
  bone: R('#453e2b', '#65583d', '#877853', '#a9986c', '#c7b589', '#e0cfa6', '#f1e6c8'),
  // minerals, gems, metals
  steel: R('#1c1e20', '#2a2f32', '#3d4346', '#54595c', '#6e7373', '#8e9190', '#b1b2aa', '#d4d4c8'),
  copper: R('#2a160f', '#4a2516', '#6f3a1f', '#96522a', '#b8703a', '#d39859', '#e8c08a'),
  quartz: R('#3c4148', '#5c636a', '#7f878b', '#a3aaab', '#c6cbc8', '#e3e6df'),
  malachite: R('#0f2219', '#173a25', '#1f5532', '#2c7240', '#459155', '#73b073', '#a8d09d'),
  amethyst: R('#1f1530', '#33204d', '#4b2e6c', '#66408a', '#8a5ea8', '#b089c4', '#d6b9de'),
  ruby: R('#250b12', '#43111d', '#66182a', '#8c2238', '#b0354a', '#cf6066', '#e7a092'),
  sapphire: R('#0d1730', '#15264f', '#1e3a72', '#2b5292', '#4472ad', '#6f99c5', '#a8c4db'),
  // the few lit things
  glowAmber: R('#503a1a', '#825722', '#b27d34', '#d7a856', '#eecc8e', '#fbe8bf'),
  glowTeal: R('#274f47', '#3e7a6c', '#62a88f', '#95ccb0', '#c7e6ce'),
  ink: R('#0e0b0a', '#16110f', '#1f1815', '#2a211c'),
} as const;
export type RampName = keyof typeof RAMPS;
export type Ramp = readonly number[];
/** the ink: near-black with a warm lean (outline tint, text outlines) */
export const INK = 0x0e0b0a;
/** every colour of every ramp */
export const PALETTE: number[] = [...new Set(Object.values(RAMPS).flat())];

export const hex = (c: number) => '#' + (c & 0xffffff).toString(16).padStart(6, '0');
export const mixHex = (a: number, b: number, t: number) => {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const r = ((a >> 16) & 255) * (1 - k) + ((b >> 16) & 255) * k, g = ((a >> 8) & 255) * (1 - k) + ((b >> 8) & 255) * k, bl = (a & 255) * (1 - k) + (b & 255) * k;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
};
export const lum = (c: number) => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11;
/** a stable hash 0..1 */
export const hash = (a: number, b: number, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** the 4x4 ordered-dither threshold 0..1 */
export const bayer = (x: number, y: number) => B4[(y & 3) * 4 + (x & 3)] / 16;
export const at = (r: Ramp, i: number) => r[i < 0 ? 0 : i >= r.length ? r.length - 1 : i | 0];

// ------------------------------------------------------------------ palette snapping (redmean, a 32^3 lookup)
let LUT: Int32Array | null = null;
function dist(r1: number, g1: number, b1: number, c: number) {
  const r2 = (c >> 16) & 255, g2 = (c >> 8) & 255, b2 = c & 255, rm = (r1 + r2) / 2, dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
}
function lut() {
  if (LUT) return LUT;
  LUT = new Int32Array(32768);
  for (let r = 0; r < 32; r++) for (let g = 0; g < 32; g++) for (let b = 0; b < 32; b++) {
    const R0 = r * 8 + 4, G0 = g * 8 + 4, B0 = b * 8 + 4; let best = PALETTE[0], bd = Infinity;
    for (const p of PALETTE) { const d = dist(R0, G0, B0, p); if (d < bd) { bd = d; best = p; } }
    LUT[(r << 10) | (g << 5) | b] = best;
  }
  return LUT;
}
/** the nearest palette colour to r, g, b (0..255) */
export function snapRGB(r: number, g: number, b: number): number {
  const L = lut(); const ri = r < 0 ? 0 : r > 255 ? 31 : r >> 3, gi = g < 0 ? 0 : g > 255 ? 31 : g >> 3, bi = b < 0 ? 0 : b > 255 ? 31 : b >> 3;
  return L[(ri << 10) | (gi << 5) | bi];
}
export const snap = (c: number) => snapRGB((c >> 16) & 255, (c >> 8) & 255, c & 255);

// ------------------------------------------------------------------ the pixel buffer
export class Px {
  readonly d: Uint8ClampedArray;
  constructor(readonly w: number, readonly h: number) { this.d = new Uint8ClampedArray(Math.max(1, w * h) * 4); }
  inb(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  set(x: number, y: number, c: number, a = 255) {
    x = Math.round(x); y = Math.round(y); if (!this.inb(x, y) || a <= 0) return;
    const i = (y * this.w + x) * 4;
    if (a >= 255) { this.d[i] = (c >> 16) & 255; this.d[i + 1] = (c >> 8) & 255; this.d[i + 2] = c & 255; this.d[i + 3] = 255; return; }
    const k = a / 255, ia = this.d[i + 3] / 255, oa = k + ia * (1 - k);
    this.d[i] = (((c >> 16) & 255) * k + this.d[i] * ia * (1 - k)) / oa; this.d[i + 1] = (((c >> 8) & 255) * k + this.d[i + 1] * ia * (1 - k)) / oa;
    this.d[i + 2] = ((c & 255) * k + this.d[i + 2] * ia * (1 - k)) / oa; this.d[i + 3] = oa * 255;
  }
  get(x: number, y: number) { if (!this.inb(x, y)) return -1; const i = (y * this.w + x) * 4; return this.d[i + 3] ? (this.d[i] << 16) | (this.d[i + 1] << 8) | this.d[i + 2] : -1; }
  alpha(x: number, y: number) { return this.inb(x, y) ? this.d[(y * this.w + x) * 4 + 3] : 0; }
  clear() { this.d.fill(0); }
  rect(x: number, y: number, w: number, h: number, c: number, a = 255) { for (let j = 0; j < Math.round(h); j++) for (let i = 0; i < Math.round(w); i++) this.set(x + i, y + j, c, a); }
  hl(x0: number, x1: number, y: number, c: number, a = 255) { for (let x = Math.round(Math.min(x0, x1)); x <= Math.max(x0, x1); x++) this.set(x, y, c, a); }
  vl(x: number, y0: number, y1: number, c: number, a = 255) { for (let y = Math.round(Math.min(y0, y1)); y <= Math.max(y0, y1); y++) this.set(x, y, c, a); }
  line(x0: number, y0: number, x1: number, y1: number, c: number, a = 255) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy;
    for (let n = 0; n < 4096; n++) { this.set(x0, y0, c, a); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
  }
  /** a filled disc lit from the upper left: f(d, lit) picks the colour (-1 skips) */
  disc(cx: number, cy: number, r: number, f: (d: number, lit: number) => number) {
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy); if (d > r) continue;
      const c = f(d, -(dx * 0.6 + dy * 0.8) / (d || 1)); if (c >= 0) this.set(x, y, c);
    }
  }
  blit(o: Px, x: number, y: number) { for (let j = 0; j < o.h; j++) for (let i = 0; i < o.w; i++) { const k = (j * o.w + i) * 4; if (o.d[k + 3] > 0) this.set(x + i, y + j, (o.d[k] << 16) | (o.d[k + 1] << 8) | o.d[k + 2], o.d[k + 3]); } }
  shade(x: number, y: number, k: number) { if (!this.inb(x, y)) return; const i = (y * this.w + x) * 4; this.d[i] *= k; this.d[i + 1] *= k; this.d[i + 2] *= k; }
  image() { return new ImageData(new Uint8ClampedArray(this.d), this.w, this.h); }
  canvas(cv?: HTMLCanvasElement) { const c = cv ?? document.createElement('canvas'); c.width = this.w; c.height = this.h; c.getContext('2d')!.putImageData(this.image(), 0, 0); return c; }
  url() { return this.canvas().toDataURL(); }
  /** a 1 px outline round everything opaque: col, or (col < 0) the sel-out tint of the pixel it touches */
  outline(col = -1, eight = false) {
    const W = this.w, H = this.h, a = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) a[i] = this.d[i * 4 + 3] > 40 ? 1 : 0;
    const nb = eight ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (a[y * W + x]) continue;
      for (const [dx, dy] of nb) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && a[Y * W + X]) { this.set(x, y, col >= 0 ? col : selOut(this.get(X, Y))); break; } }
    }
    return this;
  }
}
/** the outline tint for an edge pixel of colour c: its own darkest, never pure black */
export const selOut = (c: number) => mixHex(c, INK, lum(c) > 150 ? 0.62 : 0.74);

// ------------------------------------------------------------------ primitives (whole pixels, light from the upper left)
/** a bevelled block: outline, chamfered corners, lit top-left lip, shaded bottom-right, three bands */
export function bevel(p: Px, x: number, y: number, w: number, h: number, r: Ramp, o: { ink?: number | false; chamfer?: number; sunk?: boolean; base?: number } = {}) {
  const n = r.length, ch = o.chamfer ?? (Math.min(w, h) >= 8 ? 2 : 1), mid = o.base ?? Math.floor(n / 2);
  if (o.ink !== false) {
    const ink = typeof o.ink === 'number' ? o.ink : selOut(at(r, 1));
    p.rect(x - 1 + ch, y - 1, w + 2 - ch * 2, h + 2, ink); p.rect(x - 1, y - 1 + ch, w + 2, h + 2 - ch * 2, ink);
    if (ch > 1) { p.set(x, y, ink); p.set(x + w - 1, y, ink); p.set(x, y + h - 1, ink); p.set(x + w - 1, y + h - 1, ink); }
  }
  const bands = o.sunk ? [mid - 1, mid, mid] : [mid + 1, mid, mid - 1];
  for (let j = 0; j < h; j++) { const b = bands[Math.min(2, Math.floor((j / Math.max(1, h)) * 3))], ins = ch > 1 && (j === 0 || j === h - 1) ? 1 : 0; p.rect(x + ins, y + j, w - ins * 2, 1, at(r, b)); }
  const lip = o.sunk ? at(r, mid - 2) : at(r, mid + 2), shd = o.sunk ? at(r, mid + 1) : at(r, mid - 2), ins = ch > 1 ? 1 : 0;
  p.rect(x + ins, y, w - ins * 2, 1, lip); p.rect(x, y + ins, 1, h - ins * 2, lip);
  p.rect(x + ins, y + h - 1, w - ins * 2, 1, shd); p.rect(x + w - 1, y + ins, 1, h - ins * 2, shd);
  if (!o.sunk && w > 4 && h > 3) p.rect(x + 1 + ins, y + 1, Math.min(3, w - 3), 1, r[n - 1]);
}
/** a domed rivet centred at x, y (r 1: 3 x 3, r 2: 5 x 5) */
export function rivet(p: Px, x: number, y: number, r = 1, ramp: Ramp = RAMPS.brass) {
  const n = ramp.length;
  if (r <= 1) { p.rect(x - 1, y - 1, 3, 3, ramp[1]); p.rect(x - 1, y - 1, 2, 2, ramp[n - 3]); p.set(x, y, ramp[n - 4]); p.set(x - 1, y - 1, ramp[n - 1]); p.set(x + 1, y + 1, ramp[0]); return; }
  p.rect(x - 2, y - 1, 5, 3, ramp[1]); p.rect(x - 1, y - 2, 3, 5, ramp[1]);
  p.rect(x - 1, y - 1, 3, 3, ramp[n - 4]); p.rect(x - 1, y - 1, 2, 2, ramp[n - 2]); p.set(x - 1, y - 1, ramp[n - 1]); p.set(x + 1, y + 1, ramp[2]);
  p.set(x + 2, y + 1, ramp[0]); p.set(x + 1, y + 2, ramp[0]);
}
/** a slotted screw head (5 x 5 at x, y), the slot at one of four angles */
export function screw(p: Px, x: number, y: number, seed = 1, S: Ramp = RAMPS.steel) {
  for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
    if ((i === 0 || i === 4) && (j === 0 || j === 4)) continue;
    const edge = i === 0 || j === 0 || i === 4 || j === 4, lit = (2 - i) + (2 - j);
    p.set(x + i, y + j, edge ? (lit > 1 ? S[3] : S[1]) : lit > 1 ? S[6] : lit < -1 ? S[3] : S[5]);
  }
  const k = Math.floor(hash(seed, 3) * 4);
  const slot = k === 0 ? [[1, 2], [2, 2], [3, 2]] : k === 1 ? [[2, 1], [2, 2], [2, 3]] : k === 2 ? [[1, 1], [2, 2], [3, 3]] : [[3, 1], [2, 2], [1, 3]];
  for (const [i, j] of slot) p.set(x + i, y + j, S[1]);
  p.set(x + 1, y + 1, S[7] ?? S[6]);
}
/** running stitches along a line: 2 px thread, 1 px gap, a dark hole at each end */
export function stitch(p: Px, x0: number, y0: number, x1: number, y1: number, thread: number, hole: number, len = 2, gap = 2) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)), dx = n ? (x1 - x0) / n : 0, dy = n ? (y1 - y0) / n : 0;
  for (let i = 0; i <= n; i++) { const m = i % (len + gap); const X = Math.round(x0 + dx * i), Y = Math.round(y0 + dy * i); if (m < len) p.set(X, Y, thread); else if (m === len) p.set(X, Y, hole); }
}
/** light a flat sprite as a bevelled relief: height from the distance to its colour edges, warm lights, cool shadows,
 *  a glint on lit corners, sel-out where a darker region meets a lighter one, an outline */
export function shadeSprite(p: Px, o: { bevel?: number; light?: number; outline?: boolean; seed?: number } = {}) {
  const W = p.w, H = p.h, N = W * H, col = new Int32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) col[y * W + x] = p.alpha(x, y) > 0 ? p.get(x, y) : -1;
  const op = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && col[y * W + x] >= 0;
  const bev = o.bevel ?? Math.max(2, Math.round(Math.min(W, H) / 9)), light = o.light ?? 1;
  const dR = new Float32Array(N).fill(1e4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, c = col[i]; if (c < 0) { dR[i] = 0; continue; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = op(x + dx, y + dy) ? col[(y + dy) * W + x + dx] : -1; if (q !== c) { dR[i] = 1; break; } }
  }
  const K: [number, number, number][] = [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.41], [1, -1, 1.41]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (col[i] < 0) continue; for (const [dx, dy, w] of K) { const X = x + dx, Y = y + dy; if (!op(X, Y) || col[Y * W + X] !== col[i]) continue; dR[i] = Math.min(dR[i], dR[Y * W + X] + w); } }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (col[i] < 0) continue; for (const [dx, dy, w] of K) { const X = x - dx, Y = y - dy; if (!op(X, Y) || col[Y * W + X] !== col[i]) continue; dR[i] = Math.min(dR[i], dR[Y * W + X] + w); } }
  const hgt = new Float32Array(N); for (let i = 0; i < N; i++) if (col[i] >= 0) hgt[i] = Math.min(1, (dR[i] - 0.5) / bev);
  const hAt = (x: number, y: number, i: number) => (op(x, y) ? hgt[y * W + x] : hgt[i] - 0.5);
  const out = new Int32Array(N).fill(-1), WARM = 0xfff0c8, COOL = 0x1a1530, seed = o.seed ?? 7;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, c = col[i]; if (c < 0) continue;
    const gx = (hAt(x + 1, y, i) - hAt(x - 1, y, i)) * 0.5 * bev, gy = (hAt(x, y + 1, i) - hAt(x, y - 1, i)) * 0.5 * bev, nl = Math.hypot(gx, gy, 1);
    const lit = (gx * 0.58 + gy * 0.68 + 0.45) / nl - 0.45, glob = (0.5 - y / H) * 0.3 + (0.5 - x / W) * 0.1;
    const v = lit * 1.15 * light + glob * light + (hash(x, y, seed) - 0.5) * 0.12;
    const lv = Math.max(-2, Math.min(2, Math.round(v * 3 + (bayer(x, y) - 0.5) * 0.7)));
    let cc = lv > 0 ? mixHex(c, WARM, 0.15 * lv) : lv < 0 ? mixHex(c, COOL, 0.19 * -lv) : c;
    if (lv >= 2 && dR[i] <= 1.5) cc = mixHex(cc, 0xffffff, hash(x >> 1, y >> 1, seed + 3) > 0.7 ? 0.5 : 0.28);
    out[i] = cc;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, c = col[i]; if (c < 0) continue;
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { if (!op(x + dx, y + dy)) continue; const q = col[(y + dy) * W + x + dx]; if (q !== c && lum(c) < lum(q) - 18) { out[i] = mixHex(out[i], INK, 0.4); break; } }
  }
  p.clear(); for (let i = 0; i < N; i++) if (out[i] >= 0) p.set(i % W, Math.floor(i / W), out[i]);
  if (o.outline !== false) p.outline();
  return p;
}

// ------------------------------------------------------------------ tiny bitmap fonts (legends on keys and buttons)
const G35: Record<string, string> = {
  A: '.#.#.####.##.#', B: '##.#.###.#.###.', C: '.###..#..#...##', D: '##.#.##.##.###.', E: '####..##.#..###', F: '####..##.#..#..', G: '.###..#.##.#.##', H: '#.##.#####.##.#',
  I: '###.#..#..#.###', J: '..#..#..##.#.#.', K: '#.##.###.#.##.#', L: '#..#..#..#..###', M: '#.#####.##.##.#', N: '##.#.##.##.##.#', O: '.#.#.##.##.#.#.', P: '##.#.###.#..#..',
  Q: '.#.#.##.###..##', R: '##.#.###.#.##.#', S: '.###...#...###.', T: '###.#..#..#..#.', U: '#.##.##.##.####', V: '#.##.##.##.#.#.', W: '#.##.#######.#.', X: '#.##.#.#.#.##.#',
  Y: '#.##.#.#..#..#.', Z: '###..#.#.#..###', '0': '####.##.##.####', '1': '.#.##..#..#.###', '2': '##...#.#.#..###', '3': '##...#.#...###.', '4': '#.##.####..#..#', '5': '####..##...###.',
  '6': '.###..####.####', '7': '###..#.#..#..#.', '8': '####.#####.####', '9': '####.####..###.', '+': '....#.###.#....', '-': '......###......', '.': '............#..', '/': '..#..#.#.#..#..',
  "'": '.#..#..........', ',': '..........#.#..', ';': '....#.....#.#..', '[': '##.#..#..#..##.', ']': '.##..#..#..#.##', '`': '#...#..........', '\\': '#..#...#...#..#', ' ': '...............',
};
const G57: Record<string, string> = {
  A: '.###.#...##...#######...##...##...#', B: '####.#...##...#####.#...##...#####.', C: '.###.#...##....#....#....#...#.###.', D: '####.#...##...##...##...##...#####.', E: '######....#....####.#....#....#####', F: '######....#....####.#....#....#....',
  G: '.###.#...##....#.####...##...#.###.', H: '#...##...##...#######...##...##...#', I: '.###...#....#....#....#....#...###.', J: '..###...#....#....#.#..#.#..#..##..', K: '#...##..#.#.#..##...#.#..#..#.#...#', L: '#....#....#....#....#....#....#####',
  M: '#...###.###.#.##.#.##...##...##...#', N: '#...##...###..##.#.##..###...##...#', O: '.###.#...##...##...##...##...#.###.', P: '####.#...##...#####.#....#....#....', Q: '.###.#...##...##...##.#.##..#..##.#', R: '####.#...##...#####.#.#..#..#.#...#',
  S: '.#####....#.....###.....#....#####.', T: '#####..#....#....#....#....#....#..', U: '#...##...##...##...##...##...#.###.', V: '#...##...##...##...##...#.#.#...#..', W: '#...##...##...##.#.##.#.##.#.#.#.#.', X: '#...##...#.#.#...#...#.#.#...##...#',
  Y: '#...##...#.#.#...#....#....#....#..', Z: '#####....#...#...#...#...#....#####', '0': '.###.#...##..###.#.###..##...#.###.', '1': '..#...##....#....#....#....#...###.', '2': '.###.#...#....#...#...#...#...#####', '3': '####.....#....#.###.....#....#####.',
  '4': '...#...##..#.#.#..#.#####...#....#.', '5': '######....####.....#....##...#.###.', '6': '.###.#....#....####.#...##...#.###.', '7': '#####....#...#...#...#....#....#...', '8': '.###.#...##...#.###.#...##...#.###.', '9': '.###.#...##...#.####....#....#.###.',
  '+': '.......#....#..#####..#....#.......', '-': '...............#####...............', '.': '..........................##...##..', '/': '....#....#...#...#...#...#....#....', '\\': '#....#.....#...#...#...#.....#....#', "'": '..#....#...#.......................',
  ',': '....................#....#...#.....', ';': '.......#....#.........#....#...#...', '[': '.###..#....#....#....#....#....###.', ']': '.###....#....#....#....#....#..###.', '`': '.#.....#...........................', '^': '..#...###.#.#.#..#....#....#....#..',
  v: '..#....#....#....#..#.#.#.###...#..', '<': '.......#...#...#####.#.....#.......', '>': '.......#.....#.#####...#...#.......', ' ': '...................................',
};
export interface BitFont { w: number; h: number; g: Record<string, string> }
export const F35: BitFont = { w: 3, h: 5, g: G35 };
export const F57: BitFont = { w: 5, h: 7, g: G57 };
export function pxTextW(s: string, f: BitFont = F57) { return s.length ? s.length * (f.w + 1) - 1 : 0; }
/** draw s at x, y (top left) in colour col; unknown characters print as a space */
export function pxText(p: Px, s: string, x: number, y: number, col: number, f: BitFont = F57) {
  let cx = x;
  for (const ch0 of s) {
    const ch = f.g[ch0] ? ch0 : f.g[ch0.toUpperCase()] ? ch0.toUpperCase() : ' '; const g = f.g[ch];
    for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) if (g[j * f.w + i] === '#') p.set(cx + i, y + j, col);
    cx += f.w + 1;
  }
}

// ------------------------------------------------------------------ the 3D pixel pass (OddWorld model3d, no ink contours)
export interface PassOpts {
  /** alpha threshold */ cut?: number;
  /** snap to the palette (default) or keep the colour (quantised to 26 levels) */ snap?: boolean;
  /** ordered-dither jitter before the snap (fraction of full scale) */ dither?: number;
  /** lit lip on the upper-left silhouette, shaded lip on the lower-right */ rim?: number; shade?: number;
  /** outline: 0 none, 1 four-way, 2 eight-way (a sel-out tint of the object) */ ink?: number;
  /** a dithered drop shadow: [dx, dy, alpha 0..1] in art px */ shadow?: [number, number, number] | null;
  /** saturation / contrast before the snap */ sat?: number; con?: number;
}
let M8 = new Uint8Array(0), C32 = new Int32Array(0);
/** src: premultiplied RGBA floats 0..1 at art resolution; writes straight RGBA bytes into out (w x h) */
export function pixelPass(src: Float32Array, w: number, h: number, out: Uint8ClampedArray, o: PassOpts = {}) {
  const N = w * h; if (M8.length < N) { M8 = new Uint8Array(N); C32 = new Int32Array(N); }
  const cut = o.cut ?? 0.5, rim = o.rim ?? 1, shd = o.shade ?? 1, dz = (o.dither ?? 0.05) * 255, sat = o.sat ?? 1.08, con = o.con ?? 1.06, snapOn = o.snap !== false, ink = o.ink ?? 1;
  for (let p = 0; p < N; p++) M8[p] = src[p * 4 + 3] >= cut ? 1 : 0;
  const M = M8, C = C32, op = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && M[y * w + x] === 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x; if (!M[p]) { C[p] = -1; continue; }
    const a = src[p * 4 + 3]; let r = src[p * 4] / a, g = src[p * 4 + 1] / a, b = src[p * 4 + 2] / a;
    const l = r * 0.3 + g * 0.59 + b * 0.11;
    r = (l + (r - l) * sat - 0.5) * con + 0.5; g = (l + (g - l) * sat - 0.5) * con + 0.5; b = (l + (b - l) * sat - 0.5) * con + 0.5;
    const ul = !op(x - 1, y) || !op(x, y - 1), lr = !op(x + 1, y) || !op(x, y + 1);
    if (ul && !lr) { const k = 1 + 0.22 * rim; r = r * k + 0.05 * rim; g = g * k + 0.04 * rim; b = b * k + 0.015 * rim; }
    else if (lr && !ul) { const k = 1 - 0.3 * shd; r *= k; g *= k; b *= k * 1.04; }
    let R0 = r * 255, G0 = g * 255, B0 = b * 255; const j = (bayer(x, y) - 0.5) * dz; R0 += j; G0 += j; B0 += j;
    if (snapOn) C[p] = snapRGB(R0, G0, B0);
    else { const q = (v: number) => Math.max(0, Math.min(255, Math.round(v / 10.2) * 10.2)) | 0; C[p] = (q(R0) << 16) | (q(G0) << 8) | q(B0); }
  }
  // outline + shadow
  const sh = o.shadow; const sa = sh ? Math.round(sh[2] * 255) : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, q = p * 4;
    if (M[p]) { const c = C[p]; out[q] = (c >> 16) & 255; out[q + 1] = (c >> 8) & 255; out[q + 2] = c & 255; out[q + 3] = 255; continue; }
    let nb = -1;
    if (ink) {
      if (op(x - 1, y)) nb = C[p - 1]; else if (op(x + 1, y)) nb = C[p + 1]; else if (op(x, y - 1)) nb = C[p - w]; else if (op(x, y + 1)) nb = C[p + w];
      else if (ink > 1) { if (op(x - 1, y - 1)) nb = C[p - w - 1]; else if (op(x + 1, y - 1)) nb = C[p - w + 1]; else if (op(x - 1, y + 1)) nb = C[p + w - 1]; else if (op(x + 1, y + 1)) nb = C[p + w + 1]; }
    }
    if (nb >= 0) { const c = selOut(nb); out[q] = (c >> 16) & 255; out[q + 1] = (c >> 8) & 255; out[q + 2] = c & 255; out[q + 3] = 255; continue; }
    if (sh && ((x + y) & 1) === 0) {
      const sx = x - sh[0], sy = y - sh[1];
      if (sx >= 0 && sy >= 0 && sx < w && sy < h && M[sy * w + sx]) { out[q] = 8; out[q + 1] = 5; out[q + 2] = 4; out[q + 3] = sa; continue; }
    }
    out[q] = out[q + 1] = out[q + 2] = out[q + 3] = 0;
  }
}

// ------------------------------------------------------------------ photo -> material in pixels
/** organic cluster threshold 0..1: value noise on a 2 px lattice (tiles with period pw x ph when given) */
export function clusterT(x: number, y: number, seed = 1, pw = 0, ph = 0) {
  const gx = x / 2, gy = y / 2, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
  const cw = pw ? pw / 2 : 0, chh = ph ? ph / 2 : 0;
  const hv = (i: number, j: number) => hash(cw ? ((i % cw) + cw) % cw : i, chh ? ((j % chh) + chh) % chh : j, seed);
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hv(ix, iy) + (hv(ix + 1, iy) - hv(ix, iy)) * sx, b = hv(ix, iy + 1) + (hv(ix + 1, iy + 1) - hv(ix, iy + 1)) * sx;
  return (a + (b - a) * sy) * 0.8 + hash(x, y, seed + 9) * 0.2;
}
export interface RampOpts { lo?: number; hi?: number; gamma?: number; span?: [number, number]; seed?: number; wrap?: boolean; alphaCut?: number }
/** map an RGBA image's luminance onto a ramp (percentile-normalised), clustered dither between steps; in place */
export function rampMap(d: Uint8ClampedArray, w: number, h: number, ramp: Ramp, o: RampOpts = {}) {
  const N = w * h, hist = new Uint32Array(256); let n = 0;
  for (let i = 0; i < N; i++) { if (d[i * 4 + 3] < 8) continue; hist[Math.min(255, Math.round(d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11))]++; n++; }
  const pct = (f: number) => { let acc = 0; const want = n * f; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= want) return i; } return 255; };
  const L0 = pct(o.lo ?? 0.02), L1 = Math.max(L0 + 1, pct(o.hi ?? 0.98)), g = o.gamma ?? 1;
  const s0 = o.span?.[0] ?? 0, s1 = o.span?.[1] ?? ramp.length - 1, seed = o.seed ?? 3, pw = o.wrap ? w : 0, ph = o.wrap ? h : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; if (d[i + 3] < 8) { d[i + 3] = 0; continue; }
    let t = ((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) - L0) / (L1 - L0); t = t < 0 ? 0 : t > 1 ? 1 : t; if (g !== 1) t = Math.pow(t, g);
    const f = s0 + t * (s1 - s0), k = Math.floor(f), idx = f - k > clusterT(x, y, seed, pw, ph) ? k + 1 : k;
    const c = at(ramp, Math.min(s1, idx)); d[i] = (c >> 16) & 255; d[i + 1] = (c >> 8) & 255; d[i + 2] = c & 255;
    if (o.alphaCut !== undefined) d[i + 3] = d[i + 3] >= o.alphaCut * 255 ? 255 : 0;
  }
}

// ------------------------------------------------------------------ canvases
/** a canvas for whole pixels: w x h art px shown at scale CSS px each */
export function crisp(w: number, h: number, scale = 2): { cv: HTMLCanvasElement; c: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  cv.style.width = w * scale + 'px'; cv.style.height = h * scale + 'px'; cv.style.imageRendering = 'pixelated';
  const c = cv.getContext('2d')!; c.imageSmoothingEnabled = false; return { cv, c };
}
/** a nearest-neighbour copy k times larger */
export function upscale(src: HTMLCanvasElement | Px, k: number): HTMLCanvasElement {
  const s = src instanceof Px ? src.canvas() : src, c = document.createElement('canvas'); c.width = s.width * k; c.height = s.height * k;
  const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; g.drawImage(s, 0, 0, c.width, c.height); return c;
}
