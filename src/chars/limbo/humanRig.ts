// Limbo Phobia's HumanRig at its latest (owner's fictional-octo-train@2cc4367 src/entities/humanRig.ts) for SALTCROWN:
// the low-poly people body (src/chars/limbo/gg: Gacha Garage people -> Limbo port) built and painted into the rig's own
// texture page exactly as Limbo does it (same segments, same texel density, same painters, Nearest page, no mips),
// the painted animated face (expressions, blinks, eye darts, talking), the secondary bones (coat tails, hair, badge),
// the HumanAnimator / Ragdoll stack. SALTCROWN changes: a lit MeshStandardMaterial (Limbo's facet modulation ported to
// PBR) instead of the zone light-grid Lambert, the proportion pass (races: giants, the tiny round cook, long-legged
// skyborn) applied to the built body, scaled-rig ragdolls, a head-hide hook for race heads. Stripped: cosmetics,
// cyberware, limb-loss gear, outlines, the hazmat gloss and glitch shaders.
import * as THREE from 'three';
import { BONES, BoneName, BONE_PARENT, BI, Dims, rigDims, PAGE } from './humanModel';
import { loadFabrics, fabricUniforms, FABRIC_PARS, FABRIC_MAP, FABRIC_ROUGH, FABRIC_NORMAL } from './fabric';
import { makePageTexture, EYE_COLORS } from './humanPaint';
import { GGSkin } from './gg/skin';
import { specOf, type SpecOverrides } from './gg/spec';
import { SEC_BONES, SEC_PARENT, type SecBone, type BoneKey } from './gg/types';
import { EXPRESSIONS } from './gg/face';
import { outfitShape } from './humanClothes';
import { HumanAnimator, AnimInput, EMOTES } from './humanAnim';
import { legDimsFrom } from './humanGait';
import { Ragdoll, RagWorld } from './humanRagdoll';
import { reshapeBody, type Proportions } from './reshape';
import './combatAnims';
import './motionAnims';

export type JointName =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'uarmL' | 'farmL' | 'handL' | 'uarmR' | 'farmR' | 'handR'
  | 'thighL' | 'shinL' | 'footL' | 'thighR' | 'shinR' | 'footR';

