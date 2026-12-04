// LIVE UI OBJECTS (after OddWorld ICONS v8 kit/floatIcon, without its toon look or ink lines): real PBR models shot by
// the icon studio (studio.ts shootInto) into their own canvases, re-shot only while they move, hung on or floated over
// the UI. Each one is a real <button> (FocusNav / pad focus, Enter / A activates) with real sounds (data/sounds).
//   hangAnchor(o)   an iron anchor on a chain from a brass eye plate: verlet chain, heavy body, twist spring. Brush it and
//                   it swings, click it and it is flung (and knocks the panel), drag it about and let go.
//   hangLantern(o)  a brass lantern on a short chain: the same pendulum, a live flame and warm glow on the UI; click = light
//   compassDial(o)  an open pocket compass: the needle is drawn to the pointer and settles back north (underdamped spring)
//   bottleBob(o)    a message in a bottle riding the swell; lifts and leans toward the pointer, dunks when pressed
//   floatIcon(o)    a button that IS a live 3D object: bobs and turns, lifts and tilts toward the pointer, squashes on press
import * as THREE from 'three';
import { shootInto, devPx, queueShot, type ShotOpts, type FrameLock, type LiveShadow } from './studio';
import { glb, mat, normalize, extrude, rrect, lathe, messageBottle, build } from './models';
import { ui, h } from './ui';
import { tip, type TipSource } from './tooltip';

const TAU = Math.PI * 2, H = 1 / 120;
const wrapPi = (a: number) => a - TAU * Math.floor((a + Math.PI) / TAU);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

// ------------------------------------------------------------------ the live loop: objects tick only while awake
interface Ticker { step(dt: number): boolean; alive(): boolean }
const awake = new Set<Ticker>(); let stopTick: (() => void) | null = null;
function wakeUp(t: Ticker) { awake.add(t); if (!stopTick) stopTick = ui.onTick(loop); }
function loop(realDt: number) {
  const dt = Math.min(1 / 20, Math.max(0, realDt));
  for (const t of awake) if (!t.alive() || !t.step(dt)) awake.delete(t);
  if (!awake.size && stopTick) { stopTick(); stopTick = null; }
}
/** a damped spring toward a target (x, v); k stiffness, c damping */
class Spring {
  x: number; v = 0; to: number;
  constructor(x = 0, public k = 120, public c = 14) { this.x = this.to = x; }
  step(dt: number) { this.v += (this.k * (this.to - this.x) - this.c * this.v) * dt; this.x += this.v * dt; return Math.abs(this.v) > 1e-3 || Math.abs(this.to - this.x) > 1e-3; }
  snap(x: number) { this.x = this.to = x; this.v = 0; }
}
const sfx = (id: string, vol = 0.6) => ui.sfx(id, vol);

// ------------------------------------------------------------------ the base: a canvas, a hit button, the studio pose
export interface LiveObject {
  /** the positioned wrapper (canvas + hit button) */ el: HTMLElement;
  /** the focusable button over the object */ hit: HTMLButtonElement;
  /** a programmatic nudge (attention: "something new here") */ kick(k?: number): void;
  destroy(): void;
}
abstract class Live implements Ticker, LiveObject {
  el: HTMLDivElement; cv: HTMLCanvasElement; g: CanvasRenderingContext2D; hit: HTMLButtonElement;
  root = new THREE.Group(); pose: ShotOpts; shadow: LiveShadow = { x: 0, y: 0, blur: 0, color: 'rgba(14,8,3,.5)' };
  ready = false; dead = false; hot = false; t = 0; d = 1;
  /** the shadow the object casts on the UI behind it, CSS px */
  protected sh = { x: 6, y: 12, blur: 9, a: 0.5 };
  constructor(public w: number, public hgt: number, cls: string, parent: HTMLElement | null, label: string, tipText?: TipSource) {
    this.el = h('div', 'lv ' + cls, parent ?? null);
    this.cv = h('canvas', '', this.el); this.g = this.cv.getContext('2d')!;
    this.hit = h('button', 'lv-hit focusable', this.el); this.hit.type = 'button'; this.hit.setAttribute('aria-label', label);
    if (tipText) tip(this.hit, tipText);
    this.pose = { yaw: 0, exposure: 1.05 };
    this.fit();
    const on = () => this.setHot(true), off = () => this.setHot(false);
    this.hit.addEventListener('focus', on); this.hit.addEventListener('blur', () => { if (!this.hit.matches(':hover')) off(); });
    this.hit.addEventListener('pointerenter', on); this.hit.addEventListener('pointerleave', () => { if (document.activeElement !== this.hit) off(); });
  }
  protected fit() {
    const d = devPx(); this.d = d;
    this.cv.width = Math.round(this.w * d); this.cv.height = Math.round(this.hgt * d);
    this.cv.style.width = this.w + 'px'; this.cv.style.height = this.hgt + 'px'; this.el.style.width = this.w + 'px'; this.el.style.height = this.hgt + 'px';
  }
  protected setHot(v: boolean) { if (v === this.hot) return; this.hot = v; this.el.classList.toggle('hot', v); this.onHot(v); this.wake(); }
  protected onHot(_v: boolean) { /* subclasses */ }
  /** pointer -> canvas px (x right, y DOWN) */
  protected local(e: { clientX: number; clientY: number }) {
    const r = this.cv.getBoundingClientRect(); return { x: ((e.clientX - r.left) * this.w) / Math.max(1, r.width), y: ((e.clientY - r.top) * this.hgt) / Math.max(1, r.height) };
  }
  protected draw() {
    if (!this.ready || !this.el.isConnected) return;
    if (devPx() !== this.d) this.fit();
    const s = this.shadow, d = this.d; s.x = this.sh.x * d; s.y = this.sh.y * d; s.blur = this.sh.blur * d;
    shootInto(this.root, this.g, this.cv.width, this.cv.height, this.pose, this.sh.a > 0 ? s : null);
  }
  wake() { if (!this.dead) wakeUp(this); }
  alive() { return !this.dead && this.el.isConnected; }
  abstract step(dt: number): boolean;
  abstract kick(k?: number): void;
  destroy() { this.dead = true; this.el.remove(); }
  /** first frame once the model is in (queued so a page of objects never stalls one frame) */
  protected loaded() { this.ready = true; queueShot(() => { this.draw(); this.wake(); }); }
}

