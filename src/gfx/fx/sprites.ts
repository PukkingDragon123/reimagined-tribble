// The sprite layer: every flipbook sprite in the game in ONE instanced draw call. Camera-facing billboards, flat decals
// on the ground / riding the waves, or stretched along their velocity (droplets, streaks). Soft, premultiplied alpha;
// frames cross-fade. Lit like the world: each billow's painted normal takes the sun from whichever side it is on, taps
// through the density toward the sun cast the big shadow, back-lit wisps glow (forward scattering), the sky fills the
// rest; hot texels glow in the ramp's black-body colours (HDR, so the bloom picks them up); fogged; fades smoothly.
// Port of automatic-disco src/game/vfx2d.ts (Vfx2D) + fog, anchors, growth, wave riding, landing; realistic shading.
import * as THREE from 'three';
import { fxAtlas, RAMP_ROW, type FxRamp, type Frames, type SpriteName } from './paint';
import { ENV } from '../sky';

export interface SpOpts {
  /** size multiplier over the sprite's natural size in metres */
  scale?: number;
  /** rotation in the screen plane (billboards) or round the up axis (flat) */
  rot?: number;
  ramp?: FxRamp;
  /** self-lit 0..1 (above 1 blooms); default per sprite */
  emit?: number;
  /** 0 billboard, 1 flat, 2 stretched along velocity (default: per sprite) */
  mode?: 0 | 1 | 2;
  vx?: number; vy?: number; vz?: number;
  grav?: number; drag?: number;
  /** spin rad/s */
  spin?: number;
  delay?: number;
  /** loop the flipbook for this many seconds instead of playing it once */
  loop?: number;
  /** playback rate */
  speed?: number;
  flip?: boolean;
  /** on reaching the ground: 1 vanish, 2 vanish + onLand (drops splash) */
  land?: 0 | 1 | 2;
  /** ride the water / ground surface (flat sprites) */
  ride?: boolean;
  /** fade out over this last fraction of the life (0..1) */
  fade?: number;
  /** opacity multiplier (thin mist, faint spray) */
  alpha?: number;
  /** size multiplier reached at the end of the life */
  grow?: number;
  /** sideways flutter (m/s) for leaves / feathers / embers */
  wobble?: number;
  /** start this many seconds into the flipbook (keeps re-spawned looping sprites in phase) */
  phase?: number;
}

