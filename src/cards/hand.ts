// HAND: the combat hand of live 3D cards, bottom centre, peeking over the screen edge in a loose fan.
//   - springs: every card eases to its target place / scale / tilt; hover lifts it clear, tilts it toward the
//     pointer and spreads its neighbours; idle cards breathe
//   - KBM: 1-4 or click plays; targeted cards arm (a flowing arc to the aimed point + a ground ring for areas):
//     LMB confirms, the same key again quick-casts at the host's aim, RMB / Esc cancels
//   - pad: D-pad plays slot 1-4 (left, up, right, down) with the same arming (A confirms, B cancels); hold RT to focus
//     the hand: D-pad / stick left-right moves, A plays; a card dwelt on (pointer ~0.85 s, focus 0.6 s) turns over in
//     the hand to show the rules inked on its back (no DOM tooltip)
//   - states: cooldown sweep + count, can't-afford dim (the gem dulls, the number turns red), a shake and a red
//     flush when pressed anyway; external plays (the host or the AI played a card) still run the transition
//   - play: host.play(id, aim) fires the skill at once; the card runs the "became the move" transition (play.ts) and
//     a fresh copy of it slides back up into its slot
// const hand = createCardHand(battle.cards, { camera }); per frame hand.update(realDt); hand.dispose()
import * as THREE from 'three';
import { engine } from '../core/engine';
import { input, type Action } from '../core/input';
import { audio } from '../core/audio';
import { SKILLS } from '../data/skills';
import { glyph } from '../ui/glyph';
import { ui } from '../ui/ui';
import { uiBlocked } from '../ui/nav';
import { overlay } from './overlay';
import { cardMesh, type Card } from './card';
import { STYLE, preloadTypes } from './assets';
import { TargetArc } from './arc';
import { PlayTransition } from './play';
import type { CardHost, CardHand, HandOpts, CardTarget, CardUnit } from './types';

const CARD_KEYS: Action[] = ['card1', 'card2', 'card3', 'card4'];
const K = 240, DAMP = 2 * Math.sqrt(K) * 0.7;

interface Slot {
  id: string; card: Card; i: number;
  pos: THREE.Vector3; vel: THREE.Vector3; rot: number; vrot: number; sc: number; vsc: number;
  tx: number; ty: number; vtx: number; vty: number;
  hover: number; shake: number; enter: number; delay: number; dim: number;
  tag: HTMLElement | null; tagX: number; tagY: number; tagA: number;
  /** turned over to read (pointer dwell / pad focus): angle, velocity, dwell time, latched */
  turn: number; vturn: number; dwell: number; turned: boolean;
  cdWas: number; mine: number;
}

const isUnit = (t: CardTarget): t is CardUnit => !!t && !(t as THREE.Vector3).isVector3;

class Hand implements CardHand {
  private host: CardHost; private o: HandOpts;
  private slots: Slot[] = [];
  private flying: PlayTransition[] = [];
  private arc = new TargetArc();
  private ray = new THREE.Raycaster(); private ndc = new THREE.Vector2();
  private hovered = -1; private focus = -1; private focusMode = false; private focusHeld = 0; private stickLatch = 0;
  private armedSlot = -1;
  private tags: HTMLElement | null = null;
  private t = 0; private shown = true; private disposed = false; private off: () => void;
  private ring: THREE.Vector2[] = Array.from({ length: 40 }, () => new THREE.Vector2());
  /** dev (card lab): force a hovered slot (-1 = the pointer decides) */
  forceHover = -1;

  constructor(host: CardHost, o: HandOpts) {
    this.host = host; this.o = o;
    overlay.retain();
    overlay.scene.add(this.arc.group);
    if (o.glyphs !== false) { this.tags = document.createElement('div'); this.tags.className = 'cards-tags'; this.tags.style.cssText = 'position:absolute;inset:0;pointer-events:none;'; (o.parent ?? ui.layer('hud')).appendChild(this.tags); }
    this.off = host.onChange(() => { /* states are read every frame; the hook keeps hands cheap to extend */ });
    preloadTypes().catch(() => {});
    this.setCards(host.hand.slice(0, 4));
  }

