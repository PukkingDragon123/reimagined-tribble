// Physical paper in 3D: ledger pages and bounty posters nailed to roots or hung on strings. A sheet is a subdivided
// plane with the art (a real-paper canvas from ui/textures.paperSheet + inked Alagard text) as a lit PBR material:
// a fibre normal map derived from the photo, curl / wind flutter / bulge bent in the vertex shader (normals follow),
// see-through ink on the back face, and a real tear: a jagged line opens from one side to the other, pale fibres
// fray along it, the stub stays under the nail and the torn body tumbles away on the air.
//
//   const p = new PaperProp({ w: 0.42, h: 0.56, art: canvas, nail: true });  scene.add(p.group);
//   p.hover(true); await p.tear(); p.update(dt);   // see README.md
import * as THREE from 'three';
import { paperSheet, texReady, type SheetOpts } from '../../ui/textures';
import { audio } from '../../core/audio';

// ------------------------------------------------------------------------------------------------ shared GLSL
const HEAD_V = /* glsl */`
uniform float uW, uH, uTime, uCurl, uWave, uBulge, uFront, uOpen, uTearY, uSeed, uKeep;
varying vec2 vPUv;
float ph(float n) { return fract(sin(n) * 43758.5453); }
float pn(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(ph(i), ph(i + 1.0), f); }
float tearLine(float u) { return uTearY + (pn(u * 9.0 + uSeed) - 0.5) * 0.045 + (pn(u * 31.0 + uSeed * 3.1) - 0.5) * 0.016; }
vec3 bend(vec3 p) {
  float v = clamp(-p.y / uH, 0.0, 1.0), x = p.x / uW;
  float wave = sin(x * 5.3 + uTime * 2.3 + v * 2.2) * 0.6 + sin(x * 9.7 - uTime * 3.4 + v * 4.1) * 0.3 + sin(uTime * 1.3 + v * 7.0) * 0.25;
  float z = uCurl * v * v * uH * 0.32 + uWave * wave * v * uH * 0.045 + uBulge * (1.0 - 4.0 * x * x) * uW * 0.035;
  // the tear opening: below the line, the part already ripped (left of the front) peels toward the viewer
  if (uKeep < -0.5 && uOpen > 0.0) {
    float uu = x + 0.5, below = tearLine(uu) - (1.0 - v);
    float opened = smoothstep(uu - 0.18, uu, uFront);
    float near = 1.0 - clamp(below / 0.35, 0.0, 1.0);
    z += opened * near * uOpen * uH * 0.12; p.y -= opened * near * uOpen * uH * 0.02;
  }
  return vec3(p.x, p.y, p.z + z);
}
`;
const HEAD_F = /* glsl */`
uniform float uTearY, uSeed, uKeep, uFade, uFiber;
uniform vec3 uBackTone;
varying vec2 vPUv;
float fh(float n) { return fract(sin(n) * 43758.5453); }
float fn(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(fh(i), fh(i + 1.0), f); }
float fTear(float u) { return uTearY + (fn(u * 9.0 + uSeed) - 0.5) * 0.045 + (fn(u * 31.0 + uSeed * 3.1) - 0.5) * 0.016; }
float fh2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
`;
/** discard against the tear line + dithered fade; sets fib (0..1 fibre band) */
const CLIP_F = /* glsl */`
  float fib = 0.0;
  if (uKeep != 0.0) {
    float d = vPUv.y - fTear(vPUv.x);
    if (uKeep > 0.5 && d < 0.0) discard;
    if (uKeep < -0.5 && d > 0.0) discard;
    float band = abs(d), fw = 0.006 + fn(vPUv.x * 140.0 + uSeed) * 0.012;
    if (band < 0.004 && fh2(floor(vPUv * vec2(700.0, 260.0))) > band / 0.004) discard;
    fib = (1.0 - smoothstep(0.0, fw, band)) * uFiber;
  }
  if (uFade < 0.999 && fh2(gl_FragCoord.xy) > uFade) discard;
`;

type PaperU = Record<string, THREE.IUniform>;
function patchVertex(shader: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }, U: PaperU, normals: boolean) {
  Object.assign(shader.uniforms, U);
  let vs = shader.vertexShader.replace('#include <common>', '#include <common>\n' + HEAD_V);
  if (normals) {
    vs = vs.replace('#include <beginnormal_vertex>', /* glsl */`
      vec3 _p0 = bend(position), _px = bend(position + vec3(uW * 0.02, 0.0, 0.0)), _py = bend(position + vec3(0.0, uH * 0.02, 0.0));
      vec3 objectNormal = normalize(cross(_px - _p0, _py - _p0));
      #ifdef USE_TANGENT
        vec3 objectTangent = vec3( tangent.xyz );
      #endif`);
  }
  vs = vs.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed = bend(position); vPUv = uv;');
  shader.vertexShader = vs;
}

