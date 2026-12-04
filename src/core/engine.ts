// Renderer, post-processing (bloom + cinematic grade + letterbox), main loop, camera shake, hitstop, slow-motion.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { updateTweens, damp, rnd } from './util';
import { settings } from './settings';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSat: { value: 1.08 },
    uContrast: { value: 1.06 },
    uTint: { value: new THREE.Vector3(1.0, 0.99, 0.96) },
    uLift: { value: new THREE.Vector3(0.0, 0.004, 0.012) },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.035 },
    uLetterbox: { value: 0 },
    uFlash: { value: new THREE.Vector4(1, 1, 1, 0) },
    uAberration: { value: 0.0015 },
    uDesat: { value: 0 },
    uAspect: { value: 1.77 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uSat, uContrast, uVignette, uGrain, uLetterbox, uAberration, uDesat, uAspect;
    uniform vec3 uTint, uLift; uniform vec4 uFlash; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c,c);
      vec2 off = c * r2 * uAberration * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      col = col * uTint + uLift;
      float l = dot(col, vec3(0.2126,0.7152,0.0722));
      col = mix(vec3(l), col, uSat * (1.0 - uDesat));
      col = (col - 0.18) * uContrast + 0.18;
      col = max(col, 0.0);
      vec2 vc = c * vec2(uAspect/1.6, 1.0);
      float v = smoothstep(0.95, 0.25, length(vc) * (0.9 + uVignette));
      col *= mix(1.0, v, uVignette * 1.6);
      col += (h(vUv * 1000.0 + fract(uTime) * 61.0) - 0.5) * uGrain * (0.4 + l);
      col = mix(col, uFlash.rgb, uFlash.a);
      float lb = uLetterbox * 0.115;
      if (vUv.y < lb || vUv.y > 1.0 - lb) col = vec3(0.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export interface View { scene: THREE.Scene; camera: THREE.Camera }

class Engine {
  canvas!: HTMLCanvasElement;
  renderer!: THREE.WebGLRenderer;
  composer!: EffectComposer;
  renderPass!: RenderPass;
  bloom!: UnrealBloomPass;
  grade!: ShaderPass;
  width = 1; height = 1;
  time = 0; realTime = 0;
  dt = 0; realDt = 0;
  timeScale = 1;
  private _slowTarget = 1; private _slowTimer = 0;
  private _hitstop = 0;
  private _shake = 0; private _shakeDecay = 4; private _shakeOff = new THREE.Vector3();
  private _flashA = 0; private _flashDecay = 6;
  private _letterTarget = 0;
  private _view: View | null = null;
  private _onUpdate: ((dt: number, realDt: number) => void)[] = [];
  private _onResize: ((w: number, h: number) => void)[] = [];
  private _last = 0;
  fps = 60;

  init(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'game';
    container.appendChild(this.canvas);
    const r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt);
    this.renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 0.86);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    addEventListener('resize', () => this.resize());
    this.resize();
    this._last = performance.now();
    r.setAnimationLoop(() => this.frame());
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.width = w; this.height = h;
    const pr = Math.min(devicePixelRatio || 1, 2) * settings.data.renderScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w * pr * 0.5, h * pr * 0.5);
    this.grade.uniforms.uAspect.value = w / h;
    this._onResize.forEach((f) => f(w, h));
    const cam = this._view?.camera as THREE.PerspectiveCamera;
    if (cam && cam.isPerspectiveCamera) { cam.aspect = w / h; cam.updateProjectionMatrix(); }
  }

  /** Set what is rendered this frame (modes call this in enter()). */
  view(scene: THREE.Scene, camera: THREE.Camera) {
    this._view = { scene, camera };
    this.renderPass.scene = scene; this.renderPass.camera = camera;
    const cam = camera as THREE.PerspectiveCamera;
    if (cam.isPerspectiveCamera) { cam.aspect = this.width / this.height; cam.updateProjectionMatrix(); }
  }
  get scene() { return this._view?.scene; }
  get camera() { return this._view?.camera; }

  onUpdate(f: (dt: number, realDt: number) => void) { this._onUpdate.push(f); return () => { const i = this._onUpdate.indexOf(f); if (i >= 0) this._onUpdate.splice(i, 1); }; }
  onResize(f: (w: number, h: number) => void) { this._onResize.push(f); }

  /** Camera shake. amount ~0.05 (light) .. 0.6 (huge). */
  shake(amount: number, decay = 4) { if (!settings.data.screenShake) return; this._shake = Math.max(this._shake, amount * settings.data.shakeScale); this._shakeDecay = decay; }
  /** Freeze game time briefly on impacts (UI keeps running). */
  hitstop(sec: number) { this._hitstop = Math.max(this._hitstop, sec); }
  /** Slow motion: timeScale eases to `scale`, holds for `dur` real seconds, then eases back to 1. */
  slowmo(scale: number, dur: number) { this._slowTarget = scale; this._slowTimer = dur; }
  flash(color = 0xffffff, alpha = 0.6, decay = 6) { const c = new THREE.Color(color); this.grade.uniforms.uFlash.value.set(c.r, c.g, c.b, alpha); this._flashA = alpha; this._flashDecay = decay; }
  letterbox(on: boolean) { this._letterTarget = on ? 1 : 0; }
  grading(p: Partial<{ sat: number; contrast: number; vignette: number; desat: number; tint: [number, number, number]; exposure: number; bloom: number }>) {
    const u = this.grade.uniforms;
    if (p.sat != null) u.uSat.value = p.sat;
    if (p.contrast != null) u.uContrast.value = p.contrast;
    if (p.vignette != null) u.uVignette.value = p.vignette;
    if (p.desat != null) u.uDesat.value = p.desat;
    if (p.tint) u.uTint.value.set(...p.tint);
    if (p.exposure != null) this.renderer.toneMappingExposure = p.exposure;
    if (p.bloom != null) this.bloom.strength = p.bloom;
  }

  private frame() {
    const now = performance.now();
    const realDt = Math.min(0.1, (now - this._last) / 1000);
    this._last = now;
    this.realDt = realDt; this.realTime += realDt;
    this.fps = damp(this.fps, 1 / Math.max(1e-3, realDt), 3, realDt);
    // slow motion & hitstop
    if (this._slowTimer > 0) { this._slowTimer -= realDt; if (this._slowTimer <= 0) this._slowTarget = 1; }
    this.timeScale = damp(this.timeScale, this._slowTarget, this._slowTarget < this.timeScale ? 18 : 5, realDt);
    let dt = realDt * this.timeScale;
    if (this._hitstop > 0) { this._hitstop -= realDt; dt = 0; }
    this.dt = dt; this.time += dt;
    updateTweens(realDt, dt);
    for (const f of this._onUpdate.slice()) f(dt, realDt);

    const u = this.grade.uniforms;
    u.uTime.value = this.realTime;
    u.uGrain.value = settings.data.filmGrain ? 0.035 : 0;
    u.uLetterbox.value = damp(u.uLetterbox.value, this._letterTarget, 5, realDt);
    if (this._flashA > 0) { this._flashA = Math.max(0, this._flashA - this._flashDecay * realDt * this._flashA - realDt * 0.2); u.uFlash.value.w = this._flashA; }
    this.bloom.enabled = settings.data.bloom;

    const v = this._view;
    if (!v) return;
    const cam = v.camera;
    if (this._shake > 0.0005) {
      const s = this._shake;
      this._shakeOff.set((rnd.next() - 0.5) * s, (rnd.next() - 0.5) * s, (rnd.next() - 0.5) * s);
      cam.position.add(this._shakeOff);
      this._shake = Math.max(0, this._shake - this._shake * this._shakeDecay * realDt - realDt * 0.01);
    } else this._shakeOff.set(0, 0, 0);
    this.composer.render(realDt);
    cam.position.sub(this._shakeOff);
  }

  /** Render any scene into a canvas-sized image (for portraits, card art, poster thumbnails). */
  snapshot(scene: THREE.Scene, camera: THREE.Camera, w: number, h: number, transparent = true): HTMLCanvasElement {
    const r = this.renderer;
    const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    const prevTarget = r.getRenderTarget();
    const prevClear = r.getClearAlpha();
    const prevTone = r.toneMapping;
    r.setRenderTarget(rt);
    r.setClearAlpha(transparent ? 0 : 1);
    r.clear();
    r.render(scene, camera);
    const buf = new Uint8Array(w * h * 4);
    r.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    r.setRenderTarget(prevTarget);
    r.setClearAlpha(prevClear);
    r.toneMapping = prevTone;
    rt.dispose();
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) img.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); // flip Y
    ctx.putImageData(img, 0, 0);
    return c;
  }
}

export const engine = new Engine();