export const JOINTS: JointName[] = ['hips', 'spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];

export type HairStyle = 'short' | 'long' | 'buzz' | 'bald' | 'ponytail' | 'curly' | 'bob' | string;
export type FacialHair = 'none' | 'stubble' | 'moustache' | 'goatee' | 'beard' | string;

export interface Appearance {
  skin: number;
  hair: number;
  hairStyle: HairStyle;
  face: number;           // 0..5 face variant (0..3 in old saves)
  build: 'slim' | 'average' | 'broad' | 'stocky' | 'heavy';
  height: number;         // 0.94 .. 1.06 scale
  beard?: boolean;        // legacy: full beard
  /** 0 = masculine .. 1 = feminine proportions (default 0.3) */
  bodyShape?: number;
  eyeColor?: number;
  facialHair?: FacialHair;
  /** 0..1 */
  freckles?: number;
  /** 0..3 small facial scars */
  scars?: number;
  /** 0..1 age lines */
  age?: number;
}

export interface LookPart {
  tex: string; color: number; sleeve?: 'none' | 'cap' | 'short' | 'long';
  /** item key that produced this look (picks shape variants) */
  item?: string;
  /** 0..1 blood soaked into the garment */
  blood?: number;
  /** 0..1 wear (1 - condition): frays and holes */
  wear?: number;
  /** SALTCROWN: trim / second colour (braid, facings, buttons) and a third (lining, cockade) */
  color2?: number; color3?: number;
}
/** hat kinds: Limbo's (cap, beanie, hardhat, helmet, riot) and SALTCROWN's pirate hats */
export type HatKind = 'cap' | 'beanie' | 'hardhat' | 'helmet' | 'riot' | 'tricorn' | 'bicorne' | 'strawWide' | 'chef' | 'bandana' | 'hood' | 'flatcap';
export interface Outfit {
  torso?: LookPart;       // innermost visible top
  torsoOuter?: LookPart;  // jacket/coat (drawn over torso)
  legs?: LookPart;
  legsKind?: 'pants' | 'shorts' | 'skirt';
  feet?: LookPart;
  hands?: LookPart;
  head?: LookPart & { hat?: HatKind };
  eyes?: LookPart;
  face?: LookPart;
  back?: LookPart & { size?: number };
  /** wrist monitor / watch on the left wrist */
  wrist?: LookPart;
  /** SALTCROWN: a wide belt with a buckle over everything at the waist */
  belt?: LookPart;
  /** SALTCROWN: a cloth sash knotted at the hip */
  sash?: LookPart;
  /** SALTCROWN: a wooden peg below this knee */
  peg?: 'L' | 'R';
  /** SALTCROWN: a leather patch over this eye */
  eyepatch?: 'L' | 'R';
  /** SALTCROWN: race features built into the body (muzzles, ears, tails, folded wings, brass head furniture) */
  race?: RaceDress;
  /** visible condition (blood, bandages, splints, wet, dirt, pallor) */
  cond?: RigCondition;
}

/**
 * SALTCROWN race features in Limbo's kit (chamfered prisms painted on the page): the interim parts every race shows
 * until HEROKIT's GLB parts replace them (src/chars/character.ts drops a feature once its part has loaded).
 */
export interface RaceDress {
  /** beastkin muzzle / beak */
  snout?: 'boar' | 'crow' | 'raccoon' | 'dog' | 'cat' | '';
  ears?: 'boar' | 'tuft' | 'round' | 'pointed' | '';
  tail?: 'curl' | 'fan' | 'ringed' | 'bushy' | '';
  tusks?: boolean;
  /** fur (or feathers) and its second colour (raccoon mask and rings, crow feather tips) */
  fur?: number; fur2?: number;
  /** a gilded beak (the Gilded Gull) */
  gilded?: boolean;
  /** skyborn: folded wings on the back (feather colour, tip colour) */
  wings?: { col: number; tip: number } | null;
  /** cogborn: a riveted brass faceplate (screen: a dark glass screen with glowing eyes; else a visor slit), antenna, back boiler */
  cog?: { screen: boolean; antenna: boolean; glow: number; brass: number; boiler: boolean } | null;
}

/** Visible condition. Body part keys as in items (head, neck, torso_u, torso_l, groin, uarm_l, ..., foot_r). */
export interface RigCondition {
  blood?: Record<string, number>;
  bandage?: Record<string, number>;
  splint?: string[];
  bruise?: Record<string, number>;
  cut?: Record<string, number>;
  bleeding?: Record<string, number>;
  /** 0..3 */
  wet?: number; dirt?: number; pale?: number; corrupt?: number;
  /** baked facial expression */
  expr?: '' | 'pain' | 'fear';
  /** severed body parts: the mesh drops them */
  sev?: string[];
}

export const SKIN_TONES = [0xf3d2b8, 0xe8b98f, 0xd39b6c, 0xb67a4c, 0x8d5634, 0x5e3a24];
export const HAIR_COLORS = [0x1c1612, 0x3b2a1e, 0x6a4628, 0x9c7a46, 0xd8c08a, 0xa8a49e, 0x8a3a1c, 0xe8e2d6];
export { EYE_COLORS, EMOTES };
export const FACE_VARIANTS = 6;

/** Fill in defaults for appearance fields older saves don't have (returns a new object). */
export function normalizeAppearance(a: Partial<Appearance>): Appearance {
  const fh = a.beard === false && a.facialHair === 'beard' ? 'none' : a.beard && (!a.facialHair || a.facialHair === 'none') ? 'beard' : a.facialHair || 'none';
  return {
    ...a,
    skin: a.skin ?? SKIN_TONES[1], hair: a.hair ?? HAIR_COLORS[1], hairStyle: a.hairStyle ?? 'short', face: ((a.face ?? 0) % FACE_VARIANTS + FACE_VARIANTS) % FACE_VARIANTS,
    build: a.build ?? 'average', height: clampN(a.height ?? 1, 0.85, 1.15), beard: fh === 'beard',
    bodyShape: clampN(a.bodyShape ?? 0.3, 0, 1), eyeColor: a.eyeColor, facialHair: fh, freckles: clampN(a.freckles ?? (a.face === 3 ? 0.5 : 0), 0, 1),
    scars: Math.round(clampN(a.scars ?? 0, 0, 3)), age: clampN(a.age ?? 0, 0, 1),
  };
}
const clampN = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

// ------------------------------------------------------------------ material (realistic lit, faceted low-poly)
/**
 * Limbo's facet modulation (humanRig FACET_GLSL) on the PBR light loop: the indirect light (ambient, hemisphere,
 * environment) is modulated per polygon against a fixed overhead key, so the planes of the face, the folds of the
 * clothes and the chamfers of the boots read even in flat shade. `normal` is the flat-shaded view-space facet normal.
 */
const FACET_GLSL = /* glsl */`
{
  vec3 fN = normal;
  vec3 fK = normalize((viewMatrix * vec4(-0.38, 0.8, 0.46, 0.0)).xyz);
  float fk = dot(fN, fK);
  float fr = 1.0 - abs(dot(fN, geometryViewDir));
  float facet = clamp(0.82 + 0.24 * fk + 0.06 * dot(fN, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) - 0.08 * fr * fr, 0.42, 1.3);
  irradiance *= facet;
  #if defined( USE_ENVMAP ) && defined( STANDARD )
  iblIrradiance *= facet;
  #endif
}
`;
export interface RigUniforms { uFlash: { value: THREE.Vector4 }; uWet: { value: number } }
export function rigMaterial(map: THREE.Texture, u: RigUniforms, o: { metal?: number; rough?: number } = {}): THREE.MeshStandardMaterial {
  // alphaTest: the ragged tips of the hair shells are cut out of the painted page
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, flatShading: true, alphaTest: 0.5, roughness: o.rough ?? 0.84, metalness: o.metal ?? 0 });
  loadFabrics();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFlash = u.uFlash; sh.uniforms.uWet = u.uWet;
    sh.uniforms.fabArr = fabricUniforms.fabArr; sh.uniforms.fabOn = fabricUniforms.fabOn;
    // real-fabric detail (fabric.ts): the layer id rides in the page alpha, tiled on the faces' metric coordinates
    sh.vertexShader = 'attribute vec2 aDet;\nvarying vec2 vDet;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vDet = aDet;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uFlash; uniform float uWet;\n' + FABRIC_PARS)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + FABRIC_MAP + '\n diffuseColor.rgb *= mix(1.0, 0.62, uWet);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + FABRIC_ROUGH + '\n roughnessFactor = mix(roughnessFactor, 0.3, uWet);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FABRIC_NORMAL)
      .replace('#include <lights_fragment_end>', FACET_GLSL + '#include <lights_fragment_end>')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, uFlash.rgb, uFlash.a);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'saltcrown-limbo-gg-3';
  return m;
}

export interface WoundPoint { part: string; pos: THREE.Vector3; rate: number }
export type HeldGrip = 'perp' | 'along' | 'auto' | 'raw';

