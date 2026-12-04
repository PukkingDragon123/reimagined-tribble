// HUD primitives: resource chips (brass medallion + leather tab + rolling number), crew tokens (portrait in a
// photographed brass porthole bezel with an enamel HP arc in its channel, status pips, hotkey, selection / KO
// states) and a cooldown sweep overlay.
//   const r = hudResources(ui.layer('hud'), ['gold', 'bounty', 'day', 'food']);   // binds to G + bus
//   const t = crewToken({ name: 'Dumpling', hp: 180, maxHp: 220, key: '1' }); t.setHp(120); t.setStatus(['bleed']);
//   const cd = cooldownOverlay(slotEl); cd.set(0.6, 3.2);
import { G, bus } from '../core/state';
import { ui, h } from './ui';
import { icon } from './icons';
import { ticker, type NumberTicker } from './ticker';
import { glyph, keyGlyph } from './glyph';
import { tip } from './tooltip';
import { portraitInto, silhouette, type PortraitSrc } from './portrait';
import { devPx } from './studio';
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
  private hpc: HTMLCanvasElement; private slot: HTMLElement; private pips: HTMLElement; private o: TokenOpts;
  private hp: number; private max: number; private sel = false; private down = false;
  constructor(o: TokenOpts) {
    this.o = o; this.hp = o.hp; this.max = o.maxHp;
    const el = (this.el = h('button', 'token focusable ui-block', o.parent)); (el as HTMLButtonElement).type = 'button';
    this.slot = h('span', 'tk-portrait', el);
    portraitInto(this.slot, o.portrait || silhouette(o.name, o.color || '#d8b070'));
    this.hpc = h('canvas', 'tk-hp', el); h('span', 'tk-ring', el);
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
  /** the HP arc: enamel in the bezel's channel (r 37-42 of the 96 px token), clockwise from the top, drawn at device px */
  private draw() {
    const c = this.hpc, S = Math.round(96 * devPx()); if (c.width !== S) { c.width = c.height = S; }
    const g = c.getContext('2d')!, k = S / 96, C = S / 2, r0 = 36.6 * k, r1 = 42.2 * k, rm = (r0 + r1) / 2;
    const f = this.max ? Math.max(0, Math.min(1, this.hp / this.max)) : 0;
    g.clearRect(0, 0, S, S); g.lineWidth = r1 - r0; g.lineCap = 'butt';
    const well = g.createRadialGradient(C, C, r0, C, C, r1); well.addColorStop(0, '#050302'); well.addColorStop(0.5, '#1d120c'); well.addColorStop(1, '#0a0604');
    g.strokeStyle = well; g.beginPath(); g.arc(C, C, rm, 0, Math.PI * 2); g.stroke();
    if (f <= 0 || this.down) return;
    const [lo, mid, hi] = f > 0.5 ? HP_GREEN : f > 0.25 ? HP_GOLD : HP_RED;
    const en = g.createRadialGradient(C, C, r0, C, C, r1); en.addColorStop(0, lo); en.addColorStop(0.42, mid); en.addColorStop(0.72, hi); en.addColorStop(1, mid);
    const a0 = -Math.PI / 2, a1 = a0 + f * Math.PI * 2;
    g.strokeStyle = en; g.beginPath(); g.arc(C, C, rm, a0, a1); g.stroke();
    // the glaze: a soft highlight where the key light (upper left) catches the curved enamel
    const gl = g.createLinearGradient(0, 0, S, S); gl.addColorStop(0, 'rgba(255,248,220,.42)'); gl.addColorStop(0.45, 'rgba(255,248,220,0)');
    g.globalCompositeOperation = 'source-atop'; g.lineWidth = (r1 - r0) * 0.34; g.strokeStyle = gl; g.beginPath(); g.arc(C, C, rm + (r1 - r0) * 0.12, a0, a1); g.stroke();
    g.globalCompositeOperation = 'source-over';
  }
}
const HP_GREEN = ['#1e5210', '#52b02e', '#b4f27a'], HP_GOLD = ['#5a3a08', '#e0a820', '#ffe48a'], HP_RED = ['#4e0a08', '#d6342a', '#ff9a7a'];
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
