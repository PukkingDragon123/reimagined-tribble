// HEROKIT draw-call merge. A lowpix GLB is one mesh per part (a crow head is ~90 meshes); hung on a character that
// would be ~90 draw calls. mergeRigid() bakes every mesh that shares an atlas into ONE SkinnedMesh whose bones are the
// source part nodes themselves (each vertex rigidly weighted to its part): the lowpix mixers keep animating the
// (hidden) part nodes, the rig bones keep carrying the holders, and the merged mesh follows both on the GPU.
// Result: one draw call per atlas per character (race sets share one atlas: see atlasMaterial).
//
//   const merged = mergeRigid(character.root, meshesOfTheKit, { shadows: true });   // -> SkinnedMesh[]
//   ...; disposeMerged(merged);
import * as THREE from 'three';
import { loadLowpix } from '../../gfx/lowpix';

const M = 'models/herokit/';

// one DoubleSide material per atlas (solid parts and alpha-cut cards share a texture set; one material = one draw)
const unified = new Map<string, THREE.MeshStandardMaterial>();

function texKey(m: THREE.MeshStandardMaterial) {
  const t = m.map as (THREE.Texture & { source?: { uuid: string } }) | null;
  return t ? (t.source?.uuid ?? t.uuid) : m.uuid;
}

/** The shared double-sided material for a part material's atlas (cards and solids drawn together). */
export function unifiedMaterial(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  if (m.userData?.herokitUnified) return m;   // already one (or a tinted variant of one)
  const atlas = m.userData?.herokitAtlas as string | undefined;
  const key = atlas ? 'set:' + atlas : texKey(m);
  let u = unified.get(key);
  if (!u) {
    u = m.clone();
    u.name = 'herokit:' + (atlas ?? 'atlas');
    u.side = THREE.DoubleSide;
    u.alphaTest = Math.max(u.alphaTest, 0.5);
    u.transparent = false;
    u.userData.herokitUnified = true;
    unified.set(key, u);
  }
  return u;
}

// ---- two-tone recolour (skyborn feathers): the cream ramp -> `feather`, the slate tip ramp -> `tip`, shading kept
const TINT_FRAG = `
{
  float hkL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float hkK = smoothstep(-0.05, 0.25, (diffuseColor.b - diffuseColor.r) / (hkL + 0.02));
  diffuseColor.rgb = mix(hkFeather * min(hkL / 0.72, 1.25), hkTip * min(hkL / 0.09, 1.6), hkK);
}`;
const tints = new Map<string, THREE.MeshStandardMaterial>();

/** A recoloured variant of a unified part material (cached per colour pair; still one draw call per character). */
export function tintedMaterial(base: THREE.MeshStandardMaterial, feather: THREE.ColorRepresentation, tip: THREE.ColorRepresentation) {
  const cf = new THREE.Color(feather), ct = new THREE.Color(tip);
  const u = unifiedMaterial(base);
  const key = u.uuid + ':' + cf.getHexString() + ':' + ct.getHexString();
  let m = tints.get(key);
  if (!m) {
    m = u.clone();
    m.name = u.name + ':tint';
    m.userData = { ...u.userData, herokitUnified: true };
    const uf = { value: cf }, ut = { value: ct };
    m.onBeforeCompile = (sh) => {
      sh.uniforms.hkFeather = uf; sh.uniforms.hkTip = ut;
      sh.fragmentShader = 'uniform vec3 hkFeather;\nuniform vec3 hkTip;\n'
        + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + TINT_FRAG);
    };
    m.customProgramCacheKey = () => 'herokit-tint';
    tints.set(key, m);
  }
  return m;
}

// ---- race-set atlases: parts of one race share a texture set (bake.py --set), carried by models/herokit/<set>.glb
const setMats = new Map<string, Promise<THREE.MeshStandardMaterial | null>>();

/** Load (once) the material of a race-set atlas: the set's carrier GLB holds the textures + PBR settings. */
export function atlasMaterial(name: string): Promise<THREE.MeshStandardMaterial | null> {
  let p = setMats.get(name);
  if (!p) {
    p = loadLowpix(M + name + '.glb', { filter: 'pixel', shadows: true }).then((t) => {
      let mat: THREE.MeshStandardMaterial | null = null;
      t.root.traverse((o) => { const mm = (o as THREE.Mesh).material as THREE.MeshStandardMaterial; if (!mat && (o as THREE.Mesh).isMesh) mat = mm; });
      if (!mat) return null;
      const m = mat as THREE.MeshStandardMaterial;
      m.userData = { ...m.userData, herokitAtlas: name };
      return unifiedMaterial(m);
    }).catch((e) => { console.warn('[herokit] missing atlas', name, String(e).slice(0, 80)); return null; });
    setMats.set(name, p);
  }
  return p;
}

