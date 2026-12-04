// Tabs: leather index tabs with live LB / RB (Q / E) hints at both ends. Pair with a FocusNav whose
// onTab calls tabs.next(dir) so the bumpers / Q / E switch pages from anywhere in the screen.
//   const t = tabs([{ id: 'audio', label: 'Audio', icon: 'gear' }, ...], (id) => show(id));  nav.opts.onTab = (d) => t.next(d);
import { ui, h } from './ui';
import { Prop } from './craft/stage';
import { plaque } from './craft/things';
import { icon } from './icons';
import { glyph } from './glyph';

export interface TabItem { id: string; label: string; icon?: string; disabled?: boolean }
export interface TabsOpts { active?: string; hints?: boolean; parent?: HTMLElement; cls?: string }

export class Tabs {
  el: HTMLElement;
  active = '';
  private items: TabItem[];
  private btns = new Map<string, HTMLButtonElement>();
  private onChange: (id: string) => void;
  constructor(items: TabItem[], onChange: (id: string) => void, o: TabsOpts = {}) {
    this.items = items; this.onChange = onChange;
    this.el = h('div', 'tabs ui-block' + (o.cls ? ' ' + o.cls : ''), o.parent);
    if (o.hints !== false) this.el.appendChild(glyph('tabL', { cls: 'tab-hint' }));
    for (const it of items) {
      const b = h('button', 'tab focusable', this.el); b.type = 'button'; b.dataset.tab = it.id;
      new Prop(b, plaque('leather', { seed: 13 + this.el.children.length }), { pad: { t: 6, r: 8, b: 12, l: 6 }, lift: 3, shadow: { x: 3, y: 5, blur: 3, a: 0.5 } });
      if (it.icon) b.appendChild(icon(it.icon, 32, 'shadow'));
      h('span', '', b, it.label);
      if (it.disabled) b.disabled = true;
      b.addEventListener('pointerenter', () => ui.sfx('hover', 0.4));
      b.addEventListener('click', () => { if (it.id !== this.active) { ui.sfx('tab', 0.6); this.set(it.id); } });
      this.btns.set(it.id, b);
    }
    if (o.hints !== false) this.el.appendChild(glyph('tabR', { cls: 'tab-hint' }));
    this.set(o.active || items.find((i) => !i.disabled)?.id || '', 'defer');
  }
  /** Activate a tab; fire = call onChange now (true), never (false) or after the current task ('defer'). */
  set(id: string, fire: boolean | 'defer' = true) {
    if (!this.btns.has(id)) return;
    this.active = id;
    for (const [k, b] of this.btns) b.classList.toggle('on', k === id);
    if (fire === 'defer') queueMicrotask(() => this.onChange(id)); else if (fire) this.onChange(id);
  }
  /** Move to the previous / next enabled tab (wraps). */
  next(dir: -1 | 1) {
    const en = this.items.filter((i) => !i.disabled); if (!en.length) return;
    const i = en.findIndex((x) => x.id === this.active);
    this.set(en[(i + dir + en.length) % en.length].id);
  }
  button(id: string) { return this.btns.get(id); }
}
export function tabs(items: TabItem[], onChange: (id: string) => void, o: TabsOpts = {}) { return new Tabs(items, onChange, o); }
