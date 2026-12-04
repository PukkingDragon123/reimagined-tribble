// Sea camera: third-person chase that orbits the ship (mouse / RS), lags the turns, eases back astern when left
// alone, zooms (wheel / D-pad left-right), dips for a low cinematic angle at speed, and the spyglass (RMB hold,
// Z or RS-click toggle): eye on the quarterdeck, narrow FOV, sway, slow aim.
import * as THREE from 'three';
import { input } from '../core/input';
import { clamp, damp, dampAngle, wrapPi } from '../core/util';
import type { Ocean } from '../gfx/ocean';
import type { Vessel } from './vessel';

const _t = new THREE.Vector3(), _e = new THREE.Vector3(), _l = new THREE.Vector3();

export class SeaCam {
  readonly camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.3, 7000);
  /** orbit yaw relative to the ship's heading (PI = astern), pitch (+ = above), distance (m) */
  yaw = Math.PI - 0.35; pitch = 0.2; dist = 26;
  private yawS = Math.PI - 0.35; private pitchS = 0.2; private distS = 26;
  private baseDist = 26;
  /** spyglass 0..1 */
  spy = 0; spyOn = false; spyToggle = false;
  spyYaw = 0; spyPitch = 0;
  private idle = 0;
  private headingS = 0;
  private target = new THREE.Vector3();
  /** cinematic override: look at this point from a framed angle */
  private cine: { at: THREE.Vector3; from: THREE.Vector3; t: number; dur: number; k: number } | null = null;
  /** mouse look this frame came from a locked pointer */
  sens = 1;
  aiming = false;
  enabled = true;

  /** size the framing to the ship */
  fit(v: Vessel) {
    this.baseDist = clamp(v.length * 2.1, 18, 60);
    this.dist = this.distS = this.baseDist;
    this.headingS = v.heading;
    this.target.copy(v.pos);
  }
  snap(v: Vessel) { this.headingS = v.heading; this.yawS = this.yaw; this.pitchS = this.pitch; this.distS = this.dist; this.target.copy(v.pos); }

  /** frame a point for `dur` s (anchoring, a hail); from = camera position */
  cinematic(at: THREE.Vector3, from: THREE.Vector3, dur: number) { this.cine = { at: at.clone(), from: from.clone(), t: 0, dur, k: 0 }; }
  endCinematic() { if (this.cine) this.cine.dur = Math.min(this.cine.dur, this.cine.t + 0.01); }
  get inCinematic() { return !!this.cine; }

  /** read the look input (call only when the UI does not own the input) */
  input(dt: number, realDt: number, allowMouse: boolean) {
    const look = input.axis2('look');
    const spyK = 1 - 0.8 * this.spy;
    let moved = false;
    if (allowMouse && (input.mouse.dx || input.mouse.dy)) {
      const s = 0.0024 * spyK * this.sens;
      if (this.spy > 0.5) { this.spyYaw -= input.mouse.dx * s; this.spyPitch = clamp(this.spyPitch - input.mouse.dy * s, -0.35, 0.45); }
      else { this.yaw -= input.mouse.dx * s; this.pitch = clamp(this.pitch + input.mouse.dy * s * 0.8, -0.08, 1.2); }
      moved = true;
    }
    if (look.x || look.y) {
      const s = 2.3 * spyK * realDt;
      if (this.spy > 0.5) { this.spyYaw -= look.x * s; this.spyPitch = clamp(this.spyPitch - look.y * s * 0.7, -0.35, 0.45); }
      else { this.yaw -= look.x * s; this.pitch = clamp(this.pitch + look.y * s * 0.6, -0.08, 1.2); }
      moved = true;
    }
    if (input.mouse.wheel && allowMouse) this.dist = clamp(this.dist * (1 + input.mouse.wheel * 0.11), this.baseDist * 0.5, this.baseDist * 2.8);
    if (input.down('card3')) this.dist = clamp(this.dist * (1 - realDt * 1.2), this.baseDist * 0.5, this.baseDist * 2.8);
    if (input.down('card1')) this.dist = clamp(this.dist * (1 + realDt * 1.2), this.baseDist * 0.5, this.baseDist * 2.8);
    this.idle = moved || this.aiming ? 0 : this.idle + dt;
  }

  /** world yaw the camera looks along (dir = (sin, 0, cos)) */
  get lookYaw() {
    if (this.spy > 0.5) return this.spyYaw;
    const p = this.camera.position; return Math.atan2(this.target.x - p.x, this.target.z - p.z);
  }

  update(dt: number, v: Vessel, ocean: Ocean) {
    // spyglass blend
    const wantSpy = this.spyOn || this.spyToggle;
    if (wantSpy && this.spy === 0) { this.spyYaw = this.lookYaw; this.spyPitch = -0.01; }
    this.spy = clamp(this.spy + (wantSpy ? dt * 3.2 : -dt * 4), 0, 1);
    // lazy follow: the orbit trails the ship's turns, eases back astern when idle at speed
    this.headingS = dampAngle(this.headingS, v.heading, 2.2, dt);
    if (this.idle > 3.5 && v.speed > 2.5 && !this.cine) {
      const back = Math.PI + wrapPi(this.yaw - Math.PI) * 0;
      this.yaw = dampAngle(this.yaw, back, 0.35, dt);
      this.pitch = damp(this.pitch, 0.2, 0.3, dt);
    }
    this.yawS = dampAngle(this.yawS, this.yaw, 10, dt);
    this.pitchS = damp(this.pitchS, this.pitch, 10, dt);
    // speed pulls the camera back a touch and lower: a sense of way on
    const sp = clamp(v.speed / Math.max(4, v.topSpeed), 0, 1.2);
    this.distS = damp(this.distS, this.dist * (1 + sp * 0.12), 4, dt);
    this.target.lerp(_t.copy(v.pos), 1 - Math.exp(-8 * dt));
    const ty = v.y + v.deckY + 2.2 + v.length * 0.08;
    const yaw = this.headingS + this.yawS, cp = Math.cos(this.pitchS), r = this.distS;
    const chase = _e.set(this.target.x + Math.sin(yaw) * cp * r, ty + Math.sin(this.pitchS) * r, this.target.z + Math.cos(yaw) * cp * r);
    const wy = ocean.heightAt(chase.x, chase.z) + 1.4;
    if (chase.y < wy) chase.y = wy;
    _l.set(this.target.x, ty, this.target.z);
    const cam = this.camera;
    // spyglass eye: the quarterdeck, a little to the side the glass points
    if (this.spy > 0) {
      const k = this.spy * this.spy * (3 - 2 * this.spy);
      const sh = Math.sin(v.heading), ch = Math.cos(v.heading);
      const ex = v.pos.x - sh * v.length * 0.3 + Math.sin(this.spyYaw) * 1.2, ez = v.pos.z - ch * v.length * 0.3 + Math.cos(this.spyYaw) * 1.2;
      const eye = _t.set(ex, v.y + v.deckY + 2.4, ez);
      chase.lerp(eye, k);
      const cpp = Math.cos(this.spyPitch);
      const look = _t.set(eye.x + Math.sin(this.spyYaw) * cpp * 100, eye.y + Math.sin(this.spyPitch) * 100, eye.z + Math.cos(this.spyYaw) * cpp * 100);
      _l.lerp(look, k);
      cam.fov = 52 + (10 - 52) * k;
    } else cam.fov = damp(cam.fov, 52 - sp * 2, 3, dt);
    // cinematic framing
    if (this.cine) {
      const c = this.cine; c.t += dt;
      c.k = clamp(Math.min(c.t / 1.2, (c.dur - c.t) / 1.0), 0, 1);
      const e = c.k * c.k * (3 - 2 * c.k);
      chase.lerp(c.from, e); _l.lerp(c.at, e);
      if (c.t >= c.dur) this.cine = null;
    }
    cam.position.copy(chase);
    cam.lookAt(_l);
    if (this.spy > 0.05) { // hand-held sway
      const t = performance.now() / 1000;
      cam.rotateX(Math.sin(t * 1.3) * 0.0016 * this.spy); cam.rotateY(Math.sin(t * 0.9 + 1) * 0.002 * this.spy);
    }
    cam.updateProjectionMatrix();
  }
}
