// A menu word: forged Alagard lettering (cinetext.ts) hung on two iron pins in the bark, with a small ivory caption
// that slides out beside it on hover. Same handling API as PaperProp (menu pages), so the menu treats both alike:
//   hover: lifts off its pins toward you, tilts, a shimmer runs across the bronze, the caption appears
//   press: a squash and a bright sweep · turn(): spins on its pins and sinks back · tear(): drops off and falls
//
//   const w = new WordProp('Codex', { height: 0.15, maxW: 0.8, desc: 'What the ink remembers' });
//   scene.add(w.group); per frame w.update(dt); w.screenRect(camera, rect) for the DOM hit target
import * as THREE from 'three';
import { audio } from '../../core/audio';
import { cineText, disposeCine } from './cinetext';

export interface Rect { x: number; y: number; w: number; h: number; z: number }
/** what the menu needs from a hanging prop (PaperProp satisfies it too) */
export interface MenuProp {
  group: THREE.Group; w: number; h: number; windK: number;
  hover(on: boolean): void; press(): void; kick(k?: number): void;
  turn(): Promise<void>; tear(o?: { dir?: THREE.Vector3 }): Promise<void>; reset(): void;
  update(dt: number): void; screenRect(camera: THREE.Camera, out?: Rect): Rect; dispose(): void;
}

const PIN_MAT = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.78, metalness: 0.3 });
let pinGeo: THREE.BufferGeometry | null = null;
function pin() { // a hand-forged nail: domed square-ish head, tapering shank (lathe, 6 sides)
  if (!pinGeo) {
    const p = [[0, 0.012], [0.011, 0.01], [0.014, 0.004], [0.013, 0], [0.004, -0.002], [0.0035, -0.05], [0, -0.06]].map(([r, y]) => new THREE.Vector2(r, y));
    pinGeo = new THREE.LatheGeometry(p, 6).rotateX(Math.PI / 2); // head toward +z, shank into the bark (-z)
  }
  const m = new THREE.Mesh(pinGeo, PIN_MAT); m.castShadow = true; return m;
}
const _v = new THREE.Vector3();

export class WordProp implements MenuProp {
  /** pin frame: origin at the top centre (like a page's nail), the word hangs below it; +z out of the bark */
  readonly group = new THREE.Group();
  readonly w: number; readonly h: number;
  windK = 0.5;
  state: 'idle' | 'turned' | 'torn' = 'idle';
  private swing = new THREE.Group();
  private body: THREE.Group; private caption: THREE.Group | null = null;
  private pins: THREE.Mesh[] = [];
  private hovered = false; private hov = 0; private hovV = 0; private sq = 0; private sqV = 0; private wob = 0; private wobV = 0;
  private turnK = 0; private turnGoal = 0; private fall: { v: THREE.Vector3; g: THREE.Vector3; w: THREE.Vector3; age: number } | null = null;
  private t = 0; private phase: number; private sweep = -1; private flash = 0; private capK = 0;
  private U: Record<string, THREE.IUniform> | null;

  constructor(label: string, o: { height: number; maxW: number; desc?: string; seed?: number }) {
    this.phase = (o.seed ?? 1) * 1.7;
    this.body = cineText(label, { height: o.height, maxW: o.maxW, style: 'forged', depth: 2.6, bevel: 0.34 });
    const [W, H] = this.body.userData.size as [number, number];
    this.U = this.body.userData.U;
    this.w = W + 0.04; this.h = H + 0.06;
    this.body.position.set(0, -this.h / 2, (this.body.userData.depth ?? 0.02) * 0.5);
    this.swing.add(this.body); this.group.add(this.swing);
    for (const sx of [-1, 1]) { const p = pin(); p.position.set(sx * W * 0.36, -this.h * 0.5, -0.004); this.pins.push(p); this.group.add(p); }
    if (o.desc) {
      const c = cineText(o.desc, { height: o.height * 0.34, style: 'ivory', depth: 1.6, bevel: 0.2 });
      const [cw] = c.userData.size as [number, number];
      c.position.set(W / 2 + 0.07 + cw / 2, -this.h / 2, 0.05); c.scale.setScalar(0.001);
      this.caption = c; this.swing.add(c);
    }
    this.group.name = 'menuWord:' + label;
  }

