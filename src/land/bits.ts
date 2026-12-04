// Small shared helpers for the land UI (no imports from other land modules: safe from cycles).
import { h } from '../ui';

/** 24 h clock text: 7.5 -> "07:30" */
export const fmtH = (hr: number) => `${String(Math.floor(hr) % 24).padStart(2, '0')}:${String(Math.floor((hr % 1) * 60)).padStart(2, '0')}`;
/** a row of input hints under a board: [[glyph elements], label] (glyphs swap with the device) */
export function hints(parent: HTMLElement, items: [HTMLElement[], string][]) {
  const row = h('div', 'land-hints', parent);
  for (const [gs, label] of items) { const it = h('span', 'lh', row); it.append(...gs); h('span', 'lh-t', it, label); }
  return row;
}
export const pick = <T>(a: T[] | undefined, r = Math.random()): T | undefined => (a && a.length ? a[Math.floor(r * a.length) % a.length] : undefined);
export const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
