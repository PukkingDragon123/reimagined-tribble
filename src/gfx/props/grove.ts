// Stylized tropical flora: a port of the owner's Lerfolese src/models/flora.js (Grove / treeGeo / clump / celFlowers /
// reeds / lilyPads) re-planted for the Cradle Shoals. Trees grow real branching wood (faceted tapered limbs, pixel-art
// bark) and crowns of 2D pixel-art leaf-spray cards (alpha cut-outs, fluttering) whose normals are "inflated" from the
// clump and crown centres, so the toon terminator paints broad clean light / shade bands across a crown.
// Species: kapok (buttressed jungle giant), almond (tiered pagoda crown, a few red leaves), seagrape (gnarled, round
// leaves), frangipani (candelabra branches, cream blossoms); bushes: hibiscus, bougainvillea, shrub, seagrape, fern.
// Flowers: hibiscus, frangipani, spider lily, marigold, morning glory (3D petals, instanced, wind-nodding).
//   const gv = new Grove(); gv.add('kapok', x, y, z, { s: 1 }); scene.add(gv.build());
//   celFlowers('hibiscus', [[x, y, z, size], ...]); reeds(spots); lilyPads(spots)
import * as THREE from 'three';
import { WIND } from '../toon';
import { hookWind, keepPatch } from './worldmat';
import { celGrass, GRASS_PAL } from '../style';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (h: string) => new THREE.Color(h);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
type R = () => number;

