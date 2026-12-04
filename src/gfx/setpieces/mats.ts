// SETPIECES materials: lit PBR (MeshStandardMaterial) on real CC0 photo sets (Poly Haven + ambientCG, 1k/2k
// diff + GL normal + ARM in public/models/setpieces/tex, fetched by art/setpieces/fetch_tex.py), extended by one
// shader patch ("spMat") that adds what hand-made landmarks need on top of the photo maps:
//   - triplanar projection in object space (sculpted/organic shapes need no UVs: bones, shells, statues, rubble)
//     or metre-UVs (planks, thatch, cloth, rope, GLB sets);
//   - an under-layer revealed through the top layer (limewash flaking off rubble), whose relief can show through;
//   - moss on up-facing surfaces and in cavities, barnacle crust in a world-height band near the sea, wet darkening
//     at the waterline, salt bloom and dark water streaks running down walls, a painted band (faded limewash);
//   - per-vertex masks (attribute aMask: x = baked AO, y = moss allowance, z = crust allowance, w = reveal/paint);
//   - low-frequency macro variation so big surfaces never show the tile.
// No toon, no outlines. Textures: linear + mips + anisotropy 8, sRGB albedo.
//   const m = spMat({ set: 'whitewash', tri: true, m: 2.4, under: { set: 'rubble', reveal: 0.25 }, moss: { amt: 0.6 } });
import * as THREE from 'three';
import { WORLD } from '../props/worldmat';

const BASE = () => (import.meta.env?.BASE_URL ?? '/') + 'models/setpieces/tex/';

/** texture sets: metres per repeat (default scale), base roughness/metal multipliers, alpha map */
export const SETS = {
  whitewash: { m: 2.6 }, limewash: { m: 2.4 }, rubble: { m: 2.2 }, bone: { m: 3.2 }, statue: { m: 3.0 },
  crust: { m: 1.4 }, thatch: { m: 1.6 }, planks: { m: 2.0 }, paintwood: { m: 1.6 }, linen: { m: 1.4 },
  sandblock: { m: 2.4 }, pitted: { m: 2.6 }, slabs: { m: 2.6 }, beam: { m: 1.2 }, moss: { m: 1.6 },
  rope: { m: 0.5 }, net: { m: 1.2, alpha: true }, verdigris: { m: 1.2, metal: true }, brass: { m: 0.9, metal: true }, iron: { m: 1.0, metal: true },
  sand: { m: 3.0 }, canvas: { m: 1.2 }, coralwall: { m: 3.2 },
} as const;
export type SetName = keyof typeof SETS;
export type Col = THREE.ColorRepresentation;

const texCache = new Map<string, THREE.Texture>();
const pending: Promise<unknown>[] = [];
const loader = new THREE.TextureLoader();
function tex(url: string, srgb: boolean): THREE.Texture {
  let t = texCache.get(url);
  if (t) return t;
  let done!: () => void; pending.push(new Promise<void>((r) => (done = r)));
  t = loader.load(url, () => done(), undefined, () => { console.warn('[setpieces] missing texture', url); done(); });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texCache.set(url, t);
  return t;
}
export interface TexSet { diff: THREE.Texture; nor: THREE.Texture; arm: THREE.Texture; alpha?: THREE.Texture }
const setCache = new Map<string, TexSet>();
/** The PBR maps of a set (loads on first use). */
export function texSet(name: SetName): TexSet {
  let s = setCache.get(name);
  if (s) return s;
  const b = BASE() + name;
  s = { diff: tex(b + '_diff.jpg', true), nor: tex(b + '_nor.jpg', false), arm: tex(b + '_arm.jpg', false) };
  if ((SETS[name] as { alpha?: boolean }).alpha) s.alpha = tex(b + '_alpha.jpg', false);
  setCache.set(name, s);
  return s;
}
/** Resolves when every texture requested so far has loaded (or failed). */
export function texturesReady(): Promise<void> { return Promise.all(pending.slice()).then(() => undefined); }

