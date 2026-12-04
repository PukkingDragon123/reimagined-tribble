// CARD ASSETS: the per-type looks (realistic PBR at 1K) and the procedural maps they need.
//   sword   blued steel (iridescent temper) bound over oxblood leather
//   gun     brass fittings on oiled walnut (clearcoat)
//   fist    bandage-wrapped leather with steel knuckle studs
//   animal  tanned hide, raked by claw marks, ivory teeth
//   ship    tarred deck planks, rope trim, iron nails
//   fire    scorched iron with glowing ember cracks
//   water   frosted sea-glass, silver, pearls
//   support aged parchment, gold leaf, a wax seal
// Photo sets: public/ui/pbr/* (UI kit, CC0) and public/cards/pbr/* (src/cards/tools/prep_textures.py, CC0 sources).
// Templates are shared; every card clones the materials it dims / burns (textures stay shared).
import * as THREE from 'three';
import type { SkillType } from '../data/types';

const BASE: string = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
export const url = (p: string) => BASE + p;

export const TYPES: SkillType[] = ['sword', 'gun', 'fist', 'animal', 'ship', 'fire', 'water', 'support'];

export type ShatterKind = 'splinter' | 'powder' | 'burst' | 'claw' | 'planks' | 'burn' | 'splash' | 'tear';
export interface TypeStyle {
  /** the type's name on the card back */
  label: string;
  /** game-icons glyph (public/ui/glyph) on the crest */
  glyph: string;
  /** targeting arc / glints (linear RGB, HDR) */
  accent: [number, number, number];
  /** name lettering: fill colour, engraved (cut in) or embossed (raised), optional glow */
  text: { fill: string; mode: 'engrave' | 'emboss'; glow?: number; metal?: number; rough?: number };
  /** how the frame breaks away when played */
  shatter: ShatterKind;
  /** shard edge colour (the material's cut face) */
  edge: number;
  /** sounds: shatter (one of) */
  sfx: string[];
  /** back panel tint over the parchment */
  backTint: string;
  backInk: string;
}

export const STYLE: Record<SkillType, TypeStyle> = {
  sword: { label: 'Steel', glyph: 'sword', accent: [0.55, 0.75, 1.6], text: { fill: '#e2c47a', mode: 'engrave', metal: 1, rough: 0.35 }, shatter: 'splinter', edge: 0xc8d4e8, sfx: ['blade_cut', 'sword_hit'], backTint: '#e6d2c2', backInk: '#3a1012' },
  gun: { label: 'Powder', glyph: 'gun', accent: [1.6, 1.15, 0.45], text: { fill: '#2a1a0c', mode: 'engrave', rough: 0.8 }, shatter: 'powder', edge: 0x6a4424, sfx: ['wood_hit', 'gun_shot'], backTint: '#e8d8b8', backInk: '#2a1a0c' },
  fist: { label: 'Brawl', glyph: 'fist', accent: [1.6, 0.8, 0.4], text: { fill: '#f0dcb0', mode: 'emboss', rough: 0.7 }, shatter: 'burst', edge: 0x5a3822, sfx: ['punch', 'leather'], backTint: '#ead8c0', backInk: '#3a2414' },
  animal: { label: 'Beast', glyph: 'paw', accent: [1.2, 1.3, 0.45], text: { fill: '#f2e4c4', mode: 'emboss', rough: 0.6 }, shatter: 'claw', edge: 0x7a5434, sfx: ['blade_cut', 'growl'], backTint: '#e8dcc0', backInk: '#33240f' },
  ship: { label: 'Ship', glyph: 'ship', accent: [1.1, 1.0, 0.75], text: { fill: '#e8dcc2', mode: 'emboss', rough: 0.9 }, shatter: 'planks', edge: 0x4a3220, sfx: ['wood_break', 'rope_snap'], backTint: '#e2d6bc', backInk: '#23180e' },
  fire: { label: 'Fire', glyph: 'fire', accent: [2.2, 0.85, 0.25], text: { fill: '#ffb050', mode: 'engrave', glow: 2.4, rough: 0.6 }, shatter: 'burn', edge: 0x2a201a, sfx: ['fire_ignite', 'sizzle'], backTint: '#e6cfae', backInk: '#3a1206' },
  water: { label: 'Tide', glyph: 'water', accent: [0.45, 1.35, 1.6], text: { fill: '#16384c', mode: 'engrave', rough: 0.3 }, shatter: 'splash', edge: 0xb8e8e0, sfx: ['splash_small', 'glass_clink'], backTint: '#d8e6e0', backInk: '#10303e' },
  support: { label: 'Rally', glyph: 'heart', accent: [1.6, 1.35, 0.7], text: { fill: '#3a2212', mode: 'engrave', rough: 0.9 }, shatter: 'tear', edge: 0xe8dcc0, sfx: ['paper_rustle'], backTint: '#efe2c4', backInk: '#3a2212' },
};

