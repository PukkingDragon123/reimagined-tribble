// SKY + LIGHT (realistic). Photographed skies - Poly Haven CC0 "puresky" HDRIs, converted offline to sunless
// upper-hemisphere panoramas (public/sky/*.jpg; the sun/moon is drawn analytically so it can be HDR) - crossfaded by time
// of day and weather, and the physical light rig they imply:
//  - a key DirectionalLight (sun by day, moon by night) aligned with the photographed sun, colour/intensity per sky,
//    soft PCF shadows whose frustum follows sky.setFocus() (texel-snapped: no shimmering edges);
//  - image-based ambient: the blended sky is captured into a cube map (ENV.skyCube: the ocean's reflections) and
//    prefiltered with PMREM into scene.environment (every MeshStandard/Physical material is lit by the real sky);
//  - scene.fog matched to the horizon radiance, engine.grading() (exposure / filmic grade) per sky;
//  - weather (ENV.uStorm / uRain / fogK from gfx/weather.ts) blends in overcast, rain and fog skies, dims the sun;
//    lightning flashes the clouds.
//
//   const sky = createSky(scene);          // dome, lights, fog, environment
//   sky.setTime(17.5);                     // golden hour
//   sky.setFocus(ship.position, 40);       // crisp shadows round the action
//   update: sky.update(dt, camera);
//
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
  /** the live ocean (fx floats debris on it) */
  ocean: null as null | OceanLike,
  /** gust 0..1 (weather) */
  gust: 0,
  /** objects hidden from planar reflections / sky captures (sky dome, rain, particles...) */
  noReflect: new Set<THREE.Object3D>(),
};

// ------------------------------------------------------------------------------------------------ the skies
// Measured offline from the 4k HDRIs (tools: sun direction = flux-weighted centroid of the disc, Esky = horizontal
// irradiance of the sunless upper sky, colours = mean radiance per elevation band; scale = what the JPG was multiplied by).
interface SkyMeta { id: string; file: string; scale: number; sunAz: number; sunEl: number; Esky: [number, number, number]; hor: [number, number, number]; zen: [number, number, number] }
const META: Record<string, SkyMeta> = {
  dawn: { id: 'citrus_orchard_road_puresky', file: 'dawn', scale: 0.199, sunAz: 28.6, sunEl: 3.6, Esky: [3.948, 4.08, 4.672], hor: [0.495, 0.548, 0.653], zen: [1.061, 1.167, 1.436] },
  day: { id: 'kloofendal_48d_partly_cloudy_puresky', file: 'day', scale: 0.2481, sunAz: 34.3, sunEl: 47.9, Esky: [1.394, 1.594, 2.263], hor: [0.422, 0.455, 0.55], zen: [0.466, 0.514, 0.676] },
  afternoon: { id: 'table_mountain_1_puresky', file: 'afternoon', scale: 0.454, sunAz: 49.5, sunEl: 12.8, Esky: [0.509, 0.57, 0.737], hor: [0.46, 0.525, 0.499], zen: [0.075, 0.086, 0.124] },
  golden: { id: 'kloppenheim_06_puresky', file: 'golden', scale: 0.2058, sunAz: 38.7, sunEl: 6.5, Esky: [2.062, 2.595, 3.471], hor: [1.057, 0.793, 0.669], zen: [0.246, 0.38, 0.637] },
  dusk: { id: 'qwantani_dusk_2_puresky', file: 'dusk', scale: 0.1873, sunAz: 38.0, sunEl: 11.2, Esky: [3.712, 3.35, 4.982], hor: [0.905, 0.638, 0.795], zen: [0.608, 0.687, 1.197] },
  night: { id: 'kloppenheim_02_puresky', file: 'night', scale: 0.6845, sunAz: 35.6, sunEl: 17.0, Esky: [0.423, 0.539, 0.745], hor: [0.364, 0.427, 0.499], zen: [0.072, 0.096, 0.14] },
  storm: { id: 'overcast_soil_puresky', file: 'storm', scale: 0.3224, sunAz: -9.8, sunEl: 35.1, Esky: [4.701, 4.659, 4.681], hor: [0.833, 0.75, 0.67], zen: [1.817, 1.802, 1.817] },
  rain: { id: 'kloofendal_overcast_puresky', file: 'rain', scale: 0.2414, sunAz: 36.6, sunEl: 22.5, Esky: [3.732, 4.05, 4.77], hor: [0.639, 0.671, 0.74], zen: [0.987, 1.128, 1.407] },
  fog: { id: 'kloofendal_misty_morning_puresky', file: 'fog', scale: 0.5668, sunAz: 39.4, sunEl: 43.5, Esky: [3.519, 3.825, 4.455], hor: [0.787, 0.779, 0.814], zen: [1.034, 1.19, 1.495] },
};
/** Art direction per sky: where its sun sits in the world (azimuth, deg; 0 = +x east, 90 = +z), how bright the key
 *  light and the sky are (engine units: a clear noon sun ~3.3), the key colour, a sun/moon disc, exposure + grade. */
