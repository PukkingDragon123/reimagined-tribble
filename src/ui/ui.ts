// UI root: named z-ordered layers inside #ui, global UI scale (CSS zoom on #ui), a per-frame tick
// that runs after the mode update (world labels, glyph refresh, typewriters), DOM + sound helpers.
//   ui.root, ui.layer('hud'), ui.clear('hud'), ui.onTick(fn), ui.zoom, ui.toLocal(x, y), ui.sfx('ui_click')
// Interactive elements carry class `ui-block` (input.ts treats the pointer over them as "over UI").
import { engine } from '../core/engine';
import { audio } from '../core/audio';
import { installTextures, setTexZoom, refreshDeviceArt } from './textures';
import { setIconZoom } from './icons';
import { setStudioZoom } from './studio';

/** Layer stacking order (low -> high). Unknown names sit between 'mode' and 'hud'. */
export const LAYERS = ['world', 'mode', 'hud', 'panel', 'dialogue', 'pause', 'modal', 'toast', 'tooltip', 'transition', 'cursor'] as const;
export type LayerName = (typeof LAYERS)[number] | (string & {});

type Tick = (realDt: number, dt: number) => void;

/** UI sound roles -> real sound ids (src/data/sounds.ts). Retune here; components only use the roles. */
export const SFX = {
  hover: 'ui_hover', click: 'ui_click', back: 'ui_back', confirm: 'ui_confirm', error: 'ui_error', tick: 'ui_tick',
  tab: 'page_turn', open: 'leather', close: 'leather', paper: 'paper_rustle', page: 'page_turn', unroll: 'scroll_open',
  pin: 'poster_pin', stamp: 'stamp', coin: 'coin', coins: 'coins_big', codex: 'stinger_discovery', ink: 'whoosh',
  blip: 'ui_tick', wheel: 'ui_tick', chest: 'chest_open', tear: 'paper_rustle', reward: 'stinger_reward', bell: 'bell', cloth: 'cloth',
} as const;
export type SfxRole = keyof typeof SFX;

class UIRoot {
  root!: HTMLElement;
  /** CSS zoom applied to #ui: 1 up to 1200p, 1.5 at 1440p, 2 at 4K. All UI CSS is authored at 1080p px. */
  zoom = 1;
  private layers = new Map<string, HTMLElement>();
  private ticks = new Set<Tick>();
  private started = false;

  init() {
    if (this.root) return this;
    const z = () => this.zoom; setTexZoom(z); setIconZoom(z); setStudioZoom(z);
    installTextures();
    this.root = (document.getElementById('ui') as HTMLElement) || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'ui' }));
    this.applyZoom();
    addEventListener('resize', () => this.applyZoom());
    // register the tick so it runs after main's input/mode update (first frame re-queues it at the end)
    const boot = engine.onUpdate(() => { boot(); engine.onUpdate((dt, rdt) => this.tick(rdt, dt)); });
    this.started = true;
    return this;
  }
  private applyZoom() {
    const h = innerHeight; const z = h < 1300 ? 1 : h < 1900 ? 1.5 : h < 2600 ? 2 : 3;
    const changed = z !== this.zoom; this.zoom = z; (this.root.style as any).zoom = z === 1 ? '' : String(z);
    document.documentElement.style.setProperty('--ui-zoom', String(z));
    if (changed) refreshDeviceArt();
  }
  /** Screen px (mouse / projected) -> px inside #ui. */
  toLocal(x: number, y: number) { return { x: x / this.zoom, y: y / this.zoom }; }
  get width() { return innerWidth / this.zoom; }
  get height() { return innerHeight / this.zoom; }

  /** Get (or create) a named full-screen layer. */
  layer(name: LayerName): HTMLElement {
    this.init();
    let l = this.layers.get(name);
    if (!l) {
      l = document.createElement('div'); l.className = 'ui-layer ui-layer-' + name; l.dataset.layer = name;
      const i = LAYERS.indexOf(name as any); l.style.zIndex = String(i >= 0 ? (i + 1) * 10 : 25);
      this.root.appendChild(l); this.layers.set(name, l);
    }
    return l;
  }
  /** Remove everything inside a layer. */
  clear(name: LayerName) { const l = this.layers.get(name); if (l) l.replaceChildren(); }
  onTick(f: Tick) { this.init(); this.ticks.add(f); return () => { this.ticks.delete(f); }; }
  private tick(realDt: number, dt: number) { for (const f of this.ticks) { try { f(realDt, dt); } catch (e) { console.error('[ui]', e); } } }
  /** UI sound: a role from SFX ('hover', 'click', 'paper'...) or any id from src/data/sounds.ts. */
  sfx(id: SfxRole | (string & {}), vol = 1, rate = 1) { try { audio.sfx((SFX as Record<string, string>)[id] || id, { vol, rate }); } catch { /* audio not ready */ } }
}
export const ui = new UIRoot();

// ---------------------------------------------------------------- DOM helpers
type Attrs = Partial<Record<string, string | number | boolean>> & { style?: Partial<CSSStyleDeclaration> | string };
/** h('div', 'cls a b', parent?, 'text' | Node[] , attrs?) */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement | null, content?: string | number | (Node | string)[] | null, attrs?: Attrs): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (content != null) { if (Array.isArray(content)) e.append(...content); else e.textContent = String(content); }
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (k === 'style') { if (typeof v === 'string') e.setAttribute('style', v); else Object.assign(e.style, v); }
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, String(v));
  }
  if (parent) parent.appendChild(e);
  return e;
}
/** Hover + click sounds on an element (pointer only; FocusNav plays the hover sound for keys/pad). */
export function sounds(el: HTMLElement, o: { hover?: string | null; click?: string | null } = {}) {
  const hv = o.hover === undefined ? 'hover' : o.hover, ck = o.click === undefined ? 'click' : o.click;
  if (hv) el.addEventListener('pointerenter', () => { if (!(el as HTMLButtonElement).disabled) ui.sfx(hv, 0.5); });
  if (ck) el.addEventListener('click', () => { if (!(el as HTMLButtonElement).disabled) ui.sfx(ck, 0.8); });
  return el;
}
/** Wait n animation frames. */
export const frames = (n = 1) => new Promise<void>((r) => { const s = () => (--n <= 0 ? r() : requestAnimationFrame(s)); requestAnimationFrame(s); });
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Replace {cap} / {ship} (and any {key} in vars) in a story string. */
export function subst(text: string, vars: Record<string, string> = {}): string {
  return text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
}
