// One physically based material for (almost) the whole world: every surface samples the shared PBR atlas (gfx/tex.ts:
// Poly Haven photo materials + painted tiles; albedo, normal, ARM) through per-vertex tile rects, so islands, ships
// and props merge into a handful of draw calls. Lit by the scene's real lights + environment (no toon bands, no ink).
// Vertex attributes (written by Kit): position, normal, uv (in tile repeats), color (linear tint),
//   aTile vec4 (atlas px: x, y, period w (negative = clamp/decal), period h), aFx vec2 (emissive, sway weight).
// aFx.x > 0: lamp emissive (lit at night via WORLD.lamps), < 0: always glowing. aFx.y: wind sway weight (0 = rigid).
// Variants: 'solid' | 'double' (two-sided) | 'cutout' (alpha-tested cards, swaying) | 'cloth' (two-sided, flutters).
import * as THREE from 'three';
import { atlas } from '../tex';
import { WIND, windTick } from '../toon';
import { engine } from '../../core/engine';

/** Global world look: lamps = 0 day .. 1 night (windows, lanterns, lighthouse glow), emissive boost for bloom. */
export const WORLD = {
  lamps: { value: 0 },
  emitBoost: { value: 2.6 },
  /** normal-map strength on world surfaces */
  normalK: { value: 0.7 },
  /** ink outlines are off in the realistic look (kept for opt-in use) */
  ink: false,
};
export type WorldVariant = 'solid' | 'double' | 'cutout' | 'cloth';

let windHooked = false;
/** Make sure the shared wind clock runs (called whenever a swaying material is created). */
/** style.ts twins a material (Material.clone) for no-ink meshes, and three's clone drops onBeforeCompile and the cache
 *  key: a custom-shader material then renders as plain white. Call on every patched material that may sit on a noInk mesh. */
export function keepPatch<T extends THREE.Material>(m: T): T {
  const base = Object.getPrototypeOf(m).clone as () => T;
  m.clone = function (this: T) { const c = base.call(this) as T; c.onBeforeCompile = this.onBeforeCompile; c.customProgramCacheKey = this.customProgramCacheKey; keepPatch(c); return c; };
  return m;
}
export function hookWind() { if (windHooked) return; windHooked = true; engine.onUpdate((dt) => windTick(dt)); }

const SWAY_GLSL = /* glsl */ `
uniform float uTime; uniform vec2 uWindDir; uniform float uWindStr; uniform float uGust;
vec3 worldSway(vec3 wp, vec3 wn, float w) {
  if (w <= 0.0) return vec3(0.0);
  float t = uTime; float ph = dot(wp.xz, vec2(0.37, 0.29));
  float str = clamp(uWindStr + uGust, 0.0, 1.6);
  vec3 wd = vec3(uWindDir.x, 0.0, uWindDir.y);
#ifdef WORLD_CLOTH
  float along = dot(wp.xz, uWindDir);
  float wave = sin(t * (4.0 + 5.0 * str) - along * 2.4 + ph) + 0.45 * sin(t * 9.7 - along * 5.1 + ph * 2.0);
  return wn * wave * (0.05 + 0.13 * str) * w + wd * (0.05 + 0.1 * str) * w;
#else
  float lean = (sin(t * 1.1 + ph) * 0.35 + 0.65) * str;
  float flut = sin(t * 6.3 + ph * 3.0 + wp.y * 1.7) * 0.16 * (0.3 + str);
  vec3 o = wd * (lean * 0.55 + flut * 0.35) * w + wn * flut * 0.12 * w;
  o.y -= lean * lean * 0.12 * w;
  return o;
#endif
}`;

