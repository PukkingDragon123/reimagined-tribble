// Limbo Phobia's HumanRig (owner's fictional-octo-train/src/entities/humanRig.ts), trimmed for SALTCROWN: the
// survivor body from humanModel.buildBody (one lofted, skinned low-poly mesh: anatomical torso, bending limbs,
// sculpted head, hands with fingers, real shoes, hair shells, garment silhouettes), its pixel-art page from
// humanPaint.bakePage, the HumanAnimator / Ragdoll / Reactions stack. Stripped: the gg (gacha) skin, cosmetics,
// limb loss / cyberware gear, the zone light-grid material. Lit with an ordinary MeshStandardMaterial.
import * as THREE from 'three';
import { BONES, BoneName, BONE_PARENT, Dims, rigDims, PAGE, buildBody } from './humanModel';
import { makePageTexture, EYE_COLORS, bakePage, scale2x, type BakeCache } from './humanPaint';
import { outfitShape } from './humanClothes';
import { HumanAnimator, AnimInput, EMOTES } from './humanAnim';
import { legDimsFrom } from './humanGait';
import { Ragdoll, RagWorld } from './humanRagdoll';
import './combatAnims';

export type JointName =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'uarmL' | 'farmL' | 'handL' | 'uarmR' | 'farmR' | 'handR'
  | 'thighL' | 'shinL' | 'footL' | 'thighR' | 'shinR' | 'footR';

