// Hand weapons for characters. Real models first: Poly Haven CC0 GLBs with their original PBR sets
// (public/models/weapons/*.glb, made by tools/chars/weapons.mjs: cutlass = Wooden Handle Saber, knives = Fish Knife,
// wrench = Pipe Wrench, pan = Brass Pan 01) and the world anchor (gfx/models.ts). Period pieces Poly Haven does not
// have are authored here as lathed / extruded / swept geometry with bevels, wearing Poly Haven PBR sets
// (public/models/weapons/tex: black walnut veneer, worn metal plate, hessian): the flintlock pistol, the long musket,
// the whaling harpoon and Grandpa Wake's cane. Every weapon is one mesh (one draw call per material), oriented to the
// rig's hand convention: length along +X with the GRIP END at -X, the top / edge / muzzle toward +Y.
//   const w = await loadWeapon('cutlass');   // THREE.Mesh (shared geometry + materials)
//   rig.hold('R', seatWeapon('cutlass', w, 'R'), 'raw');
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadModel } from '../gfx/models';
import type { WeaponClass } from './anims';

export type WeaponId = 'cutlass' | 'flintlock' | 'harpoon' | 'pan' | 'knives' | 'wrench' | 'fists' | 'musket' | 'anchor' | 'cane';
export interface WeaponDef {
  cls: WeaponClass;
  /** how the fist holds it: 'perp' out of the thumb side (blades, tools), 'along' the fingers (guns, the cane) */
  grip: 'perp' | 'along';
  /** where along the length (0 = grip end) the fist closes */
  at: number;
  /** a copy in the left hand too */
  dual?: boolean;
  /** source: a Poly Haven GLB, the world model table, or authored here */
  src: 'glb' | 'world' | 'built';
  /** metres, the length it is shown at (GLBs keep their real size) */
  len?: number;
}
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  cutlass: { cls: 'blade', grip: 'perp', at: 0.08, src: 'glb' },
  knives: { cls: 'knives', grip: 'perp', at: 0.22, src: 'glb', dual: true },
  wrench: { cls: 'blunt', grip: 'perp', at: 0.2, src: 'glb' },
  pan: { cls: 'blunt', grip: 'perp', at: 0.12, src: 'glb' },
  flintlock: { cls: 'pistol', grip: 'along', at: 0.12, src: 'built' },
  musket: { cls: 'long', grip: 'along', at: 0.3, src: 'built' },
  harpoon: { cls: 'spear', grip: 'perp', at: 0.38, src: 'built' },
  cane: { cls: 'blunt', grip: 'along', at: 0.04, src: 'built' },
  anchor: { cls: 'heavy', grip: 'perp', at: 0.14, src: 'world', len: 1.05 },
  fists: { cls: 'fists', grip: 'perp', at: 0, src: 'built' },
};
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const isWeapon = (id: string | null | undefined): id is WeaponId => !!id && id in WEAPONS;
export function weaponClass(id: string | null | undefined): WeaponClass { return isWeapon(id) ? WEAPONS[id].cls : 'fists'; }

// ------------------------------------------------------------------ materials (shared)
const texCache = new Map<string, THREE.Texture>();
const texLoads: Promise<unknown>[] = [];
function tex(file: string, srgb: boolean): THREE.Texture {
  let t = texCache.get(file);
  if (t) return t;
  let done: (v?: unknown) => void = () => {};
  texLoads.push(new Promise((res) => { done = res; }));
  t = new THREE.TextureLoader().load('models/weapons/tex/' + file, () => done(), undefined, () => done());
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texCache.set(file, t);
  return t;
}
function pbr(set: string, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const arm = tex(set + '_arm.jpg', false);
  return new THREE.MeshStandardMaterial({
    map: tex(set + '_diff.jpg', true), normalMap: tex(set + '_nor.jpg', false), aoMap: arm, roughnessMap: arm, metalnessMap: arm, roughness: 1, metalness: 0, ...o,
  });
}
let MATS: Record<'wood' | 'iron' | 'brass' | 'rope' | 'leather', THREE.MeshStandardMaterial> | null = null;
function mats() {
  if (!MATS) MATS = {
    wood: pbr('black_walnut_veneer_02', { color: 0xb08a68, roughness: 0.8 }),
    iron: pbr('metal_plate_02', { color: 0x9a9a9e, metalness: 1, roughness: 0.85 }),
    brass: pbr('metal_plate_02', { color: 0xd9a54a, metalness: 1, roughness: 0.55 }),
    rope: pbr('hessian_230', { color: 0xc8b48a, roughness: 1 }),
    leather: pbr('hessian_230', { color: 0x5a3a24, roughness: 0.75 }),
  };
  return MATS;
}

