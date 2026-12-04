// SALTCROWN LOOK: the shared stylization layer (owner correction #5: "detailed and stylized, PS2-3 era, pixel-art
// textures, fantasy and colourful, never shiny"). Our own recipe, informed by the owner's games (Lerfolese: painted
// light terminator, pixel-art albedo, coloured ink; Limbo Phobia: bright light, rich textured materials) but not a
// copy of either: lit PBR stays underneath, so sky light and bounce keep the world colourful, and only the parts that
// read as "photoreal" are replaced.
//
//   stylize(root, o?)    patch every material under root IN PLACE (idempotent, shared materials stay shared):
//                        painted terminator on direct light (shadow / half-tone / light), matte floor (no gloss),
//                        saturation lift, clean sky rim, cool shade side, pixel-art albedo, ink mask for the outline.
//   styleTick(scene)     the engine calls this for the viewed scene every few frames: anything new gets stylized.
//   pixelMap(tex, max)   photo albedo -> pixel art: box-downscaled to <= max px, luminance posterised into hue-shifted
//                        bands (cool shadows, warm lights), crisp NearestFilter up close. Hand-made pixel art passes.
//   celGrass(spots, o)   instanced grass tufts (banded root->tip, wind waves with sheen, backlit tips, characters part
//                        it: obj.userData.grassPush = true). GRASS_PAL has tropical palettes.
//   STYLE                global look uniforms (terminator position/softness, half-tone, saturation, rim, shade tint).
//
// Opt-outs: obj.userData.noStyle (water, sky, VFX; mesh keeps its material untouched), obj.userData.noInk (no outline),
// material.userData.noPixel (keep a smooth albedo: gradients, decals, pre-made pixel atlases are detected anyway).
// Foliage (no ink, light through leaves): material.userData.foliage = true, or a cut-out named like a plant; noLeaf forces solid.
// Metal (metalness >= 0.5) keeps a soft, rough glint; everything else is matte.
import * as THREE from 'three';
import { WIND } from './toon';
import { hookWind } from './props/worldmat';

export const STYLE = {
  /** N·L where light turns to shade, and the half-width of that terminator (0.0 hard cel .. 0.2 soft) */
  uStEdge: { value: 0.1 },
  uStSoft: { value: 0.05 },
  /** the half-tone plateau (between the terminator and full light) and where it ends on N·L */
  uStMid: { value: 0.8 },
  uStMidAt: { value: 0.46 },
  /** colour lift applied to every albedo (1 = as authored) */
  uStSat: { value: 1.2 },
  /** clean sky rim on silhouettes facing away from the camera */
  uStRim: { value: 0.3 },
  uStRimCol: { value: new THREE.Color(0.72, 0.84, 1.0) },
  /** the shade side (sky/bounce light) leans cool, so lit/shade read as warm/cool like a painting */
  uStShadeTint: { value: new THREE.Color(0.88, 0.93, 1.1) },
};

// ------------------------------------------------------------------------------------------------ pixel albedo
const PX = new Map<string, THREE.Texture>();
const BANDS = 7;
/** Photo albedo -> pixel art. Returns the source when it is already pixel art (NearestFilter) or not decodable, and
 *  null when the image is not loaded yet (call again later). Cached per source texture. */
