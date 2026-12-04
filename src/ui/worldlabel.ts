// World labels: DOM tags pinned to 3D objects, projected through the active camera every frame (after the
// mode update, so they never lag). Kinds: 'prompt' ([E] Talk on a leather tag), 'name' (inked name), 'tag'
// (small parchment label). Hidden behind the camera / off screen; optional distance fade.
//   const l = worldLabel(npc, 'Talk', { kind: 'prompt', action: 'interact', offset: [0, 2.2, 0] }); l.show(near); l.remove();
import * as THREE from 'three';
import type { Action } from '../core/input';
import { engine } from '../core/engine';
import { ui, h } from './ui';
import { Prop } from './craft/stage';
import { plaque, tag } from './craft/things';
import { glyph } from './glyph';

export interface WorldLabelOpts {
  kind?: 'prompt' | 'name' | 'tag';
  /** prompt glyph action (default 'interact' for prompts) */
  action?: Action;
  /** world-space offset from the object's origin (default [0, 2, 0]) */
  offset?: [number, number, number];
  /** fade out between maxDist * 0.8 and maxDist (world units from the camera) */
  maxDist?: number;
  /** text colour (names) */
  color?: string;
  /** camera override (default: engine.camera) */
  camera?: THREE.Camera;
  /** start hidden */
  hidden?: boolean;
}

const all = new Set<WorldLabel>();
const V = new THREE.Vector3(), C = new THREE.Vector3();
let ticking = false;

export class WorldLabel {
  el: HTMLElement;
  obj: THREE.Object3D;
  visible = true;
  /** camera override (else engine.camera) */
  camera: THREE.Camera | undefined;
  private off: THREE.Vector3; private o: WorldLabelOpts; private textEl: HTMLElement; private gl: HTMLElement | null = null;
  private x = -1e4; private y = -1e4; private op = -1; private onScreen = false;
  constructor(obj: THREE.Object3D, text: string, o: WorldLabelOpts = {}) {
    this.obj = obj; this.o = o; this.camera = o.camera; const k = o.kind || 'prompt';
    this.off = new THREE.Vector3(...(o.offset || [0, 2, 0]));
    this.el = h('div', 'wlabel ' + k, ui.layer('world'));
    const inner = h('div', 'wl-in', this.el);
    if (k === 'prompt') { this.gl = glyph(o.action || 'interact'); inner.appendChild(this.gl); }
    this.textEl = h('span', 'wl-text', inner, text);
    if (k !== 'name') new Prop(inner, k === 'tag' ? tag('manila', { seed: 17 }) : plaque('black', { seed: 19 }), k === 'tag' ? { hover: false, hang: 10, hangX: (w) => -w / 2 + 18, pad: { t: 14, r: 8, b: 10, l: 8 }, shadow: { x: 2, y: 4, blur: 3, a: 0.45 } } : { hover: false, pad: { t: 6, r: 8, b: 10, l: 6 }, shadow: { x: 2, y: 4, blur: 3, a: 0.45 } });
    if (o.color) this.textEl.style.color = o.color;
    if (o.hidden) this.show(false);
    all.add(this);
    if (!ticking) { ticking = true; ui.onTick(tickAll); }
  }
  set(text: string) { if (this.textEl.textContent !== text) this.textEl.textContent = text; return this; }
  setAction(a: Action) { if (this.gl) { const g = glyph(a); this.gl.replaceWith(g); this.gl = g; } return this; }
  show(on: boolean) { if (on === this.visible) return this; this.visible = on; this.el.classList.toggle('off', !on); return this; }
  remove() { all.delete(this); this.el.remove(); }
  /** project + place (called by the shared tick) */
  update(cam: THREE.Camera, W: number, H: number) {
    if (!this.obj.parent && !(this.obj as THREE.Scene).isScene) { this.place(false); return; }
    this.obj.updateWorldMatrix(true, false);
    V.copy(this.off).applyMatrix4(this.obj.matrixWorld);
    let fade = 1;
    if (this.o.maxDist) { C.setFromMatrixPosition(cam.matrixWorld); const d = C.distanceTo(V); fade = Math.max(0, Math.min(1, (this.o.maxDist - d) / (this.o.maxDist * 0.2))); }
    V.project(cam);
    const inView = V.z < 1 && V.z > -1 && Math.abs(V.x) < 1.15 && Math.abs(V.y) < 1.15 && fade > 0;
    if (!inView) { this.place(false); return; }
    const x = Math.round(((V.x + 1) / 2) * W), y = Math.round(((1 - V.y) / 2) * H);
    if (x !== this.x || y !== this.y) { this.x = x; this.y = y; this.el.style.transform = `translate3d(${x}px, ${y}px, 0)`; }
    if (Math.abs(fade - this.op) > 0.02) { this.op = fade; this.el.style.opacity = fade.toFixed(2); }
    this.place(true);
  }
  private place(on: boolean) { if (on !== this.onScreen) { this.onScreen = on; this.el.classList.toggle('gone', !on); } }
}
function tickAll() {
  if (!all.size) return;
  const W = ui.width, H = ui.height;
  const def = engine.camera; if (def) def.updateMatrixWorld();
  for (const l of all) {
    if (!l.el.isConnected) { all.delete(l); continue; }
    const cam = l.camera || def; if (!cam) continue;
    if (cam !== def) cam.updateMatrixWorld();
    l.update(cam, W, H);
  }
}
/** Pin a label to a 3D object. */
export function worldLabel(obj: THREE.Object3D, text: string, o: WorldLabelOpts = {}) { return new WorldLabel(obj, text, o); }
/** Remove every world label (mode exit). */
export function clearWorldLabels() { for (const l of [...all]) l.remove(); }