export interface PaperOpts {
  /** sheet size (m) */
  w: number; h: number;
  /** front art; its alpha is the sheet's cut outline */
  art: HTMLCanvasElement;
  /** grid resolution along the height (width follows the aspect) */
  seg?: number;
  /** drive an iron nail through the top centre */
  nail?: boolean;
  /** hang from a cord of this length (m) instead (rewind posters) */
  cord?: number;
  shadows?: boolean;
  /** where the tear runs, 0 = top .. 1 = bottom (default 0.17, just under the nail) */
  tearAt?: number;
  seed?: number;
  /** emissive lift so the sheet reads in the dark (0..) */
  glow?: number;
}

const NAIL = { geo: null as THREE.BufferGeometry | null, mat: null as THREE.MeshStandardMaterial | null };
/** a forged nail: domed, hammered head and a square-ish tapering shank (lathe), dark wet iron */
function nailMesh() {
  if (!NAIL.geo) {
    const pts: THREE.Vector2[] = [];
    const prof: [number, number][] = [[0, 0.0105], [0.0035, 0.0102], [0.0058, 0.0094], [0.0072, 0.0076], [0.0078, 0.006], [0.0076, 0.0045], [0.0022, 0.0042], [0.0021, 0.002], [0.0019, -0.03], [0.0012, -0.052], [0.0, -0.058]];
    for (const [r, y] of prof) pts.push(new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pts, 7);
    // hammer dents: jitter the head rim
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > 0.004) { const k = 1 + (Math.sin(i * 12.9898) * 43758.5453 % 1) * 0.08; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } }
    g.rotateX(Math.PI / 2); // shank along -z (into the wood), head toward +z
    g.computeVertexNormals();
    NAIL.geo = g;
    NAIL.mat = new THREE.MeshStandardMaterial({ color: 0x3a3330, metalness: 0.85, roughness: 0.55 });
  }
  const m = new THREE.Mesh(NAIL.geo, NAIL.mat!); m.castShadow = true; m.name = 'nail';
  return m;
}

const CORD = { mat: null as THREE.MeshStandardMaterial | null };

let _nid = 0;
/** fibre normal map from the paper canvas (luminance Sobel at reduced size) */
function normalFromCanvas(src: HTMLCanvasElement, max = 512): THREE.CanvasTexture {
  const s = Math.min(1, max / Math.max(src.width, src.height));
  const W = Math.max(8, Math.round(src.width * s)), H = Math.max(8, Math.round(src.height * s));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(src, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H), L = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) L[i] = (d.data[i * 4] * 0.3 + d.data[i * 4 + 1] * 0.55 + d.data[i * 4 + 2] * 0.15) / 255 * (d.data[i * 4 + 3] / 255);
  const at = (x: number, y: number) => L[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  const k = 2.2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * k, ny = dy * k; const nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l;
    const i = (y * W + x) * 4; d.data[i] = (nx * 0.5 + 0.5) * 255; d.data[i + 1] = (ny * 0.5 + 0.5) * 255; d.data[i + 2] = (nz / l * 0.5 + 0.5) * 255; d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8;
  return t;
}

/**
 * A sheet of paper in the world. `group` is the pin point (top centre); the sheet hangs down -y and faces +z.
 * Everything animates in update(); hover / press / tear / turn are fire-and-forget (tear / turn return promises).
 */
export class PaperProp {
  readonly group = new THREE.Group();
  /** pivot at the pin: swings, lifts and turns */
  readonly swing = new THREE.Group();
  readonly w: number; readonly h: number;
  hovered = false;
  /** 'idle' | 'tearing' | 'torn' | 'turned' */
  state: 'idle' | 'tearing' | 'torn' | 'turned' = 'idle';
  private whole: THREE.Mesh; private stub: THREE.Mesh; private body: THREE.Mesh;
  private U: PaperU; private UB: PaperU;
  private tex: THREE.CanvasTexture; private nrm: THREE.CanvasTexture;
  private mats: THREE.Material[] = [];
  private geo: THREE.PlaneGeometry;
  private lift = 0; private liftV = 0; private roll = 0; private rollV = 0; private turnK = 0; private turnTarget = 0;
  private phase = Math.random() * 10; private t = 0;
  private fly: { v: THREE.Vector3; w: THREE.Vector3; age: number } | null = null;
  private wind = 0.35;
  private extras: THREE.Object3D[] = [];
  /** set by the owner: 0..1 wind strength */
  set windK(v: number) { this.wind = v; }

