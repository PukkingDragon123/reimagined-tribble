// An actor on foot: a CHARS Character (people) or Creature (Dumpling, beasts) with locomotion (steering along a path,
// collision through LandWorld.move), facing, a looping "state" anim (sit, repair, dance...), barks (speech tags)
// and LOD throttling (far actors tick their rig at a lower rate).
import * as THREE from 'three';
import { buildCharacter, type Character } from '../chars/character';
import { buildCreature, type Creature } from '../chars/creatures';
import type { CharLook } from '../data/types';
import { worldLabel, type WorldLabel } from '../ui';
import type { LandWorld } from './world';
import { damp, dampAngle } from '../core/util';

const _d = new THREE.Vector3(), _t = new THREE.Vector3();

export interface ActorOpts { look?: CharLook; creature?: string; personality?: string; detail?: 1 | 2; lod?: number; shadows?: boolean; weapon?: string | null; name?: string }

export class Actor {
  root: THREE.Group;
  char: Character | null = null; beast: Creature | null = null;
  pos: THREE.Vector3;
  facing = 0; faceT: number | null = null;
  vel = new THREE.Vector3();
  radius = 0.4; height = 1.8;
  /** cruise speed (m/s) for paths */
  speed = 1.5;
  path: THREE.Vector3[] = []; pathI = 0; onArrive: (() => void) | null = null;
  lookAt: THREE.Vector3 | null = null;
  talking = false;
  /** in a conversation (framed two-shot): owners stop routing / wandering it */
  engaged = false;
  /** the last leg of the current path ignores collision (keepers stepping in behind a counter) */
  ghostLast = false; private ghost = false;
  /** looping idle state ('sit_idle', 'repair', 'dance', 'sleep'...) played when standing */
  state = ''; private playing = '';
  /** set by the owner: distance to the camera (LOD) */
  camDist = 0;
  private bark: WorldLabel | null = null; private barkT = 0; private skip = 0; private acc = 0;
  name: string;
  visible = true;
  stepCb: ((a: Actor) => void) | null = null;
  private gfn: ((x: number, z: number) => number) | null = null;

  constructor(o: ActorOpts) {
    this.name = o.name ?? '';
    if (o.creature) {
      this.beast = buildCreature(o.creature, { shadows: o.shadows ?? true });
      this.root = this.beast.root; this.radius = Math.max(0.35, this.beast.radius * 0.8); this.height = this.beast.height;
      this.beast.onEvent = (e) => { if (e === 'step') this.stepCb?.(this); };
    } else {
      this.char = buildCharacter(o.look!, { personality: o.personality ?? '', detail: o.detail ?? 1, lod: o.lod ?? 0, shadows: o.shadows ?? true, weapon: o.weapon });
      this.root = this.char.root; this.radius = Math.max(0.3, this.char.radius * 0.9); this.height = this.char.height;
      this.char.onEvent = (e) => { if (e === 'step') this.stepCb?.(this); };
    }
    this.pos = this.root.position;
    this.root.userData.grassPush = true; // the stylized grass (gfx/style celGrass) parts around walkers
  }
  get ready(): Promise<unknown> { return this.char ? this.char.ready : this.beast!.ready; }

  place(p: THREE.Vector3, facing = this.facing) { this.pos.copy(p); this.facing = facing; this.root.rotation.y = facing; this.vel.set(0, 0, 0); this.path.length = 0; }
  /** walk a path (island-local points) */
  walk(path: THREE.Vector3[], onArrive: (() => void) | null = null, ghostLast = false) { this.path = path; this.pathI = 0; this.onArrive = onArrive; this.ghostLast = ghostLast; }
  stopWalk() { this.path.length = 0; this.onArrive = null; this.ghostLast = false; }
  get moving() { return this.pathI < this.path.length; }
  face(target: THREE.Vector3 | number) { this.faceT = typeof target === 'number' ? target : Math.atan2(target.x - this.pos.x, target.z - this.pos.z); }

  play(anim: string, o: { loop?: boolean; speed?: number } = {}) { if (this.char) this.char.play(anim, o); else this.beast?.play(anim, o); }
  expression(e: string, hold = 2) { this.char?.setExpression(e, hold); this.beast?.setExpression(e as never, hold); }
  setState(s: string) { if (this.state === s) return; this.state = s; }

