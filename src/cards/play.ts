// PLAY TRANSITION: "the card became the move". The skill fires in the world the moment the card is played; over it
// the card snaps up, flies to the performer while it turns over, its diorama camera swinging round to the world
// camera's angle; edge-on, the picture becomes a portal onto the finished world frame, zoomed onto the performer, that
// widens until it is the world itself (identity: the window looks straight through); then the frame breaks away by
// type (shatter.ts). ~0.6 s to the break, then the shards; the hand never waits for it.
//   const p = new PlayTransition(card, { camera, unit, scale }); ... p.update(dt) -> false when finished
import * as THREE from 'three';
import { audio } from '../core/audio';
import { overlay } from './overlay';
import * as Geo from './geometry';
import type { Card } from './card';
import { shatter, type Shatter } from './shatter';
import type { CardUnit } from './types';

export interface PlayOpts {
  /** the world camera (the performer is found through it) */
  camera: THREE.Camera | null | undefined;
  /** who performs the skill */
  unit: CardUnit | null;
  /** speed: 1 normal, 0.1 = ten times slower (dev) */
  scale?: number;
  /** sounds (default true) */
  sound?: boolean;
}

// beats (seconds at scale 1)
const LIFT = 0.12, FLY0 = 0.1, FLY1 = 0.46, EDGE = 0.28, ZOOM0 = 0.3, ZOOM1 = 0.6, BREAK = 0.6;

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const easeOut = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
const easeIn = (x: number) => Math.min(1, Math.max(0, x)) ** 2;
const span = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _s = new THREE.Vector2();

export class PlayTransition {
  readonly card: Card;
  /** true from the break on (the hand may already reuse the slot) */
  broken = false;
  private t = 0; private o: PlayOpts;
  private p0 = new THREE.Vector3(); private s0 = 1; private r0 = 0; private tx0 = 0; private ty0 = 0;
  private lift = new THREE.Vector3(); private dest = new THREE.Vector3(); private sT = 1;
  private perf = new THREE.Vector2(); private z0 = 1;
  private portal = false; private shards: Shatter | null = null; private whoosh = false;
  private done = false;

  constructor(card: Card, o: PlayOpts) {
    this.card = card; this.o = o;
    const r = card.root; this.p0.copy(r.position); this.s0 = r.scale.x; this.r0 = r.rotation.z; this.tx0 = card.tilt.rotation.x; this.ty0 = card.tilt.rotation.y;
    card.dim = 0; card.hover = 0; card.setCooldown(0, 0);
    if (card.live) { card.live.priority = true; card.live.visible = true; }
    this.lift.copy(this.p0).add(_v.set(0, this.s0 * 0.32, 90));
    this.sT = Math.min(overlay.height * 0.3, Math.max(this.s0 * 1.3, overlay.height * 0.2));
    this.aim();
  }

  /** where the performer is on screen (and how big), recomputed each frame (the world camera moves) */
  private aim() {
    const W = overlay.width, H = overlay.height, cam = this.o.camera, u = this.o.unit;
    let ok = false, hp = H * 0.18;
    if (cam && u?.pos) {
      cam.updateMatrixWorld();
      const h = u.height ?? 1.8;
      _v.copy(u.pos); _v.y += h * 0.5; _v.project(cam);
      if (_v.z < 1 && Math.abs(_v.x) < 1.15 && Math.abs(_v.y) < 1.15) {
        ok = true;
        this.perf.set((_v.x * 0.5 + 0.5) * W, (0.5 - _v.y * 0.5) * H);
        _w.copy(u.pos).project(cam); const y0 = (0.5 - _w.y * 0.5) * H;
        _w.copy(u.pos); _w.y += h; _w.project(cam); const y1 = (0.5 - _w.y * 0.5) * H;
        hp = Math.max(8, Math.abs(y0 - y1));
      }
    }
    if (!ok) this.perf.set(W * 0.5, H * 0.42);
    // the card's window centred on the performer, kept on screen
    const sT = this.sT, mx = sT * 0.56, my = sT * 0.74;
    const cx = Math.min(W / 2 - mx, Math.max(-W / 2 + mx, this.perf.x - W / 2)), cy = Math.min(H / 2 - my, Math.max(-H / 2 + my, H / 2 - this.perf.y));
    this.dest.set(cx - Geo.WIN_CX * sT, cy - Geo.WIN_CY * sT, 40);
    // portal magnification: the performer about as big in the window as in the diorama
    this.z0 = Math.min(3.2, Math.max(1, (0.6 * Geo.WIN_H * sT) / hp));
  }

