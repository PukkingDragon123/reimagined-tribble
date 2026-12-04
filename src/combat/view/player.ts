// The captain's hands: keyboard + mouse and gamepad -> captain intent, crew orders, cards, camera.
//   WASD / LS move (camera relative) · LMB enemy = attack-move, ally = select, ground = move (or swing toward the
//   cursor while moving) · A attack · Space / B dodge · Shift / LB block · E / X lift, throw, grab, swing on ropes ·
//   Q / E / RB pick a crewmate · Tab all hands · RMB order (attack the foe / protect the ally / go there) ·
//   F / LT hold: command wheel · R / View hold: sound the retreat · C / Y: Dumpling's Big Belch · 1-4 / D-pad cards ·
//   Z / RS click tactical view · wheel zoom.
import * as THREE from 'three';
import { input } from '../../core/input';
import { engine } from '../../core/engine';
import { uiBlocked, radial, type WheelItem } from '../../ui';
import type { Sim } from '../sim/sim';
import { Unit, type OrderKind } from '../sim/types';
import { interactable } from '../sim/ai';
import type { CardHand } from '../cards';
import type { BattleCamera } from './camera';
import type { Stage } from './stage';
import type { Decals } from './decals';
import type { Presenter } from './presenter';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _s = { x: 0, y: 0, on: false }, _p = V(), _f = V(), _r = V();
export const ORDER_ICON: Record<string, string> = { attack: 'sword', follow: 'crew', defend: 'shield', distract: 'bell', move: 'compass', protect: 'captain', retreat: 'flag' };
const ACK: Record<string, string[]> = {
  attack: ['On it!', 'Aye, Cap\'n!', 'Get \'em!'], follow: ['Right behind you!', 'Aye!'], defend: ['Holding here!', 'Not one step back!'],
  distract: ['Oi! Over here!', 'Come and get it!'], move: ['Moving!', 'Aye aye!'], protect: ['I\'ve got you!', 'Watching your back!'], retreat: ['Falling back!', 'Run for it!'],
};
const HOLD_RETREAT = 1.6;

export class PlayerControl {
  /** director switches the player off for cutscenes */
  enabled = true;
  /** the crewmate orders go to; null = all hands */
  selected: Unit | null = null;
  hover: Unit | null = null;
  ground = V(); hasGround = false;
  /** sound-the-retreat hold progress 0..1 */
  retreatK = 0;
  wheelOpen = false;
  /** a 3D card hand handles 1-4 / D-pad itself */
  cardsExternal = false;
  /** extra pointer blockers (card hand hover) */
  pointerBlocked: () => boolean = () => false;
  /** the card hand is targeting: pad B / Esc cancel it instead of dodging */
  cardsBusy: () => boolean = () => false;
  onRetreat: () => void = () => {};
  onOrder: (kind: OrderKind, who: Unit[]) => void = () => {};
  /** order marker (point or unit) for a short while */
  /** order feedback: crew orders plant a flag pin (ground) or chalk a ring (unit); the captain's own move click (cap) a chalk circle */
  mark: { kind: OrderKind; unit: Unit | null; point: THREE.Vector3 | null; t: number; cap?: boolean } | null = null;
  private padIdle = 0; private lmbHeld = false; private ackT = 0;

  constructor(private sim: Sim, private cam: BattleCamera, private stage: Stage, private decals: Decals, private pres: Presenter, private cards: CardHand) {}

  /** crew + companion the player can order (alive, not the captain) */
  roster(): Unit[] { const out: Unit[] = []; for (const u of this.sim.units) if (u.team === 0 && u !== this.sim.captain && u.alive && !u.out && (u.kind === 'crew' || u.kind === 'companion')) out.push(u); return out; }
  private recipients(): Unit[] { if (this.selected && this.selected.alive) return [this.selected]; return this.roster(); }

