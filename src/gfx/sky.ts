// SKY + LIGHT (stylized: the Lerfolese painted look, PS2-3 era; natural colour, not anime).
//  - a painted gradient dome per time of day (zenith .. horizon bands, authored as the colours they should be ON SCREEN
//    and inverted through the grade by paintRadiance()), a warm glow round the sun, a flat sun disc with one stepped halo,
//    a flat moon and pixel stars at night; weather blends slate / grey overcast palettes in;
//  - painted cumulus: one instanced draw of camera-centred billboards (flat bases, four cel bands deep / shade / body / lit,
//    the lit side turned to the sun, a rim when back-lit), coverage from ENV.uCloud, drifting with the wind, hazed into the
//    horizon and the fog;
//  - the light rig: a key DirectionalLight (sun by day, moon by night) with soft PCF shadows whose frustum follows
//    sky.setFocus() (texel-snapped), a hemisphere fill, the dome captured to a cube (ENV.skyCube) and PMREM'd into
//    scene.environment;
//  - scene.fog = the horizon colour, engine.grading() per look.
//
//   const sky = createSky(scene);          // dome, clouds, lights, fog, environment
//   sky.setTime(17.5);                     // golden hour
//   sky.setFocus(ship.position, 40);       // crisp shadows round the action
//   update: sky.update(dt, camera);
//
// The dome and the clouds carry userData.noStyle / noInk (the engine's toon + ink layer leaves them alone).
// ENV is the shared hub the ocean, weather and fx read (uniform objects are shared by reference with their shaders).
import * as THREE from 'three';
import { engine } from '../core/engine';
import { settings } from '../core/settings';
import { clamp, lerp, smooth } from '../core/util';
import { POSTU } from './postfx';

const C = (h: string | number) => new THREE.Color(h as THREE.ColorRepresentation);

// ------------------------------------------------------------------------------------------------ the shared env
/** what the rest of gfx needs from the live ocean (gfx/ocean.ts Ocean implements it) */
export interface OceanLike {
  heightAt(x: number, z: number): number;
  splash?(p: THREE.Vector3, size?: number): void;
  addWake?(pos: THREE.Vector3, dir: THREE.Vector3 | THREE.Vector2, width: number, strength: number, length?: number, mask?: boolean): void;
  foam?(p: THREE.Vector3, radius: number, amount: number): void;
}
/** What the ocean / weather / fx need from the sky (and from each other). Uniform objects are shared by reference. */
export const ENV = {
  uTime: { value: 0 },
  /** direction TO the sun (may be below the horizon) */
  uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.4).normalize() },
  /** direction TO the active key light (sun by day, moon by night), never below 3 degrees */
  uLightDir: { value: new THREE.Vector3(0.3, 0.8, 0.4).normalize() },
  /** radiance of the sun (moon) disc for specular highlights on water (linear HDR) */
  uGlintCol: { value: new THREE.Color(40, 38, 34) },
  /** key light colour * intensity (irradiance, linear) */
  uKeyCol: { value: new THREE.Color(3, 2.9, 2.7) },
  /** sky irradiance on an upward surface (linear): the ambient the sea's body and foam see */
  uAmbCol: { value: new THREE.Color(0.5, 0.7, 1.0) },
  /** sky radiance bands (linear, current blend): zenith .. horizon */
  uSkyZen: { value: C('#1a58c8') }, uSkyHi: { value: C('#2f7ee8') }, uSkyMid: { value: C('#5aa8f4') },
  uSkyLow: { value: C('#9fd4fa') }, uSkyHor: { value: C('#dff3fa') },
  uCloudLit: { value: C('#f8fbff') }, uCloudShade: { value: C('#8ea4d8') },
  /** legacy (unused by the realistic sea): tint / desaturation */
  uSeaTint: { value: C('#ffffff') }, uSeaDesat: { value: 0 },
  uFogCol: { value: C('#d6eef8') },
  /** fog density (FogExp2) in effect */
  uFogDen: { value: 0.0005 },
  /** 1 full day .. 0 night */
  uDay: { value: 1 },
  uStorm: { value: 0 }, uRain: { value: 0 }, uCloud: { value: 0.25 }, uLightning: { value: 0 },
  /** wind (m/s, xz) */
  uWind: { value: new THREE.Vector2(4, 1.5) },
  /** the blended sky (sun excluded) as a mipmapped cube: what water and glass reflect */
  skyCube: null as THREE.CubeTexture | null,
  uSkyCube: { value: null as THREE.CubeTexture | null },
  /** extra fog (0..1) from the weather (fog banks) */
  fogK: 0,
  hour: 12,
  /** metres the camera is below the sea surface (0 = above) */
  underwater: 0,
  /** the water's colour at a distance under the sea (the ocean sets it with its fog; the sky dome matches it) */
  uUnderCol: { value: new THREE.Color(0.0045, 0.04, 0.062) },
  /** the live ocean (fx floats debris on it) */
  ocean: null as null | OceanLike,
  /** gust 0..1 (weather) */
  gust: 0,
  /** objects hidden from planar reflections / sky captures (sky dome, rain, particles...) */
  noReflect: new Set<THREE.Object3D>(),
};

// ------------------------------------------------------------------------------------------------ painted colour
// The grade (gfx/postfx GradeShader) is exposure + ACES + sRGB + an S-curve. paintRadiance() runs it backwards, so a
// colour picked by eye lands on screen as picked (sat / tint / split-toning are left to the grade).
const _Mi = new THREE.Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
const _Mo = new THREE.Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();
const _pv = new THREE.Vector3();
const _pd = [0, 0, 0];
/** The linear HDR radiance the engine's grade turns into the display colour `hex` at this exposure (author colours as
 *  they should look on screen). Near-white is capped at 0.93 so painted surfaces never feed the bloom. */