/** Re-seat an item mesh so it sits in a closed fist (Limbo's orientHeld). Item models: handle toward -x, business end +x. */
function orientHeld(obj: THREE.Object3D, grip: HeldGrip, k: number): THREE.Object3D {
  let src: THREE.Mesh | null = null;
  obj.traverse((o) => { if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh; });
  const m = src as THREE.Mesh | null;
  if (!m) return obj;
  const geo = m.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const size = new THREE.Vector3(); bb.getSize(size);
  const L = Math.max(size.x, size.y, size.z);
  const long = size.x >= size.y && size.x >= size.z ? 'x' : size.z >= size.y ? 'z' : 'y';
  if (grip === 'auto') grip = L > 0.22 ? 'perp' : 'small' as HeldGrip;
  const toX = new THREE.Matrix4();
  if (long === 'y') toX.makeRotationZ(-Math.PI / 2);
  else if (long === 'z') toX.makeRotationY(Math.PI / 2);
  const box = bb.clone().applyMatrix4(toX);
  const holder = new THREE.Group();
  const mesh = new THREE.Mesh(geo, m.material);
  mesh.castShadow = true;
  if ((grip as string) === 'small') {
    const c = new THREE.Vector3(); bb.getCenter(c);
    mesh.position.copy(c).multiplyScalar(-1);
    holder.add(mesh);
    holder.position.set(0, 0.01, 0.01);
    return holder;
  }
  const gx = box.min.x + (box.max.x - box.min.x) * (L > 0.3 ? 0.2 : 0.3);
  const gy = (box.min.y + box.max.y) / 2 - (grip === 'along' ? (box.max.y - box.min.y) * 0.25 : 0);
  const gz = (box.min.z + box.max.z) / 2;
  const place = new THREE.Matrix4().makeTranslation(-gx, -gy, -gz).multiply(toX);
  const orient = new THREE.Matrix4();
  if (grip === 'along') orient.makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0));
  else {
    const d = new THREE.Vector3(0, -0.28, 0.96).normalize();
    const up = new THREE.Vector3(-k, 0, 0);
    const z = new THREE.Vector3().crossVectors(d, up).normalize();
    up.crossVectors(z, d).normalize();
    orient.makeBasis(d, up, z);
  }
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(orient).multiply(place);
  holder.add(mesh);
  return holder;
}

export interface RigOpts {
  /** paint resolution multiple: 1 = Limbo's in-world page (256), 2 = its hd preview page (512) */
  paint?: number;
  /** Limbo's hd preview rig (paint 2) */
  hd?: boolean;
  /** secondary bones (coat tails, long hair, badge); default on */
  secondary?: boolean;
  /** body mesh level of detail (0 sculpted, 1 coarse: crowds) */
  lod?: number;
  /** body height multiple for the bone layout (0.85..1.15); scale the root for giants / tiny folk */
  height?: number;
  metal?: number; rough?: number;
  /** proportion pass applied to the built body (src/chars/limbo/reshape.ts) */
  proportions?: Proportions;
  /** spec tweaks (make-up, bust, hair volume...) */
  gg?: SpecOverrides;
  /** the outfit to build with (saves building the default one first) */
  outfit?: Outfit;
}

/**
 * A person: one skinned low-poly mesh (Limbo's gg body: ~2-3k triangles, one draw call) on the classic joint
 * hierarchy, textured from its own painted page. Joints are plain Groups (`j`) posed with Euler angles; held items
 * hang on heldR / heldL.
 */
export class HumanRig {
  root = new THREE.Group();
  /** body pivot (rotated for lying / swimming poses) */
  body = new THREE.Group();
  j = {} as Record<JointName, THREE.Group>;
  /** all skeleton nodes including finger / eyelid bones */
  bones = {} as Record<BoneName, THREE.Group>;
  heldR = new THREE.Group();
  heldL = new THREE.Group();
  backSlot = new THREE.Group();
  app: Appearance;
  outfit: Outfit = {};
  s: number;
  material: THREE.MeshStandardMaterial;
  uniforms: RigUniforms = { uFlash: { value: new THREE.Vector4(1, 1, 1, 0) }, uWet: { value: 0 } };
  anim = new HumanAnimator();
  readonly emotes: readonly string[] = EMOTES;
  /** triangles in the current body mesh */
  tris = 0;
  /** measurements the body is built from (rigDims) */
  baseDims: Dims;
  /** measurements of the posed skeleton (after the proportion pass) */
  dims: Dims;
  readonly mesh: THREE.SkinnedMesh;
  private skeleton: THREE.Skeleton;
  private page: { tex: THREE.DataTexture; data: Uint8Array };
  /** the low-poly people mesh + paint: builds the body, paints the page, animates the face */
  readonly gg: GGSkin;
  ggOverrides: SpecOverrides = {};
  private geoKey = ''; private texKey = '';
  private sole = 0;
  private seed: number;
  private o: RigOpts;
  /** secondary bones (coat tails, hair, badge, bust, pack) */
  private sec: Record<SecBone, THREE.Group> | null = null;
  private secY = 0;
  private piv: Partial<Record<SecBone, number[]>> = {};
  private spr = { px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, init: false, coat: 0, coatV: 0, spread: 1, bx: 0, bz: 0, bvx: 0, bvz: 0, uy: 0, uz: 0, uvy: 0, uvz: 0 };
  /** keep the eyes at least this closed (sleep, knocked out) */
  lidsHold = 0;
  /** the human head is hidden (a race head rides the head bone instead); the neck stays */
  private headHidden = false;
  ragdoll: Ragdoll | null = null;
  ragW = 0;
  ragWorld: RagWorld | null = null;
  private ragRecover = Infinity;
  private flat = { y: 0, ground: (_x: number, _z: number) => this.flat.y };
  lod: number;

