// Realism post passes (after Limbo Phobia's postfx): run between the scene render and the bloom/grade.
//  - SSAO from the depth buffer (half res, normals rebuilt from depth, depth-aware blur in the composite)
//  - volumetric sun shafts: the bright sky masked by the depth buffer, blurred radially toward the sun (quarter res)
//  - exponential height mist over the sea (analytic optical depth, Henyey-Greenstein sun glow), plus horizon haze
//  - the grade (GradeShader): exposure + ACES, then L's display-space grade (gain/lift/gamma, saturation, tint, gentle
//    S-curve over a lifted floor, split tone), bloom lens dirt, vignette, chromatic fringe, grain, flash, letterbox.
// The sea writes alpha 0 (water mask): no AO on water. POSTU is driven by gfx/sky.ts (sun, mist colour) and weather.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** shared post uniforms (sky/weather write these every frame) */
export const POSTU = {
  uAO: { value: 0.9 },
  uAORadius: { value: 1.3 },
  uShafts: { value: 0.55 },
  /** ground mist: density at the sea surface (1/m), scale height (m), amount 0..1 */
  uMistDen: { value: 0.0035 },
  uMistH: { value: 9.0 },
  uMist: { value: 1.0 },
  uMistCol: { value: new THREE.Color(0.6, 0.7, 0.8) },
  uSunCol: { value: new THREE.Color(3, 2.9, 2.7) },
  uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.4).normalize() },
  uSeaLevel: { value: 0 },
  /** coloured ink outline (gfx/style.ts look): strength 0..1, thickness in px, fade-out distance [start, end] m */
  uInk: { value: 1.0 },
  uInkPx: { value: 1.0 },
  uInkFade: { value: new THREE.Vector2(45, 150) },
  uInkCol: { value: new THREE.Color(0.05, 0.03, 0.07) },
};

const VS = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const AO_FS = /* glsl */`
uniform sampler2D tDepth; uniform mat4 uProjInv, uProj; uniform vec2 uRes; uniform float uRadius, uTime;
varying vec2 vUv;
vec3 vpos(vec2 uv, float d) { vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  float d = texture2D(tDepth, vUv).r;
  if (d >= 0.99999) { gl_FragColor = vec4(1.0); return; }
  vec3 P = vpos(vUv, d);
  // normal from the depth neighbours (the smaller step each way, so edges do not smear)
  vec2 px = 1.0 / uRes;
  vec3 pr = vpos(vUv + vec2(px.x, 0.0), texture2D(tDepth, vUv + vec2(px.x, 0.0)).r), pl = vpos(vUv - vec2(px.x, 0.0), texture2D(tDepth, vUv - vec2(px.x, 0.0)).r);
  vec3 pu = vpos(vUv + vec2(0.0, px.y), texture2D(tDepth, vUv + vec2(0.0, px.y)).r), pd = vpos(vUv - vec2(0.0, px.y), texture2D(tDepth, vUv - vec2(0.0, px.y)).r);
  vec3 dx = abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl;
  vec3 dy = abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd;
  vec3 N = normalize(cross(dx, dy));
  vec3 T = normalize(abs(N.y) < 0.9 ? cross(N, vec3(0.0, 1.0, 0.0)) : cross(N, vec3(1.0, 0.0, 0.0))), B = cross(N, T);
  float rad = uRadius * clamp(-P.z / 6.0, 0.35, 1.0);
  float a0 = ign(gl_FragCoord.xy + fract(uTime) * 37.0) * 6.2831853, occ = 0.0;
  for (int i = 0; i < 12; i++) {
    float fi = float(i) + 0.5, a = a0 + fi * 2.3999632, r = rad * sqrt(fi / 12.0);
    vec3 S = P + (T * cos(a) + B * sin(a)) * r + N * r * 0.35;
    vec4 q = uProj * vec4(S, 1.0); vec2 uv = q.xy / q.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
    vec3 Q = vpos(uv, texture2D(tDepth, uv).r);
    vec3 v = Q - P; float l = length(v);
    occ += max(0.0, dot(v, N) / max(l, 1e-3) - 0.12) * (1.0 - smoothstep(rad * 0.8, rad * 2.2, l));
  }
  gl_FragColor = vec4(vec3(clamp(1.0 - occ / 12.0 * 1.6, 0.0, 1.0)), 1.0);
}`;