// ------------------------------------------------------------------------------------------------ textures
const loader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
const pending: Promise<unknown>[] = [];
/** a shared texture (loads async; the returned texture fills in when ready) */
export function tex(path: string, srgb: boolean, rep = 1): THREE.Texture {
  const key = path + (srgb ? '#s' : '');
  let t = texCache.get(key);
  if (!t) {
    let done: (v?: unknown) => void = () => {};
    pending.push(new Promise((res) => { done = res; }));
    t = loader.load(url(path), () => done(), undefined, () => { console.warn('[cards] texture', path); done(); });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texCache.set(key, t);
  }
  if (rep === 1) return t;
  const c = t.clone(); c.repeat.set(rep, rep); return c;
}
/** resolves once every texture requested so far has loaded (or failed) */
export function texturesReady(): Promise<void> { return Promise.all(pending.slice()).then(() => undefined); }

interface SetOpts { rep?: number; color?: number; rough?: number; metal?: number; normal?: number; physical?: Partial<THREE.MeshPhysicalMaterialParameters> }
/** a material from a 1K photo set: `ui/<name>` (UI kit) or `cards/<name>` (ours) */
export function pbr(set: string, o: SetOpts = {}): THREE.MeshStandardMaterial {
  const dir = set.startsWith('cards/') ? `cards/pbr/${set.slice(6)}/` : `ui/pbr/${set.replace(/^ui\//, '')}/`;
  const rep = o.rep ?? 1;
  const P: THREE.MeshStandardMaterialParameters = {
    map: tex(dir + 'diff.jpg', true, rep), normalMap: tex(dir + 'nor.jpg', false, rep), roughnessMap: tex(dir + 'rough.jpg', false, rep),
    color: new THREE.Color(o.color ?? 0xffffff), roughness: o.rough ?? 1, metalness: o.metal ?? 0,
  };
  const m = o.physical ? new THREE.MeshPhysicalMaterial({ ...P, ...o.physical }) : new THREE.MeshStandardMaterial(P);
  if (o.normal != null) m.normalScale.setScalar(o.normal);
  return m;
}

// ------------------------------------------------------------------------------------------------ procedural maps
// tileable value noise (lattice wraps at `per`)
function hash(x: number, y: number, s: number) { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x: number, y: number, per: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (a: number) => ((a % per) + per) % per;
  const a = hash(w(xi), w(yi), s), b = hash(w(xi + 1), w(yi), s), c = hash(w(xi), w(yi + 1), s), d = hash(w(xi + 1), w(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, per: number, oct: number, s: number) { let f = 0, a = 0.5, p = per; for (let i = 0; i < oct; i++) { f += a * vnoise(x, y, p, s + i * 17); x *= 2; y *= 2; p *= 2; a *= 0.5; } return f; }

function canvas(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function dataTex(c: HTMLCanvasElement, srgb: boolean) {
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t;
}
/** height field (0..1, row-major) -> tangent-space normal map canvas (OpenGL +Y) */
export function heightToNormal(hgt: Float32Array, w: number, h: number, strength: number, wrap = true): HTMLCanvasElement {
  const c = canvas(w, h), g = c.getContext('2d')!, img = g.createImageData(w, h), d = img.data;
  const at = (x: number, y: number) => { if (wrap) { x = (x + w) % w; y = (y + h) % h; } else { x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y)); } return hgt[y * w + x]; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    let nx = -dx, ny = dy, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * w + x) * 4; d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return c;
}

let _ember: THREE.Texture | null = null;
/** fire: a tileable network of glowing cracks (emissive map, linear) */
export function emberMap(): THREE.Texture {
  if (_ember) return _ember;
  const N = 512, c = canvas(N, N), g = c.getContext('2d')!, img = g.createImageData(N, N), d = img.data;
  // jittered cells (toroidal): F2 - F1 = distance to the nearest crack
  const G = 7, pts: number[] = [];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) pts.push((i + 0.15 + hash(i, j, 3) * 0.7) / G, (j + 0.15 + hash(i, j, 9) * 0.7) / G);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    // warp the lookup so cracks wander
    const wu = u + (fbm(u * 6, v * 6, 6, 3, 1) - 0.5) * 0.06, wv = v + (fbm(u * 6 + 5, v * 6, 6, 3, 2) - 0.5) * 0.06;
    let f1 = 9, f2 = 9;
    for (let k = 0; k < pts.length; k += 2) {
      let dx = Math.abs(wu - pts[k]), dy = Math.abs(wv - pts[k + 1]); if (dx > 0.5) dx = 1 - dx; if (dy > 0.5) dy = 1 - dy;
      const dd = dx * dx + dy * dy; if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) f2 = dd;
    }
    const edge = Math.sqrt(f2) - Math.sqrt(f1);
    const n = fbm(u * 8, v * 8, 8, 4, 7);
    const crack = Math.max(0, 1 - edge / (0.012 + n * 0.018));
    const hot = Math.pow(crack, 1.6) * (0.35 + 0.9 * Math.max(0, n - 0.32) * 2.2);
    const pore = Math.max(0, fbm(u * 24, v * 24, 24, 2, 11) - 0.72) * 2.4; // glowing pits
    const e = Math.min(1, hot + pore * 0.45);
    const i = (y * N + x) * 4;
    d[i] = 255 * Math.min(1, e * 1.25); d[i + 1] = 255 * Math.pow(e, 1.7) * 0.75; d[i + 2] = 255 * Math.pow(e, 3.2) * 0.35; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return (_ember = dataTex(c, true));
}