// ---------------------------------------------------------------- geometry accumulator
class Acc {
  p: number[] = []; n: number[] = []; uv: number[] = []; c: number[] = []; w: number[] = []; i: number[] = [];
  get count() { return this.p.length / 3; }
  vert(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: THREE.Color, w = 0) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v); this.c.push(c.r, c.g, c.b); this.w.push(w); return this.count - 1; }
  quad(a: number, b: number, c: number, d: number) { this.i.push(a, b, c, a, c, d); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aWind', new THREE.Float32BufferAttribute(this.w, 1)); g.setIndex(this.i); g.computeBoundingBox(); g.computeBoundingSphere(); return g;
  }
}
const rvec = (r: R) => { let x, y, z, d; do { x = r() * 2 - 1; y = r() * 2 - 1; z = r() * 2 - 1; d = x * x + y * y + z * z; } while (d > 1 || d < 1e-4); return V(x, y, z).multiplyScalar(1 / Math.sqrt(d)); };
function spread(d: THREE.Vector3, ang: number, r: R, az = r() * Math.PI * 2) { const perp = V().crossVectors(d, Math.abs(d.y) < 0.95 ? V(0, 1, 0) : V(1, 0, 0)).normalize().applyAxisAngle(d, az); return d.clone().applyAxisAngle(perp, ang).normalize(); }
/** tapered faceted tube along a polyline (parallel-transport frames); gnarl twists the section, flare buttresses the base */
function tube(A: Acc, pts: THREE.Vector3[], rads: number[], sides: number, o: { col?: THREE.Color; gnarl?: number; flare?: number; uRep?: number; vRep?: number; seed?: number } = {}) {
  sides = Math.max(4, Math.min(7, sides)); const n = pts.length; const Tn: THREE.Vector3[] = [], Nn: THREE.Vector3[] = [], Bn: THREE.Vector3[] = [];
  const col = o.col ?? C('#ffffff'), gnarl = o.gnarl ?? 0, flare = o.flare ?? 0, uRep = o.uRep ?? 2, vRep = o.vRep ?? 0.8, seed = o.seed ?? 0;
  for (let i = 0; i < n; i++) Tn.push(pts[Math.min(i + 1, n - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize());
  let N0 = V().crossVectors(Tn[0], Math.abs(Tn[0].y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).normalize();
  for (let i = 0; i < n; i++) { if (i) N0 = N0.clone().addScaledVector(Tn[i], -N0.dot(Tn[i])).normalize(); Nn.push(N0.clone()); Bn.push(V().crossVectors(Tn[i], N0).normalize()); }
  const start = A.count; let vAcc = 0; const cc = new THREE.Color();
  for (let i = 0; i < n; i++) {
    if (i) vAcc += pts[i].distanceTo(pts[i - 1]);
    const fl = flare * Math.max(0, 1 - i / 2.2);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2; const nr = Nn[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(Bn[i], Math.sin(a));
      const k = 1 + gnarl * (Math.sin(a * 3 + i * 1.3 + seed) * 0.5 + Math.sin(a * 5 - i * 0.7 + seed * 2) * 0.3) + fl * Math.pow(Math.max(0, Math.cos(a * 5 + seed)), 3);
      const p = pts[i].clone().addScaledVector(nr, rads[i] * k);
      const ao = clamp(0.62 + p.y * 0.22, 0.62, 1); cc.copy(col).multiplyScalar(ao);
      A.vert(p, nr, (j / sides) * uRep, vAcc * vRep, cc, 0);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) { const a = start + i * (sides + 1) + j, b = a + sides + 1; A.quad(a, b, b + 1, a + 1); }
}
interface Branch { pts: THREE.Vector3[]; rads: number[] }
function grow(A: Acc, r: R, p0: THREE.Vector3, d0: THREE.Vector3, len: number, r0: number, r1: number, segs: number, o: { bend?: number; up?: number; sides?: number; gnarl?: number; flare?: number } = {}): Branch {
  const pts = [p0.clone()], rads = [r0]; let p = p0.clone(); const d = d0.clone().normalize();
  for (let i = 1; i <= segs; i++) { d.add(rvec(r).multiplyScalar(o.bend ?? 0.2)).add(V(0, o.up ?? 0, 0)).normalize(); p = p.clone().addScaledVector(d, len / segs); pts.push(p); rads.push(r0 + (r1 - r0) * Math.pow(i / segs, 0.8)); }
  tube(A, pts, rads, o.sides ?? 7, { gnarl: o.gnarl, flare: o.flare, seed: r() * 10 }); return { pts, rads };
}
function at(b: Branch, t: number) { const f = clamp(t, 0, 1) * (b.pts.length - 1); const i = Math.min(b.pts.length - 2, Math.floor(f)); const k = f - i; return { p: b.pts[i].clone().lerp(b.pts[i + 1], k), r: b.rads[i] + (b.rads[i + 1] - b.rads[i]) * k, d: b.pts[i + 1].clone().sub(b.pts[i]).normalize() }; }
/** a clump of leaf-spray cards in an ellipsoid; normals blend the clump's and the crown's outward directions */
function clump(F: Acc, c: THREE.Vector3, Rr: THREE.Vector3, n: number, size: number, cc: THREE.Vector3, r: R, o: { lit?: number; flat?: boolean; droop?: number } = {}) {
  const lit = o.lit ?? 0.6, col = new THREE.Color(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < n; i++) {
    const dir = rvec(r); if (o.flat && dir.y < -0.2) dir.y *= 0.4; const rr = 0.3 + 0.7 * Math.pow(r(), 0.55);
    const p = c.clone().add(V(dir.x * Rr.x * rr, dir.y * Rr.y * rr - (o.droop ?? 0) * rr * rr, dir.z * Rr.z * rr));
    const nOut = V(dir.x / Rr.x, dir.y / Rr.y, dir.z / Rr.z).normalize();
    const nl = nOut.multiplyScalar(lit).addScaledVector(p.clone().sub(cc).normalize(), 1 - lit).add(V(0, 0.18, 0)).normalize();
    q.setFromEuler(e.set(r() * 6.28, r() * 6.28, r() * 6.28)); const ax = V(1, 0, 0).applyQuaternion(q), ay = V(0, 1, 0).applyQuaternion(q);
    const s = size * (0.75 + r() * 0.5) * 0.5; const ao = clamp(0.5 + 0.32 * rr + 0.22 * (nl.y * 0.5 + 0.5), 0.45, 1.02); col.setRGB(ao, ao, ao * 0.98);
    const w = 0.6 + rr * 0.4; const b0 = F.count;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) F.vert(p.clone().addScaledVector(ax, (u * 2 - 1) * s).addScaledVector(ay, (v * 2 - 1) * s), nl, u, v, col, w);
    F.quad(b0, b0 + 1, b0 + 2, b0 + 3);
  }
}

// ---------------------------------------------------------------- pixel-art leaf-spray cards (64x64) and bark tiles
interface LeafSpec { R: string[]; len?: [number, number]; w?: number; n: number; round?: boolean; fern?: boolean; bloom?: string[]; bloomN?: number; red?: number }
const LEAVES: Record<string, LeafSpec> = {
  jungle: { R: ['#061410', '#0e2e1a', '#1a4e22', '#2c7426', '#4c9a30', '#8cc448'], len: [8, 12], w: 2.6, n: 120 },
  almond: { R: ['#0a1a10', '#173a1c', '#265e26', '#3f8630', '#6aae3e', '#b0d866'], len: [8, 11], w: 3, n: 105, red: 0.1 },
  seagrape: { R: ['#0e1c0c', '#1e3e16', '#33621e', '#4e8a28', '#7cb03a', '#c0d870'], len: [5, 7], w: 3.4, n: 90, round: true, red: 0.05 },
  frangi: { R: ['#0c1a0e', '#1a3a18', '#2c5e22', '#45862c', '#6eae3c', '#b4dc6c'], len: [9, 13], w: 2.1, n: 64, bloom: ['#6a4a30', '#f4e8d0', '#fffaf0', '#ffd860'], bloomN: 10 },
  hibiscus: { R: ['#081a0e', '#143a18', '#215a22', '#357e2c', '#5aa43a', '#a0d060'], len: [5, 8], w: 2.3, n: 150, bloom: ['#4a0610', '#c41828', '#ff5a4a', '#ffd040'], bloomN: 8 },
  bougain: { R: ['#0a1a10', '#163818', '#245822', '#387a2a', '#5ea03a', '#a4cc5e'], len: [4, 6], w: 2, n: 160, bloom: ['#4a0830', '#c02c84', '#ff7ccc', '#fff0f8'], bloomN: 18 },
  shrub: { R: ['#0a1a10', '#163a1c', '#235a24', '#3a7e2e', '#62a83c', '#a8d460'], len: [5, 7], w: 1.8, n: 200 },
  fern: { R: ['#08160c', '#123018', '#1e4c20', '#2e6e28', '#4e9634', '#8cc458'], fern: true, n: 7 },
};
const BARK: Record<string, string[]> = {
  grey: ['#2a2a26', '#3e3e36', '#56564a', '#706e5e', '#8c8a76', '#aaa892'], brown: ['#24180f', '#3a2618', '#553a24', '#725236', '#8e6c48', '#ac8a62'],
  red: ['#2a140e', '#442216', '#623420', '#80482c', '#9c623e', '#ba8258'], pale: ['#33342a', '#4c4e3e', '#686a54', '#84866c', '#a2a486', '#c2c2a2'],
};
const TWIG = ['#1c120a', '#2e1e12', '#46301c'];
const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const TEX = new Map<string, THREE.Texture>();
function pixTex(key: string, c: HTMLCanvasElement, repeat: boolean) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.userData.px = true; TEX.set(key, t); return t;
}
/** 64x64 leaf-spray card: twigs from the centre carrying faceted leaves (lit half / shade half, bright tips), back leaves
 *  a tone darker, blossoms stamped on top, a tinted dark outline. */
export function leafTex(kind: string): THREE.Texture {
  const hit = TEX.get('leaf:' + kind); if (hit) return hit;
  const L = LEAVES[kind] ?? LEAVES.jungle; const S = 64, c = 32; const tone = new Int8Array(S * S).fill(-1); const ramp = new Uint8Array(S * S); // 0 leaf, 1 twig, 2 bloom, 3 red
  const r = mulberry(kind.length * 977 + kind.charCodeAt(0));
  const put = (x: number, y: number, t: number, rp = 0) => { x = Math.round(x); y = Math.round(y); if (x < 1 || y < 1 || x >= S - 1 || y >= S - 1) return; const i = y * S + x; tone[i] = clamp(t, 0, 5); ramp[i] = rp; };
  const line = (x0: number, y0: number, x1: number, y1: number, t: number, w = 1, rp = 1) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)); for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * (i / n), y = y0 + (y1 - y0) * (i / n); put(x, y, t, rp); if (w > 1) put(x + 1, y, t, rp); } };
  const LX = -0.6, LY = -0.8; // light from the top left
  const leaf = (x: number, y: number, bx: number, by: number, w: number, sh: number, rp: number) => {
    const dx = bx - x, dy = by - y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const litSide = Math.sign(nx * LX + ny * LY) || 1;
    for (let py = Math.floor(Math.min(y, by) - w - 2); py <= Math.max(y, by) + w + 2; py++) for (let px = Math.floor(Math.min(x, bx) - w - 2); px <= Math.max(x, bx) + w + 2; px++) {
      const qx = px + 0.5 - x, qy = py + 0.5 - y; const t = (qx * ux + qy * uy) / len; if (t < 0 || t > 1) continue;
      const d = qx * nx + qy * ny; const hw = w * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)), L.round ? 0.35 : 0.7) * (L.round ? 1.25 : 1);
      if (Math.abs(d) > hw) continue;
      let tt = Math.sign(d) === litSide ? 4 : 2; if (Math.abs(d) < 0.55 && t < 0.9) tt = 3; if (t > 0.78 && Math.sign(d) === litSide) tt = 5;
      if (Math.abs(d) > hw - 0.9 && Math.sign(d) !== litSide) tt = 1;
      put(px, py, tt + sh, rp);
    }
  };
  if (L.fern) { // fronds: a rachis with paired leaflets, tapering
    for (let i = 0; i < L.n; i++) {
      const a = (i / L.n) * Math.PI * 2 + r() * 0.4, len = 24 + r() * 5; const ex = c + Math.cos(a) * len, ey = c + Math.sin(a) * len;
      const n = Math.ceil(len); for (let k = 0; k <= n; k++) { const u = k / n; const px = c + (ex - c) * u, py = c + (ey - c) * u; put(px, py, 2); if (k % 2 === 0 && k > 1) for (const sd of [-1, 1]) { const b = a + sd * 1.15; const ll = 5.5 * (1 - u * 0.75); for (let q = 1; q <= ll; q++) put(px + Math.cos(b) * q, py + Math.sin(b) * q, (sd * (Math.cos(b) * LX + Math.sin(b) * LY) > 0 ? 4 : 2) + (q >= ll - 0.5 ? 1 : 0)); } }
    }
  } else {
    const twigs: [number, number][] = []; for (let i = 0; i < 6; i++) twigs.push([(i / 6) * Math.PI * 2 + r() * 0.6, 21 + r() * 6]);
    for (const [a, len] of twigs) line(c, c, c + Math.cos(a) * len, c + Math.sin(a) * len, 1, 2, 1);
    const lv: [number, number, number, number, number][] = [];
    for (let i = 0; i < L.n; i++) { const [a, len] = twigs[i % twigs.length]; const t = 0.15 + Math.sqrt(r()) * 0.85; const aa = a + (r() - 0.5) * 0.9; const x = c + Math.cos(aa) * len * t + (r() - 0.5) * 3, y = c + Math.sin(aa) * len * t + (r() - 0.5) * 3; const la = a + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.7); lv.push([x, y, la, L.len![0] + r() * (L.len![1] - L.len![0]), r() < (L.red ?? 0) ? 3 : 0]); }
    lv.sort((p, q) => (q[0] + q[1]) - (p[0] + p[1])); // bottom-right first: the lit top-left leaves land on top
    lv.forEach(([x, y, a, ln, rp], i) => leaf(x, y, x + Math.cos(a) * ln, y + Math.sin(a) * ln, L.w!, i < lv.length * 0.4 ? -1 : 0, rp));
  }
  if (L.bloom) for (let i = 0; i < (L.bloomN ?? 6); i++) { // 5-petal blossoms
    const a = r() * 6.28, d = 6 + r() * 18; const x = Math.round(c + Math.cos(a) * d), y = Math.round(c + Math.sin(a) * d);
    for (const [ox, oy, t] of [[0, -2, 2], [-2, -1, 2], [2, -1, 1], [-1, 1, 1], [1, 1, 1], [0, -1, 2], [-1, 0, 2], [1, 0, 1], [0, 1, 1], [-1, -1, 2], [1, -1, 2]] as const) put(x + ox, y + oy, t, 2);
    put(x, y, 3, 2);
  }
  // colours + tinted outline (shade side darker)
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d')!; const id = g.createImageData(S, S); const D = id.data;
  const RA = L.R.map(rgb), TW = TWIG.map(rgb), BL = (L.bloom ?? ['#000000', '#ffffff', '#ffffff', '#ffffff']).map(rgb), RED = ['#3a0c08', '#6a1a0c', '#a03418', '#c85a24', '#e88a3a', '#ffc070'].map(rgb);
  for (let i = 0; i < S * S; i++) {
    const t = tone[i]; let col: number[] | null = null;
    if (t >= 0) col = ramp[i] === 1 ? TW[Math.min(2, t)] : ramp[i] === 2 ? (t === 3 ? BL[3] : BL[t]) : ramp[i] === 3 ? RED[t] : RA[t];
    else { const x = i % S, y = (i / S) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = (y + dy) * S + x + dx; if (tone[j] >= 0 && ramp[j] !== 1) { col = ramp[j] === 2 ? BL[0] : RA[dy < 0 || dx < 0 ? 0 : 1]; break; } } }
    if (col) { D[i * 4] = col[0]; D[i * 4 + 1] = col[1]; D[i * 4 + 2] = col[2]; D[i * 4 + 3] = 255; }
  }
  g.putImageData(id, 0, 0); return pixTex('leaf:' + kind, cv, false);
}
/** 32x64 pixel bark: vertical furrows and ridges with lit edges, a few cross cracks */
export function barkTex(kind: string): THREE.Texture {
  const hit = TEX.get('bark:' + kind); if (hit) return hit;
  const P = (BARK[kind] ?? BARK.brown).map(rgb); const W = 32, H = 64; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!; const id = g.createImageData(W, H); const D = id.data; const r = mulberry(kind.length * 31 + 7);
  const col = Array.from({ length: W }, () => r());
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const wob = Math.round(Math.sin(y * 0.19 + col[(x >> 2) % W] * 6) * 1.4); const xx = (x + wob + W) % W; const band = xx % 8;
    let t = band === 0 ? 0 : band === 1 ? 1 : band === 2 ? 4 : band < 5 ? 3 : 2; if (r() < 0.08) t += r() < 0.5 ? -1 : 1;
    if ((y + (x >> 3) * 11) % 23 === 0 && band > 2) t = 1;
    const c = P[clamp(t, 0, 5)]; const i = (y * W + x) * 4; D[i] = c[0]; D[i + 1] = c[1]; D[i + 2] = c[2]; D[i + 3] = 255;
  }
  g.putImageData(id, 0, 0); return pixTex('bark:' + kind, cv, true);
}