// ------------------------------------------------------------------------------------------------ options
export interface Layer { set: SetName; /** metres per repeat */ m?: number; tint?: Col }
export interface SpMatOpts {
  /** base photo set (or explicit maps, e.g. a GLB's own: arm = AO/rough/metal) */
  set?: SetName; maps?: { diff: THREE.Texture; nor?: THREE.Texture | null; arm?: THREE.Texture | null };
  /** metres per repeat (triplanar / metre-UVs); for GLB maps use uvScale 1 */
  m?: number;
  /** triplanar in object space (else geometry uv: metres, divided by m; or raw uv * uvScale) */
  tri?: boolean;
  uvScale?: number;
  tint?: Col; /** albedo multiplier on top of tint (photo sets that are darker than the real surface) */ gain?: number;
  rough?: number; metal?: number; normal?: number; ao?: number;
  /** low-frequency brightness variation (breaks tiling) 0..1; macroScale = 1 / feature size (m) */
  macro?: number; macroScale?: number;
  /** under-layer revealed by noise patches (+ aMask.w): reveal = coverage 0..1, sharp = edge width, scale = 1 / patch size,
   *  through = how much of its relief shows through the top layer everywhere */
  under?: Layer & { reveal?: number; sharp?: number; scale?: number; through?: number };
  /** moss on up-facing surfaces (+ cavities via AO), times aMask.y; up = facing threshold (-1..1) */
  moss?: Partial<Layer> & { amt?: number; up?: number; scale?: number; cavity?: number };
  /** crust (barnacles) in a world-height band y0..y1 (sea level = 0), times aMask.z */
  crust?: Partial<Layer> & { amt?: number; y0?: number; y1?: number; patch?: number };
  /** wet darkening + gloss below world y + h */
  wet?: { y?: number; h?: number; amt?: number };
  /** salt bloom / dark water streaks running down (0..1); streakScale = streak density */
  salt?: number; stain?: number; streakScale?: number;
  /** painted band in object y (faded limewash / paint over the base): color, amount, cover (bias of the worn-patch
   *  noise: + = fewer bare patches), gain (paint brightness; the base relief/joints still modulate it) */
  band?: { y0: number; y1: number; color: Col; amt?: number; cover?: number; gain?: number };
  /** cut-out via the set's alpha map */
  alpha?: boolean; alphaTest?: number;
  side?: 'front' | 'double';
  /** emissive: color, day + night (WORLD.lamps) intensities */
  emissive?: Col; emissiveDay?: number; emissiveNight?: number;
  envK?: number;
  name?: string;
}

// ------------------------------------------------------------------------------------------------ shader
const VERT_PARS = /* glsl */`
attribute vec4 aMask;
varying vec3 vSpP; varying vec3 vSpN; varying vec4 vSpMask; varying vec2 vSpW;
varying vec3 vSpTx; varying vec3 vSpTy; varying vec3 vSpTz;`;
const VERT_MAIN = /* glsl */`
vSpP = position; vSpN = normal; vSpMask = aMask;
{
  mat3 spM = mat3(modelMatrix); mat3 spNm = normalMatrix; vec4 spLp = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    spM = spM * mat3(instanceMatrix); spNm = spNm * mat3(instanceMatrix); spLp = instanceMatrix * spLp;
  #endif
  vec4 spWp = modelMatrix * spLp;
  vSpW = vec2(spWp.y, normalize(spM * normal).y);
  vSpTx = spNm * vec3(1.0, 0.0, 0.0); vSpTy = spNm * vec3(0.0, 1.0, 0.0); vSpTz = spNm * vec3(0.0, 0.0, 1.0);
}`;

