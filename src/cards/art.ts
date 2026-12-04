// LIVE CARD ART: every card's picture is a tiny diorama rendered from the actual 3D world: the real character or
// creature that performs the skill plays its anim on a ship's deck, with the game's own VFX (a private FxSystem), lit
// per type (morning steel, powder dusk, storm slate, ember night...). All stages live far apart in ONE scene; each
// renders into a 4x MSAA scratch target and is copied into a shared HDR atlas (8 x 3 tiles of 256 x 298).
//   - round-robin: `budget` tiles a frame (the playing card every frame), only tiles whose card is on screen
//   - stages step every frame while shown (anim + fx), are paused when hidden, freed 20 s after the last user
//   - acquireArt(id) -> ArtHandle { texture, rect, visible, priority, match(worldCam, k), restart(), release() }
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SKILLS } from '../data/skills';
import { CAPTAIN_LOOK, CREW_POOL } from '../data/crew';
import { ANIMALS } from '../data/animals';
import type { CharLook, SkillDef, SkillType } from '../data/types';
import { buildCharacter, type Character } from '../chars/character';
import { buildCreature, Creature } from '../chars/creatures';
import { marineGrunt } from '../chars/presets';
import { FxSystem } from '../gfx/fx';
import { model, type ModelName } from '../gfx/models';
import { overlay } from './overlay';
import { stylize as houseStyle, celGrass, grassSpots, GRASS_PAL } from '../gfx/style';
import { buildShip, type ShipModel } from '../gfx/ship';
import { floraGroup, type FloraPlacement, type FloraKind } from '../gfx/props/flora';
import { setpiece } from '../gfx/setpieces';

export const TILE_W = 256, TILE_H = 304, COLS = 8, ROWS = 3;
const STAGE_Y = 300, STAGE_GAP = 400;

export interface ArtHandle {
  /** the shared HDR atlas */
  readonly texture: THREE.Texture;
  /** this card's tile in the atlas (u0, v0, du, dv) */
  readonly rect: THREE.Vector4;
  /** rendered at least once */
  readonly ready: boolean;
  /** on screen: keep it animating */
  visible: boolean;
  /** render every frame (the card being played) */
  priority: boolean;
  /** turn the art camera toward a world camera's view of the performer (k 0..1) */
  match(cam: THREE.Camera | null, k: number): void;
  /** restart the loop (hover) */
  restart(): void;
  release(): void;
}

// ------------------------------------------------------------------------------------------------ moods
interface Mood { key: number; keyI: number; keyDir: [number, number, number]; rim: number; rimI: number; sky: number; ground: number; hemiI: number; zen: number; hor: number; sea: number; sun: number; fog: number; env: number; props: ModelName[] }
const MOOD: Record<SkillType, Mood> = {
  sword: { key: 0xfff0da, keyI: 3.2, keyDir: [0.5, 0.75, 0.55], rim: 0xbcd4ff, rimI: 2.2, sky: 0xbfd6f2, ground: 0x6a5440, hemiI: 0.9, zen: 0x3c6ea8, hor: 0xd6e2ea, sea: 0x24486a, sun: 0xfff2d8, fog: 0xc4d2de, env: 0.45, props: ['crate', 'barrel'] },
  gun: { key: 0xffc890, keyI: 2.9, keyDir: [0.7, 0.45, 0.45], rim: 0xffd8a8, rimI: 1.8, sky: 0xe0b890, ground: 0x4a3424, hemiI: 0.7, zen: 0x4a4a6a, hor: 0xe8a878, sea: 0x343244, sun: 0xffc080, fog: 0xc89878, env: 0.4, props: ['barrel', 'lantern'] },
  fist: { key: 0xfff0d2, keyI: 3.4, keyDir: [0.3, 0.85, 0.5], rim: 0xffe0c0, rimI: 1.6, sky: 0xc4daf0, ground: 0x6a5038, hemiI: 0.95, zen: 0x3a6aa8, hor: 0xdbe6ec, sea: 0x24506e, sun: 0xffffff, fog: 0xc8d6e0, env: 0.45, props: ['crate', 'crate_small'] },
  animal: { key: 0xffe2a8, keyI: 3.0, keyDir: [0.55, 0.65, 0.5], rim: 0xd8ffc0, rimI: 1.6, sky: 0xc8dcb0, ground: 0x5a4a30, hemiI: 0.95, zen: 0x4a7a72, hor: 0xe0e4b0, sea: 0x2a5a52, sun: 0xfff0c0, fog: 0xc8d4b0, env: 0.4, props: ['driftwood', 'bucket'] },
  ship: { key: 0xd8e4f2, keyI: 2.3, keyDir: [-0.4, 0.8, 0.45], rim: 0xa8c0e0, rimI: 2.4, sky: 0x8a98a8, ground: 0x3a3430, hemiI: 0.8, zen: 0x283440, hor: 0x8a96a2, sea: 0x18242e, sun: 0xd0dce8, fog: 0x7a8894, env: 0.35, props: ['cannon', 'lifebuoy'] },
  fire: { key: 0xff9a5a, keyI: 2.4, keyDir: [0.6, 0.5, 0.5], rim: 0xff7a3a, rimI: 2.6, sky: 0x6a4a5a, ground: 0x2a1a14, hemiI: 0.55, zen: 0x16122a, hor: 0xc0603a, sea: 0x1e1418, sun: 0xff8040, fog: 0x5a3430, env: 0.3, props: ['barrel', 'lantern'] },
  water: { key: 0xf0f8ff, keyI: 3.1, keyDir: [0.45, 0.8, 0.45], rim: 0xb8fff8, rimI: 2.0, sky: 0xbfe8f0, ground: 0x4a5a5a, hemiI: 1.0, zen: 0x2a7aa8, hor: 0xc6ecee, sea: 0x14687e, sun: 0xffffff, fog: 0xb4dce2, env: 0.5, props: ['lifebuoy', 'bucket'] },
  support: { key: 0xffd8a2, keyI: 3.0, keyDir: [0.65, 0.55, 0.5], rim: 0xffe8c0, rimI: 1.8, sky: 0xe8d4b4, ground: 0x5a4430, hemiI: 0.9, zen: 0x5a78ae, hor: 0xf0d0a0, sea: 0x3a5878, sun: 0xffe0a8, fog: 0xd8c4a4, env: 0.45, props: ['chest', 'lantern'] },
};

