// Portrait helpers: put a portrait (canvas / img / URL) into a slot, and a fallback for anyone without a render
// yet: the brass captain relief (studio still) over a dusk-sea backdrop in the speaker's colour, at device px.
import { uiURL } from './models';
import { devPx } from './studio';

export type PortraitSrc = HTMLCanvasElement | HTMLImageElement | string | null | undefined;
/** Replace the slot's content with the portrait (canvases are copied, so one source can feed many slots). */
export function portraitInto(slot: HTMLElement, src: PortraitSrc) {
  slot.replaceChildren();
  if (!src) return;
  if (typeof src === 'string') { const im = document.createElement('img'); im.src = src; im.draggable = false; slot.appendChild(im); return; }
  if (src instanceof HTMLCanvasElement && src.isConnected) { const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d')!.drawImage(src, 0, 0); slot.appendChild(c); return; }
  slot.appendChild(src);
}
function hashStr(s: string) { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return ((x >>> 0) % 1000) / 1000; }
/** Fallback portrait: the brass captain relief over a dusk sea, lit in the speaker's colour (painted at device px). */
const imgs = new Map<string, Promise<HTMLImageElement | null>>();
function still(url: string) {
  let p = imgs.get(url);
  if (!p) { p = new Promise((res) => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; }); imgs.set(url, p); }
  return p;
}
function rgba(hex: string, a: number) { const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
export function silhouette(who: string, color: string, style: 'dusk' | 'print' = 'dusk'): HTMLCanvasElement {
  const S = Math.round(Math.min(512, (style === 'print' ? 210 : 96) * devPx())), c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!;
  const seed = hashStr(who), hz = S * (0.6 + seed * 0.08);
  if (style === 'print') {                       // a poster's engraving: the captain stamp inked on pale paper
    const pg = g.createRadialGradient(S / 2, S * 0.45, S * 0.1, S / 2, S / 2, S * 0.75); pg.addColorStop(0, '#efe0bc'); pg.addColorStop(1, '#b99c68');
    g.fillStyle = pg; g.fillRect(0, 0, S, S);
    still(uiURL(`icons/ink/captain-${S > 150 ? 256 : 128}.png`)).then((im) => { if (im) g.drawImage(im, S * 0.1, S * 0.08, S * 0.8, S * 0.8); });
    return c;
  }
  const sky = g.createLinearGradient(0, 0, 0, S);
  sky.addColorStop(0, '#161d33'); sky.addColorStop(hz / S - 0.18, '#3e3350'); sky.addColorStop(hz / S - 0.01, '#c27448'); sky.addColorStop(hz / S + 0.012, '#2c2a3a'); sky.addColorStop(1, '#0d121c');
  g.fillStyle = sky; g.fillRect(0, 0, S, S);
  const sun = g.createRadialGradient(S * (0.3 + seed * 0.4), hz, 0, S * (0.3 + seed * 0.4), hz, S * 0.45); sun.addColorStop(0, 'rgba(255,190,120,.45)'); sun.addColorStop(1, 'rgba(255,160,90,0)');
  g.fillStyle = sun; g.fillRect(0, 0, S, S);
  const halo = g.createRadialGradient(S * 0.5, S * 0.45, S * 0.05, S * 0.5, S * 0.45, S * 0.52); halo.addColorStop(0, rgba(color, 0.5)); halo.addColorStop(1, rgba(color, 0));
  g.fillStyle = halo; g.fillRect(0, 0, S, S);
  const vig = g.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.72); vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,.6)');
  g.fillStyle = vig; g.fillRect(0, 0, S, S);
  still(uiURL(`icons/glyph/captain-${S > 140 ? 256 : 128}.png`)).then((im) => {
    if (!im) return; g.save(); g.shadowColor = 'rgba(8,4,2,.7)'; g.shadowBlur = S * 0.05; g.shadowOffsetY = S * 0.025;
    g.drawImage(im, S * 0.13, S * 0.16, S * 0.74, S * 0.74); g.restore();
  });
  return c;
}