const VERT = /* glsl */`
#include <common>
#include <fog_pars_vertex>
attribute vec3 aPos; attribute vec4 aSR; attribute vec4 aUV; attribute vec4 aUV2; attribute vec4 aCol; attribute vec3 aVel;
uniform sampler2D uRamps; uniform float uRampRows; uniform vec3 uSunDir;
varying vec2 vUv, vUv2; varying vec4 vRect; varying vec3 vSunL, vSunN; varying float vEmit, vA, vPh, vBlend, vCold;
varying vec3 vA0, vA1, vE0, vE1;
void main() {
  vec2 q = position.xy;
  q.y += aCol.z;
  float s = aSR.x, r = aSR.y, mode = aSR.z;
  float c = cos(r), sn = sin(r);
  vec2 qr = vec2(q.x * c - q.y * sn, q.x * sn + q.y * c) * s;
  vec3 sv = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
  vec4 mvPosition;
  if (mode > 0.5 && mode < 1.5) {
    mvPosition = viewMatrix * vec4(aPos + vec3(qr.x, 0.0, -qr.y), 1.0);
  } else if (mode > 1.5) {
    vec4 c0 = viewMatrix * vec4(aPos, 1.0);
    vec3 vv = (viewMatrix * vec4(aVel, 0.0)).xyz;
    float l = length(vv.xy);
    vec2 d = l > 1e-4 ? vv.xy / l : vec2(0.0, 1.0);
    float st = 1.0 + min(l * 0.12, 1.6);
    mvPosition = c0 + vec4(vec2(d.y, -d.x) * q.x * s + d * q.y * s * st, 0.0, 0.0);
  } else {
    mvPosition = viewMatrix * vec4(aPos, 1.0);
    mvPosition.xy += qr;
    // pulled toward the eye so a puff sitting on the water is not cut in half by it
    mvPosition.xyz += normalize(-mvPosition.xyz) * min(s * 0.5, 2.5);
  }
  gl_Position = projectionMatrix * mvPosition;
  vec2 t = position.xy + 0.5;
  bool fl = aCol.w < 0.0;
  if (fl) t.x = 1.0 - t.x;
  vUv = mix(aUV.xy, aUV.zw, t);
  vUv2 = mix(aUV2.xy, aUV2.zw, t);
  vBlend = aCol.y;
  vRect = aUV;
  if (mode < 0.5) {
    // the sun in the billboard's own drawing frame (x right, y up, z toward the eye), and as a uv offset for the taps
    vec2 sl = vec2(sv.x * c + sv.y * sn, -sv.x * sn + sv.y * c);
    if (fl) sl.x = -sl.x;
    vSunN = vec3(sl, sv.z);
    vSunL = vec3(sl * (aUV.zw - aUV.xy), sv.z);
    // scattering angle: light from the sun bent toward the eye (1 looking into the sun)
    float ct = dot(normalize(mvPosition.xyz), sv);
    const float G = 0.45;
    vPh = (1.0 - G * G) / pow(1.0 + G * G - 2.0 * G * ct, 1.5);
  } else {
    // decals lie flat (their z is up) and droplets are too small to shade: only the sun's height matters
    vSunN = vec3(0.0, 0.0, mode < 1.5 ? uSunDir.y : 1.0); vSunL = vec3(0.0, 0.0, 1.0); vPh = 1.0;
  }
  // the ramp is per instance: look it up here, not per fragment (a half row offset marks a cold drawing)
  float row = floor(aCol.x);
  vCold = fract(aCol.x) > 0.25 ? 1.0 : 0.0;
  row = (row + 0.5) / uRampRows;
  vA0 = texture2D(uRamps, vec2(0.125, row)).rgb; vA1 = texture2D(uRamps, vec2(0.375, row)).rgb;
  vE0 = texture2D(uRamps, vec2(0.625, row)).rgb; vE1 = texture2D(uRamps, vec2(0.875, row)).rgb;
  vEmit = abs(aCol.w) - 1.0;
  vA = aSR.w;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */`
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uMap; uniform vec3 uLight, uKey, uAmb, uSunDir;
varying vec2 vUv, vUv2; varying vec4 vRect; varying vec3 vSunL, vSunN; varying float vEmit, vA, vPh, vBlend, vCold;
varying vec3 vA0, vA1, vE0, vE1;
void main() {
  vec4 t = texture2D(uMap, vUv);
  // flipbook blend toward the next frame (weighted by density, so empty texels do not drag the rest down)
  if (vBlend > 0.002) {
    vec4 t2 = texture2D(uMap, vUv2);
    float a = mix(t.a, t2.a, vBlend);
    t.rgb = (t.rgb * t.a * (1.0 - vBlend) + t2.rgb * t2.a * vBlend) / max(a, 1e-4);
    t.a = a;
  }
  float dens = t.a * vA;
  if (dens < 0.004) discard;
  // the frontmost billow's surface: lit as a soft dome (light wraps round a volume)
  vec3 n = vec3(t.rg * 2.0 - 1.0, 0.0);
  n.z = sqrt(max(0.0, 1.0 - dot(n.xy, n.xy)));
  float dif = clamp((dot(n, vSunN) + 0.45) / 1.45, 0.0, 1.0);
  vec3 alb = mix(vA0, vA1, vCold > 0.5 ? t.b : 0.5);
  // the big shadow: two taps through the puff toward the sun in the drawing plane, plus its own thickness when the sun
  // is behind it. Bright media scatter light on into their shadowed side (multiple scattering).
  float od = t.a * max(0.0, -vSunL.z) * 1.4;
  if (dot(vSunL.xy, vSunL.xy) > 1e-9) {
    od += texture2D(uMap, clamp(vUv + vSunL.xy * 0.07, vRect.xy, vRect.zw)).a * 0.9;
    od += texture2D(uMap, clamp(vUv + vSunL.xy * 0.17, vRect.xy, vRect.zw)).a * 0.8;
  }
  float ms = pow(dot(alb, vec3(0.3, 0.59, 0.11)), 1.5) * 0.65;
  float sunVis = mix(exp(-od * 1.2), 1.0, ms);
  // thin wisps let the light through when back lit and scatter it forward (a silver rim); thick ones scatter evenly
  float thin = 1.0 - smoothstep(0.12, 0.75, t.a);
  float through = thin * max(0.0, -vSunN.z);
  float ph = mix(1.0, vPh, thin);
  float sunUp = smoothstep(-0.03, 0.1, uSunDir.y);
  float sky = 0.6 + 0.4 * (n.y * 0.5 + 0.5);
  vec3 lit = alb * (uKey * sunUp * sunVis * mix(dif, 1.0, through) * ph * 0.9 + uAmb * sky) * RECIPROCAL_PI * uLight;
  // heat: black-body light from the ramp's emission colours, HDR so it blooms (a cold drawing given emit glows evenly)
  float heat = (vCold > 0.5 ? t.a * 0.6 : t.b) * step(0.001, vEmit);
  vec3 em = mix(vE0, vE1, heat * heat) * heat * vEmit * 3.2;
  float glow = clamp(vEmit, 0.0, 1.0) * heat;
  gl_FragColor = vec4(lit * (1.0 - glow) + em, 1.0);
  #include <fog_fragment>
  // premultiplied: hot gas is mostly light (adds), cool smoke / spray covers
  gl_FragColor.rgb *= dens;
  gl_FragColor.a = dens * (1.0 - glow * 0.65);
}`;

const MAX = 4096;

export class Sprites {
  readonly mesh: THREE.Mesh;
  /** an overall tint on the lit (non-glowing) part (white = as the sky lights it) */
  readonly light = new THREE.Color(1, 1, 1);
  /** ground / water height for landing and riding sprites */
  ground: ((x: number, z: number) => number) | null = null;
  /** a sprite with land:2 reached the ground */
  onLand: ((x: number, y: number, z: number, size: number, ramp: number) => void) | null = null;
  /** live sprites */
  n = 0;
  private geo: THREE.InstancedBufferGeometry;
  private A: { pos: THREE.InstancedBufferAttribute; sr: THREE.InstancedBufferAttribute; uv: THREE.InstancedBufferAttribute; uv2: THREE.InstancedBufferAttribute; col: THREE.InstancedBufferAttribute; vel: THREE.InstancedBufferAttribute };
  private attrs: THREE.InstancedBufferAttribute[] = [];
  private fx: Frames[] = [];
  private p = new Float32Array(MAX * 3); private v = new Float32Array(MAX * 3);
  private grav = new Float32Array(MAX); private drag = new Float32Array(MAX); private wob = new Float32Array(MAX);
  private t = new Float32Array(MAX); private rate = new Float32Array(MAX); private life = new Float32Array(MAX); private loop = new Uint8Array(MAX);
  private size = new Float32Array(MAX); private grow = new Float32Array(MAX); private rot = new Float32Array(MAX); private spin = new Float32Array(MAX);
  private mode = new Uint8Array(MAX); private land = new Uint8Array(MAX); private flip = new Uint8Array(MAX); private ride = new Uint8Array(MAX);
  private fade = new Float32Array(MAX); private ramp = new Float32Array(MAX); private emit = new Float32Array(MAX); private anchor = new Float32Array(MAX);
  private seed = new Float32Array(MAX); private ph = new Float32Array(MAX); private alpha = new Float32Array(MAX);
  private time = 0;
  readonly atlas = fxAtlas();

  constructor() {
    const g = (this.geo = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (k: number) => new THREE.InstancedBufferAttribute(new Float32Array(MAX * k), k).setUsage(THREE.DynamicDrawUsage);
    this.A = { pos: mk(3), sr: mk(4), uv: mk(4), uv2: mk(4), col: mk(4), vel: mk(3) };
    g.setAttribute('aPos', this.A.pos); g.setAttribute('aSR', this.A.sr); g.setAttribute('aUV', this.A.uv); g.setAttribute('aUV2', this.A.uv2); g.setAttribute('aCol', this.A.col); g.setAttribute('aVel', this.A.vel);
    g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, fog: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uMap: { value: this.atlas.tex }, uRamps: { value: this.atlas.ramps }, uRampRows: { value: this.atlas.rows },
        uLight: { value: this.light }, uKey: ENV.uKeyCol, uAmb: ENV.uAmbCol, uSunDir: ENV.uLightDir,
      },
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.attrs = [this.A.pos, this.A.sr, this.A.uv, this.A.uv2, this.A.col, this.A.vel];
  }

  /** natural size of a sprite in metres */
  sizeOf(name: SpriteName) { return this.atlas.fx[name].m; }
  /** flipbook length in seconds at 24 fps */
  lengthOf(name: SpriteName) { return this.atlas.fx[name].ticks / 24; }

  spawn(name: SpriteName, x: number, y: number, z: number, o: SpOpts = {}): number {
    const F = this.atlas.fx[name];
    if (!F) return -1;
    let i = this.n;
    if (i >= MAX) i = Math.floor(Math.random() * MAX); else this.n++;
    this.fx[i] = F;
    const k3 = i * 3;
    this.p[k3] = x; this.p[k3 + 1] = y; this.p[k3 + 2] = z;
    this.v[k3] = o.vx ?? 0; this.v[k3 + 1] = o.vy ?? 0; this.v[k3 + 2] = o.vz ?? 0;
    this.grav[i] = o.grav ?? 0; this.drag[i] = o.drag ?? 0; this.wob[i] = o.wobble ?? 0;
    this.rate[i] = (o.speed ?? 1) * 24;
    this.t[i] = -(o.delay ?? 0) * this.rate[i];
    this.loop[i] = o.loop ? 1 : 0;
    this.life[i] = o.loop ? o.loop * this.rate[i] : F.ticks;
    this.size[i] = F.m * (o.scale ?? 1); this.grow[i] = o.grow ?? 1;
    this.rot[i] = o.rot ?? 0; this.spin[i] = o.spin ?? 0;
    this.mode[i] = o.mode ?? (F.flat ? 1 : 0);
    this.land[i] = o.land ?? 0; this.flip[i] = o.flip ? 1 : 0; this.ride[i] = o.ride ? 1 : 0;
    this.fade[i] = o.fade ?? 0; this.alpha[i] = o.alpha ?? 1;
    this.ramp[i] = o.ramp ? RAMP_ROW.get(o.ramp) ?? F.ramp : F.ramp;
    this.emit[i] = o.emit ?? F.emit;
    this.anchor[i] = F.anchor;
    this.seed[i] = Math.random() * 100; this.ph[i] = (o.phase ?? 0) * 24;
    return i;
  }

  clear() { this.n = 0; this.geo.instanceCount = 0; }

  update(dt: number) {
    this.time += dt;
    const A = this.A, pos = A.pos.array as Float32Array, sr = A.sr.array as Float32Array, uv = A.uv.array as Float32Array, uv2 = A.uv2.array as Float32Array, col = A.col.array as Float32Array, vel = A.vel.array as Float32Array;
    const ground = this.ground;
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      const F = this.fx[i];
      this.t[i] += dt * this.rate[i];
      const t = this.t[i];
      const k3 = i * 3;
      let dead = t >= this.life[i];
      if (t >= 0 && !dead) {
        if (this.grav[i] || this.v[k3] || this.v[k3 + 1] || this.v[k3 + 2] || this.wob[i]) {
          this.v[k3 + 1] -= this.grav[i] * dt;
          if (this.drag[i]) { const d = Math.exp(-this.drag[i] * dt); this.v[k3] *= d; this.v[k3 + 1] *= d; this.v[k3 + 2] *= d; }
          let wx = 0, wz = 0;
          if (this.wob[i]) { const s = this.seed[i]; wx = Math.sin(this.time * 2.7 + s) * this.wob[i]; wz = Math.cos(this.time * 2.1 + s * 1.7) * this.wob[i]; }
          this.p[k3] += (this.v[k3] + wx) * dt; this.p[k3 + 1] += this.v[k3 + 1] * dt; this.p[k3 + 2] += (this.v[k3 + 2] + wz) * dt;
          if (this.land[i] && ground && this.v[k3 + 1] < 0) {
            const gy = ground(this.p[k3], this.p[k3 + 2]);
            if (this.p[k3 + 1] <= gy) {
              dead = true;
              if (this.land[i] === 2 && this.onLand) this.onLand(this.p[k3], gy, this.p[k3 + 2], this.size[i], this.ramp[i]);
            }
          }
        }
        if (this.ride[i] && ground) this.p[k3 + 1] = ground(this.p[k3], this.p[k3 + 2]) + 0.08;
        this.rot[i] += this.spin[i] * dt;
      }
      if (dead) continue;
      if (w !== i) this.move(i, w);
      if (t < 0) { sr[w * 4] = 0; sr[w * 4 + 3] = 0; pos[w * 3] = pos[w * 3 + 1] = pos[w * 3 + 2] = 0; w++; continue; }
      const tt = this.loop[w] || this.ph[w] ? (t + this.ph[w]) % F.ticks : t;
      let f = 0; while (f < F.n - 1 && tt >= F.cum[f]) f++;
      // cross-fade toward the next frame through this one's hold (slow smoke stays smooth); posed flipbooks snap
      let g = f, b = 0;
      if (F.blend && F.n > 1) {
        const c0 = f ? F.cum[f - 1] : 0;
        b = Math.min(1, Math.max(0, (tt - c0) / (F.cum[f] - c0)));
        g = f + 1 < F.n ? f + 1 : this.loop[w] ? 0 : f;
        if (g === f) b = 0;
      }
      const k = t / this.life[w];
      const s = this.size[w] * (1 + (this.grow[w] - 1) * k);
      const fd = this.fade[w];
      const a = (fd > 0 ? Math.min(1, (1 - k) / fd) : 1) * this.alpha[w];
      pos[w * 3] = this.p[w * 3]; pos[w * 3 + 1] = this.p[w * 3 + 1]; pos[w * 3 + 2] = this.p[w * 3 + 2];
      vel[w * 3] = this.v[w * 3]; vel[w * 3 + 1] = this.v[w * 3 + 1]; vel[w * 3 + 2] = this.v[w * 3 + 2];
      sr[w * 4] = s; sr[w * 4 + 1] = this.rot[w]; sr[w * 4 + 2] = this.mode[w]; sr[w * 4 + 3] = a;
      uv[w * 4] = F.uv[f * 4]; uv[w * 4 + 1] = F.uv[f * 4 + 1]; uv[w * 4 + 2] = F.uv[f * 4 + 2]; uv[w * 4 + 3] = F.uv[f * 4 + 3];
      uv2[w * 4] = F.uv[g * 4]; uv2[w * 4 + 1] = F.uv[g * 4 + 1]; uv2[w * 4 + 2] = F.uv[g * 4 + 2]; uv2[w * 4 + 3] = F.uv[g * 4 + 3];
      col[w * 4] = this.ramp[w] + (F.emit > 0 ? 0 : 0.5); col[w * 4 + 1] = b; col[w * 4 + 2] = this.anchor[w];
      col[w * 4 + 3] = (this.emit[w] + 1) * (this.flip[w] ? -1 : 1);
      w++;
    }
    this.n = w;
    this.geo.instanceCount = w;
    for (const at of this.attrs) { at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(1, w) * at.itemSize); at.needsUpdate = true; }
  }

  private move(i: number, w: number) {
    this.fx[w] = this.fx[i];
    for (let k = 0; k < 3; k++) { this.p[w * 3 + k] = this.p[i * 3 + k]; this.v[w * 3 + k] = this.v[i * 3 + k]; }
    this.grav[w] = this.grav[i]; this.drag[w] = this.drag[i]; this.wob[w] = this.wob[i];
    this.t[w] = this.t[i]; this.rate[w] = this.rate[i]; this.life[w] = this.life[i]; this.loop[w] = this.loop[i];
    this.size[w] = this.size[i]; this.grow[w] = this.grow[i]; this.rot[w] = this.rot[i]; this.spin[w] = this.spin[i];
    this.mode[w] = this.mode[i]; this.land[w] = this.land[i]; this.flip[w] = this.flip[i]; this.ride[w] = this.ride[i];
    this.fade[w] = this.fade[i]; this.ramp[w] = this.ramp[i]; this.emit[w] = this.emit[i]; this.anchor[w] = this.anchor[i]; this.seed[w] = this.seed[i]; this.ph[w] = this.ph[i]; this.alpha[w] = this.alpha[i];
  }

  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