export function paintRadiance(hex: string | number, exposure = 1, contrast = 1.04, out = new THREE.Color()) {
  const n = typeof hex === 'number' ? hex : parseInt(hex.replace('#', ''), 16);
  _pd[0] = ((n >> 16) & 255) / 255; _pd[1] = ((n >> 8) & 255) / 255; _pd[2] = (n & 255) / 255;
  for (let i = 0; i < 3; i++) {
    const tgt = clamp((_pd[i] - 0.012) / 0.975, 0, 0.93);
    let x = tgt;
    // undo the S-curve mix: x + k (S(x) - x) = target
    for (let it = 0; it < 8; it++) { const s = x * x * (3 - 2 * x); const f = x + contrast * (s - x) - tgt; const df = 1 + contrast * (6 * x - 6 * x * x - 1); x = clamp(x - f / Math.max(df, 0.2), 0, 0.93); }
    _pd[i] = x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  }
  _pv.set(_pd[0], _pd[1], _pd[2]).applyMatrix3(_Mo);
  const rrt = (r: number) => { r = clamp(r, 0, 1); const A = 1 - 0.983729 * r, B = 0.0245786 - 0.432951 * r, Cc = -(0.000090537 + 0.238081 * r); return (-B + Math.sqrt(B * B - 4 * A * Cc)) / (2 * A); };
  _pv.set(rrt(_pv.x), rrt(_pv.y), rrt(_pv.z)).applyMatrix3(_Mi).multiplyScalar(0.6 / exposure);
  return out.setRGB(Math.max(0, _pv.x), Math.max(0, _pv.y), Math.max(0, _pv.z));
}

// ------------------------------------------------------------------------------------------------ the looks
/** a painted sky: gradient bands by elevation, the glow round the sun, cloud bands [deep, shade, body, lit] */
interface Paint { zen: string; hi: string; mid: string; low: string; hor: string; gnd: string; glow: string; cloud: [string, string, string, string] }
const PK = ['zen', 'hi', 'mid', 'low', 'hor', 'gnd', 'glow', 'c0', 'c1', 'c2', 'c3'] as const;
type PKey = typeof PK[number];
type PaintLin = Record<PKey, THREE.Color>;
/** Art direction per time of day: the sun's azimuth (deg; 0 = +x east, 90 = +z) and true elevation, the key light (engine
 *  units: a clear noon sun ~3.3) and its colour, the sky's ambient level, sun / moon disc, exposure + grade, the paint. */