export const JOINTS: JointName[] = ['hips', 'spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];

export type HairStyle = 'short' | 'long' | 'buzz' | 'bald' | 'ponytail' | 'curly' | 'bob';
export type FacialHair = 'none' | 'stubble' | 'moustache' | 'goatee' | 'beard';

export interface Appearance {
  skin: number;
  hair: number;
  hairStyle: HairStyle;
  face: number;           // 0..5 face variant (0..3 in old saves)
  build: 'slim' | 'average' | 'broad';
  height: number;         // 0.94 .. 1.06 scale
  beard?: boolean;        // legacy: full beard
  // ---- optional (older saves lack them; defaults apply)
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
  tex: string; color: number; sleeve?: 'none' | 'short' | 'long';
  /** item key that produced this look (picks shape variants: slippers, sunglasses, gas mask...) */
  item?: string;
  /** 0..1 blood soaked into the garment (Item.bloody) */
  blood?: number;
  /** 0..1 wear (1 - condition): frays and holes */
  wear?: number;
}
export interface Outfit {
  torso?: LookPart;       // innermost visible top
  torsoOuter?: LookPart;  // jacket/coat (drawn over torso)
  legs?: LookPart;
  legsKind?: 'pants' | 'shorts' | 'skirt';
  feet?: LookPart;
  hands?: LookPart;
  head?: LookPart & { hat?: 'cap' | 'beanie' | 'hardhat' | 'helmet' };
  eyes?: LookPart;
  face?: LookPart;
  back?: LookPart & { size?: number };
  /** wrist monitor / watch on the left wrist */
  wrist?: LookPart;
  /** visible condition (blood, bandages, splints, wet, dirt, pallor, corruption) */
  cond?: RigCondition;
}

/** Visible condition. Body part keys as in items (head, neck, torso_u, torso_l, groin, uarm_l, ..., foot_r). */
export interface RigCondition {
  /** blood stains per body part, 0..3 */
  blood?: Record<string, number>;
  /** bandaged parts: 1 clean, 1.5 spotted, 2 soaked */
  bandage?: Record<string, number>;
  /** splinted parts */
  splint?: string[];
  /** bruised parts (skin only): 1 a mark, 2 swollen purple, 3 black and blue */
  bruise?: Record<string, number>;
  /** open cuts on the skin (lacerations, split knuckles, bites): 1 a scratch, 2 a cut, 3 a deep gash */
  cut?: Record<string, number>;
  /** actively bleeding parts -> bleed level 1..3 (drives woundPoints, never repaints) */
  bleeding?: Record<string, number>;
  /** 0..3 */
  wet?: number; dirt?: number; pale?: number; corrupt?: number;
  /** baked facial expression */
  expr?: '' | 'pain' | 'fear';
  /** severed body parts (src/survival/limbs.ts): the mesh drops them and caps the cut */
  sev?: string[];
  /** each cut (the most proximal missing part of a limb): how the stump looks, a tourniquet, the owner's injury id */
  stump?: Record<string, { s?: string; tq?: boolean; id?: number }>;
  /** fitted prosthetics by limb ('arm_l' | 'arm_r' | 'leg_l' | 'leg_r' → item key) */
  prost?: Record<string, string>;
  /** installed cyberware ({slot: part key}, src/survival/cyberParts.ts): the flesh it replaces is dropped, the hardware hangs on the bones */
  cyber?: Record<string, string>;
}

export const SKIN_TONES = [0xf3d2b8, 0xe8b98f, 0xd39b6c, 0xb67a4c, 0x8d5634, 0x5e3a24];
export const HAIR_COLORS = [0x1c1612, 0x3b2a1e, 0x6a4628, 0x9c7a46, 0xd8c08a, 0xa8a49e, 0x8a3a1c, 0xe8e2d6];
export { EYE_COLORS, EMOTES };
export const HAIR_STYLES: HairStyle[] = ['short', 'long', 'buzz', 'bald', 'ponytail', 'curly', 'bob'];
export const FACIAL_HAIR: FacialHair[] = ['none', 'stubble', 'moustache', 'goatee', 'beard'];
export const FACE_VARIANTS = 6;
export const FACE_COUNT = FACE_VARIANTS;
export const FACIAL_HAIRS = FACIAL_HAIR;
/** option lists for character creators (numbers in [0,1] are sliders: bodyShape, freckles, age; scars is 0..3) */
export const APPEARANCE_OPTIONS = {
  skin: SKIN_TONES, hair: HAIR_COLORS, hairStyle: HAIR_STYLES, build: ['slim', 'average', 'broad'], facialHair: FACIAL_HAIR, eyeColor: EYE_COLORS,
  bodyShape: [0, 0.25, 0.5, 0.75, 1], freckles: [0, 0.35, 0.7, 1], scars: [0, 1, 2, 3], age: [0, 0.3, 0.6, 0.9],
};

/** Fill in defaults for appearance fields older saves don't have (returns a new object). */
export function normalizeAppearance(a: Partial<Appearance>): Appearance {
  const fh = a.beard === false && a.facialHair === 'beard' ? 'none' : a.beard && (!a.facialHair || a.facialHair === 'none') ? 'beard' : a.facialHair || 'none';
  return {
    ...a,
    skin: a.skin ?? SKIN_TONES[1], hair: a.hair ?? HAIR_COLORS[1], hairStyle: a.hairStyle ?? 'short', face: ((a.face ?? 0) % FACE_VARIANTS + FACE_VARIANTS) % FACE_VARIANTS,
    build: a.build ?? 'average', height: clampN(a.height ?? 1, 0.9, 1.1), beard: fh === 'beard',
    bodyShape: clampN(a.bodyShape ?? 0.3, 0, 1), eyeColor: a.eyeColor, facialHair: fh, freckles: clampN(a.freckles ?? (a.face === 3 ? 0.5 : 0), 0, 1),
    scars: Math.round(clampN(a.scars ?? 0, 0, 3)), age: clampN(a.age ?? 0, 0, 1),
  };
}
const clampN = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);


export interface WoundPoint { part: string; pos: THREE.Vector3; rate: number }
export type HeldGrip = 'perp' | 'along' | 'auto' | 'raw';

/** Re-seat an item mesh (e.g. from makeHeldMesh) so it sits in a closed fist. */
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
  // 1. bring the long axis onto +x (handle end at -x)
  const toX = new THREE.Matrix4();
  if (long === 'y') toX.makeRotationZ(-Math.PI / 2);
  else if (long === 'z') toX.makeRotationY(Math.PI / 2);
  const box = bb.clone().applyMatrix4(toX);
  const holder = new THREE.Group();
  const mesh = new THREE.Mesh(geo, m.material);
  mesh.castShadow = true;
  if ((grip as string) === 'small') {
    // small things sit in the palm, centred
    const c = new THREE.Vector3(); bb.getCenter(c);
    mesh.position.copy(c).multiplyScalar(-1);
    holder.add(mesh);
    holder.position.set(0, 0.01, 0.01);
    return holder;
  }
  // 2. grip point: a fifth of the way up from the handle end (a third for short items), mid-height
  const gx = box.min.x + (box.max.x - box.min.x) * (L > 0.3 ? 0.2 : 0.3);
  const gy = (box.min.y + box.max.y) / 2 - (grip === 'along' ? (box.max.y - box.min.y) * 0.25 : 0);
  const gz = (box.min.z + box.max.z) / 2;
  const place = new THREE.Matrix4().makeTranslation(-gx, -gy, -gz).multiply(toX);
  // 3. orient: along the forearm (+x -> -y, top -> +z) or through the fist (+x -> +z, tilted down a little)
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

