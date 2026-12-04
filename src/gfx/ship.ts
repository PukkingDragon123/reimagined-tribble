// Ships: buildShip(design | presetId) -> ShipModel. A lofted hull (sheer, tumblehome, raked stem, transom, keel, stem
// and stern posts, two wales, gunports) in 2k Poly Haven plank PBR, a planked deck aligned to design.grid, breakable
// bulwark segments with framed gun ports, masts / yards / gaffs with billowing linen sails (sewn cloths, tablings,
// reef bands + reef points, patches, stains, damage holes), standing rigging set up on deadeye pairs with chain plates,
// ratlines, running rigging through blocks to pin / fife rails, stern windows + lanterns, rudder, a figurehead slot
// (GLB statue or the carved gull), anchor, and the placed parts (procedural naval guns, helm, galley... + GLB props).
//
// Ship-local frame: origin on the waterline amidships, +y up, +z = bow (forward), +x = port. Grid cell (gx, gy):
// gx across the beam (0..w-1, 0 = starboard side), gy along the length (0 = bow). 1 cell = 1 m.
//   const ship = buildShip('starter'); scene.add(ship.group);
//   ship.cellToLocal(1, 3)  -> deck point (local)       ship.localToCell(p) -> { x, y } | null
//   ship.rails[4].break();  ship.setDamage(0.4);  ship.setWind(new THREE.Vector2(0.3, 1), 0.8);  ship.update(dt, night)
//   ship.figurehead.add(myCarving)   // slot at the stem head (+z forward); buildShip(d, { figurehead: false }) leaves it empty
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ShipDesign, PlacedPart } from '../data/types';
import { PARTS } from '../data/shipparts';
import { Kit, prim, mat4 } from './props/kit';
import { keepPatch } from './props/worldmat';
import { KitSet, newInfo, type PropLight } from './props/core';
import { BUILDERS } from './props';
import { instanceModel, MODELS, type ModelName } from './models';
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
  /** figurehead slot on the forward face of the stem head: +z forward, +y up the raked stem (leans out over the water); userData.size = suggested size (m) */ figurehead: THREE.Object3D;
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
  mat.customProgramCacheKey = () => 'ship-pbr'; keepPatch(mat);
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
  const A = new Acc(); const N = far ? 14 : Math.round(Math.min(44, 28 + S.l * 1.25)), M = far ? 6 : 16;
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
  for (const [x, z] of [[-0.25, 0.3], [0.25, 0.3], [-0.25, -0.38], [0.25, -0.38]]) k.cyl(0.11 * s, 0.11 * s, 0.07 * s, s < 0.6 ? 8 : 10, { t: 'woodDark' }, x * s, 0.11 * s, z * s, 0, 0, Math.PI / 2);
  for (const z of [0.3, -0.38]) k.cyl(0.025 * s, 0.025 * s, 0.56 * s, 6, { t: 'iron' }, 0, 0.11 * s, z * s, 0, 0, Math.PI / 2);
  const prof = [[0, 0], [0.11, 0], [0.135, 0.03], [0.13, 0.08], [0.145, 0.1], [0.14, 0.14], [0.125, 0.16], [0.12, L * 0.45], [0.128, L * 0.47], [0.116, L * 0.5], [0.1, L * 0.9], [0.112, L * 0.94], [0.118, L], [0.085, L + 0.01], [0.085, L - 0.1], [0, L - 0.1]].map(([r, y]) => [r * s, y * s]);
  k.at(0, 0.56 * s, -0.42 * s, 0, () => k.lathe(prof, s < 0.6 ? 8 : 12, { t: 'ironDark' }, 0, 0, 0, Math.PI / 2, 0, 0), 0, 0, 1);
  k.sphere(0.06 * s, s < 0.6 ? 6 : 8, s < 0.6 ? 4 : 6, { t: 'ironDark' }, 0, 0.56 * s, -0.47 * s);
  k.cyl(0.035 * s, 0.035 * s, 0.42 * s, 6, { t: 'ironDark' }, 0, 0.56 * s, -0.05 * s, 0, 0, Math.PI / 2);
}
function helm(k: Kit) {
  k.boxB(0.22, 0.85, 0.34, W, 0, 0, 0); k.boxB(0.5, 0.08, 0.5, W, 0, 0, 0);
  const R = 0.46, ring: THREE.Vector3[] = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; ring.push(V3(Math.cos(a) * R, 1.0 + Math.sin(a) * R, 0.24)); }
  k.tube(ring, 0.03, { t: 'woodDark' }, 6, true);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.rod(V3(0, 1.0, 0.24), V3(Math.cos(a) * (R + 0.16), 1.0 + Math.sin(a) * (R + 0.16), 0.24), 0.018, 5, { t: 'woodDark' }, 0.026); }
  k.cyl(0.08, 0.08, 0.1, 10, { t: 'brass' }, 0, 1.0, 0.24, Math.PI / 2, 0, 0);
}

// ---------------------------------------------------------------- rigging hardware + carving (atlas kit)
const UPV = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
/** rigging block: oval elm shell (flattened cheeks), rope strop with an iron eye toward `toward` (what it hangs from),
 *  sheave pin through the cheeks; double blocks are fatter */
function rigBlock(k: Kit, p: THREE.Vector3, toward: THREE.Vector3, size: number, dbl = false, lo = false) {
  k.with(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(UPV, toward), ONE), () => {
    const hw = size * (dbl ? 0.34 : 0.27), hl = size * 0.5, ht = size * (dbl ? 0.28 : 0.2); const n = lo ? 6 : 7;
    k.add(lo ? prim.sphere(6, 4) : prim.sphere(7, 5), { t: 'woodDark', c: '#8a6e58' }, mat4(0, 0, 0, 0, 0, 0, hw, hl, ht));
    const ring: THREE.Vector3[] = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; ring.push(new THREE.Vector3(Math.cos(a) * hw * 1.03, Math.sin(a) * hl * 1.03, 0)); }
    k.tube(ring, size * 0.055, { t: 'rope', c: '#5a4a38' }, 3, true, n);
    k.tube([new THREE.Vector3(0, hl * 1.0, 0), new THREE.Vector3(size * 0.11, hl * 1.28, 0), new THREE.Vector3(0, hl * 1.56, 0), new THREE.Vector3(-size * 0.11, hl * 1.28, 0)], size * 0.04, { t: 'iron' }, 3, true, lo ? 3 : 4);
  });
}
/** deadeye: a grooved elm disc (lathe profile around y) */
const deadeyeProfile = (r: number) => { const t = r * 0.62; return [[0.001, -t / 2], [r * 0.86, -t / 2], [r, -t * 0.12], [r, t * 0.12], [r * 0.86, t / 2], [0.001, t / 2]]; };
/** carved figurehead: a gull leaning out over the water, painted and weathered (slot space: +z forward, s = size m) */
function gullFigure(k: Kit, s: number) {
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x * s, y * s, z * s);
  const white = { t: 'paintWhite' as TexKey, c: '#f2eee6' }, grey = { t: 'paintWhite' as TexKey, c: '#a9aaa6' }, ochre = { t: 'paintWhite' as TexKey, c: '#e2a446' };
  const body = (t: number) => s * (t < 0.22 ? 0.11 + 0.065 * Math.sin((t / 0.22) * Math.PI / 2) : t < 0.6 ? 0.175 - 0.105 * ((t - 0.22) / 0.38) : t < 0.8 ? 0.07 + 0.022 * Math.sin(((t - 0.6) / 0.2) * Math.PI / 2) : 0.092 - 0.07 * ((t - 0.8) / 0.2));
  k.sweep([P(0, -0.08, -0.1), P(0, -0.01, 0.06), P(0, 0.04, 0.25), P(0, 0.1, 0.42), P(0, 0.19, 0.54), P(0, 0.25, 0.64), P(0, 0.262, 0.75)], body, white, { radial: 10, seg: 16, cap: true });
  k.sweep([P(0, 0.258, 0.74), P(0, 0.246, 0.84), P(0, 0.214, 0.91), P(0, 0.186, 0.93)], [0.034 * s, 0.022 * s, 0.012 * s, 0.003 * s], ochre, { radial: 6, seg: 6, squash: 0.65, cap: true });
  for (const sx of [-1, 1]) k.sphere(0.016 * s, 6, 4, { t: 'ironDark' }, sx * 0.052 * s, 0.282 * s, 0.705 * s);
  // wings folded back along the bows, primaries fanned at the trailing edge
  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.quadraticCurveTo(0.36 * s, 0.11 * s, 0.8 * s, 0.05 * s);
  for (const [x, y] of [[0.7, -0.02], [0.76, -0.06], [0.6, -0.07], [0.66, -0.11], [0.5, -0.12], [0.55, -0.16], [0.38, -0.16], [0.42, -0.2], [0.18, -0.2]]) sh.lineTo(x * s, y * s);
  sh.quadraticCurveTo(0.02 * s, -0.19 * s, 0, 0);
  for (const sx of [-1, 1]) k.at(sx * 0.125 * s, 0.07 * s, 0.13 * s, 0, () => k.extrude(sh, 0.04 * s, grey, 0, 0, 0, 0, Math.PI / 2, 0.32, 0.01 * s), 0, -sx * 0.18, 1);
}

