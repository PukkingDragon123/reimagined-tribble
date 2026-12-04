// HUD primitives: resource chips (brass medallion + leather tab + rolling number), crew tokens (portrait in a
// pixel brass ring with an HP arc, status pips, hotkey, selection / KO states) and a cooldown sweep overlay.
//   const r = hudResources(ui.layer('hud'), ['gold', 'bounty', 'day', 'food']);   // binds to G + bus
//   const t = crewToken({ name: 'Dumpling', hp: 180, maxHp: 220, key: '1' }); t.setHp(120); t.setStatus(['bleed']);
//   const cd = cooldownOverlay(slotEl); cd.set(0.6, 3.2);
import { G, bus } from '../core/state';
import { ui, h } from './ui';
import { icon } from './icons';
import { ticker, type NumberTicker } from './ticker';
import { glyph, keyGlyph } from './glyph';
import { tip } from './tooltip';
import { Pix, pack, mix, R } from './pixel';
import { portraitInto, silhouette, type PortraitSrc } from './portrait';
import type { Action } from '../core/input';

// ---------------------------------------------------------------- resource chips
export type ChipKind = 'gold' | 'bounty' | 'day' | 'food' | 'water' | 'wood' | 'iron' | 'cloth' | 'powder' | 'crew' | 'renown' | 'power';
const CHIP_ICON: Record<ChipKind, string> = { gold: 'gold', bounty: 'bounty', day: 'day', food: 'food', water: 'water', wood: 'wood', iron: 'iron', cloth: 'cloth', powder: 'powder', crew: 'crew', renown: 'star', power: 'sword' };
const CHIP_TIP: Record<ChipKind, string> = { gold: 'Gold', bounty: 'Bounty: what the Admiralty would pay for your head', day: 'Days at sea', food: 'Food stores', water: 'Fresh water', wood: 'Timber', iron: 'Iron', cloth: 'Sailcloth', powder: 'Black powder', crew: 'Crew aboard', renown: 'Renown', power: 'Crew power' };

export class Chip {
  el: HTMLElement; kind: ChipKind; t: NumberTicker;
  constructor(kind: ChipKind, value: number, parent?: HTMLElement) {
    this.kind = kind;
    this.el = h('div', 'chip ' + kind + ' ui-block', parent);
    const med = h('span', 'chip-med', this.el); med.appendChild(icon(CHIP_ICON[kind], 32));
    const num = h('span', 'chip-num', this.el);
    this.t = ticker(num, value, { sound: kind === 'gold' ? 'coin' : null, prefix: kind === 'day' ? 'Day ' : '', delta: kind !== 'day' });
    tip(this.el, CHIP_TIP[kind]);
  }
  set(v: number, instant = false) { this.t.set(v, instant); }
}
export function chip(kind: ChipKind, value: number, parent?: HTMLElement) { return new Chip(kind, value, parent); }

function readRun(k: ChipKind): number {
  if (!G) return 0;
  switch (k) {
    case 'gold': return G.gold; case 'bounty': return G.bounty; case 'day': return G.day; case 'food': return G.food; case 'water': return G.water;
    case 'wood': case 'iron': case 'cloth': case 'powder': return G.materials[k];
    case 'crew': return 1 + G.crew.filter((c) => !c.dead).length; case 'renown': return G.renown; case 'power': return G.power;
  }
}
/** A row of chips bound to the run state (bus events + a cheap per-frame compare). */
export function hudResources(parent: HTMLElement, kinds: ChipKind[] = ['gold', 'bounty', 'day', 'food']) {
  const el = h('div', 'chips', parent);
  const chips = kinds.map((k) => chip(k, readRun(k), el));
  const last = kinds.map((k) => readRun(k));
  const refresh = (instant = false) => chips.forEach((c, i) => { const v = readRun(c.kind); if (v !== last[i] || instant) { last[i] = v; c.set(v, instant); } });
  const offs = [bus.on('gold', () => refresh()), bus.on('bounty', () => refresh()), bus.on('run', () => refresh(true)), ui.onTick(() => refresh())];
  return { el, chips, refresh, destroy() { offs.forEach((f) => f()); el.remove(); } };
}