const FRAG_PARS = /* glsl */`
uniform sampler2D tSpD; uniform sampler2D tSpN; uniform sampler2D tSpA;
uniform vec4 uSp0; uniform vec4 uSp1; uniform vec3 uSpTint; uniform float uSpLamps; uniform vec3 uSpEmit;
#ifdef SP_ALPHA
uniform sampler2D tSpAlpha;
#endif
#ifdef SP_UNDER
uniform sampler2D tSpUD; uniform sampler2D tSpUN; uniform sampler2D tSpUA; uniform vec4 uSpU; uniform vec4 uSpU2; uniform vec3 uSpUTint;
#endif
#ifdef SP_MOSS
uniform sampler2D tSpMD; uniform sampler2D tSpMN; uniform sampler2D tSpMA; uniform vec4 uSpM; uniform vec4 uSpM2; uniform vec3 uSpMTint;
#endif
#ifdef SP_CRUST
uniform sampler2D tSpCD; uniform sampler2D tSpCN; uniform sampler2D tSpCA; uniform vec4 uSpC; uniform vec4 uSpC2; uniform vec3 uSpCTint;
#endif
uniform vec4 uSpWet; uniform vec4 uSpStreak;
#ifdef SP_BAND
uniform vec4 uSpBand; uniform vec3 uSpBandCol;
#endif
varying vec3 vSpP; varying vec3 vSpN; varying vec4 vSpMask; varying vec2 vSpW;
varying vec3 vSpTx; varying vec3 vSpTy; varying vec3 vSpTz;

float spHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float spNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(spHash(i), spHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(spHash(i + vec3(0.0, 1.0, 0.0)), spHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(spHash(i + vec3(0.0, 0.0, 1.0)), spHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(spHash(i + vec3(0.0, 1.0, 1.0)), spHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
float spFbm(vec3 p) { return spNoise(p) * 0.55 + spNoise(p * 2.13 + 7.1) * 0.3 + spNoise(p * 4.37 + 3.3) * 0.15; }
vec3 spW3; vec3 spS3;
void spWeights(vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); spW3 = w / (w.x + w.y + w.z + 1e-5); spS3 = vec3(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0, n.z < 0.0 ? -1.0 : 1.0); }
vec4 spTri(sampler2D t, vec3 p) {
  vec4 c = vec4(0.0);
  if (spW3.x > 0.01) c += texture2D(t, vec2(p.z * spS3.x, p.y)) * spW3.x;
  if (spW3.y > 0.01) c += texture2D(t, vec2(p.x * spS3.y, p.z)) * spW3.y;
  if (spW3.z > 0.01) c += texture2D(t, vec2(-p.x * spS3.z, p.y)) * spW3.z;
  return c;
}
// object-space normal from a triplanar normal map (whiteout blend, un-mirrored back faces)
vec3 spTriN(sampler2D t, vec3 p, vec3 n, float k) {
  vec3 r = vec3(0.0);
  if (spW3.x > 0.01) { vec3 tn = texture2D(t, vec2(p.z * spS3.x, p.y)).xyz * 2.0 - 1.0; tn.xy *= k; tn.x *= spS3.x; tn = vec3(tn.xy + n.zy, abs(tn.z) * n.x); r += tn.zyx * spW3.x; }
  if (spW3.y > 0.01) { vec3 tn = texture2D(t, vec2(p.x * spS3.y, p.z)).xyz * 2.0 - 1.0; tn.xy *= k; tn.x *= spS3.y; tn = vec3(tn.xy + n.xz, abs(tn.z) * n.y); r += tn.xzy * spW3.y; }
  if (spW3.z > 0.01) { vec3 tn = texture2D(t, vec2(-p.x * spS3.z, p.y)).xyz * 2.0 - 1.0; tn.xy *= k; tn.x *= -spS3.z; tn = vec3(tn.xy + n.xy, abs(tn.z) * n.z); r += tn.xyz * spW3.z; }
  return normalize(r);
}
vec3 spToView(vec3 n) { return normalize(vSpTx * n.x + vSpTy * n.y + vSpTz * n.z); }
mat3 spTBN(vec3 eye_pos, vec3 surf_norm, vec2 uv) {
  vec3 q0 = dFdx(eye_pos.xyz); vec3 q1 = dFdy(eye_pos.xyz); vec2 st0 = dFdx(uv.st); vec2 st1 = dFdy(uv.st);
  vec3 N = surf_norm; vec3 q1perp = cross(q1, N); vec3 q0perp = cross(N, q0);
  vec3 T = q1perp * st0.x + q0perp * st1.x; vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max(dot(T, T), dot(B, B)); float sc = (det == 0.0) ? 0.0 : inversesqrt(det);
  return mat3(T * sc, B * sc, N);
}
float spLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }`;

