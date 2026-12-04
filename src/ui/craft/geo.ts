// CRAFT GEOMETRY + MATERIALS (port of Lerfolese src/ui3d/craft.js). Chamfered slabs with front-projected UVs
// (group 0 = the face, group 1 = the sides in world-unit UVs), curled paper sheets, lathe-turned parts, twisted rope,
// thin coloured ink hulls (inverted back-face shells). World units = CSS px. Materials are MATTE Lambert with pixel
// textures, not tone-mapped, so the hand-picked ramps land on screen as painted.
import * as THREE from 'three';
import { RAMP, sideTex, paintTex, type Ramp, type RampName } from './surf';

/** albedo scale so ramps land as painted under the UI rig */
export const LK = 0.92;

// ---------------------------------------------------------------- materials
export interface MatOpts { k?: number; side?: THREE.Side; alphaTest?: number; transparent?: boolean; opacity?: number; color?: number }
/** matte pixel-art material (Lambert, no specular, not tone-mapped) */
export function matte(map: THREE.Texture | null, o: MatOpts = {}) {
  const m = new THREE.MeshLambertMaterial({ map, color: o.color ?? new THREE.Color().setScalar(LK * (o.k ?? 1)), side: o.side ?? THREE.FrontSide, alphaTest: o.alphaTest ?? 0, transparent: o.transparent ?? false, opacity: o.opacity ?? 1 });
  m.toneMapped = false; m.userData.own = true; m.userData.noPixel = true; return m;
}
const sideMats = new Map<string, THREE.MeshLambertMaterial>();
/** shared side material (end grain / brushed edge) in world-unit UVs (one texel per TEXEL css px) */
export function sideMat(kind: RampName | 'paper') {
  let m = sideMats.get(kind); if (m) return m;
  m = matte(sideTex(kind)); m.map!.repeat.set(1 / 32, 1 / 32); m.userData.own = false; sideMats.set(kind, m); return m;
}
const flatMats = new Map<string, THREE.MeshLambertMaterial>();
/** a ramp-coloured banded material for turned / tubular parts (nails, rings, rollers, bottle glass) */
export function plainMat(kind: RampName, o: { tone?: number; stripe?: boolean } = {}) {
  const key = kind + '|' + (o.tone ?? '') + (o.stripe ? 's' : ''); let m = flatMats.get(key); if (m) return m;
  const R: Ramp = RAMP[kind]; const t0 = o.tone ?? Math.floor((R.length - 1) / 2);
  const tex = paintTex(8, 16, (S) => S.rect(0, 0, 8, 16, R, (x, y) => (o.stripe ? t0 + (((x + y) % 4 < 2) ? 1 : -1) : t0 + (y % 8 === 0 ? 1 : 0) - ((x * 7 + y * 3) % 11 === 0 ? 1 : 0))), { repeat: true });
  m = matte(tex); m.userData.own = false; flatMats.set(key, m); return m;
}

