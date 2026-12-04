// Unit bodies: chars/ Character (HumanRig) or Creature, driven by the sim. The sim owns positions and timing; a body
// plays the matching animation, ragdolls on big knocks and reports where it got up.
import * as THREE from 'three';
import { buildCharacter, type Character } from '../../chars/character';
import { buildCreature, type Creature } from '../../chars/creatures';
import { loadWeapon } from '../../chars/weapons';
import type { Unit } from '../sim/types';
import type { Stage } from './stage';
import { damp } from '../../core/util';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _v = V(), _look = V(), _vel = V();

/** sim anim -> creature clip */
const CREATURE_ANIM: Record<string, string> = {
  attack_slash: 'attack', attack_heavy: 'attack', attack: 'attack', flurry: 'attack', heavy: 'attack', special: 'special', windup: 'idle', tidefist_charge: 'idle',
  hit: 'hit', stagger: 'hit', ko: 'ko', getup: 'getup', cheer: 'happy', rally: 'happy', dodge: 'run', charge: 'run', dash: 'run', leap: 'special',
  belch_charge: 'belch_charge', belch: 'belch', block: 'idle', aim: 'idle', shoot: 'attack', throw: 'attack', repair: 'idle', pick_up: 'attack', sweep: 'attack', point: 'idle',
};

export class Body {
  root: THREE.Object3D;
  ch: Character | null = null; cr: Creature | null = null;
  ragdolled = false; lastAnim = ''; animT = 0; hidden = false; wet = 0;
  visPos = V(); private vprev = V(); private heldL: THREE.Object3D | null = null; private heldLT = 0;
  climbFrom = V(); climbT = -1; climbDur = 1;
  carryObj: THREE.Object3D | null = null;
  /** world head point (labels) */
  head = V();
  /** scratch: where the body looks (presenter fills it each frame) */
  look = V();
  constructor(public u: Unit, private stage: Stage) {
    if (u.creature) {
      this.cr = buildCreature(u.creature, { shadows: true });
      this.root = this.cr.root; if (u.scale !== 1) this.cr.root.scale.setScalar(u.scale);
      this.cr.ready.then((c) => { if (c.radius > 0.1 && Math.abs(c.radius - u.radius) < 0.5) { u.radius = c.radius; u.height = c.height; } }).catch(() => {});
    } else {
      const named = u.kind === 'captain' || u.kind === 'crew' || u.boss;
      this.ch = buildCharacter(u.look!, { personality: u.personality || (u.team === 1 ? 'guard' : ''), weapon: u.weapon, detail: named ? 2 : 1, shadows: true, seed: u.id * 7 + 3 });
      this.root = this.ch.root;
    }
    this.root.position.copy(u.pos); this.root.rotation.y = u.facing;
    // combatants part the stylized grass as they fight through it (gfx/style.ts celGrass)
    this.root.userData.grassPush = true; this.root.userData.grassPushR = Math.max(0.6, u.radius * 2.2 * (u.scale || 1));
    this.visPos.copy(u.pos); this.vprev.copy(u.pos);
    stage.scene.add(this.root);
  }

  get ready(): Promise<unknown> { return this.ch ? this.ch.ready : this.cr ? this.cr.ready : Promise.resolve(); }

  // ---------------------------------------------------------------- anims
  play(name: string, o: { speed?: number; loop?: boolean; dir?: THREE.Vector3 } = {}) {
    this.lastAnim = name; this.animT = 0;
    if (this.cr) { const c = CREATURE_ANIM[name] ?? name; if (c === 'idle') { this.cr.stop(); return; } this.cr.play(c, { speed: o.speed, loop: o.loop }); return; }
    const ch = this.ch!; if (this.ragdolled && name !== 'ko') return;
    if (name === 'special') name = 'attack_heavy';
    if (name === 'belch_charge' || name === 'belch') name = name === 'belch' ? 'attack_heavy' : 'windup';
    ch.play(name, { speed: o.speed, loop: o.loop, dir: o.dir });
  }
  stop() { if (this.cr) this.cr.stop(); else this.ch?.stop(); this.lastAnim = ''; }
  /** cutlass captains draw a flintlock for the snap */
  flintlock() {
    const ch = this.ch; if (!ch) return;
    const W = ch as unknown as { weaponClass: string }; const wc = W.weaponClass;
    if (wc !== 'pistol') { W.weaponClass = 'pistol'; ch.play('shoot'); W.weaponClass = wc; } else ch.play('shoot');
    loadWeapon('flintlock').then((m) => { if (!m || !this.ch) return; const g = m.clone(); this.heldL = g; this.heldLT = 0.95; this.ch.hold(g, 'L'); }).catch(() => {});
  }
  flash(color: THREE.ColorRepresentation, dur = 0.12, strength = 0.8) { if (this.ch) this.ch.flash(color, dur, strength); else this.cr?.flash(color, dur); }
  expression(e: string, hold = 1.2) {
    if (this.ch) this.ch.setExpression(e, hold);
    else this.cr?.setExpression(({ dead: 'ko', pain: 'hurt', fear: 'scared', surprised: 'wide' } as Record<string, string>)[e] ?? e, hold);
  }

