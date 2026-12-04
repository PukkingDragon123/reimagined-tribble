// SALTCROWN / CHARS - the HD head and hands that cover the painted Limbo head up close.
//
// Data (tools/chars/hdhead.py -> public/models/chars/hd): MakeHuman's hm08 head (CC0) decimated to ~1000 tris with
// its eye sockets, brow ridge, nose and nostrils, lips, jaw and ears; MakeHuman eyes, brows, lashes and teeth; the
// left hand (5 fingers, mirrored for the right); hair proxies as alpha cards; beard cards grown on the face. Every
// part carries sparse MakeHuman target deltas: the identity ones (gender, age, weight, muscle, ethnic mix and ~70
// face modifiers) are baked per character, the expression units (blinks, brows, jaw, smile, frown, pucker, sneer)
// stay morph targets driven by the painted face's expression state (GGSkin.faceState), plus two eye-look morphs.
// One SkinnedMesh, one material (face atlas per skin variant + the hair style's strand texture), bound to the rig's
// skeleton: one extra draw call.
import * as THREE from 'three';
import type { CharLook } from '../../data/types';
import type { BodySpec } from '../looks';
import type { HumanRig, Appearance } from '../limbo/humanRig';
import { reshapeBody } from '../limbo/reshape';

const BASE = 'models/chars/hd/';

// ------------------------------------------------------------------ data
interface PartJ { n: number; pos: number; uv: number; idx: number; ni: number; reg: number; morph: [number, number, number, number][]; sub?: number; scalp?: number; beard?: number; sun?: number; w?: number }
interface Land { crown: number; chin: number; chinZ: number; noseZ: number; backZ: number; frontZ: number; halfW: number; neckBot: number; mouthY: number; eyeL: number[]; eyeR: number[]; teeth: number[] }
interface HDJson { v: number; q: number; morphs: string[]; ident: number; land: Land; skins: string[]; parts: Record<string, PartJ>; hair: Record<string, PartJ>; atlas: number }
interface Morph { mi: number; idx: Uint16Array; d: Int16Array }
interface Part { n: number; pos: Float32Array; uv: Float32Array; idx: Uint16Array; reg: number; morph: Morph[]; sub?: Uint8Array; scalp?: Uint8Array; beard?: Uint8Array; sun?: Uint8Array; w?: Uint8Array }
interface HDData { j: HDJson; parts: Record<string, Part>; mi: Record<string, number>; chinV: number; crownV: number }

function decode(p: PartJ, b: ArrayBuffer): Part {
  return {
    n: p.n, pos: new Float32Array(b, p.pos, p.n * 3), uv: new Float32Array(b, p.uv, p.n * 2), idx: new Uint16Array(b, p.idx, p.ni), reg: p.reg,
    morph: p.morph.map(([mi, nn, io, dof]) => ({ mi, idx: new Uint16Array(b, io, nn), d: new Int16Array(b, dof, nn * 3) })),
    sub: p.sub != null ? new Uint8Array(b, p.sub, p.n) : undefined, scalp: p.scalp != null ? new Uint8Array(b, p.scalp, p.n) : undefined,
    beard: p.beard != null ? new Uint8Array(b, p.beard, p.n) : undefined, sun: p.sun != null ? new Uint8Array(b, p.sun, p.n) : undefined,
    w: p.w != null ? new Uint8Array(b, p.w, p.n * 4) : undefined,
  };
}
let dataP: Promise<HDData> | null = null;
function loadData(): Promise<HDData> {
  return (dataP ??= (async () => {
    const [j, b] = await Promise.all([
      fetch(BASE + 'hd.json').then((r) => r.json() as Promise<HDJson>),
      fetch(BASE + 'hd.bin').then((r) => r.arrayBuffer()),
    ]);
    const parts: Record<string, Part> = {};
    for (const k in j.parts) parts[k] = decode(j.parts[k], b);
    const mi: Record<string, number> = {};
    j.morphs.forEach((m, i) => { mi[m] = i; });
    // the chin and crown vertices of the head (landmarks follow the identity morphs)
    const h = parts.head, L = j.land;
    let chinV = 0, crownV = 0, bd = 1e9, by = -1e9;
    for (let i = 0; i < h.n; i++) {
      const x = h.pos[i * 3], y = h.pos[i * 3 + 1], z = h.pos[i * 3 + 2];
      const d = Math.abs(x) + Math.abs(y - L.chin) + Math.abs(z - L.chinZ);
      if (d < bd) { bd = d; chinV = i; }
      if (y > by && (!h.sub || h.sub[i] === 0)) { by = y; crownV = i; }
    }
    return { j, parts, mi, chinV, crownV };
  })());
}
const hairP = new Map<string, Promise<Part>>();
function loadHair(style: string, d: HDData): Promise<Part> {
  let p = hairP.get(style);
  if (!p) {
    p = fetch(BASE + 'hair_' + style + '.bin').then((r) => r.arrayBuffer()).then((b) => decode(d.j.hair[style], b));
    hairP.set(style, p);
  }
  return p;
}
const texP = new Map<string, Promise<THREE.Texture>>();
function tex(file: string, srgb: boolean): Promise<THREE.Texture> {
  let p = texP.get(file);
  if (!p) {
    p = new Promise((res) => {
      const t = new THREE.TextureLoader().load(BASE + file, () => res(t), undefined, () => res(t));
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 8;
    });
    texP.set(file, p);
  }
  return p;
}

