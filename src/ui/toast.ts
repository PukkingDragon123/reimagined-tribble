// Toasts: slips of paper pinned to the right edge of the screen. Kinds: info, good, bad (parchment),
// gold (dark leather, gold ink, coin sound), bounty (poster paper, red stamp), codex (dark stone, violet glow).
// installToasts() makes bus 'toast' (state.toast(text, kind)) show them.
//   toast('Found 3 hardtack', 'good', { icon: 'hardtack' })   toast('+120 G', 'gold')
import { bus } from '../core/state';
import { ui, h, type SfxRole } from './ui';
import { icon } from './icons';

export type ToastKind = 'info' | 'good' | 'bad' | 'gold' | 'bounty' | 'codex';
export interface ToastOpts { sub?: string; icon?: string; ms?: number }
const ICON: Record<ToastKind, string> = { info: 'scroll', good: 'check', bad: 'skull', gold: 'gold', bounty: 'bounty', codex: 'codex' };
const SOUND: Record<ToastKind, SfxRole> = { info: 'paper', good: 'confirm', bad: 'error', gold: 'coin', bounty: 'stamp', codex: 'codex' };
const HEAD: Partial<Record<ToastKind, string>> = { bounty: 'Bounty raised', codex: 'Codex entry' };
const MAX = 5;
let stack: HTMLElement | null = null;

/** Show a toast. */
export function toast(text: string, kind: ToastKind = 'info', o: ToastOpts = {}) {
  if (!stack || !stack.isConnected) stack = h('div', 'toasts', ui.layer('toast'));
  const t = h('div', `toast ${kind}`);
  stack.prepend(t);
  h('i', 'spr spr-nail', t);
  const med = h('span', 'ts-med', t); med.appendChild(icon(o.icon || ICON[kind], 32));
  const tx = h('span', 'ts-text', t);
  if (HEAD[kind]) h('span', 'ts-head', tx, HEAD[kind]!);
  h('span', 'ts-main', tx, text);
  if (o.sub) h('span', 'ts-sub', tx, o.sub);
  if (kind === 'bounty') h('span', 'ts-stamp', t, 'WANTED');
  t.style.setProperty('--rot', ((Math.random() - 0.5) * 2.4).toFixed(2) + 'deg');
  ui.sfx(SOUND[kind], 0.7);
  const kids = [...stack.children] as HTMLElement[];
  for (const k of kids.slice(MAX)) dismiss(k);
  setTimeout(() => dismiss(t), o.ms ?? (kind === 'codex' || kind === 'bounty' ? 4200 : 3200));
  return t;
}
function dismiss(t: HTMLElement) {
  if (t.classList.contains('out')) return;
  t.classList.add('out');
  setTimeout(() => t.remove(), 450);
}

let installed = false;
/** Route bus 'toast' events (core/state.ts toast()) to toast(). */
export function installToasts() {
  if (installed) return; installed = true;
  bus.on('toast', (text: string, kind: ToastKind = 'info') => toast(String(text), kind));
}
