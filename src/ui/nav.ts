// FocusNav: keyboard + gamepad focus navigation for every menu (port of the owner's L src/ui/menus/nav.ts).
// Every open screen pushes a FocusNav; only the top one listens. Arrows / WASD / d-pad / left stick move the
// focus spatially, Enter / Space / pad A activate, Esc / Backspace / pad B go back, Q / E / PgUp / PgDn /
// LB / RB switch tabs, pad Start calls onMenu. Keys a (non-passive) FocusNav handles never reach the game
// (capture + stopPropagation), and `uiBlocked()` tells gameplay to ignore input while a menu is up and for a
// moment after it closes (until the pad's buttons are released), so closing a menu never fires an attack.
import { ui } from './ui';

export interface NavOpts {
  onBack?: () => void;
  onTab?: (dir: -1 | 1) => void;
  /** pad Start / Menu button */
  onMenu?: () => void;
  /** focus the first control (or this element) when pushed */
  autofocus?: boolean | HTMLElement;
  /** let printable keys through to the game (only arrows / Enter / Esc are handled); does not block gameplay */
  passive?: boolean;
  /** arrow keys / d-pad go here first; return true to consume (e.g. sliders, steppers) */
  onArrow?: (dx: number, dy: number) => boolean;
  /** any other key first; return true to consume (dialogue number keys, text fields) */
  onKey?: (e: KeyboardEvent) => boolean;
  /** pad face buttons X (2) / Y (3) */
  onX?: () => void;
  onY?: () => void;
  /** wrap vertical moves through the list order when nothing lies further that way (default true) */
  wrap?: boolean;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])';
const stack: FocusNav[] = [];
let guardUntil = 0, padGuard = false;

export class FocusNav {
  root: HTMLElement;
  opts: NavOpts;
  private alive = true;
  constructor(root: HTMLElement, opts: NavOpts = {}) {
    this.root = root; this.opts = opts;
    stack.push(this);
    ensureListeners(); seedPad();
    if (opts.autofocus) requestAnimationFrame(() => {
      if (!this.alive) return;
      const el = opts.autofocus instanceof HTMLElement ? opts.autofocus : this.items()[0];
      if (el && !root.contains(document.activeElement)) el.focus({ preventScroll: true });
    });
  }
  destroy() {
    if (!this.alive) return; this.alive = false;
    const i = stack.indexOf(this); if (i >= 0) stack.splice(i, 1);
    if (!this.opts.passive) { guardUntil = performance.now() + 150; padGuard = true; }
    if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    const t = top(); if (t) { const f = t.items()[0]; if (f && !t.root.contains(document.activeElement)) f.focus({ preventScroll: true }); }
  }
  get active() { return top() === this; }

  items(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => {
      if ((e as HTMLButtonElement).disabled || e.closest('[inert]') || e.dataset.navSkip != null) return false;
      return e.offsetWidth > 0 && e.offsetHeight > 0 && getComputedStyle(e).visibility !== 'hidden';
    });
  }
  /** focus a specific control */
  focus(el: HTMLElement | null | undefined, sound = true) { if (el) focusEl(el, sound); }

  /** layout box relative to the root (ignores transforms, so opening animations don't confuse it) */
  private box(el: HTMLElement) {
    let x = 0, y = 0; let e: HTMLElement | null = el;
    while (e && e !== this.root && this.root.contains(e)) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent as HTMLElement | null; }
    for (let p = el.parentElement; p && p !== this.root; p = p.parentElement) { x -= p.scrollLeft; y -= p.scrollTop; }
    const w = el.offsetWidth, h = el.offsetHeight;
    return { left: x, top: y, right: x + w, bottom: y + h, width: w, height: h };
  }
  /** spatial move: nearest control in the given direction (weighted towards the axis) */
  move(dx: number, dy: number) {
    const list = this.items(); if (!list.length) return;
    const cur = document.activeElement as HTMLElement | null;
    if (!cur || !this.root.contains(cur) || !list.includes(cur)) { focusEl(list[0]); return; }
    const a = this.box(cur); const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best: HTMLElement | null = null, bestS = Infinity;
    for (const el of list) {
      if (el === cur) continue;
      const b = this.box(el); const bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const along = dx ? (dx > 0 ? b.left - a.right + a.width * 0.5 : a.left - b.right + a.width * 0.5) : (dy > 0 ? b.top - a.bottom + a.height * 0.5 : a.top - b.bottom + a.height * 0.5);
      const dirOk = dx ? (dx > 0 ? bx > ax + 2 : bx < ax - 2) : (dy > 0 ? by > ay + 2 : by < ay - 2);
      if (!dirOk) continue;
      const overlap = dx ? Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) : Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const side = dx ? Math.abs(by - ay) : Math.abs(bx - ax);
      const s = Math.max(0, along) + side * (overlap > 0 ? 0.25 : 2.2) - overlap * 0.1;
      if (s < bestS) { bestS = s; best = el; }
    }
    if (!best) {
      if (dy && this.opts.wrap !== false) best = dy > 0 ? list[0] : list[list.length - 1]; else return;
      if (best === cur) return;
    }
    focusEl(best);
  }
}

