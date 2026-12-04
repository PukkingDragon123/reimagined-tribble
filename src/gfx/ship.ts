// Ships: buildShip(design | presetId) -> ShipModel. A lofted hull (sheer, tumblehome, raked stem, transom, keel, stem
// and stern posts, two wales, gunports) in 2k Poly Haven plank PBR, a planked deck aligned to design.grid, breakable
// bulwark segments, masts / yards / gaffs with billowing canvas sails (damage holes), tube rigging + ratlines,
// figurehead, anchor, lanterns, and the placed parts (procedural naval guns, helm, galley, hammocks... + GLB props).
//
// Ship-local frame: origin on the waterline amidships, +y up, +z = bow (forward), +x = port. Grid cell (gx, gy):
// gx across the beam (0..w-1, 0 = starboard side), gy along the length (0 = bow). 1 cell = 1 m.
//   const ship = buildShip('starter'); scene.add(ship.group);
//   ship.cellToLocal(1, 3)  -> deck point (local)       ship.localToCell(p) -> { x, y } | null
//   ship.rails[4].break();  ship.setDamage(0.4);  ship.setWind(new THREE.Vector2(0.3, 1), 0.8);  ship.update(dt, night)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ShipDesign, PlacedPart } from '../data/types';
import { PARTS } from '../data/shipparts';
import { Kit } from './props/kit';
import { KitSet, newInfo, type PropLight } from './props/core';
import { BUILDERS } from './props';
import { instanceModel, type ModelName } from './models';
import { SHIP_PRESETS, type ShipPresetId } from './ship/presets';
import type { TexKey } from './tex';
export { SHIP_PRESETS, type ShipPresetId };

export interface ShipRail { i: number; side: 1 | -1; cell: number; broken: boolean; center: THREE.Vector3; break(): void; repair(): void }
export interface ShipModel {
  design: ShipDesign; group: THREE.Group;
  /** deck height above the waterline (local y) */ deckY: number;
  length: number; beam: number; bounds: THREE.Box3;
  cellToLocal(x: number, y: number, out?: THREE.Vector3): THREE.Vector3;
  localToCell(p: THREE.Vector3): { x: number; y: number } | null;
  /** hull sample points (local, waterline) for ocean buoyancy / hullPose */ buoyancyPoints: THREE.Vector3[];
  /** breakable bulwark segments: one per grid row per side (index = row * 2 + (side > 0 ? 1 : 0)) */ rails: ShipRail[];
  /** part uid -> anchor object at the part's centre (userData: { part, x, y, w, l }) */ partObjects: Map<string, THREE.Object3D>;
  /** lantern light spots (local) */ lanterns: PropLight[];
  /** fx points (local): fires from damage.fire, galley smoke */ fx: { kind: 'fire' | 'smoke'; x: number; y: number; z: number }[];
  masts: THREE.Vector3[];
  /** 0..1 overall wear, or a design.damage record (rails, sails, floors, fire) */ setDamage(d: number | ShipDesign['damage']): void;
  /** wind in ship-local x/z (direction it blows toward), strength 0..1 */ setWind(dir: THREE.Vector2, strength: number): void;
  update(dt: number, night?: number): void;
  debugGrid(): THREE.Object3D; drawCount: number; dispose(): void;
}

// ---------------------------------------------------------------- hull forms
interface Form { fb: number; draft: number; bul: number; mastH: number; bow: number; stern: number; sheer: number; transom: number; rake: number; sprit: number }
const FORMS: Record<ShipDesign['hull'], Form> = {
  dinghy: { fb: 0.7, draft: 0.5, bul: 0.45, mastH: 7.5, bow: 1.0, stern: 0.3, sheer: 0.32, transom: 0.62, rake: 0.5, sprit: 2.2 },
  sloop: { fb: 0.95, draft: 0.85, bul: 0.6, mastH: 11, bow: 1.5, stern: 0.4, sheer: 0.45, transom: 0.62, rake: 0.7, sprit: 3.4 },
  cutter: { fb: 1.0, draft: 1.0, bul: 0.65, mastH: 12.5, bow: 1.7, stern: 0.45, sheer: 0.5, transom: 0.6, rake: 0.8, sprit: 4 },
  brig: { fb: 1.4, draft: 1.4, bul: 0.85, mastH: 15, bow: 2.2, stern: 0.6, sheer: 0.75, transom: 0.68, rake: 1.0, sprit: 5 },
  galleon: { fb: 1.9, draft: 2.0, bul: 1.0, mastH: 19, bow: 2.8, stern: 0.9, sheer: 1.25, transom: 0.74, rake: 1.3, sprit: 6.5 },
};
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
class Shape {
  B: number; zS: number; zB: number;
  constructor(public w: number, public l: number, public F: Form) { this.B = w / 2 + 0.32; this.zS = -l / 2 - F.stern; this.zB = l / 2 + F.bow; }
  hb(s: number) { const F = this.F; return s < 0.45 ? this.B * (F.transom + (1 - F.transom) * Math.sin((s / 0.45) * Math.PI / 2)) : this.B * Math.sqrt(Math.max(0, 1 - Math.pow((s - 0.45) / 0.55, 2.3))); }
  sheer(s: number) { return this.F.fb + this.F.sheer * (s > 0.45 ? ((s - 0.45) / 0.55) ** 2 : ((0.45 - s) / 0.45) ** 2 * 0.7); }
  keel(s: number) { return this.F.draft * (s > 0.78 ? Math.pow(Math.cos(((s - 0.78) / 0.22) * Math.PI / 2), 0.7) : 1 - 0.1 * ((0.78 - s) / 0.78) ** 2); }
  sAt(z: number) { return Math.min(1, Math.max(0, (z - this.zS) / (this.zB - this.zS))); }
  /** hull surface point: s 0 stern .. 1 bow, phi 0 keel .. 1 sheer, side +1 port / -1 starboard */
  pt(s: number, phi: number, side: number, out = new THREE.Vector3()) {
    const e = 1.55 + 1.9 * s; const f = 1 - Math.pow(1 - phi, e); const tum = 1 - 0.07 * sm(0.7, 1, phi);
    const k = this.keel(s); const y = -k + (this.sheer(s) + k) * phi;
    const z = this.zS + (this.zB - this.zS) * s - this.F.rake * (1 - phi) * sm(0.72, 1, s) + 0.22 * phi * (1 - sm(0, 0.06, s)) * -1;
    return out.set(side * this.hb(s) * f * tum, y, z);
  }
  /** half-width of the hull at height y (deck outline), station s */
  halfAt(s: number, y: number) { const k = this.keel(s); const phi = Math.min(1, Math.max(0, (y + k) / (this.sheer(s) + k))); return this.pt(s, phi, 1).x; }
}