// ---------------------------------------------------------------- materials (wood and leaves sway together)
const SWAY = /* glsl */`
  mat4 swIM = mat4(1.0);
  #ifdef USE_INSTANCING
  swIM = instanceMatrix;
  #endif
  vec4 swRoot = modelMatrix * swIM * vec4(0.0, 0.0, 0.0, 1.0);
  vec4 swW = modelMatrix * swIM * vec4(transformed, 1.0);
  float swH = max(0.0, swW.y - swRoot.y); float swPh = dot(swRoot.xz, vec2(0.37, 0.23));
  float swAmp = clamp(uWindStr + uGust, 0.0, 1.6) * 1.6;
  float swGust = pow(0.5 + 0.5 * sin(dot(swRoot.xz, uWindDir) * 0.12 - uTime * 0.9), 3.0);
  vec2 swOff = uWindDir * (0.35 + swGust * 1.1) * 0.002 * uSway + vec2(sin(uTime * 1.3 + swPh), cos(uTime * 1.1 + swPh * 1.3)) * 0.001 * uSway;
  swW.xz += swOff * swH * swH * swAmp;
  #ifdef SW_FLUTTER
  float swF = aWind * swAmp * (0.6 + swGust);
  swW.xyz += vec3(sin(uTime * 5.3 + swW.x * 3.1 + swW.y * 2.3), sin(uTime * 4.1 + swW.z * 2.7) * 0.6, cos(uTime * 4.7 + swW.y * 3.3 + swW.z * 1.7)) * 0.022 * swF;
  #endif
  vec4 mvPosition = viewMatrix * swW; gl_Position = projectionMatrix * mvPosition;`;
