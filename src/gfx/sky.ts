// SKY + LIGHT. A painted anime sky (gradient dome, sun and moon discs, stars, overcast layer) with cel-shaded cumulus
// billboards round the horizon, and the light rig it implies: a key DirectionalLight (sun by day, moon by night) whose
// shadow frustum follows sky.setFocus() (texel-snapped, no shimmer), a HemisphereLight (sky over sea bounce), a cool
// fill, scene.fog, the TOON uniforms (rim + shadow tint) and engine.grading(). Time of day 0..24h blends hand-made
// presets (night, dawn, morning, day, golden, dusk); weather (ENV.storm / ENV.fogK) pulls everything toward slate.
//
//   const sky = createSky(scene);          // adds dome, clouds, lights, fog
//   sky.setTime(17.5);                     // golden hour
//   sky.setFocus(ship.position, 40);       // crisp shadows round the action
//   update: sky.update(dt, camera);
//
// ENV is the shared hub the ocean, weather and fx read (uniform objects are shared by reference with their shaders).
import * as THREE from 'three';
import { engine } from '../core/engine';
import { settings } from '../core/settings';
import { TOON } from './toon';
import { clamp, lerp, smooth } from '../core/util';

const C = (h: string | number) => new THREE.Color(h as any);

// ------------------------------------------------------------------------------------------------ the shared env
/** What the ocean / weather / fx need from the sky (and from each other). Uniform objects are shared by reference. */
/** what the rest of gfx needs from the live ocean (gfx/ocean.ts Ocean implements it) */
export interface OceanLike {
  heightAt(x: number, z: number): number;
  splash?(p: THREE.Vector3, size?: number): void;
  addWake?(pos: THREE.Vector3, dir: THREE.Vector3 | THREE.Vector2, width: number, strength: number, length?: number): void;
}
export const ENV = {
  uTime: { value: 0 },
  /** direction TO the sun (true, may be below the horizon) */
  uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.4).normalize() },
  /** direction TO the active key light (sun by day, moon by night), elevation clamped for shading */
  uLightDir: { value: new THREE.Vector3(0.3, 0.8, 0.4).normalize() },
  /** what glints on the water: the sun disc colour by day, moon silver by night (linear, HDR) */
  uGlintCol: { value: new THREE.Color(4, 3.6, 3) },
  /** key light colour * intensity (linear) */
  uKeyCol: { value: new THREE.Color(3, 2.9, 2.7) },
  /** ambient (hemisphere sky) colour * intensity (linear) */
  uAmbCol: { value: new THREE.Color(0.5, 0.7, 1.0) },
  uSkyZen: { value: C('#1a58c8') }, uSkyHi: { value: C('#2f7ee8') }, uSkyMid: { value: C('#5aa8f4') },
  uSkyLow: { value: C('#9fd4fa') }, uSkyHor: { value: C('#dff3fa') },
  uCloudLit: { value: C('#f8fbff') }, uCloudShade: { value: C('#8ea4d8') },
  /** sea palette tint (multiplies the ocean's ramp) and desaturation (storms) */
  uSeaTint: { value: C('#ffffff') }, uSeaDesat: { value: 0 },
  uFogCol: { value: C('#d6eef8') },
  /** 1 full day .. 0 night */
  uDay: { value: 1 },
  uStorm: { value: 0 }, uRain: { value: 0 }, uCloud: { value: 0.25 }, uLightning: { value: 0 },
  /** wind (m/s, xz) */
  uWind: { value: new THREE.Vector2(4, 1.5) },
  /** extra fog (0..1) from the weather (fog banks) */
  fogK: 0,
  hour: 12,
  /** metres the camera is below the sea surface (0 = above) */
  underwater: 0,
  /** the live ocean (fx floats debris on it) */
  ocean: null as null | OceanLike,
  /** gust 0..1 (weather) */
  gust: 0,
};

