// The land camera: the combat 3/4 camera (same class, same lens, same pitch family) so a street fight starts on
// the same framing. Adds orbiting: RMB / MMB drag (KBM), right stick X (pad), Q / R keys are left to gameplay.
import * as THREE from 'three';
import { BattleCamera } from '../combat/view/camera';
import { input } from '../core/input';
import { damp, clamp, wrapPi } from '../core/util';

export class LandCamera extends BattleCamera {
  /** target yaw (orbit input eases toward it) */
  yawT = 0;
  private drag = false; private lastX = 0;
  constructor() {
    super();
    this.pitch = 0.68; this.dist = 13.5; this.minD = 7; this.maxD = 26;
    addEventListener('mousedown', this.onDown); addEventListener('mouseup', this.onUp); addEventListener('mousemove', this.onMove);
    addEventListener('contextmenu', this.onCtx);
  }
  setYaw(y: number) { this.yaw = this.yawT = y; }
  private onCtx = (e: MouseEvent) => { if (this.active) e.preventDefault(); };
  private onDown = (e: MouseEvent) => { if (!this.active || (e.button !== 2 && e.button !== 1)) return; if ((e.target as HTMLElement)?.closest?.('.ui-block')) return; this.drag = true; this.lastX = e.clientX; };
  private onUp = (e: MouseEvent) => { if (e.button === 2 || e.button === 1) this.drag = false; };
  private onMove = (e: MouseEvent) => { if (!this.drag || !this.active) return; const dx = e.clientX - this.lastX; this.lastX = e.clientX; this.yawT -= dx * 0.0055; };
  /** input on (the mode's gameplay is live) */
  active = false;
  /** conversation / cutscene framing: pitch + distance targets (the yaw goes through yawT); null = gameplay */
  private tgt: { pitch: number; dist: number } | null = null;
  private saved: { pitch: number; dist: number; yaw: number } | null = null;
  /** frame a shot (keeps the gameplay pitch / zoom to come back to) */
  frameOn(yaw: number, pitch: number, dist: number) {
    if (!this.saved) this.saved = { pitch: this.tgt?.pitch ?? this.pitch, dist: this.tgt?.dist ?? this.dist, yaw: this.yawT };
    this.yawT = this.yaw + wrapPi(yaw - this.yaw); this.tgt = { pitch, dist };
  }
  /** back to the gameplay framing (restoreYaw: swing back to where the player had it) */
  frameOff(restoreYaw = false) {
    if (!this.saved) return;
    this.tgt = { pitch: this.saved.pitch, dist: this.saved.dist };
    if (restoreYaw) this.yawT = this.yaw + wrapPi(this.saved.yaw - this.yaw);
    this.saved = null;
  }
  get framing() { return !!this.saved; }

  /** per frame (real dt): orbit + zoom input, then the shared follow */
  tick(realDt: number, target: THREE.Vector3, allowInput: boolean) {
    if (this.tgt) {
      this.pitch = damp(this.pitch, this.tgt.pitch, 3.2, realDt); this.dist = damp(this.dist, this.tgt.dist, 3.2, realDt);
      if (!this.saved && Math.abs(this.pitch - this.tgt.pitch) < 0.003 && Math.abs(this.dist - this.tgt.dist) < 0.03) { this.pitch = this.tgt.pitch; this.dist = this.tgt.dist; this.tgt = null; }
    }
    if (allowInput && !this.saved) {
      const look = input.axis2('look');
      if (Math.abs(look.x) > 0.05) this.yawT -= look.x * realDt * 2.1;
      if (input.mouse.wheel && !input.mouse.overUI) this.zoom(input.mouse.wheel > 0 ? 1 : -1);
      if (Math.abs(look.y) > 0.35) this.dist = clamp(this.dist * Math.pow(1.6, look.y * realDt), this.minD, this.maxD);
    } else this.drag = false;
    this.yaw = damp(this.yaw, this.yawT, 9, realDt);
    this.update(realDt, target);
  }
  /** camera-relative move vector from the move axis (x right, y down-screen) */
  moveDir(ax: number, ay: number, out: THREE.Vector3) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    // forward on screen = from the camera toward the focus = (-sin, -cos); right = (cos, -sin)
    out.set(c * ax - s * -ay, 0, -s * ax - c * -ay);
    return out;
  }
  dispose() {
    removeEventListener('mousedown', this.onDown); removeEventListener('mouseup', this.onUp); removeEventListener('mousemove', this.onMove);
    removeEventListener('contextmenu', this.onCtx);
  }
}
