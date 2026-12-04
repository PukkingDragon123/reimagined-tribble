// Realistic flora. Palms are code-authored: a swept, ring-segmented trunk in Poly Haven "palm_bark" PBR and V-folded
// frond cards cut from ambientCG CC0 photo leaflets (tools/world/flora_tex.py composes public/models/flora/*). Grass
// is instanced photo tuft cards. Bushes, ferns, shrubs and broadleaf trees are Poly Haven plant GLBs (models.ts; leaf
// cards decimated by tools/world/phlod.mjs, each with a *_far LOD). Every leaf material shares one foliage patch
// (props/foliage.ts): wind lean + flutter (WIND uniforms), sun translucency, two-sided lighting, swaying shadows.
// Instancing: floraInstances() splits placements into 32 m cells, each a THREE.LOD (near / far / nothing).
import * as THREE from 'three';
import { foliage, foliageDepth } from './foliage';
import { MODELS, instanceModel, type ModelName } from '../models';
import { Grove, treeGeo, TREE_KINDS, type GroveKind } from './grove';
import { keepPatch } from './worldmat';
export { foliage } from './foliage';

/** Poly Haven plant GLBs (near model; '<kind>_far' is its LOD) */
export const PLANT_KINDS = ['bush_a', 'bush_b', 'bush_c', 'bush_d', 'fern_a', 'fern_b', 'fern_c', 'fern_d', 'shrub_a', 'shrub_b', 'shrub_c', 'shrub_d', 'shrub_low', 'tree_wide', 'tree_tall',
  'anthurium_a', 'anthurium_b', 'anthurium_c', 'anthurium_d', 'anthurium_e', 'anthurium_f', 'calathea_a', 'calathea_b', 'calathea_c', 'calathea_d', 'calathea_e', 'pachira_a', 'pachira_b', 'pachira_c', 'pachira_d'] as const;
export type PlantKind = (typeof PLANT_KINDS)[number];
export const FLORA_KINDS = ['palm_0', 'palm_1', 'palm_2', 'palm_3', 'grass_0', 'grass_1', ...PLANT_KINDS] as const;
const isPlantKind = (k: string): k is PlantKind => (PLANT_KINDS as readonly string[]).includes(k);
/** LOD switch / cull distances (m) and far-LOD shadows per plant family */
const PLANT_LOD: [RegExp, number, number, boolean][] = [[/^tree_/, 70, 1200, true], [/^(bush|pachira)_/, 40, 420, false], [/^(fern|anthurium|calathea)_/, 30, 200, false], [/^shrub_/, 22, 120, false]];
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