  /** speech tag over the head */
  say(text: string, sec = 3.6) {
    if (!this.bark) { this.bark = worldLabel(this.root, text, { kind: 'tag', offset: [0, this.height + 0.45, 0], maxDist: 46 }); this.bark.el.classList.add('land-bark'); }
    else { this.bark.set(text); this.bark.show(true); }
    this.bark.el.classList.remove('pop'); void this.bark.el.offsetWidth; this.bark.el.classList.add('pop');
    this.barkT = sec;
  }
  get barking() { return this.barkT > 0; }
  hush() { this.barkT = 0; this.bark?.show(false); }
  /** labels are wiped by the combat HUD (clearWorldLabels): forget them */
  dropLabels() { this.bark = null; this.barkT = 0; }

  /** steer along the path; others = actors to keep apart from */
  update(dt: number, world: LandWorld, others?: Actor[]) {
    let tx = 0, tz = 0;
    if (this.pathI < this.path.length) {
      const wp = this.path[this.pathI]; _d.set(wp.x - this.pos.x, 0, wp.z - this.pos.z); const d = _d.length();
      const last = this.pathI === this.path.length - 1;
      this.ghost = last && this.ghostLast;
      if (d < (last ? 0.35 : 0.9)) { this.pathI++; if (this.pathI >= this.path.length) { const f = this.onArrive; this.onArrive = null; this.path.length = 0; this.pathI = 0; this.ghost = this.ghostLast = false; f?.(); } }
      else { const k = Math.min(1, last ? d / 1.2 + 0.25 : 1) * this.speed / d; tx = _d.x * k; tz = _d.z * k; }
    }
    this.drive(dt, world, tx, tz, others);
  }
  /** move with a desired velocity (m/s) this frame (player input or path steering) */
  drive(dt: number, world: LandWorld, tx: number, tz: number, others?: Actor[], accel = 7) {
    // separation from nearby walkers (people step around each other instead of overlapping)
    if (others && (tx || tz)) for (const o of others) {
      if (o === this || !o.visible) continue; const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z; const d2 = dx * dx + dz * dz; const R = this.radius + o.radius + 0.25;
      if (d2 < R * R && d2 > 1e-6) { const d = Math.sqrt(d2); const k = ((R - d) / R) * 2.2; tx += (dx / d) * k; tz += (dz / d) * k; }
    }
    this.vel.x = damp(this.vel.x, tx, accel, dt); this.vel.z = damp(this.vel.z, tz, accel, dt);
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.02) {
      const y0 = this.pos.y;
      if (this.ghost) { this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt; const g = world.heightAt(this.pos.x, this.pos.z), sy = world.standY(this.pos.x, this.pos.z); this.pos.y = sy - g > 0.6 ? g : sy; }
      else if (!world.move(this.pos, this.vel.x * dt, this.vel.z * dt, this.radius)) { this.vel.multiplyScalar(0.5); }
      if (Math.abs(this.pos.y - y0) > 0.5) this.pos.y = y0 + Math.sign(this.pos.y - y0) * 0.5; // no teleports up stairs
      if (sp > 0.25) this.faceT = Math.atan2(this.vel.x, this.vel.z);
    } else this.pos.y = damp(this.pos.y, world.standY(this.pos.x, this.pos.z), 10, dt);
    if (this.faceT != null) { this.facing = dampAngle(this.facing, this.faceT, sp > 0.25 ? 9 : 5, dt); this.root.rotation.y = this.facing; }
    // looping state anim when standing still
    const want = sp < 0.15 && this.state ? this.state : '';
    if (want !== this.playing) { if (this.playing) this.char?.stop(this.playing) ?? this.beast?.stop(this.playing); if (want) this.play(want, { loop: true }); this.playing = want; }
    this.tickRig(dt, world);
  }
  private tickRig(dt: number, world: LandWorld) {
    if (this.barkT > 0) { this.barkT -= dt; if (this.barkT <= 0) this.bark?.show(false); }
    // LOD: far actors tick at 1/2 or 1/4 rate (their walk cycle still reads at that distance)
    const every = this.camDist > 55 ? 4 : this.camDist > 32 ? 2 : 1;
    this.acc += dt; if (++this.skip < every) return; this.skip = 0; const t = this.acc; this.acc = 0;
    _t.set(this.vel.x, 0, this.vel.z);
    if (this.char) this.char.update(t, { velocity: _t, lookAt: this.lookAt ?? undefined, talking: this.talking, ground: (this.gfn ??= (x: number, z: number) => world.standY(x, z)) });
    else this.beast?.update(t, { velocity: _t, lookAt: this.lookAt ?? undefined });
  }
  setVisible(v: boolean) { this.visible = v; this.root.visible = v; if (!v) this.hush(); }
  dispose() { this.bark?.remove(); this.bark = null; this.root.removeFromParent(); this.char?.dispose(); this.beast?.dispose(); }
}
