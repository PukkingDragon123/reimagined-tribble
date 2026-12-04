// Portrait renders: a character posed and lit in a private studio scene (warm key, cool rim, sky fill), stylized like
// the game (gfx/style stylize(): pixel albedo, painted terminator, matte), rendered offscreen in HDR, then tone-mapped
// (ACES, like the game), given the coloured ink silhouette line and encoded to sRGB in our own pass -> transparent
// HTMLCanvasElement. The character wears Limbo's painted pixel face page at detail 2 (512 px, flat 2D eyes).
// portrait() returns at once and repaints the same canvas when the weapon / race parts have loaded; portraitAsync()
// resolves after that.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { CharLook } from '../data/types';
import { engine } from '../core/engine';
import { Character, lookKey } from './character';
import { stylize } from '../gfx/style';

export interface PortraitOpts {
  /** framing 'head' | 'bust' | 'full', or an anim id (posed at t, full framing) */
  pose?: string; expression?: string; size?: number;
  /** CSS colour, or null/undefined for transparent */
  bg?: string | null;
  /** seconds into the pose / anim */
  t?: number;
  /** turn of the character (radians; + shows their left side) */
  yaw?: number;
  /** render at size/pixel then upscale (default 1: native resolution) */
  pixel?: number;
}

let scene: THREE.Scene | null = null;
let cam: THREE.PerspectiveCamera;
let rtHDR: THREE.WebGLRenderTarget | null = null, rtLDR: THREE.WebGLRenderTarget | null = null;
let quad: THREE.Mesh, quadScene: THREE.Scene, quadCam: THREE.OrthographicCamera, quadMat: THREE.ShaderMaterial;
const cache = new Map<string, ImageData>();
const _box = new THREE.Box3();