// ------------------------------------------------------------------------------------------------ presets
interface Look {
  zen: string; hi: string; mid: string; low: string; hor: string; glow: string; disc: string;
  cloud: [string, string, string, string]; // shadow, mid, lit, rim
  key: string; keyK: number; hemiSky: string; hemiGnd: string; hemiK: number; fill: string; fillK: number;
  fog: string; fogDen: number;
  rim: string; rimK: number; shTint: string; shAmt: number;
  sat: number; contrast: number; tint: [number, number, number]; exposure: number; bloom: number; vignette: number;
  sea: string; seaDesat: number; stars: number;
}
const L = (o: Look) => o;
const NIGHT = L({
  zen: '#070b26', hi: '#0f1640', mid: '#18205a', low: '#24306c', hor: '#33457e', glow: '#7088d0', disc: '#dfe8ff',
  cloud: ['#121634', '#1e2552', '#36437e', '#7e95d6'],
  key: '#8ea6ff', keyK: 0.75, hemiSky: '#3a52a8', hemiGnd: '#0a2240', hemiK: 0.7, fill: '#6a52b0', fillK: 0.18,
  fog: '#1e2a58', fogDen: 0.0009, rim: '#9fb6ff', rimK: 0.45, shTint: '#22246a', shAmt: 0.5,
  sat: 1.08, contrast: 1.05, tint: [0.88, 0.94, 1.12], exposure: 1.05, bloom: 0.55, vignette: 0.4,
  sea: '#4a5ca8', seaDesat: 0.0, stars: 1,
});
const DAWN = L({
  zen: '#2a3a8c', hi: '#5e64b4', mid: '#cc88b0', low: '#ffae94', hor: '#ffd4a8', glow: '#ffe2b4', disc: '#fff2d8',
  cloud: ['#6a5a9e', '#b47eb0', '#ffb49a', '#fff0dc'],
  key: '#ffb08a', keyK: 1.7, hemiSky: '#8a98e0', hemiGnd: '#235a74', hemiK: 0.7, fill: '#7a76d0', fillK: 0.28,
  fog: '#e2b2b0', fogDen: 0.0008, rim: '#ffcab0', rimK: 0.5, shTint: '#463a8c', shAmt: 0.38,
  sat: 1.12, contrast: 1.05, tint: [1.04, 0.98, 0.98], exposure: 1.02, bloom: 0.45, vignette: 0.34,
  sea: '#c8b8d8', seaDesat: 0, stars: 0.25,
});
const MORNING = L({
  zen: '#1f5ccc', hi: '#3c86e6', mid: '#6cb4f2', low: '#ace0fa', hor: '#e2f4f6', glow: '#fff4dc', disc: '#fffaf0',
  cloud: ['#8496d0', '#c2d0f0', '#f6f8ff', '#ffffff'],
  key: '#fff0d8', keyK: 2.7, hemiSky: '#8cbcff', hemiGnd: '#1a6a84', hemiK: 0.85, fill: '#6a92e2', fillK: 0.3,
  fog: '#cfe8f4', fogDen: 0.00048, rim: '#fff2de', rimK: 0.35, shTint: '#384a8c', shAmt: 0.3,
  sat: 1.12, contrast: 1.06, tint: [1.0, 1.0, 1.0], exposure: 1.0, bloom: 0.32, vignette: 0.3,
  sea: '#ffffff', seaDesat: 0, stars: 0,
});
const DAY = L({
  zen: '#1650c4', hi: '#2a78e6', mid: '#56a6f4', low: '#9ad4fa', hor: '#dcf2fa', glow: '#ffffff', disc: '#ffffff',
  cloud: ['#8aa0d8', '#c8d6f2', '#f8fbff', '#ffffff'],
  key: '#fff6ea', keyK: 3.0, hemiSky: '#8ac0ff', hemiGnd: '#18708e', hemiK: 0.9, fill: '#6a9ae8', fillK: 0.3,
  fog: '#d4ecf8', fogDen: 0.00042, rim: '#fff6ea', rimK: 0.32, shTint: '#344c90', shAmt: 0.28,
  sat: 1.14, contrast: 1.06, tint: [1.0, 1.0, 0.99], exposure: 1.0, bloom: 0.3, vignette: 0.3,
  sea: '#ffffff', seaDesat: 0, stars: 0,
});
const AFTERNOON = L({
  ...DAY, zen: '#1a4cb8', hi: '#3478e0', mid: '#66aaf0', low: '#b0d8f4', hor: '#f2eedc', glow: '#fff2d0',
  cloud: ['#8c94cc', '#cccaea', '#fff6ec', '#ffffff'], key: '#ffecc8', keyK: 2.95, fog: '#e2ead8',
  tint: [1.02, 1.0, 0.97], sea: '#fffaf0',
});
const GOLDEN = L({
  zen: '#28469e', hi: '#5466bc', mid: '#c486b0', low: '#ffa874', hor: '#ffcc86', glow: '#fff0b0', disc: '#fff4d0',
  cloud: ['#6e54a0', '#c4729c', '#ffa868', '#fff0c0'],
  key: '#ffae5e', keyK: 2.85, hemiSky: '#8a8edc', hemiGnd: '#24586e', hemiK: 0.75, fill: '#7468d8', fillK: 0.32,
  fog: '#eebc8e', fogDen: 0.0006, rim: '#ffc888', rimK: 0.6, shTint: '#463a9a', shAmt: 0.42,
  sat: 1.16, contrast: 1.07, tint: [1.06, 0.99, 0.92], exposure: 1.03, bloom: 0.45, vignette: 0.34,
  sea: '#f4e0cc', seaDesat: 0, stars: 0,
});
const DUSK = L({
  zen: '#161c56', hi: '#302c80', mid: '#7c4490', low: '#d85a78', hor: '#ff9470', glow: '#ffae80', disc: '#ffd0a0',
  cloud: ['#2e2456', '#6a3474', '#d8606c', '#ffb48c'],
  key: '#ff8a68', keyK: 1.35, hemiSky: '#5a5ab4', hemiGnd: '#16385a', hemiK: 0.7, fill: '#6a48b4', fillK: 0.26,
  fog: '#9c5e88', fogDen: 0.0007, rim: '#ff9a8a', rimK: 0.55, shTint: '#36287a', shAmt: 0.46,
  sat: 1.12, contrast: 1.05, tint: [1.04, 0.95, 1.0], exposure: 1.02, bloom: 0.52, vignette: 0.36,
  sea: '#9a84b8', seaDesat: 0, stars: 0.35,
});
/** keyframes by hour (cyclic) */
const KEYS: [number, Look][] = [[0, NIGHT], [4.6, NIGHT], [5.8, DAWN], [7.6, MORNING], [11, DAY], [14.5, DAY], [16.3, AFTERNOON], [17.7, GOLDEN], [19.0, DUSK], [20.3, NIGHT], [24, NIGHT]];
const STORM = L({
  zen: '#28323c', hi: '#34404a', mid: '#424e58', low: '#525e66', hor: '#667278', glow: '#a0aab0', disc: '#e8eef0',
  cloud: ['#1a2128', '#2a343c', '#46525a', '#76848c'],
  key: '#b8c6d0', keyK: 1.2, hemiSky: '#6a7c8c', hemiGnd: '#1a2c34', hemiK: 0.9, fill: '#5a6a7c', fillK: 0.22,
  fog: '#58666e', fogDen: 0.0024, rim: '#c4d2dc', rimK: 0.25, shTint: '#2a3a4a', shAmt: 0.35,
  sat: 0.84, contrast: 1.08, tint: [0.96, 1.0, 1.03], exposure: 0.98, bloom: 0.28, vignette: 0.42,
  sea: '#8a9aa0', seaDesat: 0.55, stars: 0,
});
/** fog weather: a pale, milky haze */
const FOGGY = { fog: '#b4c4c8', fogDen: 0.0075, sat: 0.86, hor: '#c4d0d0', low: '#b8c8cc' };