// ------------------------------------------------------------------ look -> MakeHuman identity
type AppX = Appearance & { eyeShape?: number; jaw?: number; nose?: number; mouth?: number; brows?: number; ears?: number };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const sstep = (a: number, b: number, t: number) => { const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
function luma(hex: number) { return (0.2126 * ((hex >> 16) & 255) + 0.7152 * ((hex >> 8) & 255) + 0.0722 * (hex & 255)) / 255; }

/** MakeHuman macro + face modifier weights for a look (names as in hd.json `morphs`) */
export function identityOf(look: CharLook, spec: BodySpec): Record<string, number> {
  const app = spec.app as AppX, x = (look.extra || {}) as Record<string, unknown>;
  const seed = spec.seed >>> 0;
  const rnd = (k: number) => (((Math.imul(seed ^ (k * 0x9e3779b1), 2654435761) >>> 0) % 10000) / 10000);
  const W: Record<string, number> = {};
  const add = (k: string, v: number) => { W[k] = (W[k] || 0) + v; };
  const fem = clamp(spec.fem, 0, 1), g = 1 - fem;
  const age = clamp(0.5 + 0.5 * (app.age ?? 0), 0.5, 1);
  const build = look.build || 1;
  const muscle = clamp(0.5 + ((Number(x.muscle ?? 0) || look.shoulders || 1) - 1) * 0.9, 0, 1);
  const weight = clamp(0.5 + (build - 1) * 0.75 + (look.belly ?? 0) * 0.2, 0, 1);
  // macros: gender x age x muscle x weight (missing corners approximated bilinearly)
  const gw: [string, number][] = [['m', g], ['f', fem]];
  const aw: [string, number][] = [['y', (1 - age) / 0.5], ['o', (age - 0.5) / 0.5]];
  const tri = (v: number): [string, number][] => (v < 0.5 ? [['min', (0.5 - v) / 0.5], ['ave', v / 0.5]] : [['ave', 1 - (v - 0.5) / 0.5], ['max', (v - 0.5) / 0.5]]);
  const have = new Set(['ave|ave', 'ave|min', 'ave|max', 'max|ave', 'max|max', 'min|ave']);
  for (const [gk, gv] of gw) for (const [ak, av] of aw) {
    const ga = gv * av;
    if (ga <= 0) continue;
    for (const [mk, mv] of tri(muscle)) for (const [wk, wv] of tri(weight)) {
      const w = ga * mv * wv;
      if (w <= 0) continue;
      if (have.has(mk + '|' + wk)) add(`u_${gk}_${ak}_${mk}_${wk}`, w);
      else { add(`u_${gk}_${ak}_${mk}_ave`, w); add(`u_${gk}_${ak}_ave_${wk}`, w); add(`u_${gk}_${ak}_ave_ave`, -w); }
    }
    // ethnic mix from the skin's lightness (+ a seeded drift for crowds)
    const L = luma(app.skin);
    let af = clamp((0.62 - L) / 0.3, 0, 1), as = clamp(0.35 - Math.abs(L - 0.62) * 1.2, 0, 0.4) + rnd(11) * 0.25, ca = clamp((L - 0.5) / 0.25, 0, 1);
    if (typeof x.ethnic === 'string') { af = x.ethnic === 'african' ? 1 : 0.1; as = x.ethnic === 'asian' ? 1 : 0.1; ca = x.ethnic === 'caucasian' ? 1 : 0.1; }
    const es = af + as + ca || 1;
    add(`e_afr_${gk}_${ak}`, ga * af / es); add(`e_asi_${gk}_${ak}`, ga * as / es); add(`e_cau_${gk}_${ak}`, ga * ca / es);
  }
  // face modifiers from the Limbo face picks
  const jaw = app.jaw ?? 0;
  const J: Record<number, [string, number][]> = {
    0: [['headOval', 0.7]], 1: [['headRound', 0.7]], 2: [['headSquare', 0.6], ['chinWide', 0.3]], 3: [['headRect', 0.6]],
    4: [['headTri', 0.5]], 5: [['headInvTri', 0.6], ['chinNarrow', 0.4]], 6: [['headSquare', 0.8], ['jawBones', 0.7], ['chinWide', 0.5], ['chinOut', 0.3]],
    7: [['headDiamond', 0.6], ['cheekBones', 0.4]],
  };
  for (const [k, v] of J[jaw] || []) add(k, v);
  const N: Record<number, [string, number][]> = {
    0: [['noseSmall', 0.35], ['noseNarrow', 0.2]], 1: [['noseHump', 0.8], ['noseLong', 0.2]], 2: [['noseWide', 0.7], ['noseBulb', 0.6], ['nostrilsWide', 0.4]],
    3: [['noseSnub', 0.6], ['noseUp', 0.5], ['noseSmall', 0.2]], 4: [['noseHook', 0.7], ['noseLong', 0.4], ['noseNarrow', 0.3]],
    5: [['noseBig', 0.6], ['noseBulb', 0.45], ['noseLong', 0.3], ['noseDown', 0.3]], 6: [['noseGreek', 0.6], ['noseNarrow', 0.5]],
  };
  for (const [k, v] of N[app.nose ?? 0] || []) add(k, v);
  const M: Record<number, [string, number][]> = { 1: [['lipLowFull', 0.6], ['lipUpFull', 0.5]], 2: [['lipUpThin', 0.6], ['lipLowThin', 0.4]], 3: [['mouthWide', 0.5]], 4: [['mouthNarrow', 0.45], ['lipLowFull', 0.3]] };
  for (const [k, v] of M[app.mouth ?? 0] || []) add(k, v);
  const B: Record<number, [string, number][]> = { 0: [['browLow', 0.3], ['browHeavy', 0.5]], 1: [['browArch', 0.4]], 2: [['browFlat', 0.5]], 3: [['browHigh', 0.3]] };
  for (const [k, v] of B[app.brows ?? 0] || []) add(k, v);
  const E: Record<number, [string, number][]> = {
    1: [['eyeNarrow', 0.55], ['eyeAlmond', 0.6]], 2: [['eyeOpen', 0.45], ['eyesBig', 0.35]], 3: [['eyeHooded', 0.7]],
    4: [['eyeBags', 0.6], ['eyeHooded', 0.45]], 5: [['eyesDeep', 0.7], ['eyesSmall', 0.45]],
  };
  for (const [k, v] of E[app.eyeShape ?? 0] || []) add(k, v);
  if ((app.ears ?? 0) === 1) add('earsOut', 0.55); else if ((app.ears ?? 0) === 2) add('earsBig', 0.6);
  // age, build, sex
  const old = clamp(((app.age ?? 0) - 0.4) / 0.5, 0, 1);
  if (old > 0) { add('headAge', 0.6 * old); add('jowl', 0.5 * old); add('eyeBags', 0.5 * old); add('laughLines', 0.7 * old); add('earLobes', 0.6 * old); add('cheekHollow', 0.3 * old); add('noseBig', 0.25 * old); }
  if (build > 1.2) { add('cheekFull', clamp((build - 1.1) * 1.6, 0, 0.8)); add('headFat', clamp((build - 1.15) * 1.4, 0, 0.7)); add('neckDouble', clamp((build - 1.3) * 1.5, 0, 0.5)); add('headRound', 0.3); }
  if (build < 0.85) { add('cheekHollow', 0.35); add('headThin', 0.35); }
  if (fem > 0.5) { add('cheekBones', 0.3); add('lipUpFull', 0.2); }
  if (spec.race === 'giant') { add('jawBones', 0.6); add('browHeavy', 0.6); add('noseBig', 0.4); add('neckThick', 0.7); add('earsBig', 0.3); }
  if (spec.race === 'skyborn') { add('earsPointed', 0.8); add('cheekBones', 0.4); add('chinNarrow', 0.3); }
  if (spec.race === 'gillfolk') { add('noseSmall', 0.5); add('noseSnub', 0.3); add('mouthWide', 0.4); add('earsSmall', 0.6); add('eyesBig', 0.3); }
  // seeded drift so crowds differ
  const DRIFT = ['noseHump', 'noseWide', 'noseLong', 'chinOut', 'chinWide', 'cheekBones', 'lipLowFull', 'mouthWide', 'foreheadTall', 'browHeavy', 'jawBones', 'earsOut'];
  DRIFT.forEach((k, i) => add(k, (rnd(20 + i) - 0.35) * 0.45));
  // explicit sculpt: look.extra.face = { morphName: weight }
  const f = x.face as Record<string, number> | undefined;
  if (f && typeof f === 'object') for (const k in f) add(k, Number(f[k]) || 0);
  return W;
}

/** the face atlas variant: young / middle / old x male / female MakeHuman photo skin */
function skinVariant(spec: BodySpec): string {
  const a = spec.app.age ?? 0;
  return (a < 0.2 ? 'y' : a < 0.6 ? 'm' : 'o') + (spec.fem > 0.5 ? 'f' : 'm');
}
/** CharLook hair id -> MakeHuman hair proxy (+ how it is dressed) */
const HAIR: Record<string, { s: string; mode?: 'mohawk' | 'bun' | 'topknot' }> = {
  spiky: { s: 'short02' }, long: { s: 'long01' }, bun: { s: 'ponytail01', mode: 'bun' }, mohawk: { s: 'short02', mode: 'mohawk' },
  braids: { s: 'braid01' }, wild: { s: 'short01' }, slick: { s: 'short04' }, topknot: { s: 'ponytail01', mode: 'topknot' }, afro: { s: 'afro01' },
  pony: { s: 'ponytail01' }, short: { s: 'short03' }, bob: { s: 'bob02' }, mullet: { s: 'short01' }, receding: { s: 'short04' }, wavy: { s: 'bob02' },
};
/** beard card style -> its shell (tools/chars/beardshell.py) */
const SHELL: Record<string, string> = {
  full: 'full', long: 'full', braided: 'full', moustache: 'moustache', handlebar: 'moustache', goatee: 'goatee', chops: 'chops', soul: 'soul', strap: 'strap',
};
const BEARD: Record<string, string> = {
  full: 'full', beard: 'full', long: 'long', braided: 'braided', moustache: 'moustache', handlebar: 'handlebar', goatee: 'goatee',
  chops: 'chops', mutton: 'chops', soul: 'soul', soul_patch: 'soul', chin_strap: 'strap', strap: 'strap',
};
/** which races get the HD head (beastkin heads and cogborn are HEROKIT's) */
export function hdEligible(look: CharLook): boolean {
  return look.race === 'human' || look.race === 'giant' || look.race === 'gillfolk' || look.race === 'skyborn';
}

// ------------------------------------------------------------------ material
const VERT_PARS = 'attribute float aReg;\nvarying float vReg;\n';
const FRAG_PARS = 'uniform sampler2D hairMap; uniform sampler2D beardMap; uniform vec3 uBeardC; uniform float uShell; uniform vec4 uFlash; uniform float uWet; varying float vReg; float gSkin = 0.0; float gHair = 0.0;\n';
// skin's direct light wraps past the terminator, red furthest (a cheap subsurface look); everything else is plain GGX
const WRAP_FROM = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - F );';
const WRAP_TO = /* glsl */`
	vec3 wrapW = vec3( 0.55, 0.24, 0.13 );
	vec3 wrapI = clamp( ( vec3( dot( geometryNormal, directLight.direction ) ) + wrapW ) / ( 1.0 + wrapW ), 0.0, 1.0 ) * directLight.color;
	reflectedLight.directDiffuse += mix( irradiance, wrapI, gSkin ) * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - F );`;
