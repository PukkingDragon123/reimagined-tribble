// WEATHER: clear / breezy / rain / storm / fog, eased over time. Drives ENV (wind, storm, rain, cloud, fog) for the sky
// and the ocean (ocean.setWeather), and draws its own: camera-local pixel rain streaks (1px lines), raindrop hits on the
// water (fx 'rain_hit'), lightning bolts with a sky flash + engine.flash + audio.sfx('thunder') delayed by distance,
// low fog banks hugging the sea, gusting wind with anime wind lines in a blow.
//
//   const weather = createWeather(scene, { sky, ocean });
//   weather.set('storm', 8);            // ease into a storm over 8 s
//   update: weather.update(dt, camera); // before sky.update / ocean.update
import * as THREE from 'three';
import { engine } from '../core/engine';
import { audio } from '../core/audio';
import { ENV, type Sky } from './sky';
import type { Ocean } from './ocean';
import { fx } from './fx';
import { WIND } from './toon';
import { clamp, lerp, valueNoise } from '../core/util';

export type WeatherKind = 'clear' | 'breezy' | 'rain' | 'storm' | 'fog';
/** wind lines: count x segments */
const LN = 14, LS = 24;
export interface WeatherState { wind: number; storm: number; rain: number; cloud: number; fog: number; gust: number; lightning: number; lines: number }
export const WEATHER_DEFS: Record<WeatherKind, WeatherState> = {
  clear: { wind: 3.5, storm: 0, rain: 0, cloud: 0.2, fog: 0, gust: 0.12, lightning: 0, lines: 0 },
  breezy: { wind: 8.5, storm: 0.06, rain: 0, cloud: 0.32, fog: 0, gust: 0.45, lightning: 0, lines: 0.12 },
  rain: { wind: 9, storm: 0.38, rain: 0.8, cloud: 0.9, fog: 0.12, gust: 0.4, lightning: 0.12, lines: 0 },
  storm: { wind: 17, storm: 1, rain: 1, cloud: 1, fog: 0.18, gust: 0.85, lightning: 1, lines: 1 },
  fog: { wind: 2, storm: 0, rain: 0, cloud: 0.6, fog: 1, gust: 0.05, lightning: 0, lines: 0 },
};

// ------------------------------------------------------------------------------------------------ rain streaks
const RAIN_N = 2600;
const RAIN_VS = /* glsl */`
attribute vec4 aSeed; attribute float aEnd;
uniform vec3 uOrigin, uBox, uVel; uniform float uTime, uLen, uK;
varying float vA;
void main() {
  vec3 base = uOrigin - uBox * 0.5;
  vec3 p = aSeed.xyz * uBox + uVel * uTime * (0.85 + aSeed.w * 0.3);
  p = base + mod(p - base, uBox);
  p -= normalize(uVel) * uLen * (0.6 + aSeed.w * 0.8) * aEnd;
  vA = step(aSeed.w, uK) * (1.0 - aEnd * 0.6);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  if (vA < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const RAIN_FS = /* glsl */`
