// Mode (scene state) manager. Each Mode owns a THREE.Scene, a camera and a DOM root inside #ui.
import * as THREE from 'three';
import { engine } from './engine';
import { audio } from './audio';
import { bus } from './state';

export interface Mode {
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** Build/show. May be async (loading). params come from modes.go(). */
  enter(params?: any): void | Promise<void>;
  /** Tear down DOM, stop sounds, dispose heavy stuff. */
  exit(): void;
  /** dt = scaled game time (0 during hitstop), realDt = wall time (UI). */
  update(dt: number, realDt: number): void;
}
export type Transition = 'fade' | 'ink' | 'paper' | 'cut';
type TransitionFn = (phase: 'cover' | 'reveal', kind: Transition) => Promise<void>;

class Modes {
  private factories = new Map<string, () => Mode>();
  private cache = new Map<string, Mode>();
  current: Mode | null = null;
  currentId = '';
  busy = false;
  /** Installed by ui/transitions.ts */
  transition: TransitionFn = async () => {};

  register(id: string, factory: () => Mode) { this.factories.set(id, factory); }
  has(id: string) { return this.factories.has(id); }
  /** Switch mode. Modes are created once and re-entered (keep them re-entrant). */
  async go(id: string, params?: any, opt: { transition?: Transition; fresh?: boolean } = {}) {
    if (this.busy) return;
    const f = this.factories.get(id);
    if (!f) { console.error('[modes] unknown mode', id); return; }
    this.busy = true;
    const kind = opt.transition ?? 'fade';
    try {
      if (this.current && kind !== 'cut') await this.transition('cover', kind);
      if (this.current) { try { this.current.exit(); } catch (e) { console.error(e); } }
      audio.stopAmbience();
      let m = opt.fresh ? undefined : this.cache.get(id);
      if (!m) { m = f(); this.cache.set(id, m); }
      this.current = m; this.currentId = id;
      engine.letterbox(false);
      engine.view(m.scene, m.camera);
      await m.enter(params);
      bus.emit('mode', id);
      if (kind !== 'cut') await this.transition('reveal', kind);
    } finally { this.busy = false; }
  }
  update(dt: number, realDt: number) { this.current?.update(dt, realDt); }
}

export const modes = new Modes();
