// UI TEXTURES: real CC0 photo materials at full resolution (Poly Haven / ambientCG, baked by tools/ui-assets/bake.mjs
// into public/ui), exposed as CSS custom properties on :root by installTextures() (ui.init() runs it):
//   --tex-<k>                 seamless photo tiles at the full source resolution (1024 px), shown at 512 CSS px (1:1 at 2x DPR;
//                             parch / poster at 1024 CSS px):  var(--tex-walnut) 0 0 / 512px
//                             oak walnut teak drift deck frame veneer brass gold iron rust leather leather-dark leather-black
//                             leather-red parch poster blueprint canvas rope velvet stone glass strap
//   --frame-<k>               9-slice frames baked at 2x their CSS border:  border-image: var(--frame-wood) 40 / 20px round
//                             wood 40/20 · brass 20/10 · gold 32/16 · iron 24/12 · leather 32/16 · rope 28/14 · paper 24/12
//                             burnt / torn (edge overlays) 48/24
//   --plate-<k>, -hot, -down  button plates (9-slice 24 / 12px): brass gold iron wood red leather black
//   --mask-<torn|burnt|deckle> paper-edge alpha masks:  -webkit-mask-box-image: var(--mask-torn) 48 / 24px round
//   --spr-<k>                 studio-photographed hardware, the still picked for the device size:
//                             screw screw-iron rivet nail bracket buckle seal medal knob
//   --cursor / --cursor-hot   the cast-brass pointer (CSS cursor values)
//   paperSheet(w, h, o) -> canvas      a unique sheet cut from the real paper photo (aging, stains, folds, eaten edges)
//                                      at device resolution. w, h are half-CSS px (the sheet shows at 2w x 2h CSS px).
//   sheetURL(w, h, o) -> Promise<string>  the same, cached as a data URL, once the paper photos are decoded
//   texReady: Promise<void>            the paper photos are decoded (paperSheet paints a flat tone before that)
import { uiURL } from './models';
import { CURSOR_HOT } from './gen/cursor';

export const TEX: Record<string, string> = {};
const TILES = ['oak', 'walnut', 'teak', 'drift', 'deck', 'frame', 'veneer', 'brass', 'gold', 'iron', 'rust', 'leather', 'leather-dark', 'leather-black', 'leather-red', 'parch', 'poster', 'blueprint', 'canvas', 'rope', 'velvet', 'stone'];
const FRAMES = ['wood', 'brass', 'gold', 'iron', 'leather', 'rope', 'paper', 'burnt', 'torn'];
const PLATES = ['brass', 'gold', 'iron', 'wood', 'red', 'leather', 'black'];
/** hardware sprites and the CSS size they are mostly shown at (picks the still) */
const SPRITES: Record<string, number> = { screw: 16, 'screw-iron': 16, rivet: 10, nail: 12, bracket: 56, buckle: 28, seal: 96, medal: 52, knob: 30 };

let zoomF = () => 1;
/** ui.ts registers the UI zoom: sheets and sprites are made for the real device size */
export function setTexZoom(f: () => number) { zoomF = f; }
const devScale = () => Math.max(1, Math.min(3, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) * zoomF()));

const imgs: Record<string, HTMLImageElement> = {};
let readyRes: () => void = () => {};
export const texReady: Promise<void> = new Promise<void>((r) => { readyRes = r; });
const css = (u: string) => `url("${u}")`;
let installed = false;