function patchVertex(sh: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }, sway: boolean) {
  sh.uniforms.uTime = WIND.time; sh.uniforms.uWindDir = WIND.dir; sh.uniforms.uWindStr = WIND.strength; sh.uniforms.uGust = WIND.gust;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
attribute vec4 aTile; attribute vec2 aFx;
varying vec4 vTile; varying vec2 vTUv; varying float vEmit;
${SWAY_GLSL}`)
    .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTile = aTile; vTUv = uv; vEmit = aFx.x;');
  if (sway) {
    const pre = `
      vec4 swp = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        swp = instanceMatrix * swp;
      #endif
      swp = modelMatrix * swp;
      vec3 swn = normalize( mat3( modelMatrix ) * objectNormal );
      vec3 sOff = worldSway( swp.xyz, swn, aFx.y );`;
    sh.vertexShader = sh.vertexShader
      .replace('#include <project_vertex>', `${pre}
      vec4 mvPosition = viewMatrix * ( swp + vec4( sOff, 0.0 ) );
      gl_Position = projectionMatrix * mvPosition;`)
      .replace('#include <worldpos_vertex>', `
      #if defined( USE_SHADOWMAP ) || defined( USE_ENVMAP ) || defined( DISTANCE ) || NUM_SPOT_LIGHT_COORDS > 0
        vec4 worldPosition = swp + vec4( sOff, 0.0 );
      #endif`);
  }
}
export const ATLAS_GLSL = /* glsl */ `
uniform sampler2D uAtlas; uniform sampler2D uAtlasN; uniform sampler2D uAtlasR; uniform float uAtlasSize; uniform float uLamps; uniform float uEmitBoost;
varying vec4 vTile; varying vec2 vTUv; varying float vEmit;
vec2 atlasDu, atlasDv; float atlasFar;
// albedo (sets atlasDu/Dv/far for the companion maps sampled at the same spot)
vec2 atlasUv(vec4 tile, vec2 tuv) {
  vec2 per = abs(tile.zw);
  vec2 f = tile.z < 0.0 ? clamp(tuv, 0.002, 0.998) : fract(tuv);
  vec2 du = dFdx(tuv) * per; vec2 dv = dFdy(tuv) * per; du.y = -du.y; dv.y = -dv.y;
  float m2 = max(dot(du, du), dot(dv, dv));
  float k = m2 > 64.0 ? 8.0 / sqrt(m2) : 1.0;           // clamp the mip so the gutter never bleeds
  atlasDu = du * k / uAtlasSize; atlasDv = dv * k / uAtlasSize; atlasFar = m2 > 64.0 ? clamp(log2(m2) * 0.5 - 3.0, 0.0, 1.0) : 0.0;
  return (tile.xy + vec2(f.x, 1.0 - f.y) * per) / uAtlasSize;
}
vec4 atlasTex(sampler2D t, vec4 tile, vec2 uv, bool cutout) {
  vec4 c = textureGrad(t, uv, atlasDu, atlasDv);
  if (!cutout && atlasFar > 0.0) c = mix(c, textureLod(t, (tile.xy + abs(tile.zw) * 0.5) / uAtlasSize, 6.0), atlasFar);
  return c;
}
vec4 atlasSample(vec4 tile, vec2 tuv, bool cutout) { vec2 uv = atlasUv(tile, tuv); return atlasTex(uAtlas, tile, uv, cutout); }
// tangent frame from screen derivatives (image-up = +v of the tile uv)
mat3 atlasTBN(vec3 eye, vec3 N, vec2 uv) {
  vec3 q0 = dFdx(eye), q1 = dFdy(eye); vec2 st0 = dFdx(uv), st1 = dFdy(uv);
  vec3 q1p = cross(q1, N), q0p = cross(N, q0);
  vec3 T = q1p * st0.x + q0p * st1.x, B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B)); float sc = det == 0.0 ? 0.0 : inversesqrt(det);
  return mat3(T * sc, B * sc, N);
}`;
function patchFragment(sh: { fragmentShader: string; uniforms: Record<string, THREE.IUniform> }, cutout: boolean) {
  const A = atlas();
  sh.uniforms.uAtlas = { value: A.texture }; sh.uniforms.uAtlasN = { value: A.normal }; sh.uniforms.uAtlasR = { value: A.arm }; sh.uniforms.uAtlasSize = { value: A.size };
  sh.uniforms.uLamps = WORLD.lamps; sh.uniforms.uEmitBoost = WORLD.emitBoost; sh.uniforms.uNormalK = WORLD.normalK;
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uNormalK;\n' + ATLAS_GLSL)
    .replace('#include <map_fragment>', `
      vec2 aUv = atlasUv(vTile, vTUv);
      vec4 tcol = atlasTex(uAtlas, vTile, aUv, ${cutout ? 'true' : 'false'});
      vec4 armS = atlasTex(uAtlasR, vTile, aUv, false);
      vec3 nrmS = atlasTex(uAtlasN, vTile, aUv, false).xyz * 2.0 - 1.0;
      diffuseColor *= tcol;
      float emitK = vEmit > 0.0 ? vEmit * uLamps : -vEmit;
      #ifdef USE_COLOR
        totalEmissiveRadiance += tcol.rgb * vColor.rgb * emitK * uEmitBoost;
      #else
        totalEmissiveRadiance += tcol.rgb * emitK * uEmitBoost;
      #endif`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = armS.b > 0.5 ? max(armS.g, 0.45) : max(armS.g, 0.8);' /* matte (owner: never shiny); metal keeps a soft glint */)
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * armS.b;')
    .replace('#include <normal_fragment_maps>', `
      {
        mat3 tbn = atlasTBN(-vViewPosition, normal, vTUv);
        #ifdef DOUBLE_SIDED
          tbn[0] *= faceDirection; tbn[1] *= faceDirection;
        #endif
        vec3 mapN = nrmS; mapN.xy *= uNormalK * (1.0 - atlasFar * 0.6);
        normal = normalize(tbn * mapN);
      }`)
    .replace('#include <aomap_fragment>', `
      { float ao = mix(1.0, armS.r, 0.9); reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao; }`);
}
const mats = new Map<string, THREE.MeshStandardMaterial>();
/** Shared world material for a variant (cached: one program per variant). */
export function worldMat(variant: WorldVariant = 'solid'): THREE.MeshStandardMaterial {
  let m = mats.get(variant);
  if (m) return m;
  const cutout = variant === 'cutout', cloth = variant === 'cloth', sway = cutout || cloth;
  m = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 1, metalness: 1,
    side: variant === 'solid' ? THREE.FrontSide : THREE.DoubleSide, alphaTest: cutout ? 0.5 : 0,
  });
  if (cutout) m.alphaToCoverage = true;
  m.defines = { ...(m.defines || {}), ...(sway ? { WORLD_SWAY: '' } : {}), ...(cloth ? { WORLD_CLOTH: '' } : {}) };
  m.onBeforeCompile = (sh) => { patchVertex(sh, sway); patchFragment(sh, cutout); };
  m.customProgramCacheKey = () => 'worldpbr-' + variant;
  m.userData.worldVariant = variant; keepPatch(m); if (cutout) m.userData.foliage = true; // cut-out cards are mostly leaves, vines, fronds
  if (sway) hookWind();
  mats.set(variant, m);
  return m;
}
export const isWorldMat = (m: THREE.Material | THREE.Material[]) => !Array.isArray(m) && !!(m as any)?.userData?.worldVariant;

