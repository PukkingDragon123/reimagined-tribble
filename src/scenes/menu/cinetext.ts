// Forged Alagard lettering as real 3D type (port of the owner's Lerfolese src/ui3d/cinetext.js): Alagard is rasterised at
// its native 16 px grid, the pixel outline is traced into contours, the stair-steps of diagonals / curves are cut into
// clean facets, and the outline is extruded with a true 45-degree bevel over a dark backing plate (the ink edge).
// Matte house styles (nothing shiny): forged bronze, black iron, carved stone that glows faintly, ivory for small labels.
// The letters carry a little key / rim / travelling-shimmer light of their own so they read in any scene.
//
//   await fontsReady;  const T = cineText('Codex', { height: 0.15, style: 'forged' });  T.userData.size -> [w, h]
//   T.userData.U: { uKeyDir, uSweep, uShine, uRim, uGlow }  (animate the shimmer / glow)
import * as THREE from 'three';

export interface CineStyle { face: string; wall: string; back: string; metal: number; rough: number; top: number; bot: number; key: [number, number, number]; rim: [number, number, number]; glow: string; spec: number }
export const CINE: Record<string, CineStyle> = {
  /** cast bronze, rubbed matte by hands and weather */
  forged: { face: '#d9a54e', wall: '#6e3e14', back: '#100603', metal: 0.35, rough: 0.62, top: 1.16, bot: 0.55, key: [1.0, 0.84, 0.6], rim: [0.6, 0.7, 1.0], glow: '#ff9a3a', spec: 0.45 },
  /** blacksmith's iron, warm where the light rakes it */
  iron: { face: '#8a8278', wall: '#2c2824', back: '#070605', metal: 0.3, rough: 0.7, top: 1.15, bot: 0.55, key: [1.0, 0.86, 0.66], rim: [0.6, 0.7, 1.0], glow: '#ffb060', spec: 0.35 },
  /** letters cut into the Ledgerstone; the cuts hold a pale old light */
  carved: { face: '#e6dcc4', wall: '#3e362e', back: '#0a0908', metal: 0, rough: 0.9, top: 1.12, bot: 0.66, key: [0.9, 0.92, 1.0], rim: [0.62, 0.7, 1.0], glow: '#f3e2b0', spec: 0.2 },
  /** small captions */
  ivory: { face: '#efe2c6', wall: '#7a6448', back: '#140e08', metal: 0, rough: 0.8, top: 1.1, bot: 0.68, key: [1.0, 0.9, 0.74], rim: [0.6, 0.7, 1.0], glow: '#ffe0a0', spec: 0.3 },
};

// ---------------------------------------------------------------- Alagard at its native grid -> binary mask
interface Mask { w: number; top: number; bot: number; on(x: number, y: number): boolean }
const mCanvas = document.createElement('canvas'); const mCtx = mCanvas.getContext('2d', { willReadFrequently: true })!;
function mask(str: string): Mask {
  const size = 16; mCtx.font = `${size}px Alagard`;
  const w = Math.ceil(mCtx.measureText(str).width) + 8, h = Math.ceil(size * 1.6) + 4, by = Math.ceil(size * 1.15);
  mCanvas.width = w; mCanvas.height = h;
  mCtx.font = `${size}px Alagard`; mCtx.textBaseline = 'alphabetic'; mCtx.fillStyle = '#fff'; mCtx.clearRect(0, 0, w, h);
  mCtx.fillText(str, 2, by);
  const id = mCtx.getImageData(0, 0, w, h).data; const bits = new Uint8Array(w * h); let x1 = 0;
  for (let i = 0; i < w * h; i++) if (id[i * 4 + 3] >= 120) { bits[i] = 1; x1 = Math.max(x1, i % w); }
  return { w: Math.max(0, x1 - 1), top: -by, bot: h - by, on: (x, y) => { x += 2; y += by; return x >= 0 && y >= 0 && x < w && y < h && bits[y * w + x] === 1; } };
}