/**
 * A survivor: one skinned low-poly mesh (about 2-2.5k triangles, a single
 * draw call) on the classic joint hierarchy, textured from its own pixel-art
 * page. Joints are plain Groups (`j`) posed with Euler angles, so existing
 * poses, held items (`heldR` / `heldL`) and attachments keep working.
 */

// ------------------------------------------------------------------ material (realistic lit, faceted low-poly)
export interface RigUniforms { uFlash: { value: THREE.Vector4 }; uWet: { value: number } }
export function rigMaterial(map: THREE.Texture, u: RigUniforms, o: { metal?: number; rough?: number } = {}): THREE.MeshStandardMaterial {
  // alphaTest: the ragged tips of the hair shells are cut out of the painted page
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, flatShading: true, alphaTest: 0.5, roughness: o.rough ?? 0.86, metalness: o.metal ?? 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFlash = u.uFlash; sh.uniforms.uWet = u.uWet;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uFlash; uniform float uWet;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= mix(1.0, 0.6, uWet);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.28, uWet);')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, uFlash.rgb, uFlash.a);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'saltcrown-limbo-1';
  return m;
}

export interface RigOpts {
  /** paint resolution multiple (1 world, 2 close-ups) */
  paint?: number;
  /** head size multiple on top of the life-size head */
  head?: number;
  /** unclamped body height multiple for the bone layout (0.85..1.15); scale the root for giants / tiny folk */
  height?: number;
  metal?: number; rough?: number;
  /**
   * Proportion pass: called on every freshly built body (bind pose, base measurements) to stretch / scale the
   * geometry in place; returns the measurements the skeleton, gait and ragdoll then use (src/chars/limbo/reshape.ts).
   */
  reshape?: (geo: THREE.BufferGeometry, base: Dims) => Dims;
}

/**
 * A person: one skinned low-poly mesh (2-3k triangles, one draw call) on the classic joint hierarchy, textured from
 * its own pixel-art page. Joints are plain Groups (`j`) posed with Euler angles; held items hang on heldR / heldL.
 */
export class HumanRig {
  root = new THREE.Group();
  /** body pivot (rotated for lying / swimming poses) */
  body = new THREE.Group();
  j = {} as Record<JointName, THREE.Group>;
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
  tris = 0;
  /** measurements the body is built from (rigDims) */
  baseDims: Dims;
  /** measurements of the posed skeleton (after the proportion pass) */
  dims: Dims;
  readonly mesh: THREE.SkinnedMesh;
  private skeleton: THREE.Skeleton;
  private page: { tex: THREE.DataTexture; data: Uint8Array };
  private small: Uint8Array | null = null;
  private pk: number;
  private cache: BakeCache = { key: '', base: [] };
  private geoKey = ''; private texKey = '';
  private sole = 0;
  private seed: number;
  private o: RigOpts;
  /** keep the eyes at least this closed (sleep, knocked out, squints) */
  lidsHold = 0;
  ragdoll: Ragdoll | null = null;
  ragW = 0;
  ragWorld: RagWorld | null = null;
  private ragRecover = Infinity;
  private flat = { y: 0, ground: (_x: number, _z: number) => this.flat.y };

  constructor(app: Appearance, opts: RigOpts = {}) {
    this.o = opts;
    this.pk = opts.paint ?? 1;
    this.page = makePageTexture(PAGE * this.pk);
    if (this.pk > 1) this.small = new Uint8Array(PAGE * PAGE * 4);
    this.app = normalizeAppearance(app);
    this.s = this.app.height;
    this.seed = hashApp(this.app);
    this.material = rigMaterial(this.page.tex, this.uniforms, opts);
    this.root.add(this.body);
    for (const b of BONES) { const g = new THREE.Group(); g.name = b; this.bones[b] = g; }
    for (const b of BONES) { const p = BONE_PARENT[b]; (p ? this.bones[p] : this.body).add(this.bones[b]); }
    for (const jn of JOINTS) this.j[jn] = this.bones[jn];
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
    this.body.add(this.mesh);
    this.skeleton = this.makeSkeleton();
    this.mesh.bind(this.skeleton, new THREE.Matrix4());
    this.setOutfit({});
  }

