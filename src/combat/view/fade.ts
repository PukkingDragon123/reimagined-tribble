// Occluder fade for the high battle camera: everything of a ship above head height (masts, yards, sails, rigging)
// dissolves with an ordered dither (no transparency sorting), so the fight on deck stays readable. Shadows still fall
// from the full rig (the shadow pass uses the depth material). Materials are cloned: the ship builder's originals
// (shared with other scenes) are never touched.
import * as THREE from 'three';

export interface FadeUniforms { uCbY0: { value: number }; uCbLen: { value: number }; uCbAmt: { value: number } }
export const fadeUniforms = (): FadeUniforms => ({ uCbY0: { value: 1e5 }, uCbLen: { value: 4 }, uCbAmt: { value: 1 } });

const VERT_DECL = '\nvarying float vCbY;';
const VERT_BODY = `
  { vec4 cbW = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    cbW = batchingMatrix * cbW;
  #endif
  #ifdef USE_INSTANCING
    cbW = instanceMatrix * cbW;
  #endif
    vCbY = (modelMatrix * cbW).y; }`;
const FRAG_DECL = `
varying float vCbY; uniform float uCbY0, uCbLen, uCbAmt;
const float cbBayer[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);`;
const FRAG_BODY = `
  float cbK = clamp((vCbY - uCbY0) / uCbLen, 0.0, 1.0) * uCbAmt;
  if (cbK > 0.0) { ivec2 cbP = ivec2(mod(gl_FragCoord.xy, 4.0)); if (cbK >= (cbBayer[cbP.x + cbP.y * 4] + 0.5) / 16.0) discard; }
`;
// dissolving parts get no ink (gfx/style.ts writes the ink mask into alpha right after opaque_fragment; this line lands
// after it): an outline around every surviving dither pixel would be noise
const FRAG_TAIL = `
  if (cbK > 0.01) gl_FragColor.a = min(gl_FragColor.a, 0.995);`;

type AnyMat = THREE.Material & { isMeshStandardMaterial?: boolean; isMeshPhongMaterial?: boolean; isMeshLambertMaterial?: boolean; isMeshBasicMaterial?: boolean };

/** swap every mesh material under root (that pass the filter) for a faded clone (made collects the clones for dispose) */
export function addHeightFade(root: THREE.Object3D, U: FadeUniforms, made: THREE.Material[], filter?: (m: THREE.Mesh) => boolean) {
  const map = new Map<THREE.Material, THREE.Material>();
  const conv = (m: AnyMat): THREE.Material => {
    let c = map.get(m); if (c) return c;
    if (!m.isMeshStandardMaterial && !m.isMeshPhongMaterial && !m.isMeshLambertMaterial && !m.isMeshBasicMaterial) { map.set(m, m); return m; }
    try { c = m.clone(); } catch { map.set(m, m); return m; }
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    c.onBeforeCompile = (sh, r) => {
      prev.call(m, sh, r);
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + VERT_DECL).replace('#include <project_vertex>', '#include <project_vertex>' + VERT_BODY);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + FRAG_DECL).replace('#include <clipping_planes_fragment>', FRAG_BODY + '#include <clipping_planes_fragment>')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>' + FRAG_TAIL);
    };
    c.customProgramCacheKey = () => prevKey.call(m) + '|cbfade';
    c.userData = m.userData; // live uniform refs (damage), which clone() would have JSON-copied
    map.set(m, c); made.push(c); return c;
  };
  root.traverse((o) => {
    const me = o as THREE.Mesh; if (!me.isMesh || (filter && !filter(me))) return;
    me.material = Array.isArray(me.material) ? me.material.map((x) => conv(x as AnyMat)) : conv(me.material as AnyMat);
    me.userData.cbFade = true; // gfx/style.ts patches these in place and chains onBeforeCompile: the fade survives
  });
}
