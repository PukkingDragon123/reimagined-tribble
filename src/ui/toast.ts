// Toasts: card tags hung on twine from a nail at the right edge of the screen (src/ui/craft tag); they swing in.
// Kinds: info / good (manila, ink), bad (red-edged tag), gold (leather, gold tooling, coin sound), bounty (poster
// paper, red stamp), codex (a slate tag, chalk).
// installToasts() makes bus 'toast' (state.toast(text, kind)) show them.
//   toast('Found 3 hardtack', 'good', { icon: 'hardtack' })   toast('+120 G', 'gold')
import { bus } from '../core/state';
import { ui, h, type SfxRole } from './ui';
import { icon } from './icons';
import { Prop } from './craft/stage';
import { tag, type TagKind } from './craft/things';
const TAG: Record<ToastKind, TagKind> = { info: 'manila', good: 'manila', bad: 'red', gold: 'leather', bounty: 'poster', codex: 'slate' };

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
  const body = h('span', 'ts-body', t);
  const med = h('span', 'ts-med', body); med.appendChild(icon(o.icon || ICON[kind], 32));
  const tx = h('span', 'ts-text', body);
  if (HEAD[kind]) h('span', 'ts-head', tx, HEAD[kind]!);
  h('span', 'ts-main', tx, text);
  if (o.sub) h('span', 'ts-sub', tx, o.sub);
  if (kind === 'bounty') h('span', 'ts-stamp', body, 'WANTED');
  const pr = new Prop(t, tag(TAG[kind]), { hang: 22, hangX: (w) => -w / 2 + 18, hover: true, lift: 2, pad: { t: 26, r: 14, b: 18, l: 12 }, shadow: { x: 4, y: 8, blur: 6, a: 0.5 }, mirror: body });
  requestAnimationFrame(() => pr.swing.kick(0.9 + Math.random() * 0.4));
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
