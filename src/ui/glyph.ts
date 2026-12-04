// Input glyphs: photographed 3D prompts (public/icons/prompt, baked from src/ui/models.ts PROMPT_DEFS): old
// typewriter keys for the keyboard, a mouse with the pressed button lit, Xbox + PlayStation pad buttons.
// glyph('interact') is live: it re-renders when the player switches between keyboard and pad or changes
// the glyph setting. html gets `dev-kbm` / `dev-pad` so CSS can show `.kbm-only` / `.pad-only` hints.
//   glyph('interact', { text: 'Talk' })   keyGlyph('1')   padGlyph('A')   glyphMode() -> 'kbm' | 'xbox' | 'ps'
import { input, type Action, type Glyph } from '../core/input';
import { settings } from '../core/settings';
import { ui, h } from './ui';
import { promptURL } from './icons';
import { KEY_IDS } from './models';
import { PROMPT_ICONS, PROMPT_WIDE } from './gen/iconList';

export interface GlyphOpts { size?: 'm' | 'l'; text?: string; cls?: string }
const ACTIONS = new Set<string>(['confirm', 'cancel', 'attack', 'dodge', 'block', 'interact', 'companion', 'cycleNext', 'cyclePrev', 'selectAll', 'wheel', 'retreat', 'tactical', 'map', 'pause',
  'card1', 'card2', 'card3', 'card4', 'cardFocus', 'zoomIn', 'zoomOut', 'sprint', 'up', 'down', 'left', 'right', 'tabL', 'tabR', 'codex']);

/** Current prompt set: 'kbm', 'xbox' or 'ps' (from settings.glyphs + last used device). */
export function glyphMode(): 'kbm' | 'xbox' | 'ps' {
  const pref = settings.data.glyphs;
  const pad = pref === 'auto' ? input.device === 'pad' : pref !== 'kbm';
  if (!pad) return 'kbm';
  return pref === 'ps' || (pref === 'auto' && input.padStyle === 'ps') ? 'ps' : 'xbox';
}

/** A live prompt glyph for an action (or a fixed Glyph). */
export function glyph(a: Action | Glyph, o: GlyphOpts = {}): HTMLElement {
  ensureWatch();
  const el = h('span', 'glyph' + (o.size === 'l' ? ' l' : '') + (o.cls ? ' ' + o.cls : ''));
  if (typeof a === 'string') { el.dataset.action = a; if (o.text) el.dataset.text = o.text; renderInto(el, input.glyph(a), o.text); }
  else renderInto(el, a, o.text);
  return el;
}
/** A fixed keyboard keycap ('1', 'Esc', 'Space', 'Q'...). */
export function keyGlyph(label: string, o: GlyphOpts = {}) { return glyph({ kind: 'key', label }, o); }
/** A fixed pad button ('A', 'B', 'LB', 'RT', 'Menu'... or PS '✕', 'L1'). */
export function padGlyph(label: string, style: 'xbox' | 'ps' = 'xbox', o: GlyphOpts = {}) { return glyph({ kind: 'pad', label, style }, o); }
/** Glyph + label, e.g. prompt('interact', 'Talk'). */
export function prompt(a: Action, text: string, o: GlyphOpts = {}) { return glyph(a, { ...o, text, cls: 'prompt' + (o.cls ? ' ' + o.cls : '') }); }
/** True if the string is an input action id. */
export const isAction = (s: string): s is Action => ACTIONS.has(s);

const KEY_LABEL: Record<string, string> = { Equal: '+', Minus: '-', NumpadAdd: '+', NumpadSubtract: '-', NumpadEnter: 'Enter', Backquote: '`', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'Alt', CapsLock: 'Caps' };

const STILLS = new Set<string>(PROMPT_ICONS as readonly string[]), WIDE = new Set<string>(PROMPT_WIDE as readonly string[]);
const PAD_STILL: Record<string, string> = {
  A: 'xbox-a', B: 'xbox-b', X: 'xbox-x', Y: 'xbox-y', LB: 'xbox-lb', RB: 'xbox-rb', LT: 'xbox-lt', RT: 'xbox-rt', LS: 'xbox-ls', RS: 'xbox-rs', View: 'xbox-view', Menu: 'xbox-menu',
  '✕': 'ps-cross', '○': 'ps-circle', '□': 'ps-square', '△': 'ps-triangle', L1: 'ps-l1', R1: 'ps-r1', L2: 'ps-l2', R2: 'ps-r2', L3: 'ps-l3', R3: 'ps-r3', Share: 'ps-share', Options: 'ps-options',
  'D↑': 'dpad-u', 'D↓': 'dpad-d', 'D←': 'dpad-l', 'D→': 'dpad-r', D: 'dpad',
};
const MOUSE_STILL: Record<string, string> = { LMB: 'mouse-l', RMB: 'mouse-r', MMB: 'mouse-m' };
/** the prompt still for a glyph, or null (an unusual key: a blank key with the label printed live) */
function stillFor(g: Glyph): string | null {
  if (g.kind === 'mouse') return MOUSE_STILL[g.label] ?? 'mouse';
  if (g.kind === 'pad') return PAD_STILL[g.label] ?? null;
  const lab = KEY_LABEL[g.label] || g.label; const id = KEY_IDS[lab] ?? KEY_IDS[lab.toUpperCase()];
  return id && STILLS.has('key-' + id) ? 'key-' + id : null;
}
function renderInto(el: HTMLElement, g: Glyph, text?: string) {
  el.replaceChildren();
  const hgt = el.classList.contains('l') ? 54 : 36; const name = stillFor(g);   // nominal CSS height (sizes: kit.css --gh)
  if (name) {
    const art = h('span', 'gl-art' + (WIDE.has(name) ? ' w' : ''), el); art.style.backgroundImage = `url("${promptURL(name, hgt)}")`; art.dataset.still = name;
  } else {
    const lab = KEY_LABEL[g.label] || g.label; const wide = [...lab].length > 3;
    const kc = h('span', 'kc' + (wide ? ' w' : ''), el, lab); kc.style.backgroundImage = `url("${promptURL(wide ? 'key-blank-w' : 'key-blank', hgt)}")`;
  }
  if (text) h('span', 'gl-text', el, text);
}

// ---------------------------------------------------------------- live refresh
let watching = false, mode = '';
function ensureWatch() {
  if (watching) return; watching = true;
  mode = glyphMode(); setDevClass(mode);
  ui.onTick(() => { const m = glyphMode(); if (m !== mode) { mode = m; setDevClass(m); refreshGlyphs(); } });
  settings.onChange(() => { const m = glyphMode(); if (m !== mode) { mode = m; setDevClass(m); } refreshGlyphs(); });
}
function setDevClass(m: string) { const c = document.documentElement.classList; c.toggle('dev-pad', m !== 'kbm'); c.toggle('dev-kbm', m === 'kbm'); }
/** Re-render every live glyph on the page (called automatically on device / setting change). */
export function refreshGlyphs() {
  for (const el of document.querySelectorAll<HTMLElement>('.glyph[data-action]')) renderInto(el, input.glyph(el.dataset.action as Action), el.dataset.text);
}