// ---------------------------------------------------------------- mask -> 2x grid (diagonal touches bridged) -> contours
type Pt = [number, number];
function grid2(str: string) {
  const m = mask(str); const pad = 2; const W = m.w + 4 + pad * 2, H = m.bot - m.top + pad * 2;
  const A: Uint8Array[] = []; let top = H, bot = -1, left = W, right = -1;
  for (let y = 0; y < H; y++) { const row = new Uint8Array(W); for (let x = 0; x < W; x++) if (m.on(x - pad, y + m.top - pad)) { row[x] = 1; top = Math.min(top, y); bot = Math.max(bot, y); left = Math.min(left, x); right = Math.max(right, x); } A.push(row); }
  if (bot < 0) return null;
  const W2 = W * 2, H2 = H * 2; const G = Array.from({ length: H2 }, (_, y) => { const r = new Uint8Array(W2); for (let x = 0; x < W2; x++) r[x] = A[y >> 1][x >> 1]; return r; });
  const a = (x: number, y: number) => (y >= 0 && y < H && x >= 0 && x < W ? A[y][x] : 0);
  for (let y = 1; y < H; y++) for (let x = 1; x < W; x++) {
    const tl = a(x - 1, y - 1), tr = a(x, y - 1), bl = a(x - 1, y), br = a(x, y);
    if (tl && br && !tr && !bl) { G[2 * y - 1][2 * x] = 1; G[2 * y][2 * x - 1] = 1; } else if (tr && bl && !tl && !br) { G[2 * y - 1][2 * x - 1] = 1; G[2 * y][2 * x] = 1; }
  }
  return { G, W2, H2, box: [left * 2, top * 2, (right + 1) * 2, (bot + 1) * 2] as [number, number, number, number] };
}
function dilate2(G: Uint8Array[]) { return G.map((row, y) => row.map((v, x) => { if (v) return 1; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (G[y + dy]?.[x + dx]) return 1; return 0; })); }
function trace(G: Uint8Array[], W: number, H: number): Pt[][] {
  const out = new Map<number, Pt[]>(); const key = (x: number, y: number) => y * (W + 2) + x; const f = (x: number, y: number) => y >= 0 && y < H && x >= 0 && x < W && G[y][x];
  const edge = (x0: number, y0: number, x1: number, y1: number) => { const k = key(x0, y0); let l = out.get(k); if (!l) { l = []; out.set(k, l); } l.push([x1, y1]); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!G[y][x]) continue;
    if (!f(x, y - 1)) edge(x, y, x + 1, y); if (!f(x + 1, y)) edge(x + 1, y, x + 1, y + 1); if (!f(x, y + 1)) edge(x + 1, y + 1, x, y + 1); if (!f(x - 1, y)) edge(x, y + 1, x, y);
  }
  const loops: Pt[][] = [];
  for (const [k0, list] of out) while (list.length) {
    const sx = k0 % (W + 2), sy = Math.floor(k0 / (W + 2)); const pts: Pt[] = [[sx, sy]]; let [cx, cy] = list.pop()!; let guard = 0;
    while (!(cx === sx && cy === sy) && guard++ < 100000) { pts.push([cx, cy]); const l = out.get(key(cx, cy)); if (!l || !l.length) break; [cx, cy] = l.pop()!; }
    loops.push(simplify(pts));
  }
  return loops.filter((l) => l.length >= 3);
}
function simplify(p: Pt[]): Pt[] { const o: Pt[] = []; const n = p.length; for (let i = 0; i < n; i++) { const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n]; const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(cr) > 1e-9) o.push(b); } return o; }
/** pixel stairs -> facets: an edge between two opposite turns is a step (cut to its midpoint); other corners get a chamfer */
function facetize(p: Pt[], C = 0.55): Pt[] {
  const n = p.length; if (n < 4) return p;
  const turn = (i: number) => { const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n]; return Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])); };
  const T = p.map((_, i) => turn(i)); const L = p.map((a, i) => { const b = p[(i + 1) % n]; return Math.hypot(b[0] - a[0], b[1] - a[1]); });
  const cut = (i: number) => (T[i] !== T[(i + 1) % n] ? Math.min(L[i] / 2, 1.0) : Math.min(L[i] * 0.25, C));
  const o: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n]; const li = L[(i - 1 + n) % n], lo = L[i]; const di = cut((i - 1 + n) % n), dout = cut(i);
    o.push([b[0] - ((b[0] - a[0]) / li) * di, b[1] - ((b[1] - a[1]) / li) * di]); o.push([b[0] + ((c[0] - b[0]) / lo) * dout, b[1] + ((c[1] - b[1]) / lo) * dout]);
  }
  const d: Pt[] = []; for (const q of o) { const l = d[d.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 1e-6) d.push(q); }
  if (d.length > 1 && Math.hypot(d[0][0] - d[d.length - 1][0], d[0][1] - d[d.length - 1][1]) < 1e-6) d.pop();
  return simplify(d);
}
const area = (p: Pt[]) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
function inside(pt: Pt, poly: Pt[]) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function shapesOf(loops: Pt[][], cx: number, cy: number): THREE.Shape[] {
  const P = loops.map((l) => facetize(l).map(([x, y]) => [x - cx, cy - y] as Pt));
  const outers: Pt[][] = [], holes: Pt[][] = []; for (const p of P) (area(p) < 0 ? outers : holes).push(p);
  const S = outers.map((o) => ({ o, a: Math.abs(area(o)), h: [] as Pt[][] }));
  for (const hh of holes) { let best: (typeof S)[number] | null = null; for (const s of S) if (inside(hh[0], s.o) && (!best || s.a < best.a)) best = s; if (best) best.h.push(hh); }
  return S.map(({ o, h }) => { const s = new THREE.Shape(o.map(([x, y]) => new THREE.Vector2(x, y))); for (const q of h) s.holes.push(new THREE.Path(q.map(([x, y]) => new THREE.Vector2(x, y)))); return s; });
}