function focusEl(el: HTMLElement, sound = true) {
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  if (sound) ui.sfx('hover', 0.5);
  el.dispatchEvent(new CustomEvent('navfocus', { bubbles: true }));
}
function top(): FocusNav | null {
  for (let i = stack.length - 1; i >= 0; i--) { const n = stack[i]; if (n.root.isConnected) return n; stack.splice(i, 1); }
  return null;
}
/** Controls (sliders, selectors) take left / right while focused: onArrow(el, fn) installs fn(dx, dy) -> consumed. */
type ArrowFn = (dx: number, dy: number) => boolean;
export function onArrow(el: HTMLElement, fn: ArrowFn) { (el as HTMLElement & { _navArrow?: ArrowFn })._navArrow = fn; }
function ctlArrow(n: FocusNav, dx: number, dy: number) {
  const a = document.activeElement as (HTMLElement & { _navArrow?: ArrowFn }) | null;
  return !!a && n.root.contains(a) && !!a._navArrow && a._navArrow(dx, dy);
}
/** The top FocusNav (if any). */
export function topNav() { return top(); }
/** True while a blocking menu/dialogue owns the input, and briefly after it closes. Gameplay: `if (uiBlocked()) skip input`. */
export function uiBlocked(): boolean {
  const n = top(); if (n && !n.opts.passive) return true;
  if (performance.now() < guardUntil) return true;
  if (padGuard) { if (anyPadButton()) return true; padGuard = false; }
  return false;
}
function anyPadButton() { try { for (const p of navigator.getGamepads?.() || []) if (p && p.buttons.some((b) => b.pressed)) return true; } catch { /* */ } return false; }
/** Mark keyboard/pad navigation (shows focus rings) vs pointer (hides them). */
export function setKbdNav(on: boolean) { document.documentElement.classList.toggle('nav-kbd', on); }

let hooked = false;
function ensureListeners() {
  if (hooked) return; hooked = true;
  addEventListener('keydown', onKey, { capture: true });
  addEventListener('pointermove', onPointer, { capture: true, passive: true });
  addEventListener('gamepadconnected', () => startPad());
  try { if ([...(navigator.getGamepads?.() || [])].some(Boolean)) startPad(); } catch { /* no gamepad api */ }
}
let lastPX = -1, lastPY = -1;
function onPointer(e: PointerEvent) {
  if (Math.abs(e.clientX - lastPX) + Math.abs(e.clientY - lastPY) < 3) return;
  lastPX = e.clientX; lastPY = e.clientY;
  setKbdNav(false);
  // hover = focus: the keyboard continues from wherever the mouse is
  const n = top(); if (!n) return;
  const t = (e.target as HTMLElement)?.closest?.(FOCUSABLE) as HTMLElement | null;
  if (t && n.root.contains(t) && document.activeElement !== t && !(t as HTMLButtonElement).disabled && t.tagName !== 'INPUT') t.focus({ preventScroll: true });
}

/** a screen that wants the very next key itself (key rebinding): menus stay out of it */
let hold: ((e: KeyboardEvent) => void) | null = null;
export function navHoldKeys(fn: ((e: KeyboardEvent) => void) | null) { hold = fn; ensureListeners(); }