const MATS = new Map<string, THREE.MeshStandardMaterial>();
function swayMat(key: string, params: THREE.MeshStandardMaterialParameters, o: { flutter?: boolean; foliage?: boolean; sway?: number } = {}) {
  const k = key + '|' + (o.sway ?? 1); const hit = MATS.get(k); if (hit) return hit;
  hookWind();
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, flatShading: !o.foliage, ...params });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: WIND.time, uWindDir: WIND.dir, uWindStr: WIND.strength, uGust: WIND.gust, uSway: { value: o.sway ?? 1 } });
    sh.vertexShader = (o.flutter ? '#define SW_FLUTTER\n' : '') + 'uniform float uTime; uniform vec2 uWindDir; uniform float uWindStr; uniform float uGust; uniform float uSway; attribute float aWind;\n' + sh.vertexShader.replace('#include <project_vertex>', SWAY);
    if (o.foliage) sh.fragmentShader = sh.fragmentShader
      .replace('#include <alphatest_fragment>', 'diffuseColor.a = clamp((diffuseColor.a - 0.5) / max(fwidth(diffuseColor.a), 1e-4) + 0.5, 0.0, 1.0); if (diffuseColor.a < 0.5) discard;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);');
  };
  m.customProgramCacheKey = () => 'grove|' + (o.flutter ? 'f' : '') + (o.foliage ? 'l' : '');
  keepPatch(m); MATS.set(k, m); return m;
}
export const foliageMat = (kind: string) => { const m = swayMat('leaf:' + kind, { map: leafTex(kind), alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true, roughness: 0.85 }, { flutter: true, foliage: true }); m.userData.foliage = true; m.name = 'leaf:' + kind; return m; };
export const woodMat = (kind: string) => swayMat('wood:' + kind, { map: barkTex(kind), vertexColors: true });

