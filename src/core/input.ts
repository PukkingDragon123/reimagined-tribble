// Unified input: keyboard + mouse + gamepad (standard mapping) mapped to named actions.
import { settings } from './settings';

export type Action =
  | 'confirm' | 'cancel' | 'attack' | 'dodge' | 'block' | 'interact' | 'companion'
  | 'cycleNext' | 'cyclePrev' | 'selectAll' | 'wheel' | 'retreat' | 'tactical' | 'map' | 'pause'
  | 'card1' | 'card2' | 'card3' | 'card4' | 'cardFocus' | 'zoomIn' | 'zoomOut' | 'sprint'
  | 'up' | 'down' | 'left' | 'right' | 'tabL' | 'tabR' | 'codex';

// Keyboard codes per action (KeyboardEvent.code)
const KEYS: Partial<Record<Action, string[]>> = {
  confirm: ['Enter', 'NumpadEnter', 'Space'], cancel: ['Escape', 'Backspace'], attack: [], dodge: ['Space'],
  block: ['ShiftLeft', 'ShiftRight'], interact: ['KeyE'], companion: ['KeyC'], cycleNext: ['KeyE'], cyclePrev: ['KeyQ'],
  selectAll: ['Tab'], wheel: ['KeyF'], retreat: ['KeyR'], tactical: ['KeyZ'], map: ['KeyM'], pause: ['Escape'],
  card1: ['Digit1'], card2: ['Digit2'], card3: ['Digit3'], card4: ['Digit4'], cardFocus: [],
  zoomIn: ['Equal', 'NumpadAdd'], zoomOut: ['Minus', 'NumpadSubtract'], sprint: ['ShiftLeft'],
  up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'],
  tabL: ['KeyQ', 'PageUp'], tabR: ['KeyE', 'PageDown'], codex: ['KeyK'],
};
// Gamepad buttons per action (standard mapping)
const PAD: Partial<Record<Action, number[]>> = {
  confirm: [0], cancel: [1], attack: [0], dodge: [1], block: [4], interact: [2], companion: [3],
  cycleNext: [5], cyclePrev: [], selectAll: [], wheel: [6], retreat: [8], tactical: [11], map: [8], pause: [9],
  card1: [14], card2: [12], card3: [15], card4: [13], cardFocus: [7], zoomIn: [], zoomOut: [], sprint: [10],
  up: [12], down: [13], left: [14], right: [15], tabL: [4], tabR: [5], codex: [],
};
const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'D↑', 'D↓', 'D←', 'D→'];
const PS_NAMES = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', 'D↑', 'D↓', 'D←', 'D→'];
const KEY_NAMES: Record<string, string> = { Space: 'Space', Escape: 'Esc', Enter: 'Enter', ShiftLeft: 'Shift', ShiftRight: 'Shift', Tab: 'Tab', Backspace: 'Bksp', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: 'PgUp', PageDown: 'PgDn' };

export interface Glyph { kind: 'key' | 'mouse' | 'pad'; label: string; style?: 'xbox' | 'ps' }