// ---------------------------------------------------------------- materials
let grain: THREE.CanvasTexture | null = null;
function hammered() { // hand-pixelled hammered grain (32 x 32, seamless), subtle on the face
  if (grain) return grain;
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d')!;
  const hh = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const v = hh(x, y), w = hh(x * 0.37 + 9, y * 1.3); let l = 236 + (v > 0.86 ? 14 : v < 0.1 ? -18 : 0) + (w > 0.7 ? 5 : 0) + ((x + y * 3) % 11 === 0 ? -8 : 0); l = Math.max(0, Math.min(255, l)); g.fillStyle = `rgb(${l},${l},${l})`; g.fillRect(x, y, 1, 1); }
  grain = new THREE.CanvasTexture(c); grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.magFilter = THREE.NearestFilter; grain.colorSpace = THREE.SRGBColorSpace;
  return grain;
}
type U = Record<'uKeyDir' | 'uSweep' | 'uShine' | 'uRim' | 'uGlow' | 'uW', THREE.IUniform>;
function cineMat(S: CineStyle, Un: U, kind: 'face' | 'wall' | 'back', h0 = 0, h1 = 1) {
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(kind === 'back' ? S.back : kind === 'wall' ? S.wall : S.face), metalness: kind === 'back' ? 0 : kind === 'wall' ? S.metal * 0.55 : S.metal,
    roughness: kind === 'back' ? 0.95 : kind === 'wall' ? Math.min(1, S.rough + 0.2) : S.rough, flatShading: true, map: kind === 'back' ? null : hammered(), envMapIntensity: kind === 'wall' ? 0.3 : 0.7,
  });
  if (kind === 'back') return m;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, Un, {
      uH0: { value: h0 }, uH1: { value: h1 }, uKeyCol: { value: new THREE.Vector3(...S.key) }, uRimCol: { value: new THREE.Vector3(...S.rim) },
      uGlowCol: { value: new THREE.Color(S.glow) }, uTop: { value: S.top }, uBot: { value: S.bot }, uSpec: { value: S.spec },
    });
    sh.vertexShader = 'varying vec3 vOP; varying vec3 vON;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vOP = position; vON = objectNormal;');
    sh.fragmentShader = `uniform vec3 uKeyDir; uniform float uSweep, uShine, uRim, uGlow, uH0, uH1, uTop, uBot, uW, uSpec; uniform vec3 uKeyCol, uRimCol, uGlowCol;
varying vec3 vOP; varying vec3 vON;\n` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float hy = clamp((vOP.y - uH0) / max(1e-4, uH1 - uH0), 0.0, 1.0); float chamf = smoothstep(0.35, 0.65, abs(vON.z)) * (1.0 - step(0.98, abs(vON.z)));
        diffuseColor.rgb *= mix(uBot, uTop, hy) * (1.0 + chamf * ${kind === 'wall' ? '1.4' : '0.0'});`)
      .replace('#include <opaque_fragment>', `
        float kd = max(dot(normal, uKeyDir), 0.0); float rim = pow(1.0 - clamp(abs(normal.z), 0.0, 1.0), 2.2);
        outgoingLight += diffuseColor.rgb * uKeyCol * (kd * 0.5 + pow(kd, 10.0) * uSpec) + uRimCol * rim * uRim * 0.22;
        float sw = vOP.x / max(1e-4, uW) * 1.25 + vOP.y / max(1e-4, uW) * 0.5 - uSweep; float band = exp(-sw * sw * 60.0);
        outgoingLight += diffuseColor.rgb * vec3(1.0, 0.92, 0.75) * band * uShine * 1.4 + uGlowCol * uGlow * (0.35 + 0.65 * hy);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'saltCine:' + kind;
  return m;
}

