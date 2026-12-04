// In-world combat markers and labels (owner style correction #5: no DOM boxes or circles with text in combat).
//   RopeRing   selection: a gold-dyed rope ring on four driven stakes (3D, matte, pixel-art textures)
//   FlagPin    move / hold orders: a pennant on a pin that drops in, wobbles and flutters
//   PixelBars  over-head HP bars: one instanced draw, pixel art drawn in the shader, pixel-exact on screen
//   PixelTags  barks, skill call-outs and the hovered foe's name: pixel-font text drawn once into small canvases,
//              pinned to bodies at an integer art-pixel scale (crisp, never smeared)
// The screen-space billboards opt out of the stylizer (userData.noStyle / noInk); the 3D markers take it.
import * as THREE from 'three';
import { engine } from '../../core/engine';

const NO_STYLE = { noStyle: true, noInk: true };
const _vp = new THREE.Vector2();
/** shared drawing-buffer size uniform (device px), refreshed once per frame by PixelBars / PixelTags */
const VIEW = { value: new THREE.Vector2(1, 1) };
function refreshView() { engine.renderer.getDrawingBufferSize(_vp); VIEW.value.copy(_vp); return Math.max(1, Math.round(_vp.y / 1080)); }

// ------------------------------------------------------------------ pixel-art canvas textures
function hash(x: number, y: number) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; draw(g);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
const dot = (g: CanvasRenderingContext2D, x: number, y: number, c: string) => { g.fillStyle = c; g.fillRect(x, y, 1, 1); };

let ropeTex: THREE.Texture | null = null, woodTex: THREE.Texture | null = null, brassTex: THREE.Texture | null = null;
/** twisted three-strand rope, dyed gold (u along the rope, v around it) */
const rope = () => (ropeTex ??= canvasTex(32, 8, (g) => {
  const C = ['#4a2a0a', '#94601a', '#d29a34', '#f2cf74'];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 32; x++) {
    const k = (x + y) % 8; const n = hash(x, y) > 0.86 ? -1 : 0;
    dot(g, x, y, C[Math.max(0, (y === 0 || y === 7 || k === 0 ? 0 : k < 3 ? 1 : k < 6 ? 2 : 3) + n)]);
  }
}, [26, 1]));
/** split, battered stake wood: vertical grain, a lighter mushroomed head */
const wood = () => (woodTex ??= canvasTex(16, 32, (g) => {
  const C = ['#35220f', '#5e3f20', '#7d5630', '#9c7044', '#b88a58'];
  for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) {
    let k = (x + (y >> 3)) % 5 === 0 ? 0 : 2; const r = hash(x, y);
    if (r > 0.8) k++; else if (r < 0.12) k--;
    if (y > 26) k += 1; // the battered head
    dot(g, x, y, C[Math.max(0, Math.min(4, k))]);
  }
}, [1, 1]));
const brass = () => (brassTex ??= canvasTex(8, 8, (g) => {
  const C = ['#5a3a10', '#a8741e', '#e0b048', '#fbe6a0'];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) dot(g, x, y, C[y < 2 ? 3 : y < 4 ? 2 : y < 7 ? 1 : 0]);
}));

/** a pennant in the order colour: ink outline, stitched hem, swallowtail, a small anchor-cross */
function pennant(fill: string, light: string, ink: string) {
  const W = 24, H = 15;
  return canvasTex(W, H, (g) => {
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && x < W - Math.max(0, 6 - Math.abs(y - 7));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!inside(x, y)) continue;
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      let c = y < 4 ? light : fill;
      if (!edge && (y === 2 || y === H - 3) && x > 1 && x % 3 !== 0 && inside(x + 2, y)) c = '#f4ead2'; // hem stitches
      if (edge) c = ink;
      if (hash(x, y) > 0.93 && !edge && c === fill) c = light; // weave flecks
      dot(g, x, y, c);
    }
    // anchor-cross near the hoist
    for (const [x, y] of [[5, 5], [5, 6], [5, 7], [5, 8], [5, 9], [4, 6], [6, 6], [3, 9], [7, 9], [4, 10], [6, 10]]) dot(g, x, y, '#f4ead2');
  });
}