function setup() {
  if (scene) return;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(20, 1, 0.05, 100);
  scene.add(new THREE.HemisphereLight(0xc4e0ff, 0x8a6a50, 1.05));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.2); key.position.set(2.5, 3.2, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9cc8ff, 1.3); rim.position.set(-3, 2, -3); scene.add(rim);
  scene.add(new THREE.AmbientLight(0x6a7aa8, 0.15));
  const pm = new THREE.PMREMGenerator(engine.renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  pm.dispose();
  quadMat = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uExposure: { value: 1.0 }, uTexel: { value: new THREE.Vector2(1 / 256, 1 / 256) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tSrc; uniform float uExposure; uniform vec2 uTexel; varying vec2 vUv;
      vec3 RRTAndODTFit(vec3 v){ vec3 a = v*(v+0.0245786)-0.000090537; vec3 b = v*(0.983729*v+0.4329510)+0.238081; return a/b; }
      vec3 aces(vec3 c){
        const mat3 iM = mat3(vec3(0.59719,0.07600,0.02840), vec3(0.35458,0.90834,0.13383), vec3(0.04823,0.01566,0.83777));
        const mat3 oM = mat3(vec3(1.60475,-0.10208,-0.00327), vec3(-0.53108,1.10813,-0.07276), vec3(-0.07367,-0.00605,1.07602));
        c *= uExposure / 0.6; c = iM * c; c = RRTAndODTFit(c); c = oM * c; return clamp(c, 0.0, 1.0);
      }
      vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
      void main(){
        vec4 s = texture2D(tSrc, vUv);
        float a = clamp(s.a, 0.0, 1.0);
        vec3 c = a > 0.001 ? s.rgb / a : vec3(0.0);
        c = aces(c);
        // the game's coloured ink line on the silhouette: a deep, cooler shade of the colour it outlines
        float n = min(min(texture2D(tSrc, vUv + vec2(uTexel.x, 0.0)).a, texture2D(tSrc, vUv - vec2(uTexel.x, 0.0)).a),
                      min(texture2D(tSrc, vUv + vec2(0.0, uTexel.y)).a, texture2D(tSrc, vUv - vec2(0.0, uTexel.y)).a));
        float edge = a > 0.5 ? 1.0 - smoothstep(0.2, 0.6, n) : 0.0;
        c = mix(c, c * vec3(0.26, 0.24, 0.34) + vec3(0.02, 0.015, 0.04), edge * 0.85);
        gl_FragColor = vec4(toSRGB(c), a);
      }`,
    depthTest: false, depthWrite: false,
  });
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMat);
  quadScene = new THREE.Scene(); quadScene.add(quad);
  quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
}

/** Render a portrait canvas (cached per look + options); repainted in place once async parts have loaded. */
export function portrait(src: CharLook | Character, o: PortraitOpts = {}): HTMLCanvasElement {
  const look = (src as Character).look ?? (src as CharLook);
  const size = o.size ?? 256, px = Math.max(1, o.pixel ?? 1), S = Math.max(16, Math.round(size / px));
  const key = lookKey(look) + JSON.stringify({ ...o, size: S });
  const out = document.createElement('canvas'); out.width = size; out.height = size;
  const draw = (img: ImageData) => {
    const g = out.getContext('2d')!;
    g.clearRect(0, 0, size, size);
    if (o.bg) { g.fillStyle = o.bg; g.fillRect(0, 0, size, size); }
    const tmp = document.createElement('canvas'); tmp.width = S; tmp.height = S; tmp.getContext('2d')!.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = px > 1 ? false : true; g.drawImage(tmp, 0, 0, size, size);
  };
  const hit = cache.get(key);
  if (hit) { draw(hit); return out; }
  const r = render(look, o, S);
  cache.set(key, r.img);
  draw(r.img);
  r.later?.then((img) => { if (img) { cache.set(key, img); draw(img); } });
  return out;
}
/** Like portrait(), resolving once the weapon and race parts are in the picture. */
export async function portraitAsync(src: CharLook | Character, o: PortraitOpts = {}): Promise<HTMLCanvasElement> {
  const look = (src as Character).look ?? (src as CharLook);
  const size = o.size ?? 256, px = Math.max(1, o.pixel ?? 1), S = Math.max(16, Math.round(size / px));
  const key = lookKey(look) + JSON.stringify({ ...o, size: S });
  if (!cache.has(key)) {
    const r = render(look, o, S);
    cache.set(key, (await r.later) ?? r.img);
  }
  return portrait(src, o);
}
export function clearPortraitCache() { cache.clear(); }

interface Rendered { img: ImageData; later?: Promise<ImageData | null> }
function render(look: CharLook, o: PortraitOpts, S: number): Rendered {
  setup();
  const ch = new Character(look, { shadows: false, seed: 3, detail: 2, personality: '' });
  stylize(ch.root);
  ch.root.rotation.y = o.yaw ?? 0.32;
  const pose = o.pose || 'bust';
  const framing = pose === 'head' || pose === 'bust' || pose === 'full' ? pose : 'full';
  if (framing !== pose) ch.play(pose, { loop: true });
  if (o.expression) ch.setExpression(o.expression);
  const T = o.t ?? (framing !== pose ? 0.45 : 0.6);
  for (let t = 0; t < T; t += 1 / 30) ch.update(1 / 30, {});
  ch.update(1 / 60, {});
  const img = shoot(ch, look, framing, S);
  // the weapon / race-part GLBs: repaint once they are in (given up after a minute: the first render stands)
  const later = Promise.race([ch.ready.then(() => true), new Promise<boolean>((res) => setTimeout(() => res(false), 60000))]).then((ok) => {
    if (!ok) { ch.dispose(); return null; }
    ch.update(1 / 60, {});
    stylize(ch.root);
    const im = shoot(ch, look, framing, S);
    ch.dispose();
    return im;
  });
  return { img, later };
}

function shoot(ch: Character, look: CharLook, framing: string, S: number): ImageData {
  const r = engine.renderer;
  if (!rtHDR || rtHDR.width !== S) {
    rtHDR?.dispose(); rtLDR?.dispose();
    rtHDR = new THREE.WebGLRenderTarget(S, S, { type: THREE.HalfFloatType, samples: 4 });
    rtLDR = new THREE.WebGLRenderTarget(S, S, { type: THREE.UnsignedByteType });
  }
  scene!.add(ch.root);
  ch.root.updateMatrixWorld(true);
  // frame: a vertical span on the body (rig rest measurements x the body scale), seen slightly from above
  const d = ch.dims, k = ch.spec.scale, s = d.s, rs = d.rest;
  const hat = look.hat && look.hat !== 'none' ? (look.hat === 'chef' ? 0.2 : look.hat === 'bicorne' || look.hat === 'tricorn' ? 0.11 : 0.08) * s * d.headS : 0;
  const crown = rs.head[1] + 0.215 * d.headS * s;
  const top = (crown + hat + 0.045 * s) * k;
  const bot = (framing === 'head' ? rs.neck[1] - 0.04 * s : framing === 'bust' ? rs.chest[1] - 0.12 * s : 0) * k;
  // half-width: the head (and a hat's brim) for a head shot, the shoulders for a bust
  let half = framing === 'head' ? 0.2 * s * d.headS * k : Math.abs(rs.uarmL[0]) * 1.65 * k, hi = top;
  // the measured top of the posed mesh (a mohawk, a chef's hat) ...
  if (framing !== 'full') { _box.setFromObject(ch.mesh, true); if (!_box.isEmpty()) hi = Math.max(hi, _box.max.y + 0.025 * s * k); }
  // ... and a race part on the head (a cog's boiler head, a gillfolk's crest) can stand well above the rig's crown
  if (framing !== 'full' && ch.raceKit) for (const pt of ch.raceKit.parts) {
    if (pt.def.bone !== 'head' && pt.def.bone !== 'neck') continue;
    _box.setFromObject(pt.holder, true);
    if (_box.isEmpty()) continue;
    hi = Math.max(hi, _box.max.y + 0.02 * s * k);
    half = Math.max(half, Math.abs(_box.min.x) * 1.15, Math.abs(_box.max.x) * 1.15);
  }
  const box = new THREE.Box3();
  if (framing === 'full') box.setFromObject(ch.mesh, true);
  else { box.min.set(-half, bot, -0.12 * s * k); box.max.set(half, hi, 0.12 * s * k); }
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  // full: the whole figure fits; head / bust: framed on the height, broad shoulders run off the sides
  const span = Math.max(sz.y, sz.x * (framing === 'full' ? 1.05 : 0.78)) * 1.08;
  const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  cam.position.set(c.x, c.y + dist * 0.12, c.z + dist); cam.lookAt(c.x, c.y, c.z); cam.updateProjectionMatrix();
  // render HDR (no tone mapping into a target), then tone-map + encode ourselves
  const prevRT = r.getRenderTarget(), prevClear = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha(), prevAuto = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false;
  r.setRenderTarget(rtHDR); r.setClearColor(0x000000, 0); r.clear(true, true, true);
  r.render(scene!, cam);
  quadMat.uniforms.tSrc.value = rtHDR!.texture;
  quadMat.uniforms.uTexel.value.set(1 / S, 1 / S);
  r.setRenderTarget(rtLDR); r.clear(true, true, true);
  r.render(quadScene, quadCam);
  const buf = new Uint8Array(S * S * 4);
  r.readRenderTargetPixels(rtLDR!, 0, 0, S, S, buf);
  r.setRenderTarget(prevRT); r.setClearColor(prevClear, prevAlpha); r.shadowMap.autoUpdate = prevAuto;
  scene!.remove(ch.root);
  // flip rows (GL origin is bottom-left)
  const img = new ImageData(S, S);
  for (let y = 0; y < S; y++) img.data.set(buf.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
  return img;
}
