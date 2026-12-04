// DialogueBox (crafted 3D objects, src/ui/craft): a tarred plank board with a parchment sheet nailed on, an oak
// picture frame for the portrait, the speaker's name burned into a sawn plank (underlined in their colour,
// data/story.ts SPEAKERS), a typewriter with per-speaker voice blips, choices as paper tags
// (number keys 1-4, or focus + A on the pad), Auto and Skip. Consumes DialogueLine[] (data/types.ts).
//   const r = await dialogue.play(INTRO.lines);   r.last -> index of the last choice picked (or -1)
//   dialogue.portraits = (who, mood) => portraitCanvas(who, mood);   // CHARS / lead hook
// Keys: Space / Enter / E / LMB advance, 1-4 choose, Tab auto, hold Ctrl skip, Esc pause.
// Pad: A advance / choose, B finish line, X auto, Y skip, Start pause.
import type { DialogueLine } from '../data/types';
import { SPEAKERS } from '../data/story';
import { Prop } from './craft/stage';
import { talkBoard, frame, nameplate, plaque, slip } from './craft/things';
import { G } from '../core/state';
import { settings } from '../core/settings';
import { audio } from '../core/audio';
import { ui, h, subst } from './ui';
import { icon } from './icons';
import { glyph, keyGlyph } from './glyph';
import { FocusNav } from './nav';
import { silhouette, portraitInto } from './portrait';

export interface DialogueOpts {
  /** extra {key} substitutions (cap / ship come from the run) */
  vars?: Record<string, string>;
  /** called when a line starts (play anim / mood on the speaker) */
  onLine?: (line: DialogueLine, i: number) => void;
  /** start in auto mode */
  auto?: boolean;
  /** apply choice.set to G.flags (default true) */
  applyFlags?: boolean;
  /** called when the pause key is pressed during dialogue */
  onPause?: () => void;
}
export interface DialogueResult { choices: number[]; last: number; to?: string }
export type PortraitFn = (who: string, mood?: string) => HTMLCanvasElement | HTMLImageElement | string | null | undefined;

const CPS = 46; // characters per second at textSpeed 1
/** the page inside the frame: 1140 x 176 css px = 570 x 88 art px (2x), painted once */
const PAUSE: Record<string, number> = { ',': 0.1, ';': 0.14, ':': 0.14, '.': 0.24, '!': 0.24, '?': 0.24, '—': 0.16 };

class DialogueBox {
  /** portrait resolver (set by the game: crew portraits from chars/*); falls back to a painted silhouette */
  portraits: PortraitFn | null = null;
  /** pause hook used when a play() call passes none (set by pause.ts) */
  pauseHook: (() => void) | null = null;
  el: HTMLElement | null = null;
  isOpen = false;
  private board!: HTMLElement; private page!: HTMLElement; private text!: HTMLElement; private shownNode!: Text; private hiddenEl!: HTMLElement;
  private plate!: HTMLElement; private plateName!: HTMLElement; private cameo!: HTMLElement; private cameoSlot!: HTMLElement;
  private more!: HTMLElement; private choicesEl!: HTMLElement; private autoBtn!: HTMLButtonElement; private skipBtn!: HTMLButtonElement; private hit!: HTMLButtonElement;
  private nav: FocusNav | null = null;
  private auto = false; private skip = false; private ctrlSkip = false;
  private full = ''; private n = 0; private acc = 0; private hold = 0; private typing = false; private blipN = 0; private pitch = 1;
  private waitAdvance: (() => void) | null = null; private autoT = 0;
  private off: (() => void) | null = null;
  private opts: DialogueOpts = {};