const SHAFT_MASK_FS = /* glsl */`
uniform sampler2D tColor, tDepth; uniform vec2 uSun; uniform float uAspect;
varying vec2 vUv;
void main() {
  float sky = step(0.99999, texture2D(tDepth, vUv).r);
  vec3 c = texture2D(tColor, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec2 dv = (vUv - uSun) * vec2(uAspect, 1.0);
  float near = exp(-dot(dv, dv) * 3.0);
  gl_FragColor = vec4(c * sky * smoothstep(0.35, 2.5, l) * near, 1.0);
}`;
const SHAFT_BLUR_FS = /* glsl */`
uniform sampler2D tMask; uniform vec2 uSun; uniform float uLen;
varying vec2 vUv;
void main() {
  vec2 d = (uSun - vUv) * uLen / 40.0;
  vec2 uv = vUv; vec3 acc = vec3(0.0); float w = 1.0;
  for (int i = 0; i < 40; i++) { acc += texture2D(tMask, uv).rgb * w; w *= 0.955; uv += d; }
  gl_FragColor = vec4(acc / 16.0, 1.0);
}`;

const COMP_FS = /* glsl */`
uniform sampler2D tColor, tDepth, tAO, tShaft;
uniform mat4 uProjInv, uViewInv; uniform vec3 uCam; uniform vec2 uRes;
uniform float uAO, uShafts, uShaftVis, uMistDen, uMistH, uMist, uSeaLevel;
uniform vec3 uMistCol, uSunCol, uSunDir;
uniform float uInk, uInkPx; uniform vec2 uInkFade; uniform vec3 uInkCol;
varying vec2 vUv;
vec3 vpos(vec2 uv, float d) { vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float vz(vec2 uv) { float d = texture2D(tDepth, uv).r; return d >= 0.99999 ? 1e5 : -vpos(uv, d).z; }
void main() {
  vec4 src = texture2D(tColor, vUv);
  vec3 c = src.rgb;
  float d = texture2D(tDepth, vUv).r;
  bool sky = d >= 0.99999;
  vec3 P = vpos(vUv, sky ? 0.9999 : d);
  // ---- coloured ink (gfx/style.ts): silhouettes drawn on the NEARER side (one pixel, sits on the object) plus
  // creases from the depth Laplacian; only on pixels whose alpha is exactly 1 (styled, inkable). The ink is a deep,
  // saturated shade of what it outlines, never flat black, and fades out with distance.
  if (!sky && uInk > 0.0 && src.a > 0.9975) {
    vec2 px = uInkPx / uRes; float z0 = -P.z;
    float zl = vz(vUv - vec2(px.x, 0.0)), zr = vz(vUv + vec2(px.x, 0.0)), zd = vz(vUv - vec2(0.0, px.y)), zu = vz(vUv + vec2(0.0, px.y));
    float k0 = max(z0, 0.5);
    // diagonals too: silhouettes stay unbroken on slanted edges
    float za = vz(vUv + px * vec2(0.7071, 0.7071)), zb = vz(vUv + px * vec2(-0.7071, 0.7071)), zc = vz(vUv + px * vec2(0.7071, -0.7071)), ze = vz(vUv - px * 0.7071);
    float jump = max(max(max(zl, zr), max(zd, zu)), max(max(za, zb), max(zc, ze))) - z0;
    float eD = smoothstep(0.035, 0.08, jump / k0);
    float near = min(min(zl, zr), min(zd, zu));
    float lap = (abs(zl + zr - 2.0 * z0) + abs(zu + zd - 2.0 * z0)) / k0;
    float eC = smoothstep(0.05, 0.11, lap) * step(z0 - near, 0.03 * k0) * (1.0 - eD) * 0.7;
    float e = max(eD, eC) * (1.0 - smoothstep(uInkFade.x, uInkFade.y, z0)) * uInk;
    vec3 dk = c * 0.26; float dl = dot(dk, vec3(0.333)); dk = max(mix(vec3(dl), dk, 1.7), 0.0);
    c = mix(c, mix(uInkCol, dk * vec3(0.92, 0.86, 1.08), 0.45), clamp(e * 1.15, 0.0, 1.0));
  }
  // ---- SSAO, depth-aware 3x3 blur of the half-res term; none on water (alpha 0) or sky
  if (!sky && uAO > 0.0) {
    vec2 tx = 2.0 / uRes; float sum = 0.0, wsum = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y)) * tx;
      float dz = abs(vpos(vUv + o, texture2D(tDepth, vUv + o).r).z - P.z);
      float w = 1.0 / (1.0 + dz * 6.0);
      sum += texture2D(tAO, vUv + o).r * w; wsum += w;
    }
    float ao = sum / wsum;
    c *= mix(1.0, ao, uAO * (src.a > 0.9975 ? 1.0 : src.a > 0.99 ? 0.4 : clamp(src.a, 0.0, 1.0))); // grass and leaves: light AO
  }
  // ---- height mist: optical depth of an exponential layer along the view ray
  vec3 wp = (uViewInv * vec4(P, 1.0)).xyz;
  vec3 rd = wp - uCam; float L = length(rd); rd /= max(L, 1e-4);
  if (sky) L = 6000.0;
  float h0 = max(uCam.y - uSeaLevel, 0.0) / uMistH;
  float k = rd.y * L / uMistH;
  float od = uMistDen * exp(-h0) * L * (abs(k) > 1e-3 ? (1.0 - exp(-k)) / k : 1.0);
  float f = (1.0 - exp(-od)) * uMist;
  if (sky) f *= smoothstep(0.25, 0.0, rd.y);
  float mu = dot(rd, uSunDir), g = 0.62;
  float hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) * 0.08;
  vec3 mist = uMistCol + uSunCol * hg * smoothstep(-0.1, 0.1, uSunDir.y);
  c = mix(c, mist, clamp(f, 0.0, 1.0));
  // ---- sun shafts
  c += texture2D(tShaft, vUv).rgb * uShafts * uShaftVis;
  gl_FragColor = vec4(c, src.a);
}`;

