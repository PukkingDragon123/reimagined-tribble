// Scroll: a parchment sheet between two crafted 3D rollers (rolled paper on a turned oak rod, brass finials). It unrolls downwards (the bottom
// roller spins as it travels) and rolls back up. Content helpers for quests and deals.
//   const s = scroll({ title: 'The Turnip Debt', kind: 'quest' });
//   s.para('...'); s.objectives([{ text: 'Land one hit on Grandpa Wake', done: false }]); s.reward({ gold: 120 });
//   await s.unroll(); ... await s.roll();
import { ui, h } from './ui';
import { icon } from './icons';
import { FocusNav, type NavOpts } from './nav';
import { Prop } from './craft/stage';
import { roller, tw } from './craft/things';
import { Surf, parchment } from './craft/surf';

export interface ScrollOpts {
  title?: string;
  /** css px width of the sheet (default 520) */
  width?: number;
  parent?: HTMLElement | string;
  /** 'quest' (red ink), 'deal' (wax seal + signature line), 'note' */
  kind?: 'quest' | 'deal' | 'note';
  seal?: boolean;
  /** absolute position (default centred) */
  x?: number; y?: number;
  /** push a FocusNav while open (default: none) */
  nav?: NavOpts;
  seed?: number;
}

export class Scroll {
  el: HTMLElement;
  sheet: HTMLElement;
  body: HTMLElement;
  nav: FocusNav | null = null;
  private top: HTMLElement; private bot: HTMLElement; private o: ScrollOpts;
  private p = 0; private spin = 0; private off: (() => void) | null = null;
  constructor(o: ScrollOpts = {}) {
    this.o = o;
    const parent = typeof o.parent === 'string' ? ui.layer(o.parent) : o.parent || ui.layer('panel');
    const el = (this.el = h('div', `scrl ${o.kind || 'note'} ui-block`, parent));
    const w = o.width ?? 520; el.style.width = w + 64 + 'px';
    if (o.x != null) { el.style.left = o.x + 'px'; } else { el.style.left = '50%'; el.style.marginLeft = -(w + 64) / 2 + 'px'; }
    if (o.y != null) el.style.top = o.y + 'px'; else el.style.top = '12%';
    this.top = h('div', 'sc-roll top', el); h('i', 'knob l', this.top); h('i', 'knob r', this.top);
    this.sheet = h('div', 'sc-sheet', el);
    this.body = h('div', 'sc-body on-paper', this.sheet);
    if (o.title) h('div', 'sc-title', this.body, o.title);
    this.bot = h('div', 'sc-roll bot', el); h('i', 'knob l', this.bot); h('i', 'knob r', this.bot);
    const RP = { hover: false, track: true, pad: { t: 12, r: 34, b: 16, l: 34 }, shadow: { x: 3, y: 7, blur: 6, a: 0.5 } } as const;
    new Prop(this.top, roller({ seed: (o.seed ?? 3) + 1 }), RP);
    new Prop(this.bot, roller({ seed: (o.seed ?? 3) + 2, spin: () => this.spin }), RP);
    this.apply(0);
  }
  // ------------------------------------------------------------ content helpers
  para(text: string) { return h('p', 'sc-p', this.body, text); }
  heading(text: string) { return h('div', 'sect', this.body, text); }
  /** checklist of objectives (done ones are struck through in red ink) */
  objectives(items: { text: string; done?: boolean }[]) {
    const ul = h('div', 'sc-obj', this.body);
    for (const it of items) { const r = h('div', 'sc-o' + (it.done ? ' done' : ''), ul); h('i', 'check' + (it.done ? ' on' : ''), r); h('span', '', r, it.text); }
    return ul;
  }
  /** reward line: gold / bounty / items */
  reward(r: { gold?: number; bounty?: number; items?: { icon: string; label: string }[] }) {
    const d = h('div', 'sc-reward', this.body); h('span', 'sc-rl', d, 'Reward');
    if (r.gold) { const s = h('span', 'sc-ri', d); s.appendChild(icon('gold', 32)); h('b', '', s, r.gold.toLocaleString('en-US') + ' G'); }
    if (r.bounty) { const s = h('span', 'sc-ri', d); s.appendChild(icon('bounty', 32)); h('b', '', s, '+' + r.bounty.toLocaleString('en-US')); }
    for (const it of r.items || []) { const s = h('span', 'sc-ri', d); s.appendChild(icon(it.icon, 32)); h('b', '', s, it.label); }
    return d;
  }
  /** deal terms (numbered clauses) */
  terms(list: string[]) { const ol = h('ol', 'sc-terms', this.body); for (const t of list) h('li', '', ol, t); return ol; }
  /** signature line(s) with a wax seal */
  signature(names: string[]) {
    const s = h('div', 'sc-sign', this.body);
    for (const n of names) { const c = h('div', 'sc-sig', s); h('span', 'sc-sig-name', c, n); h('span', 'sc-sig-line', c); }
    if (this.o.seal !== false) h('i', 'spr spr-seal', s);
    return s;
  }

  // ------------------------------------------------------------ animation
  private apply(p: number) {
    this.p = p;
    const H = this.sheet.offsetHeight;
    this.sheet.style.clipPath = `inset(0 0 ${((1 - p) * 100).toFixed(2)}% 0)`;
    this.bot.style.transform = `translateY(${(-(1 - p) * H).toFixed(1)}px)`;
    this.bot.style.setProperty('--spin', (p * H * 0.5).toFixed(1) + 'px'); this.spin = p * H;
    this.el.classList.toggle('rolled', p < 0.02);
  }
  private run(to: number, dur: number) {
    this.off?.();
    return new Promise<void>((res) => {
      const from = this.p; let t = 0;
      this.off = ui.onTick((dt) => {
        t = Math.min(1, t + dt / dur);
        const k = to > from ? 1 - Math.pow(1 - t, 3) : t * t;
        this.apply(from + (to - from) * k);
        if (t >= 1) { this.off?.(); this.off = null; res(); }
      });
    });
  }
  async unroll() {
    this.paint();
    this.el.classList.add('open');
    ui.sfx('unroll', 0.7);
    if (this.o.nav && !this.nav) this.nav = new FocusNav(this.el, { autofocus: true, ...this.o.nav });
    await this.run(1, 0.75);
  }
  async roll() {
    this.nav?.destroy(); this.nav = null;
    ui.sfx('paper', 0.6);
    await this.run(0, 0.45);
    this.el.classList.remove('open');
  }
  destroy() { this.off?.(); this.nav?.destroy(); this.el.remove(); }
  private painted = false;
  /** paint the unique sheet once the size is known */
  private paint() {
    if (this.painted) return; this.painted = true;
    const w = this.sheet.offsetWidth, hh = this.sheet.offsetHeight;
    if (w < 16 || hh < 16) { this.painted = false; return; }
    // pixel-art parchment (the craft painter, same paper as the slips, tags and log pages), crisp at any UI zoom
    const S = new Surf(tw(w), tw(hh)); parchment(S, 0, 0, S.w, S.h, { seed: this.o.seed ?? 7, torn: 0, tone: 4, age: 1.2 });
    for (let y = 0; y < S.h; y++) for (let x = 0; x < S.w; x++) { const e = Math.min(x, S.w - 1 - x); if (e < 2) S.shift(x, y, e ? -1 : -2); }
    const cv = S.toCanvas(); this.sheet.style.backgroundImage = `url("${cv.toDataURL()}")`; this.sheet.style.imageRendering = 'pixelated';
  }
}
export function scroll(o: ScrollOpts = {}) { return new Scroll(o); }
