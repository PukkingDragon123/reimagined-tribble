// SETPIECES GLB sources: CC0 Poly Haven models converted by art/setpieces/pipeline/build_glb.mjs (renamed nodes,
// decimated, LOD1 nodes "<name>__lod1", meshopt-compressed) in public/models/setpieces/<file>.glb. Nodes are kept as
// templates (geometry + the model's own PBR maps); builders add them to a Build through spMat({ maps }) so the
// GLB surfaces get the same overlays as hand-made parts (moss, barnacle crust at the waterline, wet, whitewash).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const BASE = () => (import.meta.env?.BASE_URL ?? '/') + 'models/setpieces/';
export interface GlbPart { geo: THREE.BufferGeometry; maps: { diff: THREE.Texture; nor: THREE.Texture | null; arm: THREE.Texture | null }; mat: string }
export interface GlbNode { parts: GlbPart[]; box: THREE.Box3 }
const files = new Map<string, Map<string, GlbNode>>();
const pending = new Map<string, Promise<void>>();
let loader: GLTFLoader | null = null;

/** Load one GLB file (cached). */
export function loadGlb(file: string): Promise<void> {
  let p = pending.get(file);
  if (p) return p;
  if (!loader) { loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); }
  p = loader.loadAsync(BASE() + file + '.glb').then((gltf) => {
    const nodes = new Map<string, GlbNode>();
    gltf.scene.updateMatrixWorld(true);
    for (const top of gltf.scene.children) {
      const parts: GlbPart[] = []; const box = new THREE.Box3();
      top.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return;
        // de-quantize (KHR_mesh_quantization: int16/uint16 normalized) before baking the node transform in
        const geo = new THREE.BufferGeometry(); geo.setIndex(m.geometry.index);
        for (const [k, a] of Object.entries(m.geometry.attributes) as [string, THREE.BufferAttribute][]) {
          if (k !== 'position' && k !== 'normal' && k !== 'uv') continue;
          const out = new Float32Array(a.count * a.itemSize);
          for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c);
          geo.setAttribute(k, new THREE.BufferAttribute(out, a.itemSize));
        }
        geo.applyMatrix4(m.matrixWorld);
        if (!geo.attributes.normal) geo.computeVertexNormals();
        const mt = m.material as THREE.MeshStandardMaterial;
        // quantized uvs come with a KHR_texture_transform on the textures: bake it into the uvs (spMat samples raw uvs)
        const tm = mt.map; const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
        if (tm && uv) {
          tm.updateMatrix(); const e = tm.matrix.elements; const ident = e[0] === 1 && e[4] === 0 && e[6] === 0 && e[1] === 0 && e[4] === 0 && e[7] === 0 && e[3] === 0 && e[4] === 0;
          if (!ident) {
            const out = new Float32Array(uv.count * 2); const v = new THREE.Vector2();
            for (let i = 0; i < uv.count; i++) { v.fromBufferAttribute(uv, i).applyMatrix3(tm.matrix); out[i * 2] = v.x; out[i * 2 + 1] = v.y; }
            geo.setAttribute('uv', new THREE.BufferAttribute(out, 2));
          }
        }
        for (const t of [mt.map, mt.normalMap, mt.roughnessMap, mt.aoMap]) if (t) { t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; }
        parts.push({ geo, maps: { diff: mt.map!, nor: mt.normalMap ?? null, arm: mt.roughnessMap ?? mt.aoMap ?? null }, mat: mt.name });
        geo.computeBoundingBox(); box.union(geo.boundingBox!);
      });
      if (parts.length) nodes.set(top.name, { parts, box });
    }
    files.set(file, nodes);
  });
  pending.set(file, p);
  return p;
}
export const glbLoaded = (file: string) => files.has(file);
/** A node template (null until its file has loaded). lod1 = the decimated twin. */
export function glbNode(file: string, node: string, lod1 = false): GlbNode | null {
  const f = files.get(file); if (!f) return null;
  return (lod1 ? f.get(node + '__lod1') : null) ?? f.get(node) ?? null;
}
export function glbNodeNames(file: string) { return [...(files.get(file)?.keys() ?? [])].filter((n) => !n.endsWith('__lod1')); }
