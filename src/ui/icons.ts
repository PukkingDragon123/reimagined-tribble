// ICONS: detailed PBR models photographed by the icon studio (src/ui/studio.ts) and shipped as stills at 64 / 128 /
// 256 device px in public/icons (baked by tools/ui-assets/bake.mjs from src/ui/models.ts). Two families:
//   items  (public/icons/item)  real models: Poly Haven props and modelled props (coins, rolls, flintlock...)
//   glyphs (public/icons/glyph) game-icons.net silhouettes (CC BY 3.0) cast as brass reliefs; on paper they print as
//          ink stamps (public/icons/ink)
// The still is chosen for the icon's DEVICE size (CSS size x devicePixelRatio x UI zoom), never upscaled.
//   icon(name, size = 32, o?) -> HTMLElement        o: { finish?: 'ink' | 'brass'; glyph?: true (prefer the relief); cls }
//   itemIcon(itemId, size) · setIcon(el, name) · iconURL(name, px, finish) · hasIcon(name) · ICON_NAMES
import { ITEMS } from '../data/items';
import { ITEM_ICONS, GLYPH_ICONS } from './gen/iconList';
import { uiURL } from './models';

const ITEM = new Set<string>(ITEM_ICONS as readonly string[]);
const GLYPH = new Set<string>(GLYPH_ICONS as readonly string[]);
/** old / data names -> catalogue names */
const ALIAS: Record<string, string> = {
  hp: 'heart', health: 'heart', cutlass_icon: 'cutlass', gun2: 'pistol', settings2: 'settings', burn: 'fire', level: 'renown', fear: 'stun',
  rope: 'anchor', arrowL: 'arrow-l', arrowR: 'arrow-r', arrowU: 'arrow-u', arrowD: 'arrow-d', plus: 'plus', minus: 'minus', coat: 'jacket', food2: 'food',
};
export const ICON_NAMES: string[] = [...new Set([...ITEM, ...GLYPH])].sort();
export function hasIcon(name: string) { const n = ALIAS[name] ?? name; return ITEM.has(n) || GLYPH.has(n); }

let zoomOf = () => 1;
/** ui.ts registers the UI zoom so stills are picked for the real device size */
export function setIconZoom(f: () => number) { zoomOf = f; }
const SIZES = [64, 128, 256];
function pick(px: number) { for (const s of SIZES) if (s >= px * 0.92) return s; return 256; }
/** the URL of the still for `name` at about `px` device pixels */
export function iconURL(name: string, px = 128, finish: 'brass' | 'ink' | 'auto' = 'auto', glyph = false): string {
  const n = ALIAS[name] ?? name; const s = pick(px);
  if (finish === 'ink' && GLYPH.has(n)) return uiURL(`icons/ink/${n}-${Math.min(128, s)}.png`);
  if (!glyph && ITEM.has(n)) return uiURL(`icons/item/${n}-${s}.png`);
  if (GLYPH.has(n)) return uiURL(`icons/glyph/${n}-${s}.png`);
  if (ITEM.has(n)) return uiURL(`icons/item/${n}-${s}.png`);
  return uiURL(`icons/glyph/star-${s}.png`);
}
/** the URL of an input prompt still (public/icons/prompt: 48 / 96 px tall) for a prompt `cssH` CSS px tall */
export function promptURL(name: string, cssH = 34): string {
  const px = cssH * Math.max(1, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) * zoomOf();
  return uiURL(`icons/prompt/${name}-${px <= 52 ? 48 : 96}.png`);
}
export interface IconOpts { finish?: 'brass' | 'ink'; glyph?: boolean; cls?: string }
/** An icon element (a span with the studio still as its background). size: CSS px. */
export function icon(name: string, size = 32, o: IconOpts | string = {}): HTMLElement {
  const opts: IconOpts = typeof o === 'string' ? { cls: o } : o;
  const el = document.createElement('span');
  el.className = 'icon' + (opts.cls ? ' ' + opts.cls : '');
  el.style.width = el.style.height = size + 'px';
  el.dataset.size = String(size); if (opts.finish) el.dataset.finish = opts.finish; if (opts.glyph) el.dataset.glyph = '1';
  setIcon(el, name);
  return el;
}
/** swap the art of an icon element */
export function setIcon(el: HTMLElement, name: string) {
  if (el.dataset.icon === name) return;
  el.dataset.icon = name;
  const size = +(el.dataset.size || el.clientWidth || 32);
  const px = size * Math.max(1, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) * zoomOf();
  const n = ALIAS[name] ?? name;
  el.dataset.kind = ITEM.has(n) && !el.dataset.glyph ? 'item' : 'glyph';
  el.style.backgroundImage = `url("${iconURL(name, px, (el.dataset.finish as 'ink') || 'auto', !!el.dataset.glyph)}")`;
}
/** Icon of an item id from src/data/items.ts (falls back to a chest). */
export function itemIcon(itemId: string, size = 32): HTMLElement {
  const def = ITEMS[itemId]; const n = def?.icon && hasIcon(def.icon) ? def.icon : hasIcon(itemId) ? itemId : 'chest';
  return icon(n, size, { cls: 'item' });
}
