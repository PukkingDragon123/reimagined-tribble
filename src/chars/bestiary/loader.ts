// Loads a bestiary creature (lowpix GLB + baked normal map + eye-frame strip) into a shared template:
// every part node becomes a bone, all part meshes are merged into one SkinnedMesh per material class
// (solid / fur / card / wet / glow / metal / eyeL / eyeR), so a creature costs ~4-8 draw calls whatever its part count.
// Maps: <id>.glb atlas (albedo) + <id>_n.jpg (tangent normals) + <id>_orm.jpg (R = baked AO, G = per-texel roughness).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CreatureId } from '../creatures';
import { CREATURE_CFG, EYE_FRAMES, type CreatureCfg, type MatKind } from './defs';

export interface CreatureTemplate {
  id: CreatureId;
  cfg: CreatureCfg;
  /** bones (lowpix units) + skinned meshes; clone with SkeletonUtils */
  root: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
  tris: number;
  atlas: THREE.Texture;
  eyeTex: THREE.Texture | null;
  orm: THREE.Texture | null;
}

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const url = (f: string) => `${BASE.replace(/\/$/, '')}/models/creatures/${f}`;
const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
const pending = new Map<CreatureId, Promise<CreatureTemplate>>();
const ready = new Map<CreatureId, CreatureTemplate>();

export function templateNow(id: CreatureId): CreatureTemplate | null { return ready.get(id) ?? null; }

export function loadTemplate(id: CreatureId): Promise<CreatureTemplate> {
  let p = pending.get(id);
  if (!p) {
    p = build(id).then((t) => { ready.set(id, t); return t; });
    p.catch((e) => console.warn('[bestiary] failed to load', id, e));
    pending.set(id, p);
  }
  return p;
}

export function clearTemplates() {
  for (const t of ready.values()) {
    t.root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
    t.atlas.dispose(); t.eyeTex?.dispose(); t.orm?.dispose();
  }
  ready.clear(); pending.clear();
}

function tex(t: THREE.Texture, srgb: boolean, aniso = 8) {
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}