// ------------------------------------------------------------------ shared parts: chain links, the eye plate
/** the centre line of a chain link: two half circles joined by straights (long axis y) */
class Stadium extends THREE.Curve<THREE.Vector3> {
  constructor(private s: number, private r: number) { super(); }
  getPoint(t: number, out = new THREE.Vector3()) {
    const s = this.s, r = this.r; let d = t * (2 * s + TAU * r);
    if (d < s) return out.set(r, -s / 2 + d, 0); d -= s;
    if (d < Math.PI * r) { const a = d / r; return out.set(r * Math.cos(a), s / 2 + r * Math.sin(a), 0); } d -= Math.PI * r;
    if (d < s) return out.set(-r, s / 2 - d, 0); d -= s;
    const a = Math.PI + d / r; return out.set(r * Math.cos(a), -s / 2 + r * Math.sin(a), 0);
  }
}
const linkGeos = new Map<string, THREE.BufferGeometry>();
/** a forged link for a chain of pitch p (px between joints), wire radius rw */
function linkGeo(p: number, rw: number) {
  const k = p + ':' + rw; let g = linkGeos.get(k);
  if (!g) { const re = p * 0.34, s = Math.max(0.5, p + 2 * rw - 2 * re); g = new THREE.TubeGeometry(new Stadium(s, re), 40, rw, 8, true); linkGeos.set(k, g); }
  return g;
}
/** a brass eye plate screwed to the panel with a D-ring hanging under it (ring bottom at the origin, px units) */
async function eyePlate(): Promise<THREE.Group> {
  const brass = await mat('brass', { repeat: 0.07, rough: 0.62, color: 0xb48a4c });
  const plate = extrude(rrect(36, 15, 4), brass, 2.4, 1.3, 3); plate.position.set(0, 17, 1.2);
  const g = new THREE.Group(); g.add(plate);
  for (const x of [-12, 12]) { const s = await build('screw'); if (s) { s.scale.setScalar(7); s.rotation.set(Math.PI / 2, x > 0 ? 0.7 : 2.1, 0); s.position.set(x, 17, 3.4); g.add(s); } }
  const lug = lathe([[0, 0], [3.4, 0], [3.6, 1.4], [2.6, 4.6], [0, 4.8]], brass, 24); lug.rotation.x = Math.PI / 2; lug.position.set(0, 11.5, 2.4); g.add(lug);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5.4, 1.8, 12, 32), brass); ring.position.set(0, 5.4, 4.6); g.add(ring);
  return g;
}

// ------------------------------------------------------------------ hanging things: verlet chain + a heavy body
export interface HangOpts {
  /** the element the eye plate is screwed to (positioned; overflow visible) */ parent: HTMLElement;
  /** where the eye plate sits, px inside parent */ x: number; y: number;
  /** accessible name (and tooltip) */ label: string; tip?: TipSource;
  onClick?: () => void;
  /** chain links, odd (anchor 7, lantern 3) */ links?: number;
  /** body length px (anchor 150, lantern 150) */ size?: number;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _f = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);
const Y = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);

