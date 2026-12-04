// Stat bar = a crafted 3D object (src/ui/craft/hudthings): a tarred shelf of corked bottles (rum for health, sea water
// for the hull...) whose liquid drains bottle by bottle and sloshes when it changes; small bars are one tide-glass tube
// in brass clamps. Big hits knock the shelf; low values pulse.
//   const hp = bar('hp', { value: 80, max: 140 }); hp.set(62);   bar('stamina', { segments: 5, size: 'sm' })
import { h } from './ui';
import { icon } from './icons';
import { Prop } from './craft/stage';
import { statShelf, tideTube } from './craft/hudthings';

export type BarKind = 'hp' | 'stamina' | 'energy' | 'xp' | 'hull' | 'enemy';
export interface BarOpts {
  value?: number; max?: number;
  /** number of segments (default: one per 10 points, 4..20); the shelf itself shows as many bottles as fit its width */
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
  private prop: Prop; private gauge: { set(f: number): void };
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
    if (o.size === 'sm') { const t = tideTube(kind); this.gauge = t; this.prop = new Prop(el, t.build, { hover: false, pad: { t: 6, r: 8, b: 10, l: 6 }, shadow: { x: 2, y: 4, blur: 3, a: 0.5 } }); }
    else { const s = statShelf(kind, () => this.segN()); this.gauge = s.shelf; this.prop = new Prop(el, s.build, { hover: false, pad: { t: Math.round((o.width ?? 260) > 120 ? 40 : 30), r: 10, b: 12, l: 8 }, shadow: { x: 3, y: 6, blur: 4, a: 0.5 } }); }
    this.segments(o.segments);
    this.set(this.value, this.max, true);
  }
  /** Set the segment count (default from max). */
  segments(n?: number) { const N = n ?? Math.max(4, Math.min(20, Math.round(this.max / 10))); this.el.style.setProperty('--seg', `calc(100% / ${N})`); this.prop?.rebuild(); }
  /** bottles on the shelf: as many as fit the plank evenly (each holds max / n) */
  private segN() { const w = this.el.offsetWidth || this.o.width || 260; return Math.max(3, Math.min(8, Math.round((w - (this.txt ? 74 : 28)) / 30))); }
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
    this.gauge?.set(f); this.prop?.invalidate();
    this.el.classList.toggle('low', f > 0 && f <= (this.o.low ?? (this.kind === 'hp' || this.kind === 'hull' ? 0.25 : 0)));
  }
  /** Shake (big hit). */
  hit() { this.el.classList.remove('hit'); void this.el.offsetWidth; this.el.classList.add('hit'); this.prop?.kick(0.6); }
}
export function bar(kind: BarKind, o: BarOpts = {}) { return new Bar(kind, o); }
