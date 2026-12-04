// Gunnery: rippled broadsides, ballistic iron shot (one InstancedMesh, real rusty-iron PBR), smoke trails, muzzle
// flash + smoke, splashes, hull / sail hits with splinters, and the player's aim preview (dotted arcs + a landing
// reticle on the water). Aim: `yaw` = world direction angle (dir = (sin yaw, 0, cos yaw)), `elev` = barrel elevation.
import * as THREE from 'three';
import type { Ocean } from '../gfx/ocean';
import { ENV } from '../gfx/sky';
import { fx } from '../gfx/fx';
import { engine } from '../core/engine';
import { audio } from '../core/audio';
import { input } from '../core/input';
import { SEA } from '../data/sea';
import { clamp } from '../core/util';
import type { Vessel, Side } from './vessel';

const G = 9.81;
const MAX_BALLS = 96;
const DOTS = 26, MAX_ARCS = 10;
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _l2 = new THREE.Vector2(), _p = new THREE.Vector3(), _c = new THREE.Color();
const TL = new THREE.TextureLoader();

function pbr(name: string, rep = 1) {
  const base = import.meta.env.BASE_URL + 'models/tex/' + name;
  const map = TL.load(base + '_diff.jpg'); map.colorSpace = THREE.SRGBColorSpace;
  const nor = TL.load(base + '_nor.jpg'), arm = TL.load(base + '_arm.jpg');
  for (const t of [map, nor, arm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; }
  return { map, normalMap: nor, roughnessMap: arm, metalnessMap: arm, aoMap: arm };
}

/** soft round glow (aim dots), drawn once */
function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,240,200,0.9)'); gr.addColorStop(0.6, 'rgba(255,200,120,0.25)'); gr.addColorStop(1, 'rgba(255,180,90,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

interface Ball { on: boolean; p: THREE.Vector3; v: THREE.Vector3; owner: Vessel | null; dmg: number; t: number; trail: number; tore: number }
interface Shot { v: Vessel; side: Side; i: number; at: number; yaw: number; elev: number; err: number; dmg: number }

export class Gunnery {
  private balls: Ball[] = [];
  private mesh: THREE.InstancedMesh;
  private queue: Shot[] = [];
  private time = 0;
  // aim preview
  private dots: THREE.InstancedMesh;
  private dotA: THREE.InstancedBufferAttribute;
  private ring: THREE.Mesh;
  private ringMat: THREE.ShaderMaterial;
  private dotMat: THREE.ShaderMaterial;
  /** landing point of the middle ball of the last preview (null = off the water / no preview) */
  landing = new THREE.Vector3();
  /** player hits this broadside (feedback) */
  onPlayerHit: ((target: Vessel, dmg: number) => void) | null = null;
  onSplash: ((p: THREE.Vector3, owner: Vessel | null) => void) | null = null;

  constructor(readonly scene: THREE.Scene, readonly ocean: Ocean) {
    const geo = new THREE.IcosahedronGeometry(0.17, 2);
    const mat = new THREE.MeshStandardMaterial({ ...pbr('rusty_metal', 0.5), color: '#6b6560', metalness: 1, roughness: 1, aoMapIntensity: 0.6 });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_BALLS);
    this.mesh.count = 0; this.mesh.castShadow = false; this.mesh.frustumCulled = false; this.mesh.name = 'cannonballs';
    scene.add(this.mesh);
    ENV.noReflect.add(this.mesh);
    for (let i = 0; i < MAX_BALLS; i++) this.balls.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), owner: null, dmg: 0, t: 0, trail: 0, tore: 0 });
    // ---- aim preview: glowing dots along each arc + a reticle on the water
    const tex = glowTex();
    const dg = new THREE.PlaneGeometry(1, 1);
    this.dotA = new THREE.InstancedBufferAttribute(new Float32Array(DOTS * MAX_ARCS), 1);
    dg.setAttribute('aA', this.dotA);
    this.dotMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, uCol: { value: new THREE.Color(1.6, 1.15, 0.6) } },
      vertexShader: `attribute float aA; varying float vA; varying vec2 vUv;
        void main() { vUv = uv; vA = aA; vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float s = length(instanceMatrix[0].xyz); c.xy += position.xy * s; gl_Position = projectionMatrix * c; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 uCol; varying float vA; varying vec2 vUv;
        void main() { vec4 t = texture2D(map, vUv); gl_FragColor = vec4(uCol * t.rgb, t.a * vA); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.dots = new THREE.InstancedMesh(dg, this.dotMat, DOTS * MAX_ARCS);
    this.dots.count = 0; this.dots.frustumCulled = false; this.dots.renderOrder = 7; this.dots.name = 'aim-dots';
    scene.add(this.dots); ENV.noReflect.add(this.dots);
    this.ringMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCol: { value: new THREE.Color(1.5, 1.1, 0.55) }, uA: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime, uA; uniform vec3 uCol; varying vec2 vUv;
        void main() {
          float r = length(vUv), a = atan(vUv.y, vUv.x);
          float ring = smoothstep(0.06, 0.0, abs(r - 0.82)) * (0.65 + 0.35 * step(0.5, fract(a * 3.8197 + uTime * 0.25)));
          float inner = smoothstep(0.035, 0.0, abs(r - 0.42 - 0.04 * sin(uTime * 4.0))) * 0.6;
          float tick = step(r, 0.95) * step(0.62, r) * smoothstep(0.05, 0.0, min(abs(vUv.x), abs(vUv.y)));
          float fill = smoothstep(0.85, 0.0, r) * 0.08;
          float k = max(max(ring, inner), tick) + fill;
          gl_FragColor = vec4(uCol * k, k * uA);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2; this.ring.renderOrder = 7; this.ring.visible = false; this.ring.name = 'aim-ring';
    scene.add(this.ring); ENV.noReflect.add(this.ring);
  }

  /** barrel elevation that drops a ball fired from ~2 m up at `dist` m (flat sea) */
  static elevFor(dist: number) {
    const v = SEA.gun.speed, k = clamp((G * Math.max(0, dist - 6)) / (v * v), 0, 0.999);
    return clamp(0.5 * Math.asin(k), SEA.gun.minElev, SEA.gun.maxElev);
  }
  /** range of an elevation */
  static rangeFor(elev: number) { const v = SEA.gun.speed; return (v * v * Math.sin(2 * elev)) / G + 6; }
  /** flight time to `dist` */
  static timeFor(dist: number, elev: number) { return dist / Math.max(1, SEA.gun.speed * Math.cos(elev)); }

  /** world yaw of a side's beam */
  static beamYaw(v: Vessel, side: Side) { return v.heading + side * Math.PI / 2; }

  canFire(v: Vessel, side: Side) { return v.alive && v.reload[side] <= 0 && !this.queue.some((s) => s.v === v && s.side === side); }

  /** a rippled broadside: balls leave one by one along the side */
  fire(v: Vessel, side: Side, yaw: number, elev: number, o: { err?: number; dmg?: number } = {}) {
    if (!this.canFire(v, side)) return false;
    const n = v.balls[side] ?? 1;
    for (let i = 0; i < n; i++) this.queue.push({ v, side, i, at: this.time + i * SEA.gun.ripple * (0.8 + Math.random() * 0.4), yaw, elev, err: o.err ?? 0, dmg: o.dmg ?? 1 });
    v.reload[side] = v.reloadMax;
    const near = engine.camera ? engine.camera.position.distanceTo(v.pos) : 0;
    audio.sfx(near > 140 ? 'cannon_far' : 'cannon_fire', { pos: v.pos, vol: near > 140 ? 0.9 : 1, range: 220 });
    if (v.isPlayer) { engine.shake(0.35, 5); input.rumble(0.6, 0.4, 260); }
    return true;
  }

  private launch(s: Shot) {
    const v = s.v; if (!v.alive) return;
    const b = this.balls.find((x) => !x.on); if (!b) return;
    v.muzzle(s.side, s.i, b.p);
    const sp = SEA.gun.spread + s.err;
    const yaw = s.yaw + (Math.random() - 0.5) * 2 * sp, el = s.elev + (Math.random() - 0.5) * 2 * sp * 0.6;
    const ce = Math.cos(el);
    b.v.set(Math.sin(yaw) * ce, Math.sin(el), Math.cos(yaw) * ce).multiplyScalar(SEA.gun.speed * (0.97 + Math.random() * 0.06)).add(v.vel);
    b.on = true; b.owner = v; b.t = 0; b.trail = 0; b.tore = 0;
    b.dmg = SEA.gun.damage * s.dmg;
    _d.set(Math.sin(yaw), 0, Math.cos(yaw));
    fx.play('muzzle_flash', b.p, { dir: _d, scale: 0.9, quiet: true });
    fx.play('cannon_smoke', b.p, { dir: _d, scale: v.isPlayer ? 0.9 : 0.75, quiet: true });
    if (s.i % 2 === 0) fx.flashLight(b.p, 0xffb060, 30, 0.18, 22);
    if (s.i > 0 && engine.camera && engine.camera.position.distanceTo(b.p) < 80) audio.sfx('cannon_fire', { pos: b.p, vol: 0.45, rate: 0.9 + Math.random() * 0.25, range: 120 });
  }

  update(dt: number, vessels: Vessel[]) {
    this.time += dt;
    for (const v of vessels) for (const s of [1, -1] as Side[]) if (v.reload[s] > 0) v.reload[s] -= dt;
    // ripple fire
    for (let i = this.queue.length - 1; i >= 0; i--) { const s = this.queue[i]; if (s.at <= this.time) { this.queue.splice(i, 1); this.launch(s); } }
    let n = 0;
    for (const b of this.balls) {
      if (!b.on) continue;
      b.t += dt;
      // two sub-steps: no tunnelling through a beam
      for (let k = 0; k < 2 && b.on; k++) {
        const h = dt / 2;
        b.v.y -= G * h;
        b.p.addScaledVector(b.v, h);
        this.collide(b, vessels);
      }
      if (!b.on) continue;
      const wy = this.ocean.heightAt(b.p.x, b.p.z);
      if (b.p.y <= wy) { this.splash(b, wy); continue; }
      if (b.t > 8) { b.on = false; continue; }
      // trail: lit smoke puffs
      b.trail -= dt;
      if (b.trail <= 0) { b.trail = 0.045; fx.sprite('smoke', b.p, { scale: 0.32, grow: 2.6, fade: 0.85, alpha: 0.42, vy: 0.4, speed: 1.6, emit: 0 }); }
      _m.compose(b.p, _q.identity(), _s.set(1, 1, 1));
      this.mesh.setMatrixAt(n++, _m);
    }
    this.mesh.count = n;
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }

  private splash(b: Ball, wy: number) {
    b.on = false;
    _v.copy(b.p).setY(wy);
    const cam = engine.camera; const d = cam ? cam.position.distanceTo(_v) : 0;
    fx.play(d < 160 ? 'splash_big' : 'splash_small', _v, { scale: d < 160 ? 0.55 : 1.0, quiet: true });
    this.ocean.splash(_v, 1.1);
    audio.sfx(d < 90 ? 'splash_big' : 'splash_small', { pos: _v, vol: d < 90 ? 0.55 : 0.7, rate: 0.9 + Math.random() * 0.3, range: 140 });
    this.onSplash?.(_v, b.owner);
  }

  private collide(b: Ball, vessels: Vessel[]) {
    for (const v of vessels) {
      if (v === b.owner || v.sunk) continue;
      const R = v.length * 0.5 + 2;
      const dx = b.p.x - v.pos.x, dz = b.p.z - v.pos.z;
      if (dx * dx + dz * dz > R * R) continue;
      v.toLocal2(b.p, _l2);
      const lx = _l2.x, lz = _l2.y, ly = b.p.y - v.y;
      const hl = v.length * 0.5;
      // sails: tear through, the ball carries on
      if (b.tore !== v.id && ly > v.deckY + 2 && ly < v.mastTop && Math.abs(lx) < v.beam * 0.8 && Math.abs(lz) < hl * 0.85 && v.sail > 0.2) {
        b.tore = v.id; v.tearSails(SEA.gun.sailDamage * (b.owner?.isPlayer ? 1 : 0.8));
        _d.copy(b.v).normalize();
        fx.sprite('chip', b.p, { scale: 0.6, vx: _d.x * 3, vy: 1, vz: _d.z * 3, grav: 4, fade: 0.5 });
        if (v.isPlayer || b.owner?.isPlayer) audio.sfx('sail_flap', { pos: b.p, vol: 0.5, rate: 1.3 });
      }
      // hull: tapered plan, from the keel to the cap rail
      const t = lz / hl;
      if (Math.abs(t) > 1) continue;
      const halfW = v.beam * 0.5 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(t), t > 0 ? 2.2 : 5))) + 0.1;
      if (Math.abs(lx) > halfW || ly < -v.draft - 0.5 || ly > v.deckY + 1.1) continue;
      this.hullHit(b, v);
      return;
    }
  }

  private hullHit(b: Ball, v: Vessel) {
    b.on = false;
    const owner = b.owner;
    v.hit(b.dmg, b.p, 'ball', owner);
    _d.copy(b.v).normalize().negate();
    fx.play('wood_chips', b.p, { dir: _d, scale: 1.1 });
    fx.play('impact', b.p, { scale: 0.8, quiet: true });
    fx.throwDebris('chip', b.p, 5, { speed: 5, up: 3, dir: _d });
    if (Math.random() < 0.35) fx.throwDebris('plank', b.p, 1, { speed: 4, up: 4, dir: _d });
    fx.play('smoke', b.p, { duration: 0.6, scale: 0.7 });
    audio.sfx(Math.random() < 0.35 ? 'wood_break' : 'wood_hit', { pos: b.p, vol: 1, rate: 0.85 + Math.random() * 0.3, range: 160 });
    if (v.isPlayer) { engine.shake(0.55, 4.5); input.rumble(0.8, 0.5, 220); engine.flash(0xffd0a0, 0.08, 8); }
    if (owner?.isPlayer) {
      _v.copy(b.p).setY(b.p.y + 1.5);
      fx.damageNumber(_v, Math.round(b.dmg), 'dmg');
      if (engine.camera && engine.camera.position.distanceTo(b.p) < 90) engine.hitstop(0.025);
      this.onPlayerHit?.(v, b.dmg);
    }
  }

  // ------------------------------------------------------------------------------------------------ aim preview
  /** draw the arcs a broadside would fly (null side = hide). k = intensity (0..1, held trigger brighter). */
  preview(v: Vessel | null, side: Side | 0, yaw: number, elev: number, k: number, ready: boolean) {
    if (!v || !side || k <= 0.01) { this.dots.count = 0; this.ring.visible = false; return; }
    const n = Math.min(MAX_ARCS, v.balls[side] ?? 1);
    const list = Math.max(1, n);
    const ce = Math.cos(elev), sp = SEA.gun.speed;
    let idx = 0;
    const mid = Math.floor((list - 1) / 2);
    _c.setRGB(ready ? 1.6 : 0.9, ready ? 1.15 : 0.55, ready ? 0.6 : 0.4);
    this.dotMat.uniforms.uCol.value.copy(_c);
    for (let a = 0; a < list; a++) {
      v.muzzle(side, a, _p);
      const vx = Math.sin(yaw) * ce * sp + v.vel.x, vy = Math.sin(elev) * sp, vz = Math.cos(yaw) * ce * sp + v.vel.z;
      // flight time to the sea (flat level), the dots spaced in time
      const tEnd = (vy + Math.sqrt(vy * vy + 2 * G * Math.max(0.1, _p.y - this.ocean.level))) / G;
      for (let i = 1; i <= DOTS; i++) {
        const tt = (i / DOTS) * tEnd;
        _v.set(_p.x + vx * tt, _p.y + vy * tt - 0.5 * G * tt * tt, _p.z + vz * tt);
        const fade = (1 - i / DOTS) * 0.6 + 0.4;
        const pulse = 0.55 + 0.45 * Math.sin(this.time * 9 - i * 0.7);
        _m.compose(_v, _q.identity(), _s.setScalar(0.22 + i * 0.012));
        this.dots.setMatrixAt(idx, _m);
        this.dotA.setX(idx, k * fade * pulse * (a === mid ? 1 : 0.6));
        idx++;
      }
      if (a === mid) this.landing.copy(_v);
    }
    this.dots.count = idx;
    this.dots.instanceMatrix.needsUpdate = true; this.dotA.needsUpdate = true;
    // reticle where the middle ball lands, sized by the spread at that range
    const dist = Math.hypot(this.landing.x - v.pos.x, this.landing.z - v.pos.z);
    const rad = 3 + dist * (SEA.gun.spread * 2.2) + list * 0.6;
    this.ring.visible = true;
    this.ring.position.set(this.landing.x, this.ocean.heightAt(this.landing.x, this.landing.z) + 0.25, this.landing.z);
    this.ring.scale.set(rad * 2, rad * 2.6, 1);
    this.ring.rotation.set(-Math.PI / 2, 0, 0); this.ring.rotateZ(yaw + Math.PI);
    this.ringMat.uniforms.uTime.value = this.time;
    this.ringMat.uniforms.uA.value = k * (ready ? 1 : 0.45);
    this.ringMat.uniforms.uCol.value.copy(_c);
  }

  clear() {
    for (const b of this.balls) b.on = false;
    this.queue.length = 0; this.mesh.count = 0; this.dots.count = 0; this.ring.visible = false;
  }
}
