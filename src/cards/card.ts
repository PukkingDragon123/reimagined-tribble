// CARD OBJECT: one real 3D card. A bevelled slab of the type's material with the picture window cut through it,
// type fittings (bound steel edges, brass corners, bandage wraps and knuckle studs, rope, pearls, a wax seal...),
// a name plate lettered in Alagard, an amber cost gem in a brass bezel, a cast brass type crest, stamped stats,
// and the readable back. The window shows the live diorama (art.ts); during the play transition it turns into a
// portal onto the finished world frame (overlay PORTAL_LAYER).
//   const c = cardMesh('cutlass_flurry');  scene.add(c.root);  c.update(dt);  c.dispose();
//   c.root: place / orient (card space 1 x 1.4; scale = width)   c.tilt: springs (hand)   c.face: the content
import * as THREE from 'three';
import { SKILLS } from '../data/skills';
import type { SkillDef, SkillType } from '../data/types';
import { glyphShapes } from '../ui/models';
import { stylize as houseStyle } from '../gfx/style';
import { STYLE, typeKit, commonMats, tex, clawMaps, jewel } from './assets';
import * as Geo from './geometry';
import { nameDecal, costDecal, statDecal, backTexture, fontsReady, countCanvas, type Decal } from './text';
import { acquireArt, TILE_W, TILE_H, type ArtHandle } from './art';
import { PORTAL_LAYER, overlay } from './overlay';
import type { CardMeshOpts } from './types';

// ------------------------------------------------------------------------------------------------ shaders
const ART_VS = /* glsl */`
varying vec2 vUv, vP; varying vec3 vWP, vWN;
void main(){
  vUv = uv; vP = position.xy;
  vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; vWN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const ART_FS = /* glsl */`
