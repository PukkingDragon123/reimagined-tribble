// Isometric 3/4 battle camera: follows the captain and the brawl, wheel zoom, Z tactical (overhead + slow-mo),
// director overrides (scripted moves), ground / unit picking.
import * as THREE from 'three';
import { damp, clamp } from '../../core/util';

const _v = new THREE.Vector3(), _r = new THREE.Raycaster(), _n = new THREE.Vector2();
export interface CamShot { pos: THREE.Vector3; look: THREE.Vector3; fov?: number; t?: number }

export class BattleCamera {
  cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.3, 3000);
  focus = new THREE.Vector3(); look = new THREE.Vector3();
  yaw = 2.55; pitch = 0.88; dist = 15.5; minD = 8; maxD = 34;
  tactical = false; tac = 0;
  /** scripted shot (director); null = gameplay camera */
  shot: CamShot | null = null; private shotK = 0; private from = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  private pos = new THREE.Vector3();

  aspect(w: number, h: number) { this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  snap(focus: THREE.Vector3) { this.focus.copy(focus); this.look.copy(focus); this.place(1); this.cam.position.copy(this.pos); this.cam.lookAt(this.look); }
  zoom(steps: number) { this.dist = clamp(this.dist * Math.pow(1.12, steps), this.minD, this.maxD); }

  /** scripted camera move (director); t = blend seconds */
  setShot(s: CamShot | null) { this.from.pos.copy(this.cam.position); this.from.look.copy(this.look); this.shot = s; this.shotK = 0; }

  private place(k: number) {
    const p = THREE.MathUtils.lerp(this.pitch, 1.38, this.tac); const d = THREE.MathUtils.lerp(this.dist, Math.max(this.dist * 1.3, 30), this.tac);
    this.pos.set(this.focus.x + Math.sin(this.yaw) * Math.cos(p) * d, this.focus.y + Math.sin(p) * d, this.focus.z + Math.cos(this.yaw) * Math.cos(p) * d);
    void k;
  }

  update(dt: number, target: THREE.Vector3) {
    this.tac = damp(this.tac, this.tactical ? 1 : 0, 6, dt);
    this.focus.x = damp(this.focus.x, target.x, 3.2, dt); this.focus.z = damp(this.focus.z, target.z, 3.2, dt); this.focus.y = damp(this.focus.y, target.y, 2, dt);
    this.place(1);
    if (this.shot) {
      this.shotK = Math.min(1, this.shotK + dt / Math.max(0.01, this.shot.t ?? 1.2)); const e = this.shotK * this.shotK * (3 - 2 * this.shotK);
      this.cam.position.lerpVectors(this.from.pos, this.shot.pos, e); this.look.lerpVectors(this.from.look, this.shot.look, e);
      if (this.shot.fov) { this.cam.fov = damp(this.cam.fov, this.shot.fov, 3, dt); this.cam.updateProjectionMatrix(); }
    } else {
      this.cam.position.x = damp(this.cam.position.x, this.pos.x, 6, dt); this.cam.position.y = damp(this.cam.position.y, this.pos.y, 6, dt); this.cam.position.z = damp(this.cam.position.z, this.pos.z, 6, dt);
      this.look.x = damp(this.look.x, this.focus.x, 8, dt); this.look.y = damp(this.look.y, this.focus.y, 8, dt); this.look.z = damp(this.look.z, this.focus.z, 8, dt);
      if (Math.abs(this.cam.fov - 38) > 0.05) { this.cam.fov = damp(this.cam.fov, 38, 3, dt); this.cam.updateProjectionMatrix(); }
    }
    this.cam.lookAt(this.look);
  }

  /** ray from screen NDC */
  ray(ndcX: number, ndcY: number) { _n.set(ndcX, ndcY); _r.setFromCamera(_n, this.cam); return _r.ray; }
  /** ground point under the cursor (refined against a height function) */
  ground(ndcX: number, ndcY: number, height: (x: number, z: number) => number, y0: number, out: THREE.Vector3): THREE.Vector3 | null {
    const ray = this.ray(ndcX, ndcY); let y = y0;
    for (let i = 0; i < 4; i++) {
      if (Math.abs(ray.direction.y) < 1e-4) return null;
      const t = (y - ray.origin.y) / ray.direction.y; if (t < 0) return null;
      out.copy(ray.origin).addScaledVector(ray.direction, t);
      const ny = height(out.x, out.z); if (Math.abs(ny - y) < 0.02) break; y = ny;
    }
    return out;
  }
  /** screen position (px) of a world point */
  toScreen(p: THREE.Vector3, w: number, h: number, out: { x: number; y: number; on: boolean }) {
    _v.copy(p).project(this.cam); out.x = (_v.x * 0.5 + 0.5) * w; out.y = (-_v.y * 0.5 + 0.5) * h; out.on = _v.z < 1 && Math.abs(_v.x) < 1.2 && Math.abs(_v.y) < 1.2; return out;
  }
}
