// Realistic flora. Palms are code-authored: a swept, ring-segmented trunk in Poly Haven "palm_bark" PBR and V-folded
// frond cards cut from ambientCG CC0 photo leaflets (tools/world/flora_tex.py composes public/models/flora/*). Grass
// is instanced photo tuft cards. Every leaf material (palm fronds, grass, Poly Haven shrub / fern / tree GLBs via
// models.ts) shares one foliage patch: wind lean + flutter (WIND uniforms), sun translucency, two-sided lighting.
// Instancing: floraInstances() splits placements into 32 m cells, each a THREE.LOD (near mesh / far mesh / nothing).
import * as THREE from 'three';
import { WIND } from '../toon';
import { hookWind } from './worldmat';

export const FLORA_KINDS = ['palm_0', 'palm_1', 'palm_2', 'palm_3', 'grass_0', 'grass_1'] as const;
export type FloraKind = (typeof FLORA_KINDS)[number];
export const isFlora = (n: string): n is FloraKind => (FLORA_KINDS as readonly string[]).includes(n);
export interface FloraPlacement { kind: FloraKind; m: THREE.Matrix4; tint?: string }

// ---------------------------------------------------------------- textures + materials
const TEX = new Map<string, THREE.Texture>();
function ftex(file: string, srgb: boolean, rep = false) {
  let t = TEX.get(file);
  if (!t) {
    t = new THREE.TextureLoader().load(import.meta.env.BASE_URL + 'models/flora/' + file);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    TEX.set(file, t);
  }
  return t;
}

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
export function foliage<T extends THREE.MeshStandardMaterial>(mat: T, o: { h?: number; sway?: number; trans?: number } = {}): T {
  hookWind();
  const U = { uFolH: { value: o.h ?? 1 }, uFolSway: { value: o.sway ?? 1 }, uFolTrans: { value: o.trans ?? 0.55 } };
  mat.side = THREE.DoubleSide; mat.shadowSide = THREE.DoubleSide;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, U, { uTime: WIND.time, uWindDir: WIND.dir, uWindStr: WIND.strength, uGust: WIND.gust });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + FOLIAGE_VS).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = folWind(transformed);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFolTrans;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + FOLIAGE_FS);
  };
  mat.customProgramCacheKey = () => 'foliage';
  mat.userData.foliage = U;
  return mat;
}
/** depth material for swaying alpha-cut leaves in the shadow map */
function foliageDepth(map: THREE.Texture, alphaTest: number, h: number) {
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest });
  const U = { uFolH: { value: h }, uFolSway: { value: 1 } };
  d.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uTime: WIND.time, uWindDir: WIND.dir, uWindStr: WIND.strength, uGust: WIND.gust });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + FOLIAGE_VS).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = folWind(transformed);');
  };
  d.customProgramCacheKey = () => 'foliage-depth';
  return d;
}
let _mats: { bark: THREE.MeshStandardMaterial; frond: THREE.MeshStandardMaterial; frondDepth: THREE.MeshDepthMaterial; grass: THREE.MeshStandardMaterial; grassDepth: THREE.MeshDepthMaterial } | null = null;
function mats() {
  if (_mats) return _mats;
  const bark = new THREE.MeshStandardMaterial({ map: ftex('palm_bark_diff.jpg', true, true), normalMap: ftex('palm_bark_nor.jpg', false, true), roughnessMap: ftex('palm_bark_arm.jpg', false, true), aoMap: ftex('palm_bark_arm.jpg', false, true), vertexColors: true });
  bark.normalScale.set(1.2, -1.2); foliage(bark, { trans: 0 }); bark.side = THREE.FrontSide; bark.shadowSide = THREE.FrontSide;
  const frond = foliage(new THREE.MeshStandardMaterial({ map: ftex('frond.png', true), normalMap: ftex('frond_n.jpg', false), alphaTest: 0.42, roughness: 0.62, vertexColors: true }), { trans: 0.65 });
  const grass = foliage(new THREE.MeshStandardMaterial({ map: ftex('grass.png', true), normalMap: ftex('grass_n.jpg', false), alphaTest: 0.38, roughness: 0.75 }), { trans: 0.5 });
  grass.onBeforeCompile = ((prev) => (sh: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => { // tufts shrink away past 45-70 m (cheap LOD, no popping)
    prev.call(grass, sh, r);
    sh.vertexShader = sh.vertexShader.replace('transformed = folWind(transformed);', `transformed = folWind(transformed);
      { vec4 wp = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          wp = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif
        float fd = distance(wp.xyz, cameraPosition); transformed *= 1.0 - smoothstep(45.0, 70.0, fd); }`);
  })(grass.onBeforeCompile);
  grass.customProgramCacheKey = () => 'foliage-grass';
  _mats = { bark, frond, frondDepth: foliageDepth(frond.map!, 0.42, 1), grass, grassDepth: foliageDepth(grass.map!, 0.38, 1) };
  return _mats;
}

// ---------------------------------------------------------------- geometry
class G { // positions, normals (computed), uv, color, sway; groups by material index
  p: number[] = []; uv: number[] = []; c: number[] = []; s: number[] = []; idx: number[][] = [[], []];
  v(x: number, y: number, z: number, u: number, w: number, sw: number, col: THREE.Color) { this.p.push(x, y, z); this.uv.push(u, w); this.c.push(col.r, col.g, col.b); this.s.push(sw); return this.p.length / 3 - 1; }
  build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.s, 1));
    const all = [...this.idx[0], ...this.idx[1]]; g.setIndex(all); g.addGroup(0, this.idx[0].length, 0); g.addGroup(this.idx[0].length, this.idx[1].length, 1);
    g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
}
const rngOf = (seed: number) => { let s = seed * 9301 + 49297; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
/** coconut palm: H trunk height, lean (m of top offset per m), n fronds; lod 0 near (~3k tris) / 1 far (~450 tris) */
function palmGeometry(seed: number, lod: 0 | 1) {
  const R = rngOf(seed + 3); const H = 6 + R() * 3.2, lean = 0.12 + R() * 0.2, n = lod ? 11 : 15 + Math.floor(R() * 4);
  const geo = new G(); const white = new THREE.Color(1, 1, 1), col = new THREE.Color();
  const P = (t: number) => new THREE.Vector3(lean * H * Math.pow(t, 1.7) + Math.sin(t * 5 + seed) * 0.05, H * t, Math.sin(t * 3.3 + seed * 2) * 0.06 * t);
  // trunk: swept rings; radius flares at the foot, bulges at every leaf-scar ring (0.3 m)
  const rows = lod ? 12 : Math.round(H / 0.1), rad = lod ? 7 : 12, r0 = 0.2;
  const ring = (y: number) => { const f = (y / 0.3) % 1; return 1 + 0.05 * Math.exp(-Math.pow((f - 0.15) / 0.12, 2)) - 0.02; };
  const base = geo.p.length / 3; const tan = new THREE.Vector3(), nx = new THREE.Vector3(), nz = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, c = P(t); tan.copy(P(Math.min(1, t + 0.01))).sub(P(Math.max(0, t - 0.01))).normalize();
    nx.crossVectors(up, tan).normalize(); if (nx.lengthSq() < 0.5) nx.set(1, 0, 0); nx.set(1, 0, 0).sub(tan.clone().multiplyScalar(tan.x)).normalize(); nz.crossVectors(tan, nx).normalize();
    const r = r0 * (1 - 0.38 * t) * (1 + 0.65 * Math.exp(-c.y / 0.35)) * (lod ? 1 : ring(c.y)); const sw = Math.pow(t, 2) * 0.35;
    col.setRGB(0.82 + 0.18 * t, 0.8 + 0.2 * t, 0.78 + 0.22 * t);
    for (let j = 0; j <= rad; j++) { const a = (j / rad) * Math.PI * 2; const x = Math.cos(a), z = Math.sin(a); geo.v(c.x + (nx.x * x + nz.x * z) * r, c.y + (nx.y * x + nz.y * z) * r - (i === 0 ? 0.3 : 0), c.z + (nx.z * x + nz.z * z) * r, j / rad, c.y / 1.4, sw, col); }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < rad; j++) { const a = base + i * (rad + 1) + j, b = a + rad + 1; geo.idx[0].push(a, b, a + 1, a + 1, b, b + 1); }
  const top = P(1);
  // crown shaft: a short swollen boot of frond bases
  if (!lod) { const cb = geo.p.length / 3; const prof = [[0.12, -0.35], [0.2, -0.1], [0.24, 0.15], [0.17, 0.4], [0.06, 0.55]];
    prof.forEach(([r, y], i) => { for (let j = 0; j <= 9; j++) { const a = (j / 9) * Math.PI * 2; geo.v(top.x + Math.cos(a) * r, top.y + y, top.z + Math.sin(a) * r, j / 9, 0.6 + i * 0.12, 0.35, col.setRGB(0.62, 0.55, 0.42)); } });
    for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < 9; j++) { const a = cb + i * 10 + j, b = a + 10; geo.idx[0].push(a, b, a + 1, a + 1, b, b + 1); }
    // coconuts: lathed husks in a cluster under the crown
    for (let k = 0; k < 5; k++) { const a0 = (k / 5) * Math.PI * 2 + R(); const cx = top.x + Math.cos(a0) * 0.2, cz = top.z + Math.sin(a0) * 0.2, cy = top.y - 0.2 - R() * 0.12;
      const hc = k % 2 ? col.setRGB(0.42, 0.5, 0.2).clone() : col.setRGB(0.5, 0.36, 0.2).clone(); const b0 = geo.p.length / 3; const pr = [[0.0, -0.13], [0.09, -0.09], [0.12, 0.0], [0.1, 0.08], [0.0, 0.13]];
      pr.forEach(([r, y]) => { for (let j = 0; j <= 7; j++) { const a = (j / 7) * Math.PI * 2; geo.v(cx + Math.cos(a) * r, cy + y, cz + Math.sin(a) * r, j / 7 * 0.3, 0.5 + y, 0.36, hc); } });
      for (let i = 0; i < pr.length - 1; i++) for (let j = 0; j < 7; j++) { const a = b0 + i * 8 + j, b = a + 8; geo.idx[0].push(a, b, a + 1, a + 1, b, b + 1); } }
  }
  // fronds: V-folded cards along an arching, drooping rachis; texture: green frond in the top half, dry in the bottom
  const frond = (yaw: number, elev: number, L: number, droop: number, dry: boolean, segs: number) => {
    const d = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw)), side = new THREE.Vector3(-d.z, 0, d.x); const W = L * 0.5, fold = 0.5;
    const v0 = dry ? 0 : 0.5, vm = v0 + 0.25, v1 = v0 + 0.5; const b0 = geo.p.length / 3; const tint = col.setRGB(0.9 + R() * 0.15, 0.92 + R() * 0.1, 0.85 + R() * 0.1).clone();
    for (let i = 0; i <= segs; i++) {
      const u = i / segs; const c = top.clone().add(new THREE.Vector3(0, 0.45, 0)).addScaledVector(d, L * u * Math.cos(elev)); c.y += L * u * Math.sin(elev) - droop * L * u * u;
      const hw = (W / 2) * Math.cos(fold), dy = (W / 2) * Math.sin(fold) * (0.4 + 0.6 * u); const sw = 0.35 + u * 0.75;
      geo.v(c.x + side.x * hw, c.y - dy, c.z + side.z * hw, u, v1, sw, tint); geo.v(c.x, c.y, c.z, u, vm, sw, tint); geo.v(c.x - side.x * hw, c.y - dy, c.z - side.z * hw, u, v0, sw, tint);
    }
    for (let i = 0; i < segs; i++) { const a = b0 + i * 3; geo.idx[1].push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
  };
  for (let i = 0; i < n; i++) { const yaw = (i / n) * Math.PI * 2 + R() * 0.35; const inner = i % 3 === 0; frond(yaw, inner ? 0.75 + R() * 0.35 : 0.25 + R() * 0.4, 3.1 + R() * 1.3, inner ? 0.75 : 0.95 + R() * 0.25, false, lod ? 4 : 9); }
  for (let i = 0; i < (lod ? 1 : 3); i++) frond(R() * Math.PI * 2, -1.05 - R() * 0.3, 2.4 + R() * 0.6, 0.12, true, lod ? 2 : 5);
  return { geo: geo.build(), h: H + 1.5 };
}
/** grass clump: three crossed bent cards with a photo tuft (variant v picks the atlas half) */
function grassGeometry(v: number) {
  const geo = new G(); const col = new THREE.Color(1, 1, 1); const W = 0.62, Hh = 0.5;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + 0.3, cx = Math.cos(a), cz = Math.sin(a); const b0 = geo.p.length / 3;
    for (let i = 0; i <= 2; i++) { const t = i / 2, y = Hh * t, out = 0.06 * t * t; for (const s of [-1, 1]) geo.v(cx * s * W / 2 + (cz * out), y, cz * s * W / 2 - (cx * out), v * 0.5 + (s < 0 ? 0.0 : 0.5) * 0.5, t, t * t * 0.55, col); }
    for (let i = 0; i < 2; i++) { const a0 = b0 + i * 2; geo.idx[1].push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2); }
  }
  return { geo: geo.build(), h: Hh };
}
const GEO = new Map<string, { geo: THREE.BufferGeometry; h: number }>();
function geoOf(kind: FloraKind, lod: 0 | 1) {
  const key = kind + ':' + lod; let g = GEO.get(key);
  if (!g) { g = kind.startsWith('palm') ? palmGeometry(+kind.slice(5) * 17 + 5, lod) : grassGeometry(+kind.slice(6)); GEO.set(key, g); }
  return g;
}
export const floraHeight = (kind: FloraKind) => geoOf(kind, 0).h;

