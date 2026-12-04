// Character material: the shared toon look (gfx/toon applyToonShading) plus per-instance hit flash, wetness,
// gillfolk shimmer and a two-channel glow mask read from the atlas alpha (static glow: screens, lanterns, eyes;
// dynamic glow: Dumpling's belly before a belch). One program for every character.
import * as THREE from 'three';
import { gradientMap, applyToonShading } from '../gfx/toon';

export interface CharUniforms {
  uFlash: { value: THREE.Vector4 }; uWet: { value: number }; uShimmer: { value: number };
  uGlowS: { value: number }; uGlowD: { value: number }; uGlowCol: { value: THREE.Color }; uTime: { value: number };
}

export function charMaterial(map: THREE.Texture, o: { shimmer?: number; glow?: number } = {}): { mat: THREE.MeshToonMaterial; u: CharUniforms } {
  const u: CharUniforms = {
    uFlash: { value: new THREE.Vector4(1, 1, 1, 0) }, uWet: { value: 0 }, uShimmer: { value: o.shimmer ?? 0 },
    uGlowS: { value: o.glow ?? 1.6 }, uGlowD: { value: 0 }, uGlowCol: { value: new THREE.Color(1, 0.55, 0.15) }, uTime: { value: 0 },
  };
  const mat = new THREE.MeshToonMaterial({ color: 0xffffff, map, gradientMap: gradientMap([0.42, 0.74, 1.0]) });
  mat.onBeforeCompile = (sh) => {
    applyToonShading(sh, 1);
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uFlash; uniform float uWet; uniform float uShimmer; uniform float uGlowS; uniform float uGlowD; uniform vec3 uGlowCol; uniform float uTime;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float glowM = 0.0; float glowD = 0.0;
        #ifdef USE_MAP
          float ga = 1.0 - sampledDiffuseColor.a;
          if (ga > 0.003) { if (ga < 0.5) glowM = ga * 2.0 * uGlowS; else glowD = (ga - 0.5) * 2.0 * uGlowD; }
          diffuseColor.a = opacity;
        #endif
        diffuseColor.rgb *= mix(1.0, 0.66, uWet);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 glowAdd = diffuseColor.rgb * glowM + (diffuseColor.rgb * 0.6 + uGlowCol * 0.8) * glowD;`)
      .replace('#include <opaque_fragment>', `
        {
          float ndv = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
          float fres = 1.0 - ndv;
          if (uShimmer > 0.0) {
            vec3 irid = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + fres * 1.3 + uTime * 0.12));
            outgoingLight += uShimmer * irid * step(0.38, fres) * 0.28 * (0.4 + diffuseColor.rgb);
          }
          if (uWet > 0.0) {
            outgoingLight += uWet * step(0.62, fres) * vec3(0.18, 0.24, 0.3);
            outgoingLight += uWet * step(0.965, ndv) * vec3(0.22);
          }
          // keep lit cloth / skin under the bloom threshold (only glow pixels bloom)
          float mx = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b);
          if (mx > 0.8) outgoingLight *= mix(1.0, 0.8 / mx, 0.85);
          outgoingLight += glowAdd;
          outgoingLight = mix(outgoingLight, uFlash.rgb, uFlash.a);
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'saltcrown-char-1';
  return { mat, u };
}
