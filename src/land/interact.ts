// World interactions: things the captain can use with E / pad X (talk, shop, board, dock, garden, well...).
// The nearest available one in reach (weighted toward where the captain faces) gets a single prompt tag with the
// live input glyph; pressing interact runs it (async: the mode stays "busy" until it resolves).
import * as THREE from 'three';
import { input, type Action } from '../core/input';
import { worldLabel, type WorldLabel } from '../ui';

export interface Interactable {
  id: string;
  /** where it is (island-local); a function for moving things (NPCs) */
  at: THREE.Vector3 | (() => THREE.Vector3);
  /** reach (m) */
  r: number;
  /** prompt text ('Talk', 'Browse', 'Set sail') */
  label: string | (() => string);
  /** prompt height over `at` */
  h?: number;
  action?: Action;
  /** available right now */
  when?: () => boolean;
  run: () => void | Promise<void>;
}

const _p = new THREE.Vector3();
export class Interactions {
  list: Interactable[] = [];
  current: Interactable | null = null;
  private anchor = new THREE.Object3D();
  private label: WorldLabel | null = null;
  busy = false;
  constructor(scene: THREE.Scene) { scene.add(this.anchor); }
  add(i: Interactable) { this.remove(i.id); this.list.push(i); return i; }
  remove(id: string) { const k = this.list.findIndex((x) => x.id === id); if (k >= 0) this.list.splice(k, 1); if (this.current?.id === id) this.current = null; }
  private pos(i: Interactable) { return typeof i.at === 'function' ? i.at() : i.at; }
  /** pick the best target for a captain at p facing yaw; show / hide the prompt */
  update(p: THREE.Vector3, yaw: number, enabled: boolean) {
    let best: Interactable | null = null, bestS = Infinity;
    if (enabled && !this.busy) for (const i of this.list) {
      if (i.when && !i.when()) continue;
      const q = this.pos(i); const dx = q.x - p.x, dz = q.z - p.z; const d = Math.hypot(dx, dz);
      if (d > i.r || Math.abs(q.y - p.y) > 2.6) continue;
      const ahead = d > 0.01 ? (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d : 1; // 1 = straight ahead
      const s = d * (1.35 - ahead * 0.35);
      if (s < bestS) { bestS = s; best = i; }
    }
    this.current = best;
    if (!best) { this.label?.show(false); return; }
    const q = this.pos(best); this.anchor.position.set(q.x, q.y + (best.h ?? 1.9), q.z);
    const text = typeof best.label === 'function' ? best.label() : best.label;
    if (!this.label) this.label = worldLabel(this.anchor, text, { kind: 'prompt', action: best.action ?? 'interact', offset: [0, 0, 0] });
    else this.label.set(text);
    this.label.show(true);
  }
  /** run the current one if interact was pressed; returns the promise while it runs */
  poll(): Promise<void> | null {
    const c = this.current; if (!c || this.busy) return null;
    if (!input.pressed(c.action ?? 'interact')) return null;
    return this.fire(c);
  }
  async fire(c: Interactable) {
    this.busy = true; this.label?.show(false);
    try { await c.run(); } catch (e) { console.error('[land] interact', c.id, e); }
    finally { this.busy = false; }
  }
  /** after clearWorldLabels() (combat) */
  dropLabels() { this.label = null; }
  hide() { this.label?.show(false); }
  dispose() { this.label?.remove(); this.label = null; this.anchor.removeFromParent(); this.list.length = 0; }
}
_p.set(0, 0, 0);
