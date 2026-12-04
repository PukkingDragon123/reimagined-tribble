// The ancient forest round the Ledgerstone: lofted giant trunks with buttress flares and root arms (Poly Haven
// jolcham_oak_bark_01, moss blended onto up-facing bark), a wet leaf-litter floor with moss drifts (forest_leaves_02 +
// mossy_rock, 2k), rain-rippled puddles, and instanced ground cover: Lerfolese grass clumps + fern_02 (Poly Haven,
// CC0) and the shared world models (ferns, mossy rocks, roots, stumps, fallen trunks, bushes, olive-tree canopies).
//
//   const forest = await buildForest({ seed: 7, trunks: [...], clear: [[0, 0, 13]] });  scene.add(forest.group);
//   forest.update(dt);  forest.dispose();
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { instanceModel, type ModelName } from '../../gfx/models';
import { foliage, foliageDepth } from '../../gfx/props/foliage';
import { Rng, valueNoise, TAU, clamp } from '../../core/util';
import { celGrass, GRASS_PAL } from '../../gfx/style';

const BASE = (import.meta.env?.BASE_URL ?? '/');
const texCache = new Map<string, THREE.Texture>();
/** a repeating texture (one Texture per path + repeat; the browser cache shares the download) */
export function forestTex(path: string, srgb: boolean, rx = 1, ry = rx): THREE.Texture {
  const key = `${path}|${rx}|${ry}`;
  let t = texCache.get(key);
  if (!t) {
    t = new THREE.TextureLoader().load(BASE + path);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texCache.set(key, t);
  }
  return t;
}

// ------------------------------------------------------------------------------------------------ wet + moss shading
/** shared rain wetness: 0 dry .. 1 soaked (darker albedo, glossier) */
export const WET = { value: 0.6 };
const MOSS_GLSL_V = /* glsl */`attribute float aMoss; varying float vMoss; varying vec3 vMossW;`;
const MOSS_GLSL_F = /* glsl */`uniform sampler2D uMossMap; uniform float uWet, uMossScale; uniform vec3 uMossTint; varying float vMoss; varying vec3 vMossW;
float mh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float mnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mh(i), mh(i + vec2(1.0, 0.0)), f.x), mix(mh(i + vec2(0.0, 1.0)), mh(i + vec2(1.0, 1.0)), f.x), f.y); }`;
/** bark / ground: moss (triplanar-ish top projection of the moss photo) where aMoss says, darkened + glossier when wet */
function mossWet(m: THREE.MeshStandardMaterial, moss: THREE.Texture, o: { scale: number; tint: THREE.Color; attr: boolean }) {
  const U = { uMossMap: { value: moss }, uWet: WET, uMossScale: { value: o.scale }, uMossTint: { value: o.tint } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + (o.attr ? MOSS_GLSL_V : 'varying float vMoss; varying vec3 vMossW;'))
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n vMossW = (modelMatrix * vec4(transformed, 1.0)).xyz; ${o.attr ? 'vMoss = aMoss;' : 'vMoss = 0.0;'}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + MOSS_GLSL_F)
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        float mk = vMoss;
        ${o.attr ? '' : 'mk = smoothstep(0.58, 0.78, mnoise(vMossW.xz * 0.09) * 0.65 + mnoise(vMossW.xz * 0.37 + 11.0) * 0.35);'}
        vec3 mossC = texture2D(uMossMap, vMossW.xz * uMossScale + vMossW.y * 0.07).rgb * uMossTint;
        diffuseColor.rgb = mix(diffuseColor.rgb, mossC, clamp(mk, 0.0, 1.0));
        diffuseColor.rgb *= mix(1.0, 0.62, uWet);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.45, uWet);');
  };
  m.customProgramCacheKey = () => 'menuMossWet' + (o.attr ? 'A' : 'G');
  return m;
}