// ------------------------------------------------------------------ geometry helpers
type Mat = 'wood' | 'iron' | 'brass' | 'rope' | 'leather';
type Part = [Mat, THREE.BufferGeometry];
/** UVs in metres -> texture repeats (the PH sets cover ~0.5 m of surface per tile at this scale) */
function uvScale(g: THREE.BufferGeometry, su: number, sv = su) {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}
/** a lathe along +X: profile [radius, x] pairs; u wraps the circumference, v runs along the profile (metres) */
function lathe(prof: number[][], seg = 12, tile = 0.5): THREE.BufferGeometry {
  const pts = prof.map(([r, x]) => new THREE.Vector2(Math.max(0, r), x));
  const g = new THREE.LatheGeometry(pts, seg);
  let len = 0; for (let i = 1; i < pts.length; i++) len += pts[i].distanceTo(pts[i - 1]);
  const rmax = Math.max(...prof.map((p) => p[0]));
  uvScale(g, (Math.PI * 2 * rmax) / tile, len / tile);
  g.rotateZ(-Math.PI / 2); // lathe axis Y -> X
  return g;
}
/** an extruded side profile (XY, x forward / y up), `th` thick across Z, with a rounded bevel */
function slab(shape: THREE.Shape, th: number, bev = 0.004, tile = 0.5): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.0005, th - bev * 2), bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev * 0.85, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -(th - bev * 2) / 2);
  return uvScale(g, 1 / tile);
}
function shapeOf(pts: number[][], smooth = true): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  if (smooth) s.splineThru(pts.slice(1).map((p) => new THREE.Vector2(p[0], p[1])));
  else for (const p of pts.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  return s;
}
/** a swept tube through points (trigger guards, rope) */
function tube(pts: number[][], r: number, closed = false, seg = 24, rad = 6, tile = 0.3): THREE.BufferGeometry {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2] ?? 0)), closed);
  return uvScale(new THREE.TubeGeometry(c, seg, r, rad, closed), c.getLength() / tile, (Math.PI * 2 * r) / tile);
}
/** merge parts into one geometry with a group per material, and the material array to go with it */
function assemble(parts: Part[]): THREE.Mesh {
  const M = mats();
  const order: Mat[] = [];
  const per = new Map<Mat, THREE.BufferGeometry[]>();
  for (const [m, g] of parts) {
    const ng = (g.index ? g.toNonIndexed() : g);
    for (const a of Object.keys(ng.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'uv') ng.deleteAttribute(a);
    if (!per.has(m)) { per.set(m, []); order.push(m); }
    per.get(m)!.push(ng);
  }
  const geo = mergeGeometries(order.map((m) => mergeGeometries(per.get(m)!, false)!), true)!;
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, order.map((m) => M[m]));
  mesh.castShadow = true;
  return mesh;
}
const at = (g: THREE.BufferGeometry, x: number, y = 0, z = 0) => g.translate(x, y, z);