async function build(id: CreatureId): Promise<CreatureTemplate> {
  const cfg = CREATURE_CFG[id];
  if (!cfg) throw new Error('[bestiary] no cfg for ' + id);
  const [gltf, nrm, orm, eyes] = await Promise.all([
    gltfLoader.loadAsync(url(id + '.glb')),
    texLoader.loadAsync(url(id + '_n.jpg')).catch(() => null),
    texLoader.loadAsync(url(id + '_orm.jpg')).catch(() => null),
    cfg.eyes ? texLoader.loadAsync(url(id + '_eyes.png')).catch(() => null) : Promise.resolve(null),
  ]);
  const json = gltf.parser.json as { nodes: { name: string }[] };
  const assoc = gltf.parser.associations as Map<THREE.Object3D, { nodes?: number }>;
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);

  // ---- bones: one per glTF node, raw spec names (instance ids)
  const nodeOf = new Map<THREE.Object3D, number>();
  scene.traverse((o) => { const a = assoc.get(o); if (a && a.nodes !== undefined) nodeOf.set(o, a.nodes); });
  const root = new THREE.Object3D(); root.name = 'creature_' + id;
  const boneOf = new Map<THREE.Object3D, THREE.Bone>();
  const bones: THREE.Bone[] = [];
  const rename = new Map<string, string>();
  scene.traverse((o) => {
    const ni = nodeOf.get(o);
    if (ni === undefined) return;
    const b = new THREE.Bone();
    b.name = json.nodes[ni].name;
    rename.set(o.name, b.name);
    b.position.copy(o.position); b.quaternion.copy(o.quaternion); b.scale.copy(o.scale);
    let p = o.parent;
    while (p && !nodeOf.has(p)) p = p.parent;
    (p ? boneOf.get(p)! : root).add(b);
    boneOf.set(o, b); bones.push(b);
  });
  root.updateMatrixWorld(true);
  const index = new Map(bones.map((b, i) => [b, i]));

  // ---- textures
  let atlas: THREE.Texture | null = null;
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!atlas && m && m.map) atlas = m.map;
  });
  if (!atlas) throw new Error('[bestiary] no atlas in ' + id);
  tex(atlas, true);
  if (nrm) tex(nrm, false);
  if (orm) tex(orm, false);
  if (eyes) tex(eyes, true, 4);

  // ---- geometry groups
  const groups = new Map<string, THREE.BufferGeometry[]>();
  const kindOf = (name: string, card: boolean): MatKind => {
    for (const [re, k] of cfg.mats) if (re.test(name)) return k;
    return card ? 'card' : 'solid';
  };
  const _m = new THREE.Matrix4();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let owner: THREE.Object3D | null = mesh;
    while (owner && !nodeOf.has(owner)) owner = owner.parent;
    if (!owner) return;
    const bone = boneOf.get(owner)!;
    const mat = mesh.material as THREE.Material;
    const card = mat.side === THREE.DoubleSide || /card/.test(mat.name);
    const kind = kindOf(bone.name, card);
    const g = mesh.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.applyMatrix4(_m.copy(mesh.matrixWorld));
    if (_m.determinant() < 0 && g.index) {  // mirrored node: keep the winding front-facing
      const ix = g.index.array as Uint16Array | Uint32Array;
      for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
    }
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const bi = index.get(bone)!;
    for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    if ((kind === 'eyeL' || kind === 'eyeR') && eyes) {
      // remap the card's atlas rect onto frame 0 of the eye strip (row 0 left eye, row 1 right eye)
      const uv = g.attributes.uv as THREE.BufferAttribute;
      let u0 = 1e9, v0 = 1e9, u1 = -1e9, v1 = -1e9;
      for (let i = 0; i < uv.count; i++) { const u = uv.getX(i), v = uv.getY(i); u0 = Math.min(u0, u); v0 = Math.min(v0, v); u1 = Math.max(u1, u); v1 = Math.max(v1, v); }
      const row = kind === 'eyeL' ? 0 : 1;
      for (let i = 0; i < uv.count; i++) {
        const lu = (uv.getX(i) - u0) / Math.max(u1 - u0, 1e-6), lv = (uv.getY(i) - v0) / Math.max(v1 - v0, 1e-6);
        uv.setXY(i, lu / EYE_FRAMES.length, (row + lv) / 2);
      }
    }
    const key = kind + (card ? '|c' : '');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(g);
  });

  // ---- skeleton + skinned meshes
  const skeleton = new THREE.Skeleton(bones);
  let tris = 0;
  for (const [key, list] of groups) {
    const [kind, c] = key.split('|') as [MatKind, string?];
    const card = c === 'c';
    const geo = mergeGeometries(list, false);
    if (!geo) continue;
    list.forEach((g) => g.dispose());
    geo.computeBoundingSphere();
    tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    const mat = makeMat(cfg, kind, card, atlas, nrm, orm, eyes);
    const sm = new THREE.SkinnedMesh(geo, mat);
    sm.name = key;
    sm.userData.kind = kind;
    sm.castShadow = kind !== 'eyeL' && kind !== 'eyeR';
    sm.receiveShadow = true;
    root.add(sm);
    sm.bind(skeleton);
  }

  // ---- clips (track targets renamed to the raw node names)
  const clips = new Map<string, THREE.AnimationClip>();
  for (const a of gltf.animations) {
    const tracks = a.tracks.map((t) => {
      const dot = t.name.lastIndexOf('.');
      const nn = t.name.slice(0, dot), prop = t.name.slice(dot);
      const c = t.clone(); c.name = (rename.get(nn) ?? nn) + prop; return c;
    });
    clips.set(a.name, new THREE.AnimationClip(a.name, a.duration, tracks));
  }
  scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
  return { id, cfg, root, clips, tris: Math.round(tris), atlas, eyeTex: eyes, orm };
}

function makeMat(cfg: CreatureCfg, kind: MatKind, card: boolean, atlas: THREE.Texture, nrm: THREE.Texture | null,
  orm: THREE.Texture | null, eyes: THREE.Texture | null): THREE.MeshStandardMaterial {
  const eye = (kind === 'eyeL' || kind === 'eyeR') && !!eyes;
  const o = {
    map: eye ? eyes : atlas,
    roughness: cfg.rough[kind] ?? (kind === 'wet' ? 0.25 : kind === 'metal' ? 0.35 : 0.9),
    metalness: kind === 'metal' ? 0.85 : 0,
    side: card || eye ? THREE.DoubleSide : THREE.FrontSide,
    alphaTest: card || eye ? 0.5 : 0,
  };
  // fur / fleece: physical sheen (soft velvet rim) on top of the baked per-texel roughness
  const m = kind === 'fur' ? new THREE.MeshPhysicalMaterial({ ...o, sheen: cfg.fur?.sheen ?? 1,
    sheenRoughness: cfg.fur?.roughness ?? 0.55, sheenColor: new THREE.Color(cfg.fur?.color ?? '#fff0d2') })
    : new THREE.MeshStandardMaterial(o);
  if (nrm && !eye) { m.normalMap = nrm; m.normalScale.set(cfg.normal, -cfg.normal); }
  if (orm && !eye) {
    // per-texel roughness + baked occlusion; the class value becomes a multiplier (wet() lowers it further)
    m.roughnessMap = orm; m.roughness = cfg.ormRough?.[kind] ?? 1;
    m.aoMap = orm; m.aoMapIntensity = cfg.ao ?? 1;
    if (kind === 'metal') m.metalness = 0.85;
  }
  if (kind === 'glow') { m.emissive.set(0xffffff); m.emissiveMap = atlas; m.emissiveIntensity = cfg.glowBase; }
  if (eye) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; }
  m.name = 'creature_' + kind;
  return m;
}
