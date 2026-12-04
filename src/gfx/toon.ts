// Shared cel-shading: 3-band toon ramp + rim light + coloured shadow tint, and inverted-hull ink outlines.
// Every lit object in the game should use toonMat() so the world reads as one style.
import * as THREE from 'three';

const ramps = new Map<string, THREE.DataTexture>();
/** Nearest-filtered gradient map. bands: brightness steps from shadow to lit. */
export function gradientMap(bands: number[] = [0.38, 0.72, 1.0]) {
  const key = bands.join(',');
  let t = ramps.get(key);
  if (!t) {
    const data = new Uint8Array(bands.length * 4);
    bands.forEach((b, i) => { const v = Math.round(b * 255); data.set([v, v, v, 255], i * 4); });
    t = new THREE.DataTexture(data, bands.length, 1, THREE.RGBAFormat);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
    ramps.set(key, t);
  }
  return t;
}

/** Global look controls (sky/weather code updates these each frame). */
export const TOON = {
  rimColor: { value: new THREE.Color(0xfff1d6) },
  rimStrength: { value: 0.35 },
  shadowTint: { value: new THREE.Color(0x3a4a7a) }, // cool coloured shadows
  shadowTintAmt: { value: 0.28 },
};

export interface ToonOpts { map?: THREE.Texture | null; emissive?: THREE.ColorRepresentation; emissiveIntensity?: number; bands?: number[]; transparent?: boolean; opacity?: number; side?: THREE.Side; rim?: number; vertexColors?: boolean; alphaTest?: number; flatShading?: boolean }
const cache = new Map<string, THREE.MeshToonMaterial>();

/** Cel material. Cached by params when no map is given, so call freely. */
export function toonMat(color: THREE.ColorRepresentation = 0xffffff, o: ToonOpts = {}): THREE.MeshToonMaterial {
  const key = !o.map ? `${new THREE.Color(color).getHexString()}|${JSON.stringify(o)}` : '';
  if (key && cache.has(key)) return cache.get(key)!;
  const m = new THREE.MeshToonMaterial({
    color, map: o.map ?? null, gradientMap: gradientMap(o.bands), transparent: !!o.transparent, opacity: o.opacity ?? 1,
    side: o.side ?? THREE.FrontSide, vertexColors: !!o.vertexColors, alphaTest: o.alphaTest ?? 0,
  });
  if (o.emissive != null) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.emissiveIntensity ?? 1; }
  const rim = o.rim ?? 1;
  m.onBeforeCompile = (sh) => applyToonShading(sh, rim);
  m.customProgramCacheKey = () => 'toon-rim-' + rim;
  if (key) cache.set(key, m);
  return m;
}

/** The shared cel look (cool shadow tint + stepped rim) as a shader patch. Call it from the onBeforeCompile of any
 *  custom material built on MeshToonMaterial so it matches toonMat() exactly (gfx/props worldMat, terrain, sails). */
export function applyToonShading(sh: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }, rim = 1) {
  sh.uniforms.uRimColor = TOON.rimColor; sh.uniforms.uRimStrength = TOON.rimStrength;
  sh.uniforms.uShadowTint = TOON.shadowTint; sh.uniforms.uShadowTintAmt = TOON.shadowTintAmt;
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor; uniform float uRimStrength; uniform vec3 uShadowTint; uniform float uShadowTintAmt;')
    .replace('#include <opaque_fragment>', `
      {
        float lum = dot(outgoingLight, vec3(0.299,0.587,0.114));
        float base = max(1e-3, dot(diffuseColor.rgb, vec3(0.299,0.587,0.114)));
        float shade = clamp(lum / base, 0.0, 1.0);
        outgoingLight = mix(outgoingLight, outgoingLight * mix(vec3(1.0), uShadowTint * 2.2, uShadowTintAmt), 1.0 - smoothstep(0.35, 0.75, shade));
        float rimF = pow(1.0 - clamp(dot(normalize(vViewPosition) * -1.0, normal), 0.0, 1.0), 3.0);
        rimF = step(0.55, rimF) * ${rim.toFixed(2)};
        outgoingLight += uRimColor * rimF * uRimStrength * diffuseColor.rgb;
      }
      #include <opaque_fragment>`);
}

