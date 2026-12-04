// CARD GEOMETRY: card space is 1 x 1.4 (x right, y up, +z the face), centred on 0. Everything is built once and shared.
//   body        bevelled slab with the picture window cut through (bevel = the lit chamfer round the picture)
//   rim / band  mouldings and bound edges (ring shapes), corner caps and wraps (outline clipped by half-planes,
//               extruded thicker than the slab so they fold round the edge), rope (a laid tube along the outline)
//   gem, bezel, medallion, studs, nails, rivets, pearls, fangs, wax seal: lathed / perturbed solids
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CARD = { W: 1, H: 1.4, R: 0.075, T: 0.022, BT: 0.009, BS: 0.008 };
/** the picture window (at mid-depth of the slab) */
export const WIN = { x0: -0.38, x1: 0.38, y0: -0.32, y1: 0.58, r: 0.04 };
export const WIN_W = WIN.x1 - WIN.x0, WIN_H = WIN.y1 - WIN.y0, WIN_CX = (WIN.x0 + WIN.x1) / 2, WIN_CY = (WIN.y0 + WIN.y1) / 2;
export const PLAQUE = { cx: 0, cy: -0.425, w: 0.9, h: 0.15, r: 0.034 };
export const GEM = { x: -0.385, y: 0.585, r: 0.13 };
export const CREST = { x: 0.39, y: 0.59, r: 0.1 };
/** z of the front face (slab + bevel) */
export const FRONT = CARD.T / 2 + CARD.BT;

const cache = new Map<string, THREE.BufferGeometry>();
function once<T extends THREE.BufferGeometry>(key: string, f: () => T): T { let g = cache.get(key) as T | undefined; if (!g) { g = f(); cache.set(key, g); } return g; }

/** rounded rectangle outline points (counter-clockwise), n points per corner */
export function rrectPts(cx: number, cy: number, w: number, h: number, r: number, n = 8): THREE.Vector2[] {
  const out: THREE.Vector2[] = [], x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  const corner = (ox: number, oy: number, a0: number) => { for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * (Math.PI / 2); out.push(new THREE.Vector2(ox + Math.cos(a) * r, oy + Math.sin(a) * r)); } };
  corner(x1 - r, y0 + r, -Math.PI / 2); corner(x1 - r, y1 - r, 0); corner(x0 + r, y1 - r, Math.PI / 2); corner(x0 + r, y0 + r, Math.PI);
  return out;
}
const shapeOf = (pts: THREE.Vector2[]) => new THREE.Shape(pts);
const pathOf = (pts: THREE.Vector2[]) => new THREE.Path(pts.slice().reverse());

function extrude(shape: THREE.Shape | THREE.Shape[], depth: number, bevel: number, bevelSize = bevel * 0.85, segs = 2, z0 = 0) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize, bevelSegments: segs, curveSegments: 6 });
  g.translate(0, 0, z0); g.computeVertexNormals(); return g;
}

