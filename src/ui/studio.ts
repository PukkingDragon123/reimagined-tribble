// THE ICON STUDIO (after OddWorld ICONS v8, minus its ink lines). Every icon and every live UI object is a detailed
// PBR model photographed by ONE rig: a warm key from the upper left, a cool fill, a strong cool rim from behind on the
// right, a warm kicker on the left, a soft top light and a studio environment for reflections; ACES; a 3/4 camera;
// MSAA on a supersampled frame; then a CPU finishing pass at 2x (depth ambient occlusion in crevices and contacts, a
// thin cool rim along the upper-right silhouette, a soft drop shadow), box-filtered to the final DEVICE size.
//   bake(root, w, h?, o?, out?)  -> canvas      a finished still (icons; tools/ui-assets bakes the catalogue with it)
//   shoot(root, cv, o)                          a live frame straight into a 2D canvas (GPU copy, no finishing pass)
//   shootInto(root, g, w, h, pose, shadow?)     the same with a ready pose and an optional cast shadow, allocation-free:
//                                               live.ts objects re-shoot every frame they move (the shared canvas only grows)
//   studio() / studioEnv() / setStudioZoom(fn) / devPx()  the shared renderer, its env map, device px per CSS px
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { craftify } from './craft/restyle';

export interface ShotOpts {
  /** model turn about its up axis (rad) */ yaw?: number;
  /** camera elevation (rad) */ pitch?: number;
  /** roll about the view axis (rad) */ roll?: number;
  /** vertical field of view (deg) */ fov?: number;
  /** fraction of the frame the silhouette fills */ fill?: number;
  /** frame shift (fraction of the frame; x right, y up) */ dx?: number; dy?: number;
  /** drop shadow opacity (0 = none) */ shadow?: number;
  /** depth AO strength */ ao?: number;
  /** 2D rim strength */ rim?: number;
  /** exposure */ exposure?: number;
  /** supersampling (2 or 4) */ ss?: number;
  /** light multipliers */ key?: number; rimLight?: number; env?: number;
  /** saturation / contrast of the finished colour */ sat?: number; con?: number;
  /** keep one framing across frames (live views: the model moves inside a still camera) */ lock?: FrameLock;
  /** use this camera as it is (physical objects mapped 1:1 to CSS px) */ camera?: THREE.Camera;
}
export interface FrameLock { ready: boolean; pos?: THREE.Vector3; quat?: THREE.Quaternion; proj?: THREE.Matrix4; near?: number; far?: number }
export const DEF_POSE = { yaw: 0.62, pitch: 0.42 };

let R: THREE.WebGLRenderer | null = null, dead = false, ENV: THREE.Texture | null = null, depthMat: THREE.ShaderMaterial | null = null;
const scene = new THREE.Scene(), pivot = new THREE.Group(), rollG = new THREE.Group();
const cam = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
const L = {} as Record<'key' | 'fill' | 'rim' | 'kick' | 'top', THREE.DirectionalLight> & { hemi: THREE.HemisphereLight };