  /** big knock: physics takes over */
  ragdoll(vel: THREE.Vector3) {
    if (!this.ch) { this.cr?.play('hit'); return; }
    if (this.ragdolled) return;
    this.ch.update(0.0001, { velocity: _vel.set(0, 0, 0), ground: this.stage.groundAt });
    this.ch.ragdoll(_v.copy(vel).multiplyScalar(0.95));
    this.ragdolled = true;
  }
  /** get up where the ragdoll lies; returns that point (world) */
  recover(speed = 1.55): THREE.Vector3 | null {
    if (!this.ch || !this.ragdolled) { if (this.cr) this.cr.play('getup'); return null; }
    this.ragdolled = false;
    const p = this.ch.recover().clone();
    // the sim gives a get-up ~1.15 s; the clip is 1.8 s: play it brisk
    const cur = (this.ch as unknown as { cur: { name: string; speed: number } | null }).cur; if (cur && cur.name === 'getup') cur.speed = speed;
    this.root.getWorldPosition(p);
    return p;
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number, lookAt: THREE.Vector3 | null) {
    const u = this.u; const st = this.stage;
    if (u.out && u.outT > 4 && (u.state === 'lost' || u.state === 'fled')) { if (!this.hidden) { this.hidden = true; this.root.visible = false; } return; }
    // where the sim says we are, on the moving deck
    st.toVisual(u.region, u.pos, this.visPos);
    const swimming = u.state === 'swim' || (u.region < 0 && !u.alive && u.pos.y <= 0.05);
    if (u.state === 'climb' && u.climb) {
      const k = Math.min(1, u.climb.t / u.climb.dur); const e = k * k * (3 - 2 * k);
      const to = st.toVisual(u.climb.region, u.climb.to, _v);
      this.visPos.lerpVectors(this.climbStart(u), to, e < 0.75 ? 0 : (e - 0.75) / 0.25);
      this.visPos.y = THREE.MathUtils.lerp(this.climbStart(u).y, to.y, Math.min(1, e / 0.8));
    }
    if (swimming && this.ch) this.visPos.y -= 0.05;
    if (!this.ragdolled) {
      this.root.position.copy(this.visPos);
      let d = u.facing - this.root.rotation.y; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      this.root.rotation.y += d * Math.min(1, dt * 18);
    }
    _vel.copy(u.vel); _vel.y = 0;
    if (u.state === 'act' && u.act && !u.act.lunge) _vel.multiplyScalar(0.6);
    if (u.state === 'stagger' || u.state === 'down' || u.state === 'getup' || !u.alive) _vel.set(0, 0, 0);
    // soaked look
    this.wet = damp(this.wet, u.status.soak > 0 || swimming ? 1 : 0, swimming ? 8 : 0.25, dt);
    if (this.heldL && (this.heldLT -= dt) <= 0) { this.ch?.hold(null, 'L'); this.heldL = null; }
    if (this.ch) {
      if (u.state === 'carried' && !this.ragdolled) { this.root.rotation.z = Math.PI / 2 * 0.9; } else if (this.root.rotation.z) this.root.rotation.z = 0;
      this.ch.setWet(this.wet);
      this.ch.update(dt, { velocity: _vel, lookAt, inWater: swimming, ground: this.stage.groundAt });
      this.ch.headTop(this.head);
    } else if (this.cr) {
      this.cr.setWet?.(this.wet);
      this.cr.update(dt, { velocity: _vel, lookAt, inWater: swimming });
      this.cr.headTop(this.head);
    }
    this.animT += dt;
    void _look;
  }
  private climbStart(u: Unit) { if (this.climbT < 0) { this.climbT = 0; this.climbFrom.copy(this.visPos); } return this.climbFrom; }
  resetClimb() { this.climbT = -1; }

  dispose() { this.root.removeFromParent(); this.ch?.dispose(); this.cr?.dispose(); }
}
