// Signing the ledger (New Voyage): a great ledger lies open on an ancient stump at the foot of the Ledgerstone,
// two candles guttering beside it, a black quill standing in a glass inkwell. The left page lists the captains who
// signed before you (struck through, torn, "paid"); on the right page your name is written letter by letter as you
// type, the quill's nib riding the line. Pad: a brass letter rail (d-pad + A, B erase, Y a random name, Start sign).
//
//   const s = new LedgerSigning();  scene.add(s.group);  s.group.position.set(...)
//   const name = await s.run();   // string, or null if backed out;  per frame: s.update(dt)
import * as THREE from 'three';
import { model } from '../../gfx/models';
import { audio } from '../../core/audio';
import { input } from '../../core/input';
import { ui, h, FocusNav, glyph, button, setLabel, panel } from '../../ui';
import { paperCanvas, inkText, inkRule } from './paper';
import { forestTex } from './forest';
import { Rng } from '../../core/util';

const NAMES = ['Wren Calloway', 'Bess Coldharbour', 'Tobin Quay', 'Ada Fenwick', 'Jory Saltmarsh', 'Nell Gannet', 'Ira Blackwake',
  'Corin Drift', 'Maud Kittering', 'Silas Hobb', 'Petra Lowtide', 'Fen Marrish', 'Odo Pennywhistle', 'Tamsin Reef', 'Hollis Crane', 'Juno Brack'];
/** captains who came before (struck out on the left page) */
const PAST = [['Abel Teague', 'paid in full'], ['Morwenna Shoal', 'torn'], ['"Cookie" Brann', 'paid, mostly'], ['Ezra Lume', 'torn, twice'], ['Hester Quill', 'paid'], ['the Nameless', 'unpaid']];
const MAX = 16;
const W = 900, H = 1240; // page canvas px

// ------------------------------------------------------------------------------------------------ geometry
/** the curved top of an open page block: rises out of the gutter, crests, slopes to the fore edge */
function pageTop(w: number, d: number, t: number, side: 1 | -1, seg = 28) {
  const g = new THREE.PlaneGeometry(w, d, seg, 2); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) / w + 0.5); // 0 at -x .. 1 at +x
    const fromSpine = side > 0 ? u : 1 - u;
    const y = t * (0.3 + 0.7 * Math.sin(Math.min(1, fromSpine * 2.4) * Math.PI / 2)) * (1 - 0.3 * fromSpine) + (1 - fromSpine) * (1 - fromSpine) * 0.004;
    p.setY(i, y);
    uv.setX(i, u);
  }
  g.computeVertexNormals();
  g.translate(side * w / 2, 0, 0);
  return g;
}
/** the stacked page edges along the fore edge + head + tail of one block */
function pageEdges(w: number, d: number, t: number, side: 1 | -1, seg = 28) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const top = (fromSpine: number) => t * (0.3 + 0.7 * Math.sin(Math.min(1, fromSpine * 2.4) * Math.PI / 2)) * (1 - 0.3 * fromSpine) + (1 - fromSpine) * (1 - fromSpine) * 0.004;
  const strip = (pts: [number, number, number][], tops: number[]) => {
    const b = pos.length / 3;
    pts.forEach(([x, , z], i) => { pos.push(x, 0, z, x, tops[i], z); uv.push(i / (pts.length - 1), 0, i / (pts.length - 1), 1); });
    for (let i = 0; i < pts.length - 1; i++) { const a = b + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  };
  // head (z = -d/2) and tail (z = +d/2) run from the spine to the fore edge; the fore edge runs across
  for (const z of [-d / 2, d / 2]) {
    const pts: [number, number, number][] = [], tops: number[] = [];
    for (let i = 0; i <= seg; i++) { const f = i / seg; pts.push([side * f * w, 0, z]); tops.push(top(f)); }
    if (z > 0) { pts.reverse(); tops.reverse(); }
    if (side < 0) { pts.reverse(); tops.reverse(); }
    strip(pts, tops);
  }
  const fp: [number, number, number][] = [], ft: number[] = [];
  for (let i = 0; i <= 2; i++) { fp.push([side * w, 0, (side > 0 ? -1 : 1) * (d / 2 - (i / 2) * d)]); ft.push(top(1)); }
  strip(fp, ft);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** a leather board: rounded rectangle, bevelled */
function board(w: number, d: number, th: number) {
  const s = new THREE.Shape(), r = 0.014;
  s.moveTo(-w / 2 + r, -d / 2); s.lineTo(w / 2 - r, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r); s.lineTo(w / 2, d / 2 - r);
  s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2); s.lineTo(-w / 2 + r, d / 2); s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r); s.lineTo(-w / 2, -d / 2 + r);
  s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: true, bevelThickness: 0.0025, bevelSize: 0.003, bevelSegments: 2, curveSegments: 5 });
  g.rotateX(-Math.PI / 2);
  return g;
}
/** procedural page-edge texture: thousands of leaves, foxed toward the outside */
function edgeTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = '#cdb98e'; g.fillRect(0, 0, 512, 64);
  const R = new Rng(11);
  for (let y = 0; y < 64; y++) { g.fillStyle = `rgba(${90 + R.int(0, 40)}, ${70 + R.int(0, 30)}, ${40 + R.int(0, 20)}, ${(0.08 + R.next() * 0.25).toFixed(2)})`; g.fillRect(0, y, 512, 1); }
  const gr = g.createLinearGradient(0, 0, 512, 0); gr.addColorStop(0, 'rgba(80,50,20,.35)'); gr.addColorStop(0.12, 'rgba(80,50,20,0)'); gr.addColorStop(0.88, 'rgba(80,50,20,0)'); gr.addColorStop(1, 'rgba(80,50,20,.35)');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------------------------------------ quill + inkwell
