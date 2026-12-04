// CARD OVERLAY: a 3D layer drawn by the GAME's renderer after the world's post chain (bloom, grade, letterbox), so the
// cards share the world's GPU context (the live card art can render real characters, the play transition can look at
// the finished frame) yet are never graded, fogged or letterboxed with it.
//   - units are CSS px at z = 0, origin at the screen centre, +y up, +z toward the viewer (a slightly perspective
//     camera, so tilts and flips read as real depth)
//   - INK PASS (default; owner style #5: thin coloured ink): the layer renders at overlay.pixel CSS px per art px (a
//     whole number of device px; 1 = full res), then one composite pass inks it: a 1-art-px outline round every solid
//     silhouette (cards, shards) in a deep shade of the colour it outlines, contour lines where a nearer part steps over
//     a farther one, a lit upper-left lip, ACES + ordered-dither quantising, nearest upscale. Materials: assets.stylize
//     (matte, soft toon bands, pixel-art maps). overlay.pixel = 0: the smooth path (4x MSAA, no ink)
//   - meshes on PORTAL_LAYER show the finished frame itself (screen-space): drawn straight onto the screen before the
//     composite, under the cards (the play transition's "the card's picture IS the world view"); needScreen() per frame
//   - costs nothing while no layer is active (overlay.retain() / release())
// The hook wraps engine.composer.render once (core/* stays untouched); prepare() callbacks run first each frame (the
// live-art atlas renders there).
import * as THREE from 'three';
import { engine } from '../core/engine';

type Prep = (r: THREE.WebGLRenderer, realDt: number) => void;
/** layer of the screen portals (drawn in their own pass, before the cards) */
export const PORTAL_LAYER = 1;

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

// the pixel pass composite: one full-screen pass, each screen px reads its art px (nearest) and its neighbours
const PIX_FS = /* glsl */`
uniform sampler2D tSrc; uniform sampler2D tDepth; uniform vec2 uArt; uniform float uKd; uniform float uExposure;
uniform float uInk; uniform float uRim; uniform float uEdge; uniform float uNear; uniform float uFar; uniform float uLevels;
vec3 rrt(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c){
  const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  c *= uExposure / 0.6; return clamp(O * rrt(I * c), 0.0, 1.0);
}
vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float bay(vec2 p) {
  vec2 q = mod(p, 4.0); float x = q.x, y = q.y;
  float v = mod(x, 2.0) * 2.0 + mod(y, 2.0) * 3.0 - mod(x, 2.0) * mod(y, 2.0) * 4.0;
  float w = floor(x / 2.0) * 2.0 + floor(y / 2.0) * 3.0 - floor(x / 2.0) * floor(y / 2.0) * 4.0;
  return (v * 4.0 + w) / 16.0;
}
vec2 P;
vec2 at(vec2 o) { return (P + o + 0.5) / uArt; }
// solid = drawn by something that writes depth (cards, shards), weighted by its coverage
float solid(vec2 o) { vec2 uv = at(o); return texture2D(tDepth, uv).x < 0.99999 ? texture2D(tSrc, uv).a : 0.0; }
vec4 nb(vec2 o) { vec2 uv = at(o); vec4 s = texture2D(tSrc, uv); return vec4(s.rgb / max(s.a, 0.002), texture2D(tDepth, uv).x < 0.99999 ? s.a : 0.0); }
float dist(vec2 o) { float z = texture2D(tDepth, at(o)).x; return z < 0.99999 ? (uNear * uFar) / (uFar - z * (uFar - uNear)) : 1e6; }
vec3 tone(vec4 s) { return srgb(aces(max(s.rgb, 0.0) / max(s.a, 0.002))); }
const vec3 INK = vec3(0.07, 0.04, 0.063);
void main(){
  P = floor(gl_FragCoord.xy / uKd);
  vec4 s = texture2D(tSrc, at(vec2(0.0)));
  float so = solid(vec2(0.0));
  float a = min(s.a, 1.0);
  float dth = bay(P) - 0.5;
  if (so < 0.4) {
    // outside every silhouette: the ink ring (4-way, one art px; COLOURED: a deep shade of what it outlines), else the
    // layer as it is (shadows, sparks, arcs)
    vec4 n0 = nb(vec2(1.0, 0.0)), n1 = nb(vec2(-1.0, 0.0)), n2 = nb(vec2(0.0, 1.0)), n3 = nb(vec2(0.0, -1.0));
    float n = max(max(n0.a, n1.a), max(n2.a, n3.a)) * uInk;
    if (n < 0.4 && a < 0.002) discard;
    vec3 c = a > 0.002 ? floor(tone(s) * uLevels + 0.5 + dth * 0.85) / uLevels : vec3(0.0);
    float k = n > 0.4 ? min(1.0, n) : 0.0;
    vec3 nc = (n0.rgb * n0.a + n1.rgb * n1.a + n2.rgb * n2.a + n3.rgb * n3.a) / max(n0.a + n1.a + n2.a + n3.a, 0.001);
    vec3 ink = mix(INK, srgb(aces(max(nc, 0.0))) * 0.34, 0.5);
    gl_FragColor = vec4(ink * k + c * a * (1.0 - k), k + a * (1.0 - k));
    return;
  }
  vec3 col = tone(s);
  // contours: a nearer part's edge over a farther one (a depth step, not a slope)
  float d0 = dist(vec2(0.0)), dl = dist(vec2(-1.0, 0.0)), dr = dist(vec2(1.0, 0.0)), dd = dist(vec2(0.0, -1.0)), du = dist(vec2(0.0, 1.0));
  float nearer = d0 - min(min(dl, dr), min(dd, du));
  float lap = max(abs(min(dl, d0 + 1e3) + min(dr, d0 + 1e3) - 2.0 * d0), abs(min(dd, d0 + 1e3) + min(du, d0 + 1e3) - 2.0 * d0));
  if (uInk > 0.0 && nearer > uEdge && lap > uEdge * 0.8) col = mix(col, mix(INK, col * 0.34, 0.5), 0.85 * uInk);
  else {
    // the lip: upper-left silhouette pixels catch the light, lower-right ones drop into shade
    float ul = min(solid(vec2(-1.0, 1.0)), min(solid(vec2(0.0, 1.0)), solid(vec2(-1.0, 0.0))));
    float lr = min(solid(vec2(1.0, -1.0)), min(solid(vec2(0.0, -1.0)), solid(vec2(1.0, 0.0))));
    if (ul < 0.4) col = col * (1.0 + 0.24 * uRim) + vec3(0.1, 0.08, 0.04) * uRim;
    else if (lr < 0.4) col *= 1.0 - 0.24 * uRim;
  }
  col = floor(clamp(col, 0.0, 1.0) * uLevels + 0.5 + dth * 0.85) / uLevels;
  gl_FragColor = vec4(col * a, a);
}`;