const FRAG_MAP = /* glsl */`
vec3 spN0 = normalize(vSpN);
spWeights(spN0);
#ifdef SP_TRI
  vec3 spP = vSpP * uSp0.x;
  vec4 spAlb = spTri(tSpD, spP); vec4 spArm = spTri(tSpA, spP);
#else
  vec2 spUv = vUv * uSp0.x;
  vec4 spAlb = texture2D(tSpD, spUv); vec4 spArm = texture2D(tSpA, spUv);
#endif
vec3 spCol = spAlb.rgb * uSpTint;
float spRough = spArm.g * uSp1.x; float spMetal = spArm.b * uSp1.y; float spAo = mix(1.0, spArm.r, uSp0.w);
float spUp = vSpW.y;
// macro variation (two octaves of object-space noise)
if (uSp1.z > 0.0) { float mac = spFbm(vSpP * uSp1.w); spCol *= mix(1.0, 0.72 + 0.56 * mac, uSp1.z); }
float spRev = 0.0;
#ifdef SP_UNDER
{
  float nz = spFbm(vSpP * uSpU.w + 11.3);
  spRev = clamp(vSpMask.w + (nz - (1.0 - uSpU.y)) * 3.0, 0.0, 1.0);
  spRev = smoothstep(0.5 - uSpU.z, 0.5 + uSpU.z, spRev + (1.0 - spArm.r) * 0.25 - 0.1);
  vec3 pu = vSpP * uSpU.x;
  if (spRev > 0.002) {
    vec4 ua = spTri(tSpUD, pu); vec4 um = spTri(tSpUA, pu);
    spCol = mix(spCol, ua.rgb * uSpUTint, spRev);
    spRough = mix(spRough, um.g, spRev); spMetal = mix(spMetal, 0.0, spRev); spAo = mix(spAo, um.r, spRev);
  }
}
#endif
#ifdef SP_BAND
{
  float e = (spNoise(vSpP * 3.1) - 0.5) * 0.08;
  float b = smoothstep(uSpBand.x - 0.04, uSpBand.x + 0.04, vSpP.y + e) * (1.0 - smoothstep(uSpBand.y - 0.04, uSpBand.y + 0.04, vSpP.y - e));
  float fade = smoothstep(0.15, 0.75, spFbm(vSpP * vec3(1.3, 0.35, 1.3) + 4.0) + uSpBand.w) * uSpBand.z * (1.0 - spRev);
  spCol = mix(spCol, uSpBandCol * (0.55 + 0.6 * spLum(spCol)), b * fade);
}
#endif
// streaks: salt bloom + dark water runs, stretched vertically
if (uSpStreak.x + uSpStreak.y > 0.0) {
  float side = 1.0 - abs(spUp);
  vec3 sp = vSpP * uSpStreak.z;
  float s1 = spNoise(vec3(sp.x * 3.0, sp.y * 0.18, sp.z * 3.0)); float s2 = spNoise(vec3(sp.x * 7.0 + 3.0, sp.y * 0.35, sp.z * 7.0));
  float salt = smoothstep(0.55, 0.95, s1 * 0.7 + s2 * 0.4) * uSpStreak.x * side;
  float stain = smoothstep(0.5, 0.92, s2 * 0.75 + spNoise(sp * 0.7) * 0.45) * uSpStreak.y * side;
  spCol = mix(spCol, vec3(0.80, 0.80, 0.76), salt * 0.55);
  spCol *= 1.0 - stain * 0.45; spRough = mix(spRough, spRough * 0.8, stain);
}
float spMossK = 0.0;
#ifdef SP_MOSS
{
  float nz = spFbm(vSpP * uSpM.w + 3.7);
  float k = smoothstep(uSpM.z - 0.25, uSpM.z + 0.25, spUp + (nz - 0.5) * 0.9) + (1.0 - vSpMask.x) * uSpM2.x * (nz + 0.3);
  spMossK = clamp(k * uSpM.y * vSpMask.y, 0.0, 1.0);
  spMossK = smoothstep(0.05, 0.85, spMossK + (spLum(spCol) - 0.45) * -0.3);
  if (spMossK > 0.002) {
    vec3 pm = vSpP * uSpM.x;
    vec4 ma = spTri(tSpMD, pm); vec4 mm = spTri(tSpMA, pm);
    spCol = mix(spCol, ma.rgb * uSpMTint, spMossK); spRough = mix(spRough, mm.g, spMossK); spMetal *= 1.0 - spMossK;
  }
}
#endif
float spCrustK = 0.0;
#ifdef SP_CRUST
{
  float nz = spFbm(vSpP * uSpC2.x + 1.9);
  float top = uSpC.w + (nz - 0.5) * uSpC2.y; float bot = uSpC.z;
  float band = (1.0 - smoothstep(top - 0.12, top + 0.12, vSpW.x)) * smoothstep(bot - 0.3, bot, vSpW.x);
  spCrustK = clamp(band * uSpC.y * vSpMask.z * (0.55 + nz), 0.0, 1.0);
  if (spCrustK > 0.002) {
    vec3 pc = vSpP * uSpC.x;
    vec4 ca = spTri(tSpCD, pc); vec4 cm = spTri(tSpCA, pc);
    float k = smoothstep(0.2, 0.7, spCrustK + (cm.r - 0.5) * 0.6);
    spCrustK = k;
    spCol = mix(spCol, ca.rgb * uSpCTint, k); spRough = mix(spRough, cm.g, k); spMetal *= 1.0 - k; spAo = mix(spAo, cm.r, k);
  }
}
#endif
// waterline: wet darkening + gloss
if (uSpWet.z > 0.0) {
  float w = (1.0 - smoothstep(uSpWet.x, uSpWet.x + uSpWet.y, vSpW.x + (spNoise(vSpP * 2.3) - 0.5) * 0.25)) * uSpWet.z;
  spCol *= 1.0 - w * 0.42; spRough = mix(spRough, 0.22, w * 0.7);
}
// baked cavity AO darkens the albedo a little too (sky-lit crevices)
spCol *= mix(0.62, 1.0, vSpMask.x);
diffuseColor.rgb *= spCol;
#if defined(SP_ALPHA) && !defined(SP_TRI)
  diffuseColor.a *= texture2D(tSpAlpha, spUv).r;
#endif`;