// ------------------------------------------------------------------------------------------------ the shared world
interface World {
  scene: THREE.Scene; fx: FxSystem; key: THREE.DirectionalLight; rim: THREE.DirectionalLight; hemi: THREE.HemisphereLight; fog: THREE.Fog;
  deck: THREE.MeshStandardMaterial; blob: THREE.Texture; domeGeo: THREE.SphereGeometry;
  atlas: THREE.WebGLRenderTarget; scratch: THREE.WebGLRenderTarget; copy: THREE.Mesh; copyScene: THREE.Scene; copyCam: THREE.OrthographicCamera;
}
let W: World | null = null;
const loaderT = new THREE.TextureLoader();
function deckTex(f: string, srgb: boolean) { const t = loaderT.load('models/ship/' + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; }

function world(): World {
  if (W) return W;
  const scene = new THREE.Scene(); scene.name = 'card-dioramas';
  const key = new THREE.DirectionalLight(0xffffff, 3); const rim = new THREE.DirectionalLight(0xffffff, 2); const hemi = new THREE.HemisphereLight(0xffffff, 0x404040, 1);
  scene.add(key, key.target, rim, rim.target, hemi);
  const fog = new THREE.Fog(0x888888, 9, 26); scene.fog = fog;
  const fx = new FxSystem(); fx.attach(scene); fx.ground = () => STAGE_Y;
  const arm = deckTex('wood_floor_deck_arm.jpg', false);
  const deck = new THREE.MeshStandardMaterial({ map: deckTex('wood_floor_deck_diff.jpg', true), normalMap: deckTex('wood_floor_deck_nor.jpg', false), aoMap: arm, roughnessMap: arm, roughness: 1, metalness: 0 });
  // blob shadow (soft contact shadow under feet)
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const blob = new THREE.CanvasTexture(c);
  const atlas = new THREE.WebGLRenderTarget(TILE_W * COLS, TILE_H * ROWS, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  atlas.scissorTest = true;
  const scratch = new THREE.WebGLRenderTarget(TILE_W, TILE_H, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
  const copyMat = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: scratch.texture } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D tSrc; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).rgb, 1.0); }', depthTest: false, depthWrite: false });
  const copy = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copyMat); copy.frustumCulled = false;
  const copyScene = new THREE.Scene(); copyScene.add(copy);
  W = { scene, fx, key, rim, hemi, fog, deck, blob, domeGeo: new THREE.SphereGeometry(70, 32, 16), atlas, scratch, copy, copyScene, copyCam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  return W;
}
let envDone = false;
function ensureEnv(r: THREE.WebGLRenderer) {
  if (envDone) return; envDone = true;
  const pm = new THREE.PMREMGenerator(r); world().scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
  r.initRenderTarget(world().atlas);
}

const DOME_VS = 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const DOME_FS = /* glsl */`
uniform vec3 uZen, uHor, uSea, uSun, uSunDir; varying vec3 vD;
void main(){
  vec3 d = normalize(vD); float y = d.y;
  vec3 sky = mix(uHor, uZen, pow(clamp(y, 0.0, 1.0), 0.55));
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  sky += uSun * (pow(s, 64.0) * 3.0 + pow(s, 6.0) * 0.35);
  // the sea below the horizon: darker with depth, a glitter path under the sun
  vec3 sea = mix(uHor * 0.75, uSea, clamp(-y * 6.0, 0.0, 1.0));
  float glit = pow(max(dot(normalize(vec3(d.x, -d.y, d.z)), normalize(uSunDir)), 0.0), 40.0);
  sea += uSun * glit * 0.6;
  vec3 c = y > 0.0 ? sky : sea;
  c = mix(c, uHor, exp(-abs(y) * 40.0) * 0.6); // haze band on the horizon
  gl_FragColor = vec4(c, 1.0);
}`;