// ---------------------------------------------------------------- PBR materials (2k Poly Haven sets, public/models/ship)
const TEX = new Map<string, THREE.Texture>();
function tex(id: string, suf: string, srgb: boolean) {
  const key = id + suf; let t = TEX.get(key);
  if (!t) { t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}models/ship/${id}_${suf}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; TEX.set(key, t); }
  return t;
}
const DMG_GLSL = `uniform float uDmg; varying vec3 vSPos;
float dh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float dn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dh(i), dh(i + vec3(1, 0, 0)), f.x), mix(dh(i + vec3(0, 1, 0)), dh(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(dh(i + vec3(0, 0, 1)), dh(i + vec3(1, 0, 1)), f.x), mix(dh(i + vec3(0, 1, 1)), dh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }`;
/** lit PBR with metres-per-repeat m; uDmg (0..1) scorches it in world-noise patches */
function pbrMat(id: string, m: number, o: { color?: THREE.ColorRepresentation; rough?: number; rot?: boolean; side?: THREE.Side; arm?: boolean; boot?: THREE.ColorRepresentation; metal?: number } = {}) {
  const set = (t: THREE.Texture) => { const c = t.clone(); c.repeat.set(1 / m, 1 / m); if (o.rot) { c.rotation = Math.PI / 2; } c.needsUpdate = true; return c; };
  const mat = new THREE.MeshStandardMaterial({ map: set(tex(id, 'diff', true)), normalMap: set(tex(id, 'nor', false)), color: o.color ?? 0xffffff, roughness: o.rough ?? 1, metalness: o.metal ?? 0, side: o.side ?? THREE.FrontSide });
  if (o.arm !== false) { const a = set(tex(id, 'arm', false)); mat.roughnessMap = a; mat.aoMap = a; mat.aoMapIntensity = 0.85; }
  mat.normalScale.set(1, -1);
  const U = { uDmg: { value: 0 }, uBoot: { value: new THREE.Color(o.boot ?? 0xffffff) }, uBootOn: { value: o.boot != null ? 1 : 0 } }; mat.userData.dmg = U.uDmg;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDmg = U.uDmg; sh.uniforms.uBoot = U.uBoot; sh.uniforms.uBootOn = U.uBootOn;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSPos = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uBoot; uniform float uBootOn;\n' + DMG_GLSL).replace('#include <map_fragment>', `#include <map_fragment>
      // boot-top: antifouling paint / copper below a crisp line just above the waterline, a pale scum line on it
      if (uBootOn > 0.5) { float wl = vSPos.y - 0.1 - 0.02 * sin(vSPos.z * 0.9); float below = 1.0 - smoothstep(-0.01, 0.01, wl);
        float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(diffuseColor.rgb, uBoot * (0.55 + lum * 0.9), below);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.52), (1.0 - smoothstep(0.0, 0.05, abs(wl + 0.12))) * 0.35); }
      { // scorch: charred core, soot halo fading into the paint (soft edges, no cut-out blotches)
        float n = dn(vSPos * 1.7) * 0.65 + dn(vSPos * 5.3) * 0.35; float t = 1.0 - uDmg * 0.75; float on = step(0.001, uDmg);
        float ch = smoothstep(t, t + 0.16, n), halo = smoothstep(t - 0.2, t + 0.02, n) * (1.0 - ch);
        diffuseColor.rgb *= 1.0 - halo * 0.45 * on; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.2, 0.16, 0.13), ch * on); }`);
  };
  mat.customProgramCacheKey = () => 'ship-pbr';
  return mat;
}

// ---------------------------------------------------------------- geometry helpers
class Acc { // positions / uv (metres) / optional uv1 + belly attributes
  p: number[] = []; uv: number[] = []; uv1: number[] = []; bel: number[] = []; i: number[] = [];
  get n() { return this.p.length / 3; }
  v(P: THREE.Vector3, u: number, w: number, u1 = 0, v1 = 0, b?: THREE.Vector3, bw = 0) { this.p.push(P.x, P.y, P.z); this.uv.push(u, w); this.uv1.push(u1, v1); this.bel.push((b?.x ?? 0) * bw, (b?.y ?? 0) * bw, (b?.z ?? 0) * bw); return this.n - 1; }
  q(a: number, b: number, c: number, d: number) { this.i.push(a, b, c, a, c, d); }
  geo(extra = false) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (extra) { g.setAttribute('uv1', new THREE.Float32BufferAttribute(this.uv1, 2)); g.setAttribute('aBelly', new THREE.Float32BufferAttribute(this.bel, 3)); }
    g.setIndex(this.i); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
}
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function hullGeometry(S: Shape, far: boolean) {
  const A = new Acc(); const N = far ? 14 : Math.round(Math.min(40, 18 + S.l * 1.1)), M = far ? 6 : 12;
  const st = (i: number) => { const t = i / N; return t < 0.5 ? t : 0.5 + (1 - Math.pow(1 - (t - 0.5) * 2, 1.35)) * 0.5; }; // denser at the bow
  for (const side of [1, -1]) {
    const base = A.n; const P = V3(), Q = V3();
    for (let i = 0; i <= N; i++) {
      const s = st(i); let girth = 0;
      for (let j = 0; j <= M; j++) { const phi = Math.pow(j / M, 0.85); S.pt(s, phi, side, P); if (j) girth += P.distanceTo(Q); Q.copy(P); A.v(P, P.z, girth); }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = base + i * (M + 1) + j, b = a + M + 1; if (side > 0) A.q(a, b, b + 1, a + 1); else A.q(a, a + 1, b + 1, b); }
  }
  // transom: flat stern panel between the two s = 0 sections
  const b0 = A.n; const P = V3(); const c = A.v(V3(0, (S.sheer(0) - S.keel(0)) / 2, S.zS + 0.1), 0, (S.sheer(0) - S.keel(0)) / 2);
  for (let j = 0; j <= M; j++) { S.pt(0, Math.pow(j / M, 0.85), 1, P); A.v(P, P.x, P.y); }
  for (let j = 0; j <= M; j++) { S.pt(0, Math.pow(j / M, 0.85), -1, P); A.v(P, P.x, P.y); }
  for (let j = 0; j < M; j++) { A.i.push(c, b0 + 1 + j, b0 + 2 + j); A.i.push(c, b0 + M + 3 + j, b0 + M + 2 + j); }
  A.i.push(c, b0 + 1 + M, b0 + M + 2 + M);
  return A.geo();
}
/** a raised band on the hull at height fraction phi (wales, rub rails) */
function bandGeometry(S: Shape, phi: number, h: number, out: number, s0 = 0.015, s1 = 0.975) {
  const A = new Acc(); const N = 30; const P = V3(), Up = V3(), Dn = V3(), n = V3();
  for (const side of [1, -1]) {
    const base = A.n;
    for (let i = 0; i <= N; i++) {
      const s = s0 + (s1 - s0) * (i / N); S.pt(s, phi, side, P);
      S.pt(s, Math.min(1, phi + 0.02), side, Up); S.pt(s, Math.max(0, phi - 0.02), side, Dn); n.set(side, 0, 0); // outward ~ x
      const yA = P.y - h / 2, yB = P.y + h / 2; const ox = side * out;
      A.v(V3(P.x, yA, P.z), P.z, 0); A.v(V3(P.x + ox, yA + 0.02, P.z), P.z, out); A.v(V3(P.x + ox, yB - 0.02, P.z), P.z, out + h); A.v(V3(P.x, yB, P.z), P.z, out * 2 + h);
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < 3; j++) { const a = base + i * 4 + j, b = a + 4; if (side > 0) A.q(a, b, b + 1, a + 1); else A.q(a, a + 1, b + 1, b); }
  }
  return A.geo();
}
function deckGeometry(S: Shape, y: number) {
  const pts: THREE.Vector2[] = []; const N = 40;
  for (let i = 0; i <= N; i++) { const s = 0.004 + (i / N) * 0.99; const z = S.zS + (S.zB - S.zS) * s; pts.push(new THREE.Vector2(Math.max(0.02, S.halfAt(s, y) - 0.04), z)); }
  const shape = new THREE.Shape([...pts.map((p) => new THREE.Vector2(p.x, p.y)), ...pts.slice().reverse().map((p) => new THREE.Vector2(-p.x, p.y))]);
  const g = new THREE.ShapeGeometry(shape, 1); g.rotateX(Math.PI / 2); g.translate(0, y, 0);
  const P = g.attributes.position; const uv = new Float32Array(P.count * 2); for (let i = 0; i < P.count; i++) { uv[i * 2] = P.getZ(i); uv[i * 2 + 1] = P.getX(i); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.computeVertexNormals();
  // ShapeGeometry after rotateX(+90) faces down: flip
  const idx = g.index!; for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, a); }
  g.computeVertexNormals(); return g;
}

// ---------------------------------------------------------------- deck furniture (atlas kit)
const W: { t: TexKey; c?: string } = { t: 'woodDark' };
function navalGun(k: Kit, s = 1, long = false) { // stepped oak carriage, 4 trucks, iron barrel with reinforce rings + cascabel; muzzle toward +z
  const L = long ? 1.45 : 1.15;
  for (const sx of [-1, 1]) {
    const sh = new THREE.Shape([new THREE.Vector2(-0.5, 0.1), new THREE.Vector2(0.42, 0.1), new THREE.Vector2(0.42, 0.4), new THREE.Vector2(0.12, 0.4), new THREE.Vector2(0.12, 0.5), new THREE.Vector2(-0.16, 0.5), new THREE.Vector2(-0.16, 0.6), new THREE.Vector2(-0.5, 0.6)].map((v) => v.multiplyScalar(s)));
    k.extrude(sh, 0.08 * s, W, sx * 0.19 * s - 0.04 * s, 0, 0, 0, -Math.PI / 2, 0, 0.01);
  }
  k.box(0.46 * s, 0.07 * s, 0.9 * s, W, 0, 0.12 * s, -0.04 * s);
  for (const [x, z] of [[-0.25, 0.3], [0.25, 0.3], [-0.25, -0.38], [0.25, -0.38]]) k.cyl(0.11 * s, 0.11 * s, 0.07 * s, 10, { t: 'woodDark' }, x * s, 0.11 * s, z * s, 0, 0, Math.PI / 2);
  for (const z of [0.3, -0.38]) k.cyl(0.025 * s, 0.025 * s, 0.56 * s, 6, { t: 'iron' }, 0, 0.11 * s, z * s, 0, 0, Math.PI / 2);
  const prof = [[0, 0], [0.11, 0], [0.135, 0.03], [0.13, 0.08], [0.145, 0.1], [0.14, 0.14], [0.125, 0.16], [0.12, L * 0.45], [0.128, L * 0.47], [0.116, L * 0.5], [0.1, L * 0.9], [0.112, L * 0.94], [0.118, L], [0.085, L + 0.01], [0.085, L - 0.1], [0, L - 0.1]].map(([r, y]) => [r * s, y * s]);
  k.at(0, 0.56 * s, -0.42 * s, 0, () => k.lathe(prof, 12, { t: 'ironDark' }, 0, 0, 0, Math.PI / 2, 0, 0), 0, 0, 1);
  k.sphere(0.06 * s, 8, 6, { t: 'ironDark' }, 0, 0.56 * s, -0.47 * s);
  k.cyl(0.035 * s, 0.035 * s, 0.42 * s, 6, { t: 'ironDark' }, 0, 0.56 * s, -0.05 * s, 0, 0, Math.PI / 2);
}
function helm(k: Kit) {
  k.boxB(0.22, 0.85, 0.34, W, 0, 0, 0); k.boxB(0.5, 0.08, 0.5, W, 0, 0, 0);
  const R = 0.46, ring: THREE.Vector3[] = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; ring.push(V3(Math.cos(a) * R, 1.0 + Math.sin(a) * R, 0.24)); }
  k.tube(ring, 0.03, { t: 'woodDark' }, 6, true);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.rod(V3(0, 1.0, 0.24), V3(Math.cos(a) * (R + 0.16), 1.0 + Math.sin(a) * (R + 0.16), 0.24), 0.018, 5, { t: 'woodDark' }, 0.026); }
  k.cyl(0.08, 0.08, 0.1, 10, { t: 'brass' }, 0, 1.0, 0.24, Math.PI / 2, 0, 0);
}

/** weathered canvas tint: sun-bleached toward oat, and dyed (dark) canvas never below a faded charcoal */
function sailTint(c: THREE.ColorRepresentation) {
  const t = new THREE.Color(c).multiply(new THREE.Color(0.86, 0.83, 0.76)); const h = t.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  if (h.l < 0.36) t.setHSL(h.h, h.s * 0.7, 0.36 + h.l * 0.25, THREE.SRGBColorSpace);
  return t;
}

export function buildShip(d: ShipDesign | ShipPresetId, o: { detail?: 'near' | 'far' } = {}): ShipModel {
  const D: ShipDesign = typeof d === 'string' ? (SHIP_PRESETS[d] as ShipDesign) : d; const far = o.detail === 'far';
  const F = FORMS[D.hull] ?? FORMS.sloop; const { w, l } = D.grid; const S = new Shape(w, l, F); const deckY = F.fb;
  const group = new THREE.Group(); group.name = 'ship:' + D.id;
  const meshes: THREE.Mesh[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Material, name: string, shadow = true) => { const me = new THREE.Mesh(g, m); me.name = name; me.castShadow = shadow; me.receiveShadow = true; group.add(me); meshes.push(me); return me; };
  // ---- materials
  const hc = new THREE.Color(D.hullColor), hsl = hc.getHSL({ h: 0, s: 0, l: 0 });
  const wood = hsl.h > 0.02 && hsl.h < 0.15 && hsl.l > 0.22; // natural (oiled / tarred) planking, else painted
  const norm = (c: THREE.Color) => c.clone().multiplyScalar(1 / Math.max(0.05, c.r, c.g, c.b));
  const boot = D.hull === 'brig' || D.hull === 'galleon' ? '#b0703c' : '#3a2a22'; // copper sheathing on the big hulls, tar on the small
  const hullMat = wood ? pbrMat('weathered_brown_planks', 1.8, { color: norm(hc).lerp(new THREE.Color(1, 1, 1), 0.35), side: THREE.DoubleSide, boot })
    : hsl.h > 0.5 && hsl.h < 0.72 && hsl.s > 0.15 ? pbrMat('blue_painted_planks', 2.2, { color: norm(hc).lerp(new THREE.Color(1, 1, 1), 0.55), side: THREE.DoubleSide, boot })
    : hsl.l < 0.2 ? pbrMat('black_painted_planks', 1.6, { color: '#ffffff', side: THREE.DoubleSide, rot: true, boot })
    : pbrMat('distressed_painted_planks', 2.0, { color: hc, side: THREE.DoubleSide, rot: true, boot });
  const tc = new THREE.Color(D.trimColor), thsl = tc.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const gilt = thsl.h > 0.07 && thsl.h < 0.17 && thsl.s > 0.5 && thsl.l > 0.35 && thsl.l < 0.75; // gold-leaf carving: metallic, worn through to wood by the peeling-paint ARM
  const trimMat = gilt ? pbrMat('wood_peeling_paint_weathered', 0.76, { color: tc, metal: 0.75, rough: 0.7 }) : pbrMat('wood_peeling_paint_weathered', 0.76, { color: D.trimColor });
  const waleMat = pbrMat('black_painted_planks', 1.6, { rot: true });
  const deckMat = pbrMat('weathered_planks', 2.2, { color: '#ece4d8', rot: true });
  // inner bulwark: painted planking (trim colour; red ochre behind gilt work) so the boards read from the deck
  const innerMat = pbrMat('distressed_painted_planks', 1.6, { color: gilt ? '#8a3a2c' : new THREE.Color(D.trimColor).lerp(new THREE.Color(1, 1, 1), 0.25), rot: true });
  const dmgMats = [hullMat, trimMat, waleMat, deckMat, innerMat];
  // ---- hull, wales, deck
  add(hullGeometry(S, far), hullMat, 'hull');
  if (!far) { add(mergeGeometries([bandGeometry(S, 0.74, 0.2, 0.06), bandGeometry(S, 0.88, 0.16, 0.05)])!, waleMat, 'wales'); add(bandGeometry(S, 0.995, 0.12, 0.07, 0.0, 0.985), trimMat, 'rubrail'); }
  add(deckGeometry(S, deckY), deckMat, 'deck', false);
  // ---- kit (atlas): keel + posts, bulwark ends, masts, spars, rigging, parts
  const K = new KitSet(7); const k = K.solid; const cloth = K.cloth;
  const keel: THREE.Vector3[] = []; for (let i = 0; i <= 12; i++) { const s = 0.01 + (i / 12) * 0.97; const p = S.pt(s, 0, 1); keel.push(V3(0, p.y - 0.06, p.z)); }
  for (let i = 1; i <= 6; i++) { const p = S.pt(0.99, i / 6, 1); keel.push(V3(0, p.y, p.z + 0.06)); }
  k.sweep(keel, () => 0.07 + 0.012 * w, { t: 'beam' }, { radial: 4, squash: 1.8 });
  { const a = S.pt(0, 0, 1), b = S.pt(0, 1, 1); k.beam(V3(0, a.y - 0.05, a.z - 0.06), V3(0, b.y + 0.15, b.z - 0.06), 0.16, 0.14, { t: 'beam' }); }
  // stern: taffrail + transom windows (bigger hulls) + name board
  const sternTop = S.sheer(0), tw = S.hb(0);
  k.box(tw * 2 + 0.1, 0.12, 0.16, { t: 'beam' }, 0, sternTop + F.bul, S.zS + 0.2);
  k.box(tw * 2, F.bul, 0.06, { t: 'paintWhite', c: D.trimColor }, 0, sternTop + F.bul / 2, S.zS + 0.24);
  if (!far && w >= 5) { const n = Math.floor(tw * 2 / 0.9); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.9; k.plane(0.5, 0.55, { t: 'window', e: 1 }, x, sternTop - 0.45, S.zS + 0.08, 0, Math.PI, 0); k.box(0.62, 0.08, 0.05, { t: 'gilt' }, x, sternTop - 0.13, S.zS + 0.06); } }
  if (!far) k.plane(Math.min(2.4, tw * 1.6), 0.3, { t: 'paintWhite', c: '#e8dcc0' }, 0, sternTop - (w >= 5 ? 1.0 : 0.35), S.zS + 0.05, 0, Math.PI, 0);
  // ---- bulwarks: the hull planking carried up above the sheer (same PBR set, so the strakes run on), painted inner
  // face, a dark cap rail. Breakable 1 m segments over the grid (one per row per side), fixed runs forward / aft.
  const gunCells = new Set<string>(); for (const p of D.parts) { const pd = PARTS[p.part]; if (!pd?.edge) continue; const sy = pd.size[1]; const side = p.x === 0 ? -1 : 1; for (let j = 0; j < sy; j++) gunCells.add(side + ':' + (p.y + j)); }
  const zOfRow = (gy: number) => l / 2 - (gy + 0.5);
  const bOut = new Acc(), bIn = new Acc(), bCap = new Acc(); const T = 0.09; const nrm = V3(), e1 = V3(), e2 = V3();
  /** quad with its face normal turned toward `hint` */
  const quadTo = (A: Acc, P: THREE.Vector3[], uv: (q: THREE.Vector3) => [number, number], hint: THREE.Vector3) => {
    const id = P.map((q) => A.v(q, ...uv(q))); nrm.crossVectors(e1.subVectors(P[1], P[0]), e2.subVectors(P[2], P[0]));
    if (nrm.dot(hint) >= 0) A.q(id[0], id[1], id[2], id[3]); else A.q(id[0], id[3], id[2], id[1]);
  };
  const uvSide = (q: THREE.Vector3): [number, number] => [q.z, q.y], uvTop = (q: THREE.Vector3): [number, number] => [q.z, q.x];
  const segment = (z0: number, z1: number, side: number, port: boolean) => {
    const n = 3; const out: THREE.Vector3[] = [], top: THREE.Vector3[] = [], inB: THREE.Vector3[] = [], inT: THREE.Vector3[] = [];
    const hgt = F.bul * (port ? 0.32 : 1);
    for (let i = 0; i <= n; i++) {
      const z = z0 + ((z1 - z0) * i) / n; const base = S.pt(S.sAt(z), 1, side);
      out.push(base.clone().setY(base.y - 0.02)); const t = V3(base.x * (1 - 0.012), base.y + hgt, base.z); top.push(t);
      inB.push(V3(base.x - side * T, deckY, z)); inT.push(V3(t.x - side * T, t.y, z));
    }
    const sideV = V3(side, 0, 0), inV = V3(-side, 0, 0), up = V3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      quadTo(bOut, [out[i], out[i + 1], top[i + 1], top[i]], uvSide, sideV);
      quadTo(bIn, [inB[i], inB[i + 1], inT[i + 1], inT[i]], uvSide, inV);
      const o0 = top[i].clone().add(V3(side * 0.035, 0.07, 0)), o1 = top[i + 1].clone().add(V3(side * 0.035, 0.07, 0)), i0 = inT[i].clone().add(V3(-side * 0.035, 0.07, 0)), i1 = inT[i + 1].clone().add(V3(-side * 0.035, 0.07, 0));
      quadTo(bCap, [o0, o1, i1, i0], uvTop, up);
      quadTo(bCap, [o0.clone().setY(o0.y - 0.07), o1.clone().setY(o1.y - 0.07), o1, o0], uvSide, sideV);
      quadTo(bCap, [i0.clone().setY(i0.y - 0.07), i1.clone().setY(i1.y - 0.07), i1, i0], uvSide, inV);
    }
    if (port) { // gunport lid, hinged open above the port
      const zc = (z0 + z1) / 2, p = S.pt(S.sAt(zc), 1, side); const y0 = p.y + hgt + 0.1, h = 0.48, ww = 0.56;
      const q = [V3(p.x + side * 0.06, y0, zc + ww / 2), V3(p.x + side * 0.06, y0, zc - ww / 2), V3(p.x + side * 0.3, y0 + h * 0.9, zc - ww / 2), V3(p.x + side * 0.3, y0 + h * 0.9, zc + ww / 2)];
      quadTo(bIn, q, uvSide, V3(side, -0.6, 0)); quadTo(bOut, q.map((v) => v.clone().add(V3(-side * 0.03, 0.02, 0))), uvSide, V3(-side, 0.6, 0));
    }
  };
  const ranges: [number, number, number, number, number, number][] = [];
  for (let gy = 0; gy < l; gy++) for (const side of [-1, 1] as const) {
    const z = zOfRow(gy); const r0 = [bOut.n, bIn.n, bCap.n]; segment(z + 0.5, z - 0.5, side, gunCells.has(side + ':' + gy));
    ranges.push([r0[0], bOut.n - r0[0], r0[1], bIn.n - r0[1], r0[2], bCap.n - r0[2]]);
  }
  for (const side of [-1, 1]) { // fixed runs forward / aft of the grid
    for (let z = l / 2; z < S.zB - 0.35; z += 0.8) segment(Math.min(S.zB - 0.3, z + 0.8), z, side, false);
    for (let z = -l / 2; z > S.zS + 0.25; z -= 0.6) segment(z, Math.max(S.zS + 0.22, z - 0.6), side, false);
  }
  const railMeshes = [add(bOut.geo(), hullMat, 'bulwark'), add(bIn.geo(), innerMat, 'bulwark-in'), add(bCap.geo(), waleMat, 'caprail')];
  const rest = railMeshes.map((m) => (m.geometry.attributes.position.array as Float32Array).slice());
  const rails: ShipRail[] = [];
  ranges.forEach((rg, i) => {
    const gy = Math.floor(i / 2), side = (i % 2 ? 1 : -1) as 1 | -1; const z = zOfRow(gy); const p = S.pt(S.sAt(z), 1, side);
    const each = (f: (P: THREE.BufferAttribute, v: number, mi: number) => void) => railMeshes.forEach((m, mi) => { const P = m.geometry.attributes.position as THREE.BufferAttribute; for (let v = rg[mi * 2]; v < rg[mi * 2] + rg[mi * 2 + 1]; v++) f(P, v, mi); P.needsUpdate = true; });
    const rail: ShipRail = {
      i, side, cell: gy, broken: false, center: V3(p.x, p.y + F.bul / 2, z),
      break() { if (rail.broken) return; rail.broken = true; each((P, v) => P.setY(v, Math.min(P.getY(v), p.y + 0.08 + ((v * 7919) % 11) * 0.014))); },
      repair() { if (!rail.broken) return; rail.broken = false; each((P, v, mi) => P.setY(v, rest[mi][v * 3 + 1])); },
    };
    rails.push(rail);
  });
  // ---- parts
  const cellToLocal = (x: number, y: number, out = V3()) => out.set(x + 0.5 - w / 2, deckY, l / 2 - (y + 0.5));
  const localToCell = (p: THREE.Vector3) => { const x = Math.floor(p.x + w / 2), y = Math.floor(l / 2 - p.z); return x >= 0 && x < w && y >= 0 && y < l ? { x, y } : null; };
  const models = new Map<ModelName, THREE.Matrix4[]>(); const putM = (n: ModelName, x: number, y: number, z: number, ry = 0, s = 1) => { (models.get(n) ?? models.set(n, []).get(n)!).push(new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ry), V3(s, s, s))); };
  const partObjects = new Map<string, THREE.Object3D>(); const lanterns: PropLight[] = []; const fx: ShipModel['fx'] = []; const masts: THREE.Vector3[] = [];
  const missing = new Set(D.damage?.missing ?? []);
  for (const p of D.parts) {
    const pd = PARTS[p.part]; const [sw, sl] = pd ? (p.rot % 2 ? [pd.size[1], pd.size[0]] : pd.size) : [1, 1];
    const c = cellToLocal(p.x + (sw - 1) / 2, p.y + (sl - 1) / 2); const anchor = new THREE.Object3D(); anchor.position.copy(c); anchor.userData = { part: p.part, uid: p.uid, x: p.x, y: p.y, w: sw, l: sl }; anchor.name = 'part:' + p.part; group.add(anchor); partObjects.set(p.uid, anchor);
    if (p.part === 'mast') { masts.push(V3(0, deckY, c.z)); continue; }
    if (far || missing.has(p.uid)) continue;
    const out = pd?.edge ? (p.x === 0 ? -Math.PI / 2 : Math.PI / 2) : (p.rot * Math.PI) / 2; // edge parts face outboard
    const ox = pd?.edge ? (p.x === 0 ? -1 : 1) : 0;
    K.at(c.x, deckY, c.z, out, () => {
      switch (p.part) {
        case 'helm': helm(k); break;
        case 'cannon': case 'long_nine': { const g = p.part === 'long_nine' ? 0.86 : 0.7; const q = V3(0, 0, -0.42 * g).applyAxisAngle(V3(0, 1, 0), out); putM('cannon', c.x + q.x, deckY, c.z + q.z, out, g); break; }
        case 'swivel': k.cyl(0.07, 0.09, 0.9, 8, W, 0, 0.45, 0.25); k.at(0, 1.0, 0.25, 0, () => navalGun(k, 0.42)); break;
        case 'crane': { k.cyl(0.13, 0.16, 3.2, 10, { t: 'beam' }, 0, 1.6, 0); k.rod(V3(0, 2.9, 0), V3(0, 2.2, 2.4), 0.07, 6, { t: 'beam' }); k.rod(V3(0, 2.25, 2.35), V3(0, 1.0, 2.35), 0.015, 4, { t: 'rope' }); k.box(0.12, 0.25, 0.05, { t: 'iron' }, 0, 0.95, 2.35); break; }
        case 'raised_deck': { k.boxB(sw, 0.9, sl, { t: 'deck' }, 0, 0, 0); for (let i = 0; i < 4; i++) k.boxB(0.8, 0.22 * (i + 1), 0.28, { t: 'deck' }, 0, 0, sl / 2 + 0.14 + (3 - i) * 0.28); break; }
        case 'kitchen': case 'big_kitchen': { const bw = p.part === 'big_kitchen' ? 1.6 : 1.0; k.boxB(bw, 0.8, 0.8, { t: 'stone' }, 0, 0, -0.3); k.box(bw * 0.8, 0.06, 0.7, { t: 'ironDark' }, 0, 0.82, -0.3); k.cyl(0.08, 0.08, 1.6, 8, { t: 'ironDark' }, bw * 0.3, 1.6, -0.5); putM('pot_enamel', c.x - 0.2, deckY + 0.85, c.z - 0.3); putM('barrel', c.x + 0.5, deckY, c.z + 0.5, 0.5, 0.8); fx.push({ kind: 'smoke', x: c.x + bw * 0.3, y: deckY + 2.5, z: c.z - 0.5 }); break; }
        case 'hammocks': { for (const x of [-0.6, 0.6]) for (const z of [-0.8, 0.8]) k.cyl(0.05, 0.05, 1.5, 6, { t: 'beam' }, x, 0.75, z); for (const x of [-0.6, 0.6]) { const pts = [V3(x, 1.25, -0.8), V3(x, 0.95, -0.3), V3(x, 0.9, 0.3), V3(x, 1.25, 0.8)]; k.strip(pts, [0.12, 0.55, 0.55, 0.12], { t: 'canvas', c: '#e8dcc0' }, { side: V3(1, 0, 0) }); } break; }
        case 'giant_bunk': { k.boxB(sw * 0.9, 0.5, sl * 0.9, W, 0, 0, 0); k.boxB(sw * 0.82, 0.18, sl * 0.82, { t: 'canvas', c: '#d8c8a8' }, 0, 0.5, 0); k.boxB(sw * 0.5, 0.18, 0.5, { t: 'canvas', c: '#f0e8d8' }, 0, 0.68, -sl * 0.3); break; }
        case 'pen': { k.boxB(sw, 0.04, sl, { t: 'straw' }, 0, 0, 0); for (const [x0, z0, x1, z1] of [[-sw / 2, -sl / 2, sw / 2, -sl / 2], [-sw / 2, sl / 2, sw / 2, sl / 2], [-sw / 2, -sl / 2, -sw / 2, sl / 2], [sw / 2, -sl / 2, sw / 2, sl / 2]]) { k.beam(V3(x0, 0.75, z0), V3(x1, 0.75, z1), 0.06, 0.1, W); k.beam(V3(x0, 0.4, z0), V3(x1, 0.4, z1), 0.06, 0.1, W); } for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.boxB(0.1, 0.85, 0.1, W, (x * sw) / 2, 0, (z * sl) / 2); break; }
        case 'training': { const info = newInfo('d'); BUILDERS.training_dummy(K, { seed: 3 }, info); break; }
        case 'storage': putM('crate', c.x, deckY, c.z - 0.2, 0.1); putM('crate_small', c.x + 0.05, deckY + 0.46, c.z - 0.2, -0.2); putM('barrel', c.x - 0.1, deckY, c.z + 0.6, 0.4, 0.85); break;
        case 'barrels': putM('barrel', c.x - 0.2, deckY, c.z - 0.15, 0.2, 0.75); putM('barrel', c.x + 0.25, deckY, c.z + 0.2, 1.4, 0.75); break;
        case 'workshop': putM('table', c.x, deckY, c.z, out); putM('crate_small', c.x + 0.6, deckY, c.z + 0.7, 0.3); putM('spade', c.x - 0.7, deckY, c.z + 0.6, 0.6); break;
        case 'sick_bay': { k.boxB(0.8, 0.45, 1.8, W, -0.3, 0, 0); k.boxB(0.72, 0.1, 1.7, { t: 'canvas', c: '#f2ece0' }, -0.3, 0.45, 0); putM('bottles', c.x + 0.6, deckY, c.z - 0.5, 0.4, 0.8); break; }
        case 'armor': k.box(0.06, F.bul * 0.9, 0.95, { t: 'ironDark' }, ox * 0.05, F.bul * 0.5 + 0.1, 0); break;
        case 'ramp': k.box(0.7, 0.06, 2.2, { t: 'deck' }, 0, 0.45, 0.6, -0.35, 0, 0); break;
        case 'lanterns': { k.cyl(0.04, 0.05, 1.9, 6, W, 0, 0.95, 0); k.beam(V3(0, 1.85, 0), V3(0, 1.85, 0.32), 0.05, 0.05, W); break; }
        default: putM('crate', c.x, deckY, c.z, out);
      }
    });
    if (p.part === 'lanterns') { const q = V3(0, 0, 0.32).applyAxisAngle(V3(0, 1, 0), out); putM('lantern', c.x + q.x, deckY + 1.5, c.z + q.z, 0); lanterns.push({ x: c.x + q.x, y: deckY + 1.6, z: c.z + q.z, color: 0xffb060, intensity: 5, dist: 9, night: true }); }
  }
  // ---- masts, spars, sails, rigging
  if (!masts.length) masts.push(V3(0, deckY, l * 0.1));
  masts.sort((a, b) => b.z - a.z); // fore first
  const square = D.hull === 'brig' || D.hull === 'galleon';
  const sails = new Acc(); let sailN = 0; const ropes: [THREE.Vector3, THREE.Vector3, number][] = []; const lines: number[] = [];
  const sail = (corners: THREE.Vector3[], belly: THREE.Vector3, depth: number, fore = false) => { // corners: foot0, foot1, head1, head0 (quad) or 3 for a triangle
    const nx = 10, ny = 10; const base = sails.n; const cx = sailN % 4, cy = Math.floor(sailN / 4); sailN++;
    const tri = corners.length === 3; const [a, b, c2, d2] = tri ? [corners[0], corners[1], corners[2], corners[2]] : corners;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const u = i / nx, v = j / ny; const P = a.clone().lerp(b, u).lerp(d2.clone().lerp(c2, u), v);
      const wgt = fore ? Math.sin(Math.PI * Math.min(1, u * 1.15)) * (0.55 + 0.45 * Math.sin(Math.PI * v)) : Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * 0.85 + 0.15));
      P.addScaledVector(belly, depth * wgt * 0.8);
      sails.v(P, (P.x + P.z) * 1, P.y, (cx + 0.02 + u * 0.96) / 4, (cy + 0.02 + v * 0.96) / 4, belly, depth * wgt);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = base + j * (nx + 1) + i; sails.q(q, q + 1, q + nx + 2, q + nx + 1); }
  };
  const B = S.B; const sprTip = V3(0, S.sheer(1) + 0.4 + F.sprit * 0.35, S.zB + F.sprit * 0.92);
  if (!far) { k.rod(V3(0, S.sheer(0.97) + 0.1, S.zB - 0.9), sprTip, 0.09 + w * 0.012, 8, { t: 'beam' }, 0.05); }
  masts.forEach((m0, mi) => {
    const main = masts.length === 1 || mi === 1; const H = F.mastH * (main ? 1 : mi === 0 ? 0.92 : 0.8); const r0 = 0.1 + w * 0.022; const top = deckY + H;
    k.cyl(r0 * 0.55, r0, H * 0.66, 10, { t: 'beam', rot: true }, 0, deckY + H * 0.33, m0.z);
    k.cyl(r0 * 0.3, r0 * 0.5, H * 0.38, 8, { t: 'beam', rot: true }, 0, deckY + H * 0.81, m0.z);
    k.cyl(r0 * 0.9, r0 * 1.1, 0.25, 10, { t: 'woodDark' }, 0, deckY + 0.12, m0.z); // partners
    if (!far) k.box(r0 * 6, 0.1, r0 * 5, { t: 'woodDark' }, 0, deckY + H * 0.64, m0.z); // top / crosstrees
    k.sphere(r0 * 0.45, 8, 6, { t: 'woodDark' }, 0, top + 0.08, m0.z);
    const yard = (y: number, half: number) => { k.rod(V3(-half, y, m0.z + r0 * 1.2), V3(half, y, m0.z + r0 * 1.2), 0.05 + w * 0.006, 6, { t: 'beam' }, 0.03 + w * 0.004); ropes.push([V3(-half, y, m0.z + r0), V3(0, y + 1.0, m0.z), 0.012]); ropes.push([V3(half, y, m0.z + r0), V3(0, y + 1.0, m0.z), 0.012]); };
    if (square && !(masts.length === 3 && mi === 2)) {
      const levels = [[deckY + 1.6, deckY + H * 0.42, B * 1.25], [deckY + H * 0.42, deckY + H * 0.68, B * 1.0], [deckY + H * 0.68, deckY + H * 0.88, B * 0.7]];
      levels.forEach(([y0, y1, hw], li) => { yard(y1, hw); const hw0 = li ? levels[li - 1][2] : hw * 1.05; sail([V3(-hw0 * 0.98, y0 + (li ? 0.1 : 0), m0.z + r0 * 1.6), V3(hw0 * 0.98, y0 + (li ? 0.1 : 0), m0.z + r0 * 1.6), V3(hw * 0.97, y1 - 0.1, m0.z + r0 * 1.6), V3(-hw * 0.97, y1 - 0.1, m0.z + r0 * 1.6)], V3(0, 0, 1), 0.9 + li * -0.2); });
      yard(deckY + 1.6, B * 1.3);
    } else { // gaff rig: boom + gaff + mainsail (aft of the mast)
      const boomL = Math.min(l * 0.55, H * 0.55), gaffL = boomL * 0.7; const yB = deckY + 1.25, yT = deckY + H * 0.72;
      const bEnd = V3(0, yB + 0.25, m0.z - boomL), gEnd = V3(0, yT + gaffL * 0.5, m0.z - gaffL * 0.88);
      k.rod(V3(0, yB, m0.z - r0), bEnd, 0.06 + w * 0.008, 6, { t: 'beam' }, 0.045); k.rod(V3(0, yT, m0.z - r0), gEnd, 0.05 + w * 0.006, 6, { t: 'beam' }, 0.035);
      sail([V3(0, yB + 0.08, m0.z - r0 * 1.5), bEnd.clone().add(V3(0, 0.08, 0.1)), gEnd.clone().add(V3(0, -0.08, 0.1)), V3(0, yT - 0.05, m0.z - r0 * 1.5)], V3(1, 0, 0), 0.7, true);
      ropes.push([gEnd, V3(0, top - 0.3, m0.z), 0.012]); ropes.push([bEnd, V3(0, deckY + 0.05, m0.z - boomL - 0.4).setY(Math.max(deckY + 0.6, S.sheer(0.02))), 0.012]);
    }
    if (masts.length === 3 && mi === 2) { // mizzen: gaff spanker
      const boomL = Math.min(l * 0.3, 5), yB = deckY + 1.4, yT = deckY + H * 0.68; const bEnd = V3(0, yB + 0.2, m0.z - boomL), gEnd = V3(0, yT + 1.6, m0.z - boomL * 0.8);
      k.rod(V3(0, yB, m0.z - r0), bEnd, 0.06, 6, { t: 'beam' }, 0.045); k.rod(V3(0, yT, m0.z - r0), gEnd, 0.05, 6, { t: 'beam' }, 0.035);
      sail([V3(0, yB + 0.1, m0.z - r0 * 1.5), bEnd, gEnd, V3(0, yT, m0.z - r0 * 1.5)], V3(1, 0, 0), 0.6, true);
    }
    // shrouds (3 a side) + ratlines; stays
    const sAt = S.sAt(m0.z); const yTop = deckY + H * (square ? 0.64 : 0.86);
    for (const side of [-1, 1]) {
      const feet: THREE.Vector3[] = []; for (let j = 0; j < 3; j++) { const z = m0.z - 0.25 - j * 0.45; const p = S.pt(S.sAt(z), 1, side); feet.push(V3(p.x + side * 0.08, p.y + 0.1, z)); }
      const head = V3(side * r0, yTop, m0.z);
      for (const f of feet) { ropes.push([f, head, 0.022 + w * 0.002]); if (!far) { k.cyl(0.065, 0.065, 0.05, 8, { t: 'woodDark' }, f.x, f.y + 0.12, f.z, 0, 0, Math.PI / 2); k.box(0.03, 0.5, 0.045, { t: 'ironDark' }, f.x + side * 0.02, f.y - 0.18, f.z); } }
      if (!far) { const p0 = S.pt(S.sAt(m0.z - 0.7), 1, side); k.box(0.2, 0.06, 1.5, W, p0.x + side * 0.08, p0.y + 0.02, m0.z - 0.7); } // channel
      if (!far) for (let y = feet[0].y + 0.45; y < yTop - 0.4; y += 0.42) { const t = (y - feet[0].y) / (yTop - feet[0].y); const a = feet[0].clone().lerp(head, t), b = feet[2].clone().lerp(head, t); lines.push(a.x, a.y, a.z, b.x, b.y, b.z); }
      void sAt;
    }
    const fwd = mi === 0 ? sprTip : V3(0, deckY + masts[mi - 1].y * 0 + F.mastH * 0.6, masts[mi - 1].z);
    ropes.push([V3(0, top - 0.2, m0.z), fwd, 0.022]);
    if (mi === 0 && !square) sail([sprTip.clone().add(V3(0, -0.1, -0.2)), V3(0, deckY + 1.2, m0.z + 1.2), V3(0, top - 0.6, m0.z + 0.2)], V3(1, 0, 0), 0.55, true); // jib
    if (mi === 0 && square) sail([sprTip.clone().lerp(V3(0, S.sheer(0.97), S.zB), 0.28), V3(0, S.sheer(0.9) + 0.9, S.zB - 1.4), V3(0, deckY + H * 0.5, m0.z + 0.4)], V3(1, 0, 0), 0.5, true);
    if (mi === masts.length - 1) for (const side of [-1, 1]) ropes.push([V3(0, top - 0.3, m0.z), V3(side * S.hb(0.02) * 0.8, S.sheer(0.02) + 0.3, S.zS + 0.4), 0.016]);
  });
  // flag at the main masthead, figurehead, anchor, stern lanterns
  const mainM = masts[masts.length === 1 ? 0 : 1]; const flagTop = deckY + F.mastH;
  const flagKey = (D.flag in { flag_jolly: 1, flag_biscuit: 1, flag_crossed_ladles: 1, flag_eye: 1, flag_crown: 1, flag_wyrm: 1, flag_admiralty: 1, flag_magpie: 1 } ? D.flag : 'flag_jolly') as TexKey;
  k.cyl(0.02, 0.02, 1.2, 4, { t: 'beam' }, 0, flagTop + 0.5, mainM.z);
  const fw = 0.8 + w * 0.13, fh = fw * 0.62;
  cloth.sheet(fw, fh, 8, 4, { t: flagKey, sway: (x: number) => Math.max(0, x + 0.5) * 1.4 }, 0, flagTop + 1.1 - fh / 2, mainM.z - fw / 2 - 0.03, 0, Math.PI / 2, 0);
  const fig: ModelName | null = D.figurehead === 'whale' ? 'statue_whale' : D.figurehead === 'shark' ? 'statue_shark' : D.figurehead === 'bust' ? 'bust' : null;
  if (fig && !far) { const p = S.pt(0.985, 0.82, 1); const sc = 0.45 + w * 0.08; const m = new THREE.Matrix4().compose(V3(0, p.y - sc * 0.3, p.z + 0.1), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0, 0)), V3(sc, sc, sc)); (models.get(fig) ?? models.set(fig, []).get(fig)!).push(m); }
  if (!far) { const p = S.pt(0.9, 1, 1); const sc = 0.45 + w * 0.07; putM('anchor', p.x + 0.1, Math.max(0.25, p.y - 1.5 * sc * 0.82), p.z, Math.PI / 2, sc); }
  if (!far && w >= 4) for (const side of [-1, 1]) { const x = side * (tw - 0.15), y = sternTop + F.bul + 0.1, z = S.zS + 0.25; k.cyl(0.03, 0.03, 0.4, 5, { t: 'iron' }, x, y + 0.2, z); putM('lantern', x, y + 0.4, z, 0, 1.4); lanterns.push({ x, y: y + 0.6, z, color: 0xffb060, intensity: 6, dist: 10, night: true }); }
  // ---- build
  const kitG = K.build({ shadows: !far }); kitG.name = 'kit'; group.add(kitG);
  // ropes: 4-sided tubes in the atlas rope tile
  // standing rigging (shrouds, stays) is tarred dark; running rigging (halyards, sheets, lifts) is pale hemp
  const rk = new Kit(5); for (const [a, b, r] of ropes) { const mid = a.clone().lerp(b, 0.5).add(V3(0, -a.distanceTo(b) * 0.012, 0)); rk.tube([a, mid, b], r, { t: 'rope', c: r >= 0.016 ? '#4a3e32' : '#a08a66' }, 4); }
  const ropeMesh = rk.build('solid', { shadows: false }); ropeMesh.name = 'rigging'; group.add(ropeMesh);
  if (lines.length) { const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)); const ls = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x2a2018 })); ls.name = 'ratlines'; group.add(ls); }
  for (const [n, mats] of models) group.add(instanceModel(n, mats));
  // sails: linen PBR + per-sail hole cells in a shared alpha map (channel 1); billow + flutter in the vertex shader
  const holes = document.createElement('canvas'); holes.width = holes.height = 256; const hg = holes.getContext('2d')!; hg.fillStyle = '#fff'; hg.fillRect(0, 0, 256, 256);
  const holeTex = new THREE.CanvasTexture(holes); holeTex.channel = 1; holeTex.colorSpace = THREE.NoColorSpace;
  const linen = (suf: string, srgb: boolean) => { const t = tex('rough_linen', suf, srgb).clone(); t.repeat.set(1 / 0.9, 1 / 0.9); t.needsUpdate = true; return t; };
  const sailMat = new THREE.MeshStandardMaterial({ map: linen('diff', true), normalMap: linen('nor', false), roughness: 0.95, color: sailTint(D.sailColor), side: THREE.DoubleSide, alphaMap: holeTex, alphaTest: 0.5 });
  const SU = { uBillow: { value: 0.8 }, uTime: { value: 0 }, uSide: { value: 1 }, uFlap: { value: 0.2 } };
  sailMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SU);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPanel;').replace('#include <map_fragment>', `#include <map_fragment>
      { // sewn cloths: 0.6 m panels with doubled seams
        float f = abs(fract(vPanel.x / 0.6) - 0.5) * 0.6; diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(0.27, 0.295, f); }`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      { // canvas transmits sunlight: the shaded face of a backlit sail glows (seams read darker against it)
        float tr = max(0.0, -dot(normal, directionalLights[0].direction)); reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * tr * 0.3; }
      #endif`);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aBelly; uniform float uBillow, uTime, uSide, uFlap; varying vec2 vPanel;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPanel = uv; vec3 bd = aBelly; if (abs(bd.x) > 0.0) bd.x *= uSide;
        transformed += bd * (uBillow - 0.8) * 1.2 + bd * sin(uTime * 7.0 + position.y * 1.3 + position.z * 0.7) * uFlap * 0.22;`);
  };
  sailMat.customProgramCacheKey = () => 'ship-sail';
  const sailMesh = add(sails.geo(true), sailMat, 'sails');
  // ---- bounds, buoyancy, damage
  const bounds = new THREE.Box3(); for (const m of meshes) { m.geometry.computeBoundingBox(); bounds.union(m.geometry.boundingBox!); } bounds.expandByPoint(V3(0, deckY + F.mastH + 1.2, 0)); bounds.expandByPoint(sprTip);
  const buoy: THREE.Vector3[] = []; for (const s of [0.12, 0.5, 0.86]) for (const side of [-1, 1]) buoy.push(V3(side * S.hb(s) * 0.75, 0, S.zS + (S.zB - S.zS) * s)); buoy.push(V3(0, 0, S.zB - 0.4), V3(0, 0, S.zS + 0.2));
  let fireFx: ShipModel['fx'] = [];
  const setDamage = (dm: number | ShipDesign['damage']) => {
    const k01 = typeof dm === 'number' ? dm : Math.min(1, (dm.sails ?? 0) * 0.5 + (dm.railings?.length ?? 0) / Math.max(1, rails.length) + (dm.fire?.length ?? 0) * 0.1);
    for (const m of dmgMats) (m.userData.dmg as { value: number }).value = Math.min(1, k01);
    const sailK = typeof dm === 'number' ? dm : dm.sails ?? 0;
    hg.fillStyle = '#fff'; hg.fillRect(0, 0, 256, 256); hg.fillStyle = '#000';
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < Math.round(sailK * 40); i++) { const x = rnd() * 256, y = rnd() * 256, r = 2 + rnd() * 5 * (0.5 + sailK); hg.beginPath(); for (let a = 0; a < 9; a++) { const rr = r * (0.6 + rnd() * 0.6); const ang = (a / 9) * Math.PI * 2; hg.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr); } hg.fill(); }
    holeTex.needsUpdate = true;
    if (typeof dm === 'number') { rails.forEach((r, i) => { const h = ((i * 2654435761) >>> 0) / 4294967296; if (h < dm * 0.5) r.break(); else r.repair(); }); fireFx = []; }
    else { rails.forEach((r) => (dm.railings ?? []).includes(r.i) ? r.break() : r.repair()); fireFx = (dm.fire ?? []).map((ci) => { const p = cellToLocal(ci % w, Math.floor(ci / w)); return { kind: 'fire' as const, x: p.x, y: p.y + 0.2, z: p.z }; }); }
    model.fx = [...fx, ...fireFx];
  };
  // a couple of real lights for the lanterns (the game may add more)
  const pls = lanterns.slice(0, 2).map((L) => { const pl = new THREE.PointLight(L.color, 0, L.dist, 2); pl.position.set(L.x, L.y, L.z); group.add(pl); return pl; });
  let t = 0;
  const model: ShipModel = {
    design: D, group, deckY, length: S.zB - S.zS, beam: S.B * 2, bounds, cellToLocal, localToCell, buoyancyPoints: buoy, rails, partObjects, lanterns, fx: [...fx], masts,
    setDamage,
    setWind(dir, strength) { SU.uBillow.value = 0.25 + 0.75 * Math.min(1, Math.max(0, strength)); SU.uSide.value = dir.x >= 0 ? 1 : -1; SU.uFlap.value = 0.08 + (1 - Math.min(1, strength)) * 0.25; },
    update(dt, night = 0) { t += dt; SU.uTime.value = t; for (const [i, pl] of pls.entries()) { pl.intensity = lanterns[i].intensity * night * (0.9 + 0.1 * Math.sin(t * 11 + i)); pl.visible = night > 0.02; } },
    debugGrid() { const pts: number[] = []; for (let x = 0; x <= w; x++) pts.push(x - w / 2, deckY + 0.03, l / 2, x - w / 2, deckY + 0.03, -l / 2); for (let y = 0; y <= l; y++) pts.push(-w / 2, deckY + 0.03, l / 2 - y, w / 2, deckY + 0.03, l / 2 - y); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); const ls = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x40ffd0 })); ls.name = 'ship-grid'; return ls; },
    drawCount: 0,
    dispose() { group.traverse((o) => { const g = (o as THREE.Mesh).geometry; if (g) g.dispose(); }); holeTex.dispose(); group.removeFromParent(); },
  };
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh || (o as THREE.LineSegments).isLineSegments) model.drawCount++; }); model.drawCount += models.size;
  if (D.damage && (D.damage.sails || D.damage.railings?.length || D.damage.fire?.length)) setDamage(D.damage);
  void sailMesh;
  return model;
}
