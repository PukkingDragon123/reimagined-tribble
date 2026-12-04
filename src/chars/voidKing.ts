// SALTCROWN / CHARS - the Ledger King as a VOID ENTITY (style correction #5): a human-shaped hole in the world.
//
// The body is the HumanRig (LEDGER_KING: tall, gaunt, plain tight clothes) so it sits, breathes and gestures like a
// person, but nothing of it is drawn except its absence:
//   - the skin is a light-drinking black that shows a faint deep blue-black depth, fixed to a plane through the chest
//     (a window into somewhere else, not a surface), with a few slow pale ledger-line glints drifting up through it;
//   - its rim frays: the silhouette dissolves in drifting noise, a soft ink halo (the same skinned mesh pushed out along
//     its normals) bleeds round it, and ink wisps leave the body and curl away like ink in water;
//   - two flat pale 2D eyes (almond plates on the face, they blink and narrow).
// Every object carries userData.noStyle / noInk (the engine's style pass leaves the void alone).
//
//   const k = await buildVoidKing();  parent.add(k.root);  k.play('write');  per frame: k.update(dt);
import * as THREE from 'three';
import { Character } from './character';
import { LEDGER_KING } from './presets';

/** King clips (seated): idle (slow breath, finger tap), write, gaze_down (holds), rewind (rises, raises a hand, sits),
 * tear_page (rips the air apart). One-shots fall back to idle. */
export const VOID_KING_CLIPS = ['idle', 'write', 'gaze_down', 'rewind', 'tear_page'] as const;
const ANIM: Record<string, string> = { idle: 'king_idle', write: 'king_write', gaze_down: 'king_gaze_down', rewind: 'king_rewind', tear_page: 'king_tear_page' };
const ONE_SHOT = new Set(['rewind', 'tear_page']);

export interface VoidKing {
  /** add this to the scene (its origin is the King's feet; seat() lowers it onto a seat) */
  root: THREE.Group;
  char: Character;
  clip: string;
  play(clip: string, o?: { speed?: number }): void;
  update(dt: number): void;
  /** world position between the two eyes */
  eyes(out?: THREE.Vector3): THREE.Vector3;
  /** the head bone (lights / effects follow it) */
  head: THREE.Object3D;
  /** a bone by name ('head', 'handR', ...; the lowpix King's part() API, for gaze code that turns the head) */
  part(name: string): THREE.Object3D | null;
  /** moves root so the seated hips rest on a seat at world height y (call once it is placed in the scene) */
  seat(y: number): void;
  dispose(): void;
}