  update(dt: number, realDt: number) {
    const sim = this.sim; const cap = sim.captain;
    const blocked = !this.enabled || uiBlocked() || !!sim.outcome;
    input.padCursor = this.enabled && !sim.outcome;
    this.pick(realDt);
    this.cards.cursor.unit = this.hover; this.cards.cursor.point = this.hasGround ? this.ground : null;
    if (this.selected && !this.selected.alive) this.selected = null;
    // camera zoom / tactical (always available)
    if (input.mouse.wheel && !input.mouse.overUI) this.cam.zoom(input.mouse.wheel);
    if (input.pressed('zoomIn')) this.cam.zoom(-1); if (input.pressed('zoomOut')) this.cam.zoom(1);
    if (!blocked && input.pressed('tactical')) this.cam.tactical = !this.cam.tactical;
    if (this.cam.tactical && !this.wheelOpen) engine.slowmo(0.25, 0.15);
    if (!cap || cap.ctl !== 'player') { this.decor(dt); return; }
    const I = cap.intent;
    if (blocked) { I.move.set(0, 0, 0); I.attack = false; I.block = false; this.retreatK = 0; this.decor(dt); return; }
    // ---- movement (camera relative)
    const ax = input.axis2('move');
    _f.set(-Math.sin(this.cam.yaw), 0, -Math.cos(this.cam.yaw)); _r.set(Math.cos(this.cam.yaw), 0, -Math.sin(this.cam.yaw));
    I.move.set(0, 0, 0).addScaledVector(_r, ax.x).addScaledVector(_f, -ax.y);
    if (I.move.lengthSq() > 1) I.move.normalize();
    const moving = I.move.lengthSq() > 0.01;
    if (this.hasGround) I.aim.copy(this.ground);
    // ---- block / dodge
    I.block = input.down('block');
    if (input.pressed('dodge') && !this.cardsBusy()) I.dodge = true;
    // ---- attack: pad A swings (or attack-moves on the cursor's foe); LMB clicks
    const overUI = input.mouse.overUI || this.pointerBlocked() || this.wheelOpen;
    I.attack = false;
    if (input.pressed('attack')) { if (this.hover && this.hover.team !== cap.team && input.device === 'pad' && this.padIdle < 1) I.target = this.hover; else I.attack = true; }
    if (input.down('attack') && input.held('attack') > 0.25) I.attack = true;
    if (input.mouse.pressed[0] && !overUI) {
      this.lmbHeld = true;
      const h = this.hover;
      if (h && h.team !== cap.team && h.alive) { I.target = h; I.point = null; }
      else if (h && h.team === cap.team && h !== cap) { this.selected = this.selected === h ? null : h; this.pres.bark(h, this.selected ? 'Cap\'n?' : ''); }
      else if (moving || this.nearFoe(cap)) { this.faceCursor(cap); I.attack = true; }
      else if (this.hasGround) { I.point = this.ground.clone(); I.target = null; this.mark = { kind: 'move', unit: null, point: I.point.clone(), t: 0.6, cap: true }; }
    }
    if (input.mouse.released[0]) this.lmbHeld = false;
    if (this.lmbHeld && input.mouse.down[0] && !overUI) {
      if (I.point && this.hasGround && !moving) I.point.copy(this.ground);
      else if (!I.target && (moving || this.nearFoe(cap)) && cap.state !== 'act') { this.faceCursor(cap); I.attack = true; }
    }
    // ---- interact (E is also "next crewmate": it interacts only when there is something to act on)
    const near = cap.carrying ? cap.carrying : interactable(sim, cap);
    if (input.pressed('interact') && (near || input.device === 'pad' || !input.key('KeyE'))) I.interact = true;
    else if (input.key('KeyE') || (input.pressed('cycleNext') && !input.key('KeyE'))) this.cycle(1);
    if (input.key('KeyQ')) this.cycle(-1);
    if (input.pressed('selectAll')) { this.selected = null; }
    // ---- RMB: orders
    if (input.mouse.pressed[2] && !overUI) {
      const h = this.hover;
      if (h && h.team !== cap.team && h.alive) this.order('attack', h, null);
      else if (h && h.team === cap.team && h !== cap) this.order('protect', h, null);
      else if (h === cap) this.order('protect', cap, null);
      else if (this.hasGround) this.order('move', null, this.ground);
    }
    // ---- companion: Big Belch (or sic 'em)
    if (input.pressed('companion')) this.companion();
    // ---- cards (the 3D hand reads its own keys)
    if (!this.cardsExternal) for (let i = 0; i < 4; i++) if (input.pressed(('card' + (i + 1)) as 'card1')) this.playCard(i);
    // ---- command wheel
    if (input.pressed('wheel') && !this.wheelOpen) this.openWheel();
    if (this.wheelOpen) engine.slowmo(0.3, 0.15);
    // ---- retreat (hold)
    // (pad: View is both map and retreat; the map is not open in battle, so holding it sounds the retreat)
    if (input.down('retreat')) { this.retreatK = Math.min(1, this.retreatK + realDt / HOLD_RETREAT); if (this.retreatK >= 1) { this.retreatK = 0; this.onRetreat(); } }
    else this.retreatK = Math.max(0, this.retreatK - realDt * 3);
    this.decor(dt);
  }