// ------------------------------------------------------------------------------------------------ sets
// Every picture has a real place behind the fight: a sloop's deck (rail, mast, sails, rigging, the sea past the bow), a
// palm beach (sand, palms, tropical scrub, grass, rocks, driftwood) or a harbour shack front (porch, lantern, cargo,
// a table of bottles). One shared set per kind, moved into whichever stage renders (the others are hidden then).
type SetKind = 'deck' | 'beach' | 'harbour';
const SET_OF: Record<SkillType, SetKind> = { sword: 'deck', gun: 'deck', ship: 'deck', fire: 'deck', fist: 'harbour', support: 'harbour', animal: 'beach', water: 'beach' };
interface StageSet { group: THREE.Group; ship?: ShipModel; mastZ?: number }
const SETS = new Map<SetKind, StageSet>();
const texT = new THREE.TextureLoader();
function groundTex(path: string, rep: number, srgb: boolean) { const t = texT.load(path); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; }
function ground(diff: string, nor: string, size: number, rep: number, color = 0xffffff) {
  const g = new THREE.PlaneGeometry(size, size); g.rotateX(-Math.PI / 2);
  const m = new THREE.MeshStandardMaterial({ map: groundTex(diff, rep, true), normalMap: groundTex(nor, rep, false), color, roughness: 1, metalness: 0 });
  const me = new THREE.Mesh(g, m); me.receiveShadow = true; return me;
}
const M4 = (x: number, y: number, z: number, ry: number, s: number) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, s, s));
function put(g: THREE.Group, name: ModelName, x: number, z: number, ry: number, h?: number) { const o = model(name, { shadows: false, ...(h ? { h } : {}) }); o.position.set(x, 0, z); o.rotation.y = ry; g.add(o); return o; }
function stageSet(k: SetKind): StageSet {
  let S = SETS.get(k); if (S) return S;
  const g = new THREE.Group(); g.name = 'card-set:' + k; S = { group: g };
  if (k === 'deck') {
    // a sloop, bow away from the camera: the fight is on its deck, the mast and sails rise behind
    const ship = buildShip('sloop', { detail: 'near', figurehead: true });
    ship.group.rotation.y = Math.PI; g.add(ship.group);
    S.ship = ship; S.mastZ = ship.masts.length ? -ship.masts[0].z : -2;
    ship.group.position.y = -ship.deckY;
  } else if (k === 'beach') {
    g.add(ground('models/terrain/coast_sand_01_diff.jpg', 'models/terrain/coast_sand_01_nor.jpg', 44, 9, 0xf4e2c0));
    const F: FloraPlacement[] = [];
    const palm = (x: number, z: number, ry: number, s: number, v: number) => F.push({ kind: ('palm_' + v) as FloraKind, m: M4(x, 0, z, ry, s) });
    palm(-3.4, -4.2, 0.4, 1.0, 0); palm(2.9, -5.6, 2.1, 0.92, 1); palm(-0.6, -8.5, 1.2, 1.1, 2); palm(5.6, -3.2, 3.6, 0.85, 3); palm(-6.5, -6.8, 5.1, 1.05, 1);
    const plant = (kind: FloraKind, x: number, z: number, ry: number, s = 1) => F.push({ kind, m: M4(x, 0, z, ry, s) });
    plant('bush_a', -2.6, -3.2, 0.3); plant('fern_b', 1.8, -3.6, 1.2); plant('bush_c', 4.2, -4.6, 2.2); plant('fern_a', -4.6, -2.4, 0.8); plant('shrub_b', 0.6, -5.2, 2.9);
    plant('bush_b', -1.2, -6.0, 1.7, 1.2); plant('fern_c', 3.4, -2.6, 0.2, 0.8); plant('shrub_low', -3.0, -1.6, 1.1);
    g.add(floraGroup(F, { shadows: false }));
    const spots = grassSpots(420, -7, -9, 7, -1.2, () => 0, { h: [0.22, 0.5], seed: 7 });
    g.add(celGrass(spots, { pal: GRASS_PAL.tropic, ground: '#c8b07a' }));
    put(g, 'coast_rocks', 4.6, -2.0, 0.6); put(g, 'rock_b', -4.2, -1.0, 1.3, 0.5); put(g, 'driftwood', 2.4, 1.0, 2.6); put(g, 'conch', -1.6, 1.3, 0.4);
  } else {
    g.add(ground('models/tex1k/weathered_planks_diff.jpg', 'models/tex1k/weathered_planks_nor.jpg', 36, 12, 0xe8d4b8));
    const hut = setpiece('hut', { lod: 0, seed: 3 }); hut.position.set(0.4, 0, -6.4); g.add(hut);
    put(g, 'barrel', -2.6, -2.8, 0.3); put(g, 'barrel', -3.3, -3.4, 1.1); put(g, 'crate', 3.0, -3.0, 0.5); put(g, 'crate_small', 3.4, -2.2, 1.4);
    put(g, 'table', -3.6, -0.6, 0.2); put(g, 'bottles', -3.6, -0.6, 0.6).position.y = 0.78; put(g, 'goblets', -3.3, -0.4, 0.1).position.y = 0.78;
    put(g, 'stool', -2.7, 0.3, 0.7); put(g, 'lantern', 2.3, -1.6, 0.3); put(g, 'bucket', 4.2, -0.8, 0.9); put(g, 'basket', -1.6, -3.6, 2.0);
  }
  houseStyle(g);
  SETS.set(k, S); return S;
}