let _frost: THREE.Texture | null = null;
/** water: frosted, tumbled sea-glass surface (normal map) */
export function frostNormal(): THREE.Texture {
  if (_frost) return _frost;
  const N = 256, h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N * 4, v = y / N * 4;
    h[y * N + x] = fbm(u, v, 4, 3, 21) * 0.7 + fbm(u * 8, v * 8, 32, 2, 33) * 0.3;
  }
  return (_frost = dataTex(heightToNormal(h, N, N, 2.2), false));
}

let _rope: { map: THREE.Texture; nor: THREE.Texture } | null = null;
/** ship: a three-strand laid rope (u along the rope, v round it) */
export function ropeMaps(): { map: THREE.Texture; nor: THREE.Texture } {
  if (_rope) return _rope;
  const W = 256, H = 64, h = new Float32Array(W * H);
  const c = canvas(W, H), g = c.getContext('2d')!, img = g.createImageData(W, H), d = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // strands run diagonally: phase = u*k + v*3 strands
    const ph = (x / W) * 8 + (y / H) * 3, f = ph - Math.floor(ph);
    const strand = Math.sin(f * Math.PI);                       // round strand profile
    const fib = 0.5 + 0.5 * Math.sin((x / W) * 8 * 18 - (y / H) * 30 + vnoise(x / 6, y / 6, 64, 4) * 3); // fibres
    const hh = strand * 0.85 + fib * 0.15 * strand;
    h[y * W + x] = hh;
    const k = 0.55 + 0.45 * strand, i = (y * W + x) * 4, t = vnoise(x / 9, y / 4, 64, 8) * 0.18;
    d[i] = (154 + 40 * fib - 40 * t) * k; d[i + 1] = (120 + 28 * fib - 34 * t) * k; d[i + 2] = (78 + 14 * fib - 20 * t) * k; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return (_rope = { map: dataTex(c, true), nor: dataTex(heightToNormal(h, W, H, 4.5), false) });
}

