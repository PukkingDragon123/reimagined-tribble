// RadialWheel: a compass-card command wheel. Brass medallions sit around a walnut compass rose; the needle
// swings to the selection. Aim with the mouse or the right stick (arrows / d-pad step around it). With
// `hold` it resolves when that action is released (hold F / LT, aim, let go); otherwise click / A picks.
//   const id = await radial.open([{ id: 'attack', label: 'Attack', icon: 'sword' }, ...], { title: 'Dumpling', hold: 'wheel' });
import { input, type Action } from '../core/input';
import { ui, h } from './ui';
import { Prop, propOf } from './craft/stage';
import { plaque, nameplate } from './craft/things';
import { icon } from './icons';
import { glyph } from './glyph';
import { FocusNav } from './nav';

export interface WheelItem { id: string; label: string; icon: string; sub?: string; disabled?: boolean }
export interface WheelOpts {
  title?: string;
  /** resolve on release of this action (e.g. 'wheel') */
  hold?: Action;
  /** centre in screen px (default: screen centre) */
  at?: { x: number; y: number };
  /** initially selected id */
  selected?: string;
}

class RadialWheel {
  isOpen = false;
  private el: HTMLElement | null = null;
  private items: WheelItem[] = []; private nodes: HTMLElement[] = [];
  private sel = -1; private needle!: HTMLElement; private label!: HTMLElement; private labelT!: HTMLElement; private sub!: HTMLElement;
  private resolve: ((v: string | null) => void) | null = null; private off: (() => void) | null = null; private nav: FocusNav | null = null;
  private o: WheelOpts = {}; private cx = 0; private cy = 0; private ang = 0; private lastMouse = { x: -1, y: -1 }; private openedAt = 0;

  open(items: WheelItem[], o: WheelOpts = {}): Promise<string | null> {
    if (this.isOpen) this.finish(null);
    this.items = items; this.o = o; this.isOpen = true; this.openedAt = performance.now();
    const L = ui.layer('modal');
    const root = (this.el = h('div', 'wheel ui-block', L));
    const c = o.at ? ui.toLocal(o.at.x, o.at.y) : { x: ui.width / 2, y: ui.height / 2 };
    this.cx = c.x; this.cy = c.y;
    const disc = h('div', 'wh-disc', root); disc.style.left = c.x + 'px'; disc.style.top = c.y + 'px';
    h('i', 'wh-rose', disc); h('i', 'wh-ring', disc);
    this.needle = h('i', 'wh-needle', disc);
    const mid = h('div', 'wh-mid', disc); this.label = h('div', 'wh-label', mid);
    new Prop(this.label, nameplate('brass', { seed: 3 }), { hover: false, pad: { t: 8, r: 10, b: 14, l: 8 }, shadow: { x: 3, y: 6, blur: 4, a: 0.5 } }); this.labelT = h('span', '', this.label); this.sub = h('div', 'wh-sub', mid);
    if (o.title) h('div', 'wh-title', disc, o.title);
    const N = items.length; const R = N > 6 ? 150 : 132;
    this.nodes = items.map((it, i) => {
      const a = (i / N) * Math.PI * 2;
      const b = h('button', 'wh-item' + (it.disabled ? ' off' : ''), disc); b.type = 'button'; b.dataset.navSkip = '';
      b.style.left = Math.round(Math.sin(a) * R) + 'px'; b.style.top = Math.round(-Math.cos(a) * R) + 'px';
      b.style.setProperty('--d', i * 25 + 'ms');
      b.appendChild(icon(it.icon, 48));
      new Prop(b, plaque(it.disabled ? 'iron' : 'brass', { seed: 20 + i }), { pad: 12, lift: 8, shadow: { x: 4, y: 8, blur: 5, a: 0.55 } });
      b.addEventListener('pointerenter', () => this.select(i));
      b.addEventListener('click', () => { if (!it.disabled) this.finish(it.id); else ui.sfx('error'); });
      return b;
    });
    const foot = h('div', 'wh-foot', disc);
    if (o.hold) foot.appendChild(glyph(o.hold, { text: 'Release to choose' }));
    else { foot.append(glyph('confirm', { text: 'Choose' }), glyph('cancel', { text: 'Cancel' })); }
    const start = o.selected ? items.findIndex((x) => x.id === o.selected) : -1;
    this.select(start, false);
    ui.sfx('wheel', 0.6);
    this.nav = new FocusNav(root, {
      onBack: () => this.finish(null),
      onArrow: (dx, dy) => { const n = this.items.length; const d = dx || dy; this.select(((this.sel < 0 ? 0 : this.sel + d) + n) % n); return true; },
      onKey: (e) => { if ((e.key === 'Enter' || e.key === ' ') && this.sel >= 0) { if (!e.repeat) this.pickSel(); return true; } return false; },
    });
    this.lastMouse = { x: input.mouse.x, y: input.mouse.y };
    this.off = ui.onTick(() => this.tick());
    return new Promise((r) => { this.resolve = r; });
  }
  close() { this.finish(null); }