let _mats: { bark: THREE.MeshStandardMaterial; frond: THREE.MeshStandardMaterial; frondDepth: THREE.MeshDepthMaterial; grass: THREE.MeshStandardMaterial; grassDepth: THREE.MeshDepthMaterial } | null = null;
function mats() {
  if (_mats) return _mats;
  const bark = new THREE.MeshStandardMaterial({ map: ftex('palm_bark_diff.jpg', true, true), normalMap: ftex('palm_bark_nor.jpg', false, true), roughnessMap: ftex('palm_bark_arm.jpg', false, true), aoMap: ftex('palm_bark_arm.jpg', false, true), vertexColors: true });
  bark.normalScale.set(1.2, -1.2); bark.color.setRGB(1.45, 1.36, 1.22); foliage(bark, { trans: 0 }); bark.side = THREE.FrontSide; bark.shadowSide = THREE.FrontSide;
  const frond = foliage(new THREE.MeshStandardMaterial({ map: ftex('frond.png', true), normalMap: ftex('frond_n.jpg', false), normalScale: new THREE.Vector2(0.6, -0.6), alphaTest: 0.42, roughness: 0.66, vertexColors: true }), { trans: 0.65 });
  const grass = foliage(new THREE.MeshStandardMaterial({ map: ftex('grass.png', true), normalMap: ftex('grass_n.jpg', false), alphaTest: 0.38, roughness: 0.75 }), { trans: 0.5 });
  grass.onBeforeCompile = ((prev) => (sh: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => { // tufts shrink away past 30-50 m (cheap LOD, no popping; the terrain carries grass beyond)
    prev.call(grass, sh, r);
    sh.vertexShader = sh.vertexShader.replace('transformed = folWind(transformed);', `transformed = folWind(transformed);
      { vec4 wp = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          wp = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif
        float fd = distance(wp.xyz, cameraPosition); transformed *= 1.0 - smoothstep(30.0, 50.0, fd); }`);
  })(grass.onBeforeCompile);
  grass.customProgramCacheKey = () => 'foliage-grass-v2'; keepPatch(grass);
  _mats = { bark, frond, frondDepth: foliageDepth(frond.map!, 0.42, 1), grass, grassDepth: foliageDepth(grass.map!, 0.38, 1) };
  return _mats;
}

// ---------------------------------------------------------------- geometry
class G { // positions, normals (computed), uv, color, sway
  p: number[] = []; uv: number[] = []; c: number[] = []; s: number[] = []; idx: number[] = [];
  v(x: number, y: number, z: number, u: number, w: number, sw: number, col: THREE.Color) { this.p.push(x, y, z); this.uv.push(u, w); this.c.push(col.r, col.g, col.b); this.s.push(sw); return this.p.length / 3 - 1; }
  build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.s, 1));
    g.setIndex(this.idx); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
}
const rngOf = (seed: number) => { let s = seed * 9301 + 49297; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
/** coconut palm: H trunk height, lean (m of top offset per m), n fronds; lod 0 near (~3k tris) / 1 far (~450 tris) */
function palmGeometry(seed: number, lod: 0 | 1) {
  const R = rngOf(seed + 3); const H = 6 + R() * 3.2, lean = 0.12 + R() * 0.2, n = lod ? 11 : 15 + Math.floor(R() * 4);
  const geo = new G(), leaf = new G(); const col = new THREE.Color();
  const P = (t: number) => new THREE.Vector3(lean * H * Math.pow(t, 1.7) + Math.sin(t * 5 + seed) * 0.05, H * t, Math.sin(t * 3.3 + seed * 2) * 0.06 * t);
  // trunk: swept rings; radius flares at the foot, bulges at every leaf-scar ring (0.3 m)
  const rows = lod ? 12 : Math.round(H / 0.1), rad = lod ? 7 : 12, r0 = 0.2;
  const ring = (y: number) => { const f = (y / 0.3) % 1; return 1 + 0.05 * Math.exp(-Math.pow((f - 0.15) / 0.12, 2)) - 0.02; };
  const base = geo.p.length / 3; const tan = new THREE.Vector3(), nx = new THREE.Vector3(), nz = new THREE.Vector3();
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, c = P(t); tan.copy(P(Math.min(1, t + 0.01))).sub(P(Math.max(0, t - 0.01))).normalize();
    nx.set(1, 0, 0).sub(tan.clone().multiplyScalar(tan.x)).normalize(); nz.crossVectors(nx, tan).normalize();
    const r = r0 * (1 - 0.38 * t) * (1 + 0.65 * Math.exp(-c.y / 0.35)) * (lod ? 1 : ring(c.y)); const sw = Math.pow(t, 2) * 0.35;
    col.setRGB(0.82 + 0.18 * t, 0.8 + 0.2 * t, 0.78 + 0.22 * t);
    for (let j = 0; j <= rad; j++) { const a = (j / rad) * Math.PI * 2; const x = Math.cos(a), z = Math.sin(a); geo.v(c.x + (nx.x * x + nz.x * z) * r, c.y + (nx.y * x + nz.y * z) * r - (i === 0 ? 0.3 : 0), c.z + (nx.z * x + nz.z * z) * r, j / rad, c.y / 1.4, sw, col); }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < rad; j++) { const a = base + i * (rad + 1) + j, b = a + rad + 1; geo.idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const top = P(1);
  // crown shaft: a short swollen boot of frond bases
  if (!lod) { const cb = geo.p.length / 3; const prof = [[0.12, -0.35], [0.2, -0.1], [0.24, 0.15], [0.17, 0.4], [0.06, 0.55]];
    prof.forEach(([r, y], i) => { for (let j = 0; j <= 9; j++) { const a = (j / 9) * Math.PI * 2; geo.v(top.x + Math.cos(a) * r, top.y + y, top.z + Math.sin(a) * r, j / 9, 0.6 + i * 0.12, 0.35, col.setRGB(0.62, 0.55, 0.42)); } });
    for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < 9; j++) { const a = cb + i * 10 + j, b = a + 10; geo.idx.push(a, b, a + 1, a + 1, b, b + 1); }
    // coconuts: lathed husks in a cluster under the crown
    for (let k = 0; k < 5; k++) { const a0 = (k / 5) * Math.PI * 2 + R(); const cx = top.x + Math.cos(a0) * 0.2, cz = top.z + Math.sin(a0) * 0.2, cy = top.y - 0.2 - R() * 0.12;
      const hc = k % 2 ? col.setRGB(0.42, 0.5, 0.2).clone() : col.setRGB(0.5, 0.36, 0.2).clone(); const b0 = geo.p.length / 3; const pr = [[0.0, -0.13], [0.09, -0.09], [0.12, 0.0], [0.1, 0.08], [0.0, 0.13]];
      pr.forEach(([r, y]) => { for (let j = 0; j <= 7; j++) { const a = (j / 7) * Math.PI * 2; geo.v(cx + Math.cos(a) * r, cy + y, cz + Math.sin(a) * r, j / 7 * 0.3, 0.5 + y, 0.36, hc); } });
      for (let i = 0; i < pr.length - 1; i++) for (let j = 0; j < 7; j++) { const a = b0 + i * 8 + j, b = a + 8; geo.idx.push(a, b, a + 1, a + 1, b, b + 1); } }
  }
  // fronds: V-folded cards along an arching, drooping rachis; texture: green frond in the top half, dry in the bottom
  const frond = (yaw: number, elev: number, L: number, droop: number, dry: boolean, segs: number) => {
    const d = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw)), side = new THREE.Vector3(-d.z, 0, d.x); const W = L * 0.5, fold = 0.5;
    const v0 = dry ? 0 : 0.5, vm = v0 + 0.25, v1 = v0 + 0.5; const b0 = leaf.p.length / 3; const tint = col.setRGB(0.9 + R() * 0.15, 0.92 + R() * 0.1, 0.85 + R() * 0.1).clone();
    for (let i = 0; i <= segs; i++) {
      const u = i / segs; const c = top.clone().add(new THREE.Vector3(0, 0.45, 0)).addScaledVector(d, L * u * Math.cos(elev)); c.y += L * u * Math.sin(elev) - droop * L * u * u;
      const hw = (W / 2) * Math.cos(fold), dy = (W / 2) * Math.sin(fold) * (0.4 + 0.6 * u); const sw = 0.35 + u * 0.75;
      leaf.v(c.x + side.x * hw, c.y - dy, c.z + side.z * hw, u, v1, sw, tint); leaf.v(c.x, c.y, c.z, u, vm, sw, tint); leaf.v(c.x - side.x * hw, c.y - dy, c.z - side.z * hw, u, v0, sw, tint);
    }
    for (let i = 0; i < segs; i++) { const a = b0 + i * 3; leaf.idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
  };
  for (let i = 0; i < n; i++) { const yaw = (i / n) * Math.PI * 2 + R() * 0.35; const inner = i % 3 === 0; frond(yaw, inner ? 0.75 + R() * 0.35 : 0.25 + R() * 0.4, 3.1 + R() * 1.3, inner ? 0.75 : 0.95 + R() * 0.25, false, lod ? 4 : 9); }
  for (let i = 0; i < (lod ? 1 : 3); i++) frond(R() * Math.PI * 2, -1.05 - R() * 0.3, 2.4 + R() * 0.6, 0.12, true, lod ? 2 : 5);
  return { geos: [geo.build(), leaf.build()], h: H + 1.5 };
}
/** grass clump: three crossed bent cards with a photo tuft (variant v picks the atlas half) */
function grassGeometry(v: number) {
  const geo = new G(); const col = new THREE.Color(1, 1, 1); const W = 0.62, Hh = 0.5;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + 0.3, cx = Math.cos(a), cz = Math.sin(a); const b0 = geo.p.length / 3;
    for (let i = 0; i <= 2; i++) { const t = i / 2, y = Hh * t, out = 0.06 * t * t; for (const s of [-1, 1]) geo.v(cx * s * W / 2 + (cz * out), y, cz * s * W / 2 - (cx * out), v * 0.5 + (s < 0 ? 0.0 : 0.5), t, t * t * 0.55, col); }
    for (let i = 0; i < 2; i++) { const a0 = b0 + i * 2; geo.idx.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2); }
  }
  return { geos: [geo.build()], h: Hh };
}
const GEO = new Map<string, { geos: THREE.BufferGeometry[]; h: number }>();
function geoOf(kind: FloraKind, lod: 0 | 1) {
  const key = kind + ':' + lod; let g = GEO.get(key);
  if (!g) { g = kind.startsWith('palm') ? palmGeometry(+kind.slice(5) * 17 + 5, lod) : grassGeometry(+kind.slice(6)); GEO.set(key, g); }
  return g;
}
export const floraHeight = (kind: FloraKind) => (isPlantKind(kind) ? MODELS[kind].h : geoOf(kind, 0).h);