// ------------------------------------------------------------------------------------------------ performers
interface Who { look?: CharLook; weapon?: string | null; creature?: string; personality?: string }
function performer(def: SkillDef): Who {
  if (def.owner === 'companion') { const a = Object.values(ANIMALS).find((x) => x.ability === def.id); if (a) return { creature: a.id }; }
  if (def.owner === 'crew') { const c = CREW_POOL.find((x) => x.ability === def.id); if (c) return { look: c.look, personality: '' }; }
  const w: Record<string, string | null> = { flintlock_snap: 'flintlock', powder_keg: null, boarding_hook: null, rally_cry: 'cutlass', anchor_drop: 'cutlass' };
  return { look: CAPTAIN_LOOK, weapon: def.id in w ? w[def.id] : undefined, personality: '' };
}
type Actor = Character | Creature;
/** a Bluecoat of ordinary size (giants would dwarf the performer in a portrait frame) */
function humanMarine(seed: number): CharLook {
  for (let i = 0; i < 40; i++) { const l = marineGrunt(seed + i * 7); if (l.race === 'human') return l; }
  return marineGrunt(seed);
}
const isChar = (a: Actor): a is Character => !(a instanceof Creature);

// ------------------------------------------------------------------------------------------------ framing
/** camera position + look point that fit every point in a portrait frustum seen along -toCam (margins in) */
function fitCamera(pts: THREE.Vector3[], toCam: THREE.Vector3, fovDeg: number, aspect: number, outPos: THREE.Vector3, outLook: THREE.Vector3, mx = 0.1, my = 0.08) {
  const f = toCam.clone().normalize().negate(), rr = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(), u = new THREE.Vector3().crossVectors(rr, f);
  const tv = Math.tan(THREE.MathUtils.degToRad(fovDeg / 2)), tV = tv * (1 - my), tH = tv * aspect * (1 - mx);
  const X = pts.map((p) => p.dot(rr)), Y = pts.map((p) => p.dot(u)), Z = pts.map((p) => p.dot(f));
  const need = (c: number, A: number[], t: number) => { let m = -1e9; for (let i = 0; i < A.length; i++) m = Math.max(m, Math.abs(A[i] - c) / t - Z[i]); return m; };
  const solve = (A: number[], t: number) => { let lo = Math.min(...A), hi = Math.max(...A); for (let k = 0; k < 40; k++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (need(m1, A, t) < need(m2, A, t)) hi = m2; else lo = m1; } return (lo + hi) / 2; };
  const cx = solve(X, tH), cy = solve(Y, tV), d = Math.max(need(cx, X, tH), need(cy, Y, tV), 1);
  outPos.copy(rr).multiplyScalar(cx).addScaledVector(u, cy).addScaledVector(f, -d);
  outLook.copy(outPos).add(f);
}

// ------------------------------------------------------------------------------------------------ stage
interface Timer { at: number; f: () => void }
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

class Stage {
  readonly def: SkillDef; readonly slot: number; readonly root = new THREE.Group();
  readonly cam = new THREE.PerspectiveCamera(30, TILE_W / TILE_H, 0.1, 90);
  readonly rect: THREE.Vector4;
  actor: Actor | null = null; dummy: Character | null = null;
  users = 0; idleT = 0; visible = false; priority = false; ready = false; private unculled = false;
  t = 0; period = 3; lastRender = -1;
  private mood: Mood; private dome: THREE.Mesh; private timers: Timer[] = [];
  private camPos = new THREE.Vector3(); private camLook = new THREE.Vector3();
  private matchQ: THREE.Quaternion | null = null; private matchK = 0;
  private hits = 0; private anchorObj: THREE.Object3D | null = null; private anchorT = -1;
  private h = 1.8; private ranged = false; private set: SetKind = 'deck';
  private own: { dispose(): void }[] = [];
  readonly base = new THREE.Vector3();