// a working Look whose colours are THREE.Colors (blended every frame, no allocation)
type CLook = { [K in keyof Look]: Look[K] extends string ? THREE.Color : Look[K] extends [string, string, string, string] ? THREE.Color[] : Look[K] extends [number, number, number] ? number[] : number };
function toC(l: Look): CLook {
  const o: any = {};
  for (const k in l) {
    const v = (l as any)[k];
    o[k] = typeof v === 'string' ? C(v) : Array.isArray(v) ? (typeof v[0] === 'string' ? v.map(C) : v.slice()) : v;
  }
  return o;
}
const KEYS_C = KEYS.map(([h, l]) => [h, toC(l)] as [number, CLook]);
const STORM_C = toC(STORM);
function blend(out: CLook, a: CLook, b: CLook, t: number) {
  for (const k in a) {
    const va = (a as any)[k], vb = (b as any)[k];
    if (va instanceof THREE.Color) (out as any)[k].copy(va).lerp(vb, t);
    else if (Array.isArray(va)) { const o = (out as any)[k]; for (let i = 0; i < va.length; i++) { if (va[i] instanceof THREE.Color) o[i].copy(va[i]).lerp(vb[i], t); else o[i] = lerp(va[i], vb[i], t); } }
    else (out as any)[k] = lerp(va, vb, t);
  }
}
function mixInto(out: CLook, b: CLook, t: number) { if (t > 1e-4) blend(out, out, b, t); }

