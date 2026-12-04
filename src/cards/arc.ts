// TARGETING ARC: while a targeted card is armed, a glowing ribbon of chevrons flows from the card to the aimed point,
// and a ring lies on the ground there (the skill's radius projected through the world camera, so it reads as painted
// on the deck). Overlay units (CSS px, origin at the screen centre, +y up); HDR colours, tone-mapped by the overlay.
//   const arc = new TargetArc(); overlay.scene.add(arc.group);
//   arc.set(fromOverlayPt, toOverlayPt, STYLE[type].accent); arc.ring(points | null); arc.shown = true; arc.update(dt)
import * as THREE from 'three';

const SEG = 48, RING = 64;

const ARC_VS = /* glsl */`
attribute float aT; attribute float aS;
uniform vec3 uP0, uP1, uP2; uniform float uW0, uW1;
varying vec2 vUv;
void main(){
  float t = aT;
  vec3 a = mix(uP0, uP1, t), b = mix(uP1, uP2, t), p = mix(a, b, t);
  vec3 d = b - a; vec2 tn = normalize(d.xy + vec2(1e-5, 0.0));
  p.xy += vec2(-tn.y, tn.x) * aS * mix(uW0, uW1, t);
  vUv = vec2(t, aS);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const ARC_FS = /* glsl */`