// ------------------------------------------------------------------ RopeRing (selection)
class RingCurve extends THREE.Curve<THREE.Vector3> {
  constructor() { super(); }
  getPoint(t: number, out = new THREE.Vector3()) { const a = t * Math.PI * 2; return out.set(Math.sin(a), 0.17 - 0.075 * Math.abs(Math.sin(2 * a)), Math.cos(a)); }
}
let ringGeo: THREE.BufferGeometry | null = null, stakeGeo: THREE.BufferGeometry | null = null;
const STAKE: [number, number][] = [[0, -0.09], [0.016, -0.05], [0.03, -0.01], [0.031, 0.15], [0.041, 0.168], [0.043, 0.186], [0.034, 0.2], [0, 0.204]];
const backOut = (t: number) => { const s = 1.9, u = t - 1; return 1 + (s + 1) * u * u * u + s * u * u; };

export class RopeRing {
  readonly group = new THREE.Group();
  private k = 0; private on = false; private key: unknown = null; private r = 1; private mats: THREE.Material[] = [];
  constructor(parent: THREE.Object3D) {
    ringGeo ??= new THREE.TubeGeometry(new RingCurve(), 80, 0.026, 5, true);
    stakeGeo ??= new THREE.LatheGeometry(STAKE.map(([x, y]) => new THREE.Vector2(x, y)), 7);
    const rm = new THREE.MeshStandardMaterial({ map: rope(), roughness: 0.95, metalness: 0 });
    const wm = new THREE.MeshStandardMaterial({ map: wood(), roughness: 0.92, metalness: 0 });
    this.mats.push(rm, wm);
    const ring = new THREE.Mesh(ringGeo, rm); ring.castShadow = true; this.group.add(ring);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2; const s = new THREE.Mesh(stakeGeo, wm);
      s.position.set(Math.sin(a) * 1.02, 0, Math.cos(a) * 1.02); s.rotation.set(0.14 + i * 0.03, a + i * 0.4, 0, 'YXZ'); s.scale.setScalar(0.92 + i * 0.05); s.castShadow = true;
      this.group.add(s);
    }
    this.group.name = 'cb-rope-ring'; this.group.visible = false; parent.add(this.group);
  }
  /** follow a ground point (key = whatever it marks: a new key re-drives the stakes); null pulls them up */
  set(p: THREE.Vector3 | null, r: number, dt: number, key: unknown = null) {
    if (p) { if (!this.on || key !== this.key) { this.k = 0; this.key = key; } this.on = true; this.group.position.copy(p); this.r = r; }
    else this.on = false;
    this.k = this.on ? Math.min(1, this.k + dt * 4.2) : Math.max(0, this.k - dt * 7);
    this.group.visible = this.k > 0.001;
    if (!this.group.visible) return;
    const e = this.on ? backOut(this.k) : this.k; const ey = this.on ? Math.min(1, this.k * 1.8) : this.k;
    this.group.scale.set(this.r * e, this.r * ey, this.r * e);
  }
  dispose() { this.group.removeFromParent(); for (const m of this.mats) m.dispose(); }
}

