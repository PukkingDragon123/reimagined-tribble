// Anime face painter: paints the planar face block of a character's atlas (skin, fringe, beard shading, eyes, brows,
// mouth, scars, eyepatch, race specials, the cogborn LED screen) for one FaceState. Expressions, blinks, talking and
// pupils only repaint this small rect.
import type { Pix, RGB } from './pix';
import { tone, mix, darken, lighten, h2, vnoise } from './pix';
import type { FaceBlock } from './mesh';
import type { PaintCtx } from './paint';

export type Expr = 'neutral' | 'happy' | 'angry' | 'sad' | 'surprised' | 'hurt' | 'ko' | 'smug' | 'laugh' | 'determined' | 'sleep' | 'scared' | 'eat' | 'serious' | 'talk' | 'wink';
export const EXPRESSIONS: Expr[] = ['neutral', 'happy', 'angry', 'sad', 'surprised', 'hurt', 'ko', 'smug', 'laugh', 'determined', 'sleep', 'scared', 'eat', 'serious', 'wink'];
export interface FaceState { expr: Expr | string; blink: number; mouth: number; look: number }

export type FaceSkin = (x: number, y: number, i: number, j: number, o: number[]) => void;

const FRINGE = new Set(['spiky', 'wild', 'bun', 'pony', 'long', 'braids', 'afro']);