// ---------------------------------------------------------------- species
interface TreeOut { wood: THREE.BufferGeometry | null; leaves: THREE.BufferGeometry; leaf: string; bark: string }
const centre = (tips: THREE.Vector3[], dy: number) => { const c = tips.reduce((s, p) => s.add(p), V()).multiplyScalar(1 / tips.length); c.y -= dy; return c; };
const TREE: Record<string, (r: R, lod: number) => TreeOut> = {
  kapok(r, lod) { // jungle giant: tall buttressed trunk, limbs spreading high, a broad dark crown
    const W = new Acc(), F = new Acc(); const sd = lod ? 5 : 7; const tips: THREE.Vector3[] = [];
    const tr = grow(W, r, V(), V((r() - 0.5) * 0.15, 1, (r() - 0.5) * 0.15), 3.6 + r() * 1.2, 0.5, 0.3, 7, { bend: 0.06, sides: sd, gnarl: 0.1, flare: 1.1 });
    const nL = 4 + Math.floor(r() * 2);
    for (let i = 0; i < nL; i++) {
      const a = at(tr, 0.7 + (i / nL) * 0.3); const L = grow(W, r, a.p, spread(a.d, 0.75 + r() * 0.35, r, (i / nL) * 6.28 * 1.618), 2.2 + r() * 1.0, a.r * 0.6, 0.07, 5, { bend: 0.16, up: 0.03, sides: sd - 2 });
      for (let k = 0; k < 2 + (r() < 0.5 ? 1 : 0); k++) { const b = at(L, 0.45 + k * 0.25); const tw = grow(W, r, b.p, spread(b.d, 0.55 + r() * 0.4, r), 1.0 + r() * 0.6, b.r * 0.66, 0.03, 3, { bend: 0.25, up: 0.08, sides: 4 }); tips.push(tw.pts[tw.pts.length - 1]); }
      tips.push(L.pts[L.pts.length - 1]);
    }
    const cc = centre(tips, 0.6);
    for (const t of tips) clump(F, t, V(1.5, 0.95, 1.5).multiplyScalar(0.85 + r() * 0.3), lod ? 12 : 30, lod ? 2.1 : 1.5, cc, r, { flat: true, lit: 0.5 });
    return { wood: W.geo(), leaves: F.geo(), leaf: 'jungle', bark: 'grey' };
  },
  almond(r, lod) { // tropical almond: straight trunk, tiers of horizontal branches, flat pagoda layers of big leaves
    const W = new Acc(), F = new Acc(); const sd = lod ? 5 : 7; const H = 4.2 + r() * 1.6;
    const tr = grow(W, r, V(), V((r() - 0.5) * 0.12, 1, (r() - 0.5) * 0.12), H, 0.26, 0.06, 7, { bend: 0.05, sides: sd, flare: 0.4 });
    const tiers = 3 + (r() < 0.5 ? 1 : 0);
    for (let k = 0; k < tiers; k++) {
      const u = 0.42 + (k / tiers) * 0.55; const a = at(tr, u); const len = (1 - u) * 3.2 + 0.9; const nb = 4 + (r() < 0.5 ? 1 : 0); const ph = r() * 6.28; const ccx = a.p.clone().add(V(0, -0.4, 0));
      for (let j = 0; j < nb; j++) {
        const az = ph + (j / nb) * 6.28; const d = V(Math.cos(az), 0.12 + r() * 0.1, Math.sin(az)).normalize();
        const b = grow(W, r, a.p, d, len, Math.max(0.03, a.r * 0.5), 0.02, 3, { bend: 0.06, up: 0.02, sides: 4 });
        clump(F, b.pts[b.pts.length - 1].clone().add(V(0, 0.15, 0)), V(len * 0.55, 0.3, len * 0.55), lod ? 6 : 13, lod ? 1.7 : 1.25, ccx, r, { flat: true, lit: 0.4 });
      }
    }
    clump(F, at(tr, 1).p.clone().add(V(0, 0.2, 0)), V(0.8, 0.45, 0.8), lod ? 5 : 10, 1.2, at(tr, 0.9).p, r, { lit: 0.5 });
    return { wood: W.geo(), leaves: F.geo(), leaf: 'almond', bark: 'brown' };
  },
  seagrape(r, lod) { // gnarled, leaning, low and spreading: round leathery leaves
    const W = new Acc(), F = new Acc(); const sd = lod ? 5 : 7; const tips: THREE.Vector3[] = [];
    const tr = grow(W, r, V(), V((r() - 0.5) * 0.9, 1, (r() - 0.5) * 0.9), 1.2 + r() * 0.5, 0.2, 0.13, 5, { bend: 0.25, sides: sd, gnarl: 0.3, flare: 0.4 });
    const nL = 3 + (r() < 0.6 ? 1 : 0);
    for (let i = 0; i < nL; i++) {
      const a = at(tr, 0.7 + r() * 0.3); const L = grow(W, r, a.p, spread(a.d, 0.7 + r() * 0.4, r, (i / nL) * 6.28 + r()), 1.3 + r() * 0.8, a.r * 0.75, 0.05, 4, { bend: 0.3, up: 0.02, sides: sd - 2, gnarl: 0.2 });
      for (let k = 0; k < 2; k++) { const b = at(L, 0.4 + k * 0.3); const tw = grow(W, r, b.p, spread(b.d, 0.6 + r() * 0.4, r), 0.6 + r() * 0.5, b.r * 0.7, 0.02, 3, { bend: 0.3, up: 0.1, sides: 4 }); tips.push(tw.pts[tw.pts.length - 1]); }
      tips.push(L.pts[L.pts.length - 1]);
    }
    const cc = centre(tips, 0.35);
    for (const t of tips) clump(F, t, V(0.95, 0.65, 0.95).multiplyScalar(0.85 + r() * 0.3), lod ? 11 : 24, lod ? 1.6 : 1.15, cc, r);
    return { wood: W.geo(), leaves: F.geo(), leaf: 'seagrape', bark: 'red' };
  },
  frangipani(r, lod) { // candelabra: a short trunk forking into thick blunt upturned branches, leaves and blossoms at the tips
    const W = new Acc(), F = new Acc(); const tips: THREE.Vector3[] = []; const sd = lod ? 5 : 6;
    const fork = (p: THREE.Vector3, d: THREE.Vector3, len: number, rad: number, depth: number) => {
      const b = grow(W, r, p, d, len, rad, rad * 0.78, 3, { bend: 0.12, up: 0.12, sides: sd }); const e = b.pts[b.pts.length - 1];
      if (depth <= 0) { tips.push(e); return; } const n = 2 + (r() < 0.35 ? 1 : 0);
      for (let i = 0; i < n; i++) fork(e, spread(V(0, 1, 0), 0.45 + r() * 0.35, r, (i / n) * 6.28 + r()), len * (0.78 + r() * 0.15), rad * 0.72, depth - 1);
    };
    fork(V(), V((r() - 0.5) * 0.2, 1, (r() - 0.5) * 0.2), 1.1 + r() * 0.4, 0.16, 2);
    const cc = centre(tips, 0.3);
    for (const t of tips) clump(F, t.clone().add(V(0, 0.12, 0)), V(0.55, 0.35, 0.55), lod ? 5 : 10, lod ? 1.2 : 0.95, cc, r, { lit: 0.55 });
    return { wood: W.geo(), leaves: F.geo(), leaf: 'frangi', bark: 'pale' };
  },
};
const BUSH: Record<string, (r: R, lod: number) => TreeOut> = {};
const bush = (leaf: string, size: number, bark = 'brown') => (r: R, lod: number): TreeOut => {
  const W = new Acc(), F = new Acc(); const n = 3 + Math.floor(r() * 3); const cc = V(0, 0.25 * size, 0);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.28 + r(), d = (0.25 + r() * 0.35) * size; const top = V(Math.cos(a) * d, (0.45 + r() * 0.35) * size, Math.sin(a) * d);
    if (!lod) grow(W, r, V(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05), top.clone().normalize(), top.length() * 0.85, 0.035 * size, 0.012, 3, { bend: 0.2, sides: 4 });
    clump(F, top, V(0.6, 0.46, 0.6).multiplyScalar(size * (0.85 + r() * 0.3)), lod ? 10 : 22, (lod ? 1.05 : 0.8) * size, cc, r, { lit: 0.55 });
  }
  return { wood: W.count ? W.geo() : null, leaves: F.geo(), leaf, bark };
};
Object.assign(BUSH, { hibiscus: bush('hibiscus', 1.15), bougain: bush('bougain', 1.05), shrub: bush('shrub', 0.95), grapebush: bush('seagrape', 1.0, 'red') });
BUSH.fern = (r, lod) => { const F = new Acc(); const cc = V(0, 0.05, 0); for (let i = 0; i < (lod ? 4 : 7); i++) { const a = (i / 7) * 6.28 + r() * 0.5; clump(F, V(Math.cos(a) * 0.25, 0.28 + r() * 0.12, Math.sin(a) * 0.25), V(0.45, 0.22, 0.45), lod ? 3 : 5, 0.9, cc, r, { lit: 0.5 }); } return { wood: null, leaves: F.geo(), leaf: 'fern', bark: 'brown' }; };
export const TREE_KINDS = Object.keys(TREE), BUSH_KINDS = Object.keys(BUSH);
export type GroveKind = 'kapok' | 'almond' | 'seagrape' | 'frangipani' | 'hibiscus' | 'bougain' | 'shrub' | 'grapebush' | 'fern';
const GEO = new Map<string, TreeOut & { h: number }>(); const VARIANTS = 3;
export function treeGeo(kind: string, v: number, lod: number) {
  const key = kind + '|' + v + '|' + lod; const hit = GEO.get(key); if (hit) return hit;
  const fn = TREE[kind] ?? BUSH[kind] ?? BUSH.shrub; const out = fn(mulberry(1009 + v * 7717 + kind.length * 131 + kind.charCodeAt(1) * 17), lod);
  out.leaves.computeBoundingBox(); const h = Math.max(out.leaves.boundingBox!.max.y, out.wood?.boundingBox?.max.y ?? 0);
  const o = { ...out, h }; GEO.set(key, o); return o;
}