// ------------------------------------------------------------------ FlagPin (move / hold orders)
let poleGeo: THREE.BufferGeometry | null = null, knobGeo: THREE.BufferGeometry | null = null, clothGeo: THREE.PlaneGeometry | null = null;
export class FlagPin {
  readonly group = new THREE.Group();
  private cloth: THREE.Mesh; private base: Float32Array; private pos: THREE.BufferAttribute; private mats: THREE.Material[] = [];
  private on = false; private y = 0; private vy = 0; private wob = 0; private wv = 0; private k = 0; private t = 0; private at = new THREE.Vector3();
  constructor(parent: THREE.Object3D, fill = '#4aa8f0', light = '#8fd0ff', ink = '#123456') {
    poleGeo ??= new THREE.LatheGeometry([[0, -0.08], [0.012, -0.02], [0.013, 0], [0.013, 0.96], [0, 0.965]].map(([x, y]) => new THREE.Vector2(x, y)), 6);
    knobGeo ??= new THREE.LatheGeometry([[0, 0.95], [0.02, 0.958], [0.027, 0.975], [0.025, 0.995], [0.014, 1.008], [0, 1.012]].map(([x, y]) => new THREE.Vector2(x, y)), 7);
    const wm = new THREE.MeshStandardMaterial({ map: wood(), roughness: 0.9, metalness: 0 });
    const bm = new THREE.MeshStandardMaterial({ map: brass(), roughness: 0.55, metalness: 0.6 });
    const cm = new THREE.MeshStandardMaterial({ map: pennant(fill, light, ink), roughness: 0.95, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5 });
    this.mats.push(wm, bm, cm);
    const pole = new THREE.Mesh(poleGeo, wm); pole.castShadow = true; this.group.add(pole);
    this.group.add(new THREE.Mesh(knobGeo, bm));
    // own copy of the cloth geometry (its vertices flutter)
    clothGeo ??= new THREE.PlaneGeometry(0.46, 0.29, 8, 2).translate(0.23 + 0.012, 0.78, 0);
    const g = clothGeo.clone(); this.pos = g.attributes.position as THREE.BufferAttribute; this.base = Float32Array.from(this.pos.array as Float32Array);
    this.cloth = new THREE.Mesh(g, cm); this.cloth.castShadow = true; this.group.add(this.cloth);
    this.group.name = 'cb-flag-pin'; this.group.visible = false; parent.add(this.group);
  }
  /** plant at a ground point (a new point drops a fresh pin); null pulls it */
  set(p: THREE.Vector3 | null, dt: number, yaw: number) {
    this.t += dt;
    if (p) {
      if (!this.on || this.at.distanceToSquared(p) > 0.16) { this.y = 1.3; this.vy = 0; this.wob = 0; this.wv = 0; this.k = 1; }
      this.on = true; this.at.copy(p);
    } else this.on = false;
    if (!this.on) this.k = Math.max(0, this.k - dt * 5);
    this.group.visible = this.k > 0.001; if (!this.group.visible) return;
    if (this.y > 0) { this.vy -= 34 * dt; this.y += this.vy * dt; if (this.y <= 0) { this.y = 0; this.wv = -this.vy * 0.5; this.vy = 0; } }
    this.wv += (-this.wob * 170 - this.wv * 8) * dt; this.wob += this.wv * dt;
    this.group.position.set(this.at.x, this.at.y + this.y, this.at.z);
    this.group.rotation.set(this.wob * 0.12, yaw + 0.45, this.wob * 0.2, 'YXZ');
    this.group.scale.set(1, this.k, 1);
    // flutter: a travelling wave, pinned at the hoist
    const b = this.base, P = this.pos.array as Float32Array;
    for (let i = 0; i < P.length; i += 3) { const x = b[i] - 0.012; P[i + 2] = Math.sin(x * 11 - this.t * 7.5) * 0.045 * (x / 0.46) + Math.sin(this.t * 2.1) * 0.02 * x; P[i + 1] = b[i + 1] - x * x * 0.12; }
    this.pos.needsUpdate = true;
  }
  dispose() { this.group.removeFromParent(); this.cloth.geometry.dispose(); for (const m of this.mats) m.dispose(); }
}