/** Names of race-set atlases the meshes under `root` were baked against (material extras.herokitAtlas). */
export function atlasesUsed(root: THREE.Object3D, out = new Set<string>()) {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    const a = m && !Array.isArray(m) ? (m.userData?.herokitAtlas as string | undefined) : undefined;
    if (a) out.add(a);
  });
  return out;
}

const _T = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _N = new THREE.Matrix3(), _v = new THREE.Vector3();

/**
 * Merge `meshes` (rigid lowpix part meshes, any parents) into SkinnedMeshes under `owner`, one per material atlas.
 * Each source mesh becomes a bone of the merged skeleton; sources are hidden (their nodes keep animating). Mirrored
 * parts (negative scale) get their winding flipped so they stay front-facing.
 */
export function mergeRigid(owner: THREE.Object3D, meshes: THREE.Mesh[], o: { shadows?: boolean } = {}): THREE.SkinnedMesh[] {
  const groups = new Map<THREE.Material, THREE.Mesh[]>();
  for (const m of meshes) {
    if ((m as THREE.SkinnedMesh).isSkinnedMesh || Array.isArray(m.material) || !m.geometry.getAttribute('position')) continue;
    const mat = unifiedMaterial(m.material as THREE.MeshStandardMaterial);
    let g = groups.get(mat);
    if (!g) { g = []; groups.set(mat, g); }
    g.push(m);
  }
  owner.updateWorldMatrix(true, false);
  _inv.copy(owner.matrixWorld).invert();
  const out: THREE.SkinnedMesh[] = [];
  for (const [mat, list] of groups) {
    let nv = 0, ni = 0;
    for (const m of list) {
      const g = m.geometry;
      nv += g.attributes.position.count;
      ni += g.index ? g.index.count : g.attributes.position.count;
    }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
    const si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const inverses: THREE.Matrix4[] = [];
    let vo = 0, io = 0;
    list.forEach((m, bi) => {
      m.updateWorldMatrix(true, false);
      _T.multiplyMatrices(_inv, m.matrixWorld);
      _N.getNormalMatrix(_T);
      inverses.push(m.matrixWorld.clone().invert());
      const g = m.geometry;
      const P = g.attributes.position, Nn = g.attributes.normal, UV = g.attributes.uv;
      for (let i = 0; i < P.count; i++) {
        const k = vo + i;
        _v.fromBufferAttribute(P, i).applyMatrix4(_T);
        pos[k * 3] = _v.x; pos[k * 3 + 1] = _v.y; pos[k * 3 + 2] = _v.z;
        if (Nn) {
          _v.fromBufferAttribute(Nn, i).applyMatrix3(_N).normalize();
          nor[k * 3] = _v.x; nor[k * 3 + 1] = _v.y; nor[k * 3 + 2] = _v.z;
        }
        if (UV) { uv[k * 2] = UV.getX(i); uv[k * 2 + 1] = UV.getY(i); }
        si[k * 4] = bi; sw[k * 4] = 1;
      }
      const flip = _T.determinant() < 0;
      const n = g.index ? g.index.count : P.count;
      for (let t = 0; t < n; t += 3) {
        const a = g.index ? g.index.getX(t) : t, b = g.index ? g.index.getX(t + 1) : t + 1, c = g.index ? g.index.getX(t + 2) : t + 2;
        idx[io++] = vo + a; idx[io++] = vo + (flip ? c : b); idx[io++] = vo + (flip ? b : c);
      }
      vo += P.count;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    const sm = new THREE.SkinnedMesh(geo, mat);
    sm.name = 'herokit:merged:' + mat.name;
    owner.add(sm);
    sm.updateMatrixWorld(true);
    // Object3D nodes as bones: Skeleton only reads their matrixWorld
    sm.bind(new THREE.Skeleton(list as unknown as THREE.Bone[], inverses), sm.matrixWorld.clone());
    sm.frustumCulled = false;
    sm.castShadow = sm.receiveShadow = o.shadows !== false;
    for (const m of list) m.visible = false;
    out.push(sm);
  }
  return out;
}

export function disposeMerged(list: THREE.SkinnedMesh[]) {
  for (const sm of list) { sm.removeFromParent(); sm.geometry.dispose(); sm.skeleton.dispose(); }
  list.length = 0;
}