const MAP_GLSL = /* glsl */`
  vec4 tx = (vReg > 5.5 && vReg < 6.5) ? texture2D( hairMap, vMapUv ) : texture2D( map, vMapUv );
  // skin region 0..0.4: the fraction smooths the photo detail toward plain skin (a bald scalp's stubble)
  if ( vReg < 0.45 ) tx.rgb = mix( tx.rgb, vec3( 0.25 ), vReg * 2.0 );
  gSkin = vReg < 0.45 ? 1.0 : 0.0;
  float isEye = step( 0.5, vReg ) * step( vReg, 1.5 );
  float irisM = isEye * clamp( tx.a * 2.0 - 1.0, 0.0, 1.0 );
  vec3 tint = mix( vColor.rgb, mix( vec3( 1.0 ), vColor.rgb, irisM ), isEye );
  diffuseColor.rgb *= tx.rgb * 4.0 * tint;
  // the beard's shell: short hair painted over the skin under the cards (beard_shell_*.webp spans the head slot only)
  if ( uShell > 0.0 && vReg < 0.45 && vMapUv.x < 0.5156 ) {
    vec4 bs = texture2D( beardMap, vec2( vMapUv.x * 1.93939, 1.0 - ( 1.0 - vMapUv.y ) * 1.024 ) );
    gHair = bs.a * uShell;
    diffuseColor.rgb = mix( diffuseColor.rgb, uBeardC * bs.r * 2.0, gHair );
    gSkin *= 1.0 - gHair;
  }
  diffuseColor.a = vReg > 3.5 ? tx.a : 1.0;
  // alpha-test per region: brows 4, lashes 5, hair 6, beard 7
  float aCut = vReg < 4.5 ? 0.24 : vReg < 5.5 ? 0.3 : vReg < 6.5 ? 0.42 : 0.36;
  if ( diffuseColor.a < aCut ) discard;
  diffuseColor.rgb *= mix( 1.0, 0.62, uWet );
`;
const NORMAL_GLSL = /* glsl */`
#ifdef USE_NORMALMAP_TANGENTSPACE
  if ( vReg < 0.5 ) {
    vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
    mapN.xy *= normalScale * ( 1.0 - 0.75 * gHair );
    normal = normalize( tbn * mapN );
  }
#endif
`;
const ROUGH_GLSL = /* glsl */`
  roughnessFactor = vReg < 0.5 ? mix( 0.6, 0.66, gHair ) : vReg < 1.5 ? 0.05 : vReg < 2.5 ? 0.3 : 0.62;
  roughnessFactor = mix( roughnessFactor, 0.3, uWet );
`;
// the eyes' wet catch-light (a soft window reflection fixed to the view); skin keeps a soft sheen, hair and brow cards
// (whose card normals do not follow the strands) get a dim, hair-tinted sky reflection instead of a white one
const EYE_GLSL = /* glsl */`
  // hair (cards and the beard's shell) takes the sky's light dimmer and greyer than skin: strands shade each other,
  // and pale hair otherwise turns blue in the shade
  float hairK = vReg > 3.5 ? 1.0 : gHair;
  if ( hairK > 0.0 ) {
    vec3 iD = reflectedLight.indirectDiffuse;
    reflectedLight.indirectDiffuse = mix( iD, vec3( dot( iD, vec3( 0.299, 0.587, 0.114 ) ) ), 0.55 * hairK ) * ( 1.0 - 0.45 * hairK );
  }
  if ( vReg < 0.5 ) reflectedLight.indirectSpecular *= 0.6 * ( 1.0 - 0.6 * gHair );
  else if ( vReg > 3.5 ) {
    reflectedLight.indirectSpecular = vec3( dot( reflectedLight.indirectSpecular, vec3( 0.299, 0.587, 0.114 ) ) ) * 0.35 * min( diffuseColor.rgb * 2.5, vec3( 1.0 ) );
    reflectedLight.directSpecular *= 0.6 * min( diffuseColor.rgb * 3.0, vec3( 1.0 ) );
  }
  if ( vReg > 0.5 && vReg < 1.5 ) {
    vec3 hl = normalize( vec3( -0.35, 0.5, 1.0 ) );
    float sp = pow( max( dot( reflect( -geometryViewDir, normal ), hl ), 0.0 ), 180.0 );
    reflectedLight.directSpecular += vec3( 0.85 * sp );
  }
`;
interface HDUniforms { uFlash: { value: THREE.Vector4 }; uWet: { value: number } }
let noShell: THREE.DataTexture | null = null;
function hdMaterial(map: THREE.Texture, normal: THREE.Texture, hair: THREE.Texture, u: HDUniforms, shell: THREE.Texture | null, beardC: THREE.Color): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.5, metalness: 0, side: THREE.FrontSide });
  m.normalScale.set(1, 1);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.hairMap = { value: hair }; sh.uniforms.uFlash = u.uFlash; sh.uniforms.uWet = u.uWet;
    if (!shell && !noShell) { noShell = new THREE.DataTexture(new Uint8Array(4), 1, 1); noShell.needsUpdate = true; }
    sh.uniforms.beardMap = { value: shell ?? noShell }; sh.uniforms.uBeardC = { value: beardC }; sh.uniforms.uShell = { value: shell ? 1 : 0 };
    sh.vertexShader = VERT_PARS + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vReg = aReg;');
    const lp = THREE.ShaderChunk.lights_physical_pars_fragment;
    sh.fragmentShader = FRAG_PARS + sh.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', lp.includes(WRAP_FROM) ? lp.replace(WRAP_FROM, WRAP_TO) : lp)
      .replace('#include <map_fragment>', MAP_GLSL)
      .replace('#include <color_fragment>', '')
      .replace('#include <normal_fragment_maps>', NORMAL_GLSL)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + ROUGH_GLSL)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + EYE_GLSL)
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, uFlash.rgb, uFlash.a);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'saltcrown-hd-5';
  return m;
}
function hdDepthMaterial(map: THREE.Texture, hair: THREE.Texture): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.42 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.hairMap = { value: hair };
    sh.vertexShader = VERT_PARS + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vReg = aReg;');
    sh.fragmentShader = 'uniform sampler2D hairMap; varying float vReg;\n' + sh.fragmentShader.replace('#include <map_fragment>',
      'vec4 tx = (vReg > 5.5 && vReg < 6.5) ? texture2D( hairMap, vMapUv ) : texture2D( map, vMapUv ); diffuseColor.a = vReg > 3.5 ? tx.a : 1.0;');
  };
  m.customProgramCacheKey = () => 'saltcrown-hd-depth-1';
  return m;
}