// ------------------------------------------------------------------ PixelBars (over-head HP)
const BAR_VERT = `
attribute vec3 aAnchor; attribute vec4 aBar;
uniform vec2 uView, uSize;
varying vec2 vUv; varying vec4 vBar;
void main(){
  vUv = uv; vBar = aBar;
  vec4 c = projectionMatrix * viewMatrix * vec4(aAnchor, 1.0);
  if (c.w <= 0.05) { gl_Position = vec4(3.0, 3.0, 0.0, 1.0); return; }
  vec2 s = floor((c.xy / c.w * 0.5 + 0.5) * uView + 0.5);
  vec2 p = s + position.xy * uSize;
  gl_Position = vec4(p / uView * 2.0 - 1.0, 0.0, 1.0);
}`;
// aBar: x = hp 0..1, y = team (0 crew / 1 foe), z = hot (hovered or targeted), w = ghost (recent damage)
const BAR_FRAG = `
uniform vec2 uPix;
varying vec2 vUv; varying vec4 vBar;
void main(){
  vec2 p = floor(vUv * uPix); vec2 m = uPix - 1.0;
  if ((p.x < 0.5 || p.x > m.x - 0.5) && (p.y < 0.5 || p.y > m.y - 0.5)) discard;          // clipped corners
  bool edge = p.x < 0.5 || p.y < 0.5 || p.x > m.x - 0.5 || p.y > m.y - 0.5;
  vec3 ink = vBar.y > 0.5 ? vec3(0.2, 0.03, 0.02) : vec3(0.03, 0.12, 0.05);
  vec3 full = vBar.y > 0.5 ? vec3(0.88, 0.2, 0.12) : vec3(0.38, 0.84, 0.3);
  vec3 col = vec3(0.12, 0.09, 0.07);
  float f = (p.x - 0.5) / (m.x - 1.0);
  if (f < vBar.x) col = p.y > m.y - 1.5 ? min(full * 1.3 + 0.12, 1.0) : (p.y < 1.5 ? full * 0.72 : full);
  else if (f < vBar.w) col = vec3(0.98, 0.9, 0.72);
  if (!edge && mod(p.x, 5.0) < 0.5) col *= 0.7;                                              // segment notches
  if (edge) col = vBar.z > 0.5 ? vec3(1.0, 0.84, 0.36) : ink;
  gl_FragColor = vec4(col, 0.995); // alpha < 0.9975: the post ink pass leaves it alone
}`;

export class PixelBars {
  readonly mesh: THREE.Mesh;
  private anchor: THREE.InstancedBufferAttribute; private bar: THREE.InstancedBufferAttribute; private geo: THREE.InstancedBufferGeometry;
  private mat: THREE.ShaderMaterial; private ghost = new Map<number, number>(); private n = 0;
  constructor(parent: THREE.Object3D, private max = 48) {
    const g = (this.geo = new THREE.InstancedBufferGeometry());
    const q = new THREE.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
    this.anchor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); this.anchor.setUsage(THREE.DynamicDrawUsage);
    this.bar = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.bar.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aAnchor', this.anchor); g.setAttribute('aBar', this.bar); g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: BAR_VERT, fragmentShader: BAR_FRAG, transparent: true, blending: THREE.NoBlending, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { uView: VIEW, uSize: { value: new THREE.Vector2(52, 10) }, uPix: { value: new THREE.Vector2(26, 5) } },
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; Object.assign(this.mesh.userData, NO_STYLE);
    this.mesh.name = 'cb-hp-bars'; parent.add(this.mesh);
  }
  begin() { this.n = 0; }
  /** one bar this frame: world anchor (above the head), hp fraction, foe?, hot? */
  push(id: number, at: THREE.Vector3, frac: number, foe: boolean, hot: boolean, dt: number) {
    if (this.n >= this.max) return;
    let gh = this.ghost.get(id) ?? frac; gh = gh > frac ? Math.max(frac, gh - dt * 0.35) : frac; this.ghost.set(id, gh);
    const i = this.n++; this.anchor.setXYZ(i, at.x, at.y, at.z); this.bar.setXYZW(i, frac, foe ? 1 : 0, hot ? 1 : 0, gh);
  }
  end() {
    const s = refreshView() * 2; (this.mat.uniforms.uSize.value as THREE.Vector2).set(26 * s, 5 * s);
    this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n) { this.anchor.addUpdateRange(0, this.n * 3); this.anchor.needsUpdate = true; this.bar.addUpdateRange(0, this.n * 4); this.bar.needsUpdate = true; }
  }
  dispose() { this.mesh.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}