// ------------------------------------------------------------------------------------------------ dome shader
const DOME_VS = /* glsl */`
uniform float uRadius;
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * viewMatrix * vec4(cameraPosition + position * uRadius, 1.0);
  gl_Position = p.xyww; gl_Position.z = p.w * 0.99999;
}`;
const DOME_FS = /* glsl */`
uniform vec3 uZen, uHi, uMid, uLow, uHor, uGlow, uDisc, uSeaFar, uCloudA, uCloudB, uCloudC, uMoonCol;
uniform vec3 uSunDir, uMoonDir;
uniform float uTime, uStars, uOver, uLightning, uDay, uSunSize;
uniform vec2 uWind;
varying vec3 vDir;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  vec3 d = normalize(vDir);
  float e = degrees(asin(clamp(d.y, -1.0, 1.0)));
  // the painted gradient: a hot horizon band, a warm low band, the mid colour, the high blue, the zenith
  vec3 c = mix(uHor, uLow, smoothstep(0.0, 4.0, e));
  c = mix(c, uMid, smoothstep(2.5, 11.0, e));
  c = mix(c, uHi, smoothstep(9.0, 26.0, e));
  c = mix(c, uZen, smoothstep(22.0, 70.0, e));
  // below the horizon: the far sea (whatever is not covered by the ocean mesh reads as more sea)
  if (e < 0.0) c = mix(uHor, uSeaFar, smoothstep(0.0, -2.5, e));
  // sun glow, disc and a thin halo ring (anime): big and soft near the horizon
  float s = max(0.0, dot(d, uSunDir));
  float up = smoothstep(-6.0, 2.0, degrees(asin(uSunDir.y)));
  c += uGlow * (pow(s, 48.0) * 0.6 + pow(s, 9.0) * 0.28 + pow(s, 2.5) * 0.08) * up * (1.0 - uOver * 0.7);
  float ang = degrees(acos(min(1.0, s)));
  float disc = 1.0 - smoothstep(uSunSize - 0.08, uSunSize + 0.08, ang);
  float ring = (1.0 - smoothstep(0.0, 0.12, abs(ang - uSunSize * 1.9))) * 0.12;
  c = mix(c, uDisc * 5.5, disc * up * (1.0 - uOver * 0.85));
  c += uGlow * ring * up * (1.0 - uOver);
  // moon: a disc with a crescent shadow, a cool glow
  float m = max(0.0, dot(d, uMoonDir));
  float mang = degrees(acos(min(1.0, m)));
  vec3 mside = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)) + vec3(0.0, 0.001, 0.0));
  float crescent = smoothstep(0.95, 1.05, degrees(acos(min(1.0, max(0.0, dot(d, normalize(uMoonDir + mside * 0.012)))))) / 1.15);
  float mdisc = (1.0 - smoothstep(1.05, 1.2, mang)) * (0.25 + 0.75 * crescent);
  float night = 1.0 - uDay;
  c += uMoonCol * (pow(m, 260.0) * 0.5 + pow(m, 30.0) * 0.12) * night * (1.0 - uOver * 0.6);
  c = mix(c, uMoonCol * 2.4, mdisc * smoothstep(-2.0, 3.0, degrees(asin(uMoonDir.y))) * night * (1.0 - uOver * 0.8));
  // stars: crisp pixels on a cell grid over the dome, twinkling, gone toward the horizon and under the overcast
  if (uStars > 0.01 && e > 2.0) {
    vec3 q = d * 260.0; vec3 i = floor(q);
    float hs = h3(i);
    if (hs > 0.985) {
      vec3 f = fract(q) - 0.5 - (vec3(h3(i + 1.3), h3(i + 2.7), h3(i + 5.1)) - 0.5) * 0.6;
      float w = fwidth(q.x) + fwidth(q.z);
      float big = step(0.997, hs);
      float st = 1.0 - step(w * (0.9 + big), max(abs(f.x), max(abs(f.y), abs(f.z))));
      float tw = 0.6 + 0.4 * sin(uTime * (2.0 + hs * 9.0) + hs * 40.0);
      c += vec3(0.85, 0.9, 1.0) * st * tw * uStars * (1.0 + big * 2.0) * smoothstep(2.0, 14.0, e) * (1.0 - uOver);
    }
  }
  // overcast (rain, storms): banded rolling cloud deck moving with the wind
  if (uOver > 0.01 && e > -1.0) {
    vec2 cp = d.xz / (max(d.y, 0.0) + 0.12) * 1.6 + uWind * uTime * 0.004;
    float n = vn(cp * 0.9) * 0.55 + vn(cp * 2.3 + 7.1) * 0.3 + vn(cp * 5.1 + 3.3) * 0.15;
    float cov = smoothstep(0.62 - uOver * 0.55, 0.7 - uOver * 0.5, n);
    float shade = n + (vn(cp * 3.0 + 1.7) - 0.5) * 0.2;
    vec3 cc = shade > 0.68 ? uCloudC : shade > 0.5 ? uCloudB : uCloudA;
    cc = mix(cc, uHor, smoothstep(14.0, 0.0, e) * 0.55);
    c = mix(c, cc, cov * min(1.0, uOver * 1.4));
  }
  c += vec3(0.75, 0.82, 1.0) * uLightning * (0.5 + 0.5 * smoothstep(0.0, 30.0, e));
  gl_FragColor = vec4(c, 1.0);
}`;