abstract class Hanging extends Live {
  /** particles: 0 pin, 1..n chain joints (n = last = the body's attach point), n+1 the body's centre of mass */
  protected N: number; protected P: Float64Array; protected Q: Float64Array; protected W: Float64Array; protected R: Float64Array; protected zMin: Float64Array;
  protected th = 0; protected om = 0; protected acc = 0; protected quiet = 0;
  protected links: THREE.InstancedMesh | null = null; protected body = new THREE.Group();
  protected grab: { x: number; y: number } | null = null; protected down: { x: number; y: number; id: number } | null = null; protected dragged = false;
  protected last = { x: 0, y: 0, t: 0 };
  protected G = 2600; protected damp = 0.9982; protected twK = 26; protected twC = 1.1;
  /** how far (rad, from the pin's vertical) anything may swing: past it the swing is braked, so it never leaves its canvas */
  protected maxSwing = 0.8;
  protected cx: number; protected pinY: number; protected bodyLen: number; protected comAt: number;
  protected hitW: number; protected hitH: number;
  constructor(o: HangOpts, w: number, hh: number, cls: string, protected pitch: number, links: number, bodyLen: number, comAt: number, massBody: number) {
    super(w, hh, 'lv-hang ' + cls, o.parent, o.label, o.tip ?? o.label);
    this.cx = w / 2; this.pinY = 26; this.bodyLen = bodyLen; this.comAt = comAt;
    this.el.style.transform = `translate(${o.x - w / 2}px, ${o.y - (this.pinY - 17)}px)`;
    const n = links + 1, N = n + 1; this.N = N;
    this.P = new Float64Array(N * 3); this.Q = new Float64Array(N * 3); this.W = new Float64Array(N); this.R = new Float64Array(N - 1); this.zMin = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const y = -this.pinY - (i <= links ? i * pitch : links * pitch + comAt);
      this.P.set([this.cx, y, 5], i * 3); this.Q.set([this.cx, y, 5], i * 3);
      this.W[i] = i === 0 ? 0 : i === N - 1 ? 1 / massBody : i === N - 2 ? 0.5 : 1; this.zMin[i] = i === N - 1 ? 4 : 2;
      if (i < N - 1) this.R[i] = i < links ? pitch : comAt;
    }
    this.hitW = 0; this.hitH = 0;
    this.pose = { yaw: 0, camera: this.cam(), exposure: 1.05 };
    this.sh = { x: 7, y: 13, blur: 7, a: 0.55 };
    const hit = this.hit;
    hit.addEventListener('pointermove', (e) => this.move(e));
    hit.addEventListener('pointerdown', (e) => { if (e.button > 0) return; const p = this.world(e); this.down = { x: p.x, y: p.y, id: e.pointerId }; this.dragged = false; hit.setPointerCapture(e.pointerId); sfx('ui_tick', 0.35); });
    const up = (e: PointerEvent) => { if (!this.down) return; if (hit.hasPointerCapture(e.pointerId)) hit.releasePointerCapture(e.pointerId); this.down = null; if (this.grab) { this.grab = null; this.wake(); } };
    hit.addEventListener('pointerup', up); hit.addEventListener('pointercancel', up);
    hit.addEventListener('click', (e) => { if (this.dragged) { this.dragged = false; return; } const p = e.detail ? this.world(e) : null; this.fling(p); o.onClick?.(); });
  }
  /** a fixed camera mapping canvas px 1:1 (x right, y up, origin top-left), long lens */
  private cam() {
    const c = new THREE.PerspectiveCamera(14, this.w / this.hgt, 1, 10), D = this.hgt / 2 / Math.tan((14 * Math.PI) / 360);
    c.near = Math.max(1, D - 500); c.far = D + 500; c.position.set(this.w / 2, -this.hgt / 2, D); c.lookAt(this.w / 2, -this.hgt / 2, 0); c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    return c;
  }
  protected world(e: { clientX: number; clientY: number }) { const p = this.local(e); return { x: p.x, y: -p.y }; }
  /** add a velocity (px/s) to particle i */
  protected push(i: number, vx: number, vy: number, vz: number) { const k = i * 3; this.Q[k] -= vx * H; this.Q[k + 1] -= vy * H; this.Q[k + 2] -= vz * H; }
  private move(e: PointerEvent) {
    const p = this.world(e), now = performance.now(), dt = Math.max(8, now - this.last.t) / 1000;
    const vx = (p.x - this.last.x) / dt, vy = (p.y - this.last.y) / dt; const fresh = now - this.last.t < 120; this.last = { x: p.x, y: p.y, t: now };
    if (this.down) {
      if (!this.grab && Math.hypot(p.x - this.down.x, p.y - this.down.y) > 6) { this.grab = { x: p.x, y: p.y }; this.dragged = true; sfx('anchor_chain', 0.25); }
      if (this.grab) { this.grab.x = p.x; this.grab.y = p.y; this.wake(); }
      return;
    }
    if (!fresh) return;                                    // brushing past: the pointer's sweep pushes the body along
    const b = this.N - 1, s = 0.05; this.push(b, clamp(vx * s, -90, 90), clamp(vy * s * 0.5, -40, 40), 0); this.om += clamp(vx * 0.0012, -0.25, 0.25); this.wake();
  }
  /** clicked (or activated from the keyboard / pad): flung away from the click, into the panel, twisting */
  protected fling(p: { x: number; y: number } | null) {
    const b = this.N - 1, k = b * 3; const dir = p ? (p.x < this.P[k] ? 1 : -1) : (this.t * 7) % 2 > 1 ? 1 : -1;
    this.push(b, dir * 430, 120, -140); this.push(b - 1, dir * 160, 0, -60); this.om += dir * 3.2; this.wake(); this.onFling();
  }
  protected onFling() { /* sounds */ }
  kick(k = 1) { const b = this.N - 1; this.push(b, (Math.random() < 0.5 ? -1 : 1) * 240 * k, 60 * k, -60 * k); this.om += 1.6 * k; this.wake(); }
  protected onHot(v: boolean) { if (v && !this.down) { const b = this.N - 1; this.push(b, 0, 0, 40); this.om += 0.35; } }
  private sub() {
    const P = this.P, Q = this.Q, W = this.W, R = this.R, N = this.N, g = this.G * H * H, damp = this.grab ? 0.93 : this.damp;
    for (let i = 1; i < N; i++) {
      const k = i * 3;
      for (let c = 0; c < 3; c++) { const p = P[k + c], v = (p - Q[k + c]) * damp; Q[k + c] = p; P[k + c] = p + v; }
      P[k + 1] -= g;
    }
    if (this.grab) { const k = (N - 1) * 3; P[k] += (this.grab.x - P[k]) * 0.3; P[k + 1] += (this.grab.y - P[k + 1]) * 0.3; P[k + 2] += (14 - P[k + 2]) * 0.2; }
    for (let it = 0; it < 12; it++) for (let s = 0; s < N - 1; s++) {
      const a = s * 3, b = a + 3, wa = W[s], wb = W[s + 1], ws = wa + wb; if (ws <= 0) continue;
      const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      const f = (d - R[s]) / (d * ws);
      P[a] += dx * f * wa; P[a + 1] += dy * f * wa; P[a + 2] += dz * f * wa; P[b] -= dx * f * wb; P[b + 1] -= dy * f * wb; P[b + 2] -= dz * f * wb;
    }
    for (let i = 1; i < N; i++) {                           // a soft stop past maxSwing: pulled back, the swing braked
      const k = i * 3, dx = P[k] - P[0], dy = P[k + 1] - P[1], r = Math.sqrt(dx * dx + dy * dy); if (r < 1) continue;
      const ang = Math.atan2(dx, -dy), over = Math.abs(ang) - this.maxSwing; if (over <= 0) continue;
      const a2 = Math.sign(ang) * (this.maxSwing + over * 0.6), nx = P[0] + Math.sin(a2) * r, ny = P[1] - Math.cos(a2) * r;
      Q[k] = nx - (P[k] - Q[k]) * 0.6; Q[k + 1] = ny - (P[k + 1] - Q[k + 1]) * 0.6; P[k] = nx; P[k + 1] = ny;
    }
    for (let i = 1; i < N; i++) {                           // the panel: nothing passes behind it; a hard hit knocks
      const k = i * 3 + 2; if (P[k] >= this.zMin[i]) continue;
      const v = P[k] - Q[k]; P[k] = this.zMin[i]; Q[k] = P[k] + v * 0.35;
      if (i === N - 1 && v < -60 * H) this.knock(-v / H);
    }
    this.om += (-this.twK * this.th - this.twC * this.om) * H; this.th += this.om * H;
  }
  protected knock(_speed: number) { /* sounds */ }
  step(dt: number) {
    this.t += dt; this.acc += dt; let n = 0;
    while (this.acc >= H && n < 8) { this.sub(); this.acc -= H; n++; }
    if (n === 8) this.acc = 0;
    let mv = 0; for (let i = 3; i < this.P.length; i++) mv = Math.max(mv, Math.abs(this.P[i] - this.Q[i]));
    const moving = !!this.grab || !!this.down || mv > 0.003 || Math.abs(this.om) > 0.01 || Math.abs(this.th) > 0.004 || this.busy();
    this.quiet = moving ? 0 : this.quiet + dt;
    this.place(); this.draw();
    return this.quiet < 0.3;
  }
  protected busy() { return false; }
  /** pose the chain links and the body from the particles, and move the hit button onto the body */
  protected place() {
    const P = this.P, N = this.N, L = this.links;
    if (L) {
      for (let s = 0; s < N - 2; s++) {
        const a = s * 3; _a.set(P[a], P[a + 1], P[a + 2]); _b.set(P[a + 3], P[a + 4], P[a + 5]);
        _u.subVectors(_a, _b).normalize(); _q.setFromUnitVectors(Y, _u); _q2.setFromAxisAngle(_u, ((s + 1) % 2) * Math.PI / 2 + this.th * (s + 1) / (N - 1)); _q.premultiply(_q2);
        _a.add(_b).multiplyScalar(0.5); _m.compose(_a, _q, _one); L.setMatrixAt(s, _m);
      }
      L.instanceMatrix.needsUpdate = true;
    }
    const a = (N - 2) * 3, b = (N - 1) * 3;
    _a.set(P[a], P[a + 1], P[a + 2]); _b.set(P[b], P[b + 1], P[b + 2]);
    _u.subVectors(_a, _b).normalize(); _r.crossVectors(_u, FWD).normalize(); _f.crossVectors(_r, _u);
    _m.makeBasis(_r, _u, _f); this.body.quaternion.setFromRotationMatrix(_m); _q.setFromAxisAngle(Y, this.th); this.body.quaternion.multiply(_q);
    this.body.position.copy(_a);
    // the hit box rides the body: centred half way down it, turned with it
    const cx = _a.x - _u.x * this.bodyLen * 0.5, cy = _a.y - _u.y * this.bodyLen * 0.5, ang = Math.atan2(_u.x, _u.y);
    this.hit.style.transform = `translate(${(cx - this.hitW / 2).toFixed(1)}px, ${(-cy - this.hitH / 2).toFixed(1)}px) rotate(${ang.toFixed(3)}rad)`;
  }
  protected async rig(links: number, rw: number, chainMat: THREE.Material, model: THREE.Object3D, hitW: number, hitH: number) {
    const plate = await eyePlate(); plate.position.set(this.cx, -this.pinY, 0); this.root.add(plate);
    this.links = new THREE.InstancedMesh(linkGeo(this.pitch, rw), chainMat, links); this.links.frustumCulled = false; this.root.add(this.links);
    this.body.add(model); this.root.add(this.body);
    this.hitW = hitW; this.hitH = hitH; this.hit.style.width = hitW + 'px'; this.hit.style.height = hitH + 'px';
    this.place(); this.loaded();
  }
  destroy() { super.destroy(); this.links?.dispose(); }
}