class Input {
  device: 'kbm' | 'pad' = 'kbm';
  private keys = new Set<string>();
  private keysPressed = new Set<string>();
  private keysReleased = new Set<string>();
  private pad: Gamepad | null = null;
  private padPrev: boolean[] = [];
  private padNow: boolean[] = [];
  private holdTime = new Map<Action, number>();
  private prevActive = new Set<Action>();
  private active = new Set<Action>();
  padStyle: 'xbox' | 'ps' = 'xbox';
  /** When true (combat), the right stick drives a virtual cursor; otherwise RS is free for cameras. */
  padCursor = false;
  mouse = { x: innerWidth / 2, y: innerHeight / 2, ndcX: 0, ndcY: 0, dx: 0, dy: 0, wheel: 0, down: [false, false, false], pressed: [false, false, false], released: [false, false, false], overUI: false };
  /** Suppress game actions (e.g. while typing in a text field). */
  get typing() { const a = document.activeElement as HTMLElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'); }

  init() {
    addEventListener('keydown', (e) => {
      if (this.typing) return;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'Backspace'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.keysPressed.add(e.code);
      this.keys.add(e.code); this.device = 'kbm';
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.keysReleased.add(e.code); });
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousemove', (e) => {
      this.mouse.dx += e.movementX; this.mouse.dy += e.movementY;
      this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.device = 'kbm';
      this.mouse.overUI = !!(e.target as HTMLElement)?.closest?.('.ui-block');
    });
    addEventListener('mousedown', (e) => { if (e.button < 3) { this.mouse.down[e.button] = true; this.mouse.pressed[e.button] = true; } this.device = 'kbm'; });
    addEventListener('mouseup', (e) => { if (e.button < 3) { this.mouse.down[e.button] = false; this.mouse.released[e.button] = true; } });
    addEventListener('wheel', (e) => { this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Called once per frame before game update. */
  update(realDt: number) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.pad = null;
    for (const p of pads) if (p && p.connected) { this.pad = p; break; }
    this.padPrev = this.padNow;
    this.padNow = this.pad ? this.pad.buttons.map((b) => b.pressed || b.value > 0.5) : [];
    if (this.pad) {
      if (this.padNow.some((b, i) => b && !this.padPrev[i]) || Math.hypot(this.pad.axes[0] || 0, this.pad.axes[1] || 0) > 0.4) this.device = 'pad';
      this.padStyle = /054c|playstation|dualsense|dualshock/i.test(this.pad.id) ? 'ps' : 'xbox';
      if (this.padCursor) {
        const [rx, ry] = this.stick(2, 3);
        const sp = 900 * realDt;
        this.mouse.x = Math.min(innerWidth, Math.max(0, this.mouse.x + rx * sp));
        this.mouse.y = Math.min(innerHeight, Math.max(0, this.mouse.y + ry * sp));
      }
    }
    this.mouse.ndcX = (this.mouse.x / innerWidth) * 2 - 1;
    this.mouse.ndcY = -(this.mouse.y / innerHeight) * 2 + 1;
    this.prevActive = this.active;
    this.active = new Set();
    for (const a of Object.keys(KEYS) as Action[]) {
      if (this.rawDown(a)) { this.active.add(a); this.holdTime.set(a, (this.holdTime.get(a) || 0) + realDt); } else this.holdTime.delete(a);
    }
  }
  /** Called once per frame after game update. */
  endFrame() {
    this.keysPressed.clear(); this.keysReleased.clear();
    this.mouse.pressed = [false, false, false]; this.mouse.released = [false, false, false];
    this.mouse.wheel = 0; this.mouse.dx = 0; this.mouse.dy = 0;
  }

  private rawDown(a: Action) {
    if (!this.typing) for (const k of KEYS[a] || []) if (this.keys.has(k)) return true;
    for (const b of PAD[a] || []) if (this.padNow[b]) return true;
    if (this.pad && (a === 'up' || a === 'down' || a === 'left' || a === 'right')) {
      const [x, y] = this.stick(0, 1);
      if (a === 'up' && y < -0.6) return true; if (a === 'down' && y > 0.6) return true;
      if (a === 'left' && x < -0.6) return true; if (a === 'right' && x > 0.6) return true;
    }
    return false;
  }
  down(a: Action) { return this.active.has(a); }
  pressed(a: Action) { return this.active.has(a) && !this.prevActive.has(a); }
  released(a: Action) { return !this.active.has(a) && this.prevActive.has(a); }
  /** Seconds the action has been held (0 if up). */
  held(a: Action) { return this.holdTime.get(a) || 0; }
  /** Was this exact key pressed this frame (for text-ish shortcuts). */
  key(code: string) { return this.keysPressed.has(code); }

  private stick(ax: number, ay: number): [number, number] {
    if (!this.pad) return [0, 0];
    let x = this.pad.axes[ax] || 0, y = this.pad.axes[ay] || 0;
    const m = Math.hypot(x, y), dz = 0.18;
    if (m < dz) return [0, 0];
    const s = (m - dz) / (1 - dz) / m; x *= s; y *= s;
    return [x, y];
  }
  /** move: WASD/arrows/LS. look: RS (pad only). Returns {x,y} with y = forward(-1 up on screen). */
  axis2(which: 'move' | 'look') {
    if (which === 'look') { const [x, y] = this.stick(2, 3); return { x, y }; }
    let x = 0, y = 0;
    if (!this.typing) {
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y += 1;
    }
    const [px, py] = this.stick(0, 1);
    x += px; y += py;
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    return { x, y };
  }
  trigger(i: 6 | 7) { return this.pad ? this.pad.buttons[i]?.value || 0 : 0; }
  rumble(strong = 0.5, weak = 0.5, ms = 120) {
    const act = (this.pad as any)?.vibrationActuator;
    if (act?.playEffect) act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
  }
  /** Prompt glyph for an action, respecting current device and settings. */
  glyph(a: Action): Glyph {
    const pref = settings.data.glyphs;
    const usePad = pref === 'auto' ? this.device === 'pad' : pref !== 'kbm';
    if (usePad) {
      const b = (PAD[a] || [])[0];
      const style = pref === 'ps' || (pref === 'auto' && this.padStyle === 'ps') ? 'ps' : 'xbox';
      if (b != null) return { kind: 'pad', label: (style === 'ps' ? PS_NAMES : PAD_NAMES)[b], style };
    }
    if (a === 'attack') return { kind: 'mouse', label: 'LMB' };
    const k = (KEYS[a] || [])[0];
    if (!k) return { kind: 'mouse', label: 'RMB' };
    return { kind: 'key', label: KEY_NAMES[k] || k.replace(/^Key|^Digit/, '') };
  }
}

export const input = new Input();
