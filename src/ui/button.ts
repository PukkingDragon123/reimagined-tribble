// Physical buttons: brass plate, wood plank, red lacquer, paper tag, ink link. They lift on hover, press down,
// glint, carry an optional icon and a live input glyph, and play hover / click sounds.
//   button('Set Sail', () => go(), { style: 'brass', icon: 'ship', glyph: 'confirm' })
import type { Action } from '../core/input';
import { ui, h, sounds, type SfxRole } from './ui';
import { icon } from './icons';
import { glyph } from './glyph';

export type ButtonStyle = 'brass' | 'wood' | 'red' | 'paper' | 'ink';
export interface ButtonOpts {
  style?: ButtonStyle;
  size?: 'sm' | 'md' | 'lg';
  icon?: string;
  /** show the live prompt glyph of this action at the right */
  glyph?: Action;
  wide?: boolean;
  square?: boolean;
  disabled?: boolean;
  /** click sound role / id (default 'click'); null = silent */
  sound?: SfxRole | string | null;
  parent?: HTMLElement;
  cls?: string;
}

/** Create a button. Returns the <button> (use .disabled, .click(), setLabel()). */
export function button(label: string, onClick?: (e: MouseEvent) => void, o: ButtonOpts = {}): HTMLButtonElement {
  const st = o.style || 'brass';
  const b = h('button', `btn ${st} focusable ui-block${o.size && o.size !== 'md' ? ' ' + o.size : ''}${o.wide ? ' wide' : ''}${o.square ? ' square' : ''}${o.cls ? ' ' + o.cls : ''}`, o.parent);
  b.type = 'button';
  const face = h('span', 'btn-face', b);
  if (st === 'brass' || st === 'wood') { h('i', 'rv l', face); h('i', 'rv r', face); }
  if (o.icon) face.appendChild(icon(o.icon, o.size === 'sm' ? 16 : 32, 'shadow'));
  if (label) h('span', 'btn-label', face, label);
  if (o.glyph) face.appendChild(glyph(o.glyph, { cls: 'btn-glyph' }));
  if (o.disabled) b.disabled = true;
  sounds(b, { click: o.sound === undefined ? 'click' : o.sound });
  // a disabled button still answers (with a dull thunk) so the player knows it was heard
  b.addEventListener('pointerdown', () => { if (b.disabled) ui.sfx('error', 0.5); });
  if (onClick) b.addEventListener('click', (e) => { if (!b.disabled) onClick(e); });
  return b;
}
/** Change a button's label text. */
export function setLabel(b: HTMLButtonElement, label: string) { const l = b.querySelector('.btn-label'); if (l) l.textContent = label; }
/** Briefly show the pressed state (for keyboard / pad activation of a button you trigger in code). */
export function flashPress(b: HTMLElement) { b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 110); }