  /** Play lines; resolves when the last line is dismissed. */
  async play(lines: DialogueLine[], o: DialogueOpts = {}): Promise<DialogueResult> {
    if (this.isOpen) { this.abort(); await new Promise((r) => setTimeout(r, 320)); }
    this.opts = o; this.auto = !!o.auto; this.aborted = false;
    this.open();
    const res: DialogueResult = { choices: [], last: -1 };
    for (let i = 0; i < lines.length && !this.aborted; i++) {
      const L = lines[i];
      o.onLine?.(L, i);
      if (L.sfx) ui.sfx(L.sfx, 0.9);
      await this.showLine(L);
      if (this.aborted) break;
      if (L.choices?.length) {
        const k = await this.ask(L.choices.map((c) => this.sub(c.text)));
        if (this.aborted || k < 0) break;
        const c = L.choices[k]; res.choices.push(k); res.last = k; if (c.to) res.to = c.to;
        if (c.set && G && o.applyFlags !== false) Object.assign(G.flags, c.set);
      } else await this.waitNext(L.wait);
    }
    await this.close();
    return res;
  }
  /** Stop the conversation now: play() resolves with what was chosen so far. */
  abort() {
    if (!this.isOpen || this.aborted) return;
    this.aborted = true; this.typing = false;
    this.choicesEl?.replaceChildren(); this.choosing = null;
    const w = this.waitAdvance; this.waitAdvance = null; w?.();
    this.pending?.();
    const a = this.askResolve; this.askResolve = null; a?.(-1);
  }
  private aborted = false;
  private askResolve: ((i: number) => void) | null = null;
  /** One line. */
  say(who: string, text: string, o: DialogueOpts = {}) { return this.play([{ who, text }], o); }

  private sub(t: string) {
    const v: Record<string, string> = { cap: G?.captain?.name || 'Captain', ship: G?.ship?.name || 'the ship', ...(this.opts.vars || {}) };
    return subst(t, v);
  }

  // ------------------------------------------------------------ build / open / close
  private build() {
    const root = (this.el = h('div', 'dlg', ui.layer('dialogue')));
    this.hit = h('button', 'dlg-hit ui-block', root); this.hit.type = 'button'; this.hit.setAttribute('aria-label', 'Continue');
    this.hit.addEventListener('click', () => this.advance());
    this.choicesEl = h('div', 'dlg-choices', root);
    const box = h('div', 'dlg-box', root);
    this.board = h('div', 'dlg-board', box);
    this.page = h('div', 'dlg-page sheet', this.board);
    new Prop(box, talkBoard(() => this.page), { hover: false, pad: { t: 12, r: 20, b: 26, l: 14 }, shadow: { x: 7, y: 12, blur: 12, a: 0.55 } });
    this.text = h('div', 'dlg-text', this.page);
    this.shownNode = document.createTextNode(''); this.text.appendChild(this.shownNode);
    this.hiddenEl = h('span', 'dlg-hidden', this.text);
    this.more = h('div', 'dlg-more', this.page); this.more.append(icon('arrowD', 32), glyph('confirm'));
    this.cameo = h('div', 'dlg-cameo', box); this.cameoSlot = h('div', 'dlg-portrait', this.cameo);
    new Prop(this.cameo, frame({ border: 22 }), { hover: false, pad: 14, shadow: { x: 5, y: 9, blur: 7, a: 0.55 } });
    this.plate = h('div', 'dlg-plate', box); this.plateName = h('span', '', this.plate);
    new Prop(this.plate, nameplate('plank', { seed: 9 }), { hover: false, pad: { t: 8, r: 12, b: 14, l: 8 }, shadow: { x: 4, y: 7, blur: 5, a: 0.5 } });
    const ctl = h('div', 'dlg-ctl', box);
    this.autoBtn = h('button', 'dlg-tog ui-block', ctl); this.autoBtn.type = 'button'; this.autoBtn.dataset.navSkip = '';
    h('span', '', this.autoBtn, 'Auto'); this.autoBtn.appendChild(keyGlyph('Tab', { cls: 'kbm-only' })); this.autoBtn.appendChild(glyph('interact', { cls: 'pad-only' }));
    this.skipBtn = h('button', 'dlg-tog ui-block', ctl); this.skipBtn.type = 'button'; this.skipBtn.dataset.navSkip = '';
    h('span', '', this.skipBtn, 'Skip'); this.skipBtn.appendChild(keyGlyph('Ctrl', { cls: 'kbm-only' })); this.skipBtn.appendChild(glyph('companion', { cls: 'pad-only' }));
    for (const b of [this.autoBtn, this.skipBtn]) new Prop(b, plaque('black'), { pad: { t: 6, r: 8, b: 12, l: 6 }, lift: 3, shadow: { x: 3, y: 5, blur: 3, a: 0.5 } });
    this.autoBtn.addEventListener('click', (e) => { e.stopPropagation(); this.toggleAuto(); });
    this.skipBtn.addEventListener('click', (e) => { e.stopPropagation(); this.setSkip(!this.skip); });
  }
  private open() {
    if (!this.el || !this.el.isConnected) this.build();
    if (this.isOpen) return; this.isOpen = true;
    const el = this.el!; el.classList.remove('leave'); el.classList.add('on');
    audio.duck(true); ui.sfx('paper', 0.5);
    this.nav = new FocusNav(el, {
      onKey: (e) => this.key(e), onBack: () => this.advance(true),
      onX: () => this.toggleAuto(), onY: () => this.setSkip(!this.skip), onMenu: () => this.pause(),
    });
    addEventListener('keyup', this.keyUp, true);
    this.off = ui.onTick((dt) => this.tick(dt));
    this.syncToggles();
  }
  private async close() {
    if (!this.isOpen) return; this.isOpen = false;
    this.nav?.destroy(); this.nav = null; this.off?.(); this.off = null;
    removeEventListener('keyup', this.keyUp, true);
    audio.duck(false);
    this.el!.classList.add('leave'); this.el!.classList.remove('on');
    await new Promise((r) => setTimeout(r, 260));
  }
  private pause() { (this.opts.onPause || this.pauseHook)?.(); }