  private nearFoe(cap: Unit) { const e = this.sim.nearestEnemy(cap, 3.4); return !!e; }
  private faceCursor(cap: Unit) { if (!this.hasGround) return; const dx = this.ground.x - cap.pos.x, dz = this.ground.z - cap.pos.z; if (dx * dx + dz * dz > 0.04 && cap.state === 'free') cap.facing = Math.atan2(dx, dz); }

  cycle(d: number) {
    const R = this.roster(); if (!R.length) { this.selected = null; return; }
    let i = this.selected ? R.indexOf(this.selected) : -1;
    i = i < 0 ? (d > 0 ? 0 : R.length - 1) : i + d;
    this.selected = i >= R.length || i < 0 ? null : R[i];
    if (this.selected) this.pres.bark(this.selected, 'Cap\'n?');
  }

  /** order the selected crewmate (or all hands) */
  order(kind: OrderKind, target: Unit | null, point: THREE.Vector3 | null) {
    const who = this.recipients(); if (!who.length) return;
    const cap = this.sim.captain;
    for (const u of who) {
      let t = target, p = point;
      if (kind === 'follow' || (kind === 'protect' && !t)) t = cap;
      if (kind === 'defend' && !p) p = this.hasGround ? this.ground : u.pos;
      if ((kind === 'attack' || kind === 'distract') && !t) t = this.foeNear(p ?? (this.hasGround ? this.ground : u.pos));
      this.sim.command(u, kind, t, p ? p.clone() : null);
    }
    this.mark = { kind, unit: target ?? (kind === 'follow' ? cap : null), point: point ? point.clone() : null, t: 2.2 };
    if (this.sim.t - this.ackT > 0.8) { this.ackT = this.sim.t; const u = who[Math.floor(Math.random() * who.length)]; const a = ACK[kind]; if (a) this.pres.bark(u, a[Math.floor(Math.random() * a.length)]); }
    this.onOrder(kind, who);
  }
  private foeNear(p: THREE.Vector3): Unit | null {
    let best: Unit | null = null, bd = 1e9;
    for (const e of this.sim.units) { if (!e.alive || e.team === 0 || e.out) continue; const d = e.pos.distanceToSquared(p); if (d < bd) { bd = d; best = e; } }
    return best;
  }

  companion() {
    const c = this.sim.companion; if (!c || !c.alive) return;
    const id = c.skills.find((s) => this.cards.hand.includes(s));
    if (id && this.cards.canPlay(id)) { this.cards.play(id); return; }
    const t = this.hover && this.hover.team === 1 ? this.hover : this.foeNear(this.hasGround ? this.ground : c.pos);
    if (t) { this.sim.command(c, 'attack', t, null); this.mark = { kind: 'attack', unit: t, point: null, t: 1 }; this.pres.bark(c, 'Brrrrup?'); }
  }

  playCard(i: number) {
    const id = this.cards.hand[i]; if (!id) return false;
    const ok = this.cards.play(id);
    if (!ok) { const w = this.cards.why(id); this.pres.onCallout(w === 'energy' ? 'Not enough energy' : w === 'cooldown' ? 'Not ready' : w === 'unit' ? 'Can\'t right now' : 'Locked', null, 'info'); }
    return ok;
  }