  constructor(def: SkillDef, slot: number) {
    this.def = def; this.slot = slot; const w = world();
    const col = slot % COLS, row = Math.floor(slot / COLS);
    this.rect = new THREE.Vector4((col * TILE_W) / (TILE_W * COLS), (row * TILE_H) / (TILE_H * ROWS), TILE_W / (TILE_W * COLS), TILE_H / (TILE_H * ROWS));
    this.base.set((slot - COLS * ROWS / 2) * STAGE_GAP, STAGE_Y, 0);
    this.root.position.copy(this.base); w.scene.add(this.root);
    this.mood = MOOD[def.type];
    const M = this.mood;
    // backdrop + deck
    const dm = new THREE.ShaderMaterial({ vertexShader: DOME_VS, fragmentShader: DOME_FS, side: THREE.BackSide, depthWrite: false,
      uniforms: { uZen: { value: new THREE.Color(M.zen) }, uHor: { value: new THREE.Color(M.hor) }, uSea: { value: new THREE.Color(M.sea) }, uSun: { value: new THREE.Color(M.sun) }, uSunDir: { value: new THREE.Vector3(...M.keyDir).normalize() } } });
    this.dome = new THREE.Mesh(w.domeGeo, dm); this.dome.renderOrder = -10; this.dome.frustumCulled = false; this.root.add(this.dome);
    this.own.push(dm);
    this.set = SET_OF[def.type];
    // who performs it, on whom
    const who = performer(def);
    const tgt = def.target;
    this.ranged = def.range > 7 && tgt !== 'self' && tgt !== 'ally';
    if (who.creature) {
      const c = buildCreature(who.creature, { shadows: false }); this.actor = c; this.h = Math.max(1.1, c.height || 1.2);
    } else {
      const ch = buildCharacter(who.look!, { shadows: false, detail: 2, personality: who.personality ?? '', seed: 7, ...(who.weapon !== undefined ? { weapon: who.weapon } : {}) });
      this.actor = ch; this.h = Math.max(1.2, ch.height || 1.8);
    }
    this.root.add(this.actor.root);
    const s = this.h / 1.8, sk = Math.max(1, s * 0.9, ((this.actor as Creature).radius ?? 0.4) / 0.45);
    if (tgt !== 'self') {
      const ally = tgt === 'ally';
      const look = ally ? (CREW_POOL.find((c) => c.id === 'pim')?.look ?? CAPTAIN_LOOK) : humanMarine(3 + slot);
      this.dummy = buildCharacter(look, { shadows: false, detail: 2, personality: ally ? 'nervous' : 'guard', seed: 11 + slot });
      const ar = (this.actor as Creature).radius ?? 0.35;
      if (this.ranged) this.dummy.root.position.set(2.3 + ar, 0, -0.9);
      else if (ally) this.dummy.root.position.set(1.15 * sk, 0, 0.35);
      else this.dummy.root.position.set(1.45 * sk, 0, -0.25);
      this.root.add(this.dummy.root);
      if (ally) this.dummy.play('kneel', { loop: true });
    }
    // face each other (the performer cheats toward the camera)
    const tx = this.dummy ? this.dummy.root.position.x : 1, tz = this.dummy ? this.dummy.root.position.z : 1.6;
    this.actor.root.rotation.y = Math.atan2(tx, tz) - (this.dummy ? 0.45 : 0);
    if (this.dummy) this.dummy.root.rotation.y = Math.atan2(-tx, -tz) + 0.35;
    // contact shadows
    const blob = (o: THREE.Object3D, r: number) => { const g = new THREE.PlaneGeometry(r * 2, r * 2), mt = new THREE.MeshBasicMaterial({ map: w.blob, color: 0x000000, transparent: true, depthWrite: false, opacity: 0.55 }); this.own.push(g, mt); const m = new THREE.Mesh(g, mt); m.rotation.x = -Math.PI / 2; m.position.set(o.position.x, 0.012, o.position.z); this.root.add(m); };
    blob(this.actor.root, Math.max(0.55, ((this.actor as Creature).radius ?? 0.4) * 1.6)); if (this.dummy) blob(this.dummy.root, 0.55);
    // set dressing
    if (this.set === 'deck') M.props.forEach((p, i) => { if (p === 'cannon' || p === 'lifebuoy') return; const o = model(p, { shadows: false }); o.position.set(i ? 2.2 : -1.9, 0, i ? -1.6 : -1.2); o.rotation.y = i ? -0.5 : 0.7; this.root.add(o); });
    if (def.id === 'anchor_drop') { this.anchorObj = model('anchor', { h: 1.5 * s, shadows: false }); this.anchorObj.visible = false; this.root.add(this.anchorObj); }
    this.frame();
    this.actor.onEvent = (e: string) => { if (e === 'hit' || e === 'release') this.hit(); };
    this.loop();
  }

  /** the camera: fit performer (and target) in the portrait frame from a 3/4 front view */
  private frame() {
    const h = this.h, a = this.actor!.root.position, d = this.dummy?.root.position, r = Math.max(0.35, (this.actor as Creature).radius ?? 0.35);
    const pts = [new THREE.Vector3(a.x - r, 0, a.z), new THREE.Vector3(a.x + r, 0, a.z), new THREE.Vector3(a.x, h * 1.06, a.z), new THREE.Vector3(a.x, 0, a.z + r), new THREE.Vector3(a.x, 0, a.z - r)];
    // the target may be cropped by the frame edge (its near half stays in): the performer is the subject
    if (d) { const dh = this.dummy!.height || 1.8, k = this.ranged ? 0.18 : 0; pts.push(new THREE.Vector3(d.x - k, dh * (k ? 0.12 : 0), d.z), new THREE.Vector3(d.x - k, dh * 1.02, d.z)); }
    const toCam = this.ranged ? new THREE.Vector3(0.04, 0.3, 1) : d ? new THREE.Vector3(-0.12, 0.3, 1) : new THREE.Vector3(0.22, 0.26, 1);
    fitCamera(pts, toCam, 30, TILE_W / TILE_H, this.camPos, this.camLook);
  }

  restart() { this.t = this.period; }

  /** one beat of the loop: play the skill, the target reacts on the hit event (or a fallback time) */
  private loop() {
    const def = this.def, A = this.actor!, anim = def.anim;
    this.timers.length = 0; this.hits = 0; this.t = 0;
    const T = (at: number, f: () => void) => this.timers.push({ at, f });
    const P: Record<string, number> = { flurry: 2.4, shoot: 2.2, cheer: 2.8, throw: 2.4, point: 2.8, dash: 2.0, heavy: 2.6, sweep: 2.4, charge: 2.2, leap: 2.8, repair: 3.2, aim: 3.0, belch: 3.2, bite: 2.0, roar: 2.4, glow: 2.6, dive: 2.8 };
    this.period = (P[anim] ?? 2.6) + 0.6;
    if (this.dummy && def.target !== 'ally') T(0.05, () => this.dummy!.play('idle', { loop: true }));
    if (!isChar(A)) {
      // creatures: the ability id is an alias of their special (belch charges first)
      if (def.id === 'big_belch') { T(0.25, () => A.play('belch_charge')); T(1.15, () => A.play('belch')); }
      else T(0.3, () => A.play(def.id));
      T(this.period - 0.4, () => A.play('idle', { loop: true }));
    } else if (anim === 'aim') {
      T(0.25, () => A.play('aim')); T(1.35, () => A.play('shoot')); T(this.period - 0.5, () => A.play('idle', { loop: true }));
    } else if (anim === 'repair') {
      T(0.25, () => A.play('repair', { loop: true })); T(0.7, () => this.hit()); T(2.6, () => A.play('idle', { loop: true }));
    } else {
      T(0.25, () => A.play(anim));
    }
    // fallback hit when the anim has no event
    const fb: Record<string, number> = { cheer: 0.9, point: 0.9, glow: 1.0, roar: 0.9, dash: 0.6, charge: 0.7, leap: 1.1, dive: 1.1, sweep: 0.7, aim: 1.7, belch: 1.8, bite: 0.6 };
    T((fb[anim] ?? 0.85) + 0.25, () => { if (this.hits === 0) this.hit(); });
    this.timers.sort((a, b) => a.at - b.at);
  }

