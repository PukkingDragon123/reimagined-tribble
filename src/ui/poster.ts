// Bounty poster (also the save "ledger page"): unique aged poster paper, WANTED, an inked portrait slot,
// name, DEAD OR ALIVE, reward in gold, a pin at the top. States: clean, torn (a corner ripped away; animates
// the piece falling) and stitched (the tear sewn shut with red thread), matching save.ts poster.tear 0 / 1 / 2.
//   const p = poster({ name: 'Captain Marlow', reward: 1250000, portrait: canvas }); p.setState('torn');
import { ui, h } from './ui';
import { icon } from './icons';
import { paperSheet, texReady } from './textures';
import { h2 } from './pixel';
import { ticker, type NumberTicker } from './ticker';
import { silhouette, portraitInto } from './portrait';

export type PosterState = 'clean' | 'torn' | 'stitched';
export interface PosterOpts {
  name: string;
  reward: number;
  portrait?: HTMLCanvasElement | HTMLImageElement | string | null;
  title?: string;
  sub?: string;
  state?: PosterState;
  seed?: number;
  size?: 'lg' | 'sm';
  /** small line at the bottom (location / issuer) */
  label?: string;
  /** red rubber stamp across the poster ('REWOUND', 'CAPTURED'...) */
  stamp?: string;
  /** tilt in degrees (default: a random -2..2) */
  tilt?: number;
  /** make it a focusable button (save list) */
  focusable?: boolean;
  parent?: HTMLElement;
}
const ART = { lg: [140, 196], sm: [70, 98] } as const;

export class Poster {
  el: HTMLElement;
  inner: HTMLElement;
  state: PosterState;
  private o: PosterOpts; private paper: HTMLCanvasElement; private rewardT: NumberTicker; private stampEl: HTMLElement | null = null;
  private seed: number; private tear: [number, number][];
  constructor(o: PosterOpts) {
    this.o = o; this.state = o.state || 'clean'; this.seed = o.seed ?? hashName(o.name);
    const sz = o.size || 'lg';
    const el = (this.el = o.focusable ? h('button', `poster ${sz} focusable ui-block`, o.parent) : h('div', `poster ${sz}`, o.parent));
    if (o.focusable) (el as HTMLButtonElement).type = 'button';
    el.style.setProperty('--tilt', (o.tilt ?? (h2(this.seed, 3) - 0.5) * 4).toFixed(2) + 'deg');
    this.inner = h('div', 'ps-in', el);
    this.paper = document.createElement('canvas'); this.paper.className = 'ps-paper'; this.inner.appendChild(this.paper);
    const c = h('div', 'ps-content', this.inner);
    h('div', 'ps-wanted', c, o.title || 'WANTED');
    const pf = h('div', 'ps-portrait', c);
    portraitInto(pf, o.portrait || silhouette(o.name, '#c8a060', 'print'));
    h('div', 'ps-sub', c, o.sub || 'DEAD OR ALIVE');
    const nm = h('div', 'ps-name', c, o.name); if (o.name.length > 13) nm.classList.add('long');
    const rw = h('div', 'ps-reward', c); rw.appendChild(icon('gold', sz === 'lg' ? 32 : 16));
    this.rewardT = ticker(h('span', 'ps-num', rw), o.reward, { delta: false, sound: 'coin', dur: 1.2 });
    h('span', 'ps-g', rw, 'G');
    if (o.label) h('div', 'ps-label', c, o.label);
    h('i', 'spr spr-nail ps-pin', el);
    this.tear = tearLine(ART[sz][0], ART[sz][1], this.seed);
    if (o.stamp) this.setStamp(o.stamp);
    this.render(); void texReady.then(() => this.render()); // repaint on the real paper photo once it is decoded
  }
  /** Change state; animates the tear (piece falls away) or the stitching. */
  setState(s: PosterState, animate = true) {
    if (s === this.state) return;
    const prev = this.state; this.state = s;
    if (animate && s === 'torn' && prev === 'clean') this.dropPiece();
    if (animate && s === 'stitched') { this.el.classList.remove('stitching'); void this.el.offsetWidth; this.el.classList.add('stitching'); ui.sfx('cloth', 0.8); }
    this.render();
  }
  setReward(n: number, roll = true) { this.rewardT.set(n, !roll); }
  setStamp(text: string | null) {
    this.stampEl?.remove(); this.stampEl = null;
    if (text) { this.stampEl = h('div', 'ps-stamp', this.inner, text); ui.sfx('stamp', 0.6); }
  }