// ------------------------------------------------------------------------------------------------ painted clouds
// The atlas holds 8 cumulus, each painted as tone layers in R (0.25 shadow .. 1.0 rim) and coverage in A, blurred a
// touch so the shader's thresholds draw clean cel edges at any distance.
const CLOUD_N = 8, CW = 512, CH = 256;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const DIM_KEYS = ['zen', 'hi', 'mid', 'low', 'hor', 'fog'] as const;
let CLOUD_TEX: THREE.Texture | null = null;
function cloudAtlas() {
  if (CLOUD_TEX) return CLOUD_TEX;
  const cv = document.createElement('canvas'); cv.width = CW * 2; cv.height = CH * 4;
  const g = cv.getContext('2d')!;
  let s = 1337; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < CLOUD_N; k++) {
    const ox = (k % 2) * CW, oy = Math.floor(k / 2) * CH;
    g.save(); g.translate(ox, oy); g.beginPath(); g.rect(0, 0, CW, CH); g.clip();
    const tall = k % 3 === 0 ? 1.25 : k % 3 === 1 ? 0.85 : 1.0;
    const puffs: [number, number, number][] = [];
    const n = 7 + Math.floor(r() * 5), base = CH * 0.8;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, cx = CW * (0.1 + t * 0.8) + (r() - 0.5) * 36;
      const rr = CH * (0.13 + Math.sin(t * Math.PI) * 0.22 * tall + r() * 0.07);
      puffs.push([cx, base - rr * (0.5 + r() * 0.4), rr]);
    }
    puffs.push([CW * (0.38 + r() * 0.24), base - CH * 0.36 * tall, CH * 0.27 * tall]);
    const body = (dx: number, dy: number, kk: number) => { g.beginPath(); for (const [x, y, rr] of puffs) { g.moveTo(x + dx + rr * kk, y + dy); g.arc(x + dx, y + dy, rr * kk, 0, Math.PI * 2); } g.fill(); };
    g.filter = 'blur(3px)';
    // tone layers (R channel = light amount), flat base cut
    g.save(); g.beginPath(); g.rect(0, 0, CW, base); g.clip();
    g.fillStyle = 'rgb(64,0,0)'; body(0, 0, 1);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgb(128,0,0)'; body(-CW * 0.02, -CH * 0.06, 0.94);
    g.fillStyle = 'rgb(192,0,0)'; body(-CW * 0.035, -CH * 0.12, 0.8);
    g.fillStyle = 'rgb(255,0,0)'; body(-CW * 0.05, -CH * 0.17, 0.58);
    g.restore();
    g.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  CLOUD_TEX = t; return t;
}
const CLOUD_VS = /* glsl */`
attribute vec4 aC;   // azimuth, elevation (rad), width (rad), variant
attribute float aFlip;
uniform float uRadius, uTime, uDrift;
varying vec2 vUv; varying float vElev; varying float vVar;
void main() {
  float az = aC.x + uTime * uDrift * (0.6 + fract(aC.w * 0.37) * 0.8), el = aC.y;
  vec3 dir = vec3(cos(el) * sin(az), sin(el), cos(el) * cos(az));
  vec3 right = normalize(vec3(dir.z, 0.0, -dir.x));
  float w = aC.z * uRadius, h = w * 0.5;
  vec3 p = cameraPosition + dir * uRadius + right * position.x * w + vec3(0.0, 1.0, 0.0) * position.y * h;
  vec4 cp = projectionMatrix * viewMatrix * vec4(p, 1.0);
  gl_Position = cp; gl_Position.z = cp.w * 0.99998;
  vUv = vec2(aFlip > 0.5 ? 0.5 - position.x : position.x + 0.5, position.y + 0.5);
  vElev = degrees(el); vVar = aC.w;
}`;
const CLOUD_FS = /* glsl */`
uniform sampler2D uMap; uniform vec3 uC0, uC1, uC2, uC3, uHor; uniform float uLightning, uFade;
varying vec2 vUv; varying float vElev; varying float vVar;
void main() {
  float k = floor(vVar + 0.5);
  vec2 cell = vec2(mod(k, 2.0), floor(k / 2.0));
  vec2 q = clamp(vUv, 0.002, 0.998);
  // canvas cell k sits at column k%2, row k/2 from the top (the texture is flipped: v=1 at the canvas top)
  vec2 uv = vec2((cell.x + q.x) / 2.0, 1.0 - (cell.y + 1.0 - q.y) / 4.0);
  vec4 t = texture2D(uMap, uv);
  float a = smoothstep(0.42, 0.58, t.a);
  if (a < 0.01) discard;
  // R holds the painted tone (straight alpha: the canvas is uploaded un-premultiplied)
  float tone = t.r;
  vec3 c = tone > 0.86 ? uC3 : tone > 0.62 ? uC2 : tone > 0.37 ? uC1 : uC0;
  // aerial perspective: clouds near the horizon sink into the horizon colour
  c = mix(c, uHor, smoothstep(9.0, 0.5, vElev) * 0.45);
  c += vec3(0.6, 0.7, 0.9) * uLightning * 0.8;
  gl_FragColor = vec4(c, a * uFade);
}`;

// ------------------------------------------------------------------------------------------------ the Sky
export interface SkyOpts { clouds?: number; shadows?: boolean; fog?: boolean; time?: number; grading?: boolean }

export class Sky {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly fill: THREE.DirectionalLight;
  readonly dome: THREE.Mesh;
  readonly clouds: THREE.Mesh;
  readonly fog: THREE.FogExp2;
  /** hours 0..24 */
  time = 12;
  /** hours advanced per real second (0 = frozen). 0.02 ~ a 20 min day. */
  timeSpeed = 0;
  /** let the sky drive engine.grading() (turn off for scene-specific grades) */
  driveGrading = true;
  /** let the sky drive scene.fog */
  driveFog = true;
  /** override the hemisphere ground (bounce) colour, e.g. sand on islands; null = preset (sea teal) */
  groundOverride: THREE.Color | null = null;
  /** the blended look this frame (read-only) */
  readonly look: CLook = toC(DAY);
  /** direction TO the sun / moon */
  readonly sunDir = new THREE.Vector3();
  readonly moonDir = new THREE.Vector3();
  private focus = new THREE.Vector3();
  private radius = 40;
  private DU: Record<string, THREE.IUniform>;
  private CU: Record<string, THREE.IUniform>;
  private _v = new THREE.Vector3(); private _q = new THREE.Quaternion(); private _m = new THREE.Matrix4();
  private lastShadowQ = -1;