// ------------------------------------------------------------------ shaders
const NOISE = /* glsl */`
float vk_h( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float vk_n( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( vk_h( i ), vk_h( i + vec2( 1.0, 0.0 ) ), f.x ), mix( vk_h( i + vec2( 0.0, 1.0 ) ), vk_h( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float vk_f( vec2 p ) { return 0.5 * vk_n( p ) + 0.3 * vk_n( p * 2.07 + 5.1 ) + 0.2 * vk_n( p * 4.13 + 9.7 ); }
`;
const VERT = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
uniform float uPush; uniform float uTime;
varying vec3 vN; varying vec3 vV;
${NOISE}
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  if ( uPush > 0.0 ) transformed += normalize( objectNormal ) * uPush * ( 0.55 + 0.9 * vk_n( transformed.xy * 9.0 + vec2( 0.0, -uTime * 0.6 ) ) );
  #include <project_vertex>
  vN = normalize( transformedNormal );
  vV = mvPosition.xyz;
}
`;
const BODY_FRAG = /* glsl */`
uniform float uTime; uniform vec3 uCenter;
varying vec3 vN; varying vec3 vV;
${NOISE}
void main() {
  vec3 n = normalize( vN ), v = normalize( -vV );
  float fr = 1.0 - abs( dot( n, v ) );
  // metres on a camera-facing plane through the chest: the inside is a window, it does not follow the surface
  vec2 q = vV.xy - uCenter.xy;
  // the rim frays in drifting ink: big slow tatters plus fine chewed edges
  float fn = vk_f( q * 6.0 + vec2( 0.0, -uTime * 0.22 ) ) * 0.65 + vk_f( q * 23.0 + vec2( uTime * 0.05, -uTime * 0.5 ) ) * 0.35;
  if ( fr > 0.3 + 0.62 * fn ) discard;
  // faint deep blue-black depth: slow clouds far behind the surface, darkest at the rim
  float d = vk_f( q * 2.1 + vec2( uTime * 0.013, uTime * 0.021 ) );
  float d2 = vk_f( q * 5.3 - vec2( uTime * 0.02, uTime * 0.035 ) );
  vec3 col = vec3( 0.0015, 0.002, 0.0045 ) + vec3( 0.006, 0.014, 0.05 ) * smoothstep( 0.38, 0.92, d ) * ( 0.6 + 0.4 * d2 );
  col *= 1.0 - 0.8 * smoothstep( 0.1, 0.6, fr );
  // a few pale ledger lines: ruled rows drifting slowly up, broken into short glinting runs
  float row = q.y * 6.0 - uTime * 0.035;
  float id = floor( row ), ly = abs( fract( row ) - 0.5 ) / 6.0;
  float line = 1.0 - smoothstep( 0.0018, 0.0018 + fwidth( q.y ) * 1.2, ly );
  float sx = q.x * 2.2 + vk_h( vec2( id, 1.0 ) ) * 17.0 + uTime * 0.06 * ( vk_h( vec2( id, 3.0 ) ) - 0.5 );
  float fx = fract( sx );
  float run = step( 0.72, vk_h( vec2( id, floor( sx ) ) ) ) * smoothstep( 0.0, 0.2, fx ) * ( 1.0 - smoothstep( 0.45, 0.9, fx ) );
  float tw = max( 0.0, 0.35 + 0.65 * sin( uTime * 0.45 + id * 2.3 + floor( sx ) * 1.7 ) );
  col += vec3( 0.55, 0.62, 0.72 ) * line * run * tw * 0.9 * ( 1.0 - smoothstep( 0.05, 0.4, fr ) );
  // no ink outline (the style layer's composite reads alpha 0.995 as "leave me alone")
  gl_FragColor = vec4( col, 0.995 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
const HALO_FRAG = /* glsl */`
uniform float uTime; uniform vec3 uCenter; uniform float uAlpha;
varying vec3 vN; varying vec3 vV;
${NOISE}
void main() {
  vec3 n = normalize( vN ), v = normalize( -vV );
  float fr = 1.0 - abs( dot( n, v ) );
  vec2 q = vV.xy - uCenter.xy;
  float fn = vk_f( q * 7.0 + vec2( uTime * 0.05, -uTime * 0.28 ) );
  float a = smoothstep( 0.15, 0.95, fr ) * smoothstep( 0.25, 0.75, fn ) * uAlpha;
  if ( a < 0.01 ) discard;
  gl_FragColor = vec4( 0.0015, 0.002, 0.005, a );
  #include <colorspace_fragment>
}
`;
const WISP_VERT = /* glsl */`
attribute float aT; attribute float aS; attribute float aC; attribute float aSeed;
uniform float uScale;
varying float vA; varying float vC; varying float vSeed;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aS * uScale / max( 0.05, -mv.z );
  vA = aT < 0.0 ? 0.0 : smoothstep( 0.0, 0.18, aT ) * ( 1.0 - smoothstep( 0.45, 1.0, aT ) );
  vC = aC; vSeed = aSeed;
}
`;
const WISP_FRAG = /* glsl */`
varying float vA; varying float vC; varying float vSeed;
${NOISE}
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length( c );
  if ( vC > 0.5 ) {
    // a pale glint: a short ruled dash
    float a = ( 1.0 - smoothstep( 0.04, 0.09, abs( c.y ) ) ) * ( 1.0 - smoothstep( 0.25, 0.45, abs( c.x ) ) ) * vA * 0.8;
    if ( a < 0.01 ) discard;
    gl_FragColor = vec4( 0.62, 0.68, 0.76, a );
  } else {
    // an ink blot, torn at the edge
    float e = r + ( vk_f( c * 6.0 + vSeed * 13.0 ) - 0.5 ) * 0.5;
    float a = ( 1.0 - smoothstep( 0.2, 0.34, e ) ) * vA * 0.62;
    if ( a < 0.01 ) discard;
    gl_FragColor = vec4( 0.001, 0.0016, 0.005, a );
  }
  #include <colorspace_fragment>
}
`;

// ------------------------------------------------------------------ wisps
const N_WISP = 240;
/** bones the ink leaves from, with weights */
const SRC: [string, number][] = [['chest', 3], ['spine', 2], ['neck', 1.5], ['head', 2.5], ['uarmL', 1], ['uarmR', 1], ['farmL', 1.2], ['farmR', 1.2], ['handL', 1.6], ['handR', 1.6], ['thighL', 0.8], ['thighR', 0.8], ['shinL', 0.5], ['shinR', 0.5]];
const SRC_W = SRC.reduce((a, s) => a + s[1], 0);

class Wisps {
  readonly points: THREE.Points;
  private pos = new Float32Array(N_WISP * 3);
  private vel = new Float32Array(N_WISP * 3);
  private age = new Float32Array(N_WISP);
  private life = new Float32Array(N_WISP);
  private size0 = new Float32Array(N_WISP);
  private t = new Float32Array(N_WISP);
  private s = new Float32Array(N_WISP);
  private c = new Float32Array(N_WISP);
  private mat: THREE.ShaderMaterial;
  private v = new THREE.Vector3();
  constructor(private ch: Character, private root: THREE.Object3D, private k: number) {
    const g = new THREE.BufferGeometry();
    const seed = new Float32Array(N_WISP);
    for (let i = 0; i < N_WISP; i++) { seed[i] = Math.random(); this.age[i] = Math.random() * 3; this.life[i] = 0; this.t[i] = -1; }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aT', new THREE.BufferAttribute(this.t, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aS', new THREE.BufferAttribute(this.s, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aC', new THREE.BufferAttribute(this.c, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({ vertexShader: WISP_VERT, fragmentShader: WISP_FRAG, uniforms: { uScale: { value: 800 } }, transparent: true, depthWrite: false });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    const sz = new THREE.Vector2();
    this.points.onBeforeRender = (r, _s, cam) => {
      const pc = cam as THREE.PerspectiveCamera;
      if (!pc.isPerspectiveCamera) return;
      r.getDrawingBufferSize(sz);
      this.mat.uniforms.uScale.value = sz.y / (2 * Math.tan(THREE.MathUtils.degToRad(pc.fov) / 2));
    };
  }
  /** (re)spawn particle i at a bone (or at `at`, root-local), ink (glint false) or a pale glint */
  private spawn(i: number, glint: boolean, at?: THREE.Vector3, speed = 0) {
    const k = this.k, v = this.v;
    if (at) v.copy(at);
    else {
      let r = Math.random() * SRC_W, b = SRC[0][0];
      for (const [n, w] of SRC) { r -= w; if (r <= 0) { b = n; break; } }
      this.ch.bonePos(b, v);
      this.root.worldToLocal(v);
    }
    const a = Math.random() * Math.PI * 2, rr = (0.05 + Math.random() * 0.09) * k;
    this.pos[i * 3] = v.x + Math.cos(a) * rr; this.pos[i * 3 + 1] = v.y + (Math.random() - 0.5) * 0.1 * k; this.pos[i * 3 + 2] = v.z + Math.sin(a) * rr;
    const out = (glint ? 0.03 : 0.05) + speed;
    this.vel[i * 3] = Math.cos(a) * out; this.vel[i * 3 + 1] = (glint ? 0.08 : 0.04) + Math.random() * 0.06 + speed * 0.5; this.vel[i * 3 + 2] = Math.sin(a) * out;
    this.age[i] = 0;
    this.life[i] = glint ? 1.2 + Math.random() * 1.6 : 2.2 + Math.random() * 2.4;
    this.size0[i] = (glint ? 0.05 + Math.random() * 0.05 : 0.04 + Math.random() * 0.06) * k;
    this.c[i] = glint ? 1 : 0;
  }
  /** n fresh particles at a root-local point (glints or ink), flung outward */
  burst(at: THREE.Vector3, n: number, glint: boolean, speed: number) {
    let j = 0;
    for (let i = 0; i < N_WISP && j < n; i++) {
      // the oldest (by fraction of life) go first
      if (this.t[i] < 0.5) continue;
      this.spawn(i, glint, at, speed * (0.5 + Math.random())); j++;
    }
  }
  update(dt: number, time: number) {
    const P = this.pos, V = this.vel;
    for (let i = 0; i < N_WISP; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        // ink keeps leaving the body; a glint that died becomes ink again
        if (this.life[i] === 0 || Math.random() < 0.85) this.spawn(i, false);
        else { this.t[i] = -1; this.life[i] = 0.4 + Math.random(); this.age[i] = 0; continue; }
      }
      if (this.life[i] <= 0) continue;
      const u = this.age[i] / this.life[i];
      // drift: buoyant, curling, slowing
      const ph = time * 0.7 + i * 1.37;
      V[i * 3] += Math.sin(ph) * 0.05 * dt; V[i * 3 + 2] += Math.cos(ph * 0.83) * 0.05 * dt; V[i * 3 + 1] += 0.025 * dt;
      const dr = Math.exp(-0.6 * dt);
      V[i * 3] *= dr; V[i * 3 + 1] *= dr; V[i * 3 + 2] *= dr;
      P[i * 3] += V[i * 3] * dt; P[i * 3 + 1] += V[i * 3 + 1] * dt; P[i * 3 + 2] += V[i * 3 + 2] * dt;
      this.t[i] = u;
      this.s[i] = this.size0[i] * (this.c[i] > 0.5 ? 1 : 1 + 1.4 * u);
    }
    const g = this.points.geometry;
    for (const n of ['position', 'aT', 'aS', 'aC']) (g.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true;
  }
  dispose() { this.points.geometry.dispose(); this.mat.dispose(); this.points.removeFromParent(); }
}

// ------------------------------------------------------------------ eyes
/** two flat almond plates (bind space -> head-bone space), with a slight upward slant at the outer corners */
function eyePlates(cx: number, cy: number, z: number, w: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sd of [1, -1]) {
    const s = new THREE.Shape(), h = w * 0.34, lift = w * 0.12;
    s.moveTo(-w / 2, 0);
    s.quadraticCurveTo(-w * 0.05, h * 1.15, w / 2, lift);
    s.quadraticCurveTo(w * 0.05, -h * 0.85, -w / 2, 0);
    const g = new THREE.ShapeGeometry(s, 10);
    if (sd < 0) g.scale(-1, 1, 1);
    g.translate(cx * sd, cy, z);
    // mirrored copy keeps its winding facing +z
    if (sd < 0) { const ix = g.getIndex()!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, a); } }
    parts.push(g.toNonIndexed());
  }
  const pos: number[] = [];
  for (const g of parts) pos.push(...(g.getAttribute('position').array as Float32Array));
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return out;
}

