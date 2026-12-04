// UI MODELS: everything the icon studio photographs and every live UI object, as detailed PBR models.
// Real CC0 models first (Poly Haven via the cache / public/ui/models, Lerfolese), then models built here from lathed,
// extruded and swept profiles with the real PBR map sets in public/ui/pbr (brass, gold, iron, wood, leather, canvas...).
// game-icons.net silhouettes (public/ui/glyph/*.svg, CC BY 3.0) become cast-brass reliefs.
//   ICONS: Record<name, IconDef>      item / glyph / hardware entries: build() + studio pose
//   build(name) -> Promise<Object3D>  a fresh model for a catalogue name
//   mat(name, o) / glb(id) / glyphShapes(name) / relief(name, o)   building blocks (also used by live.ts)
//   setModelSource(fn)                where glb(id) loads from (the bake points it at the source cache)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { ShotOpts } from './studio';

const BASE: string = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
export const uiURL = (p: string) => BASE + p;
let modelSrc = (id: string) => uiURL(`ui/models/${id}.glb`);
export function setModelSource(f: (id: string) => string) { modelSrc = f; }

// ------------------------------------------------------------------ textures + materials
const texLoader = new THREE.TextureLoader(); const texCache = new Map<string, Promise<THREE.Texture | null>>();
function loadTex(url: string, srgb: boolean): Promise<THREE.Texture | null> {
  const k = url + (srgb ? '#s' : ''); let p = texCache.get(k);
  if (!p) {
    p = texLoader.loadAsync(url).then((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; }).catch(() => null);
    texCache.set(k, p);
  }
  return p;
}
export interface MatOpts { color?: number; metal?: number; rough?: number; repeat?: number; normal?: number; emissive?: number; emissiveIntensity?: number; physical?: Partial<THREE.MeshPhysicalMaterialParameters>; side?: THREE.Side; tint?: number }
const matCache = new Map<string, Promise<THREE.MeshStandardMaterial>>();
const METALS = new Set(['brass', 'gold', 'iron']);
/** a PBR material from a map set in public/ui/pbr/<name> (albedo, GL normal, roughness), cached per options */
export function mat(name: string, o: MatOpts = {}): Promise<THREE.MeshStandardMaterial> {
  const key = name + JSON.stringify(o); let p = matCache.get(key);
  if (!p) {
    p = (async () => {
      const dir = uiURL(`ui/pbr/${name}/`); const rep = o.repeat ?? 1;
      // the cached textures are shared: a material with its own repeat gets clones (same GPU image, own UV transform)
      const own = (t: THREE.Texture | null) => { if (!t || rep === 1) return t; const c = t.clone(); c.repeat.set(rep, rep); return c; };
      const [map, nor, rough] = (await Promise.all([loadTex(dir + 'diff.jpg', true), loadTex(dir + 'nor.jpg', false), loadTex(dir + 'rough.jpg', false)])).map(own);
      const metal = o.metal ?? (METALS.has(name) ? 1 : 0);
      const P = { map, normalMap: nor, roughnessMap: rough, metalness: metal, roughness: o.rough ?? 1, color: new THREE.Color(o.color ?? o.tint ?? 0xffffff), side: o.side ?? THREE.FrontSide, emissive: new THREE.Color(o.emissive ?? 0), emissiveIntensity: o.emissiveIntensity ?? 1 };
      const m = o.physical ? new THREE.MeshPhysicalMaterial({ ...P, ...o.physical }) : new THREE.MeshStandardMaterial(P);
      if (nor) m.normalScale.set(o.normal ?? 1, o.normal ?? 1);
      return m;
    })();
    matCache.set(key, p);
  }
  return p;
}
/** a plain physical material (glass, enamel, wax, fruit skin) */
export const plain = (color: number, o: Partial<THREE.MeshPhysicalMaterialParameters> = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, metalness: 0, ...o });

// ------------------------------------------------------------------ loaders
const gltfLoader = new GLTFLoader(); gltfLoader.setMeshoptDecoder(MeshoptDecoder);
const glbCache = new Map<string, Promise<THREE.Object3D | null>>();
/** a fresh copy of a model (materials shared with the cached original) */
export async function glb(id: string): Promise<THREE.Object3D | null> {
  let p = glbCache.get(id);
  if (!p) { p = gltfLoader.loadAsync(modelSrc(id)).then((g) => g.scene).catch((e) => { console.warn('[ui] model', id, e?.message ?? e); return null; }); glbCache.set(id, p); }
  const s = await p; return s ? s.clone(true) : null;
}
const svgCache = new Map<string, Promise<THREE.Shape[]>>();
/** the game-icons silhouette as shapes, in a unit box centred on 0 (y up) */
export function glyphShapes(name: string): Promise<THREE.Shape[]> {
  let p = svgCache.get(name);
  if (!p) {
    p = fetch(uiURL(`ui/glyph/${name}.svg`)).then((r) => r.text()).then((txt) => {
      const data = new SVGLoader().parse(txt); const out: THREE.Shape[] = [];
      const tf = (v: THREE.Vector2) => new THREE.Vector2(v.x / 512 - 0.5, 0.5 - v.y / 512);
      for (const path of data.paths) {
        const d = ((path.userData?.node as Element | undefined)?.getAttribute?.('d') ?? '').trim(); if (/^M0 0h512v512H0z$/i.test(d)) continue;
        for (const sh of path.toShapes()) {
          const ex = sh.extractPoints(10); const s = new THREE.Shape(ex.shape.map(tf));
          for (const h of ex.holes) s.holes.push(new THREE.Path(h.map(tf)));
          out.push(s);
        }
      }
      return out;
    }).catch(() => []);
    svgCache.set(name, p);
  }
  return p;
}

// ------------------------------------------------------------------ geometry helpers
export function lathe(pts: [number, number][], m: THREE.Material, segs = 40): THREE.Mesh {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), segs); g.rotateY(Math.PI); g.computeVertexNormals();
  return new THREE.Mesh(g, m);
}
export function extrude(shapes: THREE.Shape | THREE.Shape[], m: THREE.Material | THREE.Material[], depth: number, bevel = depth * 0.3, segs = 3): THREE.Mesh {
  const g = new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: segs, curveSegments: 10 });
  g.translate(0, 0, -depth / 2); g.computeVertexNormals(); return new THREE.Mesh(g, m);
}
export function tube(pts: THREE.Vector3[], r: number, m: THREE.Material, closed = false, segs = 64): THREE.Mesh {
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed, 'catmullrom', 0.5), segs, r, 10, closed), m);
}
export function rrect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
/** top-down projected UVs (heads, discs) so no lathe seam shows; s = texture repeats per unit */
export function planarUV<T extends THREE.Mesh>(m: T, s = 1): T {
  const g = m.geometry, p = g.getAttribute('position'), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) * s + 0.5; uv[i * 2 + 1] = p.getZ(i) * s + 0.5; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return m;
}
/** a domed screw head with a real cut slot: two half-domes on a grid aligned to the slot (straight walls, round rim),
 *  the slot walls and floor darkened by vertex colour. R radius, H dome height, E rim height, w half slot width. */
function slotHead(m: THREE.Material, R = 0.5, H = 0.24, E = 0.07, w = 0.055, floor = 0.13, ang = 0.7, N = 40, M = 18): THREE.Mesh {
  const dome = (r: number) => (r >= R ? E : E + H * Math.sqrt(Math.max(0, 1 - (r / R) ** 2)));
  const ca = Math.cos(ang), sa = Math.sin(ang); const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const v = (s: number, d: number, y: number, k: number) => { pos.push(ca * s - sa * d, y, sa * s + ca * d); col.push(k, k, k); return pos.length / 3 - 1; };
  const quad = (a: number, b: number, c: number, d: number, up: boolean) => { if (up) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); };
  const Lw = Math.sqrt(R * R - w * w);
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= M; j++) { const d = w + (R - w) * (j / M); const L = Math.sqrt(Math.max(0, R * R - d * d)); for (let i = 0; i <= N; i++) { const s2 = -L + (2 * L * i) / N; v(s2, d * side, dome(Math.hypot(s2, d)), 1); } }
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = base + j * (N + 1) + i; quad(a, a + 1, a + N + 1, a + N + 2, side < 0); }
    const wb = pos.length / 3;                                            // the wall: slot edge down to the floor
    for (let i = 0; i <= N; i++) { const s2 = -Lw + (2 * Lw * i) / N; const top = dome(Math.hypot(s2, w)); v(s2, w * side, top, 0.9); v(s2, w * side, Math.min(floor, top), 0.3); }
    for (let i = 0; i < N; i++) { const a = wb + i * 2; quad(a, a + 2, a + 1, a + 3, side < 0); }
  }
  const fb = pos.length / 3;                                              // the floor
  for (let i = 0; i <= N; i++) { const s2 = -Lw + (2 * Lw * i) / N; const y = Math.min(floor, dome(Math.hypot(s2, w))); v(s2, -w, y, 0.22); v(s2, w, y, 0.22); }
  for (let i = 0; i < N; i++) { const a = fb + i * 2; quad(a, a + 2, a + 1, a + 3, true); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  g.computeVertexNormals();
  // orient every face up / into the slot: flip the winding of faces whose normal points down or away
  const P = g.getAttribute('position'); const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3(), mid = new THREE.Vector3();
  for (let f = 0; f < idx.length; f += 3) {
    A.fromBufferAttribute(P, idx[f]); B.fromBufferAttribute(P, idx[f + 1]); C.fromBufferAttribute(P, idx[f + 2]);
    n.subVectors(B, A).cross(C.clone().sub(A)); mid.addVectors(A, B).add(C).divideScalar(3);
    const dd = -sa * mid.x + ca * mid.z; const wall = Math.abs(Math.abs(dd) - w) < 1e-4 && Math.abs(n.y) < 1e-6;
    const want = wall ? -(-sa * n.x + ca * n.z) * Math.sign(dd) : n.y;    // walls face the slot centre, the rest faces up
    if (want < 0) { const t = idx[f + 1]; idx[f + 1] = idx[f + 2]; idx[f + 2] = t; }
  }
  g.setIndex(idx); g.computeVertexNormals();
  const side = lathe([[R, 0], [R, E]], m, 96);
  const mm = (m as THREE.MeshStandardMaterial).clone(); mm.vertexColors = true;
  const head = new THREE.Mesh(g, mm); const grp = new THREE.Group(); grp.add(head, side); planarUV(head, 0.45); planarUV(side, 0.45);
  return grp as unknown as THREE.Mesh;
}
const G = (...c: (THREE.Object3D | null | undefined)[]) => { const g = new THREE.Group(); for (const x of c) if (x) g.add(x); return g; };
const at = <T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s?: number): T => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); if (s !== undefined) o.scale.setScalar(s); return o; };
/** fit a model into a unit-ish size, sitting on y = 0 */
export function normalize(o: THREE.Object3D, size = 1): THREE.Object3D {
  const b = new THREE.Box3().setFromObject(o); const s = b.getSize(new THREE.Vector3()); const k = size / Math.max(s.x, s.y, s.z, 1e-6);
  const c = b.getCenter(new THREE.Vector3()); const g = new THREE.Group(); o.position.sub(new THREE.Vector3(c.x, b.min.y, c.z)); g.add(o); g.scale.setScalar(k); return g;
}
/** a tinted copy of every material under root (gilding, rust) */
function retint(o: THREE.Object3D, f: (m: THREE.MeshStandardMaterial) => void) {
  o.traverse((n) => { const m = n as THREE.Mesh; if (!m.isMesh) return; const one = (x: THREE.Material) => { const c = (x as THREE.MeshStandardMaterial).clone(); f(c); return c; }; m.material = Array.isArray(m.material) ? m.material.map(one) : one(m.material); });
  return o;
}
async function ph(id: string, size = 1) { const o = await glb(id); return o ? normalize(o, size) : null; }

