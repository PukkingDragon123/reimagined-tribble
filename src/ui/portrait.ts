// Portrait helpers: put a portrait (canvas / img / URL) into a slot, and a painted fallback silhouette
// (hooded bust in a colour over a dusk-sea backdrop) for anyone without a render yet.
import { Pix, pack, mix, R } from './pixel';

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
/** Painted fallback portrait: a hooded bust in the speaker colour over a sea-dusk backdrop. */
const silCache = new Map<string, HTMLCanvasElement>();
export function silhouette(who: string, color: string): HTMLCanvasElement {
  let src = silCache.get(who);
  if (!src) {
    const W = 48, H = 48; const p = new Pix(W, H); const col = pack(color); const seed = hashStr(who);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = y / H; let c = mix(pack('#2a3a5a'), pack('#c87a4a'), Math.max(0, t - 0.25) * 1.2);
      if (((x * 7 + y * 13) % 17 === 0) && t < 0.5) c = mix(c, pack('#ffffff'), 0.08);
      p.set(x, y, c);
    }
    const bust = (x: number, y: number) => {
      const head = Math.hypot((x - 24) / 9.5, (y - 19) / 11) - 1;
      const sh = Math.hypot((x - 24) / 20, (y - 52) / 17) - 1;
      return Math.min(head, sh);
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = bust(x + 0.5, y + 0.5); if (d > 0) continue;
      const lit = x < 22 + (seed - 0.5) * 6 ? 1 : 0;
      p.set(x, y, mix(pack('#140a06'), col, lit ? 0.32 : 0.16));
      if (d > -0.08) p.set(x, y, mix(pack('#140a06'), col, 0.7));
    }
    // two bright eyes
    p.set(20, 20, R.gold[6]); p.set(27, 20, R.gold[6]); p.set(20, 21, R.gold[4]); p.set(27, 21, R.gold[4]);
    src = p.done(); silCache.set(who, src);
  }
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d')!.drawImage(src, 0, 0);
  return c;
}