  update(dt: number): boolean {
    if (this.done) return false;
    const k = this.o.scale ?? 1; this.t += dt * k; const t = this.t, c = this.card, r = c.root;
    if (!this.broken) {
      this.aim();
      // 1) lift, 2) fly to the performer, turning over (the face stays toward us: 0 -> 90 deg, swap, -90 -> 0)
      const l = easeOut(t / LIFT), f = ease(span(t, FLY0, FLY1));
      _v.copy(this.p0).lerp(this.lift, l).lerp(this.dest, f); _v.z += Math.sin(f * Math.PI) * 120;
      r.position.copy(_v);
      r.scale.setScalar(THREE.MathUtils.lerp(this.s0 * (1 + 0.08 * l), this.sT, f));
      r.rotation.z = this.r0 * (1 - l) + Math.sin(f * Math.PI) * 0.06;
      c.tilt.rotation.x = this.tx0 * (1 - l);
      const flip = t < EDGE ? easeIn(span(t, FLY0, EDGE)) * Math.PI / 2 : -(1 - easeOut(span(t, EDGE, FLY1))) * Math.PI / 2;
      c.tilt.rotation.y = this.ty0 * (1 - l) + flip;
      if (!this.whoosh && t > FLY0) { this.whoosh = true; if (this.o.sound !== false) try { audio.sfx('whoosh', { vol: 0.35, rate: 1.15 }); } catch { /* */ } }
      // the diorama camera swings to the world camera's angle while the face is still visible
      if (c.live && !this.portal) c.live.match(this.o.camera ?? null, ease(span(t, 0.06, EDGE)));
      // edge-on: the picture becomes the world
      if (!this.portal && t >= EDGE) {
        this.portal = true; c.portal.visible = true; c.artU.uPortal.value = 1;
        c.portalU.tScreen.value = overlay.screenTex ?? c.portalU.tScreen.value;
      }
      if (this.portal) {
        overlay.needScreen();
        if (overlay.screenTex) c.portalU.tScreen.value = overlay.screenTex;
        const z = ease(span(t, ZOOM0, ZOOM1));
        c.face.updateWorldMatrix(true, false);
        _w.set(Geo.WIN_CX, Geo.WIN_CY, Geo.FRONT).applyMatrix4(c.face.matrixWorld); overlay.toScreen(_w, _s);
        const W = overlay.width, H = overlay.height;
        (c.portalU.uW.value as THREE.Vector2).set(_s.x / W, 1 - _s.y / H);
        (c.portalU.uC.value as THREE.Vector2).set(this.perf.x / W, 1 - this.perf.y / H);
        c.portalU.uZoom.value = THREE.MathUtils.lerp(this.z0, 1, z); c.portalU.uK.value = z;
      }
      // the shadow follows, softer as the card rises
      const sh = c.shadow; if (sh.parent) { sh.visible = true; sh.position.set(r.position.x + r.scale.x * 0.08, r.position.y - r.scale.x * 0.12 - (r.position.z - this.p0.z) * 0.2, r.position.z - 2); sh.scale.set(r.scale.x * 1.6, r.scale.x * 2.08, 1); (sh.material as THREE.MeshBasicMaterial).opacity = 0.42 * (1 - 0.5 * Math.min(1, (r.position.z - this.p0.z) / 160)); }
      c.update(dt);
      // 3) break
      if (t >= BREAK) {
        this.broken = true;
        c.live?.match(null, 0); if (c.live) c.live.priority = false;
        this.shards = shatter(c, undefined, { sound: this.o.sound });
        c.portal.visible = false; c.root.visible = false; c.shadow.visible = false;
        if (!this.shards) { this.finish(); return false; }
      }
      return true;
    }
    if (this.shards && this.shards.update(dt * k)) return true;
    this.finish(); return false;
  }

  /** end now (the hand is disposed mid-flight) */
  finish() { if (this.done) return; this.done = true; this.shards?.dispose(); this.card.live?.match(null, 0); this.card.dispose(); }
}