// ------------------------------------------------------------------ the anchor
class Anchor extends Hanging {
  constructor(o: HangOpts) {
    const links = o.links ?? 7, size = o.size ?? 150;
    super(o, 460, 330, 'lv-anchor', 14, links, size, size * 0.5, 9);
    this.maxSwing = 0.62;
    this.build(links, size).catch((e) => console.warn('[ui] live object', e));
  }
  private async build(links: number, size: number) {
    const src = await glb('anchor'); if (!src) return;
    src.traverse((n) => { const m = n as THREE.Mesh; if (!m.isMesh) return; const ms = (m.material as THREE.MeshStandardMaterial).clone(); ms.roughness = 0.72; ms.metalness = 0.55; ms.color.setHex(0xd8d0c8); m.material = ms; });
    const a = normalize(src, 1); const bb = new THREE.Box3().setFromObject(a); const top = bb.max.y;
    const k = size / top; a.scale.multiplyScalar(k); a.position.set(0, -(top - 0.052) * k, 0);
    const holder = new THREE.Group(); holder.add(a);
    const iron = await mat('iron', { repeat: 1, rough: 0.7, color: 0x6a625a });
    await this.rig(links, 2.1, iron, holder, size * 0.72, size * 0.9);
  }
  protected onFling() { sfx('anchor_chain', 0.5); }
  protected knock(v: number) { if (this.t - this.lastKnock > 0.25) { this.lastKnock = this.t; sfx('wood_hit', Math.min(0.5, v / 900)); } }
  private lastKnock = 0;
}
/** an iron anchor hanging on a chain from a brass eye plate at (x, y) in parent; a button (click / Enter / pad A) */
export function hangAnchor(o: HangOpts): LiveObject { return new Anchor(o); }