function featherTexture() {
  const Wd = 256, Hd = 1024; const c = document.createElement('canvas'); c.width = Wd; c.height = Hd; const g = c.getContext('2d')!;
  const R = new Rng(5);
  const half = (v: number) => { // vane half-width (px) at v (0 = quill end .. 1 = tip)
    if (v < 0.2) return 0; const k = (v - 0.2) / 0.8; return Wd * 0.47 * Math.sin(Math.min(1, k * 1.6) * Math.PI / 2) * (1 - Math.pow(k, 5));
  };
  g.lineCap = 'round';
  for (let y = Hd; y > 0; y -= 1.6) {
    const v = 1 - y / Hd, hw = half(v); if (hw <= 1) continue;
    for (const s of [-1, 1]) {
      const split = R.next() < 0.012 ? 6 : 0; if (split) { y -= split; continue; }
      const len = hw * (0.88 + R.next() * 0.14), sweep = 34 + v * 30;
      const dark = 12 + R.int(0, 22), sheen = R.next() < 0.3 ? 30 : 0;
      g.strokeStyle = `rgba(${dark + sheen * 0.4}, ${dark + sheen * 0.6}, ${dark + 6 + sheen}, ${(0.85 + R.next() * 0.15).toFixed(2)})`;
      g.lineWidth = 1.1 + R.next() * 0.8;
      g.beginPath(); g.moveTo(Wd / 2, y); g.quadraticCurveTo(Wd / 2 + s * len * 0.5, y - sweep * 0.35, Wd / 2 + s * len, y - sweep); g.stroke();
    }
  }
  // the rachis
  g.strokeStyle = '#c9b99a'; g.lineWidth = 5; g.beginPath(); g.moveTo(Wd / 2, Hd); g.lineTo(Wd / 2, 0); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function quill(): THREE.Group {
  const q = new THREE.Group(); q.name = 'quill';
  const L = 0.32;
  // shaft: bare horn at the nib end, lofted, slightly curved
  const pts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, L * 0.3, 0.004), new THREE.Vector3(0, L * 0.7, 0.014), new THREE.Vector3(0, L, 0.03)];
  const shaft = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0024, 6, false);
  const sp = shaft.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) { const y = sp.getY(i) / L; const k = y < 0.05 ? 0.35 + y * 13 : 1 - y * 0.7; sp.setX(i, sp.getX(i) * k); sp.setZ(i, pts[0].z + (sp.getZ(i) - 0) * 1); }
  shaft.computeVertexNormals();
  q.add(new THREE.Mesh(shaft, new THREE.MeshPhysicalMaterial({ color: 0xd8c9a8, roughness: 0.35, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.3 })));
  // vane: a curved card, iridescent black
  const vg = new THREE.PlaneGeometry(0.075, L, 4, 16); vg.translate(0, L / 2, 0);
  const vp = vg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < vp.count; i++) { const y = vp.getY(i) / L, x = vp.getX(i); vp.setZ(i, 0.03 * y * y + Math.abs(x) * 0.25 * (0.4 + y)); }
  vg.computeVertexNormals();
  const vm = new THREE.MeshPhysicalMaterial({ map: featherTexture(), alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.55, sheen: 1, sheenColor: new THREE.Color(0.25, 0.32, 0.6), sheenRoughness: 0.35 });
  const vane = new THREE.Mesh(vg, vm); vane.castShadow = true;
  q.add(vane);
  // the cut nib, inked black
  const nib = new THREE.Mesh(new THREE.ConeGeometry(0.0016, 0.014, 6).translate(0, -0.006, 0).rotateX(Math.PI), new THREE.MeshStandardMaterial({ color: 0x101012, roughness: 0.2, metalness: 0.3 }));
  q.add(nib);
  return q;
}
function inkwell(): THREE.Group {
  const g = new THREE.Group(); g.name = 'inkwell';
  const prof = [[0, 0], [0.034, 0], [0.04, 0.004], [0.042, 0.02], [0.038, 0.036], [0.02, 0.046], [0.014, 0.05], [0.014, 0.058], [0.017, 0.06], [0.017, 0.064], [0.012, 0.064]].map(([r, y]) => new THREE.Vector2(r, y));
  const glass = new THREE.Mesh(new THREE.LatheGeometry(prof, 24), new THREE.MeshPhysicalMaterial({ color: 0x1a2a2a, roughness: 0.04, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.72, envMapIntensity: 1.4 }));
  const ink = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.003], [0.036, 0.003], [0.038, 0.02], [0.033, 0.032], [0, 0.032]].map(([r, y]) => new THREE.Vector2(r, y)), 20), new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.08 }));
  const collar = new THREE.Mesh(new THREE.LatheGeometry([[0.0145, 0.055], [0.0185, 0.056], [0.0185, 0.0645], [0.0145, 0.0655]].map(([r, y]) => new THREE.Vector2(r, y)), 20), new THREE.MeshStandardMaterial({ color: 0xa8803a, roughness: 0.35, metalness: 1 }));
  g.add(ink, glass, collar);
  glass.castShadow = true;
  return g;
}