export function pixelMap(tex: THREE.Texture | null | undefined, max = 384): THREE.Texture | null {
  if (!tex) return null;
  if (tex.magFilter === THREE.NearestFilter || tex.userData?.px) return tex;
  const hit = PX.get(tex.uuid + '|' + max); if (hit) return hit;
  const img = tex.image as { width?: number; height?: number; data?: unknown } | undefined;
  if (!img || img.data || typeof document === 'undefined') return img ? tex : null;
  const w0 = img.width ?? 0, h0 = img.height ?? 0;
  if (!w0 || !h0) return null;
  const k = Math.min(1, max / Math.max(w0, h0));
  const w = Math.max(8, Math.round(w0 * k)), h = Math.max(8, Math.round(h0 * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  try { g.drawImage(img as CanvasImageSource, 0, 0, w, h); } catch { return tex; }
  const id = g.getImageData(0, 0, w, h), d = id.data, n = w * h;
  // 1. luminance, lightly pre-smoothed (3x3) so photo grain clusters into shapes instead of speckle
  const Lr = new Float32Array(n), Ls = new Float32Array(n), Q = new Uint8Array(n);
  for (let i = 0; i < n; i++) Lr[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0; for (let j = -1; j <= 1; j++) for (let i2 = -1; i2 <= 1; i2++) a += Lr[((y + j + h) % h) * w + ((x + i2 + w) % w)] * (i2 === 0 && j === 0 ? 4 : 1);
    Ls[y * w + x] = a / 12;
  }
  for (let i = 0; i < n; i++) Q[i] = Math.min(BANDS - 1, Math.floor(Ls[i] * BANDS));
  // 2. no orphan pixels: a texel unlike all four neighbours takes the neighbours' majority band
  const Q2 = Q.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, q0 = Q[i];
    const a = Q[y * w + ((x + 1) % w)], b = Q[y * w + ((x - 1 + w) % w)], c2 = Q[((y + 1) % h) * w + x], e = Q[((y - 1 + h) % h) * w + x];
    if (a !== q0 && b !== q0 && c2 !== q0 && e !== q0) Q2[i] = a === b || a === c2 || a === e ? a : b === c2 || b === e ? b : c2;
  }
  // 3. each texel keeps its own hue but takes its band's luminance, hue-shifted (cool shadows, warm lights)
  for (let i = 0; i < n; i++) {
    const q = Q2[i], L = Math.max(Lr[i], 1e-3);
    const f = (0.1 + ((q + 0.5) / BANDS) * 0.88) / L; // from a charcoal floor: dark maps never become black holes
    const tw = (q - (BANDS - 1) / 2) / ((BANDS - 1) / 2);
    const o = i * 4;
    d[o] = Math.min(255, d[o] * f * (1 + 0.06 * tw));
    d[o + 1] = Math.min(255, d[o + 1] * f * (1 + 0.012 * tw));
    d[o + 2] = Math.min(255, d[o + 2] * f * (1 - 0.08 * tw));
  }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = tex.colorSpace; t.flipY = tex.flipY; t.wrapS = tex.wrapS; t.wrapT = tex.wrapT;
  t.repeat.copy(tex.repeat); t.offset.copy(tex.offset); t.rotation = tex.rotation; t.center.copy(tex.center); t.channel = tex.channel;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
  t.userData.px = true;
  PX.set(tex.uuid + '|' + max, t);
  return t;
}

// ------------------------------------------------------------------------------------------------ material patch
/** The post composite inks only pixels whose scene alpha is exactly 1. "No ink" writes 0.995: invisible in snapshots
 *  (8-bit, rounds to opaque), readable in the HDR target. The sea writes 0 (water mask). */
export const INK_OFF = 0.995;
const HEAD = /* glsl */`
uniform float uStEdge, uStSoft, uStMid, uStMidAt, uStSat, uStRim, uStRough, uStSatK, uStInk;
uniform vec3 uStRimCol, uStShadeTint;
float stTerm(float x) {
  float lit = smoothstep(uStEdge - uStSoft, uStEdge + uStSoft, x);
  float top = smoothstep(uStMidAt - uStSoft, uStMidAt + uStSoft, x);
  return lit * mix(uStMid, 1.0, top);
}
`;
const IRR_RX = /vec3 irradiance = dotNL \* directLight\.color;/;
const IRR_TO = 'vec3 irradiance = stTerm( dotNL ) * directLight.color;';
const LIGHT_CHUNKS = ['lights_physical_pars_fragment', 'lights_lambert_pars_fragment', 'lights_phong_pars_fragment'] as const;
const PATCHED: Record<string, string> = {};
for (const k of LIGHT_CHUNKS) PATCHED[k] = (THREE.ShaderChunk as Record<string, string>)[k].replace(IRR_RX, IRR_TO);

type StyledMat = THREE.MeshStandardMaterial & { userData: { st?: Record<string, THREE.IUniform> } };
const done = new WeakSet<THREE.Material>();
const pendingMaps = new Set<StyledMat>();
const noInkTwins = new Map<string, THREE.Material>();

function patchShader(sh: THREE.WebGLProgramParametersWithUniforms, u: Record<string, THREE.IUniform>) {
  Object.assign(sh.uniforms, STYLE, u);
  let f = HEAD + sh.fragmentShader;
  for (const k of LIGHT_CHUNKS) f = f.replace(`#include <${k}>`, PATCHED[k]);
  f = f
    .replace('#include <color_fragment>', `#include <color_fragment>
  { float stL = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = max(mix(vec3(stL), diffuseColor.rgb, uStSat * uStSatK), 0.0); }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = max(roughnessFactor, uStRough);`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { float stR = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    totalEmissiveRadiance += uStRimCol * diffuseColor.rgb * smoothstep(0.62, 0.8, stR) * uStRim; }`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.indirectDiffuse *= uStShadeTint;`)
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>
  #ifdef OPAQUE
  gl_FragColor.a = uStInk;
  #endif`);
  sh.fragmentShader = f;
}

function canStyle(m: THREE.Material): m is StyledMat {
  if (!m || done.has(m) || m.userData?.noStyle) return false;
  const s = m as THREE.MeshStandardMaterial & { transmission?: number };
  if (!(s.isMeshStandardMaterial || (m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial)) return false;
  if ((s.transmission ?? 0) > 0 || m.blending === THREE.AdditiveBlending || m.userData?.glass || m.userData?.flame) return false;
  return true;
}

const LEAFY = /leaf|leaves|frond|foli|grass|fern|palm|bush|shrub|tree|vine|ivy|moss|hedge|reed|flower|petal/i;
function styleMaterial(m: StyledMat, ink: boolean, size: number, meshName = '') {
  done.add(m);
  const metal = (m.metalness ?? 0) >= 0.5;
  // foliage = flagged, or a cut-out whose name says plant (sails, flags, nets and fences are cut-outs too: solid, inked)
  const leaf = !m.userData.noLeaf && (m.userData.foliage === true || (m.alphaTest > 0 && !m.transparent && LEAFY.test(m.name + ' ' + meshName)));
  const u = {
    uStRough: { value: metal ? 0.42 : 0.72 },
    uStSatK: { value: leaf ? 1.08 : 1.0 },
    uStInk: { value: ink && !leaf ? 1.0 : INK_OFF }, // cut-out leaves stay clean (an outline on every leaf is noise)
  };
  m.userData.st = u;
  const ph = m as THREE.MeshPhysicalMaterial;
  if (ph.isMeshPhysicalMaterial) { ph.clearcoat = 0; ph.specularIntensity = Math.min(ph.specularIntensity ?? 1, 0.5); ph.iridescence = 0; }
  if (m.normalScale) m.normalScale.multiplyScalar(0.85);
  if (leaf && m.map && !m.emissiveMap) { m.emissiveMap = m.map; m.emissive.setRGB(0.16, 0.18, 0.1); } // light through leaves
  m.userData.pxMax ??= pxBudget(m, size);
  applyPixel(m);
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = function (sh, r) { prev.call(this, sh, r); patchShader(sh, u); };
  // the default cache key is the onBeforeCompile source: keep the ORIGINAL patch's source in it, or two materials with
  // different earlier patches would share one program behind our identical wrapper
  const prevKey = m.customProgramCacheKey, prevSrc = prev.toString();
  const defKey = prevKey === THREE.Material.prototype.customProgramCacheKey;
  m.customProgramCacheKey = function () { return (defKey ? prevSrc : prevKey.call(this)) + '|st1'; };
  m.needsUpdate = true;
}

/** PS2-3 era texel density: about 72 texels per metre of surface one tile covers, 256..1024 px. */
const TEXELS_PER_M = 72;
function pxBudget(m: StyledMat, size: number) {
  const rep = m.map ? Math.max(1, Math.max(m.map.repeat.x, m.map.repeat.y)) : 1;
  const want = (size / rep) * TEXELS_PER_M;
  return Math.min(1024, Math.max(256, 2 ** Math.round(Math.log2(Math.max(1, want)))));
}
function applyPixel(m: StyledMat) {
  if (!m.map || m.userData.noPixel) return;
  const px = pixelMap(m.map, m.userData.pxMax ?? 384);
  if (px === null) { pendingMaps.add(m); return; }
  if (px !== m.map) { m.map = px; m.needsUpdate = true; }
  if (m.emissiveMap === m.map) m.emissiveMap = px;
}

/** Stylize every mesh under root (in place, idempotent). o.ink=false: no outline for this subtree. */
export function stylize<T extends THREE.Object3D>(root: T, o: { ink?: boolean } = {}): T {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    const any = obj as THREE.Mesh & { isPoints?: boolean; isSprite?: boolean };
    if (any.material && (mesh.isMesh || any.isPoints || any.isSprite)) veilAlpha(any.material as THREE.Material | THREE.Material[]);
    if (!mesh.isMesh || any.isPoints) return;
    if (skipUp(obj)) return;
    const ink = o.ink !== false && !inkOff(obj);
    const one = (src: THREE.Material) => {
      if (!src || src.userData?.noStyle) return src;
      let m = src;
      if (!ink && !done.has(m)) {
        // a no-ink object sharing an inked material gets its own twin (the mask lives in the material)
        let tw = noInkTwins.get(m.uuid);
        if (!tw) { tw = m.clone(); noInkTwins.set(m.uuid, tw); }
        m = tw;
      }
      if (canStyle(m)) styleMaterial(m, ink, meshSize(mesh), mesh.name);
      return m;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
  });
  return root;
}
const _s = new THREE.Vector3();
function meshSize(mesh: THREE.Mesh) {
  const g = mesh.geometry; if (!g) return 1;
  if (!g.boundingSphere) g.computeBoundingSphere();
  mesh.getWorldScale(_s);
  return (g.boundingSphere?.radius ?? 0.5) * 2 * Math.max(_s.x, _s.y, _s.z);
}
/** Smoke, mist and other see-through FX must hide the ink of what lies behind them: they blend colour as usual but
 *  scale the target alpha down (dst.a *= 1 - src.a), so the composite stops inking (and AOs less) under them. */
const veiled = new WeakSet<THREE.Material>();
function veilAlpha(mm: THREE.Material | THREE.Material[]) {
  for (const m of Array.isArray(mm) ? mm : [mm]) {
    if (!m || veiled.has(m)) continue; veiled.add(m);
    if (!m.transparent || m.blending !== THREE.NormalBlending || m.premultipliedAlpha || m.userData?.keepAlpha) continue;
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
    m.blendEquationAlpha = THREE.AddEquation; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  }
}
function skipUp(o: THREE.Object3D | null) { for (let p = o; p; p = p.parent) if (p.userData?.noStyle) return true; return false; }
function inkOff(o: THREE.Object3D | null) { for (let p = o; p; p = p.parent) if (p.userData?.noInk) return true; return false; }

let installed = false;
/** Call once at boot (main.ts): every scene the engine views is stylized automatically. */
export function installStyle(eng: { onUpdate(f: (dt: number, realDt: number) => void): unknown; scene?: THREE.Scene }) {
  if (installed) return; installed = true;
  eng.onUpdate(() => styleTick(eng.scene));
}

let tickN = 0;
/** Engine hook: stylize whatever is new in the viewed scene (cheap; runs every 12th frame) and retry pending maps. */
export function styleTick(scene: THREE.Scene | undefined) {
  if (!scene || scene.userData.noStyle) return;
  if (tickN++ % 12 !== 0) return;
  stylize(scene);
  if (pendingMaps.size) for (const m of [...pendingMaps]) { pendingMaps.delete(m); applyPixel(m); }
}

// ------------------------------------------------------------------------------------------------ grass
/** root, mid, tip, sheen: ground-coloured roots, bright tips, a pale sheen that rides the wind waves */
export const GRASS_PAL = {
  tropic: ['#2b5a22', '#4f9a2e', '#a8d456', '#f0f7b0'],
  lush: ['#1f4d2a', '#3a8a3c', '#86c85a', '#e6f6b8'],
  dune: ['#6a6a30', '#a6a24c', '#e2d488', '#fff4cc'],
  dry: ['#5e5a28', '#9a8e3e', '#d8c070', '#fbecc0'],
  marsh: ['#2a4a34', '#4a7c48', '#a2c070', '#eef2c8'],
  forest: ['#1c3a22', '#2f6a34', '#6ea84a', '#d4ecaa'],
  dusk: ['#3a4a2a', '#6a7a36', '#c4b25a', '#ffe0a8'],
} as const;
export type GrassPal = readonly [string, string, string, string];

function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** One tuft: fine tapered blades from 2-3 sub-clumps, leaning out, varied heights. uv.y = along the blade. */
function tuftGeometry(blades: number, segs: number, width: number, lean: number, seed: number) {
  const r = mulberry(seed); const P: number[] = [], U: number[] = [], B: number[] = [], I: number[] = [];
  const clumps = Array.from({ length: 2 + (r() < 0.5 ? 1 : 0) }, () => [(r() - 0.5) * 0.22, (r() - 0.5) * 0.22]);
  for (let b = 0; b < blades; b++) {
    const [cx, cz] = clumps[b % clumps.length];
    const ox = cx + (r() - 0.5) * 0.06, oz = cz + (r() - 0.5) * 0.06;
    const az = Math.atan2(oz, ox) + (r() - 0.5) * 1.7;
    const h = 0.4 + Math.pow(r(), 0.7) * 0.6, ln = lean * (0.3 + r() * 0.9), w = width * (0.7 + r() * 0.6);
    const fold = (r() - 0.5) * 0.9, sd = r(), ph = r(), stiff = 0.7 + r() * 0.7;
    const dx = Math.cos(az), dz = Math.sin(az);
    const sx = Math.cos(az + Math.PI / 2 + fold), sz = Math.sin(az + Math.PI / 2 + fold);
    const b0 = P.length / 3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, ww = w * Math.pow(1 - t, 0.75) + 0.0015, y = h * t, off = ln * t * t * h;
      const px = ox + dx * off, pz = oz + dz * off;
      for (const sg of [-1, 1]) { P.push(px + sx * sg * ww, y, pz + sz * sg * ww); U.push(sd, t); B.push(ph, stiff, h, sg); }
      if (i < segs) { const a = b0 + i * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(P.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(B, 4));
  g.setIndex(I); g.computeBoundingSphere();
  return g;
}

const PUSH = Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0));
const GRASS_U = { uPush: { value: PUSH } };
let pushFrame = -1, pushScan = 0; let pushList: THREE.Object3D[] = [];
const _pp = new THREE.Vector3();
const _cp = new THREE.Vector3();
function updatePushers(scene: THREE.Scene, frame: number, cam: THREE.Camera) {
  if (frame === pushFrame) return; pushFrame = frame;
  const now = performance.now();
  if (now - pushScan > 400) {
    // the 8 pushers nearest the camera (big brawls: the ones you can see part the grass)
    pushScan = now; pushList = []; scene.traverseVisible((o) => { if (o.userData.grassPush) pushList.push(o); });
    if (pushList.length > 8) {
      cam.getWorldPosition(_cp);
      const d = new Map(pushList.map((o) => [o, o.getWorldPosition(_pp).distanceToSquared(_cp)]));
      pushList.sort((a, b) => d.get(a)! - d.get(b)!); pushList.length = 8;
    }
  }
  for (let i = 0; i < 8; i++) {
    const o = pushList[i];
    if (o && o.visible && o.parent) { o.getWorldPosition(_pp); PUSH[i].set(_pp.x, _pp.y, _pp.z, o.userData.grassPushR ?? 0.9); } else PUSH[i].w = 0;
  }
}

const GRASS_VERT = /* glsl */`
  vec4 groot = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec4 gw = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  float gh = max(0.0, gw.y - groot.y);
  float gph = dot(groot.xz, uWindDir); vec2 gperp = vec2(-uWindDir.y, uWindDir.x);
  float gwave = 0.5 + 0.5 * sin(gph * 0.42 - uTime * 1.9 + sin(dot(groot.xz, gperp) * 0.13 + uTime * 0.3) * 1.6);
  gwave = gwave * gwave * (0.75 + 0.25 * sin(dot(groot.xz, gperp) * 0.31 - uTime * 0.5));
  float gamp = 0.35 + uWindAmp * 1.3 + uGust;
  vec2 goff = uWindDir * (0.12 + gwave * 0.62) * gamp * uFlex;
  for (int i = 0; i < 8; i++) { vec4 PP = uPush[i]; if (PP.w <= 0.0) continue; vec2 pd = groot.xz - PP.xz; float pr = length(pd);
    goff += (pr > 0.001 ? pd / pr : vec2(0.0)) * smoothstep(PP.w, PP.w * 0.2, pr) * 1.6 * step(abs(groot.y - PP.y), 2.0); }
  float gst = 1.0 / aBlade.y; float gk = uv.y * uv.y;
  vec2 gb = goff * gst + vec2(sin(uTime * (2.4 + aBlade.y) + aBlade.x * 6.283 + gph * 0.7), cos(uTime * (2.0 + aBlade.y * 0.7) + aBlade.x * 9.0)) * 0.08 * uFlex * gst * (0.5 + gwave) * gamp;
  gw.xz += gb * gk * gh; gw.y -= dot(gb, gb) * gk * gh * 0.42;
  // far tufts shrink into the ground (no shimmering sub-pixel blades)
  float gfar = 1.0 - smoothstep(uFade.x, uFade.y, distance(groot.xyz, cameraPosition));
  gw.y = mix(groot.y, gw.y, gfar);
  vGH = uv.y; vGSeed = uv.x; vGWave = gwave; vGW = gw.xyz;
  vGStreak = sin(dot(groot.xz, gperp) * 1.9 + gph * 0.6 - uTime * 1.2 + aBlade.x * 0.8);
  vec4 mvPosition = viewMatrix * gw; gl_Position = projectionMatrix * mvPosition;`;
const GRASS_FRAG = /* glsl */`
  float gh2 = vGH + (vGSeed - 0.5) * 0.08;
  vec3 gcol = mix(mix(uRoot, uMid, smoothstep(0.22, 0.3, gh2)), uTip, smoothstep(0.58, 0.66, gh2));
  gcol *= mix(0.92, 1.05, gh2);
  float gp = sin(vGW.x * 0.11 + sin(vGW.z * 0.07) * 2.0) * sin(vGW.z * 0.13 + vGW.x * 0.05) * 0.5 + 0.5;
  gcol = mix(gcol, gcol * vec3(1.08, 1.04, 0.82), smoothstep(0.55, 0.8, gp) * 0.8);
  #if defined( USE_COLOR )
  gcol *= vColor.rgb;
  #endif
  vec3 gV = normalize(cameraPosition - vGW);
  float gback = pow(max(0.0, dot(-gV, uSunDir)), 6.0) * smoothstep(0.3, 1.0, gh2) * (0.6 + 0.4 * vGWave);
  gcol = mix(gcol, uTrans, step(0.3, gback) * 0.42 + smoothstep(0.05, 0.3, gback) * 0.16);
  float gstr = smoothstep(0.55, 0.9, vGWave) * smoothstep(0.1, 0.6, vGStreak) * smoothstep(0.4, 0.95, gh2);
  gcol = mix(gcol, uSheen, step(0.3, gstr) * uSheenK);
  diffuseColor.rgb = gcol;`;

export interface GrassOpts {
  pal?: GrassPal;
  /** the soil colour: roots grow out of it */
  ground?: THREE.ColorRepresentation;
  blades?: number; width?: number; lean?: number; flex?: number; sheen?: number; seed?: number;
  /** a tuft is "near" (full blades) within lodNear of lodAt; further ones use a lighter tuft */
  lodAt?: { x: number; z: number }; lodNear?: number;
  /** camera distance where tufts start / finish sinking away */
  fade?: [number, number];
  /** direction toward the sun (backlit tips) */
  sun?: THREE.Vector3;
  name?: string;
}
/** spots: [x, y, z, height, dry 0..1?, width?]. Returns a Group (near + far instanced tufts). */
export function celGrass(spots: ArrayLike<number>[] | number[][], o: GrassOpts = {}): THREE.Group {
  hookWind();
  const pal = (o.pal ?? GRASS_PAL.tropic) as GrassPal;
  const C = (h: THREE.ColorRepresentation) => new THREE.Color(h);
  const ground = o.ground != null ? C(o.ground) : null;
  const U = {
    uTime: WIND.time, uWindDir: WIND.dir, uWindAmp: WIND.strength, uGust: WIND.gust, uPush: GRASS_U.uPush,
    uFlex: { value: o.flex ?? 1 },
    uRoot: { value: ground ? C(pal[0]).lerp(ground, 0.8) : C(pal[0]) },
    uMid: { value: ground ? C(pal[1]).lerp(ground, 0.25) : C(pal[1]) },
    uTip: { value: C(pal[2]) }, uSheen: { value: C(pal[3]) }, uSheenK: { value: o.sheen ?? 0.32 },
    uTrans: { value: C(pal[2]).lerp(C('#fff6a0'), 0.45) },
    uSunDir: { value: (o.sun ?? new THREE.Vector3(0.3, 0.5, -1)).clone().normalize() },
    uFade: { value: new THREE.Vector2(...(o.fade ?? [38, 60])) },
  };
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.95, metalness: 0 });
  mat.userData.noStyle = true;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, STYLE);
    sh.vertexShader = 'uniform float uTime, uWindAmp, uGust, uFlex; uniform vec2 uWindDir, uFade; uniform vec4 uPush[8];\nattribute vec4 aBlade;\nvarying float vGH, vGSeed, vGWave, vGStreak; varying vec3 vGW;\n'
      + sh.vertexShader.replace('#include <project_vertex>', GRASS_VERT);
    sh.fragmentShader = 'uniform vec3 uRoot, uMid, uTip, uSheen, uTrans, uSunDir; uniform float uSheenK;\nvarying float vGH, vGSeed, vGWave, vGStreak; varying vec3 vGW;\n'
      + sh.fragmentShader
        .replace('#include <color_fragment>', GRASS_FRAG)
        // tufts light like the ground they grow from (no per-blade facet noise)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize((viewMatrix * vec4(0.1, 1.0, 0.08, 0.0)).xyz);')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n  gl_FragColor.a = ' + INK_OFF.toFixed(4) + ';'); // no ink on blades
  };
  mat.customProgramCacheKey = () => 'scGrass1';
  const near: number[][] = [], far: number[][] = [];
  const lodNear = o.lodNear ?? 18;
  for (const s of spots as number[][]) (!o.lodAt || Math.hypot(s[0] - o.lodAt.x, s[2] - o.lodAt.z) <= lodNear ? near : far).push(s);
  const group = new THREE.Group(); group.name = o.name ?? 'celGrass'; group.userData.noStyle = true; group.userData.noInk = true;
  const seed = o.seed ?? 3; const r = mulberry(seed * 13 + spots.length);
  const dryTint = C(GRASS_PAL.dry[2]).multiply(new THREE.Color(1 / Math.max(0.05, C(pal[2]).r), 1 / Math.max(0.05, C(pal[2]).g), 1 / Math.max(0.05, C(pal[2]).b)));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
  const build = (list: number[][], geo: THREE.BufferGeometry, tag: string) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    const kk = tag === 'far' ? 1.35 : 1;
    list.forEach(([x, y, z, h, dry = 0, w = 1], i) => {
      q.setFromEuler(e.set((r() - 0.5) * 0.2, r() * 6.283, (r() - 0.5) * 0.2));
      m4.compose(p.set(x, y, z), q, sc.set(w * (0.8 + r() * 0.5) * kk, h, w * (0.8 + r() * 0.5) * kk));
      mesh.setMatrixAt(i, m4);
      col.setRGB(1, 1, 1).lerp(dryTint, Math.min(1, Math.max(0, dry)) * 0.8).offsetHSL((r() - 0.5) * 0.03, 0, (r() - 0.5) * 0.08);
      mesh.setColorAt(i, col);
    });
    mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = false;
    mesh.userData.noStyle = true; mesh.userData.noInk = true; mesh.name = group.name + ':' + tag;
    mesh.onBeforeRender = (rd, scene, cam) => updatePushers(scene as THREE.Scene, rd.info.render.frame, cam);
    group.add(mesh);
  };
  const blades = o.blades ?? 11, width = o.width ?? 0.032, lean = o.lean ?? 0.32;
  build(near, tuftGeometry(blades, 5, width, lean, seed), 'near');
  build(far, tuftGeometry(Math.max(4, Math.round(blades * 0.45)), 3, width * 1.5, lean, seed + 1), 'far');
  return group;
}

/** Scatter helper: n grass spots over a rectangle, kept where accept(x, z) returns a ground height (or null to skip). */
export function grassSpots(n: number, x0: number, z0: number, x1: number, z1: number, accept: (x: number, z: number) => number | null, o: { h?: [number, number]; seed?: number; dry?: number } = {}) {
  const r = mulberry(o.seed ?? 7); const out: number[][] = []; const [h0, h1] = o.h ?? [0.28, 0.6];
  for (let i = 0; i < n * 3 && out.length < n; i++) {
    const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0); const y = accept(x, z);
    if (y == null) continue;
    out.push([x, y, z, h0 + r() * (h1 - h0), r() < (o.dry ?? 0.2) ? r() : 0, 0.8 + r() * 0.5]);
  }
  return out;
}