const rt = (w: number, h: number, type: THREE.TextureDataType = THREE.HalfFloatType) => new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });

/** AO + shafts + mist, composited onto the scene colour (needs readBuffer.depthTexture). */
export class AtmoPass extends Pass {
  camera: THREE.Camera | null = null;
  enabledAO = true; enabledShafts = true; enabledMist = true;
  private aoRT = rt(4, 4, THREE.UnsignedByteType);
  private maskRT = rt(4, 4); private shaftRT = rt(4, 4);
  private ao: FullScreenQuad; private mask: FullScreenQuad; private blur: FullScreenQuad; private comp: FullScreenQuad;
  private aoU: Record<string, THREE.IUniform>; private maskU: Record<string, THREE.IUniform>; private blurU: Record<string, THREE.IUniform>; private compU: Record<string, THREE.IUniform>;
  private w = 1; private h = 1; private t = 0;
  private _v = new THREE.Vector3();
  constructor() {
    super();
    this.needsSwap = true;
    this.aoU = { tDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2(1, 1) }, uRadius: POSTU.uAORadius, uTime: { value: 0 } };
    this.ao = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.aoU, vertexShader: VS, fragmentShader: AO_FS, depthTest: false, depthWrite: false }));
    this.maskU = { tColor: { value: null }, tDepth: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 } };
    this.mask = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.maskU, vertexShader: VS, fragmentShader: SHAFT_MASK_FS, depthTest: false, depthWrite: false }));
    this.blurU = { tMask: { value: this.maskRT.texture }, uSun: this.maskU.uSun, uLen: { value: 0.9 } };
    this.blur = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.blurU, vertexShader: VS, fragmentShader: SHAFT_BLUR_FS, depthTest: false, depthWrite: false }));
    this.compU = {
      tColor: { value: null }, tDepth: { value: null }, tAO: { value: this.aoRT.texture }, tShaft: { value: this.shaftRT.texture },
      uProjInv: this.aoU.uProjInv, uViewInv: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uRes: { value: new THREE.Vector2(1, 1) },
      uAO: POSTU.uAO, uShafts: POSTU.uShafts, uShaftVis: { value: 0 }, uMistDen: POSTU.uMistDen, uMistH: POSTU.uMistH, uMist: POSTU.uMist, uSeaLevel: POSTU.uSeaLevel,
      uMistCol: POSTU.uMistCol, uSunCol: POSTU.uSunCol, uSunDir: POSTU.uSunDir,
      uInk: POSTU.uInk, uInkPx: POSTU.uInkPx, uInkFade: POSTU.uInkFade, uInkCol: POSTU.uInkCol,
    };
    this.comp = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.compU, vertexShader: VS, fragmentShader: COMP_FS, depthTest: false, depthWrite: false }));
  }
  setSize(w: number, h: number) {
    this.w = w; this.h = h;
    this.aoRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.maskRT.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2)); this.shaftRT.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    (this.aoU.uRes.value as THREE.Vector2).set(Math.max(1, w >> 1), Math.max(1, h >> 1));
    (this.compU.uRes.value as THREE.Vector2).set(w, h);
    this.maskU.uAspect.value = w / Math.max(1, h);
  }
  render(r: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const cam = this.camera, depth = readBuffer.depthTexture;
    this.compU.tColor.value = readBuffer.texture;
    if (!cam || !depth) { this.copyThrough(r, writeBuffer, readBuffer); return; }
    this.t += 1 / 60;
    cam.updateMatrixWorld();
    (this.aoU.uProjInv.value as THREE.Matrix4).copy(cam.projectionMatrixInverse);
    (this.aoU.uProj.value as THREE.Matrix4).copy(cam.projectionMatrix);
    (this.compU.uViewInv.value as THREE.Matrix4).copy(cam.matrixWorld);
    (this.compU.uCam.value as THREE.Vector3).setFromMatrixPosition(cam.matrixWorld);
    this.aoU.tDepth.value = depth; this.compU.tDepth.value = depth; this.maskU.tDepth.value = depth; this.maskU.tColor.value = readBuffer.texture;
    this.aoU.uTime.value = this.t;
    const ac = r.autoClear; r.autoClear = false;
    // AO
    const aoOn = this.enabledAO && POSTU.uAO.value > 0.01;
    if (aoOn) { r.setRenderTarget(this.aoRT); this.ao.render(r); }
    else { r.setRenderTarget(this.aoRT); r.setClearColor(0xffffff, 1); r.clear(true, false, false); }
    // sun shafts: only while the sun is in front of the camera and up
    const sd = this._v.copy(POSTU.uSunDir.value);
    const camPos = this.compU.uCam.value as THREE.Vector3;
    const sp = sd.multiplyScalar(1000).add(camPos).project(cam);
    const front = sp.z < 1 && sp.z > -1;
    const sun = this.maskU.uSun.value as THREE.Vector2; sun.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    const edge = Math.max(Math.abs(sp.x), Math.abs(sp.y));
    const vis = front && this.enabledShafts ? clamp01(1.6 - edge) * clamp01(POSTU.uSunDir.value.y * 6 + 0.3) : 0;
    this.compU.uShaftVis.value = vis;
    if (vis > 0.01 && POSTU.uShafts.value > 0.01) {
      r.setRenderTarget(this.maskRT); this.mask.render(r);
      r.setRenderTarget(this.shaftRT); this.blur.render(r);
    } else { r.setRenderTarget(this.shaftRT); r.setClearColor(0x000000, 1); r.clear(true, false, false); }
    this.compU.uMist.value = this.enabledMist ? POSTU.uMist.value : 0;
    r.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.comp.render(r);
    r.autoClear = ac;
  }
  private copyThrough(r: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    // no depth: nothing but the grade-ready copy (no AO from a stale target, no mist)
    this.compU.tColor.value = readBuffer.texture; this.compU.uShaftVis.value = 0;
    const m = this.compU.uMist.value, ao = this.compU.uAO.value, ink = this.compU.uInk.value; this.compU.uMist.value = 0; this.compU.uAO.value = 0; this.compU.uInk.value = 0;
    r.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.comp.render(r);
    this.compU.uMist.value = m; this.compU.uAO.value = ao; this.compU.uInk.value = ink;
  }
  dispose() { this.aoRT.dispose(); this.maskRT.dispose(); this.shaftRT.dispose(); this.ao.dispose(); this.mask.dispose(); this.blur.dispose(); this.comp.dispose(); }
}
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** procedural lens dirt (Limbo Phobia makeDirt): soft smudges, a few fingerprint arcs, fine specks, heavier at the edges */
export function makeDirt(): THREE.DataTexture {
  const W = 256, H = 144;
  const d = new Uint8Array(W * H * 4);
  let s = 0x9e3779b9;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; };
  const f = new Float32Array(W * H);
  const blob = (cx: number, cy: number, r: number, a: number) => {
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(H, Math.ceil(cy + r)); y++) for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(W, Math.ceil(cx + r)); x++) {
      const k = 1 - Math.hypot(x - cx, (y - cy) * 1.1) / r;
      if (k > 0) f[y * W + x] += a * k * k;
    }
  };
  for (let i = 0; i < 30; i++) blob(rnd() * W, rnd() * H, 10 + rnd() * 34, 0.1 + rnd() * 0.22);
  for (let i = 0; i < 5; i++) { const cx = rnd() * W, cy = rnd() * H, r = 12 + rnd() * 18; for (let a = 0; a < 6.28; a += 0.035) blob(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, 1.8, 0.08); }
  for (let i = 0; i < 220; i++) blob(rnd() * W, rnd() * H, 0.8 + rnd() * 2.2, 0.35 + rnd() * 0.6);
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = (i / W) | 0;
    const e = Math.min(1, 0.4 + Math.hypot(x / W - 0.5, y / H - 0.5) * 1.5);
    const v = Math.min(1, f[i] * e);
    d[i * 4] = v * 255; d[i * 4 + 1] = v * 242; d[i * 4 + 2] = v * 222; d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}

