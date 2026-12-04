// CARD OVERLAY: a 3D layer drawn by the GAME's renderer after the world's post chain (bloom, grade, letterbox), so the
// cards share the world's GPU context (the live card art can render real characters, the play transition can look at
// the finished frame) yet are never graded, fogged or letterboxed with it.
//   - units are CSS px at z = 0, origin at the screen centre, +y up, +z toward the viewer (a slightly perspective
//     camera, so tilts and flips read as real depth)
//   - cards render into a 4x MSAA half-float target (smooth edges, HDR highlights), then one premultiplied composite
//     pass tone-maps (ACES) and blends them over the frame
//   - `portal` holds meshes that show the finished frame itself (screen-space): drawn straight onto the screen before
//     the composite, under the cards (the play transition's "the card's picture IS the world view")
//   - costs nothing while no layer is active (overlay.retain() / release())
// The hook wraps engine.composer.render once (core/* stays untouched); prepare() callbacks run first each frame (the
// live-art atlas renders there).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { engine } from '../core/engine';

type Prep = (r: THREE.WebGLRenderer, realDt: number) => void;

const COMP_VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const COMP_FS = /* glsl */`
uniform sampler2D tSrc; uniform float uExposure; varying vec2 vUv;
vec3 rrt(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c){
  const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  c *= uExposure / 0.6; return clamp(O * rrt(I * c), 0.0, 1.0);
}
vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  vec4 s = texture2D(tSrc, vUv);
  if (s.a < 0.002) discard;
  float a = min(s.a, 1.0);
  vec3 c = srgb(aces(max(s.rgb, 0.0) / max(s.a, 0.002)));
  gl_FragColor = vec4(c * a, a);
}`;