export function paintFace(pix: Pix, B: FaceBlock, X: PaintCtx, st: FaceState) {
  const { P, L, pal } = X;
  const W = B.w, H = B.h, d = pix.d, S = pix.w;
  const o = [0, 0, 0];
  const px = (x: number) => (x - B.x0) * B.dens; // metres -> block px
  const py = (y: number) => (B.y1 - y) * B.dens;
  const set = (i: number, j: number, c: ArrayLike<number>, glow = 0) => {
    i = Math.round(i); j = Math.round(j);
    if (i < 0 || j < 0 || i >= W || j >= H) return;
    const p = ((B.y + j) * S + B.x + i) * 4;
    d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = glow > 0 ? 255 - Math.round(Math.min(1, glow) * 127) : 255;
  };
  const get = (i: number, j: number): RGB => { const p = ((B.y + j) * S + B.x + i) * 4; return [d[p], d[p + 1], d[p + 2]]; };
  const cx = W / 2 - 0.5; // centre column (between two pixels for even W)
  const sc = W / 38;
  const ey = Math.round(py(P.eyeY)), by = Math.round(py(P.browY)), my = Math.round(py(P.mouthY)), ny = Math.round(py(P.noseY));
  const ex = Math.round((P.gill ? 0.5 : P.giant ? 0.38 : 0.42) * P.hw * B.dens);
  const ink: RGB = [34, 24, 36];
  const expr = st.expr as string;
  // ---------------- base skin
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = B.x0 + (i + 0.5) / B.dens, y = B.y1 - (j + 0.5) / B.dens;
    if (X.faceSkin) X.faceSkin(x, y, B.x + i, B.y + j, o); else { o[0] = pal.skin[0]; o[1] = pal.skin[1]; o[2] = pal.skin[2]; }
    set(i, j, o);
  }
  // ---------------- cogborn: an LED screen face
  if (P.cog && (L.extra?.screenFace !== false)) { screenFace(set, W, H, ey, my, ex, sc, st, pal.glow); return; }
  // soft side shading so the planar block reads round
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const t = Math.abs(i - cx) / (W / 2);
    if (t > 0.72 && ((i + j) & 1 || t > 0.84)) { const c = get(i, j); set(i, j, mix(c, darken(c, 0.25), 0.6)); }
  }
  // ---------------- raccoon mask / race marks
  const snout = L.extra?.snout;
  if (snout === 'raccoon') {
    for (let j = ey - Math.round(3 * sc); j <= ey + Math.round(3 * sc); j++) for (let i = 0; i < W; i++) {
      const t = Math.abs(i - cx);
      if (t < ex + 5 * sc && t > 1.5) set(i, j, [44, 40, 48]);
    }
    for (let i = 0; i < W; i++) { const t = Math.abs(i - cx); if (t > 2 && t < ex + 3 * sc) set(i, ey - Math.round(4 * sc), lighten(pal.skin, 0.5)); }
  }
  if (P.gill) for (let k = 0; k < 3; k++) for (const s of [-1, 1]) set(cx + s * (ex + 3 + k), ey + 4 + (k & 1), darken(pal.skin, 0.2)); // cheek spots
  if (P.sky) for (const s of [-1, 1]) for (let k = 0; k < 3; k++) set(cx + s * (ex + 4 + k), ey - 1 - k, lighten(pal.feather, 0.1)); // feather marks
  // ---------------- beard / stubble shading (lower face)
  const beard = L.beard;
  if (beard && beard !== 'none') {
    const bc = pal.beard;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const t = Math.abs(i - cx), y = j;
      if (beard === 'stubble') { if (y > my - 2 && t < ex + 4 && h2(i, j, 31) > 0.55) set(i, j, mix(get(i, j), bc, 0.35)); continue; }
      const cheek = (beard === 'full' || beard === 'long' || beard === 'braided' || beard === 'mutton') && t > ex * 0.95 && y > ey + 2 * sc + (t > ex + 4 ? 0 : 2);
      const chin = beard !== 'mutton' && beard !== 'moustache' && beard !== 'goatee' && y > my + 1;
      const stache = beard !== 'mutton' && beard !== 'goatee' && Math.abs(y - (my - 1.5 * sc)) < 1.2 * sc && t < 4.5 * sc;
      if (cheek || chin || stache) {
        tone(o, bc, 0.95 + (vnoise(i * 0.9, j * 0.35, 3) - 0.5) * 0.35, B.x + i, B.y + j); set(i, j, o);
      }
    }
  }
  // ---------------- fringe tips under the hair shell
  const style = L.hair || 'none';
  const hasHat = L.hat === 'bandana' || L.hat === 'helmet';
  if (!P.beast && !P.gill && (FRINGE.has(style) || hasHat)) {
    const edge = Math.round(py(P.browY + 0.06 * P.hu));
    const col = hasHat && L.hat === 'bandana' ? pal.acc : hasHat ? pal.metal : pal.hair;
    for (let i = 0; i < W; i++) {
      const t = Math.abs(i - cx) / (W / 2);
      const k = Math.round(i / (3 * sc));
      const len = hasHat ? 1 : Math.round((2 + h2(k, 3, X.seed) * 3.5) * sc * (1 - Math.abs(((i / (3 * sc)) % 1) - 0.5) * 1.6) + (t > 0.55 ? 3 : 0));
      for (let j = Math.max(0, edge - 4); j <= edge + len; j++) { tone(o, col, j > edge + len - 2 ? 0.84 : 1, B.x + i, B.y + j); set(i, j, o); }
    }
  }
  // ---------------- cheeks / nose
  if (!P.beast) {
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const i = cx + s * (ex + 1 + k), j = ey + Math.round(3 * sc); if ((k & 1) === 0 || expr === 'happy' || expr === 'laugh') set(i, j, mix(get(Math.round(i), j), pal.blush, 0.55)); }
    if (!P.gill && !snout) { set(cx, ny + 1, darken(pal.skin, 0.22)); set(cx + 1, ny + 1, darken(pal.skin, 0.12)); }
  }
  // ---------------- scars
  const scars = L.extra?.scars ?? 0;
  if (scars > 0) {
    const c: RGB = mix(pal.skin, [200, 90, 100], 0.6);
    for (let k = -4; k <= 3; k++) { set(cx + ex + 1 + k * 0.6, ey + 3 + k, c); if (k % 2 === 0) set(cx + ex + k * 0.6, ey + 3 + k, darken(c, 0.2)); }
    if (scars > 1) for (let k = -4; k <= 4; k++) set(cx - ex + k * 0.4, ey + k, c);
  }
  // ---------------- eyes, brows, mouth
  const eyes = L.eyes || (P.beast ? 'beady' : 'round');
  const blink = st.blink > 0.5;
  for (const s of [-1, 1]) {
    const patched = L.extra?.eyepatch && s < 0;
    if (patched) continue;
    const ecx = cx + s * ex;
    eye(set, get, ecx, ey, s, eyes, expr, blink, st.look, sc, pal.eye, ink, L.eyes === 'glow');
    brow(set, ecx, by + (P.giant ? 1 : 0), s, expr, sc, L.extra?.age === 'old' ? pal.beard : darken(pal.hair, 0.15), P.giant || L.extra?.age === 'old');
  }
  if (L.extra?.eyepatch) {
    const ecx = cx - ex;
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (i * i + j * j * 1.2 < 12) set(ecx + i, ey + j, j < -1 ? [50, 40, 46] : [26, 20, 26]);
    for (let k = 0; k < W; k++) { const j = ey - 3 - Math.round((k - ecx) * 0.45); if (Math.abs(k - ecx) > 3 && j >= 0) set(k, j, [30, 24, 30]); }
  }
  mouth(set, get, cx, my, expr, st.mouth, sc, ink, pal, !!L.extra?.goldTooth, P.gill ? 1.5 : 1, beard && beard !== 'stubble' && beard !== 'none' ? pal.beard : null);
}