  hover(on: boolean) {
    if (on === this.hovered || this.state !== 'idle') return;
    this.hovered = on;
    if (on) { this.hovV += 3.2; this.sweep = 0; audio.sfx('keys', { vol: 0.16, rate: 1.5 }); }
  }
  press() { this.sqV -= 9; this.flash = 1.1; this.sweep = 0; }
  kick(k = 1) { this.wobV += (Math.random() - 0.5) * 3 * k; }
  turn(): Promise<void> {
    if (this.state !== 'idle') return Promise.resolve();
    this.state = 'turned'; this.turnGoal = 1;
    audio.sfx('whoosh', { vol: 0.35, rate: 1.3 });
    return new Promise((r) => setTimeout(r, 450));
  }
  tear(o: { dir?: THREE.Vector3 } = {}): Promise<void> {
    if (this.state !== 'idle') return Promise.resolve();
    this.state = 'torn';
    audio.sfx('keys', { vol: 0.5, rate: 0.8 });
    // the fall runs in the pin frame: world gravity and the push are brought into it once
    this.group.updateWorldMatrix(true, false);
    const inv = new THREE.Quaternion().setFromRotationMatrix(this.group.matrixWorld).invert();
    const v = o.dir ? o.dir.clone().applyQuaternion(inv) : new THREE.Vector3(0, 0, 0.6);
    v.add(new THREE.Vector3(0, 0.6, 0).applyQuaternion(inv));
    this.fall = { v, g: new THREE.Vector3(0, -9.8, 0).applyQuaternion(inv), w: new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 5), age: 0 };
    return new Promise((r) => setTimeout(r, 380));
  }
  reset() {
    this.state = 'idle'; this.hovered = false; this.fall = null; this.turnK = this.turnGoal = 0;
    this.hov = this.hovV = this.sq = this.sqV = this.wob = this.wobV = 0; this.capK = 0;
    this.swing.position.set(0, 0, 0); this.swing.rotation.set(0, 0, 0); this.swing.scale.setScalar(1); this.swing.visible = true;
    if (this.caption) this.caption.scale.setScalar(0.001);
  }

  update(dt: number) {
    this.t += dt; const t = this.t + this.phase;
    // springs: hover lift, press squash, a gusty wobble on the pins
    this.hovV += (((this.hovered ? 1 : 0) - this.hov) * 60 - this.hovV * 9) * dt; this.hov += this.hovV * dt;
    this.sqV += (-this.sq * 260 - this.sqV * 12) * dt; this.sq += this.sqV * dt;
    const gust = (Math.sin(t * 0.7) * 0.5 + Math.sin(t * 1.9 + 1.1) * 0.3) * this.windK;
    this.wobV += ((gust * 0.03 - this.wob) * 30 - this.wobV * 4) * dt; this.wob += this.wobV * dt;
    this.turnK += (this.turnGoal - this.turnK) * Math.min(1, dt * 6);
    const h = Math.max(0, this.hov), s = this.swing;
    if (!this.fall) {
      s.position.set(0, h * 0.012, h * 0.05);
      s.rotation.set(-h * 0.12 + Math.sin(t * 0.9) * 0.01, Math.sin(t * 0.55) * 0.02 + h * 0.08 + this.turnK * Math.PI * 2, this.wob + Math.sin(t * 2.1) * 0.01 * h);
      const k = 1 + h * 0.04, q = this.sq;
      s.scale.set(k * (1 + q * 0.04), k * (1 - q * 0.06), k);
      if (this.turnK > 0.55) s.scale.multiplyScalar(Math.max(0.001, 1 - (this.turnK - 0.55) * 2.2));
    } else {
      const f = this.fall; f.age += dt;
      f.v.addScaledVector(f.g, dt);
      s.position.addScaledVector(f.v, dt);
      s.rotation.x += f.w.x * dt; s.rotation.y += f.w.y * dt; s.rotation.z += f.w.z * dt;
      if (f.age > 1.6) { s.visible = false; this.fall = null; }
    }
    // the shimmer runs across the face while hovered; a flash on press
    const U = this.U;
    if (U) {
      if (this.hovered && this.sweep < 0) this.sweep = 0;
      if (this.sweep >= 0) { this.sweep += dt * 0.8; if (this.sweep > 1.7) this.sweep = this.hovered ? 0 : -1; }
      U.uSweep.value = this.sweep < 0 ? -4 : -2.2 + this.sweep * 2.8;
      U.uShine.value = Math.min(1, h * 1.2) * 0.8 + this.flash;
      U.uRim.value = 1 + h * 0.8; U.uGlow.value = this.flash * 0.1 + h * 0.03;
      this.flash = Math.max(0, this.flash - dt * 2.5);
    }
    if (this.caption) {
      this.capK += ((this.hovered && this.state === 'idle' ? 1 : 0) - this.capK) * Math.min(1, dt * 9);
      this.caption.scale.setScalar(Math.max(0.001, this.capK));
      this.caption.position.z = 0.05 + (1 - this.capK) * -0.04;
    }
  }

  /** screen rect (CSS px) of the word as it hangs now (for DOM hit targets) */
  screenRect(camera: THREE.Camera, out: Rect = { x: 0, y: 0, w: 0, h: 0, z: 0 }): Rect {
    this.group.updateWorldMatrix(true, false);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, z = 0;
    const W = innerWidth, H = innerHeight;
    for (const [px, py] of [[-0.5, 0], [0.5, 0], [-0.5, -1], [0.5, -1]]) {
      _v.set(px * this.w, py * this.h, 0).applyMatrix4(this.group.matrixWorld).project(camera);
      const sx = (_v.x * 0.5 + 0.5) * W, sy = (-_v.y * 0.5 + 0.5) * H;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); z = _v.z;
    }
    out.x = x0; out.y = y0; out.w = x1 - x0; out.h = y1 - y0; out.z = z;
    return out;
  }

  dispose() {
    disposeCine(this.body); if (this.caption) disposeCine(this.caption);
    this.group.removeFromParent();
  }
}