/** the studio's renderer: one offscreen WebGL context shared by every icon and live object */
export function studio(): THREE.WebGLRenderer | null {
  if (R || dead) return R;
  try {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    R = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    R.setPixelRatio(1); R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.setClearColor(0x000000, 0);
    cv.addEventListener('webglcontextlost', (e) => e.preventDefault());
    const pm = new THREE.PMREMGenerator(R); ENV = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    scene.environment = ENV; scene.environmentIntensity = 0.6;
    L.key = new THREE.DirectionalLight(0xfff0dc, 2.6); L.key.position.set(-3.2, 4.6, 4.2);
    L.fill = new THREE.DirectionalLight(0xa8c4ff, 0.55); L.fill.position.set(4.5, 0.6, 3.2);
    L.rim = new THREE.DirectionalLight(0xcfe6ff, 4.2); L.rim.position.set(3.6, 3.0, -4.4);
    L.kick = new THREE.DirectionalLight(0xffc890, 1.7); L.kick.position.set(-4.2, 1.2, -3.4);
    L.top = new THREE.DirectionalLight(0xffffff, 0.45); L.top.position.set(0.2, 6, 0.4);
    L.hemi = new THREE.HemisphereLight(0xb8c8e0, 0x30261c, 0.25);
    for (const l of Object.values(L)) scene.add(l);
    scene.add(rollG); rollG.add(pivot);
    depthMat = new THREE.ShaderMaterial({
      uniforms: { uNear: { value: 1 }, uFar: { value: 2 } },
      vertexShader: '#include <common>\n#include <skinning_pars_vertex>\nvarying float vZ; void main(){\n#include <skinbase_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\nvec4 p = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\np = instanceMatrix * p;\n#endif\nvec4 mv = modelViewMatrix * p; vZ = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float uNear; uniform float uFar; varying float vZ; void main(){ float d = clamp((vZ - uNear) / (uFar - uNear), 0.0, 0.9999); vec3 e = fract(d * vec3(1.0, 255.0, 65025.0)); e -= e.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0); gl_FragColor = vec4(e, 1.0); }',
      side: THREE.DoubleSide,
    });
  } catch (e) { console.warn('[ui] icon studio: no WebGL', e); dead = true; R = null; }
  return R;
}
export function studioEnv() { studio(); return ENV; }
/** the UI zoom on top of the device ratio (ui.ts registers it) */
let zoomF = () => 1;
export function setStudioZoom(f: () => number) { zoomF = f; }
/** device pixels per CSS pixel for studio canvases */
export const devPx = () => Math.max(1, Math.min(4, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) * zoomF()));

// ------------------------------------------------------------------ framing
const _v = new THREE.Vector3(), _m = new THREE.Matrix4();
function frame(root: THREE.Object3D, w: number, h: number, o: ShotOpts): boolean {
  const pitch = o.pitch ?? DEF_POSE.pitch, fov = o.fov ?? 22;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root); if (box.isEmpty()) return false;
  const sph = box.getBoundingSphere(new THREE.Sphere()), dist = sph.radius / Math.sin((fov * Math.PI) / 360) * 1.15 + 0.01;
  cam.fov = fov; cam.aspect = w / h; cam.near = Math.max(0.01, dist - sph.radius * 2); cam.far = dist + sph.radius * 2;
  cam.position.set(sph.center.x, sph.center.y + Math.sin(pitch) * dist, sph.center.z + Math.cos(pitch) * dist);
  cam.up.set(0, 1, 0); cam.lookAt(sph.center); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  root.traverseVisible((n) => {
    const m = n as THREE.Mesh; if (!m.isMesh || n.userData.noFit) return;
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute | undefined; if (!pos) return;
    const step = Math.max(1, Math.floor(pos.count / 6000));
    _m.multiplyMatrices(cam.matrixWorldInverse, m.matrixWorld);
    for (let i = 0; i < pos.count; i += step) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(_m);
      const z = -_v.z; if (z < z0) z0 = z; if (z > z1) z1 = z;
      _v.applyMatrix4(cam.projectionMatrix);
      if (_v.x < x0) x0 = _v.x; if (_v.x > x1) x1 = _v.x; if (_v.y < y0) y0 = _v.y; if (_v.y > y1) y1 = _v.y;
    }
  });
  if (!isFinite(x0)) return false;
  const fill = o.fill ?? 0.8, s = Math.min((2 * fill) / Math.max(1e-6, x1 - x0), (2 * fill) / Math.max(1e-6, y1 - y0));
  const cx = (x0 + x1) / 2 - ((o.dx ?? 0) * 2) / s, cy = (y0 + y1) / 2 - ((o.dy ?? 0) * 2) / s;
  cam.near = Math.max(0.005, z0 * 0.98); cam.far = z1 * 1.02 + 0.01; cam.updateProjectionMatrix();
  _m.set(s, 0, 0, -s * cx, 0, s, 0, -s * cy, 0, 0, 1, 0, 0, 0, 0, 1);
  cam.projectionMatrix.premultiply(_m); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  return true;
}
/** put the model on the turntable, aim (or reuse a locked framing); returns the camera to use, or null */
function stage(root: THREE.Object3D, w: number, h: number, o: ShotOpts): THREE.Camera | null {
  pivot.add(root); pivot.rotation.set(0, o.yaw ?? DEF_POSE.yaw, 0); rollG.rotation.set(0, 0, 0); rollG.updateMatrixWorld(true);
  if (o.camera) return o.camera;
  const lk = o.lock;
  if (lk?.ready) {
    cam.position.copy(lk.pos!); cam.quaternion.copy(lk.quat!); cam.near = lk.near!; cam.far = lk.far!; cam.updateMatrixWorld(true);
    cam.projectionMatrix.copy(lk.proj!); cam.projectionMatrixInverse.copy(lk.proj!).invert();
    if (o.roll) { rollG.rotation.z = o.roll; rollG.updateMatrixWorld(true); }
    return cam;
  }
  if (!frame(rollG, w, h, o)) return null;
  if (o.roll) { rollG.rotation.z = o.roll; frame(rollG, w, h, o); }
  if (lk) { lk.pos = cam.position.clone(); lk.quat = cam.quaternion.clone(); lk.proj = cam.projectionMatrix.clone(); lk.near = cam.near; lk.far = cam.far; lk.ready = true; }
  return cam;
}
function rig(o: ShotOpts, r: THREE.WebGLRenderer) {
  L.key.intensity = 2.6 * (o.key ?? 1); L.rim.intensity = 4.2 * (o.rimLight ?? 1); scene.environmentIntensity = 0.6 * (o.env ?? 1);
  r.toneMappingExposure = o.exposure ?? 1.0;
}