  constructor(readonly scene: THREE.Scene, o: SkyOpts = {}) {
    this.group.name = 'sky';
    this.time = o.time ?? ENV.hour ?? 12;
    this.driveGrading = o.grading !== false;
    // -- dome
    this.DU = {
      uRadius: { value: 900 }, uTime: ENV.uTime, uSunDir: ENV.uSunDir, uMoonDir: { value: new THREE.Vector3(-0.3, 0.6, -0.5).normalize() },
      uZen: ENV.uSkyZen, uHi: ENV.uSkyHi, uMid: ENV.uSkyMid, uLow: ENV.uSkyLow, uHor: ENV.uSkyHor,
      uGlow: { value: new THREE.Color() }, uDisc: { value: new THREE.Color() }, uSeaFar: { value: new THREE.Color() },
      uCloudA: { value: new THREE.Color() }, uCloudB: { value: new THREE.Color() }, uCloudC: { value: new THREE.Color() },
      uMoonCol: { value: C('#dfe6ff') }, uStars: { value: 0 }, uOver: { value: 0 }, uLightning: ENV.uLightning, uDay: ENV.uDay,
      uWind: ENV.uWind, uSunSize: { value: 1.7 },
    };
    const dm = new THREE.ShaderMaterial({ uniforms: this.DU, vertexShader: DOME_VS, fragmentShader: DOME_FS, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), dm);
    this.dome.frustumCulled = false; this.dome.renderOrder = -100; this.dome.name = 'skyDome';
    this.dome.userData.noInk = true;
    this.group.add(this.dome);
    // -- painted clouds (one instanced draw)
    const n = o.clouds ?? 18;
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1);
    g.index = q.index; g.setAttribute('position', q.attributes.position);
    const ac = new Float32Array(n * 4), fl = new Float32Array(n);
    let s = 91; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      const high = i >= n - 4;
      ac[i * 4] = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.4;
      ac[i * 4 + 1] = high ? THREE.MathUtils.degToRad(14 + r() * 16) : THREE.MathUtils.degToRad(1.2 + r() * 7);
      ac[i * 4 + 2] = high ? 0.16 + r() * 0.1 : 0.26 + r() * 0.3;
      ac[i * 4 + 3] = Math.floor(r() * CLOUD_N);
      fl[i] = r() < 0.5 ? 1 : 0;
    }
    g.setAttribute('aC', new THREE.InstancedBufferAttribute(ac, 4));
    g.setAttribute('aFlip', new THREE.InstancedBufferAttribute(fl, 1));
    g.instanceCount = n;
    this.CU = {
      uMap: { value: cloudAtlas() }, uRadius: { value: 880 }, uTime: ENV.uTime, uDrift: { value: 0.002 },
      uC0: { value: new THREE.Color() }, uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() }, uC3: { value: new THREE.Color() },
      uHor: ENV.uSkyHor, uLightning: ENV.uLightning, uFade: { value: 1 },
    };
    const cm = new THREE.ShaderMaterial({ uniforms: this.CU, vertexShader: CLOUD_VS, fragmentShader: CLOUD_FS, transparent: true, depthWrite: false, depthTest: true, fog: false });
    this.clouds = new THREE.Mesh(g, cm);
    this.clouds.frustumCulled = false; this.clouds.renderOrder = -99; this.clouds.name = 'skyClouds';
    this.clouds.userData.noInk = true;
    this.group.add(this.clouds);
    // -- lights
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.name = 'skySun';
    this.applyShadowQuality(o.shadows !== false);
    this.group.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0x8ac0ff, 0x18708e, 0.9);
    this.fill = new THREE.DirectionalLight(0x6a9ae8, 0.3);
    this.group.add(this.hemi, this.fill, this.fill.target);
    scene.add(this.group);
    this.fog = new THREE.FogExp2(0xd4ecf8, 0.00045);
    this.driveFog = o.fog !== false;
    if (this.driveFog) scene.fog = this.fog;
    this.update(0);
  }

  private applyShadowQuality(on: boolean) {
    const qv = settings.data.shadows;
    this.lastShadowQ = qv;
    const l = this.sun;
    l.castShadow = on && qv > 0;
    const size = qv >= 2 ? 2048 : 1024;
    if (l.shadow.mapSize.x !== size) { l.shadow.mapSize.set(size, size); l.shadow.map?.dispose(); (l.shadow as any).map = null; }
    l.shadow.bias = -0.0004; l.shadow.normalBias = 0.04; l.shadow.radius = 3; l.shadow.blurSamples = 12;
  }

  /** Hours 0..24 (wraps). */
  setTime(h: number) { this.time = ((h % 24) + 24) % 24; }
  /** Center (and half-size, metres) of the region that gets crisp shadows. */
  setFocus(pos: THREE.Vector3, radius = this.radius) { this.focus.copy(pos); this.radius = Math.max(4, radius); }
  get isNight() { return ENV.uDay.value < 0.35; }

  update(dt: number, camera?: THREE.Camera) {
    this.time = (this.time + this.timeSpeed * dt + 24) % 24;
    ENV.hour = this.time;
    ENV.uTime.value = engine.time;
    if (settings.data.shadows !== this.lastShadowQ) this.applyShadowQuality(true);
    // ---- sun & moon path
    const h = this.time;
    const sunEl = Math.sin(((h - 6) / 12) * Math.PI) * THREE.MathUtils.degToRad(62);
    const az = ((h - 12) / 12) * Math.PI;
    this.sunDir.set(-Math.sin(az) * Math.cos(sunEl), Math.sin(sunEl), Math.cos(az) * Math.cos(sunEl)).normalize();
    const mh = h + 12 + 0.8, mEl = Math.sin(((mh - 6) / 12) * Math.PI) * THREE.MathUtils.degToRad(55), maz = ((mh - 12) / 12) * Math.PI + 0.35;
    this.moonDir.set(-Math.sin(maz) * Math.cos(mEl), Math.sin(mEl), Math.cos(maz) * Math.cos(mEl)).normalize();
    ENV.uSunDir.value.copy(this.sunDir);
    (this.DU.uMoonDir.value as THREE.Vector3).copy(this.moonDir);
    const sunDeg = THREE.MathUtils.radToDeg(sunEl);
    const day = smooth(clamp((sunDeg + 7) / 13));
    ENV.uDay.value = day;
    // ---- blend the look: time keyframes, then weather
    const Lk = this.look;
    let i = 0; while (i < KEYS_C.length - 2 && h >= KEYS_C[i + 1][0]) i++;
    const [h0, a] = KEYS_C[i], [h1, b] = KEYS_C[i + 1];
    blend(Lk, a, b, smooth(clamp((h - h0) / Math.max(1e-3, h1 - h0))));
    const storm = clamp(ENV.uStorm.value * 1.05 + ENV.uRain.value * 0.35);
    const stormK = smooth(clamp(storm));
    // at night a storm stays dark: blend toward a night-dimmed storm
    if (stormK > 0) {
      const S = STORM_C, dimK = 1 - day;
      this._storm = this._storm || toC(STORM);
      blend(this._storm, S, S, 0);
      if (dimK > 0) { for (const k of DIM_KEYS) this._storm[k].multiplyScalar(lerp(1, 0.3, dimK)); for (const c of this._storm.cloud) c.multiplyScalar(lerp(1, 0.35, dimK)); this._storm.keyK = lerp(S.keyK, 0.5, dimK); this._storm.sea.multiplyScalar(lerp(1, 0.45, dimK)); }
      mixInto(Lk, this._storm, stormK * 0.92);
    }
    const fogK = clamp(ENV.fogK);
    if (fogK > 0) {
      const t = smooth(fogK);
      this._fogC = this._fogC || { fog: C(FOGGY.fog), hor: C(FOGGY.hor), low: C(FOGGY.low) };
      const dim = lerp(0.35, 1, day);
      Lk.fog.lerp(this._tmpC.copy(this._fogC.fog).multiplyScalar(dim), t);
      Lk.hor.lerp(this._tmpC.copy(this._fogC.hor).multiplyScalar(dim), t * 0.8);
      Lk.low.lerp(this._tmpC.copy(this._fogC.low).multiplyScalar(dim), t * 0.6);
      Lk.fogDen = lerp(Lk.fogDen, FOGGY.fogDen, t);
      Lk.sat = lerp(Lk.sat, FOGGY.sat, t);
    }
    // ---- write shared env + dome/cloud uniforms
    ENV.uSkyZen.value.copy(Lk.zen); ENV.uSkyHi.value.copy(Lk.hi); ENV.uSkyMid.value.copy(Lk.mid); ENV.uSkyLow.value.copy(Lk.low); ENV.uSkyHor.value.copy(Lk.hor);
    (this.DU.uGlow.value as THREE.Color).copy(Lk.glow); (this.DU.uDisc.value as THREE.Color).copy(Lk.disc);
    (this.DU.uSeaFar.value as THREE.Color).copy(Lk.hor).lerp(Lk.zen, 0.55).multiplyScalar(0.55);
    (this.DU.uCloudA.value as THREE.Color).copy(Lk.cloud[0]); (this.DU.uCloudB.value as THREE.Color).copy(Lk.cloud[1]); (this.DU.uCloudC.value as THREE.Color).copy(Lk.cloud[2]);
    this.DU.uStars.value = Lk.stars * (1 - day);
    this.DU.uOver.value = clamp(Math.max(ENV.uCloud.value - 0.45, 0) / 0.55 + stormK * 0.6);
    this.DU.uSunSize.value = lerp(2.2, 1.4, clamp(sunDeg / 30));
    for (let k = 0; k < 4; k++) (this.CU['uC' + k].value as THREE.Color).copy(Lk.cloud[k]);
    ENV.uCloudLit.value.copy(Lk.cloud[2]); ENV.uCloudShade.value.copy(Lk.cloud[0]);
    this.CU.uDrift.value = 0.0006 + ENV.uWind.value.length() * 0.00012;
    this.CU.uFade.value = 1 - clamp(fogK * 0.8);
    ENV.uSeaTint.value.copy(Lk.sea); ENV.uSeaDesat.value = Lk.seaDesat;
    ENV.uFogCol.value.copy(Lk.fog);
    // ---- lights: key = sun by day, moon by night (elevation clamped so toon bands stay readable)
    const useSun = day > 0.4;
    const kd = this._v.copy(useSun ? this.sunDir : this.moonDir);
    const minEl = Math.sin(THREE.MathUtils.degToRad(16));
    if (kd.y < minEl) { const hl = Math.hypot(kd.x, kd.z) || 1; kd.x *= Math.cos(Math.asin(minEl)) / hl; kd.z *= Math.cos(Math.asin(minEl)) / hl; kd.y = minEl; }
    kd.normalize();
    ENV.uLightDir.value.copy(kd);
    // dim the key through the sun's set/rise crossover so the moon swap is not seen
    const swap = useSun ? smooth(clamp((day - 0.4) / 0.35)) : smooth(clamp((0.4 - day) / 0.3));
    const keyK = Lk.keyK * lerp(0.25, 1, swap) * (1 - ENV.uLightning.value * 0) ;
    this.sun.color.copy(Lk.key); this.sun.intensity = keyK;
    ENV.uKeyCol.value.copy(Lk.key).multiplyScalar(keyK);
    if (useSun) ENV.uGlintCol.value.copy(Lk.disc).multiplyScalar(4.5 * lerp(0.3, 1, swap) * (1 - stormK * 0.75));
    else ENV.uGlintCol.value.set(0.75, 0.82, 1.15).multiplyScalar(2.2 * lerp(0.3, 1, swap) * (1 - stormK * 0.8));
    this.hemi.color.copy(Lk.hemiSky); this.hemi.groundColor.copy(this.groundOverride ?? Lk.hemiGnd);
    this.hemi.intensity = Lk.hemiK + ENV.uLightning.value * 2.5;
    ENV.uAmbCol.value.copy(Lk.hemiSky).multiplyScalar(Lk.hemiK);
    this.fill.color.copy(Lk.fill); this.fill.intensity = Lk.fillK;
    // shadow frustum round the focus, snapped to whole shadow texels in light space (no crawling edges)
    const l = this.sun, R = this.radius, sc = l.shadow.camera as THREE.OrthographicCamera;
    const dist = R * 3 + 60;
    this._q.setFromUnitVectors(Z_AXIS, kd);
    this._m.makeRotationFromQuaternion(this._q);
    const inv = this._mInv.copy(this._m).invert();
    const f = this._v2.copy(this.focus).applyMatrix4(inv);
    const texel = (2 * R) / l.shadow.mapSize.x;
    f.x = Math.round(f.x / texel) * texel; f.y = Math.round(f.y / texel) * texel;
    f.applyMatrix4(this._m);
    l.target.position.copy(f);
    l.position.copy(f).addScaledVector(kd, dist);
    if (sc.right !== R || sc.far !== dist * 2) { sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 1; sc.far = dist * 2; sc.updateProjectionMatrix(); }
    l.target.updateMatrixWorld();
    this.fill.position.copy(this.focus).add(this._v3.set(-kd.x * 30, 25, -kd.z * 30)); this.fill.target.position.copy(this.focus); this.fill.target.updateMatrixWorld();
    // ---- fog + toon + grade
    if (this.driveFog) {
      if (this.scene.fog !== this.fog && !ENV.underwater) this.scene.fog = this.fog;
      this.fog.color.copy(Lk.fog); this.fog.density = Lk.fogDen;
    }
    TOON.rimColor.value.copy(Lk.rim); TOON.rimStrength.value = Lk.rimK;
    TOON.shadowTint.value.copy(Lk.shTint); TOON.shadowTintAmt.value = Lk.shAmt;
    if (this.driveGrading) engine.grading({ sat: Lk.sat, contrast: Lk.contrast, tint: Lk.tint as [number, number, number], exposure: Lk.exposure, bloom: Lk.bloom * (settings.data.bloom ? 1 : 0), vignette: Lk.vignette });
    // ---- dome size from the camera's far plane
    if (camera && (camera as THREE.PerspectiveCamera).far) {
      const far = (camera as THREE.PerspectiveCamera).far;
      this.DU.uRadius.value = far * 0.9; this.CU.uRadius.value = far * 0.86;
    }
  }
  private _storm: CLook | null = null;
  private _fogC: { fog: THREE.Color; hor: THREE.Color; low: THREE.Color } | null = null;
  private _tmpC = new THREE.Color();
  private _v2 = new THREE.Vector3(); private _v3 = new THREE.Vector3(); private _mInv = new THREE.Matrix4();

  dispose() {
    this.group.removeFromParent();
    this.dome.geometry.dispose(); (this.dome.material as THREE.Material).dispose();
    this.clouds.geometry.dispose(); (this.clouds.material as THREE.Material).dispose();
    this.sun.shadow.map?.dispose();
    if (this.scene.fog === this.fog) this.scene.fog = null;
  }
}

/** Create the sky, its lights and fog in `scene`. Call sky.update(dt, camera) every frame. */
export function createSky(scene: THREE.Scene, o: SkyOpts = {}) { return new Sky(scene, o); }