  constructor(app: Appearance, opts: RigOpts = {}) {
    this.o = opts;
    this.lod = opts.lod ?? 0;
    const pk = opts.paint ?? (opts.hd ? 2 : 1);
    this.page = makePageTexture(PAGE * pk);
    this.gg = new GGSkin(pk, this.page);
    if (opts.gg) this.ggOverrides = opts.gg;
    this.app = normalizeAppearance(app);
    this.s = this.app.height;
    this.seed = hashApp(this.app);
    this.material = rigMaterial(this.page.tex, this.uniforms, opts);
    this.root.add(this.body);
    for (const b of BONES) { const g = new THREE.Group(); g.name = b; this.bones[b] = g; }
    for (const b of BONES) { const p = BONE_PARENT[b]; (p ? this.bones[p] : this.body).add(this.bones[b]); }
    for (const jn of JOINTS) this.j[jn] = this.bones[jn];
    if (opts.secondary !== false) {
      this.sec = {} as Record<SecBone, THREE.Group>;
      for (const b of SEC_BONES) { const g = new THREE.Group(); g.name = b; this.bones[SEC_PARENT[b]].add(g); this.sec[b] = g; }
    }
    this.baseDims = this.makeDims();
    this.dims = this.baseDims;
    this.placeBones();
    this.j.handR.add(this.heldR);
    this.j.handL.add(this.heldL);
    this.j.chest.add(this.backSlot);
    this.placeAttach();
    this.mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), this.material);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.onAfterRender = () => { this.gg.fullPending = false; };
    this.body.add(this.mesh);
    this.skeleton = this.makeSkeleton();
    this.mesh.bind(this.skeleton, new THREE.Matrix4());
    this.setOutfit(opts.outfit ?? {});
  }

  private makeDims(): Dims { return rigDims({ ...this.app, height: clampN(this.o.height ?? this.app.height, 0.85, 1.15) }); }
  private placeBones() { for (const b of BONES) { const o = this.dims.off[b]; this.bones[b].position.set(o[0], o[1], o[2]); } }
  private placeAttach() {
    const s = this.dims.s;
    this.heldR.position.set(0.008 * s, -0.078 * s, 0.006 * s);
    this.heldL.position.set(-0.008 * s, -0.078 * s, 0.006 * s);
    this.backSlot.position.set(0, 0.1 * s, -0.14 * s * this.dims.mass);
  }
  private makeSkeleton() {
    // bind pose: bones are pure translations from the body origin
    const inv = BONES.map((b) => { const r = this.dims.rest[b]; return new THREE.Matrix4().makeTranslation(-r[0], -r[1], -r[2]); });
    const bones = BONES.map((b) => this.bones[b]) as THREE.Object3D[];
    if (this.sec) for (const b of SEC_BONES) { bones.push(this.sec[b]); inv.push(new THREE.Matrix4()); }
    const sk = new THREE.Skeleton(bones as unknown as THREE.Bone[], inv);
    this.placeSecondary(sk);
    return sk;
  }
  /** bind matrices + bone offsets for the current dims (after the proportion pass) */
  private syncBind() {
    BONES.forEach((b, i) => { const r = this.dims.rest[b]; this.skeleton.boneInverses[i].makeTranslation(-r[0], -r[1], -r[2]); });
    this.placeBones();
    this.placeAttach();
    this.placeSecondary();
  }
  /** pivots of the secondary bones (the root of a ponytail, the waist for coat tails...) */
  private placeSecondary(sk = this.skeleton) {
    if (!this.sec) return;
    const d = this.dims, s = d.s, r = d.rest;
    const def: Record<SecBone, number[]> = {
      pack: [0, 1.42 * s, -0.14 * s], hair: [0, r.head[1] + 0.03 * s, r.head[2] - 0.05 * s], coat: [0, r.spine[1] + 0.02 * s, 0],
      badge: [0, r.neck[1] - 0.02 * s, 0.07 * s], bust: [0, r.chest[1] + 0.08 * s, 0.06 * s],
    };
    SEC_BONES.forEach((b, i) => {
      const p = this.piv[b] ?? def[b], par = r[SEC_PARENT[b]];
      this.sec![b].position.set(p[0] - par[0], p[1] - par[1], p[2] - par[2]);
      if (b === 'pack') this.secY = p[1] - par[1];
      if (b === 'bust') this.sec!.bust.userData.base = this.sec!.bust.position.clone();
      sk.boneInverses[BONES.length + i].makeTranslation(-p[0], -p[1], -p[2]);
    });
  }
  /** skeleton index of a segment's bone (secondary bones fall back to their parent without them) */
  private boneIndex = (b: BoneKey): number => {
    const si = (SEC_BONES as readonly string[]).indexOf(b);
    if (si >= 0) return this.sec ? BONES.length + si : BI[SEC_PARENT[b as SecBone]];
    return BI[b as BoneName];
  };
  /** the bone a skin index follows for the proportion pass */
  private boneOfIndex = (i: number): BoneName | undefined => (i < BONES.length ? BONES[i] : SEC_PARENT[SEC_BONES[i - BONES.length]]);

  // ---------------- SALTCROWN: an HD head / hands (src/chars/hd) cover the painted ones; their triangles leave the index
  private hdWant = { head: false, hands: false };
  private hdOn = false;
  private idxFull: THREE.BufferAttribute | null = null;
  private idxHD: THREE.BufferAttribute | null = null;
  /** skeleton index of a bone name (rig bones, fingers, lids, secondary bones) */
  boneIdx(b: string): number { return this.boneIndex(b as BoneKey); }
  /** the bone a skeleton index follows for the proportion pass */
  get boneOf(): (i: number) => BoneName | undefined { return this.boneOfIndex; }
  /** the shared skeleton (other skinned meshes bind to it) */
  get skel(): THREE.Skeleton { return this.skeleton; }
  /** the proportion pass this body was built with */
  get proportions(): Proportions | undefined { return this.o.proportions; }
  /** the painted hat's refit onto an HD head while `hdActive` (src/chars/hd: HatFit); null: the hat stays as built */
  setHatFit(f: { y0: number; z0: number; z1: number; k: number } | null) { this.hatFitP = f; this.fitHat(false); this.applyHD(); }
  private hatFitP: { y0: number; z0: number; z1: number; k: number } | null = null;
  private hatOrig: Float32Array | null = null;
  private hatFitted = false;
  private fitHat(on: boolean) {
    if (on === this.hatFitted) return;
    const geo = this.mesh.geometry, pos = geo.getAttribute('position') as THREE.BufferAttribute, hv = this.gg.hatV, f = this.hatFitP;
    if (!hv.length || hv.length !== pos.count || (on && !f)) return;
    if (!this.hatOrig) {
      let n = 0;
      for (let i = 0; i < hv.length; i++) if (hv[i]) n++;
      this.hatOrig = new Float32Array(n * 3);
      for (let i = 0, j = 0; i < hv.length; i++) if (hv[i]) { this.hatOrig[j++] = pos.getX(i); this.hatOrig[j++] = pos.getY(i); this.hatOrig[j++] = pos.getZ(i); }
    }
    const o = this.hatOrig;
    for (let i = 0, j = 0; i < hv.length; i++) {
      if (!hv[i]) continue;
      const x = o[j++], y = o[j++], z = o[j++];
      if (on && f) pos.setXYZ(i, x * f.k, f.y0 + (y - f.y0) * f.k, f.z1 + (z - f.z0) * f.k); else pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    this.hatFitted = on;
  }
  /** which painted parts an HD head replaces while `hdActive` */
  setHDParts(head: boolean, hands: boolean) { this.hdWant = { head, hands }; this.idxHD = null; this.applyHD(); }
  /** swap the painted head / hands out (HD near) or back in (HD far / off) */
  set hdActive(v: boolean) { if (v === this.hdOn) return; this.hdOn = v; this.applyHD(); }
  get hdActive() { return this.hdOn; }
  private applyHD() {
    const geo = this.mesh.geometry;
    if (!this.idxFull) return;
    const on = this.hdOn && (this.hdWant.head || this.hdWant.hands);
    if (on && !this.idxHD) {
      const bones = new Set<number>();
      if (this.hdWant.head) { bones.add(BI.head); bones.add(BI.lids); if (this.sec) bones.add(BONES.length + SEC_BONES.indexOf('hair')); }
      if (this.hdWant.hands) for (const sd of ['L', 'R']) for (const b of ['hand', 'fing1', 'fing2', 'thumb']) bones.add(BI[(b + sd) as BoneName]);
      this.idxHD = hiddenIndex(geo, this.idxFull, bones, this.hdWant.head ? this.gg.hatV : null);
    }
    geo.setIndex(on ? this.idxHD : this.idxFull);
    this.fitHat(on && this.hdWant.head && !!this.hatFitP);
    const paint = !(on && this.hdWant.head);
    if (paint && !this.gg.paintFaces) this.gg.invalidateFace();
    this.gg.paintFaces = paint;
  }

  /** Change the body / face (rebuilds the mesh and texture). */
  setAppearance(app: Appearance) {
    this.app = normalizeAppearance(app);
    this.s = this.app.height;
    this.seed = hashApp(this.app);
    this.baseDims = this.makeDims();
    this.dims = this.baseDims;
    this.syncBind();
    this.geoKey = ''; this.texKey = '';
    this.setOutfit(this.outfit);
  }
  /** Change the proportion pass (rebuilds the mesh). */
  setProportions(p: Proportions | undefined) { this.o.proportions = p; this.geoKey = ''; this.setOutfit(this.outfit); }

  /** Rebuild the body for an outfit (cheap when nothing visible changed). */
  setOutfit(o: Outfit) {
    this.outfit = o || {};
    const full = withDefaults(this.outfit);
    const sh = outfitShape(full);
    const cond = this.outfit.cond || {};
    const spec = specOf(this.app, full, this.baseDims, this.seed, cond, this.ggOverrides);
    const D = spec.dress;
    const appKey = JSON.stringify(this.app);
    const shapeKey = JSON.stringify([D.top?.kind, D.top?.sleeve, D.outer?.kind, D.outer?.sleeve, D.bottom?.kind, D.legsKind, D.feet?.kind, D.hands?.kind, D.hat?.kind, D.mask?.kind, D.back?.kind, D.back?.size, !!D.wrist, D.suit, D.hatFlat, D.peg, D.sash ? 1 : 0, this.ggOverrides]);
    const severed = new Set(cond.sev || []);
    const gk = this.lod + appKey + shapeKey + [...severed].sort().join(',') + JSON.stringify(this.o.proportions || 0) + (this.headHidden ? (this.keepHat ? 'Hh' : 'H') : '');
    const { cond: _c, ...looks } = full;
    void _c;
    const condKey = JSON.stringify({ ...cond, bleeding: undefined, sev: undefined });
    const tk = appKey + JSON.stringify(looks) + condKey + JSON.stringify(this.ggOverrides);
    if (gk !== this.geoKey) {
      this.geoKey = gk;
      this.texKey = '';
      const geo = this.gg.build(spec, this.baseDims, severed, this.lod, this.boneIndex);
      // uvs: Limbo's world material samples the page with v flipped; a plain map wants the page row directly
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
      this.piv = {};
      for (const [b, p] of Object.entries(this.gg.plan?.pivots ?? {})) this.piv[b as SecBone] = [...(p as number[])];
      if (this.o.proportions) {
        const pts = Object.entries(this.piv).map(([b, p]) => ({ bone: SEC_PARENT[b as SecBone], p: p as number[] }));
        this.dims = reshapeBody(geo, this.baseDims, this.o.proportions, this.boneOfIndex, pts);
      } else this.dims = this.baseDims;
      if (this.headHidden) hideBones(geo, new Set([BI.head, BI.lids, ...(this.sec ? [BONES.length + SEC_BONES.indexOf('hair')] : [])]), this.keepHat ? this.gg.hatV : null);
      this.syncBind();
      const old = this.mesh.geometry;
      this.mesh.geometry = geo;
      old.dispose();
      this.idxFull = geo.getIndex() as THREE.BufferAttribute; this.idxHD = null;
      this.hatOrig = null; this.hatFitted = false;
      if (this.hdOn) this.applyHD();
      this.tris = this.gg.tris;
      this.sole = spec.sole;
      this.anim.dims = legDimsFrom(this.dims, this.sole);
      this.backSlot.position.z = -(0.14 + (sh.back ? 0.16 * sh.back : 0)) * this.dims.s * this.dims.mass;
    }
    if (tk !== this.texKey) {
      this.texKey = tk;
      const baseKey = appKey + JSON.stringify(looks) + JSON.stringify(this.ggOverrides) + (cond.pale ?? 0) + (cond.expr || '');
      this.gg.paintAll(spec, this.app, cond, baseKey);
    }
  }
  /** Update only the visible condition (blood, bandages, wet...). */
  setCondition(c: RigCondition | undefined) { this.setOutfit({ ...this.outfit, cond: c }); }
  /** the painted page (for race overlays: scales, rust, feathers...) */
  get pageData() { return this.page.data; }
  get pageSize() { return PAGE * this.gg.k; }
  get pageTexture() { return this.page.tex; }
  /** upload the whole page after editing pageData */
  refreshPage() { this.page.tex.clearUpdateRanges(); this.page.tex.needsUpdate = true; this.gg.fullPending = true; }
  /** the visible skinned body mesh */
  get skin(): THREE.SkinnedMesh { return this.mesh; }
  /**
   * Hide the human head (cranium, face, hair, hats, ears, beard: everything skinned to the head) and keep the neck,
   * so a race head (HEROKIT) can ride the head bone instead.
   */
  setHeadHidden(v: boolean, keepHat = true) { if (v === this.headHidden && keepHat === this.keepHat) return; this.headHidden = v; this.keepHat = keepHat; this.geoKey = ''; this.setOutfit(this.outfit); }
  private keepHat = true;
  get headIsHidden() { return this.headHidden; }

  /**
   * SALTCROWN: the dressed body's surface around the waist and chest, in unit-body metres (rig units / dims.s) from the
   * hips joint: half width at the waist, how far the back and belly stand out, and the chest's front. Hand-contact poses
   * (hands on hips, behind the back, folded arms) aim the wrists at these. Measured once per geometry.
   */
  bodyExtents(): { waistX: number; back: number; front: number; chestFront: number } {
    const geo = this.mesh.geometry;
    if (this.extKey === this.geoKey && this.ext) return this.ext;
    const P = geo.getAttribute('position'), SI = geo.getAttribute('skinIndex');
    const d = this.dims, s = d.s, hy = d.rest.hips[1], cy = d.rest.chest[1];
    const trunk = new Set<number>([BI.hips, BI.spine, BONES.length + SEC_BONES.indexOf('coat')]);
    const chest = new Set<number>([BI.chest, BONES.length + SEC_BONES.indexOf('bust')]);
    let wx = 0.1 * s, bk = 0.08 * s, fr = 0.08 * s, cf = 0.1 * s;
    if (P && SI) for (let i = 0; i < P.count; i++) {
      const b = SI.getX(i), y = P.getY(i);
      if (trunk.has(b) && y > hy + 0.02 * s && y < hy + 0.16 * s) {
        const x = Math.abs(P.getX(i)), z = P.getZ(i);
        if (x > wx) wx = x;
        if (-z > bk) bk = -z;
        if (z > fr) fr = z;
      } else if (chest.has(b) && y > cy && y < cy + 0.14 * s) { const z = P.getZ(i); if (z > cf) cf = z; }
    }
    this.ext = { waistX: wx / s, back: bk / s, front: fr / s, chestFront: (cf - 0) / s };
    this.extKey = this.geoKey;
    return this.ext;
  }
  private ext: { waistX: number; back: number; front: number; chestFront: number } | null = null;
  private extKey = '';

  // ------------------------------------------------------------------ the face (painted, animated)
  /** neutral, smile, happy, grin, surprised, sad, angry, sleepy, pain, fear, think, wink, cool, dead (aliases wow, mad, scared, hurt...). hold: seconds, 0 = until changed. */
  setExpression(name: string, hold = 0) { this.gg.setExpression(name, hold); }
  get expression() { return this.gg.expr; }
  /** move the mouth as if speaking for `sec` seconds (0 stops) */
  talk(sec = 1.5) { this.gg.talk(sec); }
  set talking(v: boolean) { this.gg.talking = v; }
  get talking() { return this.gg.talking; }
  /** eye direction on the painted face (-2..2 sideways, -1..2 down) */
  lookEyes(x: number, y: number) { this.gg.look[0] = x; this.gg.look[1] = y; }
  /** faces animate (blinks, expressions, talking) unless switched off (crowds, far NPCs) */
  set faceAnim(v: boolean) { this.gg.animateFace = v; }
  static readonly EXPRESSIONS = Object.keys(EXPRESSIONS);

  /**
   * Place an item mesh in a hand (null clears). grip: 'perp' through the fist out of the thumb side (blades, tools),
   * 'along' the forearm (guns), 'auto' by size, 'raw' untouched.
   */
  hold(side: 'R' | 'L', mesh: THREE.Object3D | null, grip: HeldGrip = 'auto') {
    const g = side === 'R' ? this.heldR : this.heldL;
    g.clear();
    if (!mesh) return;
    g.add(grip === 'raw' ? mesh : orientHeld(mesh, grip, side === 'R' ? -1 : 1));
  }

  /** Apply a pose (Euler angles per joint, radians) */
  applyPose(p: Pose) {
    for (const k of JOINTS) {
      const r = p[k], g = this.j[k];
      if (r) g.rotation.set(r[0], r[1], r[2]); else g.rotation.set(0, 0, 0);
    }
    // poses are authored for Limbo's human (hip joint ~0.94 m): root offsets follow this body's leg length
    const lk = (this.dims.hipY + this.sole) / 0.94;
    this.j.hips.position.set((p.rootX ?? 0) * lk, this.dims.hipY + this.sole + (p.rootY ?? 0) * lk, (p.rootZ ?? 0) * lk);
    this.body.rotation.set(p.bodyPitch ?? 0, p.bodyYaw ?? 0, p.bodyRoll ?? 0);
    this.body.position.y = (p.bodyY ?? 0) * lk;
    for (const [side, k] of [['L', 1], ['R', -1]] as const) {
      const g = clampN((side === 'L' ? p.gripL : p.gripR) ?? 0.3, 0, 1);
      this.bones[('fing1' + side) as BoneName].rotation.set(0, 0, -k * g * 1.45);
      this.bones[('fing2' + side) as BoneName].rotation.set(0, 0, -k * g * 1.6);
      this.bones[('thumb' + side) as BoneName].rotation.set(g * 0.5, k * g * 0.6, -k * g * 0.55);
    }
    // blinks are painted on the face
    this.gg.blink = Math.max(p.blink ?? 0, this.lidsHold);
    const E = this.sec;
    if (E) {
      const a = p.pack, h = p.hair;
      if (a) E.pack.rotation.set(a[0], a[1], a[2]); else E.pack.rotation.set(0, 0, 0);
      E.pack.position.y = this.secY + (p.packY ?? 0);
      if (h) E.hair.rotation.set(h[0], h[1], h[2]); else E.hair.rotation.set(0, 0, 0);
    }
  }

  /** Advance the painted face for rigs posed with applyPose() directly. */
  faceTick(dt: number) { this.gg.update(dt); }

  /** Animate with the rig's own animator and apply the pose. */
  animate(dt: number, input: AnimInput) {
    this.anim.holdBlend = !!this.ragdoll?.active;
    const pose = this.anim.update(dt, input);
    this.applyPose(pose);
    const T = this.tilt;
    if (T[0] || T[1]) {
      T[2] += dt;
      const u = Math.min(1, Math.max(0, (T[2] - T[3]) / T[4])), k = 1 - u * u * (3 - 2 * u);
      if (k <= 0) { T[0] = 0; T[1] = 0; }
      else { this.body.rotation.x += T[0] * k; this.body.rotation.z += T[1] * k; }
    }
    if (this.ragdoll?.active) this.driveRagdoll(dt);
    this.secondary(dt);
    this.gg.update(dt);
    return pose;
  }
  /** the ground under a lying body is not flat: tilt the whole body by (pitch, roll), held then faded */
  setTilt(pitch: number, roll: number, hold = 0.4, fade = 0.9) { this.tilt[0] = pitch; this.tilt[1] = roll; this.tilt[2] = 0; this.tilt[3] = hold; this.tilt[4] = Math.max(0.05, fade); }
  private tilt = new Float32Array([0, 0, 0, 0, 1]);

  /** coat tails follow the thighs and flap, the badge hangs plumb and swings, a soft bust bounces a little */
  private secondary(dt: number) {
    const E = this.sec;
    if (!E || dt <= 0) return;
    const S = this.spr, h = Math.min(dt, 0.05);
    this.root.updateWorldMatrix(true, false);
    const me = this.root.matrixWorld.elements;
    const hp = this.j.hips.position;
    const x = me[12] + hp.x, y = me[13] + hp.y + this.body.position.y, z = me[14] + hp.z;
    if (!S.init) { S.px = x; S.py = y; S.pz = z; S.init = true; }
    const vx = (x - S.px) / h, vy = (y - S.py) / h, vz = (z - S.pz) / h;
    S.px = x; S.py = y; S.pz = z;
    const cl = (v: number, m: number) => (v < -m ? -m : v > m ? m : v);
    const ax = cl((vx - S.vx) / h, 30), ay = cl((vy - S.vy) / h, 30), az = cl((vz - S.vz) / h, 30);
    S.vx = vx; S.vy = vy; S.vz = vz;
    const yaw = Math.atan2(me[8], me[10]), c = Math.cos(yaw), sn = Math.sin(yaw);
    const aSide = ax * c - az * sn, aFwd = ax * sn + az * c;
    const tl = this.j.thighL.rotation.x, tr = this.j.thighR.rotation.x;
    const want = (tl + tr) * 0.5 * 0.6;
    S.coatV += ((want - S.coat) * 140 - S.coatV * 13 + aFwd * 1.4) * h; S.coat += S.coatV * h;
    S.coat = cl(S.coat, 1.2);
    S.spread += ((1 + Math.abs(tl - tr) * 0.45) - S.spread) * Math.min(1, h * 14);
    E.coat.rotation.set(S.coat, 0, 0);
    E.coat.scale.set(1 + Math.abs(tl - tr) * 0.08, 1, S.spread);
    const lean = this.j.hips.rotation.x + this.j.spine.rotation.x + this.j.chest.rotation.x + this.body.rotation.x;
    S.bvx += (-S.bx * 55 - S.bvx * 5 + aFwd * 1.2) * h; S.bx = cl(S.bx + S.bvx * h, 0.6);
    S.bvz += (-S.bz * 55 - S.bvz * 5 - aSide * 1.0 + (this.j.chest.rotation.y - this.j.hips.rotation.y) * 4) * h; S.bz = cl(S.bz + S.bvz * h, 0.5);
    E.badge.rotation.set(Math.max(-1.2, Math.min(0.4, -lean)) + S.bx, 0, S.bz);
    S.uvy += (-S.uy * 420 - S.uvy * 11 - ay * 0.55) * h; S.uy = cl(S.uy + S.uvy * h, 0.005);
    S.uvz += (-S.uz * 380 - S.uvz * 10 - aFwd * 0.35) * h; S.uz = cl(S.uz + S.uvz * h, 0.004);
    const bb = (E.bust.userData.base as THREE.Vector3 | undefined);
    if (bb) E.bust.position.set(bb.x, bb.y + S.uy * this.s, bb.z + S.uz * this.s);
  }

  /**
   * Hand the body to a ragdoll from the current pose. vel: the body's world velocity; imp: extra world velocity for
   * the struck part; recoverAfter: seconds before it blends back into the animation (Infinity: stays down).
   */
  startRagdoll(vel: THREE.Vector3, imp: THREE.Vector3, part = '', recoverAfter = Infinity, opts: { slack?: boolean } = {}) {
    if (!this.ragdoll) this.ragdoll = new Ragdoll();
    this.root.updateMatrixWorld(true);
    this.flat.y = this.root.getWorldPosition(_rv).y;
    // the particles live in world space: the measurements at the rig's world scale (giants, tiny folk)
    const k = this.root.getWorldScale(_rv).x, d = this.dims;
    const wd: Dims = k === 1 ? d : { ...d, s: d.s * k, hipY: d.hipY * k, rest: Object.fromEntries(Object.entries(d.rest).map(([b, r]) => [b, [r[0] * k, r[1] * k, r[2] * k]])) as Dims['rest'] };
    this.ragdoll.start(this.bones, wd, vel, imp, part, 1, recoverAfter === Infinity || !!opts.slack, d.s);
    this.ragW = 1; this.ragRecover = recoverAfter; this.ragBlend = 0.65; this.ragFrom = 1;
  }
  /** back to pure animation at once */
  stopRagdoll() { this.ragdoll?.stop(); this.ragW = 0; this.ragRecover = Infinity; this.anim.resetFeet(); this.anim.holdBlend = false; }
  get ragdolling() { return !!this.ragdoll?.active; }
  /** hand a lying ragdoll back to the animation (eases from the still pose over `blend` s) */
  recoverRagdoll(blend = 0.5) {
    const R = this.ragdoll;
    if (!R?.active) return;
    R.freeze();
    this.ragRecover = Math.min(this.ragRecover, R.t);
    this.ragBlend = Math.max(0.05, blend); this.ragFrom = this.ragW;
    this.ragK = 0;
  }
  private ragBlend = 0.65; private ragFrom = 1; private ragK = 0;
  private driveRagdoll(dt: number) {
    const R = this.ragdoll!;
    R.step(dt, this.ragWorld ?? this.flat);
    if (R.t > this.ragRecover) {
      if (!R.frozen) R.freeze();
      this.ragK = Math.min(1, this.ragK + dt / this.ragBlend);
      const k = this.ragK * this.ragK * (3 - 2 * this.ragK);
      this.ragW = this.ragFrom * (1 - k);
      if (this.ragK >= 1) { R.stop(); this.ragW = 0; this.ragRecover = Infinity; this.anim.resetFeet(); this.anim.holdBlend = false; return; }
    }
    this.root.updateWorldMatrix(true, false);
    R.solve(this.root.matrixWorld);
    const w = this.ragW;
    if (w >= 0.999) {
      for (const jn of JOINTS) this.j[jn].quaternion.copy(R.q[jn]);
      this.j.hips.position.copy(R.hips);
      this.body.rotation.set(0, 0, 0); this.body.position.y = 0;
      return;
    }
    const b = this.body, hp = this.j.hips;
    b.updateMatrix();
    _rq.copy(b.quaternion);
    hp.quaternion.premultiply(_rq);
    hp.position.applyQuaternion(_rq).add(b.position);
    b.rotation.set(0, 0, 0); b.position.set(0, 0, 0);
    for (const jn of JOINTS) this.j[jn].quaternion.slerp(R.q[jn], w);
    hp.position.lerp(R.hips, w);
  }
  /** a blow: (dx, dz) the WORLD direction it pushes the body, part an item body-part key, strength 0..1.5 */
  hit(dx: number, dz: number, part: string, strength: number) {
    this.root.updateWorldMatrix(true, false);
    const me = this.root.matrixWorld.elements;
    const th = Math.atan2(me[8], me[10]), c = Math.cos(th), s = Math.sin(th);
    this.anim.hit(c * dx - s * dz, s * dx + c * dz, part, strength);
  }

  /**
   * Self-driven animation (previews, menus, cutscenes): idle with fidgets, blinking and emotes. Pass AnimInput fields
   * to walk / act / pose.
   */
  update(dt: number, input?: Partial<AnimInput>) {
    const inp: AnimInput = {
      speed: 0, stance: 'stand', full: '', action: '', actionT: 0, actionDur: 1, twoHanded: false, limp: 0, tired: 0, panic: 0, cold: 0,
      aimPitch: 0, holdingLight: false, holding: this.heldR.children.length > 0, heldL: this.heldL.children.length > 0, lookYaw: 0, fidget: true, hasPack: false, hasWatch: false,
      ...(input || {}),
    } as AnimInput;
    if (inp.action && !(input && 'actionT' in input)) { this.selfT += dt; inp.actionT = this.selfT % (inp.actionDur || 1); }
    return this.animate(dt, inp);
  }
  private selfT = 0;

  playEmote(name: string, loop?: boolean) { return this.anim.playEmote(name, loop); }
  stopEmote() { this.anim.stopEmote(); }
  /** world position of a joint */
  jointWorld(name: JointName, out = new THREE.Vector3()) { this.root.updateMatrixWorld(true); return this.j[name].getWorldPosition(out); }

  dispose() {
    this.mesh.geometry.dispose();
    this.page.tex.dispose();
    this.material.dispose();
    this.skeleton.dispose();
  }
}
const _rv = new THREE.Vector3();
const _rq = new THREE.Quaternion();

