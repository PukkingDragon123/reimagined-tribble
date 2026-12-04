// Panel: a crafted 3D board (src/ui/craft): mitred oak rails around walnut planks with brass corner brackets, a pinned
// parchment sheet, a blueprint, sailcloth, slate or stitched leather; a screwed-on brass (or burned plank) title plate,
// a close button and a footer. The body stays DOM, inked / painted onto the board. It tilts a touch towards the cursor
// and drops onto the screen when opened.
//   const p = panel({ title: 'Cargo', icon: 'chest', skin: 'wood', width: 720, height: 520, close: true });
//   p.body.append(...); await p.open(); ... await p.close();
import { ui, h } from './ui';
import { icon } from './icons';
import { button } from './button';
import { FocusNav, type NavOpts } from './nav';
import { Prop } from './craft/stage';
import { board, nameplate } from './craft/things';

export type PanelSkin = 'wood' | 'oak' | 'parch' | 'leather' | 'stone' | 'blueprint' | 'dark' | 'glass';
export interface PanelOpts {
  title?: string;
  icon?: string;
  skin?: PanelSkin;
  /** css px (authored at 1080p); omit for auto size */
  width?: number;
  height?: number;
  /** position: centred unless x / y given (px from the layer's top-left) */
  x?: number;
  y?: number;
  straps?: boolean;
  brackets?: boolean;
  /** show a close button (true = calls panel.close(); or your own handler) */
  close?: boolean | (() => void);
  /** layer name or element to mount in (default layer 'panel') */
  parent?: HTMLElement | string;
  /** max tilt in degrees (0 = no parallax). Default 3. */
  parallax?: number;
  /** keyboard / pad navigation for the panel (default on: Esc / B closes when `close` is set); false = none */
  nav?: NavOpts | false;
  /** dim the screen behind it */
  veil?: boolean;
  cls?: string;
  /** position: absolute inside the parent (default) or static flow ('static') */
  flow?: 'absolute' | 'static';
}

export class Panel {
  el: HTMLElement;
  board: HTMLElement;
  body: HTMLElement;
  foot: HTMLElement;
  titleEl: HTMLElement | null = null;
  veil: HTMLElement | null = null;
  nav: FocusNav | null = null;
  isOpen = false;
  private o: PanelOpts;
  private offTilt: (() => void) | null = null;
  private tx = 0; private ty = 0; private rx = 0; private ry = 0;
  private straps: HTMLElement[] = []; private ro: ResizeObserver | null = null;

  constructor(o: PanelOpts = {}) {
    this.o = o;
    const parent = typeof o.parent === 'string' ? ui.layer(o.parent) : o.parent || ui.layer('panel');
    if (o.veil) { this.veil = h('div', 'ui-veil', parent); }
    const el = (this.el = h('div', `panel ${o.skin || 'wood'} ui-block${o.flow === 'static' ? ' static' : ''}${o.cls ? ' ' + o.cls : ''}`, parent));
    if (o.width) el.style.width = o.width + 'px';
    if (o.height) el.style.height = o.height + 'px';
    if (o.flow !== 'static') {
      if (o.x != null) el.style.left = o.x + 'px'; else { el.style.left = '50%'; el.style.marginLeft = -(o.width || 0) / 2 + 'px'; if (!o.width) el.style.translate = '-50% 0'; }
      if (o.y != null) el.style.top = o.y + 'px'; else { el.style.top = '50%'; el.style.marginTop = -(o.height || 0) / 2 + 'px'; if (!o.height) el.style.translate = (o.width ? '0' : '-50%') + ' -50%'; }
    }
    this.board = h('div', 'pn-board', el);
    this.body = h('div', 'pn-body', this.board);
    this.foot = h('div', 'pn-foot hidden', this.body);
    new Prop(el, board(o.skin || 'wood', { brackets: o.brackets }), { hover: false, pad: { t: 14, r: 22, b: 30, l: 16 }, shadow: { x: 7, y: 13, blur: 12, a: 0.55 } });
    if (o.title) this.setTitle(o.title, o.icon);
    if (o.close) {
      const cb = button('', () => (typeof o.close === 'function' ? o.close() : this.close()), { style: 'red', size: 'sm', square: true, icon: 'close', cls: 'pn-close', sound: 'back' });
      cb.setAttribute('aria-label', 'Close'); cb.dataset.navSkip = '';
      el.appendChild(cb);
    }
    if ((o.parallax ?? 3) > 0) this.enableTilt(o.parallax ?? 3);
  }