const FRAG_NORMAL = /* glsl */`
{
  vec3 spNv;
#ifdef SP_TRI
  vec3 spNo = spTriN(tSpN, spP, spN0, uSp0.y);
  #ifdef SP_UNDER
    float thr = max(uSpU2.x, spRev);
    if (thr > 0.002) spNo = normalize(mix(spNo, spTriN(tSpUN, vSpP * uSpU.x, spN0, 1.0), thr));
  #endif
  spNv = spToView(spNo);
  #ifdef DOUBLE_SIDED
    spNv *= faceDirection;
  #endif
#else
  vec3 mapN = texture2D(tSpN, spUv).xyz * 2.0 - 1.0; mapN.xy *= uSp0.y;
  mat3 tbn = spTBN(-vViewPosition, normal, spUv);
  #ifdef DOUBLE_SIDED
    tbn[0] *= faceDirection; tbn[1] *= faceDirection;
  #endif
  spNv = normalize(tbn * mapN);
  #ifdef SP_UNDER
    if (spRev > 0.002) spNv = normalize(mix(spNv, spToView(spTriN(tSpUN, vSpP * uSpU.x, spN0, 1.0)) * faceDirection, spRev));
  #endif
#endif
#ifdef SP_MOSS
  if (spMossK > 0.002) spNv = normalize(mix(spNv, spToView(spTriN(tSpMN, vSpP * uSpM.x, spN0, 1.2)) * faceDirection, spMossK));
#endif
#ifdef SP_CRUST
  if (spCrustK > 0.002) spNv = normalize(mix(spNv, spToView(spTriN(tSpCN, vSpP * uSpC.x, spN0, 1.4)) * faceDirection, spCrustK));
#endif
  normal = spNv;
}`;

