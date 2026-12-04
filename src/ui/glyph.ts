// Input glyphs: keycaps (DOM), mouse buttons and gamepad buttons (pixel art, Xbox + PlayStation sets).
// glyph('interact') is live: it re-renders when the player switches between keyboard and pad or changes
// the glyph setting. html gets `dev-kbm` / `dev-pad` so CSS can show `.kbm-only` / `.pad-only` hints.
//   glyph('interact', { text: 'Talk' })   keyGlyph('1')   padGlyph('A')   glyphMode() -> 'kbm' | 'xbox' | 'ps'
import { input, type Action, type Glyph } from '../core/input';
import { settings } from '../core/settings';
import { ui, h } from './ui';
import { icon } from './icons';
import { Pix, pack, R } from './pixel';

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
const KEY_ARROW: Record<string, string> = { '↑': 'arrowU', '↓': 'arrowD', '←': 'arrowL', '→': 'arrowR' };

function renderInto(el: HTMLElement, g: Glyph, text?: string) {
  el.replaceChildren();
  const big = el.classList.contains('l'); const sc = big ? 3 : 2;
  if (g.kind === 'key') {
    const kc = h('span', 'kc', el); const lab = KEY_LABEL[g.label] || g.label;
    if (KEY_ARROW[lab]) kc.appendChild(icon(KEY_ARROW[lab], big ? 32 : 16));
    else { kc.textContent = lab; if (lab.length > 2) kc.classList.add('wide'); }
  } else {
    const p = g.kind === 'mouse' ? mouseArt(g.label) : padArt(g.label, g.style || 'xbox');
    const c = document.createElement('canvas'); c.width = p.w; c.height = p.h; c.getContext('2d')!.drawImage(p.c, 0, 0);
    c.style.width = p.w * sc + 'px'; c.style.height = p.h * sc + 'px'; c.className = 'gl-art';
    el.appendChild(c);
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

// ---------------------------------------------------------------- pixel art
const FONT3: Record<string, string[]> = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'], B: ['##.', '#.#', '##.', '#.#', '##.'], L: ['#..', '#..', '#..', '#..', '###'], R: ['##.', '#.#', '##.', '#.#', '#.#'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'], S: ['.##', '#..', '.#.', '..#', '##.'], M: ['#.#', '###', '###', '#.#', '#.#'], X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'], '1': ['.#.', '##.', '.#.', '.#.', '###'], '2': ['##.', '..#', '.#.', '#..', '###'], '3': ['##.', '..#', '.#.', '..#', '##.'],
};
const FONT5: Record<string, string[]> = {
  A: ['.###.', '#...#', '#####', '#...#', '#...#'], B: ['####.', '#...#', '####.', '#...#', '####.'],
  X: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], Y: ['#...#', '.#.#.', '..#..', '..#..', '..#..'],
};
function text3(p: Pix, s: string, cx: number, y: number, c: number, sh?: number) {
  const w = s.length * 4 - 1; let x = Math.round(cx - w / 2);
  for (const ch of s) { const g = FONT3[ch]; if (g) g.forEach((r, j) => [...r].forEach((v, i) => { if (v === '#') { if (sh) p.set(x + i, y + j + 1, sh); p.set(x + i, y + j, c); } })); x += 4; }
}
const INK = pack('#140a06');
const XBOX: Record<string, [string, string, string]> = { A: ['#2a6a1a', '#5cb83c', '#a8ec80'], B: ['#7a1810', '#d8402c', '#ff9a80'], X: ['#103a7a', '#2c78d8', '#90c4ff'], Y: ['#6a4a06', '#e8b820', '#fff09a'] };
const PSC: Record<string, string> = { '✕': '#8ab4f8', '○': '#f07878', '□': '#e890d8', '△': '#50d0b0' };
const BODY = [pack('#0c0c10'), pack('#1c1c24'), pack('#2c2c36'), pack('#40404c'), pack('#5a5a68'), pack('#80808e')];
const artCache = new Map<string, Pix>();