// ---------------------------------------------------------------- instancing
/** One kind over many placements: 32 m cells, each a THREE.LOD (near / far geometry / nothing past `cull`). */
export function floraInstances(kind: FloraKind, list: { m: THREE.Matrix4; tint?: string }[], o: { shadows?: boolean; cell?: number; far?: number; cull?: number } = {}): THREE.Group {
  if (isPlantKind(kind)) return plantInstances(kind, list, o);
  const M = mats(); const palm = kind.startsWith('palm'); const g = new THREE.Group(); g.name = 'flora:' + kind;
  const parts = palm ? [{ mat: M.bark, depth: undefined as THREE.Material | undefined, shadow: true }, { mat: M.frond, depth: M.frondDepth as THREE.Material, shadow: true }] : [{ mat: M.grass, depth: M.grassDepth as THREE.Material, shadow: false }];
  const cell = o.cell ?? (palm ? 32 : 1e6); const cells = new Map<string, { m: THREE.Matrix4; tint?: string }[]>(); const p = new THREE.Vector3();
  for (const it of list) { p.setFromMatrixPosition(it.m); const k = Math.floor(p.x / cell) + ',' + Math.floor(p.z / cell); (cells.get(k) ?? cells.set(k, []).get(k)!).push(it); }
  const col = new THREE.Color();
  for (const items of cells.values()) {
    const center = new THREE.Vector3(); for (const it of items) center.add(p.setFromMatrixPosition(it.m)); center.divideScalar(items.length);
    const rel = new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z); const local = items.map((it) => rel.clone().multiply(it.m));
    const inst = (lod: 0 | 1) => {
      const grp = new THREE.Group(); const { geos } = geoOf(kind, lod);
      geos.forEach((geo, gi) => {
        const pt = parts[gi]; const im = new THREE.InstancedMesh(geo, pt.mat, items.length);
        local.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, col.set(items[i].tint ?? '#ffffff')); });
        im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere();
        im.castShadow = pt.shadow && o.shadows !== false; im.receiveShadow = true; if (pt.depth) im.customDepthMaterial = pt.depth; grp.add(im);
      });
      return grp;
    };
    if (!palm) { const im = inst(0); im.position.copy(center); g.add(im); continue; }
    const lodObj = new THREE.LOD(); lodObj.position.copy(center); if (o.far !== 0) lodObj.addLevel(inst(0), 0); lodObj.addLevel(inst(1), o.far ?? 70); lodObj.addLevel(new THREE.Object3D(), o.cull ?? 900);
    g.add(lodObj);
  }
  return g;
}
/** GLB plants: per 32 m cell a THREE.LOD of instanced near model / instanced '_far' model / nothing */
function plantInstances(kind: PlantKind, list: { m: THREE.Matrix4; tint?: string }[], o: { shadows?: boolean; cell?: number; far?: number; cull?: number }) {
  const g = new THREE.Group(); g.name = 'flora:' + kind; const [, farD, cullD, farShadow] = PLANT_LOD.find(([re]) => re.test(kind)) ?? [null, 40, 300, false];
  const cell = o.cell ?? 32; const cells = new Map<string, { m: THREE.Matrix4; tint?: string }[]>(); const p = new THREE.Vector3();
  for (const it of list) { p.setFromMatrixPosition(it.m); const k = Math.floor(p.x / cell) + ',' + Math.floor(p.z / cell); (cells.get(k) ?? cells.set(k, []).get(k)!).push(it); }
  for (const items of cells.values()) {
    const center = new THREE.Vector3(); for (const it of items) center.add(p.setFromMatrixPosition(it.m)); center.divideScalar(items.length);
    const rel = new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z); const local = items.map((it) => rel.clone().multiply(it.m)); const tints = items.map((it) => it.tint);
    const lod = new THREE.LOD(); lod.position.copy(center);
    if (o.far !== 0) lod.addLevel(instanceModel(kind, local, { shadows: o.shadows !== false, tints }), 0);   // far = 0: distant build, far level only
    lod.addLevel(instanceModel((kind + '_far') as ModelName, local, { shadows: farShadow && o.shadows !== false, tints }), o.far ?? farD);
    lod.addLevel(new THREE.Object3D(), o.cull ?? cullD);
    g.add(lod);
  }
  return g;
}
/** Group placements by kind and instance each (islands, scatter, standalone props). */
export function floraGroup(list: FloraPlacement[], o: { shadows?: boolean } = {}): THREE.Group {
  const by = new Map<FloraKind, { m: THREE.Matrix4; tint?: string }[]>(); const gv = new Grove(o.shadows !== false);
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), e = new THREE.Euler();
  for (const f of list) {
    const gks = GROVE_OF[f.kind];
    if (gks) { // stylized branch + leaf-card flora (grove.ts) stands in for the scanned trees / bushes / ferns, at their size
      f.m.decompose(p, q, s); e.setFromQuaternion(q, 'YXZ'); const hsh = Math.abs(Math.floor(p.x * 3.1 + p.z * 7.7)); const gk = gks[hsh % gks.length]; const v = hsh % 3;
      const lod = o.shadows === false ? 1 : 0; const tree = TREE_KINDS.includes(gk);
      gv.add(gk, p.x, p.y, p.z, { s: (s.x * MODELS[f.kind as ModelName].h / treeGeo(gk, v, lod).h) * (tree ? 1.3 : 1.05), ry: e.y, lod, v, tint: f.tint });
      continue;
    }
    (by.get(f.kind) ?? by.set(f.kind, []).get(f.kind)!).push(f);
  }
  const g = new THREE.Group(); g.name = 'flora'; for (const [k, l] of by) g.add(floraInstances(k, l, o.shadows === false ? { ...o, far: 0 } : o));
  if (gv.list.length) g.add(gv.build());
  return g;
}
/** scanned plant kinds drawn by the stylized grove instead (variety picked per position) */
const GROVE_OF: Partial<Record<string, GroveKind[]>> = {
  tree_wide: ['almond', 'seagrape', 'frangipani'], tree_tall: ['kapok', 'almond', 'kapok'],
  bush_a: ['hibiscus', 'shrub'], bush_b: ['grapebush', 'shrub'], bush_c: ['shrub', 'bougain'], bush_d: ['bougain', 'hibiscus'],
  fern_a: ['fern'], fern_b: ['fern'], fern_c: ['fern'], fern_d: ['fern'], shrub_a: ['fern'], shrub_b: ['fern'], shrub_c: ['fern'], shrub_d: ['fern'], shrub_low: ['fern'],
};