// ---------------------------------------------------------------- outlines
type P2 = [number, number];
export type Shape = 'rect' | 'notch' | 'tag' | 'arch' | 'shield' | 'oct' | 'flag' | 'swallow' | 'plank' | 'chamfer';
export function outline(shape: Shape, w: number, h: number, c: number, seed = 1): P2[] {
  const W = w / 2, H = h / 2; c = Math.min(c, W * 0.9, H * 0.9);
  switch (shape) {
    case 'notch': { const n = Math.min(h * 0.32, 12); return [[-W + n, -H], [W - n, -H], [W, -H + n * 0.9], [W - n * 0.75, 0], [W, H - n * 0.9], [W - n, H], [-W + n, H], [-W, H - n * 0.9], [-W + n * 0.75, 0], [-W, -H + n * 0.9]]; }
    case 'tag': { const n = Math.min(h * 0.38, w * 0.3); return [[-W + n, -H], [W - c, -H], [W, -H + c], [W, H - c], [W - c, H], [-W + n, H], [-W, H - n], [-W, -H + n]]; }
    case 'arch': { const pts: P2[] = [[-W, -H + c], [-W + c, -H], [W - c, -H], [W, -H + c], [W, H - h * 0.22]]; const ar = h * 0.22; for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI; pts.push([Math.cos(a) * W, H - ar + Math.sin(a) * ar]); } pts.push([-W, H - ar]); return pts; }
    case 'shield': return [[0, -H], [W * 0.62, -H * 0.62], [W * 0.92, -H * 0.05], [W, H * 0.62], [W * 0.94, H], [-W * 0.94, H], [-W, H * 0.62], [-W * 0.92, -H * 0.05], [-W * 0.62, -H * 0.62]];
    case 'oct': { const k = Math.min(W, H) * 0.42; return [[-W + k, -H], [W - k, -H], [W, -H + k], [W, H - k], [W - k, H], [-W + k, H], [-W, H - k], [-W, -H + k]]; }
    case 'flag': { const n = w * 0.16; return [[-W, -H], [W, -H], [W - n, 0], [W, H], [-W, H]]; }
    case 'swallow': { const n = h * 0.22; return [[-W, -H], [0, -H + n], [W, -H], [W, H], [-W, H]]; }
    case 'plank': { // a sawn board: slightly out of square, a chipped corner
      const j = (i: number) => (Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453 % 1) * Math.min(3, h * 0.06);
      return [[-W + j(1), -H], [W - c * 0.6, -H + j(2)], [W, -H + c * 0.8], [W - j(3), H], [-W + c * 0.7, H - j(4)], [-W, H - c * 0.7]];
    }
    case 'chamfer': return [[-W + c, -H], [W - c, -H], [W, -H + c], [W, H - c], [W - c, H], [-W + c, H], [-W, H - c], [-W, -H + c]];
    default: return [[-W, -H], [W, -H], [W, H], [-W, H]];
  }
}
/** round every corner of a polygon with a small fillet arc */
export function fillet(pts: P2[], r: number, seg = 4): P2[] {
  if (r <= 0) return pts; const out: P2[] = []; const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const v1x = a[0] - p[0], v1y = a[1] - p[1], v2x = b[0] - p[0], v2y = b[1] - p[1]; const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    const rr = Math.min(r, l1 * 0.45, l2 * 0.45); if (rr < 1e-4) { out.push(p); continue; }
    const s1: P2 = [p[0] + (v1x / l1) * rr, p[1] + (v1y / l1) * rr], s2: P2 = [p[0] + (v2x / l2) * rr, p[1] + (v2y / l2) * rr];
    for (let k = 0; k <= seg; k++) { const t = k / seg, u = 1 - t; out.push([u * u * s1[0] + 2 * u * t * p[0] + t * t * s2[0], u * u * s1[1] + 2 * u * t * p[1] + t * t * s2[1]]); }
  }
  return out;
}

