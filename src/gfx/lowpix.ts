// Shared runtime for lowpix GLBs (the owner's modeller, repo symmetrical-goggles): low-poly meshes, a nearest-filtered
// atlas (pixel-hd or realistic PBR), one node per part (rigid-part rig, chain lofts for spines/tails) and baked clips.
// lowpix exports KHR_materials_unlit; SALTCROWN lights everything with a real sun + HDRI, so materials are rebuilt
// here as lit PBR (pixel albedo, high roughness). Owner: lead. Users: chars/bestiary (animals), chars/herokit (race parts,
// Ledger King, hero props).
//
//   const t = await loadLowpix('models/creatures/woolwyrm.glb', { tweak: (m, mesh) => { if (/belly/.test(mesh.name)) m.roughness = 0.95; } });
//   const inst = instanceLowpix(t); scene.add(inst.root); inst.play('idle'); ...; inst.mixer.update(dt);
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';

export interface LitOpts {
  /** default 0.85 (painted pixel albedo reads best fairly rough) */
  roughness?: number;
  /** default 0; set per part with tweak (brass, iron, claws) */
  metalness?: number;
  /** cast + receive shadows, default true */
  shadows?: boolean;
  /** 'auto' (default): keep the GLB sampler (lowpix pixel styles = crisp, realistic = smooth). 'pixel' | 'smooth' force it. */
  filter?: 'auto' | 'pixel' | 'smooth';
  /** Runs once per source material after the lit material is built: emissive lures, metal plates, wet skin... */
  tweak?: (mat: THREE.MeshStandardMaterial, mesh: THREE.Mesh) => void;
}

export interface LowpixTemplate {
  url: string;
  root: THREE.Object3D;
  clips: THREE.AnimationClip[];
  /** bind-pose bounds in model units */
  size: THREE.Vector3;
}

export interface LowpixInstance {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  /** Cross-fade to a clip. loop default true, fade default 0.15 s. Returns null if the clip is missing. */
  play(name: string, o?: { loop?: boolean; fade?: number; speed?: number; clamp?: boolean }): THREE.AnimationAction | null;
  current: THREE.AnimationAction | null;
  /** A rig part by node name (lowpix part id). */
  part(name: string): THREE.Object3D | undefined;
  dispose(): void;
}

const loader = new GLTFLoader();
const cache = new Map<string, Promise<LowpixTemplate>>();
const BASE = (import.meta.env?.BASE_URL ?? '/');
const resolve = (url: string) => (/^(https?:|\/|\.\/|blob:|data:)/.test(url) ? url : BASE + url);

function prepMap(t: THREE.Texture | null | undefined, srgb: boolean, pixel: boolean) {
  if (!t) return;
  // pixel-hd atlases stay crisp up close; realistic maps filter smoothly. Both get mips + anisotropy (no shimmer).
  if (pixel) t.magFilter = THREE.NearestFilter;
  else t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
}

function litFrom(src: THREE.Material, o: LitOpts): THREE.MeshStandardMaterial {
  const std = src as THREE.MeshStandardMaterial;
  // lowpix `realistic` (and Poly Haven GLBs) arrive as lit PBR: keep every map (normal, roughness, AO, emissive).
  if (std.isMeshStandardMaterial) {
    const pixel = o.filter === 'pixel';
    prepMap(std.map, true, pixel); prepMap(std.emissiveMap, true, pixel);
    for (const t of [std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap]) prepMap(t, false, pixel);
    if (o.roughness != null) std.roughness = o.roughness;
    if (o.metalness != null) std.metalness = o.metalness;
    return std;
  }
  // lowpix pixel styles arrive unlit (KHR_materials_unlit -> MeshBasicMaterial): rebuild as lit PBR.
  const s = src as THREE.MeshBasicMaterial;
  const pixel = o.filter !== 'smooth' && (s.map ? s.map.magFilter === THREE.NearestFilter : true);
  prepMap(s.map, true, pixel);
  return new THREE.MeshStandardMaterial({
    name: s.name,
    color: s.color ? s.color.clone() : new THREE.Color(0xffffff),
    map: s.map ?? null,
    roughness: o.roughness ?? 0.85,
    metalness: o.metalness ?? 0,
    transparent: s.transparent,
    opacity: s.opacity,
    alphaTest: s.alphaTest || (s.transparent ? 0.5 : 0),
    side: s.side,
    vertexColors: s.vertexColors,
  });
}

/** Load once (cached by url) and convert to lit PBR. Do not add template.root to a scene: use instanceLowpix(). */
export function loadLowpix(url: string, o: LitOpts = {}): Promise<LowpixTemplate> {
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(resolve(url)).then((gltf) => {
      const root = gltf.scene;
      const converted = new Map<string, THREE.MeshStandardMaterial>();
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const conv = (src: THREE.Material) => {
          let m = converted.get(src.uuid);
          if (!m) { m = litFrom(src, o); o.tweak?.(m, mesh); converted.set(src.uuid, m); }
          return m;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(conv) : conv(mesh.material);
        if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
        const sh = o.shadows !== false;
        mesh.castShadow = sh; mesh.receiveShadow = sh;
      });
      const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
      return { url, root, clips: gltf.animations, size };
    });
    cache.set(url, p);
  }
  return p;
}

export function preloadLowpix(urls: string[], o: LitOpts = {}) { return Promise.all(urls.map((u) => loadLowpix(u, o))); }

/** A posable, animatable copy. Geometry + materials are shared with the template (cheap); the rig is cloned. */
export function instanceLowpix(t: LowpixTemplate): LowpixInstance {
  const root = new THREE.Group();
  root.name = 'lowpix:' + t.url.split('/').pop();
  const model = cloneRig(t.root);
  root.add(model);
  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const c of t.clips) actions.set(c.name, mixer.clipAction(c));
  const inst: LowpixInstance = {
    root, mixer, actions, current: null,
    play(name, o = {}) {
      const a = actions.get(name);
      if (!a) return null;
      const fade = o.fade ?? 0.15;
      a.reset();
      a.setLoop(o.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      a.clampWhenFinished = o.clamp ?? o.loop === false;
      a.timeScale = o.speed ?? 1;
      a.enabled = true;
      if (inst.current && inst.current !== a) a.crossFadeFrom(inst.current, fade, false);
      else a.fadeIn(fade);
      a.play();
      inst.current = a;
      return a;
    },
    part: (name) => model.getObjectByName(name),
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(model); root.removeFromParent(); },
  };
  return inst;
}