/** the index without the triangles mostly skinned to `bones` (keep: per-vertex flags that survive, the hat) */
function hiddenIndex(geo: THREE.BufferGeometry, base: THREE.BufferAttribute, bones: Set<number>, keep: Uint8Array | null): THREE.BufferAttribute {
  const SI = geo.getAttribute('skinIndex'), SW = geo.getAttribute('skinWeight');
  const on = (v: number) => { let w = 0; for (let k = 0; k < 4; k++) if (bones.has(SI.getComponent(v, k))) w += SW.getComponent(v, k); return w > 0.5; };
  const out: number[] = [];
  for (let t = 0; t < base.count; t += 3) {
    const a = base.getX(t), b = base.getX(t + 1), c = base.getX(t + 2);
    if ((keep && keep[a] && keep[b] && keep[c]) || (!on(a) && !on(b) && !on(c))) out.push(a, b, c);
  }
  const n = geo.getAttribute('position').count;
  return new THREE.BufferAttribute(n > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1);
}

/** drop every triangle with a vertex mostly skinned to one of `bones` (the head-hide hook) */
function hideBones(geo: THREE.BufferGeometry, bones: Set<number>, keep: Uint8Array | null = null) {
  const I = geo.getIndex(), SI = geo.getAttribute('skinIndex'), SW = geo.getAttribute('skinWeight');
  if (!I || !SI || !SW) return;
  const on = (v: number) => { let w = 0; for (let k = 0; k < 4; k++) if (bones.has(SI.getComponent(v, k))) w += SW.getComponent(v, k); return w > 0.5; };
  const out: number[] = [];
  for (let t = 0; t < I.count; t += 3) {
    const a = I.getX(t), b = I.getX(t + 1), c = I.getX(t + 2);
    if ((keep && keep[a] && keep[b] && keep[c]) || (!on(a) && !on(b) && !on(c))) out.push(a, b, c);
  }
  geo.setIndex(out);
}

export type Pose = Partial<Record<JointName, [number, number, number]>> & {
  rootY?: number; rootZ?: number; rootX?: number; bodyPitch?: number; bodyRoll?: number; bodyYaw?: number; bodyY?: number;
  /** 0 open hand .. 1 fist */
  gripL?: number; gripR?: number;
  /** 0 eyes open .. 1 closed */
  blink?: number;
  /** secondary motion: backpack swing (pitch, yaw, roll) and bounce, hair swing */
  pack?: [number, number, number]; packY?: number;
  hair?: [number, number, number];
};

/** visible defaults: underwear when nothing is worn */
export function withDefaults(o: Outfit): Outfit {
  const f: Outfit = { ...o };
  if (!f.torso && !f.torsoOuter) f.torso = { tex: 'c_underwear', color: 0xd8d4c8, sleeve: 'none' };
  if (!f.legs) f.legs = { tex: 'c_underwear', color: 0xd8d4c8 };
  return f;
}
function hashApp(a: Appearance) { const s = JSON.stringify(a); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 100000; }
