// Distant island ground for the sea view. The island far models keep their geometry, set pieces and lights, but their
// terrain chunks are drawn with this material: the same layer weights as gfx/island/terrain.ts (vertex splat, slope
// rock, dry patches, wet band, seabed tint), the same per-island tints, but each layer is its photo texture's measured
// average colour instead of five 2k texture-array samples. At sailing distances (180 m and more, in haze) the layers
// read the same, and the GPU never has to hold the 2k arrays of islands nobody is standing on.
import * as THREE from 'three';

type U = Record<string, THREE.IUniform>;
/** fallback layer albedo (linear) until the photo arrays are measured: sand, grass, litter, path, rock */
const DEF: [number, number, number][] = [[0.36, 0.29, 0.19], [0.085, 0.12, 0.04], [0.16, 0.12, 0.07], [0.2, 0.16, 0.11], [0.16, 0.155, 0.13]];
const cache = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>();
const pending: { tex: { value: THREE.Texture }; cols: THREE.Color[] }[] = [];

/** the far-ground twin of a terrain material (null if it is not one) */
export function farTerrainMaterial(src: THREE.Material): THREE.MeshStandardMaterial | null {
  const hit = cache.get(src); if (hit) return hit;
  const ms = src as THREE.MeshStandardMaterial;
  if (!ms.isMeshStandardMaterial || !ms.onBeforeCompile || !/terrain/.test(String(ms.customProgramCacheKey?.() ?? ''))) return null;
  // read the source's uniforms (tints, wet, saturation, dryness, the albedo array) through its compile hook
  const probe = { uniforms: {} as U, vertexShader: '', fragmentShader: '', defines: {} };
  try { ms.onBeforeCompile(probe as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer); } catch { return null; }
  const su = probe.uniforms;
  if (!su.uTints) return null;
  const cols = DEF.map((c) => new THREE.Color(c[0], c[1], c[2]));
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  const uni: U = { uCols: { value: cols }, uTints: su.uTints, uWet: su.uWet, uSat: su.uSat, uDry: su.uDry };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSplat; varying vec4 vSplat; varying vec3 vWPos; varying vec3 vWNrm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSplat = aSplat; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uCols[5]; uniform vec3 uTints[5]; uniform vec3 uWet; uniform float uSat, uDry;
varying vec4 vSplat; varying vec3 vWPos; varying vec3 vWNrm;
float fh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fvn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1, 0)), u.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), u.x), u.y); }
float tRoughF = 0.95;`)
      .replace('#include <map_fragment>', `
      vec3 an = abs(normalize(vWNrm));
      float steep = smoothstep(0.55, 0.78, 1.0 - an.y);
      float lo = fvn(vWPos.xz * 0.35) - 0.5, lo2 = fvn(vWPos.xz * 1.7 + 7.0) - 0.5, macro = fvn(vWPos.xz * 0.06 + 3.0);
      float mac2 = fvn(vWPos.xz * 0.017 + 11.0) * 0.6 + fvn(vWPos.xz * 0.045 + 5.0) * 0.4;
      float wG = clamp(vSplat.x + lo * 0.45 + lo2 * 0.12, 0.0, 1.0);
      float wP = clamp(vSplat.y * 1.2 + lo * 0.25 + lo2 * 0.15 - 0.08, 0.0, 1.0);
      float wR = clamp(max(vSplat.z * 1.25 + lo2 * 0.2 - 0.1, steep), 0.0, 1.0);
      float wD = clamp(vSplat.w + lo * 0.35 + lo2 * 0.2 + smoothstep(0.56, 0.78, mac2 + lo * 0.25) * uDry * 1.6 - 0.12, 0.0, 1.0);
      vec3 gTint = mix(vec3(0.66, 0.8, 0.56), vec3(1.0, 0.98, 0.8), smoothstep(0.3, 0.9, mac2)) * (0.9 + 0.2 * fvn(vWPos.xz * 0.11 + 1.0));
      vec3 col = uCols[0] * uTints[0] * (1.0 - wG) * (1.0 - wP) * (1.0 - wR)
        + uCols[1] * uTints[1] * gTint * wG * (1.0 - wD) * (1.0 - wP) * (1.0 - wR)
        + uCols[2] * uTints[2] * wG * wD * (1.0 - wP) * (1.0 - wR)
        + uCols[3] * uTints[3] * wP * (1.0 - wR)
        + uCols[4] * uTints[4] * wR * (0.85 + 0.3 * fvn(vWPos.xz * 0.9 + vWPos.y * 0.7));
      col *= 0.92 + 0.16 * macro;
      col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, uSat);
      float wet = (1.0 - smoothstep(0.1, 0.65, vWPos.y + lo * 0.3)) * (1.0 - wR);
      float gloss = wet * smoothstep(-0.3, -0.02, vWPos.y);
      float under = smoothstep(-0.05, -0.5, vWPos.y);
      col = mix(col, col * uWet * vec3(0.6, 0.58, 0.55), wet);
      col *= mix(vec3(1.0), vec3(0.6, 0.78, 0.8), clamp(-vWPos.y * 0.3, 0.0, 0.8));
      diffuseColor.rgb *= col;
      tRoughF = mix(mix(0.92, 0.2, gloss * 0.85), 0.95, under);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRoughF;');
  };
  m.customProgramCacheKey = () => 'sea-far-terrain-v1';
  cache.set(src, m);
  // measure the real layer colours once the photo array has arrived
  if (su.uTA) pending.push({ tex: su.uTA as { value: THREE.Texture }, cols });
  return m;
}

/** swap the terrain chunks of an island far model to the far-ground material */
export function useFarTerrain(group: THREE.Object3D) {
  group.traverse((o) => {
    const me = o as THREE.Mesh;
    if (!me.isMesh || !/terrain/.test(me.name) || Array.isArray(me.material)) return;
    const f = farTerrainMaterial(me.material as THREE.Material);
    if (f) me.material = f;
  });
}

/** call now and then: fills in the layer colours from the albedo arrays as they finish loading */
export function measureFarTerrain() {
  for (let i = pending.length - 1; i >= 0; i--) {
    const { tex, cols } = pending[i];
    const img = tex.value?.image as { data?: Uint8Array; width: number; height: number; depth: number } | undefined;
    if (!img?.data || img.width < 64 || img.depth < 5) continue;
    const n = img.width * img.height, step = Math.max(1, Math.floor(n / 4096));
    for (let l = 0; l < 5; l++) {
      let r = 0, g = 0, b = 0, k = 0;
      for (let p = 0; p < n; p += step) {
        const o = (l * n + p) * 4;
        r += Math.pow(img.data[o] / 255, 2.2); g += Math.pow(img.data[o + 1] / 255, 2.2); b += Math.pow(img.data[o + 2] / 255, 2.2); k++;
      }
      cols[l].setRGB(r / k, g / k, b / k);
    }
    pending.splice(i, 1);
  }
}