class CardOverlay {
  /** cards, shards, arcs: lit HDR, tone-mapped by the composite */
  readonly scene = new THREE.Scene();
  /** screen-space portals (display-referred; drawn straight onto the frame, under the cards) */
  readonly portal = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 10, 40000);
  /** viewport in CSS px */
  width = 1; height = 1;
  /** drawing-buffer px per CSS px */
  pxRatio = 1;
  /** the finished world frame of this frame (valid while a portal is shown; see needScreen) */
  screenTex: THREE.FramebufferTexture | null = null;
  readonly screenRes = new THREE.Vector2(1, 1);
  /** composite exposure (the studio rig's ACES look) */
  exposure = 1.0;
  time = 0;
  readonly lights: { key: THREE.DirectionalLight; fill: THREE.DirectionalLight; rim: THREE.DirectionalLight; kick: THREE.DirectionalLight; hemi: THREE.HemisphereLight };
  private rt: THREE.WebGLRenderTarget | null = null;
  private quad: THREE.Mesh; private quadScene = new THREE.Scene(); private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private prep: Prep[] = [];
  private holds = 0;
  private wantScreen = 0;
  private installed = false;
  private envReady = false;
  private _bs = new THREE.Vector2();
  private _cc = new THREE.Color();

  constructor() {
    this.scene.name = 'cards-overlay';
    const L = this.lights = {
      key: new THREE.DirectionalLight(0xfff0dc, 2.4), fill: new THREE.DirectionalLight(0xa8c4ff, 0.5),
      rim: new THREE.DirectionalLight(0xcfe6ff, 2.6), kick: new THREE.DirectionalLight(0xffc890, 1.1),
      hemi: new THREE.HemisphereLight(0xc0cce0, 0x2c241c, 0.35),
    };
    // light directions in the overlay frame (x right, y up, z toward the viewer)
    L.key.position.set(-0.55, 0.75, 0.62); L.fill.position.set(0.8, -0.1, 0.55); L.rim.position.set(0.7, 0.55, -0.45); L.kick.position.set(-0.75, -0.2, -0.4);
    for (const l of Object.values(L)) this.scene.add(l);
    const m = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uExposure: { value: 1 } }, vertexShader: COMP_VS, fragmentShader: COMP_FS, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); this.quad.frustumCulled = false; this.quadScene.add(this.quad);
  }

  /** hook into the engine (idempotent; call after engine.init) */
  install() {
    if (this.installed || !engine.composer) return;
    this.installed = true;
    const comp = engine.composer as unknown as { render: (dt?: number) => void; __cards?: boolean };
    if (!comp.__cards) {
      const orig = comp.render.bind(comp);
      comp.render = (dt?: number) => { orig(dt); try { this.afterWorld(); } catch (e) { console.error('[cards] overlay', e); } };
      comp.__cards = true;
    }
    this.resize();
  }
  /** keep the overlay drawing (a hand, a deck view, a running transition) */
  retain() { this.install(); this.holds++; }
  release() { this.holds = Math.max(0, this.holds - 1); }
  get active() { return this.holds > 0; }
  /** run before the overlay renders each active frame (live art atlases) */
  onPrepare(f: Prep) { this.prep.push(f); return () => { const i = this.prep.indexOf(f); if (i >= 0) this.prep.splice(i, 1); }; }
  /** a portal wants this frame's finished image (call every frame it is shown) */
  needScreen() { this.wantScreen = 2; }

  /** CSS px (top-left origin) -> overlay units at z = 0 */
  toOverlay(x: number, y: number, out = new THREE.Vector2()) { return out.set(x - this.width / 2, this.height / 2 - y); }
  /** world -> CSS px on screen (top-left origin) */
  toScreen(p: THREE.Vector3, out = new THREE.Vector2()) {
    _v.copy(p).project(this.camera);
    return out.set((_v.x * 0.5 + 0.5) * this.width, (0.5 - _v.y * 0.5) * this.height);
  }
  /** distance of the camera to the z = 0 plane (CSS px) */
  get depth() { return this.camera.position.z; }

  resize() {
    const w = Math.max(1, engine.width || innerWidth), h = Math.max(1, engine.height || innerHeight);
    const r = engine.renderer; r.getDrawingBufferSize(this._bs);
    const changed = w !== this.width || h !== this.height || this._bs.x !== this.screenRes.x || this._bs.y !== this.screenRes.y;
    this.width = w; this.height = h; this.pxRatio = this._bs.x / w; this.screenRes.copy(this._bs);
    const cam = this.camera; cam.aspect = w / h;
    const d = (h / 2) / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    cam.position.set(0, 0, d); cam.near = d * 0.08; cam.far = d * 6; cam.lookAt(0, 0, 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    if (changed || !this.rt) {
      const bw = Math.max(1, this._bs.x | 0), bh = Math.max(1, this._bs.y | 0);
      if (!this.rt) this.rt = new THREE.WebGLRenderTarget(bw, bh, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
      else this.rt.setSize(bw, bh);
      this.screenTex?.dispose(); this.screenTex = null;
    }
  }

  private ensureEnv(r: THREE.WebGLRenderer) {
    if (this.envReady) return; this.envReady = true;
    const pm = new THREE.PMREMGenerator(r); const env = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    this.scene.environment = env; this.scene.environmentIntensity = 0.85;
  }

  private afterWorld() {
    if (this.holds <= 0) { this.wantScreen = 0; return; }
    const r = engine.renderer, dt = engine.realDt || 1 / 60; this.time += dt;
    if (engine.width !== this.width || engine.height !== this.height) this.resize();
    else { r.getDrawingBufferSize(this._bs); if (this._bs.x !== this.screenRes.x || this._bs.y !== this.screenRes.y) this.resize(); }
    this.ensureEnv(r);
    const prevTarget = r.getRenderTarget(), prevAuto = r.autoClear, prevTone = r.toneMapping, prevExp = r.toneMappingExposure, prevAlpha = r.getClearAlpha();
    r.getClearColor(this._cc); const prevCol = this._cc.getHex(); const prevShadow = r.shadowMap.enabled;
    try {
      for (const f of this.prep) { try { f(r, dt); } catch (e) { console.error('[cards] prepare', e); } }
      r.setRenderTarget(null); r.toneMapping = THREE.NoToneMapping; r.toneMappingExposure = 1; r.shadowMap.enabled = false;
      // 1) portals: grab the finished frame, then draw the screen-space windows straight onto it
      if (this.wantScreen > 0 || this.portal.children.length) {
        if (!this.screenTex || this.screenTex.image.width !== this.screenRes.x || this.screenTex.image.height !== this.screenRes.y) {
          this.screenTex?.dispose(); this.screenTex = new THREE.FramebufferTexture(this.screenRes.x, this.screenRes.y);
          this.screenTex.minFilter = THREE.LinearFilter; this.screenTex.magFilter = THREE.LinearFilter; this.screenTex.generateMipmaps = false;
        }
        r.copyFramebufferToTexture(this.screenTex);
        this.wantScreen--;
        if (this.portal.children.length) { r.autoClear = false; r.render(this.portal, this.camera); }
      }
      // 2) the cards: MSAA HDR target
      r.setRenderTarget(this.rt); r.setClearColor(0x000000, 0); r.autoClear = true; r.clear(true, true, false);
      r.autoClear = false; r.render(this.scene, this.camera);
      // 3) composite (premultiplied, ACES, sRGB)
      r.setRenderTarget(null);
      const qm = this.quad.material as THREE.ShaderMaterial; qm.uniforms.tSrc.value = this.rt!.texture; qm.uniforms.uExposure.value = this.exposure;
      r.render(this.quadScene, this.quadCam);
    } finally {
      r.setRenderTarget(prevTarget); r.autoClear = prevAuto; r.toneMapping = prevTone; r.toneMappingExposure = prevExp; r.setClearColor(prevCol, prevAlpha); r.shadowMap.enabled = prevShadow;
    }
  }
}
const _v = new THREE.Vector3();

export const overlay = new CardOverlay();
