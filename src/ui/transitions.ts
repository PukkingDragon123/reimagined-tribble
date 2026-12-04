// Screen transitions for modes.go(id, params, { transition }): 'fade', 'ink' (black ink floods in along tendrils:
// pixel metaballs on a low-res canvas; drains back out on reveal), 'paper' (a parchment sheet with torn edges
// wipes across) and 'cut'. installTransitions() plugs them into modes.transition.
// inkFlood({ origin }) is exported for the codex (ink spreading from a point).
import { modes, type Transition } from '../core/modes';
import { ui, h } from './ui';
import { h2, vnoise } from './pixel';
import { paperSheet } from './textures';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
function run(dur: number, fn: (t: number) => void): Promise<void> {
  return new Promise((res) => {
    let t = 0; fn(0);
    const off = ui.onTick((dt) => { t = Math.min(1, t + Math.min(dt, 1 / 30) / dur); fn(t); if (t >= 1) { off(); res(); } });
  });
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- ink
interface Blob { x: number; y: number; r: number; b: number }
export interface InkOpts { origin?: { x: number; y: number }; seed?: number; cover?: number; reveal?: number; parent?: HTMLElement }
/** Ink flood overlay. cover() floods the screen black; reveal() drains it; destroy() removes it. */
export class InkFlood {
  el: HTMLCanvasElement;
  private g: CanvasRenderingContext2D; private img: ImageData; private px: Uint32Array; private f: Float32Array; private nz: Float32Array;
  private cols: number; private rows: number; private blobs: Blob[] = []; private o: InkOpts;
  constructor(o: InkOpts = {}) {
    this.o = o;
    const cell = 5; this.cols = Math.ceil(innerWidth / cell); this.rows = Math.ceil(innerHeight / cell);
    this.el = document.createElement('canvas'); this.el.className = 'tr-ink'; this.el.width = this.cols; this.el.height = this.rows;
    (o.parent || ui.layer('transition')).appendChild(this.el);
    this.g = this.el.getContext('2d')!; this.img = this.g.createImageData(this.cols, this.rows); this.px = new Uint32Array(this.img.data.buffer);
    this.f = new Float32Array(this.cols * this.rows); this.nz = new Float32Array(this.cols * this.rows);
    const seed = o.seed ?? Math.floor(Math.random() * 1000);
    for (let y = 0; y < this.rows; y++) for (let x = 0; x < this.cols; x++) this.nz[y * this.cols + x] = (vnoise(x, y, 4, seed) - 0.5) * 0.35 + (h2(x, y, seed) - 0.5) * 0.12;
    this.plan(seed);
  }
  /** tendrils: chains of shrinking blobs that crawl inwards from the edges (or outwards from an origin) */
  private plan(seed: number) {
    const C = this.cols, Rr = this.rows; const B = this.blobs; const o = this.o.origin;
    const n = o ? 14 : 18;
    for (let i = 0; i < n; i++) {
      let x: number, y: number, ang: number;
      if (o) { x = (o.x / innerWidth) * C; y = (o.y / innerHeight) * Rr; ang = (i / n) * Math.PI * 2 + h2(i, 1, seed) * 0.4; }
      else {
        const side = i % 4; const u = (Math.floor(i / 4) + 0.5 + (h2(i, 2, seed) - 0.5) * 0.6) / Math.ceil(n / 4);
        x = side === 0 ? u * C : side === 1 ? C + 2 : side === 2 ? (1 - u) * C : -2; y = side === 0 ? -2 : side === 1 ? u * Rr : side === 2 ? Rr + 2 : (1 - u) * Rr;
        ang = Math.atan2(Rr / 2 - y, C / 2 - x) + (h2(i, 3, seed) - 0.5) * 0.9;
      }
      const len = (o ? 0.75 : 0.55) * Math.hypot(C, Rr) * (0.7 + h2(i, 4, seed) * 0.5); const steps = 26; let r0 = (o ? 9 : 12) + h2(i, 5, seed) * 8;
      const b0 = h2(i, 6, seed) * 0.18;
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        ang += (h2(i * 31 + k, 7, seed) - 0.5) * 0.5;
        x += Math.cos(ang) * (len / steps); y += Math.sin(ang) * (len / steps);
        B.push({ x, y, r: r0 * (1 - t * 0.75), b: b0 + t * 0.5 });
        if (k % 7 === 3) { // side drips
          const a2 = ang + (h2(i, k, seed) > 0.5 ? 1 : -1) * (0.9 + h2(k, i, seed)); let sx = x, sy = y;
          for (let j = 0; j < 5; j++) { sx += Math.cos(a2) * 2.2; sy += Math.sin(a2) * 2.2; B.push({ x: sx, y: sy, r: r0 * 0.35 * (1 - j / 6), b: b0 + t * 0.5 + 0.05 + j * 0.02 }); }
        }
      }
    }
    // big pools that swell to close the gaps
    for (let i = 0; i < 7; i++) B.push({ x: (0.15 + h2(i, 8, seed) * 0.7) * C, y: (0.15 + h2(i, 9, seed) * 0.7) * Rr, r: 0.16 * Math.max(C, Rr), b: 0.45 + h2(i, 10, seed) * 0.15 });
    if (o) B.push({ x: (o.x / innerWidth) * C, y: (o.y / innerHeight) * Rr, r: 22, b: 0 });
  }
  /** draw the flood at progress t (0 = clear, 1 = full black) */
  draw(t: number) {
    const C = this.cols, Rr = this.rows, f = this.f; f.fill(0);
    for (const bl of this.blobs) {
      const q = smooth(bl.b, bl.b + 0.32, t); if (q <= 0) continue;
      const r = bl.r * q; const R2 = r * r; const ext = Math.ceil(r * 2.2);
      const x0 = Math.max(0, Math.floor(bl.x - ext)), x1 = Math.min(C - 1, Math.ceil(bl.x + ext)), y0 = Math.max(0, Math.floor(bl.y - ext)), y1 = Math.min(Rr - 1, Math.ceil(bl.y + ext));
      for (let y = y0; y <= y1; y++) { const dy = y + 0.5 - bl.y; const row = y * C; for (let x = x0; x <= x1; x++) { const dx = x + 0.5 - bl.x; f[row + x] += R2 / (dx * dx + dy * dy + 0.5); } }
    }
    const flood = smooth(0.78, 1, t) * 3; const px = this.px, nz = this.nz;
    const INK = 0xff05070b, RIM = 0xe00a0e3a, STAIN = 0x700a1430; // abgr
    for (let i = 0; i < px.length; i++) {
      const v = f[i] + flood + nz[i];
      px[i] = v >= 1 ? INK : v >= 0.82 ? RIM : v >= 0.62 ? STAIN : 0;
    }
    this.g.putImageData(this.img, 0, 0);
  }
  async cover(dur = this.o.cover ?? 0.8) { ui.sfx('ink', 0.7); await run(dur, (t) => this.draw(t * t * (3 - 2 * t))); }
  async reveal(dur = this.o.reveal ?? 0.75) { await run(dur, (t) => this.draw(1 - t)); }
  destroy() { this.el.remove(); }
}
export function inkFlood(o: InkOpts = {}) { return new InkFlood(o); }

