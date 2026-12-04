// Segmented stat bar: a glass tube in an iron housing with a brass end cap holding the stat icon.
// Losses leave a pale "ghost" that drains after a beat; big hits shake the bar; low values pulse.
//   const hp = bar('hp', { value: 80, max: 140 }); hp.set(62);   bar('stamina', { segments: 5, size: 'sm' })
import { h } from './ui';
import { icon } from './icons';

export type BarKind = 'hp' | 'stamina' | 'energy' | 'xp' | 'hull' | 'enemy';
export interface BarOpts {
  value?: number; max?: number;
  /** number of segments (default: one per 10 points, 4..20) */
  segments?: number;
  /** cap icon (default per kind); null = no cap */
  icon?: string | null;
  /** show "62/140" inside the tube (default true for md) */
  text?: boolean;
  /** css px width (default 260) */
  width?: number;
  size?: 'md' | 'sm';
  /** fraction under which the fill pulses (default .25 for hp) */
  low?: number;
  parent?: HTMLElement;
}
const ICON: Record<BarKind, string> = { hp: 'heart', stamina: 'stamina', energy: 'energy', xp: 'star', hull: 'ship', enemy: 'skull' };

export class Bar {
  el: HTMLElement;
  value: number; max: number;
  private fill: HTMLElement; private txt: HTMLElement | null; private o: BarOpts; private kind: BarKind;
  constructor(kind: BarKind, o: BarOpts = {}) {
    this.o = o; this.kind = kind; this.max = o.max ?? 100; this.value = o.value ?? this.max;
    const el = (this.el = h('div', `bar ${kind}${o.size === 'sm' ? ' sm' : ''}`, o.parent));
    el.style.width = (o.width ?? 260) + 'px';
    const ic = o.icon === undefined ? ICON[kind] : o.icon;
    if (ic && o.size !== 'sm') h('span', 'bar-cap', el).appendChild(icon(ic, 32));
    const tube = h('span', 'bar-tube', el); const glass = h('span', 'bar-glass', tube);
    h('span', 'bar-ghost', glass); this.fill = h('span', 'bar-fill', glass); h('span', 'bar-segs', glass); h('span', 'bar-shine', glass);
    this.txt = o.text !== false && o.size !== 'sm' ? h('span', 'bar-text', glass) : null;
    h('span', 'bar-end', el);
    this.segments(o.segments);
    this.set(this.value, this.max, true);
  }
  /** Set the segment count (default from max). */
  segments(n?: number) { const N = n ?? Math.max(4, Math.min(20, Math.round(this.max / 10))); this.el.style.setProperty('--seg', `calc(100% / ${N})`); }
  /** Set value (and optionally max). Drops leave a ghost; instant skips it. */
  set(v: number, max = this.max, instant = false) {
    const prev = this.value / (this.max || 1);
    if (max !== this.max) { this.max = max; if (this.o.segments == null) this.segments(); }
    this.value = Math.max(0, Math.min(max, v));
    const f = this.value / (max || 1);
    const s = this.el.style;
    s.setProperty('--fill', f.toFixed(4));
    if (instant || f >= prev) { this.el.classList.add('instant'); s.setProperty('--ghost', f.toFixed(4)); void this.el.offsetWidth; this.el.classList.remove('instant'); }
    else { s.setProperty('--ghost', f.toFixed(4)); if (prev - f > 0.12) this.hit(); }
    if (this.txt) this.txt.textContent = `${Math.ceil(this.value)}/${Math.round(max)}`;
    this.el.classList.toggle('low', f > 0 && f <= (this.o.low ?? (this.kind === 'hp' || this.kind === 'hull' ? 0.25 : 0)));
  }
  /** Shake (big hit). */
  hit() { this.el.classList.remove('hit'); void this.el.offsetWidth; this.el.classList.add('hit'); }
}
export function bar(kind: BarKind, o: BarOpts = {}) { return new Bar(kind, o); }