uniform vec3 uCol; uniform float uTime, uLen, uA;
varying vec2 vUv;
void main(){
  float y = abs(vUv.y);
  float x = vUv.x * uLen / 30.0 - uTime * 2.4;             // a chevron every 30 px, flowing toward the target
  float ch = fract(x - y * 0.55);
  float chev = smoothstep(0.0, 0.07, ch) * smoothstep(0.36, 0.24, ch) * smoothstep(1.0, 0.7, y);
  float core = exp(-y * y * 9.0);
  float ends = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
  // a dark under-stroke keeps the chevrons legible over bright decks and sails
  float body = clamp(chev + core * 0.35, 0.0, 1.0);
  float under = smoothstep(1.0, 0.55, y) * 0.35 * (1.0 - chev);
  float a = clamp(body + under, 0.0, 1.0) * ends * uA;
  vec3 col = uCol * (0.35 + chev * 0.9) * body;
  gl_FragColor = vec4(col * ends * uA, a * 0.9);
}`;
const RING_FS = /* glsl */`
uniform vec3 uCol; uniform float uTime, uA;
varying vec2 vUv;
void main(){
  float y = abs(vUv.y);
  // dashed ring turning slowly, a soft glow under it
  float dash = smoothstep(0.08, 0.16, fract(vUv.x * 24.0 - uTime * 0.6)) * smoothstep(0.62, 0.54, fract(vUv.x * 24.0 - uTime * 0.6));
  float line = smoothstep(1.0, 0.35, y);
  float lit = line * (0.3 + 0.7 * dash);
  float a = clamp(lit + smoothstep(1.0, 0.2, y) * 0.3, 0.0, 1.0) * uA;
  gl_FragColor = vec4(uCol * lit * uA * 0.9, a * 0.8);
}`;
const RING_VS = /* glsl */`
attribute vec3 aIn; attribute float aS; attribute float aT;
uniform float uW;
varying vec2 vUv;
void main(){
  vec3 p = position + aIn * aS * uW;
  vUv = vec2(aT, aS);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

export class TargetArc {
  readonly group = new THREE.Group();
  shown = false;
  private a = 0; private t = 0;
  private arcU: Record<string, THREE.IUniform>; private ringU: Record<string, THREE.IUniform>;
  private ringMesh: THREE.Mesh; private ringPos: THREE.BufferAttribute; private ringIn: THREE.BufferAttribute;
  private hasRing = false;
  private own: { dispose(): void }[] = [];

  constructor() {
    this.group.name = 'card-arc'; this.group.renderOrder = 50;
    const blend = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const;
    // the ribbon: (SEG + 1) x 2 vertices, bent on the GPU along a quadratic bezier
    const g = new THREE.BufferGeometry(), t = new Float32Array((SEG + 1) * 2), s = new Float32Array((SEG + 1) * 2), idx: number[] = [];
    for (let i = 0; i <= SEG; i++) { t[i * 2] = t[i * 2 + 1] = i / SEG; s[i * 2] = -1; s[i * 2 + 1] = 1; if (i < SEG) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 6), 3));
    g.setAttribute('aT', new THREE.BufferAttribute(t, 1)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1)); g.setIndex(idx);
    this.arcU = { uP0: { value: new THREE.Vector3() }, uP1: { value: new THREE.Vector3() }, uP2: { value: new THREE.Vector3() }, uW0: { value: 11 }, uW1: { value: 18 },
      uCol: { value: new THREE.Vector3(1, 1, 1) }, uTime: { value: 0 }, uLen: { value: 400 }, uA: { value: 0 } };
    const am = new THREE.ShaderMaterial({ uniforms: this.arcU, vertexShader: ARC_VS, fragmentShader: ARC_FS, ...blend });
    const arc = new THREE.Mesh(g, am); arc.frustumCulled = false; arc.renderOrder = 51; this.group.add(arc); this.own.push(g, am);
    // the ground ring: a closed strip whose centre line is written per frame
    const rg = new THREE.BufferGeometry(), n = (RING + 1) * 2;
    this.ringPos = new THREE.BufferAttribute(new Float32Array(n * 3), 3); this.ringIn = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    const rs = new Float32Array(n), rt = new Float32Array(n), ri: number[] = [];
    for (let i = 0; i <= RING; i++) { rs[i * 2] = -1; rs[i * 2 + 1] = 1; rt[i * 2] = rt[i * 2 + 1] = i / RING; if (i < RING) { const k = i * 2; ri.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
    rg.setAttribute('position', this.ringPos); rg.setAttribute('aIn', this.ringIn); rg.setAttribute('aS', new THREE.BufferAttribute(rs, 1)); rg.setAttribute('aT', new THREE.BufferAttribute(rt, 1)); rg.setIndex(ri);
    this.ringU = { uCol: this.arcU.uCol, uTime: this.arcU.uTime, uA: { value: 0 }, uW: { value: 4.5 } };
    const rm = new THREE.ShaderMaterial({ uniforms: this.ringU, vertexShader: RING_VS, fragmentShader: RING_FS, ...blend });
    this.ringMesh = new THREE.Mesh(rg, rm); this.ringMesh.frustumCulled = false; this.ringMesh.renderOrder = 50; this.group.add(this.ringMesh); this.own.push(rg, rm);
    this.group.visible = false;
  }

  /** endpoints in overlay units (from: the card's top edge, to: the aimed point) and the type's accent (linear HDR) */
  set(from: THREE.Vector3, to: THREE.Vector3, accent: [number, number, number]) {
    const U = this.arcU, d = from.distanceTo(to);
    U.uP0.value.copy(from); U.uP2.value.copy(to);
    (U.uP1.value as THREE.Vector3).copy(from).add(to).multiplyScalar(0.5).add(_up.set(0, Math.min(260, d * 0.32), 60));
    U.uLen.value = d * 1.15;
    (U.uCol.value as THREE.Vector3).set(...accent);
  }
  /** the ground ring as a closed outline of overlay points (null: none) */
  ring(pts: THREE.Vector2[] | null) {
    this.hasRing = !!pts && pts.length > 2;
    if (!this.hasRing) return;
    const P = this.ringPos.array as Float32Array, I = this.ringIn.array as Float32Array;
    let cx = 0, cy = 0; for (const p of pts!) { cx += p.x; cy += p.y; } cx /= pts!.length; cy /= pts!.length;
    for (let i = 0; i <= RING; i++) {
      const p = sample(pts!, i / RING);
      const nx = cx - p.x, ny = cy - p.y, l = Math.hypot(nx, ny) || 1;
      for (let kk = 0; kk < 2; kk++) { const k = i * 2 + kk; P[k * 3] = p.x; P[k * 3 + 1] = p.y; P[k * 3 + 2] = 0; I[k * 3] = nx / l; I[k * 3 + 1] = ny / l; I[k * 3 + 2] = 0; }
    }
    this.ringPos.needsUpdate = true; this.ringIn.needsUpdate = true;
  }
  update(dt: number) {
    this.t += dt; this.a += ((this.shown ? 1 : 0) - this.a) * Math.min(1, dt * (this.shown ? 14 : 9));
    this.group.visible = this.a > 0.01;
    this.arcU.uTime.value = this.t; this.arcU.uA.value = this.a; this.ringU.uA.value = this.hasRing ? this.a : 0;
  }
  dispose() { for (const o of this.own) o.dispose(); this.group.removeFromParent(); }
}
const _up = new THREE.Vector3();
function sample(pts: THREE.Vector2[], u: number) {
  const f = u * pts.length, i = Math.floor(f) % pts.length, j = (i + 1) % pts.length, k = f - Math.floor(f);
  return _s.set(pts[i].x + (pts[j].x - pts[i].x) * k, pts[i].y + (pts[j].y - pts[i].y) * k);
}
const _s = new THREE.Vector2();