  // ---------------------------------------------------------------------------------------------- public
  get blocksPointer() { return this.shown && (this.hovered >= 0 || this.armedSlot >= 0 || this.focusMode); }
  get busy() { return this.armedSlot >= 0 || this.focusMode || this.flying.some((f) => !f.broken); }
  get armed() { return this.armedSlot >= 0 ? this.slots[this.armedSlot]?.id ?? null : null; }
  get visible() { return this.shown; }
  set visible(v: boolean) { this.shown = v; if (!v) this.cancel(); }

  setCards(ids: string[]) {
    const next: Slot[] = [];
    ids.slice(0, 4).forEach((id, i) => {
      if (!SKILLS[id]) return;
      const old = this.slots[i];
      if (old && old.id === id) { old.i = next.length; next.push(old); this.slots[i] = null as unknown as Slot; return; }
      next.push(this.makeSlot(id, next.length, 0.06 * i));
    });
    for (const s of this.slots) if (s) this.killSlot(s);
    this.slots = next; this.cancel();
    this.slots.forEach((s, i) => { s.i = i; this.makeTag(s); });
  }

  press(i: number) {
    const s = this.slots[i]; if (!s || !this.shown) return;
    const id = s.id, def = SKILLS[id], h = this.host;
    if (this.armedSlot === i) { this.play(s, h.aim(id)); return; }                 // quick cast
    if (!h.canPlay(id)) {
      // played a moment ago by someone else (the transition is already on its way): no complaint
      if (h.cooldown(id) > 0 && h.cooldown(id) >= h.cooldownMax(id) - 0.3) return;
      this.deny(s); return;
    }
    if (def.target === 'self') { this.play(s, null); return; }
    this.armedSlot = i; this.sfx('card_hover', 0.6, 1.25);
  }

  cancel() { if (this.armedSlot >= 0) { this.armedSlot = -1; this.arc.shown = false; } }

  dispose() {
    if (this.disposed) return; this.disposed = true;
    this.off?.();
    for (const f of this.flying) f.finish(); this.flying = [];
    for (const s of this.slots) this.killSlot(s); this.slots = [];
    this.arc.dispose(); this.tags?.remove();
    overlay.release();
  }