  private render() {
    const sz = this.o.size || 'lg'; const [W, H] = ART[sz];
    const sheet = paperSheet(W, H, { tone: 'poster', edge: 'torn', seed: this.seed, folds: 2, stains: 3, holes: true, vignette: 1.1 });
    const S = sheet.width / W; this.paper.width = sheet.width; this.paper.height = sheet.height;
    const g = this.paper.getContext('2d')!; g.clearRect(0, 0, sheet.width, sheet.height); g.drawImage(sheet, 0, 0);
    if (this.state !== 'clean') {
      const line = () => { g.beginPath(); this.tear.forEach(([x, y], i) => (i ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S))); };
      if (this.state === 'torn') {
        // the corner is gone; the rip shows pale fibres and a slightly darker, roughened band
        g.globalCompositeOperation = 'destination-out'; line(); g.lineTo((W + 2) * S, (H + 2) * S); g.closePath(); g.fill();
        g.globalCompositeOperation = 'source-atop';
        g.filter = `blur(${(0.8 * S).toFixed(1)}px)`; line(); g.strokeStyle = 'rgba(90, 58, 28, .35)'; g.lineWidth = 4.5 * S; g.stroke(); g.filter = 'none';
        line(); g.strokeStyle = 'rgba(255, 248, 226, .8)'; g.lineWidth = 2.2 * S; g.stroke();
      } else {
        // sewn shut: a dark scar and red cross-stitches with their shadows and needle holes
        g.globalCompositeOperation = 'source-atop';
        g.filter = `blur(${(1 * S).toFixed(1)}px)`; line(); g.strokeStyle = 'rgba(90, 58, 28, .4)'; g.lineWidth = 4 * S; g.stroke(); g.filter = 'none';
        line(); g.strokeStyle = 'rgba(42, 20, 8, .85)'; g.lineWidth = 1.1 * S; g.stroke();
        stitches(g, this.tear, S);
      }
      g.globalCompositeOperation = 'source-over';
    }
    // clip the DOM content to the remaining paper
    this.inner.style.clipPath = this.state === 'torn' ? `polygon(${clipPoly(this.tear, W, H)})` : '';
    this.el.classList.toggle('torn', this.state === 'torn'); this.el.classList.toggle('stitched', this.state === 'stitched');
  }
  /** the ripped corner falls away (a clone clipped to the complementary polygon) */
  private dropPiece() {
    const sz = this.o.size || 'lg'; const [W, H] = ART[sz];
    const piece = this.inner.cloneNode(true) as HTMLElement;
    const src = this.inner.querySelectorAll('canvas'), dst = piece.querySelectorAll('canvas');
    src.forEach((c, i) => { const t = dst[i]; t.width = c.width; t.height = c.height; t.getContext('2d')!.drawImage(c, 0, 0); });
    piece.classList.add('ps-piece');
    piece.style.clipPath = `polygon(${pieceClip(this.tear, W, H)})`;
    this.el.appendChild(piece);
    ui.sfx('tear', 0.9, 0.8);
    setTimeout(() => piece.remove(), 1100);
  }
}
export function poster(o: PosterOpts) { return new Poster(o); }