function onKey(e: KeyboardEvent) {
  if (hold) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); hold(e); return; }
  const n = top(); if (!n) return;
  const t = e.target as HTMLElement | null;
  const typing = !!t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes((t as HTMLInputElement).type)) || t.isContentEditable);
  if (n.opts.onKey?.(e)) { e.stopPropagation(); e.preventDefault(); return; }
  const k = e.key, c = e.code;
  let handled = true, nav = true;
  const arrow = (dx: number, dy: number) => { if (!n.opts.onArrow?.(dx, dy) && !ctlArrow(n, dx, dy)) n.move(dx, dy); };
  if (k === 'Escape' || (c === 'Backspace' && !typing)) {
    if (e.repeat) { /* held */ } else if (typing && k === 'Escape') (t as HTMLElement).blur(); else if (n.opts.onBack) { ui.sfx('back', 0.7); n.opts.onBack(); }
  } else if (typing && (k.startsWith('Arrow') && (k === 'ArrowLeft' || k === 'ArrowRight'))) handled = false;
  else if (k === 'ArrowUp' || (!typing && c === 'KeyW')) arrow(0, -1);
  else if (k === 'ArrowDown' || (!typing && c === 'KeyS')) arrow(0, 1);
  else if (k === 'ArrowLeft' || (!typing && c === 'KeyA')) arrow(-1, 0);
  else if (k === 'ArrowRight' || (!typing && c === 'KeyD')) arrow(1, 0);
  else if (!typing && (c === 'KeyQ' || c === 'PageUp') && n.opts.onTab) { n.opts.onTab(-1); ui.sfx('tab', 0.6); }
  else if (!typing && (c === 'KeyE' || c === 'PageDown') && n.opts.onTab) { n.opts.onTab(1); ui.sfx('tab', 0.6); }
  else if (k === 'Enter' && typing && t!.tagName === 'INPUT') { (t as HTMLElement).blur(); nav = false; }
  else if ((k === 'Enter' || k === ' ') && t && n.root.contains(t) && !typing) { e.preventDefault(); if (!e.repeat) t.click(); }
  else if ((k === 'Enter' || k === ' ') && !typing) { const f = n.items()[0]; if (f) focusEl(f); }
  else if (k === 'Tab' || typing) { handled = false; nav = false; }
  else { handled = !n.opts.passive; nav = false; }
  if (!handled) return;
  if (nav) setKbdNav(true);
  e.stopPropagation();
  if (k.startsWith('Arrow') || k === 'Escape' || k === 'PageUp' || k === 'PageDown' || k === ' ' || c === 'Backspace') e.preventDefault();
}

// ---------------------------------------------------------------- gamepad
let padOn = false;
const padPrev: Record<string, boolean> = {};
let repeatAt = 0;
function readPad(): Gamepad | null { try { for (const p of navigator.getGamepads?.() || []) if (p && p.connected) return p; } catch { /* */ } return null; }
/** record what is already held so a button held while a menu opens doesn't fire in it */
function seedPad() {
  const p = readPad(); if (!p) return;
  const b = (i: number) => !!p.buttons[i]?.pressed;
  const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
  Object.assign(padPrev, { up: b(12) || ay < -0.6, down: b(13) || ay > 0.6, left: b(14) || ax < -0.6, right: b(15) || ax > 0.6, a: b(0), b: b(1), x: b(2), y: b(3), lb: b(4), rb: b(5), st: b(9) });
}
function startPad() {
  if (padOn) return; padOn = true;
  const loop = () => {
    const p = readPad();
    if (!p) { padOn = false; return; }
    const n = top();
    const b = (i: number) => !!p.buttons[i]?.pressed;
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    const dir = { up: b(12) || ay < -0.6, down: b(13) || ay > 0.6, left: b(14) || ax < -0.6, right: b(15) || ax > 0.6 };
    const now = performance.now();
    const edge = (k: string, v: boolean) => { const was = padPrev[k]; padPrev[k] = v; return v && !was; };
    let any = false;
    for (const [k, v] of Object.entries(dir)) {
      const fresh = edge(k, v);
      if (n && (fresh || (v && now > repeatAt))) {
        repeatAt = now + (fresh ? 380 : 110);
        const dx = k === 'left' ? -1 : k === 'right' ? 1 : 0, dy = k === 'up' ? -1 : k === 'down' ? 1 : 0;
        if (!n.opts.onArrow?.(dx, dy) && !ctlArrow(n, dx, dy)) n.move(dx, dy); any = true;
      }
    }
    const A = edge('a', b(0)), B = edge('b', b(1)), X = edge('x', b(2)), Y = edge('y', b(3)), LB = edge('lb', b(4)), RB = edge('rb', b(5)), ST = edge('st', b(9));
    if (n) {
      if (A) { const f = document.activeElement as HTMLElement | null; if (f && n.root.contains(f)) f.click(); else { const g = n.items()[0]; if (g) focusEl(g); } any = true; }
      if (B && n.opts.onBack) { ui.sfx('back', 0.7); n.opts.onBack(); any = true; }
      if (X && n.opts.onX) { n.opts.onX(); any = true; }
      if (Y && n.opts.onY) { n.opts.onY(); any = true; }
      if (LB && n.opts.onTab) { n.opts.onTab(-1); ui.sfx('tab', 0.6); any = true; }
      if (RB && n.opts.onTab) { n.opts.onTab(1); ui.sfx('tab', 0.6); any = true; }
      if (ST && n.opts.onMenu) { n.opts.onMenu(); any = true; }
      if (any) setKbdNav(true);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