  // ---------------------------------------------------------------------------------------------- frame
  update(dtIn: number) {
    if (this.disposed) return;
    const dt = Math.min(0.1, Math.max(0, dtIn)); this.t += dt;
    const steps = Math.max(1, Math.ceil(dt * 90)), hdt = dt / steps;
    const W = overlay.width || engine.width, H = overlay.height || engine.height;
    const S = this.size(H), h = this.host;
    // hand contents follow the host
    const ids = h.hand.slice(0, 4);
    if (ids.length !== this.slots.length || ids.some((id, i) => this.slots[i]?.id !== id)) this.setCards(ids);
    this.input(S);
    // targets
    const n = this.slots.length, mid = (n - 1) / 2, spacing = S * 0.92, HS = 1.45, HZ = 90;
    // targets are placed on screen, then pushed back through the perspective (a card raised toward the viewer grows)
    const f = (z: number) => (overlay.depth - z) / overlay.depth;
    const peekY = -H / 2 + S * 1.4 * 0.5 - S * 1.4 * 0.17, liftY = (-H / 2 + 10) * f(HZ) + S * 1.4 * 0.5 * HS;
    const hov = this.focusMode ? this.focus : this.hovered;
    // clear HUD panels at the bottom (combat's captain plate): measured twice a second, eased
    this.avoidT -= dt; if (this.avoidT <= 0) { this.avoidT = 0.5; this.avoidTo = this.measureAvoid(W, H, S, mid * spacing + S * 0.56); }
    this.avoidX += (this.avoidTo - this.avoidX) * Math.min(1, dt * 6);
    const ox = (typeof this.o.offsetX === 'function' ? this.o.offsetX() : this.o.offsetX ?? 0) + this.avoidX;
    for (const s of this.slots) {
      const c = s.card, d = s.i - mid;
      const armed = this.armedSlot === s.i, hot = hov === s.i || armed;
      s.hover += ((hot ? 1 : 0) - s.hover) * Math.min(1, dt * 14);
      s.delay = Math.max(0, s.delay - dt); if (s.delay <= 0) s.enter = Math.min(1, s.enter + dt * 3.2);
      let tx = d * spacing + ox, ty = peekY - d * d * S * 0.03 + Math.sin(this.t * 1.3 + s.i * 1.7) * 1.6, tz = s.i * 6, trot = -d * 0.045, tsc = 1;
      if (this.focusMode) ty += S * 0.16;
      if (hov >= 0 && hov !== s.i) tx += Math.sign(s.i - hov) * S * 0.3;
      if (hot) { ty = liftY + (armed ? S * 0.06 : 0); tz = HZ; trot = 0; tsc = HS; tx *= f(HZ); }
      if (!this.shown) ty = -H / 2 - S * 1.2;
      ty -= (1 - easeOut(s.enter)) * S * 1.6;
      if (s.shake > 0) { s.shake = Math.max(0, s.shake - dt); tx += Math.sin(s.shake * 70) * S * 0.05 * (s.shake / 0.4); }
      // springs
      for (let k = 0; k < steps; k++) {
        spring(s.pos, s.vel, tx, ty, tz, hdt);
        s.vrot += ((trot - s.rot) * K - s.vrot * DAMP) * hdt; s.rot += s.vrot * hdt;
        s.vsc += ((tsc - s.sc) * K - s.vsc * DAMP) * hdt; s.sc += s.vsc * hdt;
      }
      // tilt toward the pointer when hovered (pad focus: a slow sway), breathe when idle
      let ttx = Math.sin(this.t * 0.9 + s.i) * 0.025, tty = Math.sin(this.t * 0.7 + s.i * 2.1) * 0.03;
      if (hot && !this.focusMode && input.device !== 'pad') {
        const p = overlay.toOverlay(input.mouse.x, input.mouse.y, _o);
        const px = THREE.MathUtils.clamp((p.x - s.pos.x) / (S * s.sc), -0.6, 0.6), py = THREE.MathUtils.clamp((p.y - s.pos.y) / (S * 1.4 * s.sc), -0.6, 0.6);
        ttx = -py * 0.55; tty = px * 0.55;
      } else if (hot) { ttx = -0.08 + Math.sin(this.t * 1.6) * 0.05; tty = Math.sin(this.t * 1.1) * 0.1; }
      for (let k = 0; k < steps; k++) {
        s.vtx += ((ttx - s.tx) * K - s.vtx * DAMP) * hdt; s.tx += s.vtx * hdt;
        s.vty += ((tty - s.ty) * K - s.vty * DAMP) * hdt; s.ty += s.vty * hdt;
      }
      // dwell on a card (or hold pad focus on it) and it turns over in the hand: the rules are inked on its back
      const reading = this.o.tips !== false && this.shown && !armed && (this.focusMode ? this.focus === s.i : this.hovered === s.i);
      s.dwell = reading ? s.dwell + dt : 0;
      const turn = s.dwell > (this.focusMode ? 0.6 : 0.85);
      if (turn !== s.turned) { s.turned = turn; this.sfx('card_draw', turn ? 0.5 : 0.35, turn ? 1.1 : 1.25); }
      const tturn = turn ? Math.PI : 0;
      for (let k = 0; k < steps; k++) { s.vturn += ((tturn - s.turn) * K * 0.6 - s.vturn * DAMP * 0.8) * hdt; s.turn += s.vturn * hdt; }
      c.root.position.copy(s.pos); c.root.rotation.set(0, 0, s.rot); c.root.scale.setScalar(S * s.sc);
      c.tilt.rotation.set(s.tx, s.ty + s.turn, 0);
      // states from the host
      const cost = h.cost(s.id), why = h.why(s.id), cd = h.cooldown(s.id), cdm = Math.max(0.001, h.cooldownMax(s.id));
      c.setCost(cost, h.energy >= cost);
      c.setCooldown(cd > 0 ? Math.min(1, cd / cdm) : 0, cd);
      const tdim = why === 'energy' ? 0.72 : why === 'unit' || why === 'locked' ? 0.85 : why === 'cooldown' ? 0.25 : 0;
      s.dim += (tdim - s.dim) * Math.min(1, dt * 8); c.dim = s.dim; c.hover = s.hover;
      // somebody else played it (fallback keys, the tutorial, autoplay): the card still becomes the move
      // a cooldown that starts without our own play = played elsewhere (combat keys, wheel, scripts): the card still
      // becomes the move. Our own play holds `mine` until its cooldown starts (combat queues a card whose performer
      // must walk into range first: the cooldown then starts seconds later)
      if (s.cdWas <= 0.05 && cd > 0.3) { if (s.mine > 0) s.mine = 0; else if (s.enter >= 1) this.launch(s, null, false); }
      s.cdWas = cd; s.mine = Math.max(0, s.mine - dt);
      // live art only while on screen
      if (c.live) c.live.visible = (this.shown || s.pos.y > -H / 2 - S * 0.7) && Math.abs(s.turn) < 1.65;
      c.update(dt);
      // drop shadow on the screen below
      const sh = c.shadow, lift = (s.pos.y - peekY) / S;
      sh.position.set(s.pos.x + S * 0.07, s.pos.y - S * (0.1 + 0.08 * Math.max(0, lift)), s.pos.z - 3); sh.rotation.z = s.rot;
      sh.scale.set(S * s.sc * 1.6, S * s.sc * 2.08, 1); (sh.material as THREE.MeshBasicMaterial).opacity = 0.5 - 0.15 * s.hover;
      this.placeTag(s, S, dt);
    }
    // the targeting arc
    if (this.armedSlot >= 0 && this.slots[this.armedSlot]) {
      const s = this.slots[this.armedSlot], def = SKILLS[s.id];
      const aim = h.aim(s.id), to = this.screenOf(aim);
      if (to) {
        const from = _a.set(s.pos.x, s.pos.y + S * s.sc * 0.72, s.pos.z + 20);
        this.arc.set(from, _b.set(to.x, to.y, 0), STYLE[s.card.type].accent); this.arc.shown = true;
        this.arc.ring(this.groundRing(aim, def.radius && (def.target === 'area' || def.target === 'cone') ? def.radius : 0.75));
      } else this.arc.shown = false;
      if (!h.canPlay(s.id)) this.cancel();
    } else this.arc.shown = false;
    this.arc.update(dt);
    // transitions in flight (the key tags step aside: they are DOM, above every card)
    if (this.flying.length) this.flying = this.flying.filter((f) => f.update(dt));
    this.inFlight = this.flying.some((f) => !f.broken);
  }