interface Look {
  az: number; el: number; keyK: number; key: string; skyE: number; disc: 0 | 1 | 2;
  fog: number; exposure: number; sat: number; contrast: number; tint: [number, number, number]; vignette: number; bloom: number; day: number;
  /** minimum key elevation (deg): a sun on the horizon still lights from a few degrees up */
  minEl: number;
  paint: Paint;
}
const LOOKS: Record<string, Look> = {
  night: {
    az: 235, el: 17, keyK: 0.42, key: '#8fa8e8', skyE: 0.075, disc: 2, fog: 0.0007, exposure: 3.1, sat: 1.0, contrast: 1.04, tint: [0.94, 0.98, 1.08], vignette: 0.42, bloom: 0.55, day: 0, minEl: 14,
    paint: { zen: '#08122c', hi: '#0f1d42', mid: '#182c58', low: '#243e6a', hor: '#33507a', gnd: '#0c1a2a', glow: '#40507a', cloud: ['#141c3a', '#222e56', '#34446e', '#56688e'] },
  },
  dawn: {
    az: 8, el: 3.6, keyK: 1.15, key: '#ffa06a', skyE: 0.45, disc: 1, fog: 0.0009, exposure: 1.45, sat: 1.1, contrast: 1.03, tint: [1.03, 0.99, 0.98], vignette: 0.34, bloom: 0.4, day: 0.6, minEl: 4,
    paint: { zen: '#33508e', hi: '#5c76b0', mid: '#a894b4', low: '#eeae92', hor: '#ffd2a4', gnd: '#6a5a62', glow: '#ffbe84', cloud: ['#6e6290', '#a4849e', '#eaaa96', '#ffdcbc'] },
  },
  day: {
    az: 78, el: 47.9, keyK: 3.3, key: '#fffaf0', skyE: 1.05, disc: 1, fog: 0.00045, exposure: 1.0, sat: 1.12, contrast: 1.04, tint: [1.0, 1.0, 1.0], vignette: 0.3, bloom: 0.3, day: 1, minEl: 8,
    paint: { zen: '#2a62c4', hi: '#3c82dc', mid: '#62a8ea', low: '#9ccff0', hor: '#d4ecf2', gnd: '#5a8a9a', glow: '#fff2d2', cloud: ['#8c9ec4', '#b4c4de', '#e8eef4', '#fcfcf6'] },
  },
  afternoon: {
    az: 132, el: 12.8, keyK: 3.0, key: '#ffe7bf', skyE: 0.72, disc: 1, fog: 0.0005, exposure: 1.05, sat: 1.12, contrast: 1.04, tint: [1.02, 1.0, 0.97], vignette: 0.3, bloom: 0.34, day: 1, minEl: 8,
    paint: { zen: '#2a5eb8', hi: '#4282d2', mid: '#74ade2', low: '#b0d4e8', hor: '#eae8d4', gnd: '#6a8a90', glow: '#ffe6b4', cloud: ['#8c94b8', '#b8bcd2', '#f0e8dc', '#fff8e8'] },
  },
  golden: {
    az: 168, el: 6.5, keyK: 2.6, key: '#ffb46a', skyE: 0.55, disc: 1, fog: 0.0006, exposure: 1.12, sat: 1.14, contrast: 1.05, tint: [1.04, 0.99, 0.94], vignette: 0.34, bloom: 0.42, day: 0.9, minEl: 5,
    paint: { zen: '#30589e', hi: '#5480ba', mid: '#9cb0c4', low: '#f0c48e', hor: '#ffd890', gnd: '#7a6a5a', glow: '#ffd890', cloud: ['#7a6a8c', '#b48e9a', '#f2c08c', '#fff0c4'] },
  },
  dusk: {
    az: 186, el: 11.2, keyK: 0.4, key: '#ff8a70', skyE: 0.3, disc: 0, fog: 0.0008, exposure: 1.75, sat: 1.06, contrast: 1.03, tint: [1.02, 0.97, 1.0], vignette: 0.38, bloom: 0.5, day: 0.35, minEl: 4,
    paint: { zen: '#232a62', hi: '#423f84', mid: '#94608a', low: '#ea866c', hor: '#ffb47e', gnd: '#4a3a4a', glow: '#ffbe88', cloud: ['#463a6a', '#7a5882', '#d4807e', '#ffc09a'] },
  },
};
/** keyframes by hour (cyclic) */
const KEYS: [number, keyof typeof LOOKS][] = [[0, 'night'], [4.7, 'night'], [5.9, 'dawn'], [8.2, 'day'], [15.0, 'day'], [16.3, 'afternoon'], [17.6, 'golden'], [18.9, 'dusk'], [20.2, 'night'], [24, 'night']];
/** weather skies: the sun is hidden; key / sky brightness relative to clear, and their own painted overcast */
const WEATHER: Record<'storm' | 'rain' | 'fog', { keyK: number; skyK: number; fog: number; exposure: number; sat: number; contrast: number; paint: Paint }> = {
  storm: {
    keyK: 0.07, skyK: 0.42, fog: 0.0022, exposure: 1.45, sat: 0.86, contrast: 1.08,
    paint: { zen: '#323a4a', hi: '#3e4858', mid: '#4e5a6a', low: '#606c7a', hor: '#76828c', gnd: '#2a343c', glow: '#000000', cloud: ['#262e3e', '#3a4454', '#525e6e', '#748090'] },
  },
  rain: {
    keyK: 0.12, skyK: 0.62, fog: 0.0016, exposure: 1.3, sat: 0.92, contrast: 1.04,
    paint: { zen: '#566678', hi: '#66768a', mid: '#7c8c9c', low: '#94a2ae', hor: '#aab6be', gnd: '#46545e', glow: '#000000', cloud: ['#4e5a6c', '#6a7888', '#8e9cac', '#b8c2cc'] },
  },
  fog: {
    keyK: 0.16, skyK: 0.85, fog: 0.0075, exposure: 1.05, sat: 0.9, contrast: 0.98,
    paint: { zen: '#8896a4', hi: '#96a4b0', mid: '#a8b4be', low: '#b8c4ca', hor: '#c8d2d6', gnd: '#7a8890', glow: '#000000', cloud: ['#8a96a2', '#a2aeb8', '#c0cad0', '#dce4e8'] },
  },
};
function linPaint(p: Paint, exposure: number, contrast: number): PaintLin {
  const o = {} as PaintLin;
  const src: Record<PKey, string> = { zen: p.zen, hi: p.hi, mid: p.mid, low: p.low, hor: p.hor, gnd: p.gnd, glow: p.glow, c0: p.cloud[0], c1: p.cloud[1], c2: p.cloud[2], c3: p.cloud[3] };
  for (const k of PK) o[k] = src[k] === '#000000' ? new THREE.Color(0, 0, 0) : paintRadiance(src[k], exposure, contrast);
  return o;
}
const LIN: Record<string, PaintLin> = {};
for (const k of Object.keys(LOOKS)) LIN[k] = linPaint(LOOKS[k].paint, LOOKS[k].exposure, LOOKS[k].contrast);
const WLIN: Record<string, PaintLin> = {};
for (const k of Object.keys(WEATHER)) WLIN[k] = linPaint(WEATHER[k as 'storm'].paint, WEATHER[k as 'storm'].exposure, WEATHER[k as 'storm'].contrast);
const D2R = Math.PI / 180;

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
uniform vec3 uZen, uHi, uMid, uLow, uHor, uGnd, uGlow;
uniform vec3 uSunDir, uSunRad, uMoonDir, uMoonRad;
uniform float uSunSize, uLightning, uDiscs, uUnder, uStars, uTime;
uniform vec3 uUnderCol;
varying vec3 vDir;
float hs(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec3 d = normalize(vDir);
  // under the sea, every ray that misses the surface (and everything else) ends in the blue: dark below, lighter up
  if (uUnder > 0.5) { gl_FragColor = vec4(uUnderCol * mix(0.3, 1.0, smoothstep(-0.85, 0.0, d.y)), 0.995); return; }
  // the painted gradient: a pale band hugging the horizon, deepening to the zenith
  float e = degrees(asin(clamp(d.y, -1.0, 1.0)));
  vec3 c = mix(uHor, uLow, smoothstep(0.0, 4.5, e));
  c = mix(c, uMid, smoothstep(3.0, 13.0, e));
  c = mix(c, uHi, smoothstep(10.0, 30.0, e));
  c = mix(c, uZen, smoothstep(24.0, 70.0, e));
  if (e < 0.0) c = mix(uHor, uGnd, smoothstep(0.0, -10.0, e));
  // the wash of light round the sun, wider along the horizon
  float s = max(dot(d, uSunDir), 0.0);
  c += uGlow * (pow(s, 48.0) * 0.5 + pow(s, 9.0) * 0.22 + pow(s, 2.5) * 0.07) * (0.55 + 0.45 * (1.0 - smoothstep(0.0, 35.0, e)));
  if (uDiscs > 0.5) {
    float hz = smoothstep(-0.003, 0.003, d.y);
    // the sun: a flat disc and one stepped halo ring (painted, not photographed)
    float ang = acos(clamp(dot(d, uSunDir), -1.0, 1.0)) / uSunSize;
    float aa = max(fwidth(ang), 1e-3);
    float disc = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, ang);
    float halo = (1.0 - smoothstep(1.75 - aa, 1.75 + aa, ang)) * (1.0 - disc);
    c = mix(c, uSunRad, disc * hz);
    c += uSunRad * 0.1 * halo * hz;
    // the moon: flat, two painted tones of maria
    float am = acos(clamp(dot(d, uMoonDir), -1.0, 1.0)) / 0.026;
    float am2 = max(fwidth(am), 1e-3);
    float moon = 1.0 - smoothstep(1.0 - am2, 1.0 + am2, am);
    if (moon > 0.0) {
      vec3 mq = d - uMoonDir;
      float maria = step(0.62, hs(floor(mq * 220.0) + 3.0)) * 0.18 + step(0.8, hs(floor(mq * 110.0) + 7.0)) * 0.12;
      c = mix(c, uMoonRad * (1.0 - maria), moon * hz);
    }
    c += uMoonRad * 0.06 * (1.0 - smoothstep(1.6, 1.7, am)) * (1.0 - moon) * hz;
    // pixel stars: a sparse field of square points, a few twinkling
    if (uStars > 0.01 && d.y > 0.02) {
      vec3 q = d * 300.0, ci = floor(q), f = fract(q) - 0.5;
      float h = hs(ci);
      if (h > 0.985) {
        float sz = 0.16 + 0.14 * step(0.996, h);
        float on = step(max(abs(f.x), max(abs(f.y), abs(f.z))), sz);
        float tw = 0.65 + 0.35 * step(0.5, fract(uTime * (0.3 + h * 2.0) + h * 13.0));
        c += uMoonRad * vec3(0.9, 0.95, 1.0) * on * tw * uStars * smoothstep(0.02, 0.2, d.y) * 0.9;
      }
    }
  }
  // lightning lights the cloud deck from inside
  c *= 1.0 + uLightning * 3.0 * smoothstep(-0.02, 0.3, d.y);
  gl_FragColor = vec4(c, 0.995);   // INK_OFF (gfx/style.ts): never outlined
}`;

// ------------------------------------------------------------------------------------------------ painted clouds
// Cumulus painted once into a 4 x 4 atlas: R = cel band (deep .25 / shade .5 / body .75 / lit 1, painted past the
// silhouette so filtering never bleeds a wrong band in), G = the silhouette (slightly soft: the rim light lives there).
// The shader picks the band colour from the live palette, so one atlas serves every hour and weather.
const CLOUD_N = 26;
let _cloudTex: THREE.CanvasTexture | null = null;
function cloudAtlas() {
  if (_cloudTex) return _cloudTex;
  const W = 1024, H = 512, cw = 256, ch = 128;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const bc = mk(), mc = mk();
  const g = bc.getContext('2d')!, m = mc.getContext('2d')!;
  g.fillStyle = 'rgb(191,191,191)'; g.fillRect(0, 0, W, H);
  m.fillStyle = '#000'; m.fillRect(0, 0, W, H);
  let s = 12345;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let v = 0; v < 16; v++) {
    const ox = (v % 4) * cw, oy = Math.floor(v / 4) * ch;
    const flat = v >= 12;                                     // the last row: long, low strato-cumulus
    const base = ch * 0.78, puffs: [number, number, number][] = [];
    const n = flat ? 7 + Math.floor(r() * 3) : 5 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      let rr = ch * (flat ? 0.12 + r() * 0.08 + Math.sin(t * Math.PI) * 0.08 : 0.15 + Math.sin(t * Math.PI) * 0.22 + r() * 0.07);
      rr = Math.min(rr, ch * 0.4);
      const cx = clamp(cw * (0.14 + t * 0.72) + (r() - 0.5) * cw * 0.06, rr * 1.14 + 4, cw - rr * 1.14 - 4);
      puffs.push([cx, base - rr * (0.45 + r() * 0.35), rr]);
    }
    if (!flat) { const rr = ch * (0.28 + r() * 0.08); puffs.push([cw * (0.42 + r() * 0.16), base - rr * 1.05, rr]); }
    const body = (ctx: CanvasRenderingContext2D, dx: number, dy: number, k: number) => {
      ctx.beginPath();
      for (const [x, y, rr] of puffs) { ctx.moveTo(ox + x + dx + rr * k, oy + y + dy); ctx.arc(ox + x + dx, oy + y + dy, rr * k, 0, Math.PI * 2); }
      ctx.fill();
    };
    g.save(); g.beginPath(); g.rect(ox, oy, cw, ch); g.clip();
    g.fillStyle = 'rgb(64,64,64)'; body(g, 0, 0, 1.14);
    g.fillStyle = 'rgb(128,128,128)'; body(g, -cw * 0.02, -ch * 0.05, 1.0);
    g.fillStyle = 'rgb(191,191,191)'; body(g, -cw * 0.026, -ch * 0.11, 0.9);
    g.fillStyle = 'rgb(255,255,255)'; body(g, -cw * 0.04, -ch * 0.17, 0.64);
    g.restore();
    m.save(); m.beginPath(); m.rect(ox + 2, oy + 2, cw - 4, base - 2); m.clip();
    m.filter = 'blur(1.5px)'; m.fillStyle = '#fff'; body(m, 0, 0, 1.0); m.filter = 'none';
    m.restore();
  }
  const bd = g.getImageData(0, 0, W, H).data, md = m.getImageData(0, 0, W, H);
  const o = md.data;
  for (let i = 0; i < o.length; i += 4) { o[i + 1] = o[i]; o[i] = bd[i]; o[i + 2] = 0; o[i + 3] = 255; }
  m.putImageData(md, 0, 0);
  const t = new THREE.CanvasTexture(mc);
  t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4;
  _cloudTex = t;
  return t;
}
const CLOUD_VS = /* glsl */`
attribute vec4 aP;   // azimuth, elevation of the base, angular width (rad), atlas cell
attribute vec4 aQ;   // rank (coverage order), drift rate
uniform float uDrift, uR;
uniform vec3 uSunDir;
varying vec2 vUv; varying vec3 vDir; varying float vRank;
void main() {
  float az = aP.x + uDrift * aQ.y;
  float ce = cos(aP.y);
  vec3 D = vec3(ce * cos(az), sin(aP.y), ce * sin(az));
  vec3 Rt = vec3(-sin(az), 0.0, cos(az));
  vec3 Up = cross(Rt, D);
  float w = aP.z, h = w * 0.5;
  // the painted lit side (upper left) turned toward the sun
  float flip = step(0.0, dot(uSunDir, Rt));
  vec2 tu = vec2(mix(uv.x, 1.0 - uv.x, flip), uv.y);
  vec2 cell = vec2(mod(aP.w, 4.0), floor(aP.w * 0.25 + 0.01));
  vUv = vec2((cell.x + tu.x) * 0.25, (3.0 - cell.y + tu.y) * 0.25);
  vec3 dir = D + Rt * (uv.x - 0.5) * w + Up * (uv.y - 0.22) * h;
  vDir = dir; vRank = aQ.x;
  vec4 p = projectionMatrix * viewMatrix * vec4(cameraPosition + dir * uR, 1.0);
  gl_Position = p.xyww; gl_Position.z = p.w * 0.99998;
}`;
const CLOUD_FS = /* glsl */`
uniform sampler2D uAtlas;
uniform vec3 uC0, uC1, uC2, uC3, uHor, uGlow, uSunDir;
uniform float uCover, uHaze, uLightning;
varying vec2 vUv; varying vec3 vDir; varying float vRank;
void main() {
  vec2 bm = texture2D(uAtlas, vUv).rg;
  float aa = max(fwidth(bm.g), 1e-3);
  float a = smoothstep(0.5 - aa, 0.5 + aa, bm.g) * smoothstep(vRank - 0.06, vRank, uCover);
  if (a < 0.004) discard;
  float b = bm.r;
  vec3 c = b < 0.375 ? uC0 : b < 0.625 ? uC1 : b < 0.875 ? uC2 : uC3;
  vec3 d = normalize(vDir);
  // back-lit (between the eye and the sun): the silhouette catches a bright rim
  vec2 dh = normalize(d.xz + 1e-4), sh = normalize(uSunDir.xz + 1e-4);
  float toward = max(dot(dh, sh), 0.0) * smoothstep(-0.05, 0.1, uSunDir.y);
  float rim = (1.0 - smoothstep(0.5, 0.78, bm.g)) * toward * toward;
  c = mix(c, uC3 + uGlow * 0.35, rim * 0.85);
  c *= 1.0 + uLightning * 2.0;
  // low clouds melt into the horizon band; fog swallows them
  float e = asin(clamp(d.y, -1.0, 1.0));
  c = mix(c, uHor, clamp((1.0 - smoothstep(0.0, 0.2, e)) * 0.5 + uHaze, 0.0, 1.0));
  gl_FragColor = vec4(c, a);
}`;
function cloudGeometry() {
  const plane = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(plane.index); g.setAttribute('position', plane.getAttribute('position')); g.setAttribute('uv', plane.getAttribute('uv'));
  let s = 777;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const list: [number, number, number, number, number, number][] = [];
  for (let i = 0; i < CLOUD_N; i++) {
    const high = i % 4 === 3;
    const az = (i / CLOUD_N) * Math.PI * 2 + (r() - 0.5) * 0.25;
    const el = high ? (12 + r() * 16) * D2R : (1.2 + r() * 6.5) * D2R;
    const w = high ? (9 + r() * 8) * D2R : (15 + r() * 20) * D2R;
    const cell = high ? Math.floor(r() * 12) : (r() < 0.3 ? 12 + Math.floor(r() * 4) : Math.floor(r() * 12));
    list.push([az, el, w, cell, r(), 0.6 + r() * 0.8]);
  }
  // big low banks first (behind), small high puffs last
  list.sort((a, b) => b[2] - a[2]);
  const P = new Float32Array(CLOUD_N * 4), Q = new Float32Array(CLOUD_N * 4);
  list.forEach((c, i) => { P.set([c[0], c[1], c[2], c[3]], i * 4); Q.set([c[4], c[5], 0, 0], i * 4); });
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(P, 4));
  g.setAttribute('aQ', new THREE.InstancedBufferAttribute(Q, 4));
  g.instanceCount = CLOUD_N;
  return g;
}

// ------------------------------------------------------------------------------------------------ the sky
export interface SkyOpts { shadows?: boolean; fog?: boolean; time?: number; grading?: boolean; /** set scene.environment (IBL) */ environment?: boolean; /** env cube size */ cube?: number; /** painted clouds (default true) */ clouds?: boolean }

export class Sky {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly dome: THREE.Mesh;
  /** the painted cumulus (one instanced draw) */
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
  /** direction TO the sun / moon (world) */
  readonly sunDir = new THREE.Vector3();
  readonly moonDir = new THREE.Vector3();
  /** the blended look this frame (read-only) */
  readonly look = { keyK: 3, skyE: 1, exposure: 1, day: 1, fog: 0.0005 };
  /** the blended paint this frame (linear radiance; read-only) */
  readonly paint: PaintLin = Object.fromEntries(PK.map((k) => [k, new THREE.Color()])) as PaintLin;
  private focus = new THREE.Vector3();
  private radius = 40;
  private DU: Record<string, THREE.IUniform>;
  private CU: Record<string, THREE.IUniform>;
  private cube: THREE.WebGLCubeRenderTarget;
  private cubeCam: THREE.CubeCamera;
  private envScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envOn: boolean;
  private capT = 0; private envT = 0; private dirty = true;
  private capSig = new Float32Array(8); private envSig = new Float32Array(8); private _sig = new Float32Array(8);
  private lastShadowQ = -1;
  private drift = 0;
  private _v = new THREE.Vector3(); private _v2 = new THREE.Vector3(); private _q = new THREE.Quaternion(); private _m = new THREE.Matrix4(); private _mInv = new THREE.Matrix4();
  private _c = new THREE.Color(); private _key = new THREE.Color();

  constructor(readonly scene: THREE.Scene, o: SkyOpts = {}) {
    this.group.name = 'sky';
    this.time = o.time ?? ENV.hour ?? 12;
    this.driveGrading = o.grading !== false;
    this.envOn = o.environment !== false;
    const P = this.paint;
    this.DU = {
      uRadius: { value: 900 },
      uZen: { value: P.zen }, uHi: { value: P.hi }, uMid: { value: P.mid }, uLow: { value: P.low }, uHor: { value: P.hor }, uGnd: { value: P.gnd }, uGlow: { value: P.glow },
      uSunDir: ENV.uSunDir, uSunRad: { value: new THREE.Color() }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonRad: { value: new THREE.Color() },
      uSunSize: { value: 0.02 }, uLightning: ENV.uLightning, uDiscs: { value: 1 }, uStars: { value: 0 }, uTime: ENV.uTime,
      uUnder: { value: 0 }, uUnderCol: ENV.uUnderCol,
    };
    const dm = new THREE.ShaderMaterial({ uniforms: this.DU, vertexShader: DOME_VS, fragmentShader: DOME_FS, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), dm);
    this.dome.frustumCulled = false; this.dome.renderOrder = -100; this.dome.name = 'skyDome';
    this.dome.userData.noStyle = true; this.dome.userData.noInk = true;
    this.group.add(this.dome);
    ENV.noReflect.add(this.dome);
    // -- painted clouds
    this.CU = {
      uAtlas: { value: cloudAtlas() }, uDrift: { value: 0 }, uR: { value: 100 }, uSunDir: ENV.uSunDir,
      uC0: { value: P.c0 }, uC1: { value: P.c1 }, uC2: { value: P.c2 }, uC3: { value: P.c3 }, uHor: { value: P.hor }, uGlow: { value: P.glow },
      uCover: { value: 0.5 }, uHaze: { value: 0 }, uLightning: ENV.uLightning,
    };
    this.clouds = new THREE.Mesh(cloudGeometry(), new THREE.ShaderMaterial({
      uniforms: this.CU, vertexShader: CLOUD_VS, fragmentShader: CLOUD_FS, transparent: true, depthWrite: false, depthTest: true, fog: false, side: THREE.DoubleSide,
    }));
    this.clouds.frustumCulled = false; this.clouds.renderOrder = -90; this.clouds.name = 'skyClouds';
    this.clouds.userData.noStyle = true; this.clouds.userData.noInk = true;
    this.clouds.visible = o.clouds !== false;
    this.group.add(this.clouds);
    ENV.noReflect.add(this.clouds);
    // the env capture: the same dome material (no discs) seen by a cube camera
    const envDome = new THREE.Mesh(this.dome.geometry, dm); envDome.frustumCulled = false;
    this.envScene.add(envDome);
    const size = o.cube ?? 128;
    this.cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.cubeCam = new THREE.CubeCamera(0.5, 10, this.cube);
    ENV.skyCube = this.cube.texture; ENV.uSkyCube.value = this.cube.texture;
    // -- lights
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.name = 'skySun';
    this.applyShadowQuality(o.shadows !== false);
    this.group.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0x8ac0ff, 0x18405e, 0.2);
    this.group.add(this.hemi);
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
    if (l.shadow.mapSize.x !== size) { l.shadow.mapSize.set(size, size); l.shadow.map?.dispose(); (l.shadow as unknown as { map: null }).map = null; }
    l.shadow.bias = -0.0003; l.shadow.normalBias = 0.035; l.shadow.radius = 2.5;
  }

  /** Hours 0..24 (wraps). */
  setTime(h: number) { this.time = ((h % 24) + 24) % 24; this.dirty = true; }
  /** Center (and half-size, metres) of the region that gets crisp shadows. */
  setFocus(pos: THREE.Vector3, radius = this.radius) { this.focus.copy(pos); this.radius = Math.max(4, radius); }
  get isNight() { return ENV.uDay.value < 0.35; }

  update(dt: number, camera?: THREE.Camera) {
    this.time = (this.time + this.timeSpeed * dt + 24) % 24;
    ENV.hour = this.time;
    ENV.uTime.value = engine.time;
    if (settings.data.shadows !== this.lastShadowQ) this.applyShadowQuality(true);
    // ---- the two time keys either side of now
    const h = this.time;
    let i = 0; while (i < KEYS.length - 2 && h >= KEYS[i + 1][0]) i++;
    const [h0, ka] = KEYS[i], [h1, kb] = KEYS[i + 1];
    const t = ka === kb ? 0 : smooth(clamp((h - h0) / Math.max(1e-3, h1 - h0)));
    const A = LOOKS[ka], B = LOOKS[kb];
    // ---- sun (key) direction, slerped across the blend; the disc at the true elevation
    const dirOf = (L: Look, out: THREE.Vector3) => { const el = Math.max(L.el, L.minEl) * D2R, az = L.az * D2R; return out.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)); };
    const kd = dirOf(A, this._v).lerp(dirOf(B, this._v2), t).normalize();
    const trueEl = lerp(A.el, B.el, t) * D2R, trueAz = Math.atan2(kd.z, kd.x);
    this.sunDir.set(Math.cos(trueEl) * Math.cos(trueAz), Math.sin(trueEl), Math.cos(trueEl) * Math.sin(trueAz));
    const day = lerp(A.day, B.day, t);
    ENV.uDay.value = day;
    // ---- weather: the heaviest of storm / rain / fog paints its overcast over the clear sky
    const storm = clamp(ENV.uStorm.value), rain = clamp(ENV.uRain.value), fogK = clamp(ENV.fogK), cloud = clamp(ENV.uCloud.value);
    let wk: 'storm' | 'rain' | 'fog' | '' = '', ww = 0;
    if (storm > 0.02) { wk = 'storm'; ww = smooth(clamp(storm * 1.1)); }
    else if (rain > 0.02 || cloud > 0.62) { wk = 'rain'; ww = smooth(clamp(Math.max(rain * 1.2, (cloud - 0.62) * 2.2))); }
    else if (fogK > 0.02) { wk = 'fog'; ww = smooth(clamp(fogK)); }
    const skyLevel = lerp(A.skyE, B.skyE, t);
    const W = wk ? WEATHER[wk] : null;
    // ---- the paint: the two looks, then the overcast (dimmed with the light: a night storm is near black)
    const PA = LIN[ka], PB = LIN[kb], PW = wk ? WLIN[wk] : null;
    const wDim = clamp(skyLevel / LOOKS.day.skyE, 0.05, 1);
    for (const k of PK) {
      const c = this.paint[k].copy(PA[k]).lerp(PB[k], t);
      if (PW) c.lerp(this._c.copy(PW[k]).multiplyScalar(wDim), ww);
    }
    // ---- key light: colour and intensity from the looks, dimmed by the weather; moon at night
    this._key.set(A.key).lerp(this._c.set(B.key), t);
    let keyK = lerp(A.keyK, B.keyK, t);
    if (W) { keyK *= lerp(1, W.keyK, ww); this._key.lerp(this._c.setRGB(0.82, 0.86, 0.92), ww * 0.7); }
    ENV.uLightDir.value.copy(kd);
    this.sun.color.copy(this._key); this.sun.intensity = keyK;
    ENV.uKeyCol.value.copy(this._key).multiplyScalar(keyK);
    // the discs: a flat painted sun (just over the bloom threshold) by day, the moon by night
    const nightK = 1 - smooth(clamp(day / 0.35));
    const discK = (1 - ww) * (1 - nightK);
    const sunRad = this.DU.uSunRad.value as THREE.Color;
    sunRad.copy(this._key).lerp(this._c.setRGB(1, 0.97, 0.9), 0.5).multiplyScalar((A.disc === 1 || B.disc === 1 ? 1 : 0) * discK * Math.max(keyK, 0.5) * 1.1);
    const moonRad = this.DU.uMoonRad.value as THREE.Color;
    (this.DU.uMoonDir.value as THREE.Vector3).set(Math.cos(17 * D2R) * Math.cos(LOOKS.night.az * D2R), Math.sin(17 * D2R), Math.cos(17 * D2R) * Math.sin(LOOKS.night.az * D2R));
    this.moonDir.copy(this.DU.uMoonDir.value as THREE.Vector3);
    moonRad.setRGB(0.86, 0.9, 1.0).multiplyScalar(nightK * (1 - ww) * 0.55);
    this.DU.uStars.value = nightK * (1 - ww) * (1 - fogK);
    // what glints on the water: the disc's radiance (moonlight by night)
    ENV.uGlintCol.value.copy(this._key).multiplyScalar(keyK * (nightK > 0.5 ? 9 : 12) * (1 - ww * 0.85));
    ENV.uSunDir.value.copy(this.sunDir);
    // ---- sky colours for the sea / fog / weather
    const P = this.paint;
    ENV.uSkyZen.value.copy(P.zen); ENV.uSkyHi.value.copy(P.hi); ENV.uSkyMid.value.copy(P.mid); ENV.uSkyLow.value.copy(P.low); ENV.uSkyHor.value.copy(P.hor);
    ENV.uCloudLit.value.copy(P.c3); ENV.uCloudShade.value.copy(P.c1);
    // sky irradiance on an upward surface (the IBL's diffuse term, for the sea and particles): the paint's hue at the look's level
    const amb = skyLevel * (W ? lerp(1, W.skyK, ww) : 1);
    ENV.uAmbCol.value.copy(P.zen).lerp(P.hor, 0.4);
    const al = ENV.uAmbCol.value.r * 0.2126 + ENV.uAmbCol.value.g * 0.7152 + ENV.uAmbCol.value.b * 0.0722;
    ENV.uAmbCol.value.multiplyScalar(amb / Math.max(al, 1e-4));
    this.hemi.color.copy(ENV.uAmbCol.value).multiplyScalar(0.12);
    this.hemi.groundColor.setRGB(0.05, 0.09, 0.11).multiplyScalar(amb);
    this.hemi.intensity = 1 + ENV.uLightning.value * 8;
    // ---- clouds: coverage from the weather, drifting round with the wind, swallowed by fog
    this.drift += dt * (0.0015 + ENV.uWind.value.length() * 0.00025);
    this.CU.uDrift.value = this.drift;
    this.CU.uCover.value = clamp(0.3 + cloud * 0.75);
    this.CU.uHaze.value = clamp(fogK * 0.8 + (wk === 'storm' ? ww * 0.15 : 0));
    // ---- fog: the horizon's colour, thicker in weather
    let fogDen = lerp(A.fog, B.fog, t);
    if (W) fogDen = lerp(fogDen, W.fog, ww);
    fogDen = lerp(fogDen, 0.012, smooth(clamp(ENV.fogK)) * 0.6);
    ENV.uFogCol.value.copy(P.hor);
    ENV.uFogDen.value = fogDen;
    if (this.driveFog) {
      if (this.scene.fog !== this.fog && !ENV.underwater) this.scene.fog = this.fog;
      this.fog.color.copy(ENV.uFogCol.value); this.fog.density = fogDen;
    }
    // ---- post: sun for the shafts and mist glow, mist over the sea (thick in fog, low and wet in rain)
    POSTU.uSunDir.value.copy(nightK > 0.5 ? this.moonDir : this.sunDir);
    POSTU.uSunCol.value.copy(this._key).multiplyScalar(keyK);
    POSTU.uMistCol.value.copy(ENV.uFogCol.value);
    const fogW = wk === 'fog' ? ww : 0, rainW = wk === 'rain' ? ww : 0, stormW = wk === 'storm' ? ww : 0;
    POSTU.uMistDen.value = lerp(0.0028, 0.03, Math.max(fogW, smooth(clamp(ENV.fogK)))) + rainW * 0.006 + stormW * 0.01;
    POSTU.uMistH.value = lerp(9, 26, Math.max(fogW, stormW));
    POSTU.uShafts.value = lerp(lerp(A.disc === 1 ? (A.day < 0.95 ? 0.9 : 0.45) : 0.25, B.disc === 1 ? (B.day < 0.95 ? 0.9 : 0.45) : 0.25, t), 0, ww);
    // under the sea the ocean's own overlay and fog do the haze: no air mist or sky shafts
    if (ENV.underwater > 0) { POSTU.uMistDen.value = 0; POSTU.uShafts.value = 0; }
    // ---- grade
    const look = this.look;
    look.keyK = keyK; look.skyE = amb; look.day = day; look.fog = fogDen;
    let exposure = lerp(A.exposure, B.exposure, t), sat = lerp(A.sat, B.sat, t), contrast = lerp(A.contrast, B.contrast, t);
    if (W) { exposure = lerp(exposure, W.exposure * lerp(1.9, 1, day), ww); sat = lerp(sat, W.sat, ww); contrast = lerp(contrast, W.contrast, ww); }
    look.exposure = exposure;
    if (this.driveGrading) {
      const tint: [number, number, number] = [lerp(A.tint[0], B.tint[0], t), lerp(A.tint[1], B.tint[1], t), lerp(A.tint[2], B.tint[2], t)];
      engine.grading({ sat, contrast, tint, exposure, bloom: lerp(A.bloom, B.bloom, t) * (settings.data.bloom ? 1 : 0), vignette: lerp(A.vignette, B.vignette, t) });
    }
    // ---- shadow frustum round the focus, snapped to whole shadow texels in light space (no crawling edges)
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
    // ---- under the sea the dome is the deep water: the ocean's fog colour at the horizon, darker below
    this.DU.uUnder.value = ENV.underwater > 0 ? 1 : 0;
    // ---- dome size from the camera's far plane
    if (camera && (camera as THREE.PerspectiveCamera).far) this.DU.uRadius.value = (camera as THREE.PerspectiveCamera).far * 0.9;
    // ---- re-capture the sky cube (and the PMREM environment) when the paint has moved
    this.capT += dt; this.envT += dt;
    const sig = this._sig;
    sig[0] = P.zen.r; sig[1] = P.zen.g; sig[2] = P.zen.b; sig[3] = P.hor.r; sig[4] = P.hor.g; sig[5] = P.hor.b; sig[6] = P.glow.r + P.glow.g; sig[7] = ENV.uLightning.value;
    let dCap = 0, dEnv = 0;
    for (let k = 0; k < 8; k++) {
      const den = Math.max(1e-3, Math.abs(sig[k]));
      dCap = Math.max(dCap, Math.abs(sig[k] - this.capSig[k]) / den); dEnv = Math.max(dEnv, Math.abs(sig[k] - this.envSig[k]) / den);
    }
    const r = engine.renderer;
    if (r && (this.dirty || (dCap > 0.01 && this.capT > 0.25))) {
      this.dirty = false; this.capT = 0; this.capSig.set(sig);
      this.capture(r);
      if (this.envOn && (dEnv > 0.04 || this.envT > 3 || !this.envRT)) { this.envT = 0; this.envSig.set(sig); this.prefilter(r); }
    }
  }

  private capture(r: THREE.WebGLRenderer) {
    const U = this.DU;
    const discs = U.uDiscs.value, rad = U.uRadius.value, under = U.uUnder.value;
    U.uDiscs.value = 0; U.uRadius.value = 5; U.uUnder.value = 0;
    this.cubeCam.position.set(0, 0, 0);
    this.cubeCam.update(r, this.envScene);
    U.uDiscs.value = discs; U.uRadius.value = rad; U.uUnder.value = under;
  }
  private prefilter(r: THREE.WebGLRenderer) {
    if (!this.pmrem) { this.pmrem = new THREE.PMREMGenerator(r); }
    this.envRT = this.pmrem.fromCubemap(this.cube.texture, this.envRT);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 1;
  }

  dispose() {
    this.group.removeFromParent();
    ENV.noReflect.delete(this.dome); ENV.noReflect.delete(this.clouds);
    this.dome.geometry.dispose(); (this.dome.material as THREE.Material).dispose();
    this.clouds.geometry.dispose(); (this.clouds.material as THREE.Material).dispose();
    this.sun.shadow.map?.dispose();
    this.cube.dispose(); this.envRT?.dispose(); this.pmrem?.dispose();
    if (ENV.skyCube === this.cube.texture) { ENV.skyCube = null; ENV.uSkyCube.value = null; }
    if (this.scene.fog === this.fog) this.scene.fog = null;
    if (this.envRT && this.scene.environment === this.envRT.texture) this.scene.environment = null;
  }
}
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** Create the sky, its clouds, lights, fog and environment in `scene`. Call sky.update(dt, camera) every frame. */
export function createSky(scene: THREE.Scene, o: SkyOpts = {}) { return new Sky(scene, o); }

/** Credits for sky assets: the painted sky is procedural (the Poly Haven puresky photos are no longer used). */
export const SKY_CREDITS: string[] = [];