type Set = (i: number, j: number, c: ArrayLike<number>, glow?: number) => void;
type Get = (i: number, j: number) => RGB;

function eye(set: Set, get: Get, ecx: number, ey: number, s: number, kind: string, expr: string, blink: boolean, look: number, sc: number, iris: RGB, ink: RGB, glow: boolean) {
  const r = (v: number) => Math.round(v * sc);
  const white: RGB = [250, 246, 240];
  const closedLine = (curve: number) => { for (let k = -r(3); k <= r(3); k++) set(ecx + k, ey + Math.round(curve * (k * k) / (9 * sc * sc)) - 1, ink); };
  if (expr === 'ko') { for (let k = -2; k <= 2; k++) { set(ecx + k, ey + k, ink); set(ecx + k, ey - k, ink); } return; }
  if (expr === 'sleep' || blink) { closedLine(expr === 'sleep' ? 1.5 : 0.7); return; }
  if (expr === 'happy' || expr === 'laugh') { closedLine(-2.2); return; } // ^ ^
  if (expr === 'wink' && s < 0) { closedLine(-2); return; }
  if (expr === 'hurt') { for (let k = 0; k <= 3; k++) { set(ecx - s * 2 + s * k, ey - 2 + k * 0.7, ink); set(ecx - s * 2 + s * k, ey + 2 - k * 0.7, ink); } return; } // > <
  if (kind === 'beady') {
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 0; i++) set(ecx + i + (s > 0 ? 1 : 0), ey + j, ink);
    set(ecx + (s > 0 ? 0 : -1), ey - 1, white);
    if (expr === 'angry' || expr === 'determined' || expr === 'serious') for (let i = -2; i <= 2; i++) set(ecx + i, ey - 2 - (i * s > 0 ? 1 : 0), ink);
    return;
  }
  // anime eye: shape by kind, squashed by expression
  let rx = 3.4, ry = kind === 'sharp' ? 2.6 : 4.2, lid = 0;
  if (kind === 'sleepy') lid = 0.45;
  if (expr === 'angry' || expr === 'determined' || expr === 'serious') { lid = Math.max(lid, 0.3); }
  if (expr === 'surprised' || expr === 'scared') { ry *= 1.15; rx *= 1.05; lid = 0; }
  if (expr === 'sad') lid = Math.max(lid, 0.2);
  if (expr === 'smug') lid = Math.max(lid, 0.4);
  const RX = rx * sc, RY = ry * sc;
  const pupil = Math.round(look * 1.2 * sc);
  const top = Math.round(-RY + lid * 2 * RY);
  for (let j = Math.floor(-RY); j <= Math.ceil(RY); j++) for (let i = Math.floor(-RX); i <= Math.ceil(RX); i++) {
    const slant = kind === 'sharp' ? (i * s) * 0.35 : 0; // outer corner lifts
    const jj = j + slant;
    const e = (i * i) / (RX * RX) + (jj * jj) / (RY * RY);
    if (e > 1.05) continue;
    if (j < top) continue;
    let c: RGB;
    const ii = i - pupil;
    const irisE = (ii * ii) / (RX * RX * 0.62) + ((jj - 0.4) * (jj - 0.4)) / (RY * RY * 0.8);
    if (irisE < 1) {
      const pE = (ii * ii) / (RX * RX * 0.14) + ((jj - 0.2) * (jj - 0.2)) / (RY * RY * 0.3);
      c = pE < 1 && !(expr === 'surprised' || expr === 'scared') ? [20, 14, 26] : mix(darken(iris, 0.35), lighten(iris, 0.25), Math.max(0, Math.min(1, (jj + RY) / (2 * RY))));
      if (glow) c = lighten(iris, 0.3);
    } else c = white;
    set(ecx + i, ey + j, c, glow && irisE < 1 ? 1 : 0);
  }
  // top lash line (thick), outer flick, highlight
  for (let i = Math.floor(-RX) - 1; i <= Math.ceil(RX); i++) {
    const slant = kind === 'sharp' ? (i * s) * 0.35 : 0;
    const t = i / (RX + 0.5);
    const yy = Math.round(Math.max(top, -RY * Math.sqrt(Math.max(0, 1 - t * t)) - slant)) - 1;
    set(ecx + i, yy, ink); set(ecx + i, yy + 1, i * s > RX - 1.5 ? ink : get(Math.round(ecx + i), yy + 1));
  }
  set(ecx + s * (RX + 1), ey - RY * 0.6 - (kind === 'sharp' ? 1.5 : 0), ink);
  if (!glow) { set(ecx - 1 + pupil, ey - Math.round(RY * 0.35), white); set(ecx + pupil, ey - Math.round(RY * 0.35), white); set(ecx + 1 + pupil, ey + Math.round(RY * 0.4), lighten(iris, 0.6)); }
}

