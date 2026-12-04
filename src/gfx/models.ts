// GLB models (public/models/*.glb, CC0 Poly Haven assets converted to low-poly pixel-art by the owner's lowpix tool;
// see CREDITS.md). Loaded once, toonified once (cel material, nearest-filtered pixel textures), cloned cheaply
// (clones share geometry + material, so batchStatic() can merge them).
//   await preloadModels(['treasure_chest', 'Lantern_01']);
//   const chest = model('treasure_chest', { h: 0.6, ink: true });   // Group, base on y=0, centred in x/z
//   const later = model('bananas');            // not loaded yet? returns an empty Group that fills itself when ready
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { toonMat } from './toon';
import { addInk } from './props/worldmat';

/** Every GLB in public/models with its real-world height (m): the converted files use mixed units, so model()
 *  normalises each to this height unless you pass h. */
export const MODELS = {
  treasure_chest: { h: 0.62, tags: ['chest', 'treasure'] },
  seadogs_compass: { h: 0.09, tags: ['nautical', 'table'] },
  Lantern_01: { h: 0.42, tags: ['light'] },
  wooden_bucket_01: { h: 0.36, tags: ['cargo'] },
  wicker_basket_01: { h: 0.2, tags: ['market'] },
  WoodenTable_01: { h: 0.78, tags: ['furniture'] },
  WoodenChair_01: { h: 0.92, tags: ['furniture'] },
  wooden_stool_02: { h: 0.46, tags: ['furniture'] },
  brass_goblets: { h: 0.17, tags: ['table', 'treasure'] },
  vintage_oil_lamp: { h: 0.42, tags: ['light', 'table'] },
  pocket_watch: { h: 0.06, tags: ['table', 'treasure'] },
  wooden_candlestick: { h: 0.24, tags: ['light', 'table'] },
  brass_candleholders: { h: 0.3, tags: ['light', 'table'] },
  book_encyclopedia_set_01: { h: 0.26, tags: ['shelf'] },
  antique_ceramic_vase_01: { h: 0.42, tags: ['shelf', 'market'] },
  old_military_crate: { h: 0.3, tags: ['cargo'] },
  bananas: { h: 0.18, tags: ['food', 'market'] },
  wooden_bowl_01: { h: 0.09, tags: ['kitchen', 'table'] },
  pot_enamel_01: { h: 0.18, tags: ['kitchen'] },
  food_apple_01: { h: 0.09, tags: ['food', 'market'] },
  planter_box_01: { h: 0.43, tags: ['garden'] },
  tea_set_01: { h: 0.17, tags: ['table'] },
  magnifying_glass_01: { h: 0.27, tags: ['table'] },
} as const satisfies Record<string, { h: number; tags: readonly string[] }>;
export type ModelName = keyof typeof MODELS;
export const MODEL_NAMES = Object.keys(MODELS) as ModelName[];

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const base = (import.meta.env?.BASE_URL ?? '/') + 'models/';
const pending = new Map<string, Promise<THREE.Object3D>>();
const ready = new Map<string, THREE.Object3D>();
const toonCache = new Map<string, THREE.Material>();

/** Load (once) and toonify a model; resolves to the shared template (do not add it to a scene: use model()). */
export function loadModel(name: ModelName): Promise<THREE.Object3D> {
  let p = pending.get(name);
  if (!p) {
    p = loader.loadAsync(base + name + '.glb').then((gltf) => {
      const root = gltf.scene;
      root.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return;
        const src = m.material as THREE.MeshBasicMaterial;
        let tm = toonCache.get(src.uuid);
        if (!tm) {
          if (src.map) { src.map.magFilter = THREE.NearestFilter; src.map.colorSpace = THREE.SRGBColorSpace; src.map.anisotropy = 4; src.map.needsUpdate = true; }
          tm = toonMat(src.color ?? 0xffffff, { map: src.map ?? null, alphaTest: src.alphaTest || (src.transparent ? 0.5 : 0) });
          toonCache.set(src.uuid, tm);
        }
        m.material = tm; m.castShadow = true; m.receiveShadow = true;
        if (!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
      });
      // normalise: base on y=0, centred in x/z, real-world height
      const box = new THREE.Box3().setFromObject(root); const size = box.getSize(new THREE.Vector3());
      const k = (MODELS[name]?.h ?? 1) / Math.max(1e-4, size.y);
      const wrap = new THREE.Group(); wrap.name = 'glb:' + name;
      root.scale.multiplyScalar(k);
      root.position.set(-(box.min.x + size.x / 2) * k, -box.min.y * k, -(box.min.z + size.z / 2) * k);
      wrap.add(root);
      wrap.userData.size = size.clone().multiplyScalar(k);
      ready.set(name, wrap);
      return wrap;
    });
    pending.set(name, p);
  }
  return p;
}
/** Preload a list of models (default: all). */
export async function preloadModels(names: readonly ModelName[] = MODEL_NAMES): Promise<void> {
  await Promise.all(names.map((n) => loadModel(n).catch((e) => console.warn('[models] failed', n, e))));
}
export const modelReady = (name: ModelName) => ready.has(name);
/** Size (m) of a loaded model at its default height (undefined until loaded). */
export const modelSize = (name: ModelName): THREE.Vector3 | undefined => ready.get(name)?.userData.size;

export interface ModelOpts { /** target height (m); default the real-world height in MODELS */ h?: number; ink?: boolean; shadows?: boolean }
function fill(g: THREE.Group, tpl: THREE.Object3D, name: ModelName, o: ModelOpts) {
  const c = tpl.clone(true);
  if (o.h) c.scale.setScalar(o.h / MODELS[name].h);
  if (o.shadows === false) c.traverse((m) => { m.castShadow = false; });
  if (o.ink) addInk(c, 0x1a1210, 0.02, 2);
  g.add(c);
  g.userData.loaded = true;
}
/** A clone of a model: a Group with the model inside (base on y=0). Fills in asynchronously if not loaded yet. */
export function model(name: ModelName, o: ModelOpts = {}): THREE.Group {
  const g = new THREE.Group(); g.name = 'model:' + name; g.userData.model = name;
  const tpl = ready.get(name);
  if (tpl) fill(g, tpl, name, o);
  else loadModel(name).then((t) => fill(g, t, name, o)).catch((e) => console.warn('[models]', name, e));
  return g;
}