  /** world point helpers (stage space -> world) */
  private P(x: number, y: number, z: number, out = new THREE.Vector3()) { return out.set(x, y, z).add(this.base); }
  private hand(out: THREE.Vector3) {
    const A = this.actor!;
    if (isChar(A)) return A.bonePos('handR', out);
    return (A as Creature).mouthPos(out);
  }
  private target(out: THREE.Vector3, y = 0.62) {
    if (this.dummy) return this.P(this.dummy.root.position.x, (this.dummy.height || 1.8) * y, this.dummy.root.position.z, out);
    return this.P(1.6, 0.9, 0, out);
  }

  /** the skill's VFX (data skill.vfx) */
  private hit() {
    const fx = world().fx, def = this.def, i = this.hits++, q = { quiet: true } as const;
    const tp = this.target(new THREE.Vector3()), feet = this.target(new THREE.Vector3(), 0.02);
    const from = this.hand(new THREE.Vector3());
    const dir = _v2.copy(tp).sub(from).setY(0).normalize().clone();
    const react = (k: 'hit' | 'stagger' | 'knockdown' = 'hit') => { if (this.dummy && def.target !== 'ally') { this.dummy.play(k); this.dummy.flash?.(); } };
    switch (def.vfx) {
      case 'slash_arcs': fx.play('slash_arc', tp, { ...q, dir, scale: 0.55, flip: i % 2 === 1 }); fx.play('sparks', tp, { ...q, scale: 0.35 }); react(i >= 2 ? 'stagger' : 'hit'); break;
      case 'crown_slash': fx.play('slash_arc', tp, { ...q, dir, scale: 0.95 }); fx.play('impact', tp, { ...q, scale: 0.55 }); fx.play('sparks', tp, { ...q, scale: 0.6 }); fx.flashLight(tp, 0xffe0a0, 6, 0.3, 6); react('knockdown'); break;
      case 'muzzle_smoke': fx.play('muzzle_flash', from, { ...q, dir, scale: 0.45 }); fx.play('muzzle_smoke', from, { ...q, dir, scale: 0.45 }); fx.play('impact', tp, { ...q, scale: 0.35 }); react('stagger'); break;
      case 'tracer': fx.play('muzzle_flash', from, { ...q, dir, scale: 0.5 }); fx.play('muzzle_smoke', from, { ...q, dir, scale: 0.4 }); fx.play('sparks', tp, { ...q, scale: 0.5 }); fx.play('impact', tp, { ...q, scale: 0.4 }); react('knockdown'); break;
      case 'rally_ring': fx.play('rally_ring', this.P(this.actor!.root.position.x, 0.05, this.actor!.root.position.z), { ...q, scale: 0.4 }); fx.play('heal_motes', this.P(0, 1, 0), { ...q, scale: 0.5, duration: 1.2 }); break;
      case 'explosion': fx.fireball(from, feet, (p) => { fx.play('explosion', p, { ...q, scale: 0.32, debris: false }); fx.play('fire', p, { ...q, scale: 0.35, duration: 1.2 }); react('knockdown'); }, { ...q, scale: 0.35, speed: 9 }); break;
      case 'pans_burn': for (let k = 0; k < 3; k++) fx.fireball(from, _v.copy(feet).add(new THREE.Vector3((k - 1) * 0.6, 0, (k - 1) * 0.4)), (p) => { fx.play('fire', p, { ...q, scale: 0.25, duration: 1 }); fx.play('embers', p, { ...q, scale: 0.3, duration: 0.8 }); react(); }, { ...q, scale: 0.16, speed: 7 + k }); break;
      case 'fireball_split': fx.fireballSplit(from, feet, (p) => fx.play('explosion', p, { ...q, scale: 0.22, debris: false }), { ...q, scale: 0.4, speed: 8, spread: 1.4 }); setTimeout(() => react('knockdown'), 900); break;
      case 'anchor_fall': this.anchorT = 0; break;
      case 'water_trail': fx.play('spray', from, { ...q, dir, scale: 0.5 }); fx.play('splash_small', feet, { ...q, scale: 0.5 }); react('stagger'); break;
      case 'water_lance': fx.play('water_lance', from, { ...q, to: tp, scale: 0.4, onHit: (p) => { fx.play('splash_small', p, { ...q, scale: 0.45 }); react('stagger'); } }); break;
      case 'rope_line': fx.play('impact', tp, { ...q, scale: 0.35 }); react('stagger'); break;
      case 'wood_wave': fx.play('wood_chips', tp, { ...q, dir, scale: 0.5 }); fx.play('dust', feet, { ...q, scale: 0.45 }); react('knockdown'); break;
      case 'dust_charge': fx.play('dust', this.P(this.actor!.root.position.x, 0, this.actor!.root.position.z), { ...q, scale: 0.5 }); fx.play('impact', tp, { ...q, scale: 0.45 }); react('knockdown'); break;
      case 'feather_dive': fx.play('feathers', tp, { ...q, scale: 0.5 }); fx.play('impact', feet, { ...q, scale: 0.5 }); fx.play('dust', feet, { ...q, scale: 0.4 }); react('knockdown'); break;
      case 'heal_gears': fx.play('heal_motes', tp, { ...q, scale: 0.55, duration: 1.6 }); fx.flashLight(tp, 0x7affb0, 4, 0.6, 5); break;
      case 'coin_burst': fx.play('coins', tp, { ...q, scale: 0.5, count: 6 }); fx.play('impact', tp, { ...q, scale: 0.25 }); react(); break;
      case 'claw_marks': fx.play('slash_arc', tp, { ...q, dir, scale: 0.35, flip: true }); fx.play('impact', tp, { ...q, scale: 0.25 }); react(); break;
      case 'wind_cone': fx.play('spray', from, { ...q, dir, scale: 0.6, ramp: 'steam' }); fx.play('dust', feet, { ...q, scale: 0.5 }); react('stagger'); break;
      case 'flash': fx.play('flash', from, { ...q, scale: 0.6 }); fx.flashLight(from, 0xfff0b0, 10, 0.5, 8); react('stagger'); break;
      case 'shell_burst': fx.play('impact', tp, { ...q, scale: 0.55 }); fx.play('dust', feet, { ...q, scale: 0.4 }); react('knockdown'); break;
      case 'feathers': fx.play('feathers', tp, { ...q, scale: 0.5 }); fx.play('impact', tp, { ...q, scale: 0.3 }); react(); break;
      default: fx.play('impact', tp, { ...q, scale: 0.35 }); react();
    }
  }