const FRAG_AO = /* glsl */`
{
  float ao = spAo * vSpMask.x;
  reflectedLight.indirectDiffuse *= ao;
  reflectedLight.indirectSpecular *= ao * ao;
}`;

const FRAG_EMIT = /* glsl */`
#include <emissivemap_fragment>
totalEmissiveRadiance += uSpEmit.x > 0.0 || uSpEmit.y > 0.0 ? emissive * diffuseColor.rgb * (uSpEmit.x + uSpEmit.y * uSpLamps) * uSpEmit.z : vec3(0.0);`;

const matCache = new Map<string, THREE.MeshStandardMaterial>();
/** cache-key form of the options: textures by uuid. (A JSON.stringify replacer is too late: Texture.toJSON runs first
 *  and serialises the whole image to a data URL - seconds per call for a GLB's 2k atlas.) */
function keyOf(v: unknown): unknown {
  if (!v || typeof v !== 'object') return v;
  if ((v as THREE.Texture).isTexture) return 'tex:' + (v as THREE.Texture).uuid;
  if (Array.isArray(v)) return v.map(keyOf);
  const r: Record<string, unknown> = {};
  for (const k of Object.keys(v)) r[k] = keyOf((v as Record<string, unknown>)[k]);
  return r;
}
const C = (c: Col | undefined, d: Col = 0xffffff) => new THREE.Color(c ?? d);