  // ---------------------------------------------------------------------------------------------- input
  private input(S: number) {
    if (!this.shown || uiBlocked() || input.typing) { this.hovered = -1; return; }
    const h = this.host;
    // pad: hold RT to focus the hand
    if (input.down('cardFocus')) {
      if (!this.focusMode) { this.focusMode = true; this.focus = this.focus >= 0 && this.focus < this.slots.length ? this.focus : 0; this.cancel(); this.sfx('card_hover', 0.5); }
      const ax = input.axis2('move').x; let step = 0;
      if (input.pressed('left')) step = -1; else if (input.pressed('right')) step = 1;
      else if (Math.abs(ax) > 0.6 && this.stickLatch === 0) step = Math.sign(ax);
      this.stickLatch = Math.abs(ax) > 0.6 ? 1 : 0;
      if (step && this.slots.length) { this.focus = (this.focus + step + this.slots.length) % this.slots.length; this.sfx('card_hover', 0.45); }
      if (input.pressed('confirm') && this.focus >= 0) this.press(this.focus);
      this.hovered = -1; return;
    } else if (this.focusMode) { this.focusMode = false; }
    // pointer over a card (front-most wins)
    this.hovered = -1;
    if (input.device !== 'pad' || input.padCursor) {
      this.ndc.set(input.mouse.ndcX, input.mouse.ndcY); this.ray.setFromCamera(this.ndc, overlay.camera);
      let best = Infinity, hit = -1;
      for (const s of this.slots) { if (s.enter < 0.6) continue; const d = s.card.hit(this.ray.ray); if (d >= 0 && d < best) { best = d; hit = s.i; } }
      // a real control under the pointer wins (input.mouse.overUI is the LAST mousemove's target: stale over a HUD
      // that moved or hid, so ask the DOM what is under the pointer now, only when a card is actually hit)
      if (hit >= 0 && !this.controlAt(input.mouse.x, input.mouse.y)) this.hovered = hit;
    }
    if (this.forceHover >= 0 && this.slots[this.forceHover]) this.hovered = this.forceHover;
    if (this.hovered >= 0 && this.hovered !== this.lastHover) this.sfx('card_hover', 0.7);
    this.lastHover = this.hovered;
    // keys / D-pad
    for (let i = 0; i < CARD_KEYS.length; i++) if (input.pressed(CARD_KEYS[i]) && this.slots[i]) this.press(i);
    // clicks
    if (input.mouse.pressed[0]) {
      if (this.hovered >= 0) this.press(this.hovered);
      else if (this.armedSlot >= 0) { const s = this.slots[this.armedSlot]; this.play(s, h.aim(s.id)); }
    }
    if (this.armedSlot >= 0) {
      if (input.device === 'pad' && input.pressed('confirm')) { const s = this.slots[this.armedSlot]; this.play(s, h.aim(s.id)); }
      else if (input.mouse.pressed[2] || input.pressed('cancel')) { this.cancel(); this.sfx('card_hover', 0.5, 0.8); }
    }
    void S;
  }
  private lastHover = -1; private inFlight = false;
  private avoidT = 0; private avoidTo = 0; private avoidX = 0;
  /** shift (CSS px, + right) that keeps the hand's left edge clear of the `avoid` elements overlapping its band */
  private measureAvoid(W: number, H: number, S: number, half: number) {
    const sel = this.o.avoid === undefined ? '.cb-cap' : this.o.avoid; if (!sel) return 0;
    let right = -1; const band = H - S * 1.4 * 0.95;
    document.querySelectorAll(sel).forEach((el) => { const r = (el as HTMLElement).getBoundingClientRect(); if (r.width > 0 && r.bottom > band && r.left < W / 2) right = Math.max(right, r.right); });
    if (right < 0) return 0;
    const need = right + 14 - (W / 2 - half); if (need <= 0) return 0;
    return Math.max(0, Math.min(need, W / 2 - half - 12));
  }
  private controlAt(x: number, y: number) {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    return !!el && el.tagName !== 'CANVAS' && !!el.closest('.ui-block');
  }