// ------------------------------------------------------------------ the lantern
export interface LanternOpts extends HangOpts { lit?: boolean; onToggle?: (lit: boolean) => void }
class Lantern extends Hanging {
  lit: boolean; private flame: THREE.Mesh | null = null; private light: THREE.PointLight | null = null; private glass: THREE.MeshStandardMaterial[] = [];
  private glow: HTMLDivElement; private litK: Spring; private fl = 1; private shotAcc = 0;
  constructor(private lo: LanternOpts) {
    const links = lo.links ?? 3, size = lo.size ?? 150, me: { l: Lantern | null } = { l: null };
    super({ ...lo, onClick: () => { me.l?.toggle(); lo.onClick?.(); } }, 340, 300, 'lv-lantern', 13, links, size, size * 0.62, 6);
    me.l = this;
    this.damp = 0.9978; this.twK = 18; this.twC = 1.4; this.maxSwing = 0.72;
    this.lit = lo.lit ?? true; this.litK = new Spring(this.lit ? 1 : 0, 40, 9);
    this.glow = h('div', 'lv-glow'); this.el.prepend(this.glow);
    this.build(links, size).catch((e) => console.warn('[ui] live object', e));
  }
  private async build(links: number, size: number) {
    const src = await glb('lantern'); if (!src) return;
    src.traverse((n) => {
      const m = n as THREE.Mesh; if (!m.isMesh) return; const ms = (m.material as THREE.MeshStandardMaterial).clone(); m.material = ms;
      if (/glass/i.test(ms.name)) { ms.transparent = true; ms.opacity = Math.min(ms.opacity, 0.55); ms.depthWrite = false; ms.emissive = new THREE.Color(0xff9a3c); this.glass.push(ms); m.renderOrder = 2; }
    });
    const a = normalize(src, 1); const bb = new THREE.Box3().setFromObject(a); const top = bb.max.y, k = size / top;
    a.scale.multiplyScalar(k); a.position.set(0, -top * k, 0);
    const holder = new THREE.Group(); holder.add(a);
    // the flame: a lathed teardrop, hot white core in a warm skin, and the light it throws on the brass inside
    const fm = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffb347, emissiveIntensity: 3.2, roughness: 1, transparent: true, opacity: 0.95, depthWrite: false });
    const fl = lathe([[0, 0], [0.32, 0.18], [0.42, 0.5], [0.3, 0.95], [0.12, 1.35], [0, 1.6]], fm, 18); fl.scale.set(6.5, 8.5, 6.5); fl.position.set(0, -size * 0.6, 0.5); fl.renderOrder = 1;
    holder.add(fl); this.flame = fl;
    const li = new THREE.PointLight(0xffa64d, 0, 0, 2); li.position.set(0, -size * 0.52, 2); holder.add(li); this.light = li;
    const iron = await mat('iron', { repeat: 1, rough: 0.72, color: 0x6a5c4c });
    await this.rig(links, 1.8, iron, holder, size * 0.62, size * 1.02);
    this.applyLight();
  }
  private applyLight() {
    const k = this.litK.x * this.fl, on = this.litK.x > 0.02;
    if (this.flame) { this.flame.visible = on; this.flame.scale.set(6.5 * (0.6 + 0.4 * this.litK.x), 8.5 * (0.5 + 0.5 * this.litK.x) * (0.92 + 0.12 * this.fl), 6.5); }
    if (this.light) this.light.intensity = 2600 * k;
    for (const g of this.glass) g.emissiveIntensity = 0.55 * k;
    this.glow.style.opacity = (0.85 * k).toFixed(3);
  }
  toggle() { this.lit = !this.lit; this.litK.to = this.lit ? 1 : 0; sfx('glass_clink', 0.45); this.lo.onToggle?.(this.lit); this.wake(); }
  protected onFling() { sfx('rope_creak', 0.35); }
  protected busy() { return this.lit || Math.abs(this.litK.v) > 0.01 || Math.abs(this.litK.to - this.litK.x) > 0.01; }
  step(dt: number) {
    this.litK.step(dt);
    const t = this.t; this.fl = 0.86 + 0.08 * Math.sin(t * 13.1) + 0.05 * Math.sin(t * 23.7 + 1.3) + 0.04 * Math.sin(t * 5.3 + 0.4);
    this.applyLight();
    // the glow follows the flame on the panel
    if (this.flame) { this.flame.getWorldPosition(_a); this.glow.style.transform = `translate(${_a.x.toFixed(1)}px, ${(-_a.y).toFixed(1)}px)`; }
    // a lantern at rest only flickers: re-shoot that at 24 fps
    this.shotAcc += dt;
    return super.step(dt);
  }
  protected draw() {
    let mv = 0; for (let i = 3; i < this.P.length; i++) mv = Math.max(mv, Math.abs(this.P[i] - this.Q[i]));
    if (mv < 0.01 && !this.grab && this.shotAcc < 1 / 24) return;
    this.shotAcc = 0; super.draw();
  }
}
/** a brass lantern hanging from an eye plate at (x, y) in parent; click toggles the flame */
export function hangLantern(o: LanternOpts): LiveObject & { toggle(): void; readonly lit: boolean } { return new Lantern(o); }

// ------------------------------------------------------------------ framed objects (compass, bottle, float icons)
abstract class Framed extends Live {
  protected frameLock: FrameLock = { ready: false }; protected tilt = new THREE.Group(); protected rx = new Spring(0, 90, 11); protected rz = new Spring(0, 90, 11);
  protected rayCam = new THREE.PerspectiveCamera(); protected ray = new THREE.Raycaster();
  constructor(w: number, hh: number, cls: string, parent: HTMLElement | null, label: string, tipText: TipSource | undefined, pose: ShotOpts) {
    super(w, hh, cls, parent, label, tipText);
    this.pose = { yaw: 0, pitch: 0.5, fill: 0.8, exposure: 1.05, ...pose, lock: this.frameLock };
    this.root.add(this.tilt);
    this.hit.style.width = w + 'px'; this.hit.style.height = hh + 'px';
  }
  /** pointer -> a ray from the locked studio camera */
  protected pointerRay(e: { clientX: number; clientY: number }) {
    if (!this.frameLock.ready) return null;
    const p = this.local(e), c = this.rayCam, lk = this.frameLock;
    c.position.copy(lk.pos!); c.quaternion.copy(lk.quat!); c.updateMatrixWorld(true); c.projectionMatrix.copy(lk.proj!); c.projectionMatrixInverse.copy(lk.proj!).invert();
    _v2.set((p.x / this.w) * 2 - 1, 1 - (p.y / this.hgt) * 2); this.ray.setFromCamera(_v2, c); return this.ray.ray;
  }
}
const _v2 = new THREE.Vector2(), _pl = new THREE.Plane(), _hit = new THREE.Vector3();

