// Modal cards: a notice nailed over a dimmed screen (unique parchment sheet, wax seal), fully pad-usable.
//   if (await confirm({ title: 'Abandon ship?', text: '...', yes: 'Abandon', danger: true })) ...
//   const name = await nameEntry({ title: 'Name your captain', max: 16, random: () => pick(NAMES) });
//   await modal<T>({ title, build: (card, close) => { ...; close(value) } })
import { ui, h } from './ui';
import { Prop } from './craft/stage';
import { board } from './craft/things';
import { button } from './button';
import { glyph } from './glyph';
import { field } from './controls';
import { FocusNav } from './nav';
import { sheetURL } from './textures';
import { glyphMode } from './glyph';

export interface ModalOpts<T> {
  title?: string;
  text?: string;
  width?: number;
  /** value resolved on Esc / B (default null) */
  cancelValue?: T;
  build?: (card: HTMLElement, close: (v: T) => void, nav: FocusNav) => void;
  /** extra element to focus first */
  focus?: () => HTMLElement | null | undefined;
  onKey?: (e: KeyboardEvent, close: (v: T) => void) => boolean;
  /** show the [A] confirm / [B] back hints (default true) */
  hints?: boolean;
  seal?: boolean;
}

function cardBg(card: HTMLElement, seed: number) {
  const w = Math.round(card.offsetWidth / 2), hh = Math.round(card.offsetHeight / 2);
  if (w < 8 || hh < 8) return;
  void sheetURL(w, hh, { tone: 'parch', edge: 'torn', seed, folds: 1, stains: 2 }).then((u) => card.style.setProperty('--card-bg', `url("${u}")`));
}

/** Generic modal; resolves with the value passed to close(). */
export function modal<T = unknown>(o: ModalOpts<T>): Promise<T> {
  return new Promise<T>((resolve) => {
    const root = h('div', 'modal', ui.layer('modal'));
    const veil = h('div', 'ui-veil', root);
    const card = h('div', 'card on-paper', root);
    new Prop(card, board('parch', { seed: 71 }), { hover: false, pad: { t: 12, r: 20, b: 28, l: 14 }, shadow: { x: 7, y: 12, blur: 12, a: 0.55 } });
    if (o.width) card.style.width = o.width + 'px';
    h('i', 'spr spr-nail l', card); h('i', 'spr spr-nail r', card);
    if (o.seal !== false) h('i', 'spr spr-seal', card);
    if (o.title) h('h2', '', card, o.title);
    if (o.text) h('p', '', card, o.text);
    let done = false;
    const close = (v: T) => {
      if (done) return; done = true; nav.destroy();
      root.classList.add('leave'); veil.classList.remove('on'); ui.sfx('paper', 0.5);
      setTimeout(() => root.remove(), 300); resolve(v);
    };
    const nav = new FocusNav(root, { onBack: () => close(o.cancelValue as T), onKey: o.onKey ? (e) => o.onKey!(e, close) : undefined });
    o.build?.(card, close, nav);
    if (o.hints !== false) { const f = h('div', 'm-foot', card); f.append(glyph('confirm', { text: 'Select' }), glyph('cancel', { text: 'Back' })); }
    requestAnimationFrame(() => {
      veil.classList.add('on'); cardBg(card, (o.title || '').length * 7 + 3);
      const f = o.focus?.() || nav.items()[0]; f?.focus({ preventScroll: true });
    });
    ui.sfx('paper', 0.6);
  });
}

/** Yes / No notice. Resolves true on yes. */
export function confirm(o: { title: string; text?: string; yes?: string; no?: string; danger?: boolean }): Promise<boolean> {
  let no: HTMLElement | null = null;
  return modal<boolean>({
    title: o.title, text: o.text, cancelValue: false,
    build: (card, close) => {
      const row = h('div', 'm-btns', card);
      const yes = button(o.yes || 'Yes', () => close(true), { style: o.danger ? 'red' : 'brass', sound: 'confirm' });
      no = button(o.no || 'No', () => close(false), { style: 'wood', sound: 'back' });
      row.append(no, yes);
    },
    focus: () => no, // the safe answer starts focused
  });
}

/** Name entry: type on the keyboard, or pick letters with the pad. Resolves the name, or null if cancelled. */
export function nameEntry(o: { title: string; text?: string; value?: string; placeholder?: string; max?: number; random?: () => string; ok?: string }): Promise<string | null> {
  const max = o.max ?? 16;
  let inp: HTMLInputElement;
  return modal<string | null>({
    title: o.title, text: o.text, cancelValue: null, width: 600,
    build: (card, close) => {
      const f = field({ value: o.value, placeholder: o.placeholder || 'Name', max, parent: card });
      inp = f.input;
      if (o.random) {
        const dice = button('', () => { inp.value = o.random!().slice(0, max); inp.dispatchEvent(new Event('input')); }, { style: 'wood', size: 'sm', square: true, icon: 'dice', sound: 'tick' });
        dice.title = 'Random name'; f.el.appendChild(dice);
      }
      const letters = h('div', 'letters pad-only', card);
      const add = (s: string) => { if (inp.value.length < max) { inp.value += s; inp.dispatchEvent(new Event('input')); } };
      for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { const b = h('button', 'focusable', letters, ch); b.type = 'button'; b.addEventListener('click', () => add(inp.value.length && !inp.value.endsWith(' ') ? ch.toLowerCase() : ch)); }
      const sp = h('button', 'focusable wide2', letters, 'Space'); sp.type = 'button'; sp.addEventListener('click', () => add(' '));
      const del = h('button', 'focusable wide2', letters, 'Del'); del.type = 'button'; del.addEventListener('click', () => { inp.value = inp.value.slice(0, -1); inp.dispatchEvent(new Event('input')); });
      const row = h('div', 'm-btns', card);
      const okb = button(o.ok || 'Sign', () => { const v = inp.value.trim(); if (v) close(v); else { ui.sfx('error'); inp.focus(); } }, { style: 'brass', sound: 'confirm', icon: 'feather' });
      row.appendChild(okb);
    },
    focus: () => (glyphMode() === 'kbm' ? inp : document.querySelector<HTMLElement>('.modal:last-child .letters button')),
    onKey: (e, close) => {
      if (e.key === 'Enter' && document.activeElement === inp) { const v = inp.value.trim(); if (v) { ui.sfx('confirm'); close(v); } else ui.sfx('error'); return true; }
      return false;
    },
  });
}