uniform vec3 uCol; uniform float uFlash; varying float vA;
void main() { gl_FragColor = vec4(uCol + uFlash * vec3(0.8, 0.85, 1.0), vA * 0.55); }`;

// ------------------------------------------------------------------------------------------------ fog banks
const FOG_N = 26;
const FOG_VS = /* glsl */`
attribute vec4 aF; // azimuth, distance, width, seed
uniform vec3 uCam; uniform float uTime, uDrift;
varying vec2 vUv; varying float vSeed;
void main() {
  float az = aF.x + uTime * uDrift * (0.5 + aF.w);
  vec3 c = vec3(uCam.x + sin(az) * aF.y, 0.0, uCam.z + cos(az) * aF.y);
  vec3 right = normalize(vec3(cos(az), 0.0, -sin(az)));
  float w = aF.z, h = w * 0.22;
  vec3 p = c + right * position.x * w + vec3(0.0, 1.0, 0.0) * (position.y + 0.5) * h;
  vUv = position.xy + 0.5; vSeed = aF.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FOG_FS = /* glsl */`
uniform vec3 uCol, uTop; uniform float uK, uTime;
varying vec2 vUv; varying float vSeed;
float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  vec2 q = vUv;
  // a lumpy bank: a billowing top edge, soft ends, flat on the water
  float top = 0.55 + (vn(vec2(q.x * 7.0 + vSeed * 13.0, uTime * 0.05)) - 0.5) * 0.5 + (vn(vec2(q.x * 19.0 + vSeed * 7.0, 1.0)) - 0.5) * 0.18;
  float ends = smoothstep(0.0, 0.22, q.x) * smoothstep(1.0, 0.78, q.x);
  float body = (top - q.y) * ends;
  if (body < 0.0) discard;
  float a = body > 0.22 ? 0.62 : body > 0.08 ? 0.42 : 0.22;
  gl_FragColor = vec4(mix(uCol, uTop, step(0.2, q.y) * 0.5), a * uK);
}`;

// ------------------------------------------------------------------------------------------------ the Weather
export class Weather {
  kind: WeatherKind = 'clear';
  /** current (eased) values */
  readonly now: WeatherState = { ...WEATHER_DEFS.clear };
  private from: WeatherState = { ...WEATHER_DEFS.clear };
  private to: WeatherState = { ...WEATHER_DEFS.clear };
  private t = 1; private dur = 1;
  /** prevailing wind bearing (rad, xz) */
  windAngle = 0.6;
  readonly wind = new THREE.Vector2();
  private time = 0;
  private rain: THREE.LineSegments;
  private rainU: Record<string, THREE.IUniform>;
  private fogMesh: THREE.Mesh;
  private fogU: Record<string, THREE.IUniform>;
  private bolt: THREE.Mesh;
  private boltT = 0; private nextBolt = 6;
  private lines: THREE.Mesh; private lineData: { x: number; y: number; z: number; age: number; life: number; len: number; amp: number; ph: number; r: number }[] = [];
  private lineGeo: THREE.BufferGeometry;
  private rainHitAcc = 0;
  private sky: Sky | null; private ocean: Ocean | null;
  private _cam = new THREE.Vector3(); private _fwd = new THREE.Vector3();

  constructor(readonly scene: THREE.Scene, o: { sky?: Sky; ocean?: Ocean; kind?: WeatherKind } = {}) {
    this.sky = o.sky ?? null; this.ocean = o.ocean ?? null;
    // rain
    const seed = new Float32Array(RAIN_N * 2 * 4), end = new Float32Array(RAIN_N * 2), pos = new Float32Array(RAIN_N * 2 * 3);
    for (let i = 0; i < RAIN_N; i++) {
      const s = [Math.random(), Math.random(), Math.random(), Math.random()];
      seed.set(s, i * 8); seed.set(s, i * 8 + 4); end[i * 2] = 0; end[i * 2 + 1] = 1;
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    rg.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.rainU = { uOrigin: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(44, 26, 44) }, uVel: { value: new THREE.Vector3(2, -22, 1) }, uTime: { value: 0 }, uLen: { value: 1.1 }, uK: { value: 0 }, uCol: { value: new THREE.Color(0.62, 0.7, 0.82) }, uFlash: ENV.uLightning };
    this.rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({ uniforms: this.rainU, vertexShader: RAIN_VS, fragmentShader: RAIN_FS, transparent: true, depthWrite: false, fog: false }));
    this.rain.frustumCulled = false; this.rain.renderOrder = 20; this.rain.userData.noInk = true; this.rain.visible = false;
    scene.add(this.rain);
    // fog banks
    const fg = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1); fg.index = q.index; fg.setAttribute('position', q.attributes.position);
    const af = new Float32Array(FOG_N * 4);
    for (let i = 0; i < FOG_N; i++) af.set([(i / FOG_N) * Math.PI * 2 + Math.random() * 0.3, 70 + Math.random() * 260, 80 + Math.random() * 120, Math.random()], i * 4);
    fg.setAttribute('aF', new THREE.InstancedBufferAttribute(af, 4)); fg.instanceCount = FOG_N;
    this.fogU = { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uDrift: { value: 0.004 }, uCol: { value: new THREE.Color() }, uTop: { value: new THREE.Color() }, uK: { value: 0 } };
    this.fogMesh = new THREE.Mesh(fg, new THREE.ShaderMaterial({ uniforms: this.fogU, vertexShader: FOG_VS, fragmentShader: FOG_FS, transparent: true, depthWrite: false, fog: false }));
    this.fogMesh.frustumCulled = false; this.fogMesh.renderOrder = 15; this.fogMesh.visible = false; this.fogMesh.userData.noInk = true;
    scene.add(this.fogMesh);
    // lightning bolt (rebuilt per strike)
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6.4, 8), fog: false, side: THREE.DoubleSide, toneMapped: false }));
    this.bolt.frustumCulled = false; this.bolt.visible = false; this.bolt.renderOrder = 5; this.bolt.userData.noInk = true;
    scene.add(this.bolt);
    // wind lines (camera-facing ribbons, rebuilt on the CPU: LN x LS segments)
    this.lineGeo = new THREE.BufferGeometry();
    this.lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LN * (LS + 1) * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.lineGeo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(LN * (LS + 1) * 2), 1).setUsage(THREE.DynamicDrawUsage));
    const li: number[] = [];
    for (let l = 0; l < LN; l++) for (let s = 0; s < LS; s++) { const a = (l * (LS + 1) + s) * 2; li.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.lineGeo.setIndex(li);
    this.lines = new THREE.Mesh(this.lineGeo, new THREE.ShaderMaterial({
      vertexShader: 'attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main(){ if (vA < 0.02) discard; gl_FragColor = vec4(vec3(0.95, 0.98, 1.0), vA > 0.5 ? 0.8 : 0.5); }',
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    }));
    this.lines.frustumCulled = false; this.lines.renderOrder = 21; this.lines.userData.noInk = true;
    for (let i = 0; i < LN; i++) this.lineData.push({ x: 0, y: 0, z: 0, age: 1, life: 0, len: 0, amp: 0, ph: 0, r: 0 });
    scene.add(this.lines);
    this.set(o.kind ?? 'clear', 0);
  }

  /** Ease to a weather over `sec` seconds (0 = instantly). */
  set(kind: WeatherKind, sec = 6) {
    this.kind = kind;
    Object.assign(this.from, this.now);
    Object.assign(this.to, WEATHER_DEFS[kind]);
    this.dur = Math.max(0.001, sec); this.t = sec <= 0 ? this.dur : 0;
    if (sec <= 0) { Object.assign(this.now, this.to); this.push(0); this.ocean?.snapWeather(); }
  }
  /** Strike lightning now (dist m from the camera, random if omitted). */
  strike(dist?: number) { this.boltT = 0.0001; this.makeBolt(dist ?? 250 + Math.random() * 600); }

  update(dt: number, camera?: THREE.Camera) {
    this.time += dt;
    // ---- ease the state
    if (this.t < this.dur) { this.t = Math.min(this.dur, this.t + dt); }
    const k = this.t / this.dur, e = k * k * (3 - 2 * k);
    const n = this.now as any, f = this.from as any, to = this.to as any;
    for (const key in to) n[key] = lerp(f[key], to[key], e);
    this.push(dt);
    const cam = camera ?? engine.camera;
    if (!cam) return;
    cam.getWorldPosition(this._cam); cam.getWorldDirection(this._fwd); this._fwd.y = 0; if (this._fwd.lengthSq() < 1e-6) this._fwd.set(0, 0, -1); this._fwd.normalize();
    // ---- rain
    const rk = this.now.rain;
    this.rain.visible = rk > 0.01 && ENV.underwater <= 0;
    if (this.rain.visible) {
      const w = this.wind;
      (this.rainU.uOrigin.value as THREE.Vector3).copy(this._cam);
      (this.rainU.uVel.value as THREE.Vector3).set(w.x * 0.7, -20 - this.now.storm * 6, w.y * 0.7);
      this.rainU.uTime.value = this.time; this.rainU.uK.value = rk; this.rainU.uLen.value = 0.9 + this.now.storm * 0.8;
      (this.rainU.uCol.value as THREE.Color).copy(ENV.uSkyHor.value).lerp(_white, 0.35).multiplyScalar(0.8 + ENV.uDay.value * 0.3);
      // drops hitting the water round the camera
      if (this.ocean) {
        this.rainHitAcc += dt * rk * 26;
        while (this.rainHitAcc > 1) {
          this.rainHitAcc -= 1;
          const a = Math.random() * Math.PI * 2, d = 2 + Math.random() * 16;
          _p.set(this._cam.x + Math.cos(a) * d, 0, this._cam.z + Math.sin(a) * d);
          _p.y = this.ocean.heightAt(_p.x, _p.z);
          if (_p.y < this._cam.y - 0.5) fx.play('rain_hit', _p, { scale: 0.8 + Math.random() * 0.5 });
        }
      }
    }
    // ---- fog banks
    const fk = this.now.fog;
    this.fogMesh.visible = fk > 0.02;
    if (this.fogMesh.visible) {
      (this.fogU.uCam.value as THREE.Vector3).copy(this._cam);
      this.fogU.uTime.value = this.time; this.fogU.uK.value = fk;
      (this.fogU.uCol.value as THREE.Color).copy(ENV.uFogCol.value);
      (this.fogU.uTop.value as THREE.Color).copy(ENV.uFogCol.value).lerp(ENV.uSkyHor.value, 0.5).multiplyScalar(1.06);
    }
    // ---- lightning
    if (this.now.lightning > 0.05) {
      this.nextBolt -= dt * this.now.lightning;
      if (this.nextBolt <= 0) { this.nextBolt = 3 + Math.random() * 9; this.strike(); }
    }
    if (this.boltT > 0) {
      this.boltT += dt;
      const on = this.boltT < 0.07 || (this.boltT > 0.11 && this.boltT < 0.2) || (this.boltT > 0.26 && this.boltT < 0.3);
      this.bolt.visible = on;
      if (this.boltT > 0.34) { this.boltT = 0; this.bolt.visible = false; }
    }
    ENV.uLightning.value = Math.max(0, ENV.uLightning.value - dt * 2.6);
    // ---- wind lines in a blow
    this.updateLines(dt);
  }

  /** write the eased state into ENV + the ocean */
  private push(dt: number) {
    const s = this.now;
    // the wind wanders and gusts
    this.windAngle += (valueNoise(this.time * 0.05, 3.3) - 0.5) * dt * 0.12;
    const gust = clamp((valueNoise(this.time * 0.35, 7.7) - 0.35) * 1.6) * s.gust;
    ENV.gust = gust;
    const speed = s.wind * (1 + gust * 0.5);
    this.wind.set(Math.cos(this.windAngle), Math.sin(this.windAngle)).multiplyScalar(speed);
    ENV.uWind.value.copy(this.wind);
    ENV.uStorm.value = s.storm; ENV.uRain.value = s.rain; ENV.uCloud.value = s.cloud; ENV.fogK = s.fog;
    // the shared sway wind (palms, sails, flags): unit direction + 0..1 strength
    WIND.dir.value.set(Math.cos(this.windAngle), Math.sin(this.windAngle));
    WIND.strength.value = clamp(0.12 + s.wind / 20 + s.storm * 0.25 + gust * 0.15);
    this.ocean?.setWeather({ wind: _w2.set(Math.cos(this.windAngle), Math.sin(this.windAngle)).multiplyScalar(s.wind), storm: s.storm, rain: s.rain });
  }

  private makeBolt(dist: number) {
    const a = Math.random() * Math.PI * 2;
    const x0 = this._cam.x + Math.cos(a) * dist, z0 = this._cam.z + Math.sin(a) * dist;
    const pts: THREE.Vector3[][] = [];
    const trunk: THREE.Vector3[] = [];
    let x = x0, y = 230 + Math.random() * 60, z = z0;
    const steps = 22;
    for (let i = 0; i <= steps; i++) {
      trunk.push(new THREE.Vector3(x, y, z));
      y -= (y - 0) / (steps - i + 1); x += (Math.random() - 0.5) * 22; z += (Math.random() - 0.5) * 22;
    }
    pts.push(trunk);
    for (let b = 0; b < 3; b++) {
      const s0 = 3 + Math.floor(Math.random() * 12), br: THREE.Vector3[] = [trunk[s0].clone()];
      let p = trunk[s0].clone();
      for (let i = 0; i < 5; i++) { p = p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 30, -14 - Math.random() * 14, (Math.random() - 0.5) * 30)); br.push(p); }
      pts.push(br);
    }
    // ribbons facing the camera
    const pos: number[] = [], idx: number[] = [];
    const toCam = new THREE.Vector3();
    for (const [bi, line] of pts.entries()) {
      const wdt = (bi === 0 ? 2.6 : 1.2) * (dist / 400);
      const base = pos.length / 3;
      for (let i = 0; i < line.length; i++) {
        const p = line[i], nx = line[Math.min(line.length - 1, i + 1)], pv = line[Math.max(0, i - 1)];
        const tan = nx.clone().sub(pv).normalize();
        toCam.copy(this._cam).sub(p).normalize();
        const side = tan.clone().cross(toCam).normalize().multiplyScalar(wdt * (1 - i / line.length * 0.5));
        pos.push(p.x + side.x, p.y + side.y, p.z + side.z, p.x - side.x, p.y - side.y, p.z - side.z);
        if (i < line.length - 1) { const v = base + i * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
      }
    }
    const g = this.bolt.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeBoundingSphere();
    this.bolt.visible = true;
    const near = clamp(1 - (dist - 200) / 800);
    ENV.uLightning.value = 0.55 + near * 0.45;
    engine.flash(0xe6ecff, 0.18 + near * 0.3, 7);
    audio.sfx('thunder', { vol: 0.5 + near * 0.5, delay: dist / 343 });
  }

  /** a wind line's path at s (0..1): a gentle wave down the wind, ending in one loop-the-loop (anime wind) */
  private linePt(L: { x: number; y: number; z: number; len: number; amp: number; ph: number; r: number }, s: number, drift: number, wx: number, wz: number, out: THREE.Vector3) {
    const S0 = 0.72;
    const sw = Math.min(s, S0);
    let along = sw * L.len + drift, up = Math.sin(sw * 5.2 + L.ph) * L.amp;
    if (s > S0) {
      const th = ((s - S0) / (1 - S0)) * Math.PI * 1.85;
      along += Math.sin(th) * L.r; up += (1 - Math.cos(th)) * L.r;
    }
    return out.set(L.x + wx * along, L.y + up, L.z + wz * along);
  }

  private updateLines(dt: number) {
    const k = this.now.lines, P = this.lineGeo.attributes.position.array as Float32Array, A = this.lineGeo.attributes.aA.array as Float32Array;
    const wl = this.wind.length() || 1, wx = this.wind.x / wl, wz = this.wind.y / wl;
    let vis = false;
    for (let li = 0; li < LN; li++) {
      const L = this.lineData[li];
      L.age += dt;
      if (L.age > L.life) {
        if (k > 0.05 && Math.random() < dt * k * 0.9) {
          // in view, 10-34 m ahead, low over the water (round the ship, never across the sky)
          const d = 10 + Math.random() * 24, sx = (Math.random() - 0.5) * d * 0.9;
          L.x = this._cam.x + this._fwd.x * d + this._fwd.z * sx - wx * 4; L.z = this._cam.z + this._fwd.z * d - this._fwd.x * sx - wz * 4;
          L.y = (this.ocean ? this.ocean.level : 0) + 1.2 + Math.random() * 5;
          L.age = 0; L.life = 1.1 + Math.random() * 0.7; L.len = 5 + Math.random() * 5; L.amp = 0.12 + Math.random() * 0.25; L.ph = Math.random() * 6;
          L.r = 0.35 + Math.random() * 0.35;
        } else { for (let s = 0; s <= LS; s++) { A[(li * (LS + 1) + s) * 2] = 0; A[(li * (LS + 1) + s) * 2 + 1] = 0; } continue; }
      }
      vis = true;
      // draws on (the head runs out and through the loop), then the tail chases it in
      const tl = L.age / L.life, head = Math.min(1, tl * 2.1), tail = clamp(tl * 2.1 - 1.05);
      const drift = wl * 0.35 * L.age, w = 0.035;
      for (let s = 0; s <= LS; s++) {
        const u = s / LS, sp = lerp(tail, head, u);
        this.linePt(L, sp, drift, wx, wz, _a);
        this.linePt(L, Math.min(1, sp + 0.01), drift, wx, wz, _b);
        this.linePt(L, Math.max(0, sp - 0.01), drift, wx, wz, _c);
        _b.sub(_c); // tangent
        _c.copy(this._cam).sub(_a);
        _b.cross(_c); const bl = _b.length() || 1;
        const taper = Math.sin(Math.PI * u) * (head - tail > 0.02 ? 1 : 0);
        _b.multiplyScalar((w * (0.35 + 0.65 * taper)) / bl);
        const o = (li * (LS + 1) + s) * 6;
        P[o] = _a.x + _b.x; P[o + 1] = _a.y + _b.y; P[o + 2] = _a.z + _b.z;
        P[o + 3] = _a.x - _b.x; P[o + 4] = _a.y - _b.y; P[o + 5] = _a.z - _b.z;
        const fade = taper > 0.12 ? 1 : 0.4;
        A[(li * (LS + 1) + s) * 2] = fade; A[(li * (LS + 1) + s) * 2 + 1] = fade;
      }
    }
    this.lines.visible = vis;
    if (vis) { this.lineGeo.attributes.position.needsUpdate = true; this.lineGeo.attributes.aA.needsUpdate = true; }
  }

  dispose() {
    for (const m of [this.rain, this.fogMesh, this.bolt, this.lines]) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
  }
}
const _white = new THREE.Color(1, 1, 1), _p = new THREE.Vector3(), _w2 = new THREE.Vector2(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

/** Create weather for a scene; link the sky and ocean so one call drives all three. */
export function createWeather(scene: THREE.Scene, o: { sky?: Sky; ocean?: Ocean; kind?: WeatherKind } = {}) { return new Weather(scene, o); }