let barkMat: THREE.MeshStandardMaterial | null = null;
export function barkMaterial() {
  if (barkMat) return barkMat;
  const arm = forestTex('models/menu/tex/mossbark_arm.jpg', false);
  barkMat = new THREE.MeshStandardMaterial({
    map: forestTex('models/menu/tex/mossbark_diff.jpg', true), normalMap: forestTex('models/menu/tex/mossbark_nor.jpg', false),
    normalScale: new THREE.Vector2(1.6, 1.6), roughnessMap: arm, aoMap: arm, aoMapIntensity: 1, metalness: 0, color: 0xd8d2c8,
  });
  mossWet(barkMat, forestTex('models/terrain/mossy_rock_diff.jpg', true), { scale: 0.42, tint: new THREE.Color(0.9, 1.0, 0.72), attr: true });
  return barkMat;
}

// ------------------------------------------------------------------------------------------------ trunks
export interface TrunkSpec {
  x: number; z: number; r: number; h: number; seed: number;
  /** lean (m per m) and its bearing */
  lean?: number; leanDir?: number;
  /** buttress lobes, root arms */
  lobes?: number; roots?: number;
  /** mesh resolution */
  radial?: number; rings?: number;
  /** stub branches near the top of frame */
  branches?: number;
}
const TILE_W = 1.7, TILE_H = 3.4;

interface Loft { pos: number[]; uv: number[]; moss: number[]; idx: number[] }
const newLoft = (): Loft => ({ pos: [], uv: [], moss: [], idx: [] });
function grid(L: Loft, rows: number, cols: number) {
  const base = L.pos.length / 3 - (rows + 1) * (cols + 1);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = base + j * (cols + 1) + i, b = a + cols + 1;
    L.idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
}
function toGeo(L: Loft): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(L.pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(L.uv, 2));
  g.setAttribute('aMoss', new THREE.Float32BufferAttribute(L.moss, 1));
  g.setIndex(L.idx);
  g.computeVertexNormals();
  return g;
}
/** after normals: moss where the bark faces up, low near the ground, in noisy drifts */
function paintMoss(g: THREE.BufferGeometry, seed: number) {
  const p = g.attributes.position, n = g.attributes.normal, m = g.attributes.aMoss as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), up = n.getY(i);
    const drift = valueNoise(p.getX(i) * 0.6 + seed, p.getZ(i) * 0.6 + y * 0.25, 9);
    const k = clamp((up - 0.12) * 2.2) * 0.85 + clamp((1.4 - y) / 1.4) * 0.55 + (drift - 0.55) * 0.9;
    m.setX(i, clamp(k * clamp(1.6 - y / 14), 0, 0.92));
  }
  m.needsUpdate = true;
}
/** fix the shading seam where the loft wraps round (first and last column share a position) */
function weldSeam(g: THREE.BufferGeometry, rows: number, cols: number, start = 0) {
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let j = 0; j <= rows; j++) {
    const a = start + j * (cols + 1), b = a + cols;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
}

/** A lofted root arm / branch along a curve: radius r0 -> r1, gnarled, bark uv along its length. */
function limb(pts: THREE.Vector3[], r0: number, r1: number, seed: number, radial = 9, segs = 18): THREE.BufferGeometry {
  const L = newLoft();
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const frames = curve.computeFrenetFrames(segs, false);
  let len = 0; const lens = [0];
  for (let j = 1; j <= segs; j++) { len += curve.getPointAt(j / segs).distanceTo(curve.getPointAt((j - 1) / segs)); lens.push(len); }
  const U = Math.max(1, Math.round(TAU * r0 / TILE_W));
  for (let j = 0; j <= segs; j++) {
    const t = j / segs, c = curve.getPointAt(t), N = frames.normals[j], B = frames.binormals[j];
    const r = THREE.MathUtils.lerp(r0, r1, Math.pow(t, 0.8)) * (1 + (valueNoise(t * 6 + seed, seed) - 0.5) * 0.3);
    for (let i = 0; i <= radial; i++) {
      const a = (i / radial) * TAU;
      const rr = r * (1 + 0.08 * Math.sin(a * 5 + t * 9 + seed) + (valueNoise(a * 1.7 + seed, t * 8) - 0.5) * 0.22) * (1 - 0.25 * Math.max(0, -Math.sin(a)));
      const x = c.x + (N.x * Math.cos(a) + B.x * Math.sin(a)) * rr, y = c.y + (N.y * Math.cos(a) + B.y * Math.sin(a)) * rr, z = c.z + (N.z * Math.cos(a) + B.z * Math.sin(a)) * rr;
      L.pos.push(x, y, z); L.uv.push((i / radial) * U, lens[j] / TILE_H); L.moss.push(0);
    }
  }
  grid(L, segs, radial);
  const g = toGeo(L); weldSeam(g, segs, radial);
  return g;
}

