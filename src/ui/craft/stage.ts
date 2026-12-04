// THE UI STAGE: every crafted UI object is a small lit 3D scene bound to a DOM element (the element keeps layout,
// focus, clicks and its text; the object is drawn into a canvas behind the element's content). All objects share ONE
// UI camera (a long lens looking at the screen plane from its centre: world units = CSS px, so edges show a sliver of
// their sides like one coherent tabletop) and one matte light rig (warm key from the upper left, ambient, a cool rim).
// Each object casts its real silhouette as a soft shadow on the UI behind it and is re-rendered ONLY while it moves
// (springs: hover lift, press squash, wobble; hanging things swing on a hinge like a pendulum).
//   const p = new Prop(el, (p) => { p.body.add(myMesh); }, { pad: 12, hang: 14 });   p.kick(); p.press();
import * as THREE from 'three';
import { studio, devPx } from '../studio';
import { ui } from '../ui';
import { disposeTree } from './geo';
import { stylize } from '../../gfx/style';

// ---------------------------------------------------------------- springs
export class Spring {
  x: number; v = 0; target: number; w: number; z: number;
  constructor(x = 0, w = 14, z = 0.45) { this.x = x; this.target = x; this.w = w; this.z = z; }
  update(dt: number) { const a = this.w * this.w * (this.target - this.x) - 2 * this.z * this.w * this.v; this.v += a * dt; this.x += this.v * dt; }
  kick(v: number) { this.v += v; }
  get rest() { return Math.abs(this.x - this.target) < 1e-3 && Math.abs(this.v) < 1e-3; }
  snap(x = this.target) { this.x = this.target = x; this.v = 0; }
}

// ---------------------------------------------------------------- rig + camera
const scene = new THREE.Scene();
const slot = new THREE.Group(); scene.add(slot);
const cam = new THREE.PerspectiveCamera(20, 1, 1, 10000);
const rig = (() => {
  const g = new THREE.Group();
  const amb = new THREE.AmbientLight(0xfff0e0, 1.0);
  const hemi = new THREE.HemisphereLight(0xfff4e4, 0x2a1c20, 0.3);
  const key = new THREE.DirectionalLight(0xfff1dc, 1.95); key.position.set(-0.55, 0.75, 0.62);
  const rim = new THREE.DirectionalLight(0xbcd2ff, 0.55); rim.position.set(0.8, 0.3, 0.25);
  g.add(amb, hemi, key, rim); scene.add(g); return { amb, hemi, key, rim };
})();
/** tune the UI light (e.g. a night HUD) */
export function uiLight(o: { key?: number; amb?: number; warm?: number } = {}) { rig.key.intensity = 1.95 * (o.key ?? 1); rig.amb.intensity = 1.0 * (o.amb ?? 1); }
const FOV = 20, TANH = Math.tan((FOV * Math.PI) / 360);

// ---------------------------------------------------------------- pointer (shared)
const ptr = { x: -1e4, y: -1e4, vx: 0, t: 0 };
if (typeof addEventListener === 'function') addEventListener('pointermove', (e) => { const now = performance.now(); const dt = Math.max(1, now - ptr.t); ptr.vx = ((e.clientX - ptr.x) / dt) * 1000; ptr.x = e.clientX; ptr.y = e.clientY; ptr.t = now; }, { passive: true });

// ---------------------------------------------------------------- props
export interface PropOpts {
  /** room around the element for shadow / swing / ropes, CSS px: one number or {t,r,b,l} */
  pad?: number | { t?: number; r?: number; b?: number; l?: number };
  /** hanging: the hinge sits this many CSS px above the element's top edge (null = mounted, wobbles in place) */
  hang?: number | null;
  /** hinge x offset from the element centre (CSS px), or a function of the element width */
  hangX?: number | ((w: number) => number);
  /** react to hover / focus / press (default true) */
  hover?: boolean;
  /** hover lift toward the camera (CSS px) */
  lift?: number;
  /** cast shadow: offset (CSS px) at rest and blur; false = none */
  shadow?: { x: number; y: number; blur: number; a: number } | false;
  /** element whose CSS transform mirrors the swing / press (labels, icons and glyphs move with the object) */
  mirror?: HTMLElement | null;
  /** canvas z-index inside the element (default -1: behind the element's content) */
  z?: number;
  /** pendulum angular frequency (rad/s) and damping ratio */
  swingW?: number; swingZ?: number;
  /** rebuild when the element resizes (default true) */
  track?: boolean;
}
export type Builder = (p: Prop) => void;
const ALL = new Set<WeakRef<HTMLElement>>();
const SH_DEF = { x: 4, y: 7, blur: 5, a: 0.5 };

