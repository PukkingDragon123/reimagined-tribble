// Buttons are crafted 3D plaques (src/ui/craft): an engraved brass plate, a carved oak board, gold leaf on red lacquer,
// a pinned paper slip... on a tarred backing board. They lift toward you on hover, wobble, squash when pressed; with
// { hang: true } they hang from a nail on rope and swing (brush past them and they sway). The label, icon and live
// input glyph stay real DOM laid INTO the plate (carved / engraved / gilded lettering) and move with it.
//   button('Set Sail', () => go(), { style: 'brass', icon: 'ship', glyph: 'confirm', hang: true })
import type { Action } from '../core/input';
import { ui, h, sounds, type SfxRole } from './ui';
import { icon } from './icons';
import { glyph } from './glyph';
import { Prop, propOf } from './craft/stage';
import { plaque, type PlaqueStyle } from './craft/things';

export type ButtonStyle = 'brass' | 'wood' | 'red' | 'paper' | 'ink' | 'iron' | 'gold' | 'leather' | 'black' | 'teal';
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
  /** hang the plaque from a nail on rope (it swings); default false (mounted) */
  hang?: boolean;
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
  if (st !== 'ink') new Prop(b, plaque(st as PlaqueStyle), { pad: { t: 8, r: 12, b: 16, l: 10 }, hang: o.hang ? 16 : null, mirror: face, lift: o.size === 'sm' ? 3 : 5, shadow: { x: 3, y: 6, blur: 4, a: 0.55 } });
  sounds(b, { click: o.sound === undefined ? 'click' : o.sound });
  // a disabled button still answers (with a dull thunk) so the player knows it was heard
  b.addEventListener('pointerdown', () => { if (b.disabled) ui.sfx('error', 0.5); });
  if (onClick) b.addEventListener('click', (e) => { if (!b.disabled) onClick(e); });
  return b;
}
/** Change a button's label text. */
export function setLabel(b: HTMLButtonElement, label: string) { const l = b.querySelector('.btn-label'); if (l) l.textContent = label; }
/** Briefly show the pressed state (for keyboard / pad activation of a button you trigger in code). */
export function flashPress(b: HTMLElement) { b.classList.add('pressed'); propOf(b)?.press(); setTimeout(() => b.classList.remove('pressed'), 110); }