  /** advance the loop and the bodies */
  step(dt: number) {
    this.t += dt;
    if (this.t >= this.period) this.loop();
    for (const tm of this.timers) if (tm.at >= 0 && this.t >= tm.at) { tm.at = -1; tm.f(); }
    const A = this.actor!;
    if (this.dummy) { _v.copy(A.root.position).add(this.base); this.dummy.update(dt, { lookAt: _v.setY(this.base.y + this.h * 0.8) }); }
    if (this.dummy) { _v.copy(this.dummy.root.position).add(this.base); _v.y = this.base.y + 1.3; }
    else _v.set(this.base.x, this.base.y + 1.2, this.base.z + 4);
    (A as Character).update(dt, { lookAt: _v });
    if (this.anchorObj && this.anchorT >= 0) {
      this.anchorT += dt; const d = this.dummy!.root.position, fall = Math.min(1, this.anchorT / 0.45);
      this.anchorObj.visible = this.anchorT < 1.6; this.anchorObj.position.set(d.x + 0.1, (1 - fall * fall) * 7, d.z - 0.2); this.anchorObj.rotation.set(0.15, 0.6, (1 - fall) * 0.6);
      if (fall >= 1 && this.anchorT - dt < 0.45) { const fx = world().fx, p = this.target(new THREE.Vector3(), 0.02); fx.play('impact', p, { quiet: true, scale: 0.7 }); fx.play('dust', p, { quiet: true, scale: 0.6 }); fx.play('wood_chips', p, { quiet: true, scale: 0.5 }); this.dummy?.play('knockdown'); }
      if (this.anchorT > 1.6) this.anchorT = -1;
    }
  }

  /** the art camera, optionally turned toward the world camera (play transition) */
  place() {
    const c = this.cam;
    c.position.copy(this.camPos).add(this.base); _v.copy(this.camLook).add(this.base); c.lookAt(_v);
    if (this.matchQ && this.matchK > 0) {
      // orbit the look point so the view direction becomes the world camera's
      const dist = c.position.distanceTo(_v), k = this.matchK;
      _q.copy(c.quaternion).slerp(this.matchQ, k); c.quaternion.copy(_q);
      _v2.set(0, 0, 1).applyQuaternion(_q).multiplyScalar(dist); c.position.copy(_v).add(_v2);
    }
    c.updateMatrixWorld();
  }
  match(cam: THREE.Camera | null, k: number) {
    if (!cam) { this.matchQ = null; this.matchK = 0; return; }
    if (!this.matchQ) this.matchQ = new THREE.Quaternion();
    cam.updateMatrixWorld(); _m.extractRotation(cam.matrixWorld); this.matchQ.setFromRotationMatrix(_m); this.matchK = k;
  }

