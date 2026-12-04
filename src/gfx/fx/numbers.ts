// Floating damage numbers: the game's pixel font (ImpactfulBits, crisp at 13/26/39/52 px) in a DOM layer over the
// canvas, so the colours stay exact (no tone mapping) and glyphs stay on whole pixels. Each number pops (a stepped
// overshoot: two frames a size up), arcs up and to one side following its anchor in the world, then blinks out.
// Two-tone anime fill (light top, saturated bottom) over a hard ink outline + drop shadow. Pooled; no per-frame
// allocations after warm-up.
import * as THREE from 'three';
import { engine } from '../../core/engine';
import { settings } from '../../core/settings';

export type DamageKind = 'dmg' | 'crit' | 'heal' | 'gold' | 'block' | 'miss';
interface Style { top: string; bot: string; ink: string; px: number; life: number; rise: number; side: number; text(v: number | string): string }
const STYLES: Record<DamageKind, Style> = {
  dmg: { top: '#fffaf0', bot: '#ffd27a', ink: '#1a0c08', px: 26, life: 1.05, rise: 54, side: 34, text: (v) => String(v) },
  crit: { top: '#fff7a0', bot: '#ff5a24', ink: '#2a0604', px: 39, life: 1.35, rise: 74, side: 40, text: (v) => `${v}!` },
  heal: { top: '#e6ffd8', bot: '#4cd664', ink: '#062610', px: 26, life: 1.2, rise: 62, side: 16, text: (v) => `+${v}` },
  gold: { top: '#fff6c4', bot: '#f0b020', ink: '#2e1a02', px: 26, life: 1.3, rise: 58, side: 18, text: (v) => `+${v}G` },
  block: { top: '#f0f8ff', bot: '#7cb4f0', ink: '#0a1830', px: 26, life: 1.0, rise: 40, side: 22, text: (v) => (v === '' || v === 0 ? 'BLOCK' : `${v}`) },
  miss: { top: '#f2ece4', bot: '#a49a90', ink: '#1a1612', px: 26, life: 0.95, rise: 40, side: 26, text: () => 'MISS' },
};

interface Num { el: HTMLDivElement; fill: HTMLSpanElement; back: HTMLSpanElement; pos: THREE.Vector3; t: number; life: number; side: number; rise: number; px: number; big: boolean; alive: boolean; stack: number; style: Style }

const css = `
.fx-nums { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 6; }
.fx-num { position: absolute; left: 0; top: 0; width: 320px; margin-left: -160px; text-align: center; white-space: nowrap; will-change: transform;
  font-family: 'ImpactfulBits', 'NanoPlus', monospace; line-height: 1; letter-spacing: 0; }
.fx-num span { display: inline-block; }
.fx-num .b { position: absolute; left: 0; right: 0; top: 0; }
.fx-num .f { position: relative; color: transparent; -webkit-background-clip: text; background-clip: text; }
`;

export class Numbers {
  private layer: HTMLDivElement | null = null;
  private pool: Num[] = [];
  private live: Num[] = [];
  private _v = new THREE.Vector3();
  private rect = { x: 0, y: 0, w: 1, h: 1 };
  private lastSpawn = 0; private lastPos = new THREE.Vector3(); private stack = 0;

  private ensureLayer() {
    if (this.layer) return this.layer;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const l = document.createElement('div'); l.className = 'fx-nums'; document.body.appendChild(l);
    this.layer = l;
    return l;
  }