const imgCache = new Map<string, Promise<HTMLImageElement>>();
function loadImg(url: string): Promise<HTMLImageElement> {
  let p = imgCache.get(url);
  if (!p) { p = new Promise((res, rej) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = rej; im.src = url; }); imgCache.set(url, p); }
  return p;
}
/** a printed paper label: the real paper photo, aged, a double ink rule and an inked glyph */
export async function labelTex(glyph: string, tint = '#d6bd8e', w = 512, h = 256): Promise<THREE.Texture> {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
  try { g.drawImage(await loadImg(uiURL('ui/pbr/paper/diff.jpg')), 0, 0, w, h); } catch { g.fillStyle = '#e8dcc0'; g.fillRect(0, 0, w, h); }
  g.globalCompositeOperation = 'multiply'; g.fillStyle = tint; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over';
  g.strokeStyle = 'rgba(46,26,16,.85)'; g.lineWidth = 7; g.strokeRect(16, 16, w - 32, h - 32); g.lineWidth = 2.5; g.strokeRect(30, 30, w - 60, h - 60);
  try {
    const svg = await (await fetch(uiURL(`ui/glyph/${glyph}.svg`))).text();
    const im = await loadImg('data:image/svg+xml;base64,' + btoa(svg.replace(/fill="#000"/g, 'fill="#2e1a10"'))); const sz = h * 0.6;
    g.globalAlpha = 0.88; g.drawImage(im, (w - sz) / 2, (h - sz) / 2, sz, sz); g.globalAlpha = 1;
  } catch { /* label stays blank */ }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ------------------------------------------------------------------ cast reliefs (glyphs, coin faces, the seal)
export async function relief(name: string, o: { mat?: string; depth?: number; bevel?: number; size?: number; color?: number } = {}): Promise<THREE.Object3D> {
  const shapes = await glyphShapes(name);
  const m = await mat(o.mat ?? 'brass', { repeat: 0.9, color: o.color, rough: 1 });
  const mesh = extrude(shapes, m, o.depth ?? 0.045, o.bevel ?? 0.022, 3);
  mesh.scale.setScalar(o.size ?? 1); return mesh;
}

// ------------------------------------------------------------------ built props
async function coin(face = 'skull', m?: THREE.Material): Promise<THREE.Object3D> {
  const gm = m ?? await mat('gold', { repeat: 0.35, rough: 0.75 });
  const body = planarUV(lathe([[0, 0], [0.47, 0], [0.5, 0.012], [0.5, 0.07], [0.47, 0.082], [0.43, 0.082], [0.42, 0.066], [0, 0.066]], gm, 64), 0.6);
  const r = await relief(face, { mat: 'gold', depth: 0.03, bevel: 0.01, size: 0.6 }); at(r, 0, 0.066, 0, -Math.PI / 2);
  return G(body, r);
}
async function coins(n: number): Promise<THREE.Object3D> {
  const g = new THREE.Group(); const gm = await mat('gold', { repeat: 0.35, rough: 0.9 });
  for (let i = 0; i < n; i++) { const c = await coin(i % 2 ? 'crown' : 'skull', gm); at(c, Math.sin(i * 2.1) * 0.025, i * 0.076, Math.cos(i * 1.7) * 0.025, 0, i * 0.7); g.add(c); }
  const a = await coin('crown', gm); at(a, 0.62, 0.0, 0.3, 0.05, 0.6, 0); g.add(a);
  const b = await coin('skull', gm); at(b, -0.35, 0.16, 0.48, 0.55, 0.2, 0.25); g.add(b);
  return g;
}
async function bundle(kind: 'wood' | 'iron'): Promise<THREE.Object3D> {
  const g = new THREE.Group();
  if (kind === 'wood') {
    const m = await mat('wood', { repeat: 0.6 }); const rope = await mat('canvas', { tint: 0x9a7448, repeat: 4, normal: 2 });
    const plank = () => { const e = extrude(rrect(0.17, 0.1, 0.015), m, 1.6, 0.012, 2); e.geometry.rotateY(Math.PI / 2); return e; };
    [[0.03, 0.05, -0.18, 0.02], [-0.05, 0.05, 0, -0.015], [0.06, 0.05, 0.18, 0.03], [-0.02, 0.152, -0.09, -0.02], [0.08, 0.152, 0.09, 0.025]].forEach(([x, y, z, r]) => g.add(at(plank(), x, y, z, 0, r, 0)));
    for (const xx of [-0.48, 0.5]) { const pts: THREE.Vector3[] = []; for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2; const c = Math.cos(a), sn = Math.sin(a); pts.push(new THREE.Vector3(xx + sn * 0.004, 0.1 + Math.sign(sn) * Math.pow(Math.abs(sn), 0.55) * 0.118, Math.sign(c) * Math.pow(Math.abs(c), 0.55) * 0.285)); } g.add(tube(pts, 0.018, rope, true, 96)); }
  } else {
    const m = await mat('iron', { repeat: 0.6, rough: 1 }); const tr = new THREE.Shape(); tr.moveTo(-0.22, 0); tr.lineTo(0.22, 0); tr.lineTo(0.17, 0.16); tr.lineTo(-0.17, 0.16); tr.closePath();
    const bar = () => { const e = extrude(tr, m, 1.1, 0.02, 2); return e; };
    [[-0.24, 0, 0, 0], [0.24, 0, 0, 0], [0, 0.17, 0, Math.PI]].forEach(([x, y, z, rz]) => { const b = bar(); at(b, x, y + (rz ? 0.16 : 0), z, 0, 0, rz); g.add(b); });
  }
  return g;
}
async function roll(kind: 'cloth' | 'silk' | 'bandage'): Promise<THREE.Object3D> {
  const weave = await mat('canvas', { repeat: 3 });
  const m = kind === 'silk' ? new THREE.MeshPhysicalMaterial({ color: 0x1d6a74, roughness: 0.42, sheen: 1, sheenColor: new THREE.Color(0xc8fff6), sheenRoughness: 0.3, normalMap: weave.normalMap, normalScale: new THREE.Vector2(0.35, 0.35) })
    : await mat('canvas', { tint: kind === 'bandage' ? 0xeadcc0 : 0xc49660, repeat: kind === 'bandage' ? 2 : 3, normal: 2.2 });
  const L2 = kind === 'bandage' ? 0.36 : 1.3, R2 = kind === 'bandage' ? 0.34 : 0.3;
  const body = lathe([[0.02, -L2 / 2], [R2 * 0.92, -L2 / 2], [R2, -L2 / 2 + 0.03], [R2, L2 / 2 - 0.03], [R2 * 0.92, L2 / 2], [0.02, L2 / 2]], m, 48);
  body.rotation.z = Math.PI / 2;
  const g = G(body);
  // the loose end lying out of the roll
  const tail = new THREE.Mesh(new THREE.PlaneGeometry(L2 * 0.98, 0.5, 1, 8), m.clone()); (tail.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  const pa = tail.geometry.getAttribute('position'); for (let i = 0; i < pa.count; i++) { const v = pa.getY(i) + 0.25; pa.setXYZ(i, pa.getX(i), -R2 + 0.01 - v * 0.05, R2 * 0.2 + v * 0.95); }
  tail.geometry.computeVertexNormals(); g.add(tail);
  if (kind !== 'bandage') { const tw = await mat('canvas', { tint: 0x9a7040, repeat: 3 }); for (const x of [-0.35, 0.35]) g.add(at(new THREE.Mesh(new THREE.TorusGeometry(R2 + 0.012, 0.02, 8, 48), tw), x, 0, 0, 0, Math.PI / 2)); }
  return g;
}
const bottleProfile = (t: number): [number, number][] => [[0, 0], [0.24, 0], [0.27, 0.03], [0.27, 0.62 * t], [0.24, 0.74 * t], [0.12, 0.86 * t], [0.095, 0.92 * t], [0.095, 1.08 * t], [0.115, 1.1 * t], [0.115, 1.14 * t], [0.09, 1.15 * t]];
export async function bottle(o: { glass?: number; label?: string | false; tall?: number; liquid?: number | null } = {}): Promise<THREE.Object3D> {
  const gc = new THREE.Color(o.glass ?? 0x2f6a4a);
  const glass = plain(gc.getHex(), { roughness: 0.06, transmission: 0.9, thickness: 0.5, ior: 1.5, attenuationColor: gc.clone().multiplyScalar(0.8), attenuationDistance: 0.35, clearcoat: 1, clearcoatRoughness: 0.04, specularIntensity: 1 });
  const t = o.tall ?? 1;
  const body = lathe(bottleProfile(t), glass, 40);
  const cork = lathe([[0, 1.1 * t], [0.085, 1.1 * t], [0.09, 1.24 * t], [0.0, 1.25 * t]], await mat('wood', { tint: 0xc89a68, repeat: 0.3 }), 20);
  const liquid = o.liquid === null ? null : lathe([[0, 0.03], [0.245, 0.03], [0.245, 0.5 * t], [0, 0.5 * t]], plain(o.liquid ?? 0x8a2a10, { roughness: 0.15, metalness: 0, clearcoat: 0.6 }), 32);
  const g = G(body, cork, liquid);
  if (o.label !== false) {
    const pm = await mat('paper', { repeat: 0.5 });
    const lm = new THREE.MeshStandardMaterial({ map: await labelTex(o.label || 'heart'), normalMap: pm.normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.9 });
    const lab = new THREE.Mesh(new THREE.CylinderGeometry(0.276, 0.276, 0.3 * t, 32, 1, true, -1.1, 2.2), lm); lab.position.y = 0.36 * t; g.add(lab);
  }
  return g;
}
/** a message in a bottle (stands along +y; live.ts lays it on the swell): pale sea glass you can see into, a waxed
 *  cork, twine round the neck and a rolled letter tied with red thread resting inside */
export async function messageBottle(): Promise<THREE.Object3D> {
  const glass = plain(0xa8cdb4, { roughness: 0.05, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.4, side: THREE.DoubleSide });
  const body = lathe(bottleProfile(1.05), glass, 48);
  const lip = lathe([[0.1, 1.11], [0.123, 1.115], [0.125, 1.18], [0.1, 1.2]], plain(0xa8cdb4, { roughness: 0.06, transparent: true, opacity: 0.45, depthWrite: false, clearcoat: 1 }), 32);
  const cork = lathe([[0, 1.12], [0.088, 1.12], [0.094, 1.3], [0.08, 1.32], [0, 1.33]], await mat('wood', { tint: 0xd2a070, repeat: 0.3 }), 24);
  const wax = lathe([[0, 1.29], [0.1, 1.29], [0.13, 1.26], [0.135, 1.31], [0.1, 1.36], [0, 1.37]], plain(0x5c0c08, { roughness: 0.45, clearcoat: 0.4 }), 32);
  const paper = await mat('paper', { tint: 0xeedcb4, repeat: 0.7 });
  const letter = lathe([[0, -0.29], [0.072, -0.29], [0.078, -0.28], [0.078, 0.28], [0.072, 0.29], [0, 0.29]], paper, 32);
  at(letter, -0.13, 0.36, 0.05, 0, 0, 0.06);
  const thread = await mat('canvas', { tint: 0x9a2a1a, repeat: 2 });
  const tie = new THREE.Mesh(new THREE.TorusGeometry(0.081, 0.009, 8, 32), thread); at(tie, -0.13, 0.4, 0.05, Math.PI / 2, 0, 0.06);
  const twine = await mat('canvas', { tint: 0xa88050, repeat: 3, normal: 2 });
  const neck = new THREE.Group();
  for (let i = 0; i < 3; i++) neck.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.012, 8, 40), twine), 0, 0.95 + i * 0.026, 0, Math.PI / 2 + (i - 1) * 0.04, 0, 0));
  body.renderOrder = 2; lip.renderOrder = 2;
  return G(letter, tie, cork, wax, neck, body, lip);
}
async function inkBottle(): Promise<THREE.Object3D> {
  const glass = plain(0x10141c, { roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 });
  const b = lathe([[0, 0], [0.3, 0], [0.33, 0.03], [0.33, 0.2], [0.3, 0.26], [0.13, 0.3], [0.12, 0.38], [0.14, 0.4], [0.0, 0.4]], glass, 40);
  const q = await relief('quill', { mat: 'paper', depth: 0.02, bevel: 0.01, size: 1.0 }); at(q, 0.12, 0.6, 0.02, 0, 0.3, -0.45);
  return G(b, q);
}
async function top(): Promise<THREE.Object3D> {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256; const g2 = cv.getContext('2d')!;
  const bands = ['#7a1f18', '#e8d6a8', '#1f3f6a', '#e8d6a8', '#c08a2c', '#7a1f18', '#2a5a3a', '#e8d6a8'];
  bands.forEach((c, i) => { g2.fillStyle = c; g2.fillRect(0, i * 32, 64, 32); });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const wood = await mat('wood', { repeat: 0.4 }); const m = new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2, normalMap: wood.normalMap, normalScale: new THREE.Vector2(0.3, 0.3) });
  const body = lathe([[0, 0], [0.04, 0.02], [0.18, 0.16], [0.38, 0.34], [0.46, 0.46], [0.44, 0.54], [0.3, 0.6], [0.1, 0.63], [0.07, 0.64], [0.07, 0.86], [0.04, 0.9], [0, 0.9]], m, 40);
  return G(body);
}
async function knuckles(): Promise<THREE.Object3D> {
  const s = rrect(1.25, 0.62, 0.22); for (let i = 0; i < 4; i++) { const h = new THREE.Path(); h.absarc(-0.45 + i * 0.3, 0.06, 0.12, 0, Math.PI * 2, true); s.holes.push(h); }
  return G(extrude(s, await mat('brass', { repeat: 0.8, rough: 0.9 }), 0.16, 0.05, 4));
}
async function pistol(): Promise<THREE.Object3D> {
  const wood = await mat('darkwood', { repeat: 0.8 }); const iron = await mat('iron', { repeat: 0.6, rough: 0.8 }); const brass = await mat('brass', { repeat: 0.6 });
  const st = new THREE.Shape(); st.moveTo(-0.2, 0.0); st.lineTo(0.55, 0.02); st.lineTo(0.55, 0.12); st.lineTo(0.0, 0.14); st.quadraticCurveTo(-0.22, 0.12, -0.36, -0.12); st.lineTo(-0.48, -0.42); st.quadraticCurveTo(-0.5, -0.52, -0.38, -0.54); st.lineTo(-0.24, -0.5); st.quadraticCurveTo(-0.14, -0.2, -0.04, -0.06); st.closePath();
  const stock = extrude(st, wood, 0.11, 0.03, 3);
  const barrel = lathe([[0.045, 0], [0.06, 0], [0.06, 0.95], [0.07, 0.96], [0.07, 1.0], [0.04, 1.0]], iron, 24); barrel.rotation.z = -Math.PI / 2; barrel.position.set(0.0, 0.09, 0);
  const cap = lathe([[0, 0], [0.1, 0], [0.12, 0.06], [0.06, 0.1], [0, 0.1]], brass, 24); cap.rotation.z = Math.PI / 2; at(cap, -0.42, -0.5, 0, 0, 0, 2.3);
  const lock = extrude(rrect(0.24, 0.08, 0.03), brass, 0.12, 0.012, 2); lock.position.set(0.02, 0.05, 0.0);
  const hammer = extrude(rrect(0.05, 0.16, 0.02), iron, 0.05, 0.01, 2); at(hammer, -0.06, 0.18, 0, 0, 0, 0.5);
  const guard = tube([new THREE.Vector3(0.12, -0.0, 0), new THREE.Vector3(0.06, -0.12, 0), new THREE.Vector3(-0.08, -0.12, 0), new THREE.Vector3(-0.12, -0.04, 0)], 0.014, brass, false, 24);
  return G(stock, barrel, cap, lock, hammer, guard);
}
async function crown(): Promise<THREE.Object3D> {
  const brass = await mat('brass', { repeat: 0.5 }); const g = new THREE.Group();
  g.add(lathe([[0.5, 0], [0.52, 0.0], [0.53, 0.06], [0.5, 0.1], [0.53, 0.16], [0.53, 0.22], [0.5, 0.24], [0.48, 0.24], [0.48, 0]], brass, 48));
  const shapes = await glyphShapes('feather');
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; const f = extrude(shapes, brass, 0.03, 0.012, 2); f.scale.setScalar(0.55); const p = new THREE.Group(); p.add(f); f.position.set(0, 0.3, 0); f.rotation.z = 0.78; p.position.set(Math.sin(a) * 0.5, 0.12, Math.cos(a) * 0.5); p.rotation.y = a; p.rotation.x = -0.18; g.add(p); }
  for (let i = 0; i < 9; i++) { const a = ((i + 0.5) / 9) * Math.PI * 2; const gem = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 1), plain(i % 2 ? 0x9a1020 : 0x103a8a, { roughness: 0.05, clearcoat: 1, metalness: 0.1 })); gem.position.set(Math.sin(a) * 0.535, 0.13, Math.cos(a) * 0.535); g.add(gem); }
  return g;
}
async function biscuit(): Promise<THREE.Object3D> {
  const m = await mat('paper', { tint: 0xd8a868, repeat: 0.6, normal: 2.2 });
  const s = rrect(1, 1, 0.16); const b = extrude(s, m, 0.16, 0.06, 4); b.rotation.x = -Math.PI / 2;
  const g = G(b); const dark = plain(0x5a3818, { roughness: 0.9 });
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const d = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.02, 0.03, 10), dark); d.position.set(-0.3 + i * 0.2, 0.135, -0.3 + j * 0.2); g.add(d); }
  const b2 = b.clone(); at(b2, 0.22, -0.2, 0.18, -Math.PI / 2 - 0.25, 0, 0.4); g.add(b2);
  return g;
}
async function fish(): Promise<THREE.Object3D> {
  const skin = plain(0x9aa4a8, { roughness: 0.35, metalness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.4, iridescence: 0.4 });
  const body = lathe([[0, -0.62], [0.06, -0.55], [0.15, -0.35], [0.2, -0.1], [0.19, 0.1], [0.14, 0.3], [0.07, 0.48], [0.04, 0.55], [0.0, 0.58]], skin, 32);
  body.scale.set(1, 1, 0.45); body.rotation.z = Math.PI / 2;
  const fin = new THREE.Shape(); fin.moveTo(0, 0); fin.quadraticCurveTo(0.18, 0.2, 0.32, 0.24); fin.lineTo(0.22, 0); fin.lineTo(0.32, -0.24); fin.quadraticCurveTo(0.18, -0.2, 0, 0);
  const tail = extrude(fin, plain(0x6a7478, { roughness: 0.5, metalness: 0.2 }), 0.02, 0.006, 1); tail.position.set(0.55, 0, 0);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), plain(0x080808, { roughness: 0.05, clearcoat: 1 })); eye.position.set(-0.45, 0.04, 0.07);
  const twine = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 6, 24), await mat('canvas', { tint: 0x9a7040, repeat: 3 })); at(twine, 0.46, 0, 0, 0, Math.PI / 2);
  return G(body, tail, eye, twine);
}
async function jerky(): Promise<THREE.Object3D> {
  const m = await mat('leatherred', { tint: 0x8a4a30, repeat: 0.8, normal: 1.6 }); const g = new THREE.Group();
  for (let i = 0; i < 3; i++) { const s = new THREE.Shape(); s.moveTo(-0.5, -0.07); s.bezierCurveTo(-0.2, -0.12, 0.2, -0.02, 0.5, -0.09); s.lineTo(0.52, 0.06); s.bezierCurveTo(0.2, 0.1, -0.2, 0.02, -0.52, 0.09); s.closePath(); const e = extrude(s, m, 0.04, 0.02, 2); at(e, (i - 1) * 0.05, i * 0.05, (i - 1) * 0.22, -1.2, 0.1 * i, (i - 1) * 0.2); g.add(e); }
  return g;
}
async function berries(): Promise<THREE.Object3D> {
  const g = new THREE.Group(); const skin = plain(0x4a1a4a, { roughness: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.25, sheen: 0.4, sheenColor: new THREE.Color(0x8a7ab8) });
  const pts = [[0, 0, 0], [0.16, 0.02, 0.06], [-0.14, 0.03, 0.1], [0.05, 0.13, -0.04], [-0.05, 0.02, -0.15], [0.12, 0.12, 0.12], [-0.1, 0.14, 0.0], [0.02, 0.24, 0.06]];
  for (const [x, y, z] of pts) g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.09, 20, 14), skin), x, y + 0.09, z));
  const leaf = new THREE.Shape(); leaf.moveTo(0, 0); leaf.quadraticCurveTo(0.12, 0.08, 0.32, 0); leaf.quadraticCurveTo(0.12, -0.08, 0, 0);
  const lm = plain(0x3a6a28, { roughness: 0.5, side: THREE.DoubleSide });
  for (let i = 0; i < 3; i++) { const l = extrude(leaf, lm, 0.01, 0.004, 1); at(l, 0.02, 0.3, 0, 0.4, (i / 3) * Math.PI * 2, 0.5); g.add(l); }
  return g;
}
async function candy(): Promise<THREE.Object3D> {
  const g = new THREE.Group(); const stick = await mat('wood', { tint: 0xe0c090, repeat: 0.3 });
  g.add(at(lathe([[0.025, 0], [0.025, 1.0], [0, 1.0]], stick, 12), 0, -0.2, 0));
  const c = plain(0xe88aa8, { roughness: 0.15, transmission: 0.5, thickness: 0.3, clearcoat: 1, transparent: true, opacity: 0.95 });
  for (let i = 0; i < 26; i++) { const a = i * 2.39, y = 0.3 + (i / 26) * 0.6; const k = new THREE.Mesh(new THREE.OctahedronGeometry(0.07 + (i % 3) * 0.02, 0), c); at(k, Math.cos(a) * 0.09, y, Math.sin(a) * 0.09, a, a * 0.7, i); k.scale.set(1, 1.5, 1); g.add(k); }
  return g;
}
async function taffy(): Promise<THREE.Object3D> {
  const g = new THREE.Group(); const cols = [0xd84a4a, 0xf0e6c8, 0x4a9ac8];
  for (let i = 0; i < 3; i++) {
    const w = plain(cols[i], { roughness: 0.3, clearcoat: 0.6, transmission: 0.15 });
    const body = lathe([[0, -0.18], [0.1, -0.17], [0.13, -0.1], [0.13, 0.1], [0.1, 0.17], [0, 0.18]], w, 24); body.rotation.z = Math.PI / 2;
    const end = (s: number) => { const e = lathe([[0.0, 0], [0.04, 0], [0.1, 0.12], [0.0, 0.13]], plain(0xf6f0e0, { roughness: 0.4, transmission: 0.3, transparent: true, opacity: 0.85, side: THREE.DoubleSide }), 8); e.rotation.z = s * Math.PI / 2; e.position.x = -s * 0.17; return e; };
    const c = G(body, end(1), end(-1)); at(c, (i - 1) * 0.28, i === 1 ? 0.18 : 0, (i - 1) * 0.12, 0, (i - 1) * 0.5, 0); g.add(c);
  }
  return g;
}
async function seaweed(): Promise<THREE.Object3D> {
  const g = new THREE.Group(); const m = plain(0x3e5a1c, { roughness: 0.35, clearcoat: 0.5, side: THREE.DoubleSide });
  for (let i = 0; i < 7; i++) {
    const s = new THREE.Shape(); s.moveTo(-0.05, 0); for (let k = 0; k <= 10; k++) s.lineTo(-0.05 - Math.sin(k * 0.9 + i) * 0.03, k * 0.1); s.lineTo(0.05, 1.0); for (let k = 10; k >= 0; k--) s.lineTo(0.05 + Math.sin(k * 0.9 + i) * 0.03, k * 0.1); s.closePath();
    const b = extrude(s, m, 0.01, 0.004, 1); at(b, (i - 3) * 0.05, 0, (i % 2) * 0.04, 0, i * 0.4, (i - 3) * 0.12); g.add(b);
  }
  const tw = await mat('canvas', { tint: 0x9a7040, repeat: 3 }); g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.02, 8, 32), tw), 0, 0.35, 0, Math.PI / 2));
  return g;
}
async function garment(name: string, m: THREE.Material, buttons = 0): Promise<THREE.Object3D> {
  const e = extrude(await glyphShapes(name), m, 0.08, 0.05, 5); const g = G(e);
  const bm = await mat('brass', { repeat: 0.5 });
  for (let i = 0; i < buttons; i++) g.add(at(lathe([[0, 0], [0.035, 0], [0.04, 0.012], [0.0, 0.025]], bm, 16), 0.04, 0.15 - i * 0.12, 0.09, Math.PI / 2));
  return g;
}
/** a lithographed tin wind-up crab: domed shell, claws, six legs, eye stalks and a brass key */
async function toyCrab(): Promise<THREE.Object3D> {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g2 = cv.getContext('2d')!;
  g2.fillStyle = '#a8261a'; g2.fillRect(0, 0, 256, 256);
  const rg = g2.createRadialGradient(128, 128, 10, 128, 128, 128); rg.addColorStop(0, 'rgba(255,150,90,.35)'); rg.addColorStop(1, 'rgba(60,0,0,.4)'); g2.fillStyle = rg; g2.fillRect(0, 0, 256, 256);
  g2.strokeStyle = '#e6b84a'; g2.lineWidth = 7; g2.beginPath(); g2.arc(128, 128, 100, 0, Math.PI * 2); g2.stroke(); g2.lineWidth = 3; g2.beginPath(); g2.arc(128, 128, 60, 0, Math.PI * 2); g2.stroke();
  g2.fillStyle = '#f2dca0'; for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; g2.beginPath(); g2.arc(128 + Math.cos(a) * 80, 128 + Math.sin(a) * 80, 6, 0, Math.PI * 2); g2.fill(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const tin = new THREE.MeshPhysicalMaterial({ map: tex, metalness: 0.5, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.18 });
  const red = plain(0x8a1c12, { metalness: 0.55, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.2 });
  const shell = planarUV(lathe(domeProf(0.5, 0.24, 0.05, 20), tin, 64), 1); shell.scale.set(1, 1, 0.78); shell.position.y = 0.12;
  const g = G(shell);
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) { const z = -0.2 + i * 0.16; g.add(tube([new THREE.Vector3(sx * 0.4, 0.15, z), new THREE.Vector3(sx * 0.6, 0.24, z * 1.15), new THREE.Vector3(sx * 0.74, 0.12, z * 1.3), new THREE.Vector3(sx * 0.8, 0.0, z * 1.4)], 0.022, red, false, 24)); }
    g.add(tube([new THREE.Vector3(sx * 0.32, 0.15, 0.3), new THREE.Vector3(sx * 0.46, 0.2, 0.44), new THREE.Vector3(sx * 0.42, 0.2, 0.56)], 0.035, red, false, 16));
    const palm = lathe([[0, 0], [0.06, 0.02], [0.085, 0.08], [0.075, 0.15], [0.04, 0.2], [0, 0.21]], red, 20); at(palm, sx * 0.42, 0.2, 0.56, Math.PI / 2 - 0.2, 0, sx * 0.35); g.add(palm);
    const fin = new THREE.Shape(); fin.moveTo(0, 0); fin.quadraticCurveTo(0.08, 0.07, 0.17, 0.015); fin.quadraticCurveTo(0.08, 0.025, 0, -0.04); fin.closePath();
    for (const fy of [1, -1]) { const f = extrude(fin, red, 0.03, 0.014, 2); f.scale.set(1, fy, 1); at(f, sx * 0.42 + sx * 0.02, 0.21 + fy * 0.03, 0.74, 0, -Math.PI / 2 + sx * 0.35, 0); g.add(f); }
    const stalk = lathe([[0.014, 0], [0.012, 0.12], [0, 0.12]], red, 10); at(stalk, sx * 0.1, 0.3, 0.26); g.add(stalk);
    g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), plain(0x050505, { roughness: 0.05, clearcoat: 1 })), sx * 0.1, 0.43, 0.26));
  }
  const brass = await mat('brass', { repeat: 0.5, rough: 0.8 });
  const shaft = lathe([[0.016, 0], [0.016, 0.2], [0, 0.2]], brass, 12); at(shaft, 0, 0.24, -0.3, -Math.PI / 2); g.add(shaft);
  const bow = new THREE.Shape(); for (let i = 0; i <= 48; i++) { const a = (i / 48) * Math.PI * 2; const r = 0.06 + 0.05 * Math.cos(2 * a) ** 2; const x = Math.cos(a) * r * 1.5, y = Math.sin(a) * r * 0.8; if (i) bow.lineTo(x, y); else bow.moveTo(x, y); }
  const kb = extrude(bow, brass, 0.016, 0.01, 2); at(kb, 0, 0.24, -0.5); g.add(kb);
  return g;
}
/** Grandpa Wake's pickled eggs: a glass jar in brine with a brass lid and a printed label */
async function eggJar(): Promise<THREE.Object3D> {
  const glass = plain(0xf2f4e4, { roughness: 0.04, transmission: 0.96, thickness: 0.25, ior: 1.5, attenuationColor: new THREE.Color(0xd8c070), attenuationDistance: 1.4, clearcoat: 1, clearcoatRoughness: 0.03 });
  const jar = lathe([[0, 0], [0.3, 0], [0.335, 0.03], [0.345, 0.1], [0.345, 0.58], [0.32, 0.66], [0.26, 0.71], [0.255, 0.79], [0, 0.79]], glass, 48);
  const egg = plain(0xf0e0b0, { roughness: 0.55, sheen: 0.3 }); const g = G(jar);
  const eg = (x: number, y: number, z: number, r: number) => { const e = lathe([[0, 0], [0.07, 0.015], [0.1, 0.07], [0.095, 0.14], [0.06, 0.2], [0, 0.215]], egg, 24); at(e, x, y, z, r, 0, r * 0.7); g.add(e); };
  [[-0.14, 0.02, -0.08, 0.3], [0.12, 0.02, -0.1, -0.4], [0.0, 0.02, 0.14, 1.2], [-0.12, 0.22, 0.08, -0.9], [0.13, 0.21, 0.07, 0.6], [0.0, 0.25, -0.13, 1.4], [0.02, 0.42, 0.02, 0.2]].forEach(([x, y, z, r]) => eg(x, y, z, r));
  const lid = lathe([[0, 0.78], [0.272, 0.78], [0.28, 0.8], [0.28, 0.88], [0.265, 0.9], [0, 0.9]], await mat('brass', { repeat: 0.8, rough: 0.9 }), 48); g.add(lid);
  const lab = new THREE.Mesh(new THREE.CylinderGeometry(0.348, 0.348, 0.24, 40, 1, true, -1.0, 2.0), new THREE.MeshStandardMaterial({ map: await labelTex('crown', '#c9ae7e'), roughness: 0.9 })); lab.position.y = 0.34; g.add(lab);
  return g;
}
/** a broad, curved cutlass: bevelled blade with a clipped point, brass cup guard and knuckle bow, wire-wrapped grip */
async function cutlass(rusty = false): Promise<THREE.Object3D> {
  const steel = rusty ? await mat('rust', { repeat: 1.2, rough: 1 }) : await mat('iron', { repeat: 0.8, rough: 0.45, color: 0xf0f2f6 });
  const brass = await mat('brass', { repeat: 0.6, rough: rusty ? 1 : 0.8, color: rusty ? 0x9a8058 : 0xffffff });
  const L = 1.25; const bl = new THREE.Shape();
  bl.moveTo(0, 0.055); bl.quadraticCurveTo(L * 0.55, 0.085, L * 0.86, 0.16); bl.quadraticCurveTo(L * 0.95, 0.18, L, 0.15);
  bl.quadraticCurveTo(L * 0.9, -0.01, L * 0.6, -0.07); bl.quadraticCurveTo(L * 0.3, -0.095, 0, -0.06); bl.closePath();
  const blade = extrude(bl, steel, 0.004, 0.011, 3);
  const grip = lathe([[0.03, 0], [0.036, 0.05], [0.038, 0.13], [0.034, 0.21], [0.03, 0.25]], await mat('leather', { tint: 0x5a3420, repeat: 1.5 }), 24); at(grip, -0.02, 0, 0, 0, 0, Math.PI / 2);
  const wire: THREE.Vector3[] = []; for (let i = 0; i <= 160; i++) { const t = i / 160, a = t * Math.PI * 2 * 10; const r = 0.037 + 0.004 * Math.sin(t * Math.PI); wire.push(new THREE.Vector3(-0.03 - t * 0.23, Math.cos(a) * r, Math.sin(a) * r)); }
  const wrap = tube(wire, 0.0045, brass, false, 320);
  const pommel = lathe([[0, 0], [0.04, 0.0], [0.05, 0.03], [0.035, 0.065], [0, 0.072]], brass, 24); at(pommel, -0.27, 0, 0, 0, 0, Math.PI / 2);
  const cup = lathe([[0, 0], [0.12, 0.0], [0.15, 0.02], [0.155, 0.035], [0.13, 0.03], [0, 0.012]], brass, 40); cup.scale.set(1, 1, 0.72); at(cup, -0.015, -0.02, 0, 0, 0, -Math.PI / 2);
  const bow = tube([new THREE.Vector3(-0.02, -0.13, 0), new THREE.Vector3(-0.1, -0.16, 0), new THREE.Vector3(-0.21, -0.13, 0), new THREE.Vector3(-0.27, -0.05, 0)], 0.013, brass, false, 32);
  return G(blade, grip, wrap, pommel, cup, bow);
}
/** a gunpowder keg: the wine barrel with a painted skull and a spill of black powder */
async function powderKeg(): Promise<THREE.Object3D> {
  const b = await ph('wine_barrel_01'); if (!b) return null as unknown as THREE.Object3D; const bb = new THREE.Box3().setFromObject(b);
  const R = (bb.max.x - bb.min.x) / 2; const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const g2 = cv.getContext('2d')!;
  try { const svg = await (await fetch(uiURL('ui/glyph/skull.svg'))).text(); const im = await loadImg('data:image/svg+xml;base64,' + btoa(svg.replace(/fill="#000"/g, 'fill="#16100c"'))); g2.globalAlpha = 0.88; g2.drawImage(im, 28, 28, 200, 200); } catch { /* no decal */ }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const decal = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.004, R * 1.004, 0.42, 32, 1, true, -0.55, 1.1), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  decal.position.y = (bb.max.y + bb.min.y) / 2;
  return G(b, decal);
}