  private makeDims(): Dims {
    const d = rigDims({ ...this.app, height: this.o.height ?? this.app.height });
    if (this.o.head && this.o.head !== 1) d.headS *= this.o.head;
    return d;
  }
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
    return new THREE.Skeleton(BONES.map((b) => this.bones[b]) as unknown as THREE.Bone[], inv);
  }
  private syncBind() {
    BONES.forEach((b, i) => { const r = this.dims.rest[b]; this.skeleton.boneInverses[i].makeTranslation(-r[0], -r[1], -r[2]); });
    this.placeBones();
    this.placeAttach();
  }

  /** Rebuild the body for an outfit (cheap when nothing visible changed). */
  setOutfit(o: Outfit) {
    this.outfit = o || {};
    const full = withDefaults(this.outfit);
    const sh = outfitShape(full);
    const cond = this.outfit.cond || {};
    const { cond: _c, ...looks } = full;
    void _c;
    const gk = JSON.stringify([this.app, looks, sh, cond.splint, cond.bandage ? Object.keys(cond.bandage) : 0, this.o.head, this.o.height]);
    if (gk !== this.geoKey) {
      this.geoKey = gk; this.texKey = '';
      const res = buildBody(this.app, full, sh, this.baseDims, { splints: new Set(cond.splint || []), bandages: new Set(Object.keys(cond.bandage || {})), severed: cond.sev?.length ? new Set(cond.sev) : undefined });
      if (this.o.reshape) { this.dims = this.o.reshape(res.geometry, this.baseDims); this.syncBind(); }
      const old = this.mesh.geometry;
      this.mesh.geometry = res.geometry;
      old.dispose();
      this.tris = res.tris; this.sole = res.sole;
      this.anim.dims = legDimsFrom(this.dims, this.sole);
      this.backSlot.position.z = -(0.14 + (sh.back ? 0.16 * sh.back : 0)) * this.dims.s * this.dims.mass;
    }
    const tk = JSON.stringify([this.app, looks, cond]);
    if (tk !== this.texKey) {
      this.texKey = tk;
      const inp = { app: this.app, outfit: full, shape: sh, cond, seed: this.seed };
      if (this.small) { bakePage(inp, this.small, this.cache); scale2x(this.small, PAGE, this.page.data); }
      else bakePage(inp, this.page.data, this.cache);
      this.page.tex.needsUpdate = true;
    }
  }
  /** the painted page (for repaint overlays: gills, scales, rust...) */
  get pageData() { return this.page.data; }
  get pageSize() { return PAGE * this.pk; }
  refreshPage() { this.page.tex.needsUpdate = true; }
  setCondition(c: RigCondition | undefined) { this.setOutfit({ ...this.outfit, cond: c }); }

  /**
   * Place an item mesh in a hand (null clears). Item models: handle toward -x, business end toward +x. grip:
   * 'perp' through the fist out of the thumb side (blades, tools), 'along' the forearm (guns), 'auto' by size,
   * 'raw' untouched.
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
    this.j.hips.position.set(p.rootX ?? 0, this.dims.hipY + this.sole + (p.rootY ?? 0), p.rootZ ?? 0);
    this.body.rotation.set(p.bodyPitch ?? 0, p.bodyYaw ?? 0, p.bodyRoll ?? 0);
    this.body.position.y = p.bodyY ?? 0;
    for (const [side, k] of [['L', 1], ['R', -1]] as const) {
      const g = clampN((side === 'L' ? p.gripL : p.gripR) ?? 0.3, 0, 1);
      this.bones[('fing1' + side) as BoneName].rotation.set(0, 0, -k * g * 1.45);
      this.bones[('fing2' + side) as BoneName].rotation.set(0, 0, -k * g * 1.6);
      this.bones[('thumb' + side) as BoneName].rotation.set(g * 0.5, k * g * 0.6, -k * g * 0.55);
    }
    // eyelids: the lid strips hang from the lid line and unroll down over the eyes (collapsed when open)
    this.bones.lids.scale.set(1, Math.max(1e-3, clampN(Math.max(p.blink ?? 0, this.lidsHold), 0, 1)), 1);
  }

  /** Animate with the rig's own animator and apply the pose. */
  animate(dt: number, input: AnimInput) {
    this.anim.holdBlend = !!this.ragdoll?.active;
    const pose = this.anim.update(dt, input);
    this.applyPose(pose);
    if (this.ragdoll?.active) this.driveRagdoll(dt);
    return pose;
  }

  /** Hand the body to a ragdoll from the current pose; recoverAfter seconds (Infinity: stays down). */
  startRagdoll(vel: THREE.Vector3, imp: THREE.Vector3, part = '', recoverAfter = Infinity, opts: { slack?: boolean } = {}) {
    if (!this.ragdoll) this.ragdoll = new Ragdoll();
    this.root.updateMatrixWorld(true);
    this.flat.y = this.root.getWorldPosition(_rv).y;
    // the particles live in world space: hand it the measurements at the rig's world scale (giants, tiny folk)
    const k = this.root.getWorldScale(_rv).x, d = this.dims;
    const wd: Dims = k === 1 ? d : { ...d, s: d.s * k, hipY: d.hipY * k, rest: Object.fromEntries(Object.entries(d.rest).map(([b, r]) => [b, [r[0] * k, r[1] * k, r[2] * k]])) as Dims['rest'] };
    this.ragdoll.start(this.bones, wd, vel, imp, part, 1, recoverAfter === Infinity || !!opts.slack);
    this.ragW = 1; this.ragRecover = recoverAfter; this.ragBlend = 0.65; this.ragFrom = 1;
  }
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
    const th = this.root.rotation.y, c = Math.cos(th), s = Math.sin(th);
    this.anim.hit(c * dx - s * dz, s * dx + c * dz, part, strength);
  }
  playEmote(name: string, loop?: boolean) { return this.anim.playEmote(name, loop); }
  stopEmote() { this.anim.stopEmote(); }
  dispose() {
    this.mesh.geometry.dispose();
    this.page.tex.dispose();
    this.material.dispose();
    this.skeleton.dispose();
  }
}
const _rv = new THREE.Vector3();
const _rq = new THREE.Quaternion();