// ------------------------------------------------------------------ PixelTags (barks, call-outs, names)
const TAG_VERT = `
uniform vec2 uView, uSize, uOff; uniform vec3 uAnchor;
varying vec2 vUv;
void main(){
  vUv = uv;
  vec4 c = projectionMatrix * viewMatrix * vec4(uAnchor, 1.0);
  if (c.w <= 0.05) { gl_Position = vec4(3.0, 3.0, 0.0, 1.0); return; }
  vec2 s = floor((c.xy / c.w * 0.5 + 0.5) * uView + 0.5) + uOff;
  vec2 p = s + position.xy * uSize;
  gl_Position = vec4(p / uView * 2.0 - 1.0, 0.0, 1.0);
}`;
// opaque (alpha 0.995 = "no ink" for the post pass); fades by an ordered dither, which suits pixel art anyway
const TAG_FRAG = `uniform sampler2D uMap; uniform float uAlpha; varying vec2 vUv;
const float B4[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
void main(){
  vec4 t = texture2D(uMap, vUv); if (t.a < 0.5) discard;
  ivec2 q = ivec2(mod(gl_FragCoord.xy, 4.0)); if (uAlpha < (B4[q.x + q.y * 4] + 0.5) / 16.0) discard;
  gl_FragColor = vec4(t.rgb, 0.995);
}`;

export type TagStyle = 'bark' | 'foe' | 'card' | 'name';
const STYLE: Record<TagStyle, { fill: string; ink: string; font: string; px: number }> = {
  bark: { fill: '#fff4dc', ink: '#1c120a', font: 'NanoPlus', px: 16 },
  name: { fill: '#ffd9c8', ink: '#2a0a06', font: 'NanoPlus', px: 16 },
  card: { fill: '#ffd760', ink: '#2a1600', font: 'Alagard', px: 16 },
  foe: { fill: '#ff8a6a', ink: '#2a0500', font: 'Alagard', px: 16 },
};
const TW = 200, TH = 40;
interface Tag { mesh: THREE.Mesh; U: Record<string, THREE.IUniform>; g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; w: number; h: number; t: number; life: number; key: unknown; anchor: () => THREE.Vector3 | null; style: TagStyle; text: string }

export class PixelTags {
  readonly group = new THREE.Group();
  private pool: Tag[] = []; private live: Tag[] = []; private nameTag: Tag | null = null; private nameOn = false; private geo = new THREE.PlaneGeometry(1, 1);
  constructor(parent: THREE.Object3D) { this.group.name = 'cb-tags'; Object.assign(this.group.userData, NO_STYLE); parent.add(this.group); }