  spawn(pos: THREE.Vector3, value: number | string, kind: DamageKind = 'dmg', time = 0) {
    if (!settings.data.damageNumbers) return;
    const layer = this.ensureLayer();
    const S = STYLES[kind] ?? STYLES.dmg;
    let n = this.pool.pop();
    if (!n) {
      const el = document.createElement('div'); el.className = 'fx-num';
      const back = document.createElement('span'); back.className = 'b';
      const fill = document.createElement('span'); fill.className = 'f';
      el.appendChild(back); el.appendChild(fill);
      n = { el, fill, back, pos: new THREE.Vector3(), t: 0, life: 1, side: 1, rise: 50, px: 26, big: false, alive: true, stack: 0, style: S };
    }
    const txt = S.text(typeof value === 'number' ? Math.round(value) : value);
    n.fill.textContent = txt; n.back.textContent = txt;
    n.style = S;
    const o = Math.max(2, Math.round(S.px / 13)); // outline = one font pixel
    n.back.style.color = S.ink;
    n.back.style.textShadow = `${o}px 0 0 ${S.ink}, -${o}px 0 0 ${S.ink}, 0 ${o}px 0 ${S.ink}, 0 -${o}px 0 ${S.ink}, ${o}px ${o}px 0 ${S.ink}, -${o}px ${o}px 0 ${S.ink}, ${o}px -${o}px 0 ${S.ink}, -${o}px -${o}px 0 ${S.ink}, 0 ${o * 2}px 0 ${S.ink}, ${o}px ${o * 2}px 0 ${S.ink}, -${o}px ${o * 2}px 0 ${S.ink}`;
    n.fill.style.backgroundImage = `linear-gradient(${S.top} 0 50%, ${S.bot} 50% 100%)`;
    n.pos.copy(pos); n.t = 0; n.life = S.life; n.rise = S.rise; n.px = S.px; n.alive = true;
    n.side = (Math.random() < 0.5 ? -1 : 1) * S.side * (0.45 + Math.random() * 0.55);
    // numbers fired at the same spot in quick succession stack upward instead of overlapping
    if (time - this.lastSpawn < 0.3 && this.lastPos.distanceToSquared(pos) < 1.5) this.stack++; else this.stack = 0;
    this.lastSpawn = time; this.lastPos.copy(pos);
    n.stack = Math.min(4, this.stack);
    n.big = true; this.setPx(n, S.px + 13);
    n.el.style.display = '';
    if (!n.el.parentNode) layer.appendChild(n.el);
    this.live.push(n);
  }

  private setPx(n: Num, px: number) { n.el.style.fontSize = px + 'px'; n.el.style.height = px + 'px'; }

  clear() { for (const n of this.live) { n.el.style.display = 'none'; this.pool.push(n); } this.live.length = 0; }

  update(dt: number, camera: THREE.Camera | null | undefined) {
    if (!this.live.length) return;
    if (!camera) { this.clear(); return; }
    const r = engine.renderer.domElement.getBoundingClientRect();
    this.rect.x = r.left; this.rect.y = r.top; this.rect.w = r.width; this.rect.h = r.height;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const n = this.live[i];
      n.t += dt;
      if (n.t >= n.life) { n.el.style.display = 'none'; this.live.splice(i, 1); this.pool.push(n); continue; }
      const v = this._v.copy(n.pos).project(camera);
      if (v.z > 1 || v.z < -1) { n.el.style.visibility = 'hidden'; continue; }
      const k = n.t / n.life;
      // pop: two 24 fps frames a size up, then the base size
      const big = n.t < 2 / 24;
      if (big !== n.big) { n.big = big; this.setPx(n, big ? n.px + 13 : n.px); }
      // the arc: up fast, ease off, a little fall at the end; drifting to one side
      const up = Math.sin(Math.min(1, k * 1.5) * Math.PI * 0.5) * n.rise - Math.max(0, k - 0.66) * n.rise * 0.6;
      const x = this.rect.x + (v.x * 0.5 + 0.5) * this.rect.w + n.side * Math.min(1, k * 1.6);
      const y = this.rect.y + (-v.y * 0.5 + 0.5) * this.rect.h - up - n.stack * (n.px + 4) - n.px;
      // blink out over the last fifth
      const vis = k < 0.8 || Math.floor(n.t * 24 / 2) % 2 === 0;
      n.el.style.visibility = vis ? 'visible' : 'hidden';
      n.el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    }
  }
}