// ------------------------------------------------------------------ the head
const EXPR = ['blinkL', 'blinkR', 'wide', 'squint', 'browDown', 'browInner', 'browOuter', 'jaw', 'smile', 'lipUp', 'frown', 'pucker', 'stretch', 'sneer'] as const;
const NM = EXPR.length + 2; // + lookX, lookY
type FaceState = { E: Record<string, number>; blink: number; wink: number; lookX: number; lookY: number };

/** the painted hat's refit onto the HD head: p' = [x*k, y0 + (y - y0)*k, z1 + (z - z0)*k] for hat vertices */
export interface HatFit { y0: number; z0: number; z1: number; k: number }
export class HDHead {
  readonly mesh: THREE.SkinnedMesh;
  /** triangles drawn */
  readonly tris: number;
  /** replaces the painted head (false: hands only, under a HEROKIT beast head) */
  readonly head: boolean;
  /** replaces the painted hands (false with gloves / gauntlets) */
  readonly hands: boolean;
  /** how the painted hat shrinks onto the HD head and hair while HD is on (HumanRig.setHatFit) */
  hatFit: HatFit | null = null;
  private infl: number[];
  private fs: FaceState = { E: {}, blink: 0, wink: 0, lookX: 0, lookY: 0 };
  private tgt = new Float32Array(NM);
  constructor(private rig: HumanRig, mesh: THREE.SkinnedMesh, tris: number, head: boolean, hands: boolean) {
    this.mesh = mesh; this.tris = tris; this.head = head; this.hands = hands;
    this.infl = (mesh.morphTargetInfluences ?? []) as number[];
  }
  /** drive the expression morphs from the painted face's state (call after the rig animated) */
  update(dt: number) {
    if (!this.head || !this.mesh.visible) return;
    const f = this.rig.gg.faceState(this.fs), E = f.E, T = this.tgt;
    const g = (k: string, d = 0) => (E[k] ?? d);
    const upper = g('upper', 1), open = g('open'), corner = g('corner'), mouthW = g('mouthW', 1);
    const lid = clamp(1 - upper, 0, 1) * 0.85;
    const bl = clamp(Math.max(f.blink, lid), 0, 1);
    T[0] = Math.max(bl, f.wink); T[1] = bl;
    T[2] = clamp((upper - 1) / 0.4, 0, 1);
    T[3] = clamp(g('cheek') * 0.45 + g('lower') * 0.35, 0, 1);
    T[4] = clamp(-g('inner') / 2 + g('furrow') * 0.45 + Math.max(0, -g('brow')) * 0.6, 0, 1);
    T[5] = clamp(g('inner') / 2.2, 0, 1);
    T[6] = clamp(g('brow') / 2.6, 0, 1);
    T[7] = clamp(open / 4.4, 0, 1) * 0.8;
    T[8] = clamp(corner / 2.4, 0, 1);
    T[9] = clamp(g('teeth') * 0.45 + g('sneer') * 0.3, 0, 1) * (open > 0.6 ? 1 : 0.35);
    T[10] = clamp(-corner / 1.3, 0, 1) * 0.85;
    T[11] = clamp(g('round') / 0.9 + Math.max(0, 1 - mouthW) * 1.5, 0, 1) * 0.8;
    T[12] = clamp((mouthW - 1) / 0.16, 0, 1) * 0.6;
    T[13] = clamp(g('sneer'), 0, 1);
    T[14] = clamp(f.lookX / 2.2, -1, 1);
    T[15] = clamp(f.lookY / 2, -0.6, 1);
    const k = 1 - Math.exp(-dt * 22), kb = 1 - Math.exp(-dt * 45);
    const I = this.infl;
    for (let i = 0; i < NM; i++) I[i] += (T[i] - I[i]) * (i < 2 ? kb : k);
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.customDepthMaterial?.dispose();
  }
}

/** a hat's band height above the brow, in head units (gg/body.ts pirateHat / pirateHatDims) */
const HAT_BAND: Record<string, number> = { tricorn: 0.19, bicorne: 0.16, flatcap: 0.19, cap: 0.19, strawWide: 0.17, chef: 0.12, bandana: 0.1 };
const _c = new THREE.Color();
function lin(hex: number) { return _c.setHex(hex, THREE.SRGBColorSpace).clone(); }
const PATCH_SEG = 14, PATCH_RINGS = 3, STRAP_N = 48;
const PATCH_V = 1 + PATCH_SEG * PATCH_RINGS, STRAP_V = STRAP_N * 2;
type Props = NonNullable<HumanRig['gg']['P']>;

/**
 * Build the HD head + hands for a character (null when nothing applies: cogborn, or gloved beastkin). Beastkin get
 * the hands only (HEROKIT's heads ride their head bone). Resolves once the data and textures are in; the caller adds
 * `hd.mesh` next to `rig.mesh` and switches `rig.setHDParts(hd.head, hd.hands)` / `rig.hdActive`.
 */