// ---------------------------------------------------------------- paper
const edgeUrl: string[] = [];
function tornEdge(right: boolean): string { // vertical torn strip (alpha mask): 12 x 96 art px, repeats along y
  const k = right ? 1 : 0; if (edgeUrl[k]) return edgeUrl[k];
  const W = 12, H = 96; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!;
  const im = g.createImageData(W, H); const d = new Uint32Array(im.data.buffer);
  for (let y = 0; y < H; y++) {
    const e = 2 + vnoise(0, y, 6, 3 + k, 16) * 6 + (vnoise(0, y, 2, 9 + k, 48) > 0.6 ? 2 : 0);
    for (let x = 0; x < W; x++) { const xx = right ? W - 1 - x : x; d[y * W + x] = xx >= e ? 0xffffffff : 0; }
  }
  g.putImageData(im, 0, 0); edgeUrl[k] = c.toDataURL(); return edgeUrl[k];
}
let sheetUrl = '';
function sheetTex(): string { if (!sheetUrl) sheetUrl = paperSheet(240, 136, { tone: 'parch', edge: 'clean', seed: 77, folds: 1, stains: 4, vignette: 0.5 }).toDataURL(); return sheetUrl; }
class PaperWipe {
  el: HTMLElement;
  constructor() {
    this.el = h('div', 'tr-paper', ui.layer('transition'));
    this.el.style.setProperty('--edge', `url("${tornEdge(false)}")`); this.el.style.setProperty('--edge-r', `url("${tornEdge(true)}")`);
    h('div', 'tr-sheet', this.el).style.backgroundImage = `url("${sheetTex()}")`;
  }
  async cover() { ui.sfx('page', 0.8); await run(0.55, (t) => this.at(1 - easeInOut(t))); }
  async reveal() { ui.sfx('paper', 0.7); await run(0.6, (t) => this.at(-easeInOut(t))); }
  /** 1 = off to the right, 0 = covering, -1 = off to the left */
  at(p: number) { this.el.style.transform = `translateX(${(p * 118).toFixed(2)}vw) rotate(${(p * -3).toFixed(2)}deg)`; }
  destroy() { this.el.remove(); }
}
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// ---------------------------------------------------------------- fade
class Fade {
  el: HTMLElement;
  constructor() { this.el = h('div', 'tr-fade', ui.layer('transition')); }
  async cover() { await run(0.35, (t) => { this.el.style.opacity = String(t); }); }
  async reveal() { await run(0.45, (t) => { this.el.style.opacity = String(1 - t); }); }
  destroy() { this.el.remove(); }
}

// ---------------------------------------------------------------- install
let active: { cover(): Promise<void>; reveal(): Promise<void>; destroy(): void } | null = null;
let blocker: HTMLElement | null = null;
/** Run a transition phase by hand (modes.go does this for you). */
export async function transition(phase: 'cover' | 'reveal', kind: Transition) {
  if (kind === 'cut') { if (phase === 'reveal') { active?.destroy(); active = null; blocker?.remove(); blocker = null; } return; }
  if (phase === 'cover') {
    active?.destroy();
    blocker = blocker || h('div', 'tr-block ui-block', ui.layer('transition'));
    active = kind === 'ink' ? new InkFlood() : kind === 'paper' ? new PaperWipe() : new Fade();
    await active.cover();
  } else {
    if (!active) return;
    await sleep(60);
    const a = active; await a.reveal(); a.destroy(); if (active === a) active = null;
    blocker?.remove(); blocker = null;
  }
}
let installed = false;
/** Plug the transitions into modes.transition. */
export function installTransitions() { if (installed) return; installed = true; modes.transition = transition; }