  render(r: THREE.WebGLRenderer) {
    const w = world(), M = this.mood;
    w.key.color.setHex(M.key); w.key.intensity = M.keyI; w.key.position.set(...M.keyDir).multiplyScalar(10).add(this.base); w.key.target.position.copy(this.base);
    w.rim.color.setHex(M.rim); w.rim.intensity = M.rimI; w.rim.position.set(-M.keyDir[0] * 6, 4, -6).add(this.base); w.rim.target.position.copy(this.base);
    w.hemi.color.setHex(M.sky); w.hemi.groundColor.setHex(M.ground); w.hemi.intensity = M.hemiI;
    w.fog.color.setHex(M.fog); w.scene.environmentIntensity = M.env;
    this.place();
    if (!this.unculled && (isChar(this.actor!) || (this.actor as Creature).loaded)) {
      this.unculled = true; this.root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false; });
    }
    // the shared set: into this stage, the fight centred on it (on deck: between the rails, the mast ahead)
    const S = stageSet(this.set);
    if (S.group.parent !== this.root) this.root.add(S.group);
    const dx = this.dummy ? this.dummy.root.position.x : 0;
    S.group.position.set(this.set === 'deck' ? dx * 0.5 : 0, 0, this.set === 'deck' ? -(S.mastZ ?? 0) - 2.6 : 0);
    for (const st of slots) if (st && st !== this) st.root.visible = false;
    r.setRenderTarget(w.scratch); r.setClearColor(M.fog, 1); r.clear(true, true, false);
    r.render(w.scene, this.cam);
    for (const st of slots) if (st) st.root.visible = true;
    // copy into the atlas tile
    const x = (this.slot % COLS) * TILE_W, y = Math.floor(this.slot / COLS) * TILE_H;
    w.atlas.viewport.set(x, y, TILE_W, TILE_H); w.atlas.scissor.set(x, y, TILE_W, TILE_H);
    r.setRenderTarget(w.atlas); r.render(w.copyScene, w.copyCam);
    this.ready = true;
  }

  dispose() {
    this.actor?.dispose(); this.dummy?.dispose();
    for (const d of this.own) d.dispose();
    this.root.removeFromParent();
  }
}

// ------------------------------------------------------------------------------------------------ scheduler
const slots: (Stage | null)[] = new Array(COLS * ROWS).fill(null);
const bySkill = new Map<string, Stage>();
if (import.meta.env?.DEV) (window as unknown as Record<string, unknown>).__cardArt = { slots, bySkill };
let rr = 0, hooked = false, frameNo = 0;
/** tiles rendered per frame besides the priority ones */
export let artBudget = 2;
const _prevCol = new THREE.Color();
export function setArtBudget(n: number) { artBudget = Math.max(1, n | 0); }

function prepare(r: THREE.WebGLRenderer, dt: number) {
  const w = world(); frameNo++;
  let any = false;
  for (const s of slots) if (s && s.users > 0 && s.visible) { any = true; break; }
  // free stages nobody used for a while
  for (let i = 0; i < slots.length; i++) { const s = slots[i]; if (s && s.users <= 0) { s.idleT += dt; if (s.idleT > 20) { s.dispose(); slots[i] = null; bySkill.delete(s.def.id); } } }
  if (!any) return;
  ensureEnv(r);
  // the dioramas are never engine.view'ed: give them the game's look ourselves (new actors / props load async)
  if (frameNo % 20 === 1) houseStyle(w.scene);
  const prevTarget = r.getRenderTarget(), prevCol = r.getClearColor(_prevCol), prevA = r.getClearAlpha();
  w.fx.update(dt);
  for (const s of slots) if (s && s.users > 0 && s.visible) s.step(dt);
  let n = 0;
  for (const s of slots) if (s && s.users > 0 && s.visible && s.priority) { s.render(r); s.lastRender = frameNo; }
  for (const s of slots) if (s && s.users > 0 && s.visible && !s.ready && n < artBudget) { s.render(r); s.lastRender = frameNo; n++; }
  for (let k = 0; k < slots.length && n < artBudget; k++) {
    rr = (rr + 1) % slots.length; const s = slots[rr];
    if (!s || s.users <= 0 || !s.visible || s.lastRender === frameNo) continue;
    s.render(r); s.lastRender = frameNo; n++;
  }
  r.setRenderTarget(prevTarget); r.setClearColor(prevCol, prevA);
}

/** a live picture for a card (shared per skill: two cards of one skill show one stage) */
export function acquireArt(id: string): ArtHandle | null {
  const def = SKILLS[id]; if (!def) return null;
  if (!hooked) { hooked = true; overlay.onPrepare(prepare); }
  let st = bySkill.get(id);
  if (!st) {
    let slot = slots.indexOf(null);
    if (slot < 0) { // evict the stalest unused stage
      let best = -1, bt = -1; slots.forEach((s, i) => { if (s && s.users <= 0 && s.idleT > bt) { bt = s.idleT; best = i; } });
      if (best < 0) return null;
      slots[best]!.dispose(); bySkill.delete(slots[best]!.def.id); slots[best] = null; slot = best;
    }
    st = new Stage(def, slot); slots[slot] = st; bySkill.set(id, st);
  }
  const s = st; s.users++; s.idleT = 0;
  let vis = false, pri = false, released = false;
  const sync = () => { let v = false, p = false; for (const h of handles.get(s) ?? []) { v ||= h._v; p ||= h._p; } s.visible = v; s.priority = p; };
  const h = {
    _v: false, _p: false,
    get texture() { return world().atlas.texture as THREE.Texture; },
    get rect() { return s.rect; },
    get ready() { return s.ready; },
    get visible() { return vis; }, set visible(v: boolean) { vis = v; h._v = v; sync(); },
    get priority() { return pri; }, set priority(v: boolean) { pri = v; h._p = v; sync(); },
    match: (cam: THREE.Camera | null, k: number) => s.match(cam, k),
    restart: () => s.restart(),
    release: () => { if (released) return; released = true; h._v = h._p = false; handles.get(s)?.delete(h); sync(); s.users--; },
  };
  let set = handles.get(s); if (!set) { set = new Set(); handles.set(s, set); } set.add(h);
  return h;
}
const handles = new Map<Stage, Set<{ _v: boolean; _p: boolean }>>();
