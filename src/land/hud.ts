// The on-foot HUD: a place plate (island + the area you stand in) with the clock, the run's purse (gold, bounty,
// food, water, crew), the contracts you carry, a fading controls hint and the arrival title card.
import { G } from '../core/state';
import { ui, h, icon, glyph, hudResources } from '../ui';
import { DEAL } from '../data/deals';
import { ISLAND } from '../data/islands';
import { openDeals } from './state';
import { fmtH } from './bits';

export class LandHud {
  el: HTMLElement;
  private plateName: HTMLElement; private plateArea: HTMLElement; private clock: HTMLElement; private clockIcon: HTMLElement;
  private deals: HTMLElement; private res: ReturnType<typeof hudResources>; private hint: HTMLElement;
  private t = 0; private area = ''; private night = -1; private dealsKey = ''; private hintT = 24;
  constructor(private island: string, private areaOf: () => string) {
    this.el = h('div', 'land-hud', ui.layer('hud'));
    const plate = h('div', 'lh-plate', this.el);
    this.plateName = h('div', 'lh-name', plate, ISLAND[island]?.name ?? island);
    this.plateArea = h('div', 'lh-area', plate, '');
    const ck = h('div', 'lh-clock', plate); this.clockIcon = h('span', 'lh-ci', ck); this.clock = h('span', 'lh-ct', ck, '');
    const right = h('div', 'lh-right', this.el);
    this.res = hudResources(right, ['gold', 'bounty', 'food', 'water', 'crew']);
    this.deals = h('div', 'lh-deals on-paper', right);
    this.hint = h('div', 'lh-hint', this.el);
    for (const [g, t] of [[glyph('interact'), 'Interact'], [glyph('sprint'), 'Run'], [glyph('pause'), 'Logbook']] as const) { const s = h('span', 'lh-h', this.hint); s.append(g, h('span', '', undefined, t)); }
    this.update(0);
  }
  show(on: boolean) { this.el.classList.toggle('off', !on); }
  /** the big arrival card */
  title(name: string, sub: string) {
    const c = h('div', 'lh-title', ui.layer('hud'));
    h('div', 'lt-name', c, name); h('div', 'lt-rule', c); h('div', 'lt-sub', c, sub);
    requestAnimationFrame(() => c.classList.add('on'));
    setTimeout(() => c.classList.add('out'), 4200); setTimeout(() => c.remove(), 5600);
  }
  update(dt: number) {
    this.t -= dt; if (this.t > 0) return; this.t = 0.25;
    this.clock.textContent = `Day ${G.day}  ${fmtH(G.hour)}`;
    const night = G.hour >= 19 || G.hour < 6 ? 1 : 0;
    if (night !== this.night) { this.night = night; this.clockIcon.replaceChildren(icon(night ? 'night' : 'sun', 32)); }
    const a = this.areaOf(); if (a !== this.area) { this.area = a; this.plateArea.textContent = a; this.plateArea.classList.remove('pop'); void this.plateArea.offsetWidth; this.plateArea.classList.add('pop'); }
    const open = openDeals(); const key = open.map(([id, d]) => id + d.due).join('|') + G.day;
    if (key !== this.dealsKey) {
      this.dealsKey = key; this.deals.replaceChildren(); this.deals.classList.toggle('none', !open.length);
      if (open.length) h('div', 'lh-dh', this.deals, 'Contracts');
      for (const [, d] of open.slice(0, 4)) { const t = DEAL[d.tpl]; if (!t) continue; const left = d.due - G.day; const r = h('div', 'lh-d' + (left <= 1 ? ' late' : ''), this.deals); h('span', 'lh-dt', r, t.title); h('span', 'lh-dd', r, left > 0 ? `${left}d` : 'today'); }
    }
    if (this.hintT > 0) { this.hintT -= 0.25; if (this.hintT <= 0) this.hint.classList.add('fade'); }
  }
  dispose() { this.res.destroy(); this.el.remove(); }
}
