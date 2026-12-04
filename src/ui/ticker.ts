// NumberTicker: a number that rolls to its new value (ease-out), tints up / down, floats a +/- delta
// and can tick a sound while it rolls (coins for gold).
//   const g = ticker(h('span', 't-px-l', parent), G.gold, { sound: 'coin' }); g.set(G.gold + 120);
import { ui, h, type SfxRole } from './ui';

export interface TickerOpts { dur?: number; fmt?: (n: number) => string; delta?: boolean; sound?: SfxRole | string | null; prefix?: string; suffix?: string }
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');

export class NumberTicker {
  el: HTMLElement;
  value: number;
  private shown: number; private from = 0; private t = 1; private dur: number; private o: TickerOpts;
  private off: (() => void) | null = null; private lastTick = 0; private flashT: ReturnType<typeof setTimeout> | undefined;
  private tn: Text;
  constructor(el: HTMLElement, value: number, o: TickerOpts = {}) {
    this.el = el; this.o = o; this.value = this.shown = value; this.dur = o.dur ?? 0.9;
    for (const c of Array.from(el.childNodes)) if (c.nodeType === 3) c.remove(); // own exactly one text node; icons etc. may sit beside it
    this.tn = document.createTextNode(''); el.appendChild(this.tn);
    el.classList.add('ticker'); this.render();
  }
  /** Roll to a new value. */
  set(v: number, instant = false) {
    if (v === this.value && !instant) return;
    const d = v - this.value; this.value = v;
    if (instant) { this.shown = v; this.t = 1; this.render(); return; }
    this.from = this.shown; this.t = 0;
    this.el.classList.remove('up', 'down'); this.el.classList.add(d > 0 ? 'up' : 'down');
    clearTimeout(this.flashT); this.flashT = setTimeout(() => this.el.classList.remove('up', 'down'), this.dur * 1000 + 300);
    if (this.o.delta !== false) { const f = h('span', 'tk-delta ' + (d > 0 ? 'up' : 'down'), this.el, (d > 0 ? '+' : '-') + (this.o.fmt || fmtInt)(Math.abs(d))); setTimeout(() => f.remove(), 1300); }
    if (!this.off) this.off = ui.onTick((dt) => this.step(dt));
  }
  private step(dt: number) {
    this.t = Math.min(1, this.t + dt / this.dur);
    const k = 1 - Math.pow(1 - this.t, 3);
    const prev = Math.round(this.shown);
    this.shown = this.from + (this.value - this.from) * k;
    if (this.o.sound && Math.round(this.shown) !== prev && performance.now() - this.lastTick > 70) { this.lastTick = performance.now(); ui.sfx(this.o.sound, 0.35, 0.9 + this.t * 0.4); }
    this.render();
    if (this.t >= 1) { this.off?.(); this.off = null; }
  }
  private render() {
    const txt = (this.o.prefix || '') + (this.o.fmt || fmtInt)(this.shown) + (this.o.suffix || '');
    if (this.tn.nodeValue !== txt) this.tn.nodeValue = txt;
  }
}
export function ticker(el: HTMLElement, value: number, o: TickerOpts = {}) { return new NumberTicker(el, value, o); }
