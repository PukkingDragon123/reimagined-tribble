// DECK VIEW: the collection laid out on a dark baize in the overlay. Browse with the pointer / wheel, arrows / WASD,
// D-pad / left stick; click, Enter or A turns the focused card over to read its rules and flavour (the parchment
// back), again to turn it face up; Esc / B closes (a turned card first turns back). Live art runs only for the cards
// on screen.
//   const v = deckView({ ids, title: 'Your deck', onClose }); per frame v.update(realDt); v.dispose()
import * as THREE from 'three';
import { engine } from '../core/engine';
import { input } from '../core/input';
import { audio } from '../core/audio';
import { SKILLS } from '../data/skills';
import { ui } from '../ui/ui';
import { overlay } from './overlay';
import { cardMesh, type Card } from './card';
import { preloadTypes } from './assets';
import type { DeckView, DeckViewOpts } from './types';

interface Item { card: Card; i: number; flip: number; vflip: number; turned: boolean; hover: number; x: number; y: number }

class Deck implements DeckView {
  open = true;
  private items: Item[] = [];
  private o: DeckViewOpts;
  private focus = 0; private scroll = 0; private scrollT = 0; private t = 0;
  private cols = 5; private S = 160; private gapX = 1; private gapY = 1;
  private baize: THREE.Mesh; private dom: HTMLElement;
  private ray = new THREE.Raycaster(); private ndc = new THREE.Vector2(); private hovered = -1; private latch = 0;