let _claw: { map: THREE.Texture; nor: THREE.Texture } | null = null;
/** animal: three raking claw gashes (albedo + alpha, normal), drawn on a square decal */
export function clawMaps(): { map: THREE.Texture; nor: THREE.Texture } {
  if (_claw) return _claw;
  const N = 256, hgt = new Float32Array(N * N), a = new Float32Array(N * N);
  // three tapered gashes, slightly curved, top-right to bottom-left
  for (let k = 0; k < 3; k++) {
    const off = (k - 1) * 0.2;
    for (let s = 0; s <= 400; s++) {
      const t = s / 400, x0 = 0.86 - t * 0.72 + off * 0.6, y0 = 0.12 + t * 0.76 + off * 0.45 + Math.sin(t * Math.PI) * 0.04;
      const wdt = (0.012 + 0.05 * Math.sin(Math.min(1, t * 1.15) * Math.PI) ** 0.8) * (k === 1 ? 1.12 : 0.92);
      const cx = x0 * N, cy = y0 * N, r = wdt * N;
      for (let y = Math.max(0, Math.floor(cy - r - 2)); y < Math.min(N, cy + r + 2); y++) for (let x = Math.max(0, Math.floor(cx - r - 2)); x < Math.min(N, cx + r + 2); x++) {
        const dd = Math.hypot(x - cx, y - cy) / r; if (dd > 1.35) continue;
        const i = y * N + x;
        const depth = Math.max(0, 1 - dd); hgt[i] = Math.min(hgt[i], -depth);                   // the cut
        if (dd > 0.85 && dd < 1.35) hgt[i] = Math.max(hgt[i], (1.35 - dd) * 0.5 * (dd > 1 ? 1 : 0)); // torn lip
        a[i] = Math.max(a[i], Math.min(1, (1.35 - dd) * 3));
      }
    }
  }
  const c = canvas(N, N), g = c.getContext('2d')!, img = g.createImageData(N, N), d = img.data;
  for (let i = 0; i < N * N; i++) {
    const cut = Math.max(0, -hgt[i]), lip = Math.max(0, hgt[i]);
    const r = 92 - 70 * cut + 70 * lip, gg = 52 - 40 * cut + 50 * lip, b = 34 - 26 * cut + 34 * lip;
    d[i * 4] = r; d[i * 4 + 1] = gg; d[i * 4 + 2] = b; d[i * 4 + 3] = a[i] * 255;
  }
  g.putImageData(img, 0, 0);
  const h01 = new Float32Array(N * N); for (let i = 0; i < N * N; i++) h01[i] = hgt[i] * 0.5 + 0.5;
  const map = dataTex(c, true); map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const nor = dataTex(heightToNormal(h01, N, N, 9, false), false); nor.wrapS = nor.wrapT = THREE.ClampToEdgeWrapping;
  return (_claw = { map, nor });
}

// ------------------------------------------------------------------------------------------------ type kits
export interface TypeKit {
  /** the card slab: face, edge and back */
  body: THREE.MeshStandardMaterial;
  /** rims, bands, caps */
  trim: THREE.MeshStandardMaterial;
  /** the name plate */
  plaque: THREE.MeshStandardMaterial;
  /** studs, nails, rivets, pearls, teeth, wax */
  detail: THREE.MeshStandardMaterial;
  /** bandage / rope / ribbon / claw decal */
  extra: THREE.MeshStandardMaterial | null;
}
const kits = new Map<SkillType, TypeKit>();
const phys = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);