/** Shared wind for everything that sways (palms, grass, sails, flags, laundry, banners). Sky/weather code sets
 *  dir (unit XZ, blowing toward) and strength (0 calm .. 1 storm); time advances with windTick(dt) (gfx/props
 *  registers it on the engine loop automatically the first time a swaying material is built). */
export const WIND = {
  time: { value: 0 },
  dir: { value: new THREE.Vector2(0.8, 0.6).normalize() },
  strength: { value: 0.45 },
  gust: { value: 0 },
};
let _gustT = 0;
export function windTick(dt: number) {
  WIND.time.value += dt;
  _gustT += dt;
  // slow rolling gusts layered on the base strength (0..1)
  WIND.gust.value = Math.max(0, Math.sin(_gustT * 0.37) * 0.6 + Math.sin(_gustT * 1.13 + 1.7) * 0.4) * 0.5;
}

const outlineMats = new Map<string, THREE.ShaderMaterial>();
/** Ink outline material (inverted hull pushed along normals in clip space so width is stable on screen). */
export function outlineMat(color: THREE.ColorRepresentation = 0x1a1210, width = 0.018) {
  const key = new THREE.Color(color).getHexString() + width;
  let m = outlineMats.get(key);
  if (!m) {
    m = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uWidth: { value: width } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <skinning_pars_vertex>
        uniform float uWidth;
        void main(){
          #include <skinbase_vertex>
          #include <begin_vertex>
          #include <beginnormal_vertex>
          #include <skinnormal_vertex>
          #include <skinning_vertex>
          vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
          vec3 n = normalize(normalMatrix * objectNormal);
          vec4 clip = projectionMatrix * mv;
          vec2 off = normalize((projectionMatrix * vec4(n, 0.0)).xy);
          clip.xy += off * uWidth * clip.w * 0.5;
          gl_Position = clip;
        }`,
      fragmentShader: /* glsl */ `uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 1.0); }`,
      side: THREE.BackSide,
    });
    outlineMats.set(key, m);
  }
  return m;
}
/** Add ink outlines to every mesh under obj (skips userData.noInk). Works with SkinnedMesh. */
export function addOutline(obj: THREE.Object3D, color: THREE.ColorRepresentation = 0x1a1210, width = 0.012) {
  const meshes: THREE.Mesh[] = [];
  obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.userData.noInk && !m.userData.isOutline) meshes.push(m); });
  for (const m of meshes) {
    const mat = outlineMat(color, width);
    let o: THREE.Mesh;
    if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = m as THREE.SkinnedMesh;
      const s = new THREE.SkinnedMesh(sm.geometry, mat); s.bind(sm.skeleton, sm.bindMatrix); o = s;
    } else o = new THREE.Mesh(m.geometry, mat);
    o.userData.isOutline = true; o.castShadow = false; o.receiveShadow = false; o.renderOrder = m.renderOrder;
    m.add(o);
  }
  return obj;
}
/** Convert any loaded model (GLB) to toon materials, keeping maps/colors. */
export function toonify(obj: THREE.Object3D, o: { shadows?: boolean; nearest?: boolean } = {}) {
  obj.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || m.userData.isOutline) return;
    const src = m.material as THREE.MeshStandardMaterial;
    if (src && !(src as any).isMeshToonMaterial && !(src as any).isShaderMaterial) {
      if (src.map && o.nearest) { src.map.magFilter = THREE.NearestFilter; src.map.needsUpdate = true; }
      m.material = toonMat(src.color ?? 0xffffff, { map: src.map ?? null, transparent: src.transparent, opacity: src.opacity, alphaTest: src.alphaTest, emissive: src.emissiveMap ? undefined : (src.emissive && src.emissive.getHex() ? src.emissive : undefined) });
    }
    if (o.shadows !== false) { m.castShadow = true; m.receiveShadow = true; }
  });
  return obj;
}