export function installTextures() {
  if (installed) return; installed = true;
  const root = document.documentElement.style;
  const put = (name: string, url: string) => { TEX[name] = url; root.setProperty('--' + name, css(url)); };
  for (const k of TILES) put('tex-' + k, uiURL(`ui/tex/${k}.webp`));
  put('tex-glass', uiURL('ui/tex/glass.png')); put('tex-strap', uiURL('ui/tex/strap.png'));
  for (const k of FRAMES) put('frame-' + k, uiURL(`ui/frame/${k}.png`));
  for (const k of PLATES) for (const s of ['', '-hot', '-down']) put(`plate-${k}${s}`, uiURL(`ui/frame/plate-${k}${s}.png`));
  for (const k of ['torn', 'burnt', 'deckle']) put('mask-' + k, uiURL(`ui/mask/${k}.png`));
  refreshDeviceArt();
  // decode the paper photos (sheets are painted from them) and warm the cache for the frames everyone uses
  const load = (k: string, file: string) => new Promise<void>((res) => { const im = new Image(); im.decoding = 'async'; im.onload = () => { imgs[k] = im; res(); }; im.onerror = () => res(); im.src = uiURL(file); });
  Promise.all([load('parch', 'ui/tex/parch.webp'), load('poster', 'ui/tex/poster.webp'), load('blueprint', 'ui/tex/blueprint.webp')]).then(() => readyRes());
  for (const k of ['frame/wood.png', 'frame/brass.png', 'frame/leather.png', 'frame/plate-brass.png', 'frame/plate-wood.png', 'tex/walnut.webp', 'tex/leather-black.webp']) { const im = new Image(); im.src = uiURL('ui/' + k); }
}
/** re-pick the device-size art (hardware stills, the cursor) after a zoom / DPR change */
export function refreshDeviceArt() {
  const root = document.documentElement.style, k = devScale();
  for (const [name, base] of Object.entries(SPRITES)) {
    const need = base * k; const s = need <= 34 ? 32 : need <= 70 ? 64 : 128;
    const u = uiURL(`icons/hw/${name}-${s}.png`); TEX['spr-' + name] = u; root.setProperty('--spr-' + name, css(u));
  }
  { const u = uiURL(`icons/hw/porthole-${96 * k <= 100 ? 96 : 192}.png`); TEX['spr-porthole'] = u; root.setProperty('--spr-porthole', css(u)); }   // crew-token bezel
  // the cursor shows at 32 CSS px x UI zoom; image-set hands the OS a still at the device size
  const dpr = Math.max(1, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1), want = 32 * zoomF() * dpr;
  const s = [32, 48, 64, 96].find((v) => v >= want * 0.95) ?? 96, scale = s / (32 * zoomF());
  const hs = CURSOR_HOT[s] ?? [3, 3]; const hx = Math.round(hs[0] / scale), hy = Math.round(hs[1] / scale);
  const cur = (tag: string, fb: string) => `-webkit-image-set(url("${uiURL(`ui/cursor/pointer${tag}-${s}.png`)}") ${scale.toFixed(3)}x) ${hx} ${hy}, ${fb}`;
  root.setProperty('--cursor', cur('', 'default')); root.setProperty('--cursor-hot', cur('-hot', 'pointer'));
}