function brow(set: Set, ecx: number, by: number, s: number, expr: string, sc: number, col: RGB, bushy: boolean) {
  // s = +1 the character's left; inner end is toward the centre
  let tilt = 0, lift = 0;
  if (expr === 'angry' || expr === 'determined' || expr === 'serious') tilt = 1.6;
  if (expr === 'sad' || expr === 'scared' || expr === 'hurt') tilt = -1.3;
  if (expr === 'surprised') lift = -2;
  if (expr === 'smug') { tilt = s > 0 ? -1 : 0.6; }
  if (expr === 'happy' || expr === 'laugh') lift = -1;
  const len = Math.round(4 * sc) + (bushy ? 1 : 0);
  for (let k = -len; k <= len; k++) {
    const inner = -k * s / len; // 1 at inner end
    const yy = by + lift + Math.round(tilt * (inner + 1) * 0.5 * 1.4) - Math.round(1 - (k * k) / (len * len));
    set(ecx + k, yy, col); set(ecx + k, yy + 1, col);
    if (bushy) set(ecx + k, yy - 1, k % 2 ? col : lighten(col, 0.2));
  }
}

function mouth(set: Set, get: Get, cx: number, my: number, expr: string, open: number, sc: number, ink: RGB, pal: { skin: RGB; gold: RGB }, gold: boolean, wide: number, beardCol: RGB | null) {
  const dark: RGB = [90, 30, 44], tongue: RGB = [214, 96, 104], teeth: RGB = [250, 246, 236];
  const w = Math.round(2.5 * sc * wide);
  const talk = open > 0.5;
  let e = expr;
  if (talk && (e === 'neutral' || e === 'serious' || e === 'determined' || e === 'smug' || e === 'talk')) e = 'talkOpen';
  const fill = (x0: number, x1: number, y0: number, y1: number) => {
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const edge = j === y0 || j === y1 || i === x0 || i === x1;
      set(cx + i, my + j, edge ? ink : j === y1 - 1 && Math.abs(i) < (x1 - x0) / 3 ? tongue : dark);
    }
  };
  switch (e) {
    case 'happy': for (let k = -w - 1; k <= w + 1; k++) set(cx + k, my + Math.round(1.2 - (k * k) / ((w + 1) * (w + 1)) * 1.6), ink); if (gold) set(cx + 1, my, pal.gold); break;
    case 'laugh': case 'eat': case 'scared':
      for (let j = 0; j <= (e === 'scared' ? 3 : 4); j++) { const hw = Math.round((w + 1) * Math.sqrt(1 - j / 5.5)) + (e === 'scared' ? -1 : 0); for (let i = -hw; i <= hw; i++) set(cx + i, my - 1 + j, j === 0 ? (e === 'laugh' ? teeth : ink) : j >= 3 && Math.abs(i) < hw - 1 ? tongue : dark); set(cx - hw - 1, my - 1 + j, ink); set(cx + hw + 1, my - 1 + j, ink); }
      for (let i = -w; i <= w; i++) set(cx + i, my - 2, ink);
      if (gold && e === 'laugh') set(cx + 1, my - 1, pal.gold);
      break;
    case 'angry': // gritted teeth
      for (let i = -w - 1; i <= w + 1; i++) { set(cx + i, my - 1, ink); set(cx + i, my + 2, ink); set(cx + i, my, i % 2 ? teeth : lightTooth(teeth)); set(cx + i, my + 1, teeth); }
      set(cx - w - 2, my, ink); set(cx + w + 2, my, ink); set(cx - w - 2, my + 1, ink); set(cx + w + 2, my + 1, ink);
      if (gold) set(cx - 1, my, pal.gold);
      break;
    case 'surprised': fill(-1, 1, -1, 2); break;
    case 'talkOpen': fill(-w + 1, w - 1, -1, 2); break;
    case 'sad': for (let k = -w; k <= w; k++) set(cx + k, my + Math.round((k * k) / (w * w) * 1.4) - 1 + 1, ink); break;
    case 'hurt': for (let k = -w; k <= w; k++) set(cx + k, my + ((k & 1) ? 0 : 1), ink); break;
    case 'ko': for (let k = -w; k <= w; k++) set(cx + k, my + ((k & 1) ? 0 : 1), ink); set(cx + 1, my + 2, [230, 120, 140]); break;
    case 'smug': for (let k = -w; k <= w + 1; k++) set(cx + k, my - (k > w / 2 ? 1 : 0), ink); if (gold) set(cx + w, my - 1, pal.gold); break;
    case 'sleep': set(cx, my, ink); set(cx + 1, my, ink); break;
    case 'determined': case 'serious': for (let k = -w; k <= w; k++) set(cx + k, my, ink); set(cx - w - 1, my + 1, ink); set(cx + w + 1, my + 1, ink); break;
    default: for (let k = -w + 1; k <= w - 1; k++) set(cx + k, my, ink); set(cx - w, my - 1, ink); set(cx + w, my - 1, ink);
  }
  void get; void beardCol;
}
const lightTooth = (t: RGB): RGB => darken(t, 0.12);

