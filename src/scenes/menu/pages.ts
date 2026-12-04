// Page art for the menu's physical items: torn ledger strips (an entry per action, ruled like the King's books)
// and WANTED posters (a save / the suspended run: engraved portrait, name, bounty, where and when).
import type { CharLook } from '../../data/types';
import { portraitAsync } from '../../chars/portrait';
import { paperCanvas, inkText, inkRule, printPortrait, stampText } from './paper';
import { fmt } from '../../core/util';

/** fonts must be in before canvas text (Alagard / pixel fonts are @font-face, font-display: block) */
export const fontsReady = Promise.all([
  document.fonts.load('96px Alagard'), document.fonts.load('32px RoyaltyMono'), document.fonts.load('32px NanoPlus'),
]).catch(() => undefined);

/** A torn ledger strip with an entry: number in the margin, the label large in Alagard (read from across a clearing). */
export async function stripArt(label: string, seed: number, no: number, W = 1024, H = 264): Promise<HTMLCanvasElement> {
  await fontsReady;
  const c = await paperCanvas(W, H, { tone: 'log', edge: 'torn', seed, stains: 1, folds: 0, vignette: 0.9 });
  const g = c.getContext('2d')!;
  // ruled like the ledger: faint blue lines, a red margin
  g.save(); g.globalCompositeOperation = 'multiply';
  g.strokeStyle = 'rgba(70, 90, 125, .22)'; g.lineWidth = 2;
  for (let y = 44; y < H - 16; y += 56) { g.beginPath(); g.moveTo(24, y); g.lineTo(W - 24, y); g.stroke(); }
  g.strokeStyle = 'rgba(160, 40, 30, .35)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(150, 12); g.lineTo(150, H - 12); g.stroke();
  g.restore();
  inkText(g, `No.${no}`, 76, 146, { size: 32, font: 'mono', alpha: 0.6 });
  inkText(g, label, (W + 150) / 2, 178, { size: 140, maxW: W - 250, color: 'rgba(24, 14, 8, A)' });
  return c;
}