export class Prop {
  el: HTMLElement; cv: HTMLCanvasElement; g: CanvasRenderingContext2D;
  /** placed at the element centre (screen plane) */ root = new THREE.Group();
  /** hinge (hanging) */ hinge = new THREE.Group();
  /** springs move this */ pivot = new THREE.Group();
  /** the builder fills this; rebuilt on resize */ body = new THREE.Group();
  /** parts that do not swing (the nail a sign hangs from); also rebuilt */ fixed = new THREE.Group();
  /** element size (CSS px, untransformed) */ w = 0; h = 0;
  o: PropOpts; pad = { t: 0, r: 0, b: 0, l: 0 };
  swing = new Spring(0, 5.2, 0.16); lift = new Spring(0, 16, 0.55); sq = new Spring(0, 24, 0.32); wob = new Spring(0, 12, 0.22); tx = new Spring(0, 12, 0.5);
  private springs = [this.swing, this.lift, this.sq, this.wob, this.tx];
  hovered = false; dirty = true; needBuild = true; asleep = false; offFor = 0; dead = false;
  /** per-frame hook (animated contents: liquid, coins); return true while still moving */
  onFrame: ((dt: number, p: Prop) => boolean | void) | null = null;
  /** called with world matrices up to date, right before the render (clipping planes, look-at) */
  beforeRender: ((p: Prop) => void) | null = null;
  private build: Builder; private lastMirror = '';
  constructor(el: HTMLElement, build: Builder, o: PropOpts = {}) {
    this.el = el; this.build = build; this.o = o;
    const P = o.pad ?? 10; this.pad = typeof P === 'number' ? { t: P, r: P, b: P, l: P } : { t: P.t ?? 10, r: P.r ?? 10, b: P.b ?? 10, l: P.l ?? 10 };
    if (o.hang != null) this.pad.t = Math.max(this.pad.t, o.hang + 4);
    if (o.swingW) this.swing.w = o.swingW; if (o.swingZ) this.swing.z = o.swingZ;
    this.cv = document.createElement('canvas'); this.cv.className = 'cv3d'; this.cv.setAttribute('aria-hidden', 'true');
    if (o.z != null) this.cv.style.zIndex = String(o.z);
    this.g = this.cv.getContext('2d')!;
    el.classList.add('craft'); el.prepend(this.cv); (el as any).__prop = this;
    this.root.add(this.hinge, this.fixed); this.hinge.add(this.pivot); this.pivot.add(this.body);
    if (o.hover !== false) {
      el.addEventListener('pointerenter', () => { this.hover(true); this.brush(); });
      el.addEventListener('pointerleave', () => this.hover(false));
      el.addEventListener('pointerdown', () => this.press());
      el.addEventListener('focus', () => this.hover(true)); el.addEventListener('blur', () => this.hover(false));
    }
    if (o.track !== false) RO?.observe(el);
    ALL.add(new WeakRef(el)); ensureTick();
  }
  /** mark for a re-render (content changed) */
  invalidate() { this.dirty = true; }
  /** rebuild the object (size / look changed) */
  rebuild() { this.needBuild = true; this.dirty = true; }
  hover(on: boolean) {
    if (on === this.hovered) return; this.hovered = on; this.lift.target = on ? this.o.lift ?? 5 : 0;
    if (on && this.o.hang == null) this.wob.kick((Math.random() < 0.5 ? -1 : 1) * 1.6);
    this.dirty = true;
  }
  /** pointer brushing past pushes a hanging object */
  brush() { if (this.o.hang == null) return; const v = Math.max(-1, Math.min(1, ptr.vx / 1600)); this.swing.kick(-v * 1.1); }
  press(k = 1) { this.sq.kick(-k * 26); if (this.o.hang != null) this.swing.kick((Math.random() - 0.5) * 0.5 * k); else this.wob.kick((Math.random() - 0.5) * 3 * k); this.dirty = true; }
  /** knock it (a hit, an arrival) */
  kick(k = 1) { if (this.o.hang != null) this.swing.kick((Math.random() < 0.5 ? -1 : 1) * 0.9 * k); else this.wob.kick((Math.random() < 0.5 ? -1 : 1) * 4 * k); this.dirty = true; }
  destroy() { this.dead = true; this.sleep(); this.cv.remove(); RO?.unobserve(this.el); delete (this.el as any).__prop; this.el.classList.remove('craft'); }
  /** free GPU resources (rebuilt when it shows again) */
  sleep() { if (this.asleep) return; this.asleep = true; this.clear(); this.needBuild = true; }
  private clear() { disposeTree(this.body); this.body.clear(); disposeTree(this.fixed); this.fixed.clear(); }
  /** hinge x offset from the element centre (CSS px) */
  get hx() { const v = this.o.hangX; return typeof v === 'function' ? v(this.w) : v ?? 0; }