  private play(s: Slot, target: CardTarget) {
    const h = this.host, id = s.id;
    this.cancel();
    if (!h.canPlay(id)) { this.deny(s); return; }
    s.mine = 6;
    const ok = h.play(id, target ?? undefined);
    if (!ok) { s.mine = 0; this.deny(s); return; }
    this.o.onPlay?.(id, target);
    this.launch(s, target, true);
  }

  /** the slot's card leaves as the move; a fresh copy slides back in */
  private launch(s: Slot, _target: CardTarget, mine: boolean) {
    const unit = this.host.unitFor(s.id);
    if (mine || this.o.sound !== false) this.sfx('card_play', 0.9);
    const old = s.card;
    this.flying.push(new PlayTransition(old, { camera: this.o.camera ?? engine.camera, unit, scale: this.o.transitionScale ?? 1, sound: this.o.sound }));
    // the replacement: built now (shares the live stage), rises after the break
    const c = this.newCard(s.id);
    s.card = c; s.enter = 0; s.delay = 0.62 / Math.max(0.05, this.o.transitionScale ?? 1); s.vel.set(0, 0, 0); s.hover = 0; s.turn = s.vturn = s.dwell = 0; s.turned = false;
    setTimeout(() => { if (!this.disposed && s.card === c) this.sfx('card_draw', 0.7); }, s.delay * 1000);
  }

  private deny(s: Slot) { s.shake = 0.4; s.card.flash = 1; this.sfx('ui_error', 0.7); try { input.rumble?.(0.2, 0.35, 90); } catch { /* */ } }