// ------------------------------------------------------------------ the compass
export interface DialOpts { parent?: HTMLElement | null; size?: number; label?: string; tip?: TipSource; onClick?: () => void; /** bearing the needle rests on (rad, clockwise from north) */ heading?: number }
class Compass extends Framed {
  private needle: THREE.Object3D | null = null; private axis = new THREE.Vector3(0, 1, 0); private north = 0;
  private phi = 0; private om = 0; private target = 0; private heading: number; private ptr: { clientX: number; clientY: number } | null = null; private quiet = 0;
  private piv = new THREE.Vector3();
  constructor(private o: DialOpts) {
    const s = o.size ?? 230;
    super(s, s, 'lv-dial', o.parent ?? null, o.label ?? 'Compass', o.tip, { yaw: 0, pitch: 1.02, fill: 0.9, dy: 0.02 });
    this.heading = o.heading ?? 0; this.sh = { x: 4, y: 9, blur: 8, a: 0.5 };
    const hit = this.hit;
    hit.addEventListener('pointermove', (e) => { this.ptr = { clientX: e.clientX, clientY: e.clientY }; this.aim(); this.wake(); });
    hit.addEventListener('pointerleave', () => { this.ptr = null; this.target = this.rest(); this.rx.to = 0; this.rz.to = 0; this.wake(); });
    hit.addEventListener('click', (e) => { this.om += (e.detail && this.ptr ? 1 : -1) * 16; sfx('ui_tick', 0.5); this.wake(); o.onClick?.(); });
    this.build().catch((e) => console.warn('[ui] live object', e));
  }
  private async build() {
    const src = await glb('compass'); if (!src) return;
    const m = normalize(src, 1); this.tilt.add(m); this.root.updateMatrixWorld(true);
    let nd: THREE.Mesh | null = null; m.traverse((n) => { if ((n as THREE.Mesh).isMesh && /needle/i.test(n.name)) nd = n as THREE.Mesh; });
    if (nd) {
      const needle = nd as THREE.Mesh, par = needle.parent!;
      const bb = new THREE.Box3().setFromObject(needle), c = bb.getCenter(new THREE.Vector3()); this.piv.copy(c);
      // the needle's long axis (principal axis of its vertices, world XZ); north is its longer arm
      const pos = needle.geometry.getAttribute('position'); let cxx = 0, cxz = 0, czz = 0;
      for (let i = 0; i < pos.count; i++) { _a.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(needle.matrixWorld); const x = _a.x - c.x, z = _a.z - c.z; cxx += x * x; cxz += x * z; czz += z * z; }
      const th = 0.5 * Math.atan2(2 * cxz, cxx - czz), dx = Math.cos(th), dz = Math.sin(th); let lo = 0, hi = 0;
      for (let i = 0; i < pos.count; i++) { _a.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(needle.matrixWorld); const d = (_a.x - c.x) * dx + (_a.z - c.z) * dz; lo = Math.min(lo, d); hi = Math.max(hi, d); }
      this.north = Math.atan2(-dz, dx) + (hi >= -lo ? 0 : Math.PI);
      const pivot = new THREE.Group(); par.add(pivot); pivot.position.copy(par.worldToLocal(c.clone()));
      par.updateMatrixWorld(true); pivot.updateMatrixWorld(true);
      pivot.attach(needle);
      _q.copy(par.getWorldQuaternion(new THREE.Quaternion())).invert(); this.axis.set(0, 1, 0).applyQuaternion(_q).normalize();
      this.needle = pivot;
    }
    this.target = this.phi = this.rest(); this.pose_(); this.loaded();
  }
  /** the needle's resting angle for the heading (north = up the screen, away from the viewer) */
  private rest() { return wrapPi(Math.PI / 2 - this.north - this.heading + NORTH_FIX); }
  private aim() {
    const r = this.ptr ? this.pointerRay(this.ptr) : null; if (!r) return;
    _pl.set(Y, -this.piv.y); if (!r.intersectPlane(_pl, _hit)) return;
    const dx = _hit.x - this.piv.x, dz = _hit.z - this.piv.z; if (dx * dx + dz * dz < 1e-4) return;
    this.target = wrapPi(Math.atan2(-dz, dx) - this.north + NORTH_FIX);
    this.rx.to = clamp(dz * 0.5, -0.16, 0.16); this.rz.to = clamp(-dx * 0.5, -0.16, 0.16);
  }
  setHeading(rad: number) { this.heading = rad; if (!this.ptr) this.target = this.rest(); this.wake(); }
  kick(k = 1) { this.om += 12 * k; this.wake(); }
  private pose_() { if (this.needle) this.needle.quaternion.setFromAxisAngle(this.axis, this.phi); this.tilt.rotation.set(this.rx.x, 0, this.rz.x); }
  step(dt: number) {
    this.t += dt;
    const tr = this.ptr ? 0.035 * Math.sin(this.t * 17) : 0;   // under a hand the needle trembles
    const sub = Math.max(1, Math.ceil(dt / H)), h2 = dt / sub;
    for (let i = 0; i < sub; i++) { this.om += (-95 * wrapPi(this.phi - this.target - tr) - 2.6 * this.om) * h2; this.phi += this.om * h2; }
    const a = this.rx.step(dt), b = this.rz.step(dt);
    this.pose_(); this.draw();
    const moving = !!this.ptr || a || b || Math.abs(this.om) > 0.01 || Math.abs(wrapPi(this.phi - this.target)) > 0.002;
    this.quiet = moving ? 0 : this.quiet + dt; return this.quiet < 0.3;
  }
}
/** which end of the compass model's needle is north (the blued end); its long axis says nothing about that */
const NORTH_FIX = 0;
/** an open brass pocket compass (lid up behind it): the needle swings to the pointer and settles back on its heading */
export function compassDial(o: DialOpts = {}): LiveObject & { setHeading(rad: number): void } { return new Compass(o); }