const geoCache = new Map<string, { body: THREE.ExtrudeGeometry; back: THREE.ExtrudeGeometry | null; w: number; h: number }>();
export interface CineOpts { height?: number; depth?: number; bevel?: number; style?: keyof typeof CINE | CineStyle; backing?: boolean; maxW?: number; glow?: number }
/**
 * cineText(str, opts) -> Group centred on its letters. height = world cap height (Alagard cap = 11 font px);
 * depth / bevel in font px; userData: size [w, h], U (shared uniforms), depth (world).
 */
export function cineText(str: string, o: CineOpts = {}): THREE.Group {
  const { height = 1, depth = 2.4, bevel = 0.24, style = 'forged', backing = true, maxW = Infinity, glow = 0 } = o;
  const S = typeof style === 'string' ? CINE[style] ?? CINE.forged : style;
  const G = new THREE.Group(); G.name = 'cine:' + str;
  const k = depth + '|' + bevel + '|' + backing + '|' + str; let C = geoCache.get(k);
  if (!C) {
    const g2 = grid2(str);
    if (!g2) { G.userData.size = [0.01, 0.01]; G.userData.U = null; return G; }
    const [x0, y0, x1, y1] = g2.box; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; const b2 = bevel * 2;
    const shapes = shapesOf(trace(g2.G, g2.W2, g2.H2), cx, cy);
    const body = new THREE.ExtrudeGeometry(shapes, { depth: Math.max(0.2, depth * 2 - b2), bevelEnabled: b2 > 0, bevelThickness: b2, bevelSize: b2, bevelOffset: -b2, bevelSegments: 1, curveSegments: 1 });
    let back: THREE.ExtrudeGeometry | null = null;
    if (backing) { back = new THREE.ExtrudeGeometry(shapesOf(trace(dilate2(g2.G), g2.W2, g2.H2), cx, cy), { depth: depth * 1.1, bevelEnabled: false, curveSegments: 1 }); back.translate(0, 0, -depth * 0.9); }
    C = { body, back, w: x1 - x0, h: y1 - y0 };
    geoCache.set(k, C);
  }
  let unit = height / 22; if (C.w * unit > maxW) unit = maxW / C.w; // 2x grid: an Alagard cap is 22 half-pixels
  const Un: U = { uKeyDir: { value: new THREE.Vector3(-0.5, 0.55, 0.65).normalize() }, uSweep: { value: -3 }, uShine: { value: 0 }, uRim: { value: 1 }, uGlow: { value: glow }, uW: { value: C.w / 2 } };
  const face = cineMat(S, Un, 'face', -C.h / 2, C.h / 2), wall = cineMat(S, Un, 'wall', -C.h / 2, C.h / 2);
  const tex = face.map; if (tex) tex.repeat.set(1 / 16, 1 / 16);
  const m = new THREE.Mesh(C.body, [face, wall]); m.scale.setScalar(unit); m.castShadow = true; m.receiveShadow = true; G.add(m);
  if (C.back) { const b = new THREE.Mesh(C.back, cineMat(S, Un, 'back')); b.scale.setScalar(unit); b.castShadow = true; G.add(b); }
  G.traverse((ob) => { ob.userData.noInk = true; ob.userData.noStyle = true; }); // own matte forged shading (style pass would drop the shimmer patch)
  G.userData.size = [C.w * unit, C.h * unit]; G.userData.U = Un; G.userData.depth = depth * 2 * unit;
  return G;
}
/** free the per-instance materials of a cineText group (geometry is cached and shared) */
export function disposeCine(G: THREE.Object3D) {
  G.traverse((o) => { const me = o as THREE.Mesh; if (!me.isMesh) return; for (const m of Array.isArray(me.material) ? me.material : [me.material]) m.dispose(); });
  G.removeFromParent();
}