  private async openWheel() {
    this.wheelOpen = true;
    const sel = this.selected;
    const items: WheelItem[] = ([
      ['attack', 'Attack', 'the foe under the cursor'], ['follow', 'Follow', 'stay with the captain'], ['defend', 'Defend', 'hold the cursor spot'],
      ['distract', 'Distract', 'draw the foe\'s eye'], ['move', 'Move', 'go to the cursor'], ['protect', 'Protect', 'guard the captain'], ['retreat', 'Retreat', 'fall back, stay alive'],
    ] as [OrderKind, string, string][]).map(([id, label, sub]) => ({ id, label, sub, icon: ORDER_ICON[id] }));
    const c = this.sim.companion;
    if (c && c.alive && (!sel || sel === c)) { const id = c.skills.find((s) => this.cards.hand.includes(s)); if (id) items.push({ id: 'card:' + id, label: 'Big Belch', sub: c.name, icon: 'fire', disabled: !this.cards.canPlay(id) }); }
    const hoverAtOpen = this.hover; const groundAtOpen = this.hasGround ? this.ground.clone() : null;
    let pick: string | null = null;
    try { pick = await radial.open(items, { title: sel ? sel.name : 'All hands', hold: 'wheel' }); } catch { pick = null; }
    this.wheelOpen = false;
    if (!pick) return;
    if (pick.startsWith('card:')) { this.cards.play(pick.slice(5)); return; }
    const k = pick as OrderKind;
    const tgt = hoverAtOpen && hoverAtOpen.alive ? hoverAtOpen : null;
    if (k === 'attack' || k === 'distract') this.order(k, tgt && tgt.team === 1 ? tgt : null, groundAtOpen);
    else if (k === 'protect') this.order(k, tgt && tgt.team === 0 ? tgt : this.sim.captain, null);
    else if (k === 'move' || k === 'defend') this.order(k, null, groundAtOpen);
    else this.order(k, null, null);
  }

  // ---------------------------------------------------------------- cursor
  private pick(realDt: number) {
    const m = input.mouse; const W = innerWidth, H = innerHeight;
    // pad: when the right stick rests, the cursor drifts to a spot in front of the captain (aim follows facing)
    const cap = this.sim.captain;
    if (input.device === 'pad' && cap && cap.alive) {
      const rs = input.axis2('look'); if (Math.hypot(rs.x, rs.y) > 0.15) this.padIdle = 0; else this.padIdle += realDt;
      if (this.padIdle > 1.2) {
        const e = this.sim.nearestEnemy(cap, 7, (x) => Math.abs(Math.atan2(x.pos.x - cap.pos.x, x.pos.z - cap.pos.z) - cap.facing) < 0.9);
        const tp = e ? this.stage.toVisual(e.region, e.pos, _p) : this.stage.toVisual(cap.region, _p.set(cap.pos.x + Math.sin(cap.facing) * 3.2, cap.pos.y, cap.pos.z + Math.cos(cap.facing) * 3.2), _p);
        this.cam.toScreen(tp, W, H, _s);
        if (_s.on) { const k = Math.min(1, realDt * 6); m.x += (_s.x - m.x) * k; m.y += (_s.y - m.y) * k; m.ndcX = (m.x / W) * 2 - 1; m.ndcY = -(m.y / H) * 2 + 1; }
      }
    }
    this.hasGround = !!this.cam.ground(m.ndcX, m.ndcY, this.stage.groundAt, this.cam.focus.y, this.ground);
    // units under the cursor: nearest projected chest / feet within a radius that scales with zoom
    let best: Unit | null = null; let bd = Math.max(26, Math.min(80, 46 * (21 / this.cam.dist)));
    for (const u of this.sim.units) {
      if (u.out || (!u.alive && u.team === 1) || u.state === 'carried') continue;
      const b = this.pres.bodies.get(u.id); if (!b) continue;
      _p.copy(b.root.position); _p.y += u.height * 0.5; this.cam.toScreen(_p, W, H, _s); if (!_s.on) continue;
      const d = Math.hypot(_s.x - m.x, (_s.y - m.y) * 0.8);
      if (d < bd) { bd = d; best = u; }
    }
    this.hover = best && best.alive ? best : null;
  }

  // ---------------------------------------------------------------- rings
  private decor(dt: number) {
    const cap = this.sim.captain; const D = this.decals;
    D.ring('hover', this.hover && this.hover !== this.selected ? this.hover : null, 'hover');
    const tgt = cap?.intent.target && cap.intent.target.alive ? cap.intent.target : null;
    D.ring('target', tgt, 'target');
    D.ring('select', this.selected, 'select');
    if (this.mark) { this.mark.t -= dt; if (this.mark.t <= 0 || (this.mark.unit && !this.mark.unit.alive)) this.mark = null; }
    const mk = this.mark && (this.mark.unit || this.mark.point) ? this.mark : null;
    if (mk && !mk.cap) D.ring('order', mk.unit, 'order', mk.point ?? undefined); else D.ring('order', null, 'order');
    D.ring('step', null, 'hover', mk?.cap && mk.point ? mk.point : undefined);
    D.ring('cursor', null, 'hover', input.device === 'pad' && this.hasGround && !this.hover && this.enabled ? this.ground : undefined);
  }
}