// ------------------------------------------------------------------ the bottle on the swell
export interface BobOpts { parent?: HTMLElement | null; size?: number; label?: string; tip?: TipSource; onClick?: () => void }
class Bottle extends Framed {
  private lift = new Spring(0, 60, 9); private dip = new Spring(0, 70, 5); private lean = new Spring(0, 50, 8); private turn = new Spring(0, 40, 8);
  private shotAcc = 0; private model = new THREE.Group();
  constructor(o: BobOpts) {
    const s = o.size ?? 200;
    super(s, Math.round(s * 0.8), 'lv-bottle', o.parent ?? null, o.label ?? 'Message in a bottle', o.tip, { yaw: 0, pitch: 0.32, fill: 0.7 });
    this.sh = { x: 5, y: 16, blur: 10, a: 0.45 };
    const hit = this.hit;
    hit.addEventListener('pointermove', (e) => { const p = this.local(e); this.lean.to = clamp((p.x / this.w - 0.5) * 0.5, -0.25, 0.25); this.turn.to = clamp((p.y / this.hgt - 0.5) * 0.6, -0.3, 0.3); this.wake(); });
    hit.addEventListener('pointerleave', () => { this.lean.to = 0; this.turn.to = 0; });
    hit.addEventListener('pointerdown', (e) => { if (e.button > 0) return; this.dip.v -= 1.2; });
    hit.addEventListener('click', () => { this.dip.v -= 1.6; this.lean.v += 1.5; sfx('splash_small', 0.4); sfx('glass_clink', 0.25); o.onClick?.(); this.wake(); });
    this.build().catch((e) => console.warn('[ui] live object', e));
  }
  private async build() {
    const b = await messageBottle(); const bb = new THREE.Box3().setFromObject(b), c = bb.getCenter(new THREE.Vector3());
    b.position.sub(c); this.model.add(b); this.model.rotation.set(0, 0.25, -1.36); this.tilt.add(this.model);
    this.loaded();
  }
  protected onHot(v: boolean) { this.lift.to = v ? 1 : 0; if (v) sfx('water_lap', 0.25); }
  kick(k = 1) { this.dip.v -= 1.4 * k; this.lean.v += 1.2 * k; this.wake(); }
  step(dt: number) {
    this.t += dt; const t = this.t;
    this.lift.step(dt); this.dip.step(dt); this.lean.step(dt); this.turn.step(dt);
    const sw = 1 - 0.5 * this.lift.x;                       // a hand over it calms the swell a little
    this.tilt.position.y = (0.035 * Math.sin(t * 1.7) + 0.014 * Math.sin(t * 3.1 + 1.2)) * sw + this.lift.x * 0.05 + this.dip.x * 0.08;
    this.tilt.rotation.set(0.1 * Math.sin(t * 1.1 + 0.4) * sw + this.turn.x, 0.12 * Math.sin(t * 0.6), 0.09 * Math.sin(t * 1.7 + 0.9) * sw + this.lean.x);
    this.sh.y = 16 + this.lift.x * 8 + this.tilt.position.y * 60; this.sh.blur = 10 + this.lift.x * 5;
    // always afloat: re-shoot at 30 fps (60 under the hand)
    this.shotAcc += dt; if (this.shotAcc >= (this.hot ? 1 / 60 : 1 / 30)) { this.shotAcc = 0; this.draw(); }
    return true;
  }
}
/** a message in a bottle bobbing on the swell; lifts and leans toward the pointer, dunks when clicked */
export function bottleBob(o: BobOpts = {}): LiveObject { const b = new Bottle(o); return b; }