/** The final pass: exposure + ACES + sRGB, then the display-space grade. Renders to the screen. */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tBloom: { value: null as THREE.Texture | null },
    tDirt: { value: null as THREE.Texture | null },
    uDirt: { value: 0.6 },
    uExposure: { value: 1.0 },
    uTime: { value: 0 },
    uSat: { value: 1.05 },
    uContrast: { value: 0.22 },
    uTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uGain: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uLift: { value: new THREE.Vector3(0.0, 0.0, 0.0) },
    uGamma: { value: 1.0 },
    uSplitLo: { value: new THREE.Vector3(0.97, 0.99, 1.04) },
    uSplitHi: { value: new THREE.Vector3(1.03, 1.0, 0.97) },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.03 },
    uLetterbox: { value: 0 },
    uFlash: { value: new THREE.Vector4(1, 1, 1, 0) },
    uAberration: { value: 0.0012 },
    uDesat: { value: 0 },
    uAspect: { value: 1.77 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tBloom, tDirt;
    uniform float uDirt, uExposure, uTime, uSat, uContrast, uGamma, uVignette, uGrain, uLetterbox, uAberration, uDesat, uAspect;
    uniform vec3 uTint, uGain, uLift, uSplitLo, uSplitHi; uniform vec4 uFlash; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    vec3 scRRT(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
    vec3 scAces(vec3 color) {
      const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      color *= uExposure / 0.6;
      return clamp(O * scRRT(I * color), 0.0, 1.0);
    }
    vec3 scToSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
    void main(){
      vec2 c0 = vUv - 0.5;
      float r2 = dot(c0, c0);
      vec2 off = c0 * r2 * uAberration * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      // lens dirt lit by the bloom
      col += texture2D(tDirt, vUv).rgb * texture2D(tBloom, vUv).rgb * uDirt;
      // exposure + filmic tonemap, then grading in display space
      col = scToSRGB(scAces(col));
      col = max(col * uGain + uLift, 0.0);
      col = pow(col, vec3(1.0 / uGamma));
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, uSat * (1.0 - uDesat));
      col *= uTint;
      // gentle S-curve over a lifted floor, cool shadows / warm light
      vec3 sc = clamp(col, 0.0, 1.0);
      col = mix(col, sc * sc * (3.0 - 2.0 * sc), uContrast);
      col = col * 0.975 + 0.012;
      float ly = dot(col, vec3(0.299, 0.587, 0.114));
      col *= mix(uSplitLo, uSplitHi, smoothstep(0.05, 0.85, ly));
      // vignette
      vec2 vc = c0 * vec2(uAspect / 1.6, 1.0);
      col *= 1.0 - dot(vc, vc) * 2.0 * uVignette;
      col += (h(vUv * 1000.0 + fract(uTime) * 61.0) - 0.5) * uGrain * (0.35 + ly);
      col = mix(col, uFlash.rgb, uFlash.a);
      float lb = uLetterbox * 0.115;
      if (vUv.y < lb || vUv.y > 1.0 - lb) col = vec3(0.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
};