// ------------------------------------------------------------------ UI hardware (photographed top-down)
const TOP: ShotOpts = { yaw: 0, pitch: 1.36, fill: 0.92, shadow: 0.5, ao: 0.4, rim: 0.2 };
const domeProf = (r: number, h: number, edge: number, n = 28): [number, number][] => { const o: [number, number][] = [[0, 0], [r, 0], [r, edge]]; for (let i = 1; i <= n; i++) { const a = (i / n) * Math.PI / 2; o.push([r * Math.cos(a), edge + h * Math.sin(a)]); } return o; };
async function screw(material = 'brass'): Promise<THREE.Object3D> {
  return G(slotHead(await mat(material, { repeat: 1, rough: 0.95 })));
}
async function bracket(): Promise<THREE.Object3D> {
  // an L corner bracket: corner at the top left of the shot, arms running right and down (CSS mirrors it for other corners)
  const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(1, 0); s.quadraticCurveTo(1.06, -0.12, 0.96, -0.2); s.lineTo(0.3, -0.24); s.quadraticCurveTo(0.24, -0.26, 0.24, -0.3); s.lineTo(0.2, -0.96); s.quadraticCurveTo(0.12, -1.06, 0, -1); s.closePath();
  const m = await mat('brass', { repeat: 0.8 }); const e = extrude(s, m, 0.06, 0.03, 3); e.rotation.x = -Math.PI / 2;
  const sc = await screw(); at(sc, 0.13, 0.07, 0.13, 0, 0, 0, 0.16);
  return G(e, sc);
}
async function buckle(): Promise<THREE.Object3D> {
  const s = rrect(1, 0.86, 0.2); s.holes.push(rrect(0.66, 0.54, 0.1) as unknown as THREE.Path);
  const m = await mat('brass', { repeat: 0.7 }); const e = extrude(s, m, 0.09, 0.04, 3); e.rotation.x = -Math.PI / 2;
  const prong = lathe([[0.03, 0], [0.03, 0.62], [0, 0.66]], await mat('iron', { repeat: 0.5 }), 12); prong.rotation.z = -Math.PI / 2; prong.position.set(-0.3, 0.1, 0);
  return G(e, prong);
}
async function seal(): Promise<THREE.Object3D> {
  const wax = plain(0x3c0604, { roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.45 });
  const blob = lathe([[0, 0], [0.56, 0], [0.6, 0.03], [0.58, 0.09], [0.5, 0.13], [0.44, 0.135], [0.42, 0.11], [0, 0.11]], wax, 96);
  const bp = blob.geometry.getAttribute('position');                     // a poured, uneven edge
  for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), z = bp.getZ(i), r = Math.hypot(x, z); if (r < 0.41) continue; const a = Math.atan2(z, x); const k = 1 + 0.05 * Math.sin(3 * a + 0.4) + 0.035 * Math.sin(7 * a + 2.1) + 0.02 * Math.sin(13 * a); bp.setXYZ(i, x * k, bp.getY(i), z * k); }
  blob.geometry.computeVertexNormals();
  const r = await relief('crown', { depth: 0.04, bevel: 0.012, size: 0.6 }); r.traverse((n) => { if ((n as THREE.Mesh).isMesh) (n as THREE.Mesh).material = wax; }); at(r, 0, 0.12, 0, -Math.PI / 2);
  return G(blob, r);
}
async function medal(): Promise<THREE.Object3D> {
  const m = await mat('brass', { repeat: 0.6 }); const ring = lathe([[0.36, 0], [0.5, 0], [0.52, 0.05], [0.48, 0.12], [0.4, 0.12], [0.36, 0.08]], m, 64);
  const well = lathe([[0, 0], [0.37, 0], [0.37, 0.05], [0, 0.05]], await mat('leather', { tint: 0x3a2a20, repeat: 0.5 }), 48);
  return G(ring, well);
}
async function knob(): Promise<THREE.Object3D> {
  const w = await mat('darkwood', { repeat: 0.5 }); const b = await mat('brass', { repeat: 0.5 });
  const k = lathe([[0, 0], [0.14, 0], [0.18, 0.08], [0.16, 0.16], [0.22, 0.24], [0.24, 0.34], [0.2, 0.44], [0.12, 0.5], [0, 0.52]], w, 32);
  const ferrule = lathe([[0.15, -0.04], [0.19, -0.04], [0.19, 0.06], [0.15, 0.06]], b, 32);
  return G(k, ferrule);
}
async function rivet(): Promise<THREE.Object3D> { return G(planarUV(lathe(domeProf(0.5, 0.26, 0.05), await mat('brass', { repeat: 1, rough: 0.95 }), 96), 0.45)); }
async function nail(): Promise<THREE.Object3D> { return G(planarUV(lathe(domeProf(0.5, 0.14, 0.05), await mat('iron', { repeat: 1, rough: 0.9 }), 96), 0.5)); }