  /** Title plate text (+ optional icon). */
  setTitle(text: string, ic?: string) {
    const sk = this.o.skin || 'wood', kind = sk === 'parch' || sk === 'glass' || sk === 'blueprint' ? 'plank' : 'brass';
    if (!this.titleEl) { this.titleEl = h('div', 'pn-title ' + kind, this.el); new Prop(this.titleEl, nameplate(kind), { hover: false, pad: { t: 8, r: 10, b: 14, l: 8 }, shadow: { x: 3, y: 6, blur: 4, a: 0.5 } }); }
    for (const c of [...this.titleEl.children]) if (!c.classList.contains('cv3d')) c.remove();
    if (ic) this.titleEl.appendChild(icon(ic, 32, 'shadow'));
    h('span', '', this.titleEl, text);
  }
  /** straps sit between the corner brackets and the title plate; dropped when the plate leaves no room */
  private placeStraps() {
    const pw = this.el.offsetWidth; if (!pw) return;
    const tw = this.titleEl ? this.titleEl.offsetWidth : 0;
    const room = (pw - tw) / 2 - 44; // 44 = corner bracket zone
    const show = !this.titleEl || room >= 48;
    const x = this.titleEl ? Math.round(44 + (room - 32) / 2) : 52;
    for (const s of this.straps) { s.style.display = show ? '' : 'none'; s.style[s.classList.contains('l') ? 'left' : 'right'] = x + 'px'; }
  }
  /** Append footer buttons (shown under the body content). */
  footer(...els: HTMLElement[]) { this.foot.classList.remove('hidden'); this.foot.append(...els); this.body.appendChild(this.foot); return this.foot; }

  /** Show with the drop-in animation and push keyboard / pad navigation. */
  async open() {
    if (this.isOpen) return; this.isOpen = true;
    this.el.classList.remove('leave'); this.el.classList.add('enter');
    this.veil?.classList.add('on');
    ui.sfx('open', 0.6);
    if (this.o.nav !== false && !this.nav) {
      const n = this.o.nav || {};
      this.nav = new FocusNav(this.el, { autofocus: true, ...n, onBack: n.onBack || (this.o.close ? () => (typeof this.o.close === 'function' ? this.o.close() : this.close()) : undefined) });
    }
    await animEnd(this.el, 600);
    this.el.classList.remove('enter');
  }
  /** Hide with the exit animation (removes the element unless keep = true). */
  async close(keep = false) {
    if (!this.isOpen && !this.el.isConnected) return;
    this.isOpen = false;
    this.nav?.destroy(); this.nav = null;
    ui.sfx('close', 0.5);
    this.veil?.classList.remove('on');
    this.el.classList.add('leave');
    await animEnd(this.el, 350);
    if (!keep) this.destroy(); else this.el.classList.add('hidden');
  }
  destroy() { this.nav?.destroy(); this.nav = null; this.offTilt?.(); this.offTilt = null; this.ro?.disconnect(); this.ro = null; this.el.remove(); this.veil?.remove(); }

  private enableTilt(max: number) {
    const onMove = (e: PointerEvent) => {
      const r = this.el.getBoundingClientRect(); if (!r.width) return;
      this.tx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width * 0.9 + 200)));
      this.ty = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height * 0.9 + 200)));
    };
    addEventListener('pointermove', onMove, { passive: true });
    const off = ui.onTick((dt) => {
      if (!this.el.isConnected) return;
      const k = 1 - Math.exp(-6 * dt);
      const nrx = this.rx + (-this.ty * max - this.rx) * k, nry = this.ry + (this.tx * max - this.ry) * k;
      if (Math.abs(nrx - this.rx) + Math.abs(nry - this.ry) < 0.002) return;
      this.rx = nrx; this.ry = nry;
      this.el.style.setProperty('--rx', this.rx.toFixed(3) + 'deg'); this.el.style.setProperty('--ry', this.ry.toFixed(3) + 'deg');
    });
    this.offTilt = () => { removeEventListener('pointermove', onMove); off(); };
  }
}
/** Create a panel (not yet opened: call .open()). */
export function panel(o: PanelOpts = {}) { return new Panel(o); }

/** Resolve when the element's current CSS animation ends (or after a timeout). */
export function animEnd(el: HTMLElement, timeout = 800): Promise<void> {
  return new Promise((res) => {
    let done = false; const fin = () => { if (done) return; done = true; el.removeEventListener('animationend', on); res(); };
    const on = (e: AnimationEvent) => { if (e.target === el) fin(); };
    el.addEventListener('animationend', on); setTimeout(fin, timeout);
  });
}
