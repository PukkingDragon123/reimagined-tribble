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

/** A torn ledger strip with an entry: number in the margin, the label in Alagard, a line of small print. */
export async function stripArt(label: string, sub: string, seed: number, no: number, W = 1024, H = 300): Promise<HTMLCanvasElement> {
  await fontsReady;
  const c = await paperCanvas(W, H, { tone: 'log', edge: 'torn', seed, stains: 1, folds: 0, vignette: 0.9 });
  const g = c.getContext('2d')!;
  // ruled like the ledger: faint blue lines, a red margin
  g.save(); g.globalCompositeOperation = 'multiply';
  g.strokeStyle = 'rgba(70, 90, 125, .25)'; g.lineWidth = 2;
  for (let y = 64; y < H - 20; y += 58) { g.beginPath(); g.moveTo(24, y); g.lineTo(W - 24, y); g.stroke(); }
  g.strokeStyle = 'rgba(160, 40, 30, .35)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(150, 14); g.lineTo(150, H - 14); g.stroke();
  g.restore();
  inkText(g, `No.${no}`, 76, 120, { size: 32, font: 'mono', alpha: 0.6 });
  inkText(g, label, (W + 150) / 2, 170, { size: 112, maxW: W - 260, color: 'rgba(24, 14, 8, A)' });
  inkText(g, sub, (W + 150) / 2, 250, { size: 32, font: 'mono', alpha: 0.62, maxW: W - 240 });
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
  return c;
}