  // ------------------------------------------------------------ lines
  private async showLine(L: DialogueLine) {
    const sp = SPEAKERS[L.who] || { name: L.who, color: '#f2e6cf' };
    const name = this.sub(sp.name);
    const narr = L.who === 'narrator' || !name;
    this.el!.classList.toggle('narr', narr);
    this.plateName.textContent = name; this.plate.style.setProperty('--sc', sp.color);
    this.el!.style.setProperty('--sc', sp.color);
    if (!narr) this.setPortrait(L.who, L.mood, sp.color);
    this.pitch = 0.82 + hashStr(L.who) * 0.46;
    // restart the "new line" bump
    this.page.classList.remove('bump'); void this.page.offsetWidth; this.page.classList.add('bump');
    this.full = this.sub(L.text); this.n = 0; this.acc = 0; this.hold = 0; this.typing = true; this.blipN = 0;
    this.shownNode.nodeValue = ''; this.hiddenEl.textContent = this.full;
    this.more.classList.remove('on');
    this.hit.focus({ preventScroll: true });
    await new Promise<void>((r) => { this.waitAdvance = r; });
  }
  private setPortrait(who: string, mood: string | undefined, color: string) {
    portraitInto(this.cameoSlot, this.portraits?.(who, mood) || silhouette(who, color));
  }
  private finishLine() {
    this.typing = false; this.n = this.full.length;
    this.shownNode.nodeValue = this.full; this.hiddenEl.textContent = '';
    this.more.classList.add('on'); this.autoT = 0;
    const r = this.waitAdvance; this.waitAdvance = null; r?.();
  }
  private waitNext(wait?: number): Promise<void> {
    return new Promise((r) => {
      this.autoT = 0;
      const lineWait = wait ?? 0;
      this.pending = () => { this.pending = null; r(); };
      this.pendingWait = lineWait;
    });
  }
  private pending: (() => void) | null = null;
  private pendingWait = 0;