/** Instanced woods: add trees / bushes, then build() one pair of InstancedMeshes per species x variant x LOD. */
export class Grove {
  list: { kind: string; x: number; y: number; z: number; s: number; ry: number; lod: number; v: number; tint?: string }[] = [];
  constructor(public shadows = true) {}
  add(kind: string, x: number, y: number, z: number, o: { s?: number; ry?: number; lod?: number; v?: number; tint?: string } = {}) {
    this.list.push({ kind, x, y, z, s: o.s ?? 1, ry: o.ry ?? ((x * 12.9898 + z * 78.233) % 6.28), lod: o.lod ?? 0, v: o.v ?? Math.abs(Math.floor(x * 3.1 + z * 7.7)) % VARIANTS, tint: o.tint });
  }
  build(): THREE.Group {
    const g = new THREE.Group(); g.name = 'grove'; const groups = new Map<string, Grove['list']>();
    for (const it of this.list) { const k = it.kind + '|' + it.v + '|' + it.lod; (groups.get(k) ?? groups.set(k, []).get(k)!).push(it); }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V(), p = V(), col = new THREE.Color(), up = V(0, 1, 0);
    for (const [k, items] of groups) {
      const [kind, v, lod] = k.split('|'); const geo = treeGeo(kind, +v, +lod);
      const mk = (geom: THREE.BufferGeometry, mat: THREE.Material, wood: boolean) => {
        const im = new THREE.InstancedMesh(geom, mat, items.length);
        items.forEach((it, i) => { q.setFromAxisAngle(up, it.ry); m4.compose(p.set(it.x, it.y, it.z), q, s.setScalar(it.s)); im.setMatrixAt(i, m4); const j = Math.sin(it.x * 7.1 + it.z * 3.3) * 0.5 + 0.5; col.setRGB(1, 1, 1).offsetHSL((j - 0.5) * 0.04, (j - 0.5) * 0.1, (j - 0.5) * 0.08); if (it.tint) col.multiply(C(it.tint)); im.setColorAt(i, col); });
        im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = this.shadows && +lod === 0; im.receiveShadow = wood; im.name = (wood ? 'wood:' : 'leaves:') + kind;
        if (!wood || +lod) im.userData.noInk = true; g.add(im); return im;
      };
      if (geo.wood) mk(geo.wood, woodMat(geo.bark), true); mk(geo.leaves, foliageMat(geo.leaf), false);
    }
    return g;
  }
}