/** A giant trunk: tapering, leaning, buttress-flared base sinking into the litter, root arms snaking out, stubs. */
export function trunkGeometry(s: TrunkSpec): THREE.BufferGeometry {
  const R = new Rng(s.seed * 7919 + 1);
  const radial = s.radial ?? 40, rings = s.rings ?? 44;
  const lobes: { a: number; k: number; w: number }[] = [];
  const nl = s.lobes ?? 5;
  for (let i = 0; i < nl; i++) lobes.push({ a: (i / nl) * TAU + R.range(-0.45, 0.45), k: R.range(0.45, 1.25), w: R.range(4, 10) });
  const lean = s.lean ?? R.range(0, 0.05), ld = s.leanDir ?? R.range(0, TAU);
  const L = newLoft();
  const U = Math.max(1, Math.round(TAU * s.r / TILE_W));
  const y0 = -0.8;
  const spine = (y: number) => {
    const k = Math.min(1, Math.max(0, y) / 6);
    return [Math.cos(ld) * lean * y + Math.sin(y * 0.11 + s.seed) * 0.3 * k, Math.sin(ld) * lean * y + Math.cos(y * 0.09 + s.seed * 2) * 0.3 * k];
  };
  const radiusAt = (a: number, y: number) => {
    const yy = Math.max(0, y);
    const taper = 1 - 0.32 * Math.min(1, yy / s.h);
    const flare = 1 + 0.55 * Math.exp(-yy / (s.r * 1.1));
    let lobe = 0;
    for (const Lb of lobes) { const c = Math.max(0, Math.cos(a - Lb.a)); lobe += Lb.k * Math.pow(c, Lb.w) * Math.exp(-yy / (s.r * 0.85 * Lb.k)); }
    const ridge = 0.03 * Math.sin(a * 13 + Math.sin(y * 0.5 + a * 3) * 1.5) + 0.018 * Math.sin(a * 31 + y * 0.8);
    const bump = (valueNoise(a * 2.2 + s.seed, y * 0.35, 3) - 0.5) * 0.18;
    return s.r * taper * flare * (1 + lobe * 1.05 + ridge + bump);
  };
  for (let j = 0; j <= rings; j++) {
    const t = j / rings, y = y0 + (s.h - y0) * Math.pow(t, 1.55);
    const [cx, cz] = spine(y);
    for (let i = 0; i <= radial; i++) {
      const a = (i / radial) * TAU, rr = radiusAt(a, y);
      L.pos.push(s.x + cx + Math.cos(a) * rr, y, s.z + cz + Math.sin(a) * rr);
      L.uv.push((i / radial) * U + (s.seed % 1), y / TILE_H); L.moss.push(0);
    }
  }
  grid(L, rings, radial);
  const parts: THREE.BufferGeometry[] = [];
  const body = toGeo(L); weldSeam(body, rings, radial); parts.push(body);
  // root arms from between the buttresses, arching out and diving into the ground
  const nr = s.roots ?? 4;
  for (let k = 0; k < nr; k++) {
    const a = lobes[k % lobes.length].a + R.range(-0.25, 0.25) + (k >= lobes.length ? Math.PI / lobes.length : 0);
    const r0 = radiusAt(a, 0.5) * 0.92, reach = s.r * R.range(2.2, 4.2);
    const dx = Math.cos(a), dz = Math.sin(a), side = R.range(-0.5, 0.5);
    const pts: THREE.Vector3[] = [];
    for (let q = 0; q <= 5; q++) {
      const t = q / 5, d = r0 * 0.75 + reach * t;
      const y = 0.9 * s.r * 0.55 * (1 - t) * (1 - t) + Math.sin(t * Math.PI) * 0.25 * s.r - t * t * 0.6;
      pts.push(new THREE.Vector3(s.x + dx * d - dz * side * t * reach * 0.4, y, s.z + dz * d + dx * side * t * reach * 0.4));
    }
    parts.push(limb(pts, s.r * R.range(0.28, 0.42), s.r * 0.05, s.seed + k * 3.1, 10, 16));
  }
  // broken branch stubs high up (they catch the rim light)
  for (let k = 0; k < (s.branches ?? 2); k++) {
    const y = s.h * R.range(0.45, 0.85), a = R.range(0, TAU), [cx, cz] = spine(y), r0 = radiusAt(a, y) * 0.9;
    const dx = Math.cos(a), dz = Math.sin(a), l = s.r * R.range(1.2, 3);
    const pts = [new THREE.Vector3(s.x + cx + dx * r0 * 0.6, y, s.z + cz + dz * r0 * 0.6), new THREE.Vector3(s.x + cx + dx * (r0 + l * 0.5), y + l * 0.35, s.z + cz + dz * (r0 + l * 0.5)), new THREE.Vector3(s.x + cx + dx * (r0 + l), y + l * 0.85, s.z + cz + dz * (r0 + l))];
    parts.push(limb(pts, s.r * R.range(0.22, 0.34), s.r * 0.12, s.seed + 50 + k, 8, 8));
  }
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  paintMoss(g, s.seed);
  return g;
}

