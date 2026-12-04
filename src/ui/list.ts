// Focusable List (rows: icon, label, sub line, value) and Grid (inventory slots with qty / rarity).
// Both are plain buttons, so any FocusNav around them navigates them spatially (keys / d-pad / stick).
//   list(items, { onPick: (it) => ..., onFocus: (it) => preview(it) })
//   grid(stacks.map((s) => ({ id: s.id, icon: ITEMS[s.id].icon, qty: s.qty, tip: {...} })), { cols: 6, slots: 24 })
import { ui, h, sounds } from './ui';
import { icon } from './icons';
import { tip, type TipSource } from './tooltip';

export interface ListItem { id: string; label: string; sub?: string; icon?: string | HTMLCanvasElement; value?: string | number; disabled?: boolean; dim?: boolean; tip?: TipSource }
export interface ListOpts { onPick?: (it: ListItem, el: HTMLElement) => void; onFocus?: (it: ListItem, el: HTMLElement) => void; selected?: string; parent?: HTMLElement; cls?: string }

export class List {
  el: HTMLElement;
  items: ListItem[] = [];
  selected = '';
  private o: ListOpts;
  private rows = new Map<string, HTMLButtonElement>();
  constructor(items: ListItem[], o: ListOpts = {}) {
    this.o = o; this.el = h('div', 'list ui-block' + (o.cls ? ' ' + o.cls : ''), o.parent);
    this.selected = o.selected || '';
    this.set(items);
  }
  /** Replace the rows. */
  set(items: ListItem[]) {
    this.items = items; this.el.replaceChildren(); this.rows.clear();
    for (const it of items) {
      const r = h('button', 'row focusable' + (it.dim ? ' dim' : '') + (it.id === this.selected ? ' sel' : ''), this.el); r.type = 'button';
      if (it.icon) r.appendChild(typeof it.icon === 'string' ? icon(it.icon, 32, 'shadow') : it.icon);
      const m = h('span', 'r-main', r); h('span', 'r-label', m, it.label); if (it.sub) h('span', 'r-sub', m, it.sub);
      if (it.value != null) h('span', 'r-val', r, String(it.value));
      if (it.disabled) r.disabled = true;
      sounds(r, { click: 'confirm' });
      r.addEventListener('click', () => { this.select(it.id); this.o.onPick?.(it, r); });
      const foc = () => this.o.onFocus?.(it, r);
      r.addEventListener('focus', foc);
      if (it.tip) tip(r, it.tip);
      this.rows.set(it.id, r);
    }
  }
  /** Mark a row as selected (red ribbon). */
  select(id: string) { this.selected = id; for (const [k, r] of this.rows) r.classList.toggle('sel', k === id); }
  row(id: string) { return this.rows.get(id); }
}
export function list(items: ListItem[], o: ListOpts = {}) { return new List(items, o); }

export interface GridItem { id: string; icon: string; qty?: number; rarity?: 'common' | 'rare' | 'epic'; tip?: TipSource; disabled?: boolean }
export interface GridOpts { cols?: number; slots?: number; onPick?: (it: GridItem, el: HTMLElement) => void; onFocus?: (it: GridItem | null, el: HTMLElement) => void; selected?: string; parent?: HTMLElement; cls?: string }

export class Grid {
  el: HTMLElement;
  items: GridItem[] = [];
  selected = '';
  private o: GridOpts;
  private cells = new Map<string, HTMLButtonElement>();
  constructor(items: GridItem[], o: GridOpts = {}) {
    this.o = o; this.el = h('div', 'grid ui-block' + (o.cls ? ' ' + o.cls : ''), o.parent);
    this.el.style.setProperty('--cols', String(o.cols || 6));
    this.selected = o.selected || '';
    this.set(items);
  }
  set(items: GridItem[]) {
    this.items = items; this.el.replaceChildren(); this.cells.clear();
    const n = Math.max(items.length, this.o.slots || 0);
    for (let i = 0; i < n; i++) {
      const it = items[i];
      const s = h('button', 'slot focusable' + (it ? (it.rarity && it.rarity !== 'common' ? ' ' + it.rarity : '') + (it.id === this.selected ? ' sel' : '') : ' empty'), this.el); s.type = 'button';
      if (!it) { s.tabIndex = -1; s.dataset.navSkip = ''; continue; }
      s.appendChild(icon(it.icon, 32));
      if (it.qty != null && it.qty > 1) h('span', 'qty', s, String(it.qty));
      if (it.disabled) s.disabled = true;
      s.addEventListener('pointerenter', () => ui.sfx('hover', 0.35));
      s.addEventListener('click', () => { ui.sfx('click', 0.7); this.select(it.id); this.o.onPick?.(it, s); });
      s.addEventListener('focus', () => this.o.onFocus?.(it, s));
      if (it.tip) tip(s, it.tip);
      this.cells.set(it.id, s);
    }
  }
  select(id: string) { this.selected = id; for (const [k, c] of this.cells) c.classList.toggle('sel', k === id); }
  cell(id: string) { return this.cells.get(id); }
}
export function grid(items: GridItem[], o: GridOpts = {}) { return new Grid(items, o); }