/** the slab: outline with the window cut through; groups 0 = faces, 1 = edges */
export function bodyGeo() {
  return once('body', () => {
    const s = shapeOf(rrectPts(0, 0, CARD.W - CARD.BS * 2, CARD.H - CARD.BS * 2, CARD.R - CARD.BS, 10));
    // the hole: the window grown by the bevel, so its narrowest (mid-depth) opening is the window itself
    s.holes.push(pathOf(rrectPts(WIN_CX, WIN_CY, WIN_W + CARD.BS * 2, WIN_H + CARD.BS * 2, WIN.r + CARD.BS, 8)));
    return extrude(s, CARD.T, CARD.BT, CARD.BS, 3, -CARD.T / 2);
  });
}
/** the picture: the window, uv 0..1 */
export function artGeo() {
  return once('art', () => {
    const g = new THREE.ShapeGeometry(shapeOf(rrectPts(WIN_CX, WIN_CY, WIN_W + 0.004, WIN_H + 0.004, WIN.r, 8)));
    const p = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - WIN.x0) / WIN_W, (p.getY(i) - WIN.y0) / WIN_H);
    return g;
  });
}
/** the back panel (faces -z; uv reads correctly from behind) */
export function backGeo() {
  return once('back', () => {
    const g = new THREE.ShapeGeometry(shapeOf(rrectPts(0, 0, CARD.W - 0.07, CARD.H - 0.07, CARD.R - 0.03, 8)));
    const p = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / (CARD.W - 0.07), 0.5 + p.getY(i) / (CARD.H - 0.07));
    g.rotateY(Math.PI); g.translate(0, 0, -FRONT - 0.0015);
    return g;
  });
}
/** a moulding round a rounded rect (ring of width wd) sitting on the face */
export function ringGeo(key: string, cx: number, cy: number, w: number, h: number, r: number, wd: number, depth: number, bevel: number, z0 = FRONT) {
  return once('ring:' + key, () => {
    const s = shapeOf(rrectPts(cx, cy, w + wd * 2, h + wd * 2, r + wd, 8));
    s.holes.push(pathOf(rrectPts(cx, cy, w, h, r, 8)));
    return extrude(s, depth, bevel, bevel * 0.8, 2, z0 - bevel * 0.5);
  });
}
/** the window rim (moulding hugging the picture's chamfer) */
export const rimGeo = (wd = 0.032, depth = 0.008, bevel = 0.006) => ringGeo(`rim${wd}`, WIN_CX, WIN_CY, WIN_W + CARD.BS * 2, WIN_H + CARD.BS * 2, WIN.r + CARD.BS, wd, depth, bevel);
/** a bound edge: a ring at the outline, thicker than the slab (wraps the edge) */
export function edgeBandGeo(wd = 0.03) {
  return once('edge' + wd, () => {
    const s = shapeOf(rrectPts(0, 0, CARD.W + 0.004, CARD.H + 0.004, CARD.R + 0.002, 10));
    s.holes.push(pathOf(rrectPts(0, 0, CARD.W - wd * 2, CARD.H - wd * 2, Math.max(0.01, CARD.R - wd), 10)));
    const t = FRONT * 2 + 0.006;
    return extrude(s, t - 0.008, 0.004, 0.003, 2, -t / 2 + 0.004);
  });
}
/** the name plate */
export function plaqueGeo() {
  return once('plaque', () => extrude(shapeOf(rrectPts(PLAQUE.cx, PLAQUE.cy, PLAQUE.w - 0.016, PLAQUE.h - 0.016, PLAQUE.r, 8)), 0.012, 0.008, 0.008, 2, FRONT + 0.006));
}
/** z of the plaque's top */
export const PLAQUE_TOP = FRONT + 0.006 + 0.012 + 0.008;

// ------------------------------------------------------------------------------------------------ clipped pieces
/** clip a convex polygon by the half-plane n . p >= c (Sutherland-Hodgman) */
function clip(poly: THREE.Vector2[], nx: number, ny: number, c: number): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = a.x * nx + a.y * ny - c, db = b.x * nx + b.y * ny - c;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push(new THREE.Vector2(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)); }
  }
  return out;
}
const outline = (grow = 0) => rrectPts(0, 0, CARD.W + grow * 2, CARD.H + grow * 2, CARD.R + grow, 10);
/** wraps the slab: the polygon extruded through (and past) both faces */
function wrapGeo(poly: THREE.Vector2[], extra: number, bevel: number) {
  const t = FRONT * 2 + extra * 2;
  return extrude(shapeOf(poly), t - bevel * 2, bevel, bevel * 0.8, 2, -t / 2 + bevel);
}
/** 4 corner caps (straight cut at `size` from the corner) */
export function capsGeo(size = 0.2) {
  return once('caps' + size, () => {
    const gs: THREE.BufferGeometry[] = [];
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const n = new THREE.Vector2(sx, sy).normalize(); const c = n.x * sx * (CARD.W / 2) + n.y * sy * (CARD.H / 2) - size;
      gs.push(wrapGeo(clip(outline(0.006), n.x, n.y, c), 0.007, 0.004));
    }
    return mergeGeometries(gs);
  });
}
/** a band across the card at angle a (radians), centre offset d along its normal, width w */
export function bandGeo(key: string, a: number, d: number, w: number, extra = 0.006, side = 0) {
  return once('band:' + key, () => {
    const nx = -Math.sin(a), ny = Math.cos(a);
    let p = clip(outline(0.004), nx, ny, d - w / 2); p = clip(p, -nx, -ny, -(d + w / 2));
    // side != 0: only the part over that side's frame strip (a wrap round the edge, clear of the picture)
    if (side) p = clip(p, Math.sign(side), 0, Math.abs(side));
    const g = wrapGeo(p, extra, 0.003);
    // uv along the band: u across the card, v across the band (bandage weave runs along it)
    const pos = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const along = x * Math.cos(a) + y * Math.sin(a), across = x * nx + y * ny - d; uv.setXY(i, along * 1.6 + z * 2, across * 3.2); }
    return g;
  });
}