function hashName(s: string) { let x = 7; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) >>> 0; return x % 9973; }
/** jagged tear from the right edge (~72% down) to the bottom edge (~56% across), in art px: below the name + reward lines */
function tearLine(W: number, H: number, seed: number): [number, number][] {
  const a: [number, number] = [W + 1, H * (0.7 + h2(seed, 1) * 0.05)], b: [number, number] = [W * (0.52 + h2(seed, 2) * 0.08), H + 1];
  const pts: [number, number][] = [a]; const N = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3);
  for (let i = 1; i < N; i++) {
    const t = i / N; const nx = -(b[1] - a[1]), ny = b[0] - a[0]; const L = Math.hypot(nx, ny);
    const j = (h2(seed, i + 10) - 0.5) * 3.4 + Math.sin(t * 9 + seed) * 1.2;
    pts.push([a[0] + (b[0] - a[0]) * t + (nx / L) * j, a[1] + (b[1] - a[1]) * t + (ny / L) * j]);
  }
  pts.push(b); return pts;
}
/** signed side of the tear: > 0 = the ripped-off corner (bottom-right) */
function sideFn(pts: [number, number][]) {
  return (x: number, y: number) => {
    let best = Infinity, sign = -1;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; const dx = bx - ax, dy = by - ay; const L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)); const px = ax + dx * t, py = ay + dy * t; const d = Math.hypot(x - px, y - py);
      if (d < best) { best = d; sign = (dx * (y - ay) - dy * (x - ax)) > 0 ? -1 : 1; }
    }
    return best * sign;
  };
}
function clipPoly(pts: [number, number][], W: number, H: number) {
  const P = (x: number, y: number) => `${((x / W) * 100).toFixed(2)}% ${((y / H) * 100).toFixed(2)}%`;
  return ['0% 0%', '100% 0%', ...pts.map(([x, y]) => P(Math.min(W, x), Math.min(H, y))), '0% 100%'].join(',');
}
function pieceClip(pts: [number, number][], W: number, H: number) {
  const P = (x: number, y: number) => `${((x / W) * 100).toFixed(2)}% ${((y / H) * 100).toFixed(2)}%`;
  return [...pts.map(([x, y]) => P(Math.min(W, x), Math.min(H, y))), '100% 100%'].join(',');
}
/** red cross-stitches across the scar (thread with a shadow, needle holes at the ends) */
function stitches(g: CanvasRenderingContext2D, pts: [number, number][], S: number) {
  g.lineCap = 'round'; let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; const L = Math.hypot(bx - ax, by - ay); acc += L;
    if (acc < 7) continue; acc = 0;
    const nx = -(by - ay) / L, ny = (bx - ax) / L, tx = (bx - ax) / L, ty = (by - ay) / L, k = 3;
    const ends: [number, number, number, number][] = [[bx - nx * k - tx * k * 0.7, by - ny * k - ty * k * 0.7, bx + nx * k + tx * k * 0.7, by + ny * k + ty * k * 0.7], [bx - nx * k + tx * k * 0.7, by - ny * k + ty * k * 0.7, bx + nx * k - tx * k * 0.7, by + ny * k - ty * k * 0.7]];
    for (const [x0, y0, x1, y1] of ends) {
      g.fillStyle = 'rgba(30, 12, 4, .9)'; for (const [x, y] of [[x0, y0], [x1, y1]]) { g.beginPath(); g.arc(x * S, y * S, 0.7 * S, 0, Math.PI * 2); g.fill(); }
      g.strokeStyle = 'rgba(40, 10, 4, .45)'; g.lineWidth = 1.3 * S; g.beginPath(); g.moveTo(x0 * S + 0.5 * S, y0 * S + 0.6 * S); g.lineTo(x1 * S + 0.5 * S, y1 * S + 0.6 * S); g.stroke();
      const gr = g.createLinearGradient(x0 * S, y0 * S, x1 * S, y1 * S); gr.addColorStop(0, '#7a1612'); gr.addColorStop(0.5, '#c8382e'); gr.addColorStop(1, '#7a1612');
      g.strokeStyle = gr; g.lineWidth = 1.05 * S; g.beginPath(); g.moveTo(x0 * S, y0 * S); g.lineTo(x1 * S, y1 * S); g.stroke();
    }
  }
}
