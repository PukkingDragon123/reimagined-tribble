// Close-up detail for big lowpix set pieces (Ledgerstone, its roots, the Ledger King): the GLB atlas carries the macro
// paint (carvings, moss, stains, AO) at a few dozen texels per metre; this adds a tiling Poly Haven photo set on top,
// projected triplanar in object space (no UVs needed, no seams), as bump relief (screen-space derivative bump, like
// three's bumpMap) plus a grey albedo modulation. Shared textures, one shader variant per detail set.
//
//   addDetail(mat, { set: 'models/tex/rock_face', tile: 1.6 / 16, bump: 0.9, albedo: 0.5 });
import * as THREE from 'three';

export interface DetailOpts {
  /** texture set prefix: `<set>_diff.jpg` and `<set>_arm.jpg` (Poly Haven 1k sets in public/models/tex) */
  set: string;
  /** tiles per object unit (lowpix GLBs: 16 units = 1 m, so 1 / (16 * metres per tile)) */
  tile: number;
  /** bump strength (0 = off) */
  bump?: number;
  /** grey albedo modulation 0..1 */
  albedo?: number;
  /** extra roughness breathing from the photo's roughness channel 0..1 */
  rough?: number;
  /** fade the detail out past this camera distance (m), default 60 */
  fade?: number;
}

const BASE = (import.meta.env?.BASE_URL ?? '/');
const texCache = new Map<string, THREE.Texture>();
const meanCache = new Map<string, { value: number }>();

function tex(url: string, srgb: boolean, mean?: { value: number }) {
  let t = texCache.get(url);
  if (!t) {
    t = new THREE.TextureLoader().load(BASE + url, (tt) => {
      if (!mean) return;
      // mean luminance of the photo: the albedo modulation is relative to it (keeps the macro paint's value)
      const img = tt.image as HTMLImageElement;
      const c = document.createElement('canvas'); c.width = c.height = 16;
      const g = c.getContext('2d');
      if (!g) return;
      g.drawImage(img, 0, 0, 16, 16);
      const d = g.getImageData(0, 0, 16, 16).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      mean.value = Math.max(0.05, s / 256);
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(url, t);
  }
  return t;
}

const PARS_V = /* glsl */`
varying vec3 vHkP; varying vec3 vHkN;`;
const PARS_F = /* glsl */`
uniform sampler2D tHkDiff; uniform sampler2D tHkArm;
uniform float uHkTile, uHkBump, uHkAlb, uHkMean, uHkRough, uHkFade;
varying vec3 vHkP; varying vec3 vHkN;
vec3 hkW() { vec3 w = pow(abs(normalize(vHkN)), vec3(4.0)); return w / (w.x + w.y + w.z + 1e-5); }
vec4 hkTri(sampler2D t, vec3 w) {
  vec3 p = vHkP * uHkTile;
  return texture2D(t, p.zy) * w.x + texture2D(t, p.xz + 0.37) * w.y + texture2D(t, p.xy + 0.71) * w.z;
}
vec3 hkPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 vSigmaX = normalize(dFdx(surf_pos.xyz));
  vec3 vSigmaY = normalize(dFdy(surf_pos.xyz));
  vec3 R1 = cross(vSigmaY, surf_norm);
  vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}`;

/** Patch a (lowpix-converted) MeshStandardMaterial with triplanar photo detail. Call once per material. */
export function addDetail(mat: THREE.MeshStandardMaterial, o: DetailOpts) {
  let mean = meanCache.get(o.set);
  if (!mean) { mean = { value: 0.4 }; meanCache.set(o.set, mean); }
  const diff = tex(o.set + '_diff.jpg', true, mean);
  const arm = tex(o.set + '_arm.jpg', false);
  const U = {
    tHkDiff: { value: diff }, tHkArm: { value: arm }, uHkTile: { value: o.tile }, uHkBump: { value: o.bump ?? 0.8 },
    uHkAlb: { value: o.albedo ?? 0.5 }, uHkMean: mean, uHkRough: { value: o.rough ?? 0.3 }, uHkFade: { value: o.fade ?? 60 },
  };
  mat.userData.hkDetail = U;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>' + PARS_V)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHkP = transformed; vHkN = objectNormal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>' + PARS_F)
      .replace('#include <map_fragment>', `#include <map_fragment>
  vec3 hkw = hkW();
  vec4 hkD = hkTri(tHkDiff, hkw);
  vec4 hkA = hkTri(tHkArm, hkw);
  float hkFadeK = 1.0 - smoothstep(uHkFade * 0.6, uHkFade, length(vViewPosition));
  float hkL = dot(hkD.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb *= mix(1.0, clamp(hkL / uHkMean, 0.35, 1.8), uHkAlb * hkFadeK);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor + (hkA.g - 0.6) * uHkRough * hkFadeK, 0.04, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    float hkH = (hkL * 0.6 + hkA.r * 0.4) * uHkBump * hkFadeK;
    normal = hkPerturb(-vViewPosition, normal, vec2(dFdx(hkH), dFdy(hkH)), faceDirection);
  }`);
  };
  mat.customProgramCacheKey = () => 'herokit-detail:' + o.set;
  mat.needsUpdate = true;
  return U;
}