// ------------------------------------------------------------------ authored weapons
/** the flintlock mechanism on the right (-Z) side: lock plate, cock with flint jaws, frizzen, pan */
function lock(x0: number, k: number, th: number): Part[] {
  const z = -th / 2 - 0.0015 * k;
  const plate = slab(shapeOf([[x0 - 0.035 * k, -0.004 * k], [x0 + 0.01 * k, -0.011 * k], [x0 + 0.04 * k, -0.006 * k], [x0 + 0.045 * k, 0.002 * k], [x0 + 0.01 * k, 0.003 * k], [x0 - 0.03 * k, 0.002 * k]]), 0.003 * k, 0.0008 * k);
  const cock = slab(shapeOf([[x0 - 0.022 * k, 0.001 * k], [x0 - 0.026 * k, 0.014 * k], [x0 - 0.02 * k, 0.026 * k], [x0 - 0.008 * k, 0.03 * k], [x0 - 0.004 * k, 0.026 * k], [x0 - 0.012 * k, 0.022 * k], [x0 - 0.014 * k, 0.012 * k], [x0 - 0.01 * k, 0.002 * k]]), 0.005 * k, 0.001 * k);
  const frizzen = slab(shapeOf([[x0 + 0.004 * k, 0.003 * k], [x0 + 0.004 * k, 0.027 * k], [x0 + 0.009 * k, 0.03 * k], [x0 + 0.011 * k, 0.026 * k], [x0 + 0.01 * k, 0.006 * k], [x0 + 0.018 * k, 0.003 * k]], false), 0.006 * k, 0.001 * k);
  const pan = lathe([[0, -0.006 * k], [0.005 * k, -0.006 * k], [0.006 * k, 0.004 * k], [0, 0.004 * k]], 8);
  pan.rotateZ(Math.PI / 2); at(pan, x0 + 0.008 * k, 0.003 * k, z - 0.004 * k);
  return [['iron', at(plate, 0, 0, z)], ['iron', at(cock, 0, 0, z - 0.003 * k)], ['iron', at(frizzen, 0, 0, z - 0.003 * k)], ['brass', pan]];
}
function triggerGuard(x0: number, y0: number, k: number): Part[] {
  const guard = tube([[x0 + 0.012 * k, y0], [x0 + 0.006 * k, y0 - 0.022 * k], [x0 - 0.018 * k, y0 - 0.027 * k], [x0 - 0.04 * k, y0 - 0.02 * k], [x0 - 0.052 * k, y0 - 0.008 * k]], 0.0028 * k, false, 20, 6);
  const trig = slab(shapeOf([[x0 - 0.008 * k, y0 + 0.002 * k], [x0 - 0.004 * k, y0 - 0.008 * k], [x0 - 0.008 * k, y0 - 0.018 * k], [x0 - 0.013 * k, y0 - 0.017 * k], [x0 - 0.012 * k, y0 - 0.008 * k], [x0 - 0.014 * k, y0 + 0.002 * k]]), 0.004 * k, 0.001 * k);
  return [['brass', guard], ['iron', trig]];
}
function buildFlintlock(): THREE.Mesh {
  // a sea-service belt pistol: round barrel with a muzzle swell, walnut half-stock, brass butt cap and guard
  const P: Part[] = [];
  P.push(['iron', lathe([[0, -0.06], [0.0118, -0.06], [0.0124, -0.056], [0.0124, 0.0], [0.0112, 0.006], [0.0104, 0.15], [0.0116, 0.158], [0.0118, 0.178], [0.0068, 0.179], [0.0062, 0.16], [0, 0.16]], 12)]);
  const stock = shapeOf([[0.12, -0.006], [0.12, -0.02], [0.03, -0.023], [-0.03, -0.028], [-0.075, -0.058], [-0.108, -0.1], [-0.128, -0.128], [-0.152, -0.138], [-0.176, -0.12], [-0.17, -0.09], [-0.135, -0.052], [-0.096, -0.016], [-0.07, 0.004], [-0.056, 0.004], [-0.056, -0.006]]);
  P.push(['wood', slab(stock, 0.026, 0.006)]);
  // brass butt cap: a domed cup over the butt
  const cap = lathe([[0, 0.0], [0.016, 0.0], [0.021, 0.006], [0.022, 0.014], [0.019, 0.018], [0, 0.02]], 12, 0.3);
  cap.rotateZ(-Math.PI * 0.78); at(cap, -0.158, -0.124, 0);
  P.push(['brass', cap]);
  // ramrod under the barrel with a brass tip, a brass nose cap on the fore-end
  P.push(['wood', at(lathe([[0, 0], [0.0032, 0], [0.0032, 0.15], [0, 0.15]], 6), -0.02, -0.016, 0)]);
  P.push(['brass', at(lathe([[0, 0], [0.0042, 0], [0.0042, 0.012], [0, 0.014]], 8), 0.128, -0.016, 0)]);
  P.push(['brass', at(lathe([[0.012, 0], [0.0135, 0.002], [0.0135, 0.008], [0.012, 0.01]], 12), 0.11, -0.006, 0)]);
  P.push(...lock(-0.03, 1, 0.026));
  P.push(...triggerGuard(-0.02, -0.026, 1));
  return assemble(P);
}
function buildMusket(): THREE.Mesh {
  // a long sea musket: a 1 m barrel, the walnut full stock with a dropped butt, three brass bands, brass furniture
  const P: Part[] = [];
  P.push(['iron', lathe([[0, -0.26], [0.0135, -0.26], [0.0142, -0.25], [0.0142, -0.14], [0.0126, -0.13], [0.0112, 0.78], [0.0118, 0.785], [0.0118, 0.8], [0.007, 0.801], [0.0065, 0.78], [0, 0.78]], 12)]);
  const stock = shapeOf([[0.66, -0.006], [0.66, -0.024], [-0.1, -0.03], [-0.19, -0.042], [-0.28, -0.055], [-0.42, -0.092], [-0.61, -0.168], [-0.645, -0.165], [-0.64, -0.03], [-0.5, -0.006], [-0.34, 0.006], [-0.27, 0.004], [-0.26, -0.006]]);
  P.push(['wood', slab(stock, 0.04, 0.008)]);
  const butt = slab(shapeOf([[-0.64, -0.028], [-0.652, -0.03], [-0.658, -0.168], [-0.645, -0.172], [-0.612, -0.17]], false), 0.044, 0.003);
  P.push(['brass', butt]);
  for (const x of [0.18, 0.42, 0.62]) P.push(['brass', at(lathe([[0.0175, 0], [0.019, 0.002], [0.019, 0.012], [0.0175, 0.014]], 12), x, -0.01, 0)]);
  P.push(['wood', at(lathe([[0, 0], [0.0036, 0], [0.0036, 0.82], [0, 0.82]], 6), -0.16, -0.019, 0)]);
  P.push(['brass', at(lathe([[0, 0], [0.005, 0], [0.005, 0.02], [0, 0.024]], 8), 0.66, -0.019, 0)]);
  P.push(...lock(-0.2, 1.35, 0.04));
  P.push(...triggerGuard(-0.2, -0.04, 1.35));
  // a leather sling from the front band to the butt
  P.push(['leather', tube([[0.42, -0.03, 0.022], [0.2, -0.12, 0.026], [-0.15, -0.17, 0.026], [-0.48, -0.13, 0.024]], 0.006, false, 24, 4)]);
  return assemble(P);
}
function buildHarpoon(): THREE.Mesh {
  // a whaler's hand harpoon: ash shaft, iron socket and shank, a flat barbed toggle head, hemp lashings and line loop
  const P: Part[] = [];
  P.push(['wood', lathe([[0, -0.78], [0.013, -0.78], [0.017, -0.76], [0.0172, 0.4], [0.0155, 0.7], [0.012, 0.72], [0, 0.72]], 10)]);
  P.push(['iron', lathe([[0, 0.68], [0.019, 0.68], [0.021, 0.7], [0.016, 0.8], [0.009, 0.84], [0.0085, 1.02], [0, 1.02]], 10)]);
  const head = shapeOf([[1.0, 0.0], [1.06, 0.006], [1.2, 0.0], [1.06, -0.006], [1.0, -0.008], [1.04, -0.045], [1.1, -0.012], [1.075, -0.007], [1.02, 0], [1.075, 0.007], [1.1, 0.012], [1.04, 0.045]], false);
  P.push(['iron', slab(head, 0.007, 0.0016)]);
  for (const x of [0.62, 0.645, 0.67]) P.push(['rope', at(lathe([[0.0175, 0], [0.0215, 0.004], [0.0215, 0.012], [0.0175, 0.016]], 10, 0.15), x)]);
  // leather grip wrap where the throwing hand goes
  P.push(['leather', at(lathe([[0.0172, 0], [0.0195, 0.006], [0.0195, 0.2], [0.0172, 0.206]], 10, 0.2), -0.12)]);
  // the line: a loop spliced round the butt
  P.push(['rope', tube([[-0.74, 0.016, 0], [-0.8, 0.05, 0.01], [-0.88, 0.02, 0.02], [-0.86, -0.035, 0.01], [-0.79, -0.03, 0], [-0.74, -0.016, 0]], 0.0055, false, 28, 6, 0.15)]);
  P.push(['rope', at(lathe([[0.0172, 0], [0.021, 0.004], [0.021, 0.03], [0.0172, 0.034]], 10, 0.15), -0.76)]);
  return assemble(P);
}
function buildCane(): THREE.Mesh {
  // an old captain's walking cane: a turned brass knob with a collar, a walnut shaft tapering to an iron-shod tip
  const P: Part[] = [];
  P.push(['brass', lathe([[0, -0.04], [0.012, -0.04], [0.02, -0.032], [0.024, -0.018], [0.022, -0.004], [0.015, 0.004], [0.0118, 0.01], [0.0135, 0.016], [0.0135, 0.026], [0.0118, 0.03], [0, 0.03]], 14, 0.25)]);
  P.push(['wood', lathe([[0, 0.028], [0.0118, 0.028], [0.0112, 0.4], [0.0095, 0.83], [0, 0.83]], 10)]);
  P.push(['iron', lathe([[0, 0.82], [0.01, 0.82], [0.0098, 0.86], [0.008, 0.872], [0, 0.874]], 10)]);
  return assemble(P);
}