// ---------------------------------------------------------------- slabs
const geoCache = new Map<string, THREE.BufferGeometry>();
export interface SlabOpts { shape?: Shape; cut?: number; bevel?: number; round?: number; seed?: number }
/** a chamfered slab w x h x d centred on the origin; groups: 0 = face (UV 0..1 over w x h), 1 = sides */
export function slab(w: number, h: number, d: number, { shape = 'chamfer', cut = 4, bevel = 2, round: rnd, seed = 1 }: SlabOpts = {}) {
  const key = `${shape}|${w.toFixed(1)}|${h.toFixed(1)}|${d.toFixed(1)}|${cut}|${bevel}|${rnd}|${shape === 'plank' ? seed : 0}`; let g = geoCache.get(key); if (g) return g;
  const base = outline(shape, w, h, cut, seed);
  const pts = fillet(base, rnd ?? Math.max(1, Math.min(w, h) * 0.04), 2);
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const b = Math.min(bevel, d * 0.45);
  const ex = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.01, d - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 3, steps: 1 });
  ex.translate(0, 0, -d / 2 + b);
  g = splitFront(ex, w, h); if (geoCache.size > 400) geoCache.clear(); geoCache.set(key, g); return g;
}
/** a slab from any polygon (bounding box w x h for the face UVs), cached by key */
export function slabPoly(key: string, pts: [number, number][], w: number, h: number, d: number, bevel = 1.5) {
  const k = 'poly|' + key + '|' + w.toFixed(1) + '|' + h.toFixed(1) + '|' + d.toFixed(1) + '|' + bevel; let g = geoCache.get(k); if (g) return g;
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))); const b = Math.min(bevel, d * 0.45);
  const ex = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.01, d - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 3, steps: 1 });
  ex.translate(0, 0, -d / 2 + b); g = splitFront(ex, w, h); geoCache.set(k, g); return g;
}
/** smooth vertex normals across coincident vertices whose faces meet under the crease angle */
export function creaseNormals(geo: THREE.BufferGeometry, crease = Math.PI / 3) {
  const pos = geo.attributes.position; const n = pos.count; const fn = new Float32Array(n * 3); const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) { a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2); const nn = c.sub(b).cross(a.sub(b)); for (let k = 0; k < 3; k++) fn.set([nn.x, nn.y, nn.z], (i + k) * 3); }
  const map = new Map<string, number[]>(); const key = (i: number) => `${Math.round(pos.getX(i) * 1e2)},${Math.round(pos.getY(i) * 1e2)},${Math.round(pos.getZ(i) * 1e2)}`;
  for (let i = 0; i < n; i++) { const k = key(i); let l = map.get(k); if (!l) map.set(k, (l = [])); l.push(i); }
  const out = new Float32Array(n * 3); const cosC = Math.cos(crease);
  for (const l of map.values()) for (const i of l) {
    const ix = fn[i * 3], iy = fn[i * 3 + 1], iz = fn[i * 3 + 2]; const il = Math.hypot(ix, iy, iz) || 1; let sx = 0, sy = 0, sz = 0;
    for (const j of l) { const jx = fn[j * 3], jy = fn[j * 3 + 1], jz = fn[j * 3 + 2]; const jl = Math.hypot(jx, jy, jz) || 1; if ((ix * jx + iy * jy + iz * jz) / (il * jl) >= cosC) { sx += jx / jl; sy += jy / jl; sz += jz / jl; } }
    const L = Math.hypot(sx, sy, sz) || 1; out[i * 3] = sx / L; out[i * 3 + 1] = sy / L; out[i * 3 + 2] = sz / L;
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return geo;
}
/** regroup: group 0 = faces looking forward (planar XY UV over w x h), group 1 = sides (world-unit UV) */
export function splitFront(geo: THREE.BufferGeometry, w: number, h: number) {
  geo = geo.index ? geo.toNonIndexed() : geo; creaseNormals(geo, Math.PI / 3.2);
  const pos = geo.attributes.position, nrm = geo.attributes.normal; const n = pos.count / 3; const front: number[] = [], side: number[] = [];
  const fn = new THREE.Vector3(), a = new THREE.Vector3(), b2 = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i++) { a.fromBufferAttribute(pos, i * 3); b2.fromBufferAttribute(pos, i * 3 + 1); c.fromBufferAttribute(pos, i * 3 + 2); fn.subVectors(c, b2).cross(a.sub(b2)).normalize(); (fn.z > 0.25 ? front : side).push(i); }
  const P2a = new Float32Array(pos.count * 3), N2 = new Float32Array(pos.count * 3), U2 = new Float32Array(pos.count * 2); let k = 0;
  const put = (tri: number, planar: boolean) => { for (let j = 0; j < 3; j++) { const s = tri * 3 + j; const x = pos.getX(s), y = pos.getY(s), z = pos.getZ(s); P2a[k * 3] = x; P2a[k * 3 + 1] = y; P2a[k * 3 + 2] = z; N2[k * 3] = nrm.getX(s); N2[k * 3 + 1] = nrm.getY(s); N2[k * 3 + 2] = nrm.getZ(s); if (planar) { U2[k * 2] = x / w + 0.5; U2[k * 2 + 1] = y / h + 0.5; } else { const nx = Math.abs(nrm.getX(s)); U2[k * 2] = nx > 0.7 ? y : x; U2[k * 2 + 1] = z; } k++; } };
  front.forEach((t) => put(t, true)); side.forEach((t) => put(t, false));
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(P2a, 3)); out.setAttribute('normal', new THREE.BufferAttribute(N2, 3)); out.setAttribute('uv', new THREE.BufferAttribute(U2, 2));
  out.addGroup(0, front.length * 3, 0); out.addGroup(front.length * 3, side.length * 3, 1); out.computeBoundingSphere(); out.computeBoundingBox(); return out;
}
/** paper: a thin sheet with gentle curl (bends in z along x and y) */
export function sheet(w: number, h: number, { curl = 6, sag = 3, segX = 16, segY = 10, seed = 1 } = {}) {
  const key = `sheet|${w.toFixed(1)}|${h.toFixed(1)}|${curl}|${sag}|${segX}|${segY}|${seed}`; let g = geoCache.get(key); if (g) return g;
  g = new THREE.PlaneGeometry(w, h, segX, segY); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = (p.getX(i) / w) * 2, v = (p.getY(i) / h) * 2; p.setZ(i, curl * (u * u) * 0.5 + sag * (v * v) * 0.5 - curl * 0.25 + Math.sin(u * 3.1 + v * 2.3 + seed) * 0.6); }
  g.computeVertexNormals(); geoCache.set(key, g); return g;
}
/** lathe-turned part from a [r, y] profile (smoothed), facing outward */
export function turned(profile: [number, number][], sides = 20, { smooth = true, sub = 3 } = {}) {
  const key = 'lathe|' + JSON.stringify(profile) + sides + smooth + sub; let g = geoCache.get(key); if (g) return g;
  let pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y));
  if (smooth && pts.length > 2) pts = new THREE.SplineCurve(pts).getPoints(pts.length * sub).map((p) => new THREE.Vector2(Math.max(0.0001, p.x), p.y));
  { const poly = [new THREE.Vector2(0, pts[0].y), ...pts, new THREE.Vector2(0, pts[pts.length - 1].y)]; let A = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; A += p.x * q.y - q.x * p.y; } if (A < 0) pts.reverse(); }
  g = new THREE.LatheGeometry(pts, sides); g.computeVertexNormals(); geoCache.set(key, g); return g;
}
/** twisted rope along points (CSS px), radius r: a tube with a spiral-striped rope material */
export function rope(points: THREE.Vector3[], r = 1.6, kind: RampName = 'rope') {
  const curve = points.length > 2 ? new THREE.CatmullRomCurve3(points) : new THREE.LineCurve3(points[0], points[1]);
  const len = curve.getLength(); const g = new THREE.TubeGeometry(curve as any, Math.max(2, Math.ceil(len / 6)), r, 6, false);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / (r * 3), uv.getY(i)); // stripes follow the twist
  const m = new THREE.Mesh(g, ropeMat(kind)); m.userData.ownGeo = true; return m;
}
const ropeMats = new Map<string, THREE.MeshLambertMaterial>();
function ropeMat(kind: RampName) {
  let m = ropeMats.get(kind); if (m) return m; const R = RAMP[kind];
  const tex = paintTex(8, 8, (S) => S.rect(0, 0, 8, 8, R, (x, y) => { const ph = (x + y) % 8; return ph < 3 ? R.length - 2 : ph < 5 ? R.length - 3 : ph < 7 ? 2 : 1; }), { repeat: true });
  m = matte(tex); m.userData.own = false; ropeMats.set(kind, m); return m;
}