// ---------------------------------------------------------------- unique sheets
export interface SheetOpts { tone?: 'parch' | 'poster' | 'log' | 'blueprint'; edge?: 'torn' | 'burnt' | 'deckle' | 'clean'; seed?: number; folds?: 0 | 1 | 2; stains?: number; holes?: boolean; vignette?: number }
const hash = (i: number, s: number) => { let h = Math.imul(i | 0, 374761393) + Math.imul(s | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** 1D value noise (smooth) */
const n1 = (u: number, s: number) => { const i = Math.floor(u), f = u - i, t = f * f * (3 - 2 * f); return hash(i, s) * (1 - t) + hash(i + 1, s) * t; };
/** how far (CSS px) an eaten edge reaches into the sheet at u px along it */
function edgeDepth(kind: SheetOpts['edge'], u: number, s: number) {
  if (kind === 'torn') return 1.2 + n1(u / 9, s) * 4.5 + n1(u / 3.1, s + 7) * 1.6 + (n1(u / 40, s + 3) > 0.7 ? 3.5 : 0);
  if (kind === 'burnt') return 2 + n1(u / 22, s) * 9 + n1(u / 6, s + 5) * 3.2 + n1(u / 2.2, s + 9) * 1.2;
  return 0.6 + n1(u / 5, s) * 2.2 + n1(u / 1.7, s + 4) * 0.8;
}
/** the cut outline of a sheet (canvas px), clockwise, corners eaten a little deeper */
function edgePath(g: CanvasRenderingContext2D, W: number, H: number, px: number, kind: SheetOpts['edge'], seed: number) {
  const step = 2.5; g.beginPath();
  const side = (len: number, s: number, f: (t: number, d: number) => [number, number]) => {
    const n = Math.max(2, Math.ceil(len / px / step));
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = t * len / px; const corner = Math.min(t, 1 - t) * len / px;
      const extra = corner < 14 ? (14 - corner) * (kind === 'burnt' ? 0.55 : kind === 'torn' ? 0.3 : 0.08) : 0;
      const [x, y] = f(t, (edgeDepth(kind, u, seed + s) + extra) * px);
      if (i === 0 && s === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
  };
  side(W, 0, (t, d) => [t * W, d]); side(H, 1, (t, d) => [W - d, t * H]); side(W, 2, (t, d) => [W - t * W, H - d]); side(H, 3, (t, d) => [d, H - t * H]);
  g.closePath();
}
const TONE = {
  parch: { tex: 'parch', base: '#e0c896', age: 'rgba(150, 100, 40, A)', edge: 'rgba(110, 66, 22, A)' },
  log: { tex: 'parch', base: '#e8d4a6', age: 'rgba(140, 100, 50, A)', edge: 'rgba(100, 66, 30, A)' },
  poster: { tex: 'poster', base: '#d8b880', age: 'rgba(140, 84, 30, A)', edge: 'rgba(96, 52, 16, A)' },
  blueprint: { tex: 'blueprint', base: '#1e4a78', age: 'rgba(8, 24, 50, A)', edge: 'rgba(4, 14, 30, A)' },
};
const rgba = (t: string, a: number) => t.replace('A', a.toFixed(3));
/** Paint a unique sheet. w x h in half-CSS px; the canvas is made at device resolution. */
export function paperSheet(w: number, h: number, o: SheetOpts = {}): HTMLCanvasElement {
  const seed = o.seed ?? 1, T = TONE[o.tone ?? 'parch'], vig = o.vignette ?? 1, edge = o.edge ?? 'deckle';
  const px = devScale(), W = Math.max(4, Math.round(w * 2 * px)), H = Math.max(4, Math.round(h * 2 * px));
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!;
  const R = (i: number) => hash(i, seed * 7919 + 13);
  // the paper photo, 1:1 with CSS px, from a different spot of the tile for every sheet
  const im = imgs[T.tex];
  if (im) { const pat = g.createPattern(im, 'repeat')!; pat.setTransform(new DOMMatrix().scale(px).translate(-R(1) * 1024, -R(2) * 1024)); g.fillStyle = pat; }
  else g.fillStyle = T.base;
  g.fillRect(0, 0, W, H);
  // age: broad uneven darkening, then a darker rim
  g.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 5; i++) {
    const x = R(10 + i) * W, y = R(20 + i) * H, r = (0.25 + R(30 + i) * 0.45) * Math.max(W, H);
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(T.age, 0.1 + R(40 + i) * 0.12)); gr.addColorStop(1, rgba(T.age, 0));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }
  if (vig > 0) {
    const gr = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.56);
    gr.addColorStop(0, rgba(T.edge, 0)); gr.addColorStop(1, rgba(T.edge, 0.42 * vig)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.filter = `blur(${(10 * px).toFixed(1)}px)`; g.strokeStyle = rgba(T.edge, 0.38 * vig); g.lineWidth = 26 * px; g.strokeRect(0, 0, W, H); g.filter = 'none';
  }
  // stains: rings of dried tea / grog, a darker tide line round a faint wash
  const stains = o.stains ?? 2;
  for (let i = 0; i < stains; i++) {
    const cx = (0.12 + R(50 + i) * 0.76) * W, cy = (0.12 + R(60 + i) * 0.76) * H, r = (14 + R(70 + i) * 42) * px * Math.min(1.6, Math.max(0.5, Math.min(w, h) / 120));
    g.beginPath(); for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2, rr = r * (0.86 + n1(k * 0.55, seed + i * 31) * 0.28); const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; if (k) g.lineTo(x, y); else g.moveTo(x, y); }
    g.closePath(); g.fillStyle = rgba(T.age, 0.07 + R(80 + i) * 0.06); g.fill();
    g.filter = `blur(${(0.8 * px).toFixed(1)}px)`; g.strokeStyle = rgba(T.age, 0.3 + R(90 + i) * 0.2); g.lineWidth = (1.2 + R(95 + i) * 1.6) * px; g.stroke(); g.filter = 'none';
  }
  // folds: a crease shadow beside a lit ridge
  if (o.folds) {
    const crease = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
      g.globalCompositeOperation = 'multiply'; g.strokeStyle = rgba(T.edge, 0.32); g.lineWidth = 1.4 * px; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      const sh = g.createLinearGradient(x0, y0, x0 + nx * 18 * px, y0 + ny * 18 * px); sh.addColorStop(0, rgba(T.edge, 0.12)); sh.addColorStop(1, rgba(T.edge, 0));
      g.fillStyle = sh; if (nx) g.fillRect(x0, 0, 18 * px, H); else g.fillRect(0, y0, W, 18 * px);
      g.globalCompositeOperation = 'screen'; g.strokeStyle = 'rgba(255, 244, 214, .28)'; g.lineWidth = 1.4 * px; g.beginPath(); g.moveTo(x0 - nx * 1.6 * px, y0 - ny * 1.6 * px); g.lineTo(x1 - nx * 1.6 * px, y1 - ny * 1.6 * px); g.stroke();
    };
    crease(W / 2, 0, W / 2, H, 1, 0);
    const ys = o.folds > 1 ? [H / 3, (2 * H) / 3] : [H / 2]; for (const y of ys) crease(0, y, W, y, 0, 1);
    g.globalCompositeOperation = 'multiply';
  }
  if (o.holes) { // a nail hole near the top
    const x = W / 2, y = 10 * px; g.fillStyle = rgba(T.edge, 0.5); g.beginPath(); g.arc(x, y + px, 3.2 * px, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#120804'; g.beginPath(); g.arc(x, y, 2 * px, 0, Math.PI * 2); g.fill();
  }
  // the cut: eaten edges
  g.globalCompositeOperation = 'source-over';
  if (edge !== 'clean') {
    edgePath(g, W, H, px, edge, seed);
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = '#000'; g.fill();
    g.globalCompositeOperation = 'source-atop';
    if (edge === 'burnt') {
      g.filter = `blur(${(5 * px).toFixed(1)}px)`; g.strokeStyle = 'rgba(70, 30, 6, .7)'; g.lineWidth = 22 * px; g.stroke();
      g.filter = `blur(${(1.2 * px).toFixed(1)}px)`; g.strokeStyle = 'rgba(24, 9, 2, .95)'; g.lineWidth = 6 * px; g.stroke(); g.filter = 'none';
    } else if (edge === 'torn') {
      g.strokeStyle = 'rgba(255, 249, 228, .75)'; g.lineWidth = 3.2 * px; g.stroke();
      g.filter = `blur(${(1.5 * px).toFixed(1)}px)`; g.strokeStyle = rgba(T.edge, 0.35); g.lineWidth = 9 * px; g.stroke(); g.filter = 'none';
    } else { g.strokeStyle = rgba(T.edge, 0.4); g.lineWidth = 2 * px; g.stroke(); }
    g.globalCompositeOperation = 'source-over';
  }
  return c;
}
const sheetCache = new Map<string, Promise<string>>();
/** a sheet as a data URL, painted once the paper photos are in (cached by size + options) */
export function sheetURL(w: number, h: number, o: SheetOpts = {}): Promise<string> {
  const k = `${w}x${h}:${devScale()}:${JSON.stringify(o)}`; let p = sheetCache.get(k);
  if (!p) { p = texReady.then(() => paperSheet(w, h, o).toDataURL('image/webp', 0.9)); sheetCache.set(k, p); }
  return p;
}
