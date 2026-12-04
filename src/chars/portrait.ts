// Portrait renders: a character (or creature) posed and lit in a private scene, rendered offscreen in HDR, then
// tone-mapped (ACES, like the game) and encoded to sRGB in our own pass -> transparent HTMLCanvasElement.
import * as THREE from 'three';
import type { CharLook } from '../data/types';
import { engine } from '../core/engine';
import { Character, lookKey } from './character';

export interface PortraitOpts {
  /** framing 'head' | 'bust' | 'full', or an anim id (posed at t, full framing) */
  pose?: string; expression?: string; size?: number;
  /** CSS colour, or null/undefined for transparent */
  bg?: string | null;
  /** seconds into the pose / anim */
  t?: number;
  /** turn of the character (radians; + shows their left side) */
  yaw?: number;
  /** render at size/pixel then upscale with nearest (crunchy) */
  pixel?: number;
}

let scene: THREE.Scene | null = null;
let cam: THREE.PerspectiveCamera;
let rtHDR: THREE.WebGLRenderTarget | null = null, rtLDR: THREE.WebGLRenderTarget | null = null;
let quad: THREE.Mesh, quadScene: THREE.Scene, quadCam: THREE.OrthographicCamera, quadMat: THREE.ShaderMaterial;
const cache = new Map<string, ImageData>();

function setup() {
  if (scene) return;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(20, 1, 0.05, 100);
  scene.add(new THREE.HemisphereLight(0xc4e0ff, 0x8a6a50, 1.05));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.2); key.position.set(2.5, 3.2, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9cc8ff, 1.3); rim.position.set(-3, 2, -3); scene.add(rim);
  scene.add(new THREE.AmbientLight(0x6a7aa8, 0.25));
  quadMat = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uExposure: { value: 1.0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tSrc; uniform float uExposure; varying vec2 vUv;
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
        gl_FragColor = vec4(toSRGB(aces(c)), a);
      }`,
    depthTest: false, depthWrite: false,
  });
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMat);
  quadScene = new THREE.Scene(); quadScene.add(quad);
  quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
}

/** Render a portrait canvas (cached per look + options). */
export function portrait(src: CharLook | Character, o: PortraitOpts = {}): HTMLCanvasElement {
  const look = (src as Character).look ?? (src as CharLook);
  const size = o.size ?? 256, px = Math.max(1, o.pixel ?? 1), S = Math.max(16, Math.round(size / px));
  const key = lookKey(look) + JSON.stringify({ ...o, size: S });
  let img = cache.get(key);
  if (!img) { img = render(look, o, S); cache.set(key, img); }
  const out = document.createElement('canvas'); out.width = size; out.height = size;
  const g = out.getContext('2d')!;
  if (o.bg) { g.fillStyle = o.bg; g.fillRect(0, 0, size, size); }
  const tmp = document.createElement('canvas'); tmp.width = S; tmp.height = S; tmp.getContext('2d')!.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = false; g.drawImage(tmp, 0, 0, size, size);
  return out;
}
export function clearPortraitCache() { cache.clear(); }

function render(look: CharLook, o: PortraitOpts, S: number): ImageData {
  setup();
  const r = engine.renderer;
  if (!rtHDR || rtHDR.width !== S) {
    rtHDR?.dispose(); rtLDR?.dispose();
    rtHDR = new THREE.WebGLRenderTarget(S, S, { type: THREE.HalfFloatType, samples: 4 });
    rtLDR = new THREE.WebGLRenderTarget(S, S, { type: THREE.UnsignedByteType });
  }
  const ch = new Character(look, { shadows: false, seed: 3 });
  ch.root.rotation.y = o.yaw ?? 0.32;
  const pose = o.pose || 'bust';
  const framing = pose === 'head' || pose === 'bust' || pose === 'full' ? pose : 'full';
  if (framing !== pose) ch.play(pose, { loop: true });
  if (o.expression) ch.setExpression(o.expression);
  const T = o.t ?? (framing !== pose ? 0.45 : 0.6);
  for (let t = 0; t < T; t += 1 / 30) ch.update(1 / 30, {});
  ch.update(1 / 60, {});
  scene!.add(ch.root);
  ch.root.updateMatrixWorld(true);
  // frame: a vertical span on the body, seen slightly from above like the game camera
  const P = ch.P, hatH = look.hat && look.hat !== 'none' ? P.hu * (look.hat === 'chef' ? 0.95 : 0.45) : 0;
  const top = P.crown + hatH + P.hu * 0.08, bot = framing === 'head' ? P.chin - P.hu * 0.25 : framing === 'bust' ? P.bustY - (P.shoulderY - P.bustY) * 1.2 : -0.05 * P.H;
  const box = new THREE.Box3();
  if (framing === 'full') { box.setFromObject(ch.mesh, true); }
  else { box.min.set(-P.shX * 1.6, bot, -P.hd); box.max.set(P.shX * 1.6, top, P.hd); }
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const span = Math.max(sz.y, sz.x * 1.05) * 1.08;
  const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  cam.position.set(c.x, c.y + dist * 0.12, c.z + dist); cam.lookAt(c.x, c.y, c.z); cam.updateProjectionMatrix();
  // render HDR (no tone mapping into a target), then tone-map + encode ourselves
  const prevRT = r.getRenderTarget(), prevClear = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha(), prevAuto = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false;
  r.setRenderTarget(rtHDR); r.setClearColor(0x000000, 0); r.clear(true, true, true);
  r.render(scene!, cam);
  quadMat.uniforms.tSrc.value = rtHDR!.texture;
  r.setRenderTarget(rtLDR); r.clear(true, true, true);
  r.render(quadScene, quadCam);
  const buf = new Uint8Array(S * S * 4);
  r.readRenderTargetPixels(rtLDR!, 0, 0, S, S, buf);
  r.setRenderTarget(prevRT); r.setClearColor(prevClear, prevAlpha); r.shadowMap.autoUpdate = prevAuto;
  scene!.remove(ch.root); ch.dispose();
  // flip rows (GL origin is bottom-left)
  const img = new ImageData(S, S);
  for (let y = 0; y < S; y++) img.data.set(buf.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
  return img;
}