export async function buildHD(rig: HumanRig, look: CharLook, spec: BodySpec, shadows = true, headOK = true): Promise<HDHead | null> {
  const P = rig.gg.P, gs = rig.gg.spec;
  if (!P || !gs) return null;
  const gloves = !!gs.dress.hands;
  const wantHead = headOK && hdEligible(look);
  const wantHands = look.race !== 'cogborn' && !gloves;
  if (!wantHead && !wantHands) return null;
  const D = await loadData();
  const J = D.j, L = J.land, Q = 1 / J.q, NI = J.ident;
  const app = spec.app as AppX;
  const x = (look.extra || {}) as Record<string, unknown>;
  // ---------------- parts
  const hatK = spec.hat || '';
  const hm = HAIR[look.hair || ''] ?? null;
  const hairStyle = !wantHead || hatK === 'hood' || hatK === 'helmet' ? null : hm;
  const fem = spec.fem;
  const browK = look.race === 'giant' || ((app.age ?? 0) > 0.6 && fem < 0.5) || app.brows === 0 ? 'thick' : fem > 0.5 ? 'thin' : 'mid';
  const beardK = wantHead ? BEARD[look.beard || ''] || '' : '';
  const variant = skinVariant(spec);
  const [hairPart, faceMap, faceN, hairMap, shellMap] = await Promise.all([
    hairStyle ? loadHair(hairStyle.s, D) : Promise.resolve(null),
    tex('face_' + variant + '.webp', true), tex('face_' + variant + '_n.webp', false),
    tex('hair_' + (hairStyle?.s ?? 'short02') + '.webp', true),
    beardK && SHELL[beardK] ? tex('beard_shell_' + SHELL[beardK] + '.webp', false) : Promise.resolve(null),
  ]);
  const use: { key: string; p: Part; side?: 1 | -1 }[] = [];
  if (wantHead) use.push({ key: 'head', p: D.parts.head }, { key: 'eyes', p: D.parts.eyes }, { key: 'lashes', p: D.parts.lashes }, { key: 'brow', p: D.parts['brow_' + browK] }, { key: 'teeth', p: D.parts.teeth });
  if (wantHands) use.push({ key: 'hand', p: D.parts.hand, side: 1 }, { key: 'hand', p: D.parts.hand, side: -1 });
  if (beardK && D.parts['beard_' + beardK]) use.push({ key: 'beard', p: D.parts['beard_' + beardK] });
  if (hairPart) use.push({ key: 'hair', p: hairPart });

  // ---------------- identity: shaped MakeHuman positions per part
  const Wn = identityOf(look, spec);
  const W = new Float32Array(NI);
  for (const k in Wn) { const i = D.mi[k]; if (i !== undefined && i < NI) W[i] += Wn[k]; }
  const shaped = (p: Part) => {
    const o = new Float32Array(p.pos);
    for (const m of p.morph) {
      if (m.mi >= NI) continue;
      const w = W[m.mi];
      if (!w) continue;
      const sc = w * Q, I = m.idx, d = m.d;
      for (let j = 0; j < I.length; j++) { const v = I[j] * 3; o[v] += d[j * 3] * sc; o[v + 1] += d[j * 3 + 1] * sc; o[v + 2] += d[j * 3 + 2] * sc; }
    }
    return o;
  };
  const SP = use.map((u) => shaped(u.p));
  // hm08 -> the rig's head frame: crown and chin onto the painted head's, centred on its depth, width eased to it
  let s = 1, kx = 1, chinY = 0, zc = 0;
  if (wantHead) {
    const H = SP[0];
    chinY = H[D.chinV * 3 + 1];
    const crownY = H[D.crownV * 3 + 1];
    zc = (L.frontZ + L.backZ) / 2 + (H[D.crownV * 3 + 2] - D.parts.head.pos[D.crownV * 3 + 2]) * 0.5;
    s = P.hu / (crownY - chinY);
    kx = clamp((P.hw / P.hu) / (L.halfW / (L.crown - L.chin)), 0.9, 1.15);
  }
  const mapX = (v: number) => v * s * kx, mapY = (v: number) => P.chin + (v - chinY) * s, mapZ = (v: number) => P.hcz + (v - zc) * s;
  const neckSeg = rig.gg.plan?.segs.find((g) => g.part === 'neck');
  const r = rig.baseDims.rest;
  // ---------------- counts
  let nv = 0;
  for (const u of use) nv += u.p.n;
  const patch = wantHead && spec.eyepatch ? (spec.eyepatch === 'L' ? 1 : -1) : 0;
  const nvT = nv + (patch ? PATCH_V + STRAP_V : 0);
  // hats: hair inside the crown goes (above the hat's band, as gg/body.ts pirateHat places it); sides, back and tails stay
  const cutY = hatK ? P.browY + ((HAT_BAND[hatK] ?? 0.15) + 0.05) * P.hu : Infinity;
  const pos = new Float32Array(nvT * 3), uv = new Float32Array(nvT * 2), col = new Float32Array(nvT * 3), reg = new Float32Array(nvT);
  const si = new Uint16Array(nvT * 4), sw = new Float32Array(nvT * 4);
  const index: number[] = [];
  const weld = new Int32Array(nvT);
  for (let i = 0; i < nvT; i++) weld[i] = i;
  const exprD: Float32Array[] = [];
  for (let e = 0; e < NM; e++) exprD.push(new Float32Array(nvT * 3));
  const ex = EXPR.map((n) => D.mi[n]);
  const bHead = rig.boneIdx('head'), bNeck = rig.boneIdx('neck'), bHair = rig.boneIdx('hair');
  // the look's skin colour as albedo (a touch under the painted page's: the HD head is smooth-shaded and lit, not painted)
  const skin = lin(app.skin).multiplyScalar(0.86), hairC = lin(app.hair);
  const beardC = lin(typeof x.beardColor === 'string' ? parseInt(x.beardColor.replace('#', ''), 16) : app.hair);
  const eyeC = lin(app.eyeColor ?? 0x5a3a22);
  const stub = hairC.clone().multiplyScalar(0.55);
  const shaved = !hairStyle && (app.hairStyle === 'shaved' || app.hairStyle === 'buzz');
  const bald = wantHead && !hairStyle && !shaved && !hatK;
  const sunK = clamp(0.5 + 0.6 * (app.age ?? 0) - 0.25 * fem + (Number(x.sun) || 0) + (x.officer ? -0.25 : 0), 0, 1.3);
  const stubBeard = fem < 0.5 ? (look.beard === 'stubble' ? 0.55 : beardK ? 0.35 : 0.14 * clamp(1 - (app.age ?? 0), 0, 1)) : 0;
  let v0 = 0, tris = 0;
  const keyW = new Map<string, number>();
  let hairO = -1, hairN = 0, eyesO = -1, eyesN = 0;
  use.forEach((u, ui) => {
    const p = u.p, S = SP[ui], n = p.n;
    const isHand = u.key === 'hand', side = u.side ?? 1;
    if (u.key === 'hair') { hairO = v0; hairN = n; }
    if (u.key === 'eyes') { eyesO = v0; eyesN = n; }
    const regv = u.key === 'head' || isHand ? 0 : p.reg;
    const hk = side < 0 ? 'R' : 'L';
    const hb = isHand ? [rig.boneIdx('hand' + hk), rig.boneIdx('fing1' + hk), rig.boneIdx('fing2' + hk), rig.boneIdx('thumb' + hk)] : null;
    const Lh = P.wristY - P.tipY;
    const hr = side > 0 ? r.handL : r.handR;
    for (let i = 0; i < n; i++) {
      const o = v0 + i;
      let X: number, Y: number, Z: number;
      if (isHand) { X = hr[0] + side * S[i * 3] * Lh; Y = hr[1] + S[i * 3 + 1] * Lh; Z = hr[2] + S[i * 3 + 2] * Lh; } else { X = mapX(S[i * 3]); Y = mapY(S[i * 3 + 1]); Z = mapZ(S[i * 3 + 2]); }
      if (isHand) {
        const w = p.w!;
        si.set(hb!, o * 4);
        sw[o * 4] = w[i * 4] / 255; sw[o * 4 + 1] = w[i * 4 + 1] / 255; sw[o * 4 + 2] = w[i * 4 + 2] / 255; sw[o * 4 + 3] = w[i * 4 + 3] / 255;
      } else {
        let w1 = 0, b1 = bNeck;
        if (u.key === 'head') {
          // the neck below the jaw follows the neck bone, tucked inside the painted neck at its bottom edge
          const front = clamp((Z - (P.hcz - 0.25 * P.hu)) / (0.55 * P.hu), 0, 1);
          const yA = P.chin + (0.3 - 0.32 * front) * P.hu;
          w1 = sstep(yA, yA - 0.2 * P.hu, Y);
          if (neckSeg && p.sub && p.sub[i] === 3) {
            const t = sstep(mapY(L.neckBot + 0.18), mapY(L.neckBot), Y);
            if (t > 0) {
              const u2 = clamp((Y - neckSeg.y0) / (neckSeg.y1 - neckSeg.y0), 0, 1);
              const cz = neckSeg.b[1] + (neckSeg.t[1] - neckSeg.b[1]) * u2;
              const rx = (neckSeg.b[2] + (neckSeg.t[2] - neckSeg.b[2]) * u2) * 0.97, rz = (neckSeg.b[3] + (neckSeg.t[3] - neckSeg.b[3]) * u2) * 0.97;
              const dz = Z - cz, e = Math.hypot(X / rx, dz / rz);
              if (e > 1) { const k = 1 + (1 / e - 1) * t; X *= k; Z = cz + dz * k; }
            }
          }
        } else if (u.key === 'hair' && bHair >= 0 && bHair !== bHead) {
          // long hair below the jaw swings on the hair bone
          w1 = sstep(P.chin + 0.25 * P.hu, P.chin - 0.4 * P.hu, Y) * (Z < P.hcz + 0.1 * P.hu ? 1 : 0.3); b1 = bHair;
        }
        si[o * 4] = bHead; si[o * 4 + 1] = b1; sw[o * 4] = 1 - w1; sw[o * 4 + 1] = w1;
      }
      pos[o * 3] = X; pos[o * 3 + 1] = Y; pos[o * 3 + 2] = Z;
      uv[o * 2] = p.uv[i * 2]; uv[o * 2 + 1] = p.uv[i * 2 + 1];
      // tint (linear)
      let cr = skin.r, cg = skin.g, cb = skin.b;
      if (u.key === 'head') {
        const sub = p.sub ? p.sub[i] : 0;
        if (sub === 1) { cr = 0.5; cg = 0.3; cb = 0.28; } else if (sub === 2) { cg *= 0.82; cb *= 0.8; } else {
          const sc = p.scalp ? p.scalp[i] / 255 : 0, bz = p.beard ? p.beard[i] / 255 : 0, sn = p.sun ? (p.sun[i] / 255) * sunK : 0;
          // weather: nose, cheekbones, forehead and ear rims run redder and darker
          if (sn > 0) { cr *= 1 + 0.05 * sn; cg *= 1 - 0.13 * sn; cb *= 1 - 0.2 * sn; }
          // the scalp under the hair takes the hair's colour (no skin through the cards); stubble on the jaw
          const a = (shaved ? sc * 0.55 : hairStyle ? sc * 0.85 : 0) + bz * stubBeard;
          if (a > 0) { const t = Math.min(0.85, a); cr += (stub.r - cr) * t; cg += (stub.g - cg) * t; cb += (stub.b - cb) * t; }
        }
      } else if (u.key === 'eyes') { cr = eyeC.r; cg = eyeC.g; cb = eyeC.b; } else if (u.key === 'teeth') { const y = (app.age ?? 0) > 0.6 ? 0.8 : 0.92; cr = 0.9 * y; cg = 0.84 * y; cb = 0.7 * y; } else if (u.key === 'brow') {
        const bc = (app.age ?? 0) > 0.6 ? beardC : hairC; cr = bc.r * 0.85; cg = bc.g * 0.85; cb = bc.b * 0.85;
      } else if (u.key === 'lashes') { cr = hairC.r * 0.4; cg = hairC.g * 0.4; cb = hairC.b * 0.4; } else if (u.key === 'hair') { cr = hairC.r; cg = hairC.g; cb = hairC.b; } else if (u.key === 'beard') { cr = beardC.r; cg = beardC.g; cb = beardC.b; }
      col[o * 3] = cr; col[o * 3 + 1] = cg; col[o * 3 + 2] = cb;
      reg[o] = regv;
      if (u.key === 'head' && bald && p.scalp && (!p.sub || p.sub[i] === 0)) reg[o] = 0.4 * (p.scalp[i] / 255);
      // weld (uv seams share the neutral position)
      if (u.key === 'head' || isHand) {
        const kk = u.key + side + ':' + Math.round(p.pos[i * 3] * 1e4) + ',' + Math.round(p.pos[i * 3 + 1] * 1e4) + ',' + Math.round(p.pos[i * 3 + 2] * 1e4);
        const wv = keyW.get(kk);
        if (wv === undefined) keyW.set(kk, o); else weld[o] = wv;
      }
    }
    // expression morphs (the head frame's linear map)
    if (!isHand) for (const m of p.morph) {
      const e = ex.indexOf(m.mi);
      if (e < 0) continue;
      const A = exprD[e], I = m.idx, d = m.d;
      for (let j = 0; j < I.length; j++) {
        const v = (v0 + I[j]) * 3;
        A[v] = d[j * 3] * Q * s * kx; A[v + 1] = d[j * 3 + 1] * Q * s; A[v + 2] = d[j * 3 + 2] * Q * s;
      }
    }
    // triangles (the mirrored hand flips its winding; hats trim the hair; a mohawk keeps the middle strip)
    const ix = p.idx;
    for (let t = 0; t < ix.length; t += 3) {
      const a = v0 + ix[t], b = v0 + ix[t + 1], c = v0 + ix[t + 2];
      if (u.key === 'hair') {
        if ((pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3 > cutY) continue;
        if (hairStyle?.mode === 'mohawk' && Math.abs(pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3 > 0.16 * P.hu) continue;
      }
      if (side < 0) index.push(a, c, b); else index.push(a, b, c);
      tris++;
    }
    v0 += n;
  });
  // ---------------- the scalp under the hair's cards takes the hair's root colour (no skin between strands)
  if (hairO >= 0 && wantHead) {
    const hp: number[] = [];
    for (let i = hairO; i < hairO + hairN; i++) if (pos[i * 3 + 1] < cutY) hp.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const sub = D.parts.head.sub, r0 = (0.03 * P.hu) ** 2, r1 = (0.085 * P.hu) ** 2, yMin = P.browY - 0.02 * P.hu;
    for (let i = 0; i < D.parts.head.n; i++) {
      if ((sub && sub[i] !== 0) || pos[i * 3 + 1] < yMin) continue;
      const x0 = pos[i * 3], y0 = pos[i * 3 + 1], z0 = pos[i * 3 + 2];
      let dm = 1e9;
      for (let j = 0; j < hp.length; j += 3) { const dx = x0 - hp[j], dy = y0 - hp[j + 1], dz = z0 - hp[j + 2], d = dx * dx + dy * dy + dz * dz; if (d < dm) dm = d; }
      const t = (1 - sstep(r0, r1, dm)) * 0.85;
      if (t > 0) { col[i * 3] += (stub.r - col[i * 3]) * t; col[i * 3 + 1] += (stub.g - col[i * 3 + 1]) * t; col[i * 3 + 2] += (stub.b - col[i * 3 + 2]) * t; }
    }
  }
  // ---------------- buns / top knots, hair tucked under a brim
  if (hairO >= 0) {
    if (hairStyle?.mode === 'bun' || hairStyle?.mode === 'topknot') coilTail(pos, hairO, hairN, P, hairStyle.mode);
    if (hatK) for (let i = hairO; i < hairO + hairN; i++) {
      const t = sstep(cutY - 0.2 * P.hu, cutY, pos[i * 3 + 1]);
      if (t <= 0) continue;
      const k = 1 - 0.1 * t;
      pos[i * 3] *= k; pos[i * 3 + 2] = P.hcz + (pos[i * 3 + 2] - P.hcz) * k;
    }
  }
  // ---------------- eyepatch: a cupped leather patch and its strap, hugging the head
  if (patch) tris += eyePatch(patch, v0, use[0].p.n, pos, uv, col, reg, si, sw, index, P, eyesO, eyesN, bHead);
  // ---------------- geometry
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aReg', new THREE.BufferAttribute(reg, 1));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  geo.setIndex(nvT > 65535 ? new THREE.BufferAttribute(new Uint32Array(index), 1) : new THREE.BufferAttribute(new Uint16Array(index), 1));
  const prop = rig.proportions;
  const bandP = wantHead && hatK && HAT_BAND[hatK] != null ? [0, P.browY + HAT_BAND[hatK] * P.hu, P.hcz] : null;
  if (prop) reshapeBody(geo, rig.baseDims, prop, rig.boneOf, bandP ? [{ bone: 'head', p: bandP }] : []);
  const hs = prop?.head ?? 1;
  if (hs !== 1) for (let e = 0; e < EXPR.length; e++) { const A = exprD[e]; for (let i = 0; i < A.length; i++) A[i] *= hs; }
  // eye look morphs (after the proportion pass): rotations about the eyeball centres
  if (eyesO >= 0) {
    const cL = [0, 0, 0, 0], cR = [0, 0, 0, 0];
    for (let i = eyesO; i < eyesO + eyesN; i++) { const c = pos[i * 3] > 0 ? cL : cR; c[0] += pos[i * 3]; c[1] += pos[i * 3 + 1]; c[2] += pos[i * 3 + 2]; c[3]++; }
    for (const c of [cL, cR]) { c[0] /= c[3] || 1; c[1] /= c[3] || 1; c[2] /= c[3] || 1; }
    const ax = 0.42, ay = 0.32, AX = exprD[EXPR.length], AY = exprD[EXPR.length + 1];
    for (let i = eyesO; i < eyesO + eyesN; i++) {
      const c = pos[i * 3] > 0 ? cL : cR;
      const dx = pos[i * 3] - c[0], dy = pos[i * 3 + 1] - c[1], dz = pos[i * 3 + 2] - c[2];
      // yaw (+ = toward the character's left) and pitch (+ = down)
      AX[i * 3] = dx * Math.cos(ax) + dz * Math.sin(ax) - dx; AX[i * 3 + 2] = -dx * Math.sin(ax) + dz * Math.cos(ax) - dz;
      AY[i * 3 + 1] = dy * Math.cos(ay) - dz * Math.sin(ay) - dy; AY[i * 3 + 2] = dy * Math.sin(ay) + dz * Math.cos(ay) - dz;
    }
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(weldedNormals(pos, index, weld, nvT), 3));
  if (wantHead) { geo.morphAttributes.position = exprD.map((a) => new THREE.BufferAttribute(a, 3)); geo.morphTargetsRelative = true; }
  // ---------------- the painted hat (built round the painted head and its hair shell) shrinks onto the HD head and hair
  const hatFit = bandP ? fitHat(rig, pos, bandP[1], (prop?.head ?? 1) * P.hu, D.parts.head.n, hairO, hairN) : null;
  // ---------------- mesh
  const mat = hdMaterial(faceMap, faceN, hairMap, rig.uniforms, shellMap, beardC);
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = 'hdHead';
  mesh.frustumCulled = false;
  mesh.castShadow = shadows; mesh.receiveShadow = true;
  mesh.customDepthMaterial = hdDepthMaterial(faceMap, hairMap);
  mesh.bind(rig.skel, new THREE.Matrix4());
  if (wantHead) mesh.updateMorphTargets();
  const hd = new HDHead(rig, mesh, tris, wantHead, wantHands);
  hd.hatFit = hatFit;
  return hd;
}

/** extents round the hat band: the HD head + hair against the painted head + hair shell (head-bone, non-hat vertices) */
function fitHat(rig: HumanRig, pos: Float32Array, y0: number, hu: number, headN: number, hairO: number, hairN: number): HatFit | null {
  const win = 0.05 * hu;
  let hw = 0, za = Infinity, zb = -Infinity;
  const scan = (o: number, n: number) => {
    for (let i = o; i < o + n; i++) {
      if (Math.abs(pos[i * 3 + 1] - y0) > win) continue;
      hw = Math.max(hw, Math.abs(pos[i * 3])); za = Math.min(za, pos[i * 3 + 2]); zb = Math.max(zb, pos[i * 3 + 2]);
    }
  };
  scan(0, headN);
  if (hairO >= 0) scan(hairO, hairN);
  const g = rig.mesh.geometry, gp = g.getAttribute('position') as THREE.BufferAttribute, si = g.getAttribute('skinIndex') as THREE.BufferAttribute;
  const hv = rig.gg.hatV, bh = rig.boneIdx('head');
  let lw = 0, la = Infinity, lb = -Infinity;
  // (the painted head is a low-poly prism with few rings: its upper half's extent stands for the band's)
  for (let i = 0; i < gp.count; i++) {
    if (hv[i] || si.getX(i) !== bh || gp.getY(i) < y0 - 3 * win || gp.getY(i) > y0 + 4 * win) continue;
    lw = Math.max(lw, Math.abs(gp.getX(i))); la = Math.min(la, gp.getZ(i)); lb = Math.max(lb, gp.getZ(i));
  }
  if (!(hw > 0 && lw > 0 && zb > za && lb > la)) return null;
  const k = clamp(((hw / lw + (zb - za) / (lb - la)) / 2) * 1.08, 0.62, 1);
  return { y0, z0: (la + lb) / 2, z1: (za + zb) / 2, k };
}

function weldedNormals(pos: Float32Array, I: number[], weld: Int32Array, n: number): Float32Array {
  const nrm = new Float32Array(n * 3);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
    const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    for (let k = 0; k < 3; k++) { const w = weld[I[t + k]] * 3; nrm[w] += nx; nrm[w + 1] += ny; nrm[w + 2] += nz; }
  }
  for (let v = 0; v < n; v++) {
    const w = weld[v] * 3;
    const l = Math.hypot(nrm[w], nrm[w + 1], nrm[w + 2]) || 1;
    if (w === v * 3) continue;
    nrm[v * 3] = nrm[w] / l; nrm[v * 3 + 1] = nrm[w + 1] / l; nrm[v * 3 + 2] = nrm[w + 2] / l;
  }
  for (let v = 0; v < n; v++) {
    if (weld[v] !== v) continue;
    const l = Math.hypot(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]) || 1;
    nrm[v * 3] /= l; nrm[v * 3 + 1] /= l; nrm[v * 3 + 2] /= l;
  }
  return nrm;
}