function screenFace(set: Set, W: number, H: number, ey: number, my: number, ex: number, sc: number, st: FaceState, glow: RGB) {
  // dark glass with a bezel, scanlines, LED features
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const edge = i < 2 || j < 2 || i >= W - 2 || j >= H - 2;
    set(i, j, edge ? [60, 56, 64] : j % 2 ? [18, 30, 36] : [22, 38, 44]);
  }
  const g: RGB = glow, g2: RGB = mix(glow, [255, 255, 255], 0.4);
  const cx = W / 2 - 0.5, e = st.expr as string;
  const led = (i: number, j: number, c: RGB = g) => set(i, j, c, 1);
  for (const s of [-1, 1]) {
    const x = cx + s * ex;
    if (st.blink > 0.5 || e === 'sleep') { for (let k = -2; k <= 2; k++) led(x + k, ey + 1); continue; }
    if (e === 'happy' || e === 'laugh') { for (let k = -2; k <= 2; k++) led(x + k, ey - 1 + Math.abs(k) * 0.7); continue; }
    if (e === 'ko') { for (let k = -2; k <= 2; k++) { led(x + k, ey + k); led(x + k, ey - k); } continue; }
    if (e === 'angry' || e === 'determined') { for (let k = -2; k <= 2; k++) led(x + k, ey - 2 + Math.round((k * s) * 0.6 + 1)); for (let k = -1; k <= 1; k++) led(x + k, ey + 1); continue; }
    if (e === 'sad' || e === 'hurt') { for (let k = -2; k <= 2; k++) led(x + k, ey - 1 - Math.round((k * s) * 0.5)); led(x, ey + 2, g2); continue; }
    // default: a visor bar of light with a bright core, pupils shift with look
    const p = Math.round(st.look * 1.5);
    for (let j = -2; j <= 2; j++) for (let i = -3; i <= 3; i++) if (Math.abs(j) < 2 || Math.abs(i) < 2) led(x + i, ey + j, Math.abs(i - p) < 2 && Math.abs(j) < 1.5 ? g2 : g);
  }
  // mouth
  const w = Math.round(3 * sc);
  if (e === 'happy' || e === 'laugh') for (let k = -w; k <= w; k++) led(cx + k, my + 1 - Math.round((1 - (k * k) / (w * w)) * 2));
  else if (st.mouth > 0.5 || e === 'surprised' || e === 'eat') { for (let k = -2; k <= 2; k++) { led(cx + k, my - 1); led(cx + k, my + 2); } led(cx - 3, my); led(cx - 3, my + 1); led(cx + 3, my); led(cx + 3, my + 1); }
  else if (e === 'sad' || e === 'hurt') for (let k = -w; k <= w; k++) led(cx + k, my + Math.round((k * k) / (w * w) * 2) - 1);
  else for (let k = -w; k <= w; k++) if (k % 2 === 0 || e !== 'neutral') led(cx + k, my);
}