// ---------------------------------------------------------------- crew token
export interface TokenOpts {
  name: string; hp: number; maxHp: number;
  portrait?: PortraitSrc; color?: string;
  status?: string[];
  /** hotkey label ('1') or an action for a live glyph */
  key?: string; action?: Action;
  showName?: boolean;
  parent?: HTMLElement;
}
export class CrewToken {
  el: HTMLElement;
  private ring: HTMLCanvasElement; private slot: HTMLElement; private pips: HTMLElement; private o: TokenOpts;
  private hp: number; private max: number; private sel = false; private down = false;
  constructor(o: TokenOpts) {
    this.o = o; this.hp = o.hp; this.max = o.maxHp;
    const el = (this.el = h('button', 'token focusable ui-block', o.parent)); (el as HTMLButtonElement).type = 'button';
    this.slot = h('span', 'tk-portrait', el);
    portraitInto(this.slot, o.portrait || silhouette(o.name, o.color || '#d8b070'));
    this.ring = document.createElement('canvas'); this.ring.width = 48; this.ring.height = 48; this.ring.className = 'tk-ring'; el.appendChild(this.ring);
    this.pips = h('span', 'tk-pips', el);
    if (o.key) el.appendChild(keyGlyph(o.key, { cls: 'tk-key kbm-only' }));
    if (o.action) el.appendChild(glyph(o.action, { cls: 'tk-key' }));
    if (o.showName !== false) h('span', 'tk-name', el, o.name);
    if (o.status) this.setStatus(o.status);
    tip(el, () => ({ title: o.name, body: `${Math.ceil(this.hp)} / ${this.max} HP` }));
    this.draw();
  }
  setHp(hp: number, max = this.max) {
    const lost = hp < this.hp - this.max * 0.08; this.hp = Math.max(0, hp); this.max = max; this.draw();
    if (lost) { this.el.classList.remove('hurt'); void this.el.offsetWidth; this.el.classList.add('hurt'); }
  }
  setStatus(ids: string[]) { this.pips.replaceChildren(...ids.slice(0, 4).map((id) => { const p = h('span', 'tk-pip'); p.appendChild(icon(id, 16)); return p; })); }
  setPortrait(src: PortraitSrc) { portraitInto(this.slot, src); }
  setSelected(on: boolean) { if (on !== this.sel) { this.sel = on; this.el.classList.toggle('sel', on); this.draw(); } }
  setDown(on: boolean) { if (on !== this.down) { this.down = on; this.el.classList.toggle('down', on); this.draw(); } }
  /** paint the brass ring + HP arc (48x48 art, shown at 96 css px) */
  private draw() {
    const p = new Pix(48, 48); const f = this.max ? this.hp / this.max : 0; const C = 24;
    const B = R.brass, Hc = f > 0.5 ? R.green : f > 0.25 ? R.gold : R.blood; const ink = pack('#140a06'); const track = pack('#2a1610');
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
      const dx = x + 0.5 - C, dy = y + 0.5 - C; const r = Math.hypot(dx, dy);
      if (r > 23.6 || r < 16.6) continue;
      if (r > 19.6) { // HP arc (clockwise from the top)
        let a = Math.atan2(dx, -dy) / (Math.PI * 2); if (a < 0) a += 1;
        const on = a <= f && !this.down;
        if (r > 22.8 || r < 20.3) p.set(x, y, ink);
        else p.set(x, y, on ? Hc[r > 21.6 ? 4 : 5 - (dx + dy < 0 ? 0 : 1)] : track);
        continue;
      }
      // brass ring, lit from the top-left
      const lit = (-dx - dy) / (r * 1.414); const edge = r > 19 || r < 17.2;
      let c = lit > 0.35 ? B[5] : lit > -0.2 ? B[4] : B[2];
      if (edge) c = r < 17.2 ? B[1] : lit > 0 ? B[6] : B[1];
      if (this.sel) c = mix(c, R.gold[6], 0.35);
      if (this.down) c = mix(c, pack('#5a5a5a'), 0.6);
      p.set(x, y, c);
    }
    // rivets at 45 degrees
    for (const [rx, ry] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = Math.round(C + rx * 12.8 - 0.5), y = Math.round(C + ry * 12.8 - 0.5); p.set(x, y, B[6]); p.set(x + 1, y + 1, B[1]); }
    p.done(); const g = this.ring.getContext('2d')!; g.clearRect(0, 0, 48, 48); g.drawImage(p.c, 0, 0);
  }
}
export function crewToken(o: TokenOpts) { return new CrewToken(o); }

// ---------------------------------------------------------------- cooldown sweep
/** A dark clock-sweep over a slot (frac 1 = full cooldown, 0 = ready). Flashes when it comes ready. */
export function cooldownOverlay(host: HTMLElement) {
  const el = h('span', 'cd', host); const num = h('span', 'cd-num', el);
  let last = 0;
  return {
    el,
    set(frac: number, secs?: number) {
      frac = Math.max(0, Math.min(1, frac));
      el.style.setProperty('--a', (frac * 360).toFixed(1) + 'deg');
      el.classList.toggle('on', frac > 0); host.classList.toggle('cooling', frac > 0);
      const t = secs != null && frac > 0 ? (secs >= 10 ? String(Math.ceil(secs)) : secs.toFixed(1)) : '';
      if (num.textContent !== t) num.textContent = t;
      if (last > 0 && frac === 0) { host.classList.remove('cd-ready'); void host.offsetWidth; host.classList.add('cd-ready'); ui.sfx('tick', 0.5, 1.4); }
      last = frac;
    },
  };
}