// ---------------------------------------------------------------- ink hulls (thin coloured outlines)
const inkMats = new Map<number, THREE.MeshBasicMaterial>();
export function inkMat(color = 0x1a0e10) { let m = inkMats.get(color); if (!m) { m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, toneMapped: false }); inkMats.set(color, m); } return m; }
const hullCache = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>(); const EMPTY = new THREE.BufferGeometry();
export function hullGeo(geo: THREE.BufferGeometry, t: number) {
  if (!geo.attributes.position) return EMPTY;
  let per = hullCache.get(geo); if (!per) hullCache.set(geo, (per = new Map())); let h = per.get(t); if (h) return h;
  const src = geo.index ? geo.toNonIndexed() : geo; const pos = src.attributes.position; const n = pos.count; const acc = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${Math.round(pos.getX(i) * 1e2)},${Math.round(pos.getY(i) * 1e2)},${Math.round(pos.getZ(i) * 1e2)}`; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i + 2 < n; i += 3) { a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2); const nn = c.clone().sub(b).cross(a.clone().sub(b)); const L = nn.length(); if (L < 1e-9) continue; nn.divideScalar(L); for (let k = 0; k < 3; k++) { const kk = key(i + k); let v = acc.get(kk); if (!v) acc.set(kk, (v = new THREE.Vector3())); v.add(nn); } }
  const out = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const v = acc.get(key(i)); const nn = v ? v.clone().normalize() : new THREE.Vector3(); out[i * 3] = pos.getX(i) + nn.x * t; out[i * 3 + 1] = pos.getY(i) + nn.y * t; out[i * 3 + 2] = pos.getZ(i) + nn.z * t; }
  h = new THREE.BufferGeometry(); h.setAttribute('position', new THREE.BufferAttribute(out, 3)); h.computeBoundingSphere(); per.set(t, h); return h;
}
/** add a thin coloured ink outline to a mesh (t = thickness in CSS px) */
export function inkHull<T extends THREE.Mesh>(m: T, t = 1.2, color = 0x1a0e10): T {
  const hull = new THREE.Mesh(hullGeo(m.geometry, t), inkMat(color)); hull.raycast = () => {}; hull.userData.hull = true; hull.renderOrder = -1;
  m.add(hull); m.userData.hullMesh = hull; return m;
}
/** a mesh with an optional ink hull, added to parent */
export function mesh(geo: THREE.BufferGeometry, mats: THREE.Material | THREE.Material[], parent?: THREE.Object3D | null, o: { ink?: number; inkColor?: number } = {}) {
  const m = new THREE.Mesh(geo, mats); if (parent) parent.add(m); if (o.ink) inkHull(m, o.ink, o.inkColor); return m;
}
/** ink colours per material: thin COLOURED outlines (a dark of the material's own hue, never flat black) */
export const INKC = { wood: 0x1c0c08, oak: 0x22100a, tar: 0x0a0607, brass: 0x2a1406, iron: 0x0e0e16, paper: 0x3a2014, leather: 0x1e0a08, cloth: 0x1e1812, wax: 0x2a0408, slate: 0x07090e, glass: 0x08140e, rope: 0x24160c, blue: 0x040a18 };

/** free per-object GPU resources under a root (shared cached geometry / materials stay) */
export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    if (m.userData.ownGeo) { m.geometry.dispose(); (m.userData.hullMesh as THREE.Mesh | undefined)?.geometry.dispose(); }
    for (const mt of Array.isArray(m.material) ? m.material : [m.material]) { const mm = mt as THREE.MeshLambertMaterial; if (!mm?.userData?.own) continue; mm.map?.dispose(); mm.dispose(); }
  });
}