// ------------------------------------------------------------------ build
export async function buildVoidKing(): Promise<VoidKing> {
  const ch = new Character(LEDGER_KING, { detail: 1, personality: '', raceParts: false, secondary: false, weapon: null });
  await ch.ready;
  const root = new THREE.Group();
  root.name = 'voidKing';
  root.add(ch.root);
  const rig = ch.rig, mesh = rig.mesh;
  const k = ch.height / 1.8;
  const uTime = { value: 0 }, uCenter = { value: new THREE.Vector3() };
  // ---- the void body
  const body = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: BODY_FRAG, uniforms: { uTime, uCenter, uPush: { value: 0 } } });
  mesh.material = body;
  mesh.castShadow = true;
  // ---- the ink halo (the same skinned body pushed out along its normals, soft and transparent)
  const haloMat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: HALO_FRAG, uniforms: { uTime, uCenter, uPush: { value: 0.028 * k }, uAlpha: { value: 0.75 } },
    transparent: true, depthWrite: false,
  });
  const halo = new THREE.SkinnedMesh(mesh.geometry, haloMat);
  halo.bind(rig.skel, mesh.bindMatrix);
  halo.frustumCulled = false; halo.renderOrder = 1; halo.castShadow = false;
  (mesh.parent ?? rig.root).add(halo);
  // ---- eyes: measured on the head in bind space, plates hung on the head bone
  const head = ch.bones.head;
  const geo = mesh.geometry, P = geo.getAttribute('position'), SI = geo.getAttribute('skinIndex'), SW = geo.getAttribute('skinWeight');
  const hb = rig.boneIdx('head');
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < P.count; i++) if (SI.getX(i) === hb && SW.getX(i) > 0.8) { y0 = Math.min(y0, P.getY(i)); y1 = Math.max(y1, P.getY(i)); }
  const ey = y0 + (y1 - y0) * 0.5;
  let hw = 0, zf = -Infinity;
  for (let i = 0; i < P.count; i++) {
    if (SI.getX(i) !== hb || SW.getX(i) < 0.8 || Math.abs(P.getY(i) - ey) > (y1 - y0) * 0.06) continue;
    hw = Math.max(hw, Math.abs(P.getX(i)));
    if (Math.abs(P.getX(i)) > hw * 0.2) zf = Math.max(zf, P.getZ(i));
  }
  if (!isFinite(zf)) zf = 0.1;
  const rh = rig.dims.rest.head;
  const eg = eyePlates(hw * 0.44, ey - rh[1], zf - rh[2] + 0.006, hw * 0.62);
  eg.translate(-rh[0], 0, 0);
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.86, 0.91, 0.97).multiplyScalar(3.2), side: THREE.DoubleSide });
  const eyes = new THREE.Mesh(eg, eyeMat);
  eyes.name = 'voidKingEyes';
  const eyeC = new THREE.Vector3(0, ey - rh[1], zf - rh[2] + 0.01);
  eyes.position.copy(eyeC); eg.translate(-eyeC.x, -eyeC.y, -eyeC.z);
  head.add(eyes);
  // ---- wisps
  const wisps = new Wisps(ch, root, k * ch.root.scale.x);
  root.add(wisps.points);
  for (const o of [root, mesh, halo, eyes, wisps.points]) { o.userData.noStyle = true; o.userData.noInk = true; }

  let clip = 'idle', time = 0, blinkT = 2 + Math.random() * 3, blink = 0, writeT = 0, fired = false, clipT = 0;
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Vector3();
  const play = (c: string, o: { speed?: number } = {}) => {
    const a = ANIM[c];
    if (!a) return;
    clip = c; clipT = 0; fired = false;
    ch.play(a, { speed: o.speed, loop: c === 'idle' || c === 'write' });
  };
  play('idle');
  // settle the seated pose before anyone sees it
  for (let i = 0; i < 40; i++) ch.update(1 / 30, { velocity: _v.set(0, 0, 0) });
  const zero = new THREE.Vector3();
  const self: VoidKing = {
    root, char: ch, head,
    part(name: string) { return ch.bones[name] ?? null; },
    get clip() { return clip; },
    set clip(_c2: string) { /* read-only */ },
    play,
    update(dt) {
      time += dt; clipT += dt;
      uTime.value = time;
      ch.update(dt, { velocity: zero });
      if (ONE_SHOT.has(clip) && ch.anim !== ANIM[clip]) play('idle');
      // the window's centre (view space) follows the chest
      ch.bonePos('chest', _c);
      // eyes: blink, narrow while looking down
      blinkT -= dt;
      if (blinkT < 0) { blink = 0.14; blinkT = 2.5 + Math.random() * 4.5; }
      blink = Math.max(0, blink - dt);
      const narrow = clip === 'gaze_down' ? 0.6 : clip === 'rewind' ? 1.2 : 1;
      eyes.scale.y = (blink > 0 ? 0.08 : 1) * narrow;
      // writing leaves pale glints at the fingertips; the tear and the rewind throw ink and light
      if (clip === 'write') {
        writeT -= dt;
        if (writeT < 0) { writeT = 0.18 + Math.random() * 0.2; ch.bonePos('handR', _w); root.worldToLocal(_w); wisps.burst(_w, 1, true, 0.02); }
      } else if (clip === 'tear_page' && !fired && clipT > 1.0) {
        fired = true;
        ch.bonePos('handL', _v); ch.bonePos('handR', _w); _w.add(_v).multiplyScalar(0.5); root.worldToLocal(_w);
        wisps.burst(_w, 26, false, 0.25); wisps.burst(_w, 10, true, 0.3);
      } else if (clip === 'rewind' && !fired && clipT > 1.6) {
        fired = true;
        ch.bonePos('handR', _w); root.worldToLocal(_w);
        wisps.burst(_w, 24, true, 0.35); wisps.burst(_w, 16, false, 0.2);
      }
      wisps.update(dt, time);
    },
    eyes(out = new THREE.Vector3()) { return eyes.getWorldPosition(out); },
    seat(y: number) {
      root.updateMatrixWorld(true);
      ch.bonePos('hips', _v);
      root.position.y += y + 0.09 * k * ch.root.scale.x - _v.y;
    },
    dispose() {
      wisps.dispose();
      halo.removeFromParent(); haloMat.dispose(); body.dispose();
      eyes.removeFromParent(); eg.dispose(); eyeMat.dispose();
      ch.dispose(); root.removeFromParent();
    },
  };
  // the chest centre for the shaders is set per draw (view space of whichever camera draws it)
  mesh.onBeforeRender = (_r, _s, cam) => { uCenter.value.copy(_c).applyMatrix4(cam.matrixWorldInverse); };
  return self;
}