  private pickSel() { const it = this.items[this.sel]; if (it && !it.disabled) this.finish(it.id); else ui.sfx('error'); }
  private select(i: number, sound = true) {
    if (i === this.sel) return;
    this.sel = i;
    this.nodes.forEach((n, k) => { n.classList.toggle('on', k === i); propOf(n)?.hover(k === i); });
    const it = this.items[i];
    this.labelT.textContent = it ? it.label : ''; this.label.classList.toggle('blank', !it); this.sub.textContent = it ? it.sub || '' : '';
    if (it) {
      const target = (i / this.items.length) * 360; let d = target - (this.ang % 360); if (d > 180) d -= 360; if (d < -180) d += 360;
      this.ang += d; this.needle.style.transform = `translate(-50%, -100%) rotate(${this.ang}deg)`;
      this.needle.parentElement!.classList.add('aimed');
      if (sound) ui.sfx('wheel', 0.4, 1.1 + (i % 3) * 0.08);
    }
  }
  private tick() {
    if (!this.isOpen) return;
    const n = this.items.length;
    // right stick
    const rs = input.axis2('look'); const m = Math.hypot(rs.x, rs.y);
    if (m > 0.45) { this.aim(Math.atan2(rs.x, -rs.y), n); }
    // mouse (only when it actually moved)
    const mx = input.mouse.x, my = input.mouse.y;
    if (Math.abs(mx - this.lastMouse.x) + Math.abs(my - this.lastMouse.y) > 2) {
      this.lastMouse = { x: mx, y: my };
      const p = ui.toLocal(mx, my); const dx = p.x - this.cx, dy = p.y - this.cy;
      if (Math.hypot(dx, dy) > 34) this.aim(Math.atan2(dx, -dy), n);
    }
    if (this.o.hold && !input.down(this.o.hold) && performance.now() - this.openedAt > 120) { const it = this.items[this.sel]; this.finish(it && !it.disabled ? it.id : null); return; }
    if (!this.o.hold && input.pressed('confirm') && this.sel >= 0 && performance.now() - this.openedAt > 200 && input.device === 'pad') this.pickSel();
  }
  private aim(a: number, n: number) { let k = Math.round((a / (Math.PI * 2)) * n); k = ((k % n) + n) % n; this.select(k); }
  private finish(v: string | null) {
    if (!this.isOpen) return; this.isOpen = false;
    this.off?.(); this.off = null; this.nav?.destroy(); this.nav = null;
    ui.sfx(v ? 'confirm' : 'back', 0.6);
    const el = this.el; el?.classList.add('leave'); setTimeout(() => el?.remove(), 220);
    const r = this.resolve; this.resolve = null; r?.(v);
  }
}
export const radial = new RadialWheel();