const depthMats = new Map<string, THREE.MeshDepthMaterial>();
/** Shadow-pass material for alpha cards / swaying cloth so their shadows match (assign as customDepthMaterial). */
export function worldDepthMat(variant: WorldVariant): THREE.MeshDepthMaterial | undefined {
  if (variant !== 'cutout' && variant !== 'cloth') return undefined;
  let m = depthMats.get(variant);
  if (m) return m;
  m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  const cutout = variant === 'cutout';
  m.defines = { WORLD_SWAY: '', ...(variant === 'cloth' ? { WORLD_CLOTH: '' } : {}) };
  m.onBeforeCompile = (sh) => {
    // depth shader has no normals: give the sway a stand-in normal
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 objectNormal = vec3(0.0, 1.0, 0.0);');
    patchVertex(sh, true);
    if (cutout) {
      const A = atlas();
      sh.uniforms.uAtlas = { value: A.texture }; sh.uniforms.uAtlasN = { value: A.normal }; sh.uniforms.uAtlasR = { value: A.arm }; sh.uniforms.uAtlasSize = { value: A.size }; sh.uniforms.uLamps = WORLD.lamps; sh.uniforms.uEmitBoost = WORLD.emitBoost;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + ATLAS_GLSL)
        .replace('#include <map_fragment>', 'if (atlasSample(vTile, vTUv, true).a < 0.5) discard;');
    }
  };
  m.customProgramCacheKey = () => 'worlddepth-' + variant;
  depthMats.set(variant, m);
  return m;
}