// ------------------------------------------------------------------ input prompts: real pad buttons and a mouse
// (moulded plastic, printed markings; photographed like the icons into public/icons/prompt)
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const PROMPT_FONT = (px: number) => `900 ${px}px Inter, 'DejaVu Sans', Arial, sans-serif`;
function decal(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, flipY: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; draw(g);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = flipY; return t;
}
const moulded = (color: number, map: THREE.Texture | null = null, o: Partial<THREE.MeshPhysicalMaterialParameters> = {}) =>
  new THREE.MeshPhysicalMaterial({ color: map ? 0xffffff : color, map, roughness: 0.34, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.16, ...o });
const PAD = 0x1e1f25, PRINT = '#f3efe6';
function label(g: CanvasRenderingContext2D, t: string, x: number, y: number, px: number, col = PRINT) {
  g.fillStyle = col; g.font = PROMPT_FONT(px); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y);
}
/** a round face button: a lathed dome in its dark collar, the marking printed over the cap (planar, seen from above) */
function faceButton(base: number, mark: (g: CanvasRenderingContext2D, S: number) => void, r = 0.5, collar = true): THREE.Object3D {
  const S = 256; const tex = decal(S, S, (g) => { g.fillStyle = hex(base); g.fillRect(0, 0, S, S); const rg = g.createRadialGradient(S * 0.4, S * 0.38, 0, S / 2, S / 2, S * 0.5); rg.addColorStop(0, 'rgba(255,255,255,.12)'); rg.addColorStop(1, 'rgba(0,0,0,.18)'); g.fillStyle = rg; g.fillRect(0, 0, S, S); mark(g, S); }, false);
  const prof: [number, number][] = [[0, 0], [r, 0], [r, 0.11]]; for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI / 2; prof.push([r * (0.985 - 0.02 * Math.sin(a)) * Math.cos(a), 0.13 + 0.13 * Math.sin(a)]); }
  const cap = planarUV(lathe(prof, moulded(base, tex), 72), 1 / (2 * r));
  if (!collar) return G(cap);
  const ring = lathe([[r * 0.97, -0.02], [r * 1.18, -0.02], [r * 1.2, 0.03], [r * 1.12, 0.07], [r * 1.02, 0.06]], moulded(0x0b0b0e, null, { roughness: 0.55, clearcoat: 0.2 }), 72);
  return G(ring, cap);
}
const letterMark = (t: string) => (g: CanvasRenderingContext2D, S: number) => label(g, t, S / 2, S / 2 + S * 0.035, S * 0.56);
function psMark(sym: string, col: string) {
  return (g: CanvasRenderingContext2D, S: number) => {
    g.strokeStyle = col; g.lineWidth = S * 0.075; g.lineCap = 'round'; g.lineJoin = 'round'; const c = S / 2, k = S * 0.2; g.beginPath();
    if (sym === 'cross') { g.moveTo(c - k, c - k); g.lineTo(c + k, c + k); g.moveTo(c + k, c - k); g.lineTo(c - k, c + k); }
    else if (sym === 'circle') g.arc(c, c, k * 1.05, 0, Math.PI * 2);
    else if (sym === 'square') g.rect(c - k * 0.9, c - k * 0.9, k * 1.8, k * 1.8);
    else { g.moveTo(c, c - k * 1.05); g.lineTo(c + k * 1.1, c + k * 0.8); g.lineTo(c - k * 1.1, c + k * 0.8); g.closePath(); }
    g.stroke();
  };
}
/** an extruded plastic part (bumper, trigger, d-pad, mouse) with its markings printed on the front cap */
function plate(shape: THREE.Shape, depth: number, bevel: number, base: number, mark: (g: CanvasRenderingContext2D, W: number, H: number) => void, o: Partial<THREE.MeshPhysicalMaterialParameters> = {}): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.85, bevelSegments: 5, curveSegments: 24 });
  geo.translate(0, 0, -depth / 2); geo.computeBoundingBox(); const b = geo.boundingBox!; const w = b.max.x - b.min.x, hh = b.max.y - b.min.y;
  const W = 512, H = Math.max(64, Math.round((512 * hh) / w));
  const tex = decal(W, H, (g) => { g.fillStyle = hex(base); g.fillRect(0, 0, W, H); mark(g, W, H); }, true);
  tex.repeat.set(1 / w, 1 / hh); tex.offset.set(-b.min.x / w, -b.min.y / hh);
  return new THREE.Mesh(geo, [moulded(base, tex, o), moulded(base, null, o)]);
}
function bumper(t: string, left: boolean) {
  const s = new THREE.Shape(), w = 1.3, h = 0.46, R = 0.21, r = 0.08, x0 = -w / 2, y0 = -h / 2;
  const ro = (outer: boolean) => (outer ? R : r);
  s.moveTo(x0 + ro(left), y0); s.lineTo(x0 + w - ro(!left), y0); s.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + ro(!left)); s.lineTo(x0 + w, y0 + h - ro(!left)); s.quadraticCurveTo(x0 + w, y0 + h, x0 + w - ro(!left), y0 + h);
  s.lineTo(x0 + ro(left), y0 + h); s.quadraticCurveTo(x0, y0 + h, x0, y0 + h - ro(left)); s.lineTo(x0, y0 + ro(left)); s.quadraticCurveTo(x0, y0, x0 + ro(left), y0);
  return G(plate(s, 0.2, 0.07, PAD, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(255,255,255,.14)'); gr.addColorStop(0.45, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,.25)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    label(g, t, W / 2, H / 2 + H * 0.04, H * 0.46);
  }));
}
function trigger(t: string, left: boolean) {
  const s = new THREE.Shape(), w = 0.86; s.moveTo(-w / 2, -0.5); s.lineTo(w / 2, -0.5); s.lineTo(w / 2, 0.12);
  if (left) { s.quadraticCurveTo(w / 2, 0.56, 0.02, 0.56); s.quadraticCurveTo(-w / 2, 0.56, -w / 2, 0.3); }
  else { s.quadraticCurveTo(w / 2, 0.56, 0.12, 0.56); s.quadraticCurveTo(-w / 2, 0.56, -w / 2, 0.12); s.lineTo(-w / 2, 0.12); }
  s.lineTo(-w / 2, -0.5);
  return G(plate(s, 0.3, 0.08, PAD, (g, W, H) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(255,255,255,.1)'); gr.addColorStop(1, 'rgba(0,0,0,.2)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); label(g, t, W / 2, H * 0.6, W * 0.34); }));
}
function stick(t: string) {
  const S = 256, tex = decal(S, S, (g) => {
    g.fillStyle = '#26272c'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; g.strokeStyle = i % 2 ? 'rgba(0,0,0,.45)' : 'rgba(255,255,255,.07)'; g.lineWidth = 3; g.beginPath(); g.moveTo(S / 2 + Math.cos(a) * S * 0.36, S / 2 + Math.sin(a) * S * 0.36); g.lineTo(S / 2 + Math.cos(a) * S * 0.49, S / 2 + Math.sin(a) * S * 0.49); g.stroke(); }
    label(g, t, S / 2, S / 2 + S * 0.03, S * 0.4, '#e8e2d6');
  }, false);
  const cap = planarUV(lathe([[0, 0.17], [0.2, 0.18], [0.34, 0.22], [0.45, 0.27], [0.5, 0.25], [0.52, 0.18], [0.5, 0.1], [0.3, 0.05], [0.18, 0], [0, 0]], moulded(0x26272c, tex, { roughness: 0.78, clearcoat: 0.05 }), 72), 1);
  const well = lathe([[0.4, -0.04], [0.62, -0.04], [0.64, 0.02], [0.56, 0.05], [0.45, 0.03]], moulded(0x0b0b0e, null, { roughness: 0.55, clearcoat: 0.2 }), 72);
  return G(well, cap);
}
function dpad(lit: string) {
  const s = new THREE.Shape(), a = 0.2, L = 0.62, r = 0.07;
  s.moveTo(-a, L - r); s.quadraticCurveTo(-a, L, -a + r, L); s.lineTo(a - r, L); s.quadraticCurveTo(a, L, a, L - r); s.lineTo(a, a); s.lineTo(L - r, a); s.quadraticCurveTo(L, a, L, a - r); s.lineTo(L, -a + r); s.quadraticCurveTo(L, -a, L - r, -a);
  s.lineTo(a, -a); s.lineTo(a, -L + r); s.quadraticCurveTo(a, -L, a - r, -L); s.lineTo(-a + r, -L); s.quadraticCurveTo(-a, -L, -a, -L + r); s.lineTo(-a, -a); s.lineTo(-L + r, -a); s.quadraticCurveTo(-L, -a, -L, -a + r);
  s.lineTo(-L, a - r); s.quadraticCurveTo(-L, a, -L + r, a); s.lineTo(-a, a); s.lineTo(-a, L - r);
  return G(plate(s, 0.16, 0.06, PAD, (g, W, H) => {
    const arms: Record<string, [number, number]> = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
    for (const [k, [dx, dy]] of Object.entries(arms)) {
      const cx = W / 2 + dx * W * 0.36, cy = H / 2 + dy * H * 0.36, on = k === lit, sz = W * 0.07;
      if (on) { const rg = g.createRadialGradient(cx, cy, 0, cx, cy, W * 0.2); rg.addColorStop(0, 'rgba(255,196,80,.55)'); rg.addColorStop(1, 'rgba(255,170,60,0)'); g.fillStyle = rg; g.fillRect(0, 0, W, H); }
      g.fillStyle = on ? '#ffc94a' : 'rgba(240,236,226,.55)'; g.beginPath();
      g.moveTo(cx + dx * sz, cy + dy * sz); g.lineTo(cx - dy * sz - dx * sz * 0.6, cy + dx * sz - dy * sz * 0.6); g.lineTo(cx + dy * sz - dx * sz * 0.6, cy - dx * sz - dy * sz * 0.6); g.closePath(); g.fill();
    }
  }));
}
function mouse(btn: 'l' | 'r' | 'm' | '') {
  const s = new THREE.Shape(), w = 0.62, L = 1.0;   // an egg seen from above: narrow at the buttons
  s.moveTo(0, -L / 2); s.bezierCurveTo(w * 0.62, -L / 2, w * 0.56, L * 0.18, w * 0.44, L * 0.36); s.bezierCurveTo(w * 0.36, L * 0.5, w * 0.12, L * 0.52, 0, L * 0.52);
  s.bezierCurveTo(-w * 0.12, L * 0.52, -w * 0.36, L * 0.5, -w * 0.44, L * 0.36); s.bezierCurveTo(-w * 0.56, L * 0.18, -w * 0.62, -L / 2, 0, -L / 2);
  const body = plate(s, 0.08, 0.15, 0xcdbf9f, (g, W, H) => {
    const top = H * 0.06, split = H * 0.44, gold = '#f0a21c';
    const shade = g.createLinearGradient(0, 0, W, H); shade.addColorStop(0, 'rgba(255,255,255,.18)'); shade.addColorStop(1, 'rgba(60,40,20,.25)'); g.fillStyle = shade; g.fillRect(0, 0, W, H);
    if (btn === 'l' || btn === 'r') { g.fillStyle = gold; g.fillRect(btn === 'l' ? 0 : W / 2, 0, W / 2, split); }
    g.strokeStyle = 'rgba(40,28,16,.75)'; g.lineWidth = W * 0.012; g.beginPath(); g.moveTo(W / 2, top); g.lineTo(W / 2, split); g.moveTo(W * 0.06, split); g.quadraticCurveTo(W / 2, split + H * 0.05, W * 0.94, split); g.stroke();
    g.fillStyle = '#18120c'; g.fillRect(W / 2 - W * 0.05, H * 0.15, W * 0.1, H * 0.17);
  }, { roughness: 0.42, clearcoat: 0.45 });
  body.rotation.x = -Math.PI / 2;
  const wheel = lathe([[0, -0.026], [0.062, -0.026], [0.074, -0.017], [0.079, 0], [0.074, 0.017], [0.062, 0.026], [0, 0.026]], moulded(btn === 'm' ? 0xe6a93a : 0x2a2420, null, { roughness: 0.6, clearcoat: 0.1 }), 32);
  wheel.rotation.z = Math.PI / 2; wheel.position.set(0, 0.17, -0.27);
  return G(body, wheel);
}
const XB: Record<string, number> = { a: 0x3c9a32, b: 0xc8322a, x: 0x2a62c8, y: 0xd8a41c };
const PSC: Record<string, string> = { cross: '#86b2f2', circle: '#ee7070', square: '#e690d4', triangle: '#4ecaa8' };
const smallMark = (k: string) => (g: CanvasRenderingContext2D, S: number) => {
  g.strokeStyle = PRINT; g.fillStyle = PRINT; g.lineWidth = S * 0.05; const c = S / 2, k2 = S * 0.16;
  if (k === 'view') { g.strokeRect(c - k2, c - k2 * 0.8, k2 * 1.3, k2 * 1.1); g.strokeRect(c - k2 * 0.4, c - k2 * 0.3, k2 * 1.3, k2 * 1.1); }
  else if (k === 'share') { g.beginPath(); g.moveTo(c, c + k2); g.lineTo(c, c - k2); g.moveTo(c - k2 * 0.6, c - k2 * 0.4); g.lineTo(c, c - k2); g.lineTo(c + k2 * 0.6, c - k2 * 0.4); g.stroke(); }
  else for (let i = -1; i <= 1; i++) g.fillRect(c - k2, c + i * k2 * 0.7 - S * 0.025, k2 * 2, S * 0.05);
};
/** keyboard prompts are old typewriter keys: a glossy black glass top printed with a cream legend, in a brass rim.
 *  Up to 3 characters: a round key; longer labels: a stadium key (2:1). */