class CardOverlay {
  /** cards, shards, arcs: lit HDR, tone-mapped by the composite */
  readonly scene = new THREE.Scene();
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
  /** ink pass: CSS px per art px (snapped to whole device px: 1 = crisp full-res ink, 2+ = chunky pixel art);
   *  0 = smooth MSAA rendering without ink */
  pixel = 1;
  /** ink (outline + contours, 0..1) and lit/shaded silhouette lip (0..1) */
  ink = 1; rim = 0.35;
  /** colour levels per channel (ordered dither between them) */
  levels = 40;
  time = 0;
  readonly lights: { key: THREE.DirectionalLight; fill: THREE.DirectionalLight; rim: THREE.DirectionalLight; kick: THREE.DirectionalLight; hemi: THREE.HemisphereLight };
  private rt: THREE.WebGLRenderTarget | null = null;
  private prt: THREE.WebGLRenderTarget | null = null;
  private quad: THREE.Mesh; private pquad: THREE.Mesh; private quadScene = new THREE.Scene(); private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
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
    const pm = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, tDepth: { value: null }, uArt: { value: new THREE.Vector2(1, 1) }, uKd: { value: 2 }, uExposure: { value: 1 },
        uInk: { value: 1 }, uRim: { value: 0.7 }, uEdge: { value: 3 }, uNear: { value: 1 }, uFar: { value: 2 }, uLevels: { value: 30 } },
      vertexShader: COMP_VS, fragmentShader: PIX_FS, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    this.pquad = new THREE.Mesh(this.quad.geometry, pm); this.pquad.frustumCulled = false; this.pquad.visible = false; this.quadScene.add(this.pquad);
  }
  /** device px per art px of the pixel pass (0 = off) */
  get pixelK() { return this.pixel > 0 ? Math.max(1, Math.round(this.pixel * this.pxRatio)) : 0; }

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
    if (changed) { this.screenTex?.dispose(); this.screenTex = null; }
  }
  /** the target of the current mode, (re)sized to the drawing buffer */
  private target(): THREE.WebGLRenderTarget {
    const bw = Math.max(1, this.screenRes.x | 0), bh = Math.max(1, this.screenRes.y | 0), k = this.pixelK;
    if (k) {
      const aw = Math.ceil(bw / k), ah = Math.ceil(bh / k);
      if (!this.prt) {
        this.prt = new THREE.WebGLRenderTarget(aw, ah, { type: THREE.HalfFloatType, samples: 0, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
        this.prt.depthTexture = new THREE.DepthTexture(aw, ah); this.prt.depthTexture.minFilter = this.prt.depthTexture.magFilter = THREE.NearestFilter;
      } else if (this.prt.width !== aw || this.prt.height !== ah) this.prt.setSize(aw, ah);
      return this.prt;
    }
    if (!this.rt) this.rt = new THREE.WebGLRenderTarget(bw, bh, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
    else if (this.rt.width !== bw || this.rt.height !== bh) this.rt.setSize(bw, bh);
    return this.rt;
  }

  private ensureEnv(r: THREE.WebGLRenderer) {
    if (this.envReady) return; this.envReady = true;
    const pm = new THREE.PMREMGenerator(r), studio = studioScene(); const env = pm.fromScene(studio, 0.02).texture; pm.dispose();
    studio.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    this.scene.environment = env; this.scene.environmentIntensity = 1;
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
      if (this.wantScreen > 0) {
        if (!this.screenTex || this.screenTex.image.width !== this.screenRes.x || this.screenTex.image.height !== this.screenRes.y) {
          this.screenTex?.dispose(); this.screenTex = new THREE.FramebufferTexture(this.screenRes.x, this.screenRes.y);
          this.screenTex.minFilter = THREE.LinearFilter; this.screenTex.magFilter = THREE.LinearFilter; this.screenTex.generateMipmaps = false;
        }
        r.copyFramebufferToTexture(this.screenTex);
        this.wantScreen--;
        r.autoClear = false; this.camera.layers.set(PORTAL_LAYER); r.render(this.scene, this.camera); this.camera.layers.set(0);
      }
      // 2) the cards: HDR target (art resolution for the pixel pass, else full-res MSAA)
      const k = this.pixelK, t = this.target(), cam = this.camera;
      if (k) {
        // render exactly aw x ah art px anchored bottom-left (art px (0,0) = device px (0..k-1, 0..k-1))
        const kc = k / this.pxRatio, W = this.width, H = this.height;
        cam.setViewOffset(W, H, 0, H - t.height * kc, t.width * kc, t.height * kc);
      }
      r.setRenderTarget(t); r.setClearColor(0x000000, 0); r.autoClear = true; r.clear(true, true, false);
      r.autoClear = false; r.render(this.scene, cam);
      if (k) { cam.clearViewOffset(); cam.aspect = this.width / this.height; cam.updateProjectionMatrix(); }
      // 3) composite (premultiplied, ACES, sRGB; the pixel pass inks, lips and dithers)
      r.setRenderTarget(null);
      this.quad.visible = !k; this.pquad.visible = !!k;
      if (k) {
        const u = (this.pquad.material as THREE.ShaderMaterial).uniforms;
        u.tSrc.value = t.texture; u.tDepth.value = t.depthTexture; (u.uArt.value as THREE.Vector2).set(t.width, t.height); u.uKd.value = k;
        u.uExposure.value = this.exposure; u.uInk.value = this.ink; u.uRim.value = this.rim; u.uLevels.value = this.levels;
        u.uNear.value = cam.near; u.uFar.value = cam.far; u.uEdge.value = 2.5 * k / this.pxRatio;
      } else {
        const qm = this.quad.material as THREE.ShaderMaterial; qm.uniforms.tSrc.value = t.texture; qm.uniforms.uExposure.value = this.exposure;
      }
      r.render(this.quadScene, this.quadCam);
    } finally {
      r.setRenderTarget(prevTarget); r.autoClear = prevAuto; r.toneMapping = prevTone; r.toneMappingExposure = prevExp; r.setClearColor(prevCol, prevAlpha); r.shadowMap.enabled = prevShadow;
    }
  }
}
const _v = new THREE.Vector3();

/** the cards' reflection studio: a dark warm room, a big warm softbox above-left behind the viewer (the faces catch it as
 *  they tilt toward it), a cool strip rim right-back, a warm kicker left-back, a dim ceiling and table bounce */
function studioScene() {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vD; void main(){ float y = vD.y;
      vec3 c = mix(vec3(0.07, 0.05, 0.035), vec3(0.11, 0.1, 0.095), smoothstep(-0.35, 0.15, y));
      c = mix(c, vec3(0.2, 0.21, 0.23), smoothstep(0.2, 0.95, y));
      gl_FragColor = vec4(c, 1.0); }` })));
  const box = (w: number, h: number, x: number, y: number, z: number, col: number, k: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  box(7, 4.5, -4, 4.5, 9, 0xfff0dc, 4.5);   // key softbox
  box(14, 1.2, 0, -1.5, 12, 0xffe8d0, 1.2); // a low wide strip in front (keeps faces from going black head-on)
  box(1.4, 9, 10, 1.5, -4, 0xcfe6ff, 6);    // rim strip
  box(1.4, 8, -10, 0, -3, 0xffc890, 3);     // warm kicker
  box(10, 10, 0, 12, 0, 0xfff6ec, 0.9);     // ceiling bounce
  box(16, 6, 0, -9, 5, 0x6a5040, 0.5);      // table bounce
  return s;
}

export const overlay = new CardOverlay();