// ------------------------------------------------------------------ loading
const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<WeaponId, Promise<THREE.Mesh | null>>();
function loadGlb(id: string): Promise<THREE.Mesh | null> {
  return gltf.loadAsync('models/weapons/' + id + '.glb').then((g) => {
    let mesh: THREE.Mesh | null = null;
    g.scene.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
    const m = mesh as THREE.Mesh | null;
    if (!m) return null;
    m.updateWorldMatrix(true, false);
    const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
    for (const mt of mats) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) { const t = mt[k]; if (t) t.anisotropy = 8; }
    const out = new THREE.Mesh(geo, m.material);
    out.castShadow = true;
    return out;
  }).catch((e) => { console.warn('[chars] weapon model missing', id, String(e).slice(0, 80)); return null; });
}
async function loadAnchor(): Promise<THREE.Mesh | null> {
  const t = await loadModel('anchor');
  const p = t.parts[0];
  if (!p) return null;
  // the world anchor stands ring-up: lay the shank along +X, ring (grip) at -X, flukes spread along Y
  const geo = p.geo.clone();
  geo.computeBoundingBox();
  const bb = geo.boundingBox!, c = new THREE.Vector3(); bb.getCenter(c);
  geo.translate(-c.x, -c.y, -c.z);
  geo.rotateZ(Math.PI / 2);
  const k = WEAPONS.anchor.len! / (bb.max.y - bb.min.y);
  geo.scale(k, k, k);
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  const m = new THREE.Mesh(geo, p.mat);
  m.castShadow = true;
  return m;
}
/** the weapon's mesh (shared geometry + materials; null for fists / unknown / missing files) */
export function loadWeapon(id: string | null | undefined): Promise<THREE.Mesh | null> {
  if (!isWeapon(id) || id === 'fists') return Promise.resolve(null);
  let p = cache.get(id);
  if (!p) {
    const d = WEAPONS[id];
    p = d.src === 'glb' ? loadGlb(id === 'knives' ? 'knife' : id)
      : d.src === 'world' ? loadAnchor().catch(() => null)
        // the authored ones resolve once their photo textures are in (a portrait shot right away would show them black)
        : (() => { const m = id === 'flintlock' ? buildFlintlock() : id === 'musket' ? buildMusket() : id === 'harpoon' ? buildHarpoon() : buildCane(); return Promise.all(texLoads).then(() => m); })();
    cache.set(id, p);
  }
  return p;
}
export function preloadWeapons(ids: readonly string[] = WEAPON_IDS) { return Promise.all(ids.map((i) => loadWeapon(i))); }