  // ------------------------------------------------------------ per frame
  step(dt: number): boolean {
    let moving = false;
    for (const s of this.springs) { if (s.rest) { if (s.x !== s.target) s.snap(); continue; } moving = true; const n = dt > 1 / 50 ? 2 : 1; for (let i = 0; i < n; i++) s.update(dt / n); }
    if (this.onFrame && this.onFrame(dt, this)) moving = true;
    return moving;
  }
  render() {
    const el = this.el; const w = el.offsetWidth, h = el.offsetHeight; if (!w || !h) return false;
    if (w !== this.w || h !== this.h) { this.w = w; this.h = h; this.needBuild = true; }
    if (this.needBuild) { this.clear(); this.asleep = false; this.needBuild = false; try { this.build(this); stylize(this.body); stylize(this.fixed); } catch (e) { console.error('[ui] craft build', e); } }
    const r = studio(); if (!r) return false;
    const P = this.pad, cw = w + P.l + P.r, ch = h + P.t + P.b, dp = devPx();
    const W = Math.max(2, Math.round(cw * dp)), H = Math.max(2, Math.round(ch * dp));
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; const s = this.cv.style; s.left = -P.l + 'px'; s.top = -P.t + 'px'; s.width = cw + 'px'; s.height = ch + 'px'; }
    // where the element sits on the screen (CSS px of the UI, untransformed size around its on-screen centre)
    const z = ui.zoom || 1; const rc = el.getBoundingClientRect(); const SW = innerWidth / z, SH = innerHeight / z;
    const cx = (rc.left + rc.width / 2) / z, cy = (rc.top + rc.height / 2) / z;
    // pose: hinge above the top edge for hanging things, otherwise the centre
    const hang = this.o.hang;
    if (hang != null) { const hx = this.hx; this.hinge.position.set(hx, h / 2 + hang, 0); this.pivot.position.set(-hx, -(h / 2 + hang), this.lift.x); this.hinge.rotation.z = this.swing.x; }
    else { this.hinge.position.set(0, 0, 0); this.pivot.position.set(this.tx.x, 0, this.lift.x); this.hinge.rotation.z = this.wob.x * 0.012; }
    const sq = this.sq.x * 0.01; this.pivot.scale.set(1 - sq * 0.25, 1 - sq * 0.25, Math.max(0.2, 1 + sq * 3));
    this.root.position.set(cx, -cy, 0);
    const D = SH / 2 / TANH; cam.aspect = SW / SH; cam.position.set(SW / 2, -SH / 2, D); cam.near = Math.max(1, D - 800); cam.far = D + 800;
    cam.setViewOffset(SW, SH, cx - w / 2 - P.l, cy - h / 2 - P.t, cw, ch); cam.updateMatrixWorld(true);
    slot.add(this.root); if (this.beforeRender) { this.root.updateMatrixWorld(true); this.beforeRender(this); }
    const c = r.domElement; if (c.width < W || c.height < H) r.setSize(Math.max(c.width, W), Math.max(c.height, H), false);
    const prevLocal = r.localClippingEnabled; r.localClippingEnabled = true;
    try {
      const y0 = c.height - H; r.setRenderTarget(null); r.setViewport(0, y0, W, H); r.setScissor(0, y0, W, H); r.setScissorTest(true);
      r.setClearColor(0x000000, 0); r.clear(); r.render(scene, cam); r.setScissorTest(false);
    } finally { slot.remove(this.root); r.localClippingEnabled = prevLocal; }
    const g = this.g; g.clearRect(0, 0, W, H);
    const sh = this.o.shadow === false ? null : this.o.shadow || SH_DEF;
    if (sh) { const lf = 1 + this.lift.x * 0.12; g.shadowColor = `rgba(16,8,6,${(sh.a / Math.sqrt(lf)).toFixed(3)})`; g.shadowBlur = sh.blur * lf * dp; g.shadowOffsetX = sh.x * lf * dp; g.shadowOffsetY = sh.y * lf * dp; }
    g.drawImage(c, 0, 0, W, H, 0, 0, W, H);
    if (sh) { g.shadowColor = 'rgba(0,0,0,0)'; g.shadowBlur = 0; g.shadowOffsetX = 0; g.shadowOffsetY = 0; }
    this.mirror(cx, cy);
    return true;
  }
  /** the DOM content follows the object (rotation about the hinge, press / lift scale) */
  private mirror(_cx: number, _cy: number) {
    const m = this.o.mirror; if (!m) return;
    const hang = this.o.hang; const ang = hang != null ? this.swing.x : this.wob.x * 0.012; const s = (1 - this.sq.x * 0.0025) * (1 + this.lift.x * 0.0035);
    const ox = (hang != null ? this.w / 2 + this.hx : this.w / 2) - m.offsetLeft, oy = (hang != null ? -hang : this.h / 2) - m.offsetTop;
    const t = `translate(${this.tx.x.toFixed(2)}px,0) rotate(${ang.toFixed(4)}rad) scale(${s.toFixed(4)})|${ox.toFixed(1)}px ${oy.toFixed(1)}px`;
    if (t !== this.lastMirror) { this.lastMirror = t; const [tr, org] = t.split('|'); m.style.transformOrigin = org; m.style.transform = tr; }
  }
}