function disc(p: Pix, ramp3: number[]) { // 16x16 bevelled button disc
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const d = Math.hypot(x + 0.5 - 8, y + 0.5 - 8); if (d > 7.2) continue;
    const lit = (x + y) / 30; let c = ramp3[1];
    if (d > 6.2) c = x + y < 14 ? ramp3[2] : ramp3[0]; else if (lit < 0.35 && d > 4.5) c = ramp3[2];
    p.set(x, y, c);
  }
  p.outline(INK);
}
function padArt(label: string, style: 'xbox' | 'ps'): Pix {
  const key = style + label; let p = artCache.get(key); if (p) return p;
  const white = pack('#f4f0e8'), shade = pack('#9a96a0');
  if (XBOX[label] && style === 'xbox') {
    p = new Pix(16, 16); const c = XBOX[label].map(pack); disc(p, c);
    const g = FONT5[label]; g.forEach((r, j) => [...r].forEach((v, i) => { if (v === '#') { p!.set(5 + i, 6 + j, INK); p!.set(5 + i, 5 + j, white); } }));
  } else if (PSC[label]) {
    p = new Pix(16, 16); disc(p, [BODY[0], BODY[2], BODY[4]]); const c = pack(PSC[label]);
    if (label === '✕') for (let i = 0; i < 7; i++) { p.set(5 + i, 5 + i, c); p.set(11 - i, 5 + i, c); }
    else if (label === '○') for (let a = 0; a < 40; a++) { const t = (a / 40) * Math.PI * 2; p.set(Math.round(8 + Math.cos(t) * 3.4 - 0.5), Math.round(8 + Math.sin(t) * 3.4 - 0.5), c); }
    else if (label === '□') for (let i = 0; i < 6; i++) { p.set(5 + i, 5, c); p.set(5 + i, 10, c); p.set(5, 5 + i, c); p.set(10, 5 + i, c); }
    else for (let i = 0; i < 6; i++) { p.set(8 - Math.ceil(i / 2), 5 + i, c); p.set(7 + Math.ceil(i / 2), 5 + i, c); if (i === 5) for (let k = 5; k <= 10; k++) p.set(k, 10, c); }
  } else if (/^(LB|RB|L1|R1)$/.test(label)) { // bumper: a wide rounded plate, rounded on the outer side
    p = new Pix(22, 12); const left = label[0] === 'L';
    p.shape(0, 0, 22, 12, (x, y) => { const r = left ? (x < 6 ? 4 : 1) : (x > 15 ? 4 : 1); const sx = x - 11, sy = y - 6.5; const dx = Math.abs(sx) - 10 + r, dy = Math.abs(sy) - 4.5 + r; return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - r; }, BODY, { outline: INK });
    text3(p, label, 11, 4, white, INK);
  } else if (/^(LT|RT|L2|R2)$/.test(label)) { // trigger: taller, curved top
    p = new Pix(18, 16); const left = label[0] === 'L';
    p.shape(0, 0, 18, 16, (x, y) => { const cx = left ? 11 : 6; const top = Math.hypot((x - cx) * 0.7, y - 9) - 8.2; const box = Math.max(Math.abs(x - 8.5) - 7.2, Math.abs(y - 9) - 5.8); return Math.max(top, box); }, BODY, { outline: INK });
    text3(p, label, 9, 8, white, INK);
  } else if (/^(LS|RS|L3|R3)$/.test(label)) { // thumbstick seen from above
    p = new Pix(16, 16); disc(p, [BODY[1], BODY[2], BODY[4]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x + 0.5 - 8, y + 0.5 - 8); if (Math.abs(d - 4.6) < 0.6) p.set(x, y, BODY[0]); }
    text3(p, label[0], 8, 6, white, INK);
  } else if (label.startsWith('D')) { // d-pad with the pressed arm lit
    p = new Pix(16, 16); const dir = label.slice(1);
    const arm = (x: number, y: number) => (x >= 5 && x <= 10) || (y >= 5 && y <= 10);
    for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) if (arm(x, y)) p.set(x, y, (x + y) < 12 ? BODY[3] : BODY[2]);
    const lit = (x: number, y: number) => (dir === '↑' && y < 6 && x >= 5 && x <= 10) || (dir === '↓' && y > 9 && x >= 5 && x <= 10) || (dir === '←' && x < 6 && y >= 5 && y <= 10) || (dir === '→' && x > 9 && y >= 5 && y <= 10);
    for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) if (arm(x, y) && lit(x, y)) p.set(x, y, (x + y) < 12 ? R.gold[5] : R.gold[3]);
    p.outline(INK);
  } else { // View / Menu / Share / Options: small dark pill with an icon
    p = new Pix(16, 16); disc(p, [BODY[0], BODY[2], BODY[3]]);
    if (label === 'View' || label === 'Share') { for (let i = 0; i < 5; i++) { p.set(4 + i, 5, white); p.set(4 + i, 9, white); p.set(4, 5 + i, white); p.set(8, 5 + i, white); } for (let i = 0; i < 4; i++) { p.set(7 + i, 7 + 4, shade); p.set(11, 7 + i, shade); } }
    else for (let k = 0; k < 3; k++) for (let i = 0; i < 7; i++) p.set(5 + i, 5 + k * 3, white);
  }
  p.done(); artCache.set(key, p); return p;
}
function mouseArt(label: string): Pix {
  const key = 'mouse' + label; let p = artCache.get(key); if (p) return p;
  p = new Pix(12, 16); const body = [pack('#5a5048'), pack('#9a9086'), pack('#d8d0c4'), pack('#f4eee4')];
  const sd = (x: number, y: number) => { const dx = Math.abs(x + 0.5 - 6) - 4.6, dy = Math.abs(y + 0.5 - 8.5) - 6.6; const r = 4; const qx = dx + r, qy = dy + r; return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r; };
  const which = label === 'LMB' ? 0 : label === 'RMB' ? 1 : label === 'MMB' ? 2 : 3;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 12; x++) {
    if (sd(x, y) > 0) continue;
    let c = (x + y) < 8 ? body[3] : body[2]; if (sd(x, y) > -1.2 && x + y > 12) c = body[1];
    const btn = y < 7, leftHalf = x < 6;
    if (btn && ((which === 0 && leftHalf) || (which === 1 && !leftHalf))) c = (x + y) < 6 ? R.gold[5] : R.gold[4];
    if (btn && x === 6 - (which === 1 ? 0 : 0) && y > 1) c = body[0];
    if (y === 7) c = body[1];
    p.set(x, y, c);
  }
  if (which >= 2) { for (let y = 2; y < 6; y++) p.set(6, y, R.gold[5]); }
  p.outline(INK); p.done(); artCache.set(key, p); return p;
}