export type Pose = Partial<Record<JointName, [number, number, number]>> & {
  rootY?: number; rootZ?: number; rootX?: number; bodyPitch?: number; bodyRoll?: number; bodyYaw?: number; bodyY?: number;
  /** 0 open hand .. 1 fist */
  gripL?: number; gripR?: number;
  /** 0 eyes open .. 1 closed */
  blink?: number;
  /** secondary motion (rigs built with secondary bones): backpack swing (pitch, yaw, roll) and bounce, hair swing */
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

export function randomAppearance(rnd: () => number): Appearance {
  const fem = rnd() < 0.5;
  const bodyShape = fem ? 0.72 + rnd() * 0.28 : rnd() * 0.3;
  const styles: HairStyle[] = fem ? ['long', 'ponytail', 'bob', 'curly', 'short', 'long', 'bob', 'buzz'] : ['short', 'buzz', 'curly', 'short', 'bald', 'long', 'ponytail', 'short'];
  const fhRoll = rnd();
  const facialHair: FacialHair = fem ? 'none' : fhRoll < 0.18 ? 'beard' : fhRoll < 0.32 ? 'stubble' : fhRoll < 0.4 ? 'moustache' : fhRoll < 0.46 ? 'goatee' : 'none';
  return {
    skin: SKIN_TONES[Math.floor(rnd() * SKIN_TONES.length)],
    hair: HAIR_COLORS[Math.floor(rnd() * HAIR_COLORS.length)],
    hairStyle: styles[Math.floor(rnd() * styles.length)],
    face: Math.floor(rnd() * FACE_VARIANTS),
    build: (['slim', 'average', 'broad'] as const)[Math.floor(rnd() * 3)],
    height: fem ? 0.94 + rnd() * 0.08 : 0.97 + rnd() * 0.09,
    beard: facialHair === 'beard',
    bodyShape: Math.round(bodyShape * 100) / 100,
    eyeColor: EYE_COLORS[Math.floor(rnd() * EYE_COLORS.length)],
    facialHair,
    freckles: rnd() < 0.15 ? Math.round((0.3 + rnd() * 0.6) * 100) / 100 : 0,
    scars: rnd() < 0.1 ? 1 + Math.floor(rnd() * 2) : 0,
    age: Math.round(rnd() * rnd() * 70) / 100,
  };
}