// ------------------------------------------------------------------ float icons (important buttons as live objects)
export interface FloatIconOpts {
  /** a model id in public/ui/models (or a catalogue name), or a builder */ model: string | (() => Promise<THREE.Object3D | null>);
  /** the name under it (Alagard) */ name: string;
  onClick?: (e: MouseEvent) => void;
  parent?: HTMLElement | null;
  /** canvas size, CSS px (default 112) */ size?: number;
  /** studio pose (yaw / pitch / fill) */ pose?: ShotOpts;
  /** idle: turn gently (default) or hold still (HUD) */ idle?: 'turn' | 'still';
  tip?: TipSource; sound?: string; cls?: string;
}
export interface FloatIcon { el: HTMLButtonElement; setBadge(n: number | string | null): void; setOn(on: boolean): void; lock(on: boolean): void; ping(): void; setName(t: string): void; destroy(): void }
class Float extends Framed {
  btn: HTMLButtonElement; private nm: HTMLSpanElement; private badge: HTMLSpanElement; private model = new THREE.Group();
  private yaw0: number; private tY = new Spring(0, 70, 10); private tP = new Spring(0, 70, 10); private sq = new Spring(0, 260, 13); private hop = new Spring(0, 140, 9); private spin = 0; private ang = 0;
  private shotAcc = 0; private locked = false; private quiet = 0; private idle: 'turn' | 'still';
  constructor(private o: FloatIconOpts) {
    const s = o.size ?? 112;
    super(s, s, 'lv-float', null, o.name, undefined, { yaw: 0, pitch: 0.42, fill: 0.78, dy: 0.04, ...(o.pose ?? {}) });
    this.yaw0 = this.pose.yaw ?? 0; this.idle = o.idle ?? 'turn'; this.sh = { x: 0, y: 0, blur: 0, a: 0 };
    // the button wraps the live canvas: [ic [glow] [shadow] [bob [canvas]] [badge]] [name]
    const b = h('button', 'fi focusable' + (o.cls ? ' ' + o.cls : ''), o.parent ?? null); b.type = 'button'; b.setAttribute('aria-label', o.name); this.btn = b;
    b.style.setProperty('--ph', (Math.random() * -4).toFixed(2) + 's');
    const ic = h('span', 'fi-ic', b); h('span', 'fi-glow', ic); h('span', 'fi-sh', ic); const bob = h('span', 'fi-bob', ic);
    this.el.classList.add('fi-live'); bob.appendChild(this.el); this.hit.remove();
    this.badge = h('span', 'fi-badge', ic); this.badge.style.display = 'none';
    this.nm = h('span', 'fi-name', b, o.name);
    if (o.tip) tip(b, o.tip);
    const hot = (v: boolean) => { b.classList.toggle('hot', v); this.setHot(v); };
    b.addEventListener('pointerenter', (e) => { hot(true); if (e.pointerType === 'mouse') sfx('ui_hover', 0.35); });
    b.addEventListener('pointermove', (e) => { const p = this.local(e); this.tY.to = clamp((p.x / this.w - 0.5) * 1.3, -0.6, 0.6); this.tP.to = clamp((p.y / this.hgt - 0.5) * 0.7, -0.3, 0.3); this.wake(); });
    b.addEventListener('pointerleave', () => { b.classList.remove('down'); if (document.activeElement !== b) hot(false); this.tY.to = 0; this.tP.to = 0; this.sq.to = 0; });
    b.addEventListener('focus', () => hot(true)); b.addEventListener('blur', () => { if (!b.matches(':hover')) hot(false); });
    b.addEventListener('pointerdown', (e) => { if (e.button > 0) return; b.classList.add('down'); this.sq.to = 1; sfx('ui_tick', 0.35); this.wake(); });
    b.addEventListener('pointerup', () => { b.classList.remove('down'); this.sq.to = 0; });
    b.addEventListener('click', (e) => {
      if (this.locked) { sfx('ui_error', 0.5); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); this.spin -= 5; this.wake(); return; }
      if (!e.detail) { this.sq.v += 9; }                    // keyboard / pad: the squash happens here
      this.hop.v += 4.5; this.spin += 7; sfx(o.sound ?? 'ui_click', 0.6); this.wake(); o.onClick?.(e);
    });
    this.build().catch((e) => console.warn('[ui] live object', e));
  }
  private async build() {
    const m = this.o.model; let src: THREE.Object3D | null = null;
    if (typeof m === 'function') src = await m();
    else src = (await glb(m)) ?? (await build(m));
    if (!src) return;
    const n = normalize(src, 1); this.model.add(n); this.tilt.add(this.model);
    this.loaded();
  }
  protected onHot(v: boolean) { if (v) this.hop.v += 1.2; }
  kick(k = 1) { this.hop.v += 4 * k; this.spin += 6 * k; this.wake(); }
  step(dt: number) {
    this.t += dt;
    const a = this.tY.step(dt), b = this.tP.step(dt), c = this.sq.step(dt), d = this.hop.step(dt);
    this.spin *= Math.exp(-dt * 2.2); this.ang += this.spin * dt;
    if (Math.abs(this.spin) < 0.05) { const r = wrapPi(this.ang); this.ang = r * Math.exp(-dt * 4); }   // spun: settles back to its face
    const idle = this.idle === 'turn' && !this.locked ? 0.32 * Math.sin(this.t * 0.55 + this.phase) : 0;
    this.pose.yaw = this.yaw0 + idle + this.ang + this.tY.x;
    this.tilt.rotation.set(this.tP.x, 0, -this.tY.x * 0.25);
    const s = this.sq.x; this.model.scale.set(1 + 0.1 * s, 1 - 0.2 * s, 1 + 0.1 * s); this.model.position.y = Math.max(0, this.hop.x) * 0.06;
    const moving = this.hot || a || b || c || d || Math.abs(this.spin) > 0.05 || Math.abs(wrapPi(this.ang)) > 0.002;
    // idle turntable at 15 fps, anything livelier at 60
    this.shotAcc += dt; if (moving || this.shotAcc >= 1 / 15) { this.shotAcc = 0; this.draw(); }
    this.quiet = moving ? 0 : this.quiet + dt;
    return this.idle === 'turn' || this.quiet < 0.3;
  }
  private phase = Math.random() * TAU;
  setBadge(n: number | string | null) {
    const t = n === null || n === 0 || n === '' ? '' : String(n); const was = this.badge.textContent;
    this.badge.textContent = t; this.badge.style.display = t ? '' : 'none';
    if (t && t !== was) { this.badge.classList.remove('pop'); void this.badge.offsetWidth; this.badge.classList.add('pop'); sfx('coin', 0.35); this.kick(0.6); }
  }
  setOn(on: boolean) { this.btn.classList.toggle('on', on); }
  lock(on: boolean) { this.locked = on; this.btn.classList.toggle('lock', on); this.wake(); }
  ping() { this.kick(1); }
  setName(t: string) { if (this.nm.textContent !== t) this.nm.textContent = t; this.btn.setAttribute('aria-label', t); }
  destroy() { super.destroy(); this.btn.remove(); }
}
/** a button that is a live 3D object (OddWorld ICONS v8 floatIcon behaviour): bobs and turns, lifts and tilts toward
 *  the pointer, squashes on press, hops and spins on click; badge = a brass medal with a number */
export function floatIcon(o: FloatIconOpts): FloatIcon { const f = new Float(o); return { el: f.btn, setBadge: (n) => f.setBadge(n), setOn: (v) => f.setOn(v), lock: (v) => f.lock(v), ping: () => f.ping(), setName: (t) => f.setName(t), destroy: () => f.destroy() }; }