// ------------------------------------------------------------------------------------------------ the signing
export class LedgerSigning {
  readonly group = new THREE.Group();
  /** camera pose for the signing, in the group's local frame (position, look-at) */
  readonly view = { pos: new THREE.Vector3(0.0, 1.62, 0.92), look: new THREE.Vector3(0.0, 0.94, -0.02) };
  /** world height of the open pages */
  readonly deskY = 0.95;
  name = '';
  private right!: HTMLCanvasElement; private rightTex!: THREE.CanvasTexture; private rightBase!: HTMLCanvasElement;
  private quillG: THREE.Group; private well: THREE.Group;
  private candleL: THREE.PointLight; private flames: THREE.Mesh[] = [];
  private nibTarget = new THREE.Vector3(); private nibRest = new THREE.Vector3(); private nib = new THREE.Vector3();
  private writeT = 0; private active = false; private t = 0;
  private overlay: HTMLElement | null = null; private nav: FocusNav | null = null;
  private resolve: ((n: string | null) => void) | null = null;
  private lineX0 = 120; private lineY = 0;
  private ready: Promise<void>;
  private lastScratch = 0;

  constructor() {
    this.group.name = 'ledgerSigning';
    // the stump table
    const stump = model('stump', { h: this.deskY - 0.06 }); stump.rotation.y = 0.6; this.group.add(stump);
    const book = new THREE.Group(); book.position.y = this.deskY - 0.055; book.rotation.y = 0.04; this.group.add(book);
    // leather boards, splayed a little
    const leather = forestTex('ui/tex/leather-dark.webp', true, 3);
    const boardM = new THREE.MeshStandardMaterial({ map: leather, color: 0x6a4030, roughness: 0.62, metalness: 0 });
    for (const s of [-1, 1] as const) {
      const b = new THREE.Mesh(board(0.37, 0.5, 0.006), boardM); b.position.set(s * 0.188, 0, 0); b.rotation.z = -s * 0.03; b.castShadow = true; b.receiveShadow = true; book.add(b);
    }
    // page blocks with the canvases
    const edgeM = new THREE.MeshStandardMaterial({ map: edgeTexture(), roughness: 0.9 });
    const leftC = document.createElement('canvas'); leftC.width = W; leftC.height = H;
    this.right = document.createElement('canvas'); this.right.width = W; this.right.height = H;
    const leftTex = new THREE.CanvasTexture(leftC); leftTex.colorSpace = THREE.SRGBColorSpace; leftTex.anisotropy = 8;
    this.rightTex = new THREE.CanvasTexture(this.right); this.rightTex.colorSpace = THREE.SRGBColorSpace; this.rightTex.anisotropy = 8;
    for (const s of [-1, 1] as const) {
      const top = new THREE.Mesh(pageTop(0.35, 0.47, 0.026, s), new THREE.MeshStandardMaterial({ map: s < 0 ? leftTex : this.rightTex, roughness: 0.86 }));
      top.position.y = 0.008; top.receiveShadow = true; top.castShadow = true; book.add(top);
      const ed = new THREE.Mesh(pageEdges(0.35, 0.47, 0.026, s), edgeM); ed.position.y = 0.008; book.add(ed);
    }
    // the gutter's ribbon marker
    const rib = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.16).rotateX(-Math.PI / 2).translate(0.006, 0.014, 0.3), new THREE.MeshStandardMaterial({ color: 0x5a0f12, roughness: 0.5, side: THREE.DoubleSide }));
    book.add(rib);
    // inkwell, quill, candles
    this.well = inkwell(); this.well.position.set(0.43, this.deskY - 0.05, -0.12); this.group.add(this.well);
    this.quillG = quill(); this.group.add(this.quillG);
    this.nibRest.set(0.43, this.deskY + 0.0, -0.12); this.nib.copy(this.nibRest); this.nibTarget.copy(this.nibRest);
    const flameM = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); mv.xy += position.xy * vec2(0.022, 0.05); gl_Position = projectionMatrix * mv; }',
      fragmentShader: /* glsl */`uniform float uTime; varying vec2 vUv;
        void main(){ vec2 q = vUv - vec2(0.5, 0.3); q.x += sin(uTime * 13.0 + vUv.y * 6.0) * 0.04 * vUv.y;
          float d = length(q * vec2(2.2, 1.0)); float core = smoothstep(0.32, 0.0, d); float a = smoothstep(0.5, 0.05, d) * (0.85 + 0.15 * sin(uTime * 23.0));
          vec3 c = mix(vec3(4.0, 1.2, 0.25), vec3(6.0, 4.6, 2.4), core); gl_FragColor = vec4(c * a, a); }`,
    });
    for (const [x, z] of [[-0.46, -0.16], [-0.38, 0.2]]) {
      const c = model('candlestick', { h: 0.2 + Math.abs(z) * 0.3 }); c.position.set(x, this.deskY - 0.05, z); this.group.add(c);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flameM); f.position.set(x, this.deskY - 0.05 + 0.2 + Math.abs(z) * 0.3 + 0.03, z); f.frustumCulled = false; f.renderOrder = 40;
      this.group.add(f); this.flames.push(f);
    }
    this.candleL = new THREE.PointLight(0xffa860, 2.4, 4, 2); this.candleL.position.set(-0.42, this.deskY + 0.32, 0.02); this.candleL.castShadow = false;
    this.group.add(this.candleL);
    this.ready = this.paint(leftC, leftTex);
  }

  private async paint(leftC: HTMLCanvasElement, leftTex: THREE.CanvasTexture) {
    // left page: the captains before you
    const L = await paperCanvas(W, H, { tone: 'log', edge: 'clean', seed: 41, stains: 3, folds: 0, vignette: 0.9 });
    const g = leftC.getContext('2d')!; g.drawImage(L, 0, 0);
    this.gutter(g, 1);
    this.rules(g);
    inkText(g, 'Debts of the Wide Brine', W / 2, 140, { size: 48, maxW: W - 160 });
    inkRule(g, 150, W - 150, 168, 3);
    PAST.forEach(([n, s], i) => {
      const y = 270 + i * 150;
      inkText(g, n, 130, y, { size: 48, align: 'left', alpha: 0.78 });
      inkText(g, s, W - 110, y + 52, { size: 32, align: 'right', alpha: 0.66, color: 'rgba(120, 30, 20, A)' });
      if (!s.startsWith('unpaid')) { g.save(); g.globalCompositeOperation = 'multiply'; g.strokeStyle = 'rgba(40,20,10,.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(120, y - 14); g.lineTo(130 + n.length * 24, y - 18); g.stroke(); g.restore(); }
    });
    leftTex.needsUpdate = true;
    // right page base: the open line waiting for a name
    this.rightBase = await paperCanvas(W, H, { tone: 'log', edge: 'clean', seed: 42, stains: 1, folds: 0, vignette: 0.9 });
    const r = this.rightBase.getContext('2d')!;
    this.gutter(r, -1);
    this.rules(r);
    inkText(r, 'Entered into the Ledger', W / 2, 140, { size: 48, maxW: W - 160 });
    inkRule(r, 150, W - 150, 168, 3);
    inkText(r, 'I, the undersigned, take the sea on credit', W / 2, 300, { size: 32, alpha: 0.7, maxW: W - 160 });
    inkText(r, 'and swear to pay what the tide asks.', W / 2, 345, { size: 32, alpha: 0.7, maxW: W - 160 });
    this.lineY = 640;
    inkRule(r, 110, W - 110, this.lineY + 16, 2.4, 'rgba(40, 24, 12, .55)');
    inkText(r, 'Captain', 110, this.lineY + 64, { size: 32, align: 'left', alpha: 0.6 });
    inkText(r, 'witnessed:  the Ledger King', W - 110, 1080, { size: 32, align: 'right', alpha: 0.55 });
    this.redraw();
  }
  /** a gutter shadow toward the spine (side -1 = spine on the left) */
  private gutter(g: CanvasRenderingContext2D, side: 1 | -1) {
    const x0 = side > 0 ? W : 0, gr = g.createLinearGradient(x0, 0, x0 - side * 200, 0);
    gr.addColorStop(0, 'rgba(60, 36, 16, .5)'); gr.addColorStop(1, 'rgba(60, 36, 16, 0)');
    g.save(); g.globalCompositeOperation = 'multiply'; g.fillStyle = gr; g.fillRect(0, 0, W, H); g.restore();
  }
  private rules(g: CanvasRenderingContext2D) {
    g.save(); g.globalCompositeOperation = 'multiply';
    g.strokeStyle = 'rgba(70, 90, 120, .22)'; g.lineWidth = 2;
    for (let y = 230; y < H - 100; y += 75) { g.beginPath(); g.moveTo(70, y); g.lineTo(W - 70, y); g.stroke(); }
    g.strokeStyle = 'rgba(150, 40, 30, .3)'; g.beginPath(); g.moveTo(100, 200); g.lineTo(100, H - 80); g.stroke();
    g.restore();
  }
  /** repaint the right page with the name so far (the last letter revealed by `reveal` 0..1) */
  private redraw(reveal = 1) {
    if (!this.rightBase) return;
    const g = this.right.getContext('2d')!;
    g.globalCompositeOperation = 'source-over'; g.drawImage(this.rightBase, 0, 0);
    const size = 96;
    g.font = `${size}px Alagard`;
    const full = this.name, done = full.slice(0, -1), last = full.slice(-1);
    const wDone = g.measureText(done).width, wAll = g.measureText(full).width;
    const x0 = this.lineX0;
    // whole letters, then the newest one wiped in left -> right as the nib passes
    inkText(g, done, x0, this.lineY, { size, align: 'left', color: 'rgba(18, 12, 10, A)', alpha: 0.95 });
    if (last) {
      g.save(); g.beginPath(); g.rect(x0 + wDone - 4, 0, (wAll - wDone) * reveal + 6, H); g.clip();
      inkText(g, full, x0, this.lineY, { size, align: 'left', color: 'rgba(18, 12, 10, A)', alpha: 0.95 });
      g.restore();
    }
    this.rightTex.needsUpdate = true;
    return x0 + wDone + (wAll - wDone) * reveal;
  }
  /** page canvas px -> world point on the right page (group space) */
  private pagePoint(px: number, py: number, out: THREE.Vector3) {
    const u = px / W, v = py / H;
    out.set(0.003 + u * 0.35, this.deskY - 0.055 + 0.008 + 0.026, -0.235 + v * 0.47);
    return out;
  }

  /** Run the signing: resolves with the name, or null if the player backs out. */
  async run(): Promise<string | null> {
    await this.ready;
    this.name = ''; this.redraw(); this.active = true;
    audio.sfx('ledger_book', { vol: 0.8 });
    this.buildOverlay();
    return new Promise((res) => { this.resolve = res; });
  }
  private finish(v: string | null) {
    if (!this.resolve) return;
    const r = this.resolve; this.resolve = null; this.active = false;
    this.nav?.destroy(); this.nav = null; this.overlay?.remove(); this.overlay = null;
    this.nibTarget.copy(this.nibRest);
    r(v);
  }
  private add(ch: string) {
    if (this.name.length >= MAX) { ui.sfx('error', 0.5); return; }
    if (ch === ' ' && (!this.name || this.name.endsWith(' '))) return;
    this.name += ch; this.writeT = 0.0001;
    audio.sfx('quill_scratch', { vol: 0.8, rate: 0.9 + Math.random() * 0.5 });
    this.syncField();
  }
  private del() {
    if (!this.name) { ui.sfx('error', 0.4); return; }
    this.name = this.name.slice(0, -1); this.redraw(); audio.sfx('paper_rustle', { vol: 0.3, rate: 1.4 }); this.syncField();
  }
  private randomName() {
    const pick = NAMES[Math.floor(Math.random() * NAMES.length)];
    this.name = ''; this.redraw();
    let i = 0; const step = () => { if (!this.active || i >= pick.length) return; this.add(pick[i++]); setTimeout(step, 70); }; step();
  }
  private sign() {
    const n = this.name.trim();
    if (n.length < 2) { ui.sfx('error', 0.6); this.overlay?.classList.remove('shake'); void this.overlay?.offsetWidth; this.overlay?.classList.add('shake'); return; }
    audio.sfx('stamp', { vol: 0.8 }); audio.sfx('ledger_book', { vol: 0.6, delay: 0.35 });
    this.finish(n);
  }
  private syncField() { const f = this.overlay?.querySelector('.sign-name'); if (f) f.textContent = this.name || ' '; }

  private buildOverlay() {
    const o = (this.overlay = h('div', 'menu-sign ui-block', ui.layer('mode')));
    h('div', 'sign-head', o, 'Sign the Ledger');
    h('div', 'sign-sub', o, 'Your name, captain. In ink.');
    h('div', 'sign-name', o, ' ');
    // the letter rail: UI-kit buttons on a kit panel (inherits the kit's look)
    const railP = panel({ skin: 'wood', parent: o, flow: 'static', nav: false, parallax: 0, brackets: false, cls: 'sign-rail' });
    const rail = railP.body;
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    let upper = true;
    const keys: [HTMLButtonElement, string][] = [];
    for (const L of [...letters, '-', "'"]) {
      const b = button(L, () => this.add(/[A-Z]/.test(L) ? (upper ? L : L.toLowerCase()) : L), { style: 'paper', size: 'sm', square: true, cls: 'sign-key', parent: rail, sound: 'tick' });
      keys.push([b, L]);
    }
    button('Space', () => this.add(' '), { style: 'wood', size: 'sm', cls: 'sign-key', parent: rail });
    button('Erase', () => this.del(), { style: 'wood', size: 'sm', cls: 'sign-key', parent: rail, sound: 'back' });
    button('Sign', () => this.sign(), { style: 'red', size: 'sm', cls: 'sign-key', parent: rail });
    const setCase = () => { upper = !upper; for (const [k, L] of keys) if (/[A-Z]/.test(L)) setLabel(k, upper ? L : L.toLowerCase()); };
    const bar = h('div', 'sign-prompts', o);
    const pad = input.device === 'pad';
    bar.append(glyph('confirm', { text: pad ? 'Letter' : 'Sign' }), glyph('cancel', { text: 'Erase / Back' }));
    if (pad) bar.append(glyph('companion', { text: 'A name from the tide' }));
    else h('span', 'sign-hint', bar, 'Type your name  ·  Tab: a name from the tide');
    this.nav = new FocusNav(o, {
      autofocus: pad ? keys[0][0] : false,
      onBack: () => { if (this.name) this.del(); else { audio.sfx('ui_back', { vol: 0.6 }); this.finish(null); } },
      onMenu: () => this.sign(),
      onY: () => this.randomName(),
      onX: () => setCase(),
      onKey: (e) => {
        if (e.key === 'Enter' && !(document.activeElement as HTMLElement)?.classList?.contains('sign-key')) { this.sign(); return true; }
        if (e.key === 'Escape') { this.finish(null); audio.sfx('ui_back', { vol: 0.6 }); return true; }
        if (e.key === 'Backspace') { this.del(); return true; }
        if (e.key === 'Tab') { this.randomName(); return true; }
        if (e.key.length === 1 && /[A-Za-z '\-.]/.test(e.key) && !e.ctrlKey && !e.metaKey) { this.add(e.key); return true; }
        return false;
      },
    });
  }

  update(dt: number, camera?: THREE.Camera) {
    this.t += dt;
    for (const f of this.flames) (f.material as THREE.ShaderMaterial).uniforms.uTime.value = this.t;
    this.candleL.intensity = 2.2 + Math.sin(this.t * 11.7) * 0.25 + Math.sin(this.t * 29.3) * 0.12;
    // the nib: rides the line while writing, hovers after the last letter, rests in the well when idle
    if (this.writeT > 0) {
      this.writeT += dt;
      const k = Math.min(1, this.writeT / 0.16);
      const x = this.redraw(k) ?? this.lineX0;
      this.pagePoint(x, this.lineY - 30 + Math.sin(k * Math.PI * 3) * 18, this.nibTarget);
      if (this.t - this.lastScratch > 0.09) { this.lastScratch = this.t; }
      if (k >= 1) this.writeT = 0;
    } else if (this.active) {
      const g = this.right.getContext('2d')!; g.font = '96px Alagard';
      this.pagePoint(this.lineX0 + g.measureText(this.name).width + 14, this.lineY - 40, this.nibTarget); this.nibTarget.y += 0.025 + Math.sin(this.t * 2) * 0.004;
    } else this.nibTarget.copy(this.nibRest);
    this.nib.lerp(this.nibTarget, Math.min(1, dt * (this.writeT > 0 ? 24 : 6)));
    const q = this.quillG;
    q.position.copy(this.nib);
    const resting = !this.active && this.nib.distanceTo(this.nibRest) < 0.02;
    q.rotation.set(resting ? -0.15 : -0.75 + Math.sin(this.t * 1.7) * 0.03, resting ? 0.2 : -0.6, resting ? 0.1 : -0.25 + (this.writeT > 0 ? Math.sin(this.t * 40) * 0.05 : 0));
    void camera;
  }
  dispose() { this.finish(null); this.group.removeFromParent(); }
}