// ---------------------------------------------------------------- 3D flowers (instanced, nodding in the wind)
function stem(A: Acc, h: number, col: string, o: { r0?: number; bend?: number; seed?: number } = {}) { const r = mulberry(o.seed ?? 1); const pts: THREE.Vector3[] = []; const rads: number[] = []; for (let i = 0; i <= 5; i++) { const t = i / 5; pts.push(V(Math.sin(t * 2.2 + r()) * (o.bend ?? 0.08) * t, h * t, Math.cos(t * 1.7) * (o.bend ?? 0.08) * 0.4 * t)); rads.push((o.r0 ?? 0.022) * (1 - t * 0.4)); } tube(A, pts, rads, 5, { col: C(col), uRep: 1, vRep: 1 }); return pts[pts.length - 1]; }
function blade(A: Acc, base: THREE.Vector3, dir: THREE.Vector3, len: number, w: number, colA: string, colB: string, segs = 3, up = 0.4) {
  const side = V().crossVectors(dir, V(0, 1, 0)).normalize(); if (side.lengthSq() < 0.1) side.set(1, 0, 0); const n = V().crossVectors(side, dir).normalize(); const b0 = A.count;
  for (let i = 0; i <= segs; i++) { const t = i / segs; const ww = w * Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.05)); const c = base.clone().addScaledVector(dir, len * t).add(V(0, up * len * t * (1 - t), 0)); A.vert(c.clone().addScaledVector(side, -ww), n, 0, t, C(colA)); A.vert(c, n, 0.5, t, C(colB)); A.vert(c.clone().addScaledVector(side, ww), n, 1, t, C(colB)); if (i < segs) { const a = b0 + i * 3; A.quad(a, a + 3, a + 4, a + 1); A.quad(a + 1, a + 4, a + 5, a + 2); } }
}
function petal(A: Acc, ctr: THREE.Vector3, out: THREE.Vector3, up: THREE.Vector3, Rr: number, wid: number, cup: number, cols: string[], o: { rows?: number; rings?: number; droop?: number; notch?: number } = {}) {
  const rows = o.rows ?? 3, rings = o.rings ?? 3; const side = V().crossVectors(up, out).normalize(); const b0 = A.count;
  for (let i = 0; i <= rings; i++) { const v = i / rings; const band = v < 0.22 ? 0 : v < 0.7 ? 1 : 2;
    for (let j = 0; j <= rows; j++) { const u = (j / rows) * 2 - 1; const ww = wid * Math.sin(Math.PI * (0.18 + v * 0.7)) * (1 - (o.notch ?? 0) * (v > 0.85 ? Math.abs(Math.sin(u * 6)) : 0));
      const p = ctr.clone().addScaledVector(out, Rr * v).addScaledVector(up, cup * v * v - (o.droop ?? 0) * v * v * v + Math.abs(u) * cup * 0.35 * v).addScaledVector(side, u * ww);
      A.vert(p, up.clone().addScaledVector(out, -0.4).normalize(), (u + 1) / 2, v, C(cols[band]), 0); } }
  for (let i = 0; i < rings; i++) for (let j = 0; j < rows; j++) { const a = b0 + i * (rows + 1) + j, b = a + rows + 1; A.quad(a, b, b + 1, a + 1); }
}
function knob(A: Acc, ctr: THREE.Vector3, Rr: number, h: number, cols: string[], n = 8) { const b0 = A.count; A.vert(ctr.clone().add(V(0, h, 0)), V(0, 1, 0), 0.5, 1, C(cols[1])); for (let i = 0; i <= n; i++) { const a = (i / n) * 6.28; A.vert(ctr.clone().add(V(Math.cos(a) * Rr, 0, Math.sin(a) * Rr)), V(Math.cos(a), 0.6, Math.sin(a)).normalize(), i / n, 0, C(cols[0])); } for (let i = 0; i < n; i++) A.i.push(b0, b0 + 1 + i + 1, b0 + 1 + i); }
const LEAF_G = ['#2e6a26', '#58a03a'];
const FLOWER: Record<string, (seed: number) => THREE.BufferGeometry> = {
  hibiscus(seed) { const A = new Acc(); const top = stem(A, 0.8, '#3e7a2c', { seed }); for (let k = 0; k < 3; k++) blade(A, V(0, 0.2 + k * 0.15, 0), V(Math.cos(k * 2.3), 0.4, Math.sin(k * 2.3)).normalize(), 0.26, 0.08, LEAF_G[0], LEAF_G[1]);
    const up = V(0.35, 1, 0.2).normalize(); for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.28; const out = V(Math.cos(a), 0, Math.sin(a)).addScaledVector(up, 0.5).normalize(); petal(A, top, out, up, 0.2, 0.12, 0.08, ['#6a0814', '#d81e2e', '#ff6a52'], { droop: 0.05 }); }
    const sp = top.clone(); blade(A, sp, up, 0.2, 0.012, '#f0d040', '#ffe880', 2, 0); return A.geo(); },
  frangipani(seed) { const A = new Acc(); const top = stem(A, 0.55, '#4e7a3a', { seed, r0: 0.026 }); blade(A, V(0, 0.3, 0), V(0.8, 0.3, 0.2).normalize(), 0.34, 0.07, LEAF_G[0], LEAF_G[1]);
    const up = V(0.1, 1, 0.2).normalize(); for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.28; const out = V(Math.cos(a), 0, Math.sin(a)).addScaledVector(up, 0.15).normalize(); petal(A, top, out, up, 0.13, 0.065, 0.03, ['#ffc838', '#fff4d8', '#ffffff'], { rows: 2, rings: 2, droop: 0.03 }); } return A.geo(); },
  lily(seed) { const A = new Acc(); const top = stem(A, 0.7, '#4e8a40', { seed, r0: 0.02 }); for (let k = 0; k < 4; k++) blade(A, V(0, 0, 0), V(Math.cos(k * 1.6), 1.2, Math.sin(k * 1.6)).normalize(), 0.55, 0.03, LEAF_G[0], LEAF_G[1], 4, 0.1);
    const up = V(0, 1, 0); for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.28; const out = V(Math.cos(a), -0.15, Math.sin(a)).normalize(); petal(A, top, out, up, 0.2, 0.012, 0.06, ['#e8e8e0', '#ffffff', '#ffffff'], { rows: 1, rings: 3, droop: 0.12 }); } knob(A, top, 0.04, 0.03, ['#d8e0c0', '#ffffff'], 6); return A.geo(); },
  marigold(seed) { const A = new Acc(); const top = stem(A, 0.42, '#4a7a30', { seed, r0: 0.016 }); blade(A, V(0, 0.1, 0), V(0.9, 0.3, 0.1).normalize(), 0.2, 0.04, LEAF_G[0], LEAF_G[1]);
    const up = V(0.1, 1, 0.2).normalize(); for (let ring = 0; ring < 2; ring++) for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.28 + ring * 0.35; const out = V(Math.cos(a), 0, Math.sin(a)).addScaledVector(up, 0.3 + ring * 0.5).normalize(); petal(A, top.clone().add(V(0, ring * 0.015, 0)), out, up, 0.08 - ring * 0.02, 0.035, 0.03, ['#c05008', '#f89018', '#ffc838'], { rows: 1, rings: 2, notch: 0.3 }); } knob(A, top.clone().add(V(0, 0.02, 0)), 0.025, 0.02, ['#8a3a08', '#c86010'], 6); return A.geo(); },
  glory(seed) { const A = new Acc(); const top = stem(A, 0.22, '#4a8a3a', { seed, r0: 0.012, bend: 0.12 }); for (let k = 0; k < 3; k++) blade(A, V(0, 0.02, 0), V(Math.cos(k * 2.1), 0.2, Math.sin(k * 2.1)).normalize(), 0.18, 0.07, LEAF_G[0], LEAF_G[1], 2, 0.1);
    const up = V(0.2, 1, 0.1).normalize(); for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.28; const out = V(Math.cos(a), 0, Math.sin(a)).addScaledVector(up, 0.9).normalize(); petal(A, top, out, up, 0.1, 0.07, 0.04, ['#f0e8ff', '#b078e0', '#8a4ad0'], { rows: 2, rings: 2 }); } return A.geo(); },
};
export const FLOWER_KINDS = Object.keys(FLOWER);
const FGEO = new Map<string, THREE.BufferGeometry>(); let FMAT: THREE.MeshStandardMaterial | null = null;
function flowerMat() {
  if (FMAT) return FMAT; hookWind();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: WIND.time, uWindDir: WIND.dir, uWindStr: WIND.strength, uGust: WIND.gust });
    sh.vertexShader = 'uniform float uTime; uniform vec2 uWindDir; uniform float uWindStr; uniform float uGust;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 gr = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); vec4 gw = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
      float gk = clamp(position.y, 0.0, 1.2); gk *= gk; float nod = dot(gr.xz, vec2(3.1, 2.3)); float amp = 0.3 + clamp(uWindStr + uGust, 0.0, 1.6);
      vec2 gb = uWindDir * (0.05 + 0.05 * sin(uTime * 0.8 + dot(gr.xz, uWindDir) * 0.2)) * amp + vec2(sin(uTime * 1.7 + nod), cos(uTime * 1.3 + nod * 1.7)) * 0.05 * amp;
      gw.xz += gb * gk; gw.y -= dot(gb, gb) * gk * 0.42;
      vec4 mvPosition = viewMatrix * gw; gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(normalize(vNormal) * 0.45 + (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => 'grove-flower'; keepPatch(m); FMAT = m; return m;
}
/** spots: [x, y, z, size] -> one InstancedMesh of a flower kind */
export function celFlowers(kind: string, spots: number[][]): THREE.InstancedMesh {
  if (!FGEO.has(kind)) FGEO.set(kind, (FLOWER[kind] ?? FLOWER.hibiscus)(kind.length * 7 + 3));
  const mesh = new THREE.InstancedMesh(FGEO.get(kind)!, flowerMat(), Math.max(1, spots.length)); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = V(), p = V(), c = new THREE.Color(); const r = mulberry(spots.length + kind.length);
  spots.forEach(([x, y, z, h], i) => { q.setFromEuler(e.set((r() - 0.5) * 0.2, r() * 6.28, (r() - 0.5) * 0.2)); m4.compose(p.set(x, y, z), q, s.setScalar(h)); mesh.setMatrixAt(i, m4); c.setRGB(1, 1, 1).offsetHSL((r() - 0.5) * 0.03, 0, (r() - 0.5) * 0.08); mesh.setColorAt(i, c); });
  if (!spots.length) { mesh.setColorAt(0, c.setRGB(1, 1, 1)); mesh.count = 0; }
  mesh.instanceMatrix.needsUpdate = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.userData.noInk = true; mesh.name = 'flowers:' + kind; return mesh;
}
// ---------------------------------------------------------------- water plants
let PADG: THREE.BufferGeometry | null = null, LILYG: THREE.BufferGeometry | null = null;
function padGeometry() { const A = new Acc(); const n = 24, notch = 0.32; A.vert(V(0, 0.012, 0), V(0, 1, 0), 0.5, 0.5, C('#7ab848'));
  for (let i = 0; i <= n; i++) { const a = notch / 2 + (i / n) * (6.28 - notch); A.vert(V(Math.cos(a) * 0.62, 0.006, Math.sin(a) * 0.62), V(0, 1, 0), 0, 0, C(i % 2 ? '#4e8a30' : '#62a03a')); A.vert(V(Math.cos(a), 0.03, Math.sin(a)), V(Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3).normalize(), 0, 0, C('#a8d468')); }
  for (let i = 0; i < n; i++) { const a = 1 + i * 2, b = a + 2; A.i.push(0, b, a); A.quad(a, b, b + 1, a + 1); } return A.geo(); }
function lilyGeometry() { const A = new Acc(); const ctr = V(0, 0.03, 0); const up = V(0, 1, 0); for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.28; petal(A, ctr, V(Math.cos(a), 0.15, Math.sin(a)).normalize(), up, 0.2, 0.07, 0.04, ['#e8a0b8', '#ffd0dc', '#fff4f6'], { rows: 2, rings: 2 }); } knob(A, ctr.clone().add(V(0, 0.04, 0)), 0.04, 0.03, ['#e8a010', '#ffd040'], 6); return A.geo(); }
/** spots: [x, y, z, size] -> pads, some with water lilies (tide pools, lagoons) */
export function lilyPads(spots: number[][], bloom = 0.25): THREE.Group {
  PADG ??= padGeometry(); LILYG ??= lilyGeometry(); const g = new THREE.Group(); g.name = 'lilyPads';
  const mk = (geo: THREE.BufferGeometry, list: number[][]) => { const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, metalness: 0, flatShading: true }); const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V(), p = V(); list.forEach(([x, y, z, sz], i) => { q.setFromAxisAngle(V(0, 1, 0), x * 3.7 + z * 1.3); m4.compose(p.set(x, y, z), q, s.setScalar(sz)); im.setMatrixAt(i, m4); }); if (!list.length) im.count = 0; im.receiveShadow = true; im.computeBoundingSphere(); g.add(im); return im; };
  mk(PADG, spots); const fl = mk(LILYG, spots.filter((_, i) => (i * 0.618) % 1 < bloom).map(([x, y, z, sz]) => [x + 0.08 * sz, y + 0.01, z, sz * 0.8])); fl.userData.noInk = true; return g;
}
/** reeds (marsh celGrass) standing in shallows and wet hollows */
export function reeds(spots: number[][]): THREE.Group { return celGrass(spots.map(([x, y, z, h]) => [x, y, z, h, 0.2, 0.9]), { pal: GRASS_PAL.marsh, blades: 6, width: 0.035, lean: 0.12, flex: 0.45, name: 'reeds', seed: 11 }); }