/** weathered canvas tint: sun-bleached toward oat, and dyed (dark) canvas never below a faded charcoal */
function sailTint(c: THREE.ColorRepresentation) {
  const t = new THREE.Color(c).multiply(new THREE.Color(0.86, 0.83, 0.76)); const h = t.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  if (h.l < 0.36) t.setHSL(h.h, h.s * 0.7, 0.36 + h.l * 0.25, THREE.SRGBColorSpace);
  return t;
}

export function buildShip(d: ShipDesign | ShipPresetId, o: { detail?: 'near' | 'far'; /** false: leave the figurehead slot empty */ figurehead?: boolean } = {}): ShipModel {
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
  if (!far) {
    // wales (thick black strakes), a third low wale on the big hulls, the rub rail, and a painted strake: the sheer
    // strake on small hulls, the gun-deck band on the galleon (its lower ports sit on it)
    const wl = D.hull === 'galleon' ? [0.66, 0.93] : [0.74, 0.88]; const big = D.hull === 'brig' || D.hull === 'galleon';
    const wales = [bandGeometry(S, wl[0], 0.2, 0.06), bandGeometry(S, wl[1], 0.16, 0.05)]; if (big) wales.push(bandGeometry(S, 0.55, 0.13, 0.045, 0.07, 0.93));
    add(mergeGeometries(wales)!, waleMat, 'wales'); add(bandGeometry(S, 0.995, 0.12, 0.07, 0.0, 0.985), trimMat, 'rubrail');
    add(D.hull === 'galleon' ? bandGeometry(S, 0.8, 0.34, 0.014, 0.08, 0.93) : bandGeometry(S, 0.948, 0.1, 0.014, 0.02, 0.975), trimMat, 'strake');
  }
  add(deckGeometry(S, deckY), deckMat, 'deck', false);
  if (!far && D.hull === 'galleon') { // the lower gun deck: closed port lids (proud, framed) along the painted band
    const A = new Acc(); const nP = Math.floor(((S.zB - S.zS) * 0.54) / 1.9); const up = V3(0, 1, 0);
    for (const side of [-1, 1]) for (let i = 0; i < nP; i++) {
      const s0 = 0.23 + (i + 0.5) * (0.54 / nP); const P = S.pt(s0, 0.8, side); const t = S.pt(s0 + 0.004, 0.8, side).sub(S.pt(s0 - 0.004, 0.8, side)).normalize(); const n = V3(side * t.z, 0, -side * t.x).normalize();
      for (const [ww, hh, dd] of [[0.6, 0.52, 0.03], [0.48, 0.4, 0.06]]) {
        const c = (a: number, b: number, d: number) => P.clone().addScaledVector(t, a * ww / 2).addScaledVector(up, b * hh / 2).addScaledVector(n, d);
        const f = [c(-1, -1, dd), c(1, -1, dd), c(1, 1, dd), c(-1, 1, dd)], bk = [c(-1, -1, 0), c(1, -1, 0), c(1, 1, 0), c(-1, 1, 0)];
        const q = (Q: THREE.Vector3[], h: THREE.Vector3) => { const id = Q.map((v) => A.v(v, v.z + v.x, v.y)); const nn = V3().subVectors(Q[1], Q[0]).cross(V3().subVectors(Q[2], Q[0])); if (nn.dot(h) >= 0) A.q(id[0], id[1], id[2], id[3]); else A.q(id[0], id[3], id[2], id[1]); };
        q(f, n); q([bk[0], bk[1], f[1], f[0]], up.clone().negate()); q([bk[3], bk[2], f[2], f[3]], up); q([bk[0], bk[3], f[3], f[0]], t.clone().negate()); q([bk[1], bk[2], f[2], f[1]], t);
      }
    }
    add(A.geo(), waleMat, 'ports');
  }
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
  /** transom surface z at height y (it rakes aft toward the sheer) */
  const zT = (y: number) => { const k0 = S.keel(0); return S.zS - 0.22 * Math.min(1, Math.max(0, (y + k0) / (S.sheer(0) + k0))); };
  const trimS = { t: (gilt ? 'gilt' : 'paintWhite') as TexKey, c: gilt ? undefined : D.trimColor };
  if (!far) { // stern windows on every hull: glazed lights in moulded frames, a sill and cornice across the row, name board
    const big = w >= 5; const nW = big ? Math.max(3, Math.floor((tw * 2) / 0.95)) : 2; const wh = big ? 0.56 : Math.min(0.34, (sternTop - 0.3) * 0.5), ww = wh * (big ? 0.86 : 0.82);
    const yC = sternTop - (big ? 0.62 : 0.2) - wh / 2; const pitch = (tw * (big ? 1.55 : 1.2)) / nW;
    k.box(pitch * nW + 0.2, 0.08, 0.09, trimS, 0, yC + wh / 2 + 0.1, zT(yC + wh / 2 + 0.1) - 0.03);
    k.box(pitch * nW + 0.24, 0.09, 0.12, trimS, 0, yC - wh / 2 - 0.1, zT(yC - wh / 2 - 0.1) - 0.04);
    for (let i = 0; i < nW; i++) {
      const x = (i - (nW - 1) / 2) * pitch, z = zT(yC) - 0.015;
      k.plane(ww, wh, { t: 'window', e: 1 }, x, yC, z - 0.004, 0, Math.PI, 0);
      for (const sx of [-1, 1]) k.box(0.055, wh + 0.11, 0.05, trimS, x + sx * (ww / 2 + 0.027), yC, z - 0.02);
      for (const sy of [-1, 1]) k.box(ww + 0.11, 0.055, 0.05, trimS, x, yC + sy * (wh / 2 + 0.027), z - 0.02);
    }
    if (big) k.plane(Math.min(2.6, tw * 1.5), 0.3, { t: 'paintWhite', c: '#e8dcc0' }, 0, yC - wh / 2 - 0.42, zT(yC - wh / 2 - 0.42) - 0.02, 0, Math.PI, 0);
    // rudder on the stern post: tapered blade raked with the post, iron pintle straps
    const yR0 = -S.keel(0) + 0.08, yR1 = sternTop - 0.02, hR = yR1 - yR0, rake = zT(yR0) - zT(yR1), cw = 0.32 + w * 0.06;
    const rs = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(cw * 0.6, 0), new THREE.Vector2(cw, hR * 0.07), new THREE.Vector2(cw * 0.72 + rake, hR * 0.72), new THREE.Vector2(rake + 0.14, hR), new THREE.Vector2(rake, hR)]);
    k.extrude(rs, 0.08 + w * 0.012, { t: 'beam', c: '#7c6656' }, 0, yR0, zT(yR0) - 0.14, 0, Math.PI / 2, 0);
    for (const t of [0.22, 0.5, 0.78]) { const y = yR0 + hR * t; k.box(0.11 + w * 0.012, 0.05, 0.42, { t: 'ironDark' }, 0, y, zT(y) - 0.2); }
  }
  // ---- bulwarks: the hull planking carried up above the sheer (same PBR set, so the strakes run on), painted inner
  // face, a dark cap rail. Breakable 1 m segments over the grid (one per row per side), fixed runs forward / aft.
  const gunCells = new Set<string>(); for (const p of D.parts) { const pd = PARTS[p.part]; if (!pd?.edge || (p.part !== 'cannon' && p.part !== 'long_nine')) continue; /* ports for the great guns only */ const sy = pd.size[1]; const side = p.x === 0 ? -1 : 1; for (let j = 0; j < sy; j++) gunCells.add(side + ':' + (p.y + j)); }
  const zOfRow = (gy: number) => l / 2 - (gy + 0.5);
  const bOut = new Acc(), bIn = new Acc(), bCap = new Acc(); const T = 0.09; const nrm = V3(), e1 = V3(), e2 = V3();
  /** quad with its face normal turned toward `hint` */
  const quadTo = (A: Acc, P: THREE.Vector3[], uv: (q: THREE.Vector3) => [number, number], hint: THREE.Vector3) => {
    const id = P.map((q) => A.v(q, ...uv(q))); nrm.crossVectors(e1.subVectors(P[1], P[0]), e2.subVectors(P[2], P[0]));
    if (nrm.dot(hint) >= 0) A.q(id[0], id[1], id[2], id[3]); else A.q(id[0], id[3], id[2], id[1]);
  };
  const uvSide = (q: THREE.Vector3): [number, number] => [q.z, q.y], uvTop = (q: THREE.Vector3): [number, number] => [q.z, q.x];
  /** axis-aligned box (no bottom) into an accumulator */
  const boxA = (A: Acc, c: THREE.Vector3, sx: number, sy: number, sz: number) => {
    const x0 = c.x - sx / 2, x1 = c.x + sx / 2, y0 = c.y - sy / 2, y1 = c.y + sy / 2, z0 = c.z - sz / 2, z1 = c.z + sz / 2;
    const uZ = (q: THREE.Vector3): [number, number] => [q.x, q.y], uX = (q: THREE.Vector3): [number, number] => [q.z, q.y];
    quadTo(A, [V3(x0, y0, z1), V3(x1, y0, z1), V3(x1, y1, z1), V3(x0, y1, z1)], uZ, V3(0, 0, 1)); quadTo(A, [V3(x0, y0, z0), V3(x1, y0, z0), V3(x1, y1, z0), V3(x0, y1, z0)], uZ, V3(0, 0, -1));
    quadTo(A, [V3(x1, y0, z0), V3(x1, y0, z1), V3(x1, y1, z1), V3(x1, y1, z0)], uX, V3(1, 0, 0)); quadTo(A, [V3(x0, y0, z0), V3(x0, y0, z1), V3(x0, y1, z1), V3(x0, y1, z0)], uX, V3(-1, 0, 0));
    quadTo(A, [V3(x0, y1, z0), V3(x1, y1, z0), V3(x1, y1, z1), V3(x0, y1, z1)], uvTop, V3(0, 1, 0));
  };
  const segment = (z0: number, z1: number, side: number, port: boolean) => {
    const pa = S.pt(S.sAt(z0), 1, side), pb = S.pt(S.sAt(z1), 1, side), pm = S.pt(S.sAt((z0 + z1) / 2), 1, side);
    const n = far ? 1 : Math.min(3, Math.max(1, Math.ceil(pm.distanceTo(pa.add(pb).multiplyScalar(0.5)) / 0.004))); const out: THREE.Vector3[] = [], top: THREE.Vector3[] = [], inB: THREE.Vector3[] = [], inT: THREE.Vector3[] = [];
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
    if (port) { // framed port: cheeks + lintel at full bulwark height (dark), the lid hinged open above the lintel
      const zc = (z0 + z1) / 2, p = S.pt(S.sAt(zc), 1, side); const yS = p.y + hgt, yL = p.y + F.bul, xm = p.x - side * T * 0.5, dz = Math.sign(z0 - z1) * 0.06;
      if (!far) { boxA(bCap, V3(xm, (yS + yL) / 2, z0 - dz), T + 0.07, yL - yS, 0.12); boxA(bCap, V3(xm, (yS + yL) / 2, z1 + dz), T + 0.07, yL - yS, 0.12); boxA(bCap, V3(xm, yL - 0.04, zc), T + 0.08, 0.11, Math.abs(z1 - z0)); }
      const y0 = yL + 0.04, h = Math.min(0.5, yL - yS + 0.05), ww = 0.56;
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
  const sails = new Acc(); let sailN = 0; const sailInfo = Array.from({ length: 16 }, () => new THREE.Vector4());
  const ropes: { pts: THREE.Vector3[]; r: number; dark: boolean }[] = [];
  /** rope a -> b with a little sag: standing rigging is tarred dark, running rigging pale hemp */
  const rope = (a: THREE.Vector3, b: THREE.Vector3, r: number, dark = r >= 0.016, sag = 0.012) => { ropes.push({ pts: sag > 0 ? [a, a.clone().lerp(b, 0.5).add(V3(0, -a.distanceTo(b) * sag, 0)), b] : [a, b], r, dark }); };
  const blocks: [THREE.Vector3, THREE.Vector3, number, boolean][] = [];
  /** a block at p whose strop points `toward` what it hangs from; returns p (ropes lead from it) */
  const blk = (p: THREE.Vector3, toward: THREE.Vector3, size = 0.1 + w * 0.012, dbl = false) => { if (!far) blocks.push([p, toward.clone().normalize(), size, dbl]); return p; };
  /** a belaying point on the cap rail */
  const railPt = (side: number, z: number) => { const p = S.pt(S.sAt(z), 1, side); return V3(p.x - side * 0.06, p.y + F.bul + 0.08, p.z); };
  const pins: [THREE.Vector3, number][] = []; // belaying pin foot + coil plane (0: fife rail, +-1: bulwark side)
  /** a pair of deadeyes (lower on the channel, upper on the shroud) set up with a three-part lanyard */
  const deadeyes = (lo: THREE.Vector3, up: THREE.Vector3, dir: THREE.Vector3, r: number) => {
    if (far) return;
    const ax = V3().crossVectors(dir, V3(0, 0, 1)).normalize(); const q = new THREE.Quaternion().setFromUnitVectors(UPV, ax);
    const DE = { t: 'woodDark' as TexKey, c: '#5e4c3e' };
    for (const c of [lo, up]) k.with(new THREE.Matrix4().compose(c, q, ONE), () => w >= 5 ? k.cyl(r, r, r * 0.5, 6, DE) : k.lathe(deadeyeProfile(r), 8, DE));
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + Math.PI / 2; const off = V3(0, 0, Math.cos(a) * r * 0.5).addScaledVector(dir, Math.sin(a) * r * 0.5); rope(lo.clone().add(off), up.clone().add(off), 0.0065, true, 0); }
  };
  /** ratline: tarred line seized across a set of shrouds at height y */
  const ratline = (ups: THREE.Vector3[], head: THREE.Vector3, y: number) => { const pts = ups.map((u) => u.clone().lerp(head, (y - u.y) / (head.y - u.y))); for (let i = 0; i < pts.length - 1; i++) rope(pts[i], pts[i + 1], 0.0075, true, 0); };
  const sail = (corners: THREE.Vector3[], belly: THREE.Vector3, depth: number, fore = false, reef: 0 | 1 | 2 = 0) => { // corners: foot0, foot1, head1, head0 (quad) or 3 for a triangle
    const nx = far ? 6 : w >= 7 ? 12 : 14, ny = far ? 5 : w >= 7 ? 10 : 12; const base = sails.n; const id = sailN++; const cx = id % 4, cy = Math.floor(id / 4);
    sailInfo[id]?.set(reef, ((id * 0.618 + 0.13) % 1) * 10, 0, 0);
    const tri = corners.length === 3; const [a, b, c2, d2] = tri ? [corners[0], corners[1], corners[2], corners[2]] : corners;
    const wgt = (u: number, v: number) => fore ? Math.sin(Math.PI * Math.min(1, u * 1.15)) * (0.55 + 0.45 * Math.sin(Math.PI * v)) : Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * 0.85 + 0.15));
    const at = (u: number, v: number) => a.clone().lerp(b, u).lerp(d2.clone().lerp(c2, u), v).addScaledVector(belly, depth * wgt(u, v) * 0.8);
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const u = i / nx, v = j / ny; const P = at(u, v); sails.v(P, (P.x + P.z) * 1, P.y, (cx + 0.02 + u * 0.96) / 4, (cy + 0.02 + v * 0.96) / 4, belly, depth * wgt(u, v)); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = base + j * (nx + 1) + i; sails.q(q, q + 1, q + nx + 2, q + nx + 1); }
    if (far || !reef) return;
    // reef points: short tie lines hanging from each reef band on both faces (uv1 < 0 marks them rope); they billow with the cloth
    const nrm = V3().subVectors(b, a).cross(V3().subVectors(d2, a)).normalize(); const al = V3().subVectors(b, a).normalize().multiplyScalar(0.008);
    for (const vb of reef === 1 ? [0.86, 0.72] : [0.135, 0.27]) {
      const n = Math.max(3, Math.floor(at(0, vb).distanceTo(at(1, vb)) / (w >= 7 ? 0.7 : w >= 5 ? 0.55 : 0.42)));
      for (let i = 0; i < n; i++) { const u = (i + 0.5) / n; const P = at(u, vb), bw = depth * wgt(u, vb);
        for (const sd of w >= 5 ? [1] : [1, -1]) { const t0 = P.clone().addScaledVector(nrm, sd * 0.014), e = t0.clone().add(V3(0, -0.19 - (i % 3) * 0.025, 0)).addScaledVector(nrm, sd * 0.022);
          const q = [t0.clone().sub(al), t0.clone().add(al), e.clone().add(al), e.clone().sub(al)].map((v) => sails.v(v, 0, 0, -1, -1, belly, bw)); sails.q(q[0], q[1], q[2], q[3]); } }
    }
  };
  /** yard: spar, sling cleats, lifts, footropes on stirrups, brace pendant blocks + braces aft, tie to a block above */
  const yard = (y: number, half: number, mz: number, r0: number, top: number) => {
    const zy = mz + r0 * 1.2, yr = 0.05 + w * 0.006;
    k.rod(V3(-half, y, zy), V3(half, y, zy), yr, 6, { t: 'beam' }, 0.03 + w * 0.004);
    if (far) return;
    k.cyl(yr * 1.5, yr * 1.5, 0.5, 8, { t: 'woodDark' }, 0, y, zy, 0, 0, Math.PI / 2);
    for (const sx of [-1, 1]) {
      rope(V3(sx * half * 0.97, y + yr, zy), V3(sx * r0 * 0.7, Math.min(top - 0.3, y + 1.5), mz + r0 * 0.6), 0.011, false, 0.004);
      ropes.push({ pts: [V3(sx * half * 0.96, y - 0.06, zy + 0.06), V3(sx * half * 0.62, y - 0.7, zy + 0.14), V3(sx * half * 0.28, y - 0.68, zy + 0.12), V3(sx * 0.3, y - 0.4, zy + 0.08)], r: 0.011, dark: true });
      for (const t of [0.36, 0.7]) rope(V3(sx * half * t, y - yr, zy + 0.03), V3(sx * half * t, y - 0.69, zy + 0.13), 0.008, true, 0);
      const bp = blk(V3(sx * half * 1.0, y - 0.17, zy - 0.06), V3(0, 1, 0)); rope(bp, railPt(sx, Math.max(S.zS + 0.6, mz - 2.4 - (y - deckY) * 0.3)), 0.01, false, 0.015);
    }
    rope(V3(0, y + yr, zy), blk(V3(0, y + 0.55, mz + r0 * 1.1), V3(0, 1, 0)), 0.014, false, 0);
  };
  /** gaff gear: jaws, mast hoops on the luff, throat + peak halyards through masthead blocks to the fife rail,
   *  topping lift, mainsheet (double block under the boom, three parts to a traveller on the taffrail or the deck) */
  const gaffGear = (mz: number, r0: number, yB: number, yT: number, bEnd: THREE.Vector3, gEnd: THREE.Vector3, top: number, mastR: (y: number) => number) => {
    if (far) return;
    for (const [y, end] of [[yB, bEnd], [yT, gEnd]] as const) { const d = V3().subVectors(end, V3(0, y, mz - r0)).normalize(); for (const sx of [-1, 1]) k.beam(V3(sx * r0 * 0.85, y, mz - r0 * 0.15), V3(sx * r0 * 0.55, y + d.y * 0.45, mz - r0 - 0.42), 0.045, 0.1, { t: 'woodDark' }); }
    const nh = w >= 5 ? 8 : 10; for (let y = yB + 0.42; y < yT - 0.12; y += w >= 5 ? 0.62 : 0.46) { const r = mastR(y) + 0.028; const ring: THREE.Vector3[] = []; for (let i = 0; i < nh; i++) { const a = (i / nh) * Math.PI * 2; ring.push(V3(Math.cos(a) * r, y, mz + Math.sin(a) * r)); } k.tube(ring, 0.013, { t: 'beam' }, 3, true, nh); }
    const hb1 = blk(V3(0, top - 0.75, mz - r0 * 0.9), V3(0, 1, 0)), hb2 = blk(V3(0, top - 0.45, mz - r0 * 0.8), V3(0, 1, 0.3));
    rope(V3(0, yT + 0.06, mz - r0 * 1.3), hb1, 0.012, false, 0);
    const throat = V3(0, yT, mz - r0); const pk1 = gEnd.clone().lerp(throat, 0.55), pk2 = gEnd.clone().lerp(throat, 0.12);
    const gb = blk(pk1.clone().lerp(pk2, 0.5).add(V3(0, 0.75, 0.25)), V3().subVectors(hb2, pk1));
    rope(pk1, gb, 0.01, false, 0); rope(pk2, gb, 0.01, false, 0); rope(gb, hb2, 0.012, false, 0.003);
    rope(hb1, V3(-0.24, deckY + 0.6, mz - 0.42), 0.011, false, 0); rope(hb2, V3(0.24, deckY + 0.6, mz - 0.42), 0.011, false, 0);
    rope(bEnd, V3(0, top - 0.2, mz - r0 * 0.5), 0.01, false, 0.003);
    const toStern = bEnd.z < S.zS + 0.9; const st = toStern ? V3(0, S.sheer(0) + F.bul + 0.2, S.zS + 0.3) : V3(0, deckY + 0.12, bEnd.z + 0.2);
    const sb = blk(bEnd.clone().add(V3(0, -0.28, 0.2)), V3(0, 1, 0), 0.15, true), tb = blk(st.clone().add(V3(0, 0.16, 0)), V3(0, -1, 0), 0.13);
    for (const dx of [-0.035, 0, 0.035]) rope(sb.clone().add(V3(dx, -0.06, 0)), tb.clone().add(V3(dx, 0.06, 0)), 0.009, false, 0);
    if (toStern) { const tw0 = S.hb(0) * 0.7; k.rod(V3(-tw0, st.y, st.z), V3(tw0, st.y, st.z), 0.02, 6, { t: 'ironDark' }); for (const sx of [-1, 1]) k.rod(V3(sx * tw0, st.y, st.z), V3(sx * tw0, st.y - 0.24, st.z), 0.02, 6, { t: 'ironDark' }); }
  };
  const B = S.B; const sprTip = V3(0, S.sheer(1) + 0.4 + F.sprit * 0.35, S.zB + F.sprit * 0.92), sprRoot = V3(0, S.sheer(0.97) + 0.1, S.zB - 0.9);
  if (!far) {
    k.rod(sprRoot, sprTip, 0.09 + w * 0.012, 8, { t: 'beam' }, 0.05);
    k.rod(sprTip.clone().lerp(sprRoot, 0.03), sprTip.clone().lerp(sprRoot, 0.075), 0.065 + w * 0.006, 8, { t: 'ironDark' });               // cap band
    rope(sprTip.clone().lerp(sprRoot, 0.1), S.pt(1, 0.28, 1).add(V3(0, 0, 0.04)), 0.02, true, 0.004);                                     // bobstay
    for (const side of [-1, 1]) { const p = S.pt(0.94, 1, side); rope(sprTip.clone().lerp(sprRoot, 0.3), V3(p.x + side * 0.05, p.y, p.z), 0.016, true, 0.006); } // bowsprit shrouds
  }
  masts.forEach((m0, mi) => {
    const main = masts.length === 1 || mi === 1; const mizzen = masts.length === 3 && mi === 2; const H = F.mastH * (main ? 1 : mi === 0 ? 0.92 : 0.8); const r0 = 0.1 + w * 0.022; const top = deckY + H; const mz = m0.z;
    const dbl = square ? 0.64 : 0.76; const yd = deckY + H * dbl; // doubling: lower masthead / topmast heel
    k.cyl(r0 * 0.55, r0, H * (dbl + 0.02), 10, { t: 'beam', rot: true }, 0, deckY + (H * (dbl + 0.02)) / 2, mz, 0, 0, 0, true); // ends hidden by the partners / cap
    k.cyl(r0 * 0.3, r0 * 0.5, H * (1.02 - dbl), 8, { t: 'beam', rot: true }, 0, deckY + H * (dbl - 0.02) + (H * (1.02 - dbl)) / 2, mz, 0, 0, 0, true);
    k.cyl(r0 * 0.9, r0 * 1.1, 0.25, 10, { t: 'woodDark' }, 0, deckY + 0.12, mz); // partners
    k.sphere(r0 * 0.45, 7, 5, { t: 'woodDark' }, 0, top + 0.08, mz);         // truck
    const mastR = (y: number) => (y < yd ? r0 - r0 * 0.45 * ((y - deckY) / (H * (dbl + 0.02))) : r0 * 0.5 - r0 * 0.2 * ((y - yd) / Math.max(0.1, top - yd)));
    if (!far) {
      for (let y = deckY + 0.9; y < yd - 1.2; y += w >= 7 ? 1.4 : 1.1) { const r = mastR(y) + 0.01; k.cyl(r, r, 0.05, 9, { t: 'ironDark' }, 0, y, mz, 0, 0, 0, true); } // iron bands
      k.box(r0 * 1.7, 0.15, r0 * 2.2, { t: 'woodDark' }, 0, deckY + H * (dbl + 0.02) + 0.07, mz);                                         // cap
      for (const sx of [-1, 1]) k.box(0.05 + w * 0.006, 0.1, r0 * 4.4, { t: 'beam' }, sx * r0 * 0.62, yd - 0.06, mz);                  // trestle trees
      for (const sz of [-1, 1]) k.box(r0 * (square ? 6.4 : 5.4) + 0.2, 0.07, 0.07 + w * 0.006, { t: 'beam' }, 0, yd, mz + sz * r0 * 0.75); // crosstrees
      if (square) { // the top: a D-shaped platform on the crosstrees
        const tw2 = r0 * 3.3, td = r0 * 3.0; const sh = new THREE.Shape(); sh.moveTo(-tw2, td * 0.45); sh.lineTo(tw2, td * 0.45); sh.lineTo(tw2, -td * 0.15); sh.quadraticCurveTo(tw2 * 0.92, -td, 0, -td * 1.05); sh.quadraticCurveTo(-tw2 * 0.92, -td, -tw2, -td * 0.15); sh.closePath();
        k.extrude(sh, 0.08, { t: 'deck' }, 0, yd + 0.08, mz, -Math.PI / 2, 0, 0, 0.012);
      }
      // fife rail aft of the mast: turned posts and a pinned rail (the halyard falls come down here)
      for (const sx of [-1, 1]) k.cyl(0.035, 0.045, 0.55, 8, W, sx * 0.4, deckY + 0.275, mz - 0.42);
      k.box(0.96, 0.06, 0.1, W, 0, deckY + 0.55, mz - 0.42); for (let i = 0; i < 5; i++) pins.push([V3(-0.32 + i * 0.16, deckY + 0.55, mz - 0.42), 0]);
    }
    if (square && !mizzen) {
      const levels = [[deckY + 1.6, deckY + H * 0.42, B * 1.25], [deckY + H * 0.42, deckY + H * 0.68, B * 1.0], [deckY + H * 0.68, deckY + H * 0.88, B * 0.7]]; const zs = mz + r0 * 1.6;
      levels.forEach(([y0, y1, hw], li) => { yard(y1, hw, mz, r0, top); const hw0 = li ? levels[li - 1][2] : hw * 1.05; sail([V3(-hw0 * 0.98, y0 + (li ? 0.1 : 0), zs), V3(hw0 * 0.98, y0 + (li ? 0.1 : 0), zs), V3(hw * 0.97, y1 - 0.1, zs), V3(-hw * 0.97, y1 - 0.1, zs)], V3(0, 0, 1), 0.9 + li * -0.2, false, 1); });
      if (!far) {
        // course clews: sheets aft and tacks forward to the rail, clewlines up to the yard
        const hc = levels[0][2] * 1.05 * 0.98, yc = levels[0][0];
        for (const sx of [-1, 1]) { const cl = V3(sx * hc, yc, zs); blk(cl.clone().add(V3(0, -0.12, 0)), V3(0, 1, 0)); rope(cl, railPt(sx, mz - 2.8), 0.012, false, 0.03); rope(cl, railPt(sx, Math.min(S.zB - 1, mz + 2.2)), 0.012, false, 0.03); rope(cl, V3(sx * hc * 0.55, levels[0][1], zs), 0.009, false, 0.01); }
        // topmast shrouds from the rim of the top (small deadeyes), futtock shrouds under it, their ratlines
        const tw2 = r0 * 3.3, yT2 = deckY + H * 0.86;
        for (const side of [-1, 1]) { const hd = V3(side * r0 * 0.35, yT2, mz); const ups: THREE.Vector3[] = [];
          for (let j = 0; j < 3; j++) { const lo = V3(side * tw2 * 0.95, yd + 0.15, mz - r0 * 0.9 + j * r0 * 0.9); const dir = V3().subVectors(hd, lo).normalize(); const up = lo.clone().addScaledVector(dir, 0.3); rope(lo, hd, 0.013 + w * 0.0012, true, 0); ups.push(up); rope(lo, V3(side * r0 * 0.75, yd - 1.1, mz - r0 * 0.4 + j * r0 * 0.4), 0.012, true, 0); }
          for (let y = ups[0].y + 0.38; y < yT2 - 0.6; y += w >= 7 ? 0.55 : 0.46) ratline(ups, hd, y); }
      }
    } else if (!mizzen) { // gaff rig: boom + gaff + mainsail (aft of the mast)
      const boomL = Math.min(l * 0.55, H * 0.55), gaffL = boomL * 0.7; const yB = deckY + 1.25, yT = deckY + H * 0.72;
      const bEnd = V3(0, yB + 0.25, mz - boomL), gEnd = V3(0, yT + gaffL * 0.5, mz - gaffL * 0.88);
      k.rod(V3(0, yB, mz - r0), bEnd, 0.06 + w * 0.008, 6, { t: 'beam' }, 0.045); k.rod(V3(0, yT, mz - r0), gEnd, 0.05 + w * 0.006, 6, { t: 'beam' }, 0.035);
      sail([V3(0, yB + 0.08, mz - r0 * 1.5), bEnd.clone().add(V3(0, 0.08, 0.1)), gEnd.clone().add(V3(0, -0.08, 0.1)), V3(0, yT - 0.05, mz - r0 * 1.5)], V3(1, 0, 0), 0.7, true, 2);
      gaffGear(mz, r0, yB, yT, bEnd, gEnd, top, mastR);
    }
    if (mizzen) { // mizzen: gaff spanker
      const boomL = Math.min(l * 0.3, 5), yB = deckY + 1.4, yT = deckY + H * 0.68; const bEnd = V3(0, yB + 0.2, mz - boomL), gEnd = V3(0, yT + 1.6, mz - boomL * 0.8);
      k.rod(V3(0, yB, mz - r0), bEnd, 0.06, 6, { t: 'beam' }, 0.045); k.rod(V3(0, yT, mz - r0), gEnd, 0.05, 6, { t: 'beam' }, 0.035);
      sail([V3(0, yB + 0.1, mz - r0 * 1.5), bEnd, gEnd, V3(0, yT, mz - r0 * 1.5)], V3(1, 0, 0), 0.6, true, 2);
      gaffGear(mz, r0, yB, yT, bEnd, gEnd, top, mastR);
    }
    // shrouds set up on deadeyes over the channels (chain plates down the topsides), ratlines, backstays, pin rails
    const yTop = yd - 0.05; const nS = square && w >= 7 && !mizzen ? 4 : 3; const rd = 0.055 + w * 0.008;
    for (const side of [-1, 1]) {
      const head = V3(side * r0 * 0.7, yTop, mz); const ups: THREE.Vector3[] = [];
      const zc = mz - 0.25 - (nS - 1) * 0.275; const pc = S.pt(S.sAt(zc), 1, side);
      if (!far) k.box(0.32, 0.07, 0.55 * nS + 0.45, { t: 'woodDark', c: '#4e4038' }, pc.x + side * 0.15, pc.y + 0.02, zc); // channel (chain wale), tarred
      for (let j = 0; j < nS; j++) {
        const z = mz - 0.25 - j * 0.55; const p = S.pt(S.sAt(z), 1, side);
        const lo = V3(p.x + side * 0.27, p.y + 0.06 + rd, z); const dir = V3().subVectors(head, lo).normalize(); const up = lo.clone().addScaledVector(dir, 0.34 + rd * 2);
        ups.push(up); rope(up, head, 0.02 + w * 0.002, true, 0); deadeyes(lo, up, dir, rd);
        if (!far) { const pl = S.pt(S.sAt(z), 0.8, side); k.rod(lo.clone().add(V3(0, -rd * 0.9, 0)), V3(pl.x + side * 0.035, pl.y, z), 0.014, 4, { t: 'ironDark' }); }
      }
      if (!far) for (let y = ups[0].y + 0.42; y < yTop - 0.45; y += w >= 7 ? 0.55 : w >= 5 ? 0.46 : 0.4) ratline(ups, head, y);
      for (let j = 0; j < (square && !mizzen ? 2 : 1); j++) { // backstays aft of the channel
        const z = mz - 0.25 - nS * 0.55 - 0.25 - j * 0.6; if (z < S.zS + 0.7) break;
        const p = S.pt(S.sAt(z), 1, side); const lo = V3(p.x + side * 0.16, p.y + 0.06 + rd, z); const hd = V3(side * r0 * 0.35, square ? deckY + H * 0.86 : top - 0.4, mz);
        const dir = V3().subVectors(hd, lo).normalize(); const up = lo.clone().addScaledVector(dir, 0.3 + rd * 2); rope(up, hd, 0.017 + w * 0.0015, true, 0); deadeyes(lo, up, dir, rd * 0.85);
      }
      if (!far && F.bul >= 0.6) { // pin rail inside the bulwark by the shrouds (not across a gun port)
        const zr = mz - 0.55; if (!gunCells.has(side + ':' + Math.floor(l / 2 - zr))) { const yR = deckY + F.bul * 0.62; const xr = side * (S.halfAt(S.sAt(zr), yR) - T - 0.07);
          k.box(0.09, 0.06, 1.2, W, xr, yR, zr); for (let i = 0; i < 5; i++) pins.push([V3(xr, yR, zr - 0.44 + i * 0.22), side]); }
      }
    }
    const fwd = mi === 0 ? sprTip : V3(0, deckY + F.mastH * 0.6, masts[mi - 1].z);
    rope(V3(0, top - 0.2, mz), fwd, 0.022, true, 0.004);
    if (square && !far) rope(V3(0, yd + 0.1, mz + r0), mi === 0 ? sprTip.clone().lerp(sprRoot, 0.45) : V3(0, deckY + 0.35, masts[mi - 1].z - 0.3), 0.026, true, 0.003); // the heavy lower stay
    if (mi === 0 && !square) { // jib on the forestay: halyard to a masthead block, sheets to both rails
      const tack = sprTip.clone().add(V3(0, -0.1, -0.2)), clew = V3(0, deckY + 1.2, mz + 1.2), head = V3(0, top - 0.6, mz + 0.2);
      sail([tack, clew, head], V3(1, 0, 0), 0.55, true);
      if (!far) { const jb = blk(V3(0, top - 0.4, mz + r0 * 0.9), V3(0, 1, 0)); rope(head, jb, 0.011, false, 0); rope(jb, V3(-0.12, deckY + 0.6, mz - 0.42), 0.011, false, 0); blk(clew.clone().add(V3(0, -0.06, -0.08)), V3(0, 0.3, 1), 0.1); for (const sx of [-1, 1]) rope(clew, railPt(sx, mz + 0.2), 0.011, false, 0.05); }
    }
    if (mi === 0 && square) { // fore staysail
      const clew = V3(0, S.sheer(0.9) + 0.9, S.zB - 1.4); sail([sprTip.clone().lerp(V3(0, S.sheer(0.97), S.zB), 0.28), clew, V3(0, deckY + H * 0.5, mz + 0.4)], V3(1, 0, 0), 0.5, true);
      if (!far) for (const sx of [-1, 1]) rope(clew, railPt(sx, Math.min(S.zB - 1.6, clew.z - 1.2)), 0.011, false, 0.04);
    }
    if (mi === masts.length - 1) for (const side of [-1, 1]) rope(V3(0, top - 0.3, mz), V3(side * S.hb(0.02) * 0.8, S.sheer(0.02) + 0.3, S.zS + 0.4), 0.016, true, 0.004);
  });
  // flag at the main masthead
  const mainM = masts[masts.length === 1 ? 0 : 1]; const flagTop = deckY + F.mastH;
  const flagKey = (D.flag in { flag_jolly: 1, flag_biscuit: 1, flag_crossed_ladles: 1, flag_eye: 1, flag_crown: 1, flag_wyrm: 1, flag_admiralty: 1, flag_magpie: 1 } ? D.flag : 'flag_jolly') as TexKey;
  k.cyl(0.02, 0.02, 1.2, 4, { t: 'beam' }, 0, flagTop + 0.5, mainM.z);
  const fw = 0.8 + w * 0.13, fh = fw * 0.62;
  cloth.sheet(fw, fh, 8, 4, { t: flagKey, sway: (x: number) => Math.max(0, x + 0.5) * 1.4 }, 0, flagTop + 1.1 - fh / 2, mainM.z - fw / 2 - 0.03, 0, Math.PI / 2, 0);
  // figurehead slot on the forward face of the stem head, leaning out with the stem rake (+z forward, +y up the stem):
  // a GLB statue standing on the knee of the head with its back to the stem, or the carved gull
  const fsc = 0.45 + w * 0.08; const sp = S.pt(0.99, 0.68, 1);
  const figurehead = new THREE.Object3D(); figurehead.name = 'figurehead'; figurehead.position.set(0, sp.y, sp.z + 0.06 + (0.07 + 0.012 * w) * 1.6); figurehead.rotation.x = 0.35; figurehead.userData.size = fsc; figurehead.updateMatrix(); group.add(figurehead);
  const fig: ModelName | null = D.figurehead === 'whale' ? 'statue_whale' : D.figurehead === 'shark' ? 'statue_shark' : D.figurehead === 'bust' ? 'bust' : null;
  const gs = fig ? (fsc * 1.2) / Math.max(...MODELS[fig].size) : 1; const fOff = fig ? MODELS[fig].size[2] * gs * 0.5 - 0.04 : 0.1;
  const fb = V3(0, 0, fOff).applyMatrix4(figurehead.matrix); // the figure's foot (top of the knee)
  if (!far && o.figurehead !== false) {
    if (fig) (models.get(fig) ?? models.set(fig, []).get(fig)!).push(figurehead.matrix.clone().multiply(new THREE.Matrix4().compose(V3(0, 0, fOff), new THREE.Quaternion(), V3(gs, gs, gs))));
    else if (D.figurehead === 'gull') { const fhp = S.pt(0.985, 0.82, 1); k.with(new THREE.Matrix4().compose(V3(0, fhp.y - fsc * 0.3, fhp.z + 0.1), new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), -0.5), ONE), () => gullFigure(k, fsc)); }
  }
  if (!far && w >= 5) { // knee of the head (cutwater) up under the figure, head rails sweeping forward to it
    const st0 = S.pt(1, 0.35, 1);
    k.sweep([V3(0, st0.y, st0.z - 0.06), V3(0, (st0.y + fb.y) / 2 - 0.1, (st0.z + fb.z) / 2 + 0.3), V3(0, fb.y - 0.06, fb.z)], [0.17, 0.14, 0.1], { t: 'beam' }, { radial: 6, squash: 0.3, up: V3(1, 0, 0) });
    for (const side of [-1, 1]) for (const [ph, h] of [[0.84, 0.04], [0.95, 0.3 * fsc]]) { // head rails: hug the bows, meet behind the figure
      const pts = [0.92, 0.955, 0.98].map((s0) => S.pt(s0, ph - (s0 - 0.92) * 1.2, side).add(V3(side * 0.045, 0, 0))); pts.push(V3(side * 0.08, h, 0.02).applyMatrix4(figurehead.matrix));
      k.sweep(pts, [0.05, 0.045, 0.04, 0.035], trimS, { radial: 5 }); }
  }
  if (!far) { // bow: bitts + windlass on the big hulls, a samson post on the small; anchor at the cathead
    const zb = Math.min(S.zB - 0.9, l / 2 + 0.4);
    if (w >= 5) {
      for (const sx of [-1, 1]) { k.boxB(0.18, 0.72, 0.18, W, sx * 0.38, deckY, zb); k.boxB(0.14, 0.5, 0.42, W, sx * 0.68, deckY, zb - 0.55); }
      k.box(0.98, 0.13, 0.13, W, 0, deckY + 0.52, zb + 0.03); k.cyl(0.17, 0.17, 1.2, 10, { t: 'beam', rot: true }, 0, deckY + 0.32, zb - 0.55, 0, 0, Math.PI / 2);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; k.box(1.0, 0.05, 0.05, W, 0, deckY + 0.32 + Math.sin(a) * 0.18, zb - 0.55 + Math.cos(a) * 0.18); } // whelps
    } else { k.boxB(0.15, 0.6, 0.15, W, 0, deckY, zb); k.cyl(0.018, 0.018, 0.4, 6, { t: 'iron' }, 0, deckY + 0.45, zb, 0, 0, Math.PI / 2); }
    const p = S.pt(0.9, 1, 1); const sc = 0.45 + w * 0.07; putM('anchor', p.x + 0.1, Math.max(0.25, p.y - 1.5 * sc * 0.82), p.z, Math.PI / 2, sc);
  }
  if (!far && w < 5) { // small boats: old rope fenders hung over the side on short lanyards from the cap rail
    const prof = [[0.001, -0.16], [0.05, -0.15], [0.075, -0.1], [0.078, 0], [0.075, 0.1], [0.05, 0.15], [0.001, 0.16]];
    for (const side of [-1, 1]) for (const s0 of side > 0 ? [0.255, 0.64] : [0.255, 0.7]) {
      const rim = S.pt(s0, 1, side), c = S.pt(s0, 0.78, side); const hx = Math.max(Math.abs(rim.x), Math.abs(c.x)) + 0.09;
      const fc = V3(side * hx, c.y, c.z); k.at(fc.x, fc.y, fc.z, 0, () => k.lathe(prof, 8, { t: 'rope', c: '#7a6650' }), side * 0.06, 0);
      rope(V3(side * (Math.abs(rim.x) + 0.02), rim.y + F.bul + 0.07, rim.z), fc.clone().add(V3(0, 0.15, 0)), 0.009, false, 0);
    }
  }
  // stern lanterns on every hull (one on a quarter bracket on the small boats, a big centre light on the galleon)
  if (!far) {
    const pos = w >= 4 ? [-1, 1].map((sd) => V3(sd * (tw - 0.15), sternTop + F.bul + 0.1, S.zS + 0.25)) : [V3(-(tw - 0.14), sternTop + F.bul + 0.1, S.zS + 0.3)];
    if (w >= 7) pos.push(V3(0, sternTop + F.bul + 0.35, S.zS + 0.12));
    for (const q of pos) { const big = w >= 7 && q.x === 0; k.cyl(0.03, 0.03, big ? 0.6 : 0.4, 5, { t: 'iron' }, q.x, q.y + (big ? 0.3 : 0.2), q.z); putM('lantern', q.x, q.y + (big ? 0.6 : 0.4), q.z, 0, big ? 2 : 1.4); lanterns.push({ x: q.x, y: q.y + (big ? 0.9 : 0.6), z: q.z, color: 0xffb060, intensity: big ? 8 : 6, dist: big ? 13 : 10, night: true }); }
  }
  for (const [p, d, sz, db] of blocks) rigBlock(k, p, d, sz, db, w >= 5);
  for (const [p, side] of pins) { // belaying pins; every other one carries a coiled fall
    k.cyl(0.014, 0.02, 0.3, 5, { t: 'beam' }, p.x, p.y + 0.06, p.z, 0, 0, 0, true);
    if (Math.abs(Math.round(p.x * 7.3 + p.z * 3.1)) % (w >= 7 ? 4 : w >= 5 ? 3 : 2)) continue;
    const ring: THREE.Vector3[] = []; const hz = side === 0 ? V3(1, 0, 0) : V3(0, 0, 1), off = side === 0 ? V3(0, 0, -0.07) : V3(-side * 0.07, 0, 0);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; ring.push(p.clone().add(off).addScaledVector(hz, Math.cos(a) * 0.09).add(V3(0, -0.13 + Math.sin(a) * 0.15, 0))); }
    k.tube(ring, 0.026, { t: 'rope', c: '#a08a66' }, w >= 5 ? 3 : 4, true, 9);
  }
  // ---- build
  const kitG = K.build({ shadows: !far }); kitG.name = 'kit'; group.add(kitG);
  // ropes: tubes in the atlas rope tile (4-sided for the heavy lines, 3 for the light); standing rigging (shrouds,
  // stays, ratlines, footropes) is tarred dark, running rigging (halyards, braces, sheets, lifts) pale hemp
  const rk = new Kit(5); for (const R of ropes) { const L = R.pts[0].distanceTo(R.pts[R.pts.length - 1]); rk.tube(R.pts, R.r, { t: 'rope', c: R.dark ? '#40362c' : '#a08a66' }, R.r >= 0.014 ? 4 : 3, false, R.pts.length === 2 ? 1 : Math.max(2, Math.min(R.pts.length * 2, Math.round(L / 1.6)))); }
  const ropeMesh = rk.build('solid', { shadows: false }); ropeMesh.name = 'rigging'; group.add(ropeMesh);
  for (const [n, mats] of models) group.add(instanceModel(n, mats));
  // sails: linen PBR + per-sail hole cells in a shared alpha map (channel 1); billow + flutter in the vertex shader
  const holes = document.createElement('canvas'); holes.width = holes.height = 256; const hg = holes.getContext('2d')!; hg.fillStyle = '#fff'; hg.fillRect(0, 0, 256, 256);
  const holeTex = new THREE.CanvasTexture(holes); holeTex.channel = 1; holeTex.colorSpace = THREE.NoColorSpace;
  const linen = (suf: string, srgb: boolean) => { const t = tex('rough_linen', suf, srgb).clone(); t.repeat.set(1 / 0.9, 1 / 0.9); t.needsUpdate = true; return t; };
  const sailMat = new THREE.MeshStandardMaterial({ map: linen('diff', true), normalMap: linen('nor', false), roughnessMap: linen('arm', false), aoMap: linen('arm', false), aoMapIntensity: 0.6, roughness: 1, color: sailTint(D.sailColor), side: THREE.DoubleSide, alphaMap: holeTex, alphaTest: 0.5 });
  // wear by owner: Grandpa's biscuit is all patches; the Admiralty keeps its canvas tidy; Rook is vain about his
  const flagO = D.flag === 'flag_admiralty' ? 0 : D.flag === 'flag_magpie' ? 1 : 2;
  const SU = { uBillow: { value: 0.8 }, uTime: { value: 0 }, uSide: { value: 1 }, uFlap: { value: 0.2 }, uSail: { value: sailInfo },
    uPatch: { value: D.origin === 'start' ? 0.22 : [0.015, 0.03, 0.08][flagO] }, uStain: { value: D.origin === 'start' ? 0.85 : [0.2, 0.35, 0.55][flagO] } };
  sailMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SU);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vPanel; varying float vRope; uniform vec4 uSail[16]; uniform float uPatch, uStain;
      float sh1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float sn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sh1(i), sh1(i + vec2(1, 0)), f.x), mix(sh1(i + vec2(0, 1)), sh1(i + vec2(1, 1)), f.x), f.y); }`).replace('#include <map_fragment>', `#include <map_fragment>
      if (vRope > 0.5) { diffuseColor.rgb = vec3(0.46, 0.38, 0.28) * (0.55 + 0.9 * dot(sampledDiffuseColor.rgb, vec3(0.3, 0.59, 0.11))); }   // reef points: hemp
      else {
        vec2 sc = floor(clamp(vAlphaMapUv, 0.0, 0.999) * 4.0); vec4 si = uSail[int(sc.y * 4.0 + sc.x)];
        vec2 lc = clamp((fract(vAlphaMapUv * 4.0) - 0.02) / 0.96, 0.0, 1.0); float lum0 = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        // sewn cloths: 0.6 m panels with doubled seams
        float f = abs(fract(vPanel.x / 0.6) - 0.5) * 0.6; diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(0.27, 0.295, f);
        // tablings (doubled hems) + bolt rope along the edges, reinforcing patches at the corners with their stitching
        float ed = min(min(lc.x, 1.0 - lc.x), min(lc.y, 1.0 - lc.y)); vec2 cd = min(lc, 1.0 - lc); float cc = cd.x + cd.y;
        diffuseColor.rgb *= 1.0 - 0.1 * (1.0 - smoothstep(0.014, 0.02, ed)) - 0.2 * (1.0 - smoothstep(0.0, 0.005, ed));
        diffuseColor.rgb *= 1.0 - 0.07 * (1.0 - smoothstep(0.11, 0.114, cc)) - 0.12 * (smoothstep(0.104, 0.108, cc) - smoothstep(0.112, 0.116, cc));
        // reef bands (doubled strips): square sails reef from the head, fore-and-aft sails from the foot
        if (si.x > 0.5) for (int r = 1; r <= 2; r++) { float yb = si.x < 1.5 ? 1.0 - 0.14 * float(r) : 0.135 * float(r); diffuseColor.rgb *= 1.0 - 0.11 * (1.0 - smoothstep(0.007, 0.011, abs(lc.y - yb))); }
        // patches over old tears (paler new canvas or darker old stock), stitched round the edge
        vec2 pg = vPanel / vec2(1.25, 1.05) + si.y * vec2(7.13, 3.71); vec2 pci = floor(pg), pf = fract(pg);
        if (sh1(pci + si.y) < uPatch && ed > 0.05) {
          vec2 ps = 0.3 + 0.35 * vec2(sh1(pci + 3.1), sh1(pci + 5.3)); vec2 pc = 0.5 + (vec2(sh1(pci + 7.7), sh1(pci + 9.9)) - 0.5) * (1.0 - ps);
          vec2 dd = abs(pf - pc) - ps * 0.5; float m = max(dd.x, dd.y); float inside = 1.0 - step(0.0, m);
          float edgeS = inside * (1.0 - smoothstep(0.012, 0.03, -m)); float stitch = edgeS * step(0.45, fract((pf.x + pf.y) * 34.0));
          vec3 pcol = sh1(pci + 1.3) < 0.5 ? vec3(1.08, 1.05, 0.97) : vec3(0.8, 0.73, 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * pcol, inside); diffuseColor.rgb *= 1.0 - 0.3 * stitch - 0.06 * edgeS;
        }
        // weather: mildew + spray tide-marks toward the foot, faded blotches (salt-white on dark cloth)
        float st = sn(vPanel * 0.85 + si.y * 13.0) * 0.6 + sn(vPanel * 2.9 - si.y) * 0.4; vec3 stainC = lum0 < 0.2 ? vec3(1.4, 1.36, 1.28) : vec3(0.74, 0.7, 0.58);
        float foot = (1.0 - smoothstep(0.0, 0.32, lc.y)) * smoothstep(0.4, 0.75, st);
        diffuseColor.rgb *= mix(vec3(1.0), stainC, clamp((foot + smoothstep(0.62, 0.88, st) * 0.35) * uStain, 0.0, 1.0));
        diffuseColor.rgb *= 1.0 - 0.1 * uStain * (1.0 - smoothstep(0.0, 0.025, abs(st - 0.58)));
      }`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      { // canvas transmits sunlight: the shaded face of a backlit sail glows (seams read darker against it)
        float tr = max(0.0, -dot(normal, directionalLights[0].direction)); reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * tr * 0.3; }
      #endif`);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aBelly; uniform float uBillow, uTime, uSide, uFlap; varying vec2 vPanel; varying float vRope;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPanel = uv; vRope = uv1.x < -0.5 ? 1.0 : 0.0; vec3 bd = aBelly; if (abs(bd.x) > 0.0) bd.x *= uSide;
        transformed += bd * (uBillow - 0.8) * 1.2 + bd * sin(uTime * 7.0 + position.y * 1.3 + position.z * 0.7) * uFlap * 0.22;`);
  };
  sailMat.customProgramCacheKey = () => 'ship-sail-v2'; keepPatch(sailMat);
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
    hg.strokeStyle = '#fff'; hg.lineWidth = 6; hg.strokeRect(0, 0, 256, 256); // the border stays whole (reef points sample it)
    holeTex.needsUpdate = true;
    if (typeof dm === 'number') { rails.forEach((r, i) => { const h = ((i * 2654435761) >>> 0) / 4294967296; if (h < dm * 0.5) r.break(); else r.repair(); }); fireFx = []; }
    else { rails.forEach((r) => (dm.railings ?? []).includes(r.i) ? r.break() : r.repair()); fireFx = (dm.fire ?? []).map((ci) => { const p = cellToLocal(ci % w, Math.floor(ci / w)); return { kind: 'fire' as const, x: p.x, y: p.y + 0.2, z: p.z }; }); }
    model.fx = [...fx, ...fireFx];
  };
  // a couple of real lights for the lanterns (the game may add more)
  const pls = lanterns.slice(0, 2).map((L) => { const pl = new THREE.PointLight(L.color, 0, L.dist, 2); pl.position.set(L.x, L.y, L.z); group.add(pl); return pl; });
  let t = 0;
  const model: ShipModel = {
    design: D, group, deckY, length: S.zB - S.zS, beam: S.B * 2, bounds, cellToLocal, localToCell, buoyancyPoints: buoy, rails, partObjects, lanterns, fx: [...fx], masts, figurehead,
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