const _d = new THREE.Vector3(), _u = new THREE.Vector3(), _z = new THREE.Vector3();
/**
 * The weapon seated in a fist (the rig's hand frame: fingers toward -Y, palm toward +Z when the arm hangs), as a
 * holder Group for HumanRig.hold(side, holder, 'raw'). `m` is the shared mesh from loadWeapon(); `side` mirrors the
 * thumb side; `size` scales it (giants' anchors stay a sensible size: pass 1 / the rig's world scale * want).
 */
export function seatWeapon(id: WeaponId, m: THREE.Mesh, side: 'L' | 'R', size = 1): THREE.Group {
  const d = WEAPONS[id];
  const geo = m.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const len = bb.max.x - bb.min.x;
  const gx = bb.min.x + len * d.at, gy = (bb.min.y + bb.max.y) / 2 - (d.grip === 'along' ? (bb.max.y - bb.min.y) * 0.25 : 0), gz = (bb.min.z + bb.max.z) / 2;
  const k = side === 'R' ? -1 : 1;
  const orient = new THREE.Matrix4();
  if (d.grip === 'along') orient.makeBasis(_d.set(0, -1, 0), _u.set(0, 0, 1), _z.set(-1, 0, 0));
  else {
    _d.set(0, -0.28, 0.96).normalize();
    _u.set(-k, 0, 0);
    _z.crossVectors(_d, _u).normalize();
    _u.crossVectors(_z, _d).normalize();
    orient.makeBasis(_d, _u, _z);
  }
  const mesh = new THREE.Mesh(geo, m.material);
  mesh.castShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.matrix.makeScale(size, size, size).multiply(orient).multiply(new THREE.Matrix4().makeTranslation(-gx, -gy, -gz));
  const holder = new THREE.Group();
  holder.name = 'weapon:' + id + ':' + side;
  holder.add(mesh);
  return holder;
}