uniform sampler2D tArt, tClaw; uniform vec4 uTile, uClaw; uniform vec2 uTexel, uWin; uniform vec3 uFallA, uFallB, uKey, uFlash;
uniform float uHas, uDim, uCd, uHover, uPortal, uR, uGlint;
varying vec2 vUv, vP; varying vec3 vWP, vWN;
float sdRB(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main(){
  vec2 uv = clamp(vUv, uTexel, 1.0 - uTexel);
  vec3 art = texture2D(tArt, uTile.xy + uv * uTile.zw).rgb;
  vec3 fall = mix(uFallB, uFallA, smoothstep(0.0, 1.0, vUv.y)) * (0.7 + 0.3 * vUv.y);
  vec3 c = mix(fall, art, uHas);
  vec2 p = (vUv - 0.5) * uWin;
  float d = -sdRB(p, uWin * 0.5, uR);
  float sh = -sdRB(p - vec2(0.013, -0.018), uWin * 0.5, uR);
  c *= (0.55 + 0.45 * smoothstep(0.0, 0.07, d)) * mix(0.5, 1.0, smoothstep(-0.004, 0.014, sh));
  if (uClaw.z > 0.0) {
    vec2 cu = (vP - uClaw.xy) / uClaw.zw;
    if (cu.x > 0.0 && cu.x < 1.0 && cu.y > 0.0 && cu.y < 1.0) { vec4 k = texture2D(tClaw, cu); c = mix(c, k.rgb * vec3(1.3, 1.18, 1.06), k.a); }
  }
  c *= 1.0 + uHover * 0.12;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vec3(l) * vec3(0.92, 0.94, 1.0), uDim * 0.85) * (1.0 - 0.45 * uDim);
  if (uCd > 0.0) {
    float a = fract(atan(p.x, p.y) / 6.2831853 + 1.0);
    float dark = step(1.0 - uCd, a);
    c = mix(c, vec3(l) * 0.26, dark * 0.84);
    float e = abs(a - (1.0 - uCd)); e = min(e, 1.0 - e);
    c += vec3(1.0, 0.82, 0.5) * smoothstep(0.01, 0.0, e) * 1.2;
  }
  vec3 N = normalize(vWN), V = normalize(cameraPosition - vWP), H = normalize(normalize(uKey) + V);
  c += vec3(1.0, 0.96, 0.88) * (pow(max(dot(N, H), 0.0), 120.0) * 1.4 + pow(1.0 - max(dot(N, V), 0.0), 5.0) * 0.1) * uGlint * (1.0 - uDim * 0.6);
  c += uFlash;
  float A = 1.0 - uPortal;
  gl_FragColor = vec4(c * A, A);
}`;
const PORTAL_FS = /* glsl */`
uniform sampler2D tScreen; uniform vec2 uRes, uC, uW; uniform float uZoom, uK;
void main(){
  vec2 s = gl_FragCoord.xy / uRes;
  vec2 c = mix(uC, uW, uK);
  vec2 uv = c + (s - uW) / uZoom;
  gl_FragColor = vec4(texture2D(tScreen, clamp(uv, vec2(0.0), vec2(1.0))).rgb, 1.0);
}`;

const GEM_BASE = new THREE.Color(0xd04a06), GEM_DULL = new THREE.Color(0x4a4440), GEM_GLOW = new THREE.Color(1, 0.42, 0.05);
const BLACK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); BLACK.needsUpdate = true;
const FALL: Record<SkillType, [number, number]> = { sword: [0x6a8ab0, 0x1a2230], gun: [0xb08058, 0x241a14], fist: [0x8aa0b8, 0x2a2018], animal: [0x8a9a6a, 0x1e2416], ship: [0x5a6670, 0x14181c], fire: [0xb05a2a, 0x1a0c08], water: [0x4a9aaa, 0x0c2a30], support: [0xc0a070, 0x2a2014] };

// drop shadow (soft rounded rect)
let _shadowTex: THREE.Texture | null = null;
function shadowTex() {
  if (_shadowTex) return _shadowTex;
  const c = document.createElement('canvas'); c.width = 160; c.height = 208; const g = c.getContext('2d')!;
  g.filter = 'blur(14px)'; g.fillStyle = '#000'; g.beginPath(); (g as CanvasRenderingContext2D & { roundRect: (...a: number[]) => void }).roundRect(30, 30, 100, 148, 12); g.fill();
  _shadowTex = new THREE.CanvasTexture(c); return _shadowTex;
}

type Std = THREE.MeshStandardMaterial;
const _ray = new THREE.Ray(), _inv = new THREE.Matrix4(), _p = new THREE.Vector3();

export class Card {
  readonly id: string; readonly def: SkillDef; readonly type: SkillType;
  /** place / orient this (card space: 1 x 1.4, +z the face); scale it to the card's width */
  readonly root = new THREE.Group();
  /** hover tilt / shake / flips (the hand drives it) */
  readonly tilt = new THREE.Group();
  /** the card's content */
  readonly face = new THREE.Group();
  /** soft drop shadow; add it to the scene behind the card yourself (the hand does) */
  readonly shadow: THREE.Mesh;
  readonly art: THREE.Mesh; readonly artU: Record<string, THREE.IUniform>;
  readonly portal: THREE.Mesh; readonly portalU: Record<string, THREE.IUniform>;
  live: ArtHandle | null = null;
  /** 0..1 states (the hand eases them) */
  dim = 0; hover = 0; flash = 0;
  /** cooldown: remaining fraction and seconds */
  cd = 0; cdLeft = 0;
  private mats: { m: Std; c: THREE.Color; e: number }[] = [];
  private own: { dispose(): void }[] = [];
  private gem: THREE.Mesh; private gemMat: THREE.MeshPhysicalMaterial;
  private costMesh: THREE.Mesh; private costMat: Std; private costN = -1; private costOK = true;
  private count = countCanvas(); private countMesh: THREE.Mesh; private countN = -1;
  private ember: Std | null = null; private t = Math.random() * 10; private gemK = 1;
  private disposed = false;

  constructor(id: string, o: CardMeshOpts = {}) {
    const def = SKILLS[id]; if (!def) throw new Error('[cards] unknown skill ' + id);
    this.id = id; this.def = def; this.type = def.type;
    this.root.name = 'card:' + id; this.root.add(this.tilt); this.tilt.add(this.face);
    if (o.size) this.root.scale.setScalar(o.size);
    const C = commonMats();
    // the picture
    const [fa, fb] = FALL[this.type];
    this.artU = {
      tArt: { value: BLACK }, tClaw: { value: BLACK }, uTile: { value: new THREE.Vector4(0, 0, 1, 1) }, uClaw: { value: new THREE.Vector4(0, 0, 0, 0) },
      uTexel: { value: new THREE.Vector2(0.5 / TILE_W, 0.5 / TILE_H) }, uWin: { value: new THREE.Vector2(Geo.WIN_W, Geo.WIN_H) }, uR: { value: Geo.WIN.r },
      uFallA: { value: new THREE.Color(fa) }, uFallB: { value: new THREE.Color(fb) }, uKey: { value: overlay.lights.key.position.clone().normalize() }, uFlash: { value: new THREE.Color(0, 0, 0) },
      uHas: { value: 0 }, uDim: { value: 0 }, uCd: { value: 0 }, uHover: { value: 0 }, uPortal: { value: 0 }, uGlint: { value: 0 },
    };
    const artMat = new THREE.ShaderMaterial({ uniforms: this.artU, vertexShader: ART_VS, fragmentShader: ART_FS, transparent: true, depthWrite: true,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    this.art = new THREE.Mesh(Geo.artGeo(), artMat); this.art.renderOrder = 1; this.face.add(this.art); this.own.push(artMat);
    this.portalU = { tScreen: { value: BLACK }, uRes: { value: overlay.screenRes }, uC: { value: new THREE.Vector2(0.5, 0.5) }, uW: { value: new THREE.Vector2(0.5, 0.5) }, uZoom: { value: 1 }, uK: { value: 0 } };
    const portalMat = new THREE.ShaderMaterial({ uniforms: this.portalU, vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: PORTAL_FS, depthTest: false, depthWrite: false });
    this.portal = new THREE.Mesh(Geo.artGeo(), portalMat); this.portal.layers.set(PORTAL_LAYER); this.portal.visible = false; this.face.add(this.portal); this.own.push(portalMat);
    // the body and the type's fittings
    this.build();
    // the cost: a forged brass plate nailed over the top-left corner, an amber lozenge set in it (lit = affordable),
    // the number stamped beside it (no round coins or badges: owner rule)
    const PX = -0.365, PY = 0.6, PS = 0.3, PZ = Geo.FRONT + 0.004;
    const plate = new THREE.Group(); plate.position.set(PX, PY, PZ); plate.rotation.z = -0.05; this.face.add(plate);
    const pm = this.mesh(Geo.plateGeo(), this.dimmable(C.brass), 0, 0, 0.11 * PS, PS); plate.add(pm);
    const top = 0.11 * PS; // the plate face
    for (const [x, y] of [[-0.4, 0.25], [0.4, 0.25], [-0.4, -0.25], [0.4, -0.25]]) { const n = this.mesh(Geo.nailGeo(), this.dimmable(C.bronze), x * PS, y * PS, top, 0.022); n.rotation.z = x * y * 2; plate.add(n); }
    this.gemMat = jewel(C.gem.clone()); this.own.push(this.gemMat);
    this.gem = this.mesh(Geo.lozengeGeo(), this.gemMat, -0.22 * PS, 0, top + 0.004, 0.058); plate.add(this.gem);
    this.costMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0, alphaTest: 0.5, alphaToCoverage: true, transparent: false }); this.own.push(this.costMat);
    this.costMesh = this.mesh(Geo.planeGeo(), this.costMat, 0.12 * PS, -0.005, top + 0.003, 1); plate.add(this.costMesh);
    this.costMesh.scale.set(0.15, 0.15 * 144 / 176, 1); this.costMesh.visible = false;
    // the type token: a small carved heater shield (brass) with the type's enamel field and the glyph cast on it
    const tok = new THREE.Group(); tok.position.set(Geo.CREST.x, Geo.CREST.y - 0.005, PZ); tok.rotation.z = 0.06; this.face.add(tok);
    const TS = 0.2;
    tok.add(this.mesh(Geo.shieldGeo(), this.dimmable(C.brass), 0, 0, 0.12 * TS, TS));
    const enamel = this.dimmable(C.enamel); enamel.color.set(STYLE[this.type].enamel); this.mats[this.mats.length - 1].c.copy(enamel.color);
    tok.add(this.mesh(Geo.shieldGeo(true), enamel, 0, 0, 0.12 * TS + 0.002, TS));
    glyphShapes(STYLE[this.type].glyph).then((shapes) => {
      if (this.disposed || !shapes.length) return;
      const g = new THREE.ExtrudeGeometry(shapes, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.014, bevelSegments: 2, curveSegments: 6 }); g.computeVertexNormals();
      this.own.push(g);
      tok.add(this.mesh(g, this.dimmable(C.brass), 0, 0.012, 0.12 * TS + 0.006, 0.085));
    });
    // the cooldown count over the picture
    const cm = new THREE.MeshBasicMaterial({ map: this.count.tex, transparent: true, depthWrite: false, toneMapped: false }); this.own.push(cm, this.count.tex);
    this.countMesh = this.mesh(Geo.planeGeo(), cm, Geo.WIN_CX, Geo.WIN_CY, Geo.FRONT - 0.004, 1); this.countMesh.scale.set(0.34, 0.255, 1); this.countMesh.visible = false; this.countMesh.renderOrder = 3;
    // lettering
    fontsReady().then(() => { if (!this.disposed) this.letter(); });
    if (o.back !== false) this.makeBack();
    // drop shadow
    const sm = new THREE.MeshBasicMaterial({ map: shadowTex(), color: 0x000000, transparent: true, depthWrite: false, opacity: 0.5 }); this.own.push(sm);
    this.shadow = new THREE.Mesh(Geo.planeGeo(), sm); this.shadow.scale.set(1.6, 2.08, 1); this.shadow.renderOrder = -1;
    // live art
    if (o.live !== false) this.attachArt();
  }

  // ---------------------------------------------------------------------------------------------- building
  /** a per-card copy of a material that dims with the card (clone = false: take ownership of a new one) */
  private dimmable<T extends Std>(m: T, clone = true): T { const c = clone ? (m.clone() as T) : m; this.mats.push({ m: c, c: c.color.clone(), e: c.emissiveIntensity }); this.own.push(c); return c; }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0, s = 1) {
    const me = new THREE.Mesh(g, m); me.position.set(x, y, z); me.scale.setScalar(s); this.face.add(me);
    houseStyle(me); // the game's look (gfx/style): toon terminator, colour lift, rim, matte floor
    return me;
  }
  private build() {
    const k = typeKit(this.type);
    const body = this.dimmable(k.body), trim = this.dimmable(k.trim), plaque = this.dimmable(k.plaque), detail = this.dimmable(k.detail);
    const extra = k.extra ? this.dimmable(k.extra) : null;
    if (this.type === 'fire') this.ember = body;
    this.mesh(Geo.bodyGeo(), body);
    const B = Geo.CARD, cornersLow: [number, number][] = [[1, -1], [-1, -1]];
    const rivets = (pts: [number, number][], s: number, z = Geo.FRONT + 0.006, g: THREE.BufferGeometry = Geo.domeGeo()) => this.mesh(Geo.scatter(`r${this.type}${s}`, g, pts.map(([x, y]) => [x, y, z, s] as [number, number, number, number])), detail);
    switch (this.type) {
      case 'sword': {
        this.mesh(Geo.edgeBandGeo(0.034), trim); this.mesh(Geo.rimGeo(0.028, 0.008, 0.006), trim); this.mesh(Geo.capsGeo(0.2), trim);
        rivets(cornersLow.flatMap(([sx, sy]) => [[sx * 0.405, sy * 0.6], [sx * 0.33, sy * 0.66], [sx * 0.455, sy * 0.52]] as [number, number][]), 0.017, Geo.FRONT + 0.007);
        break;
      }
      case 'gun': {
        this.mesh(Geo.rimGeo(0.026, 0.008, 0.006), trim); this.mesh(Geo.capsGeo(0.17), trim);
        rivets(cornersLow.flatMap(([sx, sy]) => [[sx * 0.43, sy * 0.63]] as [number, number][]), 0.02, Geo.FRONT + 0.007);
        break;
      }
      case 'fist': {
        this.mesh(Geo.rimGeo(0.024, 0.006, 0.005), trim);
        if (extra) {
          // hand wraps round both long edges (slightly skewed turns, clear of the picture)
          const turns: [number, number, number, number][] = [[0.1, 0.34, 0.085, 1], [0.05, 0.25, 0.06, 1], [-0.08, -0.05, 0.08, 1], [-0.12, 0.38, 0.075, -1], [0.07, 0.07, 0.085, -1], [-0.05, -0.02, 0.06, -1]];
          turns.forEach(([a, d, w, sd], i) => this.mesh(Geo.bandGeo('fw' + i, a, d, w, 0.006, sd * 0.404), extra));
        }
        rivets([[-0.18, 0.645], [-0.06, 0.648], [0.06, 0.648], [0.18, 0.645]], 0.042, Geo.FRONT + 0.003, Geo.nailGeo());
        break;
      }
      case 'animal': {
        this.mesh(Geo.rimGeo(0.026, 0.006, 0.006), trim);
        const claw = clawMaps();
        // the rakes cut the picture's lower right corner and carry on over the frame
        const CX = 0.06, CY = -0.36, CW = 0.46, CH = 0.5;
        this.artU.tClaw.value = claw.map; this.artU.uClaw.value.set(CX, CY, CW, CH);
        if (extra) {
          const x0 = Geo.WIN.x1 + Geo.CARD.BS, x1 = CX + CW, g = new THREE.PlaneGeometry(x1 - x0, CH); g.translate((x0 + x1) / 2, CY + CH / 2, 0);
          const p = g.getAttribute('position'), uv = g.getAttribute('uv');
          for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - CX) / CW, (p.getY(i) - CY) / CH);
          this.own.push(g); this.mesh(g, extra, 0, 0, Geo.FRONT + 0.0015);
        }
        const fang = Geo.fangGeo();
        for (const sx of [-1, 1]) { const f = this.mesh(fang, detail, sx * 0.47, -0.46, Geo.FRONT + 0.02, 0.15); f.rotation.set(0, 0, sx * 0.35); f.scale.x *= -sx; }
        break;
      }
      case 'ship': {
        if (extra) {
          this.mesh(Geo.ropeGeo('win', Geo.WIN_CX, Geo.WIN_CY, Geo.WIN_W + 0.05, Geo.WIN_H + 0.05, Geo.WIN.r + 0.025, 0.02, Geo.FRONT + 0.008), extra);
          this.mesh(Geo.ropeGeo('edge', 0, 0, B.W - 0.035, B.H - 0.035, B.R - 0.018, 0.019, Geo.FRONT + 0.006), extra);
        }
        rivets([[-0.45, -0.65], [0.45, -0.65], [-0.45, 0.05], [0.45, 0.05], [0, -0.66]], 0.022, Geo.FRONT + 0.002, Geo.nailGeo());
        break;
      }
      case 'fire': {
        this.mesh(Geo.edgeBandGeo(0.03), trim); this.mesh(Geo.rimGeo(0.026, 0.008, 0.006), trim);
        rivets([[-0.47, -0.2], [0.47, -0.2], [-0.47, 0.2], [0.47, 0.2], [-0.47, -0.62], [0.47, -0.62], [-0.2, -0.67], [0.2, -0.67]], 0.015, Geo.FRONT + 0.005);
        break;
      }
      case 'water': {
        this.mesh(Geo.edgeBandGeo(0.02), trim); this.mesh(Geo.rimGeo(0.02, 0.006, 0.005), trim);
        const pearls: [number, number, number, number][] = [[-0.44, -0.64, Geo.FRONT + 0.022, 0.032], [0.44, -0.64, Geo.FRONT + 0.022, 0.032], [0, 0.668, Geo.FRONT + 0.02, 0.028], [-0.468, 0.1, Geo.FRONT + 0.018, 0.022], [0.468, 0.1, Geo.FRONT + 0.018, 0.022]];
        this.mesh(Geo.scatter('pearls', Geo.pearlGeo(), pearls), detail);
        this.mesh(Geo.scatter('cups', Geo.cupGeo(), pearls), trim);
        break;
      }
      case 'support': {
        this.mesh(Geo.rimGeo(0.014, 0.003, 0.004), trim);
        this.mesh(Geo.ringGeo('gilt', 0, 0, B.W - 0.07, B.H - 0.07, B.R - 0.03, 0.008, 0.002, 0.002), trim);
        if (extra) this.mesh(Geo.ribbonGeo(), extra, 0, -0.56, Geo.FRONT + 0.002);
        const seal = this.mesh(Geo.sealGeo(), detail, 0, -0.565, Geo.FRONT + 0.004, 0.088);
        seal.rotation.z = 0.4;
        glyphShapes(STYLE.support.glyph).then((shapes) => {
          if (this.disposed || !shapes.length) return;
          const g = new THREE.ExtrudeGeometry(shapes, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 2, curveSegments: 6 }); g.computeVertexNormals(); this.own.push(g);
          this.mesh(g, detail, 0, -0.565, Geo.FRONT + 0.004 + 0.34 * 0.088, 0.1);
        });
        break;
      }
    }
    // the name plate
    this.mesh(Geo.plaqueGeo(), plaque);
  }

  private letter() {
    const st = STYLE[this.type];
    // name
    const nd = nameDecal(this.def); this.own.push(nd.map, nd.normalMap);
    const nm = new THREE.MeshStandardMaterial({ map: nd.map, normalMap: nd.normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: st.text.rough ?? 0.6, metalness: st.text.metal ?? 0, alphaTest: 0.5, alphaToCoverage: true });
    if (st.text.glow) { nm.emissive = new THREE.Color(0xff7a28); nm.emissiveMap = nd.map; nm.emissiveIntensity = st.text.glow; }
    this.dimmable(nm, false);
    const w = Geo.PLAQUE.w - 0.1;
    const n = this.mesh(Geo.planeGeo(), nm, Geo.PLAQUE.cx, Geo.PLAQUE.cy - 0.002, Geo.PLAQUE_TOP + 0.0008, 1);
    n.scale.set(w, w / nd.aspect, 1);
    // stats under the plate
    const stat = async (text: string, icon: string, x: number) => {
      const d = await statDecal(text, st.stat, icon); if (this.disposed) return; this.own.push(d.map, d.normalMap);
      const m = this.dimmable(new THREE.MeshStandardMaterial({ map: d.map, normalMap: d.normalMap, roughness: 0.7, alphaTest: 0.5, alphaToCoverage: true, emissive: st.text.glow ? new THREE.Color(0xff7a28) : new THREE.Color(0), emissiveMap: st.text.glow ? d.map : null, emissiveIntensity: st.text.glow ? 1.6 : 0 }), false);
      const me = this.mesh(Geo.planeGeo(), m, x, -0.598, Geo.FRONT + 0.0012, 1); me.scale.set(0.26, 0.26 * 64 / 224, 1);
    };
    stat(String(this.def.power), 'power', -0.2);
    stat(this.def.cooldown + 's', 'hourglass', 0.2);
    this.setCost(this.def.energy, true);
  }

  private async makeBack() {
    const k = typeKit(this.type);
    const m = this.dimmable(new THREE.MeshStandardMaterial({ map: tex('ui/pbr/paper/diff.jpg', true), normalMap: tex('ui/pbr/paper/nor.jpg', false), normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.95 }), false);
    this.mesh(Geo.backGeo(), m);
    void k;
    const t = await backTexture(this.def); if (this.disposed) { t.dispose(); return; }
    m.map = t; m.needsUpdate = true; this.own.push(t);
  }

  private attachArt() {
    const h = acquireArt(this.id); if (!h) return;
    this.live = h; this.artU.tArt.value = h.texture; this.artU.uTile.value = h.rect;
  }

  // ---------------------------------------------------------------------------------------------- state
  /** energy cost on the gem; affordable = lit amber, else dull and the number red */
  setCost(n: number, ok: boolean) {
    if (n === this.costN && ok === this.costOK && this.costMesh.visible) return;
    this.costN = n; this.costOK = ok;
    const d: Decal = costDecal(n, ok ? '#fff6e0' : '#ff8a70');
    const old = [this.costMat.map, this.costMat.normalMap];
    this.costMat.map = d.map; this.costMat.normalMap = d.normalMap; this.costMat.needsUpdate = true; this.costMesh.visible = true;
    for (const t of old) t?.dispose();
  }
  /** cooldown: remaining fraction (0 = ready) and seconds left */
  setCooldown(frac: number, left: number) { this.cd = frac; this.cdLeft = left; }

  /** world-space hit test against the card face; returns the distance along the ray or -1 */
  hit(ray: THREE.Ray): number {
    this.face.updateWorldMatrix(true, false);
    _inv.copy(this.face.matrixWorld).invert(); _ray.copy(ray).applyMatrix4(_inv);
    const dz = _ray.direction.z; if (Math.abs(dz) < 1e-6) return -1;
    const t = -_ray.origin.z / dz; if (t < 0) return -1;
    _ray.at(t, _p);
    if (Math.abs(_p.x) > 0.5 || Math.abs(_p.y) > 0.7) return -1;
    return t;
  }

  /** advance the looks (real seconds) */
  update(dt: number) {
    this.t += dt;
    const U = this.artU, dim = this.dim;
    U.uDim.value = dim; U.uHover.value = this.hover; U.uCd.value = this.cd;
    if (this.live) U.uHas.value = Math.min(1, U.uHas.value + (this.live.ready ? dt * 3 : 0));
    // denied press: a red flush over the picture and the gem
    this.flash = Math.max(0, this.flash - dt * 3.5);
    (U.uFlash.value as THREE.Color).setRGB(this.flash * 0.5, this.flash * 0.04, 0);
    for (const e of this.mats) { e.m.color.copy(e.c).multiplyScalar(1 - 0.42 * dim); }
    if (this.ember) this.ember.emissiveIntensity = (2.0 + 0.8 * Math.sin(this.t * 2.3) * Math.sin(this.t * 3.7 + 1) + 0.35 * Math.sin(this.t * 13.1)) * (1 - 0.6 * dim);
    // the gem: a slow inner glow when affordable, dull when not
    const ok = this.costOK && dim < 0.5, G = this.gemMat;
    this.gemK += ((ok ? 1 : 0) - this.gemK) * Math.min(1, dt * 8);
    G.emissiveIntensity = 0.06 + this.gemK * (0.85 + 0.25 * Math.sin(this.t * 2.2)) + this.flash * 1.2;
    G.color.copy(GEM_DULL).lerp(GEM_BASE, this.gemK);
    if (this.flash > 0) G.emissive.setRGB(1, 0.12 + (1 - this.flash) * 0.3, 0.04); else G.emissive.copy(GEM_GLOW);
    // cooldown count
    const n = this.cd > 0 ? Math.ceil(this.cdLeft) : 0;
    if (n !== this.countN) { this.countN = n; this.countMesh.visible = n > 0; if (n > 0) this.count.draw(n); }
  }

  dispose() {
    if (this.disposed) return; this.disposed = true;
    this.live?.release(); this.live = null;
    for (const d of this.own) d.dispose();
    this.costMat.map?.dispose(); this.costMat.normalMap?.dispose();
    this.root.removeFromParent(); this.shadow.removeFromParent();
  }
}

/** a 3D card for a skill (live art on by default) */
export function cardMesh(skillId: string, opts: CardMeshOpts = {}): Card { return new Card(skillId, opts); }