export interface WantedInfo { name: string; bounty: number; look?: CharLook | null; line?: string; stamp?: string; title?: string; sub?: string; state?: 'clean' | 'torn' | 'stitched' | 'scarred'; seed?: number }
/** A WANTED poster: engraved portrait, name, bounty in Gold, a line of where/when, an optional rubber stamp. */
export async function wantedArt(o: WantedInfo, W = 768, H = 1024): Promise<HTMLCanvasElement> {
  await fontsReady;
  const seed = o.seed ?? 7;
  const c = await paperCanvas(W, H, { tone: 'poster', edge: 'torn', seed, stains: 3, folds: 2, holes: true, vignette: 1.1 });
  const g = c.getContext('2d')!;
  inkText(g, o.title ?? 'WANTED', W / 2, 168, { size: 128, color: 'rgba(30, 14, 6, A)', maxW: W - 120, spacing: 0.04 });
  inkRule(g, 110, W - 110, 196, 4);
  const px = 184, py = 226, pw = 400, ph = 380;
  let face: HTMLCanvasElement | null = null;
  if (o.look) { try { face = await portraitAsync(o.look, { pose: 'bust', size: 400, bg: null }); } catch { face = null; } }
  if (face) {
    // a pale wash behind the engraving so the print reads
    g.save(); g.globalCompositeOperation = 'multiply'; g.fillStyle = 'rgba(150, 110, 60, .18)'; g.fillRect(px, py, pw, ph); g.restore();
    printPortrait(g, face, px, py, pw, ph);
  } else {
    g.save(); g.globalCompositeOperation = 'multiply'; g.fillStyle = 'rgba(60, 36, 16, .55)';
    g.beginPath(); g.ellipse(W / 2, py + ph * 0.42, 92, 112, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(W / 2, py + ph + 40, 190, 150, 0, Math.PI, 0); g.fill(); g.restore();
    printPortrait(g, document.createElement('canvas'), px, py, pw, ph);
  }
  inkText(g, o.sub ?? 'DEAD OR ALIVE', W / 2, 668, { size: 32, alpha: 0.78, spacing: 0.12 });
  inkText(g, o.name, W / 2, 768, { size: 80, maxW: W - 120, color: 'rgba(24, 12, 6, A)' });
  inkText(g, `${fmt(o.bounty)} G`, W / 2, 872, { size: 80, color: 'rgba(98, 26, 14, A)' });
  if (o.line) inkText(g, o.line, W / 2, 948, { size: 32, font: 'mono', alpha: 0.7, maxW: W - 140 });
  if (o.stamp) stampText(g, o.stamp, W * 0.66, 520, 56, -0.22);
  if (o.state === 'stitched' || o.state === 'scarred') stitchScar(g, W, H, seed);
  if (o.state === 'torn' || o.state === 'scarred') tearCorner(g, W, H, seed + (o.state === 'scarred' ? 5 : 0));
  return c;
}

/** a jagged line across the sheet, from a cubic through seeded wobble: [x, y][] */
function jag(x0: number, y0: number, x1: number, y1: number, seed: number, amp: number, n = 26): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, r = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453;
    const j = (r - Math.floor(r) - 0.5) * amp * (i % 2 ? 1 : 0.55);
    pts.push([x0 + (x1 - x0) * t - (y1 - y0) * j / Math.hypot(x1 - x0, y1 - y0), y0 + (y1 - y0) * t + (x1 - x0) * j / Math.hypot(x1 - x0, y1 - y0)]);
  }
  return pts;
}
/** used once: the bottom corner is gone (the strip the King kept), the new edge fibrous and paler */
function tearCorner(g: CanvasRenderingContext2D, W: number, H: number, seed: number) {
  const left = seed % 2 === 0;
  const pts = left ? jag(-10, H * 0.62, W * 0.58, H + 10, seed, 30) : jag(W * 0.42, H + 10, W + 10, H * 0.6, seed, 30);
  g.save();
  // the fibrous lip: a pale band just inside the cut
  g.globalCompositeOperation = 'source-atop'; g.strokeStyle = 'rgba(244, 228, 196, .85)'; g.lineWidth = 9; g.lineJoin = 'round';
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (left) { g.lineTo(-10, H + 10); } else { g.lineTo(W + 10, H + 10); }
  g.closePath(); g.fill();
  g.restore();
}
/** repaired once: a tear line across the sheet, the halves a hair apart, cross-stitched in tarred thread */
function stitchScar(g: CanvasRenderingContext2D, W: number, H: number, seed: number) {
  const pts = jag(-6, H * 0.47, W + 6, H * 0.55, seed + 3, 22, 30);
  g.save();
  g.globalCompositeOperation = 'multiply'; g.lineJoin = 'round';
  g.strokeStyle = 'rgba(70, 44, 22, .55)'; g.lineWidth = 5; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = 'rgba(250, 236, 206, .6)'; g.lineWidth = 2; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y - 3) : g.moveTo(x, y - 3))); g.stroke();
  // the stitches: tarred thread crossing the scar, a hole either side
  for (let i = 1; i < pts.length - 1; i += 2) {
    const [x, y] = pts[i], l = 22;
    g.strokeStyle = 'rgba(48, 16, 12, .9)'; g.lineWidth = 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x - 9, y - l); g.lineTo(x + 9, y + l); g.stroke();
    g.beginPath(); g.moveTo(x + 9, y - l); g.lineTo(x - 9, y + l); g.stroke();
    g.fillStyle = 'rgba(30, 14, 8, .8)';
    for (const [hx, hy] of [[x - 9, y - l], [x + 9, y + l], [x + 9, y - l], [x - 9, y + l]]) { g.beginPath(); g.arc(hx, hy, 3, 0, Math.PI * 2); g.fill(); }
  }
  g.restore();
}