// ---------------------------------------------------------------- ink outlines (inverted hull)
const INK_RES = { value: 1080 };
let resHooked = false;
function hookRes() {
  if (resHooked) return; resHooked = true;
  const upd = () => { const r = engine.renderer; if (r) { const v = new THREE.Vector2(); r.getDrawingBufferSize(v); INK_RES.value = v.y || 1080; } };
  engine.onResize(upd); upd();
}
const inkMats = new Map<string, THREE.ShaderMaterial>();
/** Ink outline: width `w` metres, clamped to at most `maxPx` screen pixels (thins out with distance, never blobby). */
export function inkMat(color: THREE.ColorRepresentation = 0x1a1210, w = 0.035, maxPx = 2.6): THREE.ShaderMaterial {
  const key = new THREE.Color(color).getHexString() + '|' + w + '|' + maxPx;
  let m = inkMats.get(key);
  if (m) return m;
  hookRes();
  m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: new THREE.Color(color) }, uW: { value: w }, uMaxPx: { value: maxPx } }]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      uniform float uW; uniform float uMaxPx; uniform float uResY;
      void main() {
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <project_vertex>
        float d = max(-mvPosition.z, 0.05);
        float pxPerUnit = 0.5 * uResY * projectionMatrix[1][1] / d;
        float w = min(uW, uMaxPx / pxPerUnit);
        mvPosition.xyz += normalize(transformedNormal) * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
        #include <fog_fragment>
      }`,
    side: THREE.BackSide, fog: true,
  });
  m.uniforms.uResY = INK_RES;
  m.userData.ink = true;
  inkMats.set(key, m);
  return m;
}

/** Copy of a geometry (position + index shared) whose normals are averaged across coincident vertices, so the
 *  inverted hull stays closed at hard edges. */
export function smoothNormalGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute; const n = pos.count;
  const src = geo.attributes.normal as THREE.BufferAttribute | undefined;
  const acc = new Map<string, number[]>(); const keyOf = new Array<string>(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`; keyOf[i] = k;
    let a = acc.get(k); if (!a) { a = [0, 0, 0]; acc.set(k, a); }
    if (src) { a[0] += src.getX(i); a[1] += src.getY(i); a[2] += src.getZ(i); }
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const a = acc.get(keyOf[i])!; const l = Math.hypot(a[0], a[1], a[2]) || 1; out[i * 3] = a[0] / l; out[i * 3 + 1] = a[1] / l; out[i * 3 + 2] = a[2] / l; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', pos); g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  if (geo.index) g.setIndex(geo.index);
  g.boundingSphere = geo.boundingSphere; g.boundingBox = geo.boundingBox;
  return g;
}
/** Attach an ink outline child to a mesh (or every mesh under an object). */
export function addInk(obj: THREE.Object3D, color: THREE.ColorRepresentation = 0x1a1210, w = 0.035, maxPx = 2.6, force = false) {
  if (!WORLD.ink && !force) return obj;
  const list: THREE.Mesh[] = [];
  obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.userData.isOutline && !m.userData.noInk) list.push(m); });
  for (const m of list) {
    if (m.children.some((c) => c.userData.isOutline)) continue;
    const g = smoothNormalGeometry(m.geometry);
    const o = (m as THREE.InstancedMesh).isInstancedMesh
      ? new THREE.InstancedMesh(g, inkMat(color, w, maxPx), (m as THREE.InstancedMesh).count)
      : new THREE.Mesh(g, inkMat(color, w, maxPx));
    if ((o as THREE.InstancedMesh).isInstancedMesh) { (o as THREE.InstancedMesh).instanceMatrix = (m as THREE.InstancedMesh).instanceMatrix; }
    o.userData.isOutline = true; o.castShadow = false; o.receiveShadow = false; o.renderOrder = m.renderOrder;
    m.add(o);
  }
  return obj;
}