  // ---------------------------------------------------------------------------------------------- pieces
  private size(H: number) { return this.o.size ?? THREE.MathUtils.clamp(Math.round(H * 0.16), 120, 220); }
  private newCard(id: string) {
    const c = cardMesh(id, { live: this.o.live !== false });
    overlay.scene.add(c.root); overlay.scene.add(c.shadow);
    return c;
  }
  private makeSlot(id: string, i: number, delay: number): Slot {
    const H = overlay.height || engine.height, S = this.size(H);
    const c = this.newCard(id);
    const s: Slot = { id, card: c, i, pos: new THREE.Vector3((i - 1.5) * S * 0.9, -H / 2 - S * 1.4, 0), vel: new THREE.Vector3(), rot: 0, vrot: 0, sc: 1, vsc: 0, tx: 0, ty: 0, vtx: 0, vty: 0,
      hover: 0, shake: 0, enter: 0, delay, dim: 0, tag: null, tagX: -1, tagY: -1, tagA: -1, turn: 0, vturn: 0, dwell: 0, turned: false, cdWas: this.host.cooldown(id), mine: 0 };
    c.root.position.copy(s.pos);
    return s;
  }
  private killSlot(s: Slot) { s.card.dispose(); s.tag?.remove(); s.tag = null; }
  private makeTag(s: Slot) {
    s.tag?.remove(); s.tag = null;
    if (!this.tags || s.i >= CARD_KEYS.length) return;
    const t = document.createElement('div'); t.style.cssText = 'position:absolute;left:0;top:0;transform:translate(-50%,-100%);transition:opacity .12s;will-change:transform;';
    t.appendChild(glyph(CARD_KEYS[s.i])); this.tags.appendChild(t); s.tag = t; s.tagX = s.tagY = s.tagA = -1;
  }
  private placeTag(s: Slot, S: number, _dt: number) {
    const t = s.tag; if (!t) return;
    _a.set(s.pos.x, s.pos.y + S * s.sc * 0.7 + 4, s.pos.z); const p = overlay.toScreen(_a, _sp);
    const z = ui.zoom || 1, x = Math.round(p.x / z), y = Math.round(p.y / z);
    const a = !this.shown || s.enter < 0.9 || this.focusMode || this.inFlight ? 0 : s.dim > 0.5 ? 0.55 : 1;
    if (x !== s.tagX || y !== s.tagY) { t.style.left = x + 'px'; t.style.top = y + 'px'; s.tagX = x; s.tagY = y; }
    if (a !== s.tagA) { t.style.opacity = String(a); s.tagA = a; }
  }
  /** a target's screen position in overlay units (null: nothing to aim at / off screen) */
  private screenOf(t: CardTarget | null): THREE.Vector2 | null {
    const cam = this.o.camera ?? engine.camera; if (!t || !cam) return null;
    const p = isUnit(t) ? _w.copy(t.pos).setY(t.pos.y + (t.height ?? 1.6) * 0.5) : _w.copy(t as THREE.Vector3);
    p.project(cam); if (p.z > 1) return null;
    return overlay.toOverlay((p.x * 0.5 + 0.5) * overlay.width, (0.5 - p.y * 0.5) * overlay.height, _sp);
  }
  private groundRing(t: CardTarget | null, r: number) {
    const cam = this.o.camera ?? engine.camera; if (!t || !cam) return null;
    const c = isUnit(t) ? t.pos : (t as THREE.Vector3);
    for (let i = 0; i < this.ring.length; i++) {
      const a = (i / this.ring.length) * Math.PI * 2; _w.set(c.x + Math.cos(a) * r, c.y + 0.05, c.z + Math.sin(a) * r).project(cam);
      if (_w.z > 1) return null;
      overlay.toOverlay((_w.x * 0.5 + 0.5) * overlay.width, (0.5 - _w.y * 0.5) * overlay.height, this.ring[i]);
    }
    return this.ring;
  }
  private sfx(id: string, vol = 1, rate = 1) { if (this.o.sound === false) return; try { audio.sfx(id, { vol, rate }); } catch { /* audio not ready */ } }
}

function spring(p: THREE.Vector3, v: THREE.Vector3, x: number, y: number, z: number, dt: number) {
  v.x += ((x - p.x) * K - v.x * DAMP) * dt; v.y += ((y - p.y) * K - v.y * DAMP) * dt; v.z += ((z - p.z) * K - v.z * DAMP) * dt;
  p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
}
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _w = new THREE.Vector3(), _o = new THREE.Vector2(), _sp = new THREE.Vector2();

/** the combat hand on a CardHost (battle.cards); call update(realDt) every frame, dispose() when the fight ends */
export function createCardHand(host: CardHost, opts: HandOpts = {}): CardHand {
  const h = new Hand(host, opts);
  if (import.meta.env?.DEV) (window as unknown as Record<string, unknown>).__cardHand = h;
  return h;
}