  private make(): Tag {
    const c = document.createElement('canvas'); c.width = TW; c.height = TH; const g = c.getContext('2d', { willReadFrequently: true })!;
    const tex = new THREE.CanvasTexture(c); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace;
    const U = { uMap: { value: tex }, uAlpha: { value: 1 }, uView: VIEW, uSize: { value: new THREE.Vector2() }, uOff: { value: new THREE.Vector2() }, uAnchor: { value: new THREE.Vector3() } };
    // transparent (drawn after smoke and decals) but unblended: the 0.995 ink-mask alpha must land as is
    const mat = new THREE.ShaderMaterial({ vertexShader: TAG_VERT, fragmentShader: TAG_FRAG, uniforms: U, transparent: true, blending: THREE.NoBlending, depthTest: false, depthWrite: false, toneMapped: false });
    const mesh = new THREE.Mesh(this.geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 21; mesh.visible = false; Object.assign(mesh.userData, NO_STYLE);
    this.group.add(mesh);
    return { mesh, U, g, tex, w: 0, h: 0, t: 0, life: 0, key: null, anchor: () => null, style: 'bark', text: '' };
  }

  /** draw pixel text (ink outline, crisp alpha) into the tag's canvas; wraps to two lines */
  private draw(T: Tag, text: string, style: TagStyle) {
    const S = STYLE[style]; const g = T.g; g.clearRect(0, 0, TW, TH);
    g.font = `${S.px}px ${S.font}`; g.textBaseline = 'top';
    const words = text.split(' '); const lines: string[] = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > TW - 6 && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur); if (lines.length > 2) { lines.length = 2; lines[1] = lines[1].replace(/.{0,2}$/, '..'); }
    // bottom-aligned (the canvas bottom sits on the anchor), each line centred
    const lh = S.px + 2; const y0 = TH - 3 - lines.length * lh;
    for (let li = 0; li < lines.length; li++) {
      const y = y0 + li * lh, x = Math.floor((TW - g.measureText(lines[li]).width) / 2);
      g.fillStyle = S.ink; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, 2], [1, 2]]) g.fillText(lines[li], x + dx, y + dy);
      g.fillStyle = S.fill; g.fillText(lines[li], x, y);
    }
    // hard pixel alpha (fonts antialias even at their native size)
    const img = g.getImageData(0, 0, TW, TH), d = img.data; for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= 110 ? 255 : 0; g.putImageData(img, 0, 0);
    T.tex.needsUpdate = true; T.w = TW; T.h = TH; T.style = style; T.text = text;
  }

  /** a line over a unit for a while: bark (speech), card / foe (skill call-out, rises) */
  say(anchor: () => THREE.Vector3 | null, text: string, style: TagStyle = 'bark', key: unknown = null) {
    if (!text) return;
    // one line per speaker: a new bark replaces the old one
    let T = key != null ? this.live.find((x) => x.key === key && x.style === style) : undefined;
    if (!T) { T = this.pool.pop() ?? this.make(); this.live.push(T); }
    if (this.live.length > 8) { const o = this.live.shift()!; o.mesh.visible = false; this.pool.push(o); }
    this.draw(T, text, style); T.key = key; T.anchor = anchor; T.t = 0; T.life = style === 'bark' ? 2.2 + text.length * 0.035 : 1.5;
    if (!document.fonts.check(`16px ${STYLE[style].font}`)) document.fonts.load(`16px ${STYLE[style].font}`).then(() => { if (T!.text === text) this.draw(T!, text, style); }).catch(() => {});
  }
  /** the hovered / targeted foe's name over its bar (null hides) */
  name(anchor: (() => THREE.Vector3 | null) | null, text = '', key: unknown = null) {
    this.nameOn = !!anchor;
    if (!anchor) { if (this.nameTag) this.nameTag.mesh.visible = false; return; }
    const T = (this.nameTag ??= this.make());
    if (T.key !== key || T.text !== text) { this.draw(T, text, 'name'); T.key = key; }
    T.anchor = anchor; T.t = 0; T.life = Infinity;
  }

  update(dt: number) {
    const s = refreshView();
    for (let i = this.live.length - 1; i >= 0; i--) {
      const T = this.live[i]; T.t += dt;
      const a = T.anchor();
      if (T.t >= T.life || !a) { T.mesh.visible = false; this.live.splice(i, 1); this.pool.push(T); continue; }
      this.place(T, a, s, (T.style === 'bark' ? 8 : 8 + Math.min(1, T.t * 3) * 14) * s); // clear of the HP bar
      T.U.uAlpha.value = Math.min(1, T.t * 10, (T.life - T.t) * 4);
    }
    const N = this.nameTag;
    if (N && this.nameOn) { const a = N.anchor(); if (a) this.place(N, a, s, 4 * s); else N.mesh.visible = false; } // clears the bar
  }
  private place(T: Tag, a: THREE.Vector3, s: number, rise: number) {
    (T.U.uAnchor.value as THREE.Vector3).copy(a);
    (T.U.uSize.value as THREE.Vector2).set(T.w * s, T.h * s);
    (T.U.uOff.value as THREE.Vector2).set(0, Math.round((T.h * s) / 2 + rise));
    T.mesh.visible = true;
  }
  clear() { for (const T of this.live) { T.mesh.visible = false; this.pool.push(T); } this.live.length = 0; this.nameOn = false; if (this.nameTag) this.nameTag.mesh.visible = false; }
  dispose() {
    this.group.removeFromParent(); this.geo.dispose();
    for (const T of [...this.pool, ...this.live, ...(this.nameTag ? [this.nameTag] : [])]) { T.tex.dispose(); (T.mesh.material as THREE.Material).dispose(); }
  }
}
