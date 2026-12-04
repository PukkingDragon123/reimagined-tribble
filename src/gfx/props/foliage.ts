// Shared foliage patch for every leaf material (palm fronds and grass in flora.ts, Poly Haven plant GLBs in
// models.ts): wind lean + flutter from the WIND uniforms, sun translucency, two-sided lighting, and a matching
// shadow-depth material so swaying alpha-cut leaves cast swaying, cut-out shadows.
import * as THREE from 'three';
import { WIND } from '../toon';
import { hookWind, keepPatch } from './worldmat';

const FOLIAGE_VS = `
uniform float uTime, uWindStr, uGust, uFolH, uFolSway; uniform vec2 uWindDir; attribute float aSway;
vec3 folWind(vec3 p) {
  mat4 M = modelMatrix;
  #ifdef USE_INSTANCING
    M = modelMatrix * instanceMatrix;
  #endif
  vec3 org = (M * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float ph = dot(org.xz, vec2(0.37, 0.61));
  float w = max(aSway, pow(clamp(p.y / uFolH, 0.0, 1.0), 2.0) * uFolSway); float str = uWindStr + uGust;
  vec3 wd = vec3(uWindDir.x, 0.0, uWindDir.y);
  float lean = (sin(uTime * 0.83 + ph) * 0.45 + 0.55) * str;
  float flut = sin(uTime * 5.7 + ph * 2.3 + (p.x + p.z) * 2.1 + p.y * 1.3) * (0.25 + str) * 0.09;
  vec3 o = wd * lean * 0.55 * w + vec3(wd.z, 0.6, -wd.x) * flut * w;
  o.y -= lean * lean * 0.12 * w;
  return p + inverse(mat3(M)) * o;
}`;
const FOLIAGE_FS = `
#if NUM_DIR_LIGHTS > 0
{ // thin leaves: the sun shines through the shaded face, and glows when the camera looks into it through the leaf
  vec3 L = directionalLights[0].direction; float back = max(0.0, -dot(normal, L));
  float into = pow(max(0.0, dot(normalize(-vViewPosition), L)), 6.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * (back * 0.6 + into * 0.9) * uFolTrans; }
#endif`;
/** Patch any lit standard material into a foliage material (wind + translucency). h = plant height (m) for the
 *  height-based sway of GLB plants; geometry with an aSway attribute (palms, grass) uses that instead. */
export function foliage<T extends THREE.MeshStandardMaterial>(mat: T, o: { h?: number; sway?: number; trans?: number; keepSide?: boolean } = {}): T {
  hookWind();
  const U = { uFolH: { value: o.h ?? 1 }, uFolSway: { value: o.sway ?? 1 }, uFolTrans: { value: o.trans ?? 0.55 } };
  mat.userData.foliage = true;   // style.ts: no ink, light through the leaves
  if (!o.keepSide) { mat.side = THREE.DoubleSide; mat.shadowSide = THREE.DoubleSide; }
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, U, { uTime: WIND.time, uWindDir: WIND.dir, uWindStr: WIND.strength, uGust: WIND.gust });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + FOLIAGE_VS).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = folWind(transformed);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFolTrans;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + FOLIAGE_FS);
  };
  mat.customProgramCacheKey = () => 'foliage'; keepPatch(mat);
  mat.userData.foliage = U;
  return mat;
}
/** depth material for swaying alpha-cut leaves in the shadow map */
export function foliageDepth(map: THREE.Texture | null, alphaTest: number, h: number, sway = 1) {
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest, side: THREE.DoubleSide });
  const U = { uFolH: { value: h }, uFolSway: { value: sway } };
  d.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uTime: WIND.time, uWindDir: WIND.dir, uWindStr: WIND.strength, uGust: WIND.gust });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + FOLIAGE_VS).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = folWind(transformed);');
  };
  d.customProgramCacheKey = () => 'foliage-depth';
  return d;
}