// ------------------------------------------------------------------------------------------------ plants (Lerfolese GLBs)
interface PlantSet { variants: { geo: THREE.BufferGeometry; h: number }[]; mat: THREE.MeshStandardMaterial; depth: THREE.Material }
const plantSets = new Map<string, Promise<PlantSet | null>>();
const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
function loadPlants(file: string): Promise<PlantSet | null> {
  let p = plantSets.get(file);
  if (!p) {
    p = gltf.loadAsync(BASE + file).then((g) => {
      g.scene.updateMatrixWorld(true);
      const variants: PlantSet['variants'] = []; let mat: THREE.MeshStandardMaterial | null = null;
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return;
        const geo = m.geometry.clone(); geo.applyMatrix4(m.matrixWorld);
        geo.computeBoundingBox(); const b = geo.boundingBox!;
        geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
        variants.push({ geo, h: b.max.y - b.min.y });
        mat ??= m.material as THREE.MeshStandardMaterial;
      });
      if (!mat) return null;
      const m0 = mat as THREE.MeshStandardMaterial;
      if (m0.map) { m0.map.anisotropy = 8; }
      m0.alphaTest = 0.5; m0.transparent = false;
      const hmax = Math.max(...variants.map((v) => v.h));
      foliage(m0, { h: hmax, sway: 0.7, trans: 0.6 });
      return { variants, mat: m0, depth: foliageDepth(m0.map, 0.5, hmax, 0.7) };
    }).catch((e) => { console.warn('[menu] plants', file, e); return null; });
    plantSets.set(file, p);
  }
  return p;
}
/** instance a plant set: placements [x, y, z, rotY, scale, variant] */
async function plantInstances(file: string, place: number[][], shadows: boolean): Promise<THREE.Group> {
  const g = new THREE.Group(); g.name = 'plants:' + file;
  const set = await loadPlants(file);
  if (!set) return g;
  const byVar = new Map<number, THREE.Matrix4[]>();
  const q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (const [x, y, z, ry, sc, v] of place) {
    const vi = Math.floor(v) % set.variants.length;
    e.set((Math.random() - 0.5) * 0.12, ry, (Math.random() - 0.5) * 0.12); q.setFromEuler(e);
    const list = byVar.get(vi) ?? []; list.push(new THREE.Matrix4().compose(p.set(x, y, z), q, s.setScalar(sc))); byVar.set(vi, list);
  }
  for (const [vi, mats] of byVar) {
    const im = new THREE.InstancedMesh(set.variants[vi].geo, set.mat, mats.length);
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
    im.castShadow = shadows; im.receiveShadow = true; im.customDepthMaterial = set.depth;
    g.add(im);
  }
  return g;
}