/** wind a ponytail's tail into a bun at the back of the head (or a top knot on the crown) */
function coilTail(pos: Float32Array, o0: number, n: number, P: Props, mode: 'bun' | 'topknot') {
  const yTop = P.chin + 0.55 * P.hu, zBack = P.hcz - 0.25 * P.hu;
  let yMin = Infinity;
  for (let i = o0; i < o0 + n; i++) if (pos[i * 3 + 2] < zBack && pos[i * 3 + 1] < yTop) yMin = Math.min(yMin, pos[i * 3 + 1]);
  if (!Number.isFinite(yMin)) return;
  const c = mode === 'bun' ? [0, P.chin + 0.62 * P.hu, P.hcz - 0.56 * P.hu] : [0, P.crown + 0.02 * P.hu, P.hcz - 0.05 * P.hu];
  const R = 0.16 * P.hu;
  for (let i = o0; i < o0 + n; i++) {
    const y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (!(z < zBack && y < yTop)) continue;
    const t = clamp((yTop - y) / (yTop - yMin), 0, 1);
    const a = t * Math.PI * 3.2, rr = R * (1 - 0.55 * t), off = pos[i * 3] * 0.24;
    if (mode === 'bun') {
      pos[i * 3] = c[0] + Math.cos(a) * rr + off;
      pos[i * 3 + 1] = c[1] + Math.sin(a) * rr * 0.9;
      pos[i * 3 + 2] = c[2] - 0.05 * P.hu * (1 - t) - (z - zBack) * 0.15;
    } else {
      pos[i * 3] = c[0] + Math.cos(a) * rr + off;
      pos[i * 3 + 1] = c[1] + 0.12 * P.hu * (1 - t) + (z - zBack) * 0.1;
      pos[i * 3 + 2] = c[2] + Math.sin(a) * rr * 0.9;
    }
  }
}