/** The SETPIECES material (cached by options). */
export function spMat(o: SpMatOpts): THREE.MeshStandardMaterial {
  const key = JSON.stringify(keyOf(o));
  let m = matCache.get(key);
  if (m) return m;
  const maps = o.maps ?? texSet(o.set ?? 'rubble');
  const setM = o.set ? SETS[o.set].m : 1;
  const metalSet = o.set ? !!(SETS[o.set] as { metal?: boolean }).metal : false;
  const tri = !!o.tri;
  m = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 1, metalness: 1, side: o.side === 'double' ? THREE.DoubleSide : THREE.FrontSide,
    alphaTest: o.alpha ? o.alphaTest ?? 0.5 : 0, envMapIntensity: o.envK ?? 1,
  });
  if (o.emissive != null) m.emissive = C(o.emissive);
  m.name = o.name ?? 'sp:' + (o.set ?? 'glb');
  const scale = o.uvScale ?? 1 / (o.m ?? setM);
  const U: Record<string, THREE.IUniform> = {
    tSpD: { value: maps.diff }, tSpN: { value: maps.nor ?? texSet('slabs').nor }, tSpA: { value: maps.arm ?? texSet('slabs').arm },
    uSp0: { value: new THREE.Vector4(scale, o.normal ?? 1, 0, o.ao ?? 1) },
    uSp1: { value: new THREE.Vector4(o.rough ?? 1, o.metal ?? (metalSet ? 1 : 0), o.macro ?? 0.35, o.macroScale ?? 0.12) },
    uSpTint: { value: C(o.tint).multiplyScalar(o.gain ?? 1) },
    uSpWet: { value: new THREE.Vector4(o.wet?.y ?? 0, o.wet?.h ?? 0.8, o.wet ? o.wet.amt ?? 1 : 0, 0) },
    uSpStreak: { value: new THREE.Vector4(o.salt ?? 0, o.stain ?? 0, o.streakScale ?? 1, 0) },
    uSpLamps: WORLD.lamps,
    uSpEmit: { value: new THREE.Vector3(o.emissiveDay ?? 0, o.emissiveNight ?? 0, 1) },
  };
  const defines: Record<string, string> = {};
  if (tri) defines.SP_TRI = ''; else defines.USE_UV = '';
  if (o.alpha && (maps as TexSet).alpha) { defines.SP_ALPHA = ''; U.tSpAlpha = { value: (maps as TexSet).alpha }; }
  if (o.under) {
    const u = texSet(o.under.set); defines.SP_UNDER = '';
    Object.assign(U, {
      tSpUD: { value: u.diff }, tSpUN: { value: u.nor }, tSpUA: { value: u.arm },
      uSpU: { value: new THREE.Vector4(1 / (o.under.m ?? SETS[o.under.set].m), o.under.reveal ?? 0.25, o.under.sharp ?? 0.18, o.under.scale ?? 0.45) },
      uSpU2: { value: new THREE.Vector4(o.under.through ?? 0, 0, 0, 0) }, uSpUTint: { value: C(o.under.tint) },
    });
  }
  if (o.moss) {
    const ms = texSet(o.moss.set ?? 'moss'); defines.SP_MOSS = '';
    Object.assign(U, {
      tSpMD: { value: ms.diff }, tSpMN: { value: ms.nor }, tSpMA: { value: ms.arm },
      uSpM: { value: new THREE.Vector4(1 / (o.moss.m ?? SETS[o.moss.set ?? 'moss'].m), o.moss.amt ?? 0.6, o.moss.up ?? 0.55, o.moss.scale ?? 0.6) },
      uSpM2: { value: new THREE.Vector4(o.moss.cavity ?? 0.6, 0, 0, 0) }, uSpMTint: { value: C(o.moss.tint, '#8a9a6a') },
    });
  }
  if (o.crust) {
    const cs = texSet(o.crust.set ?? 'crust'); defines.SP_CRUST = '';
    Object.assign(U, {
      tSpCD: { value: cs.diff }, tSpCN: { value: cs.nor }, tSpCA: { value: cs.arm },
      uSpC: { value: new THREE.Vector4(1 / (o.crust.m ?? SETS[o.crust.set ?? 'crust'].m), o.crust.amt ?? 1, o.crust.y0 ?? -3, o.crust.y1 ?? 0.6) },
      uSpC2: { value: new THREE.Vector4(o.crust.patch ?? 0.9, 0.7, 0, 0) }, uSpCTint: { value: C(o.crust.tint, '#d8d2c4') },
    });
  }
  if (o.band) { defines.SP_BAND = ''; U.uSpBand = { value: new THREE.Vector4(o.band.y0, o.band.y1, o.band.amt ?? 0.8, o.band.cover ?? 0) }; U.uSpBandCol = { value: C(o.band.color).multiplyScalar(o.band.gain ?? 1) }; }
  m.defines = { ...(m.defines ?? {}), ...defines };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MAIN);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(spRough, 0.035, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = clamp(spMetal, 0.0, 1.0);')
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <aomap_fragment>', FRAG_AO)
      .replace('#include <emissivemap_fragment>', FRAG_EMIT);
  };
  m.customProgramCacheKey = () => 'spmat|' + Object.keys(defines).sort().join(',');
  // meshes without the attribute (GLB nodes not run through the pipeline) read: no AO loss, moss/crust allowed, no reveal
  (m as unknown as { defaultAttributeValues: Record<string, number[]> }).defaultAttributeValues = { aMask: [1, 1, 1, 0] };
  m.userData.sp = U; m.userData.spOpts = o;
  matCache.set(key, m);
  return m;
}

// ------------------------------------------------------------------------------------------------ simple materials
/** Window / lantern glass: thin, reflective, slightly tinted; lets the lamp glow through. */
export function glassMat(tint: Col = '#cfe2dc', opacity = 0.22): THREE.MeshStandardMaterial {
  const key = 'glass|' + new THREE.Color(tint).getHexString() + opacity;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.05, metalness: 0.0, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.1 });
    m.name = 'sp:glass'; matCache.set(key, m);
  }
  return m;
}
/** A lamp's glowing core (flame / mantle / lit window pane): bright at night (WORLD.lamps), dim by day. */
export function lampMat(color: Col = '#ffcf7a', day = 0.15, night = 6): THREE.MeshStandardMaterial {
  const key = 'lamp|' + new THREE.Color(color).getHexString() + day + '|' + night;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, roughness: 1, metalness: 0 });
    const U = { uSpLamps: WORLD.lamps, uLampK: { value: new THREE.Vector2(day, night) } };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSpLamps; uniform vec2 uLampK;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= uLampK.x + uLampK.y * uSpLamps;');
    };
    m.customProgramCacheKey = () => 'splamp';
    m.name = 'sp:lamp'; matCache.set(key, m);
  }
  return m;
}