interface Look {
  sky: keyof typeof META; az: number; keyK: number; key: string; skyE: number; disc: 0 | 1 | 2;
  fog: number; exposure: number; sat: number; contrast: number; tint: [number, number, number]; vignette: number; bloom: number; day: number;
  /** minimum key elevation (deg): a sun on the horizon still lights from a few degrees up */
  minEl: number;
}
const LOOKS: Record<string, Look> = {
  night: { sky: 'night', az: 235, keyK: 0.42, key: '#8fa8e8', skyE: 0.075, disc: 2, fog: 0.0007, exposure: 3.1, sat: 0.92, contrast: 1.04, tint: [0.94, 0.98, 1.08], vignette: 0.42, bloom: 0.55, day: 0, minEl: 14 },
  dawn: { sky: 'dawn', az: 8, keyK: 1.15, key: '#ffa06a', skyE: 0.45, disc: 1, fog: 0.0009, exposure: 1.45, sat: 1.04, contrast: 1.03, tint: [1.03, 0.99, 0.98], vignette: 0.34, bloom: 0.4, day: 0.6, minEl: 4 },
  day: { sky: 'day', az: 78, keyK: 3.3, key: '#fffaf0', skyE: 1.05, disc: 1, fog: 0.00045, exposure: 1.0, sat: 1.06, contrast: 1.04, tint: [1.0, 1.0, 1.0], vignette: 0.3, bloom: 0.3, day: 1, minEl: 8 },
  afternoon: { sky: 'afternoon', az: 132, keyK: 3.0, key: '#ffe7bf', skyE: 0.72, disc: 1, fog: 0.0005, exposure: 1.05, sat: 1.06, contrast: 1.04, tint: [1.02, 1.0, 0.97], vignette: 0.3, bloom: 0.34, day: 1, minEl: 8 },
  golden: { sky: 'golden', az: 168, keyK: 2.6, key: '#ffb46a', skyE: 0.55, disc: 1, fog: 0.0006, exposure: 1.12, sat: 1.08, contrast: 1.05, tint: [1.04, 0.99, 0.94], vignette: 0.34, bloom: 0.42, day: 0.9, minEl: 5 },
  dusk: { sky: 'dusk', az: 186, keyK: 0.4, key: '#ff8a70', skyE: 0.3, disc: 0, fog: 0.0008, exposure: 1.75, sat: 1.0, contrast: 1.03, tint: [1.02, 0.97, 1.0], vignette: 0.38, bloom: 0.5, day: 0.35, minEl: 4 },
};
/** keyframes by hour (cyclic) */
const KEYS: [number, keyof typeof LOOKS][] = [[0, 'night'], [4.7, 'night'], [5.9, 'dawn'], [8.2, 'day'], [15.0, 'day'], [16.3, 'afternoon'], [17.6, 'golden'], [18.9, 'dusk'], [20.2, 'night'], [24, 'night']];
/** weather skies: the sun is hidden; how bright they are relative to a clear sky at the same hour */
const WEATHER: Record<'storm' | 'rain' | 'fog', { keyK: number; skyK: number; fog: number; exposure: number; sat: number; contrast: number }> = {
  storm: { keyK: 0.07, skyK: 0.42, fog: 0.0022, exposure: 1.45, sat: 0.78, contrast: 1.08 },
  rain: { keyK: 0.12, skyK: 0.62, fog: 0.0016, exposure: 1.3, sat: 0.86, contrast: 1.04 },
  fog: { keyK: 0.16, skyK: 0.85, fog: 0.0075, exposure: 1.05, sat: 0.84, contrast: 0.98 },
};
const lumOf = (c: number[]) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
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
uniform sampler2D tA, tB, tW;
// x: yaw (rad), y: radiance multiplier (1 / jpg scale * sky level), z: weight, w: texture ready
uniform vec4 uA, uB, uW;
uniform vec3 uSunDir, uSunRad, uMoonDir, uMoonRad, uBelow;
uniform float uSunSize, uLod, uLightning, uDiscs, uUnder;
uniform vec3 uUnderCol;
varying vec3 vDir;
const float EL0 = 0.20944; // the panoramas start 12 degrees under the horizon
vec3 pano(sampler2D t, vec4 P, vec3 d) {
  float c = cos(P.x), s = sin(P.x);
  vec3 r = vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
  float u = atan(r.z, r.x) * 0.15915494 + 0.5;
  float v = (asin(clamp(r.y, -0.2, 1.0)) + EL0) / (1.5707963 + EL0);
  return textureLod(t, vec2(u, clamp(v, 0.003, 0.999)), uLod).rgb * P.y;
}
void main() {
  vec3 d = normalize(vDir);
  // under the sea, every ray that misses the surface (and everything else) ends in the blue: dark below, lighter up
  if (uUnder > 0.5) { gl_FragColor = vec4(uUnderCol * (0.18 + 0.82 * smoothstep(-0.8, 0.6, d.y)), 1.0); return; }
  vec3 c = vec3(0.0); float w = 0.0;
  if (uA.z > 0.0 && uA.w > 0.5) { c += pano(tA, uA, d) * uA.z; w += uA.z; }
  if (uB.z > 0.0 && uB.w > 0.5) { c += pano(tB, uB, d) * uB.z; w += uB.z; }
  c = w > 0.0 ? c / w : uBelow;
  if (uW.z > 0.0 && uW.w > 0.5) c = mix(c, pano(tW, uW, d), uW.z);
  // the sun and moon discs (HDR, limb-darkened), a tight halo; hidden under the horizon
  if (uDiscs > 0.5) {
    float hz = smoothstep(-0.004, 0.006, d.y);
    float cs = dot(d, uSunDir);
    float ang = acos(clamp(cs, -1.0, 1.0)) / uSunSize;
    if (ang < 1.6) c += uSunRad * (1.0 - smoothstep(0.85, 1.0, ang)) * (1.0 - ang * ang * 0.35) * hz;
    c += uSunRad * (pow(max(cs, 0.0), 2400.0) * 0.02 + pow(max(cs, 0.0), 260.0) * 0.0025) * hz;
    float cm = dot(d, uMoonDir);
    float am = acos(clamp(cm, -1.0, 1.0)) / 0.0085;
    if (am < 1.6) c += uMoonRad * (1.0 - smoothstep(0.82, 1.0, am)) * (0.82 + 0.18 * sin(d.x * 900.0) * sin(d.y * 700.0)) * hz;
    c += uMoonRad * pow(max(cm, 0.0), 900.0) * 0.03 * hz;
  }
  // lightning lights the cloud deck from inside
  c *= 1.0 + uLightning * 3.0 * smoothstep(-0.02, 0.3, d.y);
  gl_FragColor = vec4(c, 1.0);
}`;

// ------------------------------------------------------------------------------------------------ the sky
export interface SkyOpts { shadows?: boolean; fog?: boolean; time?: number; grading?: boolean; /** set scene.environment (IBL) */ environment?: boolean; /** env cube size */ cube?: number }

const SKY_TEX = new Map<string, THREE.Texture>();
function skyTexture(file: string, onReady: () => void) {
  let t = SKY_TEX.get(file);
  if (t) { if (t.userData.ready) queueMicrotask(onReady); else (t.userData.wait as (() => void)[]).push(onReady); return t; }
  const base = (import.meta.env?.BASE_URL ?? '/') + 'sky/';
  t = new THREE.Texture();
  t.userData.ready = false; t.userData.wait = [onReady];
  SKY_TEX.set(file, t);
  const tex = t;
  new THREE.ImageLoader().load(base + file + '.jpg', (img) => {
    tex.image = img; tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8;
    tex.needsUpdate = true; tex.userData.ready = true;
    for (const f of tex.userData.wait as (() => void)[]) f();
    tex.userData.wait = [];
  }, undefined, () => console.warn('[sky] missing sky/' + file + '.jpg'));
  return t;
}

interface Slot { key: string; tex: THREE.Texture | null; U: THREE.Vector4 }

export class Sky {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly dome: THREE.Mesh;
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
  private focus = new THREE.Vector3();
  private radius = 40;
  private DU: Record<string, THREE.IUniform>;
  private slots: Slot[];
  private cube: THREE.WebGLCubeRenderTarget;
  private cubeCam: THREE.CubeCamera;
  private envScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envOn: boolean;
  private capSig = new Float32Array(10); private capT = 0; private envT = 0; private envSig = new Float32Array(10); private dirty = true;
  private lastShadowQ = -1;
  private _v = new THREE.Vector3(); private _v2 = new THREE.Vector3(); private _q = new THREE.Quaternion(); private _m = new THREE.Matrix4(); private _mInv = new THREE.Matrix4();
  private _c = new THREE.Color(); private _c2 = new THREE.Color(); private _key = new THREE.Color();

  constructor(readonly scene: THREE.Scene, o: SkyOpts = {}) {
    this.group.name = 'sky';
    this.time = o.time ?? ENV.hour ?? 12;
    this.driveGrading = o.grading !== false;
    this.envOn = o.environment !== false;
    const slot = (): Slot => ({ key: '', tex: null, U: new THREE.Vector4(0, 1, 0, 0) });
    this.slots = [slot(), slot(), slot()];
    this.DU = {
      uRadius: { value: 900 }, tA: { value: null }, tB: { value: null }, tW: { value: null },
      uA: { value: this.slots[0].U }, uB: { value: this.slots[1].U }, uW: { value: this.slots[2].U },
      uSunDir: ENV.uSunDir, uSunRad: { value: new THREE.Color() }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonRad: { value: new THREE.Color() },
      uBelow: { value: new THREE.Color(0.3, 0.4, 0.5) }, uSunSize: { value: 0.0075 }, uLod: { value: 0 }, uLightning: ENV.uLightning, uDiscs: { value: 1 },
      uUnder: { value: 0 }, uUnderCol: { value: new THREE.Color() },
    };
    const dm = new THREE.ShaderMaterial({ uniforms: this.DU, vertexShader: DOME_VS, fragmentShader: DOME_FS, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), dm);
    this.dome.frustumCulled = false; this.dome.renderOrder = -100; this.dome.name = 'skyDome';
    this.group.add(this.dome);
    ENV.noReflect.add(this.dome);
    // the env capture: the same dome material (sun excluded, blurred lod) seen by a cube camera
    const envDome = new THREE.Mesh(this.dome.geometry, dm); envDome.frustumCulled = false;
    this.envScene.add(envDome);
    const size = o.cube ?? 256;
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
    // load every sky up front (2 MB of JPG); the dome waits on each slot's texture
    for (const k of Object.keys(META)) skyTexture(META[k].file, () => { this.dirty = true; });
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

  /** put sky `key` in slot i with yaw (rad), radiance multiplier and weight */
  private setSlot(i: number, key: string, yaw: number, mult: number, weight: number) {
    const s = this.slots[i];
    if (s.key !== key) { s.key = key; s.tex = skyTexture(META[key].file, () => { this.dirty = true; }); this.DU[i === 0 ? 'tA' : i === 1 ? 'tB' : 'tW'].value = s.tex; }
    s.U.set(yaw, mult, weight, s.tex && s.tex.userData.ready ? 1 : 0);
  }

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
    const mA = META[A.sky], mB = META[B.sky];
    // sky radiance level: the sky's own horizontal irradiance brought to the look's target
    const multA = A.skyE / lumOf(mA.Esky) / mA.scale, multB = B.skyE / lumOf(mB.Esky) / mB.scale;
    const yawA = (A.az - mA.sunAz) * D2R, yawB = (B.az - mB.sunAz) * D2R;
    this.setSlot(0, A.sky, yawA, multA, 1 - t);
    this.setSlot(1, B.sky, yawB, multB, ka === kb ? 0 : t);
    // ---- sun (key) direction: each photo's sun, turned to its world azimuth, slerped across the blend
    const dirOf = (L: Look, m: SkyMeta, out: THREE.Vector3) => { const el = Math.max(m.sunEl, L.minEl) * D2R, az = L.az * D2R; return out.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)); };
    const dA = dirOf(A, mA, this._v), dB = dirOf(B, mB, this._v2);
    const kd = dA.lerp(dB, t).normalize();
    // the sun disc where the photo's sun was (true elevation; the light keeps its minimum)
    const trueEl = lerp(mA.sunEl, mB.sunEl, t) * D2R, trueAz = Math.atan2(kd.z, kd.x);
    this.sunDir.set(Math.cos(trueEl) * Math.cos(trueAz), Math.sin(trueEl), Math.cos(trueEl) * Math.sin(trueAz));
    const day = lerp(A.day, B.day, t);
    ENV.uDay.value = day;
    // ---- weather sky: the heaviest of storm / rain / fog, its brightest patch turned toward the light
    const storm = clamp(ENV.uStorm.value), rain = clamp(ENV.uRain.value), fogK = clamp(ENV.fogK), cloud = clamp(ENV.uCloud.value);
    let wk: 'storm' | 'rain' | 'fog' | '' = '', ww = 0;
    if (storm > 0.02) { wk = 'storm'; ww = smooth(clamp(storm * 1.1)); }
    else if (rain > 0.02 || cloud > 0.62) { wk = 'rain'; ww = smooth(clamp(Math.max(rain * 1.2, (cloud - 0.62) * 2.2))); }
    else if (fogK > 0.02) { wk = 'fog'; ww = smooth(clamp(fogK)); }
    const skyLevel = lerp(A.skyE, B.skyE, t);
    if (wk) {
      const mW = META[wk], W = WEATHER[wk];
      const mult = (skyLevel * W.skyK) / lumOf(mW.Esky) / mW.scale;
      this.setSlot(2, wk, trueAz - mW.sunAz * D2R, mult, ww);
    } else this.slots[2].U.z = 0;
    const W = wk ? WEATHER[wk] : null;
    // ---- key light: colour and intensity from the looks, dimmed by the weather; moon at night
    this._key.set(A.key).lerp(this._c.set(B.key), t);
    let keyK = lerp(A.keyK, B.keyK, t);
    if (W) { keyK *= lerp(1, W.keyK, ww); this._key.lerp(this._c.setRGB(0.82, 0.86, 0.92), ww * 0.7); }
    keyK *= 1 + ENV.uLightning.value * 0.0;
    ENV.uLightDir.value.copy(kd);
    this.sun.color.copy(this._key); this.sun.intensity = keyK;
    ENV.uKeyCol.value.copy(this._key).multiplyScalar(keyK);
    // the disc: sun by day (radiance ~ irradiance / solid angle, kept HDR for bloom), the moon by night
    const nightK = 1 - smooth(clamp(day / 0.35));
    const discK = (1 - ww) * (1 - nightK);
    const sunRad = this.DU.uSunRad.value as THREE.Color;
    sunRad.copy(this._key).multiplyScalar((A.disc === 1 || B.disc === 1 ? 1 : 0) * discK * Math.max(keyK, 0.4) * 14);
    const moonRad = this.DU.uMoonRad.value as THREE.Color;
    (this.DU.uMoonDir.value as THREE.Vector3).set(Math.cos(17 * D2R) * Math.cos(LOOKS.night.az * D2R), Math.sin(17 * D2R), Math.cos(17 * D2R) * Math.sin(LOOKS.night.az * D2R));
    this.moonDir.copy(this.DU.uMoonDir.value as THREE.Vector3);
    moonRad.setRGB(0.92, 0.95, 1.0).multiplyScalar(nightK * (1 - ww) * 1.6);
    // what glints on the water: the disc's radiance (moonlight by night)
    ENV.uGlintCol.value.copy(this._key).multiplyScalar(keyK * (nightK > 0.5 ? 9 : 12) * (1 - ww * 0.85));
    ENV.uSunDir.value.copy(this.sunDir);
    // ---- sky colours for the sea / fog / weather (radiance at the current level)
    const band = (m: SkyMeta, k: 'hor' | 'zen', mult: number, out: THREE.Color) => out.setRGB(m[k][0], m[k][1], m[k][2]).multiplyScalar(mult * m.scale);
    band(mA, 'hor', multA, this._c); band(mB, 'hor', multB, this._c2); this._c.lerp(this._c2, t);
    if (wk) { const mW = META[wk]; band(mW, 'hor', (skyLevel * WEATHER[wk].skyK) / lumOf(mW.Esky) / mW.scale, this._c2); this._c.lerp(this._c2, ww); }
    ENV.uSkyHor.value.copy(this._c); ENV.uSkyLow.value.copy(this._c);
    band(mA, 'zen', multA, this._c); band(mB, 'zen', multB, this._c2); this._c.lerp(this._c2, t);
    if (wk) { const mW = META[wk]; band(mW, 'zen', (skyLevel * WEATHER[wk].skyK) / lumOf(mW.Esky) / mW.scale, this._c2); this._c.lerp(this._c2, ww); }
    ENV.uSkyZen.value.copy(this._c); ENV.uSkyHi.value.copy(this._c).lerp(ENV.uSkyHor.value, 0.35); ENV.uSkyMid.value.copy(this._c).lerp(ENV.uSkyHor.value, 0.65);
    ENV.uCloudLit.value.copy(ENV.uSkyHor.value).multiplyScalar(1.4); ENV.uCloudShade.value.copy(ENV.uSkyZen.value).multiplyScalar(0.8);
    // sky irradiance on an upward surface (the IBL's diffuse term, for the sea and particles)
    const amb = skyLevel * (W ? lerp(1, W.skyK, ww) : 1);
    ENV.uAmbCol.value.copy(ENV.uSkyZen.value).lerp(ENV.uSkyHor.value, 0.4);
    const al = ENV.uAmbCol.value.r * 0.2126 + ENV.uAmbCol.value.g * 0.7152 + ENV.uAmbCol.value.b * 0.0722;
    ENV.uAmbCol.value.multiplyScalar(amb / Math.max(al, 1e-4));
    (this.DU.uBelow.value as THREE.Color).copy(ENV.uSkyHor.value);
    this.hemi.color.copy(ENV.uAmbCol.value).multiplyScalar(0.12);
    this.hemi.groundColor.setRGB(0.05, 0.09, 0.11).multiplyScalar(amb);
    this.hemi.intensity = 1 + ENV.uLightning.value * 8;
    // ---- fog: the horizon's colour, thicker in weather
    let fogDen = lerp(A.fog, B.fog, t);
    if (W) fogDen = lerp(fogDen, W.fog, ww);
    fogDen = lerp(fogDen, 0.012, smooth(clamp(ENV.fogK)) * 0.6);
    ENV.uFogCol.value.copy(ENV.uSkyHor.value);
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
    // ---- under the sea the dome is the deep water (lit by the sky above)
    this.DU.uUnder.value = ENV.underwater > 0 ? 1 : 0;
    if (ENV.underwater > 0) (this.DU.uUnderCol.value as THREE.Color).setRGB(0.014, 0.075, 0.1).multiply(this._c.copy(ENV.uAmbCol.value).multiplyScalar(0.35).add(this._c2.copy(ENV.uKeyCol.value).multiplyScalar(0.12 * Math.max(0, ENV.uLightDir.value.y)))).multiplyScalar(Math.exp(-ENV.underwater * 0.04));
    // ---- dome size from the camera's far plane
    if (camera && (camera as THREE.PerspectiveCamera).far) this.DU.uRadius.value = (camera as THREE.PerspectiveCamera).far * 0.9;
    // ---- re-capture the sky cube (and the PMREM environment) when the blend has moved
    this.capT += dt; this.envT += dt;
    const sig = this._sig;
    for (let k = 0; k < 3; k++) { const U = this.slots[k].U; sig[k * 3] = U.x; sig[k * 3 + 1] = U.y; sig[k * 3 + 2] = U.z * U.w; }
    sig[9] = ENV.uLightning.value;
    let dCap = 0, dEnv = 0;
    for (let k = 0; k < 10; k++) { dCap = Math.max(dCap, Math.abs(sig[k] - this.capSig[k]) / (k % 3 === 1 ? Math.max(1e-3, Math.abs(sig[k])) : 1)); dEnv = Math.max(dEnv, Math.abs(sig[k] - this.envSig[k]) / (k % 3 === 1 ? Math.max(1e-3, Math.abs(sig[k])) : 1)); }
    const r = engine.renderer;
    if (r && (this.dirty || (dCap > 0.004 && this.capT > 0.2))) {
      this.dirty = false; this.capT = 0; this.capSig.set(sig);
      this.capture(r);
      if (this.envOn && (dEnv > 0.03 || this.envT > 2 || !this.envRT)) { this.envT = 0; this.envSig.set(sig); this.prefilter(r); }
    }
  }
  private _sig = new Float32Array(10);

  private capture(r: THREE.WebGLRenderer) {
    const U = this.DU;
    const lod = U.uLod.value, discs = U.uDiscs.value, rad = U.uRadius.value, under = U.uUnder.value;
    U.uLod.value = 2.0; U.uDiscs.value = 0; U.uRadius.value = 5; U.uUnder.value = 0;
    this.cubeCam.position.set(0, 0, 0);
    this.cubeCam.update(r, this.envScene);
    U.uLod.value = lod; U.uDiscs.value = discs; U.uRadius.value = rad; U.uUnder.value = under;
  }
  private prefilter(r: THREE.WebGLRenderer) {
    if (!this.pmrem) { this.pmrem = new THREE.PMREMGenerator(r); }
    this.envRT = this.pmrem.fromCubemap(this.cube.texture, this.envRT);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 1;
  }

  dispose() {
    this.group.removeFromParent();
    ENV.noReflect.delete(this.dome);
    this.dome.geometry.dispose(); (this.dome.material as THREE.Material).dispose();
    this.sun.shadow.map?.dispose();
    this.cube.dispose(); this.envRT?.dispose(); this.pmrem?.dispose();
    if (ENV.skyCube === this.cube.texture) { ENV.skyCube = null; ENV.uSkyCube.value = null; }
    if (this.scene.fog === this.fog) this.scene.fog = null;
    if (this.envRT && this.scene.environment === this.envRT.texture) this.scene.environment = null;
  }
}
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** Create the sky, its lights, fog and environment in `scene`. Call sky.update(dt, camera) every frame. */
export function createSky(scene: THREE.Scene, o: SkyOpts = {}) { return new Sky(scene, o); }

/** Credits for the photographed skies (Poly Haven, CC0). */
export const SKY_CREDITS = Object.values(META).map((m) => `${m.id} (Poly Haven, CC0)`);
