// Forest atmosphere for the menu / rewind sets: fireflies (instanced HDR motes that wander and blink), drifting
// mist sheets lit by the sky, slanting light shafts through the canopy, and a lightning rig that strikes BEHIND a
// target (the Ledgerstone) so the King stands black against the flash: bolt ribbon, sky flash, a hard cold backlight,
// thunder delayed by distance. Falling leaves + rain hits on the litter use the shared fx sprites.
import * as THREE from 'three';
import { ENV } from '../../gfx/sky';
import { fx } from '../../gfx/fx';
import { engine } from '../../core/engine';
import { audio } from '../../core/audio';
import { Rng, clamp } from '../../core/util';

// ------------------------------------------------------------------------------------------------ fireflies
const FLY_VS = /* glsl */`
attribute vec4 aSeed; uniform float uTime, uSize; uniform vec3 uBox, uOrigin;
varying float vGlow; varying vec2 vQ;
float h1(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  vec3 p = uOrigin + (aSeed.xyz - 0.5) * uBox;
  float t = uTime * (0.18 + aSeed.w * 0.2) + aSeed.w * 40.0;
  p += vec3(sin(t * 1.3 + aSeed.x * 9.0) * 1.4 + sin(t * 3.1) * 0.25, sin(t * 0.9 + aSeed.y * 7.0) * 0.6 + sin(t * 2.7) * 0.12, cos(t * 1.1 + aSeed.z * 5.0) * 1.4);
  p.y = max(p.y, 0.25 + aSeed.w * 0.6);
  // blink: long dark, a soft swell, a short glow
  float b = fract(uTime * (0.11 + aSeed.w * 0.09) + aSeed.x * 3.7);
  vGlow = smoothstep(0.0, 0.18, b) * (1.0 - smoothstep(0.32, 0.6, b));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float s = uSize * (0.6 + 0.6 * vGlow);
  mv.xy += position.xy * s;
  vQ = position.xy * 2.0;
  gl_Position = projectionMatrix * mv;
}`;
const FLY_FS = /* glsl */`
uniform vec3 uCol; uniform float uK;
varying float vGlow; varying vec2 vQ;
void main() {
  float r = length(vQ);
  float core = exp(-r * r * 18.0), halo = exp(-r * r * 3.2) * 0.35;
  float a = (core + halo) * vGlow * uK;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uCol * a, a);
}`;
export class Fireflies {
  readonly mesh: THREE.Mesh;
  private U: Record<string, THREE.IUniform>;
  constructor(n: number, origin: THREE.Vector3, box: THREE.Vector3, seed = 3) {
    const R = new Rng(seed);
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute('position', q.attributes.position);
    const a = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) a[i] = R.next();
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n;
    this.U = { uTime: { value: 0 }, uSize: { value: 0.09 }, uBox: { value: box.clone() }, uOrigin: { value: origin.clone() }, uCol: { value: new THREE.Color(5.5, 6.5, 2.4) }, uK: { value: 1 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: FLY_VS, fragmentShader: FLY_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 30; this.mesh.name = 'fireflies';
    ENV.noReflect.add(this.mesh);
  }
  set strength(k: number) { this.U.uK.value = k; }
  update(t: number) { this.U.uTime.value = t; }
  dispose() { ENV.noReflect.delete(this.mesh); this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

// ------------------------------------------------------------------------------------------------ mist sheets
const MIST_VS = /* glsl */`
varying vec2 vUv; varying vec3 vW;
void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const MIST_FS = /* glsl */`
uniform float uTime, uK, uSeed; uniform vec3 uCol, uLit, uCam;
varying vec2 vUv; varying vec3 vW;
float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += vn(p) * a; p = p * 2.03 + 17.1; a *= 0.5; } return s; }
void main() {
  vec2 p = vUv * vec2(3.0, 1.0) + vec2(uTime * 0.012 + uSeed, uSeed * 0.37);
  float n = fbm(p + vec2(fbm(p * 1.7 + uTime * 0.02), 0.0) * 0.6);
  float edge = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x) * smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
  float a = smoothstep(0.32, 0.85, n) * edge * uK;
  // fade when the camera is close (no hard intersections in your face)
  a *= clamp((distance(uCam, vW) - 2.0) / 8.0, 0.0, 1.0);
  if (a < 0.004) discard;
  vec3 c = mix(uCol, uLit, smoothstep(0.4, 0.9, n) * vUv.y);
  gl_FragColor = vec4(c, a);
}`;
export class MistSheets {
  readonly group = new THREE.Group();
  private mats: THREE.ShaderMaterial[] = [];
  private geo = new THREE.PlaneGeometry(1, 1);
  private camPos = new THREE.Vector3();
  /** cards: [x, y, z, width, height, rotY, alpha] */
  constructor(cards: number[][], seed = 5) {
    const R = new Rng(seed);
    for (const [x, y, z, w, h, ry, a] of cards) {
      const m = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uK: { value: a }, uSeed: { value: R.range(0, 50) }, uCol: { value: new THREE.Color() }, uLit: { value: new THREE.Color() }, uCam: { value: this.camPos } },
        vertexShader: MIST_VS, fragmentShader: MIST_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      });
      m.userData.k = a;
      const me = new THREE.Mesh(this.geo, m); me.position.set(x, y + h / 2, z); me.scale.set(w, h, 1); me.rotation.y = ry; me.renderOrder = 12;
      this.group.add(me); this.mats.push(m);
    }
    this.group.name = 'mist'; ENV.noReflect.add(this.group);
  }
  update(t: number, camera: THREE.Camera, k = 1) {
    camera.getWorldPosition(this.camPos);
    for (const m of this.mats) {
      m.uniforms.uTime.value = t; m.uniforms.uK.value = m.userData.k * k;
      // lit by the sky: fog colour, the key light warming the tops, a lightning flash whitening it all
      (m.uniforms.uCol.value as THREE.Color).copy(ENV.uFogCol.value).multiplyScalar(0.85 + ENV.uLightning.value * 2.5);
      (m.uniforms.uLit.value as THREE.Color).copy(ENV.uFogCol.value).lerp(ENV.uKeyCol.value, 0.12).multiplyScalar(1.05 + ENV.uLightning.value * 3);
    }
  }
  dispose() { ENV.noReflect.delete(this.group); this.group.removeFromParent(); this.geo.dispose(); for (const m of this.mats) m.dispose(); }
}

// ------------------------------------------------------------------------------------------------ light shafts
const SHAFT_FS = /* glsl */`
uniform float uTime, uK; uniform vec3 uCol;
varying vec2 vUv;
float hh(float n) { return fract(sin(n) * 43758.5453); }
float vn(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hh(i), hh(i + 1.0), f); }
void main() {
  float across = sin(vUv.x * 3.14159);
  float streaks = 0.55 + 0.45 * vn(vUv.x * 14.0 + uTime * 0.15) * vn(vUv.x * 5.0 - uTime * 0.07 + 3.0);
  float along = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
  float dust = 0.85 + 0.15 * vn(vUv.y * 40.0 + uTime * 0.6);
  float a = across * across * streaks * along * dust * uK;
  gl_FragColor = vec4(uCol * a, a);
}`;
export class Shafts {
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private geo: THREE.PlaneGeometry;
  /** beams: [x, y, z, width, length, rotY, tiltZ] (top end at x,y,z; slanting down) */
  constructor(beams: number[][], color = new THREE.Color(1.0, 0.72, 0.45)) {
    this.geo = new THREE.PlaneGeometry(1, 1); this.geo.translate(0, -0.5, 0);
    this.mat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uK: { value: 0.12 }, uCol: { value: color } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: SHAFT_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    for (const [x, y, z, w, l, ry, tz] of beams) {
      const m = new THREE.Mesh(this.geo, this.mat); m.position.set(x, y, z); m.scale.set(w, l, 1); m.rotation.set(0, ry, tz, 'YXZ'); m.renderOrder = 14;
      this.group.add(m);
    }
    this.group.name = 'shafts'; ENV.noReflect.add(this.group);
  }
  set strength(k: number) { this.mat.uniforms.uK.value = k; }
  update(t: number) { this.mat.uniforms.uTime.value = t; }
  dispose() { ENV.noReflect.delete(this.group); this.group.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}

// ------------------------------------------------------------------------------------------------ lightning
/**
 * Lightning that strikes behind a target as seen from the camera: the bolt stands in the sky beyond, the sky and
 * mist flash, and a hard cold light from the bolt's side rims everything; whatever stands in front goes black.
 */
export class Lightning {
  readonly light: THREE.DirectionalLight;
  private bolt: THREE.Mesh;
  private boltT = 0; private next = 5; private power = 0;
  private dir = new THREE.Vector3();
  /** seconds between strikes [min, max]; 0 disables auto strikes */
  every: [number, number] = [7, 16];
  onStrike: ((near: number) => void) | null = null;
  constructor(readonly scene: THREE.Scene) {
    this.light = new THREE.DirectionalLight(0xc8d6ff, 0); this.light.name = 'lightningKey';
    scene.add(this.light, this.light.target);
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(10, 10.5, 13), fog: false, side: THREE.DoubleSide, toneMapped: false }));
    this.bolt.frustumCulled = false; this.bolt.visible = false; this.bolt.renderOrder = 4; this.bolt.name = 'bolt';
    scene.add(this.bolt); ENV.noReflect.add(this.bolt);
  }
  /** strike now behind `target` (world point) from the camera's view; dist = how far past the target */
  strike(camera: THREE.Camera, target: THREE.Vector3, o: { dist?: number; side?: number; power?: number } = {}) {
    const cam = camera.getWorldPosition(_a);
    const away = _b.copy(target).sub(cam).setY(0).normalize();
    const right = _c.set(-away.z, 0, away.x);
    const dist = o.dist ?? 160 + Math.random() * 220;
    const side = o.side ?? (Math.random() - 0.5) * 0.9;
    const base = _d.copy(target).addScaledVector(away, dist).addScaledVector(right, side * dist * 0.6);
    this.makeBolt(base, cam, dist);
    this.power = o.power ?? 0.75 + Math.random() * 0.25;
    this.boltT = 0.0001;
    // the flash comes from the bolt: light dir = toward the bolt, high
    this.dir.copy(base).sub(target).setY(0).normalize().multiplyScalar(-1);
    this.light.position.copy(target).addScaledVector(this.dir, -60).setY(target.y + 70);
    this.light.target.position.copy(target);
    const near = clamp(1 - (dist - 120) / 400);
    ENV.uLightning.value = 0.6 + near * 0.4;
    engine.flash(0xdfe6ff, 0.12 + near * 0.16, 6);
    audio.sfx('thunder', { vol: 0.55 + near * 0.45, delay: 0.25 + dist / 343 });
    this.onStrike?.(near);
  }
  private makeBolt(base: THREE.Vector3, cam: THREE.Vector3, dist: number) {
    const top = 120 + Math.random() * 50;
    const trunk: THREE.Vector3[] = [];
    let x = base.x, y = top, z = base.z;
    const steps = 22;
    for (let i = 0; i <= steps; i++) { trunk.push(new THREE.Vector3(x, y, z)); y -= y / (steps - i + 1); x += (Math.random() - 0.5) * dist * 0.05; z += (Math.random() - 0.5) * dist * 0.05; }
    const lines = [trunk];
    for (let b = 0; b < 4; b++) {
      const s0 = 2 + Math.floor(Math.random() * 12); let p = trunk[s0].clone(); const br = [p.clone()];
      for (let i = 0; i < 5; i++) { p = p.clone().add(new THREE.Vector3((Math.random() - 0.5) * dist * 0.07, -dist * 0.03 - Math.random() * dist * 0.04, (Math.random() - 0.5) * dist * 0.07)); br.push(p); }
      lines.push(br);
    }
    const pos: number[] = [], idx: number[] = [];
    const toCam = new THREE.Vector3(), tan = new THREE.Vector3(), side = new THREE.Vector3();
    for (const [bi, line] of lines.entries()) {
      const w = (bi === 0 ? 0.0045 : 0.002) * dist, b0 = pos.length / 3;
      for (let i = 0; i < line.length; i++) {
        const p = line[i];
        tan.copy(line[Math.min(line.length - 1, i + 1)]).sub(line[Math.max(0, i - 1)]).normalize();
        toCam.copy(cam).sub(p).normalize();
        side.copy(tan).cross(toCam).normalize().multiplyScalar(w * (1 - (i / line.length) * 0.6));
        pos.push(p.x + side.x, p.y + side.y, p.z + side.z, p.x - side.x, p.y - side.y, p.z - side.z);
        if (i < line.length - 1) { const v = b0 + i * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
      }
    }
    const g = this.bolt.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeBoundingSphere();
  }
  /** auto strikes behind target */
  update(dt: number, camera: THREE.Camera, target: THREE.Vector3) {
    if (this.every[1] > 0) {
      this.next -= dt;
      if (this.next <= 0) { this.next = this.every[0] + Math.random() * (this.every[1] - this.every[0]); this.strike(camera, target); }
    }
    if (this.boltT > 0) {
      this.boltT += dt;
      const t = this.boltT;
      const on = t < 0.08 || (t > 0.13 && t < 0.22) || (t > 0.3 && t < 0.36);
      this.bolt.visible = on;
      // the backlight flickers with the bolt and dies in a long tail
      const k = on ? 1 : Math.max(0, 0.35 - (t - 0.36) * 0.8);
      this.light.intensity = this.power * 9 * k;
      if (t > 0.9) { this.boltT = 0; this.bolt.visible = false; this.light.intensity = 0; }
      if (on) ENV.uLightning.value = Math.max(ENV.uLightning.value, 0.55 * this.power);
    }
  }
  /** seconds until the next auto strike (set to strike soon) */
  set nextIn(s: number) { this.next = s; }
  dispose() { ENV.noReflect.delete(this.bolt); this.bolt.removeFromParent(); this.bolt.geometry.dispose(); (this.bolt.material as THREE.Material).dispose(); this.light.removeFromParent(); this.light.target.removeFromParent(); }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

// ------------------------------------------------------------------------------------------------ leaves + rain hits
/** Falling leaves and rain hits round a point (fx sprites). Call per frame. */
export class LitterFx {
  private leafAcc = 0; private rainAcc = 0;
  private p = new THREE.Vector3();
  /** leaves never fall within avoidR (xz) of this point (the camera: a leaf at the lens is a giant smudge) */
  avoid: THREE.Vector3 | null = null; avoidR = 5;
  constructor(public center: THREE.Vector3, public radius = 14, public groundY: (x: number, z: number) => number = () => 0) {}
  update(dt: number, wind: THREE.Vector2, o: { leaves?: number; rain?: number; puddles?: [number, number, number][] } = {}) {
    this.leafAcc += dt * (o.leaves ?? 0.8);
    while (this.leafAcc > 1) {
      this.leafAcc -= 1;
      const a = Math.random() * Math.PI * 2, d = Math.random() * this.radius;
      this.p.set(this.center.x + Math.cos(a) * d, this.center.y + 7 + Math.random() * 5, this.center.z + Math.sin(a) * d);
      if (this.avoid && Math.hypot(this.p.x - this.avoid.x, this.p.z - this.avoid.z) < this.avoidR) continue;
      fx.sprite('leaf', this.p, { vx: wind.x * 0.25, vy: -0.7 - Math.random() * 0.5, vz: wind.y * 0.25, grav: 0.05, drag: 0.6, spin: (Math.random() - 0.5) * 3, wobble: 0.9, fade: 0.2, scale: 0.8 + Math.random() * 0.6, ramp: 'leaf', land: 1 });
    }
    this.rainAcc += dt * (o.rain ?? 0) * 22;
    while (this.rainAcc > 1) {
      this.rainAcc -= 1;
      const pud = o.puddles && o.puddles.length && Math.random() < 0.5 ? o.puddles[Math.floor(Math.random() * o.puddles.length)] : null;
      if (pud) { const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * pud[2] * 0.8; this.p.set(pud[0] + Math.cos(a) * d, 0, pud[1] + Math.sin(a) * d); }
      else { const a = Math.random() * Math.PI * 2, d = 1.5 + Math.random() * this.radius; this.p.set(this.center.x + Math.cos(a) * d, 0, this.center.z + Math.sin(a) * d); }
      this.p.y = this.groundY(this.p.x, this.p.z) + 0.03;
      fx.play('rain_hit', this.p, { scale: 0.5 + Math.random() * 0.4 });
    }
  }
}