// ---------------------------------------------------------------- the loop
const RO = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((es) => { for (const e of es) { const p = (e.target as any).__prop as Prop | undefined; if (p) p.rebuild(); } }) : null;
let ticking = false;
function ensureTick() {
  if (ticking) return; ticking = true;
  addEventListener('resize', () => { for (const r of ALL) { const el = r.deref(); const p = el && ((el as any).__prop as Prop); if (p) p.dirty = true; } });
  let last = performance.now();
  // runs on rAF (independent of the game loop: menus before a mode, paused modes)
  const loop = () => {
    const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t0 = now; const budget = 14; let n = 0;
    for (const ref of ALL) {
      const el = ref.deref(); const p = el && ((el as any).__prop as Prop | undefined);
      if (!el || !p || p.dead) { ALL.delete(ref); continue; }
      if (!el.isConnected) { if ((p.offFor += dt) > 4) p.sleep(); continue; }
      p.offFor = 0; if (p.asleep) { p.asleep = false; p.rebuild(); }
      const moving = p.step(dt);
      if (!(moving || p.dirty)) continue;
      if (!moving && n >= 2 && performance.now() - t0 > budget) continue; // a big batch of new objects spreads over frames
      if (p.render()) { p.dirty = false; n++; }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
/** debug: how many props, how many waiting to render, how many moving */
export function craftStats() { let n = 0, dirty = 0, moving = 0, off = 0; for (const r of ALL) { const el = r.deref(); const p = el && ((el as any).__prop as Prop); if (!p) continue; n++; if (p.dirty) dirty++; if (!el!.isConnected) off++; if ([p.swing, p.lift, p.sq, p.wob].some((s) => !s.rest)) moving++; } return { n, dirty, moving, off }; }
(globalThis as any).__craftStats = craftStats;
/** the prop bound to an element (if any) */
export const propOf = (el: Element | null | undefined) => (el ? ((el as any).__prop as Prop | undefined) : undefined);