// ------------------------------------------------------------------------------------------------ rope
/** a laid rope following a rounded rect (u = metres along / 0.06, v round) */
export function ropeGeo(key: string, cx: number, cy: number, w: number, h: number, r: number, rad: number, z: number) {
  return once('rope:' + key, () => {
    const pts = rrectPts(cx, cy, w, h, r, 10).map((p) => new THREE.Vector3(p.x, p.y, z));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const len = curve.getLength(), segs = Math.round(len * 160);
    const g = new THREE.TubeGeometry(curve, segs, rad, 10, true);
    const uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / (rad * 7));
    return g;
  });
}

// ------------------------------------------------------------------------------------------------ small solids
function latheZ(pts: [number, number][], segs: number, phase = 0) {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), segs, phase);
  g.rotateX(Math.PI / 2); return g; // lathe axis -> +z (toward the viewer)
}
/** cushion-cut gem facing +z (flat-shaded facets), radius ~1 */
export function gemGeo() {
  return once('gem', () => {
    const g = latheZ([[0, 0.62], [0.52, 0.62], [0.86, 0.36], [1, 0.12], [1, 0.02], [0.62, -0.3], [0, -0.55]], 10, Math.PI / 10).toNonIndexed();
    g.computeVertexNormals(); return g;
  });
}
/** gem bezel: a brass cup with a rope-twist lip */
export function bezelGeo() {
  return once('bezel', () => {
    const g = latheZ([[0.95, -0.25], [1.18, -0.25], [1.27, -0.12], [1.3, 0.05], [1.24, 0.22], [1.12, 0.28], [1.02, 0.2], [0.98, 0.1]], 48);
    g.computeVertexNormals(); return g;
  });
}
/** crest medallion: a coin with a raised rim, radius 1 */
export function medallionGeo() {
  return once('medal', () => latheZ([[0, 0.1], [0.78, 0.1], [0.82, 0.18], [0.92, 0.24], [1, 0.16], [1.02, 0], [0.98, -0.1], [0, -0.1]], 56));
}
/** the crest's enamel field: a shallow dome filling the medallion's face (radius 1 = the medallion's) */
export function enamelGeo() {
  return once('enamel', () => latheZ([[0, 0.03], [0.4, 0.026], [0.7, 0.012], [0.8, 0]], 48));
}
/** a chamfered outline (forged plate / token), centre origin; jag: deterministic hand-cut wobble */
function chamfer(w: number, h: number, c: number, jag = 0.012) {
  const P: [number, number][] = [[-w + c, -h], [w - c, -h], [w, -h + c], [w, h - c], [w - c, h], [-w + c, h], [-w, h - c], [-w, -h + c]];
  const s = new THREE.Shape(); P.forEach(([x, y], i) => { const j = Math.sin(i * 12.9898 + 78.233) * jag; if (i) s.lineTo(x + j, y - j); else s.moveTo(x + j, y - j); }); s.closePath(); return s;
}
/** the cost plate: forged brass, chamfered corners, bevelled edge; 1 x 0.72, face at z = 0 (+z up) */
export function plateGeo() {
  return once('plate', () => {
    const g = new THREE.ExtrudeGeometry(chamfer(0.5, 0.36, 0.12), { depth: 0.06, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 1 });
    g.translate(0, 0, -0.11); g.computeVertexNormals(); return g;
  });
}
/** a step-cut amber lozenge (diamond outline, faceted), half-height 1, facing +z */
export function lozengeGeo() {
  return once('lozenge', () => { const g = latheZ([[0, 0.42], [0.5, 0.42], [0.92, 0.16], [1, 0.04], [0.55, -0.28], [0, -0.4]], 4, 0).toNonIndexed(); g.scale(0.68, 1, 1); g.computeVertexNormals(); return g; });
}
/** the type token: a heater shield with a peaked chief, chamfered; ~1 wide x 1.2 tall, face at z = 0 (+z up) */
function shieldShape(k = 1) {
  const P: [number, number][] = [[-0.5, 0.48], [-0.2, 0.48], [0, 0.6], [0.2, 0.48], [0.5, 0.48], [0.5, 0.02], [0.28, -0.36], [0, -0.6], [-0.28, -0.36], [-0.5, 0.02]];
  const s = new THREE.Shape(); P.forEach(([x, y], i) => (i ? s.lineTo(x * k, y * k) : s.moveTo(x * k, y * k))); s.closePath(); return s;
}
export function shieldGeo(field = false) {
  return once(field ? 'shieldF' : 'shield', () => {
    const g = field
      ? new THREE.ExtrudeGeometry(shieldShape(0.78), { depth: 0.02, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.03, bevelSegments: 2, curveSegments: 1 })
      : new THREE.ExtrudeGeometry(shieldShape(1), { depth: 0.07, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.045, bevelSegments: 2, curveSegments: 1 });
    g.translate(0, 0, field ? -0.02 : -0.12); g.computeVertexNormals(); return g;
  });
}
/** a domed stud / rivet, radius 1 */
export function domeGeo(facets = 24) {
  return once('dome' + facets, () => latheZ([[0, 0.55], [0.35, 0.52], [0.68, 0.42], [0.9, 0.26], [1, 0.08], [1, 0], [0.9, -0.1], [0, -0.1]], facets, Math.PI / 4));
}
/** a forged nail head (4-sided pyramid with a dished top), radius 1 */
export function nailGeo() {
  return once('nail', () => { const g = latheZ([[0, 0.42], [0.5, 0.34], [1.05, 0.12], [1.05, 0], [0, 0]], 4, Math.PI / 4).toNonIndexed(); g.computeVertexNormals(); return g; });
}
/** a pearl (slightly baroque) in a 4-prong silver cup */
export function pearlGeo() {
  return once('pearl', () => {
    const g = new THREE.SphereGeometry(1, 24, 16); const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = 1 + 0.04 * Math.sin(x * 5 + y * 3) * Math.cos(z * 4); p.setXYZ(i, x * k, y * k * 0.96, z * k * 0.9); }
    g.computeVertexNormals(); return g;
  });
}
export function cupGeo() {
  return once('cup', () => {
    const base = latheZ([[0.6, -0.55], [1.02, -0.5], [1.12, -0.32], [1.1, -0.18], [0.96, -0.14], [0.6, -0.3]], 32);
    const prongs: THREE.BufferGeometry[] = [base];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(Math.cos(a) * 1.05, Math.sin(a) * 1.05, -0.3), new THREE.Vector3(Math.cos(a) * 1.08, Math.sin(a) * 1.08, 0.05), new THREE.Vector3(Math.cos(a) * 0.86, Math.sin(a) * 0.86, 0.42)]);
      prongs.push(new THREE.TubeGeometry(c, 8, 0.09, 6, false));
    }
    return mergeGeometries(prongs.map((g) => g.index ? g.toNonIndexed() : g).map((g) => { g.deleteAttribute('uv'); return g; }));
  });
}
/** a curved fang (ivory), length 1 along -y, base at 0 */
export function fangGeo() {
  return once('fang', () => {
    const g = new THREE.LatheGeometry([[0.001, -1], [0.07, -0.86], [0.14, -0.62], [0.2, -0.36], [0.24, -0.12], [0.25, 0], [0.2, 0.06], [0, 0.07]].map(([r, y]) => new THREE.Vector2(r, y)), 14);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * 0.85 + 0.22 * y * y); p.setZ(i, p.getZ(i) * 0.7); }
    g.computeVertexNormals(); return g;
  });
}
/** a wax seal: an irregular poured disc, radius ~1 */
export function sealGeo() {
  return once('seal', () => {
    const g = latheZ([[0, 0.34], [0.62, 0.34], [0.72, 0.4], [0.8, 0.36], [0.9, 0.24], [1.0, 0.1], [1.04, 0], [0, 0]], 72);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), a = Math.atan2(y, x), r = Math.hypot(x, y);
      const k = 1 + (r > 0.7 ? 0.09 * Math.sin(a * 5 + 0.7) + 0.06 * Math.sin(a * 11 + 2.1) + 0.03 * Math.sin(a * 23) : 0.012 * Math.sin(a * 7));
      p.setXY(i, x * k, y * k);
    }
    g.computeVertexNormals(); return g;
  });
}
/** a ribbon tail (two swallow-tailed strips under the seal) */
export function ribbonGeo() {
  return once('ribbon', () => {
    const tail = (a: number) => {
      const s = new THREE.Shape(); const L = 0.3, W = 0.07;
      s.moveTo(-W / 2, 0); s.lineTo(W / 2, 0); s.lineTo(W / 2, -L); s.lineTo(0, -L + 0.045); s.lineTo(-W / 2, -L); s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 });
      g.rotateZ(a); return g;
    };
    return mergeGeometries([tail(0.42), tail(-0.38)]);
  });
}
/** a slim plane with uv 0..1 (decals) */
export function planeGeo() { return once('plane', () => new THREE.PlaneGeometry(1, 1)); }
/** merged copies of a geometry at points (x, y, z, scale) */
export function scatter(key: string, src: THREE.BufferGeometry, at: [number, number, number, number][]) {
  return once('scatter:' + key, () => mergeGeometries(at.map(([x, y, z, s]) => { const g = src.clone(); g.scale(s, s, s); g.translate(x, y, z); return g; })));
}