  constructor(readonly o: PaperOpts) {
    this.w = o.w; this.h = o.h;
    const seed = o.seed ?? (++_nid * 7.31);
    const segH = o.seg ?? 14, segW = Math.max(4, Math.round(segH * (o.w / o.h)));
    this.geo = new THREE.PlaneGeometry(o.w, o.h, segW, segH); this.geo.translate(0, -o.h / 2, 0);
    this.tex = new THREE.CanvasTexture(o.art); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.nrm = normalFromCanvas(o.art);
    const base = (): PaperU => ({
      uW: { value: o.w }, uH: { value: o.h }, uTime: { value: 0 }, uCurl: { value: 0.06 }, uWave: { value: 0.15 }, uBulge: { value: 0.6 },
      uFront: { value: 0 }, uOpen: { value: 0 }, uTearY: { value: 1 - (o.tearAt ?? 0.17) }, uSeed: { value: seed }, uKeep: { value: 0 },
      uFade: { value: 1 }, uFiber: { value: 0.9 }, uBackTone: { value: new THREE.Color(0.78, 0.68, 0.5) },
    });
    this.U = base();
    this.UB = base(); // the torn-off body has its own bend / keep
    const mk = (U: PaperU, keep: number) => {
      const m = new THREE.MeshStandardMaterial({ map: this.tex, normalMap: this.nrm, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.82, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5,
        emissive: new THREE.Color(0xffe8c0), emissiveIntensity: o.glow ?? 0, emissiveMap: o.glow ? this.tex : null });
      const ownU: PaperU = { ...U, uKeep: { value: keep } };
      m.onBeforeCompile = (sh) => {
        patchVertex(sh, ownU, true);
        let fs = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD_F);
        fs = fs.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + CLIP_F);
        // back face: the sheet seen from behind shows the paper with the ink bleeding through faintly; fibres pale
        fs = fs.replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
          if (!gl_FrontFacing) diffuseColor.rgb = mix(uBackTone * (0.82 + 0.18 * diffuseColor.g), diffuseColor.rgb, 0.22);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.88, 0.78), fib * 0.85);`);
        sh.fragmentShader = fs;
      };
      m.customProgramCacheKey = () => 'paperprop';
      const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.tex, alphaTest: 0.5, side: THREE.DoubleSide });
      dm.onBeforeCompile = (sh) => {
        patchVertex(sh, ownU, false);
        let fs = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD_F);
        fs = fs.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + CLIP_F);
        sh.fragmentShader = fs;
      };
      dm.customProgramCacheKey = () => 'paperpropdepth';
      this.mats.push(m, dm);
      return { m, dm, ownU };
    };
    const a = mk(this.U, 0), b = mk(this.U, 1), c = mk(this.UB, -1);
    // shared uniforms between whole and stub (keep differs)
    const mesh = (x: { m: THREE.Material; dm: THREE.Material }) => {
      const me = new THREE.Mesh(this.geo, x.m); me.customDepthMaterial = x.dm; me.castShadow = o.shadows !== false; me.receiveShadow = true; me.frustumCulled = false; return me;
    };
    this.whole = mesh(a); this.stub = mesh(b); this.body = mesh(c);
    this.stub.visible = false; this.body.visible = false;
    this.swing.add(this.whole, this.stub, this.body);
    this.group.add(this.swing);
    if (o.nail) { const n = nailMesh(); n.position.set(0, -Math.min(0.05, o.h * 0.08), 0.004); this.group.add(n); this.extras.push(n); }
    if (o.cord) {
      if (!CORD.mat) CORD.mat = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.95 });
      const curve = new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, o.cord, 0));
      const cm = new THREE.Mesh(new THREE.TubeGeometry(curve, 1, 0.0035, 5, false), CORD.mat); cm.castShadow = false;
      this.group.add(cm); this.extras.push(cm);
      // the peg clipping the sheet to the cord
      const peg = nailMesh(); peg.scale.setScalar(0.8); peg.position.set(0, -0.012, 0.004); this.group.add(peg); this.extras.push(peg);
    }
    this.group.userData.paper = this;
  }

  /** repaint the front art (e.g. after a font loads or the text changes) */
  setArt(c: HTMLCanvasElement) {
    this.tex.image = c; this.tex.needsUpdate = true;
    const n = normalFromCanvas(c); this.nrm.image = n.image; this.nrm.needsUpdate = true;
  }
  hover(on: boolean) {
    if (on === this.hovered || this.state !== 'idle') return;
    this.hovered = on;
    if (on) { this.liftV += 2.4; this.rollV += (Math.random() - 0.5) * 1.2; audio.sfx('paper_rustle', { vol: 0.35, rate: 1.1 }); }
  }
  /** a press: the sheet is pushed flat against the wood, then springs back */
  press() { this.liftV -= 5.5; this.rollV += (Math.random() - 0.5) * 0.8; }
  /** a gust kick (lightning, a bird passing) */
  kick(k = 1) { this.liftV += (0.6 + Math.random()) * k; this.rollV += (Math.random() - 0.5) * 2 * k; }

  /** Rip the sheet below the nail; resolves as the body tears free (~0.4 s), which then tumbles away and fades. */
  tear(o: { dir?: THREE.Vector3; dur?: number; sound?: boolean } = {}): Promise<void> {
    if (this.state !== 'idle') return Promise.resolve();
    this.state = 'tearing';
    this.whole.visible = false; this.stub.visible = true; this.body.visible = true;
    const UB = this.UB; UB.uCurl.value = this.U.uCurl.value; UB.uWave.value = this.U.uWave.value; UB.uBulge.value = this.U.uBulge.value;
    if (o.sound !== false) audio.sfx('paper_tear', { vol: 0.9 });
    const dur = o.dur ?? 0.42;
    return new Promise((res) => {
      let t = 0;
      const step = (dt: number) => {
        t += dt; const k = Math.min(1, t / dur);
        UB.uFront.value = k * 1.2; UB.uOpen.value = Math.min(1, k * 1.6);
        if (k >= 1) {
          this.state = 'torn';
          // release the body: keep its world pose, then let it fly
          const wpos = new THREE.Vector3(), wq = new THREE.Quaternion(), ws = new THREE.Vector3();
          this.body.updateWorldMatrix(true, false); this.body.matrixWorld.decompose(wpos, wq, ws);
          const parent = this.group.parent;
          if (parent) {
            parent.updateWorldMatrix(true, false);
            const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
            const m = new THREE.Matrix4().compose(wpos, wq, ws).premultiply(inv);
            parent.add(this.body); m.decompose(this.body.position, this.body.quaternion, this.body.scale);
          }
          const out = new THREE.Vector3(0, 0, 1).applyQuaternion(wq);
          const v = (o.dir ? o.dir.clone() : out.multiplyScalar(0.9)).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.35, 0));
          this.fly = { v, w: new THREE.Vector3((Math.random() - 0.3) * 2.4, (Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 3), age: 0 };
          this.stepper = null; res();
        }
      };
      this.stepper = step;
    });
  }
  private stepper: ((dt: number) => void) | null = null;

  /** Turn the sheet up over its pin like a page (resolves when it is over) */
  turn(): Promise<void> {
    if (this.state !== 'idle') return Promise.resolve();
    this.state = 'turned'; this.turnTarget = 1;
    audio.sfx('page_turn', { vol: 0.7 });
    return new Promise((r) => setTimeout(r, 420));
  }
  /** back to a whole, still sheet (mode re-entry) */
  reset() {
    this.state = 'idle'; this.hovered = false; this.fly = null; this.stepper = null;
    this.lift = this.liftV = this.roll = this.rollV = 0; this.turnK = this.turnTarget = 0;
    this.whole.visible = true; this.stub.visible = false; this.body.visible = false;
    if (this.body.parent !== this.swing) { this.swing.add(this.body); }
    this.body.position.set(0, 0, 0); this.body.quaternion.identity(); this.body.scale.setScalar(1);
    this.UB.uFade.value = 1; this.UB.uFront.value = 0; this.UB.uOpen.value = 0; this.U.uFade.value = 1;
    this.swing.rotation.set(0, 0, 0);
  }
  /** fade the whole sheet (dithered; shadows follow) */
  set fade(v: number) { this.U.uFade.value = v; this.UB.uFade.value = Math.min(this.UB.uFade.value, v); }
  /** emissive lift (dark scenes) */
  set glow(v: number) { for (const m of this.mats) if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) (m as THREE.MeshStandardMaterial).emissiveIntensity = v; }

  update(dt: number) {
    this.t += dt;
    const t = this.t + this.phase;
    this.U.uTime.value = this.UB.uTime.value = t;
    this.stepper?.(dt);
    // springs: lift (rotation about x, bottom swings out toward the viewer) and roll (about the pin, z)
    const gust = Math.sin(t * 0.7) * 0.5 + Math.sin(t * 1.9 + 1.1) * 0.3 + Math.sin(t * 4.3) * 0.12;
    const liftT = (this.hovered ? 0.34 : 0.03) + gust * 0.035 * this.wind;
    const rollT = gust * 0.05 * this.wind + (this.hovered ? Math.sin(t * 2.1) * 0.03 : 0);
    this.liftV += ((liftT - this.lift) * 38 - this.liftV * 6.5) * dt; this.lift += this.liftV * dt;
    this.rollV += ((rollT - this.roll) * 26 - this.rollV * 4.2) * dt; this.roll += this.rollV * dt;
    this.turnK += (this.turnTarget - this.turnK) * Math.min(1, dt * 7);
    this.swing.rotation.x = -Math.max(-0.05, this.lift) - this.turnK * 2.75;
    this.swing.rotation.z = this.roll;
    this.U.uCurl.value = 0.05 + Math.max(0, this.lift) * 0.25 + this.turnK * 0.9;
    this.U.uWave.value = (0.12 + this.wind * 0.4) * (this.hovered ? 1.6 : 1);
    if (this.turnK > 0.6) this.U.uFade.value = Math.max(0, 1 - (this.turnK - 0.6) * 2.4);
    // the torn body tumbles away: drag-dominated fall with flutter
    const f = this.fly;
    if (f) {
      f.age += dt;
      f.v.y -= 2.2 * dt; f.v.multiplyScalar(1 - Math.min(0.9, dt * 1.6));
      f.v.x += Math.sin(this.t * 5.1) * dt * 1.4; f.v.z += Math.cos(this.t * 3.7) * dt * 0.9;
      const b = this.body;
      b.position.addScaledVector(f.v, dt);
      b.rotation.x += (f.w.x + Math.sin(this.t * 6.3) * 2.2) * dt; b.rotation.y += f.w.y * dt; b.rotation.z += (f.w.z + Math.cos(this.t * 4.1) * 1.6) * dt;
      this.UB.uWave.value = 1.4; this.UB.uCurl.value = 0.4 + Math.sin(this.t * 7.0) * 0.3; this.UB.uTime.value = this.t * 1.8;
      this.UB.uFade.value = Math.max(0, 1 - Math.max(0, f.age - 1.3) / 1.1);
      if (f.age > 2.6) { b.visible = false; this.fly = null; }
    }
  }

  /** screen rect (CSS px) of the sheet as it hangs now (for DOM hit targets) */
  screenRect(camera: THREE.Camera, out = { x: 0, y: 0, w: 0, h: 0, z: 0 }) {
    this.swing.updateWorldMatrix(true, false);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, z = 0;
    const W = innerWidth, H = innerHeight;
    for (const [px, py] of [[-0.5, 0], [0.5, 0], [-0.5, -1], [0.5, -1]]) {
      _v.set(px * this.w, py * this.h, 0).applyMatrix4(this.swing.matrixWorld).project(camera);
      const sx = (_v.x * 0.5 + 0.5) * W, sy = (-_v.y * 0.5 + 0.5) * H;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); z = _v.z;
    }
    out.x = x0; out.y = y0; out.w = x1 - x0; out.h = y1 - y0; out.z = z;
    return out;
  }

  dispose() {
    this.group.removeFromParent(); this.body.removeFromParent();
    this.geo.dispose(); this.tex.dispose(); this.nrm.dispose();
    for (const m of this.mats) m.dispose();
    for (const e of this.extras) if ((e as THREE.Mesh).geometry && (e as THREE.Mesh).geometry !== NAIL.geo) (e as THREE.Mesh).geometry.dispose();
  }
}
const _v = new THREE.Vector3();

// ------------------------------------------------------------------------------------------------ painting helpers
/** a real-paper canvas of exactly W x H px (paperSheet painted from the photo, scaled to fit) */
export async function paperCanvas(W: number, H: number, o: SheetOpts = {}): Promise<HTMLCanvasElement> {
  await texReady;
  const s = paperSheet(W / 2, H / 2, o);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d')!.drawImage(s, 0, 0, W, H);
  return c;
}

export interface InkOpts { size: number; color?: string; align?: CanvasTextAlign; font?: 'title' | 'mono' | 'pixel'; spacing?: number; alpha?: number; maxW?: number; bleed?: boolean }
/** Ink text on paper: multiplied, with a soft spread halo (ink soaking into the fibres). Alagard by default. */
export function inkText(g: CanvasRenderingContext2D, text: string, x: number, y: number, o: InkOpts) {
  const fam = o.font === 'mono' ? 'RoyaltyMono' : o.font === 'pixel' ? 'NanoPlus' : 'Alagard';
  let size = o.size;
  g.save();
  g.textAlign = o.align ?? 'center'; g.textBaseline = 'alphabetic';
  const setF = () => { g.font = `${size}px ${fam}`; (g as unknown as { letterSpacing: string }).letterSpacing = `${(o.spacing ?? 0) * size}px`; };
  setF();
  if (o.maxW) while (size > 8 && g.measureText(text).width > o.maxW) { size -= 2; setF(); }
  g.globalCompositeOperation = 'multiply';
  const col = o.color ?? 'rgba(34, 20, 10, A)', a = o.alpha ?? 0.92;
  if (o.bleed !== false) { g.filter = `blur(${Math.max(1, size * 0.04).toFixed(1)}px)`; g.fillStyle = col.replace('A', (a * 0.35).toFixed(2)); g.fillText(text, x, y + size * 0.02); g.filter = 'none'; }
  g.fillStyle = col.replace('A', a.toFixed(2)); g.fillText(text, x, y);
  g.restore();
  return size;
}
/** an inked rule with a slightly wavering pen line */
export function inkRule(g: CanvasRenderingContext2D, x0: number, x1: number, y: number, w = 3, color = 'rgba(40, 24, 12, .75)') {
  g.save(); g.globalCompositeOperation = 'multiply'; g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x0, y);
  for (let x = x0; x <= x1; x += 12) g.lineTo(x, y + Math.sin(x * 0.07) * w * 0.25 + Math.sin(x * 0.013) * w * 0.4);
  g.stroke(); g.restore();
}
/** draw a portrait like an engraved print: desaturated, warm, contrasty, multiplied into the paper */
export function printPortrait(g: CanvasRenderingContext2D, src: CanvasImageSource, x: number, y: number, w: number, h: number) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.globalCompositeOperation = 'multiply';
  g.filter = 'grayscale(1) sepia(0.55) contrast(1.35) brightness(1.05)';
  g.drawImage(src, x, y, w, h);
  g.filter = 'none';
  g.restore();
  // the plate's frame
  g.save(); g.globalCompositeOperation = 'multiply'; g.strokeStyle = 'rgba(40, 24, 12, .8)'; g.lineWidth = Math.max(2, w * 0.012);
  g.strokeRect(x, y, w, h); g.lineWidth = Math.max(1, w * 0.004); g.strokeRect(x - w * 0.025, y - w * 0.025, w * 1.05, h + w * 0.05); g.restore();
}
/** a red rubber stamp across the paper (REWOUND, SCARRED...) */
export function stampText(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, rot = -0.2, color = 'rgba(150, 24, 18, A)') {
  // inked on its own sheet first, so the worn-rubber flecks knock out ink, not paper
  const m = document.createElement('canvas').getContext('2d')!;
  m.font = `${size}px Alagard`;
  const w = m.measureText(text).width + size * 0.8, hh = size * 1.25, pad = size * 0.2;
  m.canvas.width = Math.ceil(w + pad * 2); m.canvas.height = Math.ceil(hh + pad * 2);
  m.font = `${size}px Alagard`; m.textAlign = 'center'; m.textBaseline = 'middle';
  const cx = m.canvas.width / 2, cy = m.canvas.height / 2;
  m.strokeStyle = color.replace('A', '0.8'); m.lineWidth = size * 0.09; m.strokeRect(cx - w / 2, cy - hh / 2, w, hh);
  m.fillStyle = color.replace('A', '0.82'); m.fillText(text, cx, cy + size * 0.06);
  m.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 220; i++) { m.fillStyle = `rgba(0,0,0,${(0.2 + Math.random() * 0.5).toFixed(2)})`; m.fillRect(Math.random() * m.canvas.width, Math.random() * m.canvas.height, 1 + Math.random() * size * 0.07, 1 + Math.random() * size * 0.05); }
  g.save(); g.translate(x, y); g.rotate(rot); g.globalCompositeOperation = 'multiply';
  g.drawImage(m.canvas, -m.canvas.width / 2, -m.canvas.height / 2);
  g.restore();
}