/** shared material templates of a type (clone before changing per card) */
export function typeKit(t: SkillType): TypeKit {
  let k = kits.get(t);
  if (k) return k;
  switch (t) {
    case 'sword': {
      const steel = pbr('iron', { rep: 1.6, color: 0x7f93b8, metal: 1, rough: 0.62, normal: 0.6, physical: { iridescence: 0.75, iridescenceIOR: 1.9, iridescenceThicknessRange: [260, 540], clearcoat: 0.35, clearcoatRoughness: 0.25 } });
      k = { body: pbr('leatherred', { rep: 1.3, color: 0x9a6a62, rough: 1, normal: 1.1 }), trim: steel, plaque: steel, detail: pbr('iron', { rep: 0.8, color: 0xb4bcc8, metal: 1, rough: 0.4 }), extra: null };
      break;
    }
    case 'gun': {
      const brass = pbr('brass', { rep: 1.2, metal: 1, rough: 0.7, normal: 0.7 });
      k = { body: pbr('darkwood', { rep: 0.9, color: 0xb88a68, rough: 0.9, normal: 0.9, physical: { clearcoat: 0.8, clearcoatRoughness: 0.22 } }), trim: brass, plaque: brass, detail: pbr('brass', { rep: 0.5, metal: 1, rough: 0.45 }), extra: null };
      break;
    }
    case 'fist': {
      k = {
        body: pbr('leather', { rep: 1.4, color: 0xa87a58, rough: 1, normal: 1.2 }), trim: pbr('leather', { rep: 1.4, color: 0x5a3a26, rough: 0.9 }),
        plaque: pbr('leather', { rep: 2, color: 0x4a2c1c, rough: 0.85 }), detail: pbr('iron', { rep: 0.6, color: 0xc8ccd2, metal: 1, rough: 0.32 }),
        extra: pbr('cards/bandage', { rep: 1.2, rough: 1, normal: 1.4 }),
      };
      break;
    }
    case 'animal': {
      const claw = clawMaps();
      k = {
        body: pbr('cards/hide', { rep: 0.85, rough: 1, normal: 1.1 }), trim: pbr('leather', { rep: 1.6, color: 0x4a3020, rough: 0.85 }),
        plaque: pbr('leather', { rep: 2, color: 0x3a2616, rough: 0.8 }), detail: phys({ color: 0xe8dcc0, roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.4, sheen: 0.3, sheenColor: new THREE.Color(0xfff4dc) }),
        extra: new THREE.MeshStandardMaterial({ map: claw.map, normalMap: claw.nor, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.9, alphaTest: 0.4, alphaToCoverage: true, polygonOffset: true, polygonOffsetFactor: -2 }),
      };
      break;
    }
    case 'ship': {
      const rope = ropeMaps();
      k = {
        body: pbr('cards/planks', { rep: 1, color: 0xd8c4b0, rough: 1, normal: 1.3 }), trim: pbr('wood', { rep: 1.5, color: 0x8a7058, rough: 0.95 }),
        plaque: pbr('wood', { rep: 1.2, color: 0x9a7e62, rough: 0.9 }), detail: pbr('iron', { rep: 0.6, color: 0x8a8580, metal: 1, rough: 0.6 }),
        extra: new THREE.MeshStandardMaterial({ map: rope.map, normalMap: rope.nor, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.95, metalness: 0 }),
      };
      break;
    }
    case 'fire': {
      const body = pbr('cards/scorched', { rep: 1, metal: 0.85, rough: 0.85, normal: 1.3 });
      body.emissiveMap = emberMap(); body.emissive = new THREE.Color(0xff6a1a); body.emissiveIntensity = 2.2;
      const iron = pbr('iron', { rep: 1.4, color: 0x3a3634, metal: 1, rough: 0.75 });
      k = { body, trim: iron, plaque: iron, detail: pbr('iron', { rep: 0.6, color: 0x5a5450, metal: 1, rough: 0.55 }), extra: null };
      break;
    }
    case 'water': {
      const glass = phys({ color: 0x6fb3a8, roughness: 0.3, metalness: 0, normalMap: frostNormal(), normalScale: new THREE.Vector2(0.55, 0.55), clearcoat: 1, clearcoatRoughness: 0.06, specularIntensity: 1, ior: 1.52, sheen: 0.6, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xbff8ee), iridescence: 0.18, emissive: new THREE.Color(0x0c3a38), emissiveIntensity: 0.6 });
      (glass.normalMap as THREE.Texture).repeat.set(1.5, 1.5);
      const silver = pbr('iron', { rep: 1.2, color: 0xdfe6ea, metal: 1, rough: 0.28, normal: 0.35 });
      const pearl = phys({ color: 0xf2ece4, roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [300, 700], sheen: 0.5, sheenColor: new THREE.Color(0xffe6f0) });
      k = { body: glass, trim: silver, plaque: pearl.clone(), detail: pearl, extra: null };
      break;
    }
    case 'support': {
      k = {
        body: pbr('paper', { rep: 0.9, color: 0xf0e0c4, rough: 1, normal: 1.6 }), trim: pbr('gold', { rep: 1.4, metal: 1, rough: 0.38, normal: 0.4 }),
        plaque: pbr('paper', { rep: 1.4, color: 0xd8c098, rough: 1, normal: 1.4 }),
        detail: phys({ color: 0x8c1418, roughness: 0.34, clearcoat: 0.8, clearcoatRoughness: 0.18, sheen: 0.4, sheenColor: new THREE.Color(0xff8080) }),
        extra: pbr('velvet', { rep: 2.5, color: 0x8a1a22, rough: 1 }),
      };
      break;
    }
  }
  kits.set(t, k!);
  return k!;
}

// ------------------------------------------------------------------------------------------------ shared parts
let _common: { brass: THREE.MeshStandardMaterial; gem: THREE.MeshPhysicalMaterial; dark: THREE.MeshStandardMaterial } | null = null;
/** the cost gem (amber, the HUD's energy colour), its brass bezel and the crest, a dark lacquer for recesses */
export function commonMats() {
  if (_common) return _common;
  _common = {
    brass: pbr('brass', { rep: 0.7, metal: 1, rough: 0.55, normal: 0.6 }),
    gem: phys({ color: 0xffb21e, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1, ior: 1.75, iridescence: 0.25, iridescenceIOR: 1.5, emissive: new THREE.Color(0xff8a10), emissiveIntensity: 0.55, sheen: 0.2, sheenColor: new THREE.Color(0xfff0c0), flatShading: true }),
    dark: new THREE.MeshStandardMaterial({ color: 0x0c0907, roughness: 0.9 }),
  };
  return _common;
}

/** every map a hand needs (await before showing the first card to avoid pop-in) */
export function preloadTypes(types: SkillType[] = TYPES): Promise<void> {
  commonMats(); for (const t of types) typeKit(t);
  tex('ui/pbr/paper/diff.jpg', true);
  return texturesReady();
}