// ---------------------------------------------------------------- instancing
/** One kind over many placements: 32 m cells, each a THREE.LOD (near / far geometry / nothing past `cull`). */
export function floraInstances(kind: FloraKind, list: { m: THREE.Matrix4; tint?: string }[], o: { shadows?: boolean; cell?: number; far?: number; cull?: number } = {}): THREE.Group {
  const M = mats(); const palm = kind.startsWith('palm'); const g = new THREE.Group(); g.name = 'flora:' + kind;
  const matsFor = palm ? [M.bark, M.frond] : [M.grass, M.grass];
  const cell = o.cell ?? (palm ? 32 : 1e6); const cells = new Map<string, { m: THREE.Matrix4; tint?: string }[]>(); const p = new THREE.Vector3();
  for (const it of list) { p.setFromMatrixPosition(it.m); const k = Math.floor(p.x / cell) + ',' + Math.floor(p.z / cell); (cells.get(k) ?? cells.set(k, []).get(k)!).push(it); }
  const col = new THREE.Color();
  for (const items of cells.values()) {
    const center = new THREE.Vector3(); for (const it of items) center.add(p.setFromMatrixPosition(it.m)); center.divideScalar(items.length);
    const inst = (lod: 0 | 1) => {
      const { geo } = geoOf(kind, lod); const im = new THREE.InstancedMesh(geo, matsFor, items.length);
      const rel = new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z);
      items.forEach((it, i) => { im.setMatrixAt(i, rel.clone().multiply(it.m)); im.setColorAt(i, col.set(it.tint ?? '#ffffff')); });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere();
      im.castShadow = palm && o.shadows !== false; im.receiveShadow = true; im.customDepthMaterial = palm ? M.frondDepth : M.grassDepth; return im;
    };
    if (!palm) { const im = inst(0); im.position.copy(center); g.add(im); continue; }
    const lodObj = new THREE.LOD(); lodObj.position.copy(center); lodObj.addLevel(inst(0), 0); lodObj.addLevel(inst(1), o.far ?? 70); lodObj.addLevel(new THREE.Object3D(), o.cull ?? 900);
    g.add(lodObj);
  }
  return g;
}
/** Group placements by kind and instance each (islands, scatter, standalone props). */
export function floraGroup(list: FloraPlacement[], o: { shadows?: boolean } = {}): THREE.Group {
  const by = new Map<FloraKind, { m: THREE.Matrix4; tint?: string }[]>(); for (const f of list) (by.get(f.kind) ?? by.set(f.kind, []).get(f.kind)!).push(f);
  const g = new THREE.Group(); g.name = 'flora'; for (const [k, l] of by) g.add(floraInstances(k, l, o)); return g;
}