const KEY_FACE = 0x15120f, LEGEND = '#efe4c8';
function legend(g: CanvasRenderingContext2D, t: string, W: number, H: number) {
  const arrows: Record<string, number> = { '↑': 0, '→': 1, '↓': 2, '←': 3 };
  if (t in arrows) {                                              // a printed arrow (not every font has the glyph)
    g.save(); g.translate(W / 2, H / 2); g.rotate((arrows[t] * Math.PI) / 2); g.fillStyle = LEGEND; const k = H * 0.2;
    g.beginPath(); g.moveTo(0, -k * 1.25); g.lineTo(k * 0.95, -k * 0.1); g.lineTo(k * 0.34, -k * 0.1); g.lineTo(k * 0.34, k * 1.15); g.lineTo(-k * 0.34, k * 1.15); g.lineTo(-k * 0.34, -k * 0.1); g.lineTo(-k * 0.95, -k * 0.1); g.closePath(); g.fill(); g.restore(); return;
  }
  const n = [...t].length, px = n === 1 ? H * 0.5 : n === 2 ? H * 0.4 : n === 3 ? H * 0.3 : Math.min(H * 0.36, (W * 0.74) / (n * 0.62));
  g.fillStyle = LEGEND; g.font = `800 ${px}px Inter, 'DejaVu Sans', Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, W / 2, H / 2 + px * 0.05);
}
function keyFaceTex(t: string, W: number, H: number, flipY: boolean) {
  return decal(W, H, (g) => {
    g.fillStyle = hex(KEY_FACE); g.fillRect(0, 0, W, H);
    const rg = g.createRadialGradient(W * 0.4, H * 0.3, 0, W / 2, H / 2, Math.max(W, H) * 0.55); rg.addColorStop(0, 'rgba(255,240,220,.1)'); rg.addColorStop(1, 'rgba(0,0,0,.25)'); g.fillStyle = rg; g.fillRect(0, 0, W, H);
    if (t) legend(g, t, W, H);
  }, flipY);
}
const glassTop = (map: THREE.Texture) => moulded(KEY_FACE, map, { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.04, ior: 1.5 });
async function typeKey(t: string): Promise<THREE.Object3D> {
  const brass = await mat('brass', { repeat: 1, rough: 0.5 });
  const wide = [...t].length > 3;
  if (!wide) {
    const r = 0.44;
    const face = planarUV(lathe([[0, 0], [r, 0], [r, 0.08], [r * 0.97, 0.105], [r * 0.82, 0.13], [r * 0.5, 0.142], [0, 0.146]], glassTop(keyFaceTex(t, 256, 256, false)), 72), 1 / (2 * r));
    const rim = planarUV(lathe([[r * 0.97, 0.02], [0.5, 0.02], [0.515, 0.06], [0.505, 0.12], [0.48, 0.155], [0.455, 0.15], [0.44, 0.12]], brass, 72), 0.8);
    const stem = lathe([[0.36, -0.2], [0.47, -0.2], [0.49, -0.16], [0.49, 0.02], [0.36, 0.02]], moulded(0x0e0c0a, null, { roughness: 0.6, clearcoat: 0.1 }), 48);
    return G(stem, face, rim);
  }
  // the stadium key: a domed glass face (extruded, heavily bevelled) inside an extruded brass ring
  const W = 1.9, Hh = 0.9, stad = (w: number, h: number) => rrect(w, h, h / 2 - 0.001);
  const faceShape = stad(W - 0.16, Hh - 0.16);
  const fg = new THREE.ExtrudeGeometry(faceShape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 6, curveSegments: 32 });
  fg.computeBoundingBox(); const b = fg.boundingBox!; const fw = b.max.x - b.min.x, fh = b.max.y - b.min.y;
  const tex = keyFaceTex(t, 512, Math.round((512 * fh) / fw), true); tex.repeat.set(1 / fw, 1 / fh); tex.offset.set(-b.min.x / fw, -b.min.y / fh);
  const gm = glassTop(tex); const face = new THREE.Mesh(fg, [gm, moulded(KEY_FACE, null, { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.04 })]);
  const ring = stad(W + 0.1, Hh + 0.1); ring.holes.push(stad(W - 0.1, Hh - 0.1) as unknown as THREE.Path);
  const rg = new THREE.ExtrudeGeometry(ring, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 4, curveSegments: 32 });
  const rim = new THREE.Mesh(rg, brass); rim.position.z = 0.0;
  const sk = new THREE.ExtrudeGeometry(stad(W, Hh), { depth: 0.2, bevelEnabled: false, curveSegments: 32 }); sk.translate(0, 0, -0.2);
  const skirt = new THREE.Mesh(sk, moulded(0x0e0c0a, null, { roughness: 0.6, clearcoat: 0.1 }));
  const g = G(skirt, face, rim); face.position.z = 0.02; g.rotation.x = -Math.PI / 2;
  return G(g);
}
/** key labels (as input.ts / glyph.ts name them) -> still ids */
export const KEY_IDS: Record<string, string> = {
  ...Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'].map((c) => [c, c.toLowerCase()])),
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, `f${i + 1}`])),
  Esc: 'esc', Tab: 'tab', Shift: 'shift', Ctrl: 'ctrl', Alt: 'alt', Space: 'space', Enter: 'enter', Bksp: 'bksp', Caps: 'caps', PgUp: 'pgup', PgDn: 'pgdn',
  '↑': 'up', '↓': 'down', '←': 'left', '→': 'right', '+': 'plus', '-': 'minus', '`': 'grave', '[': 'lbracket', ']': 'rbracket', ';': 'semicolon', "'": 'quote', ',': 'comma', '.': 'period', '/': 'slash', '\\': 'backslash',
};
const PP: ShotOpts = { yaw: 0, pitch: 0.78, fill: 0.93, shadow: 0.4, ao: 0.35, rim: 0.4 };
const PF: ShotOpts = { yaw: 0, pitch: 0.36, fill: 0.95, shadow: 0.4, ao: 0.35, rim: 0.4 };
const PK: ShotOpts = { yaw: 0, pitch: 0.82, fill: 0.95, shadow: 0.42, ao: 0.4, rim: 0.35 };
const P = (build: () => Promise<THREE.Object3D | null> | THREE.Object3D, pose: ShotOpts, aspect = 1): IconDef => ({ kind: 'prompt', build: async () => build(), pose, aspect });
export const PROMPT_DEFS: Record<string, IconDef> = {
  ...Object.fromEntries(Object.entries(XB).map(([k, c]) => ['xbox-' + k, P(() => faceButton(c, letterMark(k.toUpperCase())), PP)])),
  ...Object.fromEntries(Object.entries(PSC).map(([k, c]) => ['ps-' + k, P(() => faceButton(PAD, psMark(k, c)), PP)])),
  'xbox-lb': P(() => bumper('LB', true), PF, 2), 'xbox-rb': P(() => bumper('RB', false), PF, 2), 'ps-l1': P(() => bumper('L1', true), PF, 2), 'ps-r1': P(() => bumper('R1', false), PF, 2),
  'xbox-lt': P(() => trigger('LT', true), PF), 'xbox-rt': P(() => trigger('RT', false), PF), 'ps-l2': P(() => trigger('L2', true), PF), 'ps-r2': P(() => trigger('R2', false), PF),
  'xbox-ls': P(() => stick('L'), PP), 'xbox-rs': P(() => stick('R'), PP), 'ps-l3': P(() => stick('L3'), PP), 'ps-r3': P(() => stick('R3'), PP),
  'xbox-view': P(() => faceButton(PAD, smallMark('view'), 0.4), PP), 'xbox-menu': P(() => faceButton(PAD, smallMark('menu'), 0.4), PP),
  'ps-share': P(() => faceButton(PAD, smallMark('share'), 0.4), PP), 'ps-options': P(() => faceButton(PAD, smallMark('menu'), 0.4), PP),
  'dpad-u': P(() => dpad('u'), PP), 'dpad-d': P(() => dpad('d'), PP), 'dpad-l': P(() => dpad('l'), PP), 'dpad-r': P(() => dpad('r'), PP), dpad: P(() => dpad(''), PP),
  'mouse-l': P(() => mouse('l'), { ...PP, pitch: 0.9 }), 'mouse-r': P(() => mouse('r'), { ...PP, pitch: 0.9 }), 'mouse-m': P(() => mouse('m'), { ...PP, pitch: 0.9 }), mouse: P(() => mouse(''), { ...PP, pitch: 0.9 }),
  ...Object.fromEntries(Object.entries(KEY_IDS).map(([lab, id]) => ['key-' + id, P(() => typeKey(lab), PK, [...lab].length > 3 ? 2 : 1)])),
  'key-blank': P(() => typeKey(''), PK), 'key-blank-w': P(() => typeKey('    '), PK, 2),
};