// ------------------------------------------------------------------------------------------------ ground + puddles
const RIPPLE_F = /* glsl */`
uniform float uRipT, uRain;
float rh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 ripples(vec2 p, float t) {
  vec2 acc = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (2.6 + float(k) * 1.9) + float(k) * 7.3;
    vec2 cell = floor(q), f = fract(q);
    for (int dx = -1; dx <= 1; dx++) for (int dy = -1; dy <= 1; dy++) {
      vec2 c = cell + vec2(float(dx), float(dy));
      float h = rh(c), ph = fract(t * (0.8 + h * 0.5) + h);
      vec2 o = vec2(rh(c + 3.1), rh(c + 7.7));
      vec2 d = f - vec2(float(dx), float(dy)) - o;
      float r = length(d), ring = ph * 0.75;
      float w = sin(clamp((r - ring) * 34.0, -3.1416, 3.1416)) * (1.0 - ph) * (1.0 - ph) * step(abs(r - ring), 0.092);
      acc += (d / max(r, 1e-3)) * w;
    }
  }
  return acc;
}`;
function puddleMaterial(): THREE.MeshPhysicalMaterial {
  const U = { uRipT: { value: 0 }, uRain: { value: 1 } };
  const m = new THREE.MeshPhysicalMaterial({ color: 0x0d0f10, roughness: 0.035, metalness: 0, ior: 1.33, specularIntensity: 1, envMapIntensity: 1.2, transparent: true, opacity: 0.92 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n varying vec3 vPW; varying vec2 vPUv2;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vPW = (modelMatrix * vec4(transformed, 1.0)).xyz; vPUv2 = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying vec3 vPW; varying vec2 vPUv2;' + RIPPLE_F)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 rp = ripples(vPW.xz * 1.3, uRipT) * 0.55 * uRain;
        normal = normalize(normal + (viewMatrix * vec4(rp.x, 0.0, rp.y, 0.0)).xyz);`)
      .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\n diffuseColor.a *= smoothstep(0.0, 0.25, 1.0 - length(vPUv2 - 0.5) * 2.0);');
  };
  m.customProgramCacheKey = () => 'menuPuddle';
  m.userData.U = U;
  return m;
}

// ------------------------------------------------------------------------------------------------ the forest
export interface ForestOpts {
  seed?: number;
  trunks: TrunkSpec[];
  /** keep clear of scatter: [x, z, r] circles */
  clear?: [number, number, number][];
  /** the camera's ground position + view bearing (rad, xz): scatter is densest in view */
  view?: { x: number; z: number; yaw: number };
  /** puddles: [x, z, r] */
  puddles?: [number, number, number][];
  /** whole trees grown giant (Poly Haven tree models, scaled): [x, z, scale, 0 = tall | 1 = wide] */
  giants?: [number, number, number, number][];
  /** a hollow in the floor: flat bottom (depth below 0) inside r0, rising to the rim at r1 */
  bowl?: { x: number; z: number; r0: number; r1: number; depth: number };
  shadows?: boolean;
}
export interface Forest {
  group: THREE.Group; trunks: THREE.Mesh[];
  /** floor height at (x, z) */
  groundY(x: number, z: number): number;
  update(dt: number): void; dispose(): void;
}

export async function buildForest(o: ForestOpts): Promise<Forest> {
  const R = new Rng((o.seed ?? 7) * 104729 + 3);
  const group = new THREE.Group(); group.name = 'menuForest';
  const disposables: { dispose(): void }[] = [];
  const clear = o.clear ?? [];
  const isClear = (x: number, z: number, pad = 0) => clear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + pad) || o.trunks.some((t) => Math.hypot(x - t.x, z - t.z) < t.r * 1.15 + pad);
  const view = o.view ?? { x: 0, z: 30, yaw: Math.PI };
  const bowl = o.bowl;
  const groundY = (x: number, z: number) => {
    const flat = Math.min(...clear.map(([cx, cz, r]) => clamp((Math.hypot(x - cx, z - cz) - r) / 10)), 1);
    let y = ((valueNoise(x * 0.06, z * 0.06, 4) - 0.5) * 1.6 + (valueNoise(x * 0.2, z * 0.2, 5) - 0.5) * 0.35) * flat - 0.05;
    if (bowl) { const k = clamp((Math.hypot(x - bowl.x, z - bowl.z) - bowl.r0) / (bowl.r1 - bowl.r0)); y -= bowl.depth * (1 - k * k * (3 - 2 * k)); }
    return y;
  };
  /** a random ground point in the view wedge: distance d0..d1, half-angle spread */
  const inView = (d0: number, d1: number, spread: number) => {
    const d = d0 + (d1 - d0) * Math.pow(R.next(), 0.8), a = view.yaw + (R.next() - 0.5) * 2 * spread;
    return [view.x + Math.sin(a) * d, view.z + Math.cos(a) * d];
  };

  // ---- trunks
  const bark = barkMaterial();
  const trunks: THREE.Mesh[] = [];
  for (const s of o.trunks) {
    const g = trunkGeometry(s); disposables.push(g);
    const m = new THREE.Mesh(g, bark); m.castShadow = o.shadows !== false; m.receiveShadow = true; m.name = 'trunk';
    // stand on the floor's lowest point under the trunk (the uphill side buries its flare)
    let low = groundY(s.x, s.z);
    for (let k = 0; k < 8; k++) low = Math.min(low, groundY(s.x + Math.cos(k * 0.785) * s.r * 0.9, s.z + Math.sin(k * 0.785) * s.r * 0.9));
    m.position.y = low;
    group.add(m); trunks.push(m);
  }

  // ---- floor: leaf litter with moss drifts, gently undulating, wet
  const gg = new THREE.PlaneGeometry(260, 260, 130, 130).rotateX(-Math.PI / 2);
  const gp = gg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < gp.count; i++) gp.setY(i, groundY(gp.getX(i), gp.getZ(i)));
  gg.computeVertexNormals();
  const garm = forestTex('models/terrain/forest_leaves_02_arm.jpg', false, 52);
  const groundMat = new THREE.MeshStandardMaterial({
    map: forestTex('models/terrain/forest_leaves_02_diff.jpg', true, 52), normalMap: forestTex('models/terrain/forest_leaves_02_nor.jpg', false, 52),
    roughnessMap: garm, aoMap: garm, color: 0xb0a898, normalScale: new THREE.Vector2(1.3, 1.3),
  });
  mossWet(groundMat, forestTex('models/terrain/mossy_rock_diff.jpg', true), { scale: 0.18, tint: new THREE.Color(0.52, 0.6, 0.42), attr: false });
  const ground = new THREE.Mesh(gg, groundMat); ground.receiveShadow = true; ground.name = 'forestFloor';
  group.add(ground); disposables.push(gg, groundMat);

  // ---- puddles (rain rings)
  const pm = puddleMaterial(); disposables.push(pm);
  for (const [x, z, r] of o.puddles ?? []) {
    const pg = new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2);
    const pp = pg.attributes.position as THREE.BufferAttribute;
    for (let i = 1; i < pp.count; i++) { const a = Math.atan2(pp.getZ(i), pp.getX(i)); const k = 1 + (valueNoise(a * 2 + x, z, 6) - 0.5) * 0.5; pp.setX(i, pp.getX(i) * k); pp.setZ(i, pp.getZ(i) * k * 0.7); }
    const me = new THREE.Mesh(pg, pm); me.position.set(x, groundY(x, z) + 0.04, z); me.rotation.y = R.range(0, TAU); me.receiveShadow = true; me.renderOrder = 2;
    me.userData.noStyle = true; me.userData.noInk = true; // water: keeps its reflections (style opt-out)
    group.add(me); disposables.push(pg);
  }

  // ---- ground cover
  const grass: number[][] = [], ferns: number[][] = [];
  for (let i = 0; i < 1500; i++) { // dense: no bare floor in view
    const [x, z] = i < 1100 ? inView(2.5, 46, 0.8) : inView(8, 90, 1.2);
    if (isClear(x, z, 0.4)) continue;
    const near = Math.min(...o.trunks.map((t) => Math.hypot(x - t.x, z - t.z) - t.r));
    // smaller close to the lens (a big clump right under the camera reads as a flat card)
    const dc = Math.hypot(x - view.x, z - view.z), closeK = clamp((dc - 4) / 6, 0.35, 1);
    grass.push([x, groundY(x, z) - 0.02, z, R.range(0, TAU), R.range(1.8, 3.4) * (near < 3 ? 1.25 : 1) * closeK, R.int(0, 16)]);
  }
  for (let i = 0; i < 340; i++) {
    // ferns gather round the trunks and roots
    const t = o.trunks[R.int(0, o.trunks.length - 1)];
    let x: number, z: number;
    if (R.chance(0.55)) { const a = R.range(0, TAU), d = t.r * R.range(1.3, 3.6); x = t.x + Math.cos(a) * d; z = t.z + Math.sin(a) * d; } else [x, z] = inView(4, 60, 0.9);
    if (isClear(x, z, 0.3)) continue;
    ferns.push([x, groundY(x, z) - 0.05, z, R.range(0, TAU), R.range(1.5, 2.7), R.int(0, 3)]);
  }
  const plantsP = Promise.all([plantInstances('models/menu/grass_clumps.glb', grass, false), plantInstances('models/menu/fern_02.glb', ferns, o.shadows !== false)]);
  // the shared painted grass (gfx/style celGrass): a dense, wind-combed carpet of tufts between the clumps and ferns
  const tufts: number[][] = [];
  for (let i = 0; i < 5200; i++) {
    const [x, z] = i < 2600 ? inView(4, 24, 0.85) : inView(14, 62, 1.0);
    if (isClear(x, z, 0.1)) continue;
    const dc = Math.hypot(x - view.x, z - view.z), closeK = clamp((dc - 4) / 5, 0.55, 1);
    tufts.push([x, groundY(x, z) - 0.03, z, R.range(0.26, 0.56) * closeK, R.chance(0.25) ? R.next() * 0.7 : 0, R.range(0.8, 1.4)]);
  }
  const yawF = view.yaw;
  const tuftG = celGrass(tufts, { pal: GRASS_PAL.forest, ground: '#4a4030', lodAt: view, lodNear: 16, fade: [40, 62], sheen: 0.24, seed: 5,
    sun: new THREE.Vector3(Math.sin(yawF), 0.3, Math.cos(yawF)), name: 'menuGrass' }); // the dusk sun is low behind the stone
  group.add(tuftG);
  disposables.push({ dispose: () => tuftG.traverse((m) => { const im = m as THREE.InstancedMesh; if (im.isInstancedMesh) { im.geometry.dispose(); (im.material as THREE.Material).dispose(); im.dispose(); } }) });

  // shared world models (decimated Poly Haven GLBs)
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
  const put = (list: Map<ModelName, { m: THREE.Matrix4[]; t: (THREE.ColorRepresentation | null)[] }>, name: ModelName, x: number, z: number, ry: number, s: number, tilt = 0, tint: THREE.ColorRepresentation | null = null, dy = 0) => {
    e.set(tilt * (R.next() - 0.5), ry, tilt * (R.next() - 0.5)); q.setFromEuler(e);
    const k = list.get(name) ?? { m: [], t: [] }; k.m.push(M.compose(pv.set(x, groundY(x, z) + dy, z), q, sv.setScalar(s)).clone()); k.t.push(tint); list.set(name, k);
  };
  const L = new Map<ModelName, { m: THREE.Matrix4[]; t: (THREE.ColorRepresentation | null)[] }>();
  const FERNS: ModelName[] = ['fern_a', 'fern_b', 'fern_c', 'fern_d'];
  for (let i = 0; i < 240; i++) { const [x, z] = inView(2.5, 40, 0.85); if (!isClear(x, z, 0.3)) put(L, FERNS[i % 4], x, z, R.range(0, TAU), R.range(2.4, 4.2), 0.15, '#9fae86'); }
  // root arms snaking over the floor in view
  for (let i = 0; i < 16; i++) { const [x, z] = inView(4, 34, 0.9); if (!isClear(x, z, 0.8)) put(L, 'roots', x, z, R.range(0, TAU), R.range(0.8, 1.5), 0.05, '#8f8676', -0.25); }
  const ROCKS: ModelName[] = ['rock_a', 'rock_b', 'rock_c', 'rock_d', 'rock_e', 'rock_f'];
  for (let i = 0; i < 26; i++) { const [x, z] = inView(5, 70, 0.95); if (!isClear(x, z, 1)) put(L, ROCKS[i % 6], x, z, R.range(0, TAU), R.range(0.35, 1.3), 0.3, '#8c9a80', -0.15); }
  // rocks tumbled against the stone's foot
  for (let i = 0; i < 9; i++) { const a = R.range(0, TAU), d = R.range(9.5, 12.5); put(L, ROCKS[i % 6], Math.cos(a) * d, Math.sin(a) * d, R.range(0, TAU), R.range(0.5, 1.2), 0.4, '#7f8a76', -0.2); }
  for (const t of o.trunks.slice(1)) if (R.chance(0.6)) { const a = R.range(0, TAU); put(L, 'roots', t.x + Math.cos(a) * t.r * 1.6, t.z + Math.sin(a) * t.r * 1.6, a, R.range(1.1, 1.8), 0, '#9a9080', -0.2); }
  for (let i = 0; i < 5; i++) { const [x, z] = inView(10, 55, 0.8); if (!isClear(x, z, 2)) put(L, i % 2 ? 'driftwood_b' : 'stump', x, z, R.range(0, TAU), R.range(1.2, 2.2), 0.1, '#857a6c', -0.1); }
  const BUSH: ModelName[] = ['bush_a', 'bush_b', 'bush_c', 'bush_d'];
  for (let i = 0; i < 46; i++) { const [x, z] = inView(14, 85, 1.1); if (!isClear(x, z, 1.5)) put(L, BUSH[i % 4], x, z, R.range(0, TAU), R.range(1.2, 2.4), 0.1, '#7e9070'); }
  // canopy: olive trees grown huge and dark at the clearing's rim (silhouettes in the mist)
  for (let i = 0; i < 34; i++) {
    const [x, z] = inView(26, 120, 1.25);
    if (isClear(x, z, 6)) continue;
    put(L, i % 3 ? 'tree_wide' : 'tree_tall', x, z, R.range(0, TAU), R.range(2.6, 4.2), 0.08, '#4f5a46');
  }
  for (const [x, z, sc, kind] of o.giants ?? []) put(L, kind ? 'tree_wide_far' : 'tree_tall_far', x, z, R.range(0, TAU), sc, 0.04, '#3e4838', -0.4);
  for (const [name, k] of L) group.add(instanceModel(name, k.m, { shadows: o.shadows !== false && !name.startsWith('bush') && !name.startsWith('fern'), tints: k.t }));

  const [gr, fe] = await plantsP;
  group.add(gr, fe);

  let t = 0;
  return {
    group, trunks, groundY,
    update(dt) { t += dt; pm.userData.U.uRipT.value = t; },
    dispose() {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