// ------------------------------------------------------------------ finishing helpers
function blur(f: Float32Array, w: number, h: number, r: number, n = 2, tmp = new Float32Array(f.length)) {
  if (r < 1) return f; const k = 1 / (2 * r + 1);
  for (let p = 0; p < n; p++) {
    for (let y = 0; y < h; y++) { const o = y * w; let acc = 0; for (let i = -r; i <= r; i++) acc += f[o + Math.min(w - 1, Math.max(0, i))]; for (let x = 0; x < w; x++) { tmp[o + x] = acc * k; acc += f[o + Math.min(w - 1, x + r + 1)] - f[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let acc = 0; for (let i = -r; i <= r; i++) acc += tmp[Math.min(h - 1, Math.max(0, i)) * w + x]; for (let y = 0; y < h; y++) { f[y * w + x] = acc * k; acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  }
  return f;
}

// ------------------------------------------------------------------ bake (a finished still)
let rt: THREE.WebGLRenderTarget | null = null;
/** photograph a model as a finished icon, w x h DEVICE px. The model is put back where it was. */
export function bake(root: THREE.Object3D, w: number, h = w, o: ShotOpts = {}, out?: HTMLCanvasElement): HTMLCanvasElement {
  w = Math.max(8, Math.round(w)); h = Math.max(8, Math.round(h));
  const cv = out ?? document.createElement('canvas'); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const r = studio(); if (!r || !depthMat) return cv;
  const pose: ShotOpts = { ...DEF_POSE, ...((root.userData.iconPose ?? {}) as ShotOpts), ...o };
  const ss = pose.ss ?? (w * h <= 160 * 160 ? 4 : 2), SW = w * ss, SH = h * ss, HW = w * 2, HH = h * 2, f = ss / 2;
  const prevParent = root.parent, prevPos = root.position.clone(), prevRot = root.rotation.clone();
  if (!root.userData.noCraft) craftify(root);
  const camUsed = stage(root, w, h, pose);
  const restore = () => { pivot.remove(root); root.position.copy(prevPos); root.rotation.copy(prevRot); prevParent?.add(root); };
  if (!camUsed) { restore(); return cv; }
  rig(pose, r);
  if (!rt || rt.width !== HW || rt.height !== HH) { rt?.dispose(); rt = new THREE.WebGLRenderTarget(HW, HH, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: true }); }
  const pc = camUsed as THREE.PerspectiveCamera; depthMat.uniforms.uNear.value = pc.near; depthMat.uniforms.uFar.value = pc.far;
  const dep = new Uint8Array(HW * HH * 4), col = new Uint8Array(SW * SH * 4);
  try {
    scene.overrideMaterial = depthMat; r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(); r.render(scene, camUsed);
    r.readRenderTargetPixels(rt, 0, 0, HW, HH, dep);
    scene.overrideMaterial = null; r.setRenderTarget(null);
    grow(r, SW, SH); r.setViewport(0, 0, SW, SH); r.setScissor(0, 0, SW, SH); r.setScissorTest(true); r.clear(); r.render(scene, camUsed);
    const gl = r.getContext(); gl.readPixels(0, 0, SW, SH, gl.RGBA, gl.UNSIGNED_BYTE, col);
  } finally { scene.overrideMaterial = null; r.setScissorTest(false); r.setRenderTarget(null); restore(); }
  finish(col, dep, SW, HW, HH, f, w, h, pose, cv);
  return cv;
}
function finish(col: Uint8Array, dep: Uint8Array, SW: number, HW: number, HH: number, f: number, w: number, h: number, o: ShotOpts, cv: HTMLCanvasElement) {
  const N = HW * HH, Cr = new Float32Array(N), Cg = new Float32Array(N), Cb = new Float32Array(N), A = new Float32Array(N), D = new Float32Array(N);
  const kf = 1 / (f * f * 255);
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) { const k = (((HH - 1 - y) * f + (f - 1 - j)) * SW + x * f + i) * 4; r += col[k]; g += col[k + 1]; b += col[k + 2]; a += col[k + 3]; }
    const p = y * HW + x; Cr[p] = r * kf; Cg[p] = g * kf; Cb[p] = b * kf; A[p] = a * kf;
    const kd = ((HH - 1 - y) * HW + x) * 4; D[p] = dep[kd + 3] > 0 ? dep[kd] / 255 + dep[kd + 1] / 65025 + dep[kd + 2] / 16581375 : 1;
  }
  // ambient occlusion: a pixel behind its surroundings (wide + tight unsharp of the depth) is shaded
  const ao = o.ao ?? 0.55, rimK = o.rim ?? 0.5;
  if (ao > 0) {
    const big = blur(D.slice(), HW, HH, Math.max(2, Math.round(HW * 0.045)), 2), small = blur(D.slice(), HW, HH, Math.max(1, Math.round(HW * 0.012)), 2);
    for (let p = 0; p < N; p++) { if (A[p] <= 0) continue; const k = 1 - ao * Math.min(0.85, Math.max(0, D[p] - big[p]) * 1.9 + Math.max(0, D[p] - small[p]) * 4.9); Cr[p] *= k; Cg[p] *= k; Cb[p] *= k; }
  }
  // a thin cool rim along the upper-right silhouette (from a softened alpha's gradient)
  if (rimK > 0) {
    const As = blur(A.slice(), HW, HH, Math.max(1, Math.round(HW / 80)), 1);
    for (let y = 1; y < HH - 1; y++) for (let x = 1; x < HW - 1; x++) {
      const p = y * HW + x; if (A[p] < 0.5) continue;
      let gx = As[p + 1] - As[p - 1], gy = As[p + HW] - As[p - HW]; const gl = Math.hypot(gx, gy); if (gl < 0.02) continue;
      gx = -gx / gl; gy = -gy / gl; const dir = gx * 0.62 - gy * 0.78; if (dir <= 0) continue;
      const k = rimK * Math.pow(dir, 1.4) * Math.min(1, gl * 2.2) * 0.7;
      Cr[p] += (0.86 * A[p] - Cr[p]) * k; Cg[p] += (0.93 * A[p] - Cg[p]) * k; Cb[p] += (1.0 * A[p] - Cb[p]) * k;
    }
  }
  // down to the final size
  const n = w * h, R2 = new Float32Array(n), G2 = new Float32Array(n), B2 = new Float32Array(n), A2 = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, q = y * 2 * HW + x * 2;
    R2[p] = (Cr[q] + Cr[q + 1] + Cr[q + HW] + Cr[q + HW + 1]) * 0.25; G2[p] = (Cg[q] + Cg[q + 1] + Cg[q + HW] + Cg[q + HW + 1]) * 0.25;
    B2[p] = (Cb[q] + Cb[q + 1] + Cb[q + HW] + Cb[q + HW + 1]) * 0.25; A2[p] = (A[q] + A[q + 1] + A[q + HW] + A[q + HW + 1]) * 0.25;
  }
  const sh = o.shadow ?? 0.45;
  if (sh > 0) {
    const S = new Float32Array(n), oy = Math.max(1, Math.round(h * 0.04)), ox = Math.round(w * 0.01);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const sy = y - oy, sx = x - ox; if (sy >= 0 && sx >= 0 && sx < w) S[y * w + x] = A2[sy * w + sx]; }
    blur(S, w, h, Math.max(1, Math.round(w * 0.025)), 3);
    for (let p = 0; p < n; p++) { const a = S[p] * sh * (1 - A2[p]); if (a <= 0) continue; R2[p] += 0.012 * a; G2[p] += 0.008 * a; B2[p] += 0.006 * a; A2[p] += a; }
  }
  const g = cv.getContext('2d')!, img = g.createImageData(w, h), d = img.data, sat = o.sat ?? 1.06, con = o.con ?? 1.04;
  for (let p = 0; p < n; p++) {
    const a = Math.min(1, A2[p]); if (a <= 0.002) continue;
    let r = R2[p] / a, gg = G2[p] / a, b = B2[p] / a; const l = r * 0.3 + gg * 0.59 + b * 0.11;
    r = (l + (r - l) * sat - 0.5) * con + 0.5; gg = (l + (gg - l) * sat - 0.5) * con + 0.5; b = (l + (b - l) * sat - 0.5) * con + 0.5;
    d[p * 4] = Math.max(0, Math.min(255, r * 255)); d[p * 4 + 1] = Math.max(0, Math.min(255, gg * 255)); d[p * 4 + 2] = Math.max(0, Math.min(255, b * 255)); d[p * 4 + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
}

// ------------------------------------------------------------------ live frames
/** the shared canvas only ever grows (bakes and live views of every size share it without reallocating) */
function grow(r: THREE.WebGLRenderer, w: number, h: number) {
  const c = r.domElement; if (c.width < w || c.height < h) r.setSize(Math.max(c.width, w), Math.max(c.height, h), false);
}
/** a soft shadow the live frame casts on the UI behind it (device px) */
export interface LiveShadow { x: number; y: number; blur: number; color: string }
/** one live frame into a 2D context, w x h device px, with a ready pose (no merging, no allocation); the frame is
 *  rendered into the top-left of the shared canvas and copied on the GPU. Physical UI objects call this every
 *  frame they move. */
export function shootInto(root: THREE.Object3D, g: CanvasRenderingContext2D, w: number, h: number, pose: ShotOpts, shadow?: LiveShadow | null) {
  const r = studio(); if (!r || w < 2 || h < 2) return;
  if (!root.userData.noCraft) craftify(root);
  const prevParent = root.parent; const camUsed = stage(root, w, h, pose);
  try {
    if (!camUsed) return;
    rig(pose, r); grow(r, w, h);
    const c = r.domElement, y0 = c.height - h;
    r.setRenderTarget(null); r.setViewport(0, y0, w, h); r.setScissor(0, y0, w, h); r.setScissorTest(true);
    r.setClearColor(0x000000, 0); r.clear(); r.render(scene, camUsed); r.setScissorTest(false);
    g.clearRect(0, 0, w, h);
    if (shadow) { g.shadowColor = shadow.color; g.shadowBlur = shadow.blur; g.shadowOffsetX = shadow.x; g.shadowOffsetY = shadow.y; }
    g.drawImage(c, 0, 0, w, h, 0, 0, w, h);
    if (shadow) { g.shadowColor = 'rgba(0,0,0,0)'; g.shadowBlur = 0; g.shadowOffsetX = 0; g.shadowOffsetY = 0; }
  } finally { pivot.remove(root); prevParent?.add(root); }
}
/** one live frame of a model straight into a 2D canvas (sized in device px by the caller); no CPU finishing */
export function shoot(root: THREE.Object3D, cv: HTMLCanvasElement, o: ShotOpts = {}) {
  const pose: ShotOpts = { ...DEF_POSE, ...((root.userData.iconPose ?? {}) as ShotOpts), ...o };
  shootInto(root, cv.getContext('2d')!, cv.width, cv.height, pose);
}

// ------------------------------------------------------------------ a shot queue (many icons appearing at once never stall a frame)
const shotQ: (() => void)[] = []; let qOn = false;
export function queueShot(f: () => void) {
  shotQ.push(f); if (qOn) return; qOn = true;
  const run = () => { const t0 = performance.now(); while (shotQ.length && performance.now() - t0 < 8) { try { shotQ.shift()!(); } catch (e) { console.warn('[ui] shot', e); } } if (shotQ.length) requestAnimationFrame(run); else qOn = false; };
  requestAnimationFrame(run);
}