// ------------------------------------------------------------------ the porthole: a crew token's brass bezel (two rings, the HP channel open between)
async function porthole(): Promise<THREE.Object3D> {
  const m = await mat('brass', { repeat: 2, rough: 0.74, color: 0xc49c62 });
  // outer band 0.437-0.507 (flat, a raised outer lip, bolted), inner bezel 0.332-0.39 (frames the portrait);
  // the HP channel between them stays open
  const outer = planarUV(lathe([[0.437, 0], [0.505, 0], [0.509, 0.022], [0.505, 0.052], [0.494, 0.062], [0.482, 0.056], [0.462, 0.054], [0.447, 0.05], [0.439, 0.036], [0.437, 0.016]], m, 120), 0.9);
  const inner = planarUV(lathe([[0.332, 0], [0.388, 0], [0.391, 0.026], [0.384, 0.052], [0.368, 0.06], [0.346, 0.056], [0.335, 0.04]], m, 120), 0.9);
  const g = G(outer, inner);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; const b = planarUV(lathe(domeProf(0.016, 0.012, 0.003, 10), m, 20), 4); at(b, Math.cos(a) * 0.4705, 0.054, Math.sin(a) * 0.4705); g.add(b); }
  return g;
}

// ------------------------------------------------------------------ the catalogue
export type IconKind = 'item' | 'glyph' | 'hw' | 'prompt';
export interface IconDef { kind: IconKind; build: () => Promise<THREE.Object3D | null>; pose?: ShotOpts; /** still width / height (default 1) */ aspect?: number; /** still sizes (device px) when not the family's */ sizes?: number[] }
const I = (build: () => Promise<THREE.Object3D | null>, pose?: ShotOpts): IconDef => ({ kind: 'item', build, pose });
const gild = (o: THREE.Object3D | null) => (o ? retint(o, (m) => { m.color = new THREE.Color(0xd09a3c); m.metalness = 1; m.roughness = 0.3; m.map = null; }) : null);
const rust = (o: THREE.Object3D | null) => (o ? retint(o, (m) => { m.color.multiply(new THREE.Color(0xb07a58)); m.roughness = Math.min(1, m.roughness + 0.3); m.metalness *= 0.5; }) : null);
export const ITEM_DEFS: Record<string, IconDef> = {
  chest: I(() => ph('treasure_chest'), { yaw: 0.55 }),
  grog: I(() => bottle({ glass: 0x5a3210, label: 'anchor', liquid: 0x5a2806, tall: 1.12 }), { yaw: 0.5 }),
  powder: I(powderKeg, { yaw: 0.25, pitch: 0.3 }),
  cannon: I(() => ph('cannon_01'), { yaw: 1.0, pitch: 0.36 }),
  compass: I(() => ph('seadogs_compass'), { yaw: 0.3, pitch: 0.75 }),
  oil: I(() => ph('oil_tin'), { yaw: 0.6 }),
  cutlass: I(() => cutlass(true), { yaw: 0.3, pitch: 0.2, roll: 0.72 }),
  cutlass2: I(() => cutlass(false), { yaw: 0.3, pitch: 0.2, roll: 0.72 }),
  bait: I(() => ph('can_rusted'), { yaw: 0.5 }),
  spice: I(async () => { const p = await ph('brass_pot_01'); const s = lathe([[0, 0], [0.42, 0], [0.3, 0.12], [0.12, 0.2], [0, 0.22]], new THREE.MeshStandardMaterial({ color: 0xc8561c, roughness: 0.95, normalMap: (await mat('canvas', { repeat: 5 })).normalMap, normalScale: new THREE.Vector2(2.5, 2.5) }), 32); const b = p ? new THREE.Box3().setFromObject(p) : null; s.position.y = b ? b.max.y - 0.08 : 0.6; return G(p, s); }, { yaw: 0.4 }),
  coffee: I(async () => { const b = await ph('wooden_bowl_01'); const g = G(b); const bean = plain(0x3a1c0c, { roughness: 0.35, clearcoat: 0.5 }); const geo = new THREE.SphereGeometry(0.06, 12, 8); geo.scale(1, 0.6, 0.75); const bb = b ? new THREE.Box3().setFromObject(b) : new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 0.3, 0.5)); for (let i = 0; i < 60; i++) { const a = i * 2.39, r = Math.sqrt(i / 60) * 0.36; g.add(at(new THREE.Mesh(geo, bean), Math.cos(a) * r, bb.max.y - 0.04 + (0.36 - r) * 0.25, Math.sin(a) * r, a, i, a * 2)); } return g; }, { yaw: 0.3, pitch: 0.6 }),
  idol: I(async () => gild(await ph('marble_bust_01')), { yaw: 0.45 }),
  food: I(async () => { const b = await ph('wicker_basket_01'); const bb = b ? new THREE.Box3().setFromObject(b) : null; const a1 = await ph('food_apple_01', 0.28), a2 = await ph('lemon', 0.26), a3 = await ph('food_apple_01', 0.28); const y = bb ? bb.max.y - 0.16 : 0.5; return G(b, a1 && at(a1, -0.12, y, 0.05), a2 && at(a2, 0.14, y, -0.02, 0, 1, 0.3), a3 && at(a3, 0.02, y + 0.02, 0.18, 0, 2)); }, { yaw: 0.4, pitch: 0.55 }),
  fruit: I(() => ph('food_pomegranate_01'), { yaw: 0.8 }),
  feast: I(async () => { const p = await ph('carved_wooden_plate'); const c = await ph('croissant', 0.42), bn = await ph('hamburger_buns', 0.5), ap = await ph('food_apple_01', 0.24); return G(p, c && at(c, -0.12, 0.04, 0.1, 0, 0.6), bn && at(bn, 0.18, 0.04, -0.1), ap && at(ap, 0.05, 0.04, 0.26)); }, { yaw: 0.3, pitch: 0.65 }),
  pearl: I(async () => { const s = await ph('lambis_shell'); const pm = plain(0xf4ece4, { roughness: 0.12, iridescence: 1, iridescenceIOR: 1.6, clearcoat: 1 }); const g = G(s); [[0.2, 0.08, 0.32, 0.08], [0.34, 0.07, 0.2, 0.07], [0.08, 0.06, 0.4, 0.06]].forEach(([x, y, z, r]) => g.add(at(new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), pm), x, y, z))); return g; }, { yaw: 0.2, pitch: 0.6 }),
  ship: I(() => ph('dutch_ship_medium'), { yaw: 0.9, pitch: 0.25 }),
  egg: I(eggJar, { yaw: 0.35, pitch: 0.32 }),
  tonic: I(() => bottle({ glass: 0x2a7a5a, label: 'heart', liquid: 0xa82a18 }), { yaw: 0.5 }),
  coin: I(() => coin('skull'), { yaw: 0.3, pitch: 0.72, roll: 0.3, key: 1.25 }),
  gold: I(() => coins(7), { yaw: 0.5, pitch: 0.5 }),
  biscuit: I(biscuit, { yaw: 0.4, pitch: 0.75 }),
  wood: I(() => bundle('wood'), { yaw: 0.65 }),
  iron: I(() => bundle('iron'), { yaw: 0.5 }),
  cloth: I(() => roll('cloth'), { yaw: 0.5 }),
  silk: I(() => roll('silk'), { yaw: 0.5 }),
  bandage: I(() => roll('bandage'), { yaw: 0.7 }),
  top: I(top, { yaw: 0.2, pitch: 0.35 }),
  knuckles: I(knuckles, { yaw: 0.45, pitch: 0.3 }),
  pistol: I(pistol, { yaw: 0.25, pitch: 0.25 }),
  ink: I(inkBottle, { yaw: 0.3, pitch: 0.3 }),
  crown: I(crown, { yaw: 0.2, pitch: 0.45 }),
  fish: I(fish, { yaw: 0.3, pitch: 0.4 }),
  jerky: I(jerky, { yaw: 0.2, pitch: 0.7 }),
  berries: I(berries, { yaw: 0.3, pitch: 0.4 }),
  candy: I(candy, { yaw: 0.2, pitch: 0.25 }),
  taffy: I(taffy, { yaw: 0.2, pitch: 0.55 }),
  seaweed: I(seaweed, { yaw: 0.3, pitch: 0.3 }),
  vest: I(async () => garment('vest', await mat('leather', { repeat: 0.6 }), 3), { yaw: 0.25, pitch: 0.2 }),
  jacket: I(async () => garment('coat', new THREE.MeshPhysicalMaterial({ color: 0x1e2e5c, roughness: 0.85, sheen: 0.6, sheenColor: new THREE.Color(0x6a7ab8), normalMap: (await mat('canvas', { repeat: 2 })).normalMap, normalScale: new THREE.Vector2(1.2, 1.2) }), 4), { yaw: 0.25, pitch: 0.2 }),
  toycrab: I(toyCrab, { yaw: 0.45, pitch: 0.55 }),
};
export const HW_DEFS: Record<string, IconDef> = {
  screw: { kind: 'hw', build: () => screw(), pose: TOP }, 'screw-iron': { kind: 'hw', build: () => screw('iron'), pose: TOP },
  rivet: { kind: 'hw', build: rivet, pose: TOP }, nail: { kind: 'hw', build: nail, pose: TOP }, bracket: { kind: 'hw', build: bracket, pose: { ...TOP, pitch: 1.4 } },
  buckle: { kind: 'hw', build: buckle, pose: TOP }, seal: { kind: 'hw', build: seal, pose: TOP }, medal: { kind: 'hw', build: medal, pose: TOP },
  knob: { kind: 'hw', build: knob, pose: { yaw: 0, pitch: 0.05, fill: 0.95, shadow: 0, rim: 0.3 } },
  porthole: { kind: 'hw', build: porthole, pose: { yaw: 0, pitch: Math.PI / 2 - 0.001, fill: 0.985, shadow: 0, ao: 0.5, rim: 0.25 }, sizes: [96, 192] },
};
/** glyph names (game-icons sources in tools/ui-assets/manifest.mjs); each is a cast-brass relief */
export const GLYPH_POSE: ShotOpts = { yaw: 0.28, pitch: 0.3, fill: 0.84, shadow: 0.5, ao: 0.45, rim: 0.45, key: 1.1 };
const FRONT = new Set(['arrow-l', 'arrow-r', 'arrow-u', 'arrow-d', 'plus', 'minus', 'next', 'check', 'close', 'back']);
export const GLYPH_FRONT: ShotOpts = { ...GLYPH_POSE, yaw: 0.1, pitch: 0.14 };
export function glyphDef(name: string): IconDef { return { kind: 'glyph', build: () => relief(name), pose: FRONT.has(name) ? GLYPH_FRONT : GLYPH_POSE }; }
/** a fresh model for any catalogue name */
export async function build(name: string): Promise<THREE.Object3D | null> {
  const d = ITEM_DEFS[name] ?? HW_DEFS[name] ?? PROMPT_DEFS[name] ?? glyphDef(name); const o = await d.build(); if (o && d.pose) o.userData.iconPose = d.pose; return o;
}