/**
 * The eyepatch: a cupped leather disc over the socket and a strap running diagonally over the brow and round the
 * back of the head, both following the head's surface (raycast against its vertices). Leather = the skin detail
 * layer tinted dark. Returns the triangles added.
 */
function eyePatch(side: 1 | -1, o0: number, nHead: number, pos: Float32Array, uv: Float32Array, col: Float32Array, reg: Float32Array,
  si: Uint16Array, sw: Float32Array, index: number[], P: Props, eyesO: number, eyesN: number, bHead: number): number {
  const hu = P.hu;
  const hc = [0, P.chin + 0.55 * hu, P.hcz];
  // the eye centre (that side's eyeball)
  const e = [0, 0, 0]; let ne = 0;
  for (let i = eyesO; i < eyesO + eyesN; i++) if (Math.sign(pos[i * 3]) === side) { e[0] += pos[i * 3]; e[1] += pos[i * 3 + 1]; e[2] += pos[i * 3 + 2]; ne++; }
  if (!ne) return 0;
  e[0] /= ne; e[1] /= ne; e[2] /= ne;
  // head surface radius along a direction (max over the head vertices inside a narrow cone)
  const surf = (d: number[]) => {
    let best = 0;
    for (let i = 0; i < nHead; i++) {
      const vx = pos[i * 3] - hc[0], vy = pos[i * 3 + 1] - hc[1], vz = pos[i * 3 + 2] - hc[2];
      const l = Math.hypot(vx, vy, vz) || 1;
      if ((vx * d[0] + vy * d[1] + vz * d[2]) / l > 0.975) best = Math.max(best, l);
    }
    return best || 0.5 * hu;
  };
  const norm = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const uvF = [uv[0], uv[1]]; // any skin texel region: the leather grain is the skin's detail layer
  let v = o0;
  const put = (p: number[], u0: number, v1: number) => {
    pos[v * 3] = p[0]; pos[v * 3 + 1] = p[1]; pos[v * 3 + 2] = p[2];
    uv[v * 2] = uvF[0] + u0 * 0.02; uv[v * 2 + 1] = uvF[1] + v1 * 0.02;
    col[v * 3] = 0.03; col[v * 3 + 1] = 0.022; col[v * 3 + 2] = 0.018;
    reg[v] = 0; si[v * 4] = bHead; sw[v * 4] = 1;
    return v++;
  };
  let tris = 0;
  // patch: centre + rings, each point pushed out of the head surface
  const ed = norm([e[0] - hc[0], e[1] - hc[1], e[2] - hc[2]]);
  const right = norm([ed[2], 0, -ed[0]]), up = norm([right[1] * ed[2] - right[2] * ed[1], right[2] * ed[0] - right[0] * ed[2], right[0] * ed[1] - right[1] * ed[0]]);
  const rx = 0.19 * hu, ry = 0.14 * hu;
  const at = (lx: number, ly: number, lift: number) => {
    const p = [e[0] + right[0] * lx + up[0] * ly, e[1] + right[1] * lx + up[1] * ly, e[2] + right[2] * lx + up[2] * ly];
    const d = norm([p[0] - hc[0], p[1] - hc[1], p[2] - hc[2]]);
    const R = surf(d) + lift;
    return [hc[0] + d[0] * R, hc[1] + d[1] * R, hc[2] + d[2] * R];
  };
  const c0 = put(at(0, 0, 0.045 * hu), 0, 0);
  for (let k = 1; k <= PATCH_RINGS; k++) {
    const f = k / PATCH_RINGS;
    for (let j = 0; j < PATCH_SEG; j++) {
      const a = (j / PATCH_SEG) * Math.PI * 2;
      put(at(Math.cos(a) * rx * f, Math.sin(a) * ry * f, (0.045 - 0.032 * f * f) * hu), Math.cos(a) * f, Math.sin(a) * f);
    }
  }
  for (let j = 0; j < PATCH_SEG; j++) {
    const a = c0 + 1 + j, b = c0 + 1 + ((j + 1) % PATCH_SEG);
    index.push(c0, b, a); tris++;
    for (let k = 1; k < PATCH_RINGS; k++) {
      const a0 = c0 + 1 + (k - 1) * PATCH_SEG + j, b0 = c0 + 1 + (k - 1) * PATCH_SEG + ((j + 1) % PATCH_SEG);
      const a1 = a0 + PATCH_SEG, b1 = b0 + PATCH_SEG;
      index.push(a0, b1, a1, a0, b0, b1); tris += 2;
    }
  }
  // strap: a ring through the eye, rising over the far temple, round the back of the head
  const far = norm([-side * 0.45 * hu, 0.32 * hu, 0.15 * hu]);
  const e1 = ed;
  const dt = far[0] * e1[0] + far[1] * e1[1] + far[2] * e1[2];
  const e2 = norm([far[0] - e1[0] * dt, far[1] - e1[1] * dt, far[2] - e1[2] * dt]);
  const nP = norm([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
  const hw = 0.028 * hu;
  const s0 = v;
  for (let k = 0; k < STRAP_N; k++) {
    const a = 0.3 + (k / (STRAP_N - 1)) * (Math.PI * 2 - 0.6);
    const d = norm([e1[0] * Math.cos(a) + e2[0] * Math.sin(a), e1[1] * Math.cos(a) + e2[1] * Math.sin(a), e1[2] * Math.cos(a) + e2[2] * Math.sin(a)]);
    const R = surf(d) + 0.012 * hu;
    const p = [hc[0] + d[0] * R, hc[1] + d[1] * R, hc[2] + d[2] * R];
    put([p[0] + nP[0] * hw, p[1] + nP[1] * hw, p[2] + nP[2] * hw], k * 0.3, 0);
    put([p[0] - nP[0] * hw, p[1] - nP[1] * hw, p[2] - nP[2] * hw], k * 0.3, 1);
  }
  for (let k = 0; k < STRAP_N - 1; k++) {
    const a = s0 + k * 2;
    index.push(a, a + 1, a + 3, a, a + 3, a + 2); tris += 2;
  }
  return tris;
}