  constructor(o: DeckViewOpts) {
    this.o = o;
    overlay.retain();
    const ids = (o.ids ?? Object.keys(SKILLS)).filter((id) => SKILLS[id]);
    // the baize: a soft vignette darkening the world behind the cards
    const bm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false,
      uniforms: { uA: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.999, 1.0); }',
      fragmentShader: 'uniform float uA; varying vec2 vUv; void main(){ vec2 q = vUv - 0.5; float v = 0.55 + 0.35 * smoothstep(0.2, 0.75, length(q)); float a = v * uA; gl_FragColor = vec4(vec3(0.012, 0.016, 0.014) * a, a); }',
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    this.baize = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bm); this.baize.frustumCulled = false; this.baize.renderOrder = -100; overlay.scene.add(this.baize);
    this.dom = document.createElement('div');
    this.dom.style.cssText = 'position:absolute;left:0;right:0;top:28px;text-align:center;pointer-events:none;font-family:var(--font-title);font-size:48px;color:#f1e2bf;text-shadow:0 3px 0 #2a1a0c,0 6px 18px rgba(0,0,0,.6);letter-spacing:1px;';
    this.dom.textContent = o.title ?? 'The Deck';
    (o.parent ?? ui.layer('hud')).appendChild(this.dom);
    preloadTypes().catch(() => {});
    ids.forEach((id, i) => {
      const c = cardMesh(id, { live: true }); overlay.scene.add(c.root);
      this.items.push({ card: c, i, flip: 0, vflip: 0, turned: false, hover: 0, x: 0, y: 0 });
    });
    this.sfx('card_shuffle', 0.6);
  }

  update(dtIn: number) {
    if (!this.open) return;
    const dt = Math.min(0.1, dtIn); this.t += dt;
    const W = overlay.width || engine.width, H = overlay.height || engine.height;
    this.cols = Math.max(3, Math.min(7, Math.floor(W / 260)));
    this.S = Math.min(200, (W * 0.84) / this.cols / 1.14);
    this.gapX = this.S * 1.14; this.gapY = this.S * 1.4 * 1.12;
    const rows = Math.ceil(this.items.length / this.cols), top = H / 2 - 120 - this.S * 0.7;
    this.input(rows, top, H);
    this.scroll += (this.scrollT - this.scroll) * Math.min(1, dt * 10);
    (this.baize.material as THREE.ShaderMaterial).uniforms.uA.value = Math.min(1, this.t * 4);
    for (const it of this.items) {
      const col = it.i % this.cols, row = Math.floor(it.i / this.cols), c = it.card;
      const x = (col - (this.cols - 1) / 2) * this.gapX, y = top - row * this.gapY + this.scroll;
      const hot = it.i === this.focus || it.i === this.hovered;
      it.hover += ((hot ? 1 : 0) - it.hover) * Math.min(1, dt * 12);
      // flip: a spring toward 0 / pi
      const tf = it.turned ? Math.PI : 0; for (let k = 0, n = Math.ceil(dt * 90); k < n; k++) { const h = dt / n; it.vflip += ((tf - it.flip) * 180 - it.vflip * 20) * h; it.flip += it.vflip * h; }
      c.root.position.set(x, y + it.hover * 10, it.hover * 40 + (it.turned ? 30 : 0));
      c.root.scale.setScalar(this.S * (1 + it.hover * 0.06));
      c.tilt.rotation.set(-0.06 + Math.sin(this.t * 0.8 + it.i) * 0.02, it.flip + Math.sin(this.t * 0.6 + it.i * 1.3) * 0.03, 0);
      c.hover = it.hover;
      const on = y > -H / 2 - this.S && y < H / 2 + this.S;
      c.root.visible = on; if (c.live) c.live.visible = on && Math.abs(it.flip) < 1.6;
      c.update(dt);
    }
  }

  private input(rows: number, top: number, H: number) {
    const n = this.items.length; if (!n) return;
    // pointer
    this.hovered = -1;
    if (input.device !== 'pad' || input.padCursor) {
      this.ndc.set(input.mouse.ndcX, input.mouse.ndcY); this.ray.setFromCamera(this.ndc, overlay.camera);
      let best = Infinity; for (const it of this.items) { if (!it.card.root.visible) continue; const d = it.card.hit(this.ray.ray); if (d >= 0 && d < best) { best = d; this.hovered = it.i; } }
      if (this.hovered >= 0 && this.hovered !== this.focus && (input.mouse.dx || input.mouse.dy)) { this.focus = this.hovered; this.sfx('card_hover', 0.5); }
    }
    // moves
    const ax = input.axis2('move'); let dx = 0, dy = 0;
    if (input.pressed('left')) dx = -1; else if (input.pressed('right')) dx = 1;
    if (input.pressed('up')) dy = -1; else if (input.pressed('down')) dy = 1;
    if (!dx && !dy && this.latch === 0) { if (Math.abs(ax.x) > 0.6) dx = Math.sign(ax.x); else if (Math.abs(ax.y) > 0.6) dy = -Math.sign(ax.y); }
    this.latch = Math.abs(ax.x) > 0.6 || Math.abs(ax.y) > 0.6 ? 1 : 0;
    if (dx || dy) { const f = Math.max(0, Math.min(n - 1, this.focus + dx + dy * this.cols)); if (f !== this.focus) { this.focus = f; this.sfx('card_hover', 0.5); } }
    // keep the focused row in view; the wheel scrolls freely
    const fr = Math.floor(this.focus / this.cols), fy = top - fr * this.gapY + this.scrollT;
    if (dx || dy) { if (fy < -H / 2 + this.S) this.scrollT += -H / 2 + this.S - fy; if (fy > H / 2 - this.S * 1.1) this.scrollT -= fy - (H / 2 - this.S * 1.1); }
    if (input.mouse.wheel) this.scrollT += input.mouse.wheel * 0.6;
    this.scrollT = Math.max(0, Math.min(Math.max(0, (rows - 1) * this.gapY - (H - this.S * 2.6)), this.scrollT));
    // turn over / close
    const it = this.items[this.focus];
    if ((input.mouse.pressed[0] && this.hovered >= 0) || input.pressed('confirm')) { const t = this.items[this.hovered >= 0 && input.mouse.pressed[0] ? this.hovered : this.focus]; t.turned = !t.turned; this.sfx('card_draw', 0.7); }
    if (input.pressed('cancel') || input.mouse.pressed[2]) { if (it?.turned) { it.turned = false; this.sfx('card_draw', 0.6); } else this.close(); }
  }

  close() { if (!this.open) return; this.open = false; this.sfx('card_shuffle', 0.5); this.dispose(); this.o.onClose?.(); }
  dispose() {
    for (const it of this.items) it.card.dispose(); this.items = [];
    if (this.baize.parent) { this.baize.removeFromParent(); this.baize.geometry.dispose(); (this.baize.material as THREE.Material).dispose(); overlay.release(); }
    this.dom.remove(); this.open = false;
  }
  private sfx(id: string, vol: number) { try { audio.sfx(id, { vol }); } catch { /* */ } }
}

/** the browsable collection (overlay); update(realDt) per frame while open */
export function deckView(opts: DeckViewOpts = {}): DeckView { return new Deck(opts); }
