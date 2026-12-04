// Tooltip: a slip of deckled parchment that follows the cursor, or (keyboard / pad focus) sits beside the
// focused control. Attach once; content can be lazy.
//   tip(el, { title: 'Hardtack', icon: 'hardtack', kind: 'Food', body: '...', stats: [{ icon: 'food', text: '+2' }] })
//   tip(el, 'Plain text')   tip(el, () => ({ title: crew.name, body: crew.bio }))
import { ui, h } from './ui';
import { Prop } from './craft/stage';
import { slip } from './craft/things';
import { icon } from './icons';

export interface TipStat { icon?: string; text: string; color?: string }
export interface TipContent { title?: string; icon?: string; kind?: string; body?: string; stats?: TipStat[]; flavor?: string }
export type TipSource = string | TipContent | (() => string | TipContent | null);

let el: HTMLElement | null = null;
let owner: HTMLElement | null = null;
let follow = false;
let watch: (() => void) | null = null;

function ensure() {
  if (el) return el;
  el = h('div', 'tip', ui.layer('tooltip'));
  new Prop(el, slip({ seed: 5 }), { hover: false, pad: { t: 8, r: 12, b: 16, l: 8 }, shadow: { x: 4, y: 8, blur: 7, a: 0.5 } });
  return el;
}
function fill(c: string | TipContent) {
  const t = ensure(); for (const n of [...t.children]) if (!n.classList.contains('cv3d')) n.remove(); // keep the slip's canvas
  if (typeof c === 'string') { h('div', 'tip-body', t, c); return; }
  if (c.title) { const r = h('div', 'tip-title', t); if (c.icon) r.appendChild(icon(c.icon, 32)); h('span', '', r, c.title); }
  if (c.kind) h('div', 'tip-kind', t, c.kind);
  if (c.body) h('div', 'tip-body', t, c.body);
  if (c.stats?.length) { const s = h('div', 'tip-stats', t); for (const st of c.stats) { const sp = h('span', '', s); if (st.icon) sp.appendChild(icon(st.icon, 16)); const tx = h('b', '', sp, st.text); if (st.color) tx.style.color = st.color; } }
  if (c.flavor) h('div', 'tip-flavor', t, c.flavor);
}
function place(x: number, y: number, anchor?: DOMRect) {
  const t = ensure(); const z = ui.zoom; const W = ui.width, H = ui.height;
  const w = t.offsetWidth, hh = t.offsetHeight;
  let px: number, py: number;
  if (anchor) { // beside the focused control (right, else left), top-aligned
    const a = { l: anchor.left / z, r: anchor.right / z, t: anchor.top / z, b: anchor.bottom / z };
    px = a.r + 14; py = a.t;
    if (px + w > W - 8) px = a.l - w - 14;
    if (px < 8) { px = Math.max(8, Math.min(W - w - 8, a.l)); py = a.b + 12; }
  } else { px = x / z + 22; py = y / z + 24; if (px + w > W - 8) px = x / z - w - 14; if (py + hh > H - 8) py = y / z - hh - 12; }
  py = Math.max(8, Math.min(H - hh - 8, py)); px = Math.max(8, px);
  t.style.left = Math.round(px) + 'px'; t.style.top = Math.round(py) + 'px';
}
function resolve(src: TipSource) { return typeof src === 'function' ? src() : src; }

/** Show a tooltip now: at screen point {x,y} or beside an element. */
export function showTip(src: TipSource, at: { x: number; y: number } | HTMLElement) {
  const c = resolve(src); if (!c) { hideTip(); return; }
  fill(c); const t = ensure();
  if (at instanceof HTMLElement) { owner = at; follow = false; place(0, 0, at.getBoundingClientRect()); }
  else { follow = true; place(at.x, at.y); }
  t.classList.add('on');
  if (!watch) watch = ui.onTick(() => { if (owner && !owner.isConnected) hideTip(); });
}
export function hideTip() { el?.classList.remove('on'); owner = null; follow = false; watch?.(); watch = null; }

/** Attach a tooltip to an element (pointer hover follows the cursor; keyboard / pad focus anchors beside it). */
export function tip(target: HTMLElement, src: TipSource) {
  (target as HTMLElement & { _tip?: TipSource })._tip = src;
  if (target.dataset.tip != null) return target; target.dataset.tip = '';
  const get = () => (target as HTMLElement & { _tip?: TipSource })._tip!;
  target.addEventListener('pointerenter', (e) => { showTip(get(), { x: e.clientX, y: e.clientY }); owner = target; });
  target.addEventListener('pointermove', (e) => { if (owner === target && follow) place(e.clientX, e.clientY); });
  target.addEventListener('pointerleave', () => { if (owner === target) hideTip(); });
  target.addEventListener('focus', () => { if (document.documentElement.classList.contains('nav-kbd')) showTip(get(), target); });
  target.addEventListener('navfocus', () => showTip(get(), target));
  target.addEventListener('blur', () => { if (owner === target) hideTip(); });
  return target;
}