  /** Space / A / click: finish the line, or go on. */
  private advance(finishOnly = false) {
    if (this.choicesEl.childElementCount) return;
    if (this.typing) { this.finishLine(); return; }
    if (finishOnly) return;
    if (this.pending) { ui.sfx('page', 0.35); this.pending(); }
  }
  private tick(dt: number) {
    if (this.nav && !this.nav.active) return; // a pause menu / modal is on top: freeze
    const skipping = this.skip || this.ctrlSkip;
    if (this.typing) {
      if (skipping) { this.finishLine(); return; }
      if (this.hold > 0) { this.hold -= dt; return; }
      this.acc += dt * CPS * Math.max(0.25, settings.data.textSpeed);
      let changed = false;
      while (this.acc >= 1 && this.n < this.full.length) {
        this.acc -= 1; const ch = this.full[this.n++]; changed = true;
        if (/[A-Za-z0-9]/.test(ch) && ++this.blipN % 3 === 1) ui.sfx('blip', 0.22, this.pitch * (0.94 + Math.random() * 0.12));
        const p = PAUSE[ch]; if (p && this.full[this.n] === ' ') { this.hold = p / Math.max(0.5, settings.data.textSpeed); this.acc = 0; break; }
      }
      if (changed) { this.shownNode.nodeValue = this.full.slice(0, this.n); this.hiddenEl.textContent = this.full.slice(this.n); }
      if (this.n >= this.full.length) this.finishLine();
      return;
    }
    if (this.pending) {
      this.autoT += dt;
      const need = this.pendingWait > 0 ? this.pendingWait : skipping ? 0.12 : this.auto ? 1.1 + this.full.length * 0.035 : Infinity;
      if (this.autoT >= need) this.pending();
    }
  }

  // ------------------------------------------------------------ choices
  private ask(opts: string[]): Promise<number> {
    this.setSkip(false); this.ctrlSkip = false;
    return new Promise((resolve) => {
      this.askResolve = resolve;
      const c = this.choicesEl; c.replaceChildren();
      opts.forEach((t, i) => {
        const b = h('button', 'dlg-choice focusable ui-block', c); b.type = 'button';
        b.style.setProperty('--i', String(i));
        b.appendChild(keyGlyph(String(i + 1), { cls: 'kbm-only' }));
        h('span', 'dc-text', b, t);
        new Prop(b, slip({ seed: 60 + i }), { pad: { t: 8, r: 12, b: 16, l: 10 }, lift: 4, shadow: { x: 4, y: 8, blur: 6, a: 0.45 } });
        b.addEventListener('pointerenter', () => ui.sfx('hover', 0.4));
        b.addEventListener('click', (e) => { e.stopPropagation(); pick(i); });
      });
      const pick = (i: number) => {
        const b = c.children[i] as HTMLElement | undefined; if (!b || c.classList.contains('picked')) return;
        ui.sfx('confirm', 0.7); b.classList.add('chosen'); c.classList.add('picked');
        setTimeout(() => { c.replaceChildren(); c.classList.remove('picked'); this.choosing = null; this.askResolve = null; resolve(i); }, 380);
      };
      this.choosing = pick;
      requestAnimationFrame(() => (c.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true }));
    });
  }
  private choosing: ((i: number) => void) | null = null;

  // ------------------------------------------------------------ keys / toggles
  private key(e: KeyboardEvent): boolean {
    const c = e.code;
    if (c === 'Escape') { if (!e.repeat) this.pause(); return true; }
    if (this.choosing) { const d = /^(Digit|Numpad)([1-9])$/.exec(c); if (d) { this.choosing(+d[2] - 1); return true; } return false; }
    if (c === 'Tab') { if (!e.repeat) this.toggleAuto(); return true; }
    if (c === 'ControlLeft' || c === 'ControlRight') { this.ctrlSkip = true; this.syncToggles(); return true; }
    if (c === 'Space' || c === 'Enter' || c === 'NumpadEnter' || c === 'KeyE' || c === 'KeyF') { if (!e.repeat) this.advance(); return true; }
    return false;
  }
  private keyUp = (e: KeyboardEvent) => { if (e.code === 'ControlLeft' || e.code === 'ControlRight') { this.ctrlSkip = false; this.syncToggles(); } };
  private toggleAuto() { this.auto = !this.auto; this.autoT = 0; ui.sfx('tick', 0.6); this.syncToggles(); }
  private setSkip(on: boolean) { if (this.skip !== on) ui.sfx('tick', 0.6); this.skip = on; this.syncToggles(); }
  private syncToggles() { this.autoBtn?.classList.toggle('on', this.auto); this.skipBtn?.classList.toggle('on', this.skip || this.ctrlSkip); }
}
export const dialogue = new DialogueBox();

function hashStr(s: string) { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return ((x >>> 0) % 1000) / 1000; }
